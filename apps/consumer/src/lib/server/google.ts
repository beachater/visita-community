// Google Maps Platform calls made by the Worker with the server key (Places
// API (New) and Routes API). The key is a Worker secret and never reaches the
// browser. Field masks ask only for what we show: Google bills each request
// at the dearest field it returns (decided 2026-12-05).
//
// What we may keep (Google Maps Platform terms): place ids indefinitely,
// coordinates for at most 30 days. Names, ratings, hours and photos are only
// ever passed straight through to the visitor, never stored.

export type LatLng = { lat: number; lng: number };
export type Rect = { south: number; west: number; north: number; east: number };

const PLACES = "https://places.googleapis.com/v1";
const ROUTES = "https://routes.googleapis.com/directions/v2:computeRoutes";

export class GoogleError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function google<T>(url: string, key: string, fieldMask: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("x-goog-api-key", key);
  headers.set("x-goog-fieldmask", fieldMask);
  if (init.body) headers.set("content-type", "application/json");
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) throw new GoogleError(res.status, `Google ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()) as T;
}

// ---------------------------------------------------------------------------
// Collecting the other cafes: Text Search over a grid of rectangles.

/** Split a rectangle into n × n smaller ones. */
export function grid(r: Rect, n: number): Rect[] {
  const dLat = (r.north - r.south) / n;
  const dLng = (r.east - r.west) / n;
  const out: Rect[] = [];
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      out.push({ south: r.south + i * dLat, north: r.south + (i + 1) * dLat, west: r.west + j * dLng, east: r.west + (j + 1) * dLng });
  return out;
}

export type FoundPlace = { id: string; lat: number; lng: number };

type SearchResponse = { places?: { id?: string; location?: { latitude?: number; longitude?: number } }[]; nextPageToken?: string };

/** Google's place types for coffee places. */
export const CAFE_TYPES = ["cafe", "coffee_shop"] as const;

/** Text Search stops at 3 pages of 20; a full tile may be hiding more. */
const PAGE = 20;
const MAX_PAGES = 3;

/**
 * Every cafe in the area: id and location only. A tile that fills all three
 * pages is split in four and searched again, down to `maxDepth`. `budget`
 * caps the number of Google requests (the daily quota is 200).
 */
export async function collectCafes(
  area: Rect,
  key: string,
  { tilesPerSide = 3, maxDepth = 2, budget = 150, search = textSearch }: { tilesPerSide?: number; maxDepth?: number; budget?: number; search?: typeof textSearch } = {},
): Promise<{ places: FoundPlace[]; requests: number }> {
  const found = new Map<string, FoundPlace>();
  let requests = 0;

  const visit = async (tile: Rect, type: string, depth: number): Promise<void> => {
    let token: string | undefined;
    let count = 0;
    for (let page = 0; page < MAX_PAGES; page++) {
      if (requests >= budget) return;
      requests++;
      const res = await search(tile, type, key, token);
      for (const p of res.places ?? []) {
        const lat = p.location?.latitude;
        const lng = p.location?.longitude;
        if (!p.id || typeof lat !== "number" || typeof lng !== "number") continue;
        count++;
        if (inside(tile, { lat, lng })) found.set(p.id, { id: p.id, lat, lng });
      }
      token = res.nextPageToken;
      if (!token) break;
    }
    if (count >= PAGE * MAX_PAGES && depth < maxDepth) {
      for (const sub of grid(tile, 2)) await visit(sub, type, depth + 1);
    }
  };

  for (const type of CAFE_TYPES) for (const tile of grid(area, tilesPerSide)) await visit(tile, type, 0);
  return { places: [...found.values()], requests };
}

const inside = (r: Rect, p: LatLng) => p.lat >= r.south && p.lat <= r.north && p.lng >= r.west && p.lng <= r.east;

async function textSearch(tile: Rect, type: string, key: string, pageToken?: string): Promise<SearchResponse> {
  return google<SearchResponse>(`${PLACES}/places:searchText`, key, "places.id,places.location,nextPageToken", {
    method: "POST",
    body: JSON.stringify({
      textQuery: type === "coffee_shop" ? "coffee shop" : "cafe",
      includedType: type,
      strictTypeFiltering: true,
      pageSize: PAGE,
      locationRestriction: { rectangle: { low: { latitude: tile.south, longitude: tile.west }, high: { latitude: tile.north, longitude: tile.east } } },
      ...(pageToken ? { pageToken } : {}),
    }),
  });
}

// ---------------------------------------------------------------------------
// One other cafe, when a visitor taps its grey pin.

export type OtherCafeDetails = {
  id: string;
  name: string;
  rating: number | null;
  ratingCount: number | null;
  openNow: boolean | null;
  /** ISO time it next closes, when open. */
  closesAt: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  googleMapsUri: string | null;
  photo: { url: string; author: string | null; authorUri: string | null } | null;
};

type DetailsResponse = {
  id?: string;
  displayName?: { text?: string };
  rating?: number;
  userRatingCount?: number;
  currentOpeningHours?: { openNow?: boolean; nextCloseTime?: string };
  shortFormattedAddress?: string;
  location?: { latitude?: number; longitude?: number };
  googleMapsUri?: string;
  photos?: { name?: string; authorAttributions?: { displayName?: string; uri?: string }[] }[];
};

const DETAILS_FIELDS = [
  "id",
  "displayName",
  "rating",
  "userRatingCount",
  "currentOpeningHours.openNow",
  "currentOpeningHours.nextCloseTime",
  "shortFormattedAddress",
  "location",
  "googleMapsUri",
  "photos",
].join(",");

export const PLACE_ID = /^[A-Za-z0-9_-]{10,300}$/;

export async function placeDetails(id: string, key: string): Promise<OtherCafeDetails> {
  if (!PLACE_ID.test(id)) throw new GoogleError(400, "Not a place id.");
  const d = await google<DetailsResponse>(`${PLACES}/places/${id}?languageCode=en&regionCode=PH`, key, DETAILS_FIELDS);
  const first = d.photos?.[0];
  let photo: OtherCafeDetails["photo"] = null;
  if (first?.name) {
    // skipHttpRedirect returns a short-lived image URL that carries no key.
    const media = await fetch(`${PLACES}/${first.name}/media?maxWidthPx=640&skipHttpRedirect=true`, { headers: { "x-goog-api-key": key } })
      .then((r) => (r.ok ? (r.json() as Promise<{ photoUri?: string }>) : null))
      .catch(() => null);
    const author = first.authorAttributions?.[0];
    if (media?.photoUri) photo = { url: media.photoUri, author: author?.displayName ?? null, authorUri: author?.uri ?? null };
  }
  return {
    id: d.id ?? id,
    name: d.displayName?.text ?? "Cafe",
    rating: d.rating ?? null,
    ratingCount: d.userRatingCount ?? null,
    openNow: d.currentOpeningHours?.openNow ?? null,
    closesAt: d.currentOpeningHours?.nextCloseTime ?? null,
    address: d.shortFormattedAddress ?? null,
    lat: d.location?.latitude ?? null,
    lng: d.location?.longitude ?? null,
    googleMapsUri: d.googleMapsUri ?? null,
    photo,
  };
}

// ---------------------------------------------------------------------------
// A route drawn on the map.

export type TravelMode = "walk" | "drive";
export type Route = { seconds: number; meters: number; polyline: string };

type RoutesResponse = { routes?: { duration?: string; distanceMeters?: number; polyline?: { encodedPolyline?: string } }[] };

export async function computeRoute(from: LatLng, to: LatLng, mode: TravelMode, key: string): Promise<Route | null> {
  const point = (p: LatLng) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
  const res = await google<RoutesResponse>(ROUTES, key, "routes.duration,routes.distanceMeters,routes.polyline.encodedPolyline", {
    method: "POST",
    body: JSON.stringify({
      origin: point(from),
      destination: point(to),
      travelMode: mode === "walk" ? "WALK" : "DRIVE",
      // Without live traffic the request stays in the cheapest tier.
      ...(mode === "drive" ? { routingPreference: "TRAFFIC_UNAWARE" } : {}),
      languageCode: "en",
      units: "METRIC",
    }),
  });
  const r = res.routes?.[0];
  if (!r?.polyline?.encodedPolyline) return null;
  return { seconds: Number.parseInt(r.duration ?? "0", 10) || 0, meters: r.distanceMeters ?? 0, polyline: r.polyline.encodedPolyline };
}
