# 🌸 Custom Flower Bouquet Shop — Project Plan

> A Melbourne-based online florist where customers can buy ready-made bouquets **or design their own in a 3D builder** (drag-and-drop with slot snapping), then pay with card, Apple Pay, Google Pay or Afterpay.

**Working name:** `bloom` (replace with the real brand)
**Market:** Melbourne, Australia (AUD, GST-inclusive pricing)
**Team:** 1 developer (solo)
**Stack:** Next.js 16 (frontend) · Express (API) · PostgreSQL + Prisma · Stripe · React Three Fiber

---

## Table of Contents

1. [Goals & Scope](#1-goals--scope)
2. [Features](#2-features)
3. [Tech Stack](#3-tech-stack)
4. [Repository Structure](#4-repository-structure)
5. [System Architecture](#5-system-architecture)
6. [The 3D Bouquet Builder](#6-the-3d-bouquet-builder)
7. [Database Schema](#7-database-schema)
8. [API Design](#8-api-design)
9. [Payments (Stripe)](#9-payments-stripe)
10. [Pricing, GST & Money Rules](#10-pricing-gst--money-rules)
11. [Delivery Rules (Melbourne)](#11-delivery-rules-melbourne)
12. [Auth: Guest Checkout + Accounts](#12-auth-guest-checkout--accounts)
13. [Admin Dashboard](#13-admin-dashboard)
14. [Emails & Notifications](#14-emails--notifications)
15. [Security Checklist](#15-security-checklist)
16. [Environment Variables](#16-environment-variables)
17. [Testing Strategy](#17-testing-strategy)
18. [Deployment](#18-deployment)
19. [Build Phases & Timeline](#19-build-phases--timeline)
20. [Business & Legal Checklist (Australia)](#20-business--legal-checklist-australia)
21. [Future Ideas](#21-future-ideas)

---

## 1. Goals & Scope

### Goals
- Customers can **design a unique bouquet in 3D** in under 3 minutes on a phone.
- Checkout is fast: **guest checkout** with Apple Pay / Google Pay in a few taps.
- The shop owner can manage **orders, stock, prices and delivery days** without a developer.
- The server is the single source of truth for **price, stock and payment status**.

### In scope (v1)
- Storefront with ready-made bouquets
- 3D custom bouquet builder (slot-based snapping)
- Cart, checkout, Stripe payments
- Melbourne delivery zones, time slots, same-day cut-off
- Guest checkout + optional customer accounts
- Admin dashboard
- Transactional emails

### Out of scope (v1)
- Native mobile app
- Multiple shops / marketplace
- Subscriptions ("flowers every week") → see [Future Ideas](#21-future-ideas)
- Delivery outside Melbourne metro

---

## 2. Features

### 2.1 Customer — Storefront
- Home page: hero, best sellers, occasions (Birthday, Anniversary, Sympathy, Valentine's, Mother's Day), "Design your own" call-to-action
- Shop page with filters: occasion, colour, price range, flower type
- Product page: photos, description, sizes (Standard / Deluxe / Grand), add-ons (vase, chocolates, card)
- Cart drawer with live totals (subtotal, delivery, GST included)
- Delivery postcode checker ("Do you deliver to 3121?")

### 2.2 Customer — 3D Builder
- Pick a **bouquet shape** (round, cascade, posy) → each shape has fixed slots
- Drag flowers from a side palette onto the bouquet → they **snap to the nearest free slot**
- Tap-to-place alternative (tap flower, tap slot) for mobile and accessibility
- Rotate / zoom the 3D view (orbit controls)
- Change wrapping paper and ribbon colour
- Remove / swap a flower, **undo / redo**
- Live price + stem count, min / max stem rules
- Out-of-stock flowers greyed out
- "Surprise me" → random valid arrangement
- Save design (account) or share link
- Gift card message
- 2D fallback builder when WebGL is unavailable or the device is too slow

### 2.3 Customer — Checkout & Account
- Guest checkout (email + phone only)
- Recipient details (often different from the buyer)
- Delivery date, time slot, delivery instructions
- Stripe Payment Element: Card, Apple Pay, Google Pay, Afterpay (PayTo later)
- Order confirmation page + email
- Order tracking page via secure link (works for guests)
- **Optional account:** order history, saved designs, saved addresses, reorder in one click
- Guests can create an account after checkout; past orders with the same verified email get linked

### 2.4 Admin (shop owner)
- Dashboard: today's orders, revenue, orders per delivery slot
- Orders: list, filter, change status, print order sheet (with builder thumbnail + slot list), refund
- Catalogue: products, flower types & colours, wraps, ribbons, bouquet templates
- Stock per flower stem, low-stock alerts
- Delivery: zones/postcodes and fees, time slots, slot capacity, blackout dates, cut-off time
- Coupons
- Customers list
- Settings: business details (ABN), opening hours

---

## 3. Tech Stack

| Layer | Choice | Why |
|---|---|---|
| Language | **TypeScript** everywhere | Shared types between web and API |
| Monorepo | **pnpm workspaces + Turborepo** | One repo, shared packages, fast builds |
| Frontend | **Next.js 16 (App Router)** | SSR/SEO for shop pages, fast routing |
| Styling | **Tailwind CSS + shadcn/ui** | Fast, consistent UI |
| Client state | **Zustand** | Builder + cart state, simple API |
| Server state | **TanStack Query** | Caching, retries for API calls |
| Forms | **React Hook Form + Zod** | Same Zod schemas as the API |
| 3D | **three.js + React Three Fiber + drei** | Standard 3D in React |
| Drag & drop | **dnd-kit** | Palette dragging, touch support |
| API | **Express 5 + TypeScript** | Separate backend, reusable for a future app |
| Validation | **Zod** | Validate every request body |
| Database | **PostgreSQL** | Relational data: orders, stock, payments |
| ORM | **Prisma** | Typed queries, migrations |
| Payments | **Stripe** (Payment Element + webhooks) | Cards, wallets, Afterpay in one integration |
| Auth | Own session auth (argon2 + httpOnly cookie) | Simple, full control, works with Express |
| Files | **Cloudinary** or **S3 / Cloudflare R2** | Product photos, 3D models, thumbnails |
| Email | **Resend** or **Postmark** + React Email | Transactional email templates |
| Dates | **date-fns + @date-fns/tz** | Melbourne time zone handling |
| Logging | **pino** | Fast structured logs |
| Errors | **Sentry** | Frontend + backend error tracking |
| Testing | **Vitest, Supertest, Playwright** | Unit, API, end-to-end |

> Keep Next.js patched — it now has scheduled security releases. Run `pnpm up next` regularly.

---

## 4. Repository Structure

```
bloom/
├── apps/
│   ├── web/                      # Next.js storefront + builder + admin
│   │   ├── app/
│   │   │   ├── (shop)/           # home, shop, product pages
│   │   │   ├── builder/          # 3D builder page
│   │   │   ├── cart/
│   │   │   ├── checkout/
│   │   │   ├── order/[token]/    # guest-safe order tracking
│   │   │   ├── account/          # orders, designs, addresses
│   │   │   ├── admin/            # admin dashboard (role-protected)
│   │   │   └── api/              # (empty — all APIs live in apps/api)
│   │   ├── components/
│   │   │   ├── ui/               # shadcn components
│   │   │   ├── builder/          # 3D canvas, palette, slot markers
│   │   │   └── checkout/
│   │   ├── stores/               # Zustand: cartStore, builderStore
│   │   ├── lib/                  # api client, formatters
│   │   └── public/models/        # (dev only) local .glb files
│   │
│   └── api/                      # Express API
│       ├── src/
│       │   ├── index.ts          # app bootstrap
│       │   ├── routes/           # auth, catalogue, designs, cart, checkout, orders, admin, webhooks
│       │   ├── services/         # pricing, stock, delivery, stripe, email
│       │   ├── middleware/       # auth, requireAdmin, validate, rateLimit, errorHandler
│       │   ├── jobs/             # cleanup expired reservations, reminders
│       │   └── lib/              # prisma client, logger, env
│       └── prisma/
│           ├── schema.prisma
│           ├── migrations/
│           └── seed.ts           # flowers, templates, zones, admin user
│
├── packages/
│   ├── shared/                   # Zod schemas, types, constants
│   │   ├── schemas/              # design.ts, checkout.ts, order.ts
│   │   └── pricing.ts            # pure price calculation (used by web for preview, api for truth)
│   └── config/                   # shared tsconfig, eslint, prettier
│
├── assets-pipeline/              # scripts to compress .glb models (gltf-transform)
├── turbo.json
├── pnpm-workspace.yaml
└── PROJECT_PLAN.md
```

---

## 5. System Architecture

```mermaid
flowchart LR
    U[Customer browser] -->|HTTPS| W[Next.js web<br/>www.bloom.com.au]
    U -->|API calls + cookie| A[Express API<br/>api.bloom.com.au]
    W -->|server-side fetch| A
    A --> DB[(PostgreSQL)]
    A --> S3[(File storage<br/>models, photos, thumbnails)]
    A -->|create PaymentIntent| ST[Stripe]
    U -->|Payment Element| ST
    ST -->|webhook events| A
    A --> EM[Email service]
    ADM[Shop owner] --> W
```

**Key rule:** put web and API on the **same parent domain** (`www.` and `api.` under one domain) so auth cookies work with `SameSite=Lax` and you avoid cross-site cookie problems.

### Request flow for a custom bouquet order
1. Customer builds a design → `builderStore` holds the design JSON.
2. "Add to cart" → `POST /designs` (server validates + prices it, saves thumbnail) → returns `designId`.
3. Checkout → `POST /checkout` with cart + delivery details.
   - API re-validates everything, recalculates price, checks stock + delivery slot capacity.
   - API creates `Order` (status `PENDING_PAYMENT`) and a Stripe PaymentIntent.
   - Returns `clientSecret`.
4. Browser confirms payment with Stripe Payment Element.
5. Stripe sends `payment_intent.succeeded` webhook → API marks order `PAID`, decrements stock, sends emails.
6. Customer lands on `/order/[token]` and sees the status.

---

## 6. The 3D Bouquet Builder

This is the hardest and most valuable part. Build it **after** the normal shop + checkout works.

### 6.1 Concept: slot-based snapping
Each **bouquet template** (shape) has a fixed set of **slots**: invisible anchor points arranged on a dome/cone. Flowers can only go into slots. This guarantees every design looks like a real, buildable bouquet and is easy for the florist to recreate.

```
          · · ·            ← outer ring  (small flowers / filler / greenery)
       ·  ◯  ◯  ·          ← inner ring  (medium flowers)
      ·  ◯  ●  ◯  ·        ← centre      (large focal flower)
       ·  ◯  ◯  ·
          · · ·
```

### 6.2 Data model for templates and flowers

```ts
// packages/shared/schemas/template.ts
type SizeClass = "FOCAL" | "MEDIUM" | "SMALL" | "FILLER" | "GREENERY";

interface Slot {
  id: string;                 // "c1", "i3", "o12"
  position: [number, number, number];
  normal: [number, number, number];   // direction the flower faces
  ring: "CENTER" | "INNER" | "OUTER";
  accepts: SizeClass[];       // e.g. outer ring: ["SMALL","FILLER","GREENERY"]
}

interface BouquetTemplate {
  id: string;
  name: string;               // "Classic Round"
  baseModelUrl: string;       // wrap/stem base .glb
  slots: Slot[];
  minStems: number;           // e.g. 7
  maxStems: number;           // = slots.length
  basePriceCents: number;     // labour + base materials
}

interface FlowerVariant {
  id: string;                 // "rose-red"
  flowerTypeId: string;       // "rose"
  colourName: string;         // "Red"
  sizeClass: SizeClass;
  priceCents: number;         // per stem
  modelUrl: string;           // compressed .glb
  stock: number;
  active: boolean;
}
```

### 6.3 Design JSON (what gets saved and ordered)

```ts
// packages/shared/schemas/design.ts
import { z } from "zod";

export const DesignSchema = z.object({
  version: z.literal(1),
  templateId: z.string(),
  wrapId: z.string(),
  ribbonId: z.string(),
  placements: z.array(z.object({
    slotId: z.string(),
    flowerVariantId: z.string(),
    twist: z.number().min(0).max(360),   // small random rotation for a natural look
  })).max(60),
  cardMessage: z.string().max(250).optional(),
});
export type Design = z.infer<typeof DesignSchema>;
```

The server validates that:
- every `slotId` exists in the template and is used only once
- each flower's `sizeClass` is allowed in that slot
- stem count is between `minStems` and `maxStems`
- all flowers, wraps and ribbons are active and in stock

### 6.4 Builder state (Zustand)

```ts
interface BuilderState {
  design: Design;
  selectedFlowerId: string | null;   // for tap-to-place
  hoveredSlotId: string | null;
  past: Design[]; future: Design[];  // undo / redo
  place(slotId: string, flowerVariantId: string): void;
  remove(slotId: string): void;
  setWrap(id: string): void;
  setRibbon(id: string): void;
  undo(): void; redo(): void;
  surpriseMe(): void;
}
```

### 6.5 Drag-and-drop flow
dnd-kit handles the DOM palette; the 3D canvas is not a normal DOM drop zone, so:

1. `onDragStart` (dnd-kit) → remember the dragged `flowerVariantId`, show a ghost image.
2. `onDragMove` → convert pointer position to normalized device coordinates → **raycast** from the camera.
3. Find the **nearest free slot that accepts this size class** (raycast against small invisible slot spheres, or compute distance from the hit point on the dome mesh).
4. Highlight that slot (glowing ring) → `hoveredSlotId`.
5. `onDragEnd` → if a valid slot is highlighted, `place(slotId, flowerId)`; otherwise cancel.
6. Flower is oriented along the slot `normal`, plus its `twist`.

**Tap-to-place (mobile/accessibility):** tap a flower in the palette → all valid free slots light up → tap one.
Also support keyboard: arrow keys move between slots, Enter places.

### 6.6 Rendering & performance
- Load the `<Canvas>` with `next/dynamic` and `ssr: false`.
- `frameloop="demand"` → only render when something changes (saves battery).
- Use **instancing** (drei `<Instances>` / `<Merged>`) when the same flower appears many times.
- Compress models with **gltf-transform** (Draco or meshopt geometry, KTX2/WebP textures). Target **< 300 KB per flower**, **< 3 MB total** first load.
- Low-poly models (≈ 2–5k triangles per flower). Bake lighting into textures where possible.
- Preload only the flowers shown in the palette; lazy-load others.
- Soft environment light + one directional light + contact shadows (drei).
- Cap device pixel ratio: `dpr={[1, 2]}`.
- Detect weak devices / no WebGL → show the **2D builder** (same `Design` JSON, slots drawn as circles on an SVG).

### 6.7 Thumbnail for the order
- On "Add to cart", render one frame from a fixed camera angle → `canvas.toBlob()` (enable `preserveDrawingBuffer` or capture right after a manual render).
- Upload to `POST /designs/:id/thumbnail` → stored in file storage.
- The admin order sheet shows the thumbnail **plus a list of slots → flowers** so the florist can build it exactly.

### 6.8 Getting 3D models
- Options: model in **Blender** yourself, buy low-poly flower packs, or hire a 3D artist on Fiverr/Upwork for a consistent set.
- One model per flower type; colours via material swaps (not separate models) to save size.
- Keep a consistent scale and origin (stem base at 0,0,0, flower facing +Y).

---

## 7. Database Schema

All money is stored as **integer cents (AUD)**. All timestamps stored in **UTC**.

```prisma
// apps/api/prisma/schema.prisma
generator client { provider = "prisma-client-js" }
datasource db { provider = "postgresql"; url = env("DATABASE_URL") }

enum Role        { CUSTOMER ADMIN }
enum SizeClass   { FOCAL MEDIUM SMALL FILLER GREENERY }
enum OrderStatus { PENDING_PAYMENT PAID IN_PREPARATION OUT_FOR_DELIVERY DELIVERED CANCELLED REFUNDED }
enum ItemType    { PRODUCT CUSTOM_DESIGN ADDON }

model User {
  id            String    @id @default(cuid())
  email         String    @unique
  emailVerified DateTime?
  passwordHash  String?
  name          String?
  phone         String?
  role          Role      @default(CUSTOMER)
  sessions      Session[]
  addresses     Address[]
  orders        Order[]
  designs       Design[]
  createdAt     DateTime  @default(now())
}

model Session {
  id        String   @id            // random 32-byte token (hashed)
  userId    String
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  expiresAt DateTime
  createdAt DateTime @default(now())
}

model Address {
  id        String  @id @default(cuid())
  userId    String
  user      User    @relation(fields: [userId], references: [id], onDelete: Cascade)
  label     String?           // "Mum's place"
  name      String
  line1     String
  line2     String?
  suburb    String
  postcode  String
  state     String  @default("VIC")
  phone     String?
}

// ---------- Catalogue ----------
model Product {             // ready-made bouquets
  id          String   @id @default(cuid())
  slug        String   @unique
  name        String
  description String
  images      String[]
  occasions   String[]
  active      Boolean  @default(true)
  sizes       ProductSize[]
}

model ProductSize {
  id         String  @id @default(cuid())
  productId  String
  product    Product @relation(fields: [productId], references: [id], onDelete: Cascade)
  name       String           // Standard / Deluxe / Grand
  priceCents Int
  stock      Int?             // null = made to order
}

model FlowerType {
  id       String          @id @default(cuid())
  name     String          // Rose
  modelUrl String
  variants FlowerVariant[]
}

model FlowerVariant {
  id           String     @id @default(cuid())
  flowerTypeId String
  flowerType   FlowerType @relation(fields: [flowerTypeId], references: [id])
  colourName   String
  colourHex    String
  sizeClass    SizeClass
  priceCents   Int
  stock        Int        @default(0)
  lowStockAt   Int        @default(10)
  active       Boolean    @default(true)
}

model BouquetTemplate {
  id            String  @id @default(cuid())
  name          String
  baseModelUrl  String
  slots         Json    // Slot[]
  minStems      Int
  maxStems      Int
  basePriceCents Int
  active        Boolean @default(true)
}

model WrapOption   { id String @id @default(cuid()); name String; colourHex String; textureUrl String?; priceCents Int @default(0); active Boolean @default(true) }
model RibbonOption { id String @id @default(cuid()); name String; colourHex String; priceCents Int @default(0); active Boolean @default(true) }
model Addon        { id String @id @default(cuid()); name String; image String?; priceCents Int; stock Int?; active Boolean @default(true) }

model Design {
  id           String   @id @default(cuid())
  userId       String?
  user         User?    @relation(fields: [userId], references: [id])
  data         Json     // Design JSON (validated with DesignSchema)
  priceCents   Int      // server-calculated at save time (re-checked at checkout)
  thumbnailUrl String?
  shareToken   String   @unique @default(cuid())
  createdAt    DateTime @default(now())
}

// ---------- Delivery ----------
model DeliveryZone {
  id        String   @id @default(cuid())
  name      String            // "Inner East"
  postcodes String[]          // ["3121","3122",...]
  feeCents  Int
  active    Boolean  @default(true)
}

model DeliverySlot {
  id        String @id @default(cuid())
  label     String            // "9am – 12pm"
  startTime String            // "09:00" Melbourne local
  endTime   String            // "12:00"
  capacity  Int               // max orders per slot per day
  weekdays  Int[]             // 1=Mon … 7=Sun
  active    Boolean @default(true)
}

model BlackoutDate { id String @id @default(cuid()); date DateTime @db.Date; reason String? }

// ---------- Orders ----------
model Order {
  id                String      @id @default(cuid())
  orderNumber       Int         @unique @default(autoincrement())
  accessToken       String      @unique @default(cuid())   // guest tracking link
  userId            String?
  user              User?       @relation(fields: [userId], references: [id])
  status            OrderStatus @default(PENDING_PAYMENT)

  buyerName         String
  buyerEmail        String
  buyerPhone        String

  recipientName     String
  recipientPhone    String
  addressLine1      String
  addressLine2      String?
  suburb            String
  postcode          String
  deliveryNotes     String?
  deliveryDate      DateTime    @db.Date
  deliverySlotId    String
  cardMessage       String?

  subtotalCents     Int
  deliveryFeeCents  Int
  discountCents     Int         @default(0)
  totalCents        Int
  gstCents          Int         // = round(totalCents / 11)
  couponCode        String?

  stripePaymentIntentId String? @unique
  items             OrderItem[]
  events            OrderEvent[]
  createdAt         DateTime    @default(now())
  paidAt            DateTime?
}

model OrderItem {
  id            String   @id @default(cuid())
  orderId       String
  order         Order    @relation(fields: [orderId], references: [id], onDelete: Cascade)
  type          ItemType
  productSizeId String?
  designId      String?
  addonId       String?
  nameSnapshot  String   // copy of name at purchase time
  dataSnapshot  Json?    // copy of design JSON at purchase time
  unitPriceCents Int
  quantity      Int
}

model OrderEvent {          // audit trail / status history
  id        String   @id @default(cuid())
  orderId   String
  order     Order    @relation(fields: [orderId], references: [id], onDelete: Cascade)
  type      String   // "STATUS_CHANGED", "REFUNDED", "NOTE"
  data      Json?
  actorId   String?
  createdAt DateTime @default(now())
}

model Coupon {
  id           String    @id @default(cuid())
  code         String    @unique
  percentOff   Int?
  amountOffCents Int?
  minSubtotalCents Int?
  expiresAt    DateTime?
  maxUses      Int?
  uses         Int       @default(0)
  active       Boolean   @default(true)
}

model StripeEvent {         // webhook idempotency
  id          String   @id  // Stripe event id (evt_...)
  type        String
  processedAt DateTime @default(now())
}
```

---

## 8. API Design

Base URL: `https://api.bloom.com.au/v1` · JSON · errors use `{ error: { code, message, details? } }`

### Public / catalogue
| Method | Path | Description |
|---|---|---|
| GET | `/products` | List (filters: occasion, colour, price) |
| GET | `/products/:slug` | Product detail |
| GET | `/builder/catalogue` | Templates, flower variants (with stock flags), wraps, ribbons |
| GET | `/delivery/check?postcode=3121` | Zone + fee or "not delivered" |
| GET | `/delivery/availability?postcode=&from=&to=` | Available dates + slots |

### Designs
| Method | Path | Description |
|---|---|---|
| POST | `/designs` | Validate + price a design, save it |
| POST | `/designs/:id/thumbnail` | Upload thumbnail image |
| GET | `/designs/share/:token` | Load a shared design |

### Cart & checkout
| Method | Path | Description |
|---|---|---|
| POST | `/cart/quote` | Send cart, get server price breakdown (subtotal, delivery, discount, GST, total) |
| POST | `/checkout` | Create order + PaymentIntent → `{ orderId, accessToken, clientSecret }` |
| GET | `/orders/track/:accessToken` | Guest-safe order status |

### Auth & account
| Method | Path | Description |
|---|---|---|
| POST | `/auth/register` | Create account (sends verification email) |
| POST | `/auth/login` / `/auth/logout` | Session cookie |
| POST | `/auth/verify-email` | Verify + link past guest orders with same email |
| POST | `/auth/forgot-password` / `/auth/reset-password` | Password reset |
| GET | `/me` | Current user |
| GET | `/me/orders` · `/me/designs` · `/me/addresses` | Account data |
| POST | `/me/orders/:id/reorder` | Rebuild cart from a past order |

### Webhooks
| Method | Path | Description |
|---|---|---|
| POST | `/webhooks/stripe` | Stripe events (raw body, signature verified) |

### Admin (`requireAdmin`)
| Method | Path | Description |
|---|---|---|
| GET | `/admin/stats` | Today's orders, revenue, slot load |
| GET/PATCH | `/admin/orders`, `/admin/orders/:id` | List / update status / add note |
| POST | `/admin/orders/:id/refund` | Full or partial Stripe refund |
| CRUD | `/admin/products`, `/admin/flowers`, `/admin/templates`, `/admin/wraps`, `/admin/ribbons`, `/admin/addons` | Catalogue |
| PATCH | `/admin/stock` | Bulk stock update |
| CRUD | `/admin/zones`, `/admin/slots`, `/admin/blackouts` | Delivery rules |
| CRUD | `/admin/coupons` | Coupons |
| POST | `/admin/uploads` | Signed upload URL for photos/models |

---

## 9. Payments (Stripe)

### 9.1 Methods (Australia)
Enable in the Stripe Dashboard and use **automatic payment methods**:
- **Cards** — Visa, Mastercard, Amex
- **Apple Pay / Google Pay** — register and verify the domain in Stripe
- **Afterpay** — check Stripe's current min/max order amounts; hide if the cart is outside them
- **PayTo** — optional, later (low fees, real-time bank payment)
- PayPal — optional, add only if customers ask

> ⚠️ The Stripe account must be opened by the **Australian business** (ABN + Australian bank account).

### 9.2 Flow

```mermaid
sequenceDiagram
    participant B as Browser
    participant A as Express API
    participant S as Stripe
    B->>A: POST /checkout (cart, delivery, buyer)
    A->>A: validate, re-price, check stock + slot capacity
    A->>A: create Order (PENDING_PAYMENT)
    A->>S: create PaymentIntent (amount, AUD, metadata.orderId)<br/>Idempotency-Key = orderId
    S-->>A: client_secret
    A-->>B: { clientSecret, accessToken }
    B->>S: confirmPayment (Payment Element)
    S-->>B: redirect to /order/[accessToken]
    S->>A: webhook payment_intent.succeeded
    A->>A: verify signature, skip if event already processed
    A->>A: transaction: Order → PAID, decrement stock, log event
    A->>B: (email) confirmation
```

### 9.3 Rules
- **Never trust the browser** for amount or success. Price comes from `services/pricing.ts`; "paid" comes only from the webhook.
- Webhook route uses `express.raw({ type: "application/json" })` and is registered **before** `express.json()`.
- Verify with `stripe.webhooks.constructEvent(rawBody, sig, STRIPE_WEBHOOK_SECRET)`.
- **Idempotency:** store `event.id` in `StripeEvent`; if it already exists, return 200 and do nothing.
- Use a **Stripe idempotency key** when creating PaymentIntents.
- Events to handle:
  - `payment_intent.succeeded` → mark PAID, decrement stock, email buyer + shop
  - `payment_intent.payment_failed` → keep PENDING, log
  - `charge.refunded` → mark REFUNDED (or partial), log
  - `charge.dispute.created` → alert admin
- **Stock race condition:** check stock at checkout; decrement inside the webhook transaction. If stock went negative (two people bought the last stems), flag the order for the admin to substitute or refund.
- Cleanup job: cancel `PENDING_PAYMENT` orders older than 2 hours and release slot capacity.
- Local testing: `stripe listen --forward-to localhost:4000/v1/webhooks/stripe`.

---

## 10. Pricing, GST & Money Rules

- All prices are **GST-inclusive AUD** (what customers see is what they pay).
- `gstCents = Math.round(totalCents / 11)` — show on receipts/tax invoices.
- Price formula (in `packages/shared/pricing.ts`, a pure function):

```
custom design = template.basePrice
              + Σ flowerVariant.price (per placed stem)
              + wrap.price + ribbon.price

order subtotal = Σ items (unit price × qty)
order total    = subtotal + deliveryFee − discount
```

- Web uses the same function for **instant preview**; API runs it again as the **source of truth**.
- Integers only (cents). Format with `Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD" })`.
- Snapshot names, prices and design JSON into `OrderItem` so old orders don't change when prices do.

---

## 11. Delivery Rules (Melbourne)

- Time zone: **`Australia/Melbourne`** for every business rule (it switches between AEST and AEDT). Store UTC, convert for display and rules.
- **Zones** by postcode, each with its own fee. Postcode not found → "We don't deliver there yet."
- **Time slots** (e.g. 9–12, 12–3, 3–6) with **capacity** per slot per day.
- **Same-day cut-off** (e.g. order by 1:00 pm Melbourne time for same-day delivery). Make it an admin setting.
- **Blackout dates** (public holidays, shop closed).
- **Peak days** (Valentine's Day, Mother's Day in May): higher capacity limits or surcharge, set by admin.
- Availability endpoint returns only dates/slots that are: not blacked out, on an allowed weekday, before cut-off (for today), and under capacity.

---

## 12. Auth: Guest Checkout + Accounts

### Guest
- Checkout needs only buyer email + phone.
- Order page `/order/[accessToken]` uses an unguessable token, no login needed.
- After checkout: "Create an account to track orders and save designs" (pre-filled email).

### Accounts
- Email + password (**argon2id** hashing), email verification, password reset.
- Session: random token in an **httpOnly, Secure, SameSite=Lax** cookie, store only the **hash** in `Session`. 30-day expiry, rolling.
- On email verification → link all guest orders with that email to the user.
- Optional later: Google sign-in.
- Unsaved builder design is kept in `localStorage`; on login it can be saved to the account.

### Roles
- `CUSTOMER` and `ADMIN`. Admin routes check role on the **API** (the Next.js admin UI check is only for display).
- Create the first admin via the seed script.

---

## 13. Admin Dashboard

Lives at `/admin` in the Next.js app. Protected by role.

| Page | Contents |
|---|---|
| **Overview** | Today's + tomorrow's orders by slot, revenue (today / 7 days / 30 days), low-stock list |
| **Orders** | Table with filters (date, status, slot, zone), search by order #/email. Detail view: items, builder thumbnail, slot→flower list, recipient, card message, status buttons, refund, notes, **print order sheet** |
| **Delivery run** | List of the day's deliveries grouped by slot and zone, printable |
| **Products** | Ready-made bouquets, sizes, prices, photos |
| **Builder catalogue** | Flower types/colours, prices, stock; templates (edit slots JSON + preview); wraps; ribbons |
| **Stock** | Quick bulk edit table, low-stock threshold |
| **Delivery** | Zones & postcodes, slots & capacity, cut-off time, blackout dates |
| **Coupons** | Create/disable codes |
| **Customers** | List, order count, total spent |
| **Settings** | Business name, ABN, address, email sender, opening hours |

Use **TanStack Table** + shadcn for tables, **Recharts** for the small revenue chart.

---

## 14. Emails & Notifications

Built with **React Email**, sent through Resend/Postmark from the API.

| Trigger | To | Content |
|---|---|---|
| Order paid | Buyer | Confirmation, tax invoice (ABN, GST), tracking link |
| Order paid | Shop | New order alert with thumbnail |
| Out for delivery | Buyer | "Your flowers are on the way" |
| Delivered | Buyer | Delivered + review request |
| Refunded | Buyer | Refund amount |
| Account | User | Verify email, reset password |
| Low stock | Shop | Daily summary |

Later: SMS to the recipient ("Flowers arriving today 12–3pm") via Twilio or an Australian SMS provider.

---

## 15. Security Checklist

- [ ] Validate **every** request body/query with Zod
- [ ] Server-side pricing, stock and payment status only
- [ ] Stripe webhook signature verification + event idempotency
- [ ] `helmet`, strict CORS (only the web domain, `credentials: true`)
- [ ] Rate limiting on auth, checkout, postcode check (`express-rate-limit`)
- [ ] CSRF: SameSite=Lax cookies + check `Origin` header on state-changing requests
- [ ] argon2id password hashing, session tokens hashed in DB
- [ ] Admin routes protected on the API
- [ ] File uploads via signed URLs, type + size limits
- [ ] No card data ever touches your server (Stripe Elements handles it)
- [ ] Secrets in env vars only, never committed
- [ ] Keep Next.js, Express and dependencies patched (`pnpm audit`)
- [ ] Privacy: collect only needed data, publish a privacy policy

---

## 16. Environment Variables

```bash
# apps/api/.env
NODE_ENV=development
PORT=4000
DATABASE_URL=postgresql://user:pass@localhost:5432/bloom
WEB_ORIGIN=http://localhost:3000
SESSION_SECRET=change-me
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
RESEND_API_KEY=re_...
EMAIL_FROM="Bloom <orders@bloom.com.au>"
STORAGE_BUCKET=bloom-assets
STORAGE_ACCESS_KEY=...
STORAGE_SECRET_KEY=...
SENTRY_DSN=...
BUSINESS_TIMEZONE=Australia/Melbourne

# apps/web/.env.local
NEXT_PUBLIC_API_URL=http://localhost:4000/v1
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...
NEXT_PUBLIC_ASSETS_URL=https://assets.bloom.com.au
NEXT_PUBLIC_SENTRY_DSN=...
```

Validate env vars at startup with a Zod schema (`lib/env.ts`) so the app fails fast if one is missing.

---

## 17. Testing Strategy

| Type | Tool | What to test |
|---|---|---|
| Unit | Vitest | `pricing.ts`, design validation, delivery availability, GST calc |
| API | Vitest + Supertest | Checkout, auth, admin permissions, webhook idempotency (replay same event twice) |
| E2E | Playwright | Guest checkout with Stripe test card, builder place/remove/undo, account flow |
| Manual | Real phones | Builder on a mid-range Android + iPhone, Apple Pay / Google Pay |
| Load (light) | k6 | Checkout endpoint before Valentine's Day |

Stripe test cards: `4242 4242 4242 4242` (success), `4000 0000 0000 9995` (declined).

---

## 18. Deployment

| Part | Host | Notes |
|---|---|---|
| Web (Next.js) | **Vercel** | Sydney region for functions |
| API (Express) | **Railway** / **Render** / VPS | Sydney region, health check `/health` |
| Database | **Neon** / **Supabase** Postgres | `ap-southeast-2` (Sydney), daily backups |
| Files | Cloudinary / R2 / S3 | CDN in front for `.glb` files, long cache headers |
| DNS | Cloudflare | `www.` → Vercel, `api.` → API host |

### CI (GitHub Actions)
1. Install → lint → typecheck → unit + API tests
2. `prisma migrate deploy` on the production DB (API deploy step)
3. Playwright E2E against a preview deployment
4. Deploy

Environments: **local → staging (Stripe test mode) → production (Stripe live mode)**.

---

## 19. Build Phases & Timeline

Estimates for **one developer working roughly full-time**. Part-time: about double.
**Strategy:** make the shop able to take real orders first, then add the 3D builder. If the builder takes longer, the business can still launch.

| Phase | Weeks | Deliverables | Done when… |
|---|---|---|---|
| **0. Setup** | 1 | Monorepo, Next.js + Express + Prisma, DB, lint, CI, env validation, seed data | `pnpm dev` runs both apps; seed creates sample products |
| **1. Catalogue & storefront** | 2 | Home, shop, product pages, filters, cart (Zustand), postcode checker | Can browse and add ready-made bouquets to cart |
| **2. Checkout & payments** | 2 | Delivery zones/slots/cut-off, `/cart/quote`, `/checkout`, Stripe Payment Element, webhook, order page, confirmation email | Test-mode order paid with card + Apple Pay and shows PAID |
| **3. Accounts** | 1 | Register/login, verify email, link guest orders, order history, addresses, reorder | Guest → account → sees past order |
| **4. Admin v1** | 2 | Orders list/detail/status/refund, products, stock, delivery settings, print sheet | Owner can run a day of orders without help |
| **🚀 Soft launch** | — | Live with ready-made bouquets | Real orders coming in |
| **5. 3D builder MVP** | 3 | One template, 6–8 flowers, slot snapping, drag + tap-to-place, live price, wraps/ribbons, undo, thumbnail, add to cart | Custom design ordered and printed correctly on order sheet |
| **6. Builder polish** | 2 | More templates/flowers, Surprise me, save/share designs, 2D fallback, performance tuning, admin template editor | Smooth on a mid-range phone, < 3 MB load |
| **7. Launch polish** | 1–2 | SEO (metadata, sitemap, structured data), analytics, Sentry, legal pages, E2E tests, load test | Full launch |

**Total: about 14–15 weeks.**

### Suggested first week in detail
1. `pnpm create turbo`, add `apps/web` (create-next-app), `apps/api` (Express + TS), `packages/shared`.
2. Postgres locally via Docker; Prisma schema for catalogue tables; first migration.
3. Seed: 3 products, 8 flower variants, 1 template, 3 zones, 3 slots, 1 admin.
4. `GET /products` working end-to-end and rendered on the Next.js home page.
5. GitHub Actions running lint + typecheck + tests.

---

## 20. Business & Legal Checklist (Australia)

> Not legal or tax advice. Confirm with an Australian accountant.

- [ ] **ABN** for the business
- [ ] **GST registration** (required once turnover passes the ATO threshold; many businesses register earlier)
- [ ] Tax invoices show business name, ABN, date, items, GST amount
- [ ] **Stripe account** in the Australian business's name
- [ ] Domain (`.com.au` needs an Australian business/ABN)
- [ ] **Privacy policy** (Australian Privacy Act / APPs)
- [ ] **Terms & conditions** + **refund policy** consistent with Australian Consumer Law (perishable goods, substitution policy for out-of-season flowers)
- [ ] Substitution notice: "Flowers may be substituted with similar ones of equal or greater value"
- [ ] Cookie/analytics notice
- [ ] Accessibility (WCAG 2.2 AA target)

---

## 21. Future Ideas

- Flower **subscriptions** (weekly / monthly) with Stripe Billing
- AR preview on the phone ("see it on your table") with WebXR / Quick Look
- AI "describe your bouquet" → auto-fill a design
- Corporate accounts with invoicing
- Delivery driver app / live tracking
- Expand to other cities (zones per city)
- Gift reminders ("Your mum's birthday is next week")
- Reviews and photo gallery of real delivered bouquets
