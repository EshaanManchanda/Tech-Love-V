import { Router } from "express";
import { z } from "zod";
import { SiteInstall } from "../models/SiteInstall.js";
import { normalizeSiteUrl } from "../services/licenseService.js";

export const sitesRouter = Router();

const str = (max: number) => z.string().max(max).optional();

const pingSchema = z.object({
  event: z.enum(["activated", "ping", "deactivated", "optout"]),
  site_url: z.string().url().max(500),
  site_name: str(200),
  // Not .email(): dev sites use admin@localhost and the like, and a 400 would silently drop the whole ping.
  admin_email: str(200),
  plugin_version: str(20),
  wp_version: str(20),
  php_version: str(30),
  locale: str(20),
  timezone: str(64),
  multisite: z.boolean().optional(),
  pro_active: z.boolean().optional(),
  certificate_count: z.number().int().min(0).optional(),
  integrations: z.record(z.string().max(30), z.boolean()).optional(),
});

// POST /api/sites/ping — the Free plugin's opt-in usage ping. Public, rate-limited in app.ts.
// The client IP is deliberately not stored.
sitesRouter.post("/ping", async (req, res) => {
  const parsed = pingSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ success: false, message: parsed.error.issues[0].message });

  const { event, ...data } = parsed.data;
  const site_key = normalizeSiteUrl(data.site_url);

  if (event === "optout") {
    await SiteInstall.deleteOne({ site_key });
    return res.json({ success: true });
  }

  await SiteInstall.updateOne(
    { site_key },
    {
      $set: { ...data, status: event === "deactivated" ? "deactivated" : "active", last_seen: new Date() },
      $setOnInsert: { first_seen: new Date() },
    },
    { upsert: true },
  );
  res.json({ success: true });
});
