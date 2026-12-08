import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, parseSettings, withDevOverride } from "./platform";

const off = DEFAULT_SETTINGS;

describe("parseSettings", () => {
  it("reads the directions flag when it's on", () => expect(parseSettings([{ in_app_directions: true }])).toEqual({ ...off, inAppDirections: true }));
  it("reads the directions flag when it's off", () => expect(parseSettings([{ in_app_directions: false }])).toEqual(off));
  it("treats a missing row as everything off", () => expect(parseSettings([])).toEqual(off));
  it("treats an error body as everything off", () => expect(parseSettings({ message: "relation does not exist" })).toEqual(off));
  it("only turns on for a real true", () => expect(parseSettings([{ in_app_directions: "true", google_maps: 1 }])).toEqual(off));
  it("reads the Google map switches", () =>
    expect(parseSettings([{ google_maps: true, other_cafes: true }])).toEqual({ ...off, googleMaps: true, otherCafes: true }));
  it("keeps other cafes on without the Google map (OpenStreetMap cafes, 2026-12-08)", () =>
    expect(parseSettings([{ google_maps: false, other_cafes: true }])).toEqual({ ...off, otherCafes: true }));
  it("reads the 3D buildings switch, on its own", () => expect(parseSettings([{ buildings_3d: true }])).toEqual({ ...off, buildings3d: true }));
  it("reads a database without the Google columns as off", () =>
    expect(parseSettings([{ id: true, in_app_directions: true }])).toEqual({ ...off, inAppDirections: true }));
});

describe("withDevOverride", () => {
  it("turns the Google map and its directions on locally with ?map=google", () =>
    expect(withDevOverride(off, "?map=google", true)).toEqual({ ...off, inAppDirections: true, googleMaps: true, otherCafes: true }));
  it("previews 3D buildings locally with ?buildings=3d", () => expect(withDevOverride(off, "?buildings=3d", true)).toEqual({ ...off, buildings3d: true }));
  it("never overrides in production", () => expect(withDevOverride(off, "?map=google", false)).toEqual(off));
  it("leaves other pages alone", () => expect(withDevOverride(off, "?cafe=x", true)).toEqual(off));
});
