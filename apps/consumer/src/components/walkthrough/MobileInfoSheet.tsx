import { SaveHeart } from "../kit/SaveHeart";
import { Navigation, Share2 } from "lucide-react";
import type { ReactNode } from "react";
import type { AmenityDefinition } from "@visita/shared-types";
import { BottomSheet } from "@visita/ui/bottom-sheet";
import { accuracyReturnPath } from "@/lib/venue/amenity-report";
import type { WalkthroughCafe } from "@/lib/venue/types";
import { ReviewsPanel } from "../reviews/WalkthroughReviews";
import { MenuList } from "../venue/MenuSheet";
import { CafeDetails } from "../venue/CafeDetails";

// The phone details sheet in the walkthrough, laid out like the cafe page
// (agreed 2026-12-01, aligned 2026-12-06): Info / Reviews / Menu tabs, and
// Get directions, Save and Share in a bar along the bottom.

interface Props {
  cafe: WalkthroughCafe;
  definitions: AmenityDefinition[];
  /** Above the details: the "In this cafe" marker chips. */
  inCafe?: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDirections: () => void;
  saved: boolean;
  onSave: () => void;
  onShare: () => void;
  /** Link to the cafe's own page, when the walkthrough was opened from the map. */
  fullPageHref?: string | null;
}

const round = "grid size-12 shrink-0 place-items-center rounded-full bg-accent text-primary transition-colors hover:bg-mist/60";

export function MobileInfoSheet({ cafe, definitions, open, onOpenChange, onDirections, saved, onSave, onShare, fullPageHref, inCafe }: Props) {
  return (
    <BottomSheet
      open={open}
      onOpenChange={onOpenChange}
      title={cafe.name}
      description={`About ${cafe.name}`}
      className="md:hidden [&_[data-slot=sheet-description]]:sr-only"
      footer={
        <div className="flex gap-2">
          <button type="button" onClick={onDirections} className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-primary text-[0.9375rem] font-semibold text-primary-foreground">
            <Navigation className="size-[1.125rem]" aria-hidden="true" /> Get directions
          </button>
          <button type="button" className={round} aria-pressed={saved} aria-label={saved ? "Saved" : "Save"} onClick={onSave}>
            <SaveHeart saved={saved} className="size-5" />
          </button>
          <button type="button" className={round} aria-label="Share" onClick={onShare}>
            <Share2 className="size-5" aria-hidden="true" />
          </button>
        </div>
      }
    >
      {/* The sheet pads its content; the details bring their own edges and dividers. */}
      <div className="-mx-5 -mt-3">
        <CafeDetails
          cafe={cafe}
          definitions={definitions}
          tone="light"
          showName={false}
          distance={null}
          onRequestDistance={null}
          accuracyReturnPath={accuracyReturnPath(cafe.slug, true)}
          infoTop={inCafe}
          fullPageHref={fullPageHref}
          tabs={{
            reviews: (active) => <ReviewsPanel slug={cafe.slug} cafeName={cafe.name} active={active && open} />,
            menu: cafe.menu.length > 0 ? <MenuList menu={cafe.menu} /> : null,
          }}
        />
      </div>
    </BottomSheet>
  );
}
