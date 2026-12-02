"use client";

/**
 * The bouquet builder app (client only). Fetches the catalogue, loads ?share=<token> designs, picks the 3D or
 * 2D view based on device support, and wires the palette, options and actions to the builder store.
 */
import { use, useEffect, useState, type ReactNode } from "react";
import { browser } from "react-dom";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useShallow } from "zustand/react/shallow";
import { formatAud, type BuilderCatalogueDto, type DesignDto } from "@bloom/shared";
import { api, errorMessage } from "@/lib/api";
import { describeFlower, flowerOf, templateOf, useBuilder } from "@/stores/builderStore";
import { detectDevice, readViewPreference, writeViewPreference } from "@/lib/builder/device";
import { TIERS, type QualityPreference } from "@/lib/builder/quality";
import { liveTierName, useQuality } from "@/lib/builder/qualityStore";
import { Alert, Button, Textarea } from "@/components/ui";
import { Palette } from "./Palette";
import { BuilderActions } from "./BuilderActions";
import { DragGhost } from "./drag";
import { ErrorBoundary } from "./ErrorBoundary";
import { SlotList } from "./SlotList";
import { useSlotKeyboard } from "./useSlotKeyboard";
import Builder2D from "./Builder2D";

const BouquetCanvas = dynamic(() => import("./BouquetCanvas"), {
  ssr: false,
  loading: () => <ViewLoading label="Loading 3D view…" />,
});

type View = "3d" | "2d";

function ViewLoading({ label }: { label: string }) {
  return (
    <div className="flex h-full items-center justify-center text-sm text-stone-500" role="status">
      <span aria-hidden className="mr-2 size-4 animate-spin rounded-full border-2 border-stone-400 border-t-transparent" />
      {label}
    </div>
  );
}

export function BuilderSkeleton() {
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="aspect-square max-h-[70vh] w-full animate-pulse rounded-3xl bg-stone-200/70" />
      <div className="space-y-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-28 animate-pulse rounded-2xl bg-stone-200/70" />
        ))}
      </div>
    </div>
  );
}

export default function BuilderApp() {
  // Everything here depends on the browser (localStorage design, WebGL probe), so skip SSR for this subtree.
  use(browser("The bouquet builder needs WebGL/localStorage and renders only in the browser."));

  const searchParams = useSearchParams();
  const shareToken = searchParams.get("share");
  const [catalogue, setCatalogue] = useState<BuilderCatalogueDto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  const [device] = useState(detectDevice);
  const [view, setViewState] = useState<View>(() => {
    if (!device.webgl) return "2d";
    return readViewPreference() ?? (device.weakReasons.length ? "2d" : "3d");
  });
  const [glFailed, setGlFailed] = useState(false);

  const setView = (v: View) => {
    setViewState(v);
    writeViewPreference(v);
  };

  useEffect(() => {
    let cancelled = false;
    api
      .get<BuilderCatalogueDto>("/builder/catalogue")
      .then(async (cat) => {
        if (cancelled) return;
        useBuilder.getState().init(cat);
        setCatalogue(cat);
        if (shareToken) {
          try {
            const { design } = await api.get<{ design: DesignDto }>(`/designs/share/${encodeURIComponent(shareToken)}`);
            if (cancelled) return;
            useBuilder.getState().loadDesign(design.data);
            setShareNotice(`Loaded a shared design${design.name ? ` — “${design.name}”` : ""}. Make it your own!`);
            // Drop ?share so later reloads keep the user's own edits.
            window.history.replaceState(null, "", "/builder");
          } catch (e) {
            if (!cancelled) setShareNotice(`Couldn’t load the shared design: ${errorMessage(e)}`);
          }
        }
      })
      .catch((e) => !cancelled && setLoadError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [shareToken]);

  // Global shortcuts: undo / redo / escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const s = useBuilder.getState();
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === "z") {
        e.preventDefault();
        if (e.shiftKey) s.redo();
        else s.undo();
      } else if (mod && key === "y") {
        e.preventDefault();
        s.redo();
      } else if (e.key === "Escape" && !s.draggingFlowerId) {
        s.selectFlower(null);
        s.selectSlot(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (loadError) {
    return (
      <Alert tone="error">
        We couldn’t load the bouquet builder ({loadError}).{" "}
        <button type="button" className="font-medium underline" onClick={() => window.location.reload()}>
          Try again
        </button>
      </Alert>
    );
  }
  if (!catalogue) return <BuilderSkeleton />;
  if (catalogue.templates.length === 0) {
    return <Alert tone="warning">The builder isn’t available right now — please check back soon.</Alert>;
  }

  const effectiveView: View = glFailed ? "2d" : view;
  const viewLabel = "Bouquet. Use arrow keys to move between slots, Enter to place or select, Delete to remove.";

  return (
    <>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section aria-label="Bouquet preview" className="min-w-0 space-y-3 lg:sticky lg:top-4 lg:self-start">
          {shareNotice && <Alert tone="info">{shareNotice}</Alert>}
          {!device.webgl ? (
            <Alert tone="info">Your browser doesn’t support 3D graphics, so you’re using the 2D builder — it works just the same.</Alert>
          ) : glFailed ? (
            <Alert tone="warning">The 3D view stopped working on this device, so we switched to the 2D builder.</Alert>
          ) : view === "2d" && device.weakReasons.length > 0 && readViewPreference() === null ? (
            <Alert tone="info">
              We started you in the lighter 2D builder because {device.weakReasons.join(" and ")}.{" "}
              <button type="button" className="font-medium underline" onClick={() => setView("3d")}>
                Try 3D
              </button>
            </Alert>
          ) : null}

          <div className="relative aspect-square max-h-[70vh] w-full overflow-hidden rounded-3xl bg-gradient-to-b from-[#f7f3ec] to-[#ece4d6]">
            <ViewToolbar view={effectiveView} canUse3D={device.webgl && !glFailed} onChange={setView} />
            {effectiveView === "3d" && <QualityToggle />}
            {effectiveView === "3d" ? (
              <ErrorBoundary fallback={<Builder2D label={viewLabel} />} onError={() => setGlFailed(true)}>
                <ViewSurface label={viewLabel}>
                  <BouquetCanvas />
                </ViewSurface>
              </ErrorBoundary>
            ) : (
              <div className="absolute inset-0">
                <Builder2D label={viewLabel} />
              </div>
            )}
            <Hint />
            <SelectedFlowerBar catalogue={catalogue} />
          </div>
          <SlotList />
        </section>

        <aside className="space-y-4" aria-label="Bouquet options">
          <Panel title="1. Shape">
            <TemplatePicker catalogue={catalogue} />
          </Panel>
          <Panel title="2. Flowers">
            <Palette flowers={catalogue.flowers} />
          </Panel>
          <Panel title="3. Wrap & ribbon">
            <OptionSwatches catalogue={catalogue} />
          </Panel>
          <Panel title="4. Gift card (optional)">
            <CardMessage />
          </Panel>
          <Panel title="Your bouquet">
            <HistoryButtons />
            <div className="mt-4">
              <BuilderActions catalogue={catalogue} />
            </div>
          </Panel>
        </aside>
      </div>
      <DragGhost />
      <LiveRegion />
    </>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
      <h3 className="mb-3 text-sm font-semibold text-stone-900">{title}</h3>
      {children}
    </section>
  );
}

/** Focusable, keyboard-operable wrapper around the 3D canvas (the 2D SVG handles this itself). */
function ViewSurface({ label, children }: { label: string; children: ReactNode }) {
  const onKeyDown = useSlotKeyboard();
  return (
    <div
      className="absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-rose-500"
      role="application"
      aria-label={label}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        if (e.currentTarget === e.target && e.currentTarget.matches(":focus-visible") && useBuilder.getState().hoveredSlotId === null) useBuilder.getState().moveCursor(1);
      }}
    >
      {children}
    </div>
  );
}

function ViewToolbar({ view, canUse3D, onChange }: { view: View; canUse3D: boolean; onChange: (v: View) => void }) {
  return (
    <div className="absolute right-3 top-3 z-10 flex rounded-full bg-white/90 p-1 text-xs font-medium shadow" role="group" aria-label="View mode">
      {(["3d", "2d"] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={view === v}
          disabled={v === "3d" && !canUse3D}
          title={v === "3d" && !canUse3D ? "3D isn’t available on this device" : undefined}
          onClick={() => onChange(v)}
          className={`rounded-full px-3 py-1 transition disabled:cursor-not-allowed disabled:opacity-40 ${
            view === v ? "bg-stone-900 text-white" : "text-stone-700 hover:bg-stone-100"
          }`}
        >
          {v.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

/** "Quality: Auto / High / Balanced / Battery saver" (§8.5); the choice is remembered in localStorage. */
function QualityToggle() {
  const { preference, live, capped } = useQuality(
    useShallow((s) => ({ preference: s.preference, live: liveTierName(s), capped: s.preference === "auto" && s.governor.cap !== null })),
  );
  return (
    <label className="absolute right-3 top-12 z-10 flex items-center gap-1 rounded-full bg-white/90 py-1 pl-3 pr-1 text-xs font-medium text-stone-700 shadow">
      Quality
      <select
        value={preference}
        onChange={(e) => useQuality.getState().setPreference(e.target.value as QualityPreference)}
        className="rounded-full bg-transparent py-0.5 pl-1 pr-1 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
        title={capped ? "Lowered automatically to keep the view smooth" : undefined}
      >
        <option value="auto">Auto ({TIERS[live].label}{capped ? ", lowered" : ""})</option>
        <option value="high">High</option>
        <option value="balanced">Balanced</option>
        <option value="low">Battery saver</option>
      </select>
    </label>
  );
}

function Hint() {
  const { flower, dragging, stems } = useBuilder(
    useShallow((s) => ({
      flower: flowerOf(s, s.draggingFlowerId ?? s.selectedFlowerId),
      dragging: !!s.draggingFlowerId,
      stems: s.design.placements.length,
    })),
  );
  const text = flower
    ? dragging
      ? `Drop the ${describeFlower(flower)} on a glowing slot`
      : `Tap a glowing slot to place the ${describeFlower(flower)} · Esc to cancel`
    : stems === 0
      ? "Pick a flower to start — or try “Surprise me”"
      : "Drag to rotate · scroll or pinch to zoom · tap a flower to edit";
  return (
    <p className="pointer-events-none absolute left-3 top-3 z-10 max-w-[70%] rounded-full bg-white/85 px-3 py-1 text-xs text-stone-700 shadow-sm">
      {text}
    </p>
  );
}

/** Remove / Swap actions for the placed flower the user clicked. */
function SelectedFlowerBar({ catalogue }: { catalogue: BuilderCatalogueDto }) {
  const { slotId, placement, template } = useBuilder(
    useShallow((s) => ({
      slotId: s.selectedSlotId,
      placement: s.design.placements.find((p) => p.slotId === s.selectedSlotId),
      template: templateOf(s),
    })),
  );
  const [swapping, setSwapping] = useState<string | null>(null);
  if (!slotId || !placement || !template) return null;
  const slot = template.slots.find((s) => s.id === slotId);
  const flower = catalogue.flowers.find((f) => f.id === placement.flowerVariantId);
  if (!slot || !flower) return null;
  const options = catalogue.flowers.filter((f) => f.inStock && f.id !== flower.id && slot.accepts.includes(f.sizeClass));
  const showSwap = swapping === slotId;

  return (
    <div className="absolute inset-x-3 bottom-3 z-10 rounded-2xl bg-white/95 p-3 text-sm shadow-lg" role="region" aria-label="Selected flower">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto">
          <span className="font-medium">{describeFlower(flower)}</span>{" "}
          <span className="text-stone-500">
            · slot {slotId} · {formatAud(flower.priceCents)}
          </span>
        </span>
        <Button size="sm" variant="secondary" onClick={() => setSwapping(showSwap ? null : slotId)} aria-expanded={showSwap} disabled={!options.length}>
          Swap
        </Button>
        <Button size="sm" variant="danger" onClick={() => useBuilder.getState().remove(slotId)}>
          Remove
        </Button>
        <Button size="sm" variant="ghost" onClick={() => useBuilder.getState().selectSlot(null)} aria-label="Close">
          ✕
        </Button>
      </div>
      {showSwap && (
        <ul className="mt-2 flex flex-wrap gap-2" aria-label="Swap for">
          {options.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                onClick={() => {
                  useBuilder.getState().place(slotId, f.id);
                  setSwapping(null);
                }}
                className="flex items-center gap-1.5 rounded-full border border-stone-200 px-2.5 py-1 text-xs hover:border-stone-500"
              >
                <span className="size-3 rounded-full border border-black/10" style={{ background: f.colourHex }} aria-hidden />
                {describeFlower(f)} · {formatAud(f.priceCents)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function TemplatePicker({ catalogue }: { catalogue: BuilderCatalogueDto }) {
  const templateId = useBuilder((s) => s.design.templateId);
  return (
    <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Bouquet shape">
      {catalogue.templates.map((t) => (
        <button
          key={t.id}
          type="button"
          role="radio"
          aria-checked={templateId === t.id}
          onClick={() => useBuilder.getState().setTemplate(t.id)}
          className={`rounded-xl border p-3 text-left text-sm transition ${
            templateId === t.id ? "border-rose-500 bg-rose-50 ring-2 ring-rose-200" : "border-stone-200 hover:border-stone-400"
          }`}
        >
          <span className="block font-medium">{t.name}</span>
          <span className="block text-xs text-stone-500">
            {t.minStems}–{t.maxStems} stems · from {formatAud(t.basePriceCents)}
          </span>
        </button>
      ))}
    </div>
  );
}

function OptionSwatches({ catalogue }: { catalogue: BuilderCatalogueDto }) {
  const { wrapId, ribbonId } = useBuilder(useShallow((s) => ({ wrapId: s.design.wrapId, ribbonId: s.design.ribbonId })));
  const row = (
    label: string,
    items: BuilderCatalogueDto["wraps"],
    current: string,
    onPick: (id: string) => void,
  ) => (
    <div>
      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-stone-600">{label}</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={label}>
        {items.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={current === o.id}
            onClick={() => onPick(o.id)}
            className={`flex items-center gap-2 rounded-full border py-1 pl-1 pr-3 text-xs transition ${
              current === o.id ? "border-rose-500 bg-rose-50 ring-2 ring-rose-200" : "border-stone-200 hover:border-stone-400"
            }`}
          >
            <span className="size-6 rounded-full border border-black/10" style={{ background: o.colourHex }} aria-hidden />
            <span>
              {o.name}
              <span className="ml-1 text-stone-500">{o.priceCents ? `+${formatAud(o.priceCents)}` : "included"}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="space-y-3">
      {row("Wrapping", catalogue.wraps, wrapId, (id) => useBuilder.getState().setWrap(id))}
      {row("Ribbon", catalogue.ribbons, ribbonId, (id) => useBuilder.getState().setRibbon(id))}
    </div>
  );
}

function CardMessage() {
  const message = useBuilder((s) => s.design.cardMessage ?? "");
  return (
    <div>
      <label htmlFor="card-message" className="sr-only">
        Gift card message
      </label>
      <Textarea
        id="card-message"
        value={message}
        maxLength={250}
        placeholder="Happy birthday! Love, Sam"
        onChange={(e) => useBuilder.getState().setCardMessage(e.target.value)}
        aria-describedby="card-count"
      />
      <p id="card-count" className="mt-1 text-right text-xs text-stone-500">
        {message.length}/250
      </p>
    </div>
  );
}

function HistoryButtons() {
  const { canUndo, canRedo, stems } = useBuilder(
    useShallow((s) => ({ canUndo: s.past.length > 0, canRedo: s.future.length > 0, stems: s.design.placements.length })),
  );
  const s = useBuilder.getState;
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="secondary" onClick={() => s().undo()} disabled={!canUndo} aria-keyshortcuts="Control+Z" title="Undo (Ctrl+Z)">
        Undo
      </Button>
      <Button size="sm" variant="secondary" onClick={() => s().redo()} disabled={!canRedo} aria-keyshortcuts="Control+Shift+Z" title="Redo (Ctrl+Shift+Z)">
        Redo
      </Button>
      <Button size="sm" variant="ghost" onClick={() => s().reset()} disabled={stems === 0}>
        Clear
      </Button>
      <Button size="sm" variant="primary" className="ml-auto" onClick={() => s().surpriseMe()}>
        Surprise me
      </Button>
    </div>
  );
}

function LiveRegion() {
  const announcement = useBuilder((s) => s.announcement);
  return (
    <p className="sr-only" aria-live="polite" role="status">
      {announcement}
    </p>
  );
}
