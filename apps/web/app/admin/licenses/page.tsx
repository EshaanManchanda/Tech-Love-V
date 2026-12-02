"use client";

import { Fragment, Suspense, useState } from "react";
import Link from "next/link";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { ExportButton, FilterSelect, Pagination, SearchBox, SortableHead, useListParams, type Paged } from "@/components/admin/list-controls";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { TableSkeletonRows } from "@/components/ui/table-skeleton";
import { IssueLicenseDialog, useAdminProducts, type AdminLicense } from "./issue-license-dialog";

const LIST_DEFAULTS = { q: "", status: "", product: "", type: "", flagged: "", sort: "created_at", order: "desc", page: "1", limit: "25" };
const FILTER_KEYS = ["q", "status", "product", "type", "flagged", "sort", "order"];

export default function AdminLicensesPage() {
  return (
    <Suspense>
      <LicensesList />
    </Suspense>
  );
}

function LicensesList() {
  const queryClient = useQueryClient();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const list = useListParams(LIST_DEFAULTS);
  const queryString = list.apiQuery([...FILTER_KEYS, "page", "limit"]);
  const { data, isLoading, isError, refetch, isPlaceholderData } = useQuery<Paged<AdminLicense>>({
    queryKey: ["admin", "licenses", queryString],
    queryFn: () => api(`/api/admin/licenses?${queryString}`),
    placeholderData: keepPreviousData,
  });
  const licenses = data?.items;

  const { data: productList } = useAdminProducts();
  const productName = (slug: string) => productList?.find((p) => p.slug === slug)?.name ?? slug;

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["admin", "licenses"] });

  const extend = useMutation({
    mutationFn: (id: string) => api(`/api/admin/licenses/${id}/extend`, { method: "POST", body: JSON.stringify({ days: 30 }) }),
    onSuccess: () => {
      invalidate();
      toast.success("Extended by 30 days.");
    },
  });
  const disable = useMutation({
    mutationFn: (id: string) => api(`/api/admin/licenses/${id}/disable`, { method: "POST" }),
    onSuccess: invalidate,
  });
  const enable = useMutation({
    mutationFn: (id: string) => api(`/api/admin/licenses/${id}/enable`, { method: "POST" }),
    onSuccess: invalidate,
  });
  const refund = useMutation({
    mutationFn: (subscriptionId: string) => api(`/api/admin/subscriptions/${subscriptionId}/refund`, { method: "POST" }),
    onSuccess: () => {
      invalidate();
      toast.success("Refunded in full and cancelled.");
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Refund failed."),
  });

  const sortProps = { sort: list.get("sort"), order: list.get("order"), onSort: (sort: string, order: string) => list.set({ sort, order }) };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Licenses</h1>
          {data && <p className="text-sm text-muted-foreground">{data.total.toLocaleString("en-IN")} {list.filtered ? "matching" : "in total"}</p>}
        </div>
        <IssueLicenseDialog onIssued={invalidate} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={list.get("q")} onChange={(q) => list.set({ q })} placeholder="Search key, name or email…" />
        <FilterSelect
          label="Status"
          value={list.get("status")}
          onChange={(status) => list.set({ status })}
          options={[
            { value: "", label: "All statuses" },
            { value: "active", label: "Active" },
            { value: "expired", label: "Expired" },
            { value: "suspended", label: "Suspended" },
            { value: "cancelled", label: "Cancelled (refunded)" },
          ]}
        />
        <FilterSelect
          label="Product"
          value={list.get("product")}
          onChange={(product) => list.set({ product })}
          options={[{ value: "", label: "All products" }, ...(productList ?? []).map((p) => ({ value: p.slug, label: p.name }))]}
        />
        <FilterSelect
          label="Type"
          value={list.get("type")}
          onChange={(type) => list.set({ type })}
          options={[
            { value: "", label: "Paid and trial" },
            { value: "standard", label: "Paid only" },
            { value: "trial", label: "Trials only" },
          ]}
        />
        <FilterSelect
          label="Flagged"
          value={list.get("flagged")}
          onChange={(flagged) => list.set({ flagged })}
          options={[
            { value: "", label: "Flagged or not" },
            { value: "true", label: "Flagged only" },
          ]}
        />
        {list.filtered && (
          <Button variant="ghost" size="sm" className="min-h-11 sm:min-h-9" onClick={list.clear}>
            Clear filters
          </Button>
        )}
        <div className="sm:ml-auto">
          <ExportButton path="/api/admin/licenses" query={list.apiQuery(FILTER_KEYS)} filename="licenses.csv" />
        </div>
      </div>

      <Card className={cn("overflow-x-auto transition-opacity", isPlaceholderData && "opacity-60")}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Customer</TableHead>
              <TableHead>Key</TableHead>
              <SortableHead field="product" label="Product" {...sortProps} />
              <SortableHead field="plan" label="Plan" {...sortProps} />
              <TableHead>Status</TableHead>
              <TableHead>Sites</TableHead>
              <SortableHead field="expires_at" label="Expires" {...sortProps} />
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableSkeletonRows cols={8} />}
            {licenses?.map((l) => {
              const sites = l.activations?.length ?? 0;
              return (
                <Fragment key={l._id}>
                  <TableRow>
                    <TableCell>
                      {l.user_id ? (
                        <Link className="underline-offset-2 hover:underline" href={`/admin/customers?q=${encodeURIComponent(l.user_id.email)}`}>
                          {l.user_id.name}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">Deleted user</span>
                      )}
                      <div className="text-xs text-muted-foreground">{l.user_id?.email}</div>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{l.license_key}</TableCell>
                    <TableCell className="text-xs">{productName(l.product)}</TableCell>
                    <TableCell className="capitalize">
                      {l.plan}
                      {l.license_type === "trial" && <span className="ml-1 text-xs text-muted-foreground">(trial)</span>}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        <Badge variant={l.status === "active" ? "seal" : "secondary"} className="uppercase">
                          {l.status}
                        </Badge>
                        {l.flagged && <Badge variant="warning">flagged</Badge>}
                      </div>
                    </TableCell>
                    <TableCell>
                      {sites === 0 ? (
                        <span className="text-muted-foreground">0</span>
                      ) : (
                        <button
                          type="button"
                          aria-expanded={expandedId === l._id}
                          className="min-h-9 underline decoration-dotted underline-offset-2 hover:text-foreground"
                          onClick={() => setExpandedId(expandedId === l._id ? null : l._id)}
                        >
                          {sites} site{sites === 1 ? "" : "s"}
                        </button>
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{l.license_type === "trial" ? <span className="text-xs text-muted-foreground">per site</span> : l.expires_at}</TableCell>
                    <TableCell>
                      <div className="flex gap-2">
                        {l.license_type !== "trial" && (
                          <Button variant="outline" size="sm" onClick={() => extend.mutate(l._id)}>
                            +30d
                          </Button>
                        )}
                        {l.status === "active" ? (
                          <Button variant="outline" size="sm" onClick={() => disable.mutate(l._id)}>
                            Disable
                          </Button>
                        ) : (
                          <Button variant="outline" size="sm" onClick={() => enable.mutate(l._id)}>
                            Enable
                          </Button>
                        )}
                        {l.subscription_id && l.status !== "cancelled" && (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={refund.isPending}
                            onClick={() => {
                              if (confirm(`Refund ${l.user_id?.email ?? "this customer"} in full and cancel this license now?`)) refund.mutate(l.subscription_id!);
                            }}
                          >
                            Refund
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                  {expandedId === l._id && (
                    <TableRow>
                      <TableCell colSpan={8} className="bg-muted/30">
                        <ul className="space-y-1 py-1 text-xs">
                          {l.activations?.map((a) => {
                            const expired = a.expires_at ? new Date(a.expires_at) < new Date() : false;
                            return (
                              <li key={a.site_url} className="flex items-center justify-between gap-4">
                                <span className="font-mono">{a.site_url}</span>
                                <span className={expired ? "text-destructive" : "text-muted-foreground"}>
                                  activated {new Date(a.activated_at).toISOString().slice(0, 10)}
                                  {l.license_type === "trial" && (a.expires_at ? ` · expires ${new Date(a.expires_at).toISOString().slice(0, 10)}${expired ? " (expired)" : ""}` : " · no expiry set")}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
        {isError && (
          <EmptyState
            icon={AlertTriangle}
            title="Couldn't load licenses"
            description="Check that the API is running, then try again."
            action={
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                Try again
              </Button>
            }
          />
        )}
        {!isLoading && !isError && licenses?.length === 0 && (
          <EmptyState
            icon={KeyRound}
            title={list.filtered ? "No licenses match these filters" : "No licenses yet"}
            description={list.filtered ? "Try a different search or filter." : "Licenses appear here once a customer subscribes to a paid plan."}
            action={
              list.filtered ? (
                <Button variant="outline" size="sm" onClick={list.clear}>
                  Clear filters
                </Button>
              ) : undefined
            }
          />
        )}
        {data && <Pagination page={data.page} limit={data.limit} total={data.total} onPage={(page) => list.set({ page: String(page) })} />}
      </Card>
    </div>
  );
}
