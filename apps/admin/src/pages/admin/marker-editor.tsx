import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { GROUND_FLOOR, MARKER_KINDS, markerIcon, markerKind, MAX_MARKER_HEIGHT, MAX_MARKERS, type MarkerKind, type Point2, type ScanExperience, type ScanMarker } from "@visita/shared-types";
import { Button } from "@visita/ui/button";
import { Input } from "@visita/ui/input";
import { Label } from "@visita/ui/label";
import { MarkerIcon } from "@visita/ui/marker-icon";
import { cn } from "@visita/ui/utils";
import { NativeSelect } from "@/components/NativeSelect";
import type { WalkEditor } from "./walk-editor";
import { projectPoint, screenToFloor, type CameraView } from "./walk-view";

// Scan editor step 5 · Markers (approved 2026-12-08, board MkEditor): pick a
// kind from the kit, click the floor under the spot, lift it with the height
// slider. Pins can be dragged along the floor; Delete removes the selected
// one; Esc stops placing. Markers belong to the floor chosen in step 3.

const round = (n: number) => Math.round(n * 1000) / 1000;
const KIT = MARKER_KINDS.filter((k) => k.kind !== "custom");

export function useMarkerEditor({ experience, update, editor, active }: { experience: ScanExperience; update: (e: ScanExperience) => void; editor: WalkEditor; active: boolean }) {
  const [placing, setPlacing] = useState<MarkerKind | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const latest = useRef(experience);
  latest.current = experience;
  const markers = experience.markers ?? [];
  const floor = editor.here;
  const onThisFloor = markers.filter((m) => (m.floorId ?? GROUND_FLOOR) === floor.id);
  const selected = markers.find((m) => m.id === selectedId) ?? null;

  const setMarkers = (next: ScanMarker[]) => update({ ...latest.current, markers: next });
  const patch = (id: string, p: Partial<ScanMarker>) => setMarkers((latest.current.markers ?? []).map((m) => (m.id === id ? { ...m, ...p } : m)));
  const remove = (id: string) => { setMarkers((latest.current.markers ?? []).filter((m) => m.id !== id)); if (selectedId === id) setSelectedId(null); };
  const heightOf = (m: ScanMarker) => round(m.position[1] - floor.floorY);

  const onFloorClick = (at: Point2) => {
    if (!active || !placing) return;
    if ((latest.current.markers ?? []).length >= MAX_MARKERS) return setNotice(`That's the most a scan can have (${MAX_MARKERS}).`);
    const info = markerKind(placing);
    const marker: ScanMarker = {
      id: crypto.randomUUID(),
      kind: placing,
      label: info.label || "Marker",
      position: [round(at[0]), round(floor.floorY + info.height), round(at[1])],
      ...(floor.id !== GROUND_FLOOR ? { floorId: floor.id } : {}),
    };
    setMarkers([...(latest.current.markers ?? []), marker]);
    setSelectedId(marker.id);
    setNotice(null);
  };

  useEffect(() => {
    if (!active) return;
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select")) return;
      if (e.key === "Escape" && placing) { setPlacing(null); e.preventDefault(); }
      if ((e.key === "Delete" || e.key === "Backspace") && selectedId) { remove(selectedId); e.preventDefault(); }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  useEffect(() => { if (!active) setPlacing(null); }, [active]);

  // Dragging a pin slides it along the floor; its height stays.
  const drag = useRef<{ id: string; view: CameraView; rect: DOMRect } | null>(null);
  const pinDown = (e: ReactPointerEvent<HTMLButtonElement>, m: ScanMarker, view: CameraView) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    setSelectedId(m.id);
    const host = (e.currentTarget.offsetParent as HTMLElement | null) ?? e.currentTarget.parentElement!;
    drag.current = { id: m.id, view, rect: host.getBoundingClientRect() };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const pinMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d) return;
    const at = screenToFloor(d.view, e.clientX - d.rect.left, e.clientY - d.rect.top);
    const m = (latest.current.markers ?? []).find((x) => x.id === d.id);
    if (at && m) patch(d.id, { position: [round(at[0]), m.position[1], round(at[1])] });
  };
  const pinUp = () => { drag.current = null; };

  const overlay = (view: CameraView): ReactNode => (
    <>
      <svg className="absolute inset-0 h-full w-full" aria-hidden="true">
        {onThisFloor.map((m) => {
          const top = projectPoint(view, m.position);
          const base = projectPoint(view, [m.position[0], floor.floorY, m.position[2]]);
          if (!top || !base) return null;
          return (
            <g key={m.id}>
              <line x1={base[0]} y1={base[1]} x2={top[0]} y2={top[1]} stroke={m.id === selectedId ? "#B5D4F4" : "rgba(230,241,251,.7)"} strokeWidth={2} strokeDasharray="5 4" />
              <ellipse cx={base[0]} cy={base[1]} rx={6} ry={3} fill="#E6F1FB" opacity={0.9} />
            </g>
          );
        })}
      </svg>
      {onThisFloor.map((m) => {
        const top = projectPoint(view, m.position);
        if (!top || top[0] < -40 || top[1] < -40 || top[0] > view.width + 40 || top[1] > view.height + 40) return null;
        const on = m.id === selectedId;
        return (
          <div key={m.id} className="absolute" style={{ left: top[0], top: top[1] }}>
            <button
              type="button"
              aria-label={`${m.label}${on ? " (selected)" : ""}`}
              onPointerDown={(e) => pinDown(e, m, view)}
              onPointerMove={pinMove}
              onPointerUp={pinUp}
              onPointerCancel={pinUp}
              className={cn(
                "pointer-events-auto absolute grid size-9 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none place-items-center rounded-full shadow-[0_6px_14px_-6px_rgba(0,0,0,.6)] active:cursor-grabbing",
                on ? "bg-primary text-primary-foreground ring-4 ring-mist/75" : "bg-white text-navy",
              )}
            >
              <MarkerIcon kind={markerIcon(m)} className="size-4.5" />
            </button>
            {on && <span className="absolute top-0 left-6 -translate-y-[calc(100%+0.5rem)] rounded-lg bg-primary px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-primary-foreground">{m.label} · {heightOf(m).toFixed(2)} m up</span>}
          </div>
        );
      })}
    </>
  );

  return { placing, setPlacing, selected, selectedId, setSelectedId, onThisFloor, markers, patch, remove, heightOf, onFloorClick, overlay, notice, floor };
}

export type MarkerEditor = ReturnType<typeof useMarkerEditor>;

/** The hint bar over the preview while a kind is armed. */
export function MarkerPlacingBar({ m }: { m: MarkerEditor }) {
  if (!m.placing) return null;
  return (
    <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex items-center gap-3 rounded-full bg-navy/85 px-4 py-2.5 text-xs text-cloud">
      <MarkerIcon kind={m.placing} className="size-4 shrink-0 text-gold" />
      <span><b>Placing: {markerKind(m.placing).name}.</b> Click the floor below the spot, then set the height. Esc stops placing.</span>
    </div>
  );
}

/** Step 5's panel: the kit, the selected marker, and this floor's list. */
export function MarkerPanel({ m, editor, previewReady }: { m: MarkerEditor; editor: WalkEditor; previewReady: boolean }) {
  const s = m.selected;
  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <h4 className="text-lg font-semibold">Markers</h4>
        <p className="text-sm leading-relaxed text-muted-foreground">Point out outlets, the restroom and other spots. Visitors see them as pins in the room and as “In this cafe” chips.</p>
      </div>
      {editor.floors.length > 1 && (
        <div className="grid gap-1.5">
          <Label htmlFor="mk-floor">Floor</Label>
          <NativeSelect id="mk-floor" value={String(editor.floorIndex)} onChange={(e) => { editor.chooseFloor(Number(e.target.value)); m.setSelectedId(null); }}>
            {editor.floors.map((f, i) => <option key={f.id} value={i}>{f.name}</option>)}
          </NativeSelect>
        </div>
      )}
      <div className="grid gap-2">
        <p className="text-xs font-bold tracking-[0.12em] text-muted-foreground uppercase">Add a marker</p>
        <div className="grid grid-cols-2 gap-1.5">
          {[...KIT, MARKER_KINDS.find((k) => k.kind === "custom")!].map((k) => (
            <button
              key={k.kind}
              type="button"
              disabled={!previewReady}
              aria-pressed={m.placing === k.kind}
              onClick={() => m.setPlacing(m.placing === k.kind ? null : k.kind)}
              className={cn(
                "flex min-h-10 items-center gap-2 rounded-xl border px-2.5 text-left text-[0.8125rem] font-semibold transition-colors disabled:opacity-50",
                k.kind === "custom" && "col-span-2",
                m.placing === k.kind ? "border-primary bg-accent shadow-[inset_0_0_0_1px_var(--primary)]" : "bg-card hover:bg-muted",
              )}
            >
              <MarkerIcon kind={k.kind} className="size-4.5 shrink-0" />
              {k.kind === "custom" ? "Custom: your own label and icon" : k.name}
            </button>
          ))}
        </div>
        {m.notice && <p role="status" className="text-sm text-destructive">{m.notice}</p>}
      </div>

      {s && (
        <section aria-label="Selected marker" className="grid gap-3 border-t pt-4">
          <p className="text-xs font-bold tracking-[0.12em] text-muted-foreground uppercase">Selected marker</p>
          <div className="grid grid-cols-2 gap-2">
            <div className="grid gap-1.5">
              <Label htmlFor="mk-kind">Kind</Label>
              <NativeSelect
                id="mk-kind"
                value={s.kind}
                onChange={(e) => {
                  const kind = e.target.value as MarkerKind;
                  const was = markerKind(s.kind).label;
                  const label = !s.label.trim() || s.label === was ? markerKind(kind).label || s.label : s.label;
                  m.patch(s.id, { kind, label, icon: kind === "custom" ? s.icon ?? (s.kind !== "custom" ? s.kind : undefined) : undefined });
                }}
              >
                {MARKER_KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.name}</option>)}
              </NativeSelect>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="mk-label">Label</Label>
              <Input id="mk-label" value={s.label} maxLength={40} onChange={(e) => m.patch(s.id, { label: e.target.value })} />
            </div>
            {s.kind === "custom" && (
              <div className="col-span-2 grid gap-1.5">
                <Label htmlFor="mk-icon">Icon</Label>
                <NativeSelect id="mk-icon" value={s.icon ?? ""} onChange={(e) => m.patch(s.id, { icon: (e.target.value || undefined) as ScanMarker["icon"] })}>
                  <option value="">Tag</option>
                  {KIT.map((k) => <option key={k.kind} value={k.kind}>{k.name}</option>)}
                </NativeSelect>
              </div>
            )}
            <div className="col-span-2 grid gap-1.5">
              <Label htmlFor="mk-note">Note (optional)</Label>
              <Input id="mk-note" value={s.note ?? ""} maxLength={120} placeholder="2 under the window bar" onChange={(e) => m.patch(s.id, { note: e.target.value || undefined })} />
            </div>
            <div className="col-span-2 grid gap-1.5">
              <Label htmlFor="mk-height">Height above the floor · {m.heightOf(s).toFixed(2)} m</Label>
              <input
                id="mk-height"
                type="range"
                min={0}
                max={MAX_MARKER_HEIGHT}
                step={0.05}
                value={m.heightOf(s)}
                onChange={(e) => m.patch(s.id, { position: [s.position[0], round(m.floor.floorY + Number(e.target.value)), s.position[2]] })}
                className="accent-primary"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => m.remove(s.id)}><Trash2 /> Remove marker</Button>
            <Button size="sm" variant="ghost" onClick={() => m.setSelectedId(null)}>Done</Button>
          </div>
          <p className="text-xs text-muted-foreground">Drag the pin in the preview to move it. Delete removes it.</p>
        </section>
      )}

      <section aria-label="Markers on this floor" className="grid gap-2 border-t pt-4">
        <p className="text-xs font-bold tracking-[0.12em] text-muted-foreground uppercase">{m.floor.name} · {m.onThisFloor.length} {m.onThisFloor.length === 1 ? "marker" : "markers"}</p>
        {m.onThisFloor.length === 0 ? (
          <p className="text-sm text-muted-foreground">No markers on this floor yet. They're optional.</p>
        ) : (
          <ul className="grid gap-0.5">
            {m.onThisFloor.map((x) => (
              <li key={x.id}>
                <button type="button" onClick={() => m.setSelectedId(x.id)} className={cn("flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm", x.id === m.selectedId ? "bg-accent font-semibold" : "hover:bg-muted")}>
                  <MarkerIcon kind={markerIcon(x)} className="size-4 shrink-0 text-primary" />
                  <span className="min-w-0 flex-1 truncate">{x.label}</span>
                  <span className="font-mono text-[0.6875rem] text-muted-foreground">{m.heightOf(x).toFixed(2)} m</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
