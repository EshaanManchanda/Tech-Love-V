import { randomBytes } from "node:crypto";
import { Router } from "express";
import { z } from "zod";
import { defaultProductForPlan, resolveLicensePlan } from "../config/plans.js";
import { requireAdmin, requireAuth } from "../middleware/auth.js";
import { Activation } from "../models/Activation.js";
import { AuditLog } from "../models/AuditLog.js";
import { Coupon } from "../models/Coupon.js";
import { FeatureFlag } from "../models/FeatureFlag.js";
import { License } from "../models/License.js";
import { Payment } from "../models/Payment.js";
import { Plan } from "../models/Plan.js";
import { Product } from "../models/Product.js";
import { SiteInstall } from "../models/SiteInstall.js";
import { Subscription } from "../models/Subscription.js";
import { User } from "../models/User.js";
import { enqueueEmail } from "../queues/emailQueue.js";
import { buildAnalyticsReport } from "../services/analyticsReport.js";
import { buildSalesReport, SALES_RANGES } from "../services/salesReport.js";
import { audit } from "../services/auditService.js";
import { badQuery, CSV_MAX_ROWS, escapeRegex, parseList, sendCsv } from "../services/listQuery.js";
import { fetchWporgStats } from "../services/wporgStats.js";
import { cookieDomain, hashPassword, signImpersonationToken, signSetPasswordToken } from "../services/authService.js";
import { generateLicenseKey, todayIsoDate, withEffectiveStatus } from "../services/licenseService.js";
import { refundAndCancel } from "../services/billingService.js";
import { syncLsSubscriptionsForUser } from "../services/lemonSqueezySync.js";
import { createPersonalOrganization, findPrimaryOrganization } from "../services/organizationService.js";
import { activeProviderName } from "../services/payments/index.js";
import { createLsDiscount, deleteLsDiscount } from "../services/payments/lemonsqueezy.provider.js";
import { stripe } from "../services/stripeClient.js";

export const adminRouter = Router();
adminRouter.use(requireAuth, requireAdmin);

adminRouter.get("/customers", async (req, res) => {
  const parsed = parseList(req, ["created_at", "name", "email"], "created_at");
  if (!parsed.success) return badQuery(res, parsed.error);
  const { q, sort, order, page, limit, paged, csv } = parsed.data;
  const filter: Record<string, unknown> = { role: "customer" };
  // Accounts created before the status field have none; like login, treat them as active.
  if (req.query.status === "active") filter.status = { $ne: "disabled" };
  else if (req.query.status === "disabled") filter.status = "disabled";
  if (q) filter.$or = [{ name: { $regex: escapeRegex(q), $options: "i" } }, { email: { $regex: escapeRegex(q), $options: "i" } }];
  const find = async (skip = 0, max = 0) =>
    (await User.find(filter).select("-password_hash").sort({ [sort]: order, _id: order }).collation({ locale: "en" }).skip(skip).limit(max).lean()).map((u) => ({
      ...u,
      status: u.status ?? "active",
    }));

  // Without ?page= the old bare array is returned (the issue-license dialog picks customers from it).
  if (!paged && !csv) return res.json(await find());

  const [customers, total] = await Promise.all([csv ? find(0, CSV_MAX_ROWS) : find((page - 1) * limit, limit), User.countDocuments(filter)]);
  const ids = customers.map((c) => c._id);
  const [licenseCounts, spent] = await Promise.all([
    License.aggregate<{ _id: string; count: number }>([{ $match: { user_id: { $in: ids } } }, { $group: { _id: "$user_id", count: { $sum: 1 } } }]),
    Payment.aggregate<{ _id: string; net: number; currency: string }>([
      { $match: { user_id: { $in: ids } } },
      { $group: { _id: "$user_id", net: { $sum: { $subtract: ["$total", "$refunded_amount"] } }, currency: { $first: "$currency" } } },
    ]),
  ]);
  const licensesBy = new Map(licenseCounts.map((r) => [String(r._id), r.count]));
  const spentBy = new Map(spent.map((r) => [String(r._id), r]));
  const items = customers.map((c) => ({
    ...c,
    license_count: licensesBy.get(String(c._id)) ?? 0,
    net_spent: spentBy.get(String(c._id))?.net ?? 0, // paise
    currency: spentBy.get(String(c._id))?.currency ?? "inr",
  }));

  if (csv) {
    return sendCsv(
      res,
      `customers-${todayIsoDate()}.csv`,
      ["name", "email", "status", "joined", "licenses", "net_spent", "currency"],
      items.map((c) => [c.name, c.email, c.status, c.created_at, c.license_count, c.net_spent / 100, c.currency.toUpperCase()]),
    );
  }
  res.json({ items, total, page, limit });
});

// Sites running the Free plugin that opted in to the usage ping, newest activity first.
adminRouter.get("/sites", async (req, res) => {
  const filter: Record<string, unknown> = {};
  if (req.query.status === "active" || req.query.status === "deactivated") filter.status = req.query.status;
  res.json(await SiteInstall.find(filter).sort({ last_seen: -1 }).limit(1000).lean());
});

const passwordModeSchema = z
  .object({
    mode: z.enum(["email_link", "set_password"]).default("email_link"),
    password: z.string().min(8).optional(),
  })
  .refine((d) => d.mode !== "set_password" || !!d.password, { message: "password (min 8 chars) is required when mode is set_password" });

const createCustomerSchema = z.object({ name: z.string().min(1), email: z.string().email() }).and(passwordModeSchema);

adminRouter.post("/customers", async (req, res) => {
  const parsed = createCustomerSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: "INVALID_INPUT", message: parsed.error.issues[0].message } });
  const { name, email, mode, password } = parsed.data;

  if (await User.findOne({ email })) {
    return res.status(409).json({ error: { code: "EMAIL_TAKEN", message: "An account with that email already exists." } });
  }

  const passwordHash = await hashPassword(mode === "set_password" ? password! : randomBytes(24).toString("hex"));
  const user = await User.create({ name, email, password_hash: passwordHash, role: "customer" });
  await createPersonalOrganization(user._id, user.name);

  if (mode === "email_link") {
    enqueueEmail("account-created", user.email, {
      name: user.name,
      setPasswordUrl: `${process.env.APP_URL ?? "http://localhost:3000"}/set-password?token=${signSetPasswordToken(user._id.toString())}`,
    });
  }

  await audit({ actorId: req.user!.id, action: "customer.create", resource: "User", resourceId: user._id.toString(), after: { name, email, mode }, ip: req.ip });
  res.status(201).json({ _id: user._id, name: user.name, email: user.email, status: user.status, created_at: user.created_at });
});

const updateCustomerSchema = z
  .object({ name: z.string().min(1).optional(), email: z.string().email().optional() })
  .refine((d) => d.name !== undefined || d.email !== undefined, { message: "Provide at least one field to update." });

adminRouter.patch("/customers/:id", async (req, res) => {
  const parsed = updateCustomerSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: "INVALID_INPUT", message: parsed.error.issues[0].message } });

  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Customer not found." } });

  if (parsed.data.email && parsed.data.email !== user.email && (await User.findOne({ email: parsed.data.email }))) {
    return res.status(409).json({ error: { code: "EMAIL_TAKEN", message: "An account with that email already exists." } });
  }

  const before = { name: user.name, email: user.email };
  if (parsed.data.name) user.name = parsed.data.name;
  if (parsed.data.email) user.email = parsed.data.email;
  await user.save();

  await audit({
    actorId: req.user!.id,
    action: "customer.update",
    resource: "User",
    resourceId: user._id.toString(),
    before,
    after: { name: user.name, email: user.email },
    ip: req.ip,
  });
  res.json({ _id: user._id, name: user.name, email: user.email, status: user.status, created_at: user.created_at });
});

adminRouter.post("/customers/:id/deactivate", async (req, res) => {
  if (req.params.id === req.user!.id) {
    return res.status(400).json({ error: { code: "INVALID_ACTION", message: "You can't deactivate your own account." } });
  }
  const user = await User.findByIdAndUpdate(req.params.id, { status: "disabled" }, { new: true });
  if (!user) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Customer not found." } });
  await audit({ actorId: req.user!.id, action: "customer.deactivate", resource: "User", resourceId: user._id.toString(), ip: req.ip });
  res.json({ _id: user._id, status: user.status });
});

adminRouter.post("/customers/:id/reactivate", async (req, res) => {
  const user = await User.findByIdAndUpdate(req.params.id, { status: "active" }, { new: true });
  if (!user) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Customer not found." } });
  await audit({ actorId: req.user!.id, action: "customer.reactivate", resource: "User", resourceId: user._id.toString(), ip: req.ip });
  res.json({ _id: user._id, status: user.status });
});

// Recovers purchases whose webhook never arrived: pulls the customer's Lemon Squeezy subscriptions and issues what's missing.
adminRouter.post("/customers/:id/sync-billing", async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Customer not found." } });
  let found: number;
  try {
    found = await syncLsSubscriptionsForUser(user);
  } catch (err) {
    req.log.error({ err, user: user._id }, "admin: billing sync failed");
    return res.status(502).json({ error: { code: "SYNC_FAILED", message: "Couldn't reach Lemon Squeezy. Try again in a minute." } });
  }
  await audit({ actorId: req.user!.id, action: "customer.sync-billing", resource: "User", resourceId: user._id.toString(), after: { found }, ip: req.ip });
  res.json({ found });
});

// Full refund regardless of the 7-day window — the admin's call (goodwill, disputes).
adminRouter.post("/subscriptions/:id/refund", async (req, res) => {
  const subscription = await Subscription.findById(req.params.id);
  if (!subscription) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Subscription not found." } });
  if (subscription.provider !== "lemonsqueezy" || !subscription.provider_order_id) {
    return res.status(400).json({ error: { code: "NOT_REFUNDABLE", message: "Only Lemon Squeezy subscriptions can be refunded here." } });
  }
  if (subscription.status === "cancelled") {
    return res.status(400).json({ error: { code: "ALREADY_REFUNDED", message: "This subscription is already refunded." } });
  }
  try {
    await refundAndCancel(subscription);
  } catch (err) {
    req.log.error({ err, subscription: subscription._id }, "admin: refund failed");
    return res.status(502).json({ error: { code: "REFUND_FAILED", message: "Lemon Squeezy refused the refund. Check the order in the Lemon Squeezy dashboard." } });
  }
  await audit({ actorId: req.user!.id, action: "subscription.refund", resource: "Subscription", resourceId: subscription._id.toString(), ip: req.ip });
  res.json({ refunded: true });
});

adminRouter.post("/customers/:id/reset-password", async (req, res) => {
  const parsed = passwordModeSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: "INVALID_INPUT", message: parsed.error.issues[0].message } });

  const user = await User.findById(req.params.id);
  if (!user) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Customer not found." } });

  if (parsed.data.mode === "set_password") {
    user.password_hash = await hashPassword(parsed.data.password!);
    await user.save();
  } else {
    enqueueEmail("password-reset", user.email, {
      name: user.name,
      resetUrl: `${process.env.APP_URL ?? "http://localhost:3000"}/set-password?token=${signSetPasswordToken(user._id.toString(), "1h")}`,
    });
  }

  await audit({
    actorId: req.user!.id,
    action: "customer.reset_password",
    resource: "User",
    resourceId: user._id.toString(),
    after: { mode: parsed.data.mode },
    ip: req.ip,
  });
  res.json({ message: parsed.data.mode === "set_password" ? "Password updated." : "Reset link sent." });
});

const LICENSE_STATUSES = ["active", "expired", "cancelled", "suspended"] as const;
const LEGACY_LICENSE_PRODUCT = "certificate-generator"; // License.product's schema default

adminRouter.get("/licenses", async (req, res) => {
  const parsed = parseList(req, ["created_at", "expires_at", "plan", "product"], "created_at");
  if (!parsed.success) return badQuery(res, parsed.error);
  const { q, sort, order, page, limit, paged, csv } = parsed.data;
  const extra = z
    .object({
      status: z.enum(LICENSE_STATUSES).optional(),
      product: z.string().max(100).optional(),
      plan: z.string().max(100).optional(),
      flagged: z.enum(["true"]).optional(),
      type: z.enum(["standard", "trial"]).optional(),
    })
    .safeParse(req.query);
  if (!extra.success) return badQuery(res, extra.error);

  const and: Record<string, unknown>[] = [];
  const today = todayIsoDate();
  // Status filters match what's displayed: an "active" license past expires_at shows (and filters) as expired.
  if (extra.data.status === "active") and.push({ status: "active", expires_at: { $gte: today } });
  else if (extra.data.status === "expired") and.push({ $or: [{ status: "expired" }, { status: "active", expires_at: { $lt: today } }] });
  else if (extra.data.status) and.push({ status: extra.data.status });
  // Licenses from before multi-product licensing have no product field; the schema default (Certificate Generator) is theirs.
  if (extra.data.product === LEGACY_LICENSE_PRODUCT) and.push({ $or: [{ product: LEGACY_LICENSE_PRODUCT }, { product: { $exists: false } }] });
  else if (extra.data.product) and.push({ product: extra.data.product });
  if (extra.data.plan) and.push({ plan: extra.data.plan });
  if (extra.data.flagged) and.push({ flagged: true });
  if (extra.data.type === "trial") and.push({ license_type: "trial" });
  else if (extra.data.type === "standard") and.push({ license_type: { $ne: "trial" } });
  if (q) {
    const rx = { $regex: escapeRegex(q), $options: "i" };
    const users = await User.find({ $or: [{ name: rx }, { email: rx }] }, { _id: 1 }).limit(1000).lean();
    and.push({ $or: [{ license_key: rx }, { user_id: { $in: users.map((u) => u._id) } }] });
  }
  const filter = and.length ? { $and: and } : {};
  const find = () => License.find(filter).populate("user_id", "name email").sort({ [sort]: order, _id: order });

  const [licenses, total] = await Promise.all([
    !paged || csv ? find().limit(csv ? CSV_MAX_ROWS : 0).lean() : find().skip((page - 1) * limit).limit(limit).lean(),
    License.countDocuments(filter),
  ]);
  // One query for every listed license's sites (was one per license).
  const activations = await Activation.find({ license_id: { $in: licenses.map((l) => l._id) } }).select("license_id site_url activated_at expires_at").lean();
  const sitesBy = new Map<string, typeof activations>();
  for (const a of activations) sitesBy.set(String(a.license_id), [...(sitesBy.get(String(a.license_id)) ?? []), a]);
  const items = licenses.map((license) => ({
    ...withEffectiveStatus(license),
    product: license.product ?? LEGACY_LICENSE_PRODUCT,
    activations: (sitesBy.get(String(license._id)) ?? []).map(({ license_id: _omit, ...a }) => a),
  }));

  if (csv) {
    return sendCsv(
      res,
      `licenses-${today}.csv`,
      ["license_key", "customer", "email", "product", "plan", "type", "status", "flagged", "expires_at", "sites", "site_urls", "created_at"],
      items.map((l) => {
        const user = l.user_id as unknown as { name?: string; email?: string } | null;
        return [l.license_key, user?.name, user?.email, l.product, l.plan, l.license_type ?? "standard", l.status, Boolean(l.flagged), l.expires_at, l.activations.length, l.activations.map((a) => a.site_url).join(" "), l.created_at];
      }),
    );
  }
  if (!paged) return res.json(items);
  res.json({ items, total, page, limit });
});

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD");

// Recorded Lemon Squeezy payments (amounts in paise), always paged or CSV.
adminRouter.get("/payments", async (req, res) => {
  const parsed = parseList(req, ["paid_at", "total"], "paid_at");
  if (!parsed.success) return badQuery(res, parsed.error);
  const { q, sort, order, page, limit, csv } = parsed.data;
  const extra = z
    .object({
      status: z.enum(["paid", "partially_refunded", "refunded"]).optional(),
      kind: z.enum(["order", "renewal", "update"]).optional(),
      product: z.string().max(100).optional(),
      from: isoDay.optional(),
      to: isoDay.optional(),
      user_id: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    })
    .safeParse(req.query);
  if (!extra.success) return badQuery(res, extra.error);
  const { status, kind, product, from, to, user_id } = extra.data;

  const filter: Record<string, unknown> = {};
  if (status) filter.status = status;
  if (kind) filter.kind = kind;
  if (product) filter.product = product === "unmatched" ? null : product;
  if (user_id) filter.user_id = user_id;
  if (from || to) filter.paid_at = { ...(from ? { $gte: new Date(`${from}T00:00:00Z`) } : {}), ...(to ? { $lte: new Date(`${to}T23:59:59.999Z`) } : {}) };
  if (q) {
    const rx = { $regex: escapeRegex(q), $options: "i" };
    const users = await User.find({ $or: [{ name: rx }, { email: rx }] }, { _id: 1 }).limit(1000).lean();
    filter.$or = [{ customer_email: rx }, { customer_name: rx }, { provider_order_id: q }, { user_id: { $in: users.map((u) => u._id) } }];
  }
  const find = () => Payment.find(filter).populate("user_id", "name email").sort({ [sort]: order, _id: order });
  const [payments, total, sums] = await Promise.all([
    csv ? find().limit(CSV_MAX_ROWS).lean() : find().skip((page - 1) * limit).limit(limit).lean(),
    Payment.countDocuments(filter),
    Payment.aggregate<{ _id: string; gross: number; refunds: number }>([{ $match: filter }, { $group: { _id: "$currency", gross: { $sum: "$total" }, refunds: { $sum: "$refunded_amount" } } }]),
  ]);

  if (csv) {
    return sendCsv(
      res,
      `payments-${todayIsoDate()}.csv`,
      ["paid_at", "kind", "status", "customer", "email", "product", "plan", "cycle", "currency", "subtotal", "discount", "tax", "total", "refunded", "net", "lemon_squeezy_ref"],
      payments.map((p) => {
        const user = p.user_id as unknown as { name?: string; email?: string } | null;
        return [p.paid_at, p.kind, p.status, user?.name ?? p.customer_name, user?.email ?? p.customer_email, p.product, p.plan, p.billing_cycle, p.currency.toUpperCase(), p.subtotal / 100, p.discount / 100, p.tax / 100, p.total / 100, p.refunded_amount / 100, (p.total - p.refunded_amount) / 100, p.provider_ref];
      }),
    );
  }
  // Totals of everything matching the filters (not just this page), per currency.
  res.json({ items: payments, total, page, limit, sums: sums.map((x) => ({ currency: x._id, gross: x.gross, refunds: x.refunds, net: x.gross - x.refunds })) });
});

const customTermsSchema = z.object({
  cert_limit: z.number().int().positive().optional(),
  bulk_cap: z.number().int().positive().optional(),
  price_note: z.string().optional(),
});

const createLicenseSchema = z
  .object({
    user_id: z.string().min(1).optional(),
    email: z.string().email().optional(),
    name: z.string().min(1).optional(),
    product: z.string().min(1).optional(), // omitted by older clients — inferred from the plan slug
    plan: z.string().min(1),
    activation_limit: z.number().int().positive().optional(),
    duration_days: z.number().int().positive().optional(),
    expires_at: z.string().optional(),
    custom_terms: customTermsSchema.optional(),
    // Trial/promo grant: business plan, 6 months from each site's own activation
    // date rather than a single issuance-anchored expires_at — see licenseService.
    license_type: z.enum(["standard", "trial"]).optional(),
    trial_duration_days: z.number().int().positive().optional(),
  })
  .refine((data) => !!data.user_id !== !!data.email, {
    message: "Provide either user_id (existing customer) or email+name (new customer), not both.",
  })
  .refine((data) => !data.email || !!data.name, { message: "name is required when creating a new customer." });

adminRouter.post("/licenses", async (req, res) => {
  const parsed = createLicenseSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: "INVALID_INPUT", message: parsed.error.issues[0].message } });
  const data = parsed.data;
  const isTrial = data.license_type === "trial";
  const productSlug = data.product ?? defaultProductForPlan(data.plan);
  // Certificate Generator trials have always been Business-tier grants; other products trial the chosen plan.
  const planSlug = isTrial && productSlug === "certificate-generator" ? "business" : data.plan;
  const licensePlan = await resolveLicensePlan(productSlug, planSlug);
  if (!licensePlan) {
    return res.status(400).json({ error: { code: "INVALID_INPUT", message: `"${planSlug}" isn't an active paid plan of ${productSlug}.` } });
  }

  let user;
  let isNewUser = false;
  if (data.user_id) {
    user = await User.findById(data.user_id);
    if (!user) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Customer not found." } });
  } else {
    if (await User.findOne({ email: data.email })) {
      return res.status(409).json({ error: { code: "EMAIL_TAKEN", message: "An account with that email already exists — use the existing-customer option instead." } });
    }
    const temporaryPassword = randomBytes(24).toString("hex");
    user = await User.create({ name: data.name, email: data.email, password_hash: await hashPassword(temporaryPassword), role: "customer" });
    await createPersonalOrganization(user._id, user.name);
    isNewUser = true;
  }

  const organization = await findPrimaryOrganization(user._id);
  // Trial expiry is tracked per-site (Activation.expires_at, set on first activation) — the
  // License itself gets a far-future placeholder so the shared isExpired() check never trips it.
  const expiresAt = isTrial ? "2099-12-31" : (data.expires_at ?? addDays(todayIsoDate(), data.duration_days ?? 365));

  const { product, plan } = licensePlan;
  const license = await License.create({
    license_key: generateLicenseKey(licensePlan.key_prefix),
    user_id: user._id,
    organization_id: organization?._id,
    product,
    plan,
    status: "active",
    activation_limit: data.activation_limit ?? licensePlan.activation_limit,
    expires_at: expiresAt,
    custom_terms: data.custom_terms,
    license_type: data.license_type ?? "standard",
    trial_duration_days: isTrial ? (data.trial_duration_days ?? 180) : undefined,
  });

  await audit({
    actorId: req.user!.id,
    action: "license.create",
    resource: "License",
    resourceId: license._id.toString(),
    after: license.toObject() as unknown as Record<string, unknown>,
    ip: req.ip,
  });

  if (isNewUser) {
    enqueueEmail("invite", user.email, {
      name: user.name,
      plan,
      licenseKey: license.license_key,
      setPasswordUrl: `${process.env.APP_URL ?? "http://localhost:3000"}/set-password?token=${signSetPasswordToken(user._id.toString())}`,
    });
  } else {
    enqueueEmail("license-created", user.email, { name: user.name, plan, licenseKey: license.license_key, expiresAt });
  }

  res.status(201).json(license);
});

function addDays(dateStr: string, days: number): string {
  const d = new Date(dateStr);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

adminRouter.post("/licenses/:id/extend", async (req, res) => {
  const parsed = z.object({ days: z.number().int().positive() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: "INVALID_INPUT", message: "days (positive integer) is required" } });

  const license = await License.findById(req.params.id);
  if (!license) return res.status(404).json({ error: { code: "NOT_FOUND", message: "License not found." } });

  const before = license.expires_at;
  license.expires_at = addDays(license.expires_at, parsed.data.days);
  license.updated_at = new Date();
  await license.save();
  await audit({
    actorId: req.user!.id,
    action: "license.extend",
    resource: "License",
    resourceId: license._id.toString(),
    before: { expires_at: before },
    after: { expires_at: license.expires_at },
    ip: req.ip,
  });
  res.json(license);
});

adminRouter.post("/licenses/:id/disable", async (req, res) => {
  const license = await License.findByIdAndUpdate(req.params.id, { status: "suspended", updated_at: new Date() }, { new: true });
  if (!license) return res.status(404).json({ error: { code: "NOT_FOUND", message: "License not found." } });
  await audit({ actorId: req.user!.id, action: "license.disable", resource: "License", resourceId: license._id.toString(), ip: req.ip });
  res.json(license);
});

adminRouter.post("/licenses/:id/enable", async (req, res) => {
  const license = await License.findByIdAndUpdate(req.params.id, { status: "active", updated_at: new Date() }, { new: true });
  if (!license) return res.status(404).json({ error: { code: "NOT_FOUND", message: "License not found." } });
  await audit({ actorId: req.user!.id, action: "license.enable", resource: "License", resourceId: license._id.toString(), ip: req.ip });
  res.json(license);
});

const isProd = process.env.NODE_ENV === "production";

adminRouter.post("/users/:id/impersonate", async (req, res) => {
  const target = await User.findById(req.params.id);
  if (!target) return res.status(404).json({ error: { code: "NOT_FOUND", message: "User not found." } });

  const token = signImpersonationToken({ sub: target._id.toString(), role: target.role, impersonated_by: req.user!.id });
  res.cookie("access_token", token, { httpOnly: true, sameSite: "lax", secure: isProd, path: "/", domain: cookieDomain, maxAge: 5 * 60 * 1000 });
  res.clearCookie("refresh_token", { path: "/", domain: cookieDomain }); // no refresh — the impersonation session must expire on its own

  await audit({
    actorId: req.user!.id,
    action: "user.impersonate",
    resource: "User",
    resourceId: target._id.toString(),
    ip: req.ip,
  });

  res.json({ impersonating: { _id: target._id, name: target.name, email: target.email } });
});

adminRouter.get("/logs", async (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const logs = await AuditLog.find().sort({ created_at: -1 }).limit(limit).populate("actor_id", "name email").lean();
  res.json(logs);
});

adminRouter.get("/feature-flags", async (_req, res) => {
  res.json(await FeatureFlag.find().sort({ key: 1 }).lean());
});

const featureFlagSchema = z.object({
  key: z.string().min(1),
  description: z.string().optional(),
  enabled: z.boolean().default(false),
  target_type: z.enum(["everyone", "plan", "user", "organization", "percentage"]).default("everyone"),
  target_plans: z.array(z.string()).optional(),
  target_user_ids: z.array(z.string()).optional(),
  target_organization_ids: z.array(z.string()).optional(),
  rollout_percentage: z.number().min(0).max(100).optional(),
});

adminRouter.post("/feature-flags", async (req, res) => {
  const parsed = featureFlagSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: "INVALID_INPUT", message: parsed.error.issues[0].message } });
  const flag = await FeatureFlag.create(parsed.data);
  res.status(201).json(flag);
});

adminRouter.post("/feature-flags/:id/toggle", async (req, res) => {
  const parsed = z.object({ enabled: z.boolean() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: "INVALID_INPUT", message: "enabled (boolean) is required" } });
  const flag = await FeatureFlag.findByIdAndUpdate(req.params.id, { enabled: parsed.data.enabled }, { new: true });
  if (!flag) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Feature flag not found." } });
  res.json(flag);
});

adminRouter.get("/analytics/overview", async (_req, res) => {
  const [totalCustomers, licensesByStatusRows, activeSubs, plans, flaggedLicenses, totalActivations] = await Promise.all([
    User.countDocuments({ role: "customer" }),
    License.aggregate<{ _id: string; count: number }>([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
    Subscription.find({ status: { $in: ["active", "trialing", "past_due"] } }).lean(),
    Plan.find().lean(),
    License.countDocuments({ flagged: true }),
    Activation.countDocuments(),
  ]);

  // Plan slugs repeat across products ("pro" can exist on several), so key prices by product + plan.
  const products = await Product.find({}, { slug: 1 }).lean();
  const slugById = new Map(products.map((p) => [p._id.toString(), p.slug]));
  const priceByPlanSlug = new Map(plans.map((p) => [`${slugById.get(p.product_id.toString())}:${p.slug}`, p]));
  let mrr = 0;
  const planDistribution: Record<string, number> = {};
  for (const sub of activeSubs) {
    planDistribution[sub.plan] = (planDistribution[sub.plan] ?? 0) + 1;
    const plan = priceByPlanSlug.get(`${sub.product ?? defaultProductForPlan(sub.plan)}:${sub.plan}`);
    if (!plan) continue;
    mrr += sub.billing_cycle === "yearly" ? (plan.price_yearly ?? 0) / 12 : (plan.price_monthly ?? 0);
  }

  const licensesByStatus: Record<string, number> = {};
  for (const row of licensesByStatusRows) licensesByStatus[row._id] = row.count;
  const activeLicenseCount = licensesByStatus.active ?? 0;

  res.json({
    totalCustomers,
    licensesByStatus,
    flaggedLicenses,
    activeSubscriptions: activeSubs.length,
    planDistribution,
    mrr: Math.round(mrr * 100) / 100,
    arr: Math.round(mrr * 12 * 100) / 100,
    avgSitesPerLicense: activeLicenseCount > 0 ? Math.round((totalActivations / activeLicenseCount) * 10) / 10 : 0,
  });
});

// Plugin downloads, Free installs and Pro activations over the last 7/30/90 days.
adminRouter.get("/analytics/report", async (req, res) => {
  const parsed = z.object({ days: z.enum(["7", "30", "90"]).default("30") }).safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: { code: "INVALID_INPUT", message: "days must be 7, 30 or 90" } });
  res.json(await buildAnalyticsReport(Number(parsed.data.days)));
});

// Real revenue from recorded Payments over the last 30/90/365 days or all time.
adminRouter.get("/analytics/sales", async (req, res) => {
  const parsed = z.object({ range: z.enum(SALES_RANGES).default("30") }).safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: { code: "INVALID_INPUT", message: "range must be 30, 90, 365 or all" } });
  res.json(await buildSalesReport(parsed.data.range));
});

// WordPress.org listing stats for every product that has a wporg_slug (cached for an hour).
adminRouter.get("/analytics/wporg", async (req, res) => {
  const parsed = z.object({ days: z.enum(["7", "30", "90"]).default("30") }).safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: { code: "INVALID_INPUT", message: "days must be 7, 30 or 90" } });
  const products = await Product.find({ wporg_slug: { $nin: [null, ""] } }, { slug: 1, wporg_slug: 1 }).sort({ name: 1 }).lean();
  res.json(
    await Promise.all(products.map(async (p) => ({ product: p.slug, ...(await fetchWporgStats(p.wporg_slug!, Number(parsed.data.days))) }))),
  );
});

adminRouter.get("/coupons", async (_req, res) => {
  const coupons = await Coupon.find().sort({ created_at: -1 }).lean();
  res.json(coupons);
});

// The plans a coupon can apply to: every product's active recurring plans. Coupons store plan slugs.
adminRouter.get("/coupons/plans", async (_req, res) => {
  const plans = await Plan.find({ billing_type: "recurring", status: "active" }).sort({ sort_order: 1 }).lean();
  const products = await Product.find({ _id: { $in: plans.map((p) => p.product_id) } }).lean();
  const nameById = new Map(products.map((p) => [p._id.toString(), p.name]));
  res.json(
    plans.map((p) => ({
      slug: p.slug,
      name: p.name,
      product: nameById.get(p.product_id.toString()) ?? "",
      ready: !!(p.ls_variant_monthly || p.ls_variant_yearly), // has a Lemon Squeezy variant to attach the code to
    })),
  );
});

const couponCreateSchema = z.object({
  code: z.string().min(1),
  type: z.enum(["percentage", "fixed_amount", "free_trial", "free_months"]),
  value: z.number().positive(),
  max_redemptions: z.number().int().positive().optional(),
  expires_at: z.string().datetime().optional(),
  applicable_plans: z.array(z.string().min(1)).optional(),
  // Required for free_trial/free_months — those need a Stripe coupon created
  // manually (trial/repeating-duration coupons aren't a simple percent/amount off).
  stripe_coupon_id: z.string().optional(),
  // Lemon Squeezy: a discount code already made in the LS dashboard. Unset → created from code/type/value.
  ls_discount_code: z.string().optional(),
});

/**
 * With Lemon Squeezy, the coupon is a discount code in the store: use one already made there, or create it,
 * limited to the applicable plans' variants (a buyer can also type the code straight into the LS checkout).
 */
async function createLemonSqueezyCoupon(
  data: z.infer<typeof couponCreateSchema>,
  applicablePlans: string[],
): Promise<{ code: string; id?: string } | { error: string }> {
  if (data.ls_discount_code) return { code: data.ls_discount_code.toUpperCase() };
  if (data.type === "free_trial") {
    return { error: "Lemon Squeezy discounts can't make a free trial; set a trial on the variant in Lemon Squeezy instead." };
  }

  const plans = await Plan.find({ slug: { $in: applicablePlans }, status: "active" }).lean();
  const variantIds = plans.flatMap((p) => [p.ls_variant_monthly, p.ls_variant_yearly]).filter((id): id is string => !!id);
  if (!variantIds.length) {
    return { error: "None of the chosen plans has a Lemon Squeezy variant id yet; set them in Admin → Products first." };
  }

  const code = data.code.toUpperCase();
  const common = { code, variantIds, maxRedemptions: data.max_redemptions, expiresAt: data.expires_at ? new Date(data.expires_at) : undefined };
  const id =
    data.type === "percentage"
      ? await createLsDiscount({ ...common, amountType: "percent", amount: data.value, duration: "once" })
      : data.type === "fixed_amount" // in the store currency's smallest unit (paise)
        ? await createLsDiscount({ ...common, amountType: "fixed", amount: Math.round(data.value * 100), duration: "once" })
        : await createLsDiscount({ ...common, amountType: "percent", amount: 100, duration: "repeating", durationInMonths: Math.round(data.value) });
  return { code, id };
}

adminRouter.post("/coupons", async (req, res) => {
  const parsed = couponCreateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: { code: "INVALID_INPUT", message: parsed.error.issues[0].message } });

  if (activeProviderName() === "lemonsqueezy") {
    const applicablePlans = parsed.data.applicable_plans ?? ["pro", "business"];
    if (await Coupon.exists({ code: parsed.data.code.toUpperCase() })) {
      return res.status(400).json({ error: { code: "DUPLICATE_CODE", message: "A coupon with that code already exists." } });
    }
    const created = await createLemonSqueezyCoupon(parsed.data, applicablePlans);
    if ("error" in created) return res.status(400).json({ error: { code: "UNSUPPORTED_COUPON", message: created.error } });
    const coupon = await Coupon.create({
      code: parsed.data.code.toUpperCase(),
      ls_discount_code: created.code,
      ls_discount_id: created.id,
      stripe_coupon_id: parsed.data.stripe_coupon_id,
      type: parsed.data.type,
      value: parsed.data.value,
      max_redemptions: parsed.data.max_redemptions,
      expires_at: parsed.data.expires_at ? new Date(parsed.data.expires_at) : undefined,
      applicable_plans: applicablePlans,
    });
    await audit({
      actorId: req.user!.id,
      action: "coupon.create",
      resource: "Coupon",
      resourceId: coupon._id.toString(),
      after: coupon.toObject() as unknown as Record<string, unknown>,
      ip: req.ip,
    });
    return res.status(201).json(coupon);
  }

  let stripeCouponId = parsed.data.stripe_coupon_id;
  if (!stripeCouponId) {
    if (parsed.data.type === "percentage") {
      const c = await stripe.coupons.create({ percent_off: parsed.data.value, duration: "once", name: parsed.data.code });
      stripeCouponId = c.id;
    } else if (parsed.data.type === "fixed_amount") {
      const c = await stripe.coupons.create({
        amount_off: Math.round(parsed.data.value * 100),
        currency: "usd",
        duration: "once",
        name: parsed.data.code,
      });
      stripeCouponId = c.id;
    } else {
      return res.status(400).json({
        error: { code: "MISSING_STRIPE_COUPON", message: "free_trial/free_months coupons require a stripe_coupon_id created in Stripe first." },
      });
    }
  }

  const coupon = await Coupon.create({
    code: parsed.data.code.toUpperCase(),
    stripe_coupon_id: stripeCouponId,
    type: parsed.data.type,
    value: parsed.data.value,
    max_redemptions: parsed.data.max_redemptions,
    expires_at: parsed.data.expires_at ? new Date(parsed.data.expires_at) : undefined,
    applicable_plans: parsed.data.applicable_plans ?? ["pro", "business"],
  });
  await audit({
    actorId: req.user!.id,
    action: "coupon.create",
    resource: "Coupon",
    resourceId: coupon._id.toString(),
    after: coupon.toObject() as unknown as Record<string, unknown>,
    ip: req.ip,
  });
  res.status(201).json(coupon);
});

adminRouter.post("/coupons/:id/disable", async (req, res) => {
  const coupon = await Coupon.findByIdAndUpdate(req.params.id, { status: "disabled" }, { new: true });
  if (!coupon) return res.status(404).json({ error: { code: "NOT_FOUND", message: "Coupon not found." } });
  // Otherwise the code would keep working when typed into the Lemon Squeezy checkout.
  if (coupon.ls_discount_id) {
    try {
      await deleteLsDiscount(coupon.ls_discount_id);
    } catch (err) {
      return res.status(502).json({
        error: { code: "PROVIDER_ERROR", message: `Disabled here, but couldn't delete it in Lemon Squeezy: ${(err as Error).message}` },
      });
    }
  }
  await audit({ actorId: req.user!.id, action: "coupon.disable", resource: "Coupon", resourceId: coupon._id.toString(), ip: req.ip });
  res.json(coupon);
});
