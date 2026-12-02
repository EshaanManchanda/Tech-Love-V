import { createHmac } from "node:crypto";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import { License } from "../models/License.js";
import { Payment } from "../models/Payment.js";
import { Subscription } from "../models/Subscription.js";
import { User } from "../models/User.js";
import { mapLsPayment } from "../services/payments/lsPayments.js";

process.env.LEMONSQUEEZY_WEBHOOK_SECRET = "whsec_test";
const app = createApp();
const DAY = 24 * 60 * 60 * 1000;
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString();

function send(body: unknown) {
  const raw = JSON.stringify(body);
  const signature = createHmac("sha256", "whsec_test").update(raw).digest("hex");
  return request(app).post("/api/webhooks/lemonsqueezy").type("application/json").set("X-Signature", signature).send(raw);
}

const custom = (userId: string) => ({ user_id: userId, product: "certificate-generator", plan: "pro", cycle: "monthly" });

function orderAttrs(overrides: Record<string, unknown> = {}) {
  return {
    store_id: 1,
    user_email: "Buyer@Example.com",
    user_name: "Buyer",
    currency: "INR",
    status: "paid",
    refunded: false,
    subtotal: 21102,
    discount_total: 0,
    tax: 3798,
    total: 24900,
    refunded_amount: 0,
    first_order_item: { variant_id: 1001 },
    created_at: iso(0),
    updated_at: iso(0),
    ...overrides,
  };
}

function invoiceAttrs(overrides: Record<string, unknown> = {}) {
  return { ...orderAttrs(), subscription_id: "sub_1", billing_reason: "renewal", first_order_item: undefined, ...overrides };
}

async function makeUser() {
  return User.create({ name: "Buyer", email: "buyer@example.com", password_hash: "x", role: "customer" });
}

const fetchMock = vi.fn();

describe("Lemon Squeezy payments", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("order_created records the order once, even if redelivered", async () => {
    const user = await makeUser();
    const event = { meta: { event_name: "order_created", custom_data: custom(user._id.toString()) }, data: { type: "orders", id: "555", attributes: orderAttrs() } };

    await send(event);
    const again = await send(event);

    expect(again.body.deduped).toBe(true);
    const payments = await Payment.find();
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({
      provider_ref: "order:555",
      kind: "order",
      status: "paid",
      currency: "inr",
      total: 24900,
      tax: 3798,
      product: "certificate-generator",
      plan: "pro",
      billing_cycle: "monthly",
      customer_email: "buyer@example.com",
    });
    expect(payments[0].user_id!.toString()).toBe(user._id.toString());
  });

  it("an order whose status is pending or failed isn't recorded", async () => {
    await send({ meta: { event_name: "order_created", custom_data: {} }, data: { type: "orders", id: "556", attributes: orderAttrs({ status: "failed" }) } });
    expect(await Payment.countDocuments()).toBe(0);
  });

  it("an order from an unknown buyer is recorded with no user, product or plan", async () => {
    await send({ meta: { event_name: "order_created", custom_data: {} }, data: { type: "orders", id: "557", attributes: orderAttrs({ user_email: "stranger@example.com" }) } });

    const payment = await Payment.findOne({ provider_ref: "order:557" });
    expect(payment).toMatchObject({ user_id: null, product: null, plan: null, total: 24900 });
  });

  it("records renewal invoices, skips the initial one (the order covers it), and still extends the license", async () => {
    const user = await makeUser();
    await send({
      meta: { event_name: "subscription_created", custom_data: custom(user._id.toString()) },
      data: { type: "subscriptions", id: "sub_1", attributes: { store_id: 1, customer_id: 7, order_id: 555, variant_id: 1001, status: "active", cancelled: false, renews_at: iso(30), ends_at: null, created_at: iso(0), updated_at: iso(0) } },
    });
    const renewsAt = iso(61);
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ data: { id: "sub_1", attributes: { order_id: 555, variant_id: 1001, status: "active", cancelled: false, renews_at: renewsAt, ends_at: null, created_at: iso(0), updated_at: iso(1) } } })));

    await send({ meta: { event_name: "subscription_payment_success", custom_data: {} }, data: { type: "subscription-invoices", id: "inv_1", attributes: invoiceAttrs({ billing_reason: "initial" }) } });
    await send({ meta: { event_name: "subscription_payment_success", custom_data: {} }, data: { type: "subscription-invoices", id: "inv_2", attributes: invoiceAttrs({ updated_at: iso(1) }) } });

    const payments = await Payment.find();
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ provider_ref: "invoice:inv_2", kind: "renewal", plan: "pro", provider_order_id: "555" });
    expect(payments[0].user_id!.toString()).toBe(user._id.toString());
    expect((await License.findOne({ user_id: user._id }))!.expires_at).toBe(renewsAt.slice(0, 10));
  });

  it("a partial refund updates the amount and keeps the matched user; the license stays active", async () => {
    const user = await makeUser();
    await send({
      meta: { event_name: "subscription_created", custom_data: custom(user._id.toString()) },
      data: { type: "subscriptions", id: "sub_1", attributes: { store_id: 1, customer_id: 7, order_id: 555, variant_id: 1001, status: "active", cancelled: false, renews_at: iso(30), ends_at: null, created_at: iso(0), updated_at: iso(0) } },
    });
    await send({ meta: { event_name: "order_created", custom_data: custom(user._id.toString()) }, data: { type: "orders", id: "555", attributes: orderAttrs() } });
    await Subscription.deleteMany({}); // the refund event can't match through the subscription any more

    await send({ meta: { event_name: "order_refunded", custom_data: {} }, data: { type: "orders", id: "555", attributes: orderAttrs({ status: "partial_refund", refunded_amount: 10000, updated_at: iso(1) }) } });

    const payment = await Payment.findOne({ provider_ref: "order:555" });
    expect(payment).toMatchObject({ status: "partially_refunded", refunded_amount: 10000, plan: "pro" });
    expect(payment!.user_id!.toString()).toBe(user._id.toString());
    expect((await License.findOne({ user_id: user._id }))!.status).toBe("active");
  });

  it("a full refund marks the payment refunded and still cancels the license", async () => {
    const user = await makeUser();
    await send({
      meta: { event_name: "subscription_created", custom_data: custom(user._id.toString()) },
      data: { type: "subscriptions", id: "sub_1", attributes: { store_id: 1, customer_id: 7, order_id: 555, variant_id: 1001, status: "active", cancelled: false, renews_at: iso(30), ends_at: null, created_at: iso(0), updated_at: iso(0) } },
    });
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));

    await send({ meta: { event_name: "order_refunded", custom_data: {} }, data: { type: "orders", id: "555", attributes: orderAttrs({ status: "refunded", refunded: true, refunded_amount: 24900, updated_at: iso(1) }) } });

    expect(await Payment.findOne({ provider_ref: "order:555" })).toMatchObject({ status: "refunded", refunded_amount: 24900, user_id: user._id });
    expect((await License.findOne({ user_id: user._id }))!.status).toBe("cancelled");
  });

  it("mapLsPayment writes nothing (used by the backfill dry run)", async () => {
    const result = await mapLsPayment("order", "900", orderAttrs());
    expect("fields" in result && result.fields.total).toBe(24900);
    expect(await Payment.countDocuments()).toBe(0);
  });

  it("ignores a forged user_id that isn't a real user", async () => {
    const result = await mapLsPayment("order", "901", orderAttrs({ user_email: "nobody@example.com" }), { user_id: "not-an-id" });
    expect("fields" in result && result.fields.user_id).toBeNull();
  });
});
