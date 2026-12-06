import { describe, expect, it } from "vitest";
import { countdown, earnRules, eventLabel, nextBadge, reviewNotice, whenLabel } from "./model";

describe("earnRules", () => {
  it("lists actions that are on, in order, with their notes", () => {
    const rules = earnRules([
      { reason: "amenity_confirm", points: 2, daily_limit: 5, enabled: true },
      { reason: "review", points: 20, daily_limit: null, enabled: true },
      { reason: "check_in", points: 10, daily_limit: 3, enabled: false },
      { reason: "first_review", points: 0, daily_limit: null, enabled: true },
    ]);
    expect(rules).toEqual([
      { key: "review", label: "Write a review", note: "One per cafe", points: 20 },
      { key: "amenity_confirm", label: "Confirm a cafe detail", note: "Up to 5 a day", points: 2 },
    ]);
  });
});

describe("reviewNotice", () => {
  it("shows what a new review earned, in order", () => {
    const n = reviewNotice("post", [
      { reason: "first_review", amount: 30, reversed: null },
      { reason: "review", amount: 20, reversed: null },
      { reason: "review_photo", amount: 10, reversed: null },
    ], false, 300);
    expect(n).toEqual({ kind: "earned", balance: 300, lines: [{ label: "Review", amount: 20 }, { label: "Photo", amount: 10 }, { label: "First review of this cafe", amount: 30 }] });
  });
  it("says no points on a repost, and nothing when points never applied", () => {
    expect(reviewNotice("post", [], true, 0)).toEqual({ kind: "none", balance: 0 });
    expect(reviewNotice("post", [], false, 0)).toBeNull();
  });
  it("shows what a delete took back", () => {
    const n = reviewNotice("delete", [{ reason: "revoked", amount: -20, reversed: "review" }, { reason: "revoked", amount: -30, reversed: "first_review" }], true, 0);
    expect(n).toEqual({ kind: "removed", balance: 0, lines: [{ label: "Review", amount: -20 }, { label: "First review of this cafe", amount: -30 }] });
    expect(reviewNotice("delete", [], true, 0)).toBeNull();
  });
});

describe("labels and progress", () => {
  it("labels take-backs by what they undo", () => {
    expect(eventLabel("revoked", "review_photo")).toBe("Photo removed");
    expect(eventLabel("voucher_redeem")).toBe("Reward");
  });
  it("says today, yesterday or the date in Manila", () => {
    const now = new Date("2026-12-06T10:00:00+08:00");
    expect(whenLabel("2026-12-06T00:30:00+08:00", now)).toBe("today");
    expect(whenLabel("2026-12-05T23:30:00+08:00", now)).toBe("yesterday");
    expect(whenLabel("2026-12-02T12:00:00+08:00", now)).toBe("2 Dec");
  });
  it("points at the next badge not yet earned", () => {
    const t = { explorer: 5, photographer: 10, fact_checker: 25 };
    expect(nextBadge(new Set(), { reviewed: 3, photos: 0, confirms: 0 }, t)).toEqual({ label: "Explorer", done: 3, of: 5, unit: "cafes reviewed" });
    expect(nextBadge(new Set(["explorer"]), { reviewed: 6, photos: 2, confirms: 0 }, t)?.label).toBe("Photographer");
    expect(nextBadge(new Set(["explorer", "photographer", "fact_checker"]), { reviewed: 9, photos: 9, confirms: 9 }, t)).toBeNull();
  });
  it("formats the countdown", () => {
    expect(countdown(872.4)).toBe("14:32");
    expect(countdown(-3)).toBe("0:00");
  });
});
