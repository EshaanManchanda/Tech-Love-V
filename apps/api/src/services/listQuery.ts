import type { Request, Response } from "express";
import { z } from "zod";

// Shared parsing for admin list endpoints: ?q=&sort=&order=&page=&limit=&format=csv.
// `sort` is checked against each route's allowlist, so a client can't sort (or probe) by arbitrary fields.

export const MAX_LIMIT = 100;
// ponytail: CSV export loads matching rows into memory; switch to a cursor stream if a list outgrows this.
export const CSV_MAX_ROWS = 10_000;

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export interface ListParams<S extends string> {
  q: string;
  sort: S;
  order: 1 | -1;
  page: number;
  limit: number;
  /** false when the client didn't ask for a page: the route answers with the old bare array. */
  paged: boolean;
  csv: boolean;
}

export function parseList<S extends string>(req: Request, sortable: readonly [S, ...S[]], defaultSort: S, defaultOrder: "asc" | "desc" = "desc") {
  return z
    .object({
      q: z.string().trim().max(200).default(""),
      sort: z.enum(sortable).default(defaultSort as never),
      order: z.enum(["asc", "desc"]).default(defaultOrder),
      page: z.coerce.number().int().min(1).max(100_000).optional(),
      limit: z.coerce.number().int().min(1).max(MAX_LIMIT).default(25),
      format: z.enum(["json", "csv"]).default("json"),
    })
    .transform(
      (d): ListParams<S> => ({
        q: d.q,
        sort: d.sort as S,
        order: d.order === "asc" ? 1 : -1,
        page: d.page ?? 1,
        limit: d.limit,
        paged: d.page !== undefined,
        csv: d.format === "csv",
      }),
    )
    .safeParse(req.query);
}

export function badQuery(res: Response, error: z.ZodError) {
  const issue = error.issues[0];
  return res.status(400).json({ error: { code: "INVALID_INPUT", message: `${issue.path.join(".") || "query"}: ${issue.message}` } });
}

type Cell = string | number | boolean | Date | null | undefined;

/** Values starting with = + - @ get a leading ' so spreadsheets don't run them as formulas. */
export function csvCell(value: Cell): string {
  let s = value === null || value === undefined ? "" : value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function sendCsv(res: Response, filename: string, columns: string[], rows: Cell[][]) {
  const body = [columns.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\n");
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename.replace(/[^\w.-]/g, "_")}"`);
  res.setHeader("Cache-Control", "no-store");
  res.send(`﻿${body}`);
}
