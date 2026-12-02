import { Schema, model, Types } from "mongoose";

// Daily totals of plugin ZIP downloads (no IP, user or site is stored).
// `site` = the website's download buttons; `auto-update` = Pro's in-dashboard updater.
export interface DownloadStatDoc {
  _id: Types.ObjectId;
  date: string; // YYYY-MM-DD, UTC
  product: string;
  edition: "free" | "pro";
  version: string;
  source: "site" | "auto-update";
  count: number;
}

const downloadStatSchema = new Schema<DownloadStatDoc>({
  date: { type: String, required: true },
  product: { type: String, required: true },
  edition: { type: String, enum: ["free", "pro"], required: true },
  version: { type: String, required: true },
  source: { type: String, enum: ["site", "auto-update"], required: true },
  count: { type: Number, default: 0 },
});
downloadStatSchema.index({ date: 1, product: 1, edition: 1, version: 1, source: 1 }, { unique: true });

export const DownloadStat = model<DownloadStatDoc>("DownloadStat", downloadStatSchema);

export function recordDownload(key: Omit<DownloadStatDoc, "_id" | "date" | "count">) {
  const date = new Date().toISOString().slice(0, 10);
  return DownloadStat.updateOne({ date, ...key }, { $inc: { count: 1 } }, { upsert: true });
}
