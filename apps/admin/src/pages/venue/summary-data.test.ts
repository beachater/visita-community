import { describe, expect, it } from "vitest";
import { comparedWith, compareText, highlights, manilaMonth, monthLabel, monthOptions, previousMonth, trend, type MonthNumbers, type MonthlySummary } from "./summary-data";

const zero: MonthNumbers = {
  profile_view: 0, walkthrough_open: 0, directions_tap: 0, search_appearance: 0, reviews: 0,
  review_average: null, saves: 0, amenity_confirms: 0, amenity_disputes: 0, vouchers_used: 0,
};
const summary = (over: Partial<MonthlySummary> = {}): MonthlySummary => ({
  month: "2026-11-01",
  first_month: "2026-10-01",
  this: { ...zero },
  last: { ...zero },
  rating_now: { average: null, count: 0 },
  rating_before: { average: null, count: 0 },
  busiest: null,
  filters: [],
  ...over,
});
const label = (k: string) => ({ wifi: "Wi-Fi", outlets: "Power outlets" })[k] ?? k;

describe("compareText", () => {
  it("shows a percentage only when last month had at least 10", () => {
    expect(compareText(15, 10)).toBe("Up 50% from last month");
    expect(compareText(5, 20)).toBe("Down 75% from last month");
    expect(compareText(9, 3)).toBe("Up from 3 to 9");
    expect(compareText(2, 9)).toBe("Down from 9 to 2");
    expect(compareText(4, 0)).toBe("Up from 0 to 4");
  });
  it("says plainly when nothing changed", () => {
    expect(compareText(7, 7)).toBe("Same as last month");
    expect(compareText(0, 0)).toBe("None either month");
    expect(compareText(1001, 1000)).toBe("About the same as last month");
  });
  it("gives the direction", () => {
    expect(trend(3, 1)).toBe("up");
    expect(trend(1, 3)).toBe("down");
    expect(trend(2, 2)).toBe("same");
  });
});

describe("highlights", () => {
  it("says when a number doubled, with both numbers", () =>
    expect(highlights(summary({ this: { ...zero, directions_tap: 29 }, last: { ...zero, directions_tap: 14 } }), label)).toEqual(["Directions taps doubled: 14 → 29."]));

  it("doesn't call small numbers a doubling", () =>
    expect(highlights(summary({ this: { ...zero, directions_tap: 8 }, last: { ...zero, directions_tap: 4 } }), label)).toEqual([]));

  it("leads with the biggest growth", () =>
    expect(
      highlights(summary({ this: { ...zero, profile_view: 60, directions_tap: 12 }, last: { ...zero, profile_view: 10, directions_tap: 6 } }), label)[0],
    ).toBe("Page views went up 6 times: 10 → 60."));

  it("reports new reviews and the rating change", () => {
    expect(highlights(summary({ this: { ...zero, reviews: 2 }, rating_now: { average: 4.62, count: 20 }, rating_before: { average: 4.5, count: 18 } }), label)).toEqual([
      "2 new reviews; your rating is 4.6 (was 4.5).",
    ]);
    expect(highlights(summary({ this: { ...zero, reviews: 1 }, rating_now: { average: 5, count: 1 }, rating_before: { average: null, count: 0 } }), label)).toEqual([
      "1 new review; your rating is 5.0.",
    ]);
    expect(highlights(summary({ this: { ...zero, reviews: 1 }, rating_now: { average: 4.51, count: 9 }, rating_before: { average: 4.5, count: 8 } }), label)).toEqual([
      "1 new review; your rating stays at 4.5.",
    ]);
  });

  it("names the busiest day and time of day", () =>
    expect(highlights(summary({ busiest: { dow: 6, block: "afternoon", count: 9 } }), label)).toEqual(["Most people looked you up on Saturday afternoons."]));

  it("names the top filter, saying 'mostly' only when it was on for at least half the views", () => {
    expect(highlights(summary({ this: { ...zero, profile_view: 8 }, filters: [{ filter: "wifi", count: 5 }] }), label)).toEqual(["People who found you mostly had Wi-Fi switched on."]);
    expect(highlights(summary({ this: { ...zero, profile_view: 20 }, filters: [{ filter: "outlets", count: 4 }] }), label)).toEqual(["Power outlets was the filter people used most to find you."]);
    expect(highlights(summary({ this: { ...zero, profile_view: 20 }, filters: [{ filter: "wifi", count: 2 }] }), label)).toEqual([]);
  });

  it("keeps at most three, in rule order, with drops last", () => {
    const s = summary({
      this: { ...zero, profile_view: 5, directions_tap: 20, reviews: 1, saves: 4 },
      last: { ...zero, profile_view: 30, directions_tap: 10 },
      rating_now: { average: 4, count: 3 },
      rating_before: { average: 4, count: 2 },
      busiest: { dow: 1, block: "morning", count: 3 },
    });
    expect(highlights(s, label)).toEqual([
      "Directions taps doubled: 10 → 20.",
      "1 new review; your rating stays at 4.0.",
      "Most people looked you up on Monday mornings.",
    ]);
    expect(highlights(s, label, 10).at(-1)).toBe("Page views fell by half or more: 30 → 5.");
  });

  it("has nothing to say about an empty month", () => expect(highlights(summary(), label)).toEqual([]));
});

describe("months", () => {
  it("finds the Manila month", () => {
    expect(manilaMonth(new Date("2026-11-30T16:30:00Z"))).toBe("2026-12-01");
    expect(manilaMonth(new Date("2026-11-30T15:30:00Z"))).toBe("2026-11-01");
  });
  it("lists months newest first back to the first one with data", () => {
    expect(monthOptions("2027-02-01", "2026-11-01")).toEqual(["2027-02-01", "2027-01-01", "2026-12-01", "2026-11-01"]);
    expect(monthOptions("2026-12-01", null)).toEqual(["2026-12-01"]);
    expect(monthOptions("2026-12-01", "2020-01-01", 3)).toHaveLength(3);
  });
  it("labels months and steps back across a year", () => {
    expect(monthLabel("2026-11-01")).toBe("November 2026");
    expect(monthLabel("2026-12-01", "2026-12-01")).toBe("December 2026 (so far)");
    expect(previousMonth("2027-01-01")).toBe("2026-12-01");
  });
});

describe("comparing a month in progress", () => {
  it("names the same days of last month", () => {
    expect(comparedWith({ month: "2026-12-01", partial_through: "2026-12-06" })).toBe("Nov 1–⁠6");
    expect(comparedWith({ month: "2026-01-01", partial_through: "2026-01-01" })).toBe("Dec 1");
    expect(comparedWith({ month: "2026-11-01", partial_through: null })).toBe("last month");
  });
  it("uses that name in the comparison", () => {
    expect(compareText(60, 50, "Nov 1–6")).toBe("Up 20% from Nov 1–6");
    expect(compareText(0, 0, "Nov 1–6")).toBe("None, same as Nov 1–6");
    expect(compareText(0, 0)).toBe("None either month");
  });
});
