// Contact settings and the blog editor (approved 2026-12-06, boards CtAdmin
// and BlogAdmin). UI first: sample data, local dev only (`vite dev`); nothing
// is saved. Backend later: platform_settings contact columns and a blog_posts
// table.

export const CONTENT_PREVIEW = import.meta.env.DEV;

export interface ContactSettings {
  email: string;
  privacyEmail: string;
  phone: string;
  showPhone: boolean;
  viber: boolean;
}

export const SAMPLE_CONTACT: ContactSettings = {
  email: "andrewbautro@example.com",
  privacyEmail: "andrewbautro@example.com",
  phone: "09xxxxx",
  showPhone: false,
  viber: false,
};

/** A PH mobile the site can link to; anything else stays hidden until it is one. */
export function isRealPhone(phone: string): boolean {
  const d = phone.replace(/\D/g, "");
  return /^09\d{9}$/.test(d) || /^639\d{9}$/.test(d);
}

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());

export type PostType = "guide" | "spotlight" | "events";
export const POST_TYPES: { id: PostType; label: string }[] = [
  { id: "guide", label: "Guide" },
  { id: "spotlight", label: "Cafe spotlight" },
  { id: "events", label: "Events round-up" },
];

export interface PostRow {
  id: string;
  title: string;
  type: PostType;
  author: string;
  status: "draft" | "published";
  updated: string;
  cafes: string[];
}

export const SAMPLE_POSTS: PostRow[] = [
  { id: "p1", title: "The best cafes to work from in CDO", type: "guide", author: "Maria A.", status: "published", updated: "6 Dec", cafes: ["Sonny's Coffee + Diner", "Kapehan sa Corrales", "Lito's Meals and Cafe"] },
  { id: "p2", title: "Quiet cafes for studying near Xavier", type: "guide", author: "Paolo D.", status: "published", updated: "3 Dec", cafes: ["Kapehan sa Corrales"] },
  { id: "p3", title: "Inside Kapehan sa Corrales", type: "spotlight", author: "Maria A.", status: "published", updated: "2 Dec", cafes: ["Kapehan sa Corrales"] },
  { id: "p4", title: "What's on in CDO: January", type: "events", author: "Visita", status: "draft", updated: "today", cafes: [] },
];

export const SAMPLE_CAFES = ["Elysée Cafe", "Gaston Park", "Kapehan sa Corrales", "Lito's Meals and Cafe", "Sonny's Coffee + Diner", "USTP Cafeteria"];

/** URL slug from a title: "The best cafes in CDO!" → "the-best-cafes-in-cdo". */
export function slugify(title: string): string {
  return title.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}

/** Google shows about 155 characters of the description. */
export function searchSnippet(body: string, max = 155): string {
  const text = body.replace(/\[cafe:[^\]]*\]/g, "").replace(/^#+\s*/gm, "").replace(/\s+/g, " ").trim();
  return text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}
