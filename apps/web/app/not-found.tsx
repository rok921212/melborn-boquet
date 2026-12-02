import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui";

export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false },
};

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-col items-center gap-5 px-4 py-20 text-center">
      <span aria-hidden className="text-6xl">🥀</span>
      <h1 className="text-3xl font-semibold text-stone-900">We couldn&apos;t find that page</h1>
      <p className="text-stone-600">It may have wilted, or the link might be wrong. Let&apos;s get you back to the flowers.</p>
      <div className="flex flex-wrap justify-center gap-3">
        <ButtonLink href="/shop">Shop bouquets</ButtonLink>
        <ButtonLink href="/" variant="secondary">
          Home
        </ButtonLink>
      </div>
    </main>
  );
}
