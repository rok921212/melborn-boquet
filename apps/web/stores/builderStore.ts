"use client";

import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import {
  DesignSchema,
  randomTwist,
  surpriseMe as surpriseMePlacements,
  type BuilderCatalogueDto,
  type Design,
  type FlowerVariantDto,
  type Slot,
  type TemplateDto,
} from "@bloom/shared";
import { cycle, orderSlots } from "@/lib/builder/geometry";

/**
 * Bouquet builder state (PROJECT_PLAN §6.4). The design JSON is the single source of truth for both the
 * 3D and the 2D view. Only `design` is persisted (localStorage, §12) so an unsaved bouquet survives reloads
 * and logging in.
 */

const HISTORY_LIMIT = 50;

export const EMPTY_DESIGN: Design = { version: 1, templateId: "", wrapId: "", ribbonId: "", placements: [] };

export interface BuilderState {
  catalogue: BuilderCatalogueDto | null;
  design: Design;
  /** Palette flower chosen for tap-to-place / keyboard placement. */
  selectedFlowerId: string | null;
  /** Placed flower the user clicked (shows Remove / Swap). */
  selectedSlotId: string | null;
  /** Slot under the pointer while dragging/hovering, or the keyboard cursor. */
  hoveredSlotId: string | null;
  /** Palette flower currently being dragged. */
  draggingFlowerId: string | null;
  past: Design[];
  future: Design[];
  /** Short message for the aria-live region. */
  announcement: string;

  init(catalogue: BuilderCatalogueDto): void;
  selectFlower(id: string | null): void;
  selectSlot(id: string | null): void;
  setHovered(id: string | null): void;
  setDragging(id: string | null): void;
  place(slotId: string, flowerVariantId: string): boolean;
  remove(slotId: string): void;
  setWrap(id: string): void;
  setRibbon(id: string): void;
  setTemplate(id: string): void;
  setCardMessage(message: string): void;
  undo(): void;
  redo(): void;
  surpriseMe(catalogue?: BuilderCatalogueDto): void;
  reset(): void;
  loadDesign(design: Design): void;
  /** Tap / click / Enter on a slot: place the selected flower, or select the placed flower. */
  activateSlot(slotId: string): void;
  /** Move the keyboard cursor among the currently relevant slots. */
  moveCursor(delta: number): void;
}

// ---------- selectors (pure; usable outside React) ----------

export const templateOf = (s: Pick<BuilderState, "catalogue" | "design">): TemplateDto | undefined =>
  s.catalogue?.templates.find((t) => t.id === s.design.templateId);

export const flowerOf = (s: Pick<BuilderState, "catalogue">, id: string | null | undefined): FlowerVariantDto | undefined =>
  id ? s.catalogue?.flowers.find((f) => f.id === id) : undefined;

/** The flower whose valid slots should glow: the one being dragged, else the tap-selected one. */
export const activeFlowerOf = (s: BuilderState) => flowerOf(s, s.draggingFlowerId ?? s.selectedFlowerId);

/** Slots that accept a size class; `freeOnly` excludes occupied slots. */
export function slotsAccepting(s: Pick<BuilderState, "catalogue" | "design">, flower: FlowerVariantDto, freeOnly: boolean): Slot[] {
  const tpl = templateOf(s);
  if (!tpl) return [];
  const used = new Set(s.design.placements.map((p) => p.slotId));
  return tpl.slots.filter((slot) => slot.accepts.includes(flower.sizeClass) && (!freeOnly || !used.has(slot.id)));
}

/** Slot ids that react to a tap right now. */
export function tapCandidates(s: BuilderState): Set<string> {
  const flower = activeFlowerOf(s);
  if (flower) return new Set(slotsAccepting(s, flower, s.draggingFlowerId !== null).map((x) => x.id));
  return new Set(s.design.placements.map((p) => p.slotId));
}

/** Keyboard cursor order: valid slots for the selected flower, otherwise every slot. */
export function cursorOrder(s: BuilderState): string[] {
  const tpl = templateOf(s);
  if (!tpl) return [];
  const flower = activeFlowerOf(s);
  const slots = flower ? slotsAccepting(s, flower, false) : tpl.slots;
  return orderSlots(slots).map((x) => x.id);
}

export const describeFlower = (f: Pick<FlowerVariantDto, "colourName" | "flowerTypeName">) =>
  `${f.colourName} ${f.flowerTypeName.toLowerCase()}`;

// ---------- helpers ----------

/** Make a (persisted / shared) design consistent with the current catalogue. */
function sanitize(design: Design, cat: BuilderCatalogueDto): Design {
  const tpl = cat.templates.find((t) => t.id === design.templateId) ?? cat.templates[0];
  const flowers = new Map(cat.flowers.map((f) => [f.id, f]));
  const slots = new Map((tpl?.slots ?? []).map((s) => [s.id, s]));
  const seen = new Set<string>();
  const placements = design.placements.filter((p) => {
    const slot = slots.get(p.slotId);
    const flower = flowers.get(p.flowerVariantId);
    if (!slot || !flower || seen.has(p.slotId) || !slot.accepts.includes(flower.sizeClass)) return false;
    seen.add(p.slotId);
    return true;
  });
  return {
    version: 1,
    templateId: tpl?.id ?? "",
    wrapId: cat.wraps.some((w) => w.id === design.wrapId) ? design.wrapId : (cat.wraps[0]?.id ?? ""),
    ribbonId: cat.ribbons.some((r) => r.id === design.ribbonId) ? design.ribbonId : (cat.ribbons[0]?.id ?? ""),
    placements: placements.slice(0, tpl?.maxStems ?? 60),
    ...(design.cardMessage ? { cardMessage: design.cardMessage.slice(0, 250) } : {}),
  };
}

const sameDesign = (a: Design, b: Design) => JSON.stringify(a) === JSON.stringify(b);

/** Never touch localStorage during SSR. */
const noopStorage: StateStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };

export const useBuilder = create<BuilderState>()(
  persist(
    (set, get) => {
      /** Apply a design change and record it for undo. */
      const commit = (next: Design, extra: Partial<BuilderState> = {}) => {
        const { design, past } = get();
        if (sameDesign(design, next)) {
          if (Object.keys(extra).length) set(extra);
          return;
        }
        set({ design: next, past: [...past, design].slice(-HISTORY_LIMIT), future: [], ...extra });
      };

      return {
        catalogue: null,
        design: EMPTY_DESIGN,
        selectedFlowerId: null,
        selectedSlotId: null,
        hoveredSlotId: null,
        draggingFlowerId: null,
        past: [],
        future: [],
        announcement: "",

        init: (catalogue) => set((s) => ({ catalogue, design: sanitize(s.design, catalogue) })),

        selectFlower: (id) => {
          const s = get();
          const flower = flowerOf(s, id);
          if (id && (!flower || !flower.inStock)) return;
          set({
            selectedFlowerId: id,
            selectedSlotId: null,
            hoveredSlotId: null,
            announcement: flower
              ? `${describeFlower(flower)} selected. ${slotsAccepting(s, flower, true).length} free slots accept it.`
              : "Selection cleared.",
          });
        },
        selectSlot: (id) => set({ selectedSlotId: id, selectedFlowerId: id ? null : get().selectedFlowerId }),
        setHovered: (id) => {
          if (get().hoveredSlotId !== id) set({ hoveredSlotId: id });
        },
        setDragging: (id) => set({ draggingFlowerId: id, hoveredSlotId: null, ...(id ? { selectedSlotId: null } : {}) }),

        place: (slotId, flowerVariantId) => {
          const s = get();
          const tpl = templateOf(s);
          const flower = flowerOf(s, flowerVariantId);
          const slot = tpl?.slots.find((x) => x.id === slotId);
          if (!tpl || !flower || !slot || !flower.inStock || !slot.accepts.includes(flower.sizeClass)) {
            set({ announcement: flower && slot ? `A ${describeFlower(flower)} doesn't fit that slot.` : "Can't place there." });
            return false;
          }
          const existing = s.design.placements.find((p) => p.slotId === slotId);
          if (!existing && s.design.placements.length >= tpl.maxStems) {
            set({ announcement: `The bouquet is full (${tpl.maxStems} stems).` });
            return false;
          }
          if (existing?.flowerVariantId === flowerVariantId) return true;
          const placement = { slotId, flowerVariantId, twist: existing?.twist ?? randomTwist() };
          const placements = existing
            ? s.design.placements.map((p) => (p.slotId === slotId ? placement : p))
            : [...s.design.placements, placement];
          const next = { ...s.design, placements };
          // Keep the palette selection while there are still free slots for it (quick multi-placement).
          const stillRoom = slotsAccepting({ catalogue: s.catalogue, design: next }, flower, true).length > 0;
          commit(next, {
            selectedFlowerId: s.selectedFlowerId && stillRoom ? s.selectedFlowerId : null,
            selectedSlotId: null,
            announcement: existing
              ? `Swapped slot ${slotId} to ${describeFlower(flower)}.`
              : `Placed ${describeFlower(flower)} in slot ${slotId}. ${placements.length} stem${placements.length === 1 ? "" : "s"}.`,
          });
          return true;
        },

        remove: (slotId) => {
          const { design } = get();
          if (!design.placements.some((p) => p.slotId === slotId)) return;
          const placements = design.placements.filter((p) => p.slotId !== slotId);
          commit(
            { ...design, placements },
            { selectedSlotId: null, announcement: `Removed the flower from slot ${slotId}. ${placements.length} stem${placements.length === 1 ? "" : "s"}.` },
          );
        },

        setWrap: (id) => commit({ ...get().design, wrapId: id }),
        setRibbon: (id) => commit({ ...get().design, ribbonId: id }),

        setTemplate: (id) => {
          const s = get();
          if (!s.catalogue || id === s.design.templateId) return;
          const next = sanitize({ ...s.design, templateId: id }, s.catalogue);
          if (next.templateId !== id) return;
          const dropped = s.design.placements.length - next.placements.length;
          commit(next, {
            selectedSlotId: null,
            hoveredSlotId: null,
            announcement: dropped > 0 ? `Shape changed; ${dropped} flowers didn't fit and were removed.` : "Shape changed.",
          });
        },

        // Not part of undo history — every keystroke would otherwise be an undo step.
        setCardMessage: (message) => {
          const { cardMessage: _old, ...rest } = get().design;
          void _old;
          const trimmed = message.slice(0, 250);
          set({ design: trimmed ? { ...rest, cardMessage: trimmed } : rest });
        },

        undo: () => {
          const { past, future, design } = get();
          const prev = past[past.length - 1];
          if (!prev) return;
          // The card message isn't tracked by history; keep the current one.
          set({
            design: { ...prev, ...(design.cardMessage ? { cardMessage: design.cardMessage } : { cardMessage: undefined }) },
            past: past.slice(0, -1),
            future: [design, ...future].slice(0, HISTORY_LIMIT),
            selectedSlotId: null,
            announcement: "Undone.",
          });
        },
        redo: () => {
          const { past, future, design } = get();
          const next = future[0];
          if (!next) return;
          set({
            design: { ...next, ...(design.cardMessage ? { cardMessage: design.cardMessage } : { cardMessage: undefined }) },
            past: [...past, design].slice(-HISTORY_LIMIT),
            future: future.slice(1),
            selectedSlotId: null,
            announcement: "Redone.",
          });
        },

        surpriseMe: (catalogue) => {
          const s = get();
          const cat = catalogue ?? s.catalogue;
          const tpl = cat && (cat.templates.find((t) => t.id === s.design.templateId) ?? cat.templates[0]);
          if (!cat || !tpl) return;
          const placements = surpriseMePlacements(tpl, cat.flowers, null, Math.random);
          const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
          const wrap = pick(cat.wraps);
          const ribbon = pick(cat.ribbons);
          commit(
            {
              ...s.design,
              templateId: tpl.id,
              wrapId: wrap?.id ?? s.design.wrapId,
              ribbonId: ribbon?.id ?? s.design.ribbonId,
              placements,
            },
            {
              catalogue: cat,
              selectedFlowerId: null,
              selectedSlotId: null,
              announcement: `Surprise! A random bouquet with ${placements.length} stem${placements.length === 1 ? "" : "s"}.`,
            },
          );
        },

        reset: () => {
          const s = get();
          commit(
            { ...s.design, placements: [] },
            { selectedFlowerId: null, selectedSlotId: null, hoveredSlotId: null, announcement: "Bouquet cleared." },
          );
        },

        loadDesign: (design) => {
          const parsed = DesignSchema.safeParse(design);
          if (!parsed.success) return;
          const cat = get().catalogue;
          set({
            design: cat ? sanitize(parsed.data, cat) : parsed.data,
            past: [],
            future: [],
            selectedFlowerId: null,
            selectedSlotId: null,
            hoveredSlotId: null,
            announcement: "Design loaded.",
          });
        },

        activateSlot: (slotId) => {
          const s = get();
          const flower = flowerOf(s, s.selectedFlowerId);
          if (flower) {
            s.place(slotId, flower.id);
            return;
          }
          const placed = s.design.placements.find((p) => p.slotId === slotId);
          if (placed) {
            const f = flowerOf(s, placed.flowerVariantId);
            set({
              selectedSlotId: s.selectedSlotId === slotId ? null : slotId,
              announcement: f ? `Selected the ${describeFlower(f)} in slot ${slotId}. Press Delete to remove it.` : "",
            });
          } else {
            set({ selectedSlotId: null, announcement: `Slot ${slotId} is empty. Choose a flower first.` });
          }
        },

        moveCursor: (delta) => {
          const s = get();
          const next = cycle(cursorOrder(s), s.hoveredSlotId, delta);
          if (next) set({ hoveredSlotId: next });
        },
      };
    },
    {
      name: "bloom-builder",
      version: 1,
      storage: createJSONStorage(() => (typeof window === "undefined" ? noopStorage : window.localStorage)),
      partialize: (s) => ({ design: s.design }),
      // Unknown/older versions: start fresh rather than crash on an incompatible shape.
      migrate: () => ({ design: EMPTY_DESIGN }),
      merge: (persisted, current) => {
        const parsed = DesignSchema.safeParse((persisted as { design?: unknown } | undefined)?.design);
        return parsed.success ? { ...current, design: parsed.data } : current;
      },
    },
  ),
);
