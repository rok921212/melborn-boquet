# Deploying bloom

## Quick start (first deploy)

1. **Neon**: Sydney project → copy the pooled URL (`DATABASE_URL`) and the direct URL (`DATABASE_URL_UNPOOLED`).
2. **Render**: New → Blueprint → this repo → fill every `sync: false` var (DB URLs, `WEB_ORIGIN`, `API_PUBLIC_URL`,
   `COOKIE_DOMAIN`, Stripe, Resend, `STORAGE_*`, `PLACES_API_KEY`). The first deploy runs migrations.
3. **Seed once** from your machine: `DATABASE_URL=<direct url> SEED_ADMIN_EMAIL=… SEED_ADMIN_PASSWORD=… pnpm db:seed`.
4. **Vercel**: import repo, Root Directory `apps/web`, region `syd1`, set the `NEXT_PUBLIC_*` vars (§7).
5. **R2** bucket + token + CORS + `assets.` domain (§4); **DNS** `www`/`api`/`assets` + Resend records (§5).
6. **Stripe** webhook → `https://api.<domain>/v1/webhooks/stripe`, secret into Render; add payment method domain (§6).
7. Check `curl https://api.<domain>/health` → `{"ok":true}`, then run the smoke test in §8.

Details for each step follow.

Production layout (PROJECT_PLAN §18):

| Part | Host | Notes |
|---|---|---|
| Web (Next.js 16) | **Vercel** | Functions region `syd1` (Sydney) |
| API (Express 5) | **Render** (`render.yaml`) / Railway / Fly.io / VPS | Health check `GET /health` (also pings the DB) |
| Database | **Neon** or **Supabase** Postgres, `ap-southeast-2` (Sydney) | Daily backups + point-in-time restore |
| Files | **Cloudflare R2** (S3 API) + custom domain as CDN | Product photos, builder thumbnails, `.glb` models |
| DNS | **Cloudflare** | `www.` → Vercel, `api.` → API host, `assets.` → R2 |

Everything runs on one parent domain (e.g. `bloom.com.au`) so the API's `bloom_session` cookie can be
shared: `www.bloom.com.au` (web) calls `api.bloom.com.au` with `credentials: "include"`, and the API sets the
cookie with `Domain=.bloom.com.au` (`COOKIE_DOMAIN`), `Secure`, `HttpOnly`, `SameSite=Lax`.

> **Region note:** Render and Railway have no Sydney region (closest: Singapore, ~90 ms). That's fine for v1. If
> you want the API next to the Sydney database, run the same build/start commands on Fly.io (`syd`) or a Sydney
> VPS (e.g. Lightsail `ap-southeast-2`). Keep the API and database in the same region where possible.

## Environments

| | Web | API | Stripe | Database |
|---|---|---|---|---|
| local | `localhost:3000` | `localhost:4000` | none (dev payment mode) or test keys | local Postgres (`pnpm db:start` / Docker) |
| **staging** | `staging.bloom.com.au` (Vercel preview/branch) | `api-staging.bloom.com.au` | **test mode** keys | separate Neon branch / Supabase project |
| **production** | `www.bloom.com.au` | `api.bloom.com.au` | **live mode** keys | production database |

Never share a database or Stripe mode between staging and production. Staging uses `COOKIE_DOMAIN=.bloom.com.au`
only if staging hosts are under the same parent; otherwise use a separate staging domain.

Dev payment mode (no `STRIPE_SECRET_KEY`) is **disabled when `NODE_ENV=production`**, and the API refuses to
start in production without `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `RESEND_API_KEY`.

## 1. Database (Neon / Supabase)

1. Create a project in `ap-southeast-2` (Sydney). Enable daily backups / PITR.
2. Use the **pooled** connection string with `sslmode=require` as `DATABASE_URL` for the API.
3. Migrations run on every API release (`prisma migrate deploy`, see below). Never run `prisma migrate dev`
   against staging or production.
4. First deploy only: seed the shop with the admin account and starter catalogue:
   ```bash
   DATABASE_URL=… SEED_ADMIN_EMAIL=owner@bloom.com.au SEED_ADMIN_PASSWORD='long-random' pnpm db:seed
   ```
   Then log in at `/admin`, change the sample products and set the business details under **Settings**.

## 2. API (Render)

`render.yaml` at the repo root is a Render Blueprint (**New → Blueprint** → pick the repo). It:

- builds with `pnpm install --frozen-lockfile && pnpm --filter @bloom/api build` (tsup bundles `@bloom/shared`),
- runs **`prisma migrate deploy` as the pre-deploy command** on every release (a failed migration stops the deploy),
- starts with `pnpm --filter @bloom/api start` (`node dist/index.js`),
- uses `/health` as the health check.

Railway/Fly/VPS: same three commands — build, `pnpm --filter @bloom/api exec prisma migrate deploy` as the release
step, then start. Put the API behind HTTPS; `trust proxy` is already set to 1 hop.

Background jobs (cancel unpaid orders after 2 h, daily low-stock email) run in-process when `RUN_JOBS=true`.
The low-stock email claims its run in the DB so two instances won't double-send, but if you scale out you can set
`RUN_JOBS=false` on all but one instance.

## 3. Web (Vercel)

1. Import the repo, **Root Directory** `apps/web`, framework Next.js. Vercel detects pnpm workspaces.
2. Settings → Functions → Region: **Sydney (syd1)**.
3. Set the env vars below for Production and Preview (Preview → staging API + Stripe test key).
4. Domains: add `www.bloom.com.au` (primary) and redirect the apex `bloom.com.au` → `www`.

## 4. Files (Cloudflare R2 + CDN)

1. Create bucket `bloom-assets`. Create an R2 API token (Object Read & Write, this bucket only) →
   `STORAGE_ACCESS_KEY` / `STORAGE_SECRET_KEY`; `STORAGE_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com`,
   `STORAGE_REGION=auto`.
2. Connect custom domain `assets.bloom.com.au` to the bucket → `STORAGE_PUBLIC_URL` (API) and
   `NEXT_PUBLIC_ASSETS_URL` (web). Objects are uploaded with `Cache-Control: public, max-age=31536000, immutable`
   (keys are random, so they never change); add a Cloudflare cache rule "cache everything" for `assets.`.
3. Bucket **CORS** (the admin uploads straight from the browser with a signed PUT URL):
   ```json
   [{ "AllowedOrigins": ["https://www.bloom.com.au", "https://staging.bloom.com.au"],
      "AllowedMethods": ["PUT", "GET"], "AllowedHeaders": ["content-type"], "MaxAgeSeconds": 3600 }]
   ```
4. Builder `.glb` models: run them through `assets-pipeline/` (Draco/meshopt + resized textures) before uploading;
   aim for < 1 MB each.

Without `STORAGE_BUCKET` the API stores files on local disk under `apps/api/uploads` and serves them at `/uploads` —
fine locally, **not** on Render (the disk is wiped on each deploy).

## 5. DNS (Cloudflare)

| Record | Target | Proxy |
|---|---|---|
| `www` CNAME | `cname.vercel-dns.com` | DNS only (Vercel issues the cert) |
| `@` | Vercel apex A record / redirect to `www` | DNS only |
| `api` CNAME | `bloom-api.onrender.com` (or Fly/VPS host) | DNS only or proxied (Full (strict) SSL) |
| `assets` | R2 custom domain (added from the R2 dashboard) | proxied |

Also add the Resend DNS records (SPF, DKIM, DMARC) for the sending domain.

## 6. Stripe

1. Dashboard → Developers → Webhooks → **Add endpoint** `https://api.bloom.com.au/v1/webhooks/stripe`, events:
   `payment_intent.succeeded`, `payment_intent.payment_failed`, `charge.refunded`, `charge.dispute.created`.
   Copy the signing secret → `STRIPE_WEBHOOK_SECRET`. Make a separate endpoint (and secret) for staging in test mode.
2. Payment methods: enable cards, Apple Pay, Google Pay (and Link) for AUD.
3. **Apple Pay domain verification:** Settings → Payment method domains → add `www.bloom.com.au` (and the staging
   domain). Stripe hosts the verification file; if asked to self-host it, put
   `apple-developer-merchantid-domain-association` in `apps/web/public/.well-known/`.
4. Local webhook testing:
   ```bash
   stripe login
   stripe listen --forward-to localhost:4000/v1/webhooks/stripe   # prints whsec_… → STRIPE_WEBHOOK_SECRET in apps/api/.env
   stripe trigger payment_intent.succeeded
   ```
5. Test cards (staging): `4242 4242 4242 4242` (success), `4000 0000 0000 9995` (declined), any future expiry/CVC.

## 7. Environment variable checklist

### API (`apps/api`, validated at startup by `src/lib/env.ts`)

| Variable | Required | Example / notes |
|---|---|---|
| `NODE_ENV` | yes | `production` (disables dev payment mode, enables `Secure` cookies) |
| `PORT` | no | `4000` (Render sets `PORT` itself) |
| `DATABASE_URL` | **yes** | `postgresql://…/bloom?sslmode=require` (Neon: the **pooled** URL) |
| `DATABASE_URL_UNPOOLED` | Neon | Neon **direct** URL; used only by `prisma migrate deploy` (PgBouncer breaks Prisma Migrate) |
| `WEB_ORIGIN` | **yes** | `https://www.bloom.com.au` — CORS + origin check + email links |
| `API_PUBLIC_URL` | prod | `https://api.bloom.com.au` (local-disk upload URLs; default `http://localhost:4000`) |
| `SESSION_SECRET` | **yes** | ≥ 16 chars, random (`openssl rand -hex 32`) |
| `BUSINESS_TIMEZONE` | no | `Australia/Melbourne` |
| `COOKIE_DOMAIN` | prod | `.bloom.com.au` |
| `STRIPE_SECRET_KEY` | **prod** | `sk_live_…` (staging `sk_test_…`). Unset ⇒ dev payment mode (non-production only) |
| `STRIPE_WEBHOOK_SECRET` | **prod** | `whsec_…` |
| `RESEND_API_KEY` | **prod** | `re_…`. Unset ⇒ emails are logged, not sent |
| `EMAIL_FROM` | no | `Bloom <orders@bloom.com.au>` (domain verified in Resend) |
| `SHOP_EMAIL` | no | where new-order / low-stock alerts go (admin Settings → Shop email overrides) |
| `STORAGE_BUCKET` | prod | `bloom-assets`. Unset ⇒ local disk |
| `STORAGE_ACCESS_KEY` / `STORAGE_SECRET_KEY` | with bucket | R2 API token |
| `STORAGE_ENDPOINT` | with R2 | `https://<account>.r2.cloudflarestorage.com` |
| `STORAGE_REGION` | no | `auto` for R2 |
| `STORAGE_PUBLIC_URL` | with bucket | `https://assets.bloom.com.au` |
| `SENTRY_DSN` | no | error reporting |
| `RUN_JOBS` | no | `true` (default) / `false` on extra instances and in tests |
| `RATE_LIMIT_DISABLED` | no | `false`; `true` only for E2E/k6 against non-production |
| `PLACES_API_KEY` | **yes in production** | Google Places API (New), server-only; restrict the key to the Places API. Without it production returns 503 for address lookup (dev uses a mock) |
| `GEOCODE_CACHE_TTL_DAYS` | no | `30` |
| `PIN_RETENTION_DAYS` | no | `90` — exact drop-off pins are cleared this long after delivery |

Seed only (not read by the running API): `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_SHOP_EMAIL`.

### Web (`apps/web`, Vercel)

| Variable | Example |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://api.bloom.com.au/v1` |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | `pk_live_…` (Preview: `pk_test_…`) |
| `NEXT_PUBLIC_ASSETS_URL` | `https://assets.bloom.com.au` |
| `NEXT_PUBLIC_SITE_URL` | `https://www.bloom.com.au` (metadata, sitemap, robots) |
| `NEXT_PUBLIC_SENTRY_DSN` | optional |
| `NEXT_PUBLIC_PLAUSIBLE_DOMAIN` | optional, enables analytics |
| `NEXT_PUBLIC_ABN` | optional footer fallback |
| `NEXT_PUBLIC_MAP_STYLE_URL` | **required in production**, e.g. `https://api.maptiler.com/maps/streets-v2/style.json?key=…` (restrict the key to your domains). Dev falls back to OSM raster tiles |
| `NEXT_PUBLIC_BUILDER_GLB` | `1` once real `.glb` flower models are uploaded |
| `NEXT_PUBLIC_BUILDER_HDRI_URL` | optional studio HDRI for the High quality tier (otherwise a procedural studio light rig) |
| `CSP_MODE` | `enforce` (production default) / `report-only` (dev default) / `off` |
| `CSP_EXTRA_ORIGINS` | extra hosts to allow, e.g. an assets CDN |

`NEXT_PUBLIC_*` values are baked in at build time — redeploy the web app after changing them.

### Delivery zone shapes (ABS postal areas)

The seeded zone polygons are rough hand-drawn approximations. To use official boundaries:

1. Download **Postal Areas (POA) — ASGS Edition 3, 2021** from the
   [ABS digital boundary files](https://www.abs.gov.au/statistics/standards/australian-statistical-geography-standard-asgs-edition-3/jul2021-jun2026/access-and-downloads/digital-boundary-files).
2. Convert to WGS84 GeoJSON, Victorian postcodes only:
   `ogr2ogr -f GeoJSON -t_srs EPSG:4326 -where "POA_CODE21 >= '3000' AND POA_CODE21 <= '3999'" poa-vic-raw.geojson POA_2021_AUST_GDA2020.shp`
   (or `mapshaper … -proj wgs84 -o format=geojson`).
3. `pnpm --filter @bloom/api exec tsx scripts/import-abs-poa.ts path/to/poa-vic-raw.geojson` → writes
   `apps/api/data/poa-vic.geojson` (commit it; the API reads it relative to `apps/api`, so run the API from that directory).
4. Admin → Delivery → zone → **Import from postcodes**, then fine-tune the shape in the editor.

Attribution when these shapes are used: *Source: Australian Bureau of Statistics, Postal Areas (ASGS Edition 3), 2021, CC BY 4.0.*

### Realistic flower assets

See `docs/ASSET_SPEC.md` (what to commission or scan, licence checklist) and `assets-pipeline/README.md`
(LODs, KTX2 — needs KTX-Software `toktx` — and the budget check). Serve `.glb`/`.ktx2` from R2/CDN with CORS for the web origin.

## 8. Release checklist

CI (`.github/workflows/ci.yml`) runs lint → typecheck → unit + API tests → build, then Playwright E2E against a
fresh seeded Postgres in dev payment mode. On merge to `main`:

1. Render builds the API, runs `prisma migrate deploy`, health-checks `/health`, then switches traffic.
2. Vercel builds and deploys the web app.
3. Smoke test production: home → shop → product → cart → checkout page loads with the Stripe Payment Element;
   `/admin` loads for the owner; `curl https://api.bloom.com.au/health` → `{"ok":true}`.

Migrations must be backwards compatible with the previous API version (add columns as nullable/defaulted first,
remove later), because the old API keeps serving until the new one is healthy.

Before a peak day (Valentine's, Mother's Day): run `load/checkout.k6.js` against **staging**, add a Peak day in
admin → Delivery with extra capacity, and check stock levels.

## 9. Go-live items that can't be done in code

- Real Stripe live keys, business verification and payout bank account.
- Resend account + verified sending domain (SPF/DKIM/DMARC).
- R2 bucket, token, CORS and custom domain.
- Real `.glb` flower and template models (the builder currently uses procedural meshes).
- Testing the builder and Apple Pay / Google Pay on real phones (mid-range Android + iPhone).
- ABN, GST registration (required once turnover ≥ $75k), tax-invoice wording, privacy policy / terms reviewed
  by a professional (see PROJECT_PLAN §20).
