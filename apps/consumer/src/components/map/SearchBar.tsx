import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { Coffee, Search, X } from "lucide-react";
import { cn } from "@visita/ui/utils";
import { useStore } from "@nanostores/react";
import { track } from "@/lib/analytics/track";
import { normalize, searchOtherCafes, searchVenues } from "@/lib/discovery/search";
import type { OsmCafe } from "@/lib/discovery/other-cafes";
import type { MapVenue } from "@/lib/discovery/venues";
import { $recent } from "@/lib/visitor/stores";
import { VenueList } from "./VenueList";

// PRD 4.1 search over Visita's own cafes, with the last five viewed shown
// while the box is empty.

/** Venues already counted as appearing for a search term in this tab (PRD 4.4 "search appearances"). */
const counted = new Set<string>();

interface Props {
  venues: MapVenue[];
  onPick: (v: MapVenue) => void;
  home?: boolean;
  /** Solid field for the home page's left column on a computer. */
  rail?: boolean;
  /** Results open under the surrounding bar (its full width), not just the field. */
  wide?: boolean;
  /** Results sit in the page flow under the field (the phone sheet, which grows to full height while searching). */
  inline?: boolean;
  /** Under the field, above the results (the phone sheet's quick filters). */
  below?: ReactNode;
  /** Told when the results open or close. */
  onOpenChange?: (open: boolean) => void;
  /** Beside the field, e.g. your picture in the phone sheet. */
  after?: ReactNode;
  /** Cafes not on Visita yet (OpenStreetMap), searched too and listed after Visita's own. */
  others?: OsmCafe[];
  onPickOther?: (c: OsmCafe) => void;
}

export function SearchBar({ venues, onPick, home = false, rail = false, wide = false, inline = false, after, below, onOpenChange, others = [], onPickOther }: Props) {
  const [query, setQuery] = useState("");
  const [open, setOpenState] = useState(false);
  const setOpen = (value: boolean) => {
    setOpenState(value);
    onOpenChange?.(value);
  };
  const recentSlugs = useStore($recent);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => searchVenues(venues, query), [venues, query]);
  const otherResults = useMemo(() => (onPickOther ? searchOtherCafes(others, query) : []), [others, query, onPickOther]);
  const recent = useMemo(
    () => recentSlugs.map((s) => venues.find((v) => v.slug === s)).filter((v): v is MapVenue => Boolean(v)),
    [recentSlugs, venues],
  );
  const showingRecent = query.trim() === "";

  // Count an appearance once the results settle, not on every keystroke.
  useEffect(() => {
    const term = normalize(query);
    if (!term || results.length === 0) return;
    const timer = window.setTimeout(() => {
      for (const v of results) {
        const key = `${term}|${v.id}`;
        if (counted.has(key)) continue;
        counted.add(key);
        track("search_appearance", v.id);
      }
    }, 800);
    return () => window.clearTimeout(timer);
  }, [query, results]);
  const list = showingRecent ? recent : results;

  const pick = (v: MapVenue) => {
    setOpen(false);
    setQuery("");
    inputRef.current?.blur();
    onPick(v);
  };
  const pickOther = (c: OsmCafe) => {
    setOpen(false);
    setQuery("");
    inputRef.current?.blur();
    onPickOther?.(c);
  };

  return (
    <div
      className={cn("pointer-events-auto w-full", !wide && "relative")}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <div className="flex min-w-0 gap-2">
      <label className={cn("flex min-w-0 flex-1 items-center gap-2 focus-within:outline-2 focus-within:outline-ring", rail ? "h-13 rounded-full border bg-muted px-5" : home ? "surface-raised h-13 rounded-full px-4" : "surface-raised h-12 rounded-full px-4")}>
        <Search className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="sr-only">Search cafes</span>
        <input
          ref={inputRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setOpen(false);
              inputRef.current?.blur();
            }
            if (e.key === "Enter" && results[0]) pick(results[0]);
            else if (e.key === "Enter" && otherResults[0]) pickOther(otherResults[0]);
          }}
          placeholder={home || rail ? "Search cafes in CDO" : "Where do you want to go today?"}
          aria-controls={listId}
          aria-expanded={open}
          role="combobox"
          aria-autocomplete="list"
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:appearance-none"
        />
        {query && (
          <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="grid size-8 place-items-center rounded-full hover:bg-white/70">
            <X className="size-4" />
          </button>
        )}
      </label>
      {inline && open ? (
        // Searching in the full-height sheet: Cancel takes its place beside the field, like Apple Maps.
        <button
          type="button"
          className="shrink-0 px-1.5 text-sm font-semibold text-primary"
          onClick={() => {
            setQuery("");
            setOpen(false);
            inputRef.current?.blur();
          }}
        >
          Cancel
        </button>
      ) : (
        after
      )}
      </div>
      {below}

      {open && (list.length > 0 || !showingRecent) && (
        <div id={listId} className={cn(
            "overflow-y-auto px-4 py-2 animate-in fade-in-0 duration-260 ease-out-soft",
            !inline && "slide-in-from-top-1",
            inline ? "mt-2 max-h-[calc(100dvh-9rem)] rounded-[1.25rem] bg-muted/60" : "surface-raised absolute inset-x-0 z-20 max-h-[50dvh] rounded-card",
            !inline && (wide ? "top-[calc(100%+0.5rem)]" : home || rail ? "top-[3.75rem]" : "top-14"),
          )}>
          {showingRecent && <p className="px-1 pt-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Recently viewed</p>}
          <VenueList venues={list} onPick={pick} empty={`No cafes on Visita match "${query.trim()}" yet.`} />
          {!showingRecent && otherResults.length > 0 && (
            <section aria-label="Not on Visita yet" className="mt-1 border-t border-border/70 pt-2 pb-1">
              <p className="px-1 pb-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">Not on Visita yet</p>
              <ul className="grid">
                {otherResults.map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => pickOther(c)} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-1 py-2 text-left hover:bg-white/70">
                      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground" aria-hidden="true"><Coffee className="size-4" /></span>
                      <span className="grid min-w-0">
                        <span className="truncate text-sm font-semibold">{c.name}</span>
                        {c.address && <span className="truncate text-xs text-muted-foreground">{c.address}</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
