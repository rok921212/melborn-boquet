# bloom — Melbourne custom bouquet shop

Online florist for Melbourne: ready-made bouquets, a 3D bouquet builder, delivery-slot booking, Stripe payments
and an admin dashboard. The full plan is in [PROJECT_PLAN.md](PROJECT_PLAN.md).

| Path | What |
|---|---|
| `apps/web` | Next.js 16 storefront, 3D builder and admin (port 3000) |
| `apps/api` | Express 5 API + Prisma 7 / PostgreSQL (port 4000) |
| `packages/shared` | Zod schemas, DTO types, pricing/GST, delivery availability and design validation shared by both apps |
| `packages/config` | Shared tsconfig |
| `load/` | k6 load test for checkout reads |

Docs: [API contract](docs/API_CONTRACT.md) · [Deployment](DEPLOYMENT.md)

## Features

**Storefront** — shop with filters (occasion, colour, flower, price), product pages with sizes and add-ons, cart
drawer, postcode delivery checker, legal pages, sitemap/robots/JSON-LD.

**3D builder** — pick a template, drag or tap flowers into snapping slots, wraps and ribbons, undo/redo,
"Surprise me", live price, thumbnail capture, save/share links, 2D fallback; designs go to the cart.

**Checkout** — guest or account checkout, Melbourne delivery zones and fees, date + time-slot picker with
capacity, same-day cut-off, blackout and peak days, coupons, Stripe Payment Element (cards, Apple Pay, Google Pay),
webhook-confirmed orders, order tracking page, emails via Resend.

**Accounts** — register/login, email verification (links past guest orders), password reset, profile, saved
addresses, saved designs, order history and reorder.

**Admin (`/admin`)** — overview (orders today, revenue today/7/30 days with chart, slot load, low stock), orders
(filters, search, detail with builder thumbnail + slot→flower list, status changes, refunds, notes, timeline,
printable order sheet), printable delivery run, products with sizes and photo uploads, builder catalogue (flower
types, colours, templates with a slot JSON editor + preview, wraps, ribbons, add-ons), bulk stock editing, delivery
zones/slots/blackouts/peak days, coupons, customers, shop settings.

## Getting started

Requires Node 22+ and pnpm (`corepack enable pnpm`).

```bash
pnpm install
cp apps/api/.env.example apps/api/.env        # set SESSION_SECRET and SEED_ADMIN_PASSWORD
cp apps/web/.env.example apps/web/.env.local

# Start Postgres — pick one:
pnpm db:start                 # no Docker: runs Postgres from npm binaries (data in apps/api/.pgdata); keep it running
docker compose up -d          # or with Docker

pnpm db:migrate               # apply migrations
pnpm db:seed                  # sample products, flowers, template, zones, slots, coupon, settings, admin
pnpm dev                      # web on http://localhost:3000, API on http://localhost:4000
```

Admin: log in at <http://localhost:3000/account/login> with `SEED_ADMIN_EMAIL` (default `admin@bloom.local`) and
`SEED_ADMIN_PASSWORD`, then open <http://localhost:3000/admin>.

### Dev payment mode

If `STRIPE_SECRET_KEY` is empty and `NODE_ENV` isn't `production`, the API runs in **dev payment mode**:
checkout creates the order without contacting Stripe, and the checkout page shows a **"Simulate payment"** button
that calls `POST /v1/dev/orders/:accessToken/pay` to mark the order paid (same code path as the Stripe webhook:
stock, coupon use, emails). `GET /v1/config` tells the web app which mode is active. This mode is impossible in
production — the API refuses to start there without Stripe keys.

To test real Stripe locally, set test keys (`sk_test_…` in `apps/api/.env`, `pk_test_…` in `apps/web/.env.local`)
and forward webhooks:

```bash
stripe listen --forward-to localhost:4000/v1/webhooks/stripe   # copy the whsec_… into STRIPE_WEBHOOK_SECRET
```

Likewise, without `RESEND_API_KEY` emails are printed to the API log, and without `STORAGE_BUCKET` uploads are
saved to `apps/api/uploads` and served at `http://localhost:4000/uploads`.

## Scripts

| Command | |
|---|---|
| `pnpm dev` | Run web + API in watch mode |
| `pnpm db:start` / `db:migrate` / `db:seed` | Local Postgres, migrations, seed data |
| `pnpm test` | Unit tests (shared) and API tests (Supertest, needs a migrated + seeded DB) |
| `pnpm lint` / `pnpm typecheck` / `pnpm build` | Run across all packages |
| `pnpm --filter @bloom/web e2e` | Playwright E2E (see below) |
| `k6 run load/checkout.k6.js` | Load test (see below) |

### E2E tests (Playwright)

Specs live in `apps/web/e2e`: guest checkout in dev payment mode, builder (Surprise me, undo/redo, add to cart),
account register → logout → login, and admin (only when `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD` are set).

```bash
pnpm --filter @bloom/web exec playwright install chromium   # once
pnpm --filter @bloom/web e2e                                 # starts API + web unless already running
E2E_ADMIN_EMAIL=admin@bloom.local E2E_ADMIN_PASSWORD=… pnpm --filter @bloom/web e2e
E2E_BASE_URL=https://staging.bloom.com.au pnpm --filter @bloom/web e2e   # against a deployment
```

The database must be migrated and seeded, and the API must have **no** `STRIPE_SECRET_KEY` (dev payment mode).
Auth and checkout are rate limited per IP (20 per 15 min); for repeated local runs start the API with
`NODE_ENV=test` (CI does this), which skips the limits.

### Load test (k6)

`load/checkout.k6.js` ramps virtual users against `POST /v1/cart/quote` and `GET /v1/delivery/availability`
with thresholds p95 < 500 ms and < 1 % errors. It creates no orders.

```bash
NODE_ENV=test RUN_JOBS=false pnpm --filter @bloom/api dev    # rate limits off, otherwise you'll measure 429s
k6 run load/checkout.k6.js
k6 run -e API_URL=https://api-staging.bloom.com.au/v1 -e PEAK_VUS=100 load/checkout.k6.js
```

Run it against staging before Valentine's Day / Mother's Day.

## Notes

- All money is integer cents (AUD, GST-inclusive); GST = total / 11. Admin forms take dollars and convert to cents.
- Dates are Melbourne business dates (`YYYY-MM-DD`); timestamps are stored in UTC.
- The shared package ships TypeScript source; Next.js transpiles it and the API bundles it with tsup.
- Prisma 7: the client is generated to `apps/api/src/generated/prisma` (gitignored, created on install) and connects
  through `@prisma/adapter-pg`.
- The admin UI hides itself from non-admins, but the API enforces `requireAdmin` on every `/v1/admin` route.

## Not done in code

These need accounts, assets or people rather than code:

- Real **Stripe** live/test keys, webhook endpoint and Apple Pay domain verification.
- **Resend** API key and a verified sending domain (SPF/DKIM/DMARC).
- **Cloudflare R2** bucket, token, CORS and CDN domain.
- Real **`.glb` 3D models** for flowers and templates (the builder uses procedural meshes for now).
- **Real-device testing** of the builder and Apple Pay / Google Pay on iPhone and mid-range Android.
- **ABN, GST registration, tax-invoice wording and legal review** of terms, privacy and refund policies
  (PROJECT_PLAN §20).
- Web Sentry SDK (not installed; the API reports to Sentry when `SENTRY_DSN` is set).

See [DEPLOYMENT.md](DEPLOYMENT.md) for hosting, DNS and the full environment-variable checklist.
