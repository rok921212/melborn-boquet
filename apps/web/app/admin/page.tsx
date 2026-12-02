"use client";

import { formatAud, type AdminStatsDto } from "@bloom/shared";
import Link from "next/link";
import { RevenueChart, SlotLoadBars } from "@/components/admin/charts";
import { formatDate, melbourneToday, useApiData } from "@/components/admin/hooks";
import { Card, ErrorBox, Loading, PageHeader } from "@/components/admin/ui";

function Stat({ label, value, href }: { label: string; value: string; href?: string }) {
  const body = (
    <>
      <p className="text-xs font-medium uppercase tracking-wide text-stone-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    </>
  );
  return href ? (
    <Link href={href} className="rounded-lg border border-stone-200 bg-white p-4 shadow-sm hover:border-rose-300">
      {body}
    </Link>
  ) : (
    <div className="rounded-lg border border-stone-200 bg-white p-4 shadow-sm">{body}</div>
  );
}

export default function AdminOverviewPage() {
  const { data, error, loading } = useApiData<AdminStatsDto>("/admin/stats");

  if (loading && !data) return <Loading />;
  if (!data)
    return (
      <>
        <PageHeader title="Overview" />
        <ErrorBox error={error} />
      </>
    );

  const days = [...new Set(data.slotLoad.map((s) => s.date))].sort();
  const today = data.today;
  const dayLabel = (d: string) => (d === today ? "Today" : d === melbourneToday(1) ? "Tomorrow" : formatDate(d));

  return (
    <>
      <PageHeader title="Overview">
        <span className="text-sm text-stone-500">{formatDate(today)}</span>
      </PageHeader>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Orders today" value={String(data.ordersToday)} href={`/admin/orders?date=${today}`} />
        <Stat label="Revenue today" value={formatAud(data.revenue.todayCents)} />
        <Stat label="Last 7 days" value={formatAud(data.revenue.last7Cents)} />
        <Stat label="Last 30 days" value={formatAud(data.revenue.last30Cents)} />
        <Stat label="Needs attention" value={String(data.needsAttention)} href="/admin/orders?needsAttention=1" />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card title="Revenue (30 days)" className="lg:col-span-2">
          <RevenueChart data={data.revenueByDay} />
        </Card>
        <Card title="Low stock" actions={<Link href="/admin/stock" className="text-xs font-medium text-rose-800 underline">Edit stock</Link>}>
          {data.lowStock.length === 0 ? (
            <p className="text-sm text-stone-500">Everything is well stocked.</p>
          ) : (
            <ul className="divide-y divide-stone-100 text-sm">
              {data.lowStock.map((s) => (
                <li key={s.id} className="flex justify-between py-1.5">
                  <span>{s.name}</span>
                  <span className={`tabular-nums ${s.stock <= 0 ? "font-semibold text-red-700" : "text-amber-700"}`}>
                    {s.stock} <span className="text-stone-400">/ {s.lowStockAt}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {(days.length ? days : [today]).slice(0, 2).map((d) => (
          <Card
            key={d}
            title={`${dayLabel(d)} — orders by slot`}
            actions={
              <Link href={`/admin/delivery-run?date=${d}`} className="text-xs font-medium text-rose-800 underline">
                Delivery run
              </Link>
            }
          >
            <SlotLoadBars rows={data.slotLoad.filter((s) => s.date === d)} />
          </Card>
        ))}
      </div>
    </>
  );
}
