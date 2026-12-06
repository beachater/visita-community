import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Camera, ChevronRight, Plus, Trash2 } from "lucide-react";
import type { Json } from "@visita/shared-types";
import { Button } from "@visita/ui/button";
import { Input } from "@visita/ui/input";
import { Label } from "@visita/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@visita/ui/sheet";
import { cn } from "@visita/ui/utils";
import { NativeSelect } from "@/components/NativeSelect";
import { SaveBar, useReportDirty } from "@/components/SaveBar";
import { supabase } from "@/lib/supabase";
import { scanMenuPhoto } from "@/lib/api";
import { mergeScan } from "@/lib/menu-scan";
import { menuFromRows, rowsFromMenu, type MenuRow } from "./menu-form";
import { groupRows, isBlank, moveRow, movesFor, rowSummary, type Move } from "./menu-list";
import { useVenue } from "./VenueLayout";

// PRD 4.4: owners edit menu items, prices and sections directly. On phones
// (2026-12-06) the menu is a list of compact rows grouped by section; tapping
// a row opens it in a sheet with a Move menu, and a removed item can be
// brought back with Undo.
const EMPTY: MenuRow = { name: "", price: "", section: "", note: "" };

const MOVE_LABEL: Record<Move, string> = { up: "Up one", down: "Down one", top: "To the top of its section", bottom: "To the bottom of its section" };

export function MenuEditor({ onDirty }: { onDirty?: (dirty: boolean) => void }) {
  const { venue, reload } = useVenue();
  const [rows, setRows] = useState<MenuRow[]>(() => rowsFromMenu(venue.menu));
  const [error, setError] = useState<{ row: number; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [editing, setEditing] = useState<number | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<string | null>(null);
  const [beforeScan, setBeforeScan] = useState<{ rows: MenuRow[]; dirty: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useReportDirty(dirty, onDirty);
  const busy = scanning || saving;

  useEffect(() => {
    if (!photo) { setPhotoUrl(null); return; }
    const url = URL.createObjectURL(photo);
    setPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const changed = (next: (rs: MenuRow[]) => MenuRow[]) => {
    setRows(next);
    setDirty(true);
    setBeforeScan(null);
  };

  const update = (i: number, patch: Partial<MenuRow>) => {
    changed((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    if (error?.row === i) setError(null);
  };

  const move = (i: number, where: Move) => {
    const result = moveRow(rows, i, where);
    changed(() => result.rows);
    setEditing(result.index);
    setError(null);
  };

  const remove = (i: number) => {
    const removed = rows[i]!;
    setEditing(null);
    setError(null);
    changed((rs) => rs.filter((_, j) => j !== i));
    if (isBlank(removed)) return;
    toast(`${removed.name.trim() || "Item"} removed`, {
      description: "Select Save menu to make it final.",
      action: { label: "Undo", onClick: () => changed((rs) => [...rs.slice(0, i), removed, ...rs.slice(i)]) },
    });
  };

  const add = () => {
    changed((rs) => [...rs, { ...EMPTY }]);
    setEditing(rows.length);
  };

  // A new item left empty goes away when the sheet closes.
  const close = () => {
    if (editing !== null && rows[editing] && isBlank(rows[editing]!)) setRows((rs) => rs.filter((_, j) => j !== editing));
    setEditing(null);
  };

  const readPhoto = async () => {
    if (!photo || scanning || saving) return;
    setScanError(null);
    setScanResult(null);
    setScanning(true);
    try {
      const scanned = await scanMenuPhoto(venue.id, photo);
      const merged = mergeScan(rows, scanned);
      if (merged.added || merged.updated) {
        setBeforeScan({ rows: rows.map((row) => ({ ...row })), dirty });
        setRows(merged.rows);
        setDirty(true);
      }
      setScanResult(
        merged.added || merged.updated
          ? `${merged.added} added, ${merged.updated} updated. Review the menu below, then select Save menu.`
          : "No new or changed items found. Your menu is unchanged.",
      );
      setPhoto(null);
    } catch (cause) {
      setScanError(cause instanceof Error ? cause.message : "Couldn't read the menu photo. Try again.");
    } finally {
      setScanning(false);
    }
  };

  const save = async () => {
    const result = menuFromRows(rows);
    if (!result.ok) {
      setError({ row: result.row, message: result.error });
      setEditing(result.row);
      return;
    }
    setError(null);
    setSaving(true);
    const { error: rpcError } = await supabase.rpc("owner_update_listing", { p_venue_id: venue.id, p_patch: { menu: result.menu } as unknown as Json });
    setSaving(false);
    if (rpcError) {
      toast.error("Couldn't save the menu. Try again.");
      return;
    }
    setDirty(false);
    setBeforeScan(null);
    setScanResult(null);
    toast.success(`Menu saved (${result.menu.length} ${result.menu.length === 1 ? "item" : "items"})`);
    await reload();
  };

  const current = editing === null ? null : rows[editing];
  const moves = editing === null || !current ? [] : movesFor(rows, editing);
  const groups = groupRows(rows);
  const sections = [...new Set(rows.map((r) => r.section.trim()).filter(Boolean))];

  return (
    <section aria-labelledby="menu-h" className="grid gap-3">
      <div>
        <h2 id="menu-h" className="text-lg font-semibold">
          Menu
        </h2>
        <p className="text-sm text-muted-foreground">Prices are in pesos. Leave a price blank if it varies. Sections group items, like "Coffee" or "Pastries". Tap an item to change it.</p>
      </div>
      <div className="grid gap-3 rounded-card border bg-card p-4 sm:p-5">
        <div>
          <h3 className="font-semibold">Add items from a photo</h3>
          <p className="text-sm text-muted-foreground">Take or choose a clear photo of one menu page. Check names and prices before you save. The photo is used to read the menu and is not saved to the listing.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" className="min-h-11" disabled={scanning || saving} onClick={() => fileRef.current?.click()}>
            <Camera /> {photo ? "Choose another photo" : "Choose menu photo"}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic"
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              setPhoto(event.target.files?.[0] ?? null);
              setScanError(null);
              setScanResult(null);
              event.target.value = "";
            }}
          />
          {photo && <Button className="min-h-11" disabled={scanning || saving} onClick={() => void readPhoto()}>{scanning ? "Reading menu…" : "Read menu"}</Button>}
          {photo && !scanning && <Button variant="ghost" className="min-h-11" onClick={() => setPhoto(null)}>Remove photo</Button>}
        </div>
        {photoUrl && <img src={photoUrl} alt="Selected menu photo preview" className="max-h-52 max-w-full rounded-lg border object-contain" />}
        {scanning && <p role="status" className="text-sm text-muted-foreground">Reading the photo. This may take a moment.</p>}
        {scanError && <p role="alert" className="text-sm text-destructive">{scanError}</p>}
        {scanResult && <p role="status" className="text-sm font-medium">{scanResult}</p>}
        {beforeScan && (
          <Button variant="ghost" className="min-h-11 w-fit" onClick={() => { setRows(beforeScan.rows); setDirty(beforeScan.dirty); setBeforeScan(null); setScanResult(null); }}>
            Undo photo changes
          </Button>
        )}
      </div>

      {rows.length === 0 && <p className="rounded-card border border-dashed bg-card p-6 text-center text-muted-foreground">No menu items yet. Add them one by one or from a photo.</p>}
      {groups.map((g) => (
        <div key={g.section || "-"} className="grid gap-1.5">
          <h3 className="px-1 text-xs font-bold tracking-[0.08em] text-muted-foreground uppercase">
            {g.section || "No section"} · {g.items.length}
          </h3>
          <ul className="divide-y overflow-hidden rounded-card border bg-card shadow-card">
            {g.items.map(({ row, index }) => {
              const { name, price } = rowSummary(row);
              return (
                <li key={index}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setEditing(index)}
                    className={cn(
                      "flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-muted disabled:opacity-60",
                      error?.row === index && "bg-destructive/10",
                    )}
                  >
                    <span className="grid min-w-0 flex-1">
                      <span className="truncate">
                        <span className={cn("font-medium", !row.name.trim() && "text-muted-foreground")}>{name}</span>
                        {price && <span className="text-muted-foreground"> · {price}</span>}
                      </span>
                      {row.note.trim() && <span className="truncate text-sm text-muted-foreground">{row.note.trim()}</span>}
                      {error?.row === index && <span role="alert" className="text-sm text-destructive">{error.message}</span>}
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      <Button variant="outline" className="w-fit" disabled={busy} onClick={add}>
        <Plus /> Add item
      </Button>

      <SaveBar dirty={dirty} saving={saving} disabled={scanning} onSave={() => void save()} label="Save menu" />

      <Sheet open={current != null} onOpenChange={(open) => !open && close()}>
        <SheetContent side="bottom" className="max-h-[85dvh] gap-0 overflow-y-auto rounded-t-[var(--radius-card)] border-0 p-0" style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)" }}>
          {current && editing !== null && (
            <div className="mx-auto grid w-full max-w-lg gap-4 p-5 pt-6">
              <div className="grid gap-1 pr-10">
                <SheetTitle className="text-lg">{current.name.trim() ? "Edit item" : "New item"}</SheetTitle>
                <SheetDescription>Changes show in the list right away. Save the menu when you're done.</SheetDescription>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="mi-name">Name</Label>
                <Input id="mi-name" placeholder="Latte" value={current.name} onChange={(e) => update(editing, { name: e.target.value })} className="h-11" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="mi-price">Price (₱)</Label>
                  <Input id="mi-price" inputMode="decimal" placeholder="140" value={current.price} onChange={(e) => update(editing, { price: e.target.value })} className="h-11" />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="mi-section">Section</Label>
                  <Input id="mi-section" placeholder="Coffee" value={current.section} onChange={(e) => update(editing, { section: e.target.value })} list="menu-sections" className="h-11" />
                  <datalist id="menu-sections">
                    {sections.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="mi-note">Note (optional)</Label>
                <Input id="mi-note" placeholder="Iced +₱20" value={current.note} onChange={(e) => update(editing, { note: e.target.value })} className="h-11" />
              </div>
              {error?.row === editing && (
                <p role="alert" className="text-sm text-destructive">
                  {error.message}
                </p>
              )}
              {moves.length > 0 && (
                <div className="grid gap-1.5">
                  <Label htmlFor="mi-move">Move</Label>
                  <NativeSelect id="mi-move" value="" onChange={(e) => e.target.value && move(editing, e.target.value as Move)}>
                    <option value="">Choose where…</option>
                    {moves.map((m) => (
                      <option key={m} value={m}>{MOVE_LABEL[m]}</option>
                    ))}
                  </NativeSelect>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => remove(editing)}>
                  <Trash2 aria-hidden="true" /> Remove item
                </Button>
                <Button onClick={close}>Done</Button>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </section>
  );
}
