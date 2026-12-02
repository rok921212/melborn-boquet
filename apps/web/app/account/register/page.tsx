import type { Metadata } from "next";
import { Suspense } from "react";
import { RegisterForm } from "@/components/account/AuthForms";

export const metadata: Metadata = {
  title: "Create an account",
  robots: { index: false },
};

export default function Page() {
  return (
    <main className="flex w-full flex-col px-4 py-10 sm:px-6">
      <Suspense fallback={<div className="mx-auto h-80 w-full max-w-md animate-pulse rounded-3xl bg-stone-100" />}>
        <RegisterForm />
      </Suspense>
    </main>
  );
}
