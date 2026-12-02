import request from "supertest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { Product } from "../models/Product.js";
import { User } from "../models/User.js";
import { clearWporgCache } from "../services/wporgStats.js";

const app = createApp();

// One login per file: /api/auth/login allows 5 per minute.
let admin: ReturnType<typeof request.agent>;
beforeAll(async () => {
  admin = await loginAdmin();
});

async function loginAdmin() {
  const agent = request.agent(app);
  const email = `wp${Date.now()}${Math.random()}@example.com`;
  const res = await agent.post("/api/auth/register").send({ name: "A", email, password: "password123" });
  await User.updateOne({ _id: res.body._id }, { role: "admin" });
  await agent.post("/api/auth/login").send({ email, password: "password123" });
  return agent;
}

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

/** Stands in for api.wordpress.org: the plugin-info and daily-downloads endpoints. */
function stubWporg(info: unknown, downloads: unknown = {}) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes("/plugins/info/")) return json(info);
    if (url.includes("/stats/plugin/")) return json(downloads);
    throw new Error(`unexpected fetch ${url}`);
  });
}

beforeEach(() => clearWporgCache());
afterEach(() => vi.restoreAllMocks());

describe("Product.wporg_slug", () => {
  it("can be set, is validated, and is cleared with an empty string", async () => {
    const product = await admin.post("/api/admin/products").send({ name: "CG", slug: "cg-wporg" });

    expect((await admin.patch(`/api/admin/products/${product.body._id}`).send({ wporg_slug: "Bad Slug!" })).status).toBe(400);
    expect((await admin.patch(`/api/admin/products/${product.body._id}`).send({ wporg_slug: "certificate-generator" })).body.wporg_slug).toBe("certificate-generator");

    await admin.patch(`/api/admin/products/${product.body._id}`).send({ wporg_slug: "" });
    expect((await Product.findById(product.body._id).lean())!.wporg_slug).toBeUndefined();
  });
});

describe("GET /api/admin/analytics/wporg", () => {
  it("returns WordPress.org stats and daily downloads for each product that has a slug", async () => {
    await Product.create({ name: "CG", slug: "certificate-generator", wporg_slug: "cg-free" });
    await Product.create({ name: "No listing", slug: "unlisted" });
    stubWporg(
      { slug: "cg-free", version: "7.9.4", active_installs: 2000, downloaded: 45678, rating: 96, num_ratings: 31 },
      { "2026-12-01": "40", "2026-11-30": "35" },
    );

    const res = await admin.get("/api/admin/analytics/wporg?days=30");
    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      {
        product: "certificate-generator",
        slug: "cg-free",
        version: "7.9.4",
        active_installs: 2000,
        downloaded: 45678,
        rating: 96,
        num_ratings: 31,
        daily: [
          { date: "2026-11-30", count: 35 },
          { date: "2026-12-01", count: 40 },
        ],
      },
    ]);
  });

  it("caches WordPress.org responses instead of refetching on every page load", async () => {
    await Product.create({ name: "CG", slug: "certificate-generator", wporg_slug: "cg-free" });
    const fetchSpy = stubWporg({ version: "1", active_installs: 10, downloaded: 1, rating: 0, num_ratings: 0 });

    await admin.get("/api/admin/analytics/wporg?days=30");
    await admin.get("/api/admin/analytics/wporg?days=30");
    expect(fetchSpy).toHaveBeenCalledTimes(2); // one info + one stats call, then served from cache
  });

  it("reports a slug WordPress.org doesn't know, without failing the page", async () => {
    await Product.create({ name: "CG", slug: "certificate-generator", wporg_slug: "nope" });
    stubWporg({ error: "Plugin not found." });

    const res = await admin.get("/api/admin/analytics/wporg?days=30");
    expect(res.status).toBe(200);
    expect(res.body).toEqual([{ product: "certificate-generator", slug: "nope", error: "Plugin not found." }]);
  });

  it("reports WordPress.org being unreachable, without failing the page", async () => {
    await Product.create({ name: "CG", slug: "certificate-generator", wporg_slug: "cg-free" });
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));

    const res = await admin.get("/api/admin/analytics/wporg?days=30");
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ slug: "cg-free", error: expect.stringContaining("WordPress.org") });
  });

  it("rejects an unsupported range", async () => {
    expect((await admin.get("/api/admin/analytics/wporg?days=1000")).status).toBe(400);
  });
});
