import { describe, expect, it } from "vitest";
import { computeAvailability, type AvailabilityInput } from "./availability";
import { addDaysYmd, isoWeekday } from "./dates";
import { mulberry32, surpriseMe, validSlotsFor } from "./builder";
import { validateDesign } from "./validateDesign";
import type { Slot } from "./schemas/template";

// 2026-12-01 is a Tuesday.
const base: AvailabilityInput = {
  from: "2026-12-01",
  to: "2026-12-07",
  today: "2026-12-01",
  nowTime: "08:00",
  sameDayCutoff: "13:00",
  maxDaysAhead: 30,
  slots: [
    { id: "am", label: "9–12", startTime: "09:00", endTime: "12:00", capacity: 2, weekdays: [1, 2, 3, 4, 5, 6] },
    { id: "pm", label: "3–6", startTime: "15:00", endTime: "18:00", capacity: 1, weekdays: [1, 2, 3, 4, 5] },
  ],
  blackouts: new Set(),
  peaks: new Map(),
  booked: new Map(),
};

describe("dates", () => {
  it("adds days across month ends and knows weekdays", () => {
    expect(addDaysYmd("2026-12-31", 1)).toBe("2027-01-01");
    expect(isoWeekday("2026-12-01")).toBe(2);
    expect(isoWeekday("2026-12-06")).toBe(7);
  });
});

describe("computeAvailability", () => {
  it("skips Sundays and honours weekday lists", () => {
    const days = computeAvailability(base);
    expect(days.map((d) => d.date)).not.toContain("2026-12-06");
    const sat = days.find((d) => d.date === "2026-12-05")!;
    expect(sat.slots.map((s) => s.id)).toEqual(["am"]);
  });

  it("applies the same-day cut-off and past slots", () => {
    const after = computeAvailability({ ...base, nowTime: "13:30" });
    expect(after[0]!.date).toBe("2026-12-02");
    const midMorning = computeAvailability({ ...base, nowTime: "10:00" });
    expect(midMorning[0]!.slots.map((s) => s.id)).toEqual(["pm"]);
  });

  it("removes blackout dates and full slots, adds peak capacity", () => {
    const days = computeAvailability({
      ...base,
      blackouts: new Set(["2026-12-02"]),
      booked: new Map([["2026-12-03|pm", 1], ["2026-12-04|pm", 1]]),
      peaks: new Map([["2026-12-04", { extraCapacity: 1, surchargeCents: 500 }]]),
    });
    expect(days.map((d) => d.date)).not.toContain("2026-12-02");
    expect(days.find((d) => d.date === "2026-12-03")!.slots.map((s) => s.id)).toEqual(["am"]);
    const peak = days.find((d) => d.date === "2026-12-04")!;
    expect(peak.surchargeCents).toBe(500);
    expect(peak.slots.find((s) => s.id === "pm")!.remaining).toBe(1);
  });

  it("never returns past dates or beyond maxDaysAhead", () => {
    const days = computeAvailability({ ...base, from: "2026-11-20", to: "2027-03-01", maxDaysAhead: 3 });
    expect(days[0]!.date).toBe("2026-12-01");
    expect(days.at(-1)!.date).toBe("2026-12-04");
  });
});

describe("surpriseMe", () => {
  const slots: Slot[] = [
    { id: "c1", position: [0, 1, 0], normal: [0, 1, 0], ring: "CENTER", accepts: ["FOCAL"] },
    { id: "i1", position: [1, 1, 0], normal: [1, 1, 0], ring: "INNER", accepts: ["FOCAL", "MEDIUM"] },
    { id: "o1", position: [1, 0, 0], normal: [1, 0, 0], ring: "OUTER", accepts: ["FILLER", "GREENERY"] },
    { id: "o2", position: [-1, 0, 0], normal: [-1, 0, 0], ring: "OUTER", accepts: ["FILLER", "GREENERY"] },
  ];
  const template = { id: "t", slots, minStems: 3, maxStems: 4, basePriceCents: 1000 };
  const flowers = [
    { id: "rose", sizeClass: "FOCAL" as const, priceCents: 600, inStock: true },
    { id: "tulip", sizeClass: "MEDIUM" as const, priceCents: 400, inStock: true },
    { id: "gyp", sizeClass: "FILLER" as const, priceCents: 200, inStock: true },
    { id: "out", sizeClass: "GREENERY" as const, priceCents: 200, inStock: false },
  ];

  it("produces a valid arrangement from in-stock flowers", () => {
    const placements = surpriseMe(template, flowers, null, mulberry32(42));
    expect(placements).toHaveLength(4);
    expect(placements.some((p) => p.flowerVariantId === "out")).toBe(false);
    const issues = validateDesign(
      { version: 1, templateId: "t", wrapId: "w", ribbonId: "r", placements },
      {
        template,
        flowers: new Map(flowers.map((f) => [f.id, { sizeClass: f.sizeClass, active: true, stock: f.inStock ? 10 : 0 }])),
        wrap: { active: true },
        ribbon: { active: true },
      },
    );
    expect(issues).toEqual([]);
  });

  it("lists only free slots that accept the size class", () => {
    const free = validSlotsFor(template, [{ slotId: "c1", flowerVariantId: "rose", twist: 0 }], "FOCAL");
    expect(free.map((s) => s.id)).toEqual(["i1"]);
  });
});
