// Jumping in the walkthrough (approved 2026-12-08): a small hop, about 40 cm
// up and back down in 0.6 s. Visual only: the walking position, the walls
// and the floor you're on don't change.

export const HOP_HEIGHT = 0.4; // metres
export const HOP_SECONDS = 0.6;

/** Height above eye level `t` seconds into a hop: a smooth arc, 0 before and after. */
export function hopHeight(t: number, height = HOP_HEIGHT, seconds = HOP_SECONDS): number {
  if (!(t > 0) || t >= seconds) return 0;
  const x = t / seconds;
  return 4 * height * x * (1 - x);
}

export interface TapPoint {
  x: number;
  y: number;
  time: number;
}

/** Two quick taps close together: a double-tap (phones jump on it). */
export function isDoubleTap(first: TapPoint | null, second: TapPoint, maxMs = 320, maxPx = 40): boolean {
  if (!first) return false;
  const dt = second.time - first.time;
  return dt > 0 && dt <= maxMs && Math.hypot(second.x - first.x, second.y - first.y) <= maxPx;
}
