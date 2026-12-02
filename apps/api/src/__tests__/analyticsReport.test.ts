import { Types } from "mongoose";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { Activation } from "../models/Activation.js";
import { DownloadStat } from "../models/DownloadStat.js";
import { SiteInstall } from "../models/SiteInstall.js";
import { User } from "../models/User.js";

const app = createApp();
const DAY = 86_400_000;
const dayStr = (daysAgo: number) => new Date(Date.now() - daysAgo * DAY).toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);

async function agentWithRole(role: "admin" | "customer") {
  const agent = request.agent(app);
  const email = `${role}${Date.now()}${Math.random()}@example.com`.toLowerCase();
  const res = await agent.post("/api/auth/register").send({ name: role, email, password: "password123" });
  await User.updateOne({ _id: res.body._id }, { role });
  await agent.post("/api/auth/login").send({ email, password: "password123" });
  return agent;
}

// Log in once per file: /api/auth/login allows 5 per minute, and a rate-limited login would leave
// the agent with only its registration (customer) cookie.
let admin: ReturnType<typeof request.agent>;
let customer: ReturnType<typeof request.agent>;
beforeAll(async () => {
  admin = await agentWithRole("admin");
  customer = await agentWithRole("customer");
  expect((await admin.get("/api/auth/me")).body.role).toBe("admin");
});

const stat = (date: string, edition: "free" | "pro", source: "site" | "auto-update", count: number, version = "7.9.4") =>
  ({ date, product: "certificate-generator", edition, version, source, count });

describe("GET /api/admin/analytics/report", () => {
  it("returns zero-filled daily series and zero totals when there is no data", async () => {
    const res = await admin.get("/api/admin/analytics/report?days=7");

    expect(res.status).toBe(200);
    expect(res.body.downloads.daily).toHaveLength(7);
    expect(res.body.downloads.daily[0].date).toBe(dayStr(6));
    expect(res.body.downloads.daily[6]).toEqual({ date: dayStr(0), free: 0, pro: 0, autoUpdate: 0 });
    expect(res.body.downloads.totals).toEqual({ free: 0, pro: 0, autoUpdate: 0, all: 0 });
    expect(res.body.installs.newDaily).toHaveLength(7);
    expect(res.body.installs.activeNow).toBe(0);
    expect(res.body.activations).toMatchObject({ activeTotal: 0 });
    expect(res.body.activations.newDaily.every((d: { count: number }) => d.count === 0)).toBe(true);
  });

  it("sums downloads by day and source, including the first day of the range but not the day before", async () => {
    await DownloadStat.create([
      stat(dayStr(0), "free", "site", 3),
      stat(dayStr(0), "pro", "site", 1, "1.8.0"),
      stat(dayStr(0), "pro", "auto-update", 4, "1.8.0"),
      stat(dayStr(6), "free", "site", 2, "7.9.3"), // first day of a 7-day range
      stat(dayStr(7), "free", "site", 100), // outside the range
    ]);

    const res = await admin.get("/api/admin/analytics/report?days=7");
    const { daily, totals, byVersion } = res.body.downloads;
    expect(daily[6]).toEqual({ date: dayStr(0), free: 3, pro: 1, autoUpdate: 4 });
    expect(daily[0]).toEqual({ date: dayStr(6), free: 2, pro: 0, autoUpdate: 0 });
    expect(totals).toEqual({ free: 5, pro: 1, autoUpdate: 4, all: 10 });
    expect(byVersion[0]).toEqual({ product: "certificate-generator", edition: "pro", version: "1.8.0", count: 5 });
  });

  it("counts Free installs: new per day, active only if pinged in the last 14 days, and current breakdowns", async () => {
    const site = (key: string, extra: object) => ({ site_key: key, site_url: `https://${key}`, ...extra });
    await SiteInstall.create([
      site("a.test", { first_seen: daysAgo(0), last_seen: daysAgo(0), plugin_version: "7.9.4", wp_version: "6.7", php_version: "8.2", pro_active: true, integrations: { learndash: true, tutor: false } }),
      site("b.test", { first_seen: daysAgo(2), last_seen: daysAgo(13), plugin_version: "7.9.4", wp_version: "6.6", php_version: "8.1", pro_active: false, integrations: { learndash: true } }),
      site("c.test", { first_seen: daysAgo(40), last_seen: daysAgo(20), plugin_version: "7.8.0" }), // stale: not active
      site("d.test", { first_seen: daysAgo(3), last_seen: daysAgo(1), status: "deactivated", plugin_version: "7.9.0" }),
    ]);

    const res = await admin.get("/api/admin/analytics/report?days=7");
    const { installs } = res.body;
    expect(installs.activeNow).toBe(2);
    expect(installs.totalOptedIn).toBe(4);
    expect(installs.newDaily.find((d: { date: string }) => d.date === dayStr(0)).count).toBe(1);
    expect(installs.newDaily.reduce((s: number, d: { count: number }) => s + d.count, 0)).toBe(3); // c is older than the range
    expect(installs.deactivatedDaily.find((d: { date: string }) => d.date === dayStr(1)).count).toBe(1);
    expect(installs.byPluginVersion).toEqual([{ key: "7.9.4", count: 2 }]);
    expect(installs.byPhpVersion).toEqual(expect.arrayContaining([{ key: "8.2", count: 1 }, { key: "8.1", count: 1 }]));
    expect(installs.proActive).toEqual({ yes: 1, no: 1 });
    expect(installs.integrations).toEqual([{ key: "learndash", count: 2 }]);
  });

  it("counts new Pro activations per day and the current total", async () => {
    const license_id = new Types.ObjectId();
    await Activation.create([
      { license_id, site_url: "https://x.test", activated_at: daysAgo(0) },
      { license_id, site_url: "https://y.test", activated_at: daysAgo(0) },
      { license_id, site_url: "https://z.test", activated_at: daysAgo(60) },
    ]);

    const res = await admin.get("/api/admin/analytics/report?days=30");
    expect(res.body.activations.activeTotal).toBe(3);
    expect(res.body.activations.newDaily).toHaveLength(30);
    expect(res.body.activations.newDaily.at(-1)).toEqual({ date: dayStr(0), count: 2 });
  });

  it("rejects a range other than 7, 30 or 90 days", async () => {
    expect((await admin.get("/api/admin/analytics/report?days=5")).status).toBe(400);
    expect((await admin.get("/api/admin/analytics/report?days=abc")).status).toBe(400);
  });

  it("is admin-only", async () => {
    expect((await customer.get("/api/admin/analytics/report?days=7")).status).toBe(403);
    expect((await request(app).get("/api/admin/analytics/report?days=7")).status).toBe(401);
  });
});
