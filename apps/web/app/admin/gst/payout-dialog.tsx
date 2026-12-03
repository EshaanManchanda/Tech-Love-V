"use client";

import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ErrorText } from "@/components/ui/error-text";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { fromMinorUnits, toMinorUnits, type Payout } from "./shared";

const EMPTY = { reference: "", payout_date: "", currency: "USD", amount: "", inr_taxable_value: "", inr_realised: "", realised_on: "", bank_reference: "", export_invoice_number: "", notes: "" };

/** Add or edit one Lemon Squeezy payout (`payout` null = add). Mount it with a key per payout so each opens fresh. */
export function PayoutDialog({ payout, onClose, onSaved }: { payout: Payout | null; onClose: () => void; onSaved: () => void }) {
  const initial = payout
    ? {
        reference: payout.reference,
        payout_date: payout.payout_date,
        currency: payout.currency,
        amount: fromMinorUnits(payout.amount),
        inr_taxable_value: fromMinorUnits(payout.inr_taxable_value),
        inr_realised: fromMinorUnits(payout.inr_realised),
        realised_on: payout.realised_on ?? "",
        bank_reference: payout.bank_reference ?? "",
        export_invoice_number: payout.export_invoice_number ?? "",
        notes: payout.notes ?? "",
      }
    : EMPTY;
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const field = (name: keyof typeof EMPTY) => ({ id: `payout-${name}`, value: form[name], onChange: (e: { target: { value: string } }) => setForm({ ...form, [name]: e.target.value }) });

  const save = useMutation({
    mutationFn: (body: object) => api(payout ? `/api/admin/gst/payouts/${payout._id}` : "/api/admin/gst/payouts", { method: payout ? "PUT" : "POST", body: JSON.stringify(body) }),
    onSuccess: () => {
      toast.success(payout ? "Payout updated." : "Payout recorded.");
      onSaved();
      onClose();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Couldn't save the payout."),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const amount = toMinorUnits(form.amount);
    const taxable = toMinorUnits(form.inr_taxable_value);
    const realised = toMinorUnits(form.inr_realised);
    const next: Record<string, string> = {};
    if (!form.reference.trim()) next.reference = "Enter the payout reference from Lemon Squeezy.";
    if (!form.payout_date) next.payout_date = "Enter the payout date.";
    if (!/^[A-Za-z]{3}$/.test(form.currency.trim())) next.currency = "3-letter code, e.g. USD.";
    if (amount === null || Number.isNaN(amount) || amount <= 0) next.amount = "Enter the amount paid out, e.g. 1200.00.";
    if (taxable === null || Number.isNaN(taxable) || taxable <= 0) next.inr_taxable_value = "Enter the INR value, e.g. 100000.00.";
    if (realised !== null && Number.isNaN(realised)) next.inr_realised = "Enter a number, e.g. 99500.00.";
    if ((realised === null) !== (form.realised_on === "")) next.realised_on = "Give both the INR received and the date, or neither.";
    if (form.export_invoice_number && !/^[A-Za-z0-9/-]{1,16}$/.test(form.export_invoice_number.trim())) next.export_invoice_number = "Up to 16 letters, digits, - or /.";
    setErrors(next);
    if (Object.keys(next).length) return;
    save.mutate({ ...form, amount, inr_taxable_value: taxable, inr_realised: realised });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{payout ? "Edit payout" : "Record a payout"}</DialogTitle>
          <DialogDescription>Copy these from the Lemon Squeezy payout invoice (Settings → Payouts) and your bank's credit advice or FIRC.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="payout-reference">Lemon Squeezy payout reference</Label>
            <Input {...field("reference")} placeholder="Payout invoice number" />
            <ErrorText>{errors.reference}</ErrorText>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="payout-payout_date">Payout date</Label>
            <Input type="date" {...field("payout_date")} />
            <ErrorText>{errors.payout_date}</ErrorText>
          </div>
          <div className="grid grid-cols-[5rem_1fr] gap-2">
            <div className="space-y-1.5">
              <Label htmlFor="payout-currency">Currency</Label>
              <Input id="payout-currency" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} maxLength={3} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="payout-amount">Amount</Label>
              <Input inputMode="decimal" {...field("amount")} placeholder="1200.00" />
            </div>
            <div className="col-span-2">
              <ErrorText>{errors.currency ?? errors.amount}</ErrorText>
            </div>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="payout-inr_taxable_value">INR value for the return (₹)</Label>
            <Input inputMode="decimal" {...field("inr_taxable_value")} placeholder="100000.00" />
            <p className="text-xs text-muted-foreground">The rupee value your CA reports for this payout, at the exchange rate they use.</p>
            <ErrorText>{errors.inr_taxable_value}</ErrorText>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="payout-inr_realised">INR received (₹)</Label>
            <Input inputMode="decimal" {...field("inr_realised")} placeholder="Leave blank until credited" />
            <ErrorText>{errors.inr_realised}</ErrorText>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="payout-realised_on">Received on</Label>
            <Input type="date" {...field("realised_on")} />
            <ErrorText>{errors.realised_on}</ErrorText>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="payout-bank_reference">Bank / FIRC reference</Label>
            <Input {...field("bank_reference")} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="payout-export_invoice_number">Your export invoice no.</Label>
            <Input {...field("export_invoice_number")} maxLength={16} placeholder="Once registered" />
            <ErrorText>{errors.export_invoice_number}</ErrorText>
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="payout-notes">Notes</Label>
            <Input {...field("notes")} />
          </div>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? "Saving…" : "Save payout"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
