import { CDO_CENTER } from "../discovery/map-style";
import type { LatLng } from "./google";

/** Farther than this from downtown isn't a Visita trip. */
export const MAX_KM_FROM_CDO = 60;

/** "lat,lng" near Cagayan de Oro, or null. */
export function parsePoint(value: string | null): LatLng | null {
  const m = value?.match(/^(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)$/);
  if (!m) return null;
  const p = { lat: Number(m[1]), lng: Number(m[2]) };
  return meters(p, { lat: CDO_CENTER[1], lng: CDO_CENTER[0] }) <= MAX_KM_FROM_CDO * 1000 ? p : null;
}

/** Distance in metres; equirectangular is plenty at city scale. */
export function meters(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const x = (b.lng - a.lng) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}
