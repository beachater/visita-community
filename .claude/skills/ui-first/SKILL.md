---
name: ui-first
description: Build an approved Visita feature's screens with sample data before any backend (no migrations, no API, no DB writes) so the user can try the feel on localhost first. Use when the user says "build the UI first", "UI first", "before we hook the backend", "let me test the feel", or approves a canvas design and wants it clickable before the real build.
---

# UI first, backend later

The user approves a design on the canvas artifact, then wants to click through it on localhost before anything real is built. Build only the screens, fed by sample data, hidden from the deployed site.

## Rules

- **No backend.** No migrations, no new API routes, no Supabase writes, no RLS changes. Don't touch the hosted DB (local dev uses it, so anything written is real).
- **Local dev only.** One flag per app: `export const <FEATURE>_PREVIEW = import.meta.env.DEV;` in `lib/<feature>/preview.ts`. Every new route, nav item, header badge and inserted section checks it. The built site must look exactly as before.
  - Astro page: `if (!FLAG) return Astro.rewrite("/404");`
  - React Router (admin): `{FLAG && <Route ... />}`
  - Nav: append items when the flag is on, don't edit the shared nav lists or their tests.
- **Sample data lives in one file**: the same `preview.ts`, typed the way the backend will return it (match existing tables/enums, e.g. `point_events.reason`). Components import from there only, so hooking the backend later means swapping that file's reads.
- **Interactions work locally**: buttons change component state (balance goes down, a code appears, a row is added) so the flow feels real. Saving says so: toast "Preview only: nothing was saved yet." Admin/owner pages show a short "UI preview" note.
- **Signed-out testing**: if a screen needs sign-in on the visitor site, also show it with `?demo` while the flag is on, so the user can view it without signing in.
- **Hand-offs across a reload** (e.g. a card after a form reloads the page): pass through `sessionStorage`, read and cleared on mount.
- Match the approved boards: same copy, order and states, phone and computer. Reuse `@visita/ui` (BottomSheet on phones, Dialog on computers, Switch, Input, Button) and existing tokens.

## Steps

1. Branch from `main`: `feature/<feature>-ui`.
2. Read the approved boards on the canvas (slug in memory) and the existing pages they change.
3. Write `preview.ts` (flag, types, sample data, small pure helpers) plus a vitest file for the helpers.
4. Build the components and wire them in behind the flag.
5. Check: `pnpm -r typecheck`, `pnpm test`, then open localhost:4321 (visitor) and :4322 (admin) at computer and phone widths (390px iframe trick works when the window won't resize). Admin needs the user's own Google sign-in: don't sign in for them, say which pages they need to check.
6. Tell the user the URLs to try (including `?demo`), what's sample data, and that nothing ships while the flag is DEV-only. Don't push until they say "ship it".

## Later: hooking the backend

Replace the sample reads in `preview.ts` with real queries/endpoints, add the migrations and RLS tests, then switch the flag to the real setting (e.g. a `platform_settings` column, off by default) or remove it.

Test it without touching the hosted DB (local dev normally points at it, and migrations only run there on merge):
- Start Docker Desktop, `npx supabase start`, `npx supabase migration up` (keeps local data; `db reset` wipes it).
- Add tests to `supabase/scripts/rls_smoke.sql` and run `pnpm db:test:rls`. It assumes default settings and no extra reviews/points in the local DB.
- For a click-through, copy each app's `.env.development.local.local-db` to `.env.development.local` and `.dev.vars.local-db` over `.dev.vars` (back the hosted one up first), restart both dev servers. Email sign-in is off locally, so make test users with the auth admin API and sign HS256 tokens with the local default JWT secret: the visitor site takes them as the `sb-127-auth-token` cookie (`base64-` + base64url JSON session), the admin app as that localStorage key (plain JSON).
- Afterwards: delete the test data, restore the env files, restart the servers, clear the cookie/localStorage.
- New enum values go in their own earlier migration. Types: add to `database.types.ts` by hand (CLI v3 output is a different format).
