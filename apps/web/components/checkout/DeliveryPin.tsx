"use client";

import { useEffect, useState } from "react";
import {
  distanceMetres,
  formatAud,
  inMelbourneBounds,
  MAX_PIN_DRIFT_METRES,
  offsetMetres,
  PIN_NUDGE_METRES,
  type CheckPointDto,
  type GeocodeDto,
  type LatLng,
} from "@bloom/shared";
import { api, errorMessage } from "@/lib/api";
import { LazyPinMap } from "@/components/map/lazy";

/** The geocoded address and where the customer put the pin (starts on the address). */
export interface PinState {
  address: GeocodeDto;
  pin: LatLng;
}

export type PinCheck =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "ok"; zoneId: string; name: string; feeCents: number }
  | { status: "outside" }
  | { status: "error"; message: string };

export const pinDrift = (s: PinState) => Math.round(distanceMetres(s.address, s.pin));
export const pinTooFar = (s: PinState | null) => Boolean(s && pinDrift(s) > MAX_PIN_DRIFT_METRES);

/** Live POST /delivery/check-point for the pin (debounced). */
export function useCheckPoint(pin: LatLng | null, postcode?: string): PinCheck {
  const [state, setState] = useState<{ key: string; check: PinCheck }>({ key: "", check: { status: "idle" } });
  const pc = postcode && /^3\d{3}$/.test(postcode.trim()) ? postcode.trim() : undefined;
  const key = pin ? `${pin.lat.toFixed(6)},${pin.lng.toFixed(6)},${pc ?? ""}` : "";

  useEffect(() => {
    if (!pin) return;
    let cancelled = false;
    const t = setTimeout(() => {
      api
        .post<CheckPointDto>("/delivery/check-point", { lat: pin.lat, lng: pin.lng, postcode: pc })
        .then((r) => {
          if (cancelled) return;
          setState({
            key,
            check: r.delivers ? { status: "ok", zoneId: r.zoneId, name: r.name, feeCents: r.feeCents } : { status: "outside" },
          });
        })
        .catch((e) => {
          if (cancelled) return;
          const outside = (e as { status?: number }).status === 400;
          setState({ key, check: outside ? { status: "outside" } : { status: "error", message: errorMessage(e) } });
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` captures pin + postcode
  }, [key]);

  if (!pin) return { status: "idle" };
  return state.key === key ? state.check : { status: "checking" };
}

/** "Pin at 12 Smith St, Richmond, 40 m from the address" */
export function pinSummary(s: PinState): string {
  const place = [s.address.line1, s.address.suburb].filter(Boolean).join(", ") || s.address.formatted;
  const d = pinDrift(s);
  return d <= 3 ? `Pin at ${place}` : `Pin at ${place}, ${d} m from the address`;
}

const NUDGES: { label: string; arrow: string; n: number; e: number }[] = [
  { label: "north", arrow: "↑", n: 1, e: 0 },
  { label: "west", arrow: "←", n: 0, e: -1 },
  { label: "east", arrow: "→", n: 0, e: 1 },
  { label: "south", arrow: "↓", n: -1, e: 0 },
];

/**
 * Drop-off pin picker: map (lazy) with a draggable pin, tap-to-move, keyboard nudging, a text summary and
 * the zone/fee check. The map is an enhancement — every control here also works without it.
 */
export function DeliveryPin({
  value,
  onChange,
  onRemove,
  check,
  height = 300,
}: {
  value: PinState;
  onChange: (next: PinState) => void;
  onRemove: () => void;
  /** Pass the result of `useCheckPoint` to show the zone + fee (omit to hide). */
  check?: PinCheck;
  height?: number;
}) {
  const drift = pinDrift(value);
  const setPin = (p: LatLng) => inMelbourneBounds(p) && onChange({ ...value, pin: p });
  const nudge = (northM: number, eastM: number) => setPin(offsetMetres(value.pin, northM, eastM));
  const summary = pinSummary(value);

  return (
    <div className="flex flex-col gap-3" data-testid="delivery-pin">
      <p className="text-sm font-medium text-stone-800">Drag the pin to where the driver should drop off.</p>
      <LazyPinMap
        pin={value.pin}
        address={value.address}
        onChange={setPin}
        onNudge={nudge}
        pinLabel={summary}
        height={height}
        fallback="The map can't be shown here, but you can still move the pin with the buttons below — or just use the typed address."
      />
      <div className="flex flex-wrap items-center gap-3">
        <div role="group" aria-label="Move the pin" className="flex gap-1">
          {NUDGES.map((d) => (
            <button
              key={d.label}
              type="button"
              aria-label={`Move pin ${d.label} ${PIN_NUDGE_METRES} metres`}
              title={`Move pin ${d.label} (hold Shift for 25 m)`}
              onClick={(e) => {
                const step = e.shiftKey ? 25 : PIN_NUDGE_METRES;
                nudge(d.n * step, d.e * step);
              }}
              className="h-8 w-8 rounded-lg border border-stone-300 bg-white text-sm hover:bg-stone-50"
            >
              {d.arrow}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-1 text-sm">
          <p aria-live="polite" data-testid="pin-summary" className="text-stone-700">
            {summary}
          </p>
          <div className="flex flex-wrap gap-3">
            {drift > 3 && (
              <button type="button" className="text-left text-stone-600 underline" onClick={() => onChange({ ...value, pin: { lat: value.address.lat, lng: value.address.lng } })}>
                Reset pin to the address
              </button>
            )}
            <button type="button" className="text-left text-stone-600 underline" onClick={onRemove}>
              Don&apos;t use a pin
            </button>
          </div>
        </div>
      </div>
      {check && (
        <div aria-live="polite" className="text-sm" data-testid="pin-zone">
          {check.status === "checking" && <p className="text-stone-500">Checking delivery area…</p>}
          {check.status === "ok" && (
            <p className="text-emerald-800">
              We deliver here: <strong>{check.name}</strong> · {formatAud(check.feeCents)} delivery
            </p>
          )}
          {check.status === "outside" && (
            <p className="rounded-lg bg-red-50 px-3 py-2 font-medium text-red-700" role="alert">
              Outside our delivery area. Move the pin, or choose another address.
            </p>
          )}
          {check.status === "error" && <p className="text-stone-600">Couldn&apos;t check the delivery area ({check.message}).</p>}
        </div>
      )}
      {drift > MAX_PIN_DRIFT_METRES && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
          This is quite far from the address ({drift} m). Is that right? Please add delivery instructions so the driver knows
          where to go.
        </p>
      )}
    </div>
  );
}
