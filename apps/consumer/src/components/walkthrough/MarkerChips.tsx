import { markerGroups, markerIcon, type ScanMarker } from "@visita/shared-types";
import { MarkerIcon } from "@visita/ui/marker-icon";
import { cn } from "@visita/ui/utils";

// "In this cafe" (approved 2026-12-08, board MkVisitorDesktop): one chip per
// kind of marker in the scan. Tapping one turns you to face the nearest.

export function MarkerChips({ markers, onPick, tone = "dark" }: { markers: ScanMarker[]; onPick: (markers: ScanMarker[]) => void; tone?: "dark" | "light" }) {
  const dark = tone === "dark";
  const groups = markerGroups(markers);
  if (!groups.length) return null;
  return (
    <section aria-label="In this cafe" className={cn("grid gap-2 rounded-[1.25rem] p-3", dark ? "bg-white/10" : "bg-muted")}>
      <h3 className={cn("text-[0.6875rem] font-bold tracking-[0.1em] uppercase", dark ? "text-mist" : "text-muted-foreground")}>In this cafe</h3>
      <ul className="flex flex-wrap gap-1.5">
        {groups.map((g) => (
          <li key={`${g.kind}-${g.text}`}>
            <button type="button" onClick={() => onPick(g.markers)} className={cn("inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[0.8125rem] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-sky", dark ? "bg-white/14 text-glass-foreground hover:bg-white/22" : "bg-card text-primary shadow-float hover:bg-accent")}>
              <MarkerIcon kind={markerIcon(g.markers[0]!)} className="size-4" />
              {g.text}
            </button>
          </li>
        ))}
      </ul>
      <p className={cn("text-xs", dark ? "text-mist" : "text-muted-foreground")}>Tap one to turn and face it.</p>
    </section>
  );
}
