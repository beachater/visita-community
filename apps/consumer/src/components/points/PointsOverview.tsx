import { useState } from "react";
import { cn } from "@visita/ui/utils";
import type { PointsSummary } from "@/lib/points/model";
import { HowToEarn } from "./HowToEarn";
import { BadgeIcon } from "./ui";

// The You page's points: total and next badge, badges, recent points
// (approved 2026-12-06, boards PtsYouPhone / PtsYouDesktop), loaded on the
// server (lib/points/server.ts).

const card = "rounded-card bg-card p-4 shadow-card sm:p-5";

export function PointsOverview({ summary }: { summary: PointsSummary }) {
  const [how, setHow] = useState(false);
  const next = summary.nextBadge;
  const earned = summary.badges.filter((b) => b.earned).length;
  return (
    <section aria-label="Your points" className="grid gap-4 lg:grid-cols-[22rem_1fr_1fr] lg:items-stretch">
      <div className="grid content-start gap-4 rounded-card bg-gradient-to-br from-primary to-navy p-5 text-white shadow-card">
        <div className="flex items-center justify-between">
          <span className="text-[0.6875rem] font-bold tracking-[0.1em] text-white/70 uppercase">Your points</span>
          <button type="button" onClick={() => setHow(true)} className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold hover:bg-white/25">
            How to earn
          </button>
        </div>
        <p className="flex items-baseline gap-2">
          <b className="font-display text-5xl leading-none lg:text-6xl">{summary.balance.toLocaleString("en-PH")}</b>
          <span className="text-white/70">points</span>
        </p>
        {next && <div className="grid gap-1.5">
          <span className="h-2 overflow-hidden rounded-full bg-white/20" role="progressbar" aria-valuemin={0} aria-valuemax={next.of} aria-valuenow={next.done} aria-label={`${next.label} badge progress`}>
            <span className="block h-full rounded-full bg-white" style={{ width: `${(next.done / next.of) * 100}%` }} />
          </span>
          <span className="text-xs text-white/75">
            {next.done} of {next.of} {next.unit} for the <b className="text-white">{next.label}</b> badge
          </span>
        </div>}
        {summary.vouchers && <a href="/rewards" className="justify-self-start rounded-full bg-white px-4.5 py-2.5 text-sm font-semibold text-primary hover:bg-white/90">
          See rewards
        </a>}
      </div>

      <div className={card}>
        <div className="flex items-baseline justify-between pb-3">
          <h2 className="font-display text-lg font-semibold">Badges</h2>
          <span className="text-xs text-muted-foreground">{earned} of {summary.badges.length}</span>
        </div>
        <ul className="grid grid-cols-4 gap-y-4">
          {summary.badges.map((b) => (
            <li key={b.key} className="grid justify-items-center gap-1.5 text-center" title={b.hint}>
              <BadgeIcon earned={b.earned} />
              <span className={cn("text-[0.6875rem] leading-tight", !b.earned && "text-muted-foreground")}>{b.label}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className={card}>
        <div className="flex items-baseline justify-between pb-1">
          <h2 className="font-display text-lg font-semibold">Recent points</h2>
        </div>
        {summary.history.length === 0 && <p className="py-3 text-sm text-muted-foreground">No points yet. Write a review or confirm a cafe detail to start.</p>}
        <ul>
          {summary.history.map((e, i) => (
            <li key={e.id} className={cn("flex items-center justify-between gap-3 border-t py-2.5", i >= 4 && "hidden lg:flex")}>
              <span className="grid min-w-0 gap-0.5">
                <b className="truncate text-sm">{e.label}</b>
                <span className="truncate text-xs text-muted-foreground">{[e.place, e.when].filter(Boolean).join(" · ")}</span>
              </span>
              <b className={cn("shrink-0 text-sm", e.amount > 0 ? "text-success" : "text-destructive")}>{e.amount > 0 ? `+${e.amount}` : `−${Math.abs(e.amount)}`}</b>
            </li>
          ))}
        </ul>
      </div>
      <HowToEarn rules={summary.rules} open={how} onOpenChange={setHow} />
    </section>
  );
}
