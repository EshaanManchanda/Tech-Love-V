import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import mongoose from "mongoose";
import { beforeEach, describe, expect, it } from "vitest";
import { Product } from "../models/Product.js";
import { migrateZipsToGridfs } from "../scripts/migrate-zips-to-gridfs.js";

const dir = mkdtempSync(join(tmpdir(), "cg-migrate-"));
const freeZip = join(dir, "free.zip");
const proZip = join(dir, "pro.zip");
const freeBytes = Buffer.from("PK free plugin bytes");
writeFileSync(freeZip, freeBytes);
writeFileSync(proZip, "PK pro plugin bytes!!");

const gridFiles = () => mongoose.connection.db!.collection("plugin_zips.files");

beforeEach(async () => {
  await gridFiles().deleteMany({});
  await mongoose.connection.db!.collection("plugin_zips.chunks").deleteMany({});
  await Product.create({
    name: "Certificate Generator",
    slug: "certificate-generator",
    versions: [
      { version: "7.9.0", zip_filename: "free.zip", zip_path: freeZip, file_size: freeBytes.length, is_current: true },
      { version: "1.8.0", edition: "pro", zip_filename: "pro.zip", zip_path: proZip, file_size: 21, is_current: true },
      { version: "7.0.0", zip_filename: "old.zip", zip_path: join(dir, "gone.zip"), file_size: 5 },
    ],
  });
});

describe("migrate-zips-to-gridfs", () => {
  it("dry run reports what it would migrate and writes nothing", async () => {
    const report = await migrateZipsToGridfs({ apply: false });

    expect(report.rows.map((r) => [r.version, r.status])).toEqual([
      ["7.9.0", "would-migrate"],
      ["1.8.0", "would-migrate"],
      ["7.0.0", "missing-file"],
    ]);
    expect(report.totalBytes).toBe(freeBytes.length + 21);
    expect(await gridFiles().countDocuments()).toBe(0);
    const product = await Product.findOne({ slug: "certificate-generator" }).lean();
    expect(product!.versions.every((v) => !v.zip_file_id)).toBe(true);
  });

  it("--apply copies each ZIP into GridFS, keeps zip_path, and a second run changes nothing", async () => {
    const first = await migrateZipsToGridfs({ apply: true });
    expect(first.rows.filter((r) => r.status === "migrated")).toHaveLength(2);

    const product = await Product.findOne({ slug: "certificate-generator" }).lean();
    const free = product!.versions.find((v) => v.version === "7.9.0")!;
    expect(free.zip_file_id).toBeDefined();
    expect(free.zip_path).toBe(freeZip); // the VPS keeps serving from disk until cutover

    const chunks = await mongoose.connection.db!.collection("plugin_zips.chunks").find({ files_id: free.zip_file_id }).toArray();
    expect(Buffer.concat(chunks.map((c) => c.data.buffer)).equals(freeBytes)).toBe(true);

    const second = await migrateZipsToGridfs({ apply: true });
    expect(second.rows.filter((r) => r.status === "migrated")).toHaveLength(0);
    expect(second.rows.filter((r) => r.status === "already-migrated")).toHaveLength(2);
    expect(await gridFiles().countDocuments()).toBe(2);
  });

  it("leaves a version whose file is missing untouched", async () => {
    await migrateZipsToGridfs({ apply: true });
    const product = await Product.findOne({ slug: "certificate-generator" }).lean();
    expect(product!.versions.find((v) => v.version === "7.0.0")!.zip_file_id).toBeUndefined();
  });
});
