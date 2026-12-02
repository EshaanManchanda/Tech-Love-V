import { Payment } from "../models/Payment.js";

// Real money from recorded Payments (paise). Gross = what customers paid, tax included;
// net = gross − refunds. Lemon Squeezy's fees aren't in the data, so they aren't subtracted.

const DAY = 86_400_000;
export const SALES_RANGES = ["30", "90", "365", "all"] as const;
export type SalesRange = (typeof SALES_RANGES)[number];

const money = {
  gross: { $sum: "$total" },
  refunds: { $sum: "$refunded_amount" },
  tax: { $sum: "$tax" },
  discount: { $sum: "$discount" },
  count: { $sum: 1 },
};

/** Day ranges get every day, so the chart shows quiet days as gaps rather than skipping them. */
function zeroFill(range: SalesRange, rows: { _id: string; gross: number; refunds: number }[]) {
  if (range !== "30" && range !== "90") return rows;
  const byDate = new Map(rows.map((r) => [r._id, r]));
  const days = Number(range);
  return Array.from({ length: days }, (_, i) => {
    const date = new Date(Date.now() - (days - 1 - i) * DAY).toISOString().slice(0, 10);
    return byDate.get(date) ?? { _id: date, gross: 0, refunds: 0 };
  });
}

export async function buildSalesReport(range: SalesRange) {
  const from = range === "all" ? null : new Date(Date.now() - (Number(range) - 1) * DAY);
  if (from) from.setUTCHours(0, 0, 0, 0);
  const dateMatch = from ? { paid_at: { $gte: from } } : {};

  // A store charges in one currency; anything in another is counted separately, never added in.
  const currencies = await Payment.aggregate<{ _id: string; count: number }>([{ $match: dateMatch }, { $group: { _id: "$currency", count: { $sum: 1 } } }, { $sort: { count: -1 } }]);
  const currency = currencies[0]?._id ?? "inr";
  const match = { ...dateMatch, currency };
  // Up to 90 days reads well per day; a year or more per month.
  const format = range === "30" || range === "90" ? "%Y-%m-%d" : "%Y-%m";

  const [totalsRows, kindRows, series, breakdown, recent] = await Promise.all([
    Payment.aggregate([{ $match: match }, { $group: { _id: null, ...money } }]),
    Payment.aggregate<{ _id: string; count: number }>([{ $match: match }, { $group: { _id: "$kind", count: { $sum: 1 } } }]),
    Payment.aggregate<{ _id: string; gross: number; refunds: number }>([
      { $match: match },
      { $group: { _id: { $dateToString: { format, date: "$paid_at" } }, gross: { $sum: "$total" }, refunds: { $sum: "$refunded_amount" } } },
      { $sort: { _id: 1 } },
    ]),
    Payment.aggregate<{ _id: { product: string | null; plan: string | null; cycle: string | null }; gross: number; refunds: number; count: number }>([
      { $match: match },
      { $group: { _id: { product: "$product", plan: "$plan", cycle: "$billing_cycle" }, gross: { $sum: "$total" }, refunds: { $sum: "$refunded_amount" }, count: { $sum: 1 } } },
      { $sort: { gross: -1 } },
    ]),
    Payment.find(match).sort({ paid_at: -1 }).limit(20).populate("user_id", "name email").lean(),
  ]);

  const t = totalsRows[0] ?? { gross: 0, refunds: 0, tax: 0, discount: 0, count: 0 };
  const kinds = Object.fromEntries(kindRows.map((k) => [k._id, k.count]));
  return {
    range,
    currency,
    other_currency_payments: currencies.slice(1).reduce((sum, c) => sum + c.count, 0),
    totals: {
      gross: t.gross,
      refunds: t.refunds,
      net: t.gross - t.refunds,
      tax: t.tax,
      discount: t.discount,
      payments: t.count,
      orders: kinds.order ?? 0,
      renewals: kinds.renewal ?? 0,
      average_order: t.count > 0 ? Math.round(t.gross / t.count) : 0,
    },
    series: zeroFill(range, series).map((s) => ({ period: s._id, gross: s.gross, refunds: s.refunds, net: s.gross - s.refunds })),
    breakdown: breakdown.map((b) => ({ ...b._id, count: b.count, gross: b.gross, refunds: b.refunds, net: b.gross - b.refunds })),
    recent: recent.map((p) => ({
      id: p._id.toString(),
      paid_at: p.paid_at,
      kind: p.kind,
      status: p.status,
      product: p.product,
      plan: p.plan,
      total: p.total,
      refunded_amount: p.refunded_amount,
      customer: p.user_id && typeof p.user_id === "object" && "email" in p.user_id ? { id: String(p.user_id._id), name: (p.user_id as { name?: string }).name, email: (p.user_id as { email: string }).email } : null,
      customer_email: p.customer_email,
    })),
  };
}
