import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, ExternalLink, Plus, X } from "lucide-react";
import { Button } from "@visita/ui/button";
import { Input } from "@visita/ui/input";
import { Textarea } from "@visita/ui/textarea";
import { cn } from "@visita/ui/utils";
import { NativeSelect } from "@/components/NativeSelect";
import { CONSUMER_URL, supabase } from "@/lib/supabase";
import { POST_TYPES, cafeSlugsIn, searchSnippet, slugify, type PostType } from "@/lib/content/blog";

// Admin › Blog (approved 2026-12-06, board BlogAdmin): the post list and the
// editor. A post drops in a live cafe card with [cafe: slug] on its own line;
// the cafes it mentions are listed under the post. Posts are blog_posts;
// visitors see published ones at /blog.

interface PostRow {
  id: string;
  slug: string;
  title: string;
  type: PostType;
  author: string;
  visited: string | null;
  excerpt: string | null;
  body: string;
  status: "draft" | "published";
  published_at: string | null;
  updated_at: string;
}

interface Cafe {
  id: string;
  slug: string;
  name: string;
}

type Draft = { id: string | null; slug: string; title: string; type: PostType; author: string; visited: string; excerpt: string; body: string; status: PostRow["status"]; published_at: string | null };
const blank: Draft = { id: null, slug: "", title: "", type: "guide", author: "", visited: "", excerpt: "", body: "", status: "draft", published_at: null };

const updated = (iso: string) => new Intl.DateTimeFormat("en-PH", { day: "numeric", month: "short", timeZone: "Asia/Manila" }).format(new Date(iso));

export function Blog() {
  const [posts, setPosts] = useState<PostRow[] | null>(null);
  const [cafes, setCafes] = useState<Cafe[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("blog_posts")
      .select("id, slug, title, type, author, visited, excerpt, body, status, published_at, updated_at")
      .order("updated_at", { ascending: false });
    if (error) {
      toast.error("Couldn't load posts.");
      return;
    }
    setPosts((data ?? []) as PostRow[]);
  }, []);

  useEffect(() => {
    void load();
    supabase
      .from("venues")
      .select("id, slug, name")
      .eq("venue_type", "cafe")
      .order("name")
      .then(({ data }) => setCafes(data ?? []));
  }, [load]);

  if (draft) {
    return (
      <Editor
        draft={draft}
        cafes={cafes}
        onChange={setDraft}
        onBack={() => setDraft(null)}
        onDone={() => {
          setDraft(null);
          void load();
        }}
      />
    );
  }

  return (
    <div className="grid max-w-5xl gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="font-display text-3xl font-bold">Blog</h1>
          <p className="text-muted-foreground">Guides, cafe spotlights and the monthly round-up. Two posts a month is the plan.</p>
        </div>
        <Button className="rounded-full" onClick={() => setDraft(blank)}>
          <Plus /> New post
        </Button>
      </header>
      {posts === null ? (
        <p className="text-muted-foreground">Loading…</p>
      ) : posts.length === 0 ? (
        <p className="rounded-card bg-card p-6 text-muted-foreground shadow-card">No posts yet. Start with a guide: the best cafes to work from, or quiet ones for studying.</p>
      ) : (
        <ul className="grid gap-2">
          {posts.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => setDraft({ id: p.id, slug: p.slug, title: p.title, type: p.type, author: p.author, visited: p.visited ?? "", excerpt: p.excerpt ?? "", body: p.body, status: p.status, published_at: p.published_at })}
                className="grid w-full gap-1 rounded-card bg-card p-4 text-left shadow-card transition-colors hover:bg-muted/50 sm:grid-cols-[1fr_auto] sm:items-center sm:gap-4"
              >
                <span className="grid min-w-0 gap-0.5">
                  <b className="truncate">{p.title}</b>
                  <span className="text-sm text-muted-foreground">
                    {POST_TYPES.find((t) => t.id === p.type)?.label} · {p.author} · {cafeSlugsIn(p.body).length || "no"} {cafeSlugsIn(p.body).length === 1 ? "cafe" : "cafes"} · updated {updated(p.updated_at)}
                  </span>
                </span>
                <span className={cn("w-fit rounded-full px-2.5 py-1 text-xs font-semibold", p.status === "published" ? "bg-success/12 text-success" : "bg-muted text-muted-foreground")}>
                  {p.status === "published" ? "Published" : "Draft"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Editor({ draft, cafes, onChange, onBack, onDone }: { draft: Draft; cafes: Cafe[]; onChange: (d: Draft) => void; onBack: () => void; onDone: () => void }) {
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  // The address is fixed once a post has been published, so shared links keep working.
  const slugLocked = draft.published_at !== null;
  const slug = slugLocked ? draft.slug : slugify(draft.title);
  const snippet = useMemo(() => draft.excerpt.trim() || searchSnippet(draft.body) || "The first lines of your post show here in Google.", [draft.excerpt, draft.body]);
  const bySlug = useMemo(() => new Map(cafes.map((c) => [c.slug, c])), [cafes]);
  const tagged = cafeSlugsIn(draft.body);
  const unknown = tagged.filter((s) => !bySlug.has(s));

  const addCafe = (s: string) => {
    if (!s || tagged.includes(s)) return;
    set({ body: `${draft.body}${draft.body && !draft.body.endsWith("\n") ? "\n\n" : ""}[cafe: ${s}]\n` });
  };
  const removeCafe = (s: string) => {
    const line = new RegExp(`^\\s*\\[cafe:\\s*${s}\\s*\\]\\s*$\\n?`, "gim");
    set({ body: draft.body.replace(line, "") });
  };

  const save = async (status: Draft["status"]) => {
    if (draft.title.trim().length < 5) return toast.error("Give the post a title (at least 5 characters).");
    if (!draft.author.trim()) return toast.error("Add the author's name: posts by a real person rank better.");
    if (!slug) return toast.error("The title needs some letters or numbers for the address.");
    if (status === "published" && !draft.body.trim()) return toast.error("Write the post before publishing it.");
    if (unknown.length) return toast.error(`No cafe with the address "${unknown[0]}". Use Add a cafe to pick one.`);
    setSaving(true);
    const fields = {
      slug,
      title: draft.title.trim(),
      type: draft.type,
      author: draft.author.trim(),
      visited: draft.visited.trim() || null,
      excerpt: draft.excerpt.trim() || null,
      body: draft.body,
      venue_ids: tagged.map((s) => bySlug.get(s)!.id),
      status,
      published_at: status === "published" ? (draft.published_at ?? new Date().toISOString()) : draft.published_at,
    };
    const { error } = draft.id ? await supabase.from("blog_posts").update(fields).eq("id", draft.id) : await supabase.from("blog_posts").insert(fields);
    setSaving(false);
    if (error) {
      if (error.code === "23505") return toast.error("Another post already uses this address. Change the title a little.");
      return toast.error("Couldn't save the post. Try again.");
    }
    toast.success(status === "published" ? (draft.status === "published" ? "Post updated" : "Post published") : draft.status === "published" ? "Post unpublished: it's a draft again" : "Draft saved");
    onDone();
  };

  const remove = async () => {
    if (!draft.id) return onBack();
    setSaving(true);
    const { error } = await supabase.from("blog_posts").delete().eq("id", draft.id);
    setSaving(false);
    if (error) return toast.error("Couldn't delete the post. Try again.");
    toast.success("Post deleted");
    onDone();
  };

  const published = draft.status === "published";
  return (
    <div className="grid max-w-6xl gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <button type="button" onClick={onBack} className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-primary hover:underline">
            <ArrowLeft className="size-4" /> Blog
          </button>
          <h1 className="font-display text-3xl font-bold">{draft.id ? "Edit post" : "New post"}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {published && (
            <Button variant="ghost" className="rounded-full" asChild>
              <a href={`${CONSUMER_URL}/blog/${draft.slug}`} target="_blank" rel="noopener">
                <ExternalLink /> View
              </a>
            </Button>
          )}
          <Button variant="outline" className="rounded-full" disabled={saving} onClick={() => void save("draft")}>
            {published ? "Unpublish" : "Save draft"}
          </Button>
          <Button className="rounded-full" disabled={saving} onClick={() => void save("published")}>
            {published ? "Update" : "Publish"}
          </Button>
        </div>
      </header>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <section className="grid min-w-0 content-start gap-3 rounded-card bg-card p-5 shadow-card">
          <label className="grid gap-1.5 text-sm font-medium">
            Title
            <Input value={draft.title} maxLength={120} onChange={(e) => set({ title: e.target.value })} placeholder="The best cafes to work from in CDO" />
            <span className="text-xs font-normal break-all text-muted-foreground">
              visita.today/blog/{slug || "your-title"}
              {slugLocked && " (fixed once published, so shared links keep working)"}
            </span>
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            Post
            <Textarea
              value={draft.body}
              onChange={(e) => set({ body: e.target.value })}
              rows={18}
              placeholder={"We spent two days working from cafes around the city…\n\n## 1. Sonny's Coffee + Diner\nUpstairs is the quiet floor…\n\n[cafe: sonnys]"}
              className="font-mono text-[0.8125rem] leading-relaxed"
            />
            <span className="text-xs font-normal text-muted-foreground">A blank line between paragraphs. ## for a heading. [cafe: address] on its own line drops in a live cafe card (today's hours, Wi-Fi, Step inside).</span>
          </label>
        </section>
        <aside className="grid min-w-0 content-start gap-3">
          <section className="grid gap-3 rounded-card bg-card p-4 shadow-card">
            <label className="grid gap-1.5 text-sm font-medium">
              Type
              <NativeSelect value={draft.type} onChange={(e) => set({ type: e.target.value as PostType })}>
                {POST_TYPES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Author
              <Input value={draft.author} maxLength={80} onChange={(e) => set({ author: e.target.value })} placeholder="Who visited" />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              When they visited (optional)
              <Input value={draft.visited} maxLength={60} onChange={(e) => set({ visited: e.target.value })} placeholder="visited 4–5 Dec" />
            </label>
          </section>
          <section className="grid gap-2 rounded-card bg-card p-4 shadow-card">
            <b className="text-sm">Cafes in this post</b>
            {tagged.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {tagged.map((s) => (
                  <span key={s} className={cn("inline-flex items-center gap-1 rounded-full py-1 pr-1.5 pl-2.5 text-xs font-semibold", bySlug.has(s) ? "bg-accent text-primary" : "bg-destructive/10 text-destructive")}>
                    {bySlug.get(s)?.name ?? `${s} (not found)`}
                    <button type="button" aria-label={`Remove ${bySlug.get(s)?.name ?? s}`} onClick={() => removeCafe(s)}>
                      <X className="size-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <NativeSelect value="" onChange={(e) => addCafe(e.target.value)}>
              <option value="">Add a cafe…</option>
              {cafes
                .filter((c) => !tagged.includes(c.slug))
                .map((c) => (
                  <option key={c.id} value={c.slug}>
                    {c.name}
                  </option>
                ))}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">Adds its card at the end of the post; move the line where you want it.</p>
          </section>
          <section className="grid gap-2 rounded-card bg-card p-4 shadow-card">
            <label className="grid gap-1.5 text-sm font-medium">
              Google summary (optional)
              <Textarea value={draft.excerpt} maxLength={300} rows={3} onChange={(e) => set({ excerpt: e.target.value })} placeholder="Leave empty to use the first lines" />
            </label>
            <b className="text-sm">Google preview</b>
            <span className="truncate text-[0.9375rem] text-[#1a0dab]">{draft.title || "Your title"} · Visita</span>
            <span className="text-xs text-[#4d5156]">visita.today › blog</span>
            <span className="text-xs leading-relaxed text-[#4d5156]">{snippet}</span>
          </section>
          {draft.id && (
            <section className="grid gap-2 rounded-card bg-card p-4 shadow-card">
              {confirmDelete ? (
                <>
                  <p className="text-sm">Delete this post? It can't be brought back.</p>
                  <div className="flex gap-2">
                    <Button variant="destructive" className="rounded-full" disabled={saving} onClick={() => void remove()}>
                      Delete post
                    </Button>
                    <Button variant="ghost" className="rounded-full" onClick={() => setConfirmDelete(false)}>
                      Keep it
                    </Button>
                  </div>
                </>
              ) : (
                <Button variant="ghost" className="w-fit rounded-full text-destructive" onClick={() => setConfirmDelete(true)}>
                  Delete post
                </Button>
              )}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
