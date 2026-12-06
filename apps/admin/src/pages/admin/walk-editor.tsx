import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Footprints, Hexagon, MousePointer2, Pentagon, Plus, Slash, Square, TrendingUp, Trash2, Undo2 } from "lucide-react";
import type { Point2, ScanExperience, ScanFloor, ScanObstacle, ScanPose, ScanStairs } from "@visita/shared-types";
import { eyeHeight, groundFloorY, insideWalkable, MAX_BODY_RADIUS, MAX_FLOORS, MAX_OBSTACLES, obstaclePoints, scanFloors, setScanFloor, stairsPoints, walkClearance, walkScene } from "@visita/shared-types";
import { Button } from "@visita/ui/button";
import { Input } from "@visita/ui/input";
import { Label } from "@visita/ui/label";
import { cn } from "@visita/ui/utils";
import type { FloorPhase, PreviewMode, ScanPreviewHandle } from "./ScanPreview";
import { floorPath, metresPerPixel, projectFloor, type CameraView } from "./walk-view";

export type WalkTool = "select" | "boundary" | "box" | "shape" | "line" | "stairs" | "test";
type Selection = { target: "boundary" } | { target: "obstacle"; id: string } | { target: "stairs"; id: string } | null;
type Drag =
  | { kind: "vertex"; target: "boundary" | string; index: number }
  | { kind: "move"; id: string; from: Point2; original: ScanObstacle; moved: boolean }
  | { kind: "corner"; id: string; corner: number }
  | { kind: "stairsMove"; id: string; from: Point2; original: ScanStairs; moved: boolean }
  | { kind: "stairsCorner"; id: string; corner: number }
  // Box-shaped things (no-go boxes and stairs): move one side, or turn around the centre.
  | { kind: "side"; group: "box" | "stairs"; id: string; side: number }
  | { kind: "rotate"; group: "box" | "stairs"; id: string };

interface Rect { center: Point2; size: Point2; angle: number }

/** Move one side of a rectangle to p, keeping the opposite side where it is. Sides: 0 −Z, 1 +X, 2 +Z, 3 −X. */
function moveSide(r: Rect, side: number, p: Point2, min: number): Pick<Rect, "center" | "size"> | null {
  const c = Math.cos((r.angle * Math.PI) / 180), s = Math.sin((r.angle * Math.PI) / 180);
  const dx = p[0] - r.center[0], dz = p[1] - r.center[1];
  const lx = dx * c + dz * s, lz = -dx * s + dz * c;
  const alongX = side === 1 || side === 3;
  const sign = side === 1 || side === 2 ? 1 : -1;
  const half = (alongX ? r.size[0] : r.size[1]) / 2;
  const fixed = -sign * half; // the opposite side, in local coordinates
  const moving = alongX ? lx : lz;
  const length = (moving - fixed) * sign;
  if (length < min) return null;
  const mid = (moving + fixed) / 2;
  const [ox, oz] = alongX ? [mid, 0] : [0, mid];
  return {
    center: [r.center[0] + ox * c - oz * s, r.center[1] + ox * s + oz * c],
    size: alongX ? [length, r.size[1]] : [r.size[0], length],
  };
}

/** The angle that points a rectangle's −Z side at p (where the rotation handle sits). */
function angleTowards(r: Rect, p: Point2): number {
  const a = (Math.atan2(p[0] - r.center[0], -(p[1] - r.center[1])) * 180) / Math.PI;
  return (a + 360) % 360;
}

export const WALK_TOOLS: { tool: WalkTool; label: string; key: string; icon: typeof Square; hint: string }[] = [
  { tool: "select", label: "Select", key: "V", icon: MousePointer2, hint: "Click a shape to select it · drag points or shapes · boxes: drag a side to resize it, the round handle to rotate (15° steps, Shift for free) · click an edge of a shape to add a point · Delete removes · middle-drag moves the camera" },
  { tool: "boundary", label: "Boundary", key: "B", icon: Hexagon, hint: "Click on the floor to add boundary corners in order · click the first corner to finish" },
  { tool: "box", label: "No-go box", key: "R", icon: Square, hint: "Drag on the floor to draw a box around a table or counter" },
  { tool: "shape", label: "No-go shape", key: "P", icon: Pentagon, hint: "Click corners · click the first corner or press Enter to finish · Backspace removes the last · Esc cancels" },
  { tool: "line", label: "Barrier line", key: "L", icon: Slash, hint: "Click both ends of a partition, railing or counter front" },
  { tool: "stairs", label: "Stairs", key: "S", icon: TrendingUp, hint: "Drag on this floor to draw a flight of stairs up to the next floor · set its direction and floors in the panel" },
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

export const defaultFloorY = (experience: ScanExperience) => groundFloorY(experience);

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
  const [floor, setFloorIndex] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const history = useRef<ScanExperience[]>([]);
  const latest = useRef(experience);
  latest.current = experience;
  const drag = useRef<Drag | null>(null);

  const floors = scanFloors(experience);
  const floorIndex = Math.min(floor, floors.length - 1);
  const here = floors[floorIndex]!;
  // Read and write the floor being edited; the ground floor lives in the top-level fields.
  const F = (e: ScanExperience = latest.current) => scanFloors(e)[floorIndex] ?? scanFloors(e)[0]!;
  const put = (e: ScanExperience, patch: Partial<Omit<ScanFloor, "id">>) => setScanFloor(e, floorIndex, patch);
  const obstacles = here.obstacles;
  const floorY = here.floorY;
  const scene = walkScene(experience);
  const world = scene.floors[floorIndex]?.world ?? scene.floors[0]!.world;
  const stairs = experience.stairs ?? [];
  const selected = selection?.target === "obstacle" ? obstacles.find((o) => o.id === selection.id) ?? null : null;
  const selectedStairs = selection?.target === "stairs" ? stairs.find((x) => x.id === selection.id) ?? null : null;

  const commit = (next: ScanExperience) => {
    history.current.push(latest.current);
    if (history.current.length > 80) history.current.shift();
    latest.current = next;
    update(next);
  };
  const live = (next: ScanExperience) => { latest.current = next; update(next); };
  const undo = () => { const prev = history.current.pop(); if (prev) { latest.current = prev; update(prev); } };
  const setObstacles = (list: ScanObstacle[], how: "commit" | "live" = "commit") => (how === "commit" ? commit : live)(put(latest.current, { obstacles: list }));
  const patchObstacle = (oid: string, patch: Partial<ScanObstacle>, how: "commit" | "live" = "commit") =>
    setObstacles(F().obstacles.map((o) => o.id === oid ? { ...o, ...patch } as ScanObstacle : o), how);
  const removeObstacle = (oid: string) => { setObstacles(F().obstacles.filter((o) => o.id !== oid)); setSelection(null); setVertex(null); };
  const addObstacle = (o: ScanObstacle) => {
    if (F().obstacles.length >= MAX_OBSTACLES) { setNotice(`This floor already has ${MAX_OBSTACLES} shapes.`); return; }
    setObstacles([...F().obstacles, o]);
    setSelection({ target: "obstacle", id: o.id }); setVertex(null);
  };
  const nextName = (base: string) => `${base} ${F().obstacles.filter((o) => o.label.startsWith(base)).length + 1}`;
  const setStairs = (list: ScanStairs[], how: "commit" | "live" = "commit") => (how === "commit" ? commit : live)({ ...latest.current, stairs: list });
  const patchStairs = (sid: string, patch: Partial<ScanStairs>, how: "commit" | "live" = "commit") =>
    setStairs((latest.current.stairs ?? []).map((x) => x.id === sid ? { ...x, ...patch } : x), how);
  const removeStairs = (sid: string) => { setStairs((latest.current.stairs ?? []).filter((x) => x.id !== sid)); setSelection(null); };

  /** Switch the floor being edited; in 3D the camera moves to that floor's eye height. */
  const chooseFloor = (index: number) => {
    setFloorIndex(index); setSelection(null); setVertex(null); setPending([]); setBoxDraft(null); setNotice(null);
    const target = scanFloors(latest.current)[index];
    const at = viewer.current?.pose();
    if (target && at) viewer.current?.goTo({ position: [at.position[0], target.floorY + eyeHeight(latest.current), at.position[2]], rotation: at.rotation });
  };
  const addFloor = () => {
    const all = scanFloors(latest.current);
    if (all.length >= MAX_FLOORS) { setNotice(`Up to ${MAX_FLOORS} floors.`); return; }
    const top = Math.max(...all.map((f) => f.floorY));
    const next: ScanFloor = { id: id(), name: all.length === 1 ? "Upstairs" : `Floor ${all.length + 1}`, floorY: round(top + 2.8), walkable: [], obstacles: [] };
    commit({ ...latest.current, floors: [...(latest.current.floors ?? []), next] });
    chooseFloor(all.length);
  };
  const removeFloor = (index: number) => {
    if (index === 0) return;
    const gone = scanFloors(latest.current)[index]!;
    commit({
      ...latest.current,
      floors: (latest.current.floors ?? []).filter((f) => f.id !== gone.id),
      stairs: (latest.current.stairs ?? []).filter((x) => x.from !== gone.id && x.to !== gone.id),
      stops: latest.current.stops.filter((x) => x.floorId !== gone.id),
    });
    chooseFloor(0);
  };

  const setTool = (next: WalkTool) => {
    setToolState(next); setPending([]); setBoxDraft(null); setHover(null); setNotice(null);
    if (next === "stairs" && scanFloors(latest.current).length < 2) setNotice("Add a floor first (+ Add floor), then draw the stairs on the lower floor.");
    if (next === "test") setMode("walk");
  };

  const allPoints = (): Point2[] => {
    const e = latest.current;
    // Snap to this floor's points, and to other floors' boundaries so floors line up above each other.
    return [...scanFloors(e).flatMap((f) => f.walkable), ...F(e).obstacles.flatMap(obstaclePoints), ...(e.stairs ?? []).flatMap(stairsPoints)];
  };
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
    const area = F(e).walkable;
    if (tool === "boundary") {
      const p = snapPoint(raw, area.at(-1), event);
      if (area.length >= 3 && dist(p, area[0]!) < 0.15) { setTool("select"); setSelection({ target: "boundary" }); return; }
      if (area.some((q) => dist(q, p) < 0.05)) return;
      commit(put(e, { walkable: [...area, p] }));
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
    if (tool !== "box" && tool !== "stairs") return false;
    if (tool === "stairs" && scanFloors(latest.current).length < 2) return false;
    if (phase === "down") { if (!p) return false; const a = snapPoint(p, undefined, event); setBoxDraft([a, a]); return true; }
    if (phase === "move" && p) { setBoxDraft((d) => d && [d[0], snapPoint(p, undefined, event)]); return true; }
    if (phase === "up") {
      const draft = boxDraft && p ? [boxDraft[0], snapPoint(p, undefined, event)] as const : boxDraft;
      setBoxDraft(null);
      if (draft) {
        const [a, b] = draft;
        const size: Point2 = [round(Math.abs(b[0] - a[0])), round(Math.abs(b[1] - a[1]))];
        const center = rp([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
        if (tool === "stairs") {
          if (size[0] >= 0.3 && size[1] >= 0.3) {
            const all = scanFloors(latest.current);
            const upper = all[floorIndex + 1] ?? all[floorIndex - 1]!;
            const here2 = all[floorIndex]!;
            const [low, high] = here2.floorY <= upper.floorY ? [here2, upper] : [upper, here2];
            // Rise along the longer side, in the direction it was drawn.
            const alongZ = size[1] >= size[0];
            const angle = alongZ ? (b[1] >= a[1] ? 0 : 180) : (b[0] >= a[0] ? 270 : 90);
            const st: ScanStairs = { id: id(), label: `Stairs to ${high.name}`, from: low.id, to: high.id, center, size: alongZ ? size : [size[1], size[0]], angle };
            setStairs([...(latest.current.stairs ?? []), st]);
            setSelection({ target: "stairs", id: st.id });
          } else setNotice("Stairs need to be at least 0.3 m each way.");
        } else if (size[0] >= 0.1 && size[1] >= 0.1) addObstacle({ id: id(), kind: "box", label: nextName("Table"), center, size, angle: 0, padding: 0 });
      }
      return true;
    }
    return false;
  };

  // Dragging points and shapes, started from the overlay's handles.
  const startDrag = (next: Drag, event: React.PointerEvent, record = true) => {
    if (event.button !== 0) return;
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
          const pts = [...F(exp).walkable];
          pts[d.index] = snapPoint(p, undefined, e);
          live(put(exp, { walkable: pts }));
        } else {
          const o = F(exp).obstacles.find((x) => x.id === d.target);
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
      } else if (d.kind === "stairsMove") {
        const dx = p[0] - d.from[0], dz = p[1] - d.from[1];
        if (Math.hypot(dx, dz) > 0.01) d.moved = true;
        patchStairs(d.id, { center: rp([d.original.center[0] + dx, d.original.center[1] + dz]) }, "live");
      } else if (d.kind === "side" || d.kind === "rotate") {
        const shape: (Rect & { id: string }) | undefined = d.group === "stairs"
          ? (exp.stairs ?? []).find((x) => x.id === d.id)
          : (F(exp).obstacles.find((x) => x.id === d.id && x.kind === "box") as (Rect & { id: string }) | undefined);
        if (!shape) return;
        let patch: Partial<Rect> | null;
        if (d.kind === "rotate") {
          const raw = angleTowards(shape, p);
          // Snap to 15° unless Shift is held (or snapping is off).
          patch = { angle: round(snap && !e.shiftKey ? (Math.round(raw / 15) * 15) % 360 : raw) };
        } else {
          const next = moveSide(shape, d.side, snapPoint(p, undefined, e), d.group === "stairs" ? 0.3 : 0.05);
          patch = next && { center: rp(next.center), size: [round(next.size[0]), round(next.size[1])] };
        }
        if (!patch) return;
        if (d.group === "stairs") patchStairs(d.id, patch, "live"); else patchObstacle(d.id, patch, "live");
      } else if (d.kind === "stairsCorner") {
        const st = (exp.stairs ?? []).find((x) => x.id === d.id);
        if (!st) return;
        const opposite = stairsPoints(st)[(d.corner + 2) % 4]!;
        const c = Math.cos((st.angle * Math.PI) / 180), sn = Math.sin((st.angle * Math.PI) / 180);
        const vx = p[0] - opposite[0], vz = p[1] - opposite[1];
        const lx = vx * c + vz * sn, lz = -vx * sn + vz * c;
        if (Math.abs(lx) < 0.3 || Math.abs(lz) < 0.3) return;
        patchStairs(st.id, { center: rp([(p[0] + opposite[0]) / 2, (p[1] + opposite[1]) / 2]), size: [round(Math.abs(lx)), round(Math.abs(lz))] }, "live");
      } else {
        const o = F(exp).obstacles.find((x) => x.id === d.id);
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
      if ((d?.kind === "move" || d?.kind === "stairsMove") && !d.moved) history.current.pop();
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
      if (vertex !== null && F(e).walkable.length > 0) { commit(put(e, { walkable: F(e).walkable.filter((_, i) => i !== vertex) })); setVertex(null); }
      return;
    }
    if (selectedStairs) { removeStairs(selectedStairs.id); return; }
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
      // W A S D walk while the preview has focus, so S only picks Stairs from elsewhere.
      if (match && !(match.key === "S" && el?.tagName === "CANVAS")) { setTool(match.tool); return; }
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
    /** Side handles (pills on each side's middle) and a rotation handle on a stalk, for a box or stairs. */
    const rectHandles = (r: Rect, group: "box" | "stairs", rid: string, colour: string) => {
      const pts = obstaclePoints({ id: rid, kind: "box", label: "", center: r.center, size: r.size, angle: r.angle, padding: 0 });
      const sides = [0, 1, 2, 3].map((i) => { const a = pts[i]!, b = pts[(i + 1) % 4]!; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as Point2; });
      // Sides between corners 0–1 is −Z, 1–2 +X, 2–3 +Z, 3–0 −X.
      const c = projectFloor(v, r.center);
      const back = sides[0]!;
      const out = [back[0] - r.center[0], back[1] - r.center[1]];
      const len = Math.hypot(out[0]!, out[1]!) || 1;
      const k = metresPerPixel(v, r.center) * 34;
      const knobAt: Point2 = [back[0] + (out[0]! / len) * k, back[1] + (out[1]! / len) * k];
      const backS = projectFloor(v, back), knob = projectFloor(v, knobAt);
      return <g key={`rh-${rid}`}>
        {sides.map((m, i) => { const sp = projectFloor(v, m); if (!sp || !c) return null;
          const ang = (Math.atan2(sp[1] - c[1], sp[0] - c[0]) * 180) / Math.PI;
          return <rect key={`side${i}`} x={sp[0] - 9} y={sp[1] - 4} width={18} height={8} rx={4} transform={`rotate(${ang + 90} ${sp[0]} ${sp[1]})`} fill="#fff" stroke={colour} strokeWidth={2.2}
            style={{ pointerEvents: events, cursor: i % 2 ? "ew-resize" : "ns-resize" }} onPointerDown={(e) => startDrag({ kind: "side", group, id: rid, side: i }, e)} />; })}
        {backS && knob && <>
          <line x1={backS[0]} y1={backS[1]} x2={knob[0]} y2={knob[1]} stroke={colour} strokeWidth={2} />
          <circle cx={knob[0]} cy={knob[1]} r={8} fill="#fff" stroke={colour} strokeWidth={2.5} style={{ pointerEvents: events, cursor: "grab" }} onPointerDown={(e) => startDrag({ kind: "rotate", group, id: rid }, e)} />
          <path d={`M${knob[0] - 3.5} ${knob[1] + 1.5}a3.8 3.8 0 1 1 3.5 2.3`} fill="none" stroke={colour} strokeWidth={1.6} strokeLinecap="round" style={{ pointerEvents: "none" }} />
          {drag.current?.kind === "rotate" && drag.current.id === rid && <g style={{ pointerEvents: "none" }}><rect x={knob[0] + 12} y={knob[1] - 11} width={44} height={22} rx={7} fill="#042C53" /><text x={knob[0] + 34} y={knob[1] + 4} textAnchor="middle" fontSize={12} fontWeight={600} fill="#fff">{Math.round(r.angle)}°</text></g>}
        </>}
      </g>;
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
    const area = here.walkable;
    const stopsHere = experience.stops.filter((x) => (x.floorId ?? floors[0]!.id) === here.id);
    const ghosts = floors.filter((_, i) => i !== floorIndex);
    const label = (o: ScanObstacle) => o.kind === "box" ? `${o.label} · ${fmt(o.size[0])} × ${fmt(o.size[1])} m` : o.kind === "line" ? `${o.label} · ${fmt(dist(o.points[0]!, o.points[1]!))} m` : o.label;
    const marker = (p: Point2, text: string, key: string) => { const s = projectFloor(v, p); return s ? <g key={key}><circle cx={s[0]} cy={s[1]} r={10} fill="#FAC775" /><text x={s[0]} y={s[1] + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill="#042C53">{text}</text></g> : null; };
    const mpp = camera ? metresPerPixel(v, camera) : 0.01;

    return <svg width={view.width} height={view.height} className="absolute inset-0" aria-hidden="true">
      {ghosts.map((f) => { const g = { ...view, floorY: f.floorY }; return <g key={f.id} opacity={0.3} style={{ pointerEvents: "none" }}>
        {f.walkable.length >= 3 && <path d={floorPath(g, f.walkable, true)} fill="none" stroke="#B5D4F4" strokeWidth={1.5} strokeDasharray="6 6" />}
        {f.obstacles.map((o) => <path key={o.id} d={floorPath(g, obstaclePoints(o), o.kind !== "line")} fill="none" stroke="#E5484D" strokeWidth={1.2} />)}
      </g>; })}
      {stairs.filter((st) => st.from === here.id || st.to === here.id).map((st) => {
        const pts = stairsPoints(st);
        const on = selectedStairs?.id === st.id;
        const mid = (a: Point2, b: Point2): Point2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const bottom = mid(pts[0]!, pts[1]!), topEdge = mid(pts[2]!, pts[3]!);
        const tip: Point2 = [bottom[0] + (topEdge[0] - bottom[0]) * 0.85, bottom[1] + (topEdge[1] - bottom[1]) * 0.85];
        const tail: Point2 = [bottom[0] + (topEdge[0] - bottom[0]) * 0.15, bottom[1] + (topEdge[1] - bottom[1]) * 0.15];
        const arrow = floorPath(v, [tail, tip], false);
        const tipS = projectFloor(v, tip), tailS = projectFloor(v, tail);
        let head = "";
        if (tipS && tailS) {
          const ang = Math.atan2(tipS[1] - tailS[1], tipS[0] - tailS[0]);
          const h = (a: number) => `${(tipS[0] - 11 * Math.cos(ang + a)).toFixed(1)} ${(tipS[1] - 11 * Math.sin(ang + a)).toFixed(1)}`;
          head = `M${h(0.5)}L${tipS[0].toFixed(1)} ${tipS[1].toFixed(1)}L${h(-0.5)}`;
        }
        const s0 = projectFloor(v, pts[0]!);
        const upper = floors.find((f) => f.id === (st.from === here.id ? st.to : st.from));
        return <g key={st.id}>
          <path d={floorPath(v, pts, true)} fill={on ? "rgba(31,122,77,.35)" : "rgba(31,122,77,.22)"} stroke="#3DD68C" strokeWidth={on ? 3.5 : 2.5} />
          <path d={arrow + head} stroke="#3DD68C" strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          {s0 && <text x={s0[0] + 6} y={s0[1] + 18} fontSize={12} fontWeight={600} fill="#3DD68C" style={{ paintOrder: "stroke", stroke: "rgba(4,44,83,.7)", strokeWidth: 3 }}>{st.from === here.id ? "↑" : "↓"} {upper?.name ?? ""}</text>}
          <g style={{ pointerEvents: events, cursor: on ? "move" : "pointer" }} onPointerDown={(e) => {
            setSelection({ target: "stairs", id: st.id }); setVertex(null);
            const p = viewer.current?.toFloor(e.clientX, e.clientY);
            if (p) startDrag({ kind: "stairsMove", id: st.id, from: p, original: st, moved: false }, e); else e.stopPropagation();
          }}><path d={floorPath(v, pts, true)} fill="transparent" /></g>
          {selecting && on && rectHandles(st, "stairs", st.id, "#1F7A4D")}
          {selecting && on && pts.map((p, i) => handle(p, `s${i}`, (e) => startDrag({ kind: "stairsCorner", id: st.id, corner: i }, e), true))}
        </g>;
      })}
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
        ? <>{rectHandles(selected, "box", selected.id, "#E5484D")}{obstaclePoints(selected).map((p, i) => handle(p, `c${i}`, (e) => startDrag({ kind: "corner", id: selected.id, corner: i }, e), true))}</>
        : selected.points.map((p, i) => handle(p, `o${i}`, (e) => { setVertex(i); startDrag({ kind: "vertex", target: selected.id, index: i }, e); }, true, vertex === i)))}
      {selected && (() => { const s = projectFloor(v, obstaclePoints(selected)[0]!); return s ? <g style={{ pointerEvents: "none" }}><rect x={s[0] + 8} y={s[1] - 30} width={label(selected).length * 6.6 + 16} height={22} rx={7} fill={selected.kind === "line" ? "#F5A524" : "#E5484D"} /><text x={s[0] + 16} y={s[1] - 15} fontSize={12} fontWeight={600} fill={selected.kind === "line" ? "#042C53" : "#fff"}>{label(selected)}</text></g> : null; })()}
      {pending.length > 0 && <path d={floorPath(v, hover ? [...pending, snapPoint(hover, pending.at(-1))] : pending, false)} stroke={tool === "line" ? "#F5A524" : "#E5484D"} strokeWidth={2.5} strokeDasharray="6 5" fill="none" />}
      {pending.map((p, i) => { const s = projectFloor(v, p); return s ? <circle key={`p${i}`} cx={s[0]} cy={s[1]} r={5} fill="#fff" stroke="#E5484D" strokeWidth={2} /> : null; })}
      {tool === "boundary" && active && hover && area.length > 0 && <path d={floorPath(v, [area.at(-1)!, snapPoint(hover, area.at(-1))], false)} stroke="#378ADD" strokeWidth={2} strokeDasharray="4 5" fill="none" />}
      {boxDraft && <path d={floorPath(v, [boxDraft[0], [boxDraft[1][0], boxDraft[0][1]], boxDraft[1], [boxDraft[0][0], boxDraft[1][1]]], true)} fill="rgba(180,35,24,.22)" stroke="#E5484D" strokeWidth={2.5} />}
      {floorIndex === 0 && experience.start && marker([experience.start.position[0], experience.start.position[2]], "S", "start")}
      {stopsHere.map((stop) => marker([stop.pose.position[0], stop.pose.position[2]], String(experience.stops.indexOf(stop) + 1), stop.id))}
      {view.ortho && camera && (() => { const s = projectFloor(v, camera); if (!s) return null; const r = Math.max(4, world.bodyRadius / mpp); return <g><circle cx={s[0]} cy={s[1]} r={r} fill="rgba(250,199,117,.25)" stroke="#FAC775" strokeWidth={2} /><circle cx={s[0]} cy={s[1]} r={3.5} fill="#FAC775" /></g>; })()}
    </svg>;
  };

  const hint = WALK_TOOLS.find((t) => t.tool === tool)!.hint;
  const clearance = camera && here.walkable.length >= 3 ? walkClearance(camera, world) : null;

  return {
    tool, setTool, mode, setMode, selection, setSelection, selected, vertex, setVertex, snap, setSnap,
    sliceHeight, setSliceHeight, floorY, world, obstacles, overlay, onFloorClick, onFloorPointer, undo,
    canUndo: history.current.length > 0, hint, commit, patchObstacle, removeObstacle, pending, finishShape, clearance, camera,
    floors, floorIndex, here, chooseFloor, addFloor, removeFloor, put, scene, stairs, selectedStairs, patchStairs, removeStairs, notice,
  };
}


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

/**
 * Shown instead of the setup below desktop width: the preview, the drawing
 * tools and W/A/S/D walking need a big screen, a mouse and a keyboard.
 */
const DESKTOP = "(min-width: 1024px)";

/** Desktop width (Tailwind lg) or wider, kept up to date as the window changes. */
export function useWideScreen(): boolean {
  const [wide, setWide] = useState(() => typeof window === "undefined" || window.matchMedia(DESKTOP).matches);
  useEffect(() => {
    const query = window.matchMedia(DESKTOP);
    const on = () => setWide(query.matches);
    on();
    query.addEventListener("change", on);
    return () => query.removeEventListener("change", on);
  }, []);
  return wide;
}

export function UseAComputerNotice() {
  return <div role="note" className="grid gap-1 rounded-card border border-dashed bg-card p-5 shadow-card">
    <p className="font-semibold">Use a computer for scan setup</p>
    <p className="text-sm text-muted-foreground">Setting the entrance and drawing the walking area need a bigger screen, a mouse and a keyboard. Open this page on a computer to continue.</p>
  </div>;
}

/** The view switch and the hint bar, laid over the preview. */
export function WalkViewBar({ editor }: { editor: WalkEditor }) {
  return <>
    <div role="group" aria-label="Floor" className="pointer-events-auto absolute left-1/2 top-3 z-10 flex max-w-[calc(100%-22rem)] -translate-x-1/2 gap-0.5 overflow-x-auto rounded-full bg-white/95 p-1 shadow-card">
      {editor.floors.map((f, i) => <button key={f.id} type="button" aria-pressed={editor.floorIndex === i} onClick={() => editor.chooseFloor(i)}
        className={cn("h-8 shrink-0 rounded-full px-3 text-xs font-semibold text-muted-foreground", editor.floorIndex === i && "bg-navy text-white")}>{f.name} · {fmt(f.floorY)} m</button>)}
      <button type="button" onClick={editor.addFloor} className="flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold text-primary hover:bg-muted"><Plus className="size-3.5" aria-hidden="true" /> Add floor</button>
    </div>
    {editor.notice && <p role="status" className="pointer-events-none absolute left-1/2 top-14 z-10 -translate-x-1/2 rounded-full bg-[#FAC775] px-4 py-1.5 text-xs font-semibold text-navy">{editor.notice}</p>}
    <div role="group" aria-label="View" className="pointer-events-auto absolute right-3 top-3 z-10 flex gap-0.5 rounded-full bg-white/95 p-1 shadow-card">
      {([["walk", "3D on the floor"], ["top", "Top-down"]] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={editor.mode === value} onClick={() => { editor.setMode(value); if (value === "top" && editor.tool === "test") editor.setTool("select"); }}
        className={cn("h-8 rounded-full px-3 text-xs font-semibold text-muted-foreground", editor.mode === value && "bg-navy text-white")}>{label}</button>)}
    </div>
    <p className="pointer-events-none absolute inset-x-3 bottom-3 z-10 mx-auto w-fit max-w-[calc(100%-1.5rem)] rounded-full bg-navy/85 px-4 py-2 text-center text-xs text-white">
      {editor.mode === "top" ? `${editor.here.name} · top-down, slice ${fmt(editor.sliceHeight)} m above the floor · drag to pan, scroll to zoom · ` : `${editor.here.name} · clicks land on the floor at ${fmt(editor.floorY)} m · `}{editor.hint}{editor.snap ? " · Shift: no snapping" : ""}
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
export function WalkInspector({ editor, experience, onAddCornerAtCamera, previewReady, previewEye }: { editor: WalkEditor; experience: ScanExperience; onAddCornerAtCamera: () => void; previewReady: boolean; previewEye: () => number | null }) {
  const { selected, selection } = editor;
  const update = (patch: Partial<ScanExperience>) => editor.commit({ ...experience, ...patch });
  const updateFloor = (patch: Partial<Omit<ScanFloor, "id">>) => editor.commit(editor.put(experience, patch));
  const area = editor.here.walkable;
  const st = editor.selectedStairs;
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
      <p className="text-sm">{area.length} corners{editor.vertex !== null ? ` · corner ${editor.vertex + 1} selected (Delete removes it)` : ""}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={onAddCornerAtCamera} disabled={!previewReady}>Add corner at camera</Button>
        <Button size="sm" variant="ghost" disabled={!area.length} onClick={() => updateFloor({ walkable: area.slice(0, -1) })}>Remove last</Button>
        <Button size="sm" variant="ghost" disabled={!area.length} onClick={() => updateFloor({ walkable: [] })}>Clear</Button>
      </div>
    </section>}

    {st && <section className="grid gap-3 rounded-xl border p-3" aria-label="Selected stairs">
      <p className="text-[11px] font-bold uppercase tracking-[.12em] text-muted-foreground">Selected · Stairs</p>
      <div className="grid gap-1"><Label htmlFor="st-name" className="text-xs text-muted-foreground">Name</Label>
        <Input id="st-name" maxLength={80} value={st.label} className="h-9" onChange={(e) => editor.patchStairs(st.id, { label: e.target.value }, "live")} onBlur={(e) => { if (!e.target.value.trim()) editor.patchStairs(st.id, { label: "Stairs" }); }} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        {(["from", "to"] as const).map((end) => <div key={end} className="grid gap-1"><Label htmlFor={`st-${end}`} className="text-xs text-muted-foreground">{end === "from" ? "Bottom floor" : "Top floor"}</Label>
          <select id={`st-${end}`} value={st[end]} onChange={(e) => editor.patchStairs(st.id, { [end]: e.target.value })} className="h-9 rounded-md border bg-background px-2 text-sm">
            {editor.floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select></div>)}
        <NumberField id="st-w" label="Width (m)" min={0.3} value={st.size[0]} onCommit={(n) => editor.patchStairs(st.id, { size: [n, st.size[1]] })} />
        <NumberField id="st-l" label="Length (m)" min={0.3} value={st.size[1]} onCommit={(n) => editor.patchStairs(st.id, { size: [st.size[0], n] })} />
        <NumberField id="st-x" label="Centre X" value={st.center[0]} onCommit={(n) => editor.patchStairs(st.id, { center: [n, st.center[1]] })} />
        <NumberField id="st-z" label="Centre Z" value={st.center[1]} onCommit={(n) => editor.patchStairs(st.id, { center: [st.center[0], n] })} />
        <NumberField id="st-a" label="Rotation (°)" step={5} value={st.angle} onCommit={(n) => editor.patchStairs(st.id, { angle: ((n % 360) + 360) % 360 })} />
        <div className="grid content-end"><Button size="sm" variant="outline" onClick={() => editor.patchStairs(st.id, { angle: (st.angle + 180) % 360 })}>Flip direction</Button></div>
      </div>
      <p className="text-xs text-muted-foreground">The arrow points up the stairs. Visitors get on at either end only, rise smoothly from {fmt(editor.floors.find((f) => f.id === st.from)?.floorY ?? 0)} m to {fmt(editor.floors.find((f) => f.id === st.to)?.floorY ?? 0)} m, and step off onto the other floor. Line the top edge up with the upper floor's boundary.</p>
      {st.from === st.to && <p role="alert" className="text-xs text-destructive">Pick two different floors.</p>}
      <Button size="sm" variant="ghost" className="w-fit text-destructive" onClick={() => editor.removeStairs(st.id)}><Trash2 /> Delete stairs</Button>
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
      <p className="text-[11px] font-bold uppercase tracking-[.12em] text-muted-foreground">{editor.here.name} · shapes</p>
      <button type="button" onClick={() => { editor.setTool("select"); editor.setSelection({ target: "boundary" }); editor.setVertex(null); }} className={cn("flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm hover:bg-muted", selection?.target === "boundary" && "bg-accent font-semibold")}>
        <span className="size-3 shrink-0 rounded-[3px] bg-[#185FA5]" /><span className="flex-1">Boundary</span><span className="font-mono text-[11px] text-muted-foreground">{area.length} points</span>
      </button>
      {editor.stairs.filter((x) => x.from === editor.here.id || x.to === editor.here.id).map((x) => <div key={x.id} className={cn("flex items-center gap-1 rounded-lg hover:bg-muted", st?.id === x.id && "bg-accent")}>
        <button type="button" onClick={() => { editor.setTool("select"); editor.setSelection({ target: "stairs", id: x.id }); editor.setVertex(null); }} className={cn("flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left text-sm", st?.id === x.id && "font-semibold")}>
          <span className="size-3 shrink-0 rounded-[3px] bg-[#1F7A4D]" /><span className="min-w-0 flex-1 truncate">{x.label}</span><span className="font-mono text-[11px] text-muted-foreground">{fmt(x.size[0])} × {fmt(x.size[1])} m</span>
        </button>
        <Button variant="ghost" size="icon-sm" aria-label={`Delete ${x.label}`} onClick={() => editor.removeStairs(x.id)}><Trash2 /></Button>
      </div>)}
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
        <div className="grid gap-1"><Label htmlFor="floor-name" className="text-xs text-muted-foreground">Floor name</Label>
          <Input id="floor-name" maxLength={40} value={editor.here.name} className="h-9" onChange={(e) => editor.commit(editor.put(experience, { name: e.target.value }))} onBlur={(e) => { if (!e.target.value.trim()) updateFloor({ name: editor.floorIndex === 0 ? "Ground" : `Floor ${editor.floorIndex + 1}` }); }} />
        </div>
        <NumberField id="floor-y" label="Floor height (Y, m)" step={0.02} value={editor.floorY} onCommit={(n) => updateFloor({ floorY: n })} />
        <NumberField id="slice-h" label="Top-down slice (m)" step={0.1} min={0.3} max={6} value={editor.sliceHeight} onCommit={editor.setSliceHeight} />
      </div>
      <p className="-mt-1 text-xs text-muted-foreground">Raise or lower the floor until the drawn lines sit on the real floor in 3D. Lower the slice if the ceiling still covers the top-down view.</p>
      <div className="flex flex-wrap gap-2">
        {experience.start && editor.floorIndex === 0 && <Button size="sm" variant="outline" onClick={() => update({ floorY: round(experience.start!.position[1] - 1.5) })}>Floor = entrance eye height − 1.5 m</Button>}
        {editor.floorIndex > 0 && editor.camera && <Button size="sm" variant="outline" onClick={() => { const at = previewEye(); if (at !== null) updateFloor({ floorY: round(at - eyeHeight(experience)) }); }}>Floor = camera height − eye height</Button>}
        {editor.floorIndex > 0 && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => editor.removeFloor(editor.floorIndex)}><Trash2 /> Delete {editor.here.name}</Button>}
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editor.snap} onChange={(e) => editor.setSnap(e.target.checked)} /> Snap to 90° and to existing points</label>
      {editor.clearance !== null && editor.camera && <p className="text-sm">Your camera is {insideWalkable(editor.camera, area) ? editor.clearance >= 0 ? `inside, ${fmt(editor.clearance)} m of room` : "inside, but too close to a wall or obstacle" : "outside the boundary"}.</p>}
    </section>
  </div>;
}
