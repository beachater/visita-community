import { useEffect, useId, useState } from "react";
import { ChevronDown, Coffee } from "lucide-react";
import type { WeeklyHours } from "@visita/shared-types";
import { cn } from "@visita/ui/utils";
import { groupedRows, openProgress, todaySummary, venueClock } from "@/lib/venue/hours";

// Hours, folded (approved 2026-12-06, boards HrsColPanel / HrsExpPanel /
// HrsPhoneCol / HrsPhoneExp): one line above "Good to know" with a ring that
// fills through today's open hours, "Open now" and when that changes. Tap to
// open the week, days with the same hours grouped ("Mon – Sat"), today's row
// highlighted. Replaces the old Hours section and the "Open now" header pill.

function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

function Ring({ progress, open, dark }: { progress: number; open: boolean; dark: boolean }) {
  const r = 16;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative grid size-11 shrink-0 place-items-center" aria-hidden="true">
      <svg viewBox="0 0 44 44" className="absolute inset-0 size-full -rotate-90">
        <circle cx="22" cy="22" r={r} fill={dark ? "rgba(255,255,255,0.08)" : "#fff"} strokeWidth="4.5" className={open ? (dark ? "stroke-glass-positive/25" : "stroke-success/20") : dark ? "stroke-white/15" : "stroke-border"} />
        {open && (
          <circle
            cx="22"
            cy="22"
            r={r}
            fill="none"
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeDasharray={`${Math.max(0.02, progress) * c} ${c}`}
            className={cn("transition-[stroke-dasharray] duration-700", dark ? "stroke-glass-positive" : "stroke-success")}
          />
        )}
      </svg>
      <Coffee className={cn("relative size-4", dark ? "text-white" : "text-foreground")} strokeWidth={2} />
    </span>
  );
}

export function HoursFold({ hours, tone = "light", fullDayNames = false, className }: { hours: WeeklyHours | null; tone?: "light" | "dark"; fullDayNames?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const now = useMinuteClock();
  const dark = tone === "dark";
  const summary = todaySummary(hours, now);
  const known = !!hours && Object.keys(hours).length > 0;
  const rows = known ? groupedRows(hours!, fullDayNames) : [];
  const today = venueClock(now).day;
  const isOpen = summary.open === true;

  const status = summary.open === null ? "Hours" : isOpen ? "Open now" : "Closed now";
  const line = isOpen
    ? [summary.hours, summary.note].filter(Boolean).join(" · ")
    : summary.open === false
      ? (() => {
          const rest = summary.note.replace(/^Closed( · )?/, "");
          return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : "Closed today";
        })()
      : summary.note;

  const surface = dark
    ? isOpen
      ? "bg-glass-positive/10 ring-1 ring-white/10"
      : "bg-white/[0.07] ring-1 ring-white/10"
    : isOpen
      ? "bg-gradient-to-br from-success/10 to-accent"
      : "bg-muted";

  const head = (
    <>
      <Ring progress={openProgress(hours, now)} open={isOpen} dark={dark} />
      <span className="grid min-w-0 flex-1 gap-0.5 text-left">
        <b className={cn("text-sm", isOpen ? (dark ? "text-glass-positive" : "text-success") : dark ? "text-white/75" : "text-muted-foreground")}>{status}</b>
        <span className="text-[0.8125rem] leading-snug">{line}</span>
      </span>
    </>
  );

  return (
    <section aria-label="Opening hours" className={cn("rounded-[1.125rem] px-3.5 py-3", surface, className)}>
      {known ? (
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={id} className="flex w-full items-center gap-3 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4">
          {head}
          <span className={cn("flex shrink-0 items-center gap-1 text-xs font-semibold", dark ? "text-mist" : "text-primary")}>
            {open ? "Hide" : "Hours"}
            <ChevronDown className={cn("size-4 transition-transform duration-200", open && "rotate-180")} aria-hidden="true" />
          </span>
        </button>
      ) : (
        <div className="flex items-center gap-3">{head}</div>
      )}
      {known && (
        <div id={id} className={cn("grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
          <ul className="grid gap-1.5 overflow-hidden" inert={!open}>
            {rows.map((r, i) => {
              const isToday = r.days.includes(today);
              const closed = r.text === "Closed" || r.text === "Not listed";
              return (
                <li
                  key={r.label}
                  className={cn(
                    "flex items-center justify-between gap-3 rounded-[0.875rem] px-3.5 py-2 text-sm",
                    i === 0 && "mt-3",
                    isToday
                      ? dark
                        ? "bg-glass-positive/15 font-bold ring-1 ring-glass-positive/30"
                        : "bg-success/12 font-bold ring-1 ring-success/25"
                      : dark
                        ? "bg-white/[0.06] ring-1 ring-white/10"
                        : "bg-card/80 ring-1 ring-border/70",
                  )}
                >
                  <span className="whitespace-nowrap">
                    {r.label}
                    {isToday && rows.length > 1 && <span className={cn("ml-1.5 text-[0.6875rem] font-semibold", dark ? "text-glass-positive" : "text-success")}>Today</span>}
                  </span>
                  <span className={cn("grid justify-items-end text-right", closed && !isToday && (dark ? "text-white/55" : "text-muted-foreground"))}>
                    {/* A time range never breaks in the middle; "(next day)" gets its own small line. */}
                    <span className="whitespace-nowrap">{r.text.replace(" (next day)", "")}</span>
                    {r.text.endsWith(" (next day)") && <span className={cn("text-[0.6875rem] font-normal", dark ? "text-white/60" : "text-muted-foreground")}>next day</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
