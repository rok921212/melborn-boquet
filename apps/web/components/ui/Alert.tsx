import type { ReactNode } from "react";

const tones = {
  info: "bg-stone-100 text-stone-800",
  success: "bg-emerald-50 text-emerald-900",
  warning: "bg-amber-50 text-amber-900",
  error: "bg-red-50 text-red-800",
} as const;

export function Alert({ tone = "info", children, className = "" }: { tone?: keyof typeof tones; children: ReactNode; className?: string }) {
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`rounded-xl p-3 text-sm ${tones[tone]} ${className}`}>
      {children}
    </div>
  );
}
