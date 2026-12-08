import { SaveHeart } from "../kit/SaveHeart";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useStore } from "@nanostores/react";
import { ArrowRight, BadgeCheck, Heart, Info, LocateFixed, MapPin, MessageSquare, Navigation, Star, UtensilsCrossed, X, type LucideIcon } from "lucide-react";
import type { AmenityDefinition, MenuItem, VenueAmenities, WeeklyHours } from "@visita/shared-types";
import { Button } from "@visita/ui/button";
import { cn } from "@visita/ui/utils";
import { amenityRows } from "@/lib/venue/amenities";
import { formatPhp, scanDate } from "@/lib/venue/scan";
import { $saved, toggleSaved } from "@/lib/visitor/stores";
import { AccuracyCheck } from "./AccuracyCheck";
import { HoursFold } from "./HoursFold";
import { CheckInCard } from "../visits/CheckInCard";
import { VISITS_PREVIEW } from "@/lib/visits/preview";
import { EventList } from "./EventList";
import { FactGroups } from "./FactGroups";
import { OccupancyPill } from "./OccupancyPill";

// A cafe's details in the approved order (BEA-14 idea 3), shared by the
// walkthrough's desktop panel, the phone details sheet and the desktop map:
//   1. Who and where?                name, labels, address
//   2. What can I do?                the buttons, passed in by the caller
//   3. When, and what's it like?     hours (folded), key facts, then
//                                    one "Help keep this accurate" button
//   4. Events and a menu preview, when the cafe has them.
// The panel is a size container: from 25rem wide, events and menu share a
// row; narrower (phones), everything stacks and facts read as label/value rows.

export interface DetailsCafe {
  id: string;
  slug: string;
  name: string;
  address: string | null;
  scannedAt: string | null;
  amenities: VenueAmenities;
  hours: WeeklyHours | null;
  menu: MenuItem[];
  /** Map venues can be unscanned; walkthrough cafes always are scanned. */
  scanned?: boolean;
  /** For showing Check in only near the cafe. */
  lat?: number | null;
  lng?: number | null;
  /** Owner-written "About this cafe". */
  description?: string | null;
}

interface Props {
  cafe: DetailsCafe;
  definitions: AmenityDefinition[];
  tone: "dark" | "light";
  /** The phone sheet already titles itself with the name. */
  showName?: boolean;
  onClose?: () => void;
  distance: string | null;
  onRequestDistance: (() => void) | null;
  /** Buttons under the header; omitted where the panel has a bottom bar instead. */
  actions?: ReactNode;
  /** "See full menu" under the menu preview (untabbed panels only). */
  onOpenMenu?: () => void;
  /** Where sign-in returns to from "Help keep this accurate". */
  accuracyReturnPath: string;
  /** Link to the cafe's own page; omitted where you're already on it. */
  fullPageHref?: string | null;
  /** A round directions button beside the name (computer map panel). */
  onDirections?: (() => void) | null;
  /** A round Save button beside the name, next to directions. */
  saveSlug?: string;
  /**
   * Info, Reviews and Menu as tabs under the actions (computer map panel),
   * instead of one long column. Reviews load when their tab opens.
   */
  tabs?: { reviews: (active: boolean) => ReactNode; menu: ReactNode | null };
  /** First in Info: the walkthrough's "In this cafe" marker chips. */
  infoTop?: ReactNode;
}

export type DetailsTab = "info" | "reviews" | "menu";

/** The Info / Reviews / Menu switch, shared look with the cafe page's. */
export function DetailTabs({ value, onChange, hasMenu, tone = "light" }: { value: DetailsTab; onChange: (t: DetailsTab) => void; hasMenu: boolean; tone?: "dark" | "light" }) {
  const dark = tone === "dark";
  const items: { id: DetailsTab; label: string; icon: LucideIcon }[] = [
    { id: "info", label: "Info", icon: Info },
    { id: "reviews", label: "Reviews", icon: Star },
    ...(hasMenu ? [{ id: "menu" as const, label: "Menu", icon: UtensilsCrossed }] : []),
  ];
  // A thumb slides behind the selected tab (motion audit 2026-12-06).
  const listRef = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const el = listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]');
      if (el) setThumb({ x: el.offsetLeft, w: el.offsetWidth });
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (listRef.current) observer.observe(listRef.current);
    return () => observer.disconnect();
  }, [value, hasMenu]);
  return (
    <div ref={listRef} role="tablist" aria-label="Cafe details" className={cn("relative flex gap-1 rounded-full p-1", dark ? "bg-white/10" : "bg-card ring-1 ring-accent")}>
      {thumb && (
        <span
          aria-hidden="true"
          className={cn("absolute top-1 bottom-1 left-0 rounded-full transition-[transform,width] duration-400 ease-out-soft", dark ? "bg-cloud" : "bg-foreground")}
          style={{ width: thumb.w, transform: `translateX(${thumb.x}px)` }}
        />
      )}
      {items.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={value === id}
          onClick={() => onChange(id)}
          className={cn(
            "relative inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-full text-sm font-semibold transition-colors duration-400",
            value === id ? (dark ? "text-navy" : "text-white") : dark ? "hover:bg-white/10" : "hover:bg-muted",
            value === id && !thumb && (dark ? "bg-cloud" : "bg-foreground"),
          )}
        >
          <Icon className="size-4" aria-hidden="true" /> {label}
        </button>
      ))}
    </div>
  );
}

/** Round Save toggle, for beside a name. */
export function SaveBeside({ slug }: { slug: string }) {
  const saved = useStore($saved).includes(slug);
  return (
    <button type="button" onClick={() => toggleSaved(slug)} aria-pressed={saved} aria-label={saved ? "Saved" : "Save"} className="grid size-11 place-items-center rounded-full bg-accent text-primary transition-colors hover:bg-mist/60">
      <SaveHeart saved={saved} className="size-[1.125rem]" />
    </button>
  );
}

/** Round directions button with the distance under it, for beside a name. */
export function DirectionsBeside({ onClick, distance }: { onClick: () => void; distance: string | null }) {
  return (
    <button type="button" onClick={onClick} className="group grid shrink-0 justify-items-center gap-0.5 text-[0.6875rem] font-semibold text-primary" aria-label={distance ? `Directions, ${distance}` : "Directions"}>
      <span className="grid size-11 place-items-center rounded-full bg-primary text-primary-foreground shadow-[0_10px_22px_-12px_rgba(24,95,165,0.8)] transition-colors group-hover:bg-primary/90">
        <Navigation className="size-[1.125rem]" aria-hidden="true" />
      </span>
      {distance && <span aria-hidden="true">{distance.replace(/ away$/, "")}</span>}
    </button>
  );
}

const MENU_PREVIEW = 4;

const TONE = {
  dark: {
    muted: "opacity-70",
    line: "border-white/15",
    positive: "text-glass-positive",
    pill: "border-white/25",
    dashed: "border-white/25",
    item: "bg-white/10",
  },
  light: {
    muted: "text-muted-foreground",
    line: "border-border",
    positive: "text-success",
    pill: "border-border",
    dashed: "border-border",
    item: "bg-muted/60",
  },
} as const;

/** The clock the details read from, refreshed every minute. */
export function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export function CafeDetails({ cafe, definitions, tone, showName = true, onClose, distance, onRequestDistance, actions, onOpenMenu, accuracyReturnPath, fullPageHref, onDirections, saveSlug, tabs, infoTop }: Props) {
  const [tab, setTab] = useState<DetailsTab>("info");
  const [reviewsSeen, setReviewsSeen] = useState(false);
  useEffect(() => {
    setTab("info");
    setReviewsSeen(false);
  }, [cafe.id]);
  useEffect(() => {
    if (tab === "reviews") setReviewsSeen(true);
  }, [tab]);
  const t = TONE[tone];
  const dark = tone === "dark";
  const now = useMinuteClock();
  const facts = useMemo(() => amenityRows(definitions, cafe.amenities), [definitions, cafe.amenities]);
  const scan = scanDate(cafe.scannedAt, now);
  const scanned = cafe.scanned ?? true;
  const sectionTitle = cn("font-display text-[1.0625rem] leading-tight", dark && "text-white");
  const pill = "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold";

  return (
    <div className="@container grid gap-5 px-5 pt-5 pb-5">
      {/* 1. Who, is it open, and where. */}
      <header className="grid gap-2">
        {showName && (
          <div className="flex items-start justify-between gap-3">
            <h2 className={cn("font-display text-[1.75rem] leading-[1.1]", dark && "text-white")}>{cafe.name}</h2>
            {(onDirections || saveSlug) && (
              <div className="ml-auto flex shrink-0 items-start gap-2">
                {saveSlug && <SaveBeside slug={saveSlug} />}
                {onDirections && <DirectionsBeside onClick={onDirections} distance={distance} />}
              </div>
            )}
            {onClose && (
              <Button variant="ghost" size="icon-sm" className={cn("-mr-1 shrink-0 rounded-full", dark ? "hover:bg-white/10" : "bg-muted")} aria-label="Close" onClick={onClose}>
                <X className="size-4" />
              </Button>
            )}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          {scanned ? (
            <span className={cn(pill, "bg-verified font-bold text-verified-foreground")}>
              <BadgeCheck className="size-3.5" aria-hidden="true" /> Scanned in 3D
            </span>
          ) : (
            <span className={cn(pill, "font-medium", dark ? "bg-white/10" : "bg-muted text-muted-foreground")}>Not scanned yet</span>
          )}
          <OccupancyPill venueId={cafe.id} tone={dark ? "glass" : "light"} />
          {scanned && scan && (
            // PRD: the scan date is always in plain sight, muted past twelve months.
            <span className={cn(pill, "font-medium", dark ? "bg-white/10" : "bg-accent text-primary", scan.stale && "opacity-60")}>
              {scan.label}
              {scan.stale && " · the room may have changed"}
            </span>
          )}
        </div>
        {(cafe.address || distance || onRequestDistance) && (
          <p className={cn("flex flex-wrap items-center gap-x-1.5 text-sm", t.muted)}>
            <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
            {cafe.address && <span>{cafe.address}</span>}
            {cafe.address && (distance || onRequestDistance) && <span>·</span>}
            {distance ? (
              <span>{distance}</span>
            ) : (
              onRequestDistance && (
                <button type="button" onClick={onRequestDistance} className="inline-flex items-center gap-1 font-semibold underline underline-offset-2 opacity-90 hover:opacity-100">
                  <LocateFixed className="size-3.5" aria-hidden="true" /> Show distance
                </button>
              )
            )}
          </p>
        )}
        {fullPageHref && (
          <a href={fullPageHref} className={cn("inline-flex min-h-9 w-fit items-center gap-1.5 text-sm font-semibold hover:underline", dark ? "text-mist" : "text-primary")}>
            See full page <ArrowRight className="size-4" aria-hidden="true" />
          </a>
        )}
      </header>

      {/* 2. What can I do? (On the map this starts with the 3D view.) */}
      {actions && <div>{actions}</div>}

      {tabs && <DetailTabs value={tab} onChange={setTab} hasMenu={tabs.menu !== null} tone={tone} />}
      {/* Each pane fades in as it's chosen. Reviews stay mounted after their
          first open, so switching back doesn't reload them. */}
      {tabs && (tab === "reviews" || reviewsSeen) && (
        <div hidden={tab !== "reviews"} className="animate-pane-in">{tabs.reviews(tab === "reviews")}</div>
      )}
      {tabs && tab === "menu" && <div key="menu" className="animate-pane-in">{tabs.menu}</div>}

      {/* Tabbed, Info is one column with thin lines between its parts. */}
      {(!tabs || tab === "info") && (
      <div key="info" className={cn("grid gap-5", tabs && "animate-pane-in", tabs && ["[&>*+*]:border-t [&>*+*]:pt-5", dark ? "[&>*+*]:border-white/15" : "[&>*+*]:border-accent"])}>
      {infoTop}
      {/* Hours, folded: open or closed first, the week on tap. */}
      <HoursFold hours={cafe.hours} tone={tone} />

      {/* Check in (UI first, approved 2026-12-06): only near the cafe; local dev, sample numbers. */}
      {VISITS_PREVIEW && <CheckInCard slug={cafe.slug} lat={cafe.lat ?? null} lng={cafe.lng ?? null} tone={tone} />}

      {/* The cafe's own words, right after the room; marked as theirs. */}
      {cafe.description && (
        <section aria-label="About this cafe" className={cn("grid gap-1.5 rounded-[1.125rem] p-3.5", dark ? "bg-white/[0.07] ring-1 ring-white/10" : "bg-muted")}>
          <h3 className={cn("text-[0.7rem] font-bold tracking-[0.1em] uppercase", t.muted)}>About this cafe</h3>
          <p className="text-sm leading-relaxed whitespace-pre-line">{cafe.description}</p>
          <p className={cn("text-xs", t.muted)}>Written by the cafe</p>
        </section>
      )}

      {/* 3. Good to know: one rounded tile per fact. */}
      <section aria-label="Good to know" className="grid gap-2.5">
        <h3 className={sectionTitle}>Good to know</h3>
        {facts.length > 0 ? (
          <FactGroups rows={facts} tone={tone} />
        ) : (
          <p className={cn("text-sm", t.muted)}>Not listed yet.</p>
        )}
      </section>

      {/* 5. Events and menu, only when the cafe has them. Side by side when wide. */}
      <div className="flex flex-wrap gap-x-5 gap-y-4 empty:hidden">
        <EventList
          venueId={cafe.id}
          className="min-w-0 flex-1 basis-44"
          headingClassName={sectionTitle}
          itemClassName={t.item}
        />
        {cafe.menu.length > 0 && !tabs && (
          <section aria-label="Menu" className="grid min-w-0 flex-1 basis-44 content-start gap-2">
            <h3 className={sectionTitle}>Menu</h3>
            <ul className="grid gap-1.5 text-sm">
              {cafe.menu.slice(0, MENU_PREVIEW).map((item, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span>{item.name}</span>
                  {item.price_php !== undefined && <span className="shrink-0 tabular-nums">{formatPhp(item.price_php)}</span>}
                </li>
              ))}
            </ul>
            {cafe.menu.length > MENU_PREVIEW && (
              <Button variant="secondary" size="sm" className="mt-1 w-full rounded-full" onClick={onOpenMenu}>
                See full menu ({cafe.menu.length} items)
              </Button>
            )}
          </section>
        )}
      </div>

      {/* 6. Last: a quiet way to report changes. */}
      {/* Wrapped: in the tabbed panel each section gets a divider and top
          padding, which would otherwise land inside the button. */}
      {facts.length > 0 && (
        <div>
          <AccuracyCheck rows={facts} venueId={cafe.id} returnPath={accuracyReturnPath} tone={tone} />
        </div>
      )}
      </div>
      )}
    </div>
  );
}

interface ActionProps {
  /** Map: the big "Step inside in 3D" (or "I want to see inside") control. */
  primary?: ReactNode;
  onDirections: (() => void) | null;
  onReviews: () => void;
  onMenu?: (() => void) | null;
  /** Shows a Save button for this cafe. */
  saveSlug?: string;
  tone?: "dark" | "light";
  /** Kept for callers; the round buttons already meet the 44 px target. */
  touch?: boolean;
}

/** Section 2: the main control, then round labelled quick actions. */
export function CafeActions({ primary, onDirections, onReviews, onMenu, saveSlug, tone = "light" }: ActionProps) {
  const saved = useStore($saved);
  const isSaved = saveSlug ? saved.includes(saveSlug) : false;
  const dark = tone === "dark";
  const items: { label: string; icon: LucideIcon; onClick: () => void; pressed?: boolean }[] = [];
  if (onDirections) items.push({ label: "Directions", icon: Navigation, onClick: onDirections });
  items.push({ label: "Reviews", icon: MessageSquare, onClick: onReviews });
  if (onMenu) items.push({ label: "Menu", icon: UtensilsCrossed, onClick: onMenu });
  if (saveSlug) items.push({ label: isSaved ? "Saved" : "Save", icon: Heart, onClick: () => toggleSaved(saveSlug), pressed: isSaved });
  return (
    <div className="grid gap-4">
      {primary}
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${Math.max(items.length, 3)}, minmax(0, 1fr))` }}>
        {items.map(({ label, icon: Icon, onClick, pressed }) => (
          <button key={label} type="button" onClick={onClick} aria-pressed={pressed} className="group grid justify-items-center gap-1.5 text-xs font-medium">
            <span className={cn("grid size-13 place-items-center rounded-full transition-colors", dark ? "bg-white/10 ring-1 ring-mist/25 group-hover:bg-white/20" : "bg-accent text-primary group-hover:bg-mist/60")}>
              <Icon className={cn("size-5", pressed && "fill-current")} aria-hidden="true" />
            </span>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
