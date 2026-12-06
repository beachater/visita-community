import { SaveHeart } from "../kit/SaveHeart";
import { useStore } from "@nanostores/react";
import { BadgeCheck, Box, Check, Eye, Info, Star, UtensilsCrossed, X, type LucideIcon } from "lucide-react";
import { Button } from "@visita/ui/button";
import { cn } from "@visita/ui/utils";
import { cardActions, type MapVenue } from "@/lib/discovery/venues";
import { isOpenAt } from "@/lib/venue/hours";
import { $saved, toggleSaved } from "@/lib/visitor/stores";
import { DirectionsBeside } from "../venue/CafeDetails";
import { STEP_INSIDE_CLASS } from "./DetailsPanel";

// The card that opens when a pin is tapped on a phone. Non-modal: the map
// stays usable behind it. Kept short (approved 2026-12-01): name with a round
// directions button beside it, the address, four round icons (Info opens the
// cafe page; Reviews and Menu open their sheets over the map; Save), and the
// one big "Step inside" button.

interface Props {
  venue: MapVenue;
  distance: string | null;
  onClose: () => void;
  onWalkthrough: () => void;
  onDirections: () => void;
  onDemand: () => void;
  onReviews: () => void;
  onMenu: () => void;
  /** This device already asked for this cafe to be scanned. */
  demanded: boolean;
  demandPending: boolean;
}

const round = "grid size-11 place-items-center rounded-full bg-accent text-primary transition-colors group-hover:bg-mist/60";
const item = "group grid min-w-0 justify-items-center gap-1.5 text-[0.6875rem] font-semibold";

export function PinCard({ venue, distance, onClose, onWalkthrough, onDirections, onDemand, onReviews, onMenu, demanded, demandPending }: Props) {
  const actions = cardActions(venue);
  const open = isOpenAt(venue.hours, new Date());
  const saved = useStore($saved).includes(venue.slug);
  const buttons: { label: string; icon: LucideIcon; onClick: () => void }[] = [{ label: "Reviews", icon: Star, onClick: onReviews }];
  if (venue.menu.length > 0) buttons.push({ label: "Menu", icon: UtensilsCrossed, onClick: onMenu });

  return (
    <section aria-label={venue.name} className="surface-raised pointer-events-auto grid gap-3 rounded-card p-5 text-card-foreground">
      <div className="flex items-start gap-2.5">
        <div className="grid min-w-0 flex-1 gap-1.5">
          <h2 className="font-display text-xl font-semibold leading-tight">{venue.name}</h2>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {venue.scanned ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-verified px-2 py-0.5 font-bold text-verified-foreground">
                <BadgeCheck className="size-3" aria-hidden="true" /> Scanned
              </span>
            ) : (
              <span className="rounded-full border px-2 py-0.5 text-muted-foreground">Not scanned yet</span>
            )}
            {open !== null && (
              <span className={cn("rounded-full border px-2 py-0.5 font-medium", open ? "border-success/40 text-success" : "text-muted-foreground")}>
                {open ? "Open now" : "Closed"}
              </span>
            )}
          </div>
        </div>
        {actions.includes("directions") && <DirectionsBeside onClick={onDirections} distance={distance} />}
        <Button variant="ghost" size="icon-sm" className="-mr-2 -mt-1 shrink-0" aria-label="Close" onClick={onClose}>
          <X className="size-5" />
        </Button>
      </div>

      {venue.address && <p className="text-sm text-muted-foreground">{venue.address}</p>}

      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${buttons.length + 2}, minmax(0, 1fr))` }}>
        <a href={`/cafe/${venue.slug}`} className={item}>
          <span className={round}><Info className="size-[1.125rem]" aria-hidden="true" /></span>
          Info
        </a>
        {buttons.map(({ label, icon: Icon, onClick }) => (
          <button key={label} type="button" className={item} onClick={onClick}>
            <span className={round}><Icon className="size-[1.125rem]" aria-hidden="true" /></span>
            {label}
          </button>
        ))}
        <button type="button" className={item} aria-pressed={saved} onClick={() => toggleSaved(venue.slug)}>
          <span className={round}><SaveHeart saved={saved} className="size-[1.125rem]" /></span>
          {saved ? "Saved" : "Save"}
        </button>
      </div>

      {actions.includes("walkthrough") && (
        <Button size="lg" className={cn("w-full", STEP_INSIDE_CLASS)} onClick={onWalkthrough}>
          <Box /> Step inside in 3D
        </Button>
      )}
      {actions.includes("demand") &&
        (demanded ? (
          <Button size="lg" variant="secondary" className="w-full" disabled>
            <Check /> Request sent
          </Button>
        ) : (
          <Button size="lg" className="w-full" onClick={onDemand} disabled={demandPending}>
            <Eye /> {demandPending ? "Sending…" : "I want to see inside"}
          </Button>
        ))}
    </section>
  );
}
