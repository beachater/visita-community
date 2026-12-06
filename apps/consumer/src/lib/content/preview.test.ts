import { describe, expect, it } from "vitest";
import { filterEvents, findPost, postDate, sampleEvents } from "./preview";

// Saturday 12 Dec 2026, 10 AM in Manila.
const now = new Date("2026-12-12T10:00:00+08:00");

describe("event filters", () => {
  const events = sampleEvents(now);
  it("keeps the next 7 days for this week, and a kind for a kind", () => {
    expect(filterEvents(events, "week", now).map((e) => e.id)).toEqual(["ev-open-mic", "ev-b1t1", "ev-latte-art", "ev-board-games"]);
    expect(filterEvents(events, "music", now).map((e) => e.id)).toEqual(["ev-open-mic", "ev-acoustic"]);
    expect(filterEvents(events, "month", now)).toHaveLength(6);
  });
  it("this weekend is the coming Saturday and Sunday", () => {
    // Sunday 13: open mic; Monday 14: the others. On a Saturday the weekend is today and tomorrow.
    expect(filterEvents(events, "weekend", now).map((e) => e.id)).toEqual(["ev-open-mic"]);
  });
  it("drops events that already ended", () => {
    const later = new Date(now.getTime() + 20 * 86_400_000);
    expect(filterEvents(events, "month", later)).toHaveLength(0);
  });
});

describe("blog", () => {
  it("finds posts and formats dates", () => {
    expect(findPost("best-cafes-to-work-from-cdo")?.cafes).toHaveLength(3);
    expect(findPost("nope")).toBeUndefined();
    expect(postDate("2026-12-06T09:00:00+08:00")).toBe("6 Dec 2026");
  });
});
