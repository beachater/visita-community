import { cleanMarkers, MAX_MARKERS, MAX_MARKER_HEIGHT, markerError, type ScanMarker } from "./scan-markers";

export type Point2 = [number, number]; // X, Z in the oriented scan
export type Vec3 = [number, number, number];

export interface ScanPose {
  position: Vec3;
  rotation: Vec3; // PlayCanvas Euler degrees: pitch, yaw, roll
}

export interface ScanStop {
  id: string;
  label: string;
  pose: ScanPose;
  /** The floor this stop is on (missing means the ground floor). */
  floorId?: string;
}

/** Something visitors can't walk into: a table, a counter, a partition. */
export type ScanObstacle =
  | { id: string; kind: "box"; label: string; center: Point2; size: Point2; angle: number; padding: number }
  | { id: string; kind: "shape"; label: string; points: Point2[]; padding: number }
  | { id: string; kind: "line"; label: string; points: Point2[] };

export interface ScanExperience {
  rotation: Vec3; // transform applied to the .sog entity
  start: ScanPose | null;
  walkable: Point2[];
  stops: ScanStop[];
  /** Places inside the walkable area visitors stop at (optional; older setups have none). */
  obstacles?: ScanObstacle[];
  /** How far visitors stay from walls and obstacles, in metres. Missing means 0 (older setups). */
  bodyRadius?: number;
  /** Floor level (Y) of the ground floor, which the admin editor draws on. */
  floorY?: number;
  /** The ground floor's name (default "Ground"). */
  floorName?: string;
  /** Floors above (or below) the ground floor, each with its own walking area. */
  floors?: ScanFloor[];
  /** Stairs linking two floors. */
  stairs?: ScanStairs[];
  /** Pins at outlets, the restroom and other spots (scan-markers.ts). */
  markers?: ScanMarker[];
}

/** One floor of a scan. The ground floor lives in the experience's top-level fields. */
export interface ScanFloor {
  id: string;
  name: string;
  floorY: number;
  walkable: Point2[];
  obstacles: ScanObstacle[];
}

/**
 * A flight of stairs: a rectangle on the floor plan. Its local -Z edge (the
 * "bottom") meets the `from` floor and its +Z edge (the "top") the `to` floor.
 */
export interface ScanStairs {
  id: string;
  label: string;
  from: string;
  to: string;
  center: Point2;
  size: Point2; // width (across), length (up the stairs)
  angle: number;
}

export const GROUND_FLOOR = "ground";
export const MAX_FLOORS = 6;

export const MAX_BODY_RADIUS = 0.6;
export const MAX_OBSTACLES = 100;

export const emptyScanExperience = (): ScanExperience => ({
  rotation: [180, 0, 0],
  start: null,
  walkable: [],
  stops: [],
});

/** Keep saved camera yaw within one turn for PlayCanvas pose interpolation. */
export function normalizeScanPose(value: ScanPose): ScanPose {
  const yaw = ((value.rotation[1] % 360) + 360) % 360;
  return {
    position: [...value.position],
    rotation: [value.rotation[0], yaw > 180 ? yaw - 360 : yaw, value.rotation[2]],
  };
}

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const vec = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every(finite);
const pose = (v: unknown): v is ScanPose => Boolean(v && typeof v === "object" && vec((v as ScanPose).position, 3) && vec((v as ScanPose).rotation, 3));
const turn = (a: Point2, b: Point2, c: Point2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const crosses = (a: Point2, b: Point2, c: Point2, d: Point2) => {
  const abC = turn(a, b, c), abD = turn(a, b, d);
  const cdA = turn(c, d, a), cdB = turn(c, d, b);
  return abC * abD < 0 && cdA * cdB < 0;
};

export function insideWalkable([x, z]: Point2, polygon: Point2[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, zi] = polygon[i]!;
    const [xj, zj] = polygon[j]!;
    const cross = (zj - zi) * (x - xi) - (xj - xi) * (z - zi);
    if (Math.abs(cross) < 1e-7 && x >= Math.min(xi, xj) - 1e-7 && x <= Math.max(xi, xj) + 1e-7 && z >= Math.min(zi, zj) - 1e-7 && z <= Math.max(zi, zj) + 1e-7) return true;
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Constrain a small walking step and let the visitor slide along a boundary. */
export function constrainWalkStep(from: Point2, to: Point2, polygon: Point2[]): Point2 {
  if (polygon.length < 3 || !insideWalkable(from, polygon)) return from;
  const clear = (end: Point2) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(end[0] - from[0], end[1] - from[1]) / 0.1));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (!insideWalkable([from[0] + (end[0] - from[0]) * t, from[1] + (end[1] - from[1]) * t], polygon)) return false;
    }
    return true;
  };
  if (clear(to)) return to;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 20; i++) {
    const mid = (low + high) / 2;
    const candidate: Point2 = [from[0] + (to[0] - from[0]) * mid, from[1] + (to[1] - from[1]) * mid];
    if (clear(candidate)) low = mid;
    else high = mid;
  }
  const hit: Point2 = [from[0] + (to[0] - from[0]) * low, from[1] + (to[1] - from[1]) * low];
  // Project the remaining motion onto the wall actually reached. World-axis
  // fallbacks make diagonal walking veer toward X or Z at angled walls.
  let best = hit;
  let bestDistance = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const lengthSq = dx * dx + dz * dz;
    if (lengthSq < 1e-10) continue;
    const t = Math.max(0, Math.min(1, ((hit[0] - a[0]) * dx + (hit[1] - a[1]) * dz) / lengthSq));
    const edgePoint: Point2 = [a[0] + t * dx, a[1] + t * dz];
    if (Math.hypot(hit[0] - edgePoint[0], hit[1] - edgePoint[1]) > 0.001) continue;
    const remaining = ((to[0] - hit[0]) * dx + (to[1] - hit[1]) * dz) / lengthSq;
    const endT = Math.max(0, Math.min(1, t + remaining));
    const end: Point2 = [a[0] + endT * dx, a[1] + endT * dz];
    const distance = Math.hypot(end[0] - hit[0], end[1] - hit[1]);
    if (distance > bestDistance && clear(end)) { best = end; bestDistance = distance; }
  }
  return best;
}

/** The corners of an obstacle in the floor plane (a line has two). */
export function obstaclePoints(o: ScanObstacle): Point2[] {
  if (o.kind !== "box") return o.points;
  const [cx, cz] = o.center;
  const hw = o.size[0] / 2, hd = o.size[1] / 2;
  const c = Math.cos((o.angle * Math.PI) / 180), s = Math.sin((o.angle * Math.PI) / 180);
  return ([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] as Point2[]).map(([x, z]) => [cx + x * c - z * s, cz + x * s + z * c]);
}

export interface WalkWorld {
  walkable: Point2[];
  obstacles: ScanObstacle[];
  bodyRadius: number;
}

export function walkWorld(value: Pick<ScanExperience, "walkable" | "obstacles" | "bodyRadius"> | null | undefined): WalkWorld {
  return { walkable: value?.walkable ?? [], obstacles: value?.obstacles ?? [], bodyRadius: Math.max(0, Math.min(MAX_BODY_RADIUS, value?.bodyRadius ?? 0)) };
}

function segmentDistance(p: Point2, a: Point2, b: Point2): number {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / lengthSq));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dz));
}

function edgeDistance(p: Point2, polygon: Point2[], closed = true): number {
  let best = Infinity;
  const n = closed ? polygon.length : polygon.length - 1;
  for (let i = 0; i < n; i++) best = Math.min(best, segmentDistance(p, polygon[i]!, polygon[(i + 1) % polygon.length]!));
  return best;
}

/**
 * How much room a visitor at p has, in metres: negative when they're too close
 * to a wall, inside an obstacle or touching a barrier.
 */
export function walkClearance(p: Point2, world: WalkWorld): number {
  const r = world.bodyRadius;
  let clearance = Infinity;
  if (world.walkable.length >= 3) {
    const d = edgeDistance(p, world.walkable);
    clearance = insideWalkable(p, world.walkable) ? d - r : -d - r;
  }
  for (const o of world.obstacles) {
    const points = obstaclePoints(o);
    // Lines are 2 cm thick at least, so a step can never land exactly on one and pass.
    if (o.kind === "line") { if (points.length >= 2) clearance = Math.min(clearance, edgeDistance(p, points, false) - Math.max(r, 0.02)); continue; }
    if (points.length < 3) continue;
    const d = edgeDistance(p, points);
    const margin = r + Math.max(0, o.padding);
    clearance = Math.min(clearance, insideWalkable(p, points) ? -d - margin : d - margin);
  }
  return clearance;
}

function crossesAny(a: Point2, b: Point2, world: WalkWorld): boolean {
  const test = (points: Point2[], closed: boolean) => {
    const n = closed ? points.length : points.length - 1;
    for (let i = 0; i < n; i++) if (crosses(a, b, points[i]!, points[(i + 1) % points.length]!)) return true;
    return false;
  };
  if (world.walkable.length >= 3 && test(world.walkable, true)) return true;
  return world.obstacles.some((o) => { const points = obstaclePoints(o); return o.kind === "line" ? test(points, false) : points.length >= 3 && test(points, true); });
}

/**
 * Constrain a small walking step: keep the visitor's body inside the walkable
 * area, out of obstacles and off barrier lines, and slide along whatever they
 * meet. A visitor who starts somewhere too tight (an older start view close to
 * a wall) can still move, as long as each step doesn't make it tighter.
 */
export function constrainWalk(from: Point2, to: Point2, world: WalkWorld): Point2 {
  if (world.walkable.length < 3) return to;
  if (!world.obstacles.length && world.bodyRadius === 0) return constrainWalkStep(from, to, world.walkable);
  const start = walkClearance(from, world);
  const ok = (p: Point2) => { const c = walkClearance(p, world); return c >= 0 || (start < 0 && c >= start - 1e-9); };
  const clear = (a: Point2, b: Point2) => {
    if (crossesAny(a, b, world)) return false;
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.04));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (!ok([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])) return false;
    }
    return true;
  };
  const furthest = (a: Point2, b: Point2): Point2 => {
    if (clear(a, b)) return b;
    let low = 0, high = 1;
    for (let i = 0; i < 16; i++) {
      const mid = (low + high) / 2;
      if (clear(a, [a[0] + (b[0] - a[0]) * mid, a[1] + (b[1] - a[1]) * mid])) low = mid; else high = mid;
    }
    return [a[0] + (b[0] - a[0]) * low, a[1] + (b[1] - a[1]) * low];
  };
  const hit = furthest(from, to);
  if (hit === to) return to;
  // Slide the rest of the way along whatever stopped us: the direction in
  // which clearance stays the same. Round corners fall out of the distance.
  const e = 0.005;
  const gx = walkClearance([hit[0] + e, hit[1]], world) - walkClearance([hit[0] - e, hit[1]], world);
  const gz = walkClearance([hit[0], hit[1] + e], world) - walkClearance([hit[0], hit[1] - e], world);
  const g = Math.hypot(gx, gz);
  if (g < 1e-9) return hit;
  const tx = -gz / g, tz = gx / g;
  const rest = (to[0] - hit[0]) * tx + (to[1] - hit[1]) * tz;
  if (Math.abs(rest) < 1e-6) return hit;
  return furthest(hit, [hit[0] + tx * rest, hit[1] + tz * rest]);
}

function obstacleError(o: ScanObstacle): string | null {
  const name = typeof o.label === "string" && o.label.trim() ? o.label.trim() : "An obstacle";
  if (!o.id || typeof o.label !== "string" || o.label.length > 80) return "Each obstacle needs a name of 80 characters or fewer.";
  if (o.kind === "box") {
    if (!vec(o.center, 2) || !vec(o.size, 2) || !finite(o.angle) || !finite(o.padding)) return `“${name}” has invalid numbers.`;
    if (o.size[0] < 0.05 || o.size[1] < 0.05) return `“${name}” is too small.`;
  } else if (o.kind === "shape") {
    if (!Array.isArray(o.points) || o.points.length < 3 || o.points.some((p) => !vec(p, 2)) || !finite(o.padding)) return `“${name}” needs at least three corners.`;
  } else if (o.kind === "line") {
    if (!Array.isArray(o.points) || o.points.length < 2 || o.points.some((p) => !vec(p, 2))) return `“${name}” needs two ends.`;
  } else return "Unknown obstacle type.";
  if (o.kind !== "line" && (o.padding < 0 || o.padding > 1)) return `“${name}” padding must be between 0 and 1 m.`;
  return null;
}

/** The ground floor's level: saved, or a guess 1.5 m below the entrance view. */
export function groundFloorY(value: Pick<ScanExperience, "floorY" | "start">): number {
  return value.floorY ?? (value.start ? Math.round((value.start.position[1] - 1.5) * 1000) / 1000 : 0);
}

/** Every floor, ground first. */
export function scanFloors(value: ScanExperience): ScanFloor[] {
  return [
    { id: GROUND_FLOOR, name: value.floorName?.trim() || "Ground", floorY: groundFloorY(value), walkable: value.walkable, obstacles: value.obstacles ?? [] },
    ...(value.floors ?? []),
  ];
}

/** Change one floor (by index, ground is 0) and return the new experience. */
export function setScanFloor(value: ScanExperience, index: number, patch: Partial<Omit<ScanFloor, "id">>): ScanExperience {
  if (index === 0) {
    const next = { ...value };
    if (patch.walkable) next.walkable = patch.walkable;
    if (patch.obstacles) next.obstacles = patch.obstacles;
    if (patch.floorY !== undefined) next.floorY = patch.floorY;
    if (patch.name !== undefined) next.floorName = patch.name;
    return next;
  }
  return { ...value, floors: (value.floors ?? []).map((f, i) => i === index - 1 ? { ...f, ...patch } : f) };
}

/** Eye height above the floor, from the entrance view. */
export function eyeHeight(value: ScanExperience): number {
  return value.start ? value.start.position[1] - groundFloorY(value) : 1.5;
}

/** The corners of a flight of stairs, bottom edge first: bottom-left, bottom-right, top-right, top-left. */
export function stairsPoints(s: ScanStairs): Point2[] {
  return obstaclePoints({ id: s.id, kind: "box", label: s.label, center: s.center, size: s.size, angle: s.angle, padding: 0 });
}

function toLocal(s: ScanStairs, p: Point2): Point2 {
  const c = Math.cos((s.angle * Math.PI) / 180), sn = Math.sin((s.angle * Math.PI) / 180);
  const dx = p[0] - s.center[0], dz = p[1] - s.center[1];
  return [dx * c + dz * sn, -dx * sn + dz * c];
}

function toWorld(s: ScanStairs, [x, z]: Point2): Point2 {
  const c = Math.cos((s.angle * Math.PI) / 180), sn = Math.sin((s.angle * Math.PI) / 180);
  return [s.center[0] + x * c - z * sn, s.center[1] + x * sn + z * c];
}

export interface WalkScene {
  floors: { id: string; floorY: number; world: WalkWorld }[];
  stairs: ScanStairs[];
  eye: number;
  bodyRadius: number;
}

export interface WalkState {
  floor: number;
  stairs: string | null;
}

/** Everything a visitor's walking needs, for every floor. */
export function walkScene(value: ScanExperience | null | undefined): WalkScene {
  if (!value) return { floors: [{ id: GROUND_FLOOR, floorY: 0, world: walkWorld(null) }], stairs: [], eye: 1.5, bodyRadius: 0 };
  const base = walkWorld(value);
  const floors = scanFloors(value);
  const ids = new Set(floors.map((f) => f.id));
  const stairs = (value.stairs ?? []).filter((s) => ids.has(s.from) && ids.has(s.to) && s.from !== s.to);
  return {
    floors: floors.map((f) => ({
      id: f.id,
      floorY: f.floorY,
      // A flight of stairs is solid from the side: visitors only get on at either end.
      world: { walkable: f.walkable, bodyRadius: base.bodyRadius, obstacles: [
        ...f.obstacles,
        ...stairs.filter((s) => s.from === f.id || s.to === f.id).map((s) => ({ id: s.id, kind: "box" as const, label: s.label, center: s.center, size: s.size, angle: s.angle, padding: 0 })),
      ] },
    })),
    stairs,
    eye: eyeHeight(value),
    bodyRadius: base.bodyRadius,
  };
}

const multiFloor = (scene: WalkScene) => scene.floors.length > 1 || scene.stairs.length > 0;

/** The floor whose eye height is nearest y. */
export function floorAtHeight(scene: WalkScene, y: number): number {
  let best = 0;
  scene.floors.forEach((f, i) => { if (Math.abs(f.floorY + scene.eye - y) < Math.abs(scene.floors[best]!.floorY + scene.eye - y)) best = i; });
  return best;
}

/** Re-derive the walking state after the camera was moved directly (a tour stop or a floor jump). */
export function syncWalkState(state: WalkState, position: Vec3, scene: WalkScene): WalkState {
  if (state.stairs) {
    const s = scene.stairs.find((x) => x.id === state.stairs);
    if (s) {
      const [lx, lz] = toLocal(s, [position[0], position[2]]);
      const low = Math.min(...[s.from, s.to].map((id) => scene.floors.find((f) => f.id === id)!.floorY)) + scene.eye - 0.2;
      const high = Math.max(...[s.from, s.to].map((id) => scene.floors.find((f) => f.id === id)!.floorY)) + scene.eye + 0.2;
      if (Math.abs(lx) <= s.size[0] / 2 + 0.05 && Math.abs(lz) <= s.size[1] / 2 + 0.05 && position[1] >= low && position[1] <= high) return state;
    }
  }
  return { floor: floorAtHeight(scene, position[1]), stairs: null };
}

/**
 * One walking step across floors. On a floor, the usual limits apply and a
 * visitor walking into either end of a flight of stairs steps onto it; on the
 * stairs they stay between its sides, rise or fall with it, and step off at
 * the other end onto that floor. y is null for a single-floor scan, where
 * height never changes (as before floors existed).
 */
export function walkSceneStep(state: WalkState, from: Point2, to: Point2, scene: WalkScene): { state: WalkState; at: Point2; y: number | null } {
  if (!multiFloor(scene)) return { state, at: constrainWalk(from, to, scene.floors[0]!.world), y: null };
  const floorIndex = (id: string) => Math.max(0, scene.floors.findIndex((f) => f.id === id));
  const r = scene.bodyRadius;
  if (state.stairs) {
    const s = scene.stairs.find((x) => x.id === state.stairs);
    if (s) {
      const [w, d] = s.size;
      const side = Math.max(0, Math.min(r, w / 2 - 0.05));
      const [lxRaw, lz] = toLocal(s, to);
      const lx = Math.max(-w / 2 + side, Math.min(w / 2 - side, lxRaw));
      const bottom = scene.floors[floorIndex(s.from)]!, top = scene.floors[floorIndex(s.to)]!;
      if (lz < -d / 2) return { state: { floor: floorIndex(s.from), stairs: null }, at: toWorld(s, [lx, -d / 2 - r - 0.05]), y: bottom.floorY + scene.eye };
      if (lz > d / 2) return { state: { floor: floorIndex(s.to), stairs: null }, at: toWorld(s, [lx, d / 2 + r + 0.05]), y: top.floorY + scene.eye };
      const t = (lz + d / 2) / d;
      return { state, at: toWorld(s, [lx, lz]), y: bottom.floorY + (top.floorY - bottom.floorY) * t + scene.eye };
    }
    state = { floor: state.floor, stairs: null };
  }
  const floor = scene.floors[state.floor] ?? scene.floors[0]!;
  for (const s of scene.stairs) {
    const end = s.from === floor.id ? -1 : s.to === floor.id ? 1 : 0;
    if (!end) continue;
    const [w, d] = s.size;
    const [fx, fz] = toLocal(s, from);
    const [tx, tz] = toLocal(s, to);
    // How far outside the stairs' end edge the visitor stands (0 = on the edge).
    const outside = end < 0 ? -d / 2 - fz : fz - d / 2;
    const inward = end < 0 ? tz > fz : tz < fz;
    if (inward && Math.abs(fx) <= w / 2 && outside >= -0.05 && outside <= r + 0.35) {
      const side = Math.max(0, Math.min(r, w / 2 - 0.05));
      const lx = Math.max(-w / 2 + side, Math.min(w / 2 - side, tx));
      return { state: { floor: state.floor, stairs: s.id }, at: toWorld(s, [lx, end * (d / 2 - 0.02)]), y: floor.floorY + scene.eye };
    }
  }
  return { state, at: constrainWalk(from, to, floor.world), y: floor.floorY + scene.eye };
}

/** Where a visitor lands when they jump to a floor: its first tour stop, the top or bottom of its stairs, or its middle. */
export function floorEntry(value: ScanExperience, index: number): ScanPose | null {
  const floors = scanFloors(value);
  const floor = floors[index];
  if (!floor || !value.start) return null;
  if (index === 0) return value.start;
  const y = floor.floorY + eyeHeight(value);
  const stop = value.stops.find((x) => x.floorId === floor.id);
  if (stop) return stop.pose;
  const s = (value.stairs ?? []).find((x) => x.to === floor.id || x.from === floor.id);
  if (s) {
    const end = s.to === floor.id ? 1 : -1;
    const at = toWorld(s, [0, end * (s.size[1] / 2 + 0.8)]);
    // Face away from the stairs. PlayCanvas yaw 0 looks along -Z.
    const away = toWorld(s, [0, end * (s.size[1] / 2 + 2)]);
    const yaw = (Math.atan2(-(away[0] - at[0]), -(away[1] - at[1])) * 180) / Math.PI;
    return { position: [at[0], y, at[1]], rotation: [0, yaw, 0] };
  }
  if (floor.walkable.length < 3) return null;
  const cx = floor.walkable.reduce((n, p) => n + p[0], 0) / floor.walkable.length;
  const cz = floor.walkable.reduce((n, p) => n + p[1], 0) / floor.walkable.length;
  return { position: [cx, y, cz], rotation: [0, value.start.rotation[1], 0] };
}

function polygonError(points: Point2[], name: string): string | null {
  if (points.length < 3 || points.some((p) => !vec(p, 2))) return `Add at least three corners to the ${name} boundary.`;
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!, b = points[(i + 1) % points.length]!;
    area += a[0] * b[1] - b[0] * a[1];
  }
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 2; j < points.length; j++) {
      if (i === 0 && j === points.length - 1) continue;
      if (crosses(points[i]!, points[(i + 1) % points.length]!, points[j]!, points[(j + 1) % points.length]!)) return `The ${name} boundary crosses itself. Reorder its corners.`;
    }
  }
  if (Math.abs(area) < 0.01) return `The ${name} boundary is too small.`;
  return null;
}

function floorsError(value: ScanExperience): string | null {
  if (value.floorName !== undefined && (typeof value.floorName !== "string" || value.floorName.length > 40)) return "Floor names must be 40 characters or fewer.";
  if (value.floors !== undefined) {
    if (!Array.isArray(value.floors) || value.floors.length > MAX_FLOORS - 1) return `Keep it to ${MAX_FLOORS} floors or fewer.`;
    const seen = new Set([GROUND_FLOOR]);
    for (const f of value.floors) {
      if (!f || typeof f.id !== "string" || !f.id || seen.has(f.id)) return "Each floor needs its own id.";
      seen.add(f.id);
      if (typeof f.name !== "string" || !f.name.trim() || f.name.length > 40) return "Each floor needs a name of 40 characters or fewer.";
      if (!finite(f.floorY)) return `Set a valid height for “${f.name}”.`;
      if (!Array.isArray(f.walkable) || !Array.isArray(f.obstacles)) return `“${f.name}” is invalid.`;
      const issue = polygonError(f.walkable, `“${f.name}”`);
      if (issue) return issue;
      if (f.obstacles.length > MAX_OBSTACLES) return `Keep “${f.name}” to ${MAX_OBSTACLES} obstacles or fewer.`;
      for (const o of f.obstacles) { const bad = obstacleError(o); if (bad) return bad; }
    }
  }
  if (value.stairs !== undefined) {
    if (!Array.isArray(value.stairs) || value.stairs.length > 20) return "Keep it to 20 flights of stairs or fewer.";
    const ids = new Set(scanFloors(value).map((f) => f.id));
    for (const st of value.stairs) {
      const name = typeof st?.label === "string" && st.label.trim() ? st.label.trim() : "Stairs";
      if (!st || !st.id || typeof st.label !== "string" || st.label.length > 80) return "Each flight of stairs needs a name of 80 characters or fewer.";
      if (!ids.has(st.from) || !ids.has(st.to) || st.from === st.to) return `“${name}” must link two different floors.`;
      if (!vec(st.center, 2) || !vec(st.size, 2) || !finite(st.angle)) return `“${name}” has invalid numbers.`;
      if (st.size[0] < 0.3 || st.size[1] < 0.3) return `“${name}” is too small.`;
    }
  }
  return null;
}

export function scanExperienceError(value: ScanExperience): string | null {
  if (!vec(value.rotation, 3)) return "Set a valid scan orientation.";
  if (!pose(value.start)) return "Set the starting view.";
  if (value.walkable.length < 3 || value.walkable.some((p) => !vec(p, 2))) return "Add at least three walkable-area corners.";
  let area = 0;
  for (let i = 0; i < value.walkable.length; i++) {
    const a = value.walkable[i]!;
    const b = value.walkable[(i + 1) % value.walkable.length]!;
    area += a[0] * b[1] - b[0] * a[1];
  }
  for (let i = 0; i < value.walkable.length; i++) {
    for (let j = i + 2; j < value.walkable.length; j++) {
      if (i === 0 && j === value.walkable.length - 1) continue;
      if (crosses(value.walkable[i]!, value.walkable[(i + 1) % value.walkable.length]!, value.walkable[j]!, value.walkable[(j + 1) % value.walkable.length]!)) return "The walkable area crosses itself. Reorder its corners.";
    }
  }
  if (Math.abs(area) < 0.01) return "The walkable area is too small.";
  if (!insideWalkable([value.start.position[0], value.start.position[2]], value.walkable)) return "The starting view is outside the walkable area.";
  if (value.bodyRadius !== undefined && (!finite(value.bodyRadius) || value.bodyRadius < 0 || value.bodyRadius > MAX_BODY_RADIUS)) return `Body radius must be between 0 and ${MAX_BODY_RADIUS} m.`;
  if (value.floorY !== undefined && !finite(value.floorY)) return "Set a valid floor height.";
  if (value.obstacles !== undefined) {
    if (!Array.isArray(value.obstacles)) return "Obstacles are invalid.";
    if (value.obstacles.length > MAX_OBSTACLES) return `Keep it to ${MAX_OBSTACLES} obstacles or fewer.`;
    for (const o of value.obstacles) { const issue = obstacleError(o); if (issue) return issue; }
    const startAt: Point2 = [value.start.position[0], value.start.position[2]];
    const inside = value.obstacles.find((o) => o.kind !== "line" && insideWalkable(startAt, obstaclePoints(o)));
    if (inside) return `The starting view is inside “${inside.label}”.`;
  }
  if (value.stops.length > 20) return "Keep the tour to 20 stops or fewer.";
  const floorIssue = floorsError(value);
  if (floorIssue) return floorIssue;
  const floors = scanFloors(value);
  if (value.markers !== undefined) {
    if (!Array.isArray(value.markers)) return "Markers are invalid.";
    if (value.markers.length > MAX_MARKERS) return `Keep it to ${MAX_MARKERS} markers or fewer.`;
    for (const m of value.markers) {
      const issue = markerError(m);
      if (issue) return issue;
      const floor = floors.find((f) => f.id === (m.floorId ?? GROUND_FLOOR));
      if (!floor) return `“${m.label}” is on a floor that no longer exists.`;
      const up = m.position[1] - floor.floorY;
      if (up < -0.05 || up > MAX_MARKER_HEIGHT) return `“${m.label}” must be between the floor and ${MAX_MARKER_HEIGHT} m above it.`;
    }
  }
  const eye = eyeHeight(value);
  for (const stop of value.stops) {
    if (!stop.id || !stop.label.trim() || stop.label.length > 80 || !pose(stop.pose)) return "Each stop needs a name and a valid view.";
    const floor = floors.find((f) => f.id === (stop.floorId ?? GROUND_FLOOR));
    if (!floor) return `“${stop.label}” is on a floor that no longer exists.`;
    if (Math.abs(stop.pose.position[1] - (floor.floorY + eye)) > 0.15) return floors.length > 1 ? `“${stop.label}” needs the eye height of ${floor.name}.` : `“${stop.label}” needs the same eye height as the start view.`;
    if (!insideWalkable([stop.pose.position[0], stop.pose.position[2]], floor.walkable)) return `“${stop.label}” is outside the walkable area.`;
  }
  return null;
}

export function parseScanExperience(raw: unknown): ScanExperience | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Partial<ScanExperience>;
  if (!vec(data.rotation, 3) || !pose(data.start) || !Array.isArray(data.walkable) || !Array.isArray(data.stops)) return null;
  // A malformed marker is dropped rather than hiding the whole walkthrough.
  let value = data as ScanExperience;
  if (value.markers !== undefined) {
    const floorIds = (Array.isArray(value.floors) ? [GROUND_FLOOR, ...value.floors.map((f) => f?.id)] : [GROUND_FLOOR]).filter((id): id is string => typeof id === "string");
    value = { ...value, markers: cleanMarkers(value.markers, floorIds) };
  }
  return scanExperienceError(value) ? null : value;
}
