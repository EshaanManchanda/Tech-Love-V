"use client";

import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ErrorText } from "@/components/ui/error-text";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fromMinorUnits, inr, toMinorUnits, type GstSettings } from "./shared";

// Codes "10".."38" are integer-like keys, which JS objects list before "01".."09": sort explicitly.
const stateOptions = (states: Record<string, string>) => Object.entries(states).sort(([a], [b]) => a.localeCompare(b));

const selectClass = "min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm sm:min-h-9";

export function SettingsCard({ settings, states }: { settings: GstSettings; states: Record<string, string> }) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    legal_name: settings.legal_name ?? "",
    address: settings.address ?? "",
    state_code: settings.state_code ?? "",
    gstin: settings.gstin ?? "",
    registered_on: settings.registered_on ?? "",
    sac_code: settings.sac_code ?? "",
    rate_percent: settings.rate_percent === null ? "" : String(settings.rate_percent),
    prices_include_gst: settings.prices_include_gst,
    threshold: fromMinorUnits(settings.threshold_paise),
    luts: settings.luts,
  });
  const [error, setError] = useState<string>();
  const text = (name: "legal_name" | "address" | "gstin" | "registered_on" | "sac_code" | "rate_percent" | "threshold") => ({
    id: `gst-${name}`,
    value: form[name],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value }),
  });

  const save = useMutation({
    mutationFn: (body: object) => api("/api/admin/gst/settings", { method: "PUT", body: JSON.stringify(body) }),
    onSuccess: () => {
      toast.success("GST settings saved.");
      queryClient.invalidateQueries({ queryKey: ["admin", "gst"] });
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : "Couldn't save settings."),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);
    const threshold = toMinorUnits(form.threshold);
    const rate = form.rate_percent.trim() === "" ? null : Number(form.rate_percent);
    if (threshold === null || Number.isNaN(threshold) || threshold <= 0) return setError("Enter the registration threshold in rupees.");
    if (rate !== null && (Number.isNaN(rate) || rate < 0 || rate > 40)) return setError("GST rate is a percentage between 0 and 40.");
    save.mutate({ ...form, threshold: undefined, threshold_paise: threshold, rate_percent: rate, gstin: form.gstin.trim().toUpperCase(), luts: form.luts.filter((l) => l.financial_year || l.arn) });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Your GST details</CardTitle>
        <CardDescription>Leave anything you don't have yet blank. Fill in the GSTIN, rate and SAC code once you're registered, from your registration certificate and your CA.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="gst-legal_name">Legal name</Label>
            <Input {...text("legal_name")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gst-state_code">State</Label>
            <select id="gst-state_code" className={selectClass} value={form.state_code} onChange={(e) => setForm({ ...form, state_code: e.target.value })}>
              <option value="">Choose your state</option>
              {stateOptions(states).map(([code, name]) => (
                <option key={code} value={code}>
                  {code} · {name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="gst-address">Business address</Label>
            <Input {...text("address")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gst-gstin">GSTIN</Label>
            <Input id="gst-gstin" value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} maxLength={15} placeholder="Not registered yet" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gst-registered_on">Registered from</Label>
            <Input type="date" {...text("registered_on")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gst-sac_code">SAC code</Label>
            <Input inputMode="numeric" {...text("sac_code")} maxLength={8} placeholder="Ask your CA" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gst-rate_percent">GST rate (%)</Label>
            <Input inputMode="decimal" {...text("rate_percent")} placeholder="Ask your CA" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="gst-threshold">Registration threshold (₹)</Label>
            <Input inputMode="decimal" {...text("threshold")} />
            <p className="text-xs text-muted-foreground">₹20 lakh by default (CGST Act s.22). Check with your CA whether a lower limit applies in your state.</p>
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm sm:mt-6">
            <input type="checkbox" className="h-4 w-4" checked={form.prices_include_gst} onChange={(e) => setForm({ ...form, prices_include_gst: e.target.checked })} />
            My prices already include GST (for direct billing)
          </label>

          <fieldset className="space-y-2 sm:col-span-2">
            <legend className="text-sm font-medium">Letters of Undertaking (LUT), one per financial year</legend>
            <p className="text-xs text-muted-foreground">With an LUT for the year, exports are zero-rated without paying IGST. You file it on the GST portal (form RFD-11).</p>
            {form.luts.map((lut, i) => (
              <div key={i} className="flex gap-2">
                <Input
                  aria-label="Financial year"
                  placeholder="2026-27"
                  className="w-28"
                  value={lut.financial_year}
                  onChange={(e) => setForm({ ...form, luts: form.luts.map((l, j) => (j === i ? { ...l, financial_year: e.target.value } : l)) })}
                />
                <Input aria-label="LUT ARN" placeholder="ARN" value={lut.arn} onChange={(e) => setForm({ ...form, luts: form.luts.map((l, j) => (j === i ? { ...l, arn: e.target.value } : l)) })} />
                <Button type="button" variant="ghost" size="icon" aria-label="Remove LUT" onClick={() => setForm({ ...form, luts: form.luts.filter((_, j) => j !== i) })}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => setForm({ ...form, luts: [...form.luts, { financial_year: "", arn: "" }] })}>
              <Plus className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              Add LUT
            </Button>
          </fieldset>

          <div className="flex items-center gap-3 sm:col-span-2">
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Saving…" : "Save GST details"}
            </Button>
            <ErrorText>{error}</ErrorText>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

interface CalcResult {
  charge: boolean;
  reason?: string;
  supply?: "intra_state" | "inter_state" | "export";
  place_of_supply?: string;
  rate_percent?: number;
  taxable: number;
  cgst?: number;
  sgst?: number;
  igst?: number;
  total: number;
  endorsement?: string;
}

const SUPPLY_LABEL = { intra_state: "Same state: CGST + SGST", inter_state: "Other state: IGST", export: "Export of services" };

/** Try the rules before direct billing exists: what an invoice would charge a given customer. */
export function CalculatorCard({ states }: { states: Record<string, string> }) {
  const [amount, setAmount] = useState("249");
  const [country, setCountry] = useState("IN");
  const [stateCode, setStateCode] = useState("");
  const [gstin, setGstin] = useState("");
  const calc = useMutation<CalcResult, Error>({
    mutationFn: () => api("/api/admin/gst/calculate", { method: "POST", body: JSON.stringify({ amount: toMinorUnits(amount), customer: { country, state_code: stateCode, gstin } }) }),
  });
  const amountPaise = toMinorUnits(amount);
  const r = calc.data;

  return (
    <Card>
      <CardHeader>
        <CardTitle>GST calculator</CardTitle>
        <CardDescription>For billing customers directly. Lemon Squeezy orders don't use this: Lemon Squeezy charges its own tax.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (amountPaise !== null && !Number.isNaN(amountPaise)) calc.mutate();
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="calc-amount">Amount (₹)</Label>
            <Input id="calc-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="calc-country">Customer country</Label>
            <Input id="calc-country" maxLength={2} value={country} onChange={(e) => setCountry(e.target.value.toUpperCase())} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="calc-state">Customer state</Label>
            <select id="calc-state" className={selectClass} value={stateCode} disabled={country !== "IN"} onChange={(e) => setStateCode(e.target.value)}>
              <option value="">Not known</option>
              {stateOptions(states).map(([code, name]) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="calc-gstin">Customer GSTIN</Label>
            <Input id="calc-gstin" maxLength={15} disabled={country !== "IN"} value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} placeholder="Optional" />
          </div>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={calc.isPending || amountPaise === null || Number.isNaN(amountPaise)}>
              Calculate
            </Button>
          </div>
        </form>
        {calc.error && <ErrorText>{calc.error.message}</ErrorText>}
        {r && !r.charge && <p className="rounded-md bg-muted p-3 text-sm">No GST: you aren't registered, so you can't charge it. The customer pays {inr(r.total)}.</p>}
        {r?.charge && (
          <dl className="grid gap-x-6 gap-y-1 rounded-md bg-muted p-3 text-sm sm:grid-cols-2">
            <dt className="text-muted-foreground">Supply</dt>
            <dd>{SUPPLY_LABEL[r.supply!]}</dd>
            <dt className="text-muted-foreground">Place of supply</dt>
            <dd>
              {r.place_of_supply} · {r.place_of_supply === "96" ? "Other countries" : states[r.place_of_supply!]}
            </dd>
            <dt className="text-muted-foreground">Taxable value</dt>
            <dd className="tabular-nums">{inr(r.taxable)}</dd>
            {r.supply === "intra_state" ? (
              <>
                <dt className="text-muted-foreground">CGST {r.rate_percent! / 2}%</dt>
                <dd className="tabular-nums">{inr(r.cgst!)}</dd>
                <dt className="text-muted-foreground">SGST {r.rate_percent! / 2}%</dt>
                <dd className="tabular-nums">{inr(r.sgst!)}</dd>
              </>
            ) : (
              <>
                <dt className="text-muted-foreground">IGST {r.rate_percent}%</dt>
                <dd className="tabular-nums">{inr(r.igst!)}</dd>
              </>
            )}
            <dt className="font-medium">Invoice total</dt>
            <dd className="font-medium tabular-nums">{inr(r.total)}</dd>
            {r.endorsement && <dd className="pt-2 text-xs text-muted-foreground sm:col-span-2">Print on the invoice: “{r.endorsement}”</dd>}
          </dl>
        )}
      </CardContent>
    </Card>
  );
}
