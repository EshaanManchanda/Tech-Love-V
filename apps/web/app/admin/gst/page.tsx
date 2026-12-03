"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronLeft, ChevronRight, Download, Landmark, Plus } from "lucide-react";
import { toast } from "sonner";
import { api, apiDownload, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TableSkeletonRows } from "@/components/ui/table-skeleton";
import { PayoutDialog } from "./payout-dialog";
import { CalculatorCard, SettingsCard } from "./settings-card";
import { financialYearOf, inr, shiftFinancialYear, type GstSettings, type Payout } from "./shared";

interface Summary {
  financial_year: string;
  registered: boolean;
  threshold_paise: number;
  turnover_paise: number;
  threshold_used_percent: number;
  not_realised: number;
  missing_invoice_number: number;
  has_lut: boolean;
  months: { month: string; payouts: number; taxable: number; realised: number; ls_tax: Record<string, number> }[];
}

const monthLabel = (month: string) => new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });

export default function GstPage() {
  const queryClient = useQueryClient();
  const [fy, setFy] = useState(() => financialYearOf(new Date()));
  const [editing, setEditing] = useState<Payout | null | "new">(null);

  const settings = useQuery<{ settings: GstSettings; states: Record<string, string> }>({ queryKey: ["admin", "gst", "settings"], queryFn: () => api("/api/admin/gst/settings") });
  const summary = useQuery<Summary>({ queryKey: ["admin", "gst", "summary", fy], queryFn: () => api(`/api/admin/gst/summary?fy=${fy}`) });
  const payouts = useQuery<{ items: Payout[] }>({ queryKey: ["admin", "gst", "payouts", fy], queryFn: () => api(`/api/admin/gst/payouts?fy=${fy}`) });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["admin", "gst"] });

  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/admin/gst/payouts/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Payout deleted. It's kept in the audit log.");
      refresh();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Couldn't delete the payout."),
  });

  const download = async (path: string, filename: string) => {
    try {
      await apiDownload(path, filename);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Download failed.");
    }
  };

  const s = summary.data;
  const used = s ? Math.min(100, s.threshold_used_percent) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">GST</h1>
          <p className="text-sm text-muted-foreground">Your own GST: payouts from Lemon Squeezy, by Indian financial year.</p>
        </div>
        <div className="flex items-center gap-1" role="group" aria-label="Financial year">
          <Button variant="outline" size="icon" aria-label="Previous financial year" onClick={() => setFy(shiftFinancialYear(fy, -1))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <span className="min-w-24 text-center text-sm font-medium tabular-nums">FY {fy}</span>
          <Button variant="outline" size="icon" aria-label="Next financial year" onClick={() => setFy(shiftFinancialYear(fy, 1))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
        <p className="font-medium">How GST works with Lemon Squeezy</p>
        <p className="mt-1">
          Lemon Squeezy is the merchant of record: it sells to your customers and pays the tax on those sales itself. Your own supply is the service you provide to Lemon Squeezy, a company outside
          India, and the payouts are what you're paid for it. That's what this page tracks. Check the treatment (usually a zero-rated export of services) with your CA before you file.
        </p>
      </div>

      {/* Threshold */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Turnover this financial year</CardTitle>
          <CardDescription>{s?.registered ? "You're registered. Every payout needs an export invoice number." : "Compared against the registration threshold in your GST details."}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {summary.isError ? (
            <p className="text-sm text-destructive">Couldn't load the summary.</p>
          ) : (
            <>
              <p className="text-2xl font-semibold tabular-nums">
                {s ? inr(s.turnover_paise) : "…"}
                <span className="ml-2 text-sm font-normal text-muted-foreground">of {s ? inr(s.threshold_paise) : "…"}</span>
              </p>
              <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Share of the registration threshold" aria-valuenow={used} aria-valuemin={0} aria-valuemax={100}>
                <div className={cn("h-full rounded-full", used >= 100 ? "bg-destructive" : used >= 80 ? "bg-amber-500" : "bg-primary")} style={{ width: `${used}%` }} />
              </div>
              {s && !s.registered && s.threshold_used_percent >= 80 && (
                <p className="flex items-start gap-2 text-sm text-amber-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                  {s.threshold_used_percent >= 100 ? "You've passed the threshold. Talk to your CA about registering now." : `You're at ${s.threshold_used_percent}% of the threshold. Plan your registration with your CA.`}
                </p>
              )}
              {s && (
                <div className="flex flex-wrap gap-2 text-xs">
                  {s.not_realised > 0 && <Badge variant="warning">{s.not_realised} not yet received in the bank</Badge>}
                  {s.missing_invoice_number > 0 && <Badge variant="warning">{s.missing_invoice_number} need an export invoice number</Badge>}
                  {s.registered && <Badge variant={s.has_lut ? "success" : "warning"}>{s.has_lut ? "LUT filed for this year" : "No LUT for this year: exports would carry IGST"}</Badge>}
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* Monthly */}
      {s && s.months.length > 0 && (
        <Card className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Month</TableHead>
                <TableHead className="text-right">Payouts</TableHead>
                <TableHead className="text-right">INR value</TableHead>
                <TableHead className="text-right">INR received</TableHead>
                <TableHead className="text-right">
                  Tax LS collected <span className="font-normal">(not yours to pay)</span>
                </TableHead>
                {s.registered && <TableHead className="text-right">GSTR-1</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {s.months.map((m) => (
                <TableRow key={m.month}>
                  <TableCell className="whitespace-nowrap">{monthLabel(m.month)}</TableCell>
                  <TableCell className="text-right tabular-nums">{m.payouts}</TableCell>
                  <TableCell className="text-right tabular-nums">{inr(m.taxable)}</TableCell>
                  <TableCell className="text-right tabular-nums">{inr(m.realised)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {Object.entries(m.ls_tax).map(([currency, amount]) => new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(amount / 100)).join(" + ") || "—"}
                  </TableCell>
                  {s.registered && (
                    <TableCell className="text-right">
                      {m.payouts > 0 && (
                        <Button variant="ghost" size="sm" onClick={() => download(`/api/admin/gst/gstr1-exports?month=${m.month}`, `gstr1-exports-${m.month}.csv`)}>
                          <Download className="mr-1 h-3.5 w-3.5" aria-hidden />
                          Exports CSV
                        </Button>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      )}

      {/* Payouts register */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-lg font-semibold">Payouts</h2>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" className="min-h-11 sm:min-h-9" onClick={() => download(`/api/admin/gst/payouts?fy=${fy}&format=csv`, `gst-payouts-${fy}.csv`)}>
              <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Export CSV
            </Button>
            <Button size="sm" className="min-h-11 sm:min-h-9" onClick={() => setEditing("new")}>
              <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Record payout
            </Button>
          </div>
        </div>
        <Card className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Reference</TableHead>
                <TableHead className="text-right">Paid out</TableHead>
                <TableHead className="text-right">INR value</TableHead>
                <TableHead>Received</TableHead>
                <TableHead>Invoice no.</TableHead>
                <TableHead>
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {payouts.isLoading && <TableSkeletonRows cols={7} />}
              {payouts.data?.items.map((p) => (
                <TableRow key={p._id}>
                  <TableCell className="whitespace-nowrap">{new Date(`${p.payout_date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}</TableCell>
                  <TableCell className="font-mono text-xs">{p.reference}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{new Intl.NumberFormat("en-IN", { style: "currency", currency: p.currency }).format(p.amount / 100)}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{inr(p.inr_taxable_value)}</TableCell>
                  <TableCell className="whitespace-nowrap">
                    {p.inr_realised === null ? (
                      <Badge variant="warning">Not yet</Badge>
                    ) : (
                      <>
                        <span className="tabular-nums">{inr(p.inr_realised)}</span>
                        {p.bank_reference && <div className="text-xs text-muted-foreground">{p.bank_reference}</div>}
                      </>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{p.export_invoice_number ?? <span className="font-sans text-muted-foreground">—</span>}</TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-2">
                      <Button variant="outline" size="sm" onClick={() => setEditing(p)}>
                        Edit
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={remove.isPending}
                        onClick={() => {
                          if (confirm(`Delete payout ${p.reference}? It stays in the audit log.`)) remove.mutate(p._id);
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {payouts.isError && (
            <EmptyState
              icon={AlertTriangle}
              title="Couldn't load payouts"
              description="Check that the API is running, then try again."
              action={
                <Button variant="outline" size="sm" onClick={() => payouts.refetch()}>
                  Try again
                </Button>
              }
            />
          )}
          {payouts.data?.items.length === 0 && (
            <EmptyState
              icon={Landmark}
              title={`No payouts recorded for FY ${fy}`}
              description="Add each Lemon Squeezy payout as it arrives: the reference and amount from its payout invoice, and the INR credit from your bank."
              action={
                <Button size="sm" onClick={() => setEditing("new")}>
                  Record payout
                </Button>
              }
            />
          )}
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        {settings.data ? <SettingsCard key={`settings:${JSON.stringify(settings.data.settings)}`} settings={settings.data.settings} states={settings.data.states} /> : <Card className="h-64 animate-pulse" />}
        {settings.data && <CalculatorCard key={`calc:${JSON.stringify(settings.data.settings)}`} states={settings.data.states} />}
      </div>

      {editing && <PayoutDialog key={editing === "new" ? "new" : editing._id} payout={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={refresh} />}
    </div>
  );
}
