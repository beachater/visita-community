// Validation for POST /api/demand ("I want to see inside"). Pure, so it's
// tested without a Worker.

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const DEVICE = /^[A-Za-z0-9_-]{16,64}$/;
/** An OpenStreetMap cafe's ref, as osm_cafes stores it (2026-12-09). */
const OSM_REF = /^(node|way|relation|geoapify)\/[A-Za-z0-9_-]+$/;

/** A Visita cafe (by slug) or an OpenStreetMap cafe (by ref), never both. */
export type DemandBody =
  | { ok: true; slug: string; deviceId: string }
  | { ok: true; osmRef: string; deviceId: string }
  | { ok: false; error: string };

export function parseDemandBody(body: unknown): DemandBody {
  if (!body || typeof body !== "object") return { ok: false, error: "Expected a JSON body." };
  const { slug, osmRef, deviceId } = body as Record<string, unknown>;
  if (typeof deviceId !== "string" || !DEVICE.test(deviceId)) return { ok: false, error: "Missing device id." };
  if (osmRef !== undefined && slug === undefined) {
    if (typeof osmRef !== "string" || osmRef.length > 320 || !OSM_REF.test(osmRef)) return { ok: false, error: "Unknown cafe." };
    return { ok: true, osmRef, deviceId };
  }
  if (typeof slug !== "string" || slug.length > 120 || !SLUG.test(slug)) return { ok: false, error: "Unknown cafe." };
  return { ok: true, slug, deviceId };
}

/** At most this many "I want to see inside" requests per network per cafe per day. */
export const DEMAND_PER_NETWORK_PER_DAY = 5;

/**
 * A one-way code for the requester's network, for one Manila day, keyed with a
 * server secret. It caps scripted requests from one network without storing
 * the address, and it can't link days together. Stored for two days.
 */
export async function networkKey(secret: string, ip: string, now: Date): Promise<string> {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(now);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${day}|${ip}`));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
