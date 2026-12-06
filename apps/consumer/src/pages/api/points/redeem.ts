import type { APIRoute } from "astro";
import { isJsonRequest } from "../../../lib/server/saved";
import { json, requireSession } from "../../../lib/server/session";

// POST /api/points/redeem {voucherId} → { code, expiresAt, balance }
// Spends points on a beta-test voucher (approved 2026-12-06). The database
// checks everything (rewards on, enough points, stock left) and returns the
// running code if you already have one for this reward.
export const prerender = false;

const UUID = /^[0-9a-f-]{36}$/i;

export const POST: APIRoute = async (ctx) => {
  if (!isJsonRequest(ctx.request)) return json(415, { error: "Send JSON." });
  const session = requireSession(ctx, "Sign in to redeem rewards.");
  if (!session.ok) return session.response;
  const body = (await ctx.request.json().catch(() => null)) as { voucherId?: unknown } | null;
  const id = typeof body?.voucherId === "string" && UUID.test(body.voucherId) ? body.voucherId : null;
  if (!id) return json(400, { error: "Pick a reward." });

  const { data, error } = await session.supabase.rpc("redeem_voucher", { p_voucher: id });
  if (error) {
    // Our own messages (P0001) are written for visitors; anything else isn't.
    const mine = error.code === "P0001" || error.code === "42501";
    if (!mine) console.error("[points] redeem", error);
    return json(mine ? 409 : 500, { error: mine ? error.message : "Couldn't redeem that. Try again." });
  }
  const row = data?.[0];
  if (!row) return json(500, { error: "Couldn't redeem that. Try again." });
  return json(200, { code: row.code, expiresAt: row.expires_at, balance: row.balance });
};
