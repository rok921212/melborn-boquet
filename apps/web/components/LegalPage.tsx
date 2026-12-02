import type { ReactNode } from "react";

/** Shared layout for legal / info pages. Shows a visible "template" notice until a lawyer has reviewed the text. */
export function LegalPage({
  title,
  updated,
  template = true,
  children,
}: {
  title: string;
  updated: string;
  template?: boolean;
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10 sm:px-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl font-semibold text-stone-900">{title}</h1>
        <p className="text-sm text-stone-500">Last updated {updated}</p>
      </header>
      {template && (
        <div role="note" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <strong>Template — not legal advice.</strong> This page is a starting point written for a small Melbourne florist. It
          must be reviewed by an Australian lawyer and updated with the business&apos;s real details (legal name, ABN, contact
          details) before launch.
        </div>
      )}
      <div className="prose-legal flex flex-col gap-4 leading-relaxed text-stone-700 [&_a]:underline [&_h2]:mt-4 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-stone-900 [&_li]:ml-5 [&_li]:list-disc [&_strong]:text-stone-900">
        {children}
      </div>
    </main>
  );
}
