# API contract (v1)

Base URL `NEXT_PUBLIC_API_URL` (dev `http://localhost:4000/v1`). JSON. Money = integer cents AUD (GST-incl).
Errors: `{ error: { code, message, details? } }` (400 `VALIDATION` for Zod errors, details = issues).
Auth: httpOnly cookie `bloom_session`; browser calls use `credentials: "include"` (`apps/web/lib/api.ts` does this).
Types live in `packages/shared/src` (`schemas/dto.ts`, `schemas/catalogue.ts`, `schemas/checkout.ts`, `schemas/auth.ts`, `schemas/cart.ts`, `schemas/design.ts`).
Dates: business-local `YYYY-MM-DD` strings; timestamps ISO strings.

## Public — existing
| | Path | Response |
|---|---|---|
| GET | `/products?occasion&colour&flowerType&minPrice&maxPrice&featured` | `{ products: ProductDto[] }` |
| GET | `/products/:slug` | `{ product: ProductDto }` / 404 |
| GET | `/builder/catalogue` | `BuilderCatalogueDto` |
| GET | `/delivery/check?postcode=` | `DeliveryCheckDto` |

## Commerce — Agent A
| | Path | Body | Response |
|---|---|---|---|
| GET | `/addons` | | `{ addons: { id, name, image, priceCents, inStock }[] }` |
| GET | `/delivery/availability?postcode&from&to` | | `AvailabilityDto` (default 14 days from today) |
| POST | `/cart/quote` | `CartQuoteRequest` + optional `deliveryDate` | `QuoteDto` |
| POST | `/checkout` | `CheckoutRequest` | 201 `CheckoutResponseDto`. 409 codes `SLOT_UNAVAILABLE`, `CART_INVALID` (details.issues), `COUPON_INVALID` |
| GET | `/orders/track/:accessToken` | | `{ order: OrderDto }` (no events) |
| POST | `/designs` | `{ design: Design, name?, save?: boolean }` | 201 `{ design: DesignDto }`; 422 `DESIGN_INVALID` details `{ issues: DesignIssue[] }`. Logged-in → owned by user; `save` lists it in saved designs |
| POST | `/designs/:id/thumbnail` | `{ dataUrl: "data:image/png|webp|jpeg;base64,..." }` (≤1 MB) | `{ thumbnailUrl }` |
| GET | `/designs/share/:token` | | `{ design: DesignDto }` |
| POST | `/webhooks/stripe` | raw Stripe event | 200 |
| POST | `/dev/orders/:accessToken/pay` | | `{ order: OrderDto }` — only in dev payment mode (no Stripe key, not production); 404 otherwise |
| GET | `/config` | | `{ devPayments: boolean, stripe: boolean }` |

## Accounts — Agent B
| | Path | Body | Response |
|---|---|---|---|
| POST | `/auth/register` | `RegisterSchema` | 201 `{ user: UserDto }` + cookie; 409 `EMAIL_TAKEN` |
| POST | `/auth/login` | `LoginSchema` | `{ user }` + cookie; 401 `BAD_CREDENTIALS` |
| POST | `/auth/logout` | | 204 |
| POST | `/auth/verify-email` | `{ token }` | `{ verified: true, linkedOrders: number }` |
| POST | `/auth/resend-verification` | (logged in) | 204 |
| POST | `/auth/forgot-password` | `{ email }` | 204 always |
| POST | `/auth/reset-password` | `{ token, password }` | 204 |
| GET | `/me` | | `{ user: UserDto \| null }` (200 even when logged out) |
| PATCH | `/me` | `ProfileSchema` | `{ user }` |
| GET | `/me/orders` | | `{ orders: OrderDto[] }` |
| POST | `/me/orders/:id/reorder` | | `{ lines: { item: CartItem, name, unitPriceCents, thumbnailUrl? }[], skipped: string[] }` |
| GET | `/me/designs` | | `{ designs: DesignDto[] }` |
| DELETE | `/me/designs/:id` | | 204 (removes from saved) |
| GET/POST | `/me/addresses` | `AddressSchema` | `{ addresses: AddressDto[] }` / 201 `{ address }` |
| PATCH/DELETE | `/me/addresses/:id` | | `{ address }` / 204 |

Email links: verify → `${WEB_ORIGIN}/account/verify?token=…`, reset → `${WEB_ORIGIN}/account/reset?token=…`.

## Admin — Agent B (all `requireAdmin`; 401 logged out, 403 non-admin)
| | Path | Notes |
|---|---|---|
| GET | `/admin/stats` | `AdminStatsDto` |
| GET | `/admin/orders?status&date&slotId&zone&q&page&pageSize` | `{ orders: OrderDto[], total, page, pageSize }`; `q` = order number or email |
| GET | `/admin/orders/:id` | `{ order: OrderDto }` with `events` |
| PATCH | `/admin/orders/:id` | `{ status?, note?, needsAttention? }` → `{ order }` (409 `BAD_TRANSITION`) |
| POST | `/admin/orders/:id/refund` | `{ amountCents? }` (omit = full) → `{ order }` |
| GET | `/admin/delivery-run?date=` | `{ date, slots: { slot: { id, label }, zones: { zoneName, orders: OrderDto[] }[] }[] }` (paid-like orders only) |
| GET/PATCH | `/admin/stock` | GET `{ flowers, productSizes, addons }`; PATCH `{ flowers?: {id, stock, lowStockAt?}[], productSizes?: {id, stock: number\|null}[], addons?: {id, stock: number\|null}[] }` → 204 |
| GET/PATCH | `/admin/settings` | `{ settings }` (ShopSettings fields) |
| GET | `/admin/customers?q` | `{ customers: { userId: string\|null, email, name, orderCount, totalSpentCents, hasAccount, lastOrderAt }[] }` |
| POST | `/admin/uploads` | `{ contentType, folder: "products"\|"models"\|"templates" }` → `{ key, uploadUrl, method: "PUT", headers, publicUrl }` then PUT the file bytes to `uploadUrl` (credentials include) |

### Admin CRUD (same pattern for each resource)
`GET /admin/<res>` → `{ items }` · `POST /admin/<res>` → 201 `{ item }` · `PATCH /admin/<res>/:id` → `{ item }` · `DELETE /admin/<res>/:id` → 204 (soft delete `active=false` where the model has `active`, else hard delete).
Item fields = the Prisma model fields in `apps/api/prisma/schema.prisma` (DATE columns as `YYYY-MM-DD`).

| `<res>` | Model | Notes |
|---|---|---|
| `products` | Product | includes `sizes: { id?, name, priceCents, stock: number\|null, sortOrder }[]` (PATCH replaces the list) |
| `flower-types` | FlowerType | |
| `flowers` | FlowerVariant | includes `flowerType` name |
| `templates` | BouquetTemplate | `slots` validated with `SlotListSchema` |
| `wraps` / `ribbons` / `addons` | WrapOption / RibbonOption / Addon | |
| `zones` | DeliveryZone | `postcodes: string[]` |
| `slots` | DeliverySlot | |
| `blackouts` | BlackoutDate | `date` YYYY-MM-DD |
| `peak-days` | PeakDay | `date` YYYY-MM-DD |
| `coupons` | Coupon | code stored uppercase |

---

# v2 additions (PROJECT_PLAN_v2.md — Phases 8 & 9)

Shared types: `packages/shared/src/geo.ts` (MELBOURNE_CENTER/BOUNDS, MAX_PIN_DRIFT_METRES, distanceMetres, offsetMetres,
LatLngSchema, ZonePolygonSchema, CheckPointRequestSchema, PlaceSuggestionDto, GeocodeDto, CheckPointDto, ZonesGeoJsonDto, DeliveryPinDto,
googleMapsDirectionsUrl, appleMapsUrl). `FlowerVariantDto.assets: FlowerAssetsDto`. `OrderDto` gains
`deliveryLat, deliveryLng, pinAdjusted, pinDriftMetres, zoneId`. `AddressDto`/`AddressSchema` gain `lat, lng, placeId`.

## Phase 9 — geo (Agent G)
| | Path | Body / query | Response |
|---|---|---|---|
| GET | `/delivery/autocomplete?q=&session=` | q ≥ 3 chars; `session` = client-generated Places session token | `{ suggestions: PlaceSuggestionDto[] }` (AU only, Melbourne-biased). Rate limited |
| GET | `/delivery/geocode?placeId=&session=` | | `GeocodeDto`; cached in GeocodeCache. 404 `NOT_FOUND` |
| POST | `/delivery/check-point` | `CheckPointRequestSchema` `{ lat, lng, postcode? }` | `CheckPointDto` (400 if outside MELBOURNE_BOUNDS) |
| GET | `/delivery/zones.geojson` | | `ZonesGeoJsonDto` (active zones with a polygon; Cache-Control public 5 min) |
| GET | `/admin/delivery-run/map?date=` | | `{ date, pins: DeliveryPinDto[] }` |
| PATCH/POST | `/admin/zones[/:id]` | now accepts `polygon: ZonePolygon \| null`, `colourHex` | `{ item }` |
| POST | `/admin/zones/import-postcodes` | `{ zoneId }` | merges ABS POA shapes (from the imported boundary file) for the zone's postcodes → `{ item }`; 409 `NO_BOUNDARIES` if none loaded |

`POST /checkout` accepts optional `deliveryLat`, `deliveryLng`, `geocodePlaceId`. With a pin the server:
re-geocodes `geocodePlaceId` server-side to compute drift (ignores any client drift/fee), resolves the zone (pin in polygon → that zone;
zones without a polygon fall back to postcode), logs `ZONE_MISMATCH` OrderEvent when pin zone ≠ postcode zone, rejects
409 `OUTSIDE_DELIVERY_AREA` if nothing matches, requires `deliveryNotes` when drift > MAX_PIN_DRIFT_METRES (409 `PIN_NOTE_REQUIRED`),
and snapshots `zoneId`, `deliveryZoneName`, `pinAdjusted` (drift > 3 m), `pinDriftMetres`. `POST /cart/quote` accepts optional
`deliveryLat/deliveryLng` so the fee shown matches the pin's zone.

Dev without `PLACES_API_KEY`: a built-in mock provider returns Melbourne suburb results (so checkout/E2E work offline).

## Phase 8 — realistic flower assets (Agent A2)
`GET /builder/catalogue` flowers include `assets`. Admin CRUD for `flower-types` accepts
`lod0Url, lod1Url, lod2Url, normalMapUrl, roughnessMapUrl, aoMapUrl, thicknessMapUrl, maskMapUrl`; `flowers` accepts `albedoUrl, hueShiftDeg`.
Uploads: `POST /admin/uploads` folder `"models"` now also accepts `image/ktx2` (≤ 8 MB) and `model/gltf-binary` up to 8 MB.
