import { Types } from "mongoose";
import { planForPriceId } from "../../config/plans.js";
import { Payment, type PaymentDoc, type PaymentKind, type PaymentStatus } from "../../models/Payment.js";
import { Subscription } from "../../models/Subscription.js";
import { User } from "../../models/User.js";

// Turns a Lemon Squeezy order or subscription invoice into a Payment row. Shared by the webhook
// and the backfill script, so both record the same thing. Fields we can't match stay null.

export type LsPaymentSource = "order" | "invoice";
type Attrs = Record<string, unknown>;
export type PaymentFields = Omit<PaymentDoc, "_id" | "created_at" | "updated_at">;
export type MapResult = { fields: PaymentFields } | { skip: string };

const int = (value: unknown) => (Number.isFinite(Number(value)) ? Math.round(Number(value)) : 0);

function statusOf(attrs: Attrs): PaymentStatus | null {
  if (attrs.refunded === true || attrs.status === "refunded") return "refunded";
  if (attrs.status === "partial_refund" || int(attrs.refunded_amount) > 0) return "partially_refunded";
  if (attrs.status === "paid") return "paid";
  return null; // pending, failed, void: no money taken
}

function kindOf(source: LsPaymentSource, attrs: Attrs): PaymentKind | null {
  if (source === "order") return "order";
  if (attrs.billing_reason === "renewal") return "renewal";
  if (attrs.billing_reason === "updated") return "update";
  return null; // "initial": the first invoice is the order, already counted
}

export async function mapLsPayment(source: LsPaymentSource, id: string, attrs: Attrs, custom: Record<string, string> = {}): Promise<MapResult> {
  const kind = kindOf(source, attrs);
  if (!kind) return { skip: `billing_reason ${String(attrs.billing_reason ?? "missing")}` };
  const status = statusOf(attrs);
  if (!status) return { skip: `status ${String(attrs.status ?? "missing")}` };
  if (attrs.total === undefined || !attrs.currency) return { skip: "no amount" };

  const subscription =
    source === "order"
      ? await Subscription.findOne({ provider: "lemonsqueezy", provider_order_id: id }).lean()
      : await Subscription.findOne({ provider_subscription_id: String(attrs.subscription_id) }).lean();

  const email = typeof attrs.user_email === "string" ? attrs.user_email.toLowerCase() : undefined;
  let userId: Types.ObjectId | null = null;
  if (custom.user_id && Types.ObjectId.isValid(custom.user_id) && (await User.exists({ _id: custom.user_id }))) {
    userId = new Types.ObjectId(custom.user_id);
  } else if (subscription) {
    userId = subscription.user_id;
  } else if (email) {
    const found = await User.findOne({ email }, { _id: 1 });
    userId = found ? new Types.ObjectId(String(found._id)) : null;
  }

  const firstItem = (attrs.first_order_item ?? {}) as Attrs;
  const fromVariant = firstItem.variant_id ? await planForPriceId(String(firstItem.variant_id)) : null;
  const target =
    custom.product && custom.plan
      ? { product: custom.product, plan: custom.plan }
      : subscription
        ? { product: subscription.product ?? null, plan: subscription.plan }
        : fromVariant;
  const cycle = custom.cycle === "monthly" || custom.cycle === "yearly" ? custom.cycle : (subscription?.billing_cycle ?? fromVariant?.cycle ?? null);

  return {
    fields: {
      provider: "lemonsqueezy",
      provider_ref: `${source}:${id}`,
      provider_order_id: source === "order" ? id : subscription?.provider_order_id,
      provider_subscription_id: source === "invoice" ? String(attrs.subscription_id) : subscription?.provider_subscription_id,
      kind,
      user_id: userId,
      customer_email: email,
      customer_name: typeof attrs.user_name === "string" ? attrs.user_name : undefined,
      product: target?.product ?? null,
      plan: target?.plan ?? null,
      billing_cycle: cycle,
      currency: String(attrs.currency).toLowerCase(),
      subtotal: int(attrs.subtotal),
      discount: int(attrs.discount_total),
      tax: int(attrs.tax),
      total: int(attrs.total),
      refunded_amount: int(attrs.refunded_amount),
      status,
      paid_at: new Date(String(attrs.created_at ?? new Date().toISOString())),
    },
  };
}

/** Idempotent: the same order/invoice always lands on the same row (unique provider_ref). */
export async function recordLsPayment(source: LsPaymentSource, id: string, attrs: Attrs, custom: Record<string, string> = {}): Promise<MapResult> {
  const result = await mapLsPayment(source, id, attrs, custom);
  if ("fields" in result) {
    // A later event that matches less (e.g. a refund without custom_data) mustn't erase what an earlier one matched.
    const $set: Record<string, unknown> = { updated_at: new Date() };
    const $setOnInsert: Record<string, unknown> = { created_at: new Date() };
    for (const [key, value] of Object.entries(result.fields)) {
      if (value === null || value === undefined) $setOnInsert[key] = value ?? null;
      else $set[key] = value;
    }
    await Payment.updateOne({ provider_ref: result.fields.provider_ref }, { $set, $setOnInsert }, { upsert: true });
  }
  return result;
}
