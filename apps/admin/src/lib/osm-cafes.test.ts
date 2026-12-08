import { describe, expect, it } from "vitest";
import { cafeKind, isSameCafe, metresBetween, nameSimilarity, nameWords, parsePlaces, placesUrl, withoutVisitaCafes } from "./osm-cafes";
import { SAMPLE_PLACES } from "./osm-cafes-sample";

const feature = (props: Record<string, unknown>, coords?: [number, number]) => ({
  type: "Feature",
  properties: props,
  geometry: coords ? { type: "Point", coordinates: coords } : undefined,
});

describe("placesUrl", () => {
  it("asks for every cafe in the CDO box, 500 a page, no key", () => {
    const url = placesUrl();
    expect(url.origin + url.pathname).toBe("https://api.geoapify.com/v2/places");
    expect(url.searchParams.get("categories")).toBe("catering.cafe");
    expect(url.searchParams.get("filter")).toBe("rect:124.38,8.22,124.88,8.65");
    expect(url.searchParams.get("limit")).toBe("500");
    expect(url.searchParams.has("offset")).toBe(false);
    expect(url.searchParams.has("apiKey")).toBe(false);
    expect(placesUrl(500).searchParams.get("offset")).toBe("500");
  });
});

describe("cafeKind", () => {
  it("keeps plain cafes and coffee or tea shops", () => {
    expect(cafeKind(["catering", "catering.cafe"])).toBe("cafe");
    expect(cafeKind(["catering.cafe", "catering.cafe.coffee_shop"])).toBe("coffee_shop");
    expect(cafeKind(["catering.cafe", "catering.cafe.coffee"])).toBe("coffee");
    expect(cafeKind(["catering.cafe", "catering.cafe.tea"])).toBe("tea");
    expect(cafeKind(["catering.cafe", "catering.cafe.bubble_tea"])).toBe("bubble_tea");
  });
  it("leaves out dessert places unless they also serve coffee", () => {
    expect(cafeKind(["catering.cafe", "catering.cafe.ice_cream"])).toBeNull();
    expect(cafeKind(["catering.cafe", "catering.cafe.donut"])).toBeNull();
    expect(cafeKind(["catering.cafe", "catering.cafe.waffle", "catering.cafe.coffee_shop"])).toBe("coffee_shop");
  });
  it("leaves out anything that isn't a cafe", () => {
    expect(cafeKind(["catering.restaurant"])).toBeNull();
    expect(cafeKind(undefined)).toBeNull();
    expect(cafeKind("catering.cafe")).toBeNull();
  });
});

describe("parsePlaces", () => {
  it("reads name, position, address, hours and the OSM id", () => {
    const [row] = parsePlaces({
      type: "FeatureCollection",
      features: [
        feature({
          name: "Bluetail Coffee",
          lat: 8.4801,
          lon: 124.6502,
          address_line1: "Bluetail Coffee",
          address_line2: "Hayes Street, Cagayan de Oro, 9000 Misamis Oriental, Philippines",
          categories: ["catering", "catering.cafe", "catering.cafe.coffee_shop"],
          place_id: "51abc",
          datasource: { sourcename: "openstreetmap", raw: { osm_id: 3630789342, osm_type: "n", opening_hours: "Mo-Su 07:00-22:00" } },
        }),
      ],
    });
    expect(row).toEqual({
      osm_ref: "node/3630789342",
      name: "Bluetail Coffee",
      lat: 8.4801,
      lng: 124.6502,
      address: "Hayes Street, Cagayan de Oro, 9000 Misamis Oriental",
      opening_hours: "Mo-Su 07:00-22:00",
      kind: "coffee_shop",
    });
  });

  it("prefers the top-level opening_hours, falls back to the geometry and to Geoapify's place id", () => {
    const [row] = parsePlaces({
      features: [
        feature(
          { name: "Way Cafe", formatted: "Way Cafe, Rizal Street, Cagayan de Oro, Philippines", opening_hours: "24/7", categories: ["catering.cafe"], place_id: "51x/y=z" },
          [124.64, 8.48],
        ),
      ],
    });
    expect(row).toMatchObject({ osm_ref: "geoapify/51xyz", lat: 8.48, lng: 124.64, address: "Rizal Street, Cagayan de Oro", opening_hours: "24/7", kind: "cafe" });
  });

  it("names ways and relations, and keeps one row per OSM place", () => {
    const base = { name: "A", lat: 8.48, lon: 124.64, categories: ["catering.cafe"] };
    const rows = parsePlaces({
      features: [
        feature({ ...base, datasource: { raw: { osm_id: 7, osm_type: "w" } } }),
        feature({ ...base, datasource: { raw: { osm_id: 7, osm_type: "w" } } }),
        feature({ ...base, datasource: { raw: { osm_id: -9, osm_type: "r" } } }),
      ],
    });
    expect(rows.map((r) => r.osm_ref)).toEqual(["way/7", "relation/9"]);
  });

  it("skips unnamed places, places outside CDO, non-cafes and junk", () => {
    expect(parsePlaces({ features: [feature({ lat: 8.48, lon: 124.64, categories: ["catering.cafe"], place_id: "p" })] })).toEqual([]);
    expect(parsePlaces({ features: [feature({ name: "Manila", lat: 14.6, lon: 121, categories: ["catering.cafe"], place_id: "p" })] })).toEqual([]);
    expect(parsePlaces({ features: [feature({ name: "Diner", lat: 8.48, lon: 124.64, categories: ["catering.restaurant"], place_id: "p" })] })).toEqual([]);
    expect(parsePlaces({ features: [feature({ name: "No id", lat: 8.48, lon: 124.64, categories: ["catering.cafe"] })] })).toEqual([]);
    expect(parsePlaces(null)).toEqual([]);
    expect(parsePlaces({ features: "nope" })).toEqual([]);
    expect(parsePlaces({ features: [null, 3, {}] })).toEqual([]);
  });

  it("reads the local sample: six coffee and tea shops, no dessert bar, no nameless cafe", () => {
    const rows = parsePlaces(SAMPLE_PLACES);
    expect(rows).toHaveLength(6);
    expect(rows.every((r) => r.name.startsWith("Sample ") && r.osm_ref.startsWith("node/99"))).toBe(true);
    expect(rows.find((r) => r.name === "Sample Ice Cream Bar")).toBeUndefined();
  });
});

describe("dedupe against Visita", () => {
  const bos = { name: "Bo's Coffee", lat: 8.4801, lng: 124.6502 };
  // ~0.00009° of latitude is about 10 m.
  const north = (m: number) => m * 0.000009;

  it("normalises names: accents, apostrophes and filler words go", () => {
    expect(nameWords("Bo's Coffee CDO")).toEqual(["bos"]);
    expect(nameWords("Café Ñora & Co.")).toEqual(["nora"]);
    expect(nameWords("The Coffee Shop")).toEqual(["the", "coffee", "shop"]);
    expect(nameSimilarity("Bo's Coffee", "Bos Cafe")).toBe(1);
  });

  it("measures distance in metres", () => {
    expect(metresBetween({ lat: 8.48, lng: 124.64 }, { lat: 8.48 + north(100), lng: 124.64 })).toBeCloseTo(100, -1);
  });

  it("matches the same cafe a few metres off, a branch name included", () => {
    expect(isSameCafe({ name: "Bo's Coffee Centrio", lat: bos.lat + north(40), lng: bos.lng }, bos)).toBe(true);
    expect(isSameCafe({ name: "Bos Cafe", lat: bos.lat + north(250), lng: bos.lng }, bos)).toBe(true);
  });

  it("matches a different spelling only when it's on the same spot", () => {
    const venue = { name: "Kape Ni Juan Roastery", lat: 8.48, lng: 124.64 };
    expect(isSameCafe({ name: "Juan's Place", lat: 8.48 + north(10), lng: 124.64 }, venue)).toBe(false);
    expect(isSameCafe({ name: "Juan Roastery Bar", lat: 8.48 + north(10), lng: 124.64 }, venue)).toBe(true);
    // One shared word counts only within 15 m.
    expect(isSameCafe({ name: "Juan Tea Garden", lat: 8.48 + north(30), lng: 124.64 }, venue)).toBe(false);
    expect(isSameCafe({ name: "Juan Tea Garden", lat: 8.48 + north(10), lng: 124.64 }, venue)).toBe(true);
  });

  it("never matches another branch of a chain across town, or a different cafe next door", () => {
    expect(isSameCafe({ name: "Bo's Coffee Limketkai", lat: bos.lat + north(2000), lng: bos.lng }, bos)).toBe(false);
    expect(isSameCafe({ name: "Bo's Coffee Limketkai", lat: bos.lat + north(250), lng: bos.lng }, bos)).toBe(false);
    expect(isSameCafe({ name: "Starbucks", lat: bos.lat + north(20), lng: bos.lng }, bos)).toBe(false);
  });

  it("ignores venues with no pin and reports how many were left out", () => {
    expect(isSameCafe({ name: "Bo's Coffee", ...{ lat: 8.48, lng: 124.64 } }, { name: "Bo's Coffee", lat: null, lng: null })).toBe(false);
    const rows = parsePlaces(SAMPLE_PLACES);
    const brew = rows.find((r) => r.name === "Sample Brew Lab")!;
    const { cafes, matched } = withoutVisitaCafes(rows, [{ name: "Brew Lab Sample", lat: brew.lat + north(5), lng: brew.lng }]);
    expect(matched).toBe(1);
    expect(cafes).toHaveLength(5);
    expect(cafes.find((c) => c.name === "Sample Brew Lab")).toBeUndefined();
  });
});
