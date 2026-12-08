import type { APIRoute } from "astro";
import { toOsmCafe, type OsmCafeRow } from "../../lib/discovery/other-cafes";
import { readPublic } from "../../lib/public-data";

// Other cafes for the regular map (approved 2026-12-08): the osm_cafes rows
// an admin refreshed from Geoapify (OpenStreetMap data), minus the hidden ones
// (RLS), read with the publishable key. The same for every visitor, so it is
// cached at the edge for 5 minutes like /api/venues.json (see middleware). No
// Geoapify call happens here or anywhere a visitor can reach.
export const prerender = false;

export const GET: APIRoute = async () => {
  try {
    const rows = await readPublic<OsmCafeRow>("osm_cafes?select=osm_ref,name,lat,lng,address,opening_hours&order=name");
    const body = { generatedAt: new Date().toISOString(), cafes: rows.map(toOsmCafe) };
    return new Response(JSON.stringify(body), { headers: { "content-type": "application/json; charset=utf-8" } });
  } catch (err) {
    // Not cached (only 200s are), so the next visitor tries again.
    console.error("[other-cafes]", err);
    return new Response(JSON.stringify({ error: "Couldn't load other cafes." }), {
      status: 502,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  }
};
