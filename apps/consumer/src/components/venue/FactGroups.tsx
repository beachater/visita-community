import type { CSSProperties } from "react";
import { Armchair, Car, CreditCard, Info, Plug, Snowflake, Users, Wifi, type LucideIcon } from "lucide-react";
import { amenityIcon } from "@visita/ui/amenity-icon";
import { cn } from "@visita/ui/utils";
import { groupRows, type AmenityRow } from "@/lib/venue/amenities";

// "Good to know": one rounded tile per fact, grouped by colour (approved
// 2026-12-01): blue for work, teal for comfort, violet for paying. Each group
// sits apart from the next, so the colour reads as a section; the tiles name
// themselves, so there's no group heading. Used by the map panel, the
// walkthrough panels and the cafe page.

/** Icons by amenity key, for amenities saved without one. */
const FACT_ICONS: Record<string, LucideIcon> = {
  wifi: Wifi,
  power_outlets: Plug,
  tables: Armchair,
  table_types: Armchair,
  seats: Users,
  climate: Snowflake,
  payment_methods: CreditCard,
  parking: Car,
};

export function FactGroups({ rows, tone = "light", className }: { rows: AmenityRow[]; tone?: "light" | "dark"; className?: string }) {
  const dark = tone === "dark";
  return (
    <div className={cn("grid gap-3.5", className)}>
      {groupRows(rows).map(({ category, rows: group }) => {
        const colours = {
          "--fact": dark ? `var(--cat-${category}-on-dark)` : `var(--cat-${category})`,
          "--fact-bg": dark ? `color-mix(in srgb, var(--cat-${category}) 30%, transparent)` : `var(--cat-${category}-bg)`,
        } as CSSProperties;
        return (
          <dl key={category} data-category={category} className="grid grid-cols-2 gap-2" style={colours}>
            {group.map((row) => {
              const Icon = row.icon ? amenityIcon(row.icon) : (FACT_ICONS[row.key] ?? Info);
              return (
                <div key={row.key} className={cn("flex items-center gap-2.5 rounded-[1.125rem] bg-(--fact-bg) p-3", row.text.length > 22 && "col-span-2")}>
                  <span className={cn("grid size-9 shrink-0 place-items-center rounded-full text-(--fact)", dark ? "bg-white/10" : "bg-card")} aria-hidden="true">
                    <Icon className="size-[1.125rem]" />
                  </span>
                  <div className="min-w-0">
                    <dt className={cn("text-xs", dark ? "opacity-75" : "text-muted-foreground")}>{row.label}</dt>
                    <dd className="text-sm leading-snug font-semibold">{row.text}</dd>
                  </div>
                </div>
              );
            })}
          </dl>
        );
      })}
    </div>
  );
}
