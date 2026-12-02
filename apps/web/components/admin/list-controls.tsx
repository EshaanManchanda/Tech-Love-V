"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Download, Search } from "lucide-react";
import { toast } from "sonner";
import { apiDownload, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TableHead } from "@/components/ui/table";

// Admin list state lives in the URL (?q=&status=&sort=&order=&page=), so a filtered view survives a
// reload and can be shared. Changing anything but the page goes back to page 1.

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}

export function useListParams(defaults: Record<string, string>) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const get = (key: string) => searchParams.get(key) ?? defaults[key] ?? "";

  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(searchParams.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value === "" || value === defaults[key]) next.delete(key);
      else next.set(key, value);
    }
    if (!("page" in patch)) next.delete("page");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  /** Query string for the API: defaults filled in, empty values dropped. */
  const apiQuery = (keys: string[], extra: Record<string, string> = {}) => {
    const out = new URLSearchParams();
    for (const key of keys) if (get(key)) out.set(key, get(key));
    for (const [key, value] of Object.entries(extra)) out.set(key, value);
    return out.toString();
  };

  const filtered = Array.from(searchParams.keys()).some((k) => !["page", "sort", "order", "limit"].includes(k));
  return { get, set, apiQuery, filtered, clear: () => router.replace(pathname, { scroll: false }) };
}

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  useEffect(() => {
    if (text === value) return;
    const t = setTimeout(() => onChange(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]); // only the typed text restarts the debounce

  return (
    <div className="relative w-full sm:max-w-xs">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input type="search" aria-label={placeholder} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} className="min-h-11 pl-8 sm:min-h-9" />
    </div>
  );
}

export function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <label className="flex items-center">
      <span className="sr-only">{label}</span>
      <select
        className="min-h-11 rounded-md border border-input bg-background px-3 text-sm sm:min-h-9"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function SortableHead({
  field,
  label,
  sort,
  order,
  onSort,
  className,
}: {
  field: string;
  label: string;
  sort: string;
  order: string;
  onSort: (field: string, order: "asc" | "desc") => void;
  className?: string;
}) {
  const active = sort === field;
  const Icon = !active ? ArrowUpDown : order === "asc" ? ArrowUp : ArrowDown;
  return (
    <TableHead className={className} aria-sort={active ? (order === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        className={cn("-ml-2 inline-flex min-h-9 items-center gap-1 rounded px-2 hover:bg-muted hover:text-foreground", active && "text-foreground")}
        onClick={() => onSort(field, active && order === "desc" ? "asc" : "desc")}
      >
        {label}
        <Icon className="h-3.5 w-3.5" aria-hidden />
      </button>
    </TableHead>
  );
}

export function Pagination({ page, limit, total, onPage }: { page: number; limit: number; total: number; onPage: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / limit));
  if (total === 0) return null;
  const first = (page - 1) * limit + 1;
  const last = Math.min(page * limit, total);
  return (
    <nav className="flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-sm" aria-label="Pagination">
      <p className="text-muted-foreground" aria-live="polite">
        {first.toLocaleString("en-IN")}–{last.toLocaleString("en-IN")} of {total.toLocaleString("en-IN")}
      </p>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" className="min-h-11 sm:min-h-8" onClick={() => onPage(page - 1)} disabled={page <= 1}>
          <ChevronLeft className="h-4 w-4" aria-hidden />
          Previous
        </Button>
        <span className="tabular-nums text-muted-foreground">
          Page {page} of {pages}
        </span>
        <Button variant="outline" size="sm" className="min-h-11 sm:min-h-8" onClick={() => onPage(page + 1)} disabled={page >= pages}>
          Next
          <ChevronRight className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </nav>
  );
}

/** Exports every row matching the current filters (not just this page) as CSV, from the API. */
export function ExportButton({ path, query, filename }: { path: string; query: string; filename: string }) {
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      await apiDownload(`${path}?${query ? `${query}&` : ""}format=csv`, filename);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Export failed.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button variant="outline" size="sm" className="min-h-11 sm:min-h-9" onClick={run} disabled={busy}>
      <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />
      {busy ? "Exporting…" : "Export CSV"}
    </Button>
  );
}
