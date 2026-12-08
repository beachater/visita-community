import type { Coords } from "../venue/distance";
import type { OsmCafe } from "./other-cafes";

// Browser side of the Google map (approved 2026-12-05): the key and Map ID
// built into the page, and the Worker routes for other cafes' details and routes.

/** The browser key and Map ID, or null when this build has no Google map. */
export function googleMapConfig(): { apiKey: string; mapId: string } | null {
  const apiKey = import.meta.env.PUBLIC_GOOGLE_MAPS_KEY?.trim();
  const mapId = import.meta.env.PUBLIC_GOOGLE_MAPS_MAP_ID?.trim();
  return apiKey && mapId ? { apiKey, mapId } : null;
}

/**
 * A cafe that isn't on Visita: on the Google map, its place id and where it
 * was tapped; on the regular map (2026-12-08), an OpenStreetMap cafe whose
 * details came with the list (`osm`), so nothing is fetched on tap.
 */
export type OtherCafe = { id: string; lat: number; lng: number; osm?: OsmCafe };

export type OtherCafeDetails = {
  id: string;
  isCafe: boolean;
  name: string;
  rating: number | null;
  ratingCount: number | null;
  openNow: boolean | null;
  closesAt: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  googleMapsUri: string | null;
  photo: { url: string; author: string | null; authorUri: string | null } | null;
};

export type TravelMode = "walk" | "drive";
export type RouteResult = { seconds: number; meters: number; path: Coords[] };

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${res.status}`);
  return (await res.json()) as T;
}

export function fetchOtherCafe(id: string, signal?: AbortSignal): Promise<OtherCafeDetails> {
  return getJson<OtherCafeDetails>(`/api/google-place?${new URLSearchParams({ id })}`, signal);
}

const point = (c: Coords) => `${c.lat.toFixed(6)},${c.lng.toFixed(6)}`;

export async function fetchRoute(from: Coords, to: Coords, mode: TravelMode, signal?: AbortSignal): Promise<RouteResult> {
  const r = await getJson<{ seconds: number; meters: number; polyline: string }>(
    `/api/route?${new URLSearchParams({ from: point(from), to: point(to), mode })}`,
    signal,
  );
  return { seconds: r.seconds, meters: r.meters, path: decodePolyline(r.polyline) };
}

/** Google's encoded polyline format (precision 5) to points. */
export function decodePolyline(encoded: string): Coords[] {
  const out: Coords[] = [];
  let i = 0;
  let lat = 0;
  let lng = 0;
  const next = () => {
    let result = 0;
    let shift = 0;
    let b: number;
    do {
      b = encoded.charCodeAt(i++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (i < encoded.length) {
    lat += next();
    lng += next();
    out.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return out;
}

/** "4 min", "12 min", "1 h 5 min". */
export function formatDuration(seconds: number): string {
  const min = Math.max(1, Math.round(seconds / 60));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** "350 m", "1.2 km". */
export function formatLength(meters: number): string {
  if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
  const km = meters / 1000;
  return `${km < 10 ? km.toFixed(1) : Math.round(km)} km`;
}

/** Walking is the default for short trips; anything longer starts as a drive. */
export const defaultMode = (meters: number): TravelMode => (meters <= 2000 ? "walk" : "drive");

/** "Open now · until 9 PM" style closing time, in Philippine time. */
export function closingTime(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Manila" }).replace(":00", "");
}
