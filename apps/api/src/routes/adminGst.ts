import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { requireAdmin, requireAuth } from "../middleware/auth.js";
import { Payment } from "../models/Payment.js";
import { Payout } from "../models/Payout.js";
import { getTaxSettings, TaxSettings } from "../models/TaxSettings.js";
import { audit } from "../services/auditService.js";
import { badQuery, sendCsv } from "../services/listQuery.js";
import { calculateGst, financialYear, financialYearRange, GST_STATES, GstConfigError, isValidGstin, todayInIndia } from "../services/gst.js";

export const adminGstRouter = Router();
adminGstRouter.use(requireAuth, requireAdmin);

// Round-trip check: Date.parse("2026-02-30") quietly rolls over to 2 March, so it can't be trusted alone.
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD")
  .refine((d) => {
    const t = Date.parse(`${d}T00:00:00Z`);
    return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
  }, "not a real date");
const fyParam = z.string().regex(/^\d{4}-\d{2}$/, "use a financial year like 2026-27").refine((fy) => (Number(fy.slice(0, 4)) + 1) % 100 === Number(fy.slice(5)), "years must be consecutive");
const paise = z.number().int().min(0).max(1e13);
// Blank strings and missing fields both mean "no value", stored as null.
const blankToNull = (s: z.ZodTypeAny) => z.preprocess((v) => (v === undefined || (typeof v === "string" && v.trim() === "") ? null : v), s.nullable());

function invalid(res: Response, message: string) {
  return res.status(400).json({ error: { code: "INVALID_INPUT", message } });
}

function currentFy(req: Request, res: Response): string | null {
  const parsed = fyParam.optional().safeParse(req.query.fy);
  if (!parsed.success) {
    badQuery(res, parsed.error);
    return null;
  }
  return parsed.data ?? financialYear(todayInIndia());
}

// ---- Settings ----

const settingsSchema = z
  .object({
    legal_name: blankToNull(z.string().trim().max(200)),
    address: blankToNull(z.string().trim().max(500)),
    state_code: blankToNull(z.string().refine((c) => c in GST_STATES, "unknown state code")),
    gstin: blankToNull(
      z
        .string()
        .trim()
        .transform((g) => g.toUpperCase())
        .refine(isValidGstin, "GSTIN is not valid (format or check digit)"),
    ),
    registered_on: blankToNull(isoDate),
    sac_code: blankToNull(z.string().trim().regex(/^\d{4,8}$/, "SAC is 4 to 8 digits")),
    rate_percent: z.number().min(0).max(40).nullable(),
    prices_include_gst: z.boolean(),
    threshold_paise: paise.min(1),
    luts: z.array(z.object({ financial_year: fyParam, arn: z.string().trim().min(1).max(40) })).max(20),
  })
  .strict()
  .superRefine((s, ctx) => {
    if (s.gstin && s.state_code && s.gstin.slice(0, 2) !== s.state_code) ctx.addIssue({ code: "custom", path: ["gstin"], message: "GSTIN's first two digits must match the state" });
    if (new Set(s.luts.map((l) => l.financial_year)).size !== s.luts.length) ctx.addIssue({ code: "custom", path: ["luts"], message: "one LUT per financial year" });
  });

adminGstRouter.get("/settings", async (_req, res) => {
  res.json({ settings: await getTaxSettings(), states: GST_STATES });
});

adminGstRouter.put("/settings", async (req, res) => {
  const parsed = settingsSchema.safeParse(req.body);
  if (!parsed.success) return badQuery(res, parsed.error);
  const before = await getTaxSettings();
  const data = { ...parsed.data, state_code: parsed.data.state_code ?? parsed.data.gstin?.slice(0, 2) ?? null };
  const settings = await TaxSettings.findOneAndUpdate({ key: "gst" }, { ...data, updated_at: new Date() }, { new: true }).lean();
  await audit({ actorId: req.user!.id, action: "gst.settings.update", resource: "TaxSettings", resourceId: "gst", before: before as never, after: data, ip: req.ip });
  res.json({ settings, states: GST_STATES });
});

// ---- Payouts register ----

const payoutSchema = z
  .object({
    reference: z.string().trim().min(1).max(100),
    payout_date: isoDate,
    currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/, "3-letter currency code"),
    amount: paise.min(1),
    inr_taxable_value: paise.min(1),
    inr_realised: paise.nullable(),
    realised_on: blankToNull(isoDate),
    bank_reference: blankToNull(z.string().trim().max(100)),
    // Rule 46: up to 16 characters, letters, digits, "-" and "/".
    export_invoice_number: blankToNull(z.string().trim().regex(/^[A-Za-z0-9/-]{1,16}$/, "up to 16 letters, digits, - or /")),
    notes: blankToNull(z.string().trim().max(1000)),
  })
  .strict()
  .refine((p) => (p.inr_realised === null) === (p.realised_on === null), { path: ["realised_on"], message: "give both the INR received and the date, or neither" });

function duplicate(err: unknown): string | null {
  const e = err as { code?: number; keyPattern?: Record<string, unknown> };
  if (e.code !== 11000) return null;
  return e.keyPattern?.export_invoice_number ? "That export invoice number is already used." : "A payout with that reference is already recorded.";
}

adminGstRouter.get("/payouts", async (req, res) => {
  const fy = currentFy(req, res);
  if (!fy) return;
  const { from, to } = financialYearRange(fy);
  const payouts = await Payout.find({ payout_date: { $gte: from, $lte: to } }).sort({ payout_date: -1, created_at: -1 }).lean();
  if (req.query.format === "csv") {
    return sendCsv(
      res,
      `gst-payouts-${fy}.csv`,
      ["Payout date", "LS reference", "Currency", "Amount", "INR taxable value", "INR received", "Received on", "Bank / FIRC reference", "Export invoice no.", "Notes"],
      payouts.map((p) => [p.payout_date, p.reference, p.currency, (p.amount / 100).toFixed(2), (p.inr_taxable_value / 100).toFixed(2), p.inr_realised === null ? "" : (p.inr_realised / 100).toFixed(2), p.realised_on, p.bank_reference, p.export_invoice_number, p.notes]),
    );
  }
  res.json({ financial_year: fy, items: payouts });
});

adminGstRouter.post("/payouts", async (req, res) => {
  const parsed = payoutSchema.safeParse(req.body);
  if (!parsed.success) return badQuery(res, parsed.error);
  try {
    const payout = await Payout.create({ ...parsed.data, created_by: req.user!.id });
    await audit({ actorId: req.user!.id, action: "gst.payout.create", resource: "Payout", resourceId: payout._id.toString(), after: parsed.data, ip: req.ip });
    res.status(201).json(payout);
  } catch (err) {
    const message = duplicate(err);
    if (message) return res.status(409).json({ error: { code: "DUPLICATE", message } });
    throw err;
  }
});

adminGstRouter.put("/payouts/:id", async (req, res) => {
  if (!/^[a-f0-9]{24}$/.test(req.params.id)) return invalid(res, "Bad payout id.");
  const parsed = payoutSchema.safeParse(req.body);
  if (!parsed.success) return badQuery(res, parsed.error);
  const before = await Payout.findById(req.params.id).lean();
  if (!before) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Payout not found." } });
  try {
    const payout = await Payout.findByIdAndUpdate(req.params.id, parsed.data, { new: true, runValidators: true }).lean();
    await audit({ actorId: req.user!.id, action: "gst.payout.update", resource: "Payout", resourceId: req.params.id, before: before as never, after: parsed.data, ip: req.ip });
    res.json(payout);
  } catch (err) {
    const message = duplicate(err);
    if (message) return res.status(409).json({ error: { code: "DUPLICATE", message } });
    throw err;
  }
});

adminGstRouter.delete("/payouts/:id", async (req, res) => {
  if (!/^[a-f0-9]{24}$/.test(req.params.id)) return invalid(res, "Bad payout id.");
  const payout = await Payout.findByIdAndDelete(req.params.id).lean();
  if (!payout) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Payout not found." } });
  // The full record goes to the audit log, so a mistaken delete can be re-entered from it.
  await audit({ actorId: req.user!.id, action: "gst.payout.delete", resource: "Payout", resourceId: req.params.id, before: payout as never, ip: req.ip });
  res.status(204).end();
});

// ---- Summary: turnover vs threshold, month by month ----

adminGstRouter.get("/summary", async (req, res) => {
  const fy = currentFy(req, res);
  if (!fy) return;
  const { from, to } = financialYearRange(fy);
  const [settings, payouts, lsTax] = await Promise.all([
    getTaxSettings(),
    Payout.find({ payout_date: { $gte: from, $lte: to } }).lean(),
    // Tax Lemon Squeezy charged customers and remits itself: shown for reconciliation, not payable by you.
    Payment.aggregate<{ _id: { month: string; currency: string }; tax: number }>([
      { $match: { paid_at: { $gte: new Date(`${from}T00:00:00+05:30`), $lte: new Date(`${to}T23:59:59.999+05:30`) } } },
      { $group: { _id: { month: { $dateToString: { format: "%Y-%m", date: "$paid_at", timezone: "Asia/Kolkata" } }, currency: "$currency" }, tax: { $sum: "$tax" } } },
    ]),
  ]);

  const months = new Map<string, { month: string; payouts: number; taxable: number; realised: number; ls_tax: Record<string, number> }>();
  const monthRow = (month: string) => {
    if (!months.has(month)) months.set(month, { month, payouts: 0, taxable: 0, realised: 0, ls_tax: {} });
    return months.get(month)!;
  };
  for (const p of payouts) {
    const row = monthRow(p.payout_date.slice(0, 7));
    row.payouts += 1;
    row.taxable += p.inr_taxable_value;
    row.realised += p.inr_realised ?? 0;
  }
  for (const t of lsTax) monthRow(t._id.month).ls_tax[t._id.currency] = (monthRow(t._id.month).ls_tax[t._id.currency] ?? 0) + t.tax;

  const turnover = payouts.reduce((sum, p) => sum + p.inr_taxable_value, 0);
  res.json({
    financial_year: fy,
    registered: Boolean(settings.gstin),
    threshold_paise: settings.threshold_paise,
    turnover_paise: turnover,
    threshold_used_percent: Math.round((turnover / settings.threshold_paise) * 1000) / 10,
    not_realised: payouts.filter((p) => p.inr_realised === null).length,
    missing_invoice_number: settings.gstin ? payouts.filter((p) => !p.export_invoice_number && (!settings.registered_on || p.payout_date >= settings.registered_on)).length : 0,
    has_lut: settings.luts.some((l) => l.financial_year === fy),
    months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
  });
});

// ---- GSTR-1 worksheet: exports (table 6A) for one month ----

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const gstrDate = (d: string) => `${d.slice(8, 10)}-${MONTHS[Number(d.slice(5, 7)) - 1]}-${d.slice(0, 4)}`;

adminGstRouter.get("/gstr1-exports", async (req, res) => {
  const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "use YYYY-MM").safeParse(req.query.month);
  if (!month.success) return badQuery(res, month.error);
  const settings = await getTaxSettings();
  if (!settings.gstin) return res.status(409).json({ error: { code: "NOT_REGISTERED", message: "Add your GSTIN in GST settings first: GSTR-1 is only filed once you're registered." } });
  const payouts = await Payout.find({ payout_date: { $regex: `^${month.data}-` } }).sort({ payout_date: 1 }).lean();
  const missing = payouts.filter((p) => !p.export_invoice_number);
  if (missing.length) return res.status(409).json({ error: { code: "MISSING_INVOICE_NUMBER", message: `${missing.length} payout(s) this month have no export invoice number yet: ${missing.map((p) => p.reference).join(", ")}.` } });
  const lutFy = new Set(settings.luts.map((l) => l.financial_year));
  sendCsv(
    res,
    `gstr1-exports-${month.data}.csv`,
    ["Export Type", "Invoice Number", "Invoice date", "Invoice Value", "Port Code", "Shipping Bill Number", "Shipping Bill Date", "Rate", "Taxable Value", "Cess Amount"],
    payouts.map((p) => {
      const withLut = lutFy.has(financialYear(p.payout_date));
      const value = (p.inr_taxable_value / 100).toFixed(2);
      return [withLut ? "WOPAY" : "WPAY", p.export_invoice_number, gstrDate(p.payout_date), value, "", "", "", withLut ? 0 : (settings.rate_percent ?? ""), value, ""];
    }),
  );
});

// ---- Calculator (for direct billing; Lemon Squeezy orders don't use it) ----

const calcSchema = z
  .object({
    amount: paise,
    date: isoDate.optional(),
    customer: z.object({
      country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, "2-letter country code"),
      state_code: blankToNull(z.string()),
      gstin: blankToNull(z.string().trim().transform((g) => g.toUpperCase())),
    }),
  })
  .strict();

adminGstRouter.post("/calculate", async (req, res) => {
  const parsed = calcSchema.safeParse(req.body);
  if (!parsed.success) return badQuery(res, parsed.error);
  const s = await getTaxSettings();
  try {
    res.json(calculateGst({ state_code: s.state_code, gstin: s.gstin, rate_percent: s.rate_percent, prices_include_gst: s.prices_include_gst, luts: s.luts }, parsed.data.customer, parsed.data.amount, parsed.data.date ?? todayInIndia()));
  } catch (err) {
    if (err instanceof GstConfigError) return invalid(res, err.message);
    throw err;
  }
});
