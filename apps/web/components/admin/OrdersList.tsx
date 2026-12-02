"use client";

import { formatAud, ORDER_STATUS_LABELS, ORDER_STATUSES, type OrderDto } from "@bloom/shared";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { formatDate, formatDateTime, useApiData } from "./hooks";
import { ResourceTable } from "./ResourceTable";
import { Btn, ErrorBox, inputCls, labelCls, Loading, PageHeader, StatusBadge } from "./ui";

interface Named {
  id: string;
  name?: string;
  label?: string;
}

const PAGE_SIZE = 25;

export function OrdersList() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const filters = {
    status: params.get("status") ?? "",
    date: params.get("date") ?? "",
    slotId: params.get("slotId") ?? "",
    zone: params.get("zone") ?? "",
    q: params.get("q") ?? "",
    needsAttention: params.get("needsAttention") ?? "",
  };
  const page = Math.max(1, Number(params.get("page") ?? "1") || 1);

  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) if (v) qs.set(k, k === "needsAttention" ? "true" : v);
  qs.set("page", String(page));
  qs.set("pageSize", String(PAGE_SIZE));

  const { data, error, loading } = useApiData<{ orders: OrderDto[]; total: number; page: number; pageSize: number }>(`/admin/orders?${qs}`);
  const slots = useApiData<{ items: Named[] }>("/admin/slots");
  const zones = useApiData<{ items: Named[] }>("/admin/zones");
  const [search, setSearch] = useState(filters.q);

  function setFilter(patch: Record<string, string>) {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!("page" in patch)) next.delete("page");
    router.replace(`${pathname}?${next}`);
  }

  function submitSearch(e: FormEvent) {
    e.preventDefault();
    setFilter({ q: search.trim() });
  }

  const orders = (data?.orders ?? []).filter((o) => (filters.needsAttention ? o.needsAttention : true));
  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <>
      <PageHeader title="Orders" />
      <div className="mb-4 grid gap-3 rounded-lg border border-stone-200 bg-white p-3 sm:grid-cols-3 lg:grid-cols-6">
        <form onSubmit={submitSearch} className="sm:col-span-3 lg:col-span-2" role="search">
          <label htmlFor="order-search" className={labelCls}>
            Search order # or email
          </label>
          <div className="mt-1 flex gap-2">
            <input id="order-search" className={inputCls} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="1042 or jane@example.com" />
            <Btn type="submit">Search</Btn>
          </div>
        </form>
        <div>
          <label htmlFor="f-date" className={labelCls}>
            Delivery date
          </label>
          <input id="f-date" type="date" className={`${inputCls} mt-1`} value={filters.date} onChange={(e) => setFilter({ date: e.target.value })} />
        </div>
        <div>
          <label htmlFor="f-status" className={labelCls}>
            Status
          </label>
          <select id="f-status" className={`${inputCls} mt-1`} value={filters.status} onChange={(e) => setFilter({ status: e.target.value })}>
            <option value="">All</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {ORDER_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="f-slot" className={labelCls}>
            Slot
          </label>
          <select id="f-slot" className={`${inputCls} mt-1`} value={filters.slotId} onChange={(e) => setFilter({ slotId: e.target.value })}>
            <option value="">All</option>
            {slots.data?.items.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="f-zone" className={labelCls}>
            Zone
          </label>
          <select id="f-zone" className={`${inputCls} mt-1`} value={filters.zone} onChange={(e) => setFilter({ zone: e.target.value })}>
            <option value="">All</option>
            {zones.data?.items.map((z) => (
              <option key={z.id} value={z.name}>
                {z.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-3 lg:col-span-6">
          <label className="inline-flex items-center gap-2 text-sm">
            <input type="checkbox" className="accent-rose-700" checked={Boolean(filters.needsAttention)} onChange={(e) => setFilter({ needsAttention: e.target.checked ? "1" : "" })} />
            Needs attention only
          </label>
          {Object.values(filters).some(Boolean) ? (
            <Btn variant="ghost" onClick={() => router.replace(pathname)}>
              Clear filters
            </Btn>
          ) : null}
        </div>
      </div>

      <ErrorBox error={error} />
      {loading && !data ? (
        <Loading />
      ) : (
        <ResourceTable
          caption="Orders"
          rows={orders}
          empty="No orders match these filters."
          columns={[
            {
              label: "Order",
              render: (o) => (
                <Link href={`/admin/orders/${o.id}`} className="font-semibold text-rose-800 underline-offset-2 hover:underline">
                  #{o.orderNumber}
                  {o.needsAttention ? (
                    <span className="ml-1.5 rounded bg-red-100 px-1 text-xs font-medium text-red-700" title="Needs attention">
                      !
                    </span>
                  ) : null}
                </Link>
              ),
            },
            { label: "Placed", render: (o) => <span className="whitespace-nowrap text-stone-600">{formatDateTime(o.createdAt)}</span> },
            { label: "Status", render: (o) => <StatusBadge status={o.status} /> },
            {
              label: "Delivery",
              render: (o) => (
                <span className="whitespace-nowrap">
                  {formatDate(o.deliveryDate)}
                  <br />
                  <span className="text-xs text-stone-500">{o.deliverySlot.label}</span>
                </span>
              ),
            },
            {
              label: "Recipient",
              render: (o) => (
                <>
                  {o.recipientName}
                  <br />
                  <span className="text-xs text-stone-500">
                    {o.suburb} {o.postcode}
                  </span>
                </>
              ),
            },
            {
              label: "Buyer",
              render: (o) => (
                <>
                  {o.buyerName}
                  <br />
                  <span className="text-xs text-stone-500">{o.buyerEmail}</span>
                </>
              ),
            },
            { label: "Total", className: "text-right tabular-nums", render: (o) => formatAud(o.totalCents) },
          ]}
        />
      )}
      <nav aria-label="Pagination" className="mt-3 flex items-center justify-between text-sm text-stone-600">
        <span>
          {total} order{total === 1 ? "" : "s"} · page {page} of {pages}
        </span>
        <div className="flex gap-2">
          <Btn disabled={page <= 1} onClick={() => setFilter({ page: String(page - 1) })}>
            Previous
          </Btn>
          <Btn disabled={page >= pages} onClick={() => setFilter({ page: String(page + 1) })}>
            Next
          </Btn>
        </div>
      </nav>
    </>
  );
}
