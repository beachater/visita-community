// Events in CDO and the blog (approved 2026-12-06, boards EvDesktop, EvDetail,
// BlogIndex, BlogPost, BlogAdmin). UI first: sample data, local dev only.
//
// Backend later: events come from venue_events (plus a new `kind` column);
// posts from a new blog_posts table written in Admin › Blog.

import type { NavLink } from "@/components/site/nav";

export const CONTENT_PREVIEW = import.meta.env.DEV;

/** Header with Events and Blog; About moves to the footer (it's already there). */
export const PREVIEW_NAV: NavLink[] = [
  { href: "/explore", label: "Explore" },
  { href: "/events", label: "Events" },
  { href: "/blog", label: "Blog" },
  { href: "/you", label: "You" },
  { href: "/for-cafes", label: "For cafes" },
];

// ---------------------------------------------------------------------------
// Events

export type EventKind = "music" | "promo" | "contest" | "community";
export const KIND_LABEL: Record<EventKind, string> = { music: "Music", promo: "Promo", contest: "Contest", community: "Community" };

export interface CityEvent {
  id: string;
  title: string;
  description: string;
  kind: EventKind;
  starts_at: string;
  ends_at: string;
  cafe: { slug: string; name: string; area: string; scanned: boolean };
}

const CAFES = {
  sonnys: { slug: "sonnys", name: "Sonny's Coffee + Diner", area: "Limketkai", scanned: true },
  kapehan: { slug: "kapehan-sa-corrales", name: "Kapehan sa Corrales", area: "Corrales Avenue", scanned: true },
  litos: { slug: "litos", name: "Lito's Meals and Cafe", area: "Divisoria", scanned: true },
  elysee: { slug: "elysee-cafe", name: "Elysée Cafe", area: "Nazareth", scanned: false },
};

/** Manila wall-clock time `days` from today at `hh:mm`, as ISO. */
function at(days: number, hh: number, mm = 0, now = new Date()): string {
  const manila = new Date(now.getTime() + 8 * 3_600_000);
  manila.setUTCDate(manila.getUTCDate() + days);
  manila.setUTCHours(hh, mm, 0, 0);
  return new Date(manila.getTime() - 8 * 3_600_000).toISOString();
}

/** Sample events spread over the next weeks, so the filters have something to show. */
export function sampleEvents(now = new Date()): CityEvent[] {
  return [
    { id: "ev-open-mic", title: "Open mic night", kind: "music", cafe: CAFES.sonnys, starts_at: at(1, 19, 0, now), ends_at: at(1, 22, 0, now), description: "Bring a song or a poem. Sign-ups at the counter from 6:30. Free entry, order anything." },
    { id: "ev-latte-art", title: "Latte art throwdown", kind: "contest", cafe: CAFES.kapehan, starts_at: at(2, 15, 0, now), ends_at: at(2, 18, 0, now), description: "Eight baristas, three rounds, one winner picked by the crowd. Free tasting cups while it runs." },
    { id: "ev-b1t1", title: "Buy 1 take 1 iced coffee", kind: "promo", cafe: CAFES.litos, starts_at: at(2, 8, 0, now), ends_at: at(2, 21, 0, now), description: "All iced coffee, all day. Dine in or take out." },
    { id: "ev-board-games", title: "Board game afternoon", kind: "community", cafe: CAFES.sonnys, starts_at: at(3, 14, 0, now), ends_at: at(3, 18, 0, now), description: "Catan, Codenames and more on the upstairs tables. Bring your own or borrow ours." },
    { id: "ev-acoustic", title: "Acoustic Fridays", kind: "music", cafe: CAFES.elysee, starts_at: at(8, 19, 30, now), ends_at: at(8, 22, 0, now), description: "Local acts every Friday. This week: The Riverside Trio." },
    { id: "ev-christmas", title: "Christmas market at the garden", kind: "community", cafe: CAFES.kapehan, starts_at: at(15, 10, 0, now), ends_at: at(15, 20, 0, now), description: "Local makers, baked goods and a hot chocolate bar in the garden." },
  ].sort((a, b) => a.starts_at.localeCompare(b.starts_at)) as CityEvent[];
}

export type EventFilter = "week" | "weekend" | "month" | EventKind;

/** Manila weekday 0 (Sun) – 6 (Sat) and days from `now` to `iso`. */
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

// ---------------------------------------------------------------------------
// Blog

export type PostType = "guide" | "spotlight" | "events";
export const POST_TYPE_LABEL: Record<PostType, string> = { guide: "Guide", spotlight: "Cafe spotlight", events: "Events" };

export type PostBlock = { type: "p"; text: string } | { type: "h2"; text: string } | { type: "cafe"; slug: string };

export interface CafeCard {
  slug: string;
  name: string;
  area: string;
  scanned: boolean;
  /** "Open now · 100 Mbps · 7 outlets" */
  facts: string;
}

export interface BlogPost {
  slug: string;
  title: string;
  type: PostType;
  excerpt: string;
  author: string;
  /** "visited 4–5 Dec": first-hand, shown under the title. */
  visited: string;
  published_at: string;
  minutes: number;
  tone: string;
  cafes: CafeCard[];
  body: PostBlock[];
}

const CARD: Record<string, CafeCard> = {
  sonnys: { ...CAFES.sonnys, facts: "Open until 10 PM · 100 Mbps · 7 outlets" },
  kapehan: { ...CAFES.kapehan, facts: "Open until 9 PM · 300 Mbps · garden seats" },
  litos: { ...CAFES.litos, facts: "Open until 9 PM · 300 Mbps · 7 outlets" },
};

export const SAMPLE_POSTS: BlogPost[] = [
  {
    slug: "best-cafes-to-work-from-cdo",
    title: "The best cafes to work from in CDO",
    type: "guide",
    excerpt: "Fast Wi-Fi, outlets at every table and staff who don't mind you staying. Three cafes, all scanned in 3D.",
    author: "Maria A.",
    visited: "visited 4–5 Dec",
    published_at: "2026-12-06T09:00:00+08:00",
    minutes: 5,
    tone: "#6B4A33",
    cafes: [CARD.sonnys!, CARD.kapehan!, CARD.litos!],
    body: [
      { type: "p", text: "We spent two days working from cafes around the city, testing the Wi-Fi, counting outlets and staying past lunch. Here are the ones we'd go back to." },
      { type: "h2", text: "1. Sonny's Coffee + Diner, Limketkai" },
      { type: "p", text: "Upstairs is the quiet floor: long tables, an outlet under each seat, Wi-Fi that held 95 Mbps all afternoon. Come before 10 for the window seats." },
      { type: "cafe", slug: "sonnys" },
      { type: "h2", text: "2. Kapehan sa Corrales" },
      { type: "p", text: "The garden tables are the calmest in the city on weekday mornings. Bring an extension cord if you sit outside." },
      { type: "cafe", slug: "kapehan" },
      { type: "h2", text: "3. Lito's Meals and Cafe, Divisoria" },
      { type: "p", text: "Not a quiet cafe, but the fastest Wi-Fi we found and a rice meal that keeps you going until close." },
      { type: "cafe", slug: "litos" },
    ],
  },
  {
    slug: "quiet-cafes-near-xavier",
    title: "Quiet cafes for studying near Xavier",
    type: "guide",
    excerpt: "Low noise, long hours and tables big enough for a laptop and notes.",
    author: "Paolo D.",
    visited: "visited 1–3 Dec",
    published_at: "2026-12-03T09:00:00+08:00",
    minutes: 4,
    tone: "#3A5A40",
    cafes: [CARD.kapehan!],
    body: [{ type: "p", text: "Sample post: the full guide would follow the same pattern as the one above." }, { type: "cafe", slug: "kapehan" }],
  },
  {
    slug: "inside-kapehan-sa-corrales",
    title: "Inside Kapehan sa Corrales",
    type: "spotlight",
    excerpt: "The owner on roasting beans from Bukidnon and why the garden came first.",
    author: "Maria A.",
    visited: "visited 2 Dec",
    published_at: "2026-12-02T09:00:00+08:00",
    minutes: 6,
    tone: "#8C6A4F",
    cafes: [CARD.kapehan!],
    body: [{ type: "p", text: "Sample spotlight: an interview with the owner, photos from the visit and the 3D scan." }, { type: "cafe", slug: "kapehan" }],
  },
  {
    slug: "whats-on-in-cdo-december",
    title: "What's on in CDO: December",
    type: "events",
    excerpt: "Open mics, Christmas markets and promos at local cafes this month.",
    author: "Visita",
    visited: "updated weekly",
    published_at: "2026-12-01T09:00:00+08:00",
    minutes: 3,
    tone: "#185FA5",
    cafes: [CARD.sonnys!, CARD.kapehan!],
    body: [{ type: "p", text: "Sample monthly round-up, built from the Events page." }],
  },
];

export function findPost(slug: string): BlogPost | undefined {
  return SAMPLE_POSTS.find((p) => p.slug === slug);
}

/** "6 Dec 2026" */
export function postDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Manila", day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}
