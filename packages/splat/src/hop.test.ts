import { describe, expect, it } from "vitest";
import { HOP_HEIGHT, HOP_SECONDS, hopHeight, isDoubleTap } from "./hop";

describe("hop", () => {
  it("rises to its height halfway and lands on time", () => {
    expect(hopHeight(0)).toBe(0);
    expect(hopHeight(HOP_SECONDS / 2)).toBeCloseTo(HOP_HEIGHT);
    expect(hopHeight(HOP_SECONDS / 4)).toBeCloseTo(HOP_HEIGHT * 0.75);
    expect(hopHeight(HOP_SECONDS)).toBe(0);
    expect(hopHeight(5)).toBe(0);
    expect(hopHeight(-1)).toBe(0);
    expect(hopHeight(Number.NaN)).toBe(0);
  });
});

describe("double-tap", () => {
  const tap = (x: number, y: number, time: number) => ({ x, y, time });
  it("needs two quick taps in about the same place", () => {
    expect(isDoubleTap(null, tap(0, 0, 100))).toBe(false);
    expect(isDoubleTap(tap(100, 100, 0), tap(110, 105, 250))).toBe(true);
    expect(isDoubleTap(tap(100, 100, 0), tap(110, 105, 400))).toBe(false);
    expect(isDoubleTap(tap(100, 100, 0), tap(200, 100, 200))).toBe(false);
  });
});
