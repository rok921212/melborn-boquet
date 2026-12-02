import type { Design } from "./design";
import type { AvailableDay } from "../availability";

/** Response shapes for orders, quotes, accounts and admin. */

export type OrderStatus =
  | "PENDING_PAYMENT"
  | "PAID"
  | "IN_PREPARATION"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED"
  | "REFUNDED";

export const ORDER_STATUSES: OrderStatus[] = [
  "PENDING_PAYMENT",
  "PAID",
  "IN_PREPARATION",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
  "REFUNDED",
];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING_PAYMENT: "Awaiting payment",
  PAID: "Paid",
  IN_PREPARATION: "Being prepared",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
  REFUNDED: "Refunded",
};

export interface QuoteLineDto {
  type: "PRODUCT" | "CUSTOM_DESIGN" | "ADDON";
  refId: string;
  name: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
  available: boolean;
}

export interface QuoteDto {
  lines: QuoteLineDto[];
  subtotalCents: number;
  deliveryFeeCents: number;
  discountCents: number;
  totalCents: number;
  gstCents: number;
  delivery: { postcode: string; delivers: boolean; zoneName?: string } | null;
  coupon: { code: string; valid: boolean; message?: string } | null;
  issues: string[];
}

export interface CheckoutResponseDto {
  orderId: string;
  orderNumber: number;
  accessToken: string;
  totalCents: number;
  /** null when Stripe is not configured (dev payment mode) */
  clientSecret: string | null;
  devPayment: boolean;
}

export interface OrderItemDto {
  id: string;
  type: "PRODUCT" | "CUSTOM_DESIGN" | "ADDON";
  name: string;
  unitPriceCents: number;
  quantity: number;
  designId?: string | null;
  thumbnailUrl?: string | null;
  design?: Design | null;
  slotList?: { slotId: string; flower: string }[];
}

export interface OrderEventDto {
  id: string;
  type: string;
  data: unknown;
  createdAt: string;
}

export interface OrderDto {
  id: string;
  orderNumber: number;
  accessToken: string;
  status: OrderStatus;
  createdAt: string;
  paidAt: string | null;
  buyerName: string;
  buyerEmail: string;
  buyerPhone: string;
  recipientName: string;
  recipientPhone: string;
  addressLine1: string;
  addressLine2: string | null;
  suburb: string;
  postcode: string;
  deliveryNotes: string | null;
  deliveryDate: string;
  deliverySlot: { id: string; label: string };
  cardMessage: string | null;
  subtotalCents: number;
  deliveryFeeCents: number;
  discountCents: number;
  totalCents: number;
  gstCents: number;
  refundedCents: number;
  couponCode: string | null;
  needsAttention: boolean;
  /** Phase 9 drop-off pin (null when the customer didn't place one). Admin + tracking page only. */
  deliveryLat: number | null;
  deliveryLng: number | null;
  pinAdjusted: boolean;
  pinDriftMetres: number | null;
  zoneId: string | null;
  items: OrderItemDto[];
  events?: OrderEventDto[];
}

export interface UserDto {
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  role: "CUSTOMER" | "ADMIN";
  emailVerified: boolean;
}

export interface AddressDto {
  id: string;
  label: string | null;
  name: string;
  line1: string;
  line2: string | null;
  suburb: string;
  postcode: string;
  phone: string | null;
  lat: number | null;
  lng: number | null;
  placeId: string | null;
}

export interface DesignDto {
  id: string;
  shareToken: string;
  data: Design;
  priceCents: number;
  thumbnailUrl: string | null;
  name: string | null;
  createdAt: string;
}

export interface AvailabilityDto {
  postcode: string;
  delivers: boolean;
  feeCents?: number;
  days: AvailableDay[];
}

export interface AdminStatsDto {
  today: string;
  ordersToday: number;
  revenue: { todayCents: number; last7Cents: number; last30Cents: number };
  revenueByDay: { date: string; totalCents: number }[];
  slotLoad: { date: string; slotId: string; label: string; count: number; capacity: number }[];
  lowStock: { id: string; name: string; stock: number; lowStockAt: number }[];
  needsAttention: number;
}
