import { describe, expect, it } from "vitest";
import { formatTime, groupedRows, isOpen247, isOpenAt, openProgress, todaySummary, venueClock, weeklyRows } from "./hours";

// Manila is UTC+8 with no daylight saving. 2026-09-25 is a Friday.
const at = (manilaIso: string) => new Date(`${manilaIso}+08:00`);

describe("venueClock", () => {
  it("reads the time in Manila regardless of the device's zone", () => {
    expect(venueClock(at("2026-09-25T09:30"))).toEqual({ day: "fri", minutes: 570 });
  });
});

describe("isOpenAt", () => {
  const friday = { fri: ["10:00", "22:00"] as [string, string] };

  it("is closed before opening time", () => expect(isOpenAt(friday, at("2026-09-25T09:59"))).toBe(false));
  it("is open from opening time", () => expect(isOpenAt(friday, at("2026-09-25T10:00"))).toBe(true));
  it("is closed at closing time", () => expect(isOpenAt(friday, at("2026-09-25T22:00"))).toBe(false));
  it("says nothing when today's hours are unknown", () => expect(isOpenAt(friday, at("2026-09-26T12:00"))).toBeNull());
  it("is closed on a day marked closed", () => expect(isOpenAt({ sat: null }, at("2026-09-26T12:00"))).toBe(false));
  it("says nothing when there are no hours", () => expect(isOpenAt(null, at("2026-09-25T12:00"))).toBeNull());

  describe("overnight spans", () => {
    const night = { fri: ["18:00", "02:00"] as [string, string], sat: null };
    it("is open late on the opening day", () => expect(isOpenAt(night, at("2026-09-25T23:30"))).toBe(true));
    it("stays open past midnight into a closed day", () => expect(isOpenAt(night, at("2026-09-26T01:30"))).toBe(true));
    it("closes at the overnight closing time", () => expect(isOpenAt(night, at("2026-09-26T02:00"))).toBe(false));
  });

  it("treats 00:00–00:00 as open all day", () => expect(isOpenAt({ fri: ["00:00", "00:00"] }, at("2026-09-25T03:00"))).toBe(true));
  it("treats 00:00–24:00 as open all day", () => expect(isOpenAt({ fri: ["00:00", "24:00"] }, at("2026-09-25T23:59"))).toBe(true));
});

describe("formatTime", () => {
  it.each([
    ["08:00", "8:00 AM"],
    ["12:30", "12:30 PM"],
    ["00:15", "12:15 AM"],
    ["24:00", "12:00 AM"],
  ])("%s → %s", (input, expected) => expect(formatTime(input)).toBe(expected));
});

describe("weeklyRows", () => {
  const rows = weeklyRows({ fri: ["10:00", "22:00"], sun: null, mon: ["00:00", "00:00"] });
  it("leaves unknown days unknown", () => expect(rows.find((r) => r.day === "tue")!.text).toBeNull());
  it("formats an open day", () => expect(rows.find((r) => r.day === "fri")!.text).toBe("10:00 AM – 10:00 PM"));
  it("marks a closed day", () => expect(rows.find((r) => r.day === "sun")!.text).toBe("Closed"));
  it("marks a 24-hour day", () => expect(rows.find((r) => r.day === "mon")!.text).toBe("Open 24 hours"));
  it("starts the week on Monday", () => expect(rows.map((r) => r.day)).toEqual(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]));
});

describe("isOpen247", () => {
  const allDay = ["00:00", "00:00"] as [string, string];
  it("needs every day open all day", () =>
    expect(isOpen247({ mon: allDay, tue: allDay, wed: allDay, thu: allDay, fri: allDay, sat: allDay, sun: allDay })).toBe(true));
  it("is false when one day is missing", () =>
    expect(isOpen247({ mon: allDay, tue: allDay, wed: allDay, thu: allDay, fri: allDay, sat: allDay })).toBe(false));
});

describe("compact times", () => {
  it("drops :00 on the hour", () => expect(formatTime("10:00", true)).toBe("10 AM"));
  it("keeps minutes otherwise", () => expect(formatTime("21:30", true)).toBe("9:30 PM"));
  it("writes the week compactly", () =>
    expect(weeklyRows({ fri: ["10:00", "22:00"] }, true).find((r) => r.day === "fri")!.text).toBe("10 AM – 10 PM"));
  it("treats 00:00–24:00 as 24 hours", () =>
    expect(weeklyRows({ fri: ["00:00", "24:00"] }).find((r) => r.day === "fri")!.text).toBe("Open 24 hours"));
});

describe("todaySummary", () => {
  const week = { thu: ["10:00", "22:00"], fri: ["10:00", "22:00"], sat: null, sun: ["08:00", "12:00"] } as Record<string, [string, string] | null>;

  it("says when hours aren't listed", () => expect(todaySummary(null, at("2026-09-25T12:00")).note).toBe("Hours not listed yet"));
  it("shows today's hours and the closing countdown", () =>
    expect(todaySummary(week, at("2026-09-25T19:00"))).toEqual({ open: true, hours: "10 AM – 10 PM", note: "closes in 3 h" }));
  it("counts minutes in the last hour", () => expect(todaySummary(week, at("2026-09-25T21:35")).note).toBe("closes in 25 min"));
  it("opens later today", () => expect(todaySummary(week, at("2026-09-25T08:00")).note).toBe("Closed · opens 10 AM"));
  it("skips closed days to the next opening", () => expect(todaySummary(week, at("2026-09-25T23:00")).note).toBe("Closed · opens Sun 8 AM"));
  it("says tomorrow for the next day", () => expect(todaySummary(week, at("2026-09-26T12:00")).note).toBe("Closed · opens tomorrow 8 AM"));
  it("stops at an unknown day rather than guess", () => expect(todaySummary(week, at("2026-09-27T13:00")).note).toBe("Closed"));
  it("says when today isn't listed", () =>
    expect(todaySummary({ fri: ["10:00", "22:00"] }, at("2026-09-26T12:00"))).toEqual({ open: null, hours: null, note: "Today's hours not listed yet" }));
  it("follows an overnight span into the next morning", () =>
    expect(todaySummary({ fri: ["18:00", "02:00"], sat: null }, at("2026-09-26T01:00"))).toEqual({ open: true, hours: "6 PM – 2 AM", note: "closes in 1 h" }));
  it("has no countdown for 24 hours", () =>
    expect(todaySummary({ fri: ["00:00", "00:00"] }, at("2026-09-25T03:00"))).toEqual({ open: true, hours: "Open 24 hours", note: "" }));
});

describe("groupedRows", () => {
  const nine = ["09:00", "21:00"] as [string, string];
  const late = ["09:00", "22:00"] as [string, string];
  const sun = ["10:00", "20:00"] as [string, string];
  const labels = (g: ReturnType<typeof groupedRows>) => g.map((r) => `${r.label}: ${r.text}`);

  it("says Every day when all seven match", () => {
    const h = { mon: nine, tue: nine, wed: nine, thu: nine, fri: nine, sat: nine, sun: nine };
    expect(labels(groupedRows(h))).toEqual(["Every day: 9 AM – 9 PM"]);
  });

  it("groups neighbours with the same hours", () => {
    const h = { mon: nine, tue: nine, wed: nine, thu: nine, fri: late, sat: late, sun };
    expect(labels(groupedRows(h))).toEqual(["Mon – Thu: 9 AM – 9 PM", "Fri – Sat: 9 AM – 10 PM", "Sun: 10 AM – 8 PM"]);
    expect(groupedRows(h, true)[0]!.label).toBe("Monday – Thursday");
  });

  it("keeps a closed day and doesn't merge across a different day", () => {
    const h = { mon: null, tue: nine, wed: late, thu: nine, fri: nine, sat: nine, sun: nine };
    expect(labels(groupedRows(h))).toEqual(["Mon: Closed", "Tue: 9 AM – 9 PM", "Wed: 9 AM – 10 PM", "Thu – Sun: 9 AM – 9 PM"]);
  });

  it("marks past midnight and unknown days", () => {
    const h = { fri: ["18:00", "02:00"] as [string, string], sat: ["00:00", "00:00"] as [string, string] };
    expect(labels(groupedRows(h))).toEqual(["Mon – Thu: Not listed", "Fri: 6 PM – 2 AM (next day)", "Sat: Open 24 hours", "Sun: Not listed"]);
  });
});

describe("openProgress", () => {
  const h = { sat: ["10:00", "20:00"] as [string, string], fri: ["18:00", "02:00"] as [string, string] };
  it("is how far through today's hours it is", () => {
    expect(openProgress(h, at("2026-12-05T15:00:00"))).toBeCloseTo(0.5);
    expect(openProgress(h, at("2026-12-05T21:00:00"))).toBe(0);
  });
  it("counts last night's span after midnight", () => {
    expect(openProgress(h, at("2026-12-05T01:00:00"))).toBeCloseTo(7 / 8);
  });
});
