// Other cafes on the regular map (approved 2026-12-08): the pure parts of
// "Refresh now". The admin Worker asks Geoapify Places for cafes in
// Cagayan de Oro (OpenStreetMap data), keeps the coffee and tea shops, leaves
// out the ones already on Visita, and stores the rest in osm_cafes. Shared by
// the Worker and its tests, so nothing here touches the network.

/** The basemap extract's box (CDO_BOUNDS on the visitor map), as Geoapify's rect filter. */
export const CDO_RECT = "rect:124.38,8.22,124.88,8.65";

/** Geoapify returns at most 500 places a page; CDO has about 100 cafes. */
export const PAGE_SIZE = 500;
/** A runaway guard: never more than this many pages in one refresh. */
export const MAX_PAGES = 4;

/** The admin Worker's route; shared so the path is defined once. */
export const OSM_REFRESH_PATH = "/api/other-cafes/refresh";

/** Geoapify Places, every cafe in the box. The key is added by the Worker. */
export function placesUrl(offset = 0): URL {
  const url = new URL("https://api.geoapify.com/v2/places");
  url.searchParams.set("categories", "catering.cafe");
  url.searchParams.set("filter", CDO_RECT);
  url.searchParams.set("limit", String(PAGE_SIZE));
  if (offset) url.searchParams.set("offset", String(offset));
  url.searchParams.set("lang", "en");
  return url;
}

/** One row for osm_cafes (see the 20261208000200 migration). */
export interface OsmCafeRow {
  osm_ref: string;
  name: string;
  lat: number;
  lng: number;
  address: string | null;
  opening_hours: string | null;
  kind: string | null;
}

// Coffee and tea shops only (owner, 2026-12-08). A cafe with no subtype is a
// plain cafe and stays; bubble tea counts as a tea shop. Dessert places that
// Geoapify also files under catering.cafe (ice cream, donuts, waffles, crepes,
// cake, frozen yogurt, dessert) are left out unless they're also tagged as
// coffee or tea.
const KEEP = new Set(["coffee", "coffee_shop", "tea", "bubble_tea"]);

/** The cafe's subtype to store, or null when it isn't a coffee or tea shop. */
export function cafeKind(categories: unknown): string | null {
  if (!Array.isArray(categories)) return null;
  const cats = categories.filter((c): c is string => typeof c === "string");
  if (!cats.some((c) => c === "catering.cafe" || c.startsWith("catering.cafe."))) return null;
  const subtypes = cats.filter((c) => c.startsWith("catering.cafe.")).map((c) => c.slice("catering.cafe.".length));
  if (!subtypes.length) return "cafe";
  return subtypes.find((s) => KEEP.has(s)) ?? null;
}

const OSM_TYPES: Record<string, string> = { n: "node", node: "node", w: "way", way: "way", r: "relation", relation: "relation" };

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim().replace(/\s+/g, " ");
  return t ? t.slice(0, max) : null;
};
const finite = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

// "Name, Street, Cagayan de Oro, 9000 Misamis Oriental, Philippines": the card
// already shows the name and everyone here knows the country.
function addressOf(p: Record<string, unknown>, name: string): string | null {
  const line1 = text(p.address_line1, 300);
  const line2 = text(p.address_line2, 300);
  let address = line1 && line1 !== name ? [line1, line2].filter(Boolean).join(", ") : line2;
  address ??= text(p.formatted, 300);
  if (!address) return null;
  if (address.startsWith(`${name}, `)) address = address.slice(name.length + 2);
  address = address.replace(/,\s*Philippines$/i, "").trim();
  return address && address !== name ? address.slice(0, 300) : null;
}

/**
 * Geoapify's Places answer (GeoJSON) to rows. Unnamed places, ones outside
 * the box and non-coffee/tea cafes are skipped; the same OSM place twice is
 * kept once. Field names follow Geoapify's docs; OSM's own tags come from
 * datasource.raw where Geoapify passes them through.
 */
export function parsePlaces(body: unknown): OsmCafeRow[] {
  const features = (body as { features?: unknown } | null)?.features;
  if (!Array.isArray(features)) return [];
  const rows = new Map<string, OsmCafeRow>();
  for (const f of features) {
    const p = (f as { properties?: unknown } | null)?.properties as Record<string, unknown> | undefined;
    if (!p || typeof p !== "object") continue;
    const raw = ((p.datasource as { raw?: unknown } | undefined)?.raw ?? {}) as Record<string, unknown>;
    const name = text(p.name, 200) ?? text(raw.name, 200);
    if (!name) continue;
    const coords = (f as { geometry?: { coordinates?: unknown } }).geometry?.coordinates;
    const lat = finite(p.lat) ?? (Array.isArray(coords) ? finite(coords[1]) : null);
    const lng = finite(p.lon) ?? (Array.isArray(coords) ? finite(coords[0]) : null);
    if (lat === null || lng === null || lat < 8.22 || lat > 8.65 || lng < 124.38 || lng > 124.88) continue;
    const kind = cafeKind(p.categories);
    if (!kind) continue;

    const osmType = OSM_TYPES[String(raw.osm_type ?? "")];
    const osmId = typeof raw.osm_id === "number" || typeof raw.osm_id === "string" ? String(raw.osm_id).replace(/^-/, "") : "";
    const placeId = typeof p.place_id === "string" ? p.place_id.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 300) : "";
    const osm_ref = osmType && /^\d+$/.test(osmId) ? `${osmType}/${osmId}` : placeId ? `geoapify/${placeId}` : null;
    if (!osm_ref || rows.has(osm_ref)) continue;

    rows.set(osm_ref, {
      osm_ref,
      name,
      lat,
      lng,
      address: addressOf(p, name),
      opening_hours: text(p.opening_hours, 500) ?? text(raw.opening_hours, 500),
      kind,
    });
  }
  return [...rows.values()];
}

// ---------- leaving out cafes already on Visita ----------

/** A Visita venue as the dedupe needs it. */
export interface VenuePoint {
  name: string;
  lat: number | null;
  lng: number | null;
}

/** Metres between two points (haversine). */
export function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// Words that say "cafe" or "here" rather than which cafe: "Bo's Coffee" and
// "Bo's Cafe CDO" are both "bos".
const FILLER = new Set(["cafe", "coffee", "kape", "kapehan", "coffeeshop", "shop", "the", "and", "co", "cdo", "cagayan", "de", "oro", "city", "branch"]);

/** Lowercase words without accents, apostrophes, punctuation or filler words. */
export function nameWords(name: string): string[] {
  const words = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/&/g, " and ")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const kept = words.filter((w) => !FILLER.has(w));
  return kept.length ? kept : words;
}

/** Jaro-Winkler similarity, 0 (nothing alike) to 1 (the same). */
export function jaroWinkler(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const window = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const aHit = new Array<boolean>(a.length).fill(false);
  const bHit = new Array<boolean>(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    for (let j = Math.max(0, i - window); j < Math.min(b.length, i + window + 1); j++) {
      if (bHit[j] || a[i] !== b[j]) continue;
      aHit[i] = bHit[j] = true;
      matches++;
      break;
    }
  }
  if (!matches) return 0;
  let k = 0;
  let swaps = 0;
  for (let i = 0; i < a.length; i++) {
    if (!aHit[i]) continue;
    while (!bHit[k]) k++;
    if (a[i] !== b[k]) swaps++;
    k++;
  }
  const jaro = (matches / a.length + matches / b.length + (matches - swaps / 2) / matches) / 3;
  let prefix = 0;
  while (prefix < 4 && a[prefix] === b[prefix]) prefix++;
  return jaro + prefix * 0.1 * (1 - jaro);
}

/** How alike two cafe names are, after dropping filler words. */
export function nameSimilarity(a: string, b: string): number {
  return jaroWinkler(nameWords(a).join(" "), nameWords(b).join(" "));
}

/**
 * Whether an OSM cafe is a Visita venue (plan 3.4, 2026-12-08). Any of:
 * within 60 m with names at least 0.75 alike; within 15 m sharing a name word;
 * or names 0.92 alike within 300 m (the pin was put somewhere else). Chains
 * have several branches, so a similar name alone never matches.
 */
export function isSameCafe(cafe: { name: string; lat: number; lng: number }, venue: VenuePoint): boolean {
  if (venue.lat === null || venue.lng === null) return false;
  const d = metresBetween(cafe, { lat: venue.lat, lng: venue.lng });
  if (d > 300) return false;
  const sim = nameSimilarity(cafe.name, venue.name);
  if (d <= 60 && sim >= 0.75) return true;
  if (d <= 15) {
    const words = new Set(nameWords(venue.name));
    if (nameWords(cafe.name).some((w) => words.has(w))) return true;
  }
  return sim >= 0.92;
}

/** Leaves out the cafes already on Visita; says how many that was. */
export function withoutVisitaCafes(cafes: OsmCafeRow[], venues: VenuePoint[]): { cafes: OsmCafeRow[]; matched: number } {
  const kept = cafes.filter((c) => !venues.some((v) => isSameCafe(c, v)));
  return { cafes: kept, matched: cafes.length - kept.length };
}
