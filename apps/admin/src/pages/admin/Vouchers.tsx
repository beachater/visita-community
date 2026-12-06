import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@visita/ui/button";
import { Input } from "@visita/ui/input";
import { Switch } from "@visita/ui/switch";
import { NativeSelect } from "@/components/NativeSelect";
import { supabase } from "@/lib/supabase";

// Admin > Vouchers, beta test (approved 2026-12-06): admins add rewards for a
// partner cafe that agreed (reward, points, how many). Visitors redeem them
// with points and show a 15-minute code at the counter; the cafe checks it in
// its workspace. Cafes making their own waits for the owner interviews.

type Voucher = { id: string; venue_name: string; title: string; cost: number; stock: number; used: number; available: number; active: boolean };
type Venue = { id: string; name: string };

const empty = { title: "", venueId: "", cost: "200", stock: "20" };

export function Vouchers() {
  const [on, setOn] = useState<boolean | null>(null);
  const [pointsOn, setPointsOn] = useState(false);
  const [list, setList] = useState<Voucher[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [draft, setDraft] = useState(empty);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const [s, v, cafes] = await Promise.all([
      supabase.from("platform_settings").select("points_enabled, vouchers_enabled").maybeSingle(),
      supabase.rpc("admin_vouchers"),
      supabase.from("venues").select("id, name").eq("is_published", true).order("name"),
    ]);
    if (s.error || v.error || !s.data) {
      console.error("[vouchers]", s.error ?? v.error);
      return setError("Couldn't load vouchers. Try again, or check that the database is up to date.");
    }
    setOn(s.data.vouchers_enabled);
    setPointsOn(s.data.points_enabled);
    setList(v.data ?? []);
    setVenues(cafes.data ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const switchOn = async (value: boolean) => {
    const { data, error } = await supabase.from("platform_settings").update({ vouchers_enabled: value }).eq("id", true).select("vouchers_enabled").maybeSingle();
    if (error || !data) return toast.error("Couldn't change that. Only admins can.");
    setOn(data.vouchers_enabled);
    toast.success(value ? "Rewards are on." : "Rewards are off. Running codes still work at the counter.");
  };

  const setActive = async (v: Voucher, active: boolean) => {
    const { error } = await supabase.from("vouchers").update({ active }).eq("id", v.id);
    if (error) return toast.error("Couldn't change that voucher.");
    setList((l) => l.map((x) => (x.id === v.id ? { ...x, active } : x)));
  };

  const add = async () => {
    const cost = Number(draft.cost);
    const stock = Number(draft.stock);
    if (draft.title.trim().length < 2 || !draft.venueId || !Number.isInteger(cost) || cost < 1 || !Number.isInteger(stock) || stock < 1)
      return toast.error("Fill in the reward, cafe, points and how many.");
    const { error } = await supabase.from("vouchers").insert({ title: draft.title.trim(), venue_id: draft.venueId, cost, stock });
    if (error) {
      console.error("[vouchers]", error);
      return toast.error("Couldn't add that voucher.");
    }
    setDraft(empty);
    toast.success("Voucher added.");
    void load();
  };

  return (
    <div className="grid max-w-5xl gap-5">
      <header className="grid gap-1">
        <h1 className="font-display text-3xl font-bold">
          Vouchers <span className="ml-1 rounded-full bg-[#FFF4E2] px-2.5 py-1 align-middle text-xs font-semibold text-[#8A4D06]">Beta test</span>
        </h1>
        <p className="text-muted-foreground">Rewards from partner cafes that agreed to the test. Visitors redeem them with points and show a 15-minute code at the counter.</p>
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
              <label htmlFor="vouchers-on" className="font-medium">Rewards on</label>
              <p className="text-sm text-muted-foreground">
                Visitors see the Rewards page and can redeem. {pointsOn ? "" : "Needs Points on as well."}
              </p>
            </div>
            <Switch id="vouchers-on" checked={on} onCheckedChange={(v) => void switchOn(v)} className="mt-1" />
          </section>

          {/* Phones: one card per voucher. */}
          <ul className="grid gap-2 md:hidden">
            {list.length === 0 && <li className="rounded-card bg-card p-4 text-muted-foreground shadow-card">No vouchers yet. Add one below.</li>}
            {list.map((v) => (
              <li key={v.id} className="flex items-start justify-between gap-3 rounded-card bg-card p-4 shadow-card">
                <div className="grid min-w-0 gap-0.5">
                  <b>{v.title}</b>
                  <span className="text-sm text-muted-foreground">{v.venue_name}</span>
                  <span className="text-sm">
                    {v.cost} points · {v.used} used · {v.available} of {v.stock} left
                  </span>
                </div>
                <label className="flex min-h-11 shrink-0 items-center gap-2 text-sm">
                  On
                  <Switch checked={v.active} onCheckedChange={(a) => void setActive(v, a)} aria-label={`${v.title} on`} />
                </label>
              </li>
            ))}
          </ul>

          <section className="hidden overflow-x-auto rounded-card bg-card p-2 shadow-card md:block">
            <table className="w-full min-w-[40rem] text-sm">
              <thead>
                <tr className="text-left text-[0.6875rem] font-bold tracking-[0.08em] text-muted-foreground uppercase">
                  <th className="px-3 py-2.5">Reward</th>
                  <th className="px-3 py-2.5">Points</th>
                  <th className="px-3 py-2.5">Used</th>
                  <th className="px-3 py-2.5">Left</th>
                  <th className="px-3 py-2.5">On</th>
                </tr>
              </thead>
              <tbody>
                {list.length === 0 && (
                  <tr className="border-t">
                    <td colSpan={5} className="px-3 py-4 text-muted-foreground">No vouchers yet. Add one below.</td>
                  </tr>
                )}
                {list.map((v) => (
                  <tr key={v.id} className="border-t">
                    <td className="px-3 py-2.5"><b>{v.title}</b><div className="text-xs text-muted-foreground">{v.venue_name}</div></td>
                    <td className="px-3 py-2.5">{v.cost}</td>
                    <td className="px-3 py-2.5">{v.used}</td>
                    <td className="px-3 py-2.5">{v.available} of {v.stock}</td>
                    <td className="px-3 py-2.5">
                      <Switch checked={v.active} onCheckedChange={(a) => void setActive(v, a)} aria-label={`${v.title} on`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="grid gap-3 rounded-card bg-card p-5 shadow-card">
            <h2 className="font-display text-lg font-semibold">Add a voucher</h2>
            <div className="grid gap-3 sm:grid-cols-[2fr_2fr_1fr_1fr_auto] sm:items-end">
              <label className="grid gap-1 text-sm">Reward<Input value={draft.title} maxLength={80} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Free brewed coffee" /></label>
              <label className="grid gap-1 text-sm">
                Cafe
                <NativeSelect value={draft.venueId} onChange={(e) => setDraft({ ...draft, venueId: e.target.value })}>
                  <option value="">Pick a partner cafe</option>
                  {venues.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                </NativeSelect>
              </label>
              <label className="grid gap-1 text-sm">Points<Input type="number" min={1} value={draft.cost} onChange={(e) => setDraft({ ...draft, cost: e.target.value })} /></label>
              <label className="grid gap-1 text-sm">How many<Input type="number" min={1} value={draft.stock} onChange={(e) => setDraft({ ...draft, stock: e.target.value })} /></label>
              <Button className="rounded-full" onClick={() => void add()}>Add</Button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
