"use client";

import type { UserDto } from "@bloom/shared";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { api, errorMessage } from "@/lib/api";

/**
 * Cosmetic guard for the admin UI. The API enforces `requireAdmin` on every /admin endpoint;
 * this only avoids showing an empty dashboard to customers or logged-out visitors.
 */
export function AdminGuard({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ status: "loading" } | { status: "error"; message: string } | { status: "ok"; user: UserDto | null }>({
    status: "loading",
  });

  useEffect(() => {
    let cancelled = false;
    api
      .get<{ user: UserDto | null }>("/me")
      .then(({ user }) => !cancelled && setState({ status: "ok", user }))
      .catch((e) => !cancelled && setState({ status: "error", message: errorMessage(e) }));
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === "loading") return <p className="p-8 text-sm text-stone-500">Checking your account…</p>;
  if (state.status === "error")
    return (
      <div className="p-8">
        <p role="alert" className="text-sm text-red-700">
          Couldn&apos;t reach the API: {state.message}
        </p>
      </div>
    );
  if (!state.user)
    return (
      <div className="mx-auto max-w-md p-8 text-center">
        <h1 className="text-xl font-semibold">Admin sign in required</h1>
        <p className="mt-2 text-sm text-stone-600">Log in with an admin account to manage the shop.</p>
        <Link href="/account/login?next=/admin" className="mt-4 inline-block rounded-md bg-rose-700 px-4 py-2 text-sm font-medium text-white hover:bg-rose-800">
          Log in
        </Link>
      </div>
    );
  if (state.user.role !== "ADMIN")
    return (
      <div className="mx-auto max-w-md p-8 text-center">
        <h1 className="text-xl font-semibold">Admins only</h1>
        <p className="mt-2 text-sm text-stone-600">
          You&apos;re signed in as {state.user.email}, which isn&apos;t an admin account.
        </p>
        <Link href="/" className="mt-4 inline-block text-sm font-medium text-rose-800 underline">
          Back to the shop
        </Link>
      </div>
    );
  return <>{children}</>;
}
