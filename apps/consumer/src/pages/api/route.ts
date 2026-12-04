import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { computeRoute } from "../../lib/server/google";
import { parsePoint } from "../../lib/server/route-params";

// GET /api/route?from=<lat,lng>&to=<lat,lng>&mode=walk|drive: the route drawn
// on the Google map when "Directions on the map" is on (approved 2026-12-05).
// Both ends must be around Cagayan de Oro, and calls are rate-limited per IP,
// since each one is billed.
export const prerender = false;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "private, no-store" } });

export const GET: APIRoute = async ({ request, url }) => {
  const key = env.GOOGLE_MAPS_SERVER_KEY;
  if (!key) return json(503, { error: "Google isn't set up." });
  const from = parsePoint(url.searchParams.get("from"));
  const to = parsePoint(url.searchParams.get("to"));
  const mode = url.searchParams.get("mode") === "drive" ? "drive" : "walk";
  if (!from || !to) return json(400, { error: "Both ends need to be in Cagayan de Oro." });

  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const { success } = await env.GOOGLE_LIMITER.limit({ key: ip });
  if (!success) return json(429, { error: "Too many requests. Try again in a minute." });

  try {
    const route = await computeRoute(from, to, mode, key);
    return route ? json(200, route) : json(404, { error: "No route found." });
  } catch (err) {
    console.error("[route]", err);
    return json(502, { error: "Couldn't reach Google." });
  }
};
