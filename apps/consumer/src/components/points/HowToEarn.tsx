import type { EarnRule } from "@/lib/points/model";
import { Panel } from "./ui";

export function HowToEarn({ rules, open, onOpenChange }: { rules: EarnRule[]; open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Panel title="How to earn points" description="Helping other visitors earns the most." open={open} onOpenChange={onOpenChange}>
      <ul className="grid">
        {rules.map((r) => (
          <li key={r.key} className="flex items-center justify-between gap-3 border-t py-3 first:border-t-0">
            <span className="grid gap-0.5">
              <b className="text-sm">{r.label}</b>
              {r.note && <span className="text-xs text-muted-foreground">{r.note}</span>}
            </span>
            <b className="shrink-0 text-primary">+{r.points}</b>
          </li>
        ))}
      </ul>
      <p className="mt-2 rounded-2xl bg-accent/70 px-3.5 py-3 text-sm">Coming soon: check-ins and streaks.</p>
      <p className="mt-1 text-xs text-muted-foreground">Points are removed if a review is taken down.</p>
    </Panel>
  );
}
