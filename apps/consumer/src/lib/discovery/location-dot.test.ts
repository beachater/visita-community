import { describe, expect, it } from "vitest";
import { ACCURACY_MAX_PX, accuracyRadiusPx, locateErrorMessage, metersPerPixel, screenHeading, toFix } from "./location-dot";

const CDO_LAT = 8.4772;

describe("metersPerPixel", () => {
  it("matches the Web Mercator scale at the equator", () => {
    // 156,543 m/px at zoom 0 with 256 px tiles; 512 px tiles halve it.
    expect(metersPerPixel(0, 0, 256)).toBeCloseTo(156_543.03, 1);
    expect(metersPerPixel(0, 0, 512)).toBeCloseTo(78_271.52, 1);
  });
  it("halves with every zoom step and shrinks towards the poles", () => {
    expect(metersPerPixel(CDO_LAT, 15, 512)).toBeCloseTo(metersPerPixel(CDO_LAT, 14, 512) / 2, 6);
    expect(metersPerPixel(60, 10, 256)).toBeCloseTo(metersPerPixel(0, 10, 256) / 2, 6);
  });
  it("puts Google one zoom step behind MapLibre", () => {
    expect(metersPerPixel(CDO_LAT, 15, 256)).toBeCloseTo(metersPerPixel(CDO_LAT, 14, 512), 6);
  });
});

describe("accuracyRadiusPx", () => {
  it("turns metres into pixels in Cagayan de Oro", () => {
    // About 2.36 m/px at MapLibre zoom 15 there, so 30 m is about 12.7 px.
    expect(accuracyRadiusPx(30, CDO_LAT, 15, 512)).toBeCloseTo(12.7, 1);
    expect(accuracyRadiusPx(100, CDO_LAT, 16, 512)).toBeCloseTo(84.65, 1);
  });
  it("hides the circle when it would sit under the dot", () => {
    expect(accuracyRadiusPx(30, CDO_LAT, 13, 512)).toBe(0);
  });
  it("hides it without a usable accuracy", () => {
    expect(accuracyRadiusPx(null, CDO_LAT, 16, 512)).toBe(0);
    expect(accuracyRadiusPx(0, CDO_LAT, 16, 512)).toBe(0);
    expect(accuracyRadiusPx(Number.NaN, CDO_LAT, 16, 512)).toBe(0);
  });
  it("caps a very rough reading", () => {
    expect(accuracyRadiusPx(5000, CDO_LAT, 18, 512)).toBe(ACCURACY_MAX_PX);
  });
});

describe("screenHeading", () => {
  it("has no cone without a heading", () => {
    expect(screenHeading(null, 0)).toBeNull();
    expect(screenHeading(Number.NaN, 0)).toBeNull();
  });
  it("turns with the map", () => {
    expect(screenHeading(90, 0)).toBe(90);
    expect(screenHeading(90, 30)).toBe(60);
    expect(screenHeading(10, 30)).toBe(340);
    expect(screenHeading(350, -20)).toBe(10);
  });
});

describe("toFix", () => {
  it("keeps only position, accuracy and heading", () => {
    const fix = toFix({ latitude: CDO_LAT, longitude: 124.6459, accuracy: 30, heading: null });
    expect(fix).toEqual({ lat: CDO_LAT, lng: 124.6459, accuracy: 30, heading: null });
  });
  it("drops a NaN heading (standing still)", () => {
    expect(toFix({ latitude: 1, longitude: 2, accuracy: 5, heading: Number.NaN }).heading).toBeNull();
  });
});

describe("locateErrorMessage", () => {
  it("says what happened in plain words", () => {
    expect(locateErrorMessage(1)).toMatch(/Location is off/);
    expect(locateErrorMessage(2)).toMatch(/Couldn't find your location/);
    expect(locateErrorMessage(3)).toMatch(/took too long/);
    expect(locateErrorMessage(null)).toMatch(/can't share your location/);
  });
});
