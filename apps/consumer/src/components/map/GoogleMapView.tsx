/// <reference types="google.maps" />
import { useCallback, useEffect, useImperativeHandle, useState, type Ref } from "react";
import { AdvancedMarker, APIProvider, Map as GoogleMap, useMap, type MapCameraChangedEvent } from "@vis.gl/react-google-maps";
import { Loader2, Locate, Minus, Plus } from "lucide-react";
import { cn } from "@visita/ui/utils";
import { CDO_BOUNDS, CDO_CENTER } from "@/lib/discovery/map-style";
import type { OtherCafe } from "@/lib/discovery/google";
import type { MapVenue } from "@/lib/discovery/venues";
import type { Coords } from "@/lib/venue/distance";
import { VenuePin } from "./VenuePin";

// The visitor map on Google Maps (approved 2026-12-05), used when an admin
// turns "Use Google Maps" on. Same pins as today's map (amber = step inside in
// 3D); other cafes from Google are small grey dots. The Map ID's cloud style
// hides Google's own shop and cafe icons, so only our pins show. Google's logo
// and terms stay visible (their rules); see global.css for where they sit.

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
  others: OtherCafe[];
  selectedOther: string | null;
  onSelectOther: (o: OtherCafe) => void;
  onMapClick: () => void;
  onLocate: (c: Coords) => void;
  here: Coords | null;
  route: Coords[] | null;
  /** Space the panels over the map take, so routes and panning stay visible. */
  padding: { top: number; right: number; bottom: number; left: number };
  controlsClassName?: string;
  controlsPosition: "bottom-right" | "top-right";
  handle: Ref<GoogleMapHandle>;
}

// Google's zoom levels are one step closer than today's map (256 px tiles
// against 512), so 14 here frames the city like 13 does there.
const START_ZOOM = 14;
/** Grey dots hide when zoomed out past the city view, so the overview stays calm. */
const OTHERS_MIN_ZOOM = 13;

export function GoogleMapView(props: Props) {
  return (
    <APIProvider apiKey={props.apiKey} region="PH" language="en">
      <MapInner {...props} />
    </APIProvider>
  );
}

function MapInner({ mapId, pins, selected, onSelect, others, selectedOther, onSelectOther, onMapClick, onLocate, here, route, padding, controlsClassName, controlsPosition, handle }: Props) {
  const map = useMap();
  const [zoom, setZoom] = useState(START_ZOOM);

  useImperativeHandle(
    handle,
    () => ({
      panTo: (c) => {
        if (!map) return;
        map.panTo(c);
        // panTo centres the point in the whole map; nudge it clear of the panels.
        map.panBy((padding.right - padding.left) / 2, (padding.bottom - padding.top) / 2);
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
        clickableIcons={false}
        gestureHandling="greedy"
        keyboardShortcuts
        colorScheme="LIGHT"
        onClick={onMapClick}
        onZoomChanged={(e: MapCameraChangedEvent) => setZoom(e.detail.zoom)}
        className="visita-gmap size-full"
      >
        {zoom >= OTHERS_MIN_ZOOM &&
          others.map((o) => (
            <AdvancedMarker key={o.id} position={o} zIndex={o.id === selectedOther ? 5 : 1} onClick={() => onSelectOther(o)} title="Cafe not on Visita yet">
              <span
                className={cn(
                  "block rounded-full border-[2.5px] border-white bg-[#8A9AAB] shadow-[0_3px_6px_rgba(4,44,83,0.25)] transition-transform",
                  o.id === selectedOther ? "size-6 bg-[#46627F] shadow-[0_0_0_5px_rgba(70,98,127,0.25)]" : "size-3.5",
                )}
              />
            </AdvancedMarker>
          ))}
        {pins.map((v) => (
          <AdvancedMarker key={v.slug} position={{ lat: v.lat, lng: v.lng }} zIndex={v.slug === selected ? 30 : v.scanned ? 20 : 10}>
            <VenuePin name={v.name} scanned={v.scanned} selected={v.slug === selected} onSelect={() => onSelect(v)} />
          </AdvancedMarker>
        ))}
        {here && (
          <AdvancedMarker position={here} zIndex={40} title="You are here">
            <span className="block size-5 rounded-full border-[3px] border-white bg-primary shadow-[0_0_0_6px_rgba(24,95,165,0.25)]" />
          </AdvancedMarker>
        )}
        <RouteLine path={route} />
      </GoogleMap>
      <Controls className={controlsClassName} position={controlsPosition} onLocate={onLocate} />
    </>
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
function Controls({ className, position, onLocate }: { className?: string; position: "bottom-right" | "top-right"; onLocate: (c: Coords) => void }) {
  const map = useMap();
  const [locating, setLocating] = useState(false);
  const zoomBy = (d: number) => map?.setZoom((map.getZoom() ?? START_ZOOM) + d);
  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const c = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        map?.panTo(c);
        map?.setZoom(15);
        onLocate(c);
        setLocating(false);
      },
      () => setLocating(false),
      { timeout: 10000 },
    );
  }, [map, onLocate]);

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
