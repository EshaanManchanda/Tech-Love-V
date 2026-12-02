"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { downloadCsv } from "@/lib/csv";

export function CsvButton({ filename, rows }: { filename: string; rows: Record<string, string | number | null | undefined>[] }) {
  return (
    <Button variant="outline" size="sm" onClick={() => downloadCsv(filename, rows)} disabled={rows.length === 0}>
      <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />
      CSV
    </Button>
  );
}
