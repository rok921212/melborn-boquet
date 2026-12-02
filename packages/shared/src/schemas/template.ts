import { z } from "zod";

export const SizeClassSchema = z.enum(["FOCAL", "MEDIUM", "SMALL", "FILLER", "GREENERY"]);
export type SizeClass = z.infer<typeof SizeClassSchema>;

const Vec3 = z.tuple([z.number(), z.number(), z.number()]);

export const SlotSchema = z.object({
  id: z.string().min(1),
  position: Vec3,
  normal: Vec3,
  ring: z.enum(["CENTER", "INNER", "OUTER"]),
  accepts: z.array(SizeClassSchema).min(1),
});
export type Slot = z.infer<typeof SlotSchema>;

export const SlotListSchema = z.array(SlotSchema).superRefine((slots, ctx) => {
  const seen = new Set<string>();
  for (const s of slots) {
    if (seen.has(s.id)) ctx.addIssue({ code: "custom", message: `Duplicate slot id ${s.id}` });
    seen.add(s.id);
  }
});
