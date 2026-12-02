"use client";

import { formatAud } from "@bloom/shared";
import { useState } from "react";
import { formatDate } from "@/components/admin/hooks";
import { ActiveBadge, ResourceCrud } from "@/components/admin/ResourceTable";
import { HHMM, SettingsForm } from "@/components/admin/SettingsForm";
import { Card, PageHeader, Tabs } from "@/components/admin/ui";
import { ZoneEditor } from "@/components/admin/map/ZoneEditor";

type Tab = "zones" | "slots" | "dates" | "rules";

interface Zone {
  id: string;
  name: string;
  postcodes: string[];
  feeCents: number;
  active: boolean;
  polygon?: unknown;
  colourHex?: string;
}
interface DeliverySlot {
  id: string;
  label: string;
  startTime: string;
  endTime: string;
  capacity: number;
  weekdays: number[];
  active: boolean;
}
interface Blackout {
  id: string;
  date: string;
  reason: string | null;
}
interface PeakDay {
  id: string;
  date: string;
  name: string | null;
  extraCapacity: number;
  surchargeCents: number;
}

const DAY = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function AdminDeliveryPage() {
  const [tab, setTab] = useState<Tab>("zones");
  const [zonesVersion, setZonesVersion] = useState(0);
  return (
    <>
      <PageHeader title="Delivery" />
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "zones", label: "Zones & postcodes" },
          { id: "slots", label: "Time slots" },
          { id: "dates", label: "Blackout & peak days" },
          { id: "rules", label: "Cut-off & booking window" },
        ]}
      />
      {tab === "zones" ? (
        <>
        <ResourceCrud<Zone>
          key={zonesVersion}
          path="/admin/zones"
          title="Delivery zones"
          singular="Zone"
          fields={[
            { name: "name", label: "Zone name", type: "text", required: true, placeholder: "Inner East" },
            { name: "feeCents", label: "Delivery fee", type: "money", required: true },
            {
              name: "postcodes",
              label: "Postcodes",
              type: "list",
              wide: true,
              help: "Comma or newline separated 4-digit postcodes",
              validate: (v) => {
                const bad = (v as string[]).filter((p) => !/^\d{4}$/.test(p));
                return bad.length ? `Invalid postcode(s): ${bad.slice(0, 5).join(", ")}` : null;
              },
            },
            { name: "active", label: "Active", type: "checkbox" },
          ]}
          defaults={{ active: true, postcodes: [] }}
          deleteLabel="Deactivate"
          canDelete={(z) => z.active}
          columns={[
            { label: "Zone", render: (z) => <span className="font-medium">{z.name}</span> },
            { label: "Fee", className: "text-right tabular-nums", render: (z) => formatAud(z.feeCents) },
            {
              label: "Postcodes",
              render: (z) => (
                <span className="text-xs text-stone-600" title={z.postcodes.join(", ")}>
                  {z.postcodes.length} · {z.postcodes.slice(0, 8).join(", ")}
                  {z.postcodes.length > 8 ? "…" : ""}
                </span>
              ),
            },
            {
              label: "Map",
              render: (z) => (
                <span className="inline-flex items-center gap-1.5 text-xs text-stone-600">
                  <span className="inline-block h-3 w-3 rounded-sm" style={{ background: z.colourHex ?? "#E8A0B4" }} aria-hidden="true" />
                  {z.polygon ? "Shape" : "Postcodes only"}
                </span>
              ),
            },
            { label: "Status", render: (z) => <ActiveBadge active={z.active} /> },
          ]}
        />
        <ZoneEditor onSaved={() => setZonesVersion((v) => v + 1)} />
        </>
      ) : null}
      {tab === "slots" ? (
        <ResourceCrud<DeliverySlot>
          path="/admin/slots"
          title="Delivery time slots"
          singular="Slot"
          intro="Capacity is the maximum number of orders per slot per day (peak days can add extra)."
          fields={[
            { name: "label", label: "Label", type: "text", required: true, placeholder: "9am – 12pm" },
            { name: "capacity", label: "Capacity (orders/day)", type: "number", required: true },
            { name: "startTime", label: "Start (HH:mm)", type: "text", required: true, placeholder: "09:00", validate: HHMM },
            { name: "endTime", label: "End (HH:mm)", type: "text", required: true, placeholder: "12:00", validate: HHMM },
            { name: "weekdays", label: "Runs on", type: "weekdays" },
            { name: "active", label: "Active", type: "checkbox" },
          ]}
          defaults={{ active: true, weekdays: [1, 2, 3, 4, 5, 6], capacity: 10 }}
          validate={(p) => (String(p.startTime) >= String(p.endTime) ? "End time must be after start time" : (p.weekdays as number[]).length === 0 ? "Pick at least one weekday" : null)}
          deleteLabel="Deactivate"
          canDelete={(s) => s.active}
          columns={[
            { label: "Slot", render: (s) => <span className="font-medium">{s.label}</span> },
            { label: "Time", render: (s) => `${s.startTime}–${s.endTime}` },
            { label: "Capacity", className: "tabular-nums", render: (s) => s.capacity },
            { label: "Days", render: (s) => <span className="text-xs">{s.weekdays.map((d) => DAY[d]).join(" ")}</span> },
            { label: "Status", render: (s) => <ActiveBadge active={s.active} /> },
          ]}
        />
      ) : null}
      {tab === "dates" ? (
        <div className="space-y-4">
          <ResourceCrud<Blackout>
            path="/admin/blackouts"
            title="Blackout dates (no deliveries)"
            singular="Blackout date"
            fields={[
              { name: "date", label: "Date", type: "date", required: true },
              { name: "reason", label: "Reason", type: "text", nullable: true, placeholder: "Christmas Day" },
            ]}
            columns={[
              { label: "Date", render: (b) => formatDate(b.date) },
              { label: "Reason", render: (b) => b.reason ?? "" },
            ]}
          />
          <ResourceCrud<PeakDay>
            path="/admin/peak-days"
            title="Peak days"
            singular="Peak day"
            intro="Busy days (Valentine's, Mother's Day): extra capacity per slot and/or a delivery surcharge."
            fields={[
              { name: "date", label: "Date", type: "date", required: true },
              { name: "name", label: "Name", type: "text", nullable: true, placeholder: "Valentine's Day" },
              { name: "extraCapacity", label: "Extra capacity per slot", type: "number" },
              { name: "surchargeCents", label: "Delivery surcharge", type: "money" },
            ]}
            defaults={{ extraCapacity: 0, surchargeCents: 0 }}
            columns={[
              { label: "Date", render: (p) => formatDate(p.date) },
              { label: "Name", render: (p) => p.name ?? "" },
              { label: "Extra capacity", className: "tabular-nums", render: (p) => `+${p.extraCapacity}` },
              { label: "Surcharge", className: "text-right tabular-nums", render: (p) => formatAud(p.surchargeCents) },
            ]}
          />
        </div>
      ) : null}
      {tab === "rules" ? (
        <Card title="Booking rules">
          <SettingsForm
            fields={[
              { name: "sameDayCutoff", label: "Same-day cut-off (Melbourne time, HH:mm)", type: "text", required: true, placeholder: "13:00", validate: HHMM },
              { name: "maxDaysAhead", label: "Max days ahead customers can book", type: "number", required: true, validate: (v) => ((v as number) >= 1 && (v as number) <= 365 ? null : "Between 1 and 365 days") },
            ]}
          />
        </Card>
      ) : null}
    </>
  );
}
