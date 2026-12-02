"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useSession } from "@/stores/sessionStore";

export function AccountLink() {
  const user = useSession((s) => s.user);
  const status = useSession((s) => s.status);
  const load = useSession((s) => s.load);

  useEffect(() => {
    void load();
  }, [load]);

  const label = user ? (user.name?.split(" ")[0] || "Account") : "Sign in";
  return (
    <Link
      href={user ? "/account" : "/account/login"}
      className="max-w-32 truncate rounded-full px-3 py-2 hover:bg-stone-100"
      aria-label={user ? `Your account (${user.name || user.email})` : "Sign in to your account"}
    >
      <span className={status === "ready" ? "" : "opacity-60"}>{label}</span>
    </Link>
  );
}
