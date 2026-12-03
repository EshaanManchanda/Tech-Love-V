import { Schema, model, Types } from "mongoose";
import { DEFAULT_THRESHOLD_PAISE } from "../services/gst.js";

// One document (key "gst"): the business's own GST details. Everything starts blank: the owner or
// their CA fills it in. Nothing here is guessed.
export interface TaxSettingsDoc {
  _id: Types.ObjectId;
  key: "gst";
  legal_name: string | null;
  address: string | null;
  state_code: string | null; // where the business is registered (or will be)
  gstin: string | null;
  registered_on: string | null; // YYYY-MM-DD
  sac_code: string | null;
  rate_percent: number | null;
  prices_include_gst: boolean;
  threshold_paise: number;
  luts: { financial_year: string; arn: string }[];
  updated_at: Date;
}

const taxSettingsSchema = new Schema<TaxSettingsDoc>({
  key: { type: String, enum: ["gst"], required: true, unique: true },
  legal_name: { type: String, default: null },
  address: { type: String, default: null },
  state_code: { type: String, default: null },
  gstin: { type: String, default: null },
  registered_on: { type: String, default: null },
  sac_code: { type: String, default: null },
  rate_percent: { type: Number, default: null },
  prices_include_gst: { type: Boolean, default: false },
  threshold_paise: { type: Number, default: DEFAULT_THRESHOLD_PAISE },
  luts: { type: [{ financial_year: String, arn: String, _id: false }], default: [] },
  updated_at: { type: Date, default: Date.now },
});

export const TaxSettings = model<TaxSettingsDoc>("TaxSettings", taxSettingsSchema);

export async function getTaxSettings() {
  return TaxSettings.findOneAndUpdate({ key: "gst" }, { $setOnInsert: { key: "gst" } }, { upsert: true, new: true, setDefaultsOnInsert: true }).lean();
}
