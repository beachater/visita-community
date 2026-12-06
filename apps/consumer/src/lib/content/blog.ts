import type { AmenityDefinition, VenueAmenities, WeeklyHours } from "@visita/shared-types";
import { readPublic } from "../public-data";
import { summaryRows } from "../venue/amenities";
import { todaySummary } from "../venue/hours";

// The Visita blog (approved 2026-12-06, boards BlogIndex, BlogPost): guides,
// cafe spotlights and the monthly round-up, written by admins in Admin › Blog
// (blog_posts). Only published posts are readable (RLS).

export type PostType = "guide" | "spotlight" | "events";
export const POST_TYPE_LABEL: Record<PostType, string> = { guide: "Guide", spotlight: "Cafe spotlight", events: "Events" };
/** Cover colour until posts get photos. */
export const POST_TONE: Record<PostType, string> = { guide: "#6B4A33", spotlight: "#8C6A4F", events: "#185FA5" };

export interface BlogPost {
  slug: string;
  title: string;
  type: PostType;
  author: string;
  visited: string | null;
  excerpt: string | null;
  body: string;
  venue_ids: string[];
  published_at: string;
  updated_at: string;
}

export type PostBlock = { type: "p"; text: string } | { type: "h2"; text: string } | { type: "cafe"; slug: string };

export interface CafeCard {
  id: string;
  slug: string;
  name: string;
  scanned: boolean;
  /** "Open now · 300 Mbps · 7 outlets" */
  facts: string;
}

const COLUMNS = "slug,title,type,author,visited,excerpt,body,venue_ids,published_at,updated_at";
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const CAFE_LINE = /^\[cafe:\s*([a-z0-9]+(?:-[a-z0-9]+)*)\s*\]$/i;

export async function loadPosts(): Promise<BlogPost[]> {
  return readPublic<BlogPost>(`blog_posts?select=${COLUMNS}&status=eq.published&order=published_at.desc&limit=60`);
}

export async function loadPost(slug: string): Promise<BlogPost | null> {
  if (slug.length > 80 || !SLUG.test(slug)) return null;
  const rows = await readPublic<BlogPost>(`blog_posts?select=${COLUMNS}&slug=eq.${slug}&status=eq.published&limit=1`);
  return rows[0] ?? null;
}

/** Paragraphs split by blank lines; "## " starts a heading; "[cafe: slug]" on its own line is a cafe card. */
export function parseBody(body: string): PostBlock[] {
  const blocks: PostBlock[] = [];
  let para: string[] = [];
  const flush = () => {
    const text = para.join(" ").replace(/\s+/g, " ").trim();
    if (text) blocks.push({ type: "p", text });
    para = [];
  };
  for (const raw of body.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.trim();
    const cafe = CAFE_LINE.exec(line);
    if (!line) flush();
    else if (cafe) {
      flush();
      blocks.push({ type: "cafe", slug: cafe[1]!.toLowerCase() });
    } else if (line.startsWith("## ")) {
      flush();
      blocks.push({ type: "h2", text: line.slice(3).trim() });
    } else para.push(line);
  }
  flush();
  return blocks;
}

/** The post's own excerpt, or its first words (Google shows about 155 characters). */
export function excerptOf(p: Pick<BlogPost, "excerpt" | "body">, max = 155): string {
  if (p.excerpt?.trim()) return p.excerpt.trim();
  const text = parseBody(p.body)
    .filter((b) => b.type === "p")
    .map((b) => (b as { text: string }).text)
    .join(" ");
  return text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

export function readingMinutes(body: string): number {
  return Math.max(1, Math.round(body.split(/\s+/).filter(Boolean).length / 200));
}

/** "6 Dec 2026" */
export function postDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Manila", day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

interface CafeRow {
  id: string;
  slug: string;
  name: string;
  splat_url: string | null;
  amenities: VenueAmenities;
  hours: WeeklyHours | null;
}

/** "Open now · 300 Mbps · 7 outlets": today's status and the cafe's top two facts. */
export function cafeFacts(c: Pick<CafeRow, "amenities" | "hours">, defs: AmenityDefinition[], now: Date): string {
  const today = todaySummary(c.hours, now);
  const status = today.open ? `Open now${today.hours ? ` · ${today.hours}` : ""}` : today.note;
  return [status, ...summaryRows(defs, c.amenities).slice(0, 2).map((r) => r.short)].join(" · ");
}

/** Live cards for the post's cafes (published ones only), in the post's order. */
export async function loadCafeCards(ids: string[], now = new Date()): Promise<CafeCard[]> {
  const clean = ids.filter((id) => /^[0-9a-f-]{36}$/.test(id));
  if (clean.length === 0) return [];
  const [rows, defs] = await Promise.all([
    readPublic<CafeRow>(`venues?select=id,slug,name,splat_url,amenities,hours&id=in.(${clean.join(",")})&is_published=eq.true`),
    readPublic<AmenityDefinition>("amenity_definitions?venue_type=eq.cafe&is_active=eq.true&order=sort_order"),
  ]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return clean
    .map((id) => byId.get(id))
    .filter((r): r is CafeRow => Boolean(r))
    .map((r) => ({ id: r.id, slug: r.slug, name: r.name, scanned: Boolean(r.splat_url), facts: cafeFacts(r, defs, now) }));
}

/** schema.org BlogPosting for search results. */
export function postJsonLd(p: BlogPost, url: string): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: p.title,
    description: excerptOf(p),
    datePublished: p.published_at,
    dateModified: p.updated_at,
    author: { "@type": "Person", name: p.author },
    publisher: { "@type": "Organization", name: "Visita", logo: { "@type": "ImageObject", url: new URL("/brand/visita-logo.svg", url).href } },
    mainEntityOfPage: url,
  };
}
