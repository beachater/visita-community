import { adminRest } from "./admin-rest";
import { collectCafes, type FoundPlace, type Rect } from "./google";

// The grey pins (approved 2026-12-05): cafes on Google that aren't on Visita
// yet. The list lives in other_cafes (place id + coordinates only, at most 30
// days old; see the migration). When it's older than REFRESH_AFTER_DAYS, the
// next visitor's request starts a fresh collection in the background; one
// Worker at a time, using the other_cafes_refresh row as a lock.

export const REFRESH_AFTER_DAYS = 25;
const MAX_AGE_DAYS = 30;
/** A collection that started longer ago than this is assumed to have died. */
const LOCK_MINUTES = 15;
/** Grey pins this close to a Visita cafe are that cafe. */
const SAME_PLACE_METERS = 30;

export type OtherCafe = { id: string; lat: number; lng: number };

const daysAgo = (days: number, now: Date) => new Date(now.getTime() - days * 86_400_000).toISOString();

/** Pins we may still show: coordinates younger than 30 days. */
export async function readOtherCafes(now = new Date()): Promise<{ cafes: OtherCafe[]; newest: string | null }> {
  const res = await adminRest(`other_cafes?select=place_id,lat,lng,fetched_at&fetched_at=gte.${daysAgo(MAX_AGE_DAYS, now)}&order=fetched_at.desc&limit=5000`);
  if (!res.ok) throw new Error(`other_cafes ${res.status}: ${await res.text()}`);
  const rows = (await res.json()) as { place_id: string; lat: number; lng: number; fetched_at: string }[];
  return { cafes: rows.map((r) => ({ id: r.place_id, lat: r.lat, lng: r.lng })), newest: rows[0]?.fetched_at ?? null };
}

export function needsRefresh(newest: string | null, now = new Date()): boolean {
  return !newest || newest < daysAgo(REFRESH_AFTER_DAYS, now);
}

/** Take the lock; false when another collection is running. */
async function lock(now: Date): Promise<boolean> {
  const stale = new Date(now.getTime() - LOCK_MINUTES * 60_000).toISOString();
  const res = await adminRest(
    `other_cafes_refresh?id=eq.true&or=(started_at.is.null,started_at.lt.${stale},finished_at.not.is.null)`,
    {
      method: "PATCH",
      headers: { prefer: "return=representation" },
      body: JSON.stringify({ started_at: now.toISOString(), finished_at: null, error: null }),
    },
  );
  return res.ok && ((await res.json()) as unknown[]).length === 1;
}

/** Collect every cafe in the area from Google and replace the stored list. */
export async function refreshOtherCafes(area: Rect, key: string, now = new Date()): Promise<number | null> {
  if (!(await lock(now))) return null;
  try {
    const { places } = await collectCafes(area, key);
    if (places.length) {
      const save = await adminRest("other_cafes?on_conflict=place_id", {
        method: "POST",
        headers: { prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify(places.map((p) => ({ place_id: p.id, lat: p.lat, lng: p.lng, fetched_at: now.toISOString() }))),
      });
      if (!save.ok) throw new Error(`save ${save.status}: ${await save.text()}`);
    }
    // Cafes Google no longer lists go (never on an empty result, which is more
    // likely an outage than every cafe closing).
    if (places.length) await adminRest(`other_cafes?fetched_at=lt.${now.toISOString()}`, { method: "DELETE" });
    await finish({ found: places.length, error: null });
    return places.length;
  } catch (err) {
    await finish({ found: 0, error: String(err).slice(0, 500) });
    throw err;
  }
}

async function finish(row: { found: number; error: string | null }) {
  await adminRest("other_cafes_refresh?id=eq.true", {
    method: "PATCH",
    headers: { prefer: "return=minimal" },
    body: JSON.stringify({ ...row, finished_at: new Date().toISOString() }),
  }).catch(() => undefined);
}

/** Drop grey pins that are a Visita cafe (same Google place, or right on top of one). */
export function withoutVisitaCafes(others: OtherCafe[], visita: { lat: number | null; lng: number | null; googlePlaceId: string | null }[]): OtherCafe[] {
  const ids = new Set(visita.map((v) => v.googlePlaceId).filter(Boolean));
  const spots = visita.filter((v): v is { lat: number; lng: number; googlePlaceId: string | null } => v.lat !== null && v.lng !== null);
  return others.filter((o) => !ids.has(o.id) && !spots.some((v) => meters(o, v) < SAME_PLACE_METERS));
}

/** Distance in metres; equirectangular is plenty at cafe scale. */
export function meters(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const x = (b.lng - a.lng) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}

export type { FoundPlace };
