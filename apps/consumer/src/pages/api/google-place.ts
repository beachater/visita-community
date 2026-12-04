import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { GoogleError, PLACE_ID, placeDetails } from "../../lib/server/google";

// GET /api/google-place?id=<place id>: one other cafe's name, rating, hours
// and photo, for the card that opens when its grey pin is tapped (approved
// 2026-12-05). Passed straight through from Google: never stored or cached,
// per Google's terms. Rate-limited per IP, since each call is billed.
export const prerender = false;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" } });

export const GET: APIRoute = async ({ request, url }) => {
  const key = env.GOOGLE_MAPS_SERVER_KEY;
  if (!key) return json(503, { error: "Google isn't set up." });
  const id = url.searchParams.get("id") ?? "";
  if (!PLACE_ID.test(id)) return json(400, { error: "Not a place id." });

  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const { success } = await env.GOOGLE_LIMITER.limit({ key: ip });
  if (!success) return json(429, { error: "Too many requests. Try again in a minute." });

  try {
    return json(200, await placeDetails(id, key));
  } catch (err) {
    console.error("[google-place]", err);
    const status = err instanceof GoogleError && err.status === 404 ? 404 : 502;
    return json(status, { error: status === 404 ? "Google doesn't know this place." : "Couldn't reach Google." });
  }
};
