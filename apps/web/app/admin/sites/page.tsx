"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Globe } from "lucide-react";
import { api } from "@/lib/api";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { TableSkeletonRows } from "@/components/ui/table-skeleton";

// Sites running the Free plugin whose admin opted in to the usage ping (POST /api/sites/ping).
interface Site {
  _id: string;
  site_url: string;
  site_name?: string;
  admin_email?: string;
  plugin_version?: string;
  wp_version?: string;
  php_version?: string;
  pro_active?: boolean;
  certificate_count?: number;
  integrations?: Record<string, boolean>;
  status: "active" | "deactivated";
  first_seen: string;
  last_seen: string;
}

export default function SitesPage() {
  const [status, setStatus] = useState<"" | "active" | "deactivated">("");
  const { data: sites, isLoading } = useQuery<Site[]>({
    queryKey: ["admin", "sites", status],
    queryFn: () => api(`/api/admin/sites${status ? `?status=${status}` : ""}`),
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-semibold">Free sites</h1>
        <span className="text-sm text-muted-foreground">{sites?.length ?? 0} opted in</span>
      </div>

      <select
        className="rounded-md border border-input bg-background px-3 py-2 text-sm"
        value={status}
        onChange={(e) => setStatus(e.target.value as "" | "active" | "deactivated")}
      >
        <option value="">All statuses</option>
        <option value="active">Active</option>
        <option value="deactivated">Deactivated</option>
      </select>

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Site</TableHead>
              <TableHead>Admin email</TableHead>
              <TableHead>Versions</TableHead>
              <TableHead>Certificates</TableHead>
              <TableHead>Uses</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Last seen</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableSkeletonRows cols={7} />}
            {sites?.map((s) => (
              <TableRow key={s._id}>
                <TableCell>
                  <a href={s.site_url} target="_blank" rel="noreferrer" className="font-medium underline-offset-2 hover:underline">
                    {s.site_name || s.site_url}
                  </a>
                  <div className="text-xs text-muted-foreground">{s.site_url}</div>
                </TableCell>
                <TableCell>{s.admin_email}</TableCell>
                <TableCell className="text-xs">
                  CG {s.plugin_version} · WP {s.wp_version} · PHP {s.php_version}
                  {s.pro_active && <Badge className="ml-2">Pro</Badge>}
                </TableCell>
                <TableCell>{s.certificate_count ?? 0}</TableCell>
                <TableCell className="text-xs">
                  {Object.entries(s.integrations ?? {})
                    .filter(([, on]) => on)
                    .map(([name]) => name)
                    .join(", ") || "—"}
                </TableCell>
                <TableCell>
                  <Badge variant={s.status === "active" ? "seal" : "secondary"} className="uppercase">
                    {s.status}
                  </Badge>
                </TableCell>
                <TableCell>{new Date(s.last_seen).toLocaleDateString()}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {!isLoading && sites?.length === 0 && <EmptyState icon={Globe} title="No sites yet" description="Sites appear here after their admin clicks Allow in the Free plugin." />}
      </Card>
    </div>
  );
}
