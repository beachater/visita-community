import { readPublic } from "../public-data";

// Events in Cagayan de Oro (approved 2026-12-06, boards EvDesktop, EvDetail):
// every published cafe's current and upcoming events on one page, posted by
// the cafes from their workspace (venue_events). Times are Manila time.

export type EventKind = "music" | "promo" | "contest" | "community";
export const KIND_LABEL: Record<EventKind, string> = { music: "Music", promo: "Promo", contest: "Contest", community: "Community" };

export interface CityEvent {
  id: string;
  title: string;
  description: string | null;
  kind: EventKind;
  starts_at: string;
  ends_at: string;
  /** R2 key, served from /assets/. */
  photo_url: string | null;
  cafe: { slug: string; name: string; address: string | null; city: string; scanned: boolean };
}

interface EventRow {
  id: string;
  title: string;
  description: string | null;
  kind: string;
  starts_at: string;
  ends_at: string;
  photo_url: string | null;
  venues: { slug: string; name: string; address: string | null; city: string; splat_url: string | null } | null;
}

const SELECT = "id,title,description,kind,starts_at,ends_at,photo_url,venues!inner(slug,name,address,city,splat_url)";
const KINDS = new Set<string>(Object.keys(KIND_LABEL));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function toCityEvent(r: EventRow): CityEvent | null {
  if (!r.venues) return null;
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    kind: (KINDS.has(r.kind) ? r.kind : "community") as EventKind,
    starts_at: r.starts_at,
    ends_at: r.ends_at,
    photo_url: r.photo_url,
    cafe: { slug: r.venues.slug, name: r.venues.name, address: r.venues.address, city: r.venues.city, scanned: Boolean(r.venues.splat_url) },
  };
}

/** PostgREST path: published cafes' events that haven't ended and start within `days`, soonest first. */
export function cityEventsPath(now: Date, days = 60): string {
  const q = new URLSearchParams({
    select: SELECT,
    "venues.is_published": "eq.true",
    "venues.venue_type": "eq.cafe",
    ends_at: `gt.${now.toISOString()}`,
    starts_at: `lt.${new Date(now.getTime() + days * 86_400_000).toISOString()}`,
    order: "starts_at.asc",
    limit: "200",
  });
  return `venue_events?${q}`;
}

/** PostgREST path for one event, or null for an id that can't exist. */
export function cityEventPath(id: string): string | null {
  if (!UUID.test(id)) return null;
  const q = new URLSearchParams({ select: SELECT, id: `eq.${id}`, "venues.is_published": "eq.true", limit: "1" });
  return `venue_events?${q}`;
}

export async function loadCityEvents(now = new Date()): Promise<CityEvent[]> {
  const rows = await readPublic<EventRow>(cityEventsPath(now));
  return rows.map(toCityEvent).filter((e): e is CityEvent => e !== null);
}

export async function loadCityEvent(id: string): Promise<CityEvent | null> {
  const path = cityEventPath(id);
  if (!path) return null;
  const rows = await readPublic<EventRow>(path);
  return rows[0] ? toCityEvent(rows[0]) : null;
}

export type EventFilter = "week" | "weekend" | "month" | EventKind;

/** Manila weekday 0 (Sun) – 6 (Sat) and date key of `iso`. */
function manilaDay(iso: string): { dow: number; key: string } {
  const d = new Date(new Date(iso).getTime() + 8 * 3_600_000);
  return { dow: d.getUTCDay(), key: d.toISOString().slice(0, 10) };
}

/** The events a filter keeps: this week (next 7 days), this weekend (the coming Sat–Sun), next 30 days, or a kind. */
export function filterEvents(events: CityEvent[], filter: EventFilter, now = new Date()): CityEvent[] {
  const live = events.filter((e) => new Date(e.ends_at) > now);
  const within = (days: number) => live.filter((e) => new Date(e.starts_at).getTime() - now.getTime() < days * 86_400_000);
  if (filter === "week") return within(7);
  if (filter === "month") return within(30);
  if (filter === "weekend") {
    const today = manilaDay(now.toISOString()).dow;
    const toSat = (6 - today + 7) % 7;
    const sat = manilaDay(new Date(now.getTime() + toSat * 86_400_000).toISOString()).key;
    const sun = manilaDay(new Date(now.getTime() + (toSat + 1) * 86_400_000).toISOString()).key;
    return live.filter((e) => [sat, sun].includes(manilaDay(e.starts_at).key) || (today === 0 && manilaDay(e.starts_at).key === manilaDay(now.toISOString()).key));
  }
  return live.filter((e) => e.kind === filter);
}

/** schema.org Event, so Google can show it in event results. */
export function eventJsonLd(e: CityEvent, url: string, image: string | null): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: e.title,
    ...(e.description ? { description: e.description } : {}),
    startDate: e.starts_at,
    endDate: e.ends_at,
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    url,
    ...(image ? { image: [image] } : {}),
    location: {
      "@type": "Place",
      name: e.cafe.name,
      address: { "@type": "PostalAddress", streetAddress: e.cafe.address ?? undefined, addressLocality: e.cafe.city, addressCountry: "PH" },
    },
    organizer: { "@type": "Organization", name: e.cafe.name },
  };
}
