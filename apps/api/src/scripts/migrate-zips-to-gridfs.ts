/**
 * One-off migration for the move to Render: copies every product version's ZIP from the old VPS disk
 * (`zip_path`) into GridFS (`zip_file_id`). Run it ON THE VPS, where the files are, against production Mongo.
 *
 * - Dry run by default: prints what it would do and writes nothing. Pass --apply to write.
 * - Idempotent: versions that already have zip_file_id are skipped, so it is safe to re-run.
 * - Keeps zip_path, so the VPS keeps serving downloads until DNS moves to Render.
 *
 * Usage: npm run migrate:zips [-- --apply]
 */
import "dotenv/config";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import mongoose from "mongoose";
import { connectDb } from "../db.js";
import { Product } from "../models/Product.js";
import { deleteZip, saveZip } from "../services/zipStorage.js";

const ATLAS_M0_BYTES = 512 * 1024 * 1024;

type Status = "would-migrate" | "migrated" | "already-migrated" | "missing-file";
export interface MigrateRow {
  slug: string;
  version: string;
  edition: string;
  bytes: number;
  status: Status;
}

export async function migrateZipsToGridfs({ apply }: { apply: boolean }) {
  const rows: MigrateRow[] = [];
  for (const product of await Product.find().lean()) {
    for (const v of product.versions ?? []) {
      const row = { slug: product.slug, version: v.version, edition: v.edition ?? "free", bytes: 0 };
      if (v.zip_file_id) {
        rows.push({ ...row, status: "already-migrated" });
        continue;
      }
      if (!v.zip_path || !fs.existsSync(v.zip_path)) {
        rows.push({ ...row, status: "missing-file" });
        continue;
      }
      const bytes = fs.statSync(v.zip_path).size;
      if (!apply) {
        rows.push({ ...row, bytes, status: "would-migrate" });
        continue;
      }

      const fileId = await saveZip(fs.readFileSync(v.zip_path), v.zip_filename);
      // Only set it if still unset, so a concurrent run can't attach a second copy.
      const res = await Product.updateOne(
        { _id: product._id },
        { $set: { "versions.$[v].zip_file_id": fileId } },
        { arrayFilters: [{ "v._id": v._id, "v.zip_file_id": { $exists: false } }] },
      );
      if (res.modifiedCount === 0) {
        await deleteZip(fileId);
        rows.push({ ...row, status: "already-migrated" });
      } else {
        rows.push({ ...row, bytes, status: "migrated" });
      }
    }
  }
  return { rows, totalBytes: rows.reduce((sum, r) => sum + r.bytes, 0) };
}

async function main() {
  const apply = process.argv.includes("--apply");
  await connectDb(process.env.MONGODB_URI ?? "mongodb://localhost:27017/certificate-license-platform");
  const { rows, totalBytes } = await migrateZipsToGridfs({ apply });

  console.table(rows.map((r) => ({ ...r, MB: (r.bytes / 1048576).toFixed(2) })));
  const counts = Object.fromEntries(["would-migrate", "migrated", "already-migrated", "missing-file"].map((s) => [s, rows.filter((r) => r.status === s).length]));
  console.log(apply ? "APPLIED." : "DRY RUN: nothing written. Re-run with --apply to migrate.", counts);
  console.log(`ZIP data ${apply ? "copied" : "to copy"}: ${(totalBytes / 1048576).toFixed(1)} MB (Atlas M0 cap is ${ATLAS_M0_BYTES / 1048576} MB for the whole database).`);
  if (counts["missing-file"] > 0) console.warn("Some versions have no file on this disk. Those stay un-migrated; re-upload them in Admin > Products if they still matter.");

  await mongoose.disconnect();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
