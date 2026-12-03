// Indian GST rules used by the admin GST register and the (future) direct-billing calculator.
// Sources, checked 2026-12-02 on cbic-gst.gov.in / taxinformation.cbic.gov.in:
//   CGST Act s.22 (registration threshold), IGST Act s.2(6) (export of services), s.12 (place of supply),
//   s.16 (zero-rated supply, LUT), CGST Rule 46 (invoice particulars, export endorsement).
// The GST rate and SAC code are NOT hard-coded: they are settings the owner (or their CA) enters,
// because rates are changed by notification.

/** GST state codes (first two digits of a GSTIN). 96 = "Other Countries" in GSTR-1, used for exports. */
export const GST_STATES: Record<string, string> = {
  "01": "Jammu and Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "26": "Dadra and Nagar Haveli and Daman and Diu",
  "27": "Maharashtra",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman and Nicobar Islands",
  "36": "Telangana",
  "37": "Andhra Pradesh",
  "38": "Ladakh",
  "97": "Other Territory",
};
export const EXPORT_PLACE_OF_SUPPLY = "96";

/** CGST Act s.22(1): ₹20 lakh, in paise. (₹10 lakh for some special category states: set it in GST settings.) */
export const DEFAULT_THRESHOLD_PAISE = 20_00_000_00;

/** Rule 46 proviso: wording required on an export invoice issued under LUT. */
export const LUT_ENDORSEMENT = "SUPPLY MEANT FOR EXPORT UNDER BOND OR LETTER OF UNDERTAKING WITHOUT PAYMENT OF INTEGRATED TAX";

const GSTIN_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GSTIN_FORMAT = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** Format, known state code, and the 15th-character checksum. */
export function isValidGstin(gstin: string): boolean {
  if (!GSTIN_FORMAT.test(gstin) || !GST_STATES[gstin.slice(0, 2)]) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = GSTIN_CHARS.indexOf(gstin[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36] === gstin[14];
}

/** Indian financial year label ("2026-27") for a YYYY-MM-DD date: April to March. */
export function financialYear(isoDate: string): string {
  const [y, m] = isoDate.split("-").map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** First and last day (YYYY-MM-DD, inclusive) of a financial year label. */
export function financialYearRange(fy: string): { from: string; to: string } {
  const start = Number(fy.slice(0, 4));
  return { from: `${start}-04-01`, to: `${start + 1}-03-31` };
}

/** Today's date in India, as YYYY-MM-DD. */
export function todayInIndia(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
}

export interface GstSupplier {
  state_code: string | null;
  gstin: string | null;
  rate_percent: number | null;
  prices_include_gst: boolean;
  luts: { financial_year: string; arn: string }[];
}

export interface GstCustomer {
  country: string; // ISO 3166-1 alpha-2
  state_code?: string | null; // for Indian customers without a GSTIN: their address on record
  gstin?: string | null;
}

export type GstResult =
  | { charge: false; reason: "not_registered"; taxable: number; total: number }
  | {
      charge: true;
      supply: "intra_state" | "inter_state" | "export";
      place_of_supply: string;
      rate_percent: number;
      taxable: number;
      cgst: number;
      sgst: number;
      igst: number;
      total: number;
      with_lut?: boolean;
      endorsement?: string;
    };

export class GstConfigError extends Error {}

/**
 * Tax on one supply of a digital service, all amounts in paise.
 * - Not registered (no GSTIN): no GST may be charged.
 * - Customer outside India: export (IGST s.2(6)); zero IGST under an LUT for that financial year, else IGST at the rate.
 *   (Export also needs payment in convertible foreign exchange: that's on the payment, not checked here.)
 * - Customer in India: place of supply is the registered customer's GSTIN state, else the address on record,
 *   else the supplier's state (IGST s.12). Same state as supplier: CGST + SGST; otherwise IGST.
 */
export function calculateGst(supplier: GstSupplier, customer: GstCustomer, amountPaise: number, isoDate: string): GstResult {
  if (!Number.isInteger(amountPaise) || amountPaise < 0) throw new GstConfigError("Amount must be a whole number of paise, 0 or more.");
  if (!supplier.gstin) return { charge: false, reason: "not_registered", taxable: amountPaise, total: amountPaise };
  if (supplier.rate_percent === null) throw new GstConfigError("Set the GST rate in GST settings first.");
  const supplierState = supplier.gstin.slice(0, 2);
  const rate = supplier.rate_percent;

  let supply: "intra_state" | "inter_state" | "export";
  let placeOfSupply: string;
  if (customer.country.toUpperCase() !== "IN") {
    supply = "export";
    placeOfSupply = EXPORT_PLACE_OF_SUPPLY;
  } else {
    if (customer.gstin && !isValidGstin(customer.gstin)) throw new GstConfigError("Customer GSTIN is not valid.");
    if (customer.state_code && !GST_STATES[customer.state_code]) throw new GstConfigError("Unknown customer state code.");
    placeOfSupply = customer.gstin?.slice(0, 2) ?? customer.state_code ?? supplierState;
    supply = placeOfSupply === supplierState ? "intra_state" : "inter_state";
  }

  const withLut = supply === "export" && supplier.luts.some((l) => l.financial_year === financialYear(isoDate));
  const effectiveRate = withLut ? 0 : rate;
  // Inclusive prices: back the tax out so the customer still pays exactly the list price.
  let taxable = supplier.prices_include_gst ? Math.round((amountPaise * 100) / (100 + effectiveRate)) : amountPaise;
  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  if (supply === "intra_state") cgst = sgst = Math.round((taxable * effectiveRate) / 200);
  else igst = Math.round((taxable * effectiveRate) / 100);
  if (supplier.prices_include_gst) taxable = amountPaise - cgst - sgst - igst;

  return {
    charge: true,
    supply,
    place_of_supply: placeOfSupply,
    rate_percent: effectiveRate,
    taxable,
    cgst,
    sgst,
    igst,
    total: taxable + cgst + sgst + igst,
    ...(supply === "export" ? { with_lut: withLut, ...(withLut ? { endorsement: LUT_ENDORSEMENT } : {}) } : {}),
  };
}
