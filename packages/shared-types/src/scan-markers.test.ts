import { describe, expect, it } from "vitest";
import { parseScanExperience, scanExperienceError, type ScanExperience } from "./scan-experience";
import { cleanMarkers, lookAngles, markerError, markerGroups, markerIcon, nearestTurn, type ScanMarker } from "./scan-markers";

const base: ScanExperience = {
  rotation: [180, 0, 0],
  start: { position: [0, 1.5, 0], rotation: [0, 0, 0] },
  walkable: [[-3, -3], [3, -3], [3, 3], [-3, 3]],
  stops: [],
  floorY: 0,
};
const marker = (over: Partial<ScanMarker> = {}): ScanMarker => ({ id: "m1", kind: "outlet", label: "Outlets", position: [1, 0.4, 1], ...over });

describe("markers", () => {
  it("accepts a good marker and explains a bad one", () => {
    expect(markerError(marker())).toBeNull();
    expect(markerError(marker({ label: " " }))).toMatch(/label/);
    expect(markerError(marker({ kind: "disco" as never }))).toMatch(/unknown kind/);
    expect(markerError(marker({ note: "x".repeat(121) }))).toMatch(/120/);
    expect(markerError(marker({ position: [1, Number.NaN, 1] }))).toMatch(/position/);
    expect(markerError(marker({ kind: "custom", label: "Books", icon: "custom" as never }))).toMatch(/icon/);
  });

  it("blocks saving markers off the floor's height range or on a missing floor", () => {
    expect(scanExperienceError({ ...base, markers: [marker()] })).toBeNull();
    expect(scanExperienceError({ ...base, markers: [marker({ position: [1, 3.5, 1] })] })).toMatch(/between the floor/);
    expect(scanExperienceError({ ...base, markers: [marker({ floorId: "attic" })] })).toMatch(/no longer exists/);
    expect(scanExperienceError({ ...base, markers: Array.from({ length: 61 }, (_, i) => marker({ id: `m${i}` })) })).toMatch(/60 markers/);
  });

  it("drops bad markers when loading instead of hiding the walkthrough", () => {
    const loaded = parseScanExperience({ ...base, markers: [marker(), { id: "bad" }, marker({ id: "m2", floorId: "gone" })] });
    expect(loaded).not.toBeNull();
    expect(loaded!.markers!.map((m) => m.id)).toEqual(["m1"]);
    expect(cleanMarkers("nope", ["ground"])).toEqual([]);
  });

  it("groups markers for the In this cafe chips, in kit order", () => {
    const groups = markerGroups([
      marker({ id: "r", kind: "restroom", label: "CR" }),
      marker({ id: "a" }),
      marker({ id: "b" }),
      marker({ id: "c", kind: "custom", label: "Bookshelf", icon: "order" }),
    ]);
    expect(groups.map((g) => g.text)).toEqual(["2 outlet spots", "Restroom", "Bookshelf"]);
    expect(markerIcon({ kind: "custom", icon: "order" })).toBe("order");
    expect(markerIcon({ kind: "custom" })).toBe("custom");
  });

  it("turns to face a marker the short way round", () => {
    const [pitch, yaw] = lookAngles([0, 1.5, 0], [0, 1.5, -2]);
    expect(pitch).toBeCloseTo(0);
    expect(yaw).toBeCloseTo(0);
    expect(lookAngles([0, 1.5, 0], [-2, 1.5, 0])[1]).toBeCloseTo(90);
    expect(lookAngles([0, 1.5, 0], [0, 0.5, -1])[0]).toBeCloseTo(-45);
    expect(nearestTurn(350, 10)).toBe(370);
    expect(nearestTurn(10, 350)).toBe(-10);
  });
});
