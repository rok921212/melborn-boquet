import type { Metadata } from "next";
import { Suspense } from "react";
import { AccountDashboard } from "@/components/account/AccountDashboard";

export const metadata: Metadata = {
  title: "Your account",
  robots: { index: false },
};

export default function AccountPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-10 sm:px-6">
      <Suspense fallback={<p className="text-stone-500">Loading your account…</p>}>
        <AccountDashboard />
      </Suspense>
    </main>
  );
}
