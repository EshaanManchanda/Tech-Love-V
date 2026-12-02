"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, BarChart3, Download, ExternalLink } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import { BarChart, SERIES_COLORS } from "@/components/ui/bar-chart";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

type Days = 7 | 30 | 90;
type Daily = { date: string; count: number }[];
type Breakdown = { key: string; count: number }[];

interface Report {
  range: { days: number; from: string; to: string };
  downloads: {
    daily: { date: string; free: number; pro: number; autoUpdate: number }[];
    totals: { free: number; pro: number; autoUpdate: number; all: number };
    byVersion: { product: string; edition: string; version: string; count: number }[];
  };
  installs: {
    activeNow: number;
    totalOptedIn: number;
    newDaily: Daily;
    deactivatedDaily: Daily;
    byPluginVersion: Breakdown;
    byWpVersion: Breakdown;
    byPhpVersion: Breakdown;
    proActive: { yes: number; no: number };
    integrations: Breakdown;
  };
  activations: { activeTotal: number; newDaily: Daily };
}

type Wporg =
  | { product: string; slug: string; version: string; active_installs: number; downloaded: number; rating: number; num_ratings: number; daily: Daily }
  | { product: string; slug: string; error: string };

const fmt = (n: number) => n.toLocaleString("en-IN");
const sum = (d: Daily) => d.reduce((s, x) => s + x.count, 0);

function downloadCsv(filename: string, rows: Record<string, string | number>[]) {
  if (rows.length === 0) return;
  const cols = Object.keys(rows[0]);
  const esc = (v: string | number) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c] ?? "")).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

function CsvButton({ filename, rows }: { filename: string; rows: Record<string, string | number>[] }) {
  return (
    <Button variant="outline" size="sm" onClick={() => downloadCsv(filename, rows)} disabled={rows.length === 0}>
      <Download className="mr-1.5 h-3.5 w-3.5" />
      CSV
    </Button>
  );
}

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

function BreakdownList({ title, rows, total }: { title: string; rows: Breakdown; total: number }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-medium">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No data yet.</p>
      ) : (
        <ul className="space-y-1.5 text-sm">
          {rows.map((r) => {
            const share = total > 0 ? Math.round((r.count / total) * 100) : 0;
            return (
              <li key={r.key}>
                <div className="flex justify-between gap-2">
                  <span className="truncate font-mono text-xs">{r.key}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {fmt(r.count)} · {share}%
                  </span>
                </div>
                <div className="mt-0.5 h-1 rounded-full bg-muted" aria-hidden>
                  <div className="h-1 rounded-full" style={{ width: `${share}%`, background: SERIES_COLORS[0] }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ErrorCard({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Card>
      <CardContent className="flex flex-col items-start gap-3 pt-6 sm:flex-row sm:items-center">
        <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" aria-hidden />
        <p className="flex-1 text-sm">{message}</p>
        <Button variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      </CardContent>
    </Card>
  );
}

export default function AnalyticsPage() {
  const [days, setDays] = useState<Days>(30);
  const report = useQuery<Report>({ queryKey: ["admin", "analytics", "report", days], queryFn: () => api(`/api/admin/analytics/report?days=${days}`) });
  const wporg = useQuery<Wporg[]>({ queryKey: ["admin", "analytics", "wporg", days], queryFn: () => api(`/api/admin/analytics/wporg?days=${days}`) });

  const r = report.data;
  const wporgOk = (wporg.data ?? []).filter((w): w is Extract<Wporg, { version: string }> => !("error" in w));
  const errMsg = (e: unknown) => (e instanceof ApiError ? e.message : "Couldn't load analytics. Check that the API is running.");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Analytics</h1>
          {r && (
            <p className="text-sm text-muted-foreground">
              {r.range.from} to {r.range.to} (UTC)
            </p>
          )}
        </div>
        <div className="inline-flex rounded-md border p-0.5" role="group" aria-label="Date range">
          {([7, 30, 90] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days === d}
              onClick={() => setDays(d)}
              className={cn(
                "min-h-11 rounded px-3 text-sm font-medium transition-colors sm:min-h-9",
                days === d ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {d} days
            </button>
          ))}
        </div>
      </div>

      {report.isError ? (
        <ErrorCard message={errMsg(report.error)} onRetry={() => report.refetch()} />
      ) : !r ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i}>
              <CardContent className="space-y-3 pt-6">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-9 w-16" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Kpi label="Plugin downloads" value={fmt(r.downloads.totals.all)} hint={`from this site, last ${days} days`} />
            <Kpi label="New Free installs" value={fmt(sum(r.installs.newDaily))} hint={`opted-in sites, last ${days} days`} />
            <Kpi label="Active Free sites" value={fmt(r.installs.activeNow)} hint="opted in, pinged in the last 14 days" />
            <Kpi label="New Pro activations" value={fmt(sum(r.activations.newDaily))} hint={`${fmt(r.activations.activeTotal)} activated sites in total`} />
          </div>

          <Card>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 space-y-0">
              <div>
                <CardTitle className="text-base">Website visitors</CardTitle>
                <CardDescription>Page views and visitors are counted by Vercel Web Analytics (cookieless) and shown in Vercel.</CardDescription>
              </div>
              <Button asChild variant="outline" size="sm">
                <a href="https://vercel.com/dashboard" target="_blank" rel="noreferrer">
                  Open Vercel <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                </a>
              </Button>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">Vercel → this project → Analytics. Turn it on there once if it shows nothing yet.</CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 space-y-0">
              <div>
                <CardTitle className="text-base">Plugin downloads</CardTitle>
                <CardDescription>
                  Free {fmt(r.downloads.totals.free)} · Pro {fmt(r.downloads.totals.pro)} · Pro auto-updates {fmt(r.downloads.totals.autoUpdate)}
                </CardDescription>
              </div>
              <CsvButton filename={`downloads-${r.range.from}-to-${r.range.to}.csv`} rows={r.downloads.daily} />
            </CardHeader>
            <CardContent className="space-y-6">
              {r.downloads.totals.all === 0 ? (
                <EmptyState icon={BarChart3} title="No downloads in this period" description="Downloads from the website and Pro auto-updates are counted from now on." />
              ) : (
                <BarChart
                  title="Plugin downloads per day"
                  data={r.downloads.daily}
                  series={[
                    { key: "free", label: "Free", color: SERIES_COLORS[0] },
                    { key: "pro", label: "Pro", color: SERIES_COLORS[1] },
                    { key: "autoUpdate", label: "Pro auto-update", color: SERIES_COLORS[2] },
                  ]}
                />
              )}
              {r.downloads.byVersion.length > 0 && (
                <BreakdownList
                  title="Top versions downloaded"
                  rows={r.downloads.byVersion.map((v) => ({ key: `${v.product} ${v.edition} ${v.version}`, count: v.count }))}
                  total={r.downloads.totals.all}
                />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 space-y-0">
              <div>
                <CardTitle className="text-base">Free installs (opted-in sites)</CardTitle>
                <CardDescription>
                  {fmt(r.installs.totalOptedIn)} sites have ever opted in to the usage ping. About {fmt(sum(r.installs.deactivatedDaily))} deactivated in
                  this period (dated by their last ping).
                </CardDescription>
              </div>
              <CsvButton
                filename={`free-installs-${r.range.from}-to-${r.range.to}.csv`}
                rows={r.installs.newDaily.map((d, i) => ({ date: d.date, new: d.count, deactivated: r.installs.deactivatedDaily[i]?.count ?? 0 }))}
              />
            </CardHeader>
            <CardContent className="space-y-6">
              {r.installs.totalOptedIn === 0 ? (
                <EmptyState icon={BarChart3} title="No opted-in sites yet" description="Sites appear here once their admin opts in to the Free plugin's usage ping." />
              ) : (
                <>
                  <BarChart title="New Free installs per day" data={r.installs.newDaily} series={[{ key: "count", label: "New installs", color: SERIES_COLORS[0] }]} />
                  <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
                    <BreakdownList title="Plugin version" rows={r.installs.byPluginVersion} total={r.installs.activeNow} />
                    <BreakdownList title="WordPress" rows={r.installs.byWpVersion} total={r.installs.activeNow} />
                    <BreakdownList title="PHP" rows={r.installs.byPhpVersion} total={r.installs.activeNow} />
                    <BreakdownList title="Integrations in use" rows={r.installs.integrations} total={r.installs.activeNow} />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    Pro also active on {fmt(r.installs.proActive.yes)} of {fmt(r.installs.proActive.yes + r.installs.proActive.no)} active Free sites that reported it.
                    Breakdowns cover active sites only.
                  </p>
                </>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 space-y-0">
              <div>
                <CardTitle className="text-base">Pro activations</CardTitle>
                <CardDescription>Sites activated with a Pro license. Deactivations aren&apos;t recorded over time.</CardDescription>
              </div>
              <CsvButton filename={`pro-activations-${r.range.from}-to-${r.range.to}.csv`} rows={r.activations.newDaily} />
            </CardHeader>
            <CardContent>
              <BarChart title="New Pro activations per day" data={r.activations.newDaily} series={[{ key: "count", label: "Activations", color: SERIES_COLORS[0] }]} />
            </CardContent>
          </Card>
        </>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">WordPress.org</CardTitle>
          <CardDescription>Public listing stats, refreshed hourly. Active installs are rounded by WordPress.org.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {wporg.isError ? (
            <ErrorCard message={errMsg(wporg.error)} onRetry={() => wporg.refetch()} />
          ) : !wporg.data ? (
            <Skeleton className="h-24 w-full" />
          ) : wporg.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No product has a WordPress.org slug. Add one in Admin → Products → (product) → Details if the free plugin is listed there.
            </p>
          ) : (
            wporg.data.map((w) =>
              "error" in w ? (
                <p key={w.slug} className="flex items-center gap-2 text-sm">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden />
                  <span>
                    <span className="font-mono">{w.slug}</span>: {w.error}
                  </span>
                </p>
              ) : (
                <div key={w.slug} className="space-y-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <a href={`https://wordpress.org/plugins/${w.slug}/`} target="_blank" rel="noreferrer" className="font-mono text-sm underline-offset-4 hover:underline">
                      {w.slug} <ExternalLink className="inline h-3 w-3" aria-hidden />
                    </a>
                    <CsvButton filename={`wporg-${w.slug}-downloads.csv`} rows={w.daily} />
                  </div>
                  <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                    {[
                      ["Active installs", `${fmt(w.active_installs)}+`],
                      ["Total downloads", fmt(w.downloaded)],
                      ["Rating", w.num_ratings > 0 ? `${(w.rating / 20).toFixed(1)} / 5 (${fmt(w.num_ratings)})` : "No ratings"],
                      ["Version", w.version],
                    ].map(([k, v]) => (
                      <div key={k}>
                        <dt className="text-xs text-muted-foreground">{k}</dt>
                        <dd className="text-lg font-semibold tabular-nums">{v}</dd>
                      </div>
                    ))}
                  </dl>
                  {w.daily.length > 0 && (
                    <BarChart title={`WordPress.org downloads per day for ${w.slug}`} data={w.daily} series={[{ key: "count", label: "Downloads", color: SERIES_COLORS[0] }]} />
                  )}
                </div>
              ),
            )
          )}
          {wporgOk.length > 1 && (
            <p className="text-sm text-muted-foreground">Combined active installs: {fmt(wporgOk.reduce((s, w) => s + w.active_installs, 0))}+</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
