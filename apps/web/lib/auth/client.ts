"use client";

import { createAuthClient } from "@neon/auth/next";

/** Browser Neon Auth client; talks to the same-origin /api/auth proxy (takes no arguments). */
export const authClient = createAuthClient();
