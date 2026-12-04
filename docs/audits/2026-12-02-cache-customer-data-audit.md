# Cache & Customer Data Audit — 2026-12-02

Scope: `nextjs_flower_website_cache_customer_data_audit.md` applied to the Bloom monorepo.
Method: code inspection first, then targeted fixes, migrations and tests. All tests ran against the
**local** embedded Postgres (`pnpm db:start`), never the Neon database in `apps/api/.env`.

## 1. Architecture (discovery)

| Item | Finding |
|---|---|
| Web | Next.js 16.4.6, **App Router**, `cacheComponents: true` (`apps/web/next.config.ts`) |
| API | Express 5 (`apps/api/src/app.ts`), all customer data flows through `/v1` |
| Data layer | Prisma 7.10 + `@prisma/adapter-pg`; parameterised queries only (`$queryRaw` uses tagged templates) |
| Database | PostgreSQL on Neon (ap-southeast-2); local dev via embedded Postgres |
| Hosting | Web on Vercel, API on Render (`render.yaml`, migrations run in `preDeployCommand`) |
| Auth | Own sessions: random token in `bloom_session` (HttpOnly, SameSite=Lax), only its sha256 stored; argon2id passwords; optional Neon Auth bridge (`POST /v1/auth/neon`). Roles `CUSTOMER`/`ADMIN`, enforced by `requireUser`/`requireAdmin` on the API. `AdminGuard.tsx` is cosmetic only. |
| CSRF | `checkOrigin` (Origin must equal `WEB_ORIGIN` on writes) + SameSite cookies |
| File storage | S3/R2 (`lib/storage.ts`) or local `/uploads`; random keys, `public, immutable`. Only admin assets and builder canvas thumbnails, **no customer photo uploads exist** |
| Payments | Stripe PaymentIntents; webhook signature-checked; `StripeEvent` table makes events idempotent; no card data stored |

Customer journeys traced: browse (`/shop`, `getProducts`) → product (`/shop/[slug]`, `getProduct` cached) →
custom design (`/builder` → `POST /v1/designs`, server-priced) → booking (`POST /v1/checkout`, slot lock) →
status (`/order/[token]` → `GET /v1/orders/track/:token`; `/account` → `/v1/me/*`) → admin (`/admin/*` → `/v1/admin/*`).

## 2. Cache inventory

| Resource | Layer | TTL / rule | Invalidation | Verdict |
|---|---|---|---|---|
| Product detail `getProduct(slug)` | Next `"use cache"` (`lib/catalog.ts`) | `cacheLife("minutes")`, tags `products`, `product:<slug>` | **Was: none.** Now: API → `POST /api/revalidate` `products` | Fixed |
| Add-ons `getAddons()` | Next `"use cache"` | `minutes`, tag `addons` | **Was: none.** Now: `addons` tag | Fixed |
| Flower type names `getFlowerTypeNames()` | Next `"use cache"` | `hours`, **had no tag** | Now tagged `flower-types` + invalidated | Fixed |
| Home best-sellers, `/shop` list, sitemap | Dynamic (`connection()` / `searchParams`) | per request | n/a | OK |
| Delivery availability / slots | Not cached (API, per request) | — | — | OK (fresh) |
| `/v1/delivery/zones.geojson` | HTTP `public, max-age=300` | 5 min | expires | OK (public data) |
| All other `/v1/*` JSON (incl. `/me`, orders, tracking, admin) | **Was: no Cache-Control at all** | — | — | Fixed → `private, no-store` + `Vary: Cookie` |
| `/uploads/*`, bucket objects | HTTP `public, max-age=31536000, immutable` | 1 year | new key per upload | OK (random keys, non-personal) |
| Private pages (`/account`, `/admin`, `/order/[token]`) | Client-side fetch with cookies; nothing private in server caches | — | — | OK |
| Browser storage | `bloom-cart` (items, postcode, coupon), builder design, quality prefs, pending order token in sessionStorage | — | — | OK (no PII); see Low-3 |
| Service worker | none | — | — | OK |
| Redis / ORM query cache | none | — | — | OK |

## 3. Privacy findings

| ID | Severity | Finding | Status |
|---|---|---|---|
| P-1 | **High** (Critical if a CDN is added) | Express sent no `Cache-Control` on any `/v1` response. A CDN/proxy rule in front of the API ("cache everything") could have served `/v1/me`, `/v1/me/orders`, `/v1/orders/track/:token` or admin data to another visitor. | **Fixed**: `middleware/cacheControl.ts` sets `private, no-store` + `Vary: Cookie` by default; public routes opt in explicitly. |
| — | Verified OK | Server-side cached functions use `credentials: "omit"` and take no user/session input, so no cross-customer cache keys. | — |
| — | Verified OK | Ownership: every `/v1/me/*` query filters by `currentUser(req).id`; admin routes behind `requireAdmin`. Tested for cross-customer access (see §5). | — |
| — | Verified OK | Guest tracking uses a 24-byte random token; page sets `referrer: no-referrer`, `robots: noindex`. | — |
| — | Verified OK | Errors return no stacks; HTTP logs drop request/response bodies and headers. | — |

## 4. Database schema review

Already good: consistent cuid PKs; FKs + indexes on child tables; money as **integer cents** (exact, equivalent
to `NUMERIC` for a single-currency AUD shop); address/item/design **snapshots** on `Order`/`OrderItem`;
`OrderEvent` status history; unique `orderNumber`, `accessToken`, `stripePaymentIntentId`; enums constrain statuses;
slot capacity enforced with `pg_advisory_xact_lock` inside the checkout transaction; `markOrderPaid` uses `FOR UPDATE`.

| ID | Severity | Gap | Action |
|---|---|---|---|
| D-1 | Medium | No CHECK constraints: negative prices/totals, zero quantities, refunds above total were only blocked by app validation. | **Added** migration `20261202120000_integrity_checks` (18 constraints, `NOT VALID`, additive). Stock intentionally unconstrained (may go negative by design). |
| D-2 | Medium | Timestamps are `TIMESTAMP(3)` (no time zone). Prisma writes UTC, so values are correct, but raw SQL/other clients could misread them. | **Proposed only** (table rewrite + locks): `@db.Timestamptz(3)` on every `DateTime`, migrate with `ALTER COLUMN … TYPE timestamptz USING col AT TIME ZONE 'UTC'` in a maintenance window. |
| D-3 | Medium | No index on `Order.userId` / `Design.userId` (used by `/me/orders`, `/me/designs`). | Proposed: `@@index([userId])` on both. |
| D-4 | Medium | No customer deletion/anonymisation process (drop-off pins already expire after `PIN_RETENTION_DAYS`). | Proposed: an admin "erase customer" job that anonymises `buyer*`/recipient fields on old orders and deletes the `User`, addresses, sessions. |
| D-5 | Low | No `currency` column (AUD implied). Quotes/communication-history tables from the guide don't apply: designs are priced automatically and there is no staff messaging feature. | No change. |

## 5. Test report

New suite `apps/api/src/privacy.test.ts` (15 tests); full API suite 90/90, shared 17/17 pass.

| # (guide §2.4) | Test | Expected | Actual | Result |
|---|---|---|---|---|
| 6 | Headers on `/v1/me`, `/me/orders`, `/me/addresses`, `/me/designs`, admin routes, 401/404s, tracking | `private, no-store`, `Vary: Cookie` | as expected | Pass |
| 3–4 | Customer A order/address vs customer B list, patch, delete, reorder | B never sees/changes A's data (404) | as expected | Pass |
| 5 | Logout then `/me`, `/me/orders` on the same agent | `user: null`, 401 | as expected | Pass |
| — | Customer session on `/admin/customers`, `/admin/orders/:id` | 403, no data | as expected | Pass |
| 2 | Admin product PATCH → web revalidation call | POST with `products` tag + bearer secret; none on 403/404 | as expected | Pass |
| 2 | Live `POST /api/revalidate` on `next dev` | 401 no/wrong secret, 400 unknown tag, 200 filters to allow-list | as expected | Pass |
| 7 | Availability after booking and after cancellation | slot hidden when full, reappears after cancel | as expected | Pass |
| 8 | 6 concurrent checkouts, capacity 2 | exactly 2×201, 4×409 `SLOT_UNAVAILABLE` | as expected | Pass |
| §4 | Insert quantity 0, negative total, refund > total | DB rejects | as expected | Pass |
| — | Dry-run `VALIDATE` of all 18 constraints on local data (rolled back) | 0 failures | 0 failures | Pass |
| 1, 9 | Catalogue page twice / CDN serving private responses | needs a deployed staging environment | **Not run** | Pending |

Type-check (api, web) and eslint on changed web files: clean.

## 6. Prioritised fixes

1. **High** P-1 private API responses cacheable → fixed.
2. **High** broken catalogue invalidation (stale prices/stock on product pages after admin edits) → fixed.
3. **Medium** D-1 integrity constraints → migration added; D-2/D-3/D-4 proposed above.
4. **Low** Low-3: cart persists in `localStorage` after logout (no personal data, only items/postcode/coupon). Optional: clear on logout.
5. **Low** `apps/api/.env` `DATABASE_URL` points at Neon; the test suites create/delete rows in whatever `DATABASE_URL` is set. Run tests with a local or Neon-branch URL only.

## 7. Change summary

| File | Change |
|---|---|
| `apps/api/src/middleware/cacheControl.ts` (new), `apps/api/src/app.ts` | Default `private, no-store` + `Vary: Cookie` on `/v1` |
| `apps/api/src/lib/revalidate.ts` (new), `lib/env.ts` | `revalidateWebCache()` (fire-and-forget, 5 s timeout), admin path → tag map, new optional env `WEB_REVALIDATE_URL`, `REVALIDATE_SECRET` |
| `apps/api/src/routes/admin/index.ts` | After successful admin writes to products/addons/stock/flowers/flower-types, expire matching tags |
| `apps/api/src/services/orders.ts` | `markOrderPaid` expires `products`/`addons` after stock decrements |
| `apps/web/app/api/revalidate/route.ts` (new) | Bearer-secret (constant-time) endpoint, tag allow-list, `revalidateTag(tag, { expire: 0 })` |
| `apps/web/lib/catalog.ts` | `flower-types` tag on `getFlowerTypeNames` |
| `apps/api/prisma/migrations/20261202120000_integrity_checks/` | CHECK constraints, `NOT VALID` |
| `docs/audits/rollback/20261202120000_integrity_checks.down.sql` | Rollback (drops the constraints) + `prisma migrate resolve` step |
| `apps/api/src/privacy.test.ts` (new) | Tests listed in §5 |
| `apps/*/.env.example`, `render.yaml` | Document the two new env vars |

### Deploy checklist

1. Generate one secret (`openssl rand -base64 32`); set `REVALIDATE_SECRET` on **both** Vercel (web) and Render (API), and `WEB_REVALIDATE_URL=https://<web-domain>/api/revalidate` on Render. Without them invalidation is a silent no-op (pages refresh on their cacheLife).
2. Render runs `prisma migrate deploy` automatically on deploy. The migration only adds `NOT VALID` constraints, so it cannot fail on existing rows. Back up / branch the Neon database first anyway.
3. Afterwards, run the §5 dry-run against production (read-only check), then add a follow-up migration with `ALTER TABLE … VALIDATE CONSTRAINT …`.
4. Run §2.4 tests 1 and 9 on staging behind the real CDN.
