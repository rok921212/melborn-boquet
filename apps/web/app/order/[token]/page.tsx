import type { Metadata } from "next";
import { Suspense } from "react";
import { OrderTracker } from "@/components/checkout/OrderTracker";

export const metadata: Metadata = {
  title: "Your order",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

async function Tracker({ params }: Pick<PageProps<"/order/[token]">, "params">) {
  const { token } = await params;
  return <OrderTracker token={token} />;
}

export default function OrderPage({ params }: PageProps<"/order/[token]">) {
  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-10 sm:px-6">
      <Suspense fallback={<p className="text-stone-500">Loading your order…</p>}>
        <Tracker params={params} />
      </Suspense>
    </main>
  );
}
