import type { LayerSpecification, StyleSpecification } from "maplibre-gl";
import { layers, namedFlavor } from "@protomaps/basemaps";

// The discovery map's basemap: a Protomaps vector extract of Cagayan de Oro
// served from our R2 bucket (see infra/r2/README.md). No API key, no per-use
// cost, and no commercial-licence issue. Fonts and icons come from the
// Protomaps assets site. Colours are provisional, like the rest of the
// branding: the "light" flavour until the final design says otherwise.

/** Downtown Cagayan de Oro, [lng, lat]. */
export const CDO_CENTER: [number, number] = [124.6465, 8.4822];

/** The basemap extract's bounds; panning stops here so the map never runs out. */
export const CDO_BOUNDS: [[number, number], [number, number]] = [
  [124.38, 8.22],
  [124.88, 8.65],
];

const ASSETS = "https://protomaps.github.io/basemaps-assets";

export function mapStyle(basemapUrl: string): StyleSpecification {
  const flavor = { ...namedFlavor("light") }; // a copy: namedFlavor may return a shared constant
  // Beyond the CDO extract there's no data; painting the background in the
  // land colour stops the tilted view showing a grey slab at the edges.
  flavor.background = flavor.earth;
  return {
    version: 8,
    glyphs: `${ASSETS}/fonts/{fontstack}/{range}.pbf`,
    sprite: `${ASSETS}/sprites/v4/light`,
    sources: {
      protomaps: {
        type: "vector",
        url: `pmtiles://${basemapUrl}`,
        attribution: '<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>',
      },
    },
    layers: layers("protomaps", flavor, { lang: "en" }),
  };
}

/**
 * 3D buildings (approved 2026-12-08, behind the admin "3D buildings" switch):
 * OpenStreetMap's building shapes drawn as blocks from zoom 15, rising between
 * zoom 15 and 16 (below that the tiles merge buildings and round heights).
 * Buildings without a height in OpenStreetMap get one storey (4 m); the
 * mapped landmarks (malls, hotels, towers) stand taller. Added under the
 * labels, so street and place names stay readable; Visita's pins are HTML
 * markers above the map, so buildings never hide them.
 */
export const BUILDINGS_3D_ID = "buildings-3d";

export function buildings3dLayer(): LayerSpecification {
  const height = ["coalesce", ["get", "height"], 4];
  return {
    id: BUILDINGS_3D_ID,
    type: "fill-extrusion",
    source: "protomaps",
    "source-layer": "buildings",
    minzoom: 15,
    filter: ["in", ["get", "kind"], ["literal", ["building", "building_part"]]],
    paint: {
      // A soft grey, a little darker for tall buildings, so landmarks read.
      "fill-extrusion-color": ["interpolate", ["linear"], height, 0, "#e3e7ec", 40, "#c9d2dc"],
      "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 15, 0, 16, height],
      "fill-extrusion-base": ["interpolate", ["linear"], ["zoom"], 15, 0, 16, ["coalesce", ["get", "min_height"], 0]],
      "fill-extrusion-opacity": 0.9,
      "fill-extrusion-vertical-gradient": true,
    },
  } as unknown as LayerSpecification;
}

/** The first label layer: 3D buildings go just under it. */
export function firstLabelLayer(layerIds: { id: string; type: string }[]): string | undefined {
  return layerIds.find((l) => l.type === "symbol")?.id;
}
