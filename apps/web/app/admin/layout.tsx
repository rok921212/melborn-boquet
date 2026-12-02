import type { Metadata } from "next";
import { Suspense } from "react";
import { AdminGuard } from "@/components/admin/AdminGuard";
import { AdminNav, AdminNavFallback } from "@/components/admin/AdminNav";

export const metadata: Metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 md:flex-row sm:px-6 print:block print:max-w-none print:p-0">
      <aside data-admin-chrome className="md:w-52 md:shrink-0 print:hidden">
        <nav aria-label="Admin">
          <p className="mb-2 hidden px-3 text-xs font-semibold uppercase tracking-wide text-stone-400 md:block">Shop admin</p>
          <Suspense fallback={<AdminNavFallback />}>
            <AdminNav />
          </Suspense>
        </nav>
      </aside>
      <main className="min-w-0 flex-1">
        <AdminGuard>{children}</AdminGuard>
      </main>
    </div>
  );
}
