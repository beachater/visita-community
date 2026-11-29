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
  /** Floor level (Y) the admin editor draws on. */
  floorY?: number;
}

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
  for (const stop of value.stops) {
    if (!stop.id || !stop.label.trim() || stop.label.length > 80 || !pose(stop.pose)) return "Each stop needs a name and a valid view.";
    if (Math.abs(stop.pose.position[1] - value.start.position[1]) > 0.15) return `“${stop.label}” needs the same eye height as the start view.`;
    if (!insideWalkable([stop.pose.position[0], stop.pose.position[2]], value.walkable)) return `“${stop.label}” is outside the walkable area.`;
  }
  return null;
}

export function parseScanExperience(raw: unknown): ScanExperience | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Partial<ScanExperience>;
  if (!vec(data.rotation, 3) || !pose(data.start) || !Array.isArray(data.walkable) || !Array.isArray(data.stops)) return null;
  const value = data as ScanExperience;
  return scanExperienceError(value) ? null : value;
}
