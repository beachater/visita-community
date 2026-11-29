import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Footprints, Hexagon, MousePointer2, Pentagon, Slash, Square, Trash2, Undo2 } from "lucide-react";
import type { Point2, ScanExperience, ScanObstacle, ScanPose } from "@visita/shared-types";
import { insideWalkable, MAX_BODY_RADIUS, MAX_OBSTACLES, obstaclePoints, walkClearance, walkWorld } from "@visita/shared-types";
import { Button } from "@visita/ui/button";
import { Input } from "@visita/ui/input";
import { Label } from "@visita/ui/label";
import { cn } from "@visita/ui/utils";
import type { FloorPhase, PreviewMode, ScanPreviewHandle } from "./ScanPreview";
import { floorPath, metresPerPixel, projectFloor, type CameraView } from "./walk-view";

export type WalkTool = "select" | "boundary" | "box" | "shape" | "line" | "test";
type Selection = { target: "boundary" } | { target: "obstacle"; id: string } | null;
type Drag =
  | { kind: "vertex"; target: "boundary" | string; index: number }
  | { kind: "move"; id: string; from: Point2; original: ScanObstacle; moved: boolean }
  | { kind: "corner"; id: string; corner: number };

export const WALK_TOOLS: { tool: WalkTool; label: string; key: string; icon: typeof Square; hint: string }[] = [
  { tool: "select", label: "Select", key: "V", icon: MousePointer2, hint: "Click a shape to select it · drag points or shapes · click an edge of the selection to add a point · Delete removes" },
  { tool: "boundary", label: "Boundary", key: "B", icon: Hexagon, hint: "Click on the floor to add boundary corners in order · click the first corner to finish" },
  { tool: "box", label: "No-go box", key: "R", icon: Square, hint: "Drag on the floor to draw a box around a table or counter" },
  { tool: "shape", label: "No-go shape", key: "P", icon: Pentagon, hint: "Click corners · click the first corner or press Enter to finish · Backspace removes the last · Esc cancels" },
  { tool: "line", label: "Barrier line", key: "L", icon: Slash, hint: "Click both ends of a partition, railing or counter front" },
  { tool: "test", label: "Test walk", key: "T", icon: Footprints, hint: "Walk with W A S D using the real limits: body radius, boundary, no-go areas and barriers" },
];

const id = () => crypto.randomUUID();
const dist = (a: Point2, b: Point2) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const round = (n: number) => Math.round(n * 1000) / 1000;
const rp = (p: Point2): Point2 => [round(p[0]), round(p[1])];
const fmt = (n: number) => n.toFixed(2);

function nearestOnSegment(p: Point2, a: Point2, b: Point2): Point2 {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const l = dx * dx + dz * dz;
  const t = l < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l));
  return [a[0] + t * dx, a[1] + t * dz];
}

export function defaultFloorY(experience: ScanExperience) {
  return experience.floorY ?? (experience.start ? round(experience.start.position[1] - 1.5) : 0);
}

interface Options {
  experience: ScanExperience;
  update: (next: ScanExperience) => void;
  viewer: RefObject<ScanPreviewHandle | null>;
  current: ScanPose | null;
  /** Tools and shortcuts only work while the walking area step is open. */
  active: boolean;
}

export function useWalkEditor({ experience, update, viewer, current, active }: Options) {
  const [tool, setToolState] = useState<WalkTool>("select");
  const [mode, setMode] = useState<PreviewMode>("walk");
  const [selection, setSelection] = useState<Selection>(null);
  const [vertex, setVertex] = useState<number | null>(null);
  const [pending, setPending] = useState<Point2[]>([]);
  const [hover, setHover] = useState<Point2 | null>(null);
  const [boxDraft, setBoxDraft] = useState<[Point2, Point2] | null>(null);
  const [snap, setSnap] = useState(true);
  const [sliceHeight, setSliceHeight] = useState(2.2);
  const history = useRef<ScanExperience[]>([]);
  const latest = useRef(experience);
  latest.current = experience;
  const drag = useRef<Drag | null>(null);

  const obstacles = experience.obstacles ?? [];
  const floorY = defaultFloorY(experience);
  const world = walkWorld(experience);
  const selected = selection?.target === "obstacle" ? obstacles.find((o) => o.id === selection.id) ?? null : null;

  const commit = (next: ScanExperience) => {
    history.current.push(latest.current);
    if (history.current.length > 80) history.current.shift();
    latest.current = next;
    update(next);
  };
  const live = (next: ScanExperience) => { latest.current = next; update(next); };
  const undo = () => { const prev = history.current.pop(); if (prev) { latest.current = prev; update(prev); } };
  const setObstacles = (list: ScanObstacle[], how: "commit" | "live" = "commit") => (how === "commit" ? commit : live)({ ...latest.current, obstacles: list });
  const patchObstacle = (oid: string, patch: Partial<ScanObstacle>, how: "commit" | "live" = "commit") =>
    setObstacles((latest.current.obstacles ?? []).map((o) => o.id === oid ? { ...o, ...patch } as ScanObstacle : o), how);
  const removeObstacle = (oid: string) => { setObstacles((latest.current.obstacles ?? []).filter((o) => o.id !== oid)); setSelection(null); setVertex(null); };
  const addObstacle = (o: ScanObstacle) => {
    if ((latest.current.obstacles ?? []).length >= MAX_OBSTACLES) return;
    setObstacles([...(latest.current.obstacles ?? []), o]);
    setSelection({ target: "obstacle", id: o.id }); setVertex(null);
  };
  const nextName = (base: string) => `${base} ${(latest.current.obstacles ?? []).filter((o) => o.label.startsWith(base)).length + 1}`;

  const setTool = (next: WalkTool) => {
    setToolState(next); setPending([]); setBoxDraft(null); setHover(null);
    if (next === "test") setMode("walk");
  };

  const allPoints = (): Point2[] => [...latest.current.walkable, ...(latest.current.obstacles ?? []).flatMap(obstaclePoints)];
  const snapPoint = (p: Point2, previous: Point2 | undefined, event?: { shiftKey: boolean }): Point2 => {
    if (!snap || event?.shiftKey) return rp(p);
    const near = allPoints().find((q) => dist(p, q) < 0.1);
    if (near) return near;
    if (previous) {
      const dx = p[0] - previous[0], dz = p[1] - previous[1];
      const tight = Math.tan((6 * Math.PI) / 180);
      if (Math.abs(dx) < Math.abs(dz) * tight) return rp([previous[0], p[1]]);
      if (Math.abs(dz) < Math.abs(dx) * tight) return rp([p[0], previous[1]]);
    }
    return rp(p);
  };

  const finishShape = () => {
    if (pending.length >= 3) addObstacle({ id: id(), kind: "shape", label: nextName("Area"), points: pending, padding: 0 });
    setPending([]);
  };

  const onFloorClick = (raw: Point2, event: PointerEvent) => {
    if (!active) return;
    const e = latest.current;
    if (tool === "boundary") {
      const p = snapPoint(raw, e.walkable.at(-1), event);
      if (e.walkable.length >= 3 && dist(p, e.walkable[0]!) < 0.15) { setTool("select"); setSelection({ target: "boundary" }); return; }
      if (e.walkable.some((q) => dist(q, p) < 0.05)) return;
      commit({ ...e, walkable: [...e.walkable, p] });
      setSelection({ target: "boundary" });
      return;
    }
    if (tool === "shape") {
      const p = snapPoint(raw, pending.at(-1), event);
      if (pending.length >= 3 && dist(p, pending[0]!) < 0.15) { finishShape(); return; }
      setPending([...pending, p]);
      return;
    }
    if (tool === "line") {
      const p = snapPoint(raw, pending[0], event);
      if (pending.length === 1) {
        if (dist(p, pending[0]!) > 0.05) addObstacle({ id: id(), kind: "line", label: nextName("Barrier"), points: [pending[0]!, p] });
        setPending([]);
      } else setPending([p]);
      return;
    }
    if (tool === "select") { setSelection(null); setVertex(null); }
  };

  const onFloorPointer = (phase: FloorPhase, p: Point2 | null, event: PointerEvent): boolean => {
    if (!active) return false;
    if (phase === "hover") { if (tool === "boundary" || tool === "shape" || tool === "line") setHover(p); return false; }
    if (tool !== "box") return false;
    if (phase === "down") { if (!p) return false; const a = snapPoint(p, undefined, event); setBoxDraft([a, a]); return true; }
    if (phase === "move" && p) { setBoxDraft((d) => d && [d[0], snapPoint(p, undefined, event)]); return true; }
    if (phase === "up") {
      const draft = boxDraft && p ? [boxDraft[0], snapPoint(p, undefined, event)] as const : boxDraft;
      setBoxDraft(null);
      if (draft) {
        const [a, b] = draft;
        const size: Point2 = [round(Math.abs(b[0] - a[0])), round(Math.abs(b[1] - a[1]))];
        if (size[0] >= 0.1 && size[1] >= 0.1) addObstacle({ id: id(), kind: "box", label: nextName("Table"), center: rp([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), size, angle: 0, padding: 0 });
      }
      return true;
    }
    return false;
  };

  // Dragging points and shapes, started from the overlay's handles.
  const startDrag = (next: Drag, event: React.PointerEvent, record = true) => {
    event.stopPropagation();
    event.preventDefault();
    if (record) history.current.push(latest.current);
    drag.current = next;
    const move = (e: PointerEvent) => {
      const d = drag.current;
      const p = viewer.current?.toFloor(e.clientX, e.clientY);
      if (!d || !p) return;
      const exp = latest.current;
      if (d.kind === "vertex") {
        if (d.target === "boundary") {
          const pts = [...exp.walkable];
          pts[d.index] = snapPoint(p, undefined, e);
          live({ ...exp, walkable: pts });
        } else {
          const o = (exp.obstacles ?? []).find((x) => x.id === d.target);
          if (!o || o.kind === "box") return;
          const pts = [...o.points];
          pts[d.index] = snapPoint(p, pts[d.index === 0 ? 1 : d.index - 1], e);
          patchObstacle(o.id, { points: pts }, "live");
        }
      } else if (d.kind === "move") {
        const dx = p[0] - d.from[0], dz = p[1] - d.from[1];
        if (Math.hypot(dx, dz) > 0.01) d.moved = true;
        const o = d.original;
        if (o.kind === "box") patchObstacle(o.id, { center: rp([o.center[0] + dx, o.center[1] + dz]) }, "live");
        else patchObstacle(o.id, { points: o.points.map((q) => rp([q[0] + dx, q[1] + dz])) }, "live");
      } else {
        const o = (exp.obstacles ?? []).find((x) => x.id === d.id);
        if (!o || o.kind !== "box") return;
        const opposite = obstaclePoints(o)[(d.corner + 2) % 4]!;
        const c = Math.cos((o.angle * Math.PI) / 180), s = Math.sin((o.angle * Math.PI) / 180);
        const vx = p[0] - opposite[0], vz = p[1] - opposite[1];
        const lx = vx * c + vz * s, lz = -vx * s + vz * c;
        if (Math.abs(lx) < 0.05 || Math.abs(lz) < 0.05) return;
        patchObstacle(o.id, { center: rp([(p[0] + opposite[0]) / 2, (p[1] + opposite[1]) / 2]), size: [round(Math.abs(lx)), round(Math.abs(lz))] }, "live");
      }
    };
    const up = () => {
      const d = drag.current;
      // A click without movement selects; don't keep an empty undo step.
      if (d?.kind === "move" && !d.moved) history.current.pop();
      drag.current = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const deleteSelected = () => {
    const e = latest.current;
    if (selection?.target === "boundary") {
      if (vertex !== null && e.walkable.length > 0) { commit({ ...e, walkable: e.walkable.filter((_, i) => i !== vertex) }); setVertex(null); }
      return;
    }
    if (!selected) return;
    if (vertex !== null && selected.kind === "shape" && selected.points.length > 3) {
      patchObstacle(selected.id, { points: selected.points.filter((_, i) => i !== vertex) }); setVertex(null); return;
    }
    removeObstacle(selected.id);
  };

  useEffect(() => {
    if (!active) return;
    const keydown = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable)) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const match = WALK_TOOLS.find((t) => t.key.toLowerCase() === e.key.toLowerCase());
      if (match) { setTool(match.tool); return; }
      if (e.key === "Escape") { if (pending.length || boxDraft) { setPending([]); setBoxDraft(null); } else if (tool !== "select") setTool("select"); else { setSelection(null); setVertex(null); } return; }
      if (e.key === "Enter" && tool === "shape") { finishShape(); return; }
      if (e.key === "Backspace" && pending.length) { e.preventDefault(); setPending(pending.slice(0, -1)); return; }
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); deleteSelected(); }
    };
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  const camera: Point2 | null = current ? [current.position[0], current.position[2]] : null;

  const overlay = (view: CameraView): ReactNode => {
    const v = { ...view, floorY };
    const selecting = active && tool === "select";
    const events = selecting ? "auto" : "none";
    const handle = (p: Point2, key: string, onDown: (e: React.PointerEvent) => void, square = false, on = false) => {
      const s = projectFloor(v, p);
      if (!s) return null;
      return square
        ? <rect key={key} x={s[0] - 6} y={s[1] - 6} width={12} height={12} rx={3} fill={on ? "#FAC775" : "#fff"} stroke="#E5484D" strokeWidth={2.5} style={{ pointerEvents: events, cursor: "move" }} onPointerDown={onDown} />
        : <circle key={key} cx={s[0]} cy={s[1]} r={6.5} fill={on ? "#FAC775" : "#fff"} stroke="#185FA5" strokeWidth={2.5} style={{ pointerEvents: events, cursor: "move" }} onPointerDown={onDown} />;
    };
    const edges = (points: Point2[], closed: boolean, onDown: (index: number, e: React.PointerEvent) => void) => {
      const n = closed ? points.length : points.length - 1;
      return Array.from({ length: Math.max(0, n) }, (_, i) => {
        const d = floorPath(v, [points[i]!, points[(i + 1) % points.length]!], false);
        return d ? <path key={`e${i}`} d={d} stroke="transparent" strokeWidth={14} fill="none" style={{ pointerEvents: events, cursor: "copy" }} onPointerDown={(e) => onDown(i, e)} /> : null;
      });
    };
    const insertAt = (points: Point2[], index: number, e: React.PointerEvent): { points: Point2[]; at: number } | null => {
      const p = viewer.current?.toFloor(e.clientX, e.clientY);
      if (!p) return null;
      const q = rp(nearestOnSegment(p, points[index]!, points[(index + 1) % points.length]!));
      const next = [...points]; next.splice(index + 1, 0, q);
      return { points: next, at: index + 1 };
    };
    const boundarySelected = selection?.target === "boundary";
    const area = experience.walkable;
    const label = (o: ScanObstacle) => o.kind === "box" ? `${o.label} · ${fmt(o.size[0])} × ${fmt(o.size[1])} m` : o.kind === "line" ? `${o.label} · ${fmt(dist(o.points[0]!, o.points[1]!))} m` : o.label;
    const marker = (p: Point2, text: string, key: string) => { const s = projectFloor(v, p); return s ? <g key={key}><circle cx={s[0]} cy={s[1]} r={10} fill="#FAC775" /><text x={s[0]} y={s[1] + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill="#042C53">{text}</text></g> : null; };
    const mpp = camera ? metresPerPixel(v, camera) : 0.01;

    return <svg width={view.width} height={view.height} className="absolute inset-0" aria-hidden="true">
      {area.length >= 2 && <path d={floorPath(v, area, area.length >= 3)} fill={area.length >= 3 ? "rgba(55,138,221,.10)" : "none"} stroke="#378ADD" strokeWidth={boundarySelected ? 3.5 : 2.5} strokeDasharray="10 6" style={{ pointerEvents: "none" }} />}
      {active && area.length >= 3 && edges(area, true, (i, e) => {
        if (!boundarySelected) { e.stopPropagation(); setSelection({ target: "boundary" }); setVertex(null); return; }
        const r = insertAt(area, i, e); if (!r) return;
        history.current.push(latest.current); live({ ...latest.current, walkable: r.points });
        setVertex(r.at); startDrag({ kind: "vertex", target: "boundary", index: r.at }, e, false);
      })}
      {obstacles.map((o) => {
        const pts = obstaclePoints(o);
        const on = selected?.id === o.id;
        const body = o.kind === "line"
          ? <path d={floorPath(v, pts, false)} stroke="#F5A524" strokeWidth={on ? 6 : 4.5} strokeLinecap="round" fill="none" />
          : <path d={floorPath(v, pts, true)} fill={on ? "rgba(180,35,24,.30)" : "rgba(180,35,24,.20)"} stroke="#E5484D" strokeWidth={on ? 3 : 2.2} />;
        const hit = o.kind === "line"
          ? <path d={floorPath(v, pts, false)} stroke="transparent" strokeWidth={16} fill="none" />
          : <path d={floorPath(v, pts, true)} fill="transparent" />;
        return <g key={o.id}>
          {body}
          <g style={{ pointerEvents: events, cursor: on ? "move" : "pointer" }} onPointerDown={(e) => {
            setSelection({ target: "obstacle", id: o.id }); setVertex(null);
            const p = viewer.current?.toFloor(e.clientX, e.clientY);
            if (p) startDrag({ kind: "move", id: o.id, from: p, original: o, moved: false }, e); else e.stopPropagation();
          }}>{hit}</g>
        </g>;
      })}
      {selecting && boundarySelected && area.map((p, i) => handle(p, `b${i}`, (e) => { setVertex(i); startDrag({ kind: "vertex", target: "boundary", index: i }, e); }, false, vertex === i))}
      {selecting && selected && selected.kind === "shape" && edges(selected.points, true, (i, e) => {
        const r = insertAt(selected.points, i, e); if (!r) return;
        history.current.push(latest.current); patchObstacle(selected.id, { points: r.points }, "live");
        setVertex(r.at); startDrag({ kind: "vertex", target: selected.id, index: r.at }, e, false);
      })}
      {selecting && selected && (selected.kind === "box"
        ? obstaclePoints(selected).map((p, i) => handle(p, `c${i}`, (e) => startDrag({ kind: "corner", id: selected.id, corner: i }, e), true))
        : selected.points.map((p, i) => handle(p, `o${i}`, (e) => { setVertex(i); startDrag({ kind: "vertex", target: selected.id, index: i }, e); }, true, vertex === i)))}
      {selected && (() => { const s = projectFloor(v, obstaclePoints(selected)[0]!); return s ? <g style={{ pointerEvents: "none" }}><rect x={s[0] + 8} y={s[1] - 30} width={label(selected).length * 6.6 + 16} height={22} rx={7} fill={selected.kind === "line" ? "#F5A524" : "#E5484D"} /><text x={s[0] + 16} y={s[1] - 15} fontSize={12} fontWeight={600} fill={selected.kind === "line" ? "#042C53" : "#fff"}>{label(selected)}</text></g> : null; })()}
      {pending.length > 0 && <path d={floorPath(v, hover ? [...pending, snapPoint(hover, pending.at(-1))] : pending, false)} stroke={tool === "line" ? "#F5A524" : "#E5484D"} strokeWidth={2.5} strokeDasharray="6 5" fill="none" />}
      {pending.map((p, i) => { const s = projectFloor(v, p); return s ? <circle key={`p${i}`} cx={s[0]} cy={s[1]} r={5} fill="#fff" stroke="#E5484D" strokeWidth={2} /> : null; })}
      {tool === "boundary" && active && hover && area.length > 0 && <path d={floorPath(v, [area.at(-1)!, snapPoint(hover, area.at(-1))], false)} stroke="#378ADD" strokeWidth={2} strokeDasharray="4 5" fill="none" />}
      {boxDraft && <path d={floorPath(v, [boxDraft[0], [boxDraft[1][0], boxDraft[0][1]], boxDraft[1], [boxDraft[0][0], boxDraft[1][1]]], true)} fill="rgba(180,35,24,.22)" stroke="#E5484D" strokeWidth={2.5} />}
      {experience.start && marker([experience.start.position[0], experience.start.position[2]], "S", "start")}
      {experience.stops.map((stop, i) => marker([stop.pose.position[0], stop.pose.position[2]], String(i + 1), stop.id))}
      {view.ortho && camera && (() => { const s = projectFloor(v, camera); if (!s) return null; const r = Math.max(4, world.bodyRadius / mpp); return <g><circle cx={s[0]} cy={s[1]} r={r} fill="rgba(250,199,117,.25)" stroke="#FAC775" strokeWidth={2} /><circle cx={s[0]} cy={s[1]} r={3.5} fill="#FAC775" /></g>; })()}
    </svg>;
  };

  const hint = WALK_TOOLS.find((t) => t.tool === tool)!.hint;
  const clearance = camera && area3(experience) ? walkClearance(camera, world) : null;

  return {
    tool, setTool, mode, setMode, selection, setSelection, selected, vertex, setVertex, snap, setSnap,
    sliceHeight, setSliceHeight, floorY, world, obstacles, overlay, onFloorClick, onFloorPointer, undo,
    canUndo: history.current.length > 0, hint, commit, patchObstacle, removeObstacle, pending, finishShape, clearance, camera,
  };
}

const area3 = (e: ScanExperience) => e.walkable.length >= 3;

export type WalkEditor = ReturnType<typeof useWalkEditor>;

/** Tool buttons, laid over the preview. */
export function WalkToolbar({ editor }: { editor: WalkEditor }) {
  return <nav aria-label="Drawing tools" className="pointer-events-auto absolute left-3 top-3 z-10 flex flex-col gap-1 rounded-2xl bg-white/95 p-1.5 shadow-card">
    {WALK_TOOLS.map(({ tool, label, key, icon: Icon }) => <button key={tool} type="button" title={`${label} (${key})`} aria-label={`${label} (${key})`} aria-pressed={editor.tool === tool}
      onClick={() => editor.setTool(tool)}
      className={cn("relative grid size-10 place-items-center rounded-xl text-navy transition-colors hover:bg-muted", editor.tool === tool && "bg-navy text-white hover:bg-navy")}>
      <Icon className="size-4.5" aria-hidden="true" />
      <kbd className="absolute bottom-0.5 right-1 font-mono text-[9px] opacity-60">{key}</kbd>
    </button>)}
    <div className="my-1 h-px bg-border" />
    <button type="button" title="Undo (Ctrl+Z)" aria-label="Undo (Ctrl+Z)" onClick={editor.undo} className="grid size-10 place-items-center rounded-xl text-navy hover:bg-muted"><Undo2 className="size-4.5" aria-hidden="true" /></button>
  </nav>;
}

/** The view switch and the hint bar, laid over the preview. */
export function WalkViewBar({ editor }: { editor: WalkEditor }) {
  return <>
    <div role="group" aria-label="View" className="pointer-events-auto absolute right-3 top-3 z-10 flex gap-0.5 rounded-full bg-white/95 p-1 shadow-card">
      {([["walk", "3D on the floor"], ["top", "Top-down"]] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={editor.mode === value} onClick={() => { editor.setMode(value); if (value === "top" && editor.tool === "test") editor.setTool("select"); }}
        className={cn("h-8 rounded-full px-3 text-xs font-semibold text-muted-foreground", editor.mode === value && "bg-navy text-white")}>{label}</button>)}
    </div>
    <p className="pointer-events-none absolute inset-x-3 bottom-3 z-10 mx-auto w-fit max-w-[calc(100%-1.5rem)] rounded-full bg-navy/85 px-4 py-2 text-center text-xs text-white">
      {editor.mode === "top" ? `Top-down · slice ${fmt(editor.sliceHeight)} m above the floor · drag to pan, scroll to zoom · ` : `Clicks land on the floor at ${fmt(editor.floorY)} m · `}{editor.hint}{editor.snap ? " · Shift: no snapping" : ""}
    </p>
  </>;
}

/** A number field that commits on blur or Enter, so typing doesn't flood undo. */
function NumberField({ id: fieldId, label, value, onCommit, step = 0.05, min, max }: { id: string; label: string; value: number; onCommit: (n: number) => void; step?: number; min?: number; max?: number }) {
  const [text, setText] = useState(fmt(value));
  useEffect(() => setText(fmt(value)), [value]);
  const done = () => { const n = Number(text); if (Number.isFinite(n) && (min === undefined || n >= min) && (max === undefined || n <= max)) { if (n !== value) onCommit(n); } else setText(fmt(value)); };
  return <div className="grid gap-1"><Label htmlFor={fieldId} className="text-xs text-muted-foreground">{label}</Label>
    <Input id={fieldId} type="number" step={step} min={min} max={max} value={text} className="h-9 font-mono text-sm" onChange={(e) => setText(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === "Enter") done(); }} />
  </div>;
}

/** The walking area step: selection details, every shape on this floor, and walking settings. */
export function WalkInspector({ editor, experience, onAddCornerAtCamera, previewReady }: { editor: WalkEditor; experience: ScanExperience; onAddCornerAtCamera: () => void; previewReady: boolean }) {
  const { selected, selection } = editor;
  const update = (patch: Partial<ScanExperience>) => editor.commit({ ...experience, ...patch });
  const kindName = (o: ScanObstacle) => o.kind === "box" ? "No-go box" : o.kind === "shape" ? "No-go shape" : "Barrier line";
  const detail = (o: ScanObstacle) => o.kind === "box" ? `${fmt(o.size[0])} × ${fmt(o.size[1])} m` : o.kind === "line" ? `${fmt(dist(o.points[0]!, o.points[1]!))} m` : `${o.points.length} corners`;
  const colour = (o: ScanObstacle) => o.kind === "line" ? "bg-[#F5A524]" : "bg-[#E5484D]";

  return <div className="grid gap-5">
    <div className="grid gap-1.5">
      <h4 className="text-lg font-semibold">Walking area</h4>
      <p className="text-sm leading-relaxed text-muted-foreground">Draw the floor's boundary, then mark tables, counters and partitions so visitors stop at them. Use the tools on the preview (keys in brackets). Switch to Top-down for exact shapes; use 3D to check they sit on the real furniture.</p>
    </div>

    {selection?.target === "boundary" && <section className="grid gap-3 rounded-xl border p-3" aria-label="Selected boundary">
      <p className="text-[11px] font-bold uppercase tracking-[.12em] text-muted-foreground">Selected · Boundary</p>
      <p className="text-sm">{experience.walkable.length} corners{editor.vertex !== null ? ` · corner ${editor.vertex + 1} selected (Delete removes it)` : ""}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={onAddCornerAtCamera} disabled={!previewReady}>Add corner at camera</Button>
        <Button size="sm" variant="ghost" disabled={!experience.walkable.length} onClick={() => update({ walkable: experience.walkable.slice(0, -1) })}>Remove last</Button>
        <Button size="sm" variant="ghost" disabled={!experience.walkable.length} onClick={() => update({ walkable: [] })}>Clear</Button>
      </div>
    </section>}

    {selected && <section className="grid gap-3 rounded-xl border p-3" aria-label="Selected shape">
      <p className="text-[11px] font-bold uppercase tracking-[.12em] text-muted-foreground">Selected · {kindName(selected)}</p>
      <div className="grid gap-1"><Label htmlFor="ob-name" className="text-xs text-muted-foreground">Name</Label>
        <Input id="ob-name" maxLength={80} value={selected.label} className="h-9" onChange={(e) => editor.patchObstacle(selected.id, { label: e.target.value }, "live")} onBlur={(e) => { if (!e.target.value.trim()) editor.patchObstacle(selected.id, { label: kindName(selected) }); }} />
      </div>
      {selected.kind === "box" && <div className="grid grid-cols-2 gap-2">
        <NumberField id="ob-w" label="Width (m)" min={0.05} value={selected.size[0]} onCommit={(n) => editor.patchObstacle(selected.id, { size: [n, selected.size[1]] })} />
        <NumberField id="ob-d" label="Depth (m)" min={0.05} value={selected.size[1]} onCommit={(n) => editor.patchObstacle(selected.id, { size: [selected.size[0], n] })} />
        <NumberField id="ob-x" label="Centre X" value={selected.center[0]} onCommit={(n) => editor.patchObstacle(selected.id, { center: [n, selected.center[1]] })} />
        <NumberField id="ob-z" label="Centre Z" value={selected.center[1]} onCommit={(n) => editor.patchObstacle(selected.id, { center: [selected.center[0], n] })} />
        <NumberField id="ob-a" label="Rotation (°)" step={5} value={selected.angle} onCommit={(n) => editor.patchObstacle(selected.id, { angle: ((n % 360) + 360) % 360 })} />
        <NumberField id="ob-p" label="Padding (m)" min={0} max={1} value={selected.padding} onCommit={(n) => editor.patchObstacle(selected.id, { padding: n })} />
      </div>}
      {selected.kind === "shape" && <div className="grid grid-cols-2 gap-2">
        <NumberField id="ob-p" label="Padding (m)" min={0} max={1} value={selected.padding} onCommit={(n) => editor.patchObstacle(selected.id, { padding: n })} />
        <p className="self-end pb-2 text-xs text-muted-foreground">{selected.points.length} corners{editor.vertex !== null ? ` · corner ${editor.vertex + 1} selected` : ""}</p>
      </div>}
      {selected.kind === "line" && <p className="text-xs text-muted-foreground">{detail(selected)} long. Drag either end to adjust.</p>}
      <Button size="sm" variant="ghost" className="w-fit text-destructive" onClick={() => editor.removeObstacle(selected.id)}><Trash2 /> Delete {kindName(selected).toLowerCase()}</Button>
    </section>}

    <section className="grid gap-1" aria-label="Shapes on this floor">
      <p className="text-[11px] font-bold uppercase tracking-[.12em] text-muted-foreground">This floor · shapes</p>
      <button type="button" onClick={() => { editor.setTool("select"); editor.setSelection({ target: "boundary" }); editor.setVertex(null); }} className={cn("flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-muted", selection?.target === "boundary" && "bg-accent font-semibold")}>
        <span className="size-3 shrink-0 rounded-[3px] bg-[#185FA5]" /><span className="flex-1">Boundary</span><span className="font-mono text-[11px] text-muted-foreground">{experience.walkable.length} points</span>
      </button>
      {editor.obstacles.map((o) => <div key={o.id} className={cn("flex items-center gap-1 rounded-lg hover:bg-muted", selected?.id === o.id && "bg-accent")}>
        <button type="button" onClick={() => { editor.setTool("select"); editor.setSelection({ target: "obstacle", id: o.id }); editor.setVertex(null); }} className={cn("flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left text-sm", selected?.id === o.id && "font-semibold")}>
          <span className={cn("size-3 shrink-0 rounded-[3px]", colour(o))} /><span className="min-w-0 flex-1 truncate">{o.label}</span><span className="font-mono text-[11px] text-muted-foreground">{detail(o)}</span>
        </button>
        <Button variant="ghost" size="icon-sm" aria-label={`Delete ${o.label}`} onClick={() => editor.removeObstacle(o.id)}><Trash2 /></Button>
      </div>)}
      {!editor.obstacles.length && <p className="px-2.5 py-1 text-xs text-muted-foreground">No no-go areas or barriers yet. Press R and drag around a table.</p>}
    </section>

    <section className="grid gap-3" aria-label="Walking settings">
      <p className="text-[11px] font-bold uppercase tracking-[.12em] text-muted-foreground">Walking</p>
      <div className="grid gap-1.5">
        <Label htmlFor="body-r" className="text-xs text-muted-foreground">Visitor body radius · {fmt(editor.world.bodyRadius)} m</Label>
        <input id="body-r" type="range" min={0} max={MAX_BODY_RADIUS} step={0.05} value={experience.bodyRadius ?? 0} onChange={(e) => update({ bodyRadius: Number(e.target.value) })} className="accent-[#185FA5]" />
        <p className="text-xs text-muted-foreground">Visitors stop this far from walls and no-go areas, and slide round corners. 0.25 m suits most rooms.{experience.bodyRadius === undefined ? " This scan was set up before the radius existed, so it is 0 until you change it." : ""}</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <NumberField id="floor-y" label="Floor height (Y, m)" step={0.02} value={editor.floorY} onCommit={(n) => update({ floorY: n })} />
        <NumberField id="slice-h" label="Top-down slice (m)" step={0.1} min={0.3} max={6} value={editor.sliceHeight} onCommit={editor.setSliceHeight} />
      </div>
      <p className="-mt-1 text-xs text-muted-foreground">Raise or lower the floor until the drawn lines sit on the real floor in 3D. Lower the slice if the ceiling still covers the top-down view.</p>
      {experience.start && <Button size="sm" variant="outline" className="w-fit" onClick={() => update({ floorY: round(experience.start!.position[1] - 1.5) })}>Floor = entrance eye height − 1.5 m</Button>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editor.snap} onChange={(e) => editor.setSnap(e.target.checked)} /> Snap to 90° and to existing points</label>
      {editor.clearance !== null && editor.camera && <p className="text-sm">Your camera is {insideWalkable(editor.camera, experience.walkable) ? editor.clearance >= 0 ? `inside, ${fmt(editor.clearance)} m of room` : "inside, but too close to a wall or obstacle" : "outside the boundary"}.</p>}
    </section>
  </div>;
}
