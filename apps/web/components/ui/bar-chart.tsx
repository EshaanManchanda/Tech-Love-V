"use client";

import { cn } from "@/lib/utils";

// Daily column chart (stacked when given several series), built in plain HTML so labels never scale.
// Marks follow the dataviz spec: <=24px columns, 4px rounded tops, 2px surface gaps, hairline grid,
// a legend for 2+ series, a hover/focus tooltip per day, and a table view (some series colours sit
// below 3:1 on white, so the table is required, not optional).

export interface BarSeries {
  key: string;
  label: string;
  /** Categorical slot colour, in fixed order: blue, orange, aqua (validated together). */
  color: string;
}

export const SERIES_COLORS = ["#257de0", "#f47230", "#00b894"] as const;

type Row = { date: string } & Record<string, number | string>;

function niceMax(value: number): number {
  if (value <= 0) return 4;
  const pow = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((m) => m * pow >= value)! * pow;
  return Math.max(step, 4);
}

// "2026-11-05" → "5 Nov"; "2026-11" (monthly series) → "Nov 2026".
const fmtDate = (iso: string) =>
  iso.length === 7
    ? new Date(`${iso}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" })
    : new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const fmtNum = (n: number) => n.toLocaleString("en-IN");

export function BarChart({
  title,
  data,
  series,
  height = 160,
  formatValue = fmtNum,
  formatTick,
}: {
  title: string;
  data: Row[];
  series: BarSeries[];
  height?: number;
  /** Tooltip, table and summary values (e.g. money). Defaults to a plain count. */
  formatValue?: (n: number) => string;
  /** Y-axis labels; pass a compact formatter when values are wide. Defaults to formatValue. */
  formatTick?: (n: number) => string;
}) {
  const tick = formatTick ?? formatValue;
  const totals = data.map((d) => series.reduce((sum, s) => sum + Number(d[s.key] ?? 0), 0));
  const max = niceMax(Math.max(0, ...totals));
  const ticks = [max, max / 2, 0];
  const dense = data.length > 31;
  const summary = `${title}: ${formatValue(totals.reduce((a, b) => a + b, 0))} in total over ${data.length} ${data[0]?.date.length === 7 ? "months" : "days"}, peak ${formatValue(Math.max(0, ...totals))}.`;

  return (
    <figure className="space-y-3">
      {series.length > 1 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {series.map((s) => (
            <li key={s.key} className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
              {s.label}
            </li>
          ))}
        </ul>
      )}

      <div className="flex gap-2" role="img" aria-label={summary}>
        {/* y-axis */}
        <div className={cn("relative shrink-0 text-right", formatTick || formatValue !== fmtNum ? "w-12" : "w-8", " text-[11px] tabular-nums text-muted-foreground")} style={{ height }} aria-hidden>
          {ticks.map((t, i) => (
            <span key={t} className="absolute right-0 -translate-y-1/2" style={{ top: `${(i / 2) * 100}%` }}>
              {tick(t)}
            </span>
          ))}
        </div>

        <div className="relative flex-1">
          {/* hairline grid */}
          {ticks.map((t, i) => (
            <div key={t} className="absolute inset-x-0 border-t border-border" style={{ top: `${(i / 2) * (height - 1)}px` }} aria-hidden />
          ))}

          <div className={cn("relative flex items-end", dense ? "gap-px" : "gap-[2px]")} style={{ height }}>
            {data.map((d, i) => {
              const parts = series.map((s) => ({ ...s, value: Number(d[s.key] ?? 0) })).filter((p) => p.value > 0);
              return (
                <div
                  key={d.date}
                  tabIndex={0}
                  className="group relative flex h-full min-w-0 flex-1 cursor-default items-end justify-center outline-none focus-visible:bg-muted hover:bg-muted/60"
                  aria-label={`${fmtDate(d.date)}: ${series.map((s) => `${s.label} ${formatValue(Number(d[s.key] ?? 0))}`).join(", ")}`}
                >
                  {/* stacked column: first series at the baseline, 2px surface gaps, rounded top only */}
                  <div className="flex w-full max-w-6 flex-col-reverse gap-[2px]" style={{ height: `${(totals[i] / max) * 100}%` }}>
                    {parts.map((p, j) => (
                      <div
                        key={p.key}
                        className={cn("w-full", j === parts.length - 1 && "rounded-t")}
                        style={{ background: p.color, flexGrow: p.value, flexBasis: 0, minHeight: 1 }}
                      />
                    ))}
                  </div>

                  {/* tooltip */}
                  <div
                    className={cn(
                      "pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-md border bg-card text-card-foreground px-2 py-1.5 text-xs shadow-md group-hover:block group-focus-visible:block",
                      i < data.length / 3 ? "left-0" : i > (data.length * 2) / 3 ? "right-0" : "left-1/2 -translate-x-1/2",
                    )}
                    aria-hidden
                  >
                    <p className="mb-1 font-medium">{fmtDate(d.date)}</p>
                    {series.map((s) => (
                      <p key={s.key} className="flex items-center gap-1.5 tabular-nums">
                        <span className="h-2 w-2 rounded-sm" style={{ background: s.color }} />
                        {s.label}: {formatValue(Number(d[s.key] ?? 0))}
                      </p>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* x-axis: first, middle, last day */}
          {data.length > 0 && (
            <div className="mt-1 flex justify-between text-[11px] text-muted-foreground" aria-hidden>
              <span>{fmtDate(data[0].date)}</span>
              <span>{fmtDate(data[Math.floor((data.length - 1) / 2)].date)}</span>
              <span>{fmtDate(data[data.length - 1].date)}</span>
            </div>
          )}
        </div>
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Table view</summary>
        <div className="mt-2 max-h-64 overflow-auto rounded-md border">
          <table className="w-full text-xs tabular-nums">
            <thead className="sticky top-0 bg-muted">
              <tr>
                <th className="px-2 py-1.5 text-left font-medium">Date</th>
                {series.map((s) => (
                  <th key={s.key} className="px-2 py-1.5 text-right font-medium">
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...data].reverse().map((d) => (
                <tr key={d.date} className="border-t">
                  <td className="px-2 py-1">{d.date}</td>
                  {series.map((s) => (
                    <td key={s.key} className="px-2 py-1 text-right">
                      {formatValue(Number(d[s.key] ?? 0))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
