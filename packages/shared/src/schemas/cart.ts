import { z } from "zod";

export const CartItemSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("PRODUCT"),
    productSizeId: z.string().min(1),
    quantity: z.number().int().min(1).max(20),
  }),
  z.object({
    type: z.literal("CUSTOM_DESIGN"),
    designId: z.string().min(1),
    quantity: z.number().int().min(1).max(5),
  }),
  z.object({
    type: z.literal("ADDON"),
    addonId: z.string().min(1),
    quantity: z.number().int().min(1).max(20),
  }),
]);
export type CartItem = z.infer<typeof CartItemSchema>;

/** Victorian postcodes start with 3 (8xxx PO boxes are not deliverable). */
export const PostcodeSchema = z.string().trim().regex(/^3\d{3}$/, "Enter a 4-digit Victorian postcode");

export const CartQuoteRequestSchema = z.object({
  items: z.array(CartItemSchema).min(1).max(30),
  postcode: PostcodeSchema.optional(),
  couponCode: z.string().trim().max(40).optional(),
  deliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  /** Phase 9: drop-off pin; the fee then comes from the pin's zone. */
  deliveryLat: z.number().optional(),
  deliveryLng: z.number().optional(),
});
export type CartQuoteRequest = z.infer<typeof CartQuoteRequestSchema>;
