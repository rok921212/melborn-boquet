"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import type { UserDto } from "@bloom/shared";
import { api, ApiError, errorMessage } from "@/lib/api";
import { authClient } from "@/lib/auth/client";
import { safeNext } from "@/lib/formErrors";
import { useSession } from "@/stores/sessionStore";
import { Alert, Button, Field, Input } from "@/components/ui";
import { AuthCard } from "./AuthForms";

type Mode = "sign-in" | "sign-up" | "verify";

/** Better Auth results are `{ data, error }`; turn an error into a thrown Error with its message. */
function unwrap<T>(r: { data: T; error: { message?: string; code?: string } | null }): T {
  if (r.error) throw Object.assign(new Error(r.error.message || "Something went wrong"), { code: r.error.code });
  return r.data;
}

/**
 * Sign in / sign up with Neon Auth, then swap the Neon JWT for a bloom API session (POST /auth/neon).
 * The API only accepts verified emails, so unverified users confirm a one-time code first.
 */
export function NeonAuthForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const setUser = useSession((s) => s.setUser);
  const [mode, setMode] = useState<Mode>("sign-in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [otp, setOtp] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function sendCode() {
    unwrap(await authClient.emailOtp.sendVerificationOtp({ email, type: "email-verification" }));
    setMode("verify");
    setInfo(`We sent a 6-digit code to ${email}.`);
  }

  /** Neon session -> JWT -> bloom session. */
  async function exchange() {
    const token = unwrap(await authClient.token())?.token;
    if (!token) throw new Error("Sign-in didn't complete. Please try again.");
    try {
      const { user } = await api.post<{ user: UserDto }>("/auth/neon", { token });
      setUser(user);
      router.replace(user.role === "ADMIN" && next === "/account" ? "/admin" : next);
    } catch (err) {
      if (err instanceof ApiError && err.code === "EMAIL_NOT_VERIFIED") return sendCode();
      throw err;
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    setLoading(true);
    try {
      if (mode === "sign-up") {
        unwrap(await authClient.signUp.email({ email, password, name: name.trim() || email.split("@")[0] }));
        await exchange();
      } else if (mode === "sign-in") {
        unwrap(await authClient.signIn.email({ email, password }));
        await exchange();
      } else {
        unwrap(await authClient.emailOtp.verifyEmail({ email, otp: otp.trim() }));
        // Make sure the Neon session exists (auto sign-in after verify), then mint a fresh JWT
        // that carries emailVerified: true.
        const session = unwrap(await authClient.getSession());
        if (!session?.user) unwrap(await authClient.signIn.email({ email, password }));
        await exchange();
      }
    } catch (err) {
      const code = (err as { code?: string }).code;
      setMessage(
        code === "INVALID_EMAIL_OR_PASSWORD"
          ? "Email or password is incorrect."
          : code === "USER_ALREADY_EXISTS" || code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL"
            ? "There's already an account with that email. Try signing in."
            : errorMessage(err),
      );
    } finally {
      setLoading(false);
    }
  }

  const title = mode === "sign-up" ? "Create an account" : mode === "verify" ? "Check your email" : "Sign in";

  return (
    <AuthCard
      title={title}
      intro="Signed in with Neon Auth."
      footer={
        mode === "verify" ? undefined : (
          <>
            {mode === "sign-in" ? "New here? " : "Already have an account? "}
            <button
              type="button"
              className="font-medium underline"
              onClick={() => {
                setMode(mode === "sign-in" ? "sign-up" : "sign-in");
                setMessage(null);
              }}
            >
              {mode === "sign-in" ? "Create an account" : "Sign in"}
            </button>
            <span className="block pt-2">
              Or use the <Link href="/account/login" className="underline">classic sign-in</Link>.
            </span>
          </>
        )
      }
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        {mode === "verify" ? (
          <Field label="Verification code">
            <Input inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={(e) => setOtp(e.target.value)} />
          </Field>
        ) : (
          <>
            {mode === "sign-up" && (
              <Field label="Name (optional)">
                <Input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
            )}
            <Field label="Email">
              <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Password">
              <Input
                type="password"
                autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          </>
        )}
        {info && mode === "verify" && <Alert tone="info">{info}</Alert>}
        {message && <Alert tone="error">{message}</Alert>}
        <Button type="submit" size="lg" loading={loading}>
          {mode === "sign-up" ? "Create account" : mode === "verify" ? "Verify and continue" : "Sign in"}
        </Button>
      </form>
    </AuthCard>
  );
}
