"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ForgotPasswordSchema,
  LoginSchema,
  RegisterSchema,
  ResetPasswordSchema,
  type UserDto,
} from "@bloom/shared";
import { api, ApiError, errorMessage } from "@/lib/api";
import { issuesToErrors, safeNext, type FieldErrors } from "@/lib/formErrors";
import { useSession } from "@/stores/sessionStore";
import { Alert, Button, ButtonLink, Field, Input } from "@/components/ui";

export function AuthCard({ title, intro, children, footer }: { title: string; intro?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 rounded-3xl border border-stone-200 bg-white p-6 sm:p-8">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold text-stone-900">{title}</h1>
        {intro && <p className="text-sm text-stone-600">{intro}</p>}
      </div>
      {children}
      {footer && <div className="border-t border-stone-100 pt-4 text-sm text-stone-600">{footer}</div>}
    </div>
  );
}

function errorFor(e: unknown): { fields: FieldErrors; message: string } {
  if (e instanceof ApiError && e.code === "VALIDATION") return { fields: issuesToErrors(e.details), message: e.message };
  return { fields: {}, message: errorMessage(e) };
}

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const setUser = useSession((s) => s.setUser);
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const parsed = LoginSchema.safeParse({ email, password });
    if (!parsed.success) return setErrors(issuesToErrors(parsed.error.issues));
    setErrors({});
    setLoading(true);
    try {
      const { user } = await api.post<{ user: UserDto }>("/auth/login", parsed.data);
      setUser(user);
      router.replace(user.role === "ADMIN" && next === "/account" ? "/admin" : next);
    } catch (err) {
      const { fields, message: m } = errorFor(err);
      setErrors(fields);
      setMessage(err instanceof ApiError && err.code === "BAD_CREDENTIALS" ? "Email or password is incorrect." : m);
      setLoading(false);
    }
  }

  return (
    <AuthCard
      title="Sign in"
      intro="See your orders, saved designs and addresses."
      footer={
        <>
          New here?{" "}
          <Link href={`/account/register${email ? `?email=${encodeURIComponent(email)}` : ""}`} className="font-medium underline">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label="Email" error={errors.email}>
          <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password" error={errors.password}>
          <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {message && <Alert tone="error">{message}</Alert>}
        <Button type="submit" size="lg" loading={loading}>
          Sign in
        </Button>
        <Link href="/account/forgot" className="text-center text-sm text-stone-600 underline">
          Forgot your password?
        </Link>
        <Link href={`/account/neon?next=${encodeURIComponent(next)}`} className="text-center text-sm text-stone-600 underline">
          Sign in with Neon Auth instead
        </Link>
      </form>
    </AuthCard>
  );
}

export function RegisterForm() {
  const router = useRouter();
  const params = useSearchParams();
  const setUser = useSession((s) => s.setUser);
  const [name, setName] = useState("");
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const parsed = RegisterSchema.safeParse({ email, password, name: name.trim() || undefined });
    if (!parsed.success) return setErrors(issuesToErrors(parsed.error.issues));
    setErrors({});
    setLoading(true);
    try {
      const { user } = await api.post<{ user: UserDto }>("/auth/register", parsed.data);
      setUser(user);
      const next = safeNext(params.get("next"));
      router.replace(next === "/account" ? "/account?welcome=1" : next);
    } catch (err) {
      const { fields, message: m } = errorFor(err);
      setErrors(fields);
      setMessage(
        err instanceof ApiError && err.code === "EMAIL_TAKEN" ? "There's already an account with that email. Try signing in." : m,
      );
      setLoading(false);
    }
  }

  return (
    <AuthCard
      title="Create an account"
      intro="Track orders, save bouquet designs and reorder in one click. We'll email you a link to verify your address — past orders with the same email are added automatically."
      footer={
        <>
          Already have an account?{" "}
          <Link href={`/account/login${email ? `?email=${encodeURIComponent(email)}` : ""}`} className="font-medium underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label="Name" optional error={errors.name}>
          <Input autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Email" error={errors.email}>
          <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password" error={errors.password} hint="At least 10 characters">
          <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {message && <Alert tone="error">{message}</Alert>}
        <Button type="submit" size="lg" loading={loading}>
          Create account
        </Button>
        <p className="text-xs text-stone-500">
          By creating an account you agree to our <Link href="/terms" className="underline">terms</Link> and{" "}
          <Link href="/privacy" className="underline">privacy policy</Link>.
        </p>
      </form>
    </AuthCard>
  );
}

type VerifyState = { kind: "working" } | { kind: "done"; linkedOrders: number } | { kind: "error"; message: string };

export function VerifyEmail() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const loadSession = useSession((s) => s.load);
  const [state, setState] = useState<VerifyState>({ kind: "working" });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const run = async () => {
      if (!token) throw new Error("This verification link is incomplete. Please use the link from your email.");
      return api.post<{ verified: true; linkedOrders: number }>("/auth/verify-email", { token });
    };
    run()
      .then((r) => {
        setState({ kind: "done", linkedOrders: r.linkedOrders });
        void loadSession(true);
      })
      .catch((e) => setState({ kind: "error", message: errorMessage(e) }));
  }, [token, loadSession]);

  if (state.kind === "working") return <AuthCard title="Verifying your email…">{null}</AuthCard>;
  if (state.kind === "error") {
    return (
      <AuthCard title="We couldn't verify your email">
        <Alert tone="error">{state.message}</Alert>
        <p className="text-sm text-stone-600">
          Links expire after a while. Sign in and use &ldquo;Resend verification email&rdquo; on your account page.
        </p>
        <ButtonLink href="/account">Go to your account</ButtonLink>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Email verified">
      <Alert tone="success">
        Thanks! Your email is verified.
        {state.linkedOrders > 0 &&
          ` We found ${state.linkedOrders} earlier ${state.linkedOrders === 1 ? "order" : "orders"} and added ${state.linkedOrders === 1 ? "it" : "them"} to your account.`}
      </Alert>
      <ButtonLink href="/account">Go to your account</ButtonLink>
    </AuthCard>
  );
}

export function ForgotForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = ForgotPasswordSchema.safeParse({ email });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Enter a valid email");
    setError(null);
    setLoading(true);
    try {
      await api.post("/auth/forgot-password", parsed.data);
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthCard
      title="Reset your password"
      intro="Enter your email and we'll send you a link to choose a new password."
      footer={
        <Link href="/account/login" className="underline">
          Back to sign in
        </Link>
      }
    >
      {sent ? (
        <Alert tone="success">If there&apos;s an account for {email}, a reset link is on its way. Check your inbox.</Alert>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Email" error={error}>
            <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Button type="submit" size="lg" loading={loading}>
            Send reset link
          </Button>
        </form>
      )}
    </AuthCard>
  );
}

export function ResetForm() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const parsed = ResetPasswordSchema.safeParse({ token, password });
    const errs = parsed.success ? {} : issuesToErrors(parsed.error.issues);
    if (password !== confirm) errs.confirm = "Passwords don't match";
    if (errs.token) {
      setMessage("This reset link is invalid. Please request a new one.");
      delete errs.token;
    }
    setErrors(errs);
    if (!parsed.success || errs.confirm) return;
    setLoading(true);
    try {
      await api.post("/auth/reset-password", parsed.data);
      setDone(true);
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <AuthCard title="Password updated">
        <Alert tone="success">Your password has been changed. You can now sign in.</Alert>
        <ButtonLink href="/account/login">Sign in</ButtonLink>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Choose a new password">
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label="New password" error={errors.password} hint="At least 10 characters">
          <Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field label="Confirm new password" error={errors.confirm}>
          <Input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
        {message && (
          <Alert tone="error">
            {message} <Link href="/account/forgot" className="underline">Request a new link</Link>
          </Alert>
        )}
        <Button type="submit" size="lg" loading={loading}>
          Update password
        </Button>
      </form>
    </AuthCard>
  );
}
