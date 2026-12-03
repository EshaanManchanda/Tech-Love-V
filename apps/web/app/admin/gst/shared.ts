import { formatPrice } from "@/lib/price";

export interface GstSettings {
  legal_name: string | null;
  address: string | null;
  state_code: string | null;
  gstin: string | null;
  registered_on: string | null;
  sac_code: string | null;
  rate_percent: number | null;
  prices_include_gst: boolean;
  threshold_paise: number;
  luts: { financial_year: string; arn: string }[];
}

export interface Payout {
  _id: string;
  reference: string;
  payout_date: string;
  currency: string;
  amount: number;
  inr_taxable_value: number;
  inr_realised: number | null;
  realised_on: string | null;
  bank_reference: string | null;
  export_invoice_number: string | null;
  notes: string | null;
}

export const inr = (paise: number) => formatPrice(paise / 100, "INR");

/** "1,23,456.78" → 12345678 paise; null when blank, NaN when not a number. */
export function toMinorUnits(text: string): number | null {
  const clean = text.replace(/[,\s₹$]/g, "");
  if (clean === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return Number.NaN;
  return Math.round(Number(clean) * 100);
}

export const fromMinorUnits = (value: number | null) => (value === null ? "" : (value / 100).toFixed(2));

/** Indian financial year (April–March) containing a date, e.g. "2026-27". */
export function financialYearOf(date: Date): string {
  const ist = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(date);
  const [y, m] = ist.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

export function shiftFinancialYear(fy: string, by: number): string {
  const start = Number(fy.slice(0, 4)) + by;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}
