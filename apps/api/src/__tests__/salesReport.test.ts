import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { Payment } from "../models/Payment.js";
import { User } from "../models/User.js";

const app = createApp();
const DAY = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY);

async function agentWithRole(role: "admin" | "customer") {
  const agent = request.agent(app);
  const email = `${role}${Date.now()}${Math.random()}@example.com`.toLowerCase();
  const res = await agent.post("/api/auth/register").send({ name: role, email, password: "password123" });
  await User.updateOne({ _id: res.body._id }, { role });
  await agent.post("/api/auth/login").send({ email, password: "password123" });
  return agent;
}

// One login per file: /api/auth/login allows 5 per minute.
let admin: ReturnType<typeof request.agent>;
let customer: ReturnType<typeof request.agent>;
beforeAll(async () => {
  admin = await agentWithRole("admin");
  customer = await agentWithRole("customer");
  expect((await admin.get("/api/auth/me")).body.role).toBe("admin");
});

let seq = 0;
const pay = (over: Record<string, unknown>) =>
  Payment.create({ provider_ref: `order:${++seq}`, kind: "order", currency: "inr", total: 24900, tax: 3798, status: "paid", paid_at: daysAgo(1), product: "certificate-generator", plan: "pro", billing_cycle: "monthly", ...over });

describe("GET /api/admin/analytics/sales", () => {
  it("returns zero totals and a zero-filled series with no payments", async () => {
    const res = await admin.get("/api/admin/analytics/sales?range=30");
    expect(res.status).toBe(200);
    expect(res.body.totals).toMatchObject({ gross: 0, net: 0, payments: 0, average_order: 0 });
    expect(res.body.series).toHaveLength(30);
    expect(res.body.recent).toEqual([]);
  });

  it("totals gross, refunds and net in range, by kind and by plan", async () => {
    await pay({});
    await pay({ kind: "renewal", provider_ref: "invoice:r1", total: 249900, billing_cycle: "yearly", refunded_amount: 249900, status: "refunded" });
    await pay({ paid_at: daysAgo(45) }); // outside 30 days
    await pay({ currency: "usd", total: 300 }); // another currency is never added in

    const res = await admin.get("/api/admin/analytics/sales?range=30");
    expect(res.body.currency).toBe("inr");
    expect(res.body.other_currency_payments).toBe(1);
    expect(res.body.totals).toMatchObject({ gross: 274800, refunds: 249900, net: 24900, payments: 2, orders: 1, renewals: 1, average_order: 137400 });
    expect(res.body.breakdown).toEqual(
      expect.arrayContaining([expect.objectContaining({ plan: "pro", cycle: "yearly", gross: 249900, net: 0 }), expect.objectContaining({ cycle: "monthly", count: 1 })]),
    );
    expect(res.body.series.reduce((sum: number, s: { gross: number }) => sum + s.gross, 0)).toBe(274800);

    const all = await admin.get("/api/admin/analytics/sales?range=all");
    expect(all.body.totals.payments).toBe(3);
    expect(all.body.series[0].period).toMatch(/^\d{4}-\d{2}$/);
  });

  it("rejects a bad range and non-admins", async () => {
    expect((await admin.get("/api/admin/analytics/sales?range=7")).status).toBe(400);
    expect((await customer.get("/api/admin/analytics/sales")).status).toBe(403);
  });
});
