import { describe, expect, it } from "vitest";
import { cityEventPath, cityEventsPath, filterEvents, toCityEvent, type CityEvent } from "./events";

// Saturday 12 Dec 2026, 10 AM in Manila.
const now = new Date("2026-12-12T10:00:00+08:00");
const cafe = { slug: "litos", name: "Lito's", address: null, city: "Cagayan de Oro", scanned: true };
const ev = (id: string, kind: CityEvent["kind"], start: string, end: string): CityEvent => ({ id, title: id, description: null, kind, starts_at: start, ends_at: end, photo_url: null, cafe });
const events = [
  ev("sun-mic", "music", "2026-12-13T19:00:00+08:00", "2026-12-13T22:00:00+08:00"),
  ev("mon-promo", "promo", "2026-12-14T08:00:00+08:00", "2026-12-14T21:00:00+08:00"),
  ev("fri-acoustic", "music", "2026-12-20T19:30:00+08:00", "2026-12-20T22:00:00+08:00"),
  ev("market", "community", "2026-12-27T10:00:00+08:00", "2026-12-27T20:00:00+08:00"),
  ev("ended", "promo", "2026-12-11T10:00:00+08:00", "2026-12-11T12:00:00+08:00"),
];

describe("event filters", () => {
  it("keeps the next 7 days for this week, and a kind for a kind", () => {
    expect(filterEvents(events, "week", now).map((e) => e.id)).toEqual(["sun-mic", "mon-promo"]);
    expect(filterEvents(events, "music", now).map((e) => e.id)).toEqual(["sun-mic", "fri-acoustic"]);
    expect(filterEvents(events, "month", now)).toHaveLength(4);
  });
  it("this weekend is the coming Saturday and Sunday", () => {
    expect(filterEvents(events, "weekend", now).map((e) => e.id)).toEqual(["sun-mic"]);
  });
  it("drops events that already ended", () => {
    expect(filterEvents(events, "promo", now).map((e) => e.id)).toEqual(["mon-promo"]);
  });
});

describe("loading events", () => {
  it("asks for published cafes' events that haven't ended, soonest first", () => {
    const path = decodeURIComponent(cityEventsPath(now));
    expect(path).toContain("venues!inner(");
    expect(path).toContain("venues.is_published=eq.true");
    expect(path).toContain(`ends_at=gt.${now.toISOString()}`);
    expect(path).toContain("order=starts_at.asc");
  });
  it("only looks up ids that can exist", () => {
    expect(cityEventPath("not-an-id")).toBeNull();
    expect(cityEventPath("9e6d1181-a8f0-4c4b-a6ba-58c0f2fca319")).toContain("id=eq.9e6d1181");
  });
  it("treats an unknown kind as community and needs a cafe", () => {
    const row = { id: "1", title: "t", description: null, kind: "party", starts_at: "", ends_at: "", photo_url: null, venues: { slug: "a", name: "A", address: null, city: "CDO", splat_url: null } };
    expect(toCityEvent(row)?.kind).toBe("community");
    expect(toCityEvent(row)?.cafe.scanned).toBe(false);
    expect(toCityEvent({ ...row, venues: null })).toBeNull();
  });
});
