import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@visita/ui/button";
import { Input } from "@visita/ui/input";
import { Switch } from "@visita/ui/switch";
import { cn } from "@visita/ui/utils";
import type { Database } from "@visita/shared-types";
import { supabase } from "@/lib/supabase";

// Admin > Points (approved 2026-12-06, board PtsAdmin): one main switch and,
// for each action, its points, a daily limit and on/off, so values can be
// tuned during beta. New values apply to points earned from then on.

type Reason = Database["public"]["Enums"]["point_reason"];
type Rule = { reason: Reason; points: number; daily_limit: number | null; enabled: boolean };

const LABELS: Partial<Record<Reason, [string, string]>> = {
  review: ["Write a review", "One per cafe, ever"],
  review_photo: ["Photo with review", "Once per cafe"],
  first_review: ["First review of a cafe", "Bonus"],
  outdated_report: ["Report outdated info", "After an admin confirms it"],
  amenity_confirm: ["Confirm a cafe detail", ""],
  referral: ["Invite a friend", "Not live yet: needs the invite flow"],
  check_in: ["Check-in", "Not live yet: needs the check-in feature"],
};
const ORDER = Object.keys(LABELS) as Reason[];

type SetRule = (reason: Reason, patch: Partial<Rule>) => void;

function PointsInput({ rule, label, set, className }: { rule: Rule; label: string; set: SetRule; className: string }) {
  return (
    <Input type="number" min={0} max={1000} value={rule.points} onChange={(e) => set(rule.reason, { points: Math.min(1000, Math.max(0, Math.round(Number(e.target.value) || 0))) })} className={className} aria-label={`Points for ${label}`} />
  );
}

function LimitInput({ rule, label, set, className }: { rule: Rule; label: string; set: SetRule; className: string }) {
  return (
    <Input
      type="number"
      min={1}
      placeholder="No limit"
      value={rule.daily_limit ?? ""}
      onChange={(e) => set(rule.reason, { daily_limit: e.target.value ? Math.max(1, Math.round(Number(e.target.value) || 1)) : null })}
      className={className}
      aria-label={`Daily limit for ${label}`}
    />
  );
}

export function Points() {
  const [on, setOn] = useState<boolean | null>(null);
  const [saved, setSaved] = useState<Rule[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    const [s, r] = await Promise.all([
      supabase.from("platform_settings").select("points_enabled").maybeSingle(),
      supabase.from("point_rules").select("reason, points, daily_limit, enabled"),
    ]);
    if (s.error || r.error || !s.data) {
      console.error("[points]", s.error ?? r.error);
      return setError("Couldn't load points. Try again, or check that the database is up to date.");
    }
    const sorted = (r.data ?? []).filter((x) => LABELS[x.reason]).sort((a, b) => ORDER.indexOf(a.reason) - ORDER.indexOf(b.reason));
    setOn(s.data.points_enabled);
    setSaved(sorted);
    setRules(sorted);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = rules.filter((r) => {
    const o = saved.find((x) => x.reason === r.reason);
    return !o || o.points !== r.points || o.daily_limit !== r.daily_limit || o.enabled !== r.enabled;
  });
  const set = (reason: Reason, patch: Partial<Rule>) => setRules((rs) => rs.map((r) => (r.reason === reason ? { ...r, ...patch } : r)));

  const save = async () => {
    setSaving(true);
    for (const r of dirty) {
      const { data, error } = await supabase.from("point_rules").update({ points: r.points, daily_limit: r.daily_limit, enabled: r.enabled }).eq("reason", r.reason).select("reason").maybeSingle();
      if (error || !data) {
        console.error("[points]", error);
        setSaving(false);
        return toast.error(`Couldn't save "${LABELS[r.reason]![0]}". Only admins can change points.`);
      }
    }
    setSaving(false);
    setSaved(rules);
    toast.success("Points saved. New values apply from now on.");
  };

  const switchOn = async (value: boolean) => {
    const { data, error } = await supabase.from("platform_settings").update({ points_enabled: value }).eq("id", true).select("points_enabled").maybeSingle();
    if (error || !data) {
      console.error("[points]", error);
      return toast.error("Couldn't change that. Only admins can.");
    }
    setOn(data.points_enabled);
    toast.success(value ? "Points are on. Visitors see and earn them." : "Points are off. They're hidden and nobody earns.");
  };

  return (
    <div className="grid max-w-5xl gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h1 className="font-display text-3xl font-bold">Points</h1>
          <p className="text-muted-foreground">What visitors earn for each action. Changes apply to new points only; points already earned stay.</p>
        </div>
        <Button className="rounded-full" disabled={dirty.length === 0 || saving} onClick={() => void save()}>
          {saving ? "Saving…" : "Save changes"}
        </Button>
      </header>

      {error && (
        <div className="grid justify-items-start gap-3">
          <p role="alert">{error}</p>
          <Button variant="outline" onClick={() => void load()}>Try again</Button>
        </div>
      )}
      {on === null && !error && <p className="text-muted-foreground">Loading…</p>}

      {on !== null && (
        <>
          <section className="flex items-start justify-between gap-4 rounded-card bg-card p-5 shadow-card">
            <div className="grid gap-1">
              <label htmlFor="points-on" className="font-medium">Points on</label>
              <p className="text-sm text-muted-foreground">Visitors see their points and earn them. Off: points are hidden and nobody earns. Deleted or hidden reviews always lose their points.</p>
            </div>
            <Switch id="points-on" checked={on} onCheckedChange={(v) => void switchOn(v)} className="mt-1" />
          </section>

          {/* Phones: one card per action, with full-size fields. */}
          <ul className={cn("grid gap-2 md:hidden", !on && "opacity-70")}>
            {rules.map((r) => {
              const [label, note] = LABELS[r.reason]!;
              return (
                <li key={r.reason} className="grid gap-3 rounded-card bg-card p-4 shadow-card">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <b>{label}</b>
                      {note && <div className="text-xs text-muted-foreground">{note}</div>}
                    </div>
                    <label className="flex min-h-11 shrink-0 items-center gap-2 text-sm">
                      On
                      <Switch checked={r.enabled} onCheckedChange={(v) => set(r.reason, { enabled: v })} aria-label={`${label} on`} />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="grid gap-1 text-xs text-muted-foreground">
                      Points
                      <PointsInput rule={r} label={label} set={set} className="h-11 w-full" />
                    </label>
                    <label className="grid gap-1 text-xs text-muted-foreground">
                      Daily limit
                      <LimitInput rule={r} label={label} set={set} className="h-11 w-full" />
                    </label>
                  </div>
                </li>
              );
            })}
          </ul>

          <section className={cn("hidden overflow-x-auto rounded-card bg-card p-2 shadow-card md:block", !on && "opacity-70")}>
            <table className="w-full min-w-[36rem] text-sm">
              <thead>
                <tr className="text-left text-[0.6875rem] font-bold tracking-[0.08em] text-muted-foreground uppercase">
                  <th className="px-3 py-2.5">Action</th>
                  <th className="px-3 py-2.5">Points</th>
                  <th className="px-3 py-2.5">Daily limit</th>
                  <th className="px-3 py-2.5">On</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((r) => {
                  const [label, note] = LABELS[r.reason]!;
                  return (
                    <tr key={r.reason} className="border-t">
                      <td className="px-3 py-2.5">
                        <b>{label}</b>
                        {note && <div className="text-xs text-muted-foreground">{note}</div>}
                      </td>
                      <td className="px-3 py-2.5">
                        <PointsInput rule={r} label={label} set={set} className="h-9 w-20" />
                      </td>
                      <td className="px-3 py-2.5">
                        <LimitInput rule={r} label={label} set={set} className="h-9 w-28" />
                      </td>
                      <td className="px-3 py-2.5">
                        <Switch checked={r.enabled} onCheckedChange={(v) => set(r.reason, { enabled: v })} aria-label={`${label} on`} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>

          <div className="grid gap-4 md:grid-cols-2">
            <Week />
            <FindVisitor />
          </div>
        </>
      )}
    </div>
  );
}

function Week() {
  const [week, setWeek] = useState<{ points: number; visitors: number } | null>(null);
  useEffect(() => {
    void supabase.rpc("admin_points_week").then(({ data }) => setWeek(data?.[0] ?? null));
  }, []);
  return (
    <section className="grid content-start gap-1 rounded-card bg-card p-5 shadow-card">
      <span className="text-[0.6875rem] font-bold tracking-[0.1em] text-muted-foreground uppercase">Last 7 days</span>
      {week ? (
        <p>
          <b>{week.points.toLocaleString("en-PH")}</b> points earned by <b>{week.visitors}</b> {week.visitors === 1 ? "visitor" : "visitors"}
        </p>
      ) : (
        <p className="text-muted-foreground">…</p>
      )}
    </section>
  );
}

type Visitor = { id: string; name: string | null; email: string; balance: number };

function FindVisitor() {
  const [q, setQ] = useState("");
  const [matches, setMatches] = useState<Visitor[]>([]);
  const [picked, setPicked] = useState<Visitor | null>(null);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (q.trim().length < 2) return setMatches([]);
    const t = window.setTimeout(() => {
      void supabase.rpc("admin_find_visitors", { p_query: q }).then(({ data, error }) => {
        if (error) console.error("[points]", error);
        setMatches((data as Visitor[] | null) ?? []);
      });
    }, 250);
    return () => window.clearTimeout(t);
  }, [q]);

  const valid = useMemo(() => {
    const n = Number(amount);
    return Number.isInteger(n) && n !== 0 && Math.abs(n) <= 10000 ? n : null;
  }, [amount]);

  const adjust = async () => {
    if (!picked || valid === null) return toast.error("Enter a whole number, like 20 or -20.");
    const { data, error } = await supabase.rpc("admin_adjust_points", { p_user: picked.id, p_amount: valid, p_note: note });
    if (error) {
      console.error("[points]", error);
      return toast.error("Couldn't change their points.");
    }
    setPicked({ ...picked, balance: data ?? picked.balance + valid });
    setAmount("");
    setNote("");
    toast.success(`${valid > 0 ? "Added" : "Removed"} ${Math.abs(valid)} points for ${picked.name ?? picked.email}.`);
  };

  return (
    <section className="grid content-start gap-3 rounded-card bg-card p-5 shadow-card">
      <span className="text-[0.6875rem] font-bold tracking-[0.1em] text-muted-foreground uppercase">One visitor</span>
      {picked ? (
        <div className="grid gap-3">
          <div className="flex items-center justify-between gap-3">
            <span className="grid min-w-0">
              <b className="truncate">{picked.name ?? picked.email}</b>
              <span className="truncate text-xs text-muted-foreground">{picked.email}</span>
            </span>
            <b className="shrink-0 text-primary">{picked.balance.toLocaleString("en-PH")} pts</b>
          </div>
          <div className="flex gap-2">
            <Input type="number" placeholder="+20 or -20" value={amount} onChange={(e) => setAmount(e.target.value)} className="h-10 w-32" aria-label="Points to add or remove" />
            <Input placeholder="Why (they see this)" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} className="h-10" aria-label="Reason" />
            <Button className="rounded-full" disabled={valid === null} onClick={() => void adjust()}>Apply</Button>
          </div>
          <button type="button" className="justify-self-start text-sm font-semibold text-primary hover:underline" onClick={() => setPicked(null)}>
            Find someone else
          </button>
        </div>
      ) : (
        <div className="grid gap-2">
          <Input placeholder="Name or email" value={q} onChange={(e) => setQ(e.target.value)} className="h-10" aria-label="Find a visitor" />
          {q.trim().length >= 2 && matches.length === 0 && <p className="px-1 text-sm text-muted-foreground">No one found.</p>}
          {matches.map((v) => (
            <button key={v.id} type="button" onClick={() => setPicked(v)} className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm hover:bg-muted">
              <span className="min-w-0 truncate">
                {v.name ?? "No name"} <span className="text-muted-foreground">· {v.email}</span>
              </span>
              <b className="shrink-0">{v.balance} pts</b>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
