import { SaveHeart } from "../kit/SaveHeart";
import { useStore } from "@nanostores/react";
import { Navigation, Share2 } from "lucide-react";
import { cn } from "@visita/ui/utils";
import { $saved, toggleSaved } from "@/lib/visitor/stores";
import { useShareCafe } from "./CafePageActions";

// Phones only (approved 2026-12-01): a bar fixed to the bottom of the cafe
// page with Get directions, Save and Share, in thumb reach however far down
// the page you are. It sits above the privacy notice while that's open.

interface Props {
  slug: string;
  name: string;
  directionsHref: string | null;
}

const round = "grid size-12 shrink-0 place-items-center rounded-full bg-accent text-primary transition-colors hover:bg-mist/60";

export function CafeBottomBar({ slug, name, directionsHref }: Props) {
  const saved = useStore($saved).includes(slug);
  const { share, shared } = useShareCafe(slug, name);
  return (
    <div
      className="surface-raised fixed inset-x-0 z-30 flex gap-2 rounded-t-[1.5rem] px-3.5 pt-3 lg:hidden"
      style={{ bottom: "var(--consent-h, 0px)", paddingBottom: "calc(0.75rem + env(safe-area-inset-bottom, 0px))" }}
    >
      {directionsHref && (
        <a href={directionsHref} target="_blank" rel="noopener" className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-primary text-[0.9375rem] font-semibold text-primary-foreground">
          <Navigation className="size-[1.125rem]" aria-hidden="true" /> Get directions
        </a>
      )}
      <button type="button" className={cn(round, !directionsHref && "flex-1")} aria-pressed={saved} aria-label={saved ? "Saved" : "Save"} onClick={() => toggleSaved(slug)}>
        <SaveHeart saved={saved} className="size-5" />
      </button>
      <button type="button" className={round} aria-label={shared ? "Link copied" : "Share"} onClick={() => void share()}>
        <Share2 className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}
