import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useStore } from "@nanostores/react";
import { toast } from "sonner";
import { Map, MapControls, MapMarker, MarkerContent, type MapRef } from "@visita/ui/map";
import { Toaster } from "@visita/ui/sonner";
import { cn } from "@visita/ui/utils";
import { fetchVenues, type VenuesPayload } from "@/lib/discovery/api";
import { demandKey, requestScan } from "@/lib/discovery/demand-client";
import { activeFilterCount, activeFilterNames, applyFilters, EMPTY_FILTERS, filterOptions, type Filters } from "@/lib/discovery/filters";
import { track } from "@/lib/analytics/track";
import { sortVenues, withDistance } from "@/lib/discovery/sort";
import { currentPosition, formatDistance, haversineMeters, type Coords } from "@/lib/venue/distance";
import { defaultMode, fetchRoute, googleMapConfig, type OtherCafe, type RouteResult, type TravelMode } from "@/lib/discovery/google";
import { fetchOsmCafes, type OsmCafe } from "@/lib/discovery/other-cafes";
import { DEFAULT_SETTINGS, loadPlatformSettings, type PlatformSettings } from "@/lib/settings/platform";
import { googleMapsUrl } from "@/lib/venue/directions";
import { $demanded, $saved } from "@/lib/visitor/stores";
import { BUILDINGS_3D_ID, buildings3dLayer, CDO_BOUNDS, CDO_CENTER, firstLabelLayer, mapStyle } from "@/lib/discovery/map-style";
import { pinnable, toWalkthrough, type MapVenue } from "@/lib/discovery/venues";
import { getDeviceProfile } from "@/lib/splat/device";
import { splatSrc } from "@/lib/splat/source";
import { isOpenAt } from "@/lib/venue/hours";
import { useDirections, type DirectionsTarget } from "../directions/useDirections";
import { WalkthroughReviews } from "../reviews/WalkthroughReviews";
import { MenuSheet } from "../venue/MenuSheet";
import { WalkthroughScreen } from "../walkthrough/WalkthroughScreen";
import { SignInToStepInside, isSignedIn } from "../walkthrough/SignInToStepInside";
import { DetailsPanel } from "./DetailsPanel";
import { GoogleMapView, type GoogleMapHandle } from "./GoogleMapView";
import { OtherCafeCard, type DirectionsTo } from "./OtherCafeCard";
import { OsmCafesLayer, otherCafeAt } from "./OsmCafesLayer";
import { RouteCard } from "./RouteCard";
import { Dock } from "./Dock";
import { Box, SlidersHorizontal } from "lucide-react";
import { FilterPanel, FilterSheet } from "./FilterSheet";
import { HomeRail } from "./HomeRail";
import { PinCard } from "./PinCard";
import { SearchBar } from "./SearchBar";
import { MenuButton } from "./MenuButton";
import { flushSync } from "react-dom";
import { prefersReducedMotion, useLatest, usePresence } from "@/lib/motion";
import { PinNames, VenuePin } from "./VenuePin";
import { MapLibreLocationDot } from "./LocationDot";
import { useLocationWatch } from "./useLocationWatch";
import { locateErrorMessage, type LocationFix } from "@/lib/discovery/location-dot";
import { BASEMAP_KEY, setupMapLibre } from "./setup";

setupMapLibre();

// PRD 4.1 discovery: the Cagayan de Oro map with a pin for every cafe. Tapping
// a pin opens its card (on a computer, the full details panel on the left);
// "Enter 3D walkthrough" opens the walkthrough over the map and puts
// /cafe/<slug> in the address bar, so the link is shareable and Back returns
// to the map exactly as it was.

interface Props {
  /** "full": /explore, the whole screen. "hero": the top of the home page. */
  mode: "full" | "hero";
  /** The list card's heading and line under it, when not the home page. */
  title?: string;
  lede?: string;
}

/** The house ease-out curve (cubic ease-out, like --ease-out-soft) for MapLibre camera moves. */
function easeOutSoft(t: number): number {
  return 1 - (1 - t) ** 3;
}

export function MapExplorer({ mode, title, lede }: Props) {
  const [data, setData] = useState<VenuesPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [walkthrough, setWalkthrough] = useState<string | null>(null);
  const [signInFor, setSignInFor] = useState<MapVenue | null>(null);
  const mapRef = useRef<MapRef>(null);
  const pushed = useRef(false);
  const profile = useMemo(getDeviceProfile, []);
  const directions = useDirections();
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [showUnknown, setShowUnknown] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterPanel = usePresence(filtersOpen, 280);
  const [openNow, setOpenNow] = useState(false);
  const [threeDOnly, setThreeDOnly] = useState(false);
  const [cardHeight, setCardHeight] = useState(0);
  const cardRef = useRef<HTMLDivElement>(null);
  const paddingRef = useRef({ top: 80, right: 24, bottom: 24, left: 24 });
  const [here, setHere] = useState<Coords | null>(null);
  const [demandPending, setDemandPending] = useState(false);
  const savedSlugs = useStore($saved);
  const desktop = useDesktop();
  // Home on a computer: list column on the left, map on the right.
  const railMode = mode === "hero" && desktop;
  const [reviewsOpen, setReviewsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const demandedSlugs = useStore($demanded);

  // Google Maps behind the admin switch (approved 2026-12-05). The map waits
  // for the settings so it never loads one map and then swaps to the other.
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  useEffect(() => {
    let live = true;
    void loadPlatformSettings().then((s) => live && setSettings(s), () => live && setSettings(DEFAULT_SETTINGS));
    return () => {
      live = false;
    };
  }, []);
  const googleConfig = useMemo(googleMapConfig, []);
  const useGoogle = Boolean(settings?.googleMaps && googleConfig);
  const googleRef = useRef<GoogleMapHandle>(null);
  const [selectedOther, setSelectedOther] = useState<OtherCafe | null>(null);

  // The blue location dot (added 2026-12-08). It follows the visitor only once
  // they have allowed location (`here` is set by a locate tap or directions),
  // pauses while the 3D walkthrough covers the map, and is never stored or sent.
  const liveFix = useLocationWatch(Boolean(here) && !walkthrough);
  const dot: LocationFix | null = liveFix ?? (here ? { ...here, accuracy: null, heading: null } : null);
  const onLocateError = useCallback((error: GeolocationPositionError | null) => toast(locateErrorMessage(error?.code ?? null)), []);
  // Other cafes on the regular map (approved 2026-12-08): the source follows
  // the map. Google's own cafe icons on the Google map; OpenStreetMap cafes
  // (stored list, /api/other-cafes.json) on this one. Never both.
  const showOsmCafes = Boolean(settings?.otherCafes) && !useGoogle;
  const [osmCafes, setOsmCafes] = useState<OsmCafe[]>([]);
  useEffect(() => {
    if (!showOsmCafes) return setOsmCafes([]);
    const ctrl = new AbortController();
    // A failed list just means no other cafes; Visita's pins are what matter.
    fetchOsmCafes(ctrl.signal).then(setOsmCafes, (e: unknown) => {
      if ((e as DOMException)?.name !== "AbortError") console.warn("[other-cafes]", e);
    });
    return () => ctrl.abort();
  }, [showOsmCafes]);

  // Directions drawn on the Google map, when "Directions on the map" is on.
  const [routeTo, setRouteTo] = useState<{ target: DirectionsTarget; from: Coords; to: Coords } | null>(null);
  const [routeMode, setRouteMode] = useState<TravelMode>("walk");
  const [route, setRoute] = useState<RouteResult | null>(null);
  const [routeFailed, setRouteFailed] = useState(false);

  useEffect(() => {
    const ctrl = new AbortController();
    fetchVenues(ctrl.signal)
      .then(setData)
      .catch((e: unknown) => {
        if ((e as DOMException)?.name !== "AbortError") setError("Couldn't load cafes. Check your connection and reload.");
      });
    return () => ctrl.abort();
  }, []);

  // PMTiles needs an absolute URL; the basemap is served from our own domain.
  // With other cafes on, the basemap's own cafe icons step aside for ours.
  const style = useMemo(() => mapStyle(new URL(splatSrc(BASEMAP_KEY), location.href).href, { hideCafePois: showOsmCafes }), [showOsmCafes]);
  const venues = data?.venues ?? [];
  // Filters come from amenity definitions marked filterable (plus price and 24/7).
  const options = useMemo(() => filterOptions(data?.definitions ?? []), [data]);
  const filterResult = useMemo(() => applyFilters(venues, filters, showUnknown), [venues, filters, showUnknown]);
  const visibleResult = useMemo(() => ({
    ...filterResult,
    shown: filterResult.shown.filter((v) =>
      (!threeDOnly || v.scanned) && (!openNow || isOpenAt(v.hours, new Date()) === true)),
  }), [filterResult, openNow, threeDOnly]);
  const pins = visibleResult.shown.filter(pinnable);
  const lists = useMemo(() => {
    const visible = openNow ? venues.filter((v) => isOpenAt(v.hours, new Date()) === true) : venues;
    const ranked = withDistance(sortVenues(visible, here), here);
    return {
      scanned: ranked.filter((v) => v.scanned),
      topPicks: ranked.filter((v) => v.isTopPick),
      saved: savedSlugs.map((slug) => ranked.find((v) => v.slug === slug)).filter((v): v is (typeof ranked)[number] => Boolean(v)),
    };
  }, [venues, here, savedSlugs, openNow]);
  const matches = useMemo(() => withDistance(sortVenues(visibleResult.shown, here), here), [visibleResult.shown, here]);
  const selectedVenue = venues.find((v) => v.slug === selected) ?? null;
  const sheetVenue = useLatest(selectedVenue);
  const cardVenue = useLatest(selectedVenue);
  const pinCard = usePresence(Boolean(selectedVenue && !desktop && !routeTo), 280);
  const anySelected = Boolean(selectedVenue || selectedOther);
  // "I want to see inside" on an OpenStreetMap cafe's card (2026-12-09).
  const osmDemand = selectedOther?.osm
    ? {
        demanded: demandedSlugs.includes(demandKey({ osmRef: selectedOther.id })),
        pending: demandPending,
        onDemand: () => void onDemand({ osmRef: selectedOther.id }),
      }
    : null;
  const wasSelected = useRef(false);
  useEffect(() => {
    if (routeTo) lastSearch.current = null;
    if (wasSelected.current && !anySelected && !routeTo && lastSearch.current) {
      setResume({ query: lastSearch.current, key: Date.now() });
      lastSearch.current = null;
    }
    wasSelected.current = anySelected;
  }, [anySelected, routeTo]);
  const fromSearch = { onPick: (v: MapVenue, q: string) => { select(v); lastSearch.current = q || null; }, onPickOther: (c: OsmCafe, q: string) => { selectOsm(c); lastSearch.current = q || null; } };
  const selectedDistance = selectedVenue ? (withDistance([selectedVenue], here)[0]?.distance ?? null) : null;
  useEffect(() => {
    if (mode !== "hero" || !(selectedVenue || selectedOther || routeTo) || !cardRef.current) return;
    const card = cardRef.current;
    const measure = () => setCardHeight(card.getBoundingClientRect().height);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    return () => observer.disconnect();
  }, [mode, selectedVenue?.slug, selectedOther?.id, routeTo]);

  const onDemand = async (target: { slug: string } | { osmRef: string }) => {
    setDemandPending(true);
    const outcome = await requestScan(target);
    setDemandPending(false);
    if (outcome.ok) toast.success("Thanks. We'll ask this cafe about a scan.");
    else toast(outcome.message);
  };
  const walkthroughCafe = useMemo(() => {
    const v = venues.find((x) => x.slug === walkthrough);
    return v ? toWalkthrough(v) : null;
  }, [venues, walkthrough]);
  // The 3D screen fades out before it unmounts; the sign-in gate keeps its cafe while it slides away.
  const shownWalkthrough = useLatest(walkthroughCafe);
  const walkthroughShown = usePresence(Boolean(walkthroughCafe), 400);
  const gateFor = useLatest(signInFor);

  // Which filters were on when a venue was opened (PRD 4.4 "which filters brought people in").
  const filtersRef = useRef(filters);
  filtersRef.current = filters;
  const withFilters = () => {
    const names = activeFilterNames(filtersRef.current);
    return names.length ? { filters: names } : {};
  };

  // Search state (2026-12-08): a cafe picked from search remembers the words
  // typed; when its card closes, the search comes back with them. Tapping a
  // pin directly or starting directions forgets them.
  const lastSearch = useRef<string | null>(null);
  const [resume, setResume] = useState<{ query: string; key: number } | null>(null);
  const select = useCallback((v: MapVenue) => {
    lastSearch.current = null;
    setSelected(v.slug);
    setSelectedOther(null);
    setRouteTo(null);
    track("profile_view", v.id, withFilters());
    if (pinnable(v)) {
      // Land the pin clear of the card or panel (motion audit 2026-12-06); MapLibre skips the glide under reduced motion.
      mapRef.current?.easeTo({ center: [v.lng, v.lat], padding: paddingRef.current, duration: 750, easing: easeOutSoft });
      googleRef.current?.panTo({ lat: v.lat, lng: v.lng });
    }
  }, []);
  const selectOther = useCallback((o: OtherCafe) => {
    lastSearch.current = null;
    setSelectedOther(o);
    setSelected(null);
    setRouteTo(null);
    googleRef.current?.panTo(o);
    mapRef.current?.easeTo({ center: [o.lng, o.lat], padding: paddingRef.current, duration: 750, easing: easeOutSoft });
  }, []);
  const selectOsm = useCallback((c: OsmCafe) => selectOther({ id: c.id, lat: c.lat, lng: c.lng, osm: c }), [selectOther]);
  const closeAll = useCallback(() => {
    setSelected(null);
    setSelectedOther(null);
  }, []);

  // "Get directions": drawn on the Google map when both switches allow it,
  // otherwise the usual hand-off (or the embedded route) from useDirections.
  const openDirections = async (target: DirectionsTarget) => {
    if (!useGoogle || !settings?.inAppDirections || target.lat === null || target.lng === null) return directions.open(target);
    const to = { lat: target.lat, lng: target.lng };
    let from = here;
    if (!from) {
      try {
        from = await currentPosition();
        setHere(from);
      } catch {
        return directions.open(target); // No location: Google Maps asks for it instead.
      }
    }
    setRouteMode(defaultMode(haversineMeters(from, to)));
    setRouteTo({ target, from, to });
  };
  useEffect(() => {
    if (!routeTo) {
      setRoute(null);
      return;
    }
    const ctrl = new AbortController();
    setRoute(null);
    setRouteFailed(false);
    fetchRoute(routeTo.from, routeTo.to, routeMode, ctrl.signal).then(
      (r) => {
        setRoute(r);
        googleRef.current?.fitPath(r.path);
      },
      (e: unknown) => {
        if ((e as DOMException)?.name !== "AbortError") setRouteFailed(true);
      },
    );
    return () => ctrl.abort();
  }, [routeTo, routeMode]);

  // ?cafe=<slug> opens that cafe, e.g. back from signing in on its panel.
  useEffect(() => {
    if (!data) return;
    const wanted = new URLSearchParams(location.search).get("cafe");
    const venue = wanted ? data.venues.find((v) => v.slug === wanted) : undefined;
    if (venue) select(venue);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  const toggleOpenNow = () => { setOpenNow((value) => !value); setSelected(null); };
  const toggleThreeD = () => { setThreeDOnly((value) => !value); setSelected(null); };
  // Phone home (option D, approved 2026-12-06, Apple Maps style): search with
  // your picture, then the quick filters, as the first two rows of the cafe
  // sheet. The top of the screen is just the map and the Visita chip.
  const sheetChip = "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-muted px-3.5 text-sm font-medium transition-colors duration-260";
  const [sheetSearching, setSheetSearchingNow] = useState(false);
  // The sheet grows to full height with a View Transition where supported (motion audit 2026-12-06);
  // elsewhere, and under reduced motion, it just switches.
  const setSheetSearching = useCallback((value: boolean) => {
    const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (!doc.startViewTransition || prefersReducedMotion()) return setSheetSearchingNow(value);
    doc.startViewTransition(() => flushSync(() => setSheetSearchingNow(value)));
  }, []);
  const phoneHead = data && mode === "hero" && !railMode && (
    <>
      {/* Search here honours the chips and filters, so they narrow the results as you type. */}
      <SearchBar others={showOsmCafes ? osmCafes : []} {...fromSearch} resume={!desktop ? resume : null} venues={visibleResult.shown} home inline onOpenChange={setSheetSearching} after={<MenuButton />} below={
      <div className="mt-2.5 flex gap-2 overflow-x-auto [scrollbar-width:none]" aria-label="Quick cafe filters">
        <button type="button" className={cn(sheetChip, threeDOnly && "bg-foreground text-white")} aria-pressed={threeDOnly} onClick={toggleThreeD}>
          <Box className="size-4" aria-hidden="true" /> 3D only
        </button>
        <button type="button" className={cn(sheetChip, openNow && "bg-foreground text-white")} aria-pressed={openNow} onClick={toggleOpenNow}>Open now</button>
        <button type="button" className={sheetChip} onClick={() => setFiltersOpen(true)}>
          <SlidersHorizontal className="size-4" aria-hidden="true" /> Filters{activeFilterCount(filters) > 0 && ` (${activeFilterCount(filters)})`}
        </button>
      </div>
      } />
    </>
  );
  const browseDock = data && !railMode && (
    <Dock
      scanned={lists.scanned}
      topPicks={lists.topPicks}
      saved={lists.saved}
      matches={matches}
      filters={filters}
      filterOptions={options}
      onChangeFilters={(f) => { setFilters(f); if (activeFilterCount(f) === 0) setShowUnknown(false); }}
      showUnknown={showUnknown}
      onShowUnknown={setShowUnknown}
      hiddenForMissingData={filterResult.hiddenForMissingData}
      activeFilters={activeFilterCount(filters)}
      onOpenFilters={() => setFiltersOpen(true)}
      onPick={select}
      home={mode === "hero"}
      openNow={openNow}
      onToggleOpenNow={toggleOpenNow}
      threeDOnly={threeDOnly}
      onToggleThreeD={toggleThreeD}
      selected={Boolean(selectedVenue || selectedOther || routeTo)}
      head={phoneHead}
      searching={sheetSearching}
    />
  );

  // Tapping empty map closes the card. Pins are DOM markers above the canvas,
  // so tapping one doesn't reach this handler; other cafes are on the canvas,
  // so a tap on one opens its card instead (OsmCafesLayer).
  const attachMap = useCallback((map: MapRef | null) => {
    mapRef.current = map;
    map?.on("click", (e) => {
      if (!otherCafeAt(map, e.point)) closeAll();
    });
    // A reloaded style drops added layers: put 3D buildings back if they're on.
    map?.on("style.load", () => apply3d.current());
    if (map) apply3d.current();
    // ?debug exposes the map and its errors in the console for troubleshooting.
    if (map && new URLSearchParams(location.search).has("debug")) {
      (window as unknown as { visitaMap?: MapRef }).visitaMap = map;
      map.on("error", (e) => console.error("[visita-map]", e.error?.message ?? e));
    }
  }, [closeAll]);

  // 3D buildings (admin switch, 2026-12-08): on the standard map only, and not
  // on phones that already struggle (the same low-end check as the walkthrough).
  const buildings3d = Boolean(settings?.buildings3d) && !profile.lowEnd;
  const apply3d = useRef(() => {});
  apply3d.current = () => {
    const map = mapRef.current;
    if (!map) return;
    try {
      const has = Boolean(map.getLayer(BUILDINGS_3D_ID));
      if (buildings3d && !has) map.addLayer(buildings3dLayer(), firstLabelLayer(map.getStyle().layers));
      if (!buildings3d && has) map.removeLayer(BUILDINGS_3D_ID);
    } catch {
      // The style is still loading: try again once it has.
      map.once("styledata", () => apply3d.current());
    }
  };
  useEffect(() => apply3d.current(), [buildings3d]);

  // The walkthrough is a history entry at /cafe/<slug>; Back closes it.
  const openWalkthrough = (v: MapVenue) => {
    if (!profile.webgl2) {
      location.href = `/cafe/${v.slug}`; // The cafe page explains what's missing.
      return;
    }
    if (!isSignedIn()) {
      setSignInFor(v);
      return;
    }
    track("walkthrough_open", v.id, withFilters());
    history.pushState({ walkthrough: v.slug }, "", `/cafe/${v.slug}`);
    pushed.current = true;
    setWalkthrough(v.slug);
  };
  useEffect(() => {
    const onPop = () => {
      if (pushed.current) {
        pushed.current = false;
        setWalkthrough(null);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const closeWalkthrough = () => {
    if (pushed.current) history.back();
    else setWalkthrough(null);
  };

  useEffect(() => {
    if (!walkthrough) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
    };
  }, [walkthrough]);

  const detailsPanel = selectedVenue && data && desktop && (
    <DetailsPanel
      key={selectedVenue.slug}
      venue={selectedVenue}
      definitions={data.definitions}
      distance={selectedDistance}
      onClose={() => setSelected(null)}
      onWalkthrough={() => openWalkthrough(selectedVenue)}
      onDirections={() => {
        track("directions_tap", selectedVenue.id);
        void openDirections(selectedVenue);
      }}
      onDemand={() => {
        track("demand_tap", selectedVenue.id);
        void onDemand({ slug: selectedVenue.slug });
      }}
      onOpenMenu={() => setMenuOpen(true)}
      demanded={demandedSlugs.includes(selectedVenue.slug)}
      demandPending={demandPending}
      rail={railMode}
    />
  );

  const otherDistance = selectedOther && here ? formatDistance(haversineMeters(here, selectedOther)) : null;
  const directionsToOther = (d: DirectionsTo) =>
    void openDirections({ name: d.name, address: d.address, city: "Cagayan de Oro", lat: d.lat, lng: d.lng, googlePlaceId: d.googlePlaceId });
  const otherPanel = selectedOther && desktop && (
    <aside
      aria-label="Cafe not on Visita yet"
      className={railMode ? "text-card-foreground" : "surface-raised scroll-soft pointer-events-auto max-h-full min-h-0 w-[var(--panel-w)] overflow-y-auto overscroll-contain rounded-card"}
    >
      <OtherCafeCard key={selectedOther.id} cafe={selectedOther} distance={otherDistance} onClose={() => setSelectedOther(null)} onDirections={directionsToOther} onNotCafe={() => setSelectedOther(null)} demand={osmDemand} variant="panel" />
    </aside>
  );
  const sidePanel = detailsPanel || otherPanel;

  // Room the panels take over the Google map, so panning and routes stay in view.
  const mapPadding = desktop
    ? {
        top: 96,
        right: 72,
        bottom: routeTo ? 230 : 48,
        // The home page's list column always covers the map's left edge; /explore's panel only when open.
        left: railMode ? 480 : mode === "full" && anySelected ? 520 : 24,
      }
    : { top: 80, right: 24, bottom: (routeTo ? 240 : cardHeight) + 24, left: 24 };
  paddingRef.current = mapPadding;
  // Locating on a phone (2026-12-08): the home sheet covers the bottom of the
  // map, so the located spot centres in the part still showing above it.
  const locatePadding = () => {
    const p = paddingRef.current;
    if (desktop) return p;
    const sheet = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--peek-h")) || 0;
    return { ...p, bottom: Math.max(p.bottom, sheet + 24) };
  };


  return (
    <div
      className={cn(
        "relative h-dvh w-full overflow-hidden bg-muted md:[--panel-w:22.5rem] lg:[--panel-w:25rem] xl:[--panel-w:27.5rem] min-[90rem]:[--panel-w:30rem]",
        mode === "hero" && "map-home",
        mode === "hero" && (anySelected || routeTo) && "map-home-selected",
      )}
      style={{ "--map-card-h": `${cardHeight}px` } as CSSProperties}
    >
      {railMode && data && (
        <HomeRail
          search={(wide) => <SearchBar others={showOsmCafes ? osmCafes : []} {...fromSearch} resume={desktop ? resume : null} venues={venues} rail wide={wide} />}
          details={sidePanel}
          showOtherCafes={(useGoogle && Boolean(settings?.otherCafes)) || osmCafes.length > 0}
          onBack={closeAll}
          matches={matches}
          total={venues.length}
          selected={selected}
          onPick={select}
          threeDOnly={threeDOnly}
          onToggleThreeD={toggleThreeD}
          openNow={openNow}
          onToggleOpenNow={toggleOpenNow}
          activeFilters={activeFilterCount(filters)}
          onOpenFilters={() => setFiltersOpen((o) => !o)}
          filtersOpen={filtersOpen}
          title={title}
          lede={lede}
        />
      )}
      <div className="relative h-full min-w-0 overflow-hidden">
      <Toaster position="top-center" />
      {settings && (useGoogle && googleConfig ? (
        <GoogleMapView
          apiKey={googleConfig.apiKey}
          mapId={googleConfig.mapId}
          handle={googleRef}
          pins={pins}
          selected={selected}
          onSelect={select}
          othersClickable={settings.otherCafes}
          selectedOther={selectedOther}
          onSelectPlace={(o) => {
            // Google's icon for a cafe that's on Visita opens the Visita card.
            const venue = venues.find((v) => v.googlePlaceId === o.id);
            if (venue) select(venue);
            else selectOther(o);
          }}
          onMapClick={closeAll}
          onLocate={setHere}
          onLocateError={onLocateError}
          here={dot}
          route={route?.path ?? null}
          padding={mapPadding}
          locatePadding={locatePadding}
          controlsPosition={mode === "hero" ? "bottom-right" : "top-right"}
          controlsClassName={mode === "hero" ? cn("map-home-controls", (anySelected || routeTo) && "map-home-controls-selected") : "mt-16"}
        />
      ) : (
        <Map
          ref={attachMap}
          theme="light"
          styles={{ light: style, dark: style }}
          center={CDO_CENTER}
          zoom={13}
          minZoom={11}
          maxZoom={18}
          pitch={30}
          maxBounds={CDO_BOUNDS}
          loading={!data && !error}
        >
          <MapControls
            position={mode === "hero" ? "bottom-right" : "top-right"}
            showZoom
            showLocate
            className={mode === "hero" ? cn("map-home-controls", (anySelected || routeTo) && "map-home-controls-selected") : "mt-16"}
            onLocate={({ latitude, longitude }) => setHere({ lat: latitude, lng: longitude })}
            onLocateError={onLocateError}
            locatePadding={locatePadding}
          />
          {dot && <MapLibreLocationDot fix={dot} />}
          <PinNames />
          {showOsmCafes && <OsmCafesLayer cafes={osmCafes} selectedId={selectedOther?.osm ? selectedOther.id : null} onSelect={selectOsm} />}
          {pins.map((v) => (
            <MapMarker key={v.slug} longitude={v.lng} latitude={v.lat} anchor="bottom">
              <MarkerContent>
                <VenuePin name={v.name} scanned={v.scanned} selected={v.slug === selected} onSelect={() => select(v)} />
              </MarkerContent>
            </MapMarker>
          ))}
        </Map>
      ))}
      {routeTo && desktop && (
        <div
          className="pointer-events-none absolute bottom-4 z-20 w-[22rem] -translate-x-1/2"
          style={{ left: railMode ? "calc(50% + 14rem)" : "50%", marginBottom: "var(--consent-corner-h, 0px)" }}
        >
          <RouteCard
            name={routeTo.target.name}
            mode={routeMode}
            route={route}
            loading={!route && !routeFailed}
            failed={routeFailed}
            onMode={setRouteMode}
            onClose={() => setRouteTo(null)}
            googleMapsHref={googleMapsUrl(routeTo.target, routeMode)}
          />
        </div>
      )}

      {error && (
        <p role="alert" className={cn("surface-raised absolute inset-x-3 z-20 rounded-card px-5 py-3 text-sm", mode === "hero" ? "top-40 sm:top-24" : "top-3")}>
          {error}
        </p>
      )}


      {/* Phone home groups search, quick filters and browse; /explore keeps its compact search. */}
      {!railMode && <div
        className={cn("pointer-events-none absolute z-20", mode === "hero" ? "map-home-search" : "left-[6.75rem] right-3 sm:left-auto sm:w-[26rem]")}
        style={mode === "full" ? { top: "max(0.75rem, env(safe-area-inset-top))" } : undefined}
      >
        {/* Phone home: search and filters live in the sheet (phoneHead); /explore's full mode keeps its search here. */}
        {data && mode !== "hero" && <SearchBar others={showOsmCafes ? osmCafes : []} {...fromSearch} resume={resume} venues={venues} />}
        {mode === "hero" && <div className="relative z-10">{browseDock}</div>}
      </div>}

      {/* /explore keeps search on the right, so the panel has the left to itself. */}
      {mode === "full" && sidePanel && (
        <div className="pointer-events-none absolute left-3 z-20 flex flex-col" style={{ top: "calc(max(0.75rem, env(safe-area-inset-top)) + 3.75rem)", bottom: "calc(0.75rem + var(--consent-h, 0px))" }}>
          {sidePanel}
        </div>
      )}

      {/* The selected venue stays above the consent notice. Home puts browse controls by search. */}
      <div
        ref={cardRef}
        className={cn("pointer-events-none absolute z-10 grid gap-2", mode === "hero" ? "map-home-card" : "inset-x-3")}
        style={{ bottom: "calc(0.75rem + var(--consent-h, 0px))", paddingBottom: "env(safe-area-inset-bottom, 0px)" }}
      >
        {routeTo && !desktop && (
          <div className="flex justify-center sm:justify-start">
            <div className="w-full max-w-md animate-in fade-in-0 slide-in-from-bottom-4 duration-400 ease-out-soft">
              <RouteCard
                name={routeTo.target.name}
                mode={routeMode}
                route={route}
                loading={!route && !routeFailed}
                failed={routeFailed}
                onMode={setRouteMode}
                onClose={() => setRouteTo(null)}
                googleMapsHref={googleMapsUrl(routeTo.target, routeMode)}
              />
            </div>
          </div>
        )}
        {selectedOther && !desktop && !routeTo && (
          <div className="flex justify-center sm:justify-start">
            <div key={selectedOther.id} className="w-full max-w-md animate-in fade-in-0 slide-in-from-bottom-4 duration-400 ease-out-soft">
              <OtherCafeCard key={selectedOther.id} cafe={selectedOther} distance={otherDistance} onClose={() => setSelectedOther(null)} onDirections={directionsToOther} onNotCafe={() => setSelectedOther(null)} demand={osmDemand} variant="card" />
            </div>
          </div>
        )}
        {/* The card slides up as a pin is picked and fades out when closed (motion audit 2026-12-06). */}
        {pinCard.mounted && cardVenue && data && (
          <div className="flex justify-center sm:justify-start">
            <div
              key={cardVenue.slug}
              data-state={pinCard.state}
              className="w-full max-w-md animate-in fade-in-0 slide-in-from-bottom-4 duration-400 ease-out-soft data-[state=closed]:pointer-events-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:slide-out-to-bottom-2 data-[state=closed]:duration-280 data-[state=closed]:ease-in-soft data-[state=closed]:fill-mode-forwards"
            >
              <PinCard
                venue={cardVenue}
                distance={selectedDistance}
                onClose={() => setSelected(null)}
                onWalkthrough={() => openWalkthrough(cardVenue)}
                onReviews={() => setReviewsOpen(true)}
                onMenu={() => setMenuOpen(true)}
                onDirections={() => {
                  track("directions_tap", cardVenue.id);
                  void openDirections(cardVenue);
                }}
                onDemand={() => {
                  track("demand_tap", cardVenue.id);
                  void onDemand({ slug: cardVenue.slug });
                }}
                demanded={demandedSlugs.includes(cardVenue.slug)}
                demandPending={demandPending}
              />
            </div>
          </div>
        )}
        {mode === "full" && browseDock}
      </div>
      </div>

      {railMode ? (
        filterPanel.mounted && (
          <FilterPanel
            state={filterPanel.state}
            onClose={() => setFiltersOpen(false)}
            options={options}
            filters={filters}
            onChange={(f) => {
              setFilters(f);
              if (activeFilterCount(f) === 0) setShowUnknown(false);
            }}
            result={visibleResult}
            showUnknown={showUnknown}
            onShowUnknown={setShowUnknown}
          />
        )
      ) : (
        <FilterSheet
          options={options}
          open={filtersOpen}
          onOpenChange={setFiltersOpen}
          filters={filters}
          onChange={(f) => {
            setFilters(f);
            if (activeFilterCount(f) === 0) setShowUnknown(false);
          }}
          result={visibleResult}
          showUnknown={showUnknown}
          onShowUnknown={setShowUnknown}
        />
      )}

      {directions.sheet}

      {/* Kept mounted with the last cafe so the sheets and the sign-in gate animate closed (motion audit 2026-12-06). */}
      {sheetVenue && (
        <>
          <WalkthroughReviews slug={sheetVenue.slug} cafeName={sheetVenue.name} open={reviewsOpen && Boolean(selectedVenue)} onOpenChange={setReviewsOpen} />
          <MenuSheet cafeName={sheetVenue.name} menu={sheetVenue.menu} open={menuOpen && Boolean(selectedVenue)} onOpenChange={setMenuOpen} />
        </>
      )}

      {gateFor && (
        <SignInToStepInside open={Boolean(signInFor)} onOpenChange={(o) => !o && setSignInFor(null)} cafeName={gateFor.name} slug={gateFor.slug} />
      )}

      {walkthroughShown.mounted && shownWalkthrough && data && (
        <WalkthroughScreen state={walkthroughShown.state} cafe={shownWalkthrough} definitions={data.definitions} profile={profile} onClose={closeWalkthrough} fullPageHref={`/cafe/${shownWalkthrough.slug}`} />
      )}
    </div>
  );
}

/** Computers get the details panel; phones keep the pin card. */
function useDesktop(): boolean {
  const [desktop, setDesktop] = useState(() => window.matchMedia("(min-width: 768px)").matches);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    const update = () => setDesktop(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return desktop;
}
