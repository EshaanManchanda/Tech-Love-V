import { Schema, model, Types } from "mongoose";

// One row per site running the Free plugin whose admin opted in to the usage ping
// (Certificate-Generator includes/Admin/usage-optin.php). An "optout" ping deletes the row.
export interface SiteInstallDoc {
  _id: Types.ObjectId;
  site_key: string; // normalizeSiteUrl(site_url): the upsert key
  site_url: string;
  site_name?: string;
  admin_email?: string;
  plugin_version?: string;
  wp_version?: string;
  php_version?: string;
  locale?: string;
  timezone?: string;
  multisite?: boolean;
  pro_active?: boolean;
  certificate_count?: number;
  integrations?: Record<string, boolean>;
  status: "active" | "deactivated";
  first_seen: Date;
  last_seen: Date;
}

const siteInstallSchema = new Schema<SiteInstallDoc>({
  site_key: { type: String, required: true, unique: true },
  site_url: { type: String, required: true },
  site_name: String,
  admin_email: String,
  plugin_version: String,
  wp_version: String,
  php_version: String,
  locale: String,
  timezone: String,
  multisite: Boolean,
  pro_active: Boolean,
  certificate_count: Number,
  integrations: { type: Map, of: Boolean },
  status: { type: String, enum: ["active", "deactivated"], default: "active" },
  first_seen: { type: Date, default: Date.now },
  last_seen: { type: Date, default: Date.now },
});

export const SiteInstall = model<SiteInstallDoc>("SiteInstall", siteInstallSchema);
