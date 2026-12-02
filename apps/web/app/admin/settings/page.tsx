"use client";

import { HHMM, SettingsForm } from "@/components/admin/SettingsForm";
import { Card, PageHeader } from "@/components/admin/ui";

export default function AdminSettingsPage() {
  return (
    <>
      <PageHeader title="Settings" />
      <Card title="Business details">
        <p className="mb-4 text-sm text-stone-600">Shown on invoices, emails and the contact page. The ABN appears on GST tax invoices.</p>
        <SettingsForm
          fields={[
            { name: "businessName", label: "Business name", type: "text", required: true },
            {
              name: "abn",
              label: "ABN",
              type: "text",
              nullable: true,
              placeholder: "12 345 678 901",
              validate: (v) => (v === null || /^\d{11}$/.test(String(v).replace(/\s/g, "")) ? null : "ABN must be 11 digits"),
            },
            { name: "address", label: "Business address", type: "text", nullable: true, wide: true },
            { name: "phone", label: "Phone", type: "text", nullable: true },
            {
              name: "shopEmail",
              label: "Shop email (order + low-stock alerts)",
              type: "text",
              nullable: true,
              validate: (v) => (v === null || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v)) ? null : "Enter a valid email"),
            },
            { name: "emailFrom", label: "Email sender", type: "text", nullable: true, placeholder: "Bloom <orders@bloom.com.au>", help: "Must be a domain verified in Resend" },
            { name: "sameDayCutoff", label: "Same-day cut-off (HH:mm)", type: "text", required: true, validate: HHMM },
            { name: "maxDaysAhead", label: "Max days ahead", type: "number", required: true },
            { name: "openingHours", label: "Opening hours", type: "textarea", nullable: true, placeholder: "Mon–Fri 8am–5pm\nSat 8am–1pm" },
          ]}
        />
      </Card>
    </>
  );
}
