"use client";

import { formatAud } from "@bloom/shared";
import { api } from "@/lib/api";
import { formatDate } from "@/components/admin/hooks";
import { ActiveBadge, ResourceCrud } from "@/components/admin/ResourceTable";
import { Btn, PageHeader } from "@/components/admin/ui";

interface Coupon {
  id: string;
  code: string;
  percentOff: number | null;
  amountOffCents: number | null;
  minSubtotalCents: number | null;
  expiresAt: string | null;
  maxUses: number | null;
  uses: number;
  active: boolean;
}

export default function AdminCouponsPage() {
  return (
    <>
      <PageHeader title="Coupons" />
      <ResourceCrud<Coupon>
        path="/admin/coupons"
        title="Discount codes"
        singular="Coupon"
        intro="Set either a percentage or a dollar amount off. Codes are stored in uppercase."
        fields={[
          { name: "code", label: "Code", type: "text", required: true, placeholder: "MUM10", validate: (v) => (/^[A-Za-z0-9_-]{3,40}$/.test(String(v)) ? null : "Use 3–40 letters, numbers, dashes or underscores") },
          { name: "percentOff", label: "Percent off", type: "number", nullable: true, placeholder: "10" },
          { name: "amountOffCents", label: "Amount off", type: "money", nullable: true, placeholder: "" },
          { name: "minSubtotalCents", label: "Minimum subtotal", type: "money", nullable: true, placeholder: "" },
          { name: "maxUses", label: "Max uses", type: "number", nullable: true, help: "Blank = unlimited" },
          { name: "expiresAt", label: "Expires (end of day)", type: "datetime" },
          { name: "active", label: "Active", type: "checkbox" },
        ]}
        defaults={{ active: true }}
        toPayload={(p) => ({ ...p, code: String(p.code).toUpperCase() })}
        validate={(p) => {
          const hasPct = p.percentOff !== null;
          const hasAmt = p.amountOffCents !== null;
          if (hasPct === hasAmt) return "Set exactly one of percent off or amount off";
          if (hasPct && ((p.percentOff as number) < 1 || (p.percentOff as number) > 100)) return "Percent off must be 1–100";
          return null;
        }}
        deleteLabel="Disable"
        canDelete={(c) => c.active}
        extraActions={(c, reload) =>
          !c.active ? (
            <Btn variant="ghost" onClick={() => api.patch(`/admin/coupons/${c.id}`, { active: true }).then(reload)}>
              Enable
            </Btn>
          ) : null
        }
        columns={[
          { label: "Code", render: (c) => <span className="font-mono font-semibold">{c.code}</span> },
          { label: "Discount", render: (c) => (c.percentOff !== null ? `${c.percentOff}% off` : c.amountOffCents !== null ? `${formatAud(c.amountOffCents)} off` : "—") },
          { label: "Min spend", render: (c) => (c.minSubtotalCents ? formatAud(c.minSubtotalCents) : "—") },
          { label: "Uses", className: "tabular-nums", render: (c) => `${c.uses}${c.maxUses ? ` / ${c.maxUses}` : ""}` },
          { label: "Expires", render: (c) => (c.expiresAt ? formatDate(c.expiresAt) : "Never") },
          { label: "Status", render: (c) => <ActiveBadge active={c.active} /> },
        ]}
      />
    </>
  );
}
