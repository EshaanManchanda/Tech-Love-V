"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Users } from "lucide-react";
import { toast } from "sonner";
import { api, ApiError } from "@/lib/api";
import { formatPrice } from "@/lib/price";
import { cn } from "@/lib/utils";
import { ExportButton, FilterSelect, Pagination, SearchBox, SortableHead, useListParams, type Paged } from "@/components/admin/list-controls";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { TableSkeletonRows } from "@/components/ui/table-skeleton";

interface Customer {
  _id: string;
  name: string;
  email: string;
  status: "active" | "disabled";
  created_at: string;
  license_count: number;
  net_spent: number; // paise
  currency: string;
}

type PasswordMode = "email_link" | "set_password";

function PasswordModeFields({
  mode,
  setMode,
  password,
  setPassword,
}: {
  mode: PasswordMode;
  setMode: (m: PasswordMode) => void;
  password: string;
  setPassword: (p: string) => void;
}) {
  return (
    <div className="space-y-2">
      <Label>Password</Label>
      <select
        className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
        value={mode}
        onChange={(e) => setMode(e.target.value as PasswordMode)}
      >
        <option value="email_link">Email a set-password link</option>
        <option value="set_password">Set a password directly</option>
      </select>
      {mode === "set_password" ? (
        <Input type="text" placeholder="Temporary password (min 8 chars)" value={password} onChange={(e) => setPassword(e.target.value)} />
      ) : (
        <p className="text-xs text-muted-foreground">They'll get an email with a link to choose their own password.</p>
      )}
    </div>
  );
}

function NewCustomerDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [mode, setMode] = useState<PasswordMode>("email_link");
  const [password, setPassword] = useState("");

  const reset = () => {
    setName("");
    setEmail("");
    setMode("email_link");
    setPassword("");
  };

  const create = useMutation({
    mutationFn: () => api("/api/admin/customers", { method: "POST", body: JSON.stringify({ name, email, mode, password: mode === "set_password" ? password : undefined }) }),
    onSuccess: () => {
      toast.success("Customer created.");
      onCreated();
      setOpen(false);
      reset();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Couldn't create the customer."),
  });

  const canSubmit = !!name && !!email && (mode === "email_link" || password.length >= 8);

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : (setOpen(false), reset()))}>
      <DialogTrigger asChild>
        <Button size="sm">New customer</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New customer</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="new-cust-name">Name</Label>
            <Input id="new-cust-name" value={name} onChange={(e) => setName(e.target.value)} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="new-cust-email">Email</Label>
            <Input id="new-cust-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1" />
          </div>
          <PasswordModeFields mode={mode} setMode={setMode} password={password} setPassword={setPassword} />
        </div>
        <DialogFooter>
          <Button onClick={() => create.mutate()} disabled={!canSubmit || create.isPending}>
            {create.isPending ? "Creating…" : "Create customer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditCustomerDialog({ customer, onSaved }: { customer: Customer; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(customer.name);
  const [email, setEmail] = useState(customer.email);

  const save = useMutation({
    mutationFn: () => api(`/api/admin/customers/${customer._id}`, { method: "PATCH", body: JSON.stringify({ name, email }) }),
    onSuccess: () => {
      toast.success("Customer updated.");
      onSaved();
      setOpen(false);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Couldn't update the customer."),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Edit
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit customer</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div>
            <Label htmlFor="edit-cust-name">Name</Label>
            <Input id="edit-cust-name" value={name} onChange={(e) => setName(e.target.value)} className="mt-1" />
          </div>
          <div>
            <Label htmlFor="edit-cust-email">Email</Label>
            <Input id="edit-cust-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1" />
          </div>
        </div>
        <DialogFooter>
          <Button onClick={() => save.mutate()} disabled={(!name.trim() && !email.trim()) || save.isPending}>
            {save.isPending ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordDialog({ customer }: { customer: Customer }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<PasswordMode>("email_link");
  const [password, setPassword] = useState("");

  const reset = useMutation({
    mutationFn: () =>
      api(`/api/admin/customers/${customer._id}/reset-password`, {
        method: "POST",
        body: JSON.stringify({ mode, password: mode === "set_password" ? password : undefined }),
      }),
    onSuccess: (data: unknown) => {
      toast.success((data as { message?: string })?.message ?? "Done.");
      setOpen(false);
      setPassword("");
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Couldn't reset the password."),
  });

  const canSubmit = mode === "email_link" || password.length >= 8;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          Reset password
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reset password for {customer.name}</DialogTitle>
        </DialogHeader>
        <PasswordModeFields mode={mode} setMode={setMode} password={password} setPassword={setPassword} />
        <DialogFooter>
          <Button onClick={() => reset.mutate()} disabled={!canSubmit || reset.isPending}>
            {reset.isPending ? "Submitting…" : "Reset password"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const LIST_DEFAULTS = { q: "", status: "", sort: "created_at", order: "desc", page: "1", limit: "25" };

export default function CustomersPage() {
  return (
    <Suspense>
      <CustomersList />
    </Suspense>
  );
}

function CustomersList() {
  const queryClient = useQueryClient();
  const list = useListParams(LIST_DEFAULTS);
  const filters = list.apiQuery(["q", "status", "sort", "order"]);
  const queryString = list.apiQuery(["q", "status", "sort", "order", "page", "limit"]);

  const { data, isLoading, isError, refetch, isPlaceholderData } = useQuery<Paged<Customer>>({
    queryKey: ["admin", "customers", queryString],
    queryFn: () => api(`/api/admin/customers?${queryString}`),
    placeholderData: keepPreviousData,
  });
  const customers = data?.items;

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["admin", "customers"] });

  const deactivate = useMutation({
    mutationFn: (id: string) => api(`/api/admin/customers/${id}/deactivate`, { method: "POST" }),
    onSuccess: invalidate,
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Couldn't deactivate the customer."),
  });
  const reactivate = useMutation({
    mutationFn: (id: string) => api(`/api/admin/customers/${id}/reactivate`, { method: "POST" }),
    onSuccess: invalidate,
  });
  const syncBilling = useMutation({
    mutationFn: (id: string) => api<{ found: number }>(`/api/admin/customers/${id}/sync-billing`, { method: "POST" }),
    onSuccess: ({ found }) => {
      queryClient.invalidateQueries({ queryKey: ["admin", "licenses"] });
      toast.success(found ? `Synced ${found} Lemon Squeezy subscription${found === 1 ? "" : "s"}.` : "No Lemon Squeezy subscriptions for this email.");
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : "Sync failed."),
  });

  const sortProps = { sort: list.get("sort"), order: list.get("order"), onSort: (sort: string, order: string) => list.set({ sort, order }) };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold">Customers</h1>
          {data && <p className="text-sm text-muted-foreground">{data.total.toLocaleString("en-IN")} {list.filtered ? "matching" : "in total"}</p>}
        </div>
        <NewCustomerDialog onCreated={invalidate} />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={list.get("q")} onChange={(q) => list.set({ q })} placeholder="Search name or email…" />
        <FilterSelect
          label="Status"
          value={list.get("status")}
          onChange={(status) => list.set({ status })}
          options={[
            { value: "", label: "All statuses" },
            { value: "active", label: "Active" },
            { value: "disabled", label: "Disabled" },
          ]}
        />
        {list.filtered && (
          <Button variant="ghost" size="sm" className="min-h-11 sm:min-h-9" onClick={list.clear}>
            Clear filters
          </Button>
        )}
        <div className="sm:ml-auto">
          <ExportButton path="/api/admin/customers" query={filters} filename="customers.csv" />
        </div>
      </div>

      <Card className={cn("overflow-x-auto transition-opacity", isPlaceholderData && "opacity-60")}>
        <Table>
          <TableHeader>
            <TableRow>
              <SortableHead field="name" label="Name" {...sortProps} />
              <SortableHead field="email" label="Email" {...sortProps} />
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Licenses</TableHead>
              <TableHead className="text-right">Spent</TableHead>
              <SortableHead field="created_at" label="Joined" {...sortProps} />
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableSkeletonRows cols={7} />}
            {customers?.map((c) => (
              <TableRow key={c._id}>
                <TableCell className="font-medium">{c.name}</TableCell>
                <TableCell>{c.email}</TableCell>
                <TableCell>
                  <Badge variant={c.status === "active" ? "seal" : "secondary"} className="uppercase">
                    {c.status}
                  </Badge>
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {c.license_count > 0 ? (
                    <Link className="underline-offset-2 hover:underline" href={`/admin/licenses?q=${encodeURIComponent(c.email)}`}>
                      {c.license_count}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">0</span>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">
                  {c.net_spent !== 0 ? (
                    <Link className="underline-offset-2 hover:underline" href={`/admin/payments?user_id=${c._id}`}>
                      {formatPrice(c.net_spent / 100, c.currency)}
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="whitespace-nowrap">{new Date(c.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</TableCell>
                <TableCell>
                  <div className="flex gap-2">
                    <EditCustomerDialog customer={c} onSaved={invalidate} />
                    <ResetPasswordDialog customer={c} />
                    <Button variant="outline" size="sm" disabled={syncBilling.isPending} onClick={() => syncBilling.mutate(c._id)}>
                      Sync billing
                    </Button>
                    {c.status === "active" ? (
                      <Button variant="outline" size="sm" onClick={() => deactivate.mutate(c._id)}>
                        Deactivate
                      </Button>
                    ) : (
                      <Button variant="outline" size="sm" onClick={() => reactivate.mutate(c._id)}>
                        Reactivate
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {isError && (
          <EmptyState
            icon={AlertTriangle}
            title="Couldn't load customers"
            description="Check that the API is running, then try again."
            action={<Button variant="outline" size="sm" onClick={() => refetch()}>Try again</Button>}
          />
        )}
        {!isLoading && !isError && customers?.length === 0 && (
          <EmptyState
            icon={Users}
            title={list.filtered ? "No customers match these filters" : "No customers yet"}
            description={list.filtered ? "Try a different search or status." : "Customers appear here when they register or buy."}
            action={list.filtered ? <Button variant="outline" size="sm" onClick={list.clear}>Clear filters</Button> : undefined}
          />
        )}
        {data && <Pagination page={data.page} limit={data.limit} total={data.total} onPage={(page) => list.set({ page: String(page) })} />}
      </Card>
    </div>
  );
}
