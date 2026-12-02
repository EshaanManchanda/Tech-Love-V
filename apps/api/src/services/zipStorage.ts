import fs from "node:fs";
import type { Response } from "express";
import mongoose, { Types } from "mongoose";
import { logger } from "../logger.js";
import { recordDownload } from "../models/DownloadStat.js";
import type { ProductVersion } from "../models/Product.js";

// Plugin ZIPs live in MongoDB (GridFS), not on the API's disk: Render's disk is wiped on every deploy.
// ponytail: GridFS on Atlas M0 shares the 512 MB cap; move to object storage (R2/S3) if ZIPs outgrow it.
function bucket() {
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db!, { bucketName: "plugin_zips" });
}

export function saveZip(buffer: Buffer, filename: string): Promise<Types.ObjectId> {
  return new Promise((resolve, reject) => {
    const upload = bucket().openUploadStream(filename, { metadata: { contentType: "application/zip" } });
    upload.once("finish", () => resolve(upload.id as unknown as Types.ObjectId));
    upload.once("error", reject);
    upload.end(buffer);
  });
}

export async function deleteZip(id: Types.ObjectId): Promise<void> {
  await bucket().delete(id);
}

export interface DownloadCount {
  product: string;
  source: "site" | "auto-update";
}

/**
 * Sends a version's ZIP, or `notFound` as a 404. Versions uploaded before GridFS still serve from `zip_path`.
 * With `count`, a download that is about to be served is added to the daily DownloadStat totals.
 */
export async function sendZip(
  res: Response,
  version: Pick<ProductVersion, "zip_file_id" | "zip_path" | "zip_filename" | "version" | "edition">,
  notFound: object,
  count?: DownloadCount,
) {
  const file = version.zip_file_id ? (await bucket().find({ _id: version.zip_file_id }).toArray())[0] : undefined;
  const found = version.zip_file_id ? !!file : !!version.zip_path && (await fs.promises.access(version.zip_path).then(() => true, () => false));
  if (!found) return res.status(404).json(notFound);

  if (count) {
    // Stats must never break a download.
    await recordDownload({ ...count, edition: version.edition ?? "free", version: version.version }).catch((err) =>
      logger.error({ err }, "failed to record download"),
    );
  }

  if (!file) {
    return res.download(version.zip_path!, version.zip_filename, (err) => {
      if (err && !res.headersSent) res.status(404).json(notFound);
    });
  }
  res.attachment(version.zip_filename);
  res.type("application/zip");
  res.set("Content-Length", String(file.length));
  bucket()
    .openDownloadStream(file._id)
    .on("error", (err) => res.destroy(err))
    .pipe(res);
}
