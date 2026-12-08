import { useEffect, useState } from "react";
import { MapMarker, MarkerContent, useMap } from "@visita/ui/map";
import { accuracyRadiusPx, screenHeading, type LocationFix } from "@/lib/discovery/location-dot";

// "You are here" (added 2026-12-08): a white-ringed brand-blue dot, a soft
// accuracy circle sized from the reading's metres, a gentle pulse (none under
// reduced motion) and, on a phone that's moving, a cone the way it's heading.
// One look on both maps; the styles live in global.css (.visita-location-*).
// It never takes a tap: pins and the map underneath get them.

interface DotProps {
  /** Accuracy circle radius in pixels; 0 hides it. */
  accuracyPx: number;
  /** Cone angle on screen, degrees clockwise from up; null hides it. */
  heading: number | null;
}

export function LocationDot({ accuracyPx, heading }: DotProps) {
  return (
    <span className="visita-location-dot" role="img" aria-label="Your location">
      {accuracyPx > 0 && <span className="visita-location-accuracy" style={{ width: accuracyPx * 2, height: accuracyPx * 2 }} />}
      {heading !== null && <span className="visita-location-cone" style={{ transform: `translateX(-50%) rotate(${heading}deg)` }} />}
      <span className="visita-location-pulse" />
      <span className="visita-location-core" />
    </span>
  );
}

/** The dot on today's (MapLibre) map, resized as the visitor zooms. */
export function MapLibreLocationDot({ fix }: { fix: LocationFix }) {
  const { map } = useMap();
  const [view, setView] = useState({ zoom: 13, bearing: 0 });
  useEffect(() => {
    if (!map) return;
    const update = () => setView({ zoom: map.getZoom(), bearing: map.getBearing() });
    update();
    map.on("zoom", update);
    map.on("rotate", update);
    return () => {
      map.off("zoom", update);
      map.off("rotate", update);
    };
  }, [map]);
  return (
    <MapMarker longitude={fix.lng} latitude={fix.lat} anchor="center">
      <MarkerContent className="cursor-default">
        <LocationDot accuracyPx={accuracyRadiusPx(fix.accuracy, fix.lat, view.zoom, 512)} heading={screenHeading(fix.heading, view.bearing)} />
      </MarkerContent>
    </MapMarker>
  );
}
