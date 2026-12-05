import { useEffect, useState } from "react";
import { Clock, MapPin, Star, Store, X } from "lucide-react";
import { Button } from "@visita/ui/button";
import { cn } from "@visita/ui/utils";
import { closingTime, fetchOtherCafe, type OtherCafe, type OtherCafeDetails } from "@/lib/discovery/google";
import { DirectionsBeside } from "../venue/CafeDetails";

// A cafe on Google that isn't on Visita yet (approved 2026-12-05), in
// Visita's own design: name, Google rating, open now, address and
// directions, then the line that invites the owner in. Everything here is
// Google's data, fetched when the pin is tapped and never stored, credited
// "Info from Google" (their rules), with the photo's author named.

interface Props {
  cafe: OtherCafe;
  distance: string | null;
  onClose: () => void;
  onDirections: (details: OtherCafeDetails) => void;
  /** The tapped icon wasn't a cafe (Google's other icons are tappable too). */
  onNotCafe: () => void;
  /** The computer panel shows the photo; the phone card stays short. */
  variant: "panel" | "card";
}

export function OtherCafeCard({ cafe, distance, onClose, onDirections, onNotCafe, variant }: Props) {
  const [details, setDetails] = useState<OtherCafeDetails | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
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

  return (
    <section
      aria-label={details?.name ?? "Cafe"}
      aria-busy={!details && !failed}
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
            {details?.name ?? (failed ? "Cafe" : <span className="inline-block h-6 w-40 animate-pulse rounded bg-muted align-middle" />)}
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
        {details?.lat != null && <DirectionsBeside onClick={() => onDirections(details)} distance={distance} />}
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

      {details && (
        <div className="grid gap-1.5 text-sm">
          {details.openNow !== null && (
            <p className="flex items-center gap-2">
              <Clock className="size-4 text-muted-foreground" aria-hidden="true" />
              {details.openNow ? <span className="font-semibold text-success">Open now</span> : <span className="text-muted-foreground">Closed now</span>}
              {closes && <span className="text-muted-foreground">· until {closes}</span>}
            </p>
          )}
          {details.address && (
            <p className="flex items-center gap-2">
              <MapPin className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" /> {details.address}
            </p>
          )}
        </div>
      )}

      {panel && <p className="rounded-2xl bg-muted/60 px-3 py-2.5 text-xs text-muted-foreground">No 3D walkthrough, menu or Wi-Fi details yet.</p>}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <a href="/for-cafes" className="text-xs font-semibold text-primary hover:underline">Own this cafe? Get it on Visita</a>
        <span className="text-[0.6875rem] text-muted-foreground">
          Info from{" "}
          {details?.googleMapsUri ? (
            <a href={details.googleMapsUri} target="_blank" rel="noopener" className="font-semibold underline-offset-2 hover:underline">Google</a>
          ) : (
            <b>Google</b>
          )}
        </span>
      </div>
    </section>
  );
}
