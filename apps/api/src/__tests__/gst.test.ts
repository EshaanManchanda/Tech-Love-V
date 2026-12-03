import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { AuditLog } from "../models/AuditLog.js";
import { Payment } from "../models/Payment.js";
import { Payout } from "../models/Payout.js";
import { User } from "../models/User.js";
import { calculateGst, financialYear, financialYearRange, GstConfigError, isValidGstin, LUT_ENDORSEMENT, type GstSupplier } from "../services/gst.js";

// Published example GSTINs with a correct check digit (Maharashtra 27, Karnataka 29).
const MH_GSTIN = "27AAPFU0939F1ZV";
const KA_GSTIN = "29AAGCB7383J1Z4";

const supplier = (over: Partial<GstSupplier> = {}): GstSupplier => ({ state_code: "27", gstin: MH_GSTIN, rate_percent: 18, prices_include_gst: false, luts: [], ...over });

describe("GST rules", () => {
  it("validates GSTIN format, state and check digit", () => {
    expect(isValidGstin(MH_GSTIN)).toBe(true);
    expect(isValidGstin(KA_GSTIN)).toBe(true);
    expect(isValidGstin("27AAPFU0939F1ZW")).toBe(false); // wrong check digit
    expect(isValidGstin("99AAPFU0939F1ZV")).toBe(false); // no such state
    expect(isValidGstin("27aapfu0939f1zv")).toBe(false);
    expect(isValidGstin("")).toBe(false);
  });

  it("puts April–March into one financial year", () => {
    expect(financialYear("2026-04-01")).toBe("2026-27");
    expect(financialYear("2027-03-31")).toBe("2026-27");
    expect(financialYear("2026-03-31")).toBe("2025-26");
    expect(financialYear("2099-12-01")).toBe("2099-00");
    expect(financialYearRange("2026-27")).toEqual({ from: "2026-04-01", to: "2027-03-31" });
  });

  it("charges nothing before registration", () => {
    expect(calculateGst(supplier({ gstin: null }), { country: "IN", state_code: "27" }, 24900, "2026-12-01")).toEqual({ charge: false, reason: "not_registered", taxable: 24900, total: 24900 });
  });

  it("same state: CGST + SGST at half the rate each", () => {
    const r = calculateGst(supplier(), { country: "IN", state_code: "27" }, 100000, "2026-12-01");
    expect(r).toMatchObject({ charge: true, supply: "intra_state", place_of_supply: "27", taxable: 100000, cgst: 9000, sgst: 9000, igst: 0, total: 118000 });
  });

  it("other state: IGST; a registered customer's GSTIN state wins over the address", () => {
    expect(calculateGst(supplier(), { country: "IN", state_code: "07" }, 100000, "2026-12-01")).toMatchObject({ supply: "inter_state", place_of_supply: "07", igst: 18000, cgst: 0, total: 118000 });
    expect(calculateGst(supplier(), { country: "IN", state_code: "27", gstin: KA_GSTIN }, 100000, "2026-12-01")).toMatchObject({ supply: "inter_state", place_of_supply: "29" });
  });

  it("Indian customer with no address on record: place of supply is the supplier's state", () => {
    expect(calculateGst(supplier(), { country: "IN" }, 100000, "2026-12-01")).toMatchObject({ supply: "intra_state", place_of_supply: "27" });
  });

  it("export: zero IGST with an LUT for that financial year, IGST without one", () => {
    const withLut = calculateGst(supplier({ luts: [{ financial_year: "2026-27", arn: "AD270000000001X" }] }), { country: "US" }, 100000, "2026-12-01");
    expect(withLut).toMatchObject({ supply: "export", place_of_supply: "96", igst: 0, total: 100000, with_lut: true, endorsement: LUT_ENDORSEMENT });
    const lastYearsLut = calculateGst(supplier({ luts: [{ financial_year: "2025-26", arn: "X" }] }), { country: "us" }, 100000, "2026-12-01");
    expect(lastYearsLut).toMatchObject({ supply: "export", igst: 18000, with_lut: false });
    expect(lastYearsLut).not.toHaveProperty("endorsement");
  });

  it("inclusive prices: the customer pays exactly the list price", () => {
    const intra = calculateGst(supplier({ prices_include_gst: true }), { country: "IN", state_code: "27" }, 24900, "2026-12-01");
    expect(intra).toMatchObject({ taxable: 21102, cgst: 1899, sgst: 1899, total: 24900 });
    const inter = calculateGst(supplier({ prices_include_gst: true }), { country: "IN", state_code: "07" }, 24900, "2026-12-01");
    expect(inter).toMatchObject({ taxable: 21102, igst: 3798, total: 24900 });
  });

  it("refuses to guess: no rate set, bad GSTIN, bad amount", () => {
    expect(() => calculateGst(supplier({ rate_percent: null }), { country: "IN" }, 100, "2026-12-01")).toThrow(GstConfigError);
    expect(() => calculateGst(supplier(), { country: "IN", gstin: "27AAPFU0939F1ZW" }, 100, "2026-12-01")).toThrow(GstConfigError);
    expect(() => calculateGst(supplier(), { country: "IN", state_code: "99" }, 100, "2026-12-01")).toThrow(GstConfigError);
    expect(() => calculateGst(supplier(), { country: "IN" }, 1.5, "2026-12-01")).toThrow(GstConfigError);
  });
});

// ---- Routes ----

const app = createApp();

async function agentWithRole(role: "admin" | "customer") {
  const agent = request.agent(app);
  const email = `${role}${Date.now()}${Math.random()}@example.com`.toLowerCase();
  const res = await agent.post("/api/auth/register").send({ name: role, email, password: "password123" });
  await User.updateOne({ _id: res.body._id }, { role });
  await agent.post("/api/auth/login").send({ email, password: "password123" });
  return agent;
}

// One login per file (login is rate-limited to 5 a minute); the cookie outlives the per-test wipe.
let admin: ReturnType<typeof request.agent>;
let customer: ReturnType<typeof request.agent>;
beforeAll(async () => {
  admin = await agentWithRole("admin");
  customer = await agentWithRole("customer");
});

const blankSettings = { legal_name: "", address: "", state_code: "27", gstin: "", registered_on: "", sac_code: "", rate_percent: null, prices_include_gst: false, threshold_paise: 20_00_000_00, luts: [] };
const payout = (over: Record<string, unknown> = {}) => ({
  reference: "LS-PAYOUT-1",
  payout_date: "2026-05-14",
  currency: "USD",
  amount: 120000,
  inr_taxable_value: 10000000,
  inr_realised: null,
  realised_on: "",
  bank_reference: "",
  export_invoice_number: "",
  notes: "",
  ...over,
});

describe("admin GST routes", () => {
  it("are admin only", async () => {
    expect((await customer.get("/api/admin/gst/settings")).status).toBe(403);
    expect((await request(app).get("/api/admin/gst/summary")).status).toBe(401);
  });

  it("settings start blank (nothing guessed) and validate the GSTIN against the state", async () => {
    const res = await admin.get("/api/admin/gst/settings");
    expect(res.body.settings).toMatchObject({ gstin: null, rate_percent: null, sac_code: null, threshold_paise: 20_00_000_00, luts: [] });
    expect(res.body.states["27"]).toBe("Maharashtra");

    expect((await admin.put("/api/admin/gst/settings").send({ ...blankSettings, gstin: "27AAPFU0939F1ZW" })).status).toBe(400);
    expect((await admin.put("/api/admin/gst/settings").send({ ...blankSettings, gstin: KA_GSTIN })).body.error.message).toMatch(/match the state/);
    expect((await admin.put("/api/admin/gst/settings").send({ ...blankSettings, luts: [{ financial_year: "2026-27", arn: "A" }, { financial_year: "2026-27", arn: "B" }] })).status).toBe(400);
    expect((await admin.put("/api/admin/gst/settings").send({ ...blankSettings, surprise: 1 })).status).toBe(400);

    const ok = await admin.put("/api/admin/gst/settings").send({ ...blankSettings, gstin: MH_GSTIN.toLowerCase().replace("zv", "ZV").toUpperCase(), rate_percent: 18, legal_name: " Tech Love V " });
    expect(ok.status).toBe(200);
    expect(ok.body.settings).toMatchObject({ gstin: MH_GSTIN, state_code: "27", legal_name: "Tech Love V", registered_on: null });
    expect(await AuditLog.countDocuments({ action: "gst.settings.update" })).toBe(1);
  });

  it("records a payout once, rejects duplicates and bad input, and audits every change", async () => {
    const created = await admin.post("/api/admin/gst/payouts").send(payout());
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ reference: "LS-PAYOUT-1", inr_realised: null, bank_reference: null, export_invoice_number: null });

    expect((await admin.post("/api/admin/gst/payouts").send(payout())).status).toBe(409);
    expect((await admin.post("/api/admin/gst/payouts").send(payout({ reference: "X", payout_date: "2026-02-30" }))).status).toBe(400);
    expect((await admin.post("/api/admin/gst/payouts").send(payout({ reference: "X", amount: -5 }))).status).toBe(400);
    expect((await admin.post("/api/admin/gst/payouts").send(payout({ reference: "X", inr_realised: 9900000 }))).body.error.message).toMatch(/both/);
    expect((await admin.post("/api/admin/gst/payouts").send(payout({ reference: "X", export_invoice_number: "THIS-IS-TOO-LONG-1" }))).status).toBe(400);

    const id = created.body._id;
    const updated = await admin.put(`/api/admin/gst/payouts/${id}`).send(payout({ inr_realised: 9950000, realised_on: "2026-05-16", bank_reference: "FIRC-77" }));
    expect(updated.body).toMatchObject({ inr_realised: 9950000, bank_reference: "FIRC-77" });
    expect((await admin.put("/api/admin/gst/payouts/000000000000000000000000").send(payout())).status).toBe(404);
    expect((await admin.put("/api/admin/gst/payouts/not-an-id").send(payout())).status).toBe(400);

    // Invoice numbers are unique; blanks don't collide.
    await admin.post("/api/admin/gst/payouts").send(payout({ reference: "LS-2", export_invoice_number: "EXP/26-27/001" }));
    expect((await admin.post("/api/admin/gst/payouts").send(payout({ reference: "LS-3", export_invoice_number: "EXP/26-27/001" }))).body.error.message).toMatch(/invoice number/);
    expect((await admin.post("/api/admin/gst/payouts").send(payout({ reference: "LS-4" }))).status).toBe(201);

    expect((await admin.delete(`/api/admin/gst/payouts/${id}`)).status).toBe(204);
    expect((await admin.delete(`/api/admin/gst/payouts/${id}`)).status).toBe(404);
    const deleted = await AuditLog.findOne({ action: "gst.payout.delete" }).lean();
    expect(deleted?.before).toMatchObject({ reference: "LS-PAYOUT-1", bank_reference: "FIRC-77" });
    expect(await AuditLog.countDocuments({ action: /^gst\.payout\./ })).toBe(5);
  });

  it("summary: financial-year turnover against the threshold, by month, with LS-collected tax kept separate", async () => {
    await admin.post("/api/admin/gst/payouts").send(payout({ reference: "A", payout_date: "2026-04-01", inr_taxable_value: 10_00_000_00 }));
    await admin.post("/api/admin/gst/payouts").send(payout({ reference: "B", payout_date: "2027-03-31", inr_taxable_value: 6_00_000_00, inr_realised: 5_90_000_00, realised_on: "2027-04-02" }));
    await admin.post("/api/admin/gst/payouts").send(payout({ reference: "C", payout_date: "2026-03-31", inr_taxable_value: 99_00_000_00 })); // previous FY
    await Payment.create({ provider: "lemonsqueezy", provider_ref: "order:1", kind: "order", currency: "INR", subtotal: 24900, discount: 0, tax: 4482, total: 29382, refunded_amount: 0, status: "paid", paid_at: new Date("2026-04-01T00:10:00+05:30") });

    const res = await admin.get("/api/admin/gst/summary?fy=2026-27");
    expect(res.body).toMatchObject({ financial_year: "2026-27", registered: false, turnover_paise: 16_00_000_00, threshold_used_percent: 80, not_realised: 1, missing_invoice_number: 0, has_lut: false });
    expect(res.body.months).toEqual([
      { month: "2026-04", payouts: 1, taxable: 10_00_000_00, realised: 0, ls_tax: { INR: 4482 } },
      { month: "2027-03", payouts: 1, taxable: 6_00_000_00, realised: 5_90_000_00, ls_tax: {} },
    ]);
    expect((await admin.get("/api/admin/gst/summary?fy=2026-28")).status).toBe(400);
    expect((await admin.get("/api/admin/gst/payouts?fy=2025-26")).body.items.map((p: { reference: string }) => p.reference)).toEqual(["C"]);
  });

  it("GSTR-1 export worksheet: needs a GSTIN and invoice numbers, uses WOPAY only with that year's LUT", async () => {
    await admin.post("/api/admin/gst/payouts").send(payout({ reference: "A", payout_date: "2026-05-02", inr_taxable_value: 12345678 }));
    expect((await admin.get("/api/admin/gst/gstr1-exports?month=2026-05")).body.error.code).toBe("NOT_REGISTERED");

    await admin.put("/api/admin/gst/settings").send({ ...blankSettings, gstin: MH_GSTIN, rate_percent: 18, luts: [{ financial_year: "2026-27", arn: "AD2705260000001" }] });
    expect((await admin.get("/api/admin/gst/gstr1-exports?month=2026-05")).body.error.code).toBe("MISSING_INVOICE_NUMBER");

    const a = await Payout.findOne({ reference: "A" });
    await Payout.updateOne({ _id: a!._id }, { export_invoice_number: "EXP/001" });
    await admin.post("/api/admin/gst/payouts").send(payout({ reference: "OLD", payout_date: "2026-03-10", export_invoice_number: "EXP/000" }));
    const csv = await admin.get("/api/admin/gst/gstr1-exports?month=2026-05");
    expect(csv.status).toBe(200);
    const lines = csv.text.replace(/^﻿/, "").split("\n");
    expect(lines[0]).toBe("Export Type,Invoice Number,Invoice date,Invoice Value,Port Code,Shipping Bill Number,Shipping Bill Date,Rate,Taxable Value,Cess Amount");
    expect(lines.slice(1)).toEqual(["WOPAY,EXP/001,02-May-2026,123456.78,,,,0,123456.78,"]);

    const march = await admin.get("/api/admin/gst/gstr1-exports?month=2026-03");
    expect(march.text.split("\n")[1]).toBe("WPAY,EXP/000,10-Mar-2026,100000.00,,,,18,100000.00,");
    expect((await admin.get("/api/admin/gst/gstr1-exports?month=2026-13")).status).toBe(400);
  });

  it("calculator uses the saved settings and reports configuration problems as 400", async () => {
    expect((await admin.post("/api/admin/gst/calculate").send({ amount: 24900, customer: { country: "IN", state_code: "07" } })).body).toEqual({ charge: false, reason: "not_registered", taxable: 24900, total: 24900 });
    await admin.put("/api/admin/gst/settings").send({ ...blankSettings, gstin: MH_GSTIN });
    expect((await admin.post("/api/admin/gst/calculate").send({ amount: 24900, customer: { country: "IN" } })).body.error.message).toMatch(/rate/);
    await admin.put("/api/admin/gst/settings").send({ ...blankSettings, gstin: MH_GSTIN, rate_percent: 18 });
    expect((await admin.post("/api/admin/gst/calculate").send({ amount: 100000, customer: { country: "IN", state_code: "07" } })).body).toMatchObject({ supply: "inter_state", igst: 18000 });
    expect((await admin.post("/api/admin/gst/calculate").send({ amount: 100000, customer: { country: "India" } })).status).toBe(400);
  });
});
