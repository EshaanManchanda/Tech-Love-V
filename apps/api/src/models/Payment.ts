import { Schema, model, Types } from "mongoose";

// Money actually taken, one row per Lemon Squeezy order or subscription invoice.
// Amounts are integers in the smallest currency unit (paise), exactly as LS reports them.
// `kind`: order = first purchase; renewal = a later billing period; update = proration from a plan change.
export type PaymentKind = "order" | "renewal" | "update";
export type PaymentStatus = "paid" | "partially_refunded" | "refunded";

export interface PaymentDoc {
  _id: Types.ObjectId;
  provider: "lemonsqueezy";
  provider_ref: string; // "order:<id>" or "invoice:<id>", unique: redeliveries and backfills upsert
  provider_order_id?: string;
  provider_subscription_id?: string;
  kind: PaymentKind;
  user_id?: Types.ObjectId | null;
  customer_email?: string;
  customer_name?: string;
  product?: string | null;
  plan?: string | null;
  billing_cycle?: "monthly" | "yearly" | null;
  currency: string;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  refunded_amount: number;
  status: PaymentStatus;
  paid_at: Date;
  created_at: Date;
  updated_at: Date;
}

const paymentSchema = new Schema<PaymentDoc>({
  provider: { type: String, enum: ["lemonsqueezy"], default: "lemonsqueezy" },
  provider_ref: { type: String, required: true, unique: true },
  provider_order_id: String,
  provider_subscription_id: String,
  kind: { type: String, enum: ["order", "renewal", "update"], required: true },
  user_id: { type: Schema.Types.ObjectId, ref: "User", default: null },
  customer_email: String,
  customer_name: String,
  product: { type: String, default: null },
  plan: { type: String, default: null },
  billing_cycle: { type: String, enum: ["monthly", "yearly", null], default: null },
  currency: { type: String, required: true },
  subtotal: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  tax: { type: Number, default: 0 },
  total: { type: Number, required: true },
  refunded_amount: { type: Number, default: 0 },
  status: { type: String, enum: ["paid", "partially_refunded", "refunded"], required: true },
  paid_at: { type: Date, required: true },
  created_at: { type: Date, default: Date.now },
  updated_at: { type: Date, default: Date.now },
});
paymentSchema.index({ paid_at: -1 });
paymentSchema.index({ user_id: 1, paid_at: -1 });

export const Payment = model<PaymentDoc>("Payment", paymentSchema);
