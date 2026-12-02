import type { Metadata } from "next";
import { Suspense } from "react";
import BuilderApp, { BuilderSkeleton } from "@/components/builder/BuilderApp";

export const metadata: Metadata = {
  title: "Design your own bouquet",
  description:
    "Build a custom bouquet in 3D: choose a shape, drag in roses, peonies, tulips and greenery, pick your wrap and ribbon, and we'll deliver it across Melbourne.",
  alternates: { canonical: "/builder" },
};

/**
 * Static shell (prerendered, indexable). The builder itself is browser-only: it reads localStorage,
 * ?share=<token> and probes WebGL, so it renders inside Suspense on the client.
 */
export default function BuilderPage() {
  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:py-10">
      <header className="mb-6 max-w-2xl">
        <h1 className="text-3xl font-semibold tracking-tight">Design your own bouquet</h1>
        <p className="mt-2 text-stone-600">
          Pick a shape, then drag flowers into the bouquet — or tap a flower and tap a glowing slot. Rotate the view to see it
          from every side. Our Melbourne florists hand-make exactly what you design.
        </p>
      </header>
      <Suspense fallback={<BuilderSkeleton />}>
        <BuilderApp />
      </Suspense>
    </main>
  );
}
