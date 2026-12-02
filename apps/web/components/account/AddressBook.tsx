"use client";

import { useState } from "react";
import { AddressSchema, type AddressDto, type GeocodeDto, type PlaceSuggestionDto } from "@bloom/shared";
import { api, ApiError, errorMessage } from "@/lib/api";
import { issuesToErrors, type FieldErrors } from "@/lib/formErrors";
import { Alert, Button, Field, Input } from "@/components/ui";
import { AddressAutocomplete, usePlacesSession } from "@/components/checkout/AddressAutocomplete";
import { DeliveryPin, useCheckPoint, type PinState } from "@/components/checkout/DeliveryPin";

type Draft = { label: string; name: string; line1: string; line2: string; suburb: string; postcode: string; phone: string };
const EMPTY: Draft = { label: "", name: "", line1: "", line2: "", suburb: "", postcode: "", phone: "" };

const toDraft = (a: AddressDto): Draft => ({
  label: a.label ?? "",
  name: a.name,
  line1: a.line1,
  line2: a.line2 ?? "",
  suburb: a.suburb,
  postcode: a.postcode,
  phone: a.phone ?? "",
});

/** Saved pin → the picker's state (the saved point doubles as the "address" point). */
const toPin = (a: AddressDto): PinState | null =>
  a.lat !== null && a.lng !== null
    ? {
        address: {
          placeId: a.placeId ?? "",
          lat: a.lat,
          lng: a.lng,
          line1: a.line1,
          suburb: a.suburb,
          postcode: a.postcode,
          formatted: `${a.line1}, ${a.suburb} VIC ${a.postcode}`,
        },
        pin: { lat: a.lat, lng: a.lng },
      }
    : null;

const toInput = (d: Draft, pin: PinState | null = null) => ({
  label: d.label.trim() || undefined,
  name: d.name,
  line1: d.line1,
  line2: d.line2.trim() || undefined,
  suburb: d.suburb,
  postcode: d.postcode,
  phone: d.phone.trim() || undefined,
  lat: pin?.pin.lat,
  lng: pin?.pin.lng,
  placeId: pin?.address.placeId || undefined,
});

function AddressForm({
  initial,
  initialPin = null,
  onSave,
  onCancel,
}: {
  initial: Draft;
  initialPin?: PinState | null;
  onSave: (input: ReturnType<typeof toInput>) => Promise<void>;
  onCancel: () => void;
}) {
  const [d, setD] = useState(initial);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pin, setPin] = useState<PinState | null>(initialPin);
  const session = usePlacesSession();
  const [lookupError, setLookupError] = useState<string | null>(null);
  const check = useCheckPoint(pin?.pin ?? null, d.postcode);
  const set = (k: keyof Draft) => (e: React.ChangeEvent<HTMLInputElement>) => setD({ ...d, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMessage(null);
    const parsed = AddressSchema.safeParse(toInput(d, pin));
    if (!parsed.success) return setErrors(issuesToErrors(parsed.error.issues));
    setErrors({});
    setSaving(true);
    try {
      await onSave(toInput(d, pin));
    } catch (err) {
      if (err instanceof ApiError && err.code === "VALIDATION") setErrors(issuesToErrors(err.details));
      setMessage(errorMessage(err));
      setSaving(false);
    }
  }

  async function pick(s: PlaceSuggestionDto) {
    setLookupError(null);
    try {
      const g = await api.get<GeocodeDto>(
        `/delivery/geocode?placeId=${encodeURIComponent(s.placeId)}&session=${encodeURIComponent(session.get())}`,
      );
      setD((x) => ({ ...x, line1: g.line1 ?? s.primary, suburb: g.suburb ?? x.suburb, postcode: g.postcode ?? x.postcode }));
      setPin({ address: g, pin: { lat: g.lat, lng: g.lng } });
    } catch (e) {
      setD((x) => ({ ...x, line1: s.primary }));
      setLookupError(`Couldn't find that address on the map (${errorMessage(e)}).`);
    } finally {
      session.renew();
    }
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3 rounded-2xl bg-stone-50 p-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Label" optional error={errors.label} hint="e.g. Mum, Work">
          <Input value={d.label} onChange={set("label")} />
        </Field>
        <Field label="Recipient name" error={errors.name}>
          <Input value={d.name} onChange={set("name")} />
        </Field>
      </div>
      <Field label="Street address" error={errors.line1} hint="Pick a suggestion to save a drop-off pin with this address.">
        <AddressAutocomplete
          value={d.line1}
          session={session}
          onChange={(v) => {
            setD((x) => ({ ...x, line1: v }));
            setPin(null);
          }}
          onSelect={(s) => void pick(s)}
        />
      </Field>
      {lookupError && <p className="text-sm text-stone-600">{lookupError}</p>}
      <Field label="Apartment, unit, business" optional error={errors.line2}>
        <Input value={d.line2} onChange={set("line2")} autoComplete="address-line2" />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Suburb" error={errors.suburb}>
          <Input value={d.suburb} onChange={set("suburb")} autoComplete="address-level2" />
        </Field>
        <Field label="Postcode" error={errors.postcode}>
          <Input value={d.postcode} onChange={set("postcode")} inputMode="numeric" maxLength={4} autoComplete="postal-code" />
        </Field>
        <Field label="Phone" optional error={errors.phone}>
          <Input value={d.phone} onChange={set("phone")} type="tel" />
        </Field>
      </div>
      {pin && <DeliveryPin value={pin} onChange={setPin} onRemove={() => setPin(null)} check={check} height={260} />}
      {errors.lat && <p className="text-xs font-medium text-red-700">{errors.lat}</p>}
      {message && <Alert tone="error">{message}</Alert>}
      <div className="flex gap-2">
        <Button type="submit" loading={saving}>
          Save address
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

export function AddressBook({ addresses, onChange }: { addresses: AddressDto[]; onChange: (next: AddressDto[]) => void }) {
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function create(input: ReturnType<typeof toInput>) {
    const { address } = await api.post<{ address: AddressDto }>("/me/addresses", input);
    onChange([...addresses, address]);
    setEditing(null);
  }
  async function save(id: string, input: ReturnType<typeof toInput>) {
    const { address } = await api.patch<{ address: AddressDto }>(`/me/addresses/${id}`, input);
    onChange(addresses.map((a) => (a.id === id ? address : a)));
    setEditing(null);
  }
  async function remove(a: AddressDto) {
    if (!window.confirm(`Delete the address for ${a.name}?`)) return;
    setError(null);
    try {
      await api.delete(`/me/addresses/${a.id}`);
      onChange(addresses.filter((x) => x.id !== a.id));
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {error && <Alert tone="error">{error}</Alert>}
      {addresses.length === 0 && editing !== "new" && <p className="text-sm text-stone-600">No saved addresses yet.</p>}
      <ul className="flex flex-col gap-3">
        {addresses.map((a) =>
          editing === a.id ? (
            <li key={a.id}>
              <AddressForm initial={toDraft(a)} initialPin={toPin(a)} onSave={(i) => save(a.id, i)} onCancel={() => setEditing(null)} />
            </li>
          ) : (
            <li key={a.id} className="flex items-start justify-between gap-3 rounded-2xl border border-stone-200 p-4 text-sm">
              <div>
                {a.label && <p className="font-medium text-stone-900">{a.label}</p>}
                <p>{a.name}</p>
                <p className="text-stone-600">
                  {a.line1}
                  {a.line2 ? `, ${a.line2}` : ""}, {a.suburb} VIC {a.postcode}
                </p>
                {a.phone && <p className="text-stone-600">{a.phone}</p>}
                {a.lat !== null && <p className="text-xs text-emerald-800">Drop-off pin saved</p>}
              </div>
              <div className="flex shrink-0 gap-1">
                <Button size="sm" variant="ghost" onClick={() => setEditing(a.id)}>
                  Edit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => remove(a)} className="hover:text-red-700">
                  Delete
                </Button>
              </div>
            </li>
          ),
        )}
      </ul>
      {editing === "new" ? (
        <AddressForm initial={EMPTY} onSave={create} onCancel={() => setEditing(null)} />
      ) : (
        <Button variant="secondary" size="sm" className="self-start" onClick={() => setEditing("new")}>
          Add an address
        </Button>
      )}
    </div>
  );
}
