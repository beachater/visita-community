// Admin › Blog (approved 2026-12-06, board BlogAdmin): helpers for the post
// editor. Posts live in blog_posts; the visitor site reads published ones.
// Body format: a blank line between paragraphs, "## " for a heading and
// "[cafe: slug]" on its own line for a live cafe card.

export type PostType = "guide" | "spotlight" | "events";
export const POST_TYPES: { id: PostType; label: string }[] = [
  { id: "guide", label: "Guide" },
  { id: "spotlight", label: "Cafe spotlight" },
  { id: "events", label: "Events round-up" },
];

/** URL slug from a title: "The best cafes in CDO!" → "the-best-cafes-in-cdo". */
export function slugify(title: string): string {
  return title.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}

/** Google shows about 155 characters of the description. */
export function searchSnippet(body: string, max = 155): string {
  const text = body.replace(/\[cafe:[^\]]*\]/g, "").replace(/^#+\s*/gm, "").replace(/\s+/g, " ").trim();
  return text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…`;
}

/** The cafe slugs a body drops cards for, in order, without repeats. */
export function cafeSlugsIn(body: string): string[] {
  const out: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    const m = /^\s*\[cafe:\s*([a-z0-9]+(?:-[a-z0-9]+)*)\s*\]\s*$/i.exec(line);
    const slug = m?.[1]?.toLowerCase();
    if (slug && !out.includes(slug)) out.push(slug);
  }
  return out;
}
