// Platform settings an admin flips in the admin app (platform_settings, one
// row, publicly readable). Read in the browser on each page load so a change
// applies without a rebuild. Anything going wrong reads as "all switches off",
// which is always today's behaviour.

export interface PlatformSettings {
  /** "Get directions" shows the route inside Visita instead of handing off. */
  inAppDirections: boolean;
  /** The visitor map runs on Google Maps (approved 2026-12-05). */
  googleMaps: boolean;
  /**
   * Cafes not on Visita yet. The source follows the map (2026-12-08): Google's
   * own cafe icons on the Google map, OpenStreetMap cafes on the regular map.
   */
  otherCafes: boolean;
  /** Buildings rise in 3D when zoomed in close, on the standard map (2026-12-08). */
  buildings3d: boolean;
}

export const DEFAULT_SETTINGS: PlatformSettings = { inAppDirections: false, googleMaps: false, otherCafes: false, buildings3d: false };

/** Turn the REST response into settings; anything unexpected is the default. */
export function parseSettings(rows: unknown): PlatformSettings {
  const row = Array.isArray(rows) ? rows[0] : null;
  if (!row || typeof row !== "object") return DEFAULT_SETTINGS;
  const r = row as Record<string, unknown>;
  return {
    inAppDirections: r.in_app_directions === true,
    googleMaps: r.google_maps === true,
    // No longer tied to Google (2026-12-08): the map picks the source, and
    // Google's place data still only ever shows on the Google map.
    otherCafes: r.other_cafes === true,
    buildings3d: r.buildings_3d === true,
  };
}

/**
 * Local preview: on localhost, ?map=google turns the Google map, other cafes
 * and directions on the map on for this page load, whatever the admin
 * settings say, so the Google version can be checked before the switches are
 * flipped. Never in production.
 */
export function withDevOverride(s: PlatformSettings, search: string, dev: boolean): PlatformSettings {
  if (!dev) return s;
  const q = new URLSearchParams(search);
  // ?buildings=3d previews 3D buildings on the standard map.
  if (q.get("buildings") === "3d") s = { ...s, buildings3d: true };
  if (q.get("map") !== "google") return s;
  return { ...s, googleMaps: true, otherCafes: true, inAppDirections: true };
}

let pending: Promise<PlatformSettings> | null = null;

/** The settings, fetched once per page load and shared by every caller. */
export function loadPlatformSettings(): Promise<PlatformSettings> {
  pending ??= fetchSettings().then((s) =>
    typeof location === "undefined" ? s : withDevOverride(s, location.search, import.meta.env.DEV),
  );
  return pending;
}

async function fetchSettings(): Promise<PlatformSettings> {
  const url = import.meta.env.PUBLIC_SUPABASE_URL;
  const key = import.meta.env.PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return DEFAULT_SETTINGS;
  try {
    // select=* so a switch the database doesn't have yet simply reads as off.
    const res = await fetch(`${url}/rest/v1/platform_settings?select=*&limit=1`, { headers: { apikey: key } });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    return parseSettings(await res.json());
  } catch (err) {
    console.warn("[settings] couldn't load platform settings; using defaults", err);
    return DEFAULT_SETTINGS;
  }
}
