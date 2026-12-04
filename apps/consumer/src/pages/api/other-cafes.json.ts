import type { APIRoute } from "astro";
import { env, waitUntil } from "cloudflare:workers";
import { CDO_BOUNDS } from "../../lib/discovery/map-style";
import { toMapVenue } from "../../lib/discovery/venues";
import { loadPublishedCafes } from "../../lib/venue/load";
import { collectCafes, type Rect } from "../../lib/server/google";
import { needsRefresh, readOtherCafes, refreshOtherCafes, withoutVisitaCafes, type OtherCafe } from "../../lib/server/other-cafes";

// GET /api/other-cafes.json: the grey pins, cafes on Google that aren't on
// Visita yet (approved 2026-12-05). Place ids and coordinates only; the map
// fetches a cafe's name and details when it's tapped. Only the Google map
// asks for this (Google's terms: their place data only on a Google map).
// A list older than 25 days is refreshed in the background.
export const prerender = false;

const AREA: Rect = { west: CDO_BOUNDS[0][0], south: CDO_BOUNDS[0][1], east: CDO_BOUNDS[1][0], north: CDO_BOUNDS[1][1] };

const json = (status: number, body: unknown, cache = "public, max-age=300") =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": cache } });

// Local dev runs against the hosted database, which may not have the table yet:
// keep a collected list in memory instead.
let devList: OtherCafe[] | null = null;

export const GET: APIRoute = async () => {
  const key = env.GOOGLE_MAPS_SERVER_KEY;
  const { cafes: visitaRows } = await loadPublishedCafes();
  const visita = visitaRows.map(toMapVenue);

  let others: OtherCafe[];
  try {
    const { cafes, newest } = await readOtherCafes();
    others = cafes;
    if (key && needsRefresh(newest)) {
      waitUntil(refreshOtherCafes(AREA, key).catch((err) => console.error("[other-cafes] refresh failed", err)));
    }
  } catch (err) {
    if (!import.meta.env.DEV || !key) {
      console.error("[other-cafes]", err);
      return json(503, { cafes: [] }, "no-store");
    }
    devList ??= (await collectCafes(AREA, key)).places;
    others = devList;
  }

  return json(200, { cafes: withoutVisitaCafes(others, visita) });
};
