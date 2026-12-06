import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Plus, X } from "lucide-react";
import { Button } from "@visita/ui/button";
import { Input } from "@visita/ui/input";
import { Textarea } from "@visita/ui/textarea";
import { cn } from "@visita/ui/utils";
import { NativeSelect } from "@/components/NativeSelect";
import { CONTENT_PREVIEW, POST_TYPES, SAMPLE_CAFES, SAMPLE_POSTS, searchSnippet, slugify, type PostRow, type PostType } from "@/lib/content/preview";

// Admin › Blog (approved 2026-12-06, board BlogAdmin): the post list and the
// editor. A post can drop in a live cafe card with [cafe: Name], and tagged
// cafes get a "Featured in" link on their page. UI first: sample posts,
// nothing is saved.

type Draft = { id: string | null; title: string; type: PostType; author: string; body: string; cafes: string[]; cover: boolean };
const blank: Draft = { id: null, title: "", type: "guide", author: "", body: "", cafes: [], cover: false };

export function Blog() {
  const [posts, setPosts] = useState<PostRow[]>(SAMPLE_POSTS);
  const [draft, setDraft] = useState<Draft | null>(null);
  if (!CONTENT_PREVIEW) return null;

  const save = (status: PostRow["status"]) => {
    if (!draft) return;
    if (draft.title.trim().length < 5) return toast.error("Give the post a title.");
    if (!draft.author.trim()) return toast.error("Add the author's name: posts by a real person rank better.");
    const row: PostRow = { id: draft.id ?? crypto.randomUUID(), title: draft.title.trim(), type: draft.type, author: draft.author.trim(), status, updated: "today", cafes: draft.cafes };
    setPosts((ps) => (draft.id ? ps.map((p) => (p.id === draft.id ? row : p)) : [row, ...ps]));
    setDraft(null);
    toast.success(`Preview only: ${status === "published" ? "published" : "saved as a draft"} on this page, nothing was saved.`);
  };

  if (draft) return <Editor draft={draft} onChange={setDraft} onBack={() => setDraft(null)} onSave={save} />;

  return (
    <div className="grid max-w-5xl gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="font-display text-3xl font-bold">Blog</h1>
          <p className="text-muted-foreground">Guides, cafe spotlights and the monthly round-up. Two posts a month is the plan.</p>
        </div>
        <Button className="rounded-full" onClick={() => setDraft(blank)}><Plus /> New post</Button>
      </header>
      <p className="rounded-2xl bg-[#FFF4E2] px-4 py-3 text-sm text-[#6B3D05]"><b>UI preview.</b> Sample posts to try the feel. Nothing here is saved yet, and this page only shows in local dev.</p>
      {/* Phones: one card per post. */}
      <ul className="grid gap-2 md:hidden">
        {posts.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => setDraft({ id: p.id, title: p.title, type: p.type, author: p.author, body: "", cafes: p.cafes, cover: true })}
              className="grid w-full gap-1.5 rounded-card bg-card p-4 text-left shadow-card hover:bg-muted/50"
            >
              <b>{p.title}</b>
              <span className="text-sm text-muted-foreground">
                {POST_TYPES.find((t) => t.id === p.type)?.label} · {p.author} · {p.updated}
                {p.cafes.length > 0 && ` · ${p.cafes.length} ${p.cafes.length === 1 ? "cafe" : "cafes"}`}
              </span>
              <span className={cn("w-fit rounded-full px-2.5 py-1 text-xs font-semibold", p.status === "published" ? "bg-success/12 text-success" : "bg-muted text-muted-foreground")}>{p.status === "published" ? "Published" : "Draft"}</span>
            </button>
          </li>
        ))}
      </ul>
      <section className="hidden overflow-x-auto rounded-card bg-card p-2 shadow-card md:block">
        <table className="w-full min-w-[40rem] text-sm">
          <thead>
            <tr className="text-left text-[0.6875rem] font-bold tracking-[0.08em] text-muted-foreground uppercase">
              <th className="px-3 py-2.5">Post</th>
              <th className="px-3 py-2.5">Type</th>
              <th className="px-3 py-2.5">Author</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5">Updated</th>
            </tr>
          </thead>
          <tbody>
            {posts.map((p) => (
              <tr key={p.id} className="cursor-pointer border-t hover:bg-muted/50" onClick={() => setDraft({ id: p.id, title: p.title, type: p.type, author: p.author, body: "", cafes: p.cafes, cover: true })}>
                <td className="px-3 py-2.5"><b>{p.title}</b>{p.cafes.length > 0 && <div className="text-xs text-muted-foreground">{p.cafes.length} {p.cafes.length === 1 ? "cafe" : "cafes"}</div>}</td>
                <td className="px-3 py-2.5">{POST_TYPES.find((t) => t.id === p.type)?.label}</td>
                <td className="px-3 py-2.5">{p.author}</td>
                <td className="px-3 py-2.5">
                  <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", p.status === "published" ? "bg-success/12 text-success" : "bg-muted text-muted-foreground")}>{p.status === "published" ? "Published" : "Draft"}</span>
                </td>
                <td className="px-3 py-2.5 text-muted-foreground">{p.updated}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function Editor({ draft, onChange, onBack, onSave }: { draft: Draft; onChange: (d: Draft) => void; onBack: () => void; onSave: (s: PostRow["status"]) => void }) {
  const set = (patch: Partial<Draft>) => onChange({ ...draft, ...patch });
  const snippet = useMemo(() => searchSnippet(draft.body) || "The first lines of your post show here in Google.", [draft.body]);
  const addCafe = (name: string) => {
    if (!name || draft.cafes.includes(name)) return;
    set({ cafes: [...draft.cafes, name], body: `${draft.body}${draft.body && !draft.body.endsWith("\n") ? "\n\n" : ""}[cafe: ${name}]\n` });
  };
  return (
    <div className="grid max-w-6xl gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <button type="button" onClick={onBack} className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-primary hover:underline"><ArrowLeft className="size-4" /> Blog</button>
          <h1 className="font-display text-3xl font-bold">{draft.id ? "Edit post" : "New post"}</h1>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" className="rounded-full" onClick={() => onSave("draft")}>Save draft</Button>
          <Button className="rounded-full" onClick={() => onSave("published")}>Publish</Button>
        </div>
      </header>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <section className="grid content-start gap-3 rounded-card bg-card p-5 shadow-card">
          <label className="grid gap-1.5 text-sm font-medium">
            Title
            <Input value={draft.title} maxLength={90} onChange={(e) => set({ title: e.target.value })} placeholder="The best cafes to work from in CDO" />
            <span className="text-xs font-normal text-muted-foreground">visita.today/blog/{slugify(draft.title) || "your-title"}</span>
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            Post
            <Textarea value={draft.body} onChange={(e) => set({ body: e.target.value })} rows={16} placeholder={"We spent two days working from cafes around the city…\n\n## 1. Sonny's Coffee + Diner\nUpstairs is the quiet floor…\n\n[cafe: Sonny's Coffee + Diner]"} className="font-mono text-[0.8125rem] leading-relaxed" />
            <span className="text-xs font-normal text-muted-foreground">## for a heading. [cafe: Name] drops in a live cafe card (hours, Wi-Fi, Step inside).</span>
          </label>
        </section>
        <aside className="grid content-start gap-3">
          <section className="grid gap-3 rounded-card bg-card p-4 shadow-card">
            <label className="grid gap-1.5 text-sm font-medium">
              Type
              <NativeSelect value={draft.type} onChange={(e) => set({ type: e.target.value as PostType })} className="font-normal">
                {POST_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
              </NativeSelect>
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Author
              <Input value={draft.author} onChange={(e) => set({ author: e.target.value })} placeholder="Who visited" />
            </label>
            <div className="grid gap-1.5 text-sm font-medium">
              Cover photo
              <button type="button" onClick={() => set({ cover: !draft.cover })} className={cn("grid h-24 place-items-center rounded-xl border-[1.5px] border-dashed text-sm font-normal", draft.cover ? "border-transparent bg-[#6B4A33] text-white" : "text-muted-foreground")}>
                {draft.cover ? "cover.jpg (tap to remove)" : "Upload"}
              </button>
            </div>
          </section>
          <section className="grid gap-2 rounded-card bg-card p-4 shadow-card">
            <b className="text-sm">Cafes in this post</b>
            <div className="flex flex-wrap gap-1.5">
              {draft.cafes.map((c) => (
                <span key={c} className="inline-flex items-center gap-1 rounded-full bg-accent py-1 pr-1.5 pl-2.5 text-xs font-semibold text-primary">
                  {c}
                  <button type="button" aria-label={`Remove ${c}`} onClick={() => set({ cafes: draft.cafes.filter((x) => x !== c) })}><X className="size-3.5" /></button>
                </span>
              ))}
            </div>
            <NativeSelect aria-label="Add a cafe" value="" onChange={(e) => addCafe(e.target.value)}>
              <option value="">Add a cafe…</option>
              {SAMPLE_CAFES.filter((c) => !draft.cafes.includes(c)).map((c) => <option key={c} value={c}>{c}</option>)}
            </NativeSelect>
            <p className="text-xs text-muted-foreground">Each gets a card in the post and a "Featured in" link on its page.</p>
          </section>
          <section className="grid gap-1 rounded-card bg-card p-4 shadow-card">
            <b className="text-sm">Google preview</b>
            <span className="truncate text-[0.9375rem] text-[#1a0dab]">{draft.title || "Your title"} · Visita</span>
            <span className="text-xs text-[#4d5156]">visita.today › blog</span>
            <span className="text-xs leading-relaxed text-[#4d5156]">{snippet}</span>
          </section>
        </aside>
      </div>
    </div>
  );
}
