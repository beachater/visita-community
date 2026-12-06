import type { APIRoute } from "astro";
import { ledgerCursor, loadReviewNotice } from "../../../lib/points/server";
import { json, publishedVenueId, requireSession } from "../../../lib/server/session";

// The card after posting or deleting a review (approved 2026-12-06):
//   GET /api/points/review                              → { after }   before saving
//   GET /api/points/review?slug=s&action=post|delete&after=n → { notice }
// `after` is the newest ledger row before the save, so only what that save
// (and its photo) did counts. notice is null when there's nothing to show.
export const prerender = false;

export const GET: APIRoute = async (ctx) => {
  const session = requireSession(ctx, "Sign in to see your points.");
  if (!session.ok) return session.response;
  const slug = ctx.url.searchParams.get("slug");
  const action = ctx.url.searchParams.get("action") === "delete" ? "delete" : "post";
  const after = Number(ctx.url.searchParams.get("after"));
  try {
    if (!slug) return json(200, { after: await ledgerCursor(session.supabase, session.user.id) });
    const venueId = await publishedVenueId(session.supabase, slug);
    if (!venueId || !Number.isSafeInteger(after) || after < 0) return json(200, { notice: null });
    return json(200, { notice: await loadReviewNotice(session.supabase, session.user.id, venueId, action, after) });
  } catch (err) {
    console.error("[points] review notice", err);
    return json(200, { notice: null });
  }
};
