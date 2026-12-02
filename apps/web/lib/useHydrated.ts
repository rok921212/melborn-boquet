"use client";

import { useSyncExternalStore } from "react";

const noop = () => () => {};

/** false during SSR/prerender and the hydration pass, true afterwards. Use before reading persisted (localStorage) state. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}
