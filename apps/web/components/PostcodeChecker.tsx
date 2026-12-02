"use client";

import { useId, useState } from "react";
import { formatAud, type DeliveryCheckDto } from "@bloom/shared";
import { api, errorMessage } from "@/lib/api";
import { useCart } from "@/stores/cartStore";
import { Button, Input } from "@/components/ui";
import { ZonesMapSection } from "@/components/map/ZonesMapSection";

type Result = { kind: "ok"; data: DeliveryCheckDto } | { kind: "error"; message: string } | null;

/** "Do you deliver to 3121?" — GET /delivery/check. Remembers the postcode in the cart for quotes. */
export function PostcodeChecker({ compact = false, mapToggle = true }: { compact?: boolean; mapToggle?: boolean }) {
  const [showMap, setShowMap] = useState(false);
  const mapId = useId();
  const [postcode, setPostcode] = useState("");
  const [result, setResult] = useState<Result>(null);
  const [loading, setLoading] = useState(false);
  const setCartPostcode = useCart((s) => s.setPostcode);

  async function check(e: React.FormEvent) {
    e.preventDefault();
    const p = postcode.trim();
    if (!/^3\d{3}$/.test(p)) {
      setResult({ kind: "error", message: "Enter a 4-digit Victorian postcode, e.g. 3121." });
      return;
    }
    setLoading(true);
    try {
      const data = await api.get<DeliveryCheckDto>(`/delivery/check?postcode=${encodeURIComponent(p)}`);
      setResult({ kind: "ok", data });
      if (data.delivers) setCartPostcode(p);
    } catch (err) {
      setResult({ kind: "error", message: errorMessage(err) });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={`flex flex-col gap-3 ${compact ? "" : "rounded-2xl border border-stone-200 bg-white p-5"}`}>
      <form onSubmit={check} className="flex flex-col gap-2" aria-label="Check delivery postcode">
        <label htmlFor="postcode-check" className="text-sm font-medium text-stone-800">
          Do we deliver to you?
        </label>
        <div className="flex gap-2">
          <Input
            id="postcode-check"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={4}
            placeholder="Postcode, e.g. 3121"
            value={postcode}
            onChange={(e) => setPostcode(e.target.value.replace(/\D/g, ""))}
            className="max-w-44"
          />
          <Button type="submit" variant="secondary" loading={loading}>
            Check
          </Button>
        </div>
      </form>
      <div aria-live="polite" className="text-sm">
        {result?.kind === "error" && <p className="text-red-700">{result.message}</p>}
        {result?.kind === "ok" &&
          (result.data.delivers ? (
            <p className="text-emerald-800">
              Yes! We deliver to {result.data.postcode}
              {result.data.zoneName ? ` (${result.data.zoneName})` : ""}
              {result.data.feeCents !== undefined ? ` for ${formatAud(result.data.feeCents)}` : ""}.
            </p>
          ) : (
            <p className="text-stone-700">Sorry, we don&apos;t deliver to {result.data.postcode} yet.</p>
          ))}
      </div>
      {mapToggle && (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className="self-start text-sm text-stone-700 underline"
            aria-expanded={showMap}
            aria-controls={mapId}
            onClick={() => setShowMap((v) => !v)}
          >
            {showMap ? "Hide delivery map" : "Show delivery map"}
          </button>
          <div id={mapId} hidden={!showMap}>
            {showMap && <ZonesMapSection height={300} />}
          </div>
        </div>
      )}
    </div>
  );
}
