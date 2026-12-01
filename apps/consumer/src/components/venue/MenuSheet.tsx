import type { MenuItem } from "@visita/shared-types";
import { BottomSheet } from "@visita/ui/bottom-sheet";
import { cn } from "@visita/ui/utils";
import { formatPhp } from "@/lib/venue/scan";

/** The full menu, grouped by section: in the map panel's Menu tab and the sheet. */
export function MenuList({ menu, tone = "light" }: { menu: MenuItem[]; tone?: "light" | "dark" }) {
  const sections = [...new Set(menu.map((m) => m.section ?? ""))];
  const dark = tone === "dark";
  return (
    <div className="grid gap-4">
      {sections.map((section) => (
        <div key={section || "menu"}>
          {section && <h3 className={cn("mb-1 text-[0.7rem] font-bold tracking-[0.1em] uppercase", dark ? "text-mist" : "text-primary")}>{section}</h3>}
          <ul className={cn("divide-y", dark ? "divide-white/15" : "divide-accent")}>
            {menu
              .filter((m) => (m.section ?? "") === section)
              .map((item, i) => (
                <li key={i} className="flex justify-between gap-4 py-2.5 text-sm">
                  <span>
                    {item.name}
                    {item.note && <span className={cn("block text-xs", dark ? "opacity-70" : "text-muted-foreground")}>{item.note}</span>}
                  </span>
                  {item.price_php !== undefined && <span className="shrink-0 font-semibold tabular-nums">{formatPhp(item.price_php)}</span>}
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

// The full menu, from "See full menu".
export function MenuSheet({ cafeName, menu, open, onOpenChange }: { cafeName: string; menu: MenuItem[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title="Menu" description={cafeName}>
      <MenuList menu={menu} />
    </BottomSheet>
  );
}
