import { Car, ExternalLink, Footprints, Loader2, X } from "lucide-react";
import { Button } from "@visita/ui/button";
import { cn } from "@visita/ui/utils";
import { formatDuration, formatLength, type RouteResult, type TravelMode } from "@/lib/discovery/google";

// Directions on the Google map (approved 2026-12-05): time and distance,
// Walk or Drive, and "Start in Google Maps" for turn-by-turn. The route
// itself is drawn on the map.

interface Props {
  name: string;
  mode: TravelMode;
  route: RouteResult | null;
  loading: boolean;
  failed: boolean;
  onMode: (mode: TravelMode) => void;
  onClose: () => void;
  googleMapsHref: string;
}

export function RouteCard({ name, mode, route, loading, failed, onMode, onClose, googleMapsHref }: Props) {
  const tab = (m: TravelMode, label: string, Icon: typeof Car) => (
    <button
      type="button"
      aria-pressed={mode === m}
      onClick={() => onMode(m)}
      className={cn(
        "inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-full text-sm font-semibold transition-colors",
        mode === m ? "bg-foreground text-white" : "hover:bg-muted",
      )}
    >
      <Icon className="size-4" aria-hidden="true" /> {label}
    </button>
  );

  return (
    <section aria-label={`Directions to ${name}`} className="surface-raised pointer-events-auto grid gap-3 rounded-card p-4 text-card-foreground sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="grid min-w-0 gap-0.5" aria-live="polite">
          {route ? (
            <>
              <p className="font-display text-xl font-bold">{formatDuration(route.seconds)}</p>
              <p className="truncate text-sm text-muted-foreground">{formatLength(route.meters)} to {name}</p>
            </>
          ) : loading ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden="true" /> Finding the way…</p>
          ) : failed ? (
            <p className="text-sm text-muted-foreground">Couldn't draw the route here. Google Maps can still take you.</p>
          ) : null}
        </div>
        <Button variant="ghost" size="icon-sm" className="-mr-1 -mt-1 shrink-0 rounded-full bg-muted" aria-label="Close directions" onClick={onClose}>
          <X className="size-4" />
        </Button>
      </div>
      <div className="flex gap-1 rounded-full bg-card p-1 shadow-[inset_0_0_0_1px_var(--border)]" role="group" aria-label="Travel mode">
        {tab("walk", "Walk", Footprints)}
        {tab("drive", "Drive", Car)}
      </div>
      <Button asChild size="lg" className="w-full">
        <a href={googleMapsHref} target="_blank" rel="noopener">
          <ExternalLink /> Start in Google Maps
        </a>
      </Button>
    </section>
  );
}
