// CSV for spreadsheets. Values starting with = + - @ (or tab/CR) are prefixed with ' so Excel and
// Sheets don't run them as formulas (customer names and emails are user-supplied).
type Cell = string | number | boolean | null | undefined;

export function csvCell(value: Cell): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: Record<string, Cell>[]): string {
  if (rows.length === 0) return "";
  const cols = Object.keys(rows[0]);
  return [cols.map(csvCell).join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join("\n");
}

export function downloadBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadCsv(filename: string, rows: Record<string, Cell>[]) {
  if (rows.length === 0) return;
  // BOM so Excel opens UTF-8 (₹, names) correctly.
  downloadBlob(filename, new Blob(["﻿", toCsv(rows)], { type: "text/csv;charset=utf-8" }));
}
