import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { SiteInstall } from "../models/SiteInstall.js";
import { User } from "../models/User.js";

const app = createApp();

const ping = (body: Record<string, unknown>) =>
  request(app).post("/api/sites/ping").send({ event: "ping", site_url: "https://www.School.example/", plugin_version: "7.10.0", ...body });

let adminAgent: ReturnType<typeof request.agent>;

beforeAll(async () => {
  adminAgent = request.agent(app);
  const email = `sitesadmin${Date.now()}@example.com`;
  const res = await adminAgent.post("/api/auth/register").send({ name: "Admin", email, password: "password123" });
  await User.updateOne({ _id: res.body._id }, { role: "admin" });
  await adminAgent.post("/api/auth/login").send({ email, password: "password123" });
});

describe("POST /api/sites/ping", () => {
  it("upserts one record per normalized site URL", async () => {
    expect((await ping({ event: "activated", integrations: { tutor: true } })).status).toBe(200);
    expect((await ping({ site_url: "http://school.example", plugin_version: "7.11.0" })).status).toBe(200);

    const rows = await SiteInstall.find({ site_key: "school.example" }).lean();
    expect(rows).toHaveLength(1);
    expect(rows[0].plugin_version).toBe("7.11.0");
    expect(rows[0].status).toBe("active");
  });

  it("marks deactivated, and optout deletes the record", async () => {
    await ping({ event: "activated" });
    await ping({ event: "deactivated" });
    expect((await SiteInstall.findOne({ site_key: "school.example" }))?.status).toBe("deactivated");

    await ping({ event: "optout" });
    expect(await SiteInstall.findOne({ site_key: "school.example" })).toBeNull();
  });

  it("rejects bad input", async () => {
    expect((await ping({ event: "nope" })).status).toBe(400);
    expect((await ping({ site_url: "not a url" })).status).toBe(400);
  });

  it("lists sites for admins only", async () => {
    await ping({ event: "activated", site_url: "https://listed.example" });
    expect((await request(app).get("/api/admin/sites")).status).toBe(401);
    const res = await adminAgent.get("/api/admin/sites");
    expect(res.status).toBe(200);
    expect(res.body.some((s: { site_key: string }) => s.site_key === "listed.example")).toBe(true);
  });
});
