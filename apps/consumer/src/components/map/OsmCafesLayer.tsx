import { useEffect, useMemo } from "react";
import type { GeoJSONSource, Map as MapLibreMap, PointLike } from "maplibre-gl";
import { useMap } from "@visita/ui/map";
import { GEOAPIFY_URL, type OsmCafe } from "@/lib/discovery/other-cafes";

// Other cafes on the regular map (approved 2026-12-08): OpenStreetMap cafes
// that aren't on Visita yet, as small grey coffee icons like the Google map's
// other cafes. Drawn on the map canvas, so they always sit under Visita's pins
// (HTML markers above it). Names appear from zoom 15. Tapping one opens the
// "Not on Visita yet" card; the hit area is padded for fingers.

const SOURCE = "osm-cafes";
const ICONS = "osm-cafes-icons";
const LABELS = "osm-cafes-labels";
const SELECTED = "osm-cafes-selected";
const ICON = "osm-cafe-icon";
/** Matches the HomeRail legend's coffee icon. */
const GREY = "#6B7C8C";
/** Half the finger-sized (44 px) hit target around a tap. */
const HIT = 22;

// Lucide's "coffee" glyph (24-unit grid), as in the legend.
const CUP = ["M10 2v2", "M14 2v2", "M6 2v2", "M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1"];

/** An 18 px grey disc with a white cup and a white ring, drawn once at 2× for sharp screens. */
function iconImage(): ImageData | null {
  const ratio = 2;
  const size = 20 * ratio;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - ratio, 0, Math.PI * 2);
  ctx.fillStyle = GREY;
  ctx.fill();
  ctx.lineWidth = 1.5 * ratio;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();
  // The cup at 11 px inside the 20 px disc.
  const scale = (11 * ratio) / 24;
  ctx.save();
  ctx.translate((size - 24 * scale) / 2, (size - 24 * scale) / 2);
  ctx.scale(scale, scale);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 2.25;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const d of CUP) ctx.stroke(new Path2D(d));
  ctx.restore();
  return ctx.getImageData(0, 0, size, size);
}

/** The OSM cafe under a tap, if any (nearest first). */
export function otherCafeAt(map: MapLibreMap, point: { x: number; y: number }): string | null {
  if (!map.getLayer(ICONS)) return null;
  const box: [PointLike, PointLike] = [
    [point.x - HIT, point.y - HIT],
    [point.x + HIT, point.y + HIT],
  ];
  const hits = map.queryRenderedFeatures(box, { layers: [ICONS] });
  let best: { id: string; d: number } | null = null;
  for (const f of hits) {
    const id = f.properties?.id;
    if (typeof id !== "string" || f.geometry.type !== "Point") continue;
    const p = map.project(f.geometry.coordinates as [number, number]);
    const d = (p.x - point.x) ** 2 + (p.y - point.y) ** 2;
    if (!best || d < best.d) best = { id, d };
  }
  return best?.id ?? null;
}

interface Props {
  cafes: OsmCafe[];
  selectedId: string | null;
  onSelect: (cafe: OsmCafe) => void;
}

export function OsmCafesLayer({ cafes, selectedId, onSelect }: Props) {
  const { map, isLoaded } = useMap();
  const data = useMemo<GeoJSON.FeatureCollection<GeoJSON.Point>>(
    () => ({
      type: "FeatureCollection",
      features: cafes.map((c) => ({ type: "Feature", geometry: { type: "Point", coordinates: [c.lng, c.lat] }, properties: { id: c.id, name: c.name } })),
    }),
    [cafes],
  );

  // Source and layers, added once the style is ready.
  useEffect(() => {
    if (!isLoaded || !map) return;
    if (!map.hasImage(ICON)) {
      const image = iconImage();
      if (image) map.addImage(ICON, image, { pixelRatio: 2 });
    }
    map.addSource(SOURCE, {
      type: "geojson",
      data: { type: "FeatureCollection", features: [] },
      // Shown in the map's credits while other cafes are on (Geoapify's free plan asks for it;
      // OpenStreetMap is already credited by the basemap).
      attribution: `<a href="${GEOAPIFY_URL}" target="_blank" rel="noopener">Powered by Geoapify</a>`,
    });
    map.addLayer({
      id: SELECTED,
      type: "circle",
      source: SOURCE,
      filter: ["==", ["get", "id"], ""],
      paint: { "circle-radius": 15, "circle-color": "#46627F", "circle-opacity": 0.25 },
    });
    map.addLayer({
      id: ICONS,
      type: "symbol",
      source: SOURCE,
      minzoom: 12,
      layout: {
        "icon-image": ICON,
        "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.7, 15, 1],
        "icon-allow-overlap": true,
        "icon-ignore-placement": true,
      },
    });
    map.addLayer({
      id: LABELS,
      type: "symbol",
      source: SOURCE,
      minzoom: 15,
      layout: {
        "text-field": ["get", "name"],
        "text-font": ["Noto Sans Medium"],
        "text-size": 11,
        "text-anchor": "top",
        "text-offset": [0, 0.9],
        "text-max-width": 8,
        "text-optional": true,
      },
      paint: { "text-color": "#56636F", "text-halo-color": "#ffffff", "text-halo-width": 1.25 },
    });

    const enter = () => (map.getCanvas().style.cursor = "pointer");
    const leave = () => (map.getCanvas().style.cursor = "");
    map.on("mouseenter", ICONS, enter);
    map.on("mouseleave", ICONS, leave);
    return () => {
      map.off("mouseenter", ICONS, enter);
      map.off("mouseleave", ICONS, leave);
      try {
        for (const id of [LABELS, ICONS, SELECTED]) if (map.getLayer(id)) map.removeLayer(id);
        if (map.getSource(SOURCE)) map.removeSource(SOURCE);
      } catch {
        // The style may be mid-reload.
      }
    };
  }, [isLoaded, map]);

  useEffect(() => {
    if (!isLoaded || !map) return;
    (map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(data);
  }, [isLoaded, map, data]);

  useEffect(() => {
    if (!isLoaded || !map?.getLayer(SELECTED)) return;
    map.setFilter(SELECTED, ["==", ["get", "id"], selectedId ?? ""]);
  }, [isLoaded, map, selectedId]);

  useEffect(() => {
    if (!isLoaded || !map) return;
    const onClick = (e: { point: { x: number; y: number } }) => {
      const id = otherCafeAt(map, e.point);
      const cafe = id ? cafes.find((c) => c.id === id) : undefined;
      if (cafe) onSelect(cafe);
    };
    map.on("click", onClick);
    return () => {
      map.off("click", onClick);
    };
  }, [isLoaded, map, cafes, onSelect]);

  return null;
}
