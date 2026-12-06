import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDownRight, ArrowRight, ArrowUpRight, Printer, Sparkles } from "lucide-react";
import { Button } from "@visita/ui/button";
import { cn } from "@visita/ui/utils";
import { NativeSelect } from "@/components/NativeSelect";
import { supabase } from "@/lib/supabase";
import { FILTER_LABEL } from "./analytics-data";
import {
  comparedWith,
  compareText,
  highlights,
  manilaMonth,
  METRIC_LABEL,
  monthLabel,
  monthOptions,
  previousMonth,
  rating,
  trend,
  type Metric,
  type MonthlySummary as Summary,
} from "./summary-data";
import { useVenue } from "./VenueLayout";

// Monthly summary (approved 2026-12-06): one month next to the month before,
// a few plain highlights, and a printable page ("Save as PDF"). In-app only
// for the beta. Totals only, from venue_monthly_summary().

const card = "rounded-card bg-card p-5 shadow-card sm:p-6 print:break-inside-avoid print:border print:shadow-none";
const TREND_ICON = { up: ArrowUpRight, down: ArrowDownRight, same: ArrowRight };

export function MonthlySummary() {
  const { venue } = useVenue();
  const current = useMemo(() => manilaMonth(new Date()), []);
  // Opens on the last full month; falls back to this month when there's nothing before it.
  const [month, setMonth] = useState(() => previousMonth(current));
  const settled = useRef(false);
  const [firstMonth, setFirstMonth] = useState<string | null>(null);
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState(false);
  const [labels, setLabels] = useState<Record<string, string>>({});

  useEffect(() => {
    let live = true;
    supabase
      .from("amenity_definitions")
      .select("key, label")
      .eq("venue_type", venue.venue_type)
      .then(({ data: defs }) => {
        if (live) setLabels(Object.fromEntries((defs ?? []).map((d) => [d.key, d.label])));
      });
    return () => {
      live = false;
    };
  }, [venue.venue_type]);

  useEffect(() => {
    let live = true;
    setData(null);
    setError(false);
    supabase.rpc("venue_monthly_summary", { p_venue_id: venue.id, p_month: month }).then(({ data: d, error: e }) => {
      if (!live) return;
      if (e || !d) {
        console.error("[summary]", e);
        setError(true);
        return;
      }
      const s = d as unknown as Summary;
      if (!settled.current) {
        settled.current = true;
        if (!s.first_month || s.first_month > month) {
          setFirstMonth(s.first_month);
          setMonth(current);
          return;
        }
      }
      setData(s);
      setFirstMonth(s.first_month);
    });
    return () => {
      live = false;
    };
  }, [venue.id, month, current]);

  const options = monthOptions(current, firstMonth);
  const filterLabel = (key: string) => labels[key] ?? FILTER_LABEL[key] ?? key;
  const lines = data ? highlights(data, filterLabel) : [];
  const isCurrent = month === current;
  const than = data ? comparedWith(data) : "last month";
  const metrics: Metric[] = ["profile_view", "search_appearance", "walkthrough_open", "directions_tap", "saves", "reviews"].filter(
    (m) => m !== "walkthrough_open" || venue.splat_url || (data && (data.this.walkthrough_open || data.last.walkthrough_open)),
  ) as Metric[];

  return (
    <div className="grid max-w-3xl gap-5">
      <header className="grid gap-3">
        <p className="hidden text-sm print:block">Visita · {venue.name}</p>
        <div className="grid gap-1.5">
          <p className="text-xs font-bold tracking-[0.12em] text-muted-foreground uppercase">Monthly summary</p>
          <h1 className="font-display text-[1.75rem] leading-[1.08] tracking-[-0.025em] sm:text-[2.375rem]">
            {isCurrent ? "How this month is going" : `How ${monthLabel(month).split(" ")[0]} went`}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <label htmlFor="summary-month" className="sr-only">Month</label>
          <NativeSelect id="summary-month" value={month} onChange={(e) => setMonth(e.target.value)} wrapperClassName="min-w-0 flex-1 sm:flex-none sm:w-60">
            {options.map((m) => (
              <option key={m} value={m}>{monthLabel(m, current)}</option>
            ))}
          </NativeSelect>
          <Button variant="outline" onClick={() => window.print()} disabled={!data}>
            <Printer aria-hidden="true" /> Save as PDF
          </Button>
        </div>
        <p className="hidden text-sm print:block">{monthLabel(month, current)}, compared with {than === "last month" ? "the month before" : than}</p>
      </header>

      {error && <p role="alert">Couldn't load this month. Try again.</p>}
      {!data && !error && <p className="text-muted-foreground">Loading…</p>}

      {data && (
        <>
          <section aria-labelledby="hl-h" className={cn(card, "grid gap-3")}>
            <h2 id="hl-h" className="flex items-center gap-2 font-display text-lg">
              <Sparkles className="size-4.5 text-primary" aria-hidden="true" /> What stood out
            </h2>
            {lines.length ? (
              <ul className="grid gap-2">
                {lines.map((l) => (
                  <li key={l} className="rounded-2xl bg-muted px-4 py-3 leading-snug">{l}</li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">Nothing stands out yet{isCurrent ? " this month" : ""}. Numbers fill in as people find you.</p>
            )}
          </section>

          <section aria-labelledby="num-h" className="grid gap-3">
            <h2 id="num-h" className="font-display text-lg">The numbers</h2>
            <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
              {metrics.map((m) => {
                const now = data.this[m];
                const before = data.last[m];
                const Icon = TREND_ICON[trend(now, before)];
                return (
                  <div key={m} className="grid content-start gap-1 rounded-[1.125rem] bg-card p-3.5 shadow-card print:break-inside-avoid print:border print:shadow-none">
                    <dt className="text-xs leading-snug text-muted-foreground">{METRIC_LABEL[m]}</dt>
                    <dd className="font-display text-2xl tabular-nums">{now.toLocaleString("en-US")}</dd>
                    <dd className="flex items-start gap-1 text-xs leading-snug">
                      <Icon className={cn("mt-px size-3.5 shrink-0", now > before ? "text-success" : "text-muted-foreground")} aria-hidden="true" />
                      {compareText(now, before, than)}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>

          <section aria-labelledby="more-h" className={cn(card, "grid gap-1")}>
            <h2 id="more-h" className="mb-1 font-display text-lg">Also this month</h2>
            <dl className="grid divide-y divide-accent">
              <Row label="Reviews">
                {data.this.reviews === 0
                  ? "No reviews this month"
                  : `${data.this.reviews} new, averaging ${rating(data.this.review_average ?? 0)}`}
              </Row>
              <Row label="Your rating">
                {data.rating_now.average === null
                  ? "No reviews yet"
                  : `${rating(data.rating_now.average)} from ${data.rating_now.count} ${data.rating_now.count === 1 ? "review" : "reviews"}${
                      data.rating_before.average !== null ? ` (was ${rating(data.rating_before.average)})` : ""
                    }`}
              </Row>
              <Row label="Amenity checks">
                {data.this.amenity_confirms + data.this.amenity_disputes === 0
                  ? "No visitor checks this month"
                  : [
                      data.this.amenity_confirms && `${data.this.amenity_confirms} confirmed`,
                      data.this.amenity_disputes && `${data.this.amenity_disputes} said something was wrong`,
                    ]
                      .filter(Boolean)
                      .join(", ")}
              </Row>
              {(data.this.vouchers_used > 0 || data.last.vouchers_used > 0) && (
                <Row label="Reward codes used">
                  {data.this.vouchers_used} ({data.last.vouchers_used} {than === "last month" ? "last month" : `on ${than}`})
                </Row>
              )}
              {data.filters.length > 0 && (
                <Row label="Filters people had on">{data.filters.map((f) => `${filterLabel(f.filter)} (${f.count})`).join(", ")}</Row>
              )}
            </dl>
          </section>

          <p className="text-sm text-muted-foreground">
            Page views, search, walkthrough and directions numbers only include visitors who allowed usage stats, so the real numbers are higher. Reviews, saves and
            codes count everyone. Months are Philippine time.
          </p>
        </>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5 py-2.5 sm:grid-cols-[11rem_1fr] sm:gap-3">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
