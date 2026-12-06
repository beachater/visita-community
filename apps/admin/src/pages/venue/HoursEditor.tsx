import { useState } from "react";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import { Button } from "@visita/ui/button";
import { Input } from "@visita/ui/input";
import { Switch } from "@visita/ui/switch";
import { NativeSelect } from "@/components/NativeSelect";
import { SaveBar, useReportDirty } from "@/components/SaveBar";
import { copyToAll, DAYS, hoursFromRows, isOvernight, rowsFromHours, sameEveryDay, type DayRow } from "./hours-form";
import { useVenue } from "./VenueLayout";
import { supabase } from "@/lib/supabase";

// PRD 4.4: opening hours per day, including closing after midnight and closed
// days. "Not sure" leaves a day unknown, so the public site shows no
// open/closed pill rather than a guess. Phone-first (2026-12-06): one switch
// for cafes with the same hours every day, and a compact row per day.

function DayEditor({ row, label, onChange }: { row: DayRow; label: string; onChange: (patch: Partial<DayRow>) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <NativeSelect aria-label={`${label}: open or closed`} value={row.state} onChange={(e) => onChange({ state: e.target.value as DayRow["state"] })} wrapperClassName="w-[8.5rem]">
        <option value="open">Open</option>
        <option value="closed">Closed</option>
        <option value="unknown">Not sure</option>
      </NativeSelect>
      {row.state === "open" ? (
        <span className="flex flex-wrap items-center gap-2 text-sm">
          <Input type="time" aria-label={`${label} opens`} value={row.opens} onChange={(e) => onChange({ opens: e.target.value })} className="h-11 w-[7.75rem]" />
          <span>to</span>
          <Input type="time" aria-label={`${label} closes`} value={row.closes} onChange={(e) => onChange({ closes: e.target.value })} className="h-11 w-[7.75rem]" />
          {row.overnight && <span className="text-xs text-muted-foreground">closes the next day</span>}
        </span>
      ) : (
        <span className="text-sm text-muted-foreground">{row.state === "closed" ? "Closed all day" : "Visitors won't see hours for this day"}</span>
      )}
    </div>
  );
}

export function HoursEditor({ onDirty }: { onDirty?: (dirty: boolean) => void }) {
  const { venue, reload } = useVenue();
  const [rows, setRows] = useState<DayRow[]>(() => rowsFromHours(venue.hours));
  const [same, setSame] = useState(() => venue.hours !== null && sameEveryDay(rows));
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  useReportDirty(dirty, onDirty);

  const patched = (r: DayRow, patch: Partial<DayRow>): DayRow => {
    const next = { ...r, ...patch };
    return { ...next, overnight: next.state === "open" && isOvernight(next.opens, next.closes) };
  };

  const update = (i: number, patch: Partial<DayRow>) => {
    setRows((rs) => rs.map((r, j) => (j === i ? patched(r, patch) : r)));
    setDirty(true);
  };

  const updateAll = (patch: Partial<DayRow>) => {
    setRows((rs) => copyToAll(rs, patched(rs[0]!, patch)));
    setDirty(true);
  };

  const copy = (i: number) => {
    setRows((rs) => copyToAll(rs, rs[i]!));
    setDirty(true);
    toast.success(`${DAYS[i]!.label}'s hours copied to every day`);
  };

  const toggleSame = (on: boolean) => {
    setSame(on);
    // Turning it on starts every day from Monday's hours.
    if (on && !sameEveryDay(rows)) {
      setRows((rs) => copyToAll(rs, rs[0]!));
      setDirty(true);
    }
  };

  const save = async () => {
    setSaving(true);
    const { error } = await supabase.rpc("owner_update_listing", { p_venue_id: venue.id, p_patch: { hours: hoursFromRows(rows) } });
    setSaving(false);
    if (error) {
      toast.error("Couldn't save the hours. Try again.");
      return;
    }
    setDirty(false);
    toast.success("Opening hours saved");
    await reload();
  };

  return (
    <section aria-labelledby="hours-h" className="grid gap-3">
      <div>
        <h2 id="hours-h" className="text-lg font-semibold">
          Opening hours
        </h2>
        <p className="text-sm text-muted-foreground">If you close after midnight, set the closing time for the next morning, like 6:00 PM to 2:00 AM.</p>
      </div>
      <div className="divide-y overflow-hidden rounded-card border bg-card shadow-card">
        <label htmlFor="same-hours" className="flex min-h-14 cursor-pointer items-center justify-between gap-3 px-4 py-2">
          <span className="font-medium">Same hours every day</span>
          <Switch id="same-hours" checked={same} onCheckedChange={toggleSame} className="scale-125" />
        </label>
        {same ? (
          <div className="grid gap-2 px-4 py-3">
            <span className="font-medium">Every day</span>
            <DayEditor row={rows[0]!} label="Every day" onChange={updateAll} />
          </div>
        ) : (
          rows.map((r, i) => {
            const label = DAYS[i]!.label;
            return (
              <div key={r.day} className="grid gap-1.5 px-4 py-2.5 md:grid-cols-[7rem_1fr_auto] md:items-center md:gap-3">
                <div className="flex items-center justify-between gap-2 md:contents">
                  <span className="font-medium">{label}</span>
                  <Button variant="ghost" className="-mr-3 text-primary md:order-last md:mr-0" onClick={() => copy(i)} aria-label={`Copy ${label}'s hours to all days`}>
                    <Copy aria-hidden="true" /> Copy to all
                  </Button>
                </div>
                <DayEditor row={r} label={label} onChange={(patch) => update(i, patch)} />
              </div>
            );
          })
        )}
      </div>
      <SaveBar dirty={dirty} saving={saving} onSave={() => void save()} label="Save hours" />
    </section>
  );
}
