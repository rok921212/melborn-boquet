"use client";

import { formatAud } from "@bloom/shared";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { formatDateTime, useApiData } from "@/components/admin/hooks";
import { ResourceTable } from "@/components/admin/ResourceTable";
import { Btn, ErrorBox, inputCls, Loading, PageHeader } from "@/components/admin/ui";

interface Customer {
  userId: string | null;
  email: string;
  name: string | null;
  orderCount: number;
  totalSpentCents: number;
  hasAccount: boolean;
  lastOrderAt: string | null;
}

export default function AdminCustomersPage() {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const { data, error, loading } = useApiData<{ customers: Customer[] }>(`/admin/customers${query ? `?q=${encodeURIComponent(query)}` : ""}`);

  function submit(e: FormEvent) {
    e.preventDefault();
    setQuery(q.trim());
  }

  const rows = (data?.customers ?? []).map((c) => ({ ...c, id: c.email }));

  return (
    <>
      <PageHeader title="Customers">
        <form onSubmit={submit} role="search" className="flex gap-2">
          <label htmlFor="customer-search" className="sr-only">
            Search customers
          </label>
          <input id="customer-search" className={inputCls} placeholder="Name or email" value={q} onChange={(e) => setQ(e.target.value)} />
          <Btn type="submit">Search</Btn>
        </form>
      </PageHeader>
      <ErrorBox error={error} />
      {loading && !data ? (
        <Loading />
      ) : (
        <ResourceTable
          caption="Customers"
          rows={rows}
          empty="No customers yet."
          columns={[
            {
              label: "Customer",
              render: (c) => (
                <>
                  <p className="font-medium">{c.name ?? "—"}</p>
                  <p className="text-xs text-stone-500">{c.email}</p>
                </>
              ),
            },
            {
              label: "Account",
              render: (c) => (
                <span className={`rounded-full px-2 py-0.5 text-xs ${c.hasAccount ? "bg-emerald-100 text-emerald-800" : "bg-stone-100 text-stone-600"}`}>{c.hasAccount ? "Account" : "Guest"}</span>
              ),
            },
            {
              label: "Orders",
              className: "tabular-nums",
              render: (c) => (
                <Link href={`/admin/orders?q=${encodeURIComponent(c.email)}`} className="text-rose-800 underline">
                  {c.orderCount}
                </Link>
              ),
            },
            { label: "Total spent", className: "text-right tabular-nums", render: (c) => formatAud(c.totalSpentCents) },
            { label: "Last order", render: (c) => <span className="text-stone-600">{formatDateTime(c.lastOrderAt)}</span> },
          ]}
        />
      )}
    </>
  );
}
