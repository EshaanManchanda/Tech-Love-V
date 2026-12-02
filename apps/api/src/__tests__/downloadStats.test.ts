import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { DownloadStat } from "../models/DownloadStat.js";
import { License } from "../models/License.js";
import { Product } from "../models/Product.js";
import { User } from "../models/User.js";

const app = createApp();
const dir = mkdtempSync(join(tmpdir(), "cg-stats-"));
const freeZip = join(dir, "free.zip");
const proZip = join(dir, "pro.zip");
writeFileSync(freeZip, "PK free");
writeFileSync(proZip, "PK pro");
const today = () => new Date().toISOString().slice(0, 10);

beforeEach(async () => {
  await Product.create({
    name: "Certificate Generator",
    slug: "certificate-generator",
    versions: [
      { version: "7.9.4", zip_filename: "free.zip", zip_path: freeZip, file_size: 7, is_current: true },
      { version: "1.8.0", edition: "pro", zip_filename: "pro.zip", zip_path: proZip, file_size: 6, is_current: true },
    ],
  });
  await Product.create({
    name: "Dynamic Tags",
    slug: "dynamic-tags",
    versions: [{ version: "4.0.0", zip_filename: "gone.zip", zip_path: "/nonexistent/gone.zip", file_size: 1, is_current: true }],
  });
});

describe("plugin download counting", () => {
  it("counts each Free download from the site per day, product, edition and version", async () => {
    expect((await request(app).get("/api/downloads/plugin?product=certificate-generator")).status).toBe(200);
    expect((await request(app).get("/api/downloads/plugin?product=certificate-generator")).status).toBe(200);

    const rows = await DownloadStat.find().lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ date: today(), product: "certificate-generator", edition: "free", version: "7.9.4", source: "site", count: 2 });
  });

  it("does not count a download whose file is missing", async () => {
    expect((await request(app).get("/api/downloads/plugin?product=dynamic-tags")).status).toBe(404);
    expect(await DownloadStat.countDocuments()).toBe(0);
  });

  it("does not count a Pro download refused for lack of a license", async () => {
    const agent = request.agent(app);
    await agent.post("/api/auth/register").send({ name: "U", email: `u${Date.now()}@example.com`, password: "password123" });
    expect((await agent.get("/api/downloads/plugin?product=certificate-generator&edition=pro")).status).toBe(403);
    expect(await DownloadStat.countDocuments()).toBe(0);
  });

  it("counts a Pro auto-update download under the auto-update source", async () => {
    const user = await User.create({ name: "U", email: `p${Date.now()}@example.com`, password_hash: "x", role: "customer" });
    const license = await License.create({ license_key: `PRO-STAT-${Date.now()}`, user_id: user._id, plan: "pro", activation_limit: 1, expires_at: "2099-01-01" });
    await request(app).post("/api/payments/activate-remote").send({ license_key: license.license_key, site_url: "https://a.example.com" });
    const check = await request(app).post("/api/payments/update-check").send({ license_key: license.license_key, site_url: "https://a.example.com" });
    const url = new URL(check.body.package);

    expect((await request(app).get(url.pathname + url.search)).status).toBe(200);

    const rows = await DownloadStat.find().lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ product: "certificate-generator", edition: "pro", version: "1.8.0", source: "auto-update", count: 1 });
  });
});
