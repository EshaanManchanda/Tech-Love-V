"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, IndianRupee } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { formatPrice } from "@/lib/price";
import { cn } from "@/lib/utils";
import { CsvButton } from "@/components/admin/csv-button";
import { BarChart, SERIES_COLORS } from "@/components/ui/bar-chart";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Range = "30" | "90" | "365" | "all";
const RANGES: { value: Range; label: string }[] = [
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "365", label: "12 months" },
  { value: "all", label: "All time" },
];

// Amounts arrive in paise.
interface Sales {
  range: Range;
  currency: string;
  other_currency_payments: number;
  totals: { gross: number; refunds: number; net: number; tax: number; discount: number; payments: number; orders: number; renewals: number; average_order: number };
  series: { period: string; gross: number; refunds: number; net: number }[];
  breakdown: { product: string | null; plan: string | null; cycle: string | null; count: number; gross: number; refunds: number; net: number }[];
  recent: {
    id: string;
    paid_at: string;
    kind: "order" | "renewal" | "update";
    status: "paid" | "partially_refunded" | "refunded";
    product: string | null;
    plan: string | null;
    total: number;
    refunded_amount: number;
    customer: { id: string; name?: string; email: string } | null;
    customer_email?: string;
  }[];
}

const KIND_LABEL = { order: "New order", renewal: "Renewal", update: "Plan change" } as const;
const STATUS_BADGE = {
  paid: { label: "Paid", variant: "success" },
  partially_refunded: { label: "Part refunded", variant: "warning" },
  refunded: { label: "Refunded", variant: "destructive" },
} as const;

function Kpi({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <Card>
      <CardHeader className="pb-1">
        <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-3xl font-bold tabular-nums">{value}</p>
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  );
}

export default function SalesPage() {
  const [range, setRange] = useState<Range>("30");
  const sales = useQuery<Sales>({ queryKey: ["admin", "analytics", "sales", range], queryFn: () => api(`/api/admin/analytics/sales?range=${range}`) });
  const s = sales.data;
  const money = (paise: number) => formatPrice(paise / 100, s?.currency ?? "inr");
  const compact = (paise: number) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: (s?.currency ?? "inr").toUpperCase(), notation: "compact", maximumFractionDigits: 1 }).format(paise / 100);
  const rangeLabel = RANGES.find((r) => r.value === range)!.label.toLowerCase();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Sales</h1>
          <p className="text-sm text-muted-foreground">Money actually taken through Lemon Squeezy, tax included. Lemon Squeezy fees aren&apos;t subtracted.</p>
        </div>
        <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Date range">
          {RANGES.map((r) => (
            <button
              key={r.value}
              type="button"
              aria-pressed={range === r.value}
              onClick={() => setRange(r.value)}
              className={cn(
                "min-h-11 rounded px-3 text-sm font-medium transition-colors sm:min-h-9",
                range === r.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {sales.isError ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-3 pt-6 sm:flex-row sm:items-center">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" aria-hidden />
            <p className="flex-1 text-sm">{sales.error instanceof ApiError ? sales.error.message : "Couldn't load sales. Check that the API is running."}</p>
            <Button variant="outline" size="sm" onClick={() => sales.refetch()}>
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : !s ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true" aria-label="Loading sales">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i}>
              <CardContent className="space-y-3 pt-6">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-9 w-20" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : s.totals.payments === 0 ? (
        <Card>
          <CardContent className="pt-6">
            <EmptyState
              icon={IndianRupee}
              title={`No payments in the last ${rangeLabel}`}
              description="Orders, renewals and refunds are recorded from Lemon Squeezy webhooks. Earlier orders can be imported with the backfill script (npm run backfill:payments in apps/api)."
            />
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label="Net revenue" value={money(s.totals.net)} hint={`after ${money(s.totals.refunds)} refunded, ${rangeLabel}`} />
            <Kpi label="Gross sales" value={money(s.totals.gross)} hint={`incl. ${money(s.totals.tax)} tax${s.totals.discount ? `, after ${money(s.totals.discount)} discounts` : ""}`} />
            <Kpi label="Payments" value={s.totals.payments.toLocaleString("en-IN")} hint={`${s.totals.orders} new orders · ${s.totals.renewals} renewals`} />
            <Kpi label="Average payment" value={money(s.totals.average_order)} hint="gross ÷ payments" />
          </div>

          {s.other_currency_payments > 0 && (
            <p className="text-sm text-amber-700">
              {s.other_currency_payments} payment(s) in another currency aren&apos;t included in these totals. See them on the Payments page.
            </p>
          )}

          <Card>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 space-y-0">
              <div>
                <CardTitle className="text-base">Revenue {range === "30" || range === "90" ? "per day" : "per month"}</CardTitle>
                <CardDescription>Each column is gross sales, split into what was kept and what was refunded.</CardDescription>
              </div>
              <CsvButton
                filename={`sales-${range}.csv`}
                rows={s.series.map((p) => ({ period: p.period, gross: p.gross / 100, refunds: p.refunds / 100, net: p.net / 100, currency: s.currency.toUpperCase() }))}
              />
            </CardHeader>
            <CardContent>
              <BarChart
                title="Revenue"
                data={s.series.map((p) => ({ date: p.period, net: p.net, refunds: p.refunds }))}
                series={[
                  { key: "net", label: "Kept", color: SERIES_COLORS[0] },
                  { key: "refunds", label: "Refunded", color: SERIES_COLORS[1] },
                ]}
                formatValue={money}
                formatTick={compact}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 space-y-0">
              <div>
                <CardTitle className="text-base">By product and plan</CardTitle>
                <CardDescription>&ldquo;Unmatched&rdquo; rows are payments Lemon Squeezy recorded for a variant or buyer this site doesn&apos;t know.</CardDescription>
              </div>
              <CsvButton
                filename={`sales-by-plan-${range}.csv`}
                rows={s.breakdown.map((b) => ({ product: b.product ?? "", plan: b.plan ?? "", cycle: b.cycle ?? "", payments: b.count, gross: b.gross / 100, refunds: b.refunds / 100, net: b.net / 100 }))}
              />
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead>Plan</TableHead>
                    <TableHead className="text-right">Payments</TableHead>
                    <TableHead className="text-right">Gross</TableHead>
                    <TableHead className="text-right">Refunded</TableHead>
                    <TableHead className="text-right">Net</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {s.breakdown.map((b) => (
                    <TableRow key={`${b.product}:${b.plan}:${b.cycle}`}>
                      <TableCell>{b.product ?? <span className="text-muted-foreground">Unmatched</span>}</TableCell>
                      <TableCell className="capitalize">
                        {b.plan ?? "—"}
                        {b.cycle && <span className="text-muted-foreground"> · {b.cycle}</span>}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{b.count}</TableCell>
                      <TableCell className="text-right tabular-nums">{money(b.gross)}</TableCell>
                      <TableCell className="text-right tabular-nums">{b.refunds ? money(b.refunds) : "—"}</TableCell>
                      <TableCell className="text-right font-medium tabular-nums">{money(b.net)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 space-y-0">
              <CardTitle className="text-base">Latest payments</CardTitle>
              <Button asChild variant="outline" size="sm">
                <Link href="/admin/payments">All payments</Link>
              </Button>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>For</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {s.recent.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="whitespace-nowrap">{new Date(p.paid_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</TableCell>
                      <TableCell className="max-w-56 truncate">
                        {p.customer ? (
                          <Link className="underline-offset-2 hover:underline" href={`/admin/customers?q=${encodeURIComponent(p.customer.email)}`}>
                            {p.customer.name || p.customer.email}
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">{p.customer_email ?? "Unknown"}</span>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap capitalize">
                        {KIND_LABEL[p.kind]} · {p.plan ?? "—"}
                      </TableCell>
                      <TableCell>
                        <Badge variant={STATUS_BADGE[p.status].variant}>{STATUS_BADGE[p.status].label}</Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {money(p.total)}
                        {p.refunded_amount > 0 && <span className="block text-xs text-muted-foreground">−{money(p.refunded_amount)}</span>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
