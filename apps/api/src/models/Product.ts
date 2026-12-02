import { Schema, model, Types } from "mongoose";

export interface ProductVersion {
  _id: Types.ObjectId;
  version: string;
  edition: "free" | "pro";
  changelog?: string;
  zip_filename: string;
  /** GridFS file id (bucket "plugin_zips"); every upload since the move to Render has one. */
  zip_file_id?: Types.ObjectId;
  /** Legacy: absolute path on the old VPS disk, for versions uploaded before GridFS. */
  zip_path?: string;
  file_size: number;
  released_at: Date;
  is_current: boolean;
}

export interface ProductDoc {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  description?: string;
  tagline?: string;
  /** The Free plugin's WordPress.org slug, if listed there; powers the admin analytics WordPress.org card. */
  wporg_slug?: string;
  status: "active" | "archived";
  versions: ProductVersion[];
  created_at: Date;
}

const productVersionSchema = new Schema<ProductVersion>({
  version: { type: String, required: true },
  // Free and Pro ship as separate plugin zips; is_current is per edition.
  edition: { type: String, enum: ["free", "pro"], default: "free" },
  changelog: String,
  zip_filename: { type: String, required: true },
  zip_file_id: { type: Schema.Types.ObjectId },
  zip_path: String,
  file_size: { type: Number, required: true },
  released_at: { type: Date, default: Date.now },
  is_current: { type: Boolean, default: false },
});

const productSchema = new Schema<ProductDoc>({
  name: { type: String, required: true },
  slug: { type: String, required: true, unique: true },
  description: String,
  tagline: String,
  wporg_slug: String,
  status: { type: String, enum: ["active", "archived"], default: "active" },
  versions: { type: [productVersionSchema], default: [] },
  created_at: { type: Date, default: Date.now },
});

export const Product = model<ProductDoc>("Product", productSchema);
