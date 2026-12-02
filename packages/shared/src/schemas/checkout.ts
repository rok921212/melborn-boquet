import { z } from "zod";
import { CartItemSchema, PostcodeSchema } from "./cart";
import { YMD_RE } from "../dates";
import { inMelbourneBounds } from "../geo";

/** Australian phone numbers: landline or mobile, with or without +61. */
export const PhoneSchema = z
  .string()
  .trim()
  .transform((s) => s.replace(/[\s()-]/g, ""))
  .pipe(z.string().regex(/^(\+61|0)[2-478]\d{8}$/, "Enter an Australian phone number"));

export const EmailSchema = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email").max(200));

export const YmdSchema = z.string().regex(YMD_RE, "Use YYYY-MM-DD");

export const BuyerSchema = z.object({
  name: z.string().trim().min(1, "Required").max(100),
  email: EmailSchema,
  phone: PhoneSchema,
});

export const RecipientSchema = z.object({
  name: z.string().trim().min(1, "Required").max(100),
  phone: PhoneSchema,
  line1: z.string().trim().min(1, "Required").max(150),
  line2: z.string().trim().max(150).optional(),
  suburb: z.string().trim().min(1, "Required").max(80),
  postcode: PostcodeSchema,
});

export const CheckoutRequestSchema = z.object({
  items: z.array(CartItemSchema).min(1).max(30),
  buyer: BuyerSchema,
  recipient: RecipientSchema,
  deliveryDate: YmdSchema,
  deliverySlotId: z.string().min(1),
  deliveryNotes: z.string().trim().max(500).optional(),
  cardMessage: z.string().trim().max(250).optional(),
  couponCode: z.string().trim().max(40).optional(),
  // Phase 9: optional drop-off pin. The typed address alone is always enough.
  deliveryLat: z.number().optional(),
  deliveryLng: z.number().optional(),
  geocodePlaceId: z.string().trim().min(1).max(300).optional(),
}).superRefine((v, ctx) => {
  const hasLat = v.deliveryLat !== undefined;
  if (hasLat !== (v.deliveryLng !== undefined)) {
    ctx.addIssue({ code: "custom", path: ["deliveryLat"], message: "Send both deliveryLat and deliveryLng" });
  } else if (hasLat && !inMelbourneBounds({ lat: v.deliveryLat!, lng: v.deliveryLng! })) {
    ctx.addIssue({ code: "custom", path: ["deliveryLat"], message: "That pin is outside the Melbourne delivery area" });
  }
});
export type CheckoutRequest = z.infer<typeof CheckoutRequestSchema>;

export const AvailabilityQuerySchema = z.object({
  postcode: PostcodeSchema,
  from: YmdSchema.optional(),
  to: YmdSchema.optional(),
});
