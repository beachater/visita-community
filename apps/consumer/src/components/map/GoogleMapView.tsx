/// <reference types="google.maps" />
import { prefersReducedMotion } from "@/lib/motion";
import { useCallback, useEffect, useImperativeHandle, useState, type Ref } from "react";
import { AdvancedMarker, APIProvider, Map as GoogleMap, useMap, type MapMouseEvent } from "@vis.gl/react-google-maps";
import { Loader2, Locate, Minus, Plus } from "lucide-react";
import { cn } from "@visita/ui/utils";
import { CDO_BOUNDS, CDO_CENTER } from "@/lib/discovery/map-style";
import type { OtherCafe } from "@/lib/discovery/google";
import { accuracyRadiusPx, screenHeading, type LocationFix } from "@/lib/discovery/location-dot";
import type { MapVenue } from "@/lib/discovery/venues";
import type { Coords } from "@/lib/venue/distance";
import { LocationDot } from "./LocationDot";
import { VenuePin } from "./VenuePin";

// The visitor map on Google Maps (approved 2026-12-05), used when an admin
// turns "Use Google Maps" on. Same pins as today's map (amber = step inside in
// 3D). Other cafes are Google's own cafe icons (2026-12-05: names appear as
// you zoom in and Google thins them out when zoomed out, at no extra cost);
// the Map ID's cloud style keeps cafes and hides other businesses. With
// "Show other cafes" on, tapping one opens our card instead of Google's.
// Google's logo and terms stay visible (their rules); see global.css.

export interface GoogleMapHandle {
  panTo: (c: Coords) => void;
  /** Fit a route on screen, clear of the panels over the map. */
  fitPath: (path: Coords[]) => void;
}

interface Props {
  apiKey: string;
  mapId: string;
  pins: (MapVenue & { lat: number; lng: number })[];
  selected: string | null;
  onSelect: (v: MapVenue) => void;
  /** Tapping one of Google's cafe icons opens our card (the "Show other cafes" switch). */
  othersClickable: boolean;
  selectedOther: OtherCafe | null;
  /** A Google place was tapped; the explorer decides whether it's a Visita cafe. */
  onSelectPlace: (o: OtherCafe) => void;
  onMapClick: () => void;
  onLocate: (c: Coords) => void;
  /** The locate tap found nothing; null when the browser has no geolocation. */
  onLocateError: (error: GeolocationPositionError | null) => void;
  /** The visitor's blue dot; accuracy and heading are null when unknown. */
  here: LocationFix | null;
  route: Coords[] | null;
  /** Space the panels over the map take, so routes and panning stay visible. */
  padding: { top: number; right: number; bottom: number; left: number };
  /** Room panels take when locating (the phone sheet included), read at the time of the tap. */
  locatePadding?: () => { top: number; right: number; bottom: number; left: number };
  controlsClassName?: string;
  controlsPosition: "bottom-right" | "top-right";
  handle: Ref<GoogleMapHandle>;
}

// Google's zoom levels are one step closer than today's map (256 px tiles
// against 512), so 14 here frames the city like 13 does there.
const START_ZOOM = 14;

export function GoogleMapView(props: Props) {
  return (
    <APIProvider apiKey={props.apiKey} region="PH" language="en">
      <MapInner {...props} />
    </APIProvider>
  );
}

/** A centre that puts `c` in the middle of the area the panels leave free. */
function clearCentre(map: google.maps.Map, c: google.maps.LatLngLiteral, padding: Props["padding"]): google.maps.LatLngLiteral | google.maps.LatLng {
  const proj = map.getProjection();
  const zoom = map.getZoom();
  if (!proj || zoom == null) return c;
  const scale = 2 ** zoom;
  const p = proj.fromLatLngToPoint(c);
  if (!p) return c;
  return proj.fromPointToLatLng(new google.maps.Point(p.x + (padding.right - padding.left) / 2 / scale, p.y + (padding.bottom - padding.top) / 2 / scale)) ?? c;
}

function MapInner({ mapId, pins, selected, onSelect, othersClickable, selectedOther, onSelectPlace, onMapClick, onLocate, onLocateError, here, route, padding, locatePadding, controlsClassName, controlsPosition, handle }: Props) {
  const map = useMap();

  const onClick = (e: MapMouseEvent) => {
    const { placeId, latLng } = e.detail;
    if (placeId && latLng && othersClickable) {
      e.stop(); // No Google pop-up: our card opens instead.
      onSelectPlace({ id: placeId, lat: latLng.lat, lng: latLng.lng });
      return;
    }
    onMapClick();
  };

  useImperativeHandle(
    handle,
    () => ({
      panTo: (c) => {
        if (!map) return;
        // One move to a centre offset clear of the panels (was panTo + panBy, two
        // animated steps); jump instead of gliding under reduced motion.
        const target = clearCentre(map, c, padding);
        if (prefersReducedMotion()) map.setCenter(target);
        else map.panTo(target);
      },
      fitPath: (path) => {
        if (!map || !path.length) return;
        const bounds = new google.maps.LatLngBounds();
        path.forEach((p) => bounds.extend(p));
        map.fitBounds(bounds, { top: padding.top + 24, right: padding.right + 24, bottom: padding.bottom + 24, left: padding.left + 24 });
      },
    }),
    [map, padding],
  );

  return (
    <>
      <GoogleMap
        mapId={mapId}
        defaultCenter={{ lat: CDO_CENTER[1], lng: CDO_CENTER[0] }}
        defaultZoom={START_ZOOM}
        defaultTilt={30}
        minZoom={12}
        maxZoom={19}
        restriction={{ latLngBounds: { west: CDO_BOUNDS[0][0], south: CDO_BOUNDS[0][1], east: CDO_BOUNDS[1][0], north: CDO_BOUNDS[1][1] }, strictBounds: false }}
        disableDefaultUI
        clickableIcons={othersClickable}
        gestureHandling="greedy"
        keyboardShortcuts
        colorScheme="LIGHT"
        onClick={onClick}
        className="visita-gmap size-full"
      >
        {selectedOther && (
          // Marks the tapped cafe while its card is open.
          <AdvancedMarker position={selectedOther} zIndex={5} title="Selected cafe">
            <span className="block size-6 rounded-full border-[3px] border-white bg-[#46627F] shadow-[0_0_0_6px_rgba(70,98,127,0.25)]" />
          </AdvancedMarker>
        )}
        {pins.map((v) => (
          <AdvancedMarker key={v.slug} position={{ lat: v.lat, lng: v.lng }} zIndex={v.slug === selected ? 30 : v.scanned ? 20 : 10}>
            <VenuePin name={v.name} scanned={v.scanned} selected={v.slug === selected} onSelect={() => onSelect(v)} />
          </AdvancedMarker>
        ))}
        {/* Under every pin (was zIndex 40, above them; changed 2026-12-08). */}
        {here && <GoogleLocationDot fix={here} />}
        <RouteLine path={route} />
      </GoogleMap>
      <Controls className={controlsClassName} position={controlsPosition} onLocate={onLocate} onLocateError={onLocateError} padding={locatePadding ?? (() => padding)} />
    </>
  );
}

/** The same blue dot as today's map; Google's zoom steps use 256 px tiles. */
function GoogleLocationDot({ fix }: { fix: LocationFix }) {
  const map = useMap();
  const [view, setView] = useState({ zoom: START_ZOOM, heading: 0 });
  useEffect(() => {
    if (!map) return;
    const update = () => setView({ zoom: map.getZoom() ?? START_ZOOM, heading: map.getHeading() ?? 0 });
    update();
    const listeners = [map.addListener("zoom_changed", update), map.addListener("heading_changed", update)];
    return () => listeners.forEach((l) => l.remove());
  }, [map]);
  return (
    <AdvancedMarker position={fix} zIndex={1} anchorLeft="-50%" anchorTop="-50%" className="pointer-events-none">
      <LocationDot accuracyPx={accuracyRadiusPx(fix.accuracy, fix.lat, view.zoom, 256)} heading={screenHeading(fix.heading, view.heading)} />
    </AdvancedMarker>
  );
}

/** The route: a white casing under a brand-blue line. */
function RouteLine({ path }: { path: Coords[] | null }) {
  const map = useMap();
  useEffect(() => {
    if (!map || !path?.length) return;
    const casing = new google.maps.Polyline({ path, map, strokeColor: "#ffffff", strokeWeight: 10, strokeOpacity: 1, zIndex: 1 });
    const line = new google.maps.Polyline({ path, map, strokeColor: "#185FA5", strokeWeight: 6, strokeOpacity: 1, zIndex: 2 });
    return () => {
      casing.setMap(null);
      line.setMap(null);
    };
  }, [map, path]);
  return null;
}

const positionClasses = { "top-right": "top-2 right-2", "bottom-right": "bottom-10 right-2" };

/** The same zoom and locate buttons as today's map. */
function Controls({ className, position, onLocate, onLocateError, padding }: { className?: string; position: "bottom-right" | "top-right"; onLocate: (c: Coords) => void; onLocateError: (error: GeolocationPositionError | null) => void; padding?: () => Props["padding"] }) {
  const map = useMap();
  const [locating, setLocating] = useState(false);
  const zoomBy = (d: number) => map?.setZoom((map.getZoom() ?? START_ZOOM) + d);
  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) return onLocateError(null);
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const c = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        map?.setZoom(15);
        // Centre within the area the panels (and the phone sheet) leave free.
        if (map) map.panTo(padding ? clearCentre(map, c, padding()) : c);
        onLocate(c);
        setLocating(false);
      },
      (error) => {
        onLocateError(error); // A short toast instead of nothing (2026-12-08).
        setLocating(false);
      },
      { timeout: 10000 },
    );
  }, [map, onLocate, onLocateError]);

  const button = "flex size-10 items-center justify-center rounded-full transition-colors hover:bg-muted active:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 md:size-9";
  const group = "surface-raised flex flex-col overflow-hidden rounded-full p-0.5 text-foreground";
  return (
    <div className={cn("absolute z-10 flex flex-col gap-2.5", positionClasses[position], className)}>
      <div className={group}>
        <button type="button" className={button} aria-label="Zoom in" onClick={() => zoomBy(1)}><Plus className="size-4" /></button>
        <button type="button" className={button} aria-label="Zoom out" onClick={() => zoomBy(-1)}><Minus className="size-4" /></button>
      </div>
      <div className={group}>
        <button type="button" className={button} aria-label="Find my location" onClick={locate} disabled={locating}>
          {locating ? <Loader2 className="size-4 animate-spin" /> : <Locate className="size-4" />}
        </button>
      </div>
    </div>
  );
}
