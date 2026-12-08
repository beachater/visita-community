# Visita

Step inside with confidence. See `visita-prd-full.md` for the product and technical PRD.

## Layout

| Path | What | Stack |
|---|---|---|
| `apps/consumer` | Public app: map, venue pages, walkthrough, community | Astro + React islands, Cloudflare |
| `apps/admin` | Owner and admin app | Vite + React SPA on a Cloudflare Worker (static assets + `/api`) |
| `apps/embed` | Iframe walkthrough widget for venue websites | Static Vite + TypeScript, Cloudflare Pages |
| `packages/shared-types` | Generated Supabase types plus amenity/hours shapes | TypeScript |
| `packages/ui` | Shared UI kit (tokens, shadcn components, map) | React + Tailwind |
| `packages/splat` | Walkthrough controls shared by the consumer viewer and the embed | TypeScript + PlayCanvas |
| `packages/uploads` | Photo checks (type from bytes, size) and browser resizing | TypeScript |
| `supabase` | Migrations (schema + RLS), local config | Supabase CLI |

## Setup

Requirements: Node 22+, pnpm 10, Docker, Supabase CLI.

```sh
pnpm install
pnpm db:start           # local Supabase on ports 554xx (see supabase/config.toml)
cp apps/consumer/.env.example apps/consumer/.env
cp apps/admin/.env.example apps/admin/.env
# paste the Publishable key printed by db:start into both .env files
```

## Everyday commands

```sh
pnpm dev:consumer       # http://localhost:4321
pnpm dev:admin          # http://localhost:4322
pnpm dev:embed          # http://localhost:4323/?venue=<slug>

pnpm db:reset           # rebuild the local DB from migrations
pnpm db:types           # regenerate packages/shared-types/src/database.types.ts
pnpm db:test:rls        # RLS + validation smoke test (one transaction, rolled back)

# Load the client prototype's cafes for local testing (upserts on slug):
SUPABASE_SECRET_KEY=<Secret from `supabase status`> pnpm db:import-prototype <path/to/cafes.json>

pnpm typecheck
pnpm build
```

For a local end-to-end scan test, both apps must use the same local Supabase
project. Vite loads `apps/*/.env.development.local` over `apps/*/.env`; put the
local API URL and publishable key there when `.env` contains hosted values.
The consumer Worker's `apps/consumer/.dev.vars` must also use the local API URL
and the local secret key from `supabase status`. Restart both dev servers after
changing environment files. Publishing a scan does not publish its cafe listing.

Run `pnpm db:types` after every migration and commit the result.

## CI and deployment

Pull requests to `main` run app checks and local Supabase migration/RLS checks.
Pushing to `main` then applies hosted migrations and deploys both Cloudflare
Workers. One-time GitHub secrets, variables, and existing resource requirements
are listed in [docs/deployment.md](docs/deployment.md).

Cafe walkthrough drafts, entrance views, safe walking areas and tour stops are
set up in the admin app. See [docs/scan-setup.md](docs/scan-setup.md).

## Data rules worth knowing

- **Supabase is the backend; RLS is the access control.** Client-side guards are UX only.
- **Users never write points, badges, check-ins or referrals.** Those rows come
  from Cloudflare Workers (service role) or security definer RPCs, where the
  anti-farming rules live. `point_events` is an append-only ledger with an
  idempotency index on `(user_id, reason, source_id)`.
- **Admins are rows in `user_roles`**, never a column on `profiles`. Grant via SQL.
- **Amenities are configured in the database.** `amenity_definitions` lists each
  venue type's amenities (label, icon, value type, unit, filterable, position in
  the three-stat strip). Adding one is a row insert, not a deploy.
- **Each stored amenity is `{ label?, value? }`**: `label` is what the card shows
  ("7 inside, 2 outside"), `value` is what filters use (9). Unknown amenities are
  absent, never null. A trigger rejects undefined keys and wrong value types, and
  also validates `hours` and `menu`. Shapes are in `packages/shared-types/src/amenities.ts`.
- **Walkthroughs are PlayCanvas `.sog` only.**
- **No seed data.** Visita never shows anything that isn't real. Local test data comes
  from the client prototype's real cafes via `db:import-prototype`.

## Routes (consumer)

| Route | Mode |
|---|---|
| `/` (map hero + marketing), `/explore` (map only) | prerendered shell, map is a `client:only` island |
| `/cafe/[slug]`, `/api/venues.json` | rendered on request, edge-cached 5 min; reviews (incl. your own) are a server island |
| `/community`, `/community/badges`, `/for-cafes`, `/about`, `/contact`, `/faq`, `/privacy`, `/terms` | prerendered |
| `/saved` | prerendered shell; list from this device, merged with the account via `/api/saved` when signed in |
| `/me`, `/auth/login`, `/referrals`, `/vouchers`, `/check-in/[slug]`, `/cafe/[slug]/verify`, `/r/[code]` | server-rendered |
| `/auth/google` (POST), `/auth/callback`, `/auth/logout` (POST), `/api/saved`, `/api/reviews`, `/api/uploads/review-photo` (POST) | endpoints |

Sign-in is Google only (Supabase Auth, PKCE, cookies via `@supabase/ssr`). The
header account area is a server island, so page shells stay prerendered.

The walkthrough opens as an overlay inside the map island (the viewer is
lazy-loaded on demand) and pushes `/cafe/<slug>`, so every walkthrough has a
shareable URL whose direct visit gets correct link-preview tags.

## Rendering (consumer)

`output: 'server'`, and every page declares `export const prerender = true | false`.
Prerendered pages that need per-visitor or fast-changing content use server
islands (`server:defer`), so the shell stays cached.

Cafe pages and the map's venue list (`/api/venues.json`) render on request, so
publishing a venue or an owner's edit shows up without a rebuild. The middleware
skips the session for them (no Set-Cookie can reach a shared cache) and keeps a
copy in the Workers Cache API for 5 minutes (`s-maxage=300`, ignoring query
strings). The Cache API works on a custom domain such as visita.today; on
`*.workers.dev` every request renders fresh from Supabase. Unknown slugs get
the 404 page.

### Hosted Supabase (newer projects)

Hosted projects don't grant the `anon` role access to new tables by default,
though the local stack does, so local tests won't catch a missing grant. Any new
table signed-out visitors should read needs an explicit `grant select ... to
anon` in its migration (see `20261004000200_anon_read_grants.sql`).

## Embed widget

`apps/embed` is a static page that shows one published scan (preview first,
then full detail) and a "Powered by Visita" link to the cafe's listing. A cafe
adds it to its own site with:

```html
<iframe src="https://<embed host>/?venue=<slug>" title="3D walkthrough"
  allow="fullscreen" style="width:100%;aspect-ratio:16/9;border:0"></iframe>
```

It reads the venue from Supabase's public REST API with the publishable key
(RLS: published venues only) and loads scans from the consumer site's
`/assets` route, which sends `Access-Control-Allow-Origin: *`. Its public
settings are in `apps/embed/.env`. A `VITE_*` variable set in your shell
overrides that file, so unset any stray `VITE_SUPABASE_*` before running it.
`vite build` writes `dist/_headers` for Cloudflare Pages:
`frame-ancestors *` so any site can frame it, and a CSP that only allows
connections to Supabase and the assets origin.

To check it inside a third-party page locally:

```sh
pnpm dev:embed
python3 -m http.server 8090 -b 127.0.0.1 -d apps/embed/test
# open http://127.0.0.1:8090/host.html?venue=sonnys
```

CI type-checks and tests the embed but does not build or deploy it yet.

## Owner and admin app

`apps/admin` is a React SPA served by the `visita-admin` Worker. It talks to
Supabase directly as the signed-in person (Google only), so RLS decides what
they can see and do. Routes only send people to the right place:

| Who | Lands on |
|---|---|
| Admin | `/admin/approvals`: pending owner claims with proof, approve or reject with a note |
| Approved owner | `/venue/<id>` (or `/venues` when they own several) |
| Claimant | `/status`: pending or rejected claims and the reviewer's note |
| Anyone else | `/claim`: find the listing (or request a new one), role, contact number, proof |

Claims live in `venue_owners`; only `review_owner_claim()` changes their status,
only admins may call it, and nobody reviews their own claim. Proof photos are
stored in R2 under `owner-proofs/<claim id>/`, which the public site never
serves; the Worker's `/api/claims/<id>/proof` streams them to the claimant and
admins only.

Admins get four more areas: owner approvals, venues (create, edit every
field including amenities directly, publish, top pick, upload scans), the
amenity change queue, and review moderation (hide, unhide, remove a photo).
Scans upload through the Worker as R2 multipart uploads in 25 MB parts (no R2
API keys, no size ceiling); the Worker always issues a new version
(`splats/<slug>/v<n>.sog`, `v<n>-preview.sog`) and refuses a key that exists.
Making the preview is still the CLI step in `infra/r2/README.md`.

An approved owner's venue area has these tabs (admins can open them too):

| Tab | What changes | How |
|---|---|---|
| Overview | Occupancy: quiet / moderate / full, cleared after 3 hours | `set_occupancy()`; live on the cafe page and walkthrough via Realtime |
| Listing | Menu and hours, directly; verified amenities, by request | `owner_update_listing()` (menu and hours only); `amenity_change_requests`, approved with `review_amenity_change()` |
| Events | Events and promotions, with an optional photo | `venue_events`; photos under the public `events/<id>/` prefix via the Worker |
| Reviews | One public reply per review | `review_replies` |
| Analytics | Totals, peak hours, filters, demand before joining | `venue_stats()` |

Menu and hours edits reach the
public site within 5 minutes (the edge cache), with no rebuild. Occupancy,
events and replies load fresh on every visit.

Local setup: copy `apps/admin/.env.example` to `.env` and
`.dev.vars.example` to `.dev.vars`, then `pnpm dev:admin` (port 4322).

### Other cafes on the regular map (2026-12-08)

With Google Maps off and "Show other cafes" on, the visitor map shows cafes
that aren't on Visita yet from OpenStreetMap, fetched through Geoapify Places.
The source follows the map: the Google map keeps Google's own cafes.

- Admin › Settings › Map › **Refresh now** calls the admin Worker's
  `POST /api/other-cafes/refresh`, which asks Geoapify for every
  `catering.cafe` in the CDO box, keeps coffee and tea shops, leaves out
  cafes already on Visita (distance + name match) and replaces the
  `osm_cafes` list. Admins **Hide** wrong, closed or duplicate cafes there;
  hides survive refreshes.
- Visitors read `/api/other-cafes.json` on the consumer site (non-hidden
  rows, edge-cached for 5 minutes). No browser ever calls Geoapify.
- The key is the admin Worker secret `GEOAPIFY_API_KEY`: locally in
  `apps/admin/.dev.vars`, in production
  `npx wrangler secret put GEOAPIFY_API_KEY` from `apps/admin`. Without it,
  Refresh now says the key isn't set up. Under `pnpm dev:admin`, **Load
  sample cafes (local)** loads invented cafes (`osm-cafes-sample.ts`) so the
  flow can be tried without a key.
- Credit: "Info from OpenStreetMap · Powered by Geoapify" on the card, and
  "Powered by Geoapify" in the map credits next to OpenStreetMap's.

## Analytics

Owner analytics (PRD 4.4) are collected **only when the visitor chose "Allow
usage stats"** on the privacy notice (RA 10173):

- `apps/consumer/src/lib/analytics/track.ts` queues events (profile views,
  walkthrough opens, directions taps, search appearances, demand taps; active
  filters ride along on views and opens), batches them, and sends with
  `sendBeacon` when the page is hidden. Nothing is queued without consent,
  and a batch is dropped if consent is withdrawn before it's sent.
- `POST /api/track` refuses batches without the `consent: "usage"` marker,
  unknown event types and bad ids, rate-limits per IP (`TRACK_LIMITER`,
  60/min), keeps only published venues and known filter names, and stamps
  the server time. The session id is random per tab and never tied to an account.
- Raw events (`analytics_events`) have no client access. Owners and admins
  read totals through `venue_stats(venue, from, to)`; the owner app's
  Analytics tab charts them. A daily pg_cron job turns events older than 24
  months into daily totals (`analytics_daily`), as the privacy policy says.

## UI kit

- **Tokens:** `packages/ui/src/styles/tokens.css`. Every colour, font and radius
  is a CSS variable there. The values are **provisional** until the final
  UI/UX and branding arrive, and the rebrand is a change to that file only.
- **Shared components (`@visita/ui`):**
  - shadcn/ui primitives: `@visita/ui/button`, `sheet`, `dialog` and so on;
  - `@visita/ui/bottom-sheet`;
  - `cn()` from `@visita/ui/utils`.
  - Used by the consumer app and, from Task 6, the owner/admin app. Apps import
    `@visita/ui/tokens.css` and `@source` the package so Tailwind sees its
    classes.
- **Consumer-only kit (`apps/consumer/src/components/kit`):** zero-JS Astro
  pieces: the Scanned badge, status pill, glass panel, rating, map pin, page
  header, empty state and draft notice.
- **Rules:**
  - Brand rules come from `visita_brand_manual.md` (summarised in PRD §2).
  - Amber (`--verified`) is for where the eye must land: at most one call to
    action and one highlight per screen, usually the scanned-and-verified mark.
    Never amber text or large amber backgrounds; amber fills take navy text.
  - Playfair Display is for headlines only; DM Sans for everything else,
    including the tagline.
  - Touch targets are at least 44px.
- **Shell:** `SiteHeader` and `SiteFooter` are zero-JS Astro; the mobile menu is
  a native `<dialog>`. `BaseLayout chrome="bare"` drops them for full-screen
  views. `ConsentBanner` stores the RA 10173 choice, and analytics must check
  `hasUsageConsent()` from `src/lib/consent.ts`.
- **Review pages:** `/lab/ui` and `/lab/screen/<slug>` (noindex).

## Tests

`pnpm test` runs Vitest across the workspace. Tests live beside their code as
`*.test.ts`. Database rules are covered separately by `pnpm db:test:rls`.
