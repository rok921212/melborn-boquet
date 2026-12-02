"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export const ADMIN_NAV = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/orders", label: "Orders" },
  { href: "/admin/delivery-run", label: "Delivery run" },
  { href: "/admin/products", label: "Products" },
  { href: "/admin/catalogue", label: "Builder catalogue" },
  { href: "/admin/stock", label: "Stock" },
  { href: "/admin/delivery", label: "Delivery" },
  { href: "/admin/coupons", label: "Coupons" },
  { href: "/admin/customers", label: "Customers" },
  { href: "/admin/settings", label: "Settings" },
] as const;

function NavLinks({ active }: { active: (href: string) => boolean }) {
  return (
    <ul className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
      {ADMIN_NAV.map((item) => (
        <li key={item.href}>
          <Link
            href={item.href}
            aria-current={active(item.href) ? "page" : undefined}
            className={`block whitespace-nowrap rounded-md px-3 py-2 text-sm font-medium ${
              active(item.href) ? "bg-rose-50 text-rose-800" : "text-stone-700 hover:bg-stone-100"
            }`}
          >
            {item.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function AdminNav() {
  const pathname = usePathname();
  const active = (href: string) => (href === "/admin" ? pathname === "/admin" : pathname.startsWith(href));
  return <NavLinks active={active} />;
}

/** Rendered while the pathname is not yet known (static shell). */
export function AdminNavFallback() {
  return <NavLinks active={() => false} />;
}
