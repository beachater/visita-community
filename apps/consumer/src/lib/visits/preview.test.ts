import { describe, expect, it } from "vitest";
import { afterCheckIn, isNearCafe, ordinal, SAMPLE_STATS } from "./preview";

describe("visits", () => {
  it("writes ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "101st"]);
  });
  it("is near only within 150 m of a cafe with a location", () => {
    const cafe = { lat: 8.4822, lng: 124.6472 };
    expect(isNearCafe({ lat: 8.4822, lng: 124.6481 }, cafe)).toBe(true); // ~100 m east
    expect(isNearCafe({ lat: 8.4822, lng: 124.6490 }, cafe)).toBe(false); // ~200 m east
    expect(isNearCafe({ lat: 8.4822, lng: 124.6472 }, { lat: null, lng: null })).toBe(false);
  });
  it("counts a new cafe only the first time", () => {
    expect(afterCheckIn(SAMPLE_STATS, 0)).toMatchObject({ cafeNumber: 13, visitNumber: 1, stats: { cafes: 13, visits: 32, newThisMonth: 6 } });
    expect(afterCheckIn(SAMPLE_STATS, 2)).toMatchObject({ cafeNumber: 12, visitNumber: 3, stats: { cafes: 12, visits: 32 } });
  });
});
