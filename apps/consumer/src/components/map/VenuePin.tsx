import { useEffect } from "react";
import { useMap } from "@visita/ui/map";
import { cn } from "@visita/ui/utils";
import { MARK_NAVY, MARK_PATHS, MARK_TRANSFORM, MARK_VIEWBOX } from "@/lib/discovery/visita-mark";

// Map pin (option A, approved 2026-12-08): the Visita V is the pin, its point
// on the spot. Full colour = step inside in 3D; navy = no 3D scan yet (the
// same navy V as the OpenStreetMap cafes, since unscanned counts as "not on
// Visita yet"). A thin white outline keeps it readable on any street. 3D
// cafes show their name beside the pin from zoom 14 (PinNames). A real button,
// so pins work with a keyboard and a screen reader.

interface Props {
  name: string;
  scanned: boolean;
  selected: boolean;
  onSelect: () => void;
}

const OUTLINE = "drop-shadow(1.5px 0 0 #fff) drop-shadow(-1.5px 0 0 #fff) drop-shadow(0 1.5px 0 #fff) drop-shadow(0 -1.5px 0 #fff)";

export function VisitaMark({ navy, className, style }: { navy: boolean; className?: string; style?: React.CSSProperties }) {
  return (
    <svg viewBox={MARK_VIEWBOX} aria-hidden="true" className={className} style={style}>
      {MARK_PATHS.map((p, i) => (
        <path key={i} transform={MARK_TRANSFORM} d={p.d} fill={navy ? MARK_NAVY : p.fill} fillRule="evenodd" />
      ))}
    </svg>
  );
}

export function VenuePin({ name, scanned, selected, onSelect }: Props) {
  const w = scanned ? 32 : 24;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      aria-label={`${name}${scanned ? ", step inside in 3D" : ", no 3D scan yet"}`}
      aria-pressed={selected}
      className={cn(
        "visita-venue-pin relative grid size-11 place-items-end justify-center rounded-full transition-transform duration-400 ease-spring focus-visible:outline-2 focus-visible:outline-ring",
        selected && "z-10 scale-125",
      )}
    >
      {/* A soft glow under the tip while the cafe's card is open. */}
      {selected && <span aria-hidden="true" className="absolute bottom-[-3px] left-1/2 h-2 w-4 -translate-x-1/2 rounded-[50%] bg-verified/50" />}
      <VisitaMark
        navy={!scanned}
        // Pins grow in from their tip as they appear (filters, first load); motion audit 2026-12-06.
        className="relative origin-bottom animate-in overflow-visible fade-in-0 zoom-in-75 duration-260 ease-out-soft"
        style={{
          width: w,
          height: Math.round((w * 142) / 136),
          filter: `${OUTLINE} ${selected ? "drop-shadow(0 5px 7px rgba(4, 44, 83, 0.55))" : "drop-shadow(0 3px 4px rgba(4, 44, 83, 0.4))"}`,
        }}
      />
      {scanned && (
        <span aria-hidden="true" className="visita-pin-name pointer-events-none absolute bottom-3 left-[calc(50%+18px)] whitespace-nowrap text-[0.78rem] font-bold text-foreground">
          {name}
        </span>
      )}
    </button>
  );
}

/** Shows 3D cafes' names beside their pins from zoom 14 (on the map's container, read by global.css). */
export function PinNames() {
  const { map, isLoaded } = useMap();
  useEffect(() => {
    if (!map || !isLoaded) return;
    const el = map.getContainer();
    const update = () => el.toggleAttribute("data-pin-names", map.getZoom() >= 14);
    update();
    map.on("zoomend", update);
    return () => {
      map.off("zoomend", update);
      el.removeAttribute("data-pin-names");
    };
  }, [map, isLoaded]);
  return null;
}
