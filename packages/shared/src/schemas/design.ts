import { z } from "zod";

export const PlacementSchema = z.object({
  slotId: z.string().min(1),
  flowerVariantId: z.string().min(1),
  twist: z.number().min(0).max(360), // small random rotation for a natural look
});
export type Placement = z.infer<typeof PlacementSchema>;

export const DesignSchema = z.object({
  version: z.literal(1),
  templateId: z.string().min(1),
  wrapId: z.string().min(1),
  ribbonId: z.string().min(1),
  placements: z.array(PlacementSchema).max(60),
  cardMessage: z.string().max(250).optional(),
});
export type Design = z.infer<typeof DesignSchema>;
