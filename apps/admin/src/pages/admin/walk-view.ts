import type { Point2, Vec3 } from "@visita/shared-types";

/** A snapshot of the preview camera, enough to draw on the floor and click on it. */
export interface CameraView {
  width: number;
  height: number;
  position: Vec3;
  right: Vec3;
  up: Vec3;
  back: Vec3; // the camera looks along -back
  fov: number; // vertical, degrees
  ortho: boolean;
  orthoHeight: number; // half the visible height in metres
  near: number;
  floorY: number;
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const focal = (v: CameraView) => v.height / 2 / Math.tan((v.fov * Math.PI) / 360);

/** World → camera space (x right, y up, z toward the viewer). */
function toCamera(v: CameraView, p: Vec3): Vec3 {
  const d: Vec3 = [p[0] - v.position[0], p[1] - v.position[1], p[2] - v.position[2]];
  return [dot(d, v.right), dot(d, v.up), dot(d, v.back)];
}

function screen(v: CameraView, c: Vec3): Point2 {
  if (v.ortho) {
    const k = v.height / 2 / v.orthoHeight;
    return [v.width / 2 + c[0] * k, v.height / 2 - c[1] * k];
  }
  const f = focal(v);
  return [v.width / 2 + (c[0] / -c[2]) * f, v.height / 2 - (c[1] / -c[2]) * f];
}

const limit = (v: CameraView) => -(v.near + 0.01);

/** Any point (a marker floating above the floor) on screen, or null when it's behind the camera. */
export function projectPoint(v: CameraView, p: Vec3): Point2 | null {
  const c = toCamera(v, p);
  if (!v.ortho && c[2] > limit(v)) return null;
  return screen(v, c);
}

/** A floor point on screen, or null when it's behind the camera. */
export function projectFloor(v: CameraView, p: Point2): Point2 | null {
  const c = toCamera(v, [p[0], v.floorY, p[1]]);
  if (!v.ortho && c[2] > limit(v)) return null;
  return screen(v, c);
}

function clipToFront(v: CameraView, points: Vec3[], closed: boolean): Vec3[][] {
  if (v.ortho) return [points];
  const z = limit(v);
  const inside = (c: Vec3) => c[2] <= z;
  const cut = (a: Vec3, b: Vec3): Vec3 => { const t = (z - a[2]) / (b[2] - a[2]); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z]; };
  if (closed) {
    // Sutherland–Hodgman against the near plane.
    const out: Vec3[] = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i]!, b = points[(i + 1) % points.length]!;
      if (inside(a)) { out.push(a); if (!inside(b)) out.push(cut(a, b)); }
      else if (inside(b)) out.push(cut(a, b));
    }
    return out.length >= 2 ? [out] : [];
  }
  const runs: Vec3[][] = [];
  let run: Vec3[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!, b = points[i + 1]!;
    if (inside(a) && inside(b)) { if (!run.length) run.push(a); run.push(b); }
    else if (inside(a)) { if (!run.length) run.push(a); run.push(cut(a, b)); runs.push(run); run = []; }
    else if (inside(b)) { run = [cut(a, b), b]; }
    else if (run.length) { runs.push(run); run = []; }
  }
  if (run.length) runs.push(run);
  return runs;
}

/** An SVG path for floor points, clipped so lines behind the camera don't wrap. */
export function floorPath(v: CameraView, points: Point2[], closed: boolean): string {
  if (points.length < 2) return "";
  const cam = points.map((p) => toCamera(v, [p[0], v.floorY, p[1]]));
  return clipToFront(v, cam, closed)
    .map((run) => run.map((c, i) => { const [x, y] = screen(v, c); return `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`; }).join("") + (closed ? "Z" : ""))
    .join("");
}

/** Where a point on screen (canvas pixels) meets the floor, or null. */
export function screenToFloor(v: CameraView, sx: number, sy: number): Point2 | null {
  let origin: Vec3 = v.position;
  let dir: Vec3;
  if (v.ortho) {
    const k = v.orthoHeight / (v.height / 2);
    const dx = (sx - v.width / 2) * k, dy = -(sy - v.height / 2) * k;
    origin = [0, 1, 2].map((i) => v.position[i]! + v.right[i]! * dx + v.up[i]! * dy) as Vec3;
    dir = [-v.back[0], -v.back[1], -v.back[2]];
  } else {
    const f = focal(v);
    const dx = (sx - v.width / 2) / f, dy = -(sy - v.height / 2) / f;
    dir = [0, 1, 2].map((i) => v.right[i]! * dx + v.up[i]! * dy - v.back[i]!) as Vec3;
  }
  if (Math.abs(dir[1]) < 1e-6) return null;
  const t = (v.floorY - origin[1]) / dir[1];
  if (t <= 0 || t > 200) return null;
  return [origin[0] + dir[0] * t, origin[2] + dir[2] * t];
}

/** Metres per screen pixel near a floor point (for hit distances and handle sizes). */
export function metresPerPixel(v: CameraView, near: Point2): number {
  const a = projectFloor(v, near);
  const b = projectFloor(v, [near[0] + 0.1, near[1]]);
  const c = projectFloor(v, [near[0], near[1] + 0.1]);
  if (!a || !b || !c) return 0.01;
  const px = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - a[0], c[1] - a[1]));
  return px > 1e-6 ? 0.1 / px : 0.01;
}
