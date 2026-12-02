import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { Activation } from "../models/Activation.js";
import { License } from "../models/License.js";
import { Payment } from "../models/Payment.js";
import { Product } from "../models/Product.js";
import { User } from "../models/User.js";
import { csvCell } from "../services/listQuery.js";

const app = createApp();
const DAY = 86_400_000;
const isoDate = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);

async function agentWithRole(role: "admin" | "customer") {
  const agent = request.agent(app);
  const email = `${role}${Date.now()}${Math.random()}@example.com`.toLowerCase();
  const res = await agent.post("/api/auth/register").send({ name: role, email, password: "password123" });
  await User.updateOne({ _id: res.body._id }, { role });
  await agent.post("/api/auth/login").send({ email, password: "password123" });
  return agent;
}

// One login per file: /api/auth/login allows 5 per minute. The cookie outlives the per-test wipe (role is in the token).
let admin: ReturnType<typeof request.agent>;
let customer: ReturnType<typeof request.agent>;
beforeAll(async () => {
  admin = await agentWithRole("admin");
  customer = await agentWithRole("customer");
  expect((await admin.get("/api/auth/me")).body.role).toBe("admin");
});

const makeCustomer = (name: string, email: string, daysAgo = 0) =>
  User.create({ name, email, password_hash: "x", role: "customer", created_at: new Date(Date.now() - daysAgo * DAY) });

describe("csvCell", () => {
  it("quotes, escapes and defuses formulas but keeps negative numbers", () => {
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell("@cmd")).toBe("'@cmd");
    expect(csvCell("-12.5")).toBe("-12.5");
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell(null)).toBe("");
  });
});

describe("GET /api/admin/customers", () => {
  it("without ?page returns the old bare array", async () => {
    await makeCustomer("Asha", "asha@example.com");
    const res = await admin.get("/api/admin/customers");
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.some((c: { email: string }) => c.email === "asha@example.com")).toBe(true);
  });

  it("pages, sorts by an allowed field, and adds licenses and net spent", async () => {
    const a = await makeCustomer("Charlie", "c@example.com", 3);
    await makeCustomer("alice", "a@example.com", 2);
    await makeCustomer("Bob", "b@example.com", 1);
    await License.create({ license_key: "PRO-1", user_id: a._id, plan: "pro", activation_limit: 1, expires_at: isoDate(30) });
    await Payment.create({ provider_ref: "order:1", kind: "order", user_id: a._id, currency: "inr", total: 24900, refunded_amount: 900, status: "partially_refunded", paid_at: new Date() });

    const res = await admin.get("/api/admin/customers?page=1&limit=2&sort=name&order=asc&q=%40example.com");
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(3);
    expect(res.body.items.map((c: { name: string }) => c.name)).toEqual(["alice", "Bob"]); // case-insensitive
    const page2 = await admin.get("/api/admin/customers?page=2&limit=2&sort=name&order=asc&q=%40example.com");
    expect(page2.body.items[0]).toMatchObject({ name: "Charlie", license_count: 1, net_spent: 24000 });
    expect(page2.body.items[0].password_hash).toBeUndefined();
  });

  it("rejects an unknown sort field and an oversized limit", async () => {
    expect((await admin.get("/api/admin/customers?page=1&sort=password_hash")).status).toBe(400);
    expect((await admin.get("/api/admin/customers?page=1&limit=1000")).status).toBe(400);
  });

  it("an account saved before the status field existed shows and filters as active", async () => {
    await User.collection.insertOne({ name: "Legacy", email: "legacy@example.com", password_hash: "x", role: "customer", created_at: new Date() });
    await User.create({ name: "Off", email: "off@example.com", password_hash: "x", role: "customer", status: "disabled" });

    const active = await admin.get("/api/admin/customers?page=1&status=active&q=example.com");
    expect(active.body.items.map((c: { email: string; status: string }) => [c.email, c.status])).toEqual([["legacy@example.com", "active"]]);
    expect((await admin.get("/api/admin/customers?page=1&status=disabled")).body.items.map((c: { email: string }) => c.email)).toEqual(["off@example.com"]);
    expect((await admin.get("/api/admin/customers?q=legacy")).body[0].status).toBe("active");
  });

  it("treats regex characters in q literally", async () => {
    await makeCustomer("Dot", "dot@example.com");
    const res = await admin.get("/api/admin/customers?page=1&q=.*");
    expect(res.body.total).toBe(0);
  });

  it("exports every match as CSV with formula cells defused", async () => {
    await makeCustomer("=HYPERLINK(\"x\")", "evil@example.com");
    const res = await admin.get("/api/admin/customers?format=csv&q=evil");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/text\/csv/);
    expect(res.headers["content-disposition"]).toMatch(/attachment; filename="customers-/);
    const lines = res.text.replace(/^﻿/, "").split("\n");
    expect(lines[0]).toBe("name,email,status,joined,licenses,net_spent,currency");
    expect(lines[1]).toMatch(/^"'=HYPERLINK\(""x""\)",evil@example.com,active,/);
  });

  it("is admin-only", async () => {
    expect((await customer.get("/api/admin/customers?page=1")).status).toBe(403);
    expect((await customer.get("/api/admin/customers?format=csv")).status).toBe(403);
    expect((await request(app).get("/api/admin/payments?page=1")).status).toBe(401);
  });
});

describe("GET /api/admin/licenses", () => {
  it("filters by the displayed status, searches by customer email, and loads sites in one go", async () => {
    const u = await makeCustomer("Lic", "lic@example.com");
    const other = await makeCustomer("Other", "other@example.com");
    const live = await License.create({ license_key: "PRO-LIVE", user_id: u._id, plan: "pro", activation_limit: 1, expires_at: isoDate(10) });
    await License.create({ license_key: "PRO-LAPSED", user_id: u._id, plan: "pro", activation_limit: 1, expires_at: isoDate(-1) }); // stored active, shown expired
    await License.create({ license_key: "BIZ-OTHER", user_id: other._id, plan: "business", activation_limit: 5, expires_at: isoDate(10) });
    await Activation.create({ license_id: live._id, site_url: "example.org", activated_at: new Date() });

    const active = await admin.get("/api/admin/licenses?page=1&status=active&q=lic%40example");
    expect(active.body.items.map((l: { license_key: string }) => l.license_key)).toEqual(["PRO-LIVE"]);
    expect(active.body.items[0].activations).toHaveLength(1);
    expect(active.body.items[0].activations[0].license_id).toBeUndefined();

    const expired = await admin.get("/api/admin/licenses?page=1&status=expired");
    expect(expired.body.items.map((l: { license_key: string; status: string }) => [l.license_key, l.status])).toEqual([["PRO-LAPSED", "expired"]]);

    const byKey = await admin.get("/api/admin/licenses?page=1&q=biz-oth&plan=business");
    expect(byKey.body.total).toBe(1);

    const legacy = await admin.get("/api/admin/licenses");
    expect(Array.isArray(legacy.body)).toBe(true);
    expect(legacy.body).toHaveLength(3);

    const csv = await admin.get("/api/admin/licenses?format=csv&status=active");
    expect(csv.text).toContain("PRO-LIVE");
    expect(csv.text).toContain("example.org");
    expect(csv.text).not.toContain("PRO-LAPSED");
  });

  it("a license saved before multi-product licensing counts as Certificate Generator", async () => {
    const u = await makeCustomer("Old", "old@example.com");
    await License.collection.insertOne({ license_key: "CG-OLD", user_id: u._id, plan: "pro", status: "active", activation_limit: 1, expires_at: isoDate(10), created_at: new Date() });
    await License.create({ license_key: "DT-NEW", user_id: u._id, product: "dynamic-tags", plan: "pro", activation_limit: 1, expires_at: isoDate(10) });

    const cg = await admin.get("/api/admin/licenses?page=1&product=certificate-generator");
    expect(cg.body.items.map((l: { license_key: string; product: string }) => [l.license_key, l.product])).toEqual([["CG-OLD", "certificate-generator"]]);
    expect((await admin.get("/api/admin/licenses?page=1&product=dynamic-tags")).body.total).toBe(1);
  });

  it("rejects an unknown status", async () => {
    expect((await admin.get("/api/admin/licenses?page=1&status=anything")).status).toBe(400);
  });
});

describe("GET /api/admin/payments", () => {
  it("filters by status, product, date and customer, and sums every match", async () => {
    const u = await makeCustomer("Payer", "payer@example.com");
    const base = { kind: "order", currency: "inr", paid_at: new Date(), product: "certificate-generator", plan: "pro" };
    await Payment.create({ ...base, provider_ref: "order:a", user_id: u._id, total: 24900, status: "paid" });
    await Payment.create({ ...base, provider_ref: "order:b", total: 24900, refunded_amount: 24900, status: "refunded", customer_email: "anon@example.com" });
    await Payment.create({ ...base, provider_ref: "order:c", total: 100, status: "paid", paid_at: new Date("2025-01-01"), product: null });

    const page = await admin.get("/api/admin/payments?page=1&limit=1");
    expect(page.body.total).toBe(3);
    expect(page.body.items).toHaveLength(1);
    expect(page.body.sums).toEqual([{ currency: "inr", gross: 49900, refunds: 24900, net: 25000 }]);

    expect((await admin.get("/api/admin/payments?page=1&status=refunded")).body.items[0].customer_email).toBe("anon@example.com");
    expect((await admin.get("/api/admin/payments?page=1&q=payer")).body.total).toBe(1);
    expect((await admin.get("/api/admin/payments?page=1&product=unmatched")).body.total).toBe(1);
    expect((await admin.get(`/api/admin/payments?page=1&from=${isoDate(-1)}&to=${isoDate(0)}`)).body.total).toBe(2);
    expect((await admin.get(`/api/admin/payments?page=1&user_id=${u._id}`)).body.total).toBe(1);

    const csv = await admin.get("/api/admin/payments?format=csv&status=refunded");
    expect(csv.text.split("\n")).toHaveLength(2);
    expect(csv.text).toContain(",249,249,0,order:b");
  });

  it("rejects bad dates and ids", async () => {
    expect((await admin.get("/api/admin/payments?from=yesterday")).status).toBe(400);
    expect((await admin.get("/api/admin/payments?user_id=%7B%24ne%3A1%7D")).status).toBe(400);
  });
});

describe("GET /api/admin/products?format=csv", () => {
  it("exports products", async () => {
    await Product.create({ name: "Certificate Generator", slug: "certificate-generator" });
    const res = await admin.get("/api/admin/products?format=csv");
    expect(res.text).toContain("Certificate Generator,certificate-generator,active");
  });
});
