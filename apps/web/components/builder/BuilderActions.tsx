"use client";

/** Price summary + Add to cart / Save / Share (§6.7, §12). */
import { useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useShallow } from "zustand/react/shallow";
import {
  formatAud,
  previewDesignPrice,
  type BuilderCatalogueDto,
  type Design,
  type DesignDto,
  type DesignIssue,
  type UserDto,
} from "@bloom/shared";
import { api, ApiError, errorMessage } from "@/lib/api";
import { useCart } from "@/stores/cartStore";
import { templateOf, useBuilder } from "@/stores/builderStore";
import { stemMessage } from "@/lib/builder/geometry";
import { getView } from "@/lib/builder/viewBridge";
import { Alert, Button, Input } from "@/components/ui";

type Busy = null | "cart" | "save" | "share";
type Notice = { tone: "success" | "error" | "info" | "warning"; content: ReactNode } | null;

export function BuilderActions({ catalogue }: { catalogue: BuilderCatalogueDto }) {
  const { design, template } = useBuilder(useShallow((s) => ({ design: s.design, template: templateOf(s) })));
  const [busy, setBusy] = useState<Busy>(null);
  const [issues, setIssues] = useState<DesignIssue[]>([]);
  const [notice, setNotice] = useState<Notice>(null);
  const [saveName, setSaveName] = useState<string | null>(null);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  /** Last POSTed design (by JSON) so Share then Add to cart doesn't create duplicates. */
  const cache = useRef<{ key: string; dto: DesignDto; thumbnailUrl?: string | null } | null>(null);

  const prices = useMemo(
    () => ({
      flowers: new Map(catalogue.flowers.map((f) => [f.id, f.priceCents])),
      wraps: new Map(catalogue.wraps.map((w) => [w.id, w.priceCents])),
      ribbons: new Map(catalogue.ribbons.map((r) => [r.id, r.priceCents])),
    }),
    [catalogue],
  );

  if (!template) return null;
  const price = previewDesignPrice(design, template, prices.flowers, prices.wraps, prices.ribbons);
  const stems = design.placements.length;
  const rule = stemMessage(stems, template.minStems, template.maxStems);
  const canOrder = stems >= template.minStems && stems <= template.maxStems;
  const issueSlots = new Map(template.slots.map((s) => [s.id, s]));

  const handleError = (e: unknown) => {
    if (e instanceof ApiError && e.code === "DESIGN_INVALID") {
      const list = (e.details as { issues?: DesignIssue[] } | undefined)?.issues ?? [];
      setIssues(list.length ? list : [{ code: "DESIGN_INVALID", message: e.message }]);
      setNotice(null);
    } else {
      setNotice({ tone: "error", content: errorMessage(e) });
    }
  };

  /** POST /designs unless this exact design was already created. */
  const createDesign = async (d: Design): Promise<DesignDto> => {
    const key = JSON.stringify(d);
    if (cache.current?.key === key) return cache.current.dto;
    const { design: dto } = await api.post<{ design: DesignDto }>("/designs", { design: d });
    cache.current = { key, dto };
    return dto;
  };

  const addToCart = async () => {
    setBusy("cart");
    setIssues([]);
    setNotice(null);
    try {
      const dto = await createDesign(design);
      let thumbnailUrl = cache.current?.thumbnailUrl ?? dto.thumbnailUrl;
      if (!thumbnailUrl) {
        try {
          const dataUrl = await getView()?.capture();
          if (dataUrl) {
            ({ thumbnailUrl } = await api.post<{ thumbnailUrl: string }>(`/designs/${dto.id}/thumbnail`, { dataUrl }));
            if (cache.current?.dto.id === dto.id) cache.current.thumbnailUrl = thumbnailUrl;
          }
        } catch {
          // The thumbnail is nice to have; the order sheet also lists slots → flowers.
        }
      }
      useCart.getState().add({
        item: { type: "CUSTOM_DESIGN", designId: dto.id, quantity: 1 },
        name: `Custom bouquet — ${template.name}`,
        unitPriceCents: dto.priceCents,
        thumbnailUrl: thumbnailUrl ?? null,
      });
      setNotice({
        tone: "success",
        content: (
          <>
            Added to your cart for {formatAud(dto.priceCents)}.{" "}
            <Link href="/cart" className="font-medium underline">
              View cart
            </Link>
          </>
        ),
      });
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(null);
    }
  };

  const startSave = async () => {
    setIssues([]);
    setNotice(null);
    setBusy("save");
    try {
      const { user } = await api.get<{ user: UserDto | null }>("/me");
      if (!user) {
        setNotice({
          tone: "info",
          content: (
            <>
              <Link href="/account/login?next=/builder" className="font-medium underline">
                Log in
              </Link>{" "}
              or{" "}
              <Link href="/account/register?next=/builder" className="font-medium underline">
                create an account
              </Link>{" "}
              to save designs. Your bouquet is kept on this device in the meantime.
            </>
          ),
        });
        return;
      }
      setSaveName(`My ${template.name.toLowerCase()} bouquet`);
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(null);
    }
  };

  const save = async (name: string) => {
    setBusy("save");
    try {
      const { design: dto } = await api.post<{ design: DesignDto }>("/designs", { design, name: name.trim() || undefined, save: true });
      cache.current = { key: JSON.stringify(design), dto };
      // Best effort: give saved designs a thumbnail too.
      getView()
        ?.capture()
        .then((dataUrl) => dataUrl && api.post(`/designs/${dto.id}/thumbnail`, { dataUrl }))
        .catch(() => {});
      setSaveName(null);
      setNotice({
        tone: "success",
        content: (
          <>
            Saved “{dto.name ?? name}” to your account.{" "}
            <Link href="/account#designs-h"className="font-medium underline">
              My designs
            </Link>
          </>
        ),
      });
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(null);
    }
  };

  const share = async () => {
    setBusy("share");
    setIssues([]);
    setNotice(null);
    try {
      const dto = await createDesign(design);
      const url = `${window.location.origin}/builder?share=${encodeURIComponent(dto.shareToken)}`;
      setShareUrl(url);
      try {
        await navigator.clipboard.writeText(url);
        setNotice({ tone: "success", content: "Share link copied to your clipboard." });
      } catch {
        setNotice({ tone: "info", content: "Copy the share link below." });
      }
    } catch (e) {
      handleError(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-end justify-between">
        <div>
          <p className="text-xs uppercase tracking-wide text-stone-500">Estimated price</p>
          <p className="text-2xl font-semibold tabular-nums" aria-live="polite">
            {formatAud(price)}
          </p>
        </div>
        <p className="text-right text-sm tabular-nums">
          <span className="font-semibold">{stems}</span> / {template.maxStems} stems
          <span className="block text-xs text-stone-500">min {template.minStems}</span>
        </p>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-stone-200" aria-hidden>
        <div
          className={`h-full rounded-full transition-all ${canOrder ? "bg-emerald-600" : "bg-amber-500"}`}
          style={{ width: `${Math.min(100, (stems / template.maxStems) * 100)}%` }}
        />
      </div>
      <p className={`text-sm ${rule.ok ? "text-stone-600" : "text-amber-800"}`}>{rule.message}</p>

      {issues.length > 0 && (
        <Alert tone="error">
          <p className="font-medium">We couldn’t accept this design:</p>
          <ul className="mt-1 list-disc pl-5">
            {issues.map((i, n) => (
              <li key={n}>
                {i.slotId && issueSlots.has(i.slotId) ? <span className="font-medium">Slot {i.slotId}: </span> : null}
                {i.message}
              </li>
            ))}
          </ul>
        </Alert>
      )}
      {notice && <Alert tone={notice.tone}>{notice.content}</Alert>}

      <Button size="lg" className="w-full" disabled={!canOrder || busy !== null} loading={busy === "cart"} onClick={addToCart}>
        Add to cart{canOrder ? ` · ${formatAud(price)}` : ""}
      </Button>
      {!canOrder && <p className="-mt-1 text-center text-xs text-stone-500">Add at least {template.minStems} stems to order.</p>}

      {saveName !== null ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save(saveName);
          }}
        >
          <label className="sr-only" htmlFor="design-name">
            Design name
          </label>
          <Input id="design-name" value={saveName} maxLength={80} onChange={(e) => setSaveName(e.target.value)} autoFocus />
          <Button type="submit" variant="secondary" loading={busy === "save"} disabled={stems === 0}>
            Save
          </Button>
          <Button variant="ghost" onClick={() => setSaveName(null)}>
            Cancel
          </Button>
        </form>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={startSave} loading={busy === "save"} disabled={busy !== null || !canOrder}>
            Save design
          </Button>
          <Button variant="secondary" onClick={share} loading={busy === "share"} disabled={busy !== null || !canOrder}>
            Share link
          </Button>
        </div>
      )}
      {shareUrl && (
        <Input readOnly value={shareUrl} aria-label="Share link" onFocus={(e) => e.currentTarget.select()} className="text-xs" />
      )}
    </div>
  );
}
