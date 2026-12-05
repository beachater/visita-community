// Google Maps Platform calls made by the Worker with the server key (Places
// API (New) and Routes API). The key is a Worker secret and never reaches the
// browser. Field masks ask only for what we show: Google bills each request
// at the dearest field it returns (decided 2026-12-05).
//
// Nothing from Google is stored: a cafe's details and routes are passed
// straight through to the visitor (Google Maps Platform terms).

export type LatLng = { lat: number; lng: number };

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
// One other cafe, when a visitor taps Google's icon for it.

export type OtherCafeDetails = {
  id: string;
  /** Google files it as a coffee place. Other icons (a mall, a hospital) are tappable too, so the map checks. */
  isCafe: boolean;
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
  types?: string[];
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
  "types",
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

/** Google place types that count as a cafe. */
export const CAFE_TYPES = new Set(["cafe", "coffee_shop", "coffee_roastery", "coffee_stand", "tea_house", "cafeteria"]);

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
    isCafe: (d.types ?? []).some((t) => CAFE_TYPES.has(t)),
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
