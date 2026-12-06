import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ImagePlus, Star, Trash2, X } from "lucide-react";
import { BottomSheet } from "@visita/ui/bottom-sheet";
import { Button } from "@visita/ui/button";
import { Label } from "@visita/ui/label";
import { Textarea } from "@visita/ui/textarea";
import { cn } from "@visita/ui/utils";
import { MAX_REVIEW_CHARS } from "@/lib/reviews/input";
import { WRITE_REVIEW_EVENT } from "@/lib/reviews/open";
import { PHOTO_UPLOAD_TIMEOUT_MS, photoFailureMessage } from "@/lib/reviews/photo-errors";
import { publicApiMessage } from "@/lib/errors/public-message";
import { resizeToJpeg } from "@visita/uploads/resize";
import type { ReviewPointsNotice } from "@/lib/points/model";
import { PointsEarned } from "../points/PointsEarned";

// PRD 4.3: write or edit your review of a cafe: 1–5 stars, text and an
// optional photo. Signed-out visitors can start writing; the draft is kept
// on the device while they sign in and the sheet reopens when they're back.

interface Existing {
  rating: number;
  body: string | null;
  photoUrl: string | null;
}

interface Props {
  slug: string;
  cafeName: string;
  signedIn: boolean;
  loginHref: string;
  existing: Existing | null;
  onSaved?: () => void;
}

interface Draft {
  rating: number;
  body: string;
}

// Points for posting or deleting a review (approved 2026-12-06): the ledger's
// newest row is noted before saving, then what the save added is asked for
// and kept across the reload that follows so the card shows after.
const EARNED_KEY = "visita:points-earned";

async function ledgerCursor(): Promise<number | null> {
  try {
    const res = await fetch("/api/points/review");
    return res.ok ? (((await res.json()) as { after?: number }).after ?? null) : null;
  } catch {
    return null;
  }
}

async function fetchNotice(slug: string, action: "post" | "delete", after: number): Promise<ReviewPointsNotice | null> {
  try {
    const res = await fetch(`/api/points/review?slug=${encodeURIComponent(slug)}&action=${action}&after=${after}`);
    if (!res.ok) return null;
    return ((await res.json()) as { notice: ReviewPointsNotice | null }).notice;
  } catch {
    return null;
  }
}

const draftKey = (slug: string) => `visita:review-draft:${slug}`;

function readDraft(slug: string): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(slug)) ?? "null");
    return d && typeof d.rating === "number" && typeof d.body === "string" ? d : null;
  } catch {
    return null;
  }
}

function writeDraft(slug: string, draft: Draft | null) {
  try {
    if (draft) localStorage.setItem(draftKey(slug), JSON.stringify(draft));
    else localStorage.removeItem(draftKey(slug));
  } catch {
    // Storage blocked: the draft lives only while the page is open.
  }
}

async function send(method: "POST" | "PATCH" | "DELETE", body: unknown): Promise<{ ok: boolean; data: { id?: string; error?: string } }> {
  const res = await fetch("/api/reviews", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
  return { ok: res.ok, data };
}

export function ReviewSheet({ slug, cafeName, signedIn, loginHref, existing, onSaved }: Props) {
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(existing?.rating ?? 0);
  const [body, setBody] = useState(existing?.body ?? "");
  const [photo, setPhoto] = useState<File | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [status, setStatus] = useState<"idle" | "saving" | "deleting">("idle");
  const [error, setError] = useState<string | null>(null);
  // Set once the review is saved but its photo isn't: retrying only re-sends the photo.
  const [savedId, setSavedId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [earned, setEarned] = useState<ReviewPointsNotice | null>(null);
  const cursor = useRef<number | null>(null);
  const closeEarned = useCallback(() => setEarned(null), []);
  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(EARNED_KEY);
      if (saved) {
        sessionStorage.removeItem(EARNED_KEY);
        const notice = JSON.parse(saved) as ReviewPointsNotice;
        if (notice && typeof notice === "object" && "kind" in notice) setEarned(notice);
      }
    } catch {
      // Storage blocked or a bad value: no card.
    }
  }, []);
  const textId = useId();

  useEffect(() => {
    setRating(existing?.rating ?? 0);
    setBody(existing?.body ?? "");
    setPhoto(null);
    setRemovePhoto(false);
    setSavedId(null);
  }, [existing?.rating, existing?.body, existing?.photoUrl]);

  // Reopen with the draft after sign-in, or when asked to (?review=1, the walkthrough panel).
  useEffect(() => {
    const draft = readDraft(slug);
    if (draft && !existing) {
      setRating(draft.rating);
      setBody(draft.body);
    }
    const asked = new URLSearchParams(window.location.search).get("review") === "1";
    if (asked || (draft && signedIn)) setOpen(true);
    if (asked) {
      const url = new URL(window.location.href);
      url.searchParams.delete("review");
      history.replaceState(history.state, "", url);
    }
    const onOpen = (e: Event) => {
      if ((e as CustomEvent<{ slug: string }>).detail?.slug === slug) setOpen(true);
    };
    window.addEventListener(WRITE_REVIEW_EVENT, onOpen);
    const island = document.getElementById("reviews");
    if (island) island.dataset.ready = slug;
    return () => window.removeEventListener(WRITE_REVIEW_EVENT, onOpen);
  }, [slug, signedIn, existing]);

  // Keep what's typed, so closing the sheet or a failed request never loses it.
  useEffect(() => {
    if (!existing && (rating > 0 || body)) writeDraft(slug, { rating, body });
  }, [slug, existing, rating, body]);

  const uploadPhoto = async (reviewId: string): Promise<boolean> => {
    if (!photo) return true;
    let jpeg: Blob;
    try {
      jpeg = await resizeToJpeg(photo);
    } catch {
      // e.g. HEIC on a browser that can't decode it.
      setError(photoFailureMessage({ kind: "decode" }));
      return false;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), PHOTO_UPLOAD_TIMEOUT_MS);
    try {
      const res = await fetch(`/api/uploads/review-photo?review=${encodeURIComponent(reviewId)}`, {
        method: "POST",
        headers: { "content-type": "image/jpeg" },
        body: jpeg,
        signal: ctrl.signal,
      });
      if (res.ok) return true;
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setError(photoFailureMessage({ kind: "server", message: data.error }));
    } catch {
      setError(photoFailureMessage({ kind: ctrl.signal.aborted ? "timeout" : "network" }));
    } finally {
      window.clearTimeout(timer);
    }
    return false;
  };

  const finish = async (deleted = false) => {
    writeDraft(slug, null);
    // A new review, a first photo or a delete can change points; other edits can't.
    const ask = deleted || !existing || (photo !== null && !existing.photoUrl);
    const notice = signedIn && ask && cursor.current !== null ? await fetchNotice(slug, deleted ? "delete" : "post", cursor.current) : null;
    if (notice) {
      if (onSaved) setEarned(notice);
      else
        try {
          sessionStorage.setItem(EARNED_KEY, JSON.stringify(notice));
        } catch {
          // Storage blocked: no card after the reload.
        }
    }
    if (onSaved) {
      setOpen(false);
      onSaved();
    } else window.location.reload();
  };

  const submit = async () => {
    setError(null);
    if (rating < 1) {
      setError("Pick a rating from 1 to 5 stars.");
      return;
    }
    if (!signedIn) {
      writeDraft(slug, { rating, body });
      window.location.assign(loginHref);
      return;
    }
    setStatus("saving");
    // A retry after a failed photo keeps the first cursor, so the review's own points still count.
    if (!savedId) cursor.current = await ledgerCursor();
    try {
      // A retry after a failed photo re-sends the text too (PATCH), so edits
      // made meanwhile are kept.
      const method = existing || savedId ? "PATCH" : "POST";
      const { ok, data } = await send(method, { slug, rating, body, removePhoto: removePhoto && !photo });
      if (!ok || !data.id) {
        setError(publicApiMessage(data.error, "Couldn't save your review. Try again."));
        return;
      }
      setSavedId(data.id);
      if (await uploadPhoto(data.id)) await finish();
    } catch {
      setError("You're offline. Your review is kept here; try again when you're connected.");
    } finally {
      setStatus("idle");
    }
  };

  const remove = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setStatus("deleting");
    setError(null);
    cursor.current = await ledgerCursor();
    try {
      const { ok, data } = await send("DELETE", { slug });
      if (ok) await finish(true);
      else setError(publicApiMessage(data.error, "Couldn't delete your review. Try again."));
    } catch {
      setError("You're offline. Try again when you're connected.");
    } finally {
      setStatus("idle");
      setConfirmDelete(false);
    }
  };

  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!photo) return setPreview(null);
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  const shownPhoto = preview ?? (existing?.photoUrl && !removePhoto ? `/assets/${existing.photoUrl}` : null);

  const busy = status !== "idle";
  const label = existing ? "Edit your review" : "Write a review";

  return (
    <>
    {earned && <PointsEarned notice={earned} onClose={closeEarned} />}
    <BottomSheet
      open={open}
      onOpenChange={setOpen}
      title={existing ? "Your review" : `Review ${cafeName}`}
      trigger={
        <Button variant={existing ? "outline" : "default"} className="w-full sm:w-auto">
          {label}
        </Button>
      }
      footer={
        <div className="grid gap-2">
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            {existing && (
              <Button variant="outline" onClick={remove} disabled={busy} aria-live="polite">
                <Trash2 /> {confirmDelete ? "Tap again to delete" : "Delete"}
              </Button>
            )}
            <Button className="flex-1" onClick={submit} disabled={busy}>
              {status === "saving"
                ? "Saving…"
                : savedId
                  ? "Try the photo again"
                  : !signedIn
                    ? "Sign in to post"
                    : existing
                      ? "Save changes"
                      : "Post review"}
            </Button>
          </div>
        </div>
      }
    >
      <div className="grid gap-5 py-1">
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">Your rating</legend>
          <div className="flex gap-1" role="radiogroup" aria-label="Rating">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={rating === n}
                aria-label={`${n} star${n > 1 ? "s" : ""}`}
                onClick={() => setRating(n)}
                className="grid size-11 place-items-center rounded-full text-rating hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
              >
                <Star className={cn("size-8", n <= rating ? "fill-current" : "opacity-40")} aria-hidden="true" />
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-2">
          <Label htmlFor={textId}>What was it like? (optional)</Label>
          <Textarea
            id={textId}
            value={body}
            maxLength={MAX_REVIEW_CHARS}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Seating, noise, Wi-Fi, outlets, the coffee…"
            className="min-h-32"
          />
        </div>

        <div className="grid gap-2">
          <span className="text-sm font-medium">Photo (optional)</span>
          {shownPhoto ? (
            <div className="relative w-fit">
              <img src={shownPhoto} alt="Your review photo" className="max-h-48 rounded-2xl object-cover shadow-float" />
              <Button
                variant="secondary"
                size="icon-sm"
                className="absolute right-1.5 top-1.5"
                aria-label="Remove photo"
                onClick={() => {
                  setPhoto(null);
                  setRemovePhoto(true);
                  if (fileRef.current) fileRef.current.value = "";
                }}
              >
                <X />
              </Button>
            </div>
          ) : (
            <Button variant="outline" className="w-fit" onClick={() => fileRef.current?.click()}>
              <ImagePlus /> Add a photo
            </Button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
          />
          {!signedIn && photo && <p className="text-xs text-muted-foreground">Photos aren't kept while you sign in; add it again after.</p>}
        </div>
      </div>
    </BottomSheet>
    </>
  );
}
