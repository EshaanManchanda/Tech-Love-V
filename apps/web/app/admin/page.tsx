"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { formatPrice } from "@/lib/price";

interface AnalyticsOverview {
  totalCustomers: number;
  licensesByStatus: Record<string, number>;
  flaggedLicenses: number;
  activeSubscriptions: number;
  planDistribution: Record<string, number>;
  mrr: number;
  arr: number;
  avgSitesPerLicense: number;
}

export default function AdminOverviewPage() {
  const { data, isLoading } = useQuery<AnalyticsOverview>({
    queryKey: ["admin", "analytics", "overview"],
    queryFn: () => api("/api/admin/analytics/overview"),
  });
  // Same query as the Sales page's default range, so opening Sales reuses it.
  const sales = useQuery<{ currency: string; totals: { net: number; payments: number } }>({
    queryKey: ["admin", "analytics", "sales", "30"],
    queryFn: () => api("/api/admin/analytics/sales?range=30"),
  });

  if (isLoading || !data) {
    return (
      <div className="space-y-6">
        <h1 className="font-display text-2xl font-semibold">Overview</h1>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i}>
              <CardHeader className="pb-2">
                <Skeleton className="h-4 w-20" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-9 w-16" />
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <h1 className="font-display text-2xl font-semibold">Overview</h1>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Link href="/admin/sales" className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Card className="h-full transition-colors hover:border-primary/40">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">Net revenue, 30 days</CardTitle>
            </CardHeader>
            <CardContent>
              {sales.data ? (
                <p className="text-3xl font-bold tabular-nums">{formatPrice(sales.data.totals.net / 100, sales.data.currency)}</p>
              ) : sales.isError ? (
                <p className="text-sm text-muted-foreground">Couldn&apos;t load sales</p>
              ) : (
                <Skeleton className="h-9 w-24" />
              )}
              <p className="mt-1 text-xs text-muted-foreground">{sales.data ? `${sales.data.totals.payments} payments · ` : ""}View sales →</p>
            </CardContent>
          </Card>
        </Link>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">MRR (estimated)</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold tabular-nums">₹{data.mrr.toLocaleString("en-IN")}</p>
            <p className="mt-1 text-xs text-muted-foreground">list prices × active subscriptions</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">ARR (estimated)</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold tabular-nums">₹{data.arr.toLocaleString("en-IN")}</p>
            <p className="mt-1 text-xs text-muted-foreground">MRR × 12, before coupons and refunds</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Customers</CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-bold">{data.totalCustomers}</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Active subscriptions</CardTitle>
          </CardHeader>
          <CardContent className="text-3xl font-bold">{data.activeSubscriptions}</CardContent>
        </Card>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Licenses by status</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {Object.entries(data.licensesByStatus).map(([status, count]) => (
              <Badge key={status} variant="secondary" className="capitalize">
                {status}: {count}
              </Badge>
            ))}
            {data.flaggedLicenses > 0 && <Badge variant="warning">{data.flaggedLicenses} flagged for suspicious activity</Badge>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Plan distribution</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="flex flex-wrap gap-2">
              {Object.entries(data.planDistribution).map(([plan, count]) => (
                <Badge key={plan} className="capitalize">
                  {plan}: {count}
                </Badge>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">Avg. {data.avgSitesPerLicense} activated sites per license</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
