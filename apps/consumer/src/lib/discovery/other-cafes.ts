import type { WeeklyHours } from "@visita/shared-types";
import { parseOsmHours } from "./osm-hours";

// Other cafes on the regular map (approved 2026-12-08): cafes not on Visita
// yet, from OpenStreetMap through Geoapify. An admin refreshes the list
// (osm_cafes); visitors read it from /api/other-cafes.json, edge-cached like
// the venue list. Nobody's browser calls Geoapify. The Google map keeps
// Google's own cafes instead: the source follows the map, never both.

/** One cafe as the map and its card need it. */
export interface OsmCafe {
  /** "node/123": the OpenStreetMap object. */
  id: string;
  name: string;
  lat: number;
  lng: number;
  address: string | null;
  /** Read from OSM's opening_hours; null when missing or not understood. */
  hours: WeeklyHours | null;
}

/** Shape of GET /api/other-cafes.json. */
export interface OtherCafesPayload {
  generatedAt: string;
  cafes: OsmCafe[];
}

/** An osm_cafes row as the public API reads it. */
export interface OsmCafeRow {
  osm_ref: string;
  name: string;
  lat: number;
  lng: number;
  address: string | null;
  opening_hours: string | null;
}

export function toOsmCafe(row: OsmCafeRow): OsmCafe {
  return { id: row.osm_ref, name: row.name, lat: row.lat, lng: row.lng, address: row.address, hours: parseOsmHours(row.opening_hours) };
}

/** Credit links: OpenStreetMap's data licence (ODbL) and Geoapify's free plan both require them. */
export const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";
export const GEOAPIFY_URL = "https://www.geoapify.com/";

export async function fetchOsmCafes(signal?: AbortSignal): Promise<OsmCafe[]> {
  const res = await fetch("/api/other-cafes.json", { signal });
  if (!res.ok) throw new Error(`Couldn't load other cafes (${res.status}).`);
  return ((await res.json()) as OtherCafesPayload).cafes;
}
