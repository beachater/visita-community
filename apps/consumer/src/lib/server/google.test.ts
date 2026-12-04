import { describe, expect, it, vi } from "vitest";
import { collectCafes, grid, type Rect } from "./google";
import { meters, needsRefresh, withoutVisitaCafes } from "./other-cafes";
import { parsePoint } from "./route-params";

vi.mock("cloudflare:workers", () => ({ env: {} }));

const area: Rect = { south: 8, west: 124, north: 9, east: 125 };

describe("grid", () => {
  it("splits an area into equal tiles that cover it", () => {
    const tiles = grid(area, 2);
    expect(tiles).toHaveLength(4);
    expect(tiles[0]).toEqual({ south: 8, north: 8.5, west: 124, east: 124.5 });
    expect(tiles[3]).toEqual({ south: 8.5, north: 9, west: 124.5, east: 125 });
  });
});

describe("collectCafes", () => {
  const place = (id: string, lat: number, lng: number) => ({ id, location: { latitude: lat, longitude: lng } });

  it("dedupes places found by both cafe types and stays inside each tile", async () => {
    const search = vi.fn(async (tile: Rect) =>
      tile.south === 8 && tile.west === 124 ? { places: [place("aaaaaaaaaa", 8.1, 124.1), place("bbbbbbbbbb", 8.9, 124.9)] } : { places: [] },
    );
    const { places, requests } = await collectCafes(area, "k", { tilesPerSide: 2, search });
    expect(places).toEqual([{ id: "aaaaaaaaaa", lat: 8.1, lng: 124.1 }]); // bbb lies outside the tile that returned it
    expect(requests).toBe(8); // 4 tiles × 2 types, one page each
  });

  it("splits a tile that fills all three pages", async () => {
    const full = { places: Array.from({ length: 20 }, (_, i) => place(`p${String(i).padStart(9, "0")}`, 8.5, 124.5)), nextPageToken: "more" };
    const search = vi.fn(async (tile: Rect) => (tile.north - tile.south === 1 ? full : { places: [] }));
    const { requests } = await collectCafes(area, "k", { tilesPerSide: 1, maxDepth: 1, search });
    // Per type: 3 pages for the big tile, then one page for each of its 4 quarters.
    expect(requests).toBe(2 * (3 + 4));
  });

  it("stops at the request budget", async () => {
    const search = vi.fn(async () => ({ places: [], nextPageToken: "more" }));
    const { requests } = await collectCafes(area, "k", { tilesPerSide: 3, budget: 5, search });
    expect(requests).toBe(5);
  });
});

describe("other cafes", () => {
  it("drops grey pins that are Visita cafes", () => {
    const others = [
      { id: "same-place-id", lat: 8.48, lng: 124.64 },
      { id: "right-on-top", lat: 8.4801, lng: 124.6501 },
      { id: "elsewhere-1", lat: 8.49, lng: 124.66 },
    ];
    const visita = [
      { lat: 8.0, lng: 124.0, googlePlaceId: "same-place-id" },
      { lat: 8.48, lng: 124.65, googlePlaceId: null },
      { lat: null, lng: null, googlePlaceId: null },
    ];
    expect(withoutVisitaCafes(others, visita).map((o) => o.id)).toEqual(["elsewhere-1"]);
  });

  it("measures short distances in metres", () => {
    expect(Math.round(meters({ lat: 8.48, lng: 124.65 }, { lat: 8.481, lng: 124.65 }))).toBe(111);
  });

  it("refreshes an empty or 25-day-old list", () => {
    const now = new Date("2026-12-31T00:00:00Z");
    expect(needsRefresh(null, now)).toBe(true);
    expect(needsRefresh("2026-12-01T00:00:00Z", now)).toBe(true);
    expect(needsRefresh("2026-12-20T00:00:00Z", now)).toBe(false);
  });
});

describe("parsePoint", () => {
  it("accepts a point in Cagayan de Oro", () => expect(parsePoint("8.4822,124.6465")).toEqual({ lat: 8.4822, lng: 124.6465 }));
  it("refuses a point far away", () => expect(parsePoint("14.5995,120.9842")).toBeNull());
  it("refuses anything that isn't lat,lng", () => {
    expect(parsePoint(null)).toBeNull();
    expect(parsePoint("8.48;124.64")).toBeNull();
    expect(parsePoint("abc,def")).toBeNull();
  });
});
