import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@visita/ui/button";
import { Switch } from "@visita/ui/switch";
import { supabase } from "@/lib/supabase";

// Platform settings: switches that change the visitor site without a deploy.
// One row in platform_settings; everyone reads it, only admins can change it.
// The Map section (approved 2026-12-05) puts Google Maps behind a switch.

type Flag = "google_maps" | "other_cafes" | "in_app_directions";

interface Settings {
  google_maps: boolean;
  other_cafes: boolean;
  in_app_directions: boolean;
  updated_at: string;
}

interface OtherCafesStatus {
  count: number;
  finishedAt: string | null;
  error: string | null;
}

const COLUMNS = "google_maps, other_cafes, in_app_directions, updated_at";

const SWITCHES: { flag: Flag; title: string; help: string; on: string; off: string }[] = [
  {
    flag: "google_maps",
    title: "Use Google Maps",
    help: "On: the visitor map runs on Google Maps, with the same Visita pins. Off: today's map.",
    on: "Google Maps turned on",
    off: "Google Maps turned off",
  },
  {
    flag: "other_cafes",
    title: "Show other cafes",
    help: "Grey pins for cafes on Google that aren't on Visita yet, with a short card when tapped. Needs Google Maps on.",
    on: "Other cafes turned on",
    off: "Other cafes turned off",
  },
  {
    flag: "in_app_directions",
    title: "Directions on the map",
    help: 'On: "Get directions" shows the route inside Visita (drawn on the Google map, or Google\'s embedded map when Google Maps is off), with a button to open Google Maps for turn-by-turn. Off: it opens Google Maps (or offers Apple Maps on Apple devices).',
    on: "Directions on the map turned on",
    off: "Directions on the map turned off",
  },
];

const when = (iso: string) => new Date(iso).toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" });

export function Settings() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [others, setOthers] = useState<OtherCafesStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<Flag | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const { data, error } = await supabase.from("platform_settings").select(COLUMNS).maybeSingle();
    if (error || !data) {
      if (error) console.error("[settings]", error);
      setError("Couldn't load the settings. Try again, or check that the database is up to date.");
      return;
    }
    setSettings(data);
    const [{ count }, { data: refresh }] = await Promise.all([
      supabase.from("other_cafes").select("place_id", { count: "exact", head: true }),
      supabase.from("other_cafes_refresh").select("finished_at, error").maybeSingle(),
    ]);
    setOthers({ count: count ?? 0, finishedAt: refresh?.finished_at ?? null, error: refresh?.error ?? null });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const setFlag = async (flag: Flag, on: boolean) => {
    setSaving(flag);
    // .select() so a change RLS refused (no rows updated) shows as an error
    // rather than looking saved.
    const { data, error } = await supabase
      .from("platform_settings")
      .update({ [flag]: on } as Partial<Record<Flag, boolean>>)
      .eq("id", true)
      .select(COLUMNS)
      .maybeSingle();
    setSaving(null);
    if (error || !data) {
      if (error) console.error("[settings]", error);
      return toast.error("Couldn't save the setting. Only admins can change it.");
    }
    setSettings(data);
    const s = SWITCHES.find((x) => x.flag === flag);
    toast.success(on ? s?.on : s?.off);
  };

  return (
    <div className="grid max-w-3xl gap-6">
      <header className="grid gap-1">
        <h1 className="font-display text-3xl font-bold">Settings</h1>
        <p className="text-muted-foreground">Switches for the visitor site. Changes apply on the next page load, no deploy needed.</p>
      </header>

      {error && (
        <div className="grid justify-items-start gap-3">
          <p role="alert">{error}</p>
          <Button variant="outline" onClick={() => void load()}>
            Try again
          </Button>
        </div>
      )}

      {!settings && !error && <p className="text-muted-foreground">Loading…</p>}

      {settings && (
        <section aria-labelledby="map-settings" className="grid gap-4 rounded-card bg-card p-5 shadow-card">
          <h2 id="map-settings" className="font-display text-xl font-semibold">
            Map
          </h2>
          <div className="grid divide-y">
            {SWITCHES.map((s) => {
              const needsGoogle = s.flag === "other_cafes" && !settings.google_maps;
              return (
                <div key={s.flag} className="flex items-start justify-between gap-4 py-4 first:pt-0 last:pb-0">
                  <div className="grid gap-1">
                    <label htmlFor={s.flag} className="font-medium">
                      {s.title}
                    </label>
                    <p id={`${s.flag}-help`} className="text-sm text-muted-foreground">
                      {s.help}
                    </p>
                  </div>
                  <Switch
                    id={s.flag}
                    checked={settings[s.flag]}
                    disabled={saving !== null || (needsGoogle && !settings[s.flag])}
                    onCheckedChange={(on) => void setFlag(s.flag, on)}
                    aria-describedby={`${s.flag}-help`}
                    className="mt-1"
                  />
                </div>
              );
            })}
          </div>
          {others && (
            <p className="rounded-2xl bg-accent px-4 py-3 text-sm">
              Other cafes in Cagayan de Oro: <b>{others.count}</b>
              {others.finishedAt ? ` · last collected ${when(others.finishedAt)}` : " · not collected yet"}. The list refreshes itself every 25 days while the
              map is in use.
              {others.error && <span className="mt-1 block text-destructive">The last collection failed: {others.error}</span>}
            </p>
          )}
          <p className="text-xs text-muted-foreground">Last changed {when(settings.updated_at)}</p>
        </section>
      )}
    </div>
  );
}
