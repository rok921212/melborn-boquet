import { z } from "zod";
import { EmailSchema, PhoneSchema } from "./checkout";
import { PostcodeSchema } from "./cart";
import { inMelbourneBounds } from "../geo";

export const PasswordSchema = z
  .string()
  .min(10, "Use at least 10 characters")
  .max(200, "That password is too long");

export const RegisterSchema = z.object({
  email: EmailSchema,
  password: PasswordSchema,
  name: z.string().trim().max(100).optional(),
});

export const LoginSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1).max(200),
});

export const TokenSchema = z.object({ token: z.string().min(20).max(200) });

export const ForgotPasswordSchema = z.object({ email: EmailSchema });

export const ResetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: PasswordSchema,
});

export const AddressBaseSchema = z.object({
  label: z.string().trim().max(60).optional(),
  name: z.string().trim().min(1, "Required").max(100),
  line1: z.string().trim().min(1, "Required").max(150),
  line2: z.string().trim().max(150).optional(),
  suburb: z.string().trim().min(1, "Required").max(80),
  postcode: PostcodeSchema,
  phone: PhoneSchema.optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  placeId: z.string().trim().max(300).optional(),
});

export const AddressSchema = AddressBaseSchema.refine(
  (a) => (a.lat === undefined) === (a.lng === undefined) && (a.lat === undefined || inMelbourneBounds({ lat: a.lat, lng: a.lng! })),
  { message: "Pin must be inside Melbourne", path: ["lat"] },
);
export type AddressInput = z.infer<typeof AddressSchema>;

export const ProfileSchema = z.object({
  name: z.string().trim().max(100).optional(),
  phone: PhoneSchema.optional(),
});
