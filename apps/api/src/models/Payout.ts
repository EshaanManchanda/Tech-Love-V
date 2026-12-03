import { Schema, model, Types } from "mongoose";

// A payout received from Lemon Squeezy (the merchant of record). For GST this is your own supply:
// a service to a company outside India. LS has no payouts API, so each one is entered by hand from the
// LS payout ("reverse") invoice and the bank's credit advice / FIRC.
export interface PayoutDoc {
  _id: Types.ObjectId;
  provider: "lemonsqueezy";
  reference: string; // LS payout / reverse-invoice number
  payout_date: string; // YYYY-MM-DD
  currency: string; // what LS paid in, e.g. USD
  amount: number; // minor units of `currency`
  inr_taxable_value: number; // paise: the INR value your CA uses for the return
  inr_realised: number | null; // paise actually credited by the bank
  realised_on: string | null; // YYYY-MM-DD
  bank_reference: string | null; // FIRC / e-BRC / bank credit reference
  export_invoice_number: string | null; // your own invoice to LS, once you're registered
  notes: string | null;
  created_by: Types.ObjectId;
  created_at: Date;
  updated_at: Date;
}

const payoutSchema = new Schema<PayoutDoc>(
  {
    provider: { type: String, enum: ["lemonsqueezy"], default: "lemonsqueezy" },
    reference: { type: String, required: true, unique: true },
    payout_date: { type: String, required: true, index: true },
    currency: { type: String, required: true },
    amount: { type: Number, required: true },
    inr_taxable_value: { type: Number, required: true },
    inr_realised: { type: Number, default: null },
    realised_on: { type: String, default: null },
    bank_reference: { type: String, default: null },
    export_invoice_number: { type: String, default: null },
    notes: { type: String, default: null },
    created_by: { type: Schema.Types.ObjectId, ref: "User", required: true },
  },
  { timestamps: { createdAt: "created_at", updatedAt: "updated_at" } },
);
// An invoice number may be used once (Rule 46: unique serial). Unset ones don't collide.
payoutSchema.index({ export_invoice_number: 1 }, { unique: true, partialFilterExpression: { export_invoice_number: { $type: "string" } } });

export const Payout = model<PayoutDoc>("Payout", payoutSchema);
