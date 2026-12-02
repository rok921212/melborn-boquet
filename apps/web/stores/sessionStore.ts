"use client";

import { create } from "zustand";
import type { UserDto } from "@bloom/shared";
import { api } from "@/lib/api";

interface SessionState {
  user: UserDto | null;
  /** "idle" until the first GET /me finishes */
  status: "idle" | "loading" | "ready";
  load(force?: boolean): Promise<UserDto | null>;
  setUser(user: UserDto | null): void;
  logout(): Promise<void>;
}

let inflight: Promise<UserDto | null> | null = null;

/** Who is logged in (from GET /me). Shared by the header, checkout and account pages. */
export const useSession = create<SessionState>()((set, get) => ({
  user: null,
  status: "idle",
  load: (force = false) => {
    if (!force && get().status === "ready") return Promise.resolve(get().user);
    if (inflight && !force) return inflight;
    set((s) => ({ status: s.status === "ready" ? "ready" : "loading" }));
    inflight = api
      .get<{ user: UserDto | null }>("/me")
      .then(({ user }) => user)
      .catch(() => null)
      .then((user) => {
        set({ user, status: "ready" });
        inflight = null;
        return user;
      });
    return inflight;
  },
  setUser: (user) => set({ user, status: "ready" }),
  logout: async () => {
    await api.post("/auth/logout").catch(() => undefined);
    set({ user: null, status: "ready" });
  },
}));
