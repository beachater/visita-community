import { SAMPLE_STATS, SAMPLE_VISITS } from "@/lib/visits/preview";

// "Your visits" on the You page (approved 2026-12-06, board VisitsYou).
// UI first: sample numbers. The map and sharing (the Strava-like part) come last.

export function VisitsCard() {
  const s = SAMPLE_STATS;
  return (
    <section aria-labelledby="visits-title" className="grid gap-3.5 rounded-card bg-card p-4 shadow-card sm:p-5">
      <div className="flex items-baseline justify-between">
        <h2 id="visits-title" className="font-display text-xl font-semibold">Your visits</h2>
        <span className="text-xs text-muted-foreground">This year</span>
      </div>
      <div className="grid grid-cols-3 gap-2 sm:max-w-md">
        {[
          [s.cafes, "cafes"],
          [s.visits, "visits"],
          [`${s.streakWeeks} wks`, "streak"],
        ].map(([n, l]) => (
          <div key={l} className="grid gap-0.5 rounded-2xl bg-muted/70 p-3">
            <b className="font-display text-2xl leading-none">{n}</b>
            <span className="text-xs text-muted-foreground">{l}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5 text-xs font-semibold">
        <span className="rounded-full bg-success/12 px-2.5 py-1 text-success">{s.newThisMonth} new this month</span>
        {s.favourite && <span className="rounded-full bg-accent px-2.5 py-1 text-primary">Fave: {s.favourite.name} ({s.favourite.visits})</span>}
      </div>
      <ul>
        {SAMPLE_VISITS.map((v) => (
          <li key={v.slug} className="border-t">
            <a href={`/cafe/${v.slug}`} className="flex items-center gap-3 py-2.5 hover:bg-muted/40">
              <span className="size-11 shrink-0 rounded-xl" style={{ background: v.tone }} aria-hidden="true" />
              <span className="grid min-w-0 flex-1">
                <b className="truncate text-sm">{v.name}</b>
                <span className="text-xs text-muted-foreground">{v.visits} {v.visits === 1 ? "visit" : "visits"}{v.isNew ? " · new" : ""}</span>
              </span>
              <span className="text-xs text-muted-foreground">{v.last}</span>
            </a>
          </li>
        ))}
      </ul>
      <div className="grid gap-1 rounded-2xl border-[1.5px] border-dashed border-border p-3.5">
        <b className="text-sm">Later: your cafe map</b>
        <span className="text-xs text-muted-foreground">A map of every cafe you've been to, and sharing with friends.</span>
      </div>
    </section>
  );
}
