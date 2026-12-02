import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Payment } from "../models/Payment.js";
import { backfillLsPayments } from "../scripts/backfill-ls-payments.js";

const order = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  attributes: { user_email: "a@example.com", currency: "INR", status: "paid", total: 24900, subtotal: 21102, tax: 3798, refunded_amount: 0, created_at: "2026-11-01T00:00:00Z", ...extra },
});

function respond(orders: unknown[][], invoices: unknown[][]) {
  return vi.fn(async (url: string) => {
    const page = Number(new URL(url).searchParams.get("page[number]"));
    const pages = url.includes("/subscription-invoices") ? invoices : orders;
    return new Response(JSON.stringify({ data: pages[page - 1] ?? [], meta: { page: { lastPage: pages.length } } }));
  });
}

describe("backfill-ls-payments", () => {
  beforeEach(() => vi.stubGlobal("fetch", respond([[order("1"), order("2", { status: "pending" })], [order("3")]], [[order("i1", { subscription_id: "s", billing_reason: "renewal" })]])));
  afterEach(() => vi.unstubAllGlobals());

  it("dry run lists every page and writes nothing", async () => {
    const rows = await backfillLsPayments({ apply: false });

    expect(rows.map((r) => [r.ref, r.status])).toEqual([
      ["order:1", "would-add"],
      ["order:2", "skipped"],
      ["order:3", "would-add"],
      ["invoice:i1", "would-add"],
    ]);
    expect(await Payment.countDocuments()).toBe(0);
    for (const [, init] of vi.mocked(fetch).mock.calls) expect((init as RequestInit).method).toBe("GET");
  });

  it("--apply imports once; a second run finds nothing to change", async () => {
    await backfillLsPayments({ apply: true });
    expect(await Payment.countDocuments()).toBe(3);

    const again = await backfillLsPayments({ apply: true });
    expect(again.filter((r) => r.status !== "skipped").every((r) => r.status === "unchanged")).toBe(true);
    expect(await Payment.countDocuments()).toBe(3);
  });

  it("an order refunded since the last run is updated", async () => {
    await backfillLsPayments({ apply: true });
    vi.stubGlobal("fetch", respond([[order("1", { status: "refunded", refunded: true, refunded_amount: 24900 })]], [[]]));

    const rows = await backfillLsPayments({ apply: false });
    expect(rows[0]).toMatchObject({ ref: "order:1", status: "would-update" });
  });
});
