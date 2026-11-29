import { describe, expect, it } from "vitest";
import { constrainWalk, constrainWalkStep, emptyScanExperience, floorEntry, insideWalkable, normalizeScanPose, obstaclePoints, scanExperienceError, syncWalkState, walkClearance, walkScene, walkSceneStep, type WalkState } from "./scan-experience";

const square: [number, number][] = [[0, 0], [4, 0], [4, 4], [0, 4]];

describe("walkable area", () => {
  it("normalizes multi-turn captured views before camera smoothing", () => {
    expect(normalizeScanPose({ position: [1, 2, 3], rotation: [-29.64, -1198.24, 0] })).toEqual({
      position: [1, 2, 3],
      rotation: [-29.64, expect.closeTo(-118.24, 5), 0],
    });
  });
  it("accepts interior and edge points while rejecting the void", () => {
    expect(insideWalkable([2, 2], square)).toBe(true);
    expect(insideWalkable([4, 2], square)).toBe(true);
    expect(insideWalkable([5, 2], square)).toBe(false);
  });

  it("keeps movement inside and slides along a wall", () => {
    expect(constrainWalkStep([3.9, 2], [4.2, 2.3], square)).toEqual([4, 2.3]);
    expect(constrainWalkStep([2, 2], [3, 3], square)).toEqual([3, 3]);
    expect(constrainWalkStep([3.9, 3.9], [4.2, 4.2], square)).toEqual([4, 4]);
  });

  it("slides along a slanted boundary instead of changing to a world axis", () => {
    const triangle: [number, number][] = [[0, 0], [4, 0], [0, 4]];
    const [x, z] = constrainWalkStep([1.9, 1.9], [2.4, 2.2], triangle);
    expect(x).toBeCloseTo(2.1, 2);
    expect(z).toBeCloseTo(1.9, 2);
  });

  it("requires a safe start and stops before publication", () => {
    const experience = { ...emptyScanExperience(), walkable: square, start: { position: [2, 1.6, 2] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] } };
    expect(scanExperienceError(experience)).toBeNull();
    experience.start.position = [5, 1.6, 2];
    expect(scanExperienceError(experience)).toMatch(/starting view/i);
  });

  it("rejects a crossing boundary", () => {
    const experience = { ...emptyScanExperience(), walkable: [[0, 0], [4, 4], [0, 4], [4, 0]] as [number, number][], start: { position: [2, 1.6, 2] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] } };
    expect(scanExperienceError(experience)).toMatch(/crosses itself/i);
  });
});

describe("obstacles and body radius", () => {
  const room: [number, number][] = [[0, 0], [6, 0], [6, 6], [0, 6]];
  const table = { id: "t", kind: "box" as const, label: "Table", center: [3, 3] as [number, number], size: [1, 1] as [number, number], angle: 0, padding: 0 };
  const walk = (from: [number, number], to: [number, number], world: Parameters<typeof constrainWalk>[2], steps = 60) => {
    let at = from;
    for (let i = 1; i <= steps; i++) at = constrainWalk(at, [from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps], world);
    return at;
  };

  it("leaves older setups (no obstacles, no radius) unchanged", () => {
    expect(constrainWalk([3.9, 2], [4.2, 2.3], { walkable: square, obstacles: [], bodyRadius: 0 })).toEqual([4, 2.3]);
  });

  it("stops the visitor short of a table, by the body radius", () => {
    const world = { walkable: room, obstacles: [table], bodyRadius: 0.25 };
    const [x] = walk([1, 3], [3, 3], world);
    expect(x).toBeLessThanOrEqual(2.25 + 1e-6);
    expect(x).toBeGreaterThan(2.2);
    expect(walkClearance([3, 3], world)).toBeLessThan(0);
  });

  it("keeps the body radius from the walls and slides along them", () => {
    const world = { walkable: room, obstacles: [], bodyRadius: 0.25 };
    const [x, z] = walk([5, 1], [7, 3], world);
    expect(x).toBeLessThanOrEqual(5.75 + 1e-6);
    expect(z).toBeGreaterThan(2.5);
  });

  it("slides around a table instead of sticking to it", () => {
    const world = { walkable: room, obstacles: [table], bodyRadius: 0.25 };
    const [, z] = walk([1, 3.2], [5, 3.6], world, 120);
    expect(z).toBeGreaterThan(3.4);
  });

  it("does not let a visitor cross a barrier line", () => {
    const world = { walkable: room, obstacles: [{ id: "l", kind: "line" as const, label: "Glass", points: [[3, 0.5], [3, 5.5]] as [number, number][] }], bodyRadius: 0 };
    const [x] = walk([1, 3], [5, 3], world);
    expect(x).toBeLessThan(3);
  });

  it("lets a visitor who starts too close to a wall walk away from it", () => {
    const world = { walkable: room, obstacles: [], bodyRadius: 0.25 };
    expect(constrainWalk([0.05, 3], [0.15, 3], world)).toEqual([0.15, 3]);
  });

  it("rotates boxes and rejects a start inside an obstacle", () => {
    const corners = obstaclePoints({ ...table, angle: 90, size: [2, 1] });
    expect(corners[0]![0]).toBeCloseTo(3.5, 5);
    expect(corners[0]![1]).toBeCloseTo(2, 5);
    const experience = { ...emptyScanExperience(), walkable: room, obstacles: [table], start: { position: [3, 1.6, 3] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] } };
    expect(scanExperienceError(experience)).toMatch(/inside “Table”/);
    experience.start.position = [1, 1.6, 1];
    expect(scanExperienceError(experience)).toBeNull();
    expect(scanExperienceError({ ...experience, bodyRadius: 2 })).toMatch(/body radius/i);
  });
});

describe("floors and stairs", () => {
  // Ground: a 6 × 6 room. Stairs along +Z from z = 1 to z = 4 at x = 1, rising
  // to a mezzanine over the back half of the room (z 4–6) at 2.8 m.
  const start = { position: [3, 1.5, 0.5] as [number, number, number], rotation: [0, 0, 0] as [number, number, number] };
  const experience = {
    ...emptyScanExperience(),
    start,
    floorY: 0,
    bodyRadius: 0.2,
    walkable: [[0, 0], [6, 0], [6, 6], [0, 6]] as [number, number][],
    floors: [{ id: "mezz", name: "Mezzanine", floorY: 2.8, walkable: [[0, 4], [6, 4], [6, 6], [0, 6]] as [number, number][], obstacles: [] }],
    // angle 180 makes local +Z point along world -Z; use 0 so "up" is +Z.
    stairs: [{ id: "st", label: "Stairs", from: "ground", to: "mezz", center: [1, 2.5] as [number, number], size: [1, 3] as [number, number], angle: 0 }],
  };
  const scene = walkScene(experience);

  const walkTo = (state: WalkState, from: [number, number], to: [number, number], steps = 200) => {
    let at = from, y: number | null = null;
    for (let i = 1; i <= steps; i++) {
      const r = walkSceneStep(state, at, [from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps], scene);
      state = r.state; at = r.at; y = r.y;
    }
    return { state, at, y };
  };

  it("validates a two-floor setup", () => {
    expect(scanExperienceError(experience)).toBeNull();
    expect(scanExperienceError({ ...experience, stairs: [{ ...experience.stairs[0]!, to: "nowhere" }] })).toMatch(/two different floors/);
  });

  it("walks up the stairs onto the mezzanine and rises with them", () => {
    const up = walkTo({ floor: 0, stairs: null }, [1, 0.3], [1, 5]);
    expect(up.state).toEqual({ floor: 1, stairs: null });
    expect(up.y).toBeCloseTo(2.8 + 1.5, 5);
    expect(up.at[1]).toBeGreaterThan(4);
    const half = walkTo({ floor: 0, stairs: null }, [1, 0.3], [1, 2.5]);
    expect(half.state.stairs).toBe("st");
    expect(half.y!).toBeGreaterThan(1.5 + 1.2);
    expect(half.y!).toBeLessThan(1.5 + 1.6);
  });

  it("keeps visitors off the side of the stairs on the ground floor", () => {
    const side = walkTo({ floor: 0, stairs: null }, [3, 2.5], [0.2, 2.5]);
    expect(side.state.stairs).toBeNull();
    expect(side.at[0]).toBeGreaterThan(1.5);
  });

  it("walks back down and picks the floor up after a jump", () => {
    const down = walkTo({ floor: 1, stairs: null }, [1, 5], [1, 0.3]);
    expect(down.state).toEqual({ floor: 0, stairs: null });
    expect(down.y).toBeCloseTo(1.5, 5);
    expect(syncWalkState({ floor: 0, stairs: null }, [4, 4.3, 5], scene)).toEqual({ floor: 1, stairs: null });
  });

  it("lands a floor jump at the top of the stairs, facing away from them", () => {
    const entry = floorEntry(experience, 1)!;
    expect(entry.position[1]).toBeCloseTo(4.3, 5);
    expect(entry.position[2]).toBeCloseTo(4.8, 5);
    expect(Math.abs(entry.rotation[1])).toBeCloseTo(180, 5);
    expect(floorEntry(experience, 0)).toEqual(start);
  });

  it("keeps single-floor scans at a fixed height", () => {
    expect(walkSceneStep({ floor: 0, stairs: null }, [2, 2], [2.1, 2], walkScene({ ...experience, floors: [], stairs: [] })).y).toBeNull();
  });
});
