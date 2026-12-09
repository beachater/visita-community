import { useEffect, useState } from "react";
import { Check, Clock, Eye, MapPin, Star, Store, X } from "lucide-react";
import { Button } from "@visita/ui/button";
import { cn } from "@visita/ui/utils";
import { closingTime, fetchOtherCafe, type OtherCafe, type OtherCafeDetails } from "@/lib/discovery/google";
import { GEOAPIFY_URL, OSM_COPYRIGHT_URL } from "@/lib/discovery/other-cafes";
import { todaySummary } from "@/lib/venue/hours";
import { DirectionsBeside } from "../venue/CafeDetails";

// A cafe on Google that isn't on Visita yet (approved 2026-12-05), in
// Visita's own design: name, Google rating, open now, address and
// directions, then the line that invites the owner in. Everything here is
// Google's data, fetched when the pin is tapped and never stored, credited
// "Info from Google" (their rules), with the photo's author named.
//
// On the regular map (2026-12-08) the same card shows an OpenStreetMap cafe:
// name, address and hours when OSM has them, from the list already loaded,
// credited "Info from OpenStreetMap · Powered by Geoapify". No rating or photo.

/** Where "Directions" goes; a Google place id only for Google's cafes. */
export interface DirectionsTo {
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  googlePlaceId: string | null;
}

interface Props {
  cafe: OtherCafe;
  distance: string | null;
  onClose: () => void;
  onDirections: (to: DirectionsTo) => void;
  /** The tapped icon wasn't a cafe (Google's other icons are tappable too). */
  onNotCafe: () => void;
  /** The computer panel shows the photo; the phone card stays short. */
  variant: "panel" | "card";
  /**
   * "I want to see inside" (2026-12-09): OpenStreetMap cafes only, since
   * no 3D means not on Visita yet. Google's cafes are never stored.
   */
  demand?: { demanded: boolean; pending: boolean; onDemand: () => void } | null;
}

export function OtherCafeCard({ cafe, distance, onClose, onDirections, onNotCafe, variant, demand = null }: Props) {
  const [details, setDetails] = useState<OtherCafeDetails | null>(null);
  const [failed, setFailed] = useState(false);

  const osm = cafe.osm ?? null;

  useEffect(() => {
    if (osm) return; // Everything needed came with the list.
    const ctrl = new AbortController();
    setDetails(null);
    setFailed(false);
    fetchOtherCafe(cafe.id, ctrl.signal)
      .then((d) => (d.isCafe ? setDetails(d) : onNotCafe()))
      .catch((e: unknown) => {
        if ((e as DOMException)?.name !== "AbortError") setFailed(true);
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cafe.id]);

  const panel = variant === "panel";
  const closes = details?.openNow ? closingTime(details.closesAt) : null;
  const name = osm?.name ?? details?.name;
  const address = osm ? osm.address : details?.address;
  const today = osm?.hours ? todaySummary(osm.hours, new Date()) : null;
  const loaded = Boolean(osm || details);
  const directionsTo: DirectionsTo | null = osm
    ? { name: osm.name, address: osm.address, lat: osm.lat, lng: osm.lng, googlePlaceId: null }
    : details?.lat != null && details.lng != null
      ? { name: details.name, address: details.address, lat: details.lat, lng: details.lng, googlePlaceId: details.id }
      : null;

  return (
    <section
      aria-label={name ?? "Cafe"}
      aria-busy={!loaded && !failed}
      className={cn(
        "pointer-events-auto grid gap-3 text-card-foreground",
        panel ? "p-5 sm:p-6" : "surface-raised rounded-card p-5",
      )}
    >
      <div className="flex items-start gap-2.5">
        <div className="grid min-w-0 flex-1 gap-1.5">
          <span className="inline-flex items-center gap-1 justify-self-start rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">
            <Store className="size-3" aria-hidden="true" /> Not on Visita yet
          </span>
          <h2 className={cn("font-display font-semibold leading-tight", panel ? "text-2xl" : "text-xl")}>
            {name ?? (failed ? "Cafe" : <span className="inline-block h-6 w-40 animate-pulse rounded bg-muted align-middle" />)}
          </h2>
          {details?.rating != null && (
            <p className="flex items-center gap-1.5 text-sm">
              <b>{details.rating.toFixed(1)}</b>
              <span className="flex" aria-hidden="true">
                {Array.from({ length: 5 }, (_, i) => (
                  <Star key={i} className={cn("size-3.5 text-[#A85F0A]", i < Math.round(details.rating ?? 0) && "fill-verified")} />
                ))}
              </span>
              {details.ratingCount != null && <span className="text-muted-foreground">({details.ratingCount} on Google)</span>}
            </p>
          )}
        </div>
        {directionsTo && <DirectionsBeside onClick={() => onDirections(directionsTo)} distance={distance} />}
        <Button variant="ghost" size="icon-sm" className="-mr-2 -mt-1 shrink-0" aria-label="Close" onClick={onClose}>
          <X className="size-5" />
        </Button>
      </div>

      {panel && details?.photo && (
        <figure className="grid gap-1">
          <img src={details.photo.url} alt="" className="h-44 w-full rounded-[1.125rem] object-cover" loading="lazy" referrerPolicy="no-referrer" />
          {details.photo.author && (
            <figcaption className="text-[0.6875rem] text-muted-foreground">
              Photo:{" "}
              {details.photo.authorUri ? (
                <a href={details.photo.authorUri} target="_blank" rel="noopener" className="underline">{details.photo.author}</a>
              ) : (
                details.photo.author
              )}
            </figcaption>
          )}
        </figure>
      )}

      {failed && <p className="text-sm text-muted-foreground">Couldn't load this cafe's details. Try again in a moment.</p>}

      {loaded && (
        <div className="grid gap-1.5 text-sm">
          {today && today.open !== null && (
            <p className="flex items-center gap-2">
              <Clock className="size-4 text-muted-foreground" aria-hidden="true" />
              {today.open ? <span className="font-semibold text-success">Open now</span> : <span className="text-muted-foreground">{today.note}</span>}
              {today.open && today.hours && <span className="text-muted-foreground">· {today.hours}</span>}
            </p>
          )}
          {details && details.openNow !== null && (
            <p className="flex items-center gap-2">
              <Clock className="size-4 text-muted-foreground" aria-hidden="true" />
              {details.openNow ? <span className="font-semibold text-success">Open now</span> : <span className="text-muted-foreground">Closed now</span>}
              {closes && <span className="text-muted-foreground">· until {closes}</span>}
            </p>
          )}
          {address && (
            <p className="flex items-center gap-2">
              <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /> {address}
            </p>
          )}
        </div>
      )}

      {panel && <p className="rounded-2xl bg-muted/60 px-3 py-2.5 text-xs text-muted-foreground">No 3D walkthrough, menu or Wi-Fi details yet.</p>}

      {demand &&
        (demand.demanded ? (
          <Button size="lg" variant="secondary" className="w-full" disabled>
            <Check /> Request sent
          </Button>
        ) : (
          <Button size="lg" className="w-full" onClick={demand.onDemand} disabled={demand.pending}>
            <Eye /> {demand.pending ? "Sending…" : "I want to see inside"}
          </Button>
        ))}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <a href="/for-cafes" className="text-xs font-semibold text-primary hover:underline">Own this cafe? Get it on Visita</a>
        {osm ? (
          <span className="text-[0.6875rem] text-muted-foreground">
            Info from{" "}
            <a href={OSM_COPYRIGHT_URL} target="_blank" rel="noopener" title="© OpenStreetMap contributors" className="font-semibold underline-offset-2 hover:underline">
              OpenStreetMap
            </a>{" "}
            · Powered by{" "}
            <a href={GEOAPIFY_URL} target="_blank" rel="noopener" className="font-semibold underline-offset-2 hover:underline">
              Geoapify
            </a>
          </span>
        ) : (
          <span className="text-[0.6875rem] text-muted-foreground">
            Info from{" "}
            {details?.googleMapsUri ? (
              <a href={details.googleMapsUri} target="_blank" rel="noopener" className="font-semibold underline-offset-2 hover:underline">Google</a>
            ) : (
              <b>Google</b>
            )}
          </span>
        )}
      </div>
    </section>
  );
}
