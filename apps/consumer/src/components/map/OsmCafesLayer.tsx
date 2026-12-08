import { useEffect, useMemo } from "react";
import type { GeoJSONSource, Map as MapLibreMap, PointLike } from "maplibre-gl";
import { useMap } from "@visita/ui/map";
import { GEOAPIFY_URL, type OsmCafe } from "@/lib/discovery/other-cafes";
import { MARK_NAVY, MARK_PATHS } from "@/lib/discovery/visita-mark";

// Other cafes on the regular map (approved 2026-12-08): OpenStreetMap cafes
// that aren't on Visita yet, as the navy Visita V (2026-12-08: anything
// without a 3D scan shares it). Drawn on the map canvas, so they always sit under Visita's pins
// (HTML markers above it). Names appear from zoom 15. Tapping one opens the
// "Not on Visita yet" card; the hit area is padded for fingers.

const SOURCE = "osm-cafes";
const ICONS = "osm-cafes-icons";
const LABELS = "osm-cafes-labels";
const SELECTED = "osm-cafes-selected";
const ICON = "osm-cafe-v";
/** Half the finger-sized (44 px) hit target around a tap. */
const HIT = 22;
/** The pin's width on screen at full size (the navy V of an unscanned Visita pin). */
const PIN_W = 24;

/**
 * The navy Visita V with a white outline, drawn once at 2× for sharp screens
 * (2026-12-08: every cafe without a 3D scan shares this pin).
 */
function iconImage(): ImageData | null {
  const ratio = 2;
  const pad = 2 * ratio;
  const w = PIN_W * ratio;
  const h = Math.round((w * 142) / 136);
  const canvas = document.createElement("canvas");
  canvas.width = w + pad * 2;
  canvas.height = h + pad * 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const scale = w / 136;
  ctx.translate(pad, pad);
  ctx.scale(scale, scale);
  // The brand file's space: viewBox 752 468, each path flipped (y' = 1080 - y).
  ctx.transform(1, 0, 0, -1, -752, 1080 - 468);
  const paths = MARK_PATHS.map((p) => new Path2D(p.d));
  ctx.lineJoin = "round";
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = (3 * ratio) / scale;
  for (const p of paths) ctx.stroke(p);
  ctx.fillStyle = MARK_NAVY;
  for (const p of paths) ctx.fill(p, "evenodd");
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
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
      // A soft amber glow under the tip, like a selected Visita pin.
      paint: { "circle-radius": 9, "circle-color": "#F2A23A", "circle-opacity": 0.45, "circle-blur": 0.4 },
    });
    map.addLayer({
      id: ICONS,
      type: "symbol",
      source: SOURCE,
      minzoom: 12,
      layout: {
        "icon-image": ICON,
        "icon-anchor": "bottom",
        "icon-size": ["interpolate", ["linear"], ["zoom"], 12, 0.6, 15, 1],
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
        "text-offset": [0, 0.3],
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
