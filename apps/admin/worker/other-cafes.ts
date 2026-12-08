import { MAX_PAGES, PAGE_SIZE, parsePlaces, placesUrl, withoutVisitaCafes, type VenuePoint } from "../src/lib/osm-cafes";
import { SAMPLE_PLACES } from "../src/lib/osm-cafes-sample";
import { isAdmin } from "./admin";

// POST /api/other-cafes/refresh (approved 2026-12-08): admin › Settings ›
// "Refresh now". Fetches Cagayan de Oro's cafes from Geoapify Places
// (OpenStreetMap data), leaves out the ones already on Visita and replaces
// the osm_cafes list in one go. The Geoapify key is a Worker secret and only
// this route uses it; visitors read the stored list from the consumer site.
// The database call runs as the admin, so RLS and is_admin() still decide.
//
// { sample: true } loads the invented cafes in osm-cafes-sample.ts instead,
// only under `vite dev` on localhost, so the flow can be tried before a key exists.

export interface OtherCafesEnv {
  GEOAPIFY_API_KEY?: string;
}

type Rest = (path: string, init?: RequestInit) => Promise<Response>;
type Json = (status: number, body: unknown) => Response;

const isLocalDev = (url: URL) => import.meta.env.DEV && ["localhost", "127.0.0.1"].includes(url.hostname);

async function fetchGeoapify(key: string): Promise<{ ok: true; features: unknown[] } | { ok: false; status: number }> {
  const features: unknown[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = placesUrl(page * PAGE_SIZE);
    url.searchParams.set("apiKey", key);
    const res = await fetch(url, { headers: { accept: "application/json" } });
    if (!res.ok) return { ok: false, status: res.status };
    const body = (await res.json().catch(() => null)) as { features?: unknown } | null;
    const got = Array.isArray(body?.features) ? body.features : [];
    features.push(...got);
    if (got.length < PAGE_SIZE) break;
  }
  return { ok: true, features };
}

export async function refreshOtherCafes(request: Request, env: OtherCafesEnv, sb: Rest, json: Json): Promise<Response> {
  if (request.method !== "POST") return json(405, { error: "Method not allowed." });
  if (!(await isAdmin(sb))) return json(403, { error: "Only admins can refresh other cafes." });

  const body = (await request.json().catch(() => null)) as { sample?: unknown } | null;
  const sample = body?.sample === true;
  if (sample && !isLocalDev(new URL(request.url))) return json(403, { error: "Sample cafes are only for local testing." });

  let features: unknown[];
  if (sample) {
    features = SAMPLE_PLACES.features;
  } else {
    const key = env.GEOAPIFY_API_KEY?.trim();
    if (!key) {
      return json(503, {
        code: "no_key",
        error: "The Geoapify key isn't set up yet, so nothing was fetched. Add it as the GEOAPIFY_API_KEY secret of the admin Worker, then try again.",
      });
    }
    const got = await fetchGeoapify(key);
    if (!got.ok) {
      console.error("[other-cafes] Geoapify answered", got.status);
      const refused = got.status === 401 || got.status === 403;
      return json(502, {
        error: refused
          ? "Geoapify refused the key. Check GEOAPIFY_API_KEY in the admin Worker's secrets."
          : "Couldn't reach Geoapify. Nothing changed; try again in a few minutes.",
      });
    }
    features = got.features;
  }

  const found = parsePlaces({ features });
  // An empty answer is far likelier a Geoapify hiccup than every cafe closing:
  // keep the current list rather than wipe the map.
  if (!found.length) return json(502, { error: "Geoapify sent back no cafes. Nothing changed; try again later." });

  const venuesRes = await sb("/rest/v1/venues?select=name,lat,lng&lat=not.is.null&lng=not.is.null");
  if (!venuesRes.ok) return json(502, { error: "Couldn't read Visita's cafes to leave them out. Nothing changed." });
  const venues = (await venuesRes.json()) as VenuePoint[];
  const { cafes, matched } = withoutVisitaCafes(found, venues);

  const saved = await sb("/rest/v1/rpc/admin_refresh_osm_cafes", { method: "POST", body: JSON.stringify({ p_cafes: cafes }) });
  if (!saved.ok) {
    console.error("[other-cafes] save failed", saved.status, await saved.text());
    return json(502, { error: "Couldn't save the cafes. Check that the database is up to date, then try again." });
  }
  const result = (await saved.json()) as { added: number; updated: number; removed: number };
  return json(200, { found: found.length, matched, stored: cafes.length, ...result, sample });
}
