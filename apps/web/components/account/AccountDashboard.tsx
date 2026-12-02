"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import {
  formatAud,
  ORDER_STATUS_LABELS,
  ProfileSchema,
  type AddressDto,
  type CartItem,
  type DesignDto,
  type OrderDto,
  type UserDto,
} from "@bloom/shared";
import { api, errorMessage } from "@/lib/api";
import { assetUrl } from "@/lib/assets";
import { formatTimestamp, formatYmd } from "@/lib/format";
import { issuesToErrors, type FieldErrors } from "@/lib/formErrors";
import { useCart } from "@/stores/cartStore";
import { useSession } from "@/stores/sessionStore";
import { Alert, Button, ButtonLink, Field, Input } from "@/components/ui";
import { AddressBook } from "./AddressBook";

interface ReorderResponse {
  lines: { item: CartItem; name: string; unitPriceCents: number; thumbnailUrl?: string | null }[];
  skipped: string[];
}

function Section({ id, title, children, action }: { id: string; title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4 rounded-3xl border border-stone-200 bg-white p-5 sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <h2 id={id} className="text-xl font-semibold text-stone-900">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function VerifyBanner() {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  async function resend() {
    setState("sending");
    try {
      await api.post("/auth/resend-verification");
      setState("sent");
    } catch {
      setState("error");
    }
  }
  return (
    <Alert tone="warning" className="flex flex-wrap items-center justify-between gap-2">
      <span>
        {state === "sent"
          ? "Verification email sent. Check your inbox."
          : "Please verify your email to link past orders and keep your account secure."}
        {state === "error" && " We couldn't send the email. Try again in a minute."}
      </span>
      {state !== "sent" && (
        <Button size="sm" variant="secondary" onClick={resend} loading={state === "sending"}>
          Resend verification email
        </Button>
      )}
    </Alert>
  );
}

function Profile({ user }: { user: UserDto }) {
  const setUser = useSession((s) => s.setUser);
  const [name, setName] = useState(user.name ?? "");
  const [phone, setPhone] = useState(user.phone ?? "");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [status, setStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const parsed = ProfileSchema.safeParse({ name: name.trim() || undefined, phone: phone.trim() || undefined });
    if (!parsed.success) return setErrors(issuesToErrors(parsed.error.issues));
    setErrors({});
    setStatus("saving");
    try {
      const r = await api.patch<{ user: UserDto }>("/me", parsed.data);
      setUser(r.user);
      setStatus("saved");
    } catch (err) {
      setMessage(errorMessage(err));
      setStatus("idle");
    }
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-3">
      <p className="text-sm text-stone-600">
        Signed in as <span className="font-medium text-stone-900">{user.email}</span>
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Name" error={errors.name}>
          <Input value={name} autoComplete="name" onChange={(e) => (setName(e.target.value), setStatus("idle"))} />
        </Field>
        <Field label="Phone" error={errors.phone} optional>
          <Input value={phone} type="tel" autoComplete="tel" onChange={(e) => (setPhone(e.target.value), setStatus("idle"))} />
        </Field>
      </div>
      {message && <Alert tone="error">{message}</Alert>}
      <div className="flex items-center gap-3">
        <Button type="submit" variant="secondary" loading={status === "saving"}>
          Save profile
        </Button>
        {status === "saved" && <span className="text-sm text-emerald-800">Saved</span>}
      </div>
    </form>
  );
}

function Orders({ orders }: { orders: OrderDto[] }) {
  const add = useCart((s) => s.add);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "warning" | "error"; text: string } | null>(null);

  async function reorder(o: OrderDto) {
    setBusy(o.id);
    setNotice(null);
    try {
      const r = await api.post<ReorderResponse>(`/me/orders/${o.id}/reorder`);
      for (const l of r.lines) add({ item: l.item, name: l.name, unitPriceCents: l.unitPriceCents, thumbnailUrl: l.thumbnailUrl ?? null });
      if (r.skipped.length) {
        setNotice({ tone: "warning", text: `Some items are no longer available and were skipped: ${r.skipped.join(", ")}.` });
      } else if (r.lines.length === 0) {
        setNotice({ tone: "warning", text: "None of the items from that order are available any more." });
      }
    } catch (e) {
      setNotice({ tone: "error", text: errorMessage(e) });
    } finally {
      setBusy(null);
    }
  }

  if (orders.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-sm text-stone-600">No orders yet.</p>
        <ButtonLink href="/shop" size="sm">
          Shop bouquets
        </ButtonLink>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      <ul className="flex flex-col divide-y divide-stone-100">
        {orders.map((o) => (
          <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm" data-testid="account-order">
            <div className="flex flex-col gap-0.5">
              <Link href={`/order/${o.accessToken}`} className="font-medium text-stone-900 hover:underline">
                Order #{o.orderNumber}
              </Link>
              <span className="text-stone-600">
                {formatTimestamp(o.createdAt)} · Delivery {formatYmd(o.deliveryDate)} · {formatAud(o.totalCents)}
              </span>
              <span className="text-stone-600">{o.items.map((i) => `${i.name} × ${i.quantity}`).join(", ")}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-700">
                {ORDER_STATUS_LABELS[o.status]}
              </span>
              <Button size="sm" variant="secondary" onClick={() => reorder(o)} loading={busy === o.id}>
                Reorder
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Designs({ designs, onChange }: { designs: DesignDto[]; onChange: (d: DesignDto[]) => void }) {
  const [error, setError] = useState<string | null>(null);
  async function remove(d: DesignDto) {
    if (!window.confirm(`Remove "${d.name || "Untitled design"}" from your saved designs?`)) return;
    setError(null);
    try {
      await api.delete(`/me/designs/${d.id}`);
      onChange(designs.filter((x) => x.id !== d.id));
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  if (designs.length === 0) {
    return (
      <div className="flex flex-col items-start gap-3">
        <p className="text-sm text-stone-600">No saved designs yet.</p>
        <ButtonLink href="/builder" size="sm" variant="secondary">
          Design a bouquet
        </ButtonLink>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {error && <Alert tone="error">{error}</Alert>}
      <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        {designs.map((d) => {
          const thumb = assetUrl(d.thumbnailUrl);
          return (
            <li key={d.id} className="flex flex-col overflow-hidden rounded-2xl border border-stone-200">
              <Link href={`/builder?share=${encodeURIComponent(d.shareToken)}`} className="group flex flex-col">
                <div className="flex aspect-square items-center justify-center bg-gradient-to-br from-rose-50 to-stone-100 text-4xl">
                  {thumb ? (
                    // eslint-disable-next-line @next/next/no-img-element -- API-hosted thumbnails
                    <img src={thumb} alt="" className="size-full object-cover" />
                  ) : (
                    <span aria-hidden>💐</span>
                  )}
                </div>
                <div className="p-3 text-sm">
                  <p className="font-medium group-hover:underline">{d.name || "Untitled design"}</p>
                  <p className="text-stone-600">{formatAud(d.priceCents)}</p>
                </div>
              </Link>
              <button
                type="button"
                onClick={() => remove(d)}
                className="mt-auto border-t border-stone-100 py-2 text-xs text-stone-600 hover:bg-stone-50 hover:text-red-700"
              >
                Delete<span className="sr-only"> {d.name || "design"}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

interface Data {
  orders: OrderDto[] | null;
  designs: DesignDto[] | null;
  addresses: AddressDto[] | null;
  error: string | null;
}

export function AccountDashboard() {
  const router = useRouter();
  const params = useSearchParams();
  const user = useSession((s) => s.user);
  const status = useSession((s) => s.status);
  const load = useSession((s) => s.load);
  const logout = useSession((s) => s.logout);
  const [data, setData] = useState<Data>({ orders: null, designs: null, addresses: null, error: null });
  const userId = user?.id;

  useEffect(() => {
    void load().then((u) => {
      if (!u) router.replace("/account/login?next=/account");
    });
  }, [load, router]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    Promise.all([
      api.get<{ orders: OrderDto[] }>("/me/orders"),
      api.get<{ designs: DesignDto[] }>("/me/designs"),
      api.get<{ addresses: AddressDto[] }>("/me/addresses"),
    ])
      .then(([o, d, a]) => !cancelled && setData({ orders: o.orders, designs: d.designs, addresses: a.addresses, error: null }))
      .catch((e) => !cancelled && setData((s) => ({ ...s, error: errorMessage(e) })));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (status !== "ready" || !user) return <p className="text-stone-500">Loading your account…</p>;

  const loading = <p className="text-sm text-stone-500">Loading…</p>;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold text-stone-900">Hi{user.name ? `, ${user.name.split(" ")[0]}` : ""}</h1>
          <p className="text-stone-600">Your orders, saved designs and addresses.</p>
        </div>
        <div className="flex gap-2">
          {user.role === "ADMIN" && (
            <ButtonLink href="/admin" variant="secondary" size="sm">
              Admin dashboard
            </ButtonLink>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={async () => {
              await logout();
              router.replace("/");
            }}
          >
            Sign out
          </Button>
        </div>
      </header>

      {params.get("welcome") && (
        <Alert tone="success">Welcome to Bloom! We&apos;ve sent you an email to verify your address.</Alert>
      )}
      {!user.emailVerified && <VerifyBanner />}
      {data.error && <Alert tone="error">Couldn&apos;t load your account: {data.error}</Alert>}

      <Section id="orders-h" title="Orders">
        {data.orders ? <Orders orders={data.orders} /> : loading}
      </Section>

      <Section
        id="designs-h"
        title="Saved designs"
        action={
          <Link href="/builder" className="text-sm underline">
            New design
          </Link>
        }
      >
        {data.designs ? <Designs designs={data.designs} onChange={(designs) => setData((s) => ({ ...s, designs }))} /> : loading}
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section id="addresses-h" title="Addresses">
          {data.addresses ? (
            <AddressBook addresses={data.addresses} onChange={(addresses) => setData((s) => ({ ...s, addresses }))} />
          ) : (
            loading
          )}
        </Section>
        <Section id="profile-h" title="Profile">
          <Profile user={user} />
        </Section>
      </div>
    </div>
  );
}
