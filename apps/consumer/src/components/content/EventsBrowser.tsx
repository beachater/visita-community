import { useState } from "react";
import { cn } from "@visita/ui/utils";
import { eventRange } from "@/lib/venue/events";
import { filterEvents, KIND_LABEL, type CityEvent, type EventFilter } from "@/lib/content/events";

// Events in CDO (approved 2026-12-06, board EvDesktop): every cafe event on
// one page, filtered by when or what. Events come from the page (venue_events).

const FILTERS: { id: EventFilter; label: string }[] = [
  { id: "week", label: "This week" },
  { id: "weekend", label: "This weekend" },
  { id: "month", label: "Next 30 days" },
  { id: "music", label: "Music" },
  { id: "promo", label: "Promos" },
  { id: "community", label: "Community" },
];

const TONE: Record<CityEvent["kind"], string> = { music: "bg-[#3A5A40]", promo: "bg-primary", contest: "bg-[#6B4A33]", community: "bg-navy" };
const dayNum = new Intl.DateTimeFormat("en-US", { day: "numeric", timeZone: "Asia/Manila" });
const dayName = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", timeZone: "Asia/Manila" });

export function EventsBrowser({ events }: { events: CityEvent[] }) {
  const [filter, setFilter] = useState<EventFilter>("month");
  const shown = filterEvents(events, filter);
  if (events.length === 0) {
    return <p className="rounded-card bg-card p-6 text-muted-foreground shadow-card">No events coming up yet. Check back soon: cafes post open mics, promos and meetups here.</p>;
  }
  return (
    <div className="grid gap-5">
      <div role="group" aria-label="Show events" className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={cn(
              "h-10 rounded-full px-4 text-sm font-semibold transition-colors",
              filter === f.id ? "bg-navy text-white" : "bg-card ring-1 ring-border hover:bg-muted",
            )}
          >
            {f.label}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="rounded-card bg-card p-6 text-muted-foreground shadow-card">Nothing on for this yet. Try another filter.</p>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {shown.map((e) => (
            <li key={e.id}>
              <a href={`/events/${e.id}`} className="grid grid-cols-[6.5rem_1fr] overflow-hidden rounded-card bg-card shadow-card transition-transform hover:-translate-y-0.5 sm:grid-cols-[7.5rem_1fr]">
                <span className={cn("grid place-items-center p-3 text-center text-white", TONE[e.kind])}>
                  <span className="grid">
                    <b className="font-display text-3xl leading-none">{dayNum.format(new Date(e.starts_at))}</b>
                    <span className="mt-1 text-xs opacity-85">{dayName.format(new Date(e.starts_at))}</span>
                  </span>
                </span>
                <span className="grid content-center gap-1 p-4">
                  <span className="w-fit rounded-full bg-accent px-2 py-0.5 text-[0.6875rem] font-semibold text-primary">{KIND_LABEL[e.kind]}</span>
                  <b className="text-base leading-snug">{e.title}</b>
                  <span className="text-sm text-muted-foreground">{e.cafe.name} · {eventRange(e.starts_at, e.ends_at).split(" · ")[1]}</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
