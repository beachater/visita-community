import { useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { Check, X } from "lucide-react";
import { Button } from "@visita/ui/button";
import { Input } from "@visita/ui/input";
import { supabase } from "@/lib/supabase";

// Cafe workspace > Rewards (approved 2026-12-06, board PtsOwner): the cashier
// types the visitor's code to check it, which marks it used. Codes only work
// at their own cafe and only once (use_voucher_code).

type Stat = { id: string; title: string; cost: number; stock: number; used: number; available: number; active: boolean };

const MESSAGES: Record<string, string> = {
  used: "Already used. Each code works once.",
  expired: "This code ran out. The visitor got their points back and can redeem again.",
  not_found: "That code isn't for this cafe. Codes look like K7Q-42M.",
};

export function Rewards() {
  const { venueId } = useParams();
  // Opened from the Overview's "Check code" button: ready to type.
  const [params] = useSearchParams();
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [stats, setStats] = useState<Stat[] | null>(null);

  const load = useCallback(async () => {
    if (!venueId) return;
    const { data, error } = await supabase.rpc("venue_voucher_stats", { p_venue: venueId });
    if (error) console.error("[rewards]", error);
    setStats(data ?? []);
  }, [venueId]);

  useEffect(() => {
    void load();
  }, [load]);

  const check = async () => {
    if (!venueId || !code.trim()) return;
    setChecking(true);
    const { data, error } = await supabase.rpc("use_voucher_code", { p_venue: venueId, p_code: code });
    setChecking(false);
    const row = data?.[0];
    if (error || !row) {
      console.error("[rewards]", error);
      return setResult({ ok: false, text: "Couldn't check that code. Try again." });
    }
    if (row.status === "ok") {
      const what = `${row.title}${row.visitor ? ` for ${row.visitor}` : ""}`;
      setResult({ ok: true, text: `Valid. ${what}${what.endsWith(".") ? "" : "."} Marked as used.` });
      setCode("");
      void load();
    } else setResult({ ok: false, text: MESSAGES[row.status] ?? MESSAGES.not_found! });
  };

  return (
    <div className="grid max-w-3xl gap-5">
      <header className="grid gap-1">
        <h1 className="font-display text-3xl font-bold">Rewards</h1>
        <p className="text-muted-foreground">Visitors show a code on their phone. Check it here before you give the reward.</p>
      </header>

      <section className="grid gap-3 rounded-card bg-card p-5 shadow-card">
        <label htmlFor="code" className="font-medium">Check a code</label>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void check();
          }}
        >
          <Input id="code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="K7Q-42M" autoComplete="off" autoFocus={params.has("check")} className="h-11 font-semibold tracking-[0.1em] uppercase" />
          <Button type="submit" disabled={checking} className="h-11 rounded-full px-5">{checking ? "Checking…" : "Check"}</Button>
        </form>
        {result && (
          <p role="status" className={result.ok ? "flex items-center gap-2 rounded-2xl bg-success/12 px-3.5 py-3 text-sm" : "flex items-center gap-2 rounded-2xl bg-destructive/10 px-3.5 py-3 text-sm"}>
            {result.ok ? <Check className="size-4 shrink-0 text-success" /> : <X className="size-4 shrink-0 text-destructive" />}
            {result.text}
          </p>
        )}
      </section>

      <section className="overflow-x-auto rounded-card bg-card p-2 shadow-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[0.6875rem] font-bold tracking-[0.08em] text-muted-foreground uppercase">
              <th className="px-3 py-2.5">Reward</th>
              <th className="px-3 py-2.5">Points</th>
              <th className="px-3 py-2.5">Used</th>
              <th className="px-3 py-2.5">Left</th>
            </tr>
          </thead>
          <tbody>
            {stats === null && (
              <tr className="border-t"><td colSpan={4} className="px-3 py-4 text-muted-foreground">Loading…</td></tr>
            )}
            {stats?.length === 0 && (
              <tr className="border-t"><td colSpan={4} className="px-3 py-4 text-muted-foreground">No rewards yet. Visita sets these up with partner cafes during the beta.</td></tr>
            )}
            {stats?.map((s) => (
              <tr key={s.id} className="border-t">
                <td className="px-3 py-2.5">
                  <b>{s.title}</b>
                  {!s.active && <span className="ml-2 text-xs text-muted-foreground">Paused</span>}
                </td>
                <td className="px-3 py-2.5">{s.cost}</td>
                <td className="px-3 py-2.5">{s.used}</td>
                <td className="px-3 py-2.5">{s.available} of {s.stock}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
