/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly PUBLIC_SUPABASE_URL?: string;
  readonly PUBLIC_SUPABASE_PUBLISHABLE_KEY?: string;
  /** R2 public base; `venues.splat_url` keys are resolved against it. */
  readonly PUBLIC_ASSETS_BASE_URL?: string;
  /** Google Maps Embed API key. Unset = no in-app directions, even with the admin setting on. */
  readonly PUBLIC_GOOGLE_MAPS_EMBED_KEY?: string;
  /** Google Maps browser key (Maps JavaScript + Embed, locked to our sites). Unset = today's map only. */
  readonly PUBLIC_GOOGLE_MAPS_KEY?: string;
  /** Google Maps Map ID; its cloud style hides Google's own shop and cafe icons. */
  readonly PUBLIC_GOOGLE_MAPS_MAP_ID?: string;
  /** The owner and admin app, for "Claim your cafe". Empty = /contact. */
  readonly PUBLIC_OWNER_APP_URL?: string;
}

// Wrangler cannot infer deployed secrets from wrangler.jsonc during CI type
// generation. This binding is provisioned as a Worker secret, not a var.
declare namespace Cloudflare {
  interface Env {
    SUPABASE_SECRET_KEY: string;
    /** Places API (New) + Routes API. Unset = no other cafes and no drawn routes. */
    GOOGLE_MAPS_SERVER_KEY?: string;
  }
}

declare namespace App {
  interface Locals {
    /** Signed-in user, populated by middleware. Null when signed out. */
    user: { id: string; email: string | null } | null;
    /** Supabase acting as the visitor (RLS applies). Null when prerendering or unconfigured. */
    supabase: import("./lib/auth/supabase-server").ServerSupabase | null;
  }
}
