import { describe, expect, it } from "vitest";
import { meters, parsePoint } from "./route-params";

describe("parsePoint", () => {
  it("accepts a point in Cagayan de Oro", () => expect(parsePoint("8.4822,124.6465")).toEqual({ lat: 8.4822, lng: 124.6465 }));
  it("refuses a point far away", () => expect(parsePoint("14.5995,120.9842")).toBeNull());
  it("refuses anything that isn't lat,lng", () => {
    expect(parsePoint(null)).toBeNull();
    expect(parsePoint("8.48;124.64")).toBeNull();
    expect(parsePoint("abc,def")).toBeNull();
  });
});

describe("meters", () => {
  it("measures short distances", () => expect(Math.round(meters({ lat: 8.48, lng: 124.65 }, { lat: 8.481, lng: 124.65 }))).toBe(111));
});
