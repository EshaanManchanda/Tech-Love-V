"use client";

import { Suspense } from "react";
import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertTriangle, ReceiptIndianRupee } from "lucide-react";
import { api } from "@/lib/api";
import { formatPrice } from "@/lib/price";
import { cn } from "@/lib/utils";
import { ExportButton, FilterSelect, Pagination, SearchBox, SortableHead, useListParams, type Paged } from "@/components/admin/list-controls";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableSkeletonRows } from "@/components/ui/table-skeleton";
import { useAdminProducts } from "../licenses/issue-license-dialog";

interface Payment {
  _id: string;
  provider_ref: string;
  kind: "order" | "renewal" | "update";
  status: "paid" | "partially_refunded" | "refunded";
  paid_at: string;
  product: string | null;
  plan: string | null;
  billing_cycle: "monthly" | "yearly" | null;
  currency: string;
  tax: number;
  total: number;
  refunded_amount: number;
  user_id: { _id: string; name: string; email: string } | null;
  customer_email?: string;
  customer_name?: string;
}

const KIND_LABEL = { order: "New order", renewal: "Renewal", update: "Plan change" } as const;
const STATUS_BADGE = {
  paid: { label: "Paid", variant: "success" },
  partially_refunded: { label: "Part refunded", variant: "warning" },
  refunded: { label: "Refunded", variant: "destructive" },
} as const;

const LIST_DEFAULTS = { q: "", status: "", kind: "", product: "", from: "", to: "", user_id: "", sort: "paid_at", order: "desc", page: "1", limit: "25" };
const FILTER_KEYS = ["q", "status", "kind", "product", "from", "to", "user_id", "sort", "order"];

export default function PaymentsPage() {
  return (
    <Suspense>
      <PaymentsList />
    </Suspense>
  );
}

function PaymentsList() {
  const list = useListParams(LIST_DEFAULTS);
  const queryString = list.apiQuery([...FILTER_KEYS, "page", "limit"]);
  const { data, isLoading, isError, refetch, isPlaceholderData } = useQuery<Paged<Payment> & { sums: { currency: string; gross: number; refunds: number; net: number }[] }>({
    queryKey: ["admin", "payments", queryString],
    queryFn: () => api(`/api/admin/payments?${queryString}`),
    placeholderData: keepPreviousData,
  });
  const { data: products } = useAdminProducts();
  const money = (paise: number, currency: string) => formatPrice(paise / 100, currency);
  const sortProps = { sort: list.get("sort"), order: list.get("order"), onSort: (sort: string, order: string) => list.set({ sort, order }) };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Payments</h1>
          <p className="text-sm text-muted-foreground">
            Every Lemon Squeezy order and renewal.{" "}
            <Link href="/admin/sales" className="underline underline-offset-2">
              See the sales report
            </Link>
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={list.get("q")} onChange={(q) => list.set({ q })} placeholder="Search customer or order id…" />
        <FilterSelect
          label="Status"
          value={list.get("status")}
          onChange={(status) => list.set({ status })}
          options={[
            { value: "", label: "All statuses" },
            { value: "paid", label: "Paid" },
            { value: "partially_refunded", label: "Part refunded" },
            { value: "refunded", label: "Refunded" },
          ]}
        />
        <FilterSelect
          label="Type"
          value={list.get("kind")}
          onChange={(kind) => list.set({ kind })}
          options={[
            { value: "", label: "All types" },
            { value: "order", label: "New orders" },
            { value: "renewal", label: "Renewals" },
            { value: "update", label: "Plan changes" },
          ]}
        />
        <FilterSelect
          label="Product"
          value={list.get("product")}
          onChange={(product) => list.set({ product })}
          options={[{ value: "", label: "All products" }, ...(products ?? []).map((p) => ({ value: p.slug, label: p.name })), { value: "unmatched", label: "Unmatched" }]}
        />
        <label className="flex items-center gap-1 text-sm text-muted-foreground">
          From
          <Input type="date" className="min-h-11 w-auto sm:min-h-9" value={list.get("from")} max={list.get("to") || undefined} onChange={(e) => list.set({ from: e.target.value })} />
        </label>
        <label className="flex items-center gap-1 text-sm text-muted-foreground">
          to
          <Input type="date" className="min-h-11 w-auto sm:min-h-9" value={list.get("to")} min={list.get("from") || undefined} onChange={(e) => list.set({ to: e.target.value })} />
        </label>
        {list.filtered && (
          <Button variant="ghost" size="sm" className="min-h-11 sm:min-h-9" onClick={list.clear}>
            Clear filters
          </Button>
        )}
        <div className="sm:ml-auto">
          <ExportButton path="/api/admin/payments" query={list.apiQuery(FILTER_KEYS)} filename="payments.csv" />
        </div>
      </div>

      {data && data.total > 0 && (
        <p className="text-sm" aria-live="polite">
          {data.total.toLocaleString("en-IN")} payment{data.total === 1 ? "" : "s"}
          {data.sums.map((s) => (
            <span key={s.currency}>
              {" · "}gross <strong className="tabular-nums">{money(s.gross, s.currency)}</strong>, refunded <span className="tabular-nums">{money(s.refunds, s.currency)}</span>, net{" "}
              <strong className="tabular-nums">{money(s.net, s.currency)}</strong>
            </span>
          ))}
        </p>
      )}

      <Card className={cn("overflow-x-auto transition-opacity", isPlaceholderData && "opacity-60")}>
        <Table>
          <TableHeader>
            <TableRow>
              <SortableHead field="paid_at" label="Date" {...sortProps} />
              <TableHead>Customer</TableHead>
              <TableHead>For</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Tax</TableHead>
              <SortableHead field="total" label="Amount" className="text-right" {...sortProps} />
              <TableHead>Lemon Squeezy</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableSkeletonRows cols={7} />}
            {data?.items.map((p) => (
              <TableRow key={p._id}>
                <TableCell className="whitespace-nowrap">{new Date(p.paid_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</TableCell>
                <TableCell className="max-w-56">
                  {p.user_id ? (
                    <Link className="underline-offset-2 hover:underline" href={`/admin/customers?q=${encodeURIComponent(p.user_id.email)}`}>
                      {p.user_id.name}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">{p.customer_name ?? "No account"}</span>
                  )}
                  <div className="truncate text-xs text-muted-foreground">{p.user_id?.email ?? p.customer_email}</div>
                </TableCell>
                <TableCell className="whitespace-nowrap">
                  {KIND_LABEL[p.kind]}
                  <div className="text-xs text-muted-foreground">
                    {p.product ? (products?.find((x) => x.slug === p.product)?.name ?? p.product) : "Unmatched"} · <span className="capitalize">{p.plan ?? "—"}</span>
                    {p.billing_cycle && ` · ${p.billing_cycle}`}
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant={STATUS_BADGE[p.status].variant}>{STATUS_BADGE[p.status].label}</Badge>
                </TableCell>
                <TableCell className="text-right tabular-nums text-muted-foreground">{money(p.tax, p.currency)}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">
                  {money(p.total, p.currency)}
                  {p.refunded_amount > 0 && <span className="block text-xs text-muted-foreground">−{money(p.refunded_amount, p.currency)} refunded</span>}
                </TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground">{p.provider_ref}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {isError && (
          <EmptyState
            icon={AlertTriangle}
            title="Couldn't load payments"
            description="Check that the API is running, then try again."
            action={
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                Try again
              </Button>
            }
          />
        )}
        {!isLoading && !isError && data?.items.length === 0 && (
          <EmptyState
            icon={ReceiptIndianRupee}
            title={list.filtered ? "No payments match these filters" : "No payments recorded yet"}
            description={list.filtered ? "Try a different search, date or filter." : "Payments are recorded from Lemon Squeezy webhooks. Past orders can be imported with npm run backfill:payments in apps/api."}
            action={
              list.filtered ? (
                <Button variant="outline" size="sm" onClick={list.clear}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        )}
        {data && <Pagination page={data.page} limit={data.limit} total={data.total} onPage={(page) => list.set({ page: String(page) })} />}
      </Card>
    </div>
  );
}
