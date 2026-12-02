# 🌸 Bloom — Project Summary & Next Phase Plan (v2)

> **Status:** v1 plan (Phases 0–7) ✅ **completed**.
> This document summarises what was built and specifies the next two features:
> **Phase 8 — Photorealistic 3D flowers** and **Phase 9 — Melbourne delivery map with pin-drop location**.

---

## Part A — Summary of v1 (completed)

### What Bloom is
A Melbourne online florist (AUD, GST-inclusive). Customers buy **ready-made bouquets** or **design their own in a 3D builder**, then pay with Card, Apple Pay, Google Pay or Afterpay through Stripe. One developer built it.

### Stack
| Area | Choice |
|---|---|
| Monorepo | pnpm workspaces + Turborepo, TypeScript everywhere |
| Web | Next.js 16 (App Router), Tailwind + shadcn/ui, Zustand, TanStack Query, React Hook Form + Zod |
| 3D | three.js + React Three Fiber + drei, dnd-kit for palette drag |
| API | Express 5, Zod validation, pino, Sentry |
| Data | PostgreSQL + Prisma (money in integer cents, timestamps in UTC) |
| Payments | Stripe Payment Element + verified, idempotent webhooks |
| Auth | Own sessions (argon2id, hashed tokens, httpOnly SameSite=Lax cookie) |
| Files / Email | Cloudinary or R2/S3 · Resend/Postmark + React Email |
| Hosting | Vercel (web) · Railway/Render (API) · Neon/Supabase (DB), all in Sydney region |

### Delivered features
- **Storefront:** home, shop with filters, product pages with sizes and add-ons, cart drawer, postcode checker.
- **3D builder:** slot-based snapping templates (round / cascade / posy), drag or tap-to-place, keyboard support, orbit view, wraps and ribbons, undo/redo, live price, min/max stems, out-of-stock greying, "Surprise me", save/share, card message, 2D SVG fallback, order thumbnail plus a slot→flower list for the florist.
- **Checkout:** guest checkout, recipient details, date and slot, Stripe payments, `/order/[token]` tracking link.
- **Accounts:** register/login, email verification that links past guest orders, saved designs and addresses, one-click reorder.
- **Delivery rules:** postcode zones and fees, time slots with capacity, same-day cut-off, blackout and peak days, all in `Australia/Melbourne` time.
- **Admin:** stats, orders (status, refund, notes, print sheet), delivery run, catalogue, stock with low-stock alerts, delivery settings, coupons, customers, settings.
- **Emails:** confirmation and tax invoice, shop alert, out-for-delivery, delivered, refund, account emails, low-stock summary.
- **Core rules in place:** the server is the only source of truth for price, stock and "paid"; webhook idempotency; pending orders auto-cancel after 2 h; order items are snapshotted.

### Key architecture facts the new phases build on
- `packages/shared/pricing.ts` is a pure function shared by web (preview) and API (truth).
- Design JSON (`DesignSchema` v1) stores only `templateId`, `wrapId`, `ribbonId` and `placements[{slotId, flowerVariantId, twist}]`. **Rendering quality can change without changing saved designs.**
- Delivery zones are matched by **postcode only** today. Phase 9 adds geographic matching.

---

## Part B — Phase 8: Photorealistic 3D Flowers

### 8.1 Goal
Flowers in the builder should look like **real photographed stems**: soft petal translucency, velvety sheen, natural colour variation, realistic leaves and stems, and lighting that reads like a studio photo. Mid-range phones must still run smoothly, so realism scales by device tier.

**Done when:** in a blind side-by-side test, a rendered bouquet and a photo of the real bouquet are hard to tell apart on desktop. On a mid-range Android the builder holds **≥ 30 fps** with no crashes.

### 8.2 Where realism actually comes from (priority order)
1. **Good source assets.** Scanned or sculpted geometry with real petal curl and edge detail, plus photo-sourced textures. This matters more than any shader.
2. **PBR textures per flower:** albedo (base colour), normal, roughness, ambient occlusion, plus a **thickness/translucency map** for petals.
3. **Lighting:** a real studio **HDRI** environment, one soft key light and a soft contact shadow.
4. **Colour management:** sRGB textures, `AgXToneMapping` or `NeutralToneMapping` (keeps petal colours true instead of washed out).
5. **Material tricks:** sheen for the velvet look, fake subsurface translucency for backlit petals.
6. **Post-processing (high tier only):** ambient occlusion (N8AO), very subtle depth of field, SMAA.
7. **Natural variation:** per-instance random hue/brightness jitter (±3%), random twist, slight scale jitter, so twelve roses don't look cloned.

### 8.3 Sourcing the models
| Option | Realism | Cost / effort | Notes |
|---|---|---|---|
| **Photogrammetry of the shop's own stems** (RealityScan, Polycam, or a turntable + DSLR) | ★★★★★ | Medium: needs cleanup and retopology in Blender | Best match to what is actually sold. Petals are thin and shiny, so scan under diffuse light and expect manual cleanup |
| **Buy high-end scanned/sculpted flower assets** | ★★★★☆ | Low–medium | ⚠️ **Check the licence allows real-time web distribution.** A `.glb` served to browsers can be downloaded, and many licences forbid that |
| **Hire a 3D artist** (realistic hero assets) | ★★★★★ | Highest cost, most consistent | Give them this spec, the scale/origin rules and reference photos |

**Pipeline per flower type:**
1. High-poly source (scan or sculpt) → **retopologise** to the targets in §8.5.
2. Bake normal, AO and thickness maps from high to low poly.
3. Petals as alpha-tested cards where useful (edges, frills) plus real geometry for the main cup.
4. Export glTF with stem base at `0,0,0` and the flower facing +Y (unchanged v1 convention).
5. Compress with `gltf-transform`: meshopt geometry, **KTX2** textures (UASTC for normals, ETC1S for albedo/roughness), generate **LODs**.

### 8.4 Colour variants
Plain colour multiplication looks fake on realistic textures because real petals vary in colour from base to tip.
- **Same geometry, separate albedo texture per colour** (e.g. `rose_red_albedo.ktx2`, `rose_white_albedo.ktx2`). Normal, roughness and thickness maps are shared.
- For many colours of one flower, use an optional **hue-shift + mask shader** (mask keeps green parts like the sepals untouched).
- Admin: the Builder catalogue gets a texture upload per `FlowerVariant` and a live preview.

### 8.5 Quality tiers
Detect the tier at load with `detect-gpu` and drei `<PerformanceMonitor>`. Drop a tier automatically if fps falls. Users can also pick a tier ("Quality: High / Balanced / Battery saver").

| | **High** (desktop, recent iPhone) | **Balanced** (mid-range phone) | **Low** (weak device) |
|---|---|---|---|
| Triangles per flower | 25–40k (LOD0) | 8–15k (LOD1) | 2–5k (LOD2, ≈ v1 models) |
| Textures | 2K KTX2 | 1K KTX2 | 512 KTX2 |
| Material | Physical + sheen + translucency shader | Standard + sheen | Standard |
| Shadows | Accumulative soft shadows | Contact shadows | Baked blob shadow |
| Post-FX | N8AO + SMAA + subtle DoF | SMAA | None |
| DPR | `[1, 2]` | `[1, 1.5]` | `1` |
| Wind sway | Yes (vertex shader) | No | No |
| Fallback | | | 2D builder when WebGL is missing |

**Updated asset budgets** (these replace the v1 rule of < 300 KB per flower):
- High: ≤ 2.5 MB per flower type, ≤ 15 MB per session (streamed, not upfront)
- Balanced: ≤ 800 KB per flower type
- Low: ≤ 300 KB per flower type (v1 assets)
- **First paint stays < 3 MB:** load the LOD2 models first and swap in higher LODs progressively once they download.

### 8.6 Rendering setup (reference)

```tsx
// components/builder/BuilderCanvas.tsx
<Canvas
  dpr={tier.dpr}
  shadows={tier.name !== "low"}
  frameloop={tier.wind ? "always" : "demand"}   // wind needs continuous frames
  gl={{ antialias: tier.name === "low", toneMapping: THREE.AgXToneMapping }}
  camera={{ fov: 30, position: [0, 0.6, 1.4] }}  // narrow fov = product-photo look
>
  <Environment files="/hdri/studio_soft_2k.hdr" environmentIntensity={0.9} />
  <directionalLight position={[2, 4, 2]} intensity={1.2} castShadow />
  <Bouquet design={design} tier={tier} />
  {tier.name === "high" ? <AccumulativeShadows frames={60} /> : <ContactShadows blur={2.5} />}
  {tier.postFx && (
    <EffectComposer>
      <N8AO aoRadius={0.05} intensity={1.5} />
      <SMAA />
    </EffectComposer>
  )}
</Canvas>
```

```tsx
// Petal material (high tier)
<meshPhysicalMaterial
  map={albedo} normalMap={normal} roughnessMap={roughness} aoMap={ao}
  sheen={0.7} sheenRoughness={0.45} sheenColor="#fff4f4"
  side={THREE.DoubleSide} alphaTest={0.5}
/>
```

**Translucency:** avoid `transmission`, which adds an extra render pass and is too slow with dozens of petals. Use a cheap **fake subsurface** term instead: inject it with `onBeforeCompile` (or a small custom shader), sample the thickness map, and add light wrapped from behind the petal, tinted with the petal colour.

**Performance rules:**
- Keep instancing: one `InstancedMesh` per variant + LOD. Per-instance colour jitter goes through `instanceColor`.
- Share materials and textures across instances. Never clone textures per flower.
- Lazy-load HDRI and post-FX modules (dynamic import) only on the high tier.
- Dispose of unused GPU textures when a flower is removed from the palette view.

### 8.7 Thumbnails & order sheet
- Render the order thumbnail with the **best tier the device can manage**, at 1024×1024, with a fixed camera.
- *Optional later:* server-side headless render at high quality, so every order sheet looks equally good regardless of the customer's phone.
- The order sheet still lists slot → flower, since realism doesn't change what the florist builds.

### 8.8 Tasks & estimate (≈ 3–4 weeks dev + asset production in parallel)
| # | Task | Est. |
|---|---|---|
| 1 | Asset spec + licence check; commission/scan first 3 flower types (rose, peony, eucalyptus) | ongoing / external |
| 2 | `assets-pipeline`: LOD generation, KTX2, thickness bake, size-budget CI check | 3 d |
| 3 | Quality tier system (detect-gpu, PerformanceMonitor, user toggle) | 2 d |
| 4 | Studio lighting, HDRI, tone mapping, shadows per tier | 2 d |
| 5 | Petal material: sheen + fake translucency shader | 3 d |
| 6 | Progressive LOD streaming + instancing with colour jitter | 3 d |
| 7 | Per-variant albedo textures + admin upload/preview | 2 d |
| 8 | Post-FX (high tier), wind sway | 2 d |
| 9 | Thumbnail at best tier; device testing (mid-range Android, iPhone, desktop) | 2 d |

---

## Part C — Phase 9: Melbourne Delivery Map & Pin-Drop Location

### 9.1 Goal
At checkout the customer types the recipient address, sees it on a **Melbourne map**, and can **drag a pin to the exact drop-off spot** (side gate, apartment lobby, shop counter). The server confirms the pin is inside a delivery zone and uses that zone's fee. The shop sees all of the day's pins on a map.

**Done when:** an order placed with an adjusted pin shows the exact point on the admin order page and the delivery-run map, and a pin outside every zone is rejected by the API.

### 9.2 Where the map appears
| Place | What it does |
|---|---|
| **Postcode checker / "Where we deliver"** | Map of Melbourne with delivery zones shaded and fees on hover |
| **Checkout → recipient address** | Address autocomplete → map flies to the address → draggable pin → "Is this the right spot?" |
| **Account → saved addresses** | Pin saved with each address |
| **Admin → order detail** | Pin + "Open in Google Maps / Apple Maps" link for the driver |
| **Admin → delivery run** | All pins for a date, coloured by time slot, filter by slot/zone |
| **Admin → delivery zones** | Draw or edit zone polygons on the map |

### 9.3 Tech choices
| Need | Recommended | Alternative |
|---|---|---|
| Map rendering | **MapLibre GL JS** + `react-map-gl/maplibre` (open source, no per-load fee from the library) | Google Maps JS API |
| Map tiles / style | **MapTiler** or **Stadia Maps** hosted vector tiles | Self-hosted **Protomaps PMTiles** of Victoria on R2 (cheapest at scale) |
| Address autocomplete + geocoding | **Google Places Autocomplete (New)**, restricted to `country: au` and biased to Melbourne | Mapbox Search · Geoscape / G-NAF-based service (authoritative Australian address data) |
| Point-in-zone check | **`@turf/boolean-point-in-polygon`** in the API | **PostGIS** (`ST_Contains`) if zones/orders grow large |
| Zone boundaries | Start from **ABS Postal Areas (POA)** boundaries merged per zone, then hand-edit | Draw manually in admin |

> Check current pricing and free tiers for the tile and geocoding providers before choosing. Keep the geocoding key **server-side** behind the API proxy below. The map style key is public by nature, so restrict it to your domains in the provider dashboard.

### 9.4 Map defaults
```ts
// packages/shared/geo.ts
export const MELBOURNE_CENTER = { lat: -37.8136, lng: 144.9631 };   // CBD
export const MELBOURNE_BOUNDS: [[number, number], [number, number]] =
  [[144.30, -38.55], [145.75, -37.35]];                              // [SW lng,lat], [NE lng,lat]
export const MAX_PIN_DRIFT_METRES = 250; // pin may move this far from the geocoded address
```

### 9.5 Checkout UX flow
1. Recipient address field with autocomplete (Melbourne results first, outside-metro results show "We don't deliver there yet").
2. On select, the API geocodes the address → `{ lat, lng, placeId, postcode, suburb }`, and the map flies to it at zoom 17.
3. A pin appears; the customer can **drag** it or **tap the map** to move it. A label reads: "Drag the pin to where the driver should drop off."
4. The live check (`POST /delivery/check-point`) shows the zone name and fee, or a red "Outside our delivery area" message that disables **Continue**.
5. If the pin moves more than `MAX_PIN_DRIFT_METRES` from the address, ask "This is quite far from the address. Is that right?" and require a delivery note.
6. **Accessibility:** the map is an enhancement, never required. The typed address alone is enough. The pin can also be moved with the keyboard (arrow keys nudge ~5 m), and the map has a text summary ("Pin at front of 12 Smith St, Richmond").
7. Load the map with `next/dynamic` (`ssr: false`) only when the address step opens.

```tsx
// components/checkout/DeliveryPinMap.tsx
import Map, { Marker, NavigationControl } from "react-map-gl/maplibre";
import "maplibre-gl/dist/maplibre-gl.css";

export function DeliveryPinMap({ pin, onChange }: Props) {
  return (
    <Map
      initialViewState={{ longitude: pin.lng, latitude: pin.lat, zoom: 17 }}
      maxBounds={MELBOURNE_BOUNDS}
      mapStyle={process.env.NEXT_PUBLIC_MAP_STYLE_URL}
      onClick={(e) => onChange({ lat: e.lngLat.lat, lng: e.lngLat.lng })}
      style={{ height: 320, borderRadius: 12 }}
    >
      <NavigationControl position="top-right" />
      <Marker
        longitude={pin.lng} latitude={pin.lat} anchor="bottom" draggable
        onDragEnd={(e) => onChange({ lat: e.lngLat.lat, lng: e.lngLat.lng })}
      />
    </Map>
  );
}
```

### 9.6 Database changes
```prisma
model DeliveryZone {
  // ...existing fields
  polygon   Json?        // GeoJSON Polygon | MultiPolygon (WGS84). null = postcode-only zone
  colourHex String  @default("#E8A0B4")   // shading on public map
}

model Address {
  // ...existing fields
  lat     Float?
  lng     Float?
  placeId String?
}

model Order {
  // ...existing fields
  deliveryLat     Float?
  deliveryLng     Float?
  geocodePlaceId  String?
  pinAdjusted     Boolean @default(false)   // customer moved the pin
  pinDriftMetres  Int?
  zoneId          String?                    // zone resolved at checkout (snapshot)
  zoneNameSnapshot String?
}
```

### 9.7 API changes
| Method | Path | Description |
|---|---|---|
| GET | `/delivery/autocomplete?q=` | Proxy to the places provider (AU-restricted, Melbourne-biased), rate limited, session token passed through |
| GET | `/delivery/geocode?placeId=` | Returns `{ lat, lng, postcode, suburb, formatted }` |
| POST | `/delivery/check-point` | `{ lat, lng, postcode? }` → `{ zoneId, name, feeCents }` or `NOT_DELIVERED` |
| GET | `/delivery/zones.geojson` | Public zone shapes + fees for the "Where we deliver" map (cached) |
| GET | `/admin/delivery-run/map?date=` | Pins for the date with slot, order #, status |
| PATCH | `/admin/zones/:id` | Now accepts `polygon` |

**`/checkout` now also accepts `deliveryLat`, `deliveryLng` and `geocodePlaceId`, and the server:**
1. Validates that the coordinates are inside `MELBOURNE_BOUNDS` (Zod refine).
2. Re-geocodes `placeId` server-side and computes the drift distance (never trusts the client's figure).
3. Resolves the zone: **pin inside a zone polygon → that zone**. If the zone has no polygon, falls back to the postcode match (v1 behaviour).
4. If the pin's zone and the postcode's zone differ, uses the pin's zone and adds an `OrderEvent` "ZONE_MISMATCH" for the admin.
5. Rejects with `OUTSIDE_DELIVERY_AREA` if no zone matches.
6. Snapshots `zoneId`/`zoneNameSnapshot` and uses that zone's fee in `pricing.ts`.

```ts
// apps/api/src/services/delivery.ts
import { booleanPointInPolygon } from "@turf/boolean-point-in-polygon";
import { point } from "@turf/helpers";

export function findZoneForPoint(zones: ZoneWithPolygon[], lat: number, lng: number) {
  const p = point([lng, lat]);                       // GeoJSON is [lng, lat]
  return zones.find((z) => z.active && z.polygon && booleanPointInPolygon(p, z.polygon)) ?? null;
}
```

### 9.8 Admin
- **Order detail:** small static map with the pin, "Pin adjusted by customer (≈ 40 m)" badge, a copy-coordinates button, and links to `https://www.google.com/maps/dir/?api=1&destination=LAT,LNG` and Apple Maps.
- **Delivery run map:** pins coloured by slot, numbered by order #, a list beside the map, and printable. Route optimisation can come later (§ Future).
- **Zone editor:** draw/edit polygons (e.g. `@mapbox/mapbox-gl-draw`, which works with MapLibre, or `terra-draw`), with an "import from postcodes" button that merges ABS postal-area shapes.

### 9.9 Privacy & security
- Exact coordinates are **personal information**. Update the privacy policy (APPs), show them only to admins and the order's tracking page, and consider rounding or removing them some time after delivery (e.g. 90 days).
- Rate limit autocomplete and geocode (cost and abuse protection), and cache geocode results by `placeId`.
- Never expose server-side geocoding keys to the browser.
- CSP: allow the tile/style host in `connect-src`/`img-src` and `worker-src blob:` (MapLibre uses web workers).

### 9.10 Environment variables
```bash
# apps/api/.env
PLACES_API_KEY=...                 # server-only
GEOCODE_CACHE_TTL_DAYS=30

# apps/web/.env.local
NEXT_PUBLIC_MAP_STYLE_URL=https://api.maptiler.com/maps/streets-v2/style.json?key=...  # domain-restricted key
```

### 9.11 Tests
- **Unit:** `findZoneForPoint` (inside, outside, on a border, MultiPolygon), drift distance, bounds validation.
- **API:** checkout rejects a pin outside every zone; a mismatch logs `ZONE_MISMATCH`; the fee comes from the pin's zone; a client-sent fee or drift is ignored.
- **E2E (Playwright):** autocomplete → drag pin → see the fee update → pay → admin sees the pin. Mock the places provider in CI.
- **Manual:** pin dragging on iPhone and Android (map pan vs pin drag), with keyboard only.

### 9.12 Tasks & estimate (≈ 2 weeks)
| # | Task | Est. |
|---|---|---|
| 1 | Pick tile and places providers, keys, CSP | 0.5 d |
| 2 | Prisma migration (zone polygon, order/address coords) | 0.5 d |
| 3 | Autocomplete + geocode proxy with cache and rate limit | 1.5 d |
| 4 | `check-point` + checkout zone resolution + drift check | 1.5 d |
| 5 | Checkout pin map UX (drag, tap, keyboard, a11y text) | 2 d |
| 6 | Public "Where we deliver" zone map | 1 d |
| 7 | Admin order map, delivery-run map, directions links | 1.5 d |
| 8 | Admin zone polygon editor + ABS postcode import | 2 d |
| 9 | Tests + privacy policy update | 1 d |

---

## Part D — Updated Timeline

| Phase | Weeks | Status |
|---|---|---|
| 0–7 (v1: shop, checkout, accounts, admin, 3D builder, launch) | 14–15 | ✅ Done |
| **8. Photorealistic flowers** | 3–4 dev (assets in parallel, external lead time) | ⏳ Next |
| **9. Melbourne map & pin-drop** | ~2 | ⏳ Next |

**Suggested order:** do **Phase 9 first**. It's smaller, independent of assets, and lowers failed-delivery risk straight away. Start Phase 8 asset commissioning or scanning **on day 1** anyway, because 3D asset production is usually the longest lead time.

## Future ideas added
- Driver route optimisation for the delivery run (e.g. a routing API, ordered by slot)
- Live driver location on the tracking page
- Server-side high-quality renders for every order and for marketing images
- AR "see it on your table" using the new realistic assets
