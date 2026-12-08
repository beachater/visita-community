import { Navigation } from "lucide-react";
import type { ReactNode } from "react";
import type { AmenityDefinition } from "@visita/shared-types";
import { accuracyReturnPath } from "@/lib/venue/amenity-report";
import type { WalkthroughCafe } from "@/lib/venue/types";
import { ReviewsPanel } from "../reviews/WalkthroughReviews";
import { MenuList } from "../venue/MenuSheet";
import { CafeDetails } from "../venue/CafeDetails";

// PRD 4.2 "Cafe info panel": one near-solid panel on the left of the
// walkthrough, laid out like the cafe page (aligned 2026-12-06): Info /
// Reviews / Menu tabs, and Get directions along the bottom. Save and Share
// stay at the top right of the screen. It scrolls on its own when short.

interface Props {
  cafe: WalkthroughCafe;
  definitions: AmenityDefinition[];
  /** Above the details: the "In this cafe" marker chips. */
  inCafe?: ReactNode;
  onDirections: () => void;
}

export function InfoPanel({ cafe, definitions, onDirections, inCafe }: Props) {
  return (
    <aside
      aria-label={`About ${cafe.name}`}
      className="panel-dark pointer-events-auto flex max-h-full w-full flex-col overflow-hidden rounded-card text-glass-foreground"
    >
      {/* The rounded panel clips; the inner area scrolls, so the scrollbar stays clear of the corners. */}
      <div className="scroll-soft min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <CafeDetails
          cafe={cafe}
          definitions={definitions}
          tone="dark"
          distance={null}
          onRequestDistance={null}
          accuracyReturnPath={accuracyReturnPath(cafe.slug, true)}
          infoTop={inCafe}
          tabs={{
            // Reviews are drawn for light surfaces: give them one inside the dark panel.
            reviews: (active) => (
              <div className="rounded-[1.25rem] bg-card p-3.5 text-card-foreground">
                <ReviewsPanel slug={cafe.slug} cafeName={cafe.name} active={active} />
              </div>
            ),
            menu: cafe.menu.length > 0 ? <MenuList menu={cafe.menu} tone="dark" /> : null,
          }}
        />
      </div>
      <div className="border-t border-white/15 p-3">
        <button type="button" onClick={onDirections} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary text-[0.9375rem] font-semibold text-primary-foreground hover:bg-primary/90">
          <Navigation className="size-[1.125rem]" aria-hidden="true" /> Get directions
        </button>
      </div>
    </aside>
  );
}
