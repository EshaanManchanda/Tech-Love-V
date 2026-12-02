/**
 * Imports past Lemon Squeezy orders and subscription invoices into Payments, so the sales report covers
 * the time before the webhook started recording them.
 *
 * - Dry run by default: lists what would be added or updated and writes nothing. Pass --apply to write.
 * - Idempotent: rows are keyed on the LS order/invoice id, so re-running only updates them.
 * - Read-only at Lemon Squeezy (GET requests only).
 * - Rollback: every row it adds is a Payment; the collection is new, so dropping it undoes the import.
 *
 * Usage: npm run backfill:payments [-- --apply]
 */
import "dotenv/config";
import { pathToFileURL } from "node:url";
import mongoose from "mongoose";
import { connectDb } from "../db.js";
import { Payment } from "../models/Payment.js";
import { lsApi } from "../services/payments/lemonsqueezy.provider.js";
import { mapLsPayment, recordLsPayment, type LsPaymentSource } from "../services/payments/lsPayments.js";

type Status = "would-add" | "would-update" | "unchanged" | "added" | "updated" | "skipped";
export interface BackfillRow {
  ref: string;
  status: Status;
  total?: number;
  currency?: string;
  email?: string;
  matchedUser: boolean;
  note?: string;
}

interface LsPage {
  data: { id: string; attributes: Record<string, unknown> }[];
  meta?: { page?: { lastPage?: number } };
}

async function* listAll(path: "/orders" | "/subscription-invoices") {
  for (let page = 1; ; page++) {
    const query = new URLSearchParams({
      "filter[store_id]": String(process.env.LEMONSQUEEZY_STORE_ID ?? ""),
      "page[size]": "100",
      "page[number]": String(page),
    });
    const body = await lsApi<LsPage>("GET", `${path}?${query}`);
    yield* body.data;
    if (page >= (body.meta?.page?.lastPage ?? 1) || body.data.length === 0) return;
  }
}

const SAME_KEYS = ["status", "total", "refunded_amount", "user_id", "product", "plan"] as const;

export async function backfillLsPayments({ apply }: { apply: boolean }) {
  const rows: BackfillRow[] = [];
  const sources: [LsPaymentSource, "/orders" | "/subscription-invoices"][] = [
    ["order", "/orders"],
    ["invoice", "/subscription-invoices"],
  ];
  for (const [source, path] of sources) {
    for await (const { id, attributes } of listAll(path)) {
      const ref = `${source}:${id}`;
      const mapped = await mapLsPayment(source, id, attributes);
      if ("skip" in mapped) {
        rows.push({ ref, status: "skipped", matchedUser: false, note: mapped.skip });
        continue;
      }
      const { fields } = mapped;
      const existing = await Payment.findOne({ provider_ref: ref }).lean();
      const changed = !existing || SAME_KEYS.some((key) => String(existing[key] ?? "") !== String(fields[key] ?? "") && fields[key] != null);
      const base = { ref, total: fields.total, currency: fields.currency, email: fields.customer_email, matchedUser: Boolean(fields.user_id ?? existing?.user_id) };
      if (!changed) {
        rows.push({ ...base, status: "unchanged" });
        continue;
      }
      if (apply) {
        await recordLsPayment(source, id, attributes);
        console.log(JSON.stringify({ audit: "backfill-ls-payments", ref, action: existing ? "updated" : "added", at: new Date().toISOString() }));
      }
      rows.push({ ...base, status: apply ? (existing ? "updated" : "added") : existing ? "would-update" : "would-add" });
    }
  }
  return rows;
}

async function main() {
  const apply = process.argv.includes("--apply");
  if (!process.env.LEMONSQUEEZY_API_KEY || !process.env.LEMONSQUEEZY_STORE_ID) throw new Error("Set LEMONSQUEEZY_API_KEY and LEMONSQUEEZY_STORE_ID.");
  await connectDb(process.env.MONGODB_URI ?? "mongodb://localhost:27017/certificate-license-platform");
  const rows = await backfillLsPayments({ apply });

  console.table(rows.map((r) => ({ ...r, amount: r.total === undefined ? "" : `${(r.total / 100).toFixed(2)} ${r.currency}` })));
  const counts = Object.fromEntries(["would-add", "would-update", "added", "updated", "unchanged", "skipped"].map((s) => [s, rows.filter((r) => r.status === s).length]));
  const unmatched = rows.filter((r) => r.status !== "skipped" && !r.matchedUser).length;
  console.log(apply ? "APPLIED." : "DRY RUN: nothing written. Re-run with --apply to import.", counts, { unmatchedUser: unmatched });
  if (unmatched > 0) console.warn("Payments with no matching user are still imported (customer email kept) and count toward totals.");

  await mongoose.disconnect();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
