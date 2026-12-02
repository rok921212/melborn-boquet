import type { Metadata } from "next";
import { CartContents } from "@/components/cart/CartContents";

export const metadata: Metadata = {
  title: "Your cart",
  robots: { index: false },
};

export default function CartPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10 sm:px-6">
      <h1 className="text-3xl font-semibold text-stone-900">Your cart</h1>
      <div className="rounded-3xl border border-stone-200 bg-white p-5 sm:p-8">
        <CartContents variant="page" />
      </div>
    </main>
  );
}
