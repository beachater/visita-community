import { describe, expect, it } from "vitest";
import { closingTime, decodePolyline, defaultMode, formatDuration, formatLength } from "./google";

describe("decodePolyline", () => {
  it("decodes Google's reference example", () => {
    // https://developers.google.com/maps/documentation/utilities/polylinealgorithm
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@")).toEqual([
      { lat: 38.5, lng: -120.2 },
      { lat: 40.7, lng: -120.95 },
      { lat: 43.252, lng: -126.453 },
    ]);
  });
  it("returns nothing for an empty line", () => expect(decodePolyline("")).toEqual([]));
});

describe("formatting", () => {
  it("rounds durations to minutes", () => {
    expect(formatDuration(20)).toBe("1 min");
    expect(formatDuration(725)).toBe("12 min");
    expect(formatDuration(3900)).toBe("1 h 5 min");
    expect(formatDuration(7200)).toBe("2 h");
  });
  it("shows metres, then kilometres", () => {
    expect(formatLength(347)).toBe("350 m");
    expect(formatLength(800)).toBe("800 m");
    expect(formatLength(1234)).toBe("1.2 km");
    expect(formatLength(15400)).toBe("15 km");
  });
  it("walks short trips and drives long ones", () => {
    expect(defaultMode(1500)).toBe("walk");
    expect(defaultMode(4000)).toBe("drive");
  });
  it("shows the closing time in Philippine time", () => {
    expect(closingTime("2026-12-05T13:00:00Z")).toBe("9 PM");
    expect(closingTime("2026-12-05T13:30:00Z")).toBe("9:30 PM");
    expect(closingTime(null)).toBeNull();
  });
});
