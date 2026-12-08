import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@visita/ui/button";
import { Input } from "@visita/ui/input";
import { refreshOtherCafes, type OtherCafesRefresh } from "@/lib/api";
import { supabase } from "@/lib/supabase";

// Admin › Settings › Map › Other cafes on the regular map (approved
// 2026-12-08). With Google Maps off and "Show other cafes" on, visitors see
// cafes from OpenStreetMap, fetched through Geoapify. "Refresh now" asks the
// admin Worker to fetch them again (cafes already on Visita are left out);
// Hide takes a wrong, closed or duplicate cafe off the map, and stays hidden
// through later refreshes. Visitors see changes within 5 minutes (edge cache).

interface Row {
  osm_ref: string;
  name: string;
  address: string | null;
  hidden: boolean;
  fetched_at: string;
}

const when = (iso: string) => new Date(iso).toLocaleString("en-PH", { timeZone: "Asia/Manila", dateStyle: "medium", timeStyle: "short" });

function summary(r: OtherCafesRefresh): string {
  const parts = [`${r.added} new`, `${r.removed} removed`];
  if (r.matched) parts.push(`${r.matched} already on Visita left out`);
  return `${r.sample ? "Sample cafes loaded" : "Other cafes refreshed"}: ${r.stored} cafes (${parts.join(", ")}).`;
}

export function OtherCafesSettings() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"refresh" | "sample" | string | null>(null);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setError(null);
    const { data, error } = await supabase.from("osm_cafes").select("osm_ref, name, address, hidden, fetched_at").order("name");
    if (error) {
      console.error("[other-cafes]", error);
      setError("Couldn't load the list. Check that the database is up to date.");
      return;
    }
    setRows(data);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = async (sample: boolean) => {
    setBusy(sample ? "sample" : "refresh");
    try {
      toast.success(summary(await refreshOtherCafes(sample)));
      await load();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't refresh. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const setHidden = async (row: Row, hidden: boolean) => {
    setBusy(row.osm_ref);
    const { data, error } = await supabase.from("osm_cafes").update({ hidden }).eq("osm_ref", row.osm_ref).select("osm_ref").maybeSingle();
    setBusy(null);
    if (error || !data) {
      if (error) console.error("[other-cafes]", error);
      return toast.error("Couldn't save that. Only admins can hide cafes.");
    }
    setRows((rs) => rs?.map((r) => (r.osm_ref === row.osm_ref ? { ...r, hidden } : r)) ?? rs);
    toast.success(hidden ? `${row.name} is hidden from the map` : `${row.name} is back on the map`);
  };

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (rows ?? []).filter((r) => !q || r.name.toLowerCase().includes(q) || r.address?.toLowerCase().includes(q));
  }, [rows, query]);
  const hiddenCount = rows?.filter((r) => r.hidden).length ?? 0;
  const last = rows?.reduce<string | null>((m, r) => (!m || r.fetched_at > m ? r.fetched_at : m), null) ?? null;

  return (
    <div className="grid gap-3 pt-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h3 className="font-medium">Other cafes on the regular map</h3>
          <p id="osm-cafes-help" className="text-sm text-muted-foreground">
            From OpenStreetMap, through Geoapify. Cafes already on Visita are left out. Hide any that are wrong, closed or a duplicate; they stay hidden after a refresh.
          </p>
          {rows && (
            <p className="text-xs text-muted-foreground">
              {rows.length ? `${rows.length - hiddenCount} on the map · ${hiddenCount} hidden · last refreshed ${last ? when(last) : "never"}` : "Not fetched yet. Refresh to load them."}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {import.meta.env.DEV && (
            <Button variant="outline" className="rounded-full" disabled={busy !== null} onClick={() => void refresh(true)}>
              {busy === "sample" ? "Loading…" : "Load sample cafes (local)"}
            </Button>
          )}
          <Button className="rounded-full" disabled={busy !== null} onClick={() => void refresh(false)} aria-describedby="osm-cafes-help">
            {busy === "refresh" ? "Refreshing…" : "Refresh now"}
          </Button>
        </div>
      </div>

      {error && <p role="alert" className="text-sm">{error}</p>}

      {rows && rows.length > 0 && (
        <>
          <Input type="search" placeholder="Find a cafe" aria-label="Find a cafe" value={query} onChange={(e) => setQuery(e.target.value)} className="max-w-xs" />
          <ul className="grid max-h-96 divide-y overflow-y-auto rounded-2xl border" aria-label="Other cafes">
            {shown.map((r) => (
              <li key={r.osm_ref} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="grid min-w-0 gap-0.5">
                  <span className="flex items-center gap-2 font-medium">
                    <span className={r.hidden ? "text-muted-foreground line-through" : undefined}>{r.name}</span>
                    {r.hidden && <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground">Hidden</span>}
                  </span>
                  {r.address && <span className="truncate text-xs text-muted-foreground">{r.address}</span>}
                </div>
                <Button variant="outline" size="sm" className="shrink-0 rounded-full" disabled={busy !== null} onClick={() => void setHidden(r, !r.hidden)}>
                  {r.hidden ? "Unhide" : "Hide"}
                </Button>
              </li>
            ))}
            {!shown.length && <li className="px-4 py-3 text-sm text-muted-foreground">No cafe matches “{query}”.</li>}
          </ul>
        </>
      )}
    </div>
  );
}
