// The visitor's blue location dot on the map (added 2026-12-08). Pure helpers
// only: the position is read in the browser, drawn, and never stored or sent
// (Philippine Data Privacy Act), so nothing here touches storage or analytics.

/** A live reading from watchPosition, trimmed to what the dot draws. */
export interface LocationFix {
  lat: number;
  lng: number;
  /** Metres, 95% confidence radius; null when the reading didn't say. */
  accuracy: number | null;
  /** Degrees clockwise from true north; null when standing still or unknown. */
  heading: number | null;
}

/** Earth's equatorial circumference in metres (Web Mercator). */
const EARTH_CIRCUMFERENCE = 40_075_016.686;

/**
 * Ground metres one screen pixel covers at this latitude and zoom.
 * MapLibre's zoom levels use 512 px tiles; Google's use 256 px tiles.
 */
export function metersPerPixel(lat: number, zoom: number, tileSize: 256 | 512): number {
  return (EARTH_CIRCUMFERENCE * Math.cos((lat * Math.PI) / 180)) / (tileSize * 2 ** zoom);
}

/** Never smaller than the dot itself, never bigger than a phone screen is tall. */
export const ACCURACY_MIN_PX = 12;
export const ACCURACY_MAX_PX = 900;

/**
 * Radius in pixels of the soft accuracy circle; 0 hides it (no accuracy given,
 * or the circle would sit hidden under the dot anyway).
 */
export function accuracyRadiusPx(accuracy: number | null, lat: number, zoom: number, tileSize: 256 | 512): number {
  if (accuracy === null || !Number.isFinite(accuracy) || accuracy <= 0) return 0;
  const px = accuracy / metersPerPixel(lat, zoom, tileSize);
  if (px < ACCURACY_MIN_PX) return 0;
  return Math.min(px, ACCURACY_MAX_PX);
}

/**
 * The cone's on-screen angle: the travel heading minus however far the map is
 * turned. Null (no cone) when the browser gives no heading, which is the case
 * on computers and whenever a phone stands still.
 */
export function screenHeading(heading: number | null, mapBearing: number): number | null {
  if (heading === null || !Number.isFinite(heading)) return null;
  return (((heading - mapBearing) % 360) + 360) % 360;
}

/** Trims a browser reading; coordinates only, nothing else is kept. */
export function toFix(coords: Pick<GeolocationCoordinates, "latitude" | "longitude" | "accuracy" | "heading">): LocationFix {
  return {
    lat: coords.latitude,
    lng: coords.longitude,
    accuracy: Number.isFinite(coords.accuracy) ? coords.accuracy : null,
    heading: coords.heading !== null && Number.isFinite(coords.heading) ? coords.heading : null,
  };
}

/** GeolocationPositionError codes, so this file runs outside a browser too. */
const PERMISSION_DENIED = 1;
const POSITION_UNAVAILABLE = 2;

/**
 * The short message after a locate tap that found nothing. `code` is the
 * GeolocationPositionError code, or null when the browser has no location at all.
 */
export function locateErrorMessage(code: number | null): string {
  if (code === null) return "This browser can't share your location.";
  if (code === PERMISSION_DENIED) return "Location is off for Visita. Allow it in your browser settings to see where you are.";
  if (code === POSITION_UNAVAILABLE) return "Couldn't find your location right now. Try again in a moment.";
  return "Finding your location took too long. Try again in a moment.";
}
