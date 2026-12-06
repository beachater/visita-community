import { describe, expect, it } from "vitest";
import type { WeeklyHours } from "@visita/shared-types";
import { copyToAll, hoursFromRows, rowsFromHours, sameEveryDay, type DayRow } from "./hours-form";

describe("hours editor round-trip", () => {
  it("turns stored hours into one row per day, unknown days included", () => {
    const rows = rowsFromHours({ mon: ["08:00", "20:00"], sun: null });
    expect(rows).toHaveLength(7);
    expect(rows[0]).toMatchObject({ day: "mon", state: "open", opens: "08:00", closes: "20:00", overnight: false });
    expect(rows[1]).toMatchObject({ day: "tue", state: "unknown" });
    expect(rows[6]).toMatchObject({ day: "sun", state: "closed" });
  });
  it("marks a span past midnight as overnight", () =>
    expect(rowsFromHours({ fri: ["18:00", "02:00"] })[4]).toMatchObject({ state: "open", overnight: true }));
  it("round-trips, including overnight and closed days", () => {
    const hours: WeeklyHours = { mon: ["08:00", "20:00"], fri: ["18:00", "02:00"], sat: ["00:00", "00:00"], sun: null };
    expect(hoursFromRows(rowsFromHours({ ...hours }))).toEqual(hours);
  });
  it("stores nothing when every day is unknown", () => expect(hoursFromRows(rowsFromHours(null))).toBeNull());
  it("leaves unknown days out rather than guessing", () => {
    const rows: DayRow[] = rowsFromHours(null).map((r) => (r.day === "wed" ? { ...r, state: "open", opens: "09:00", closes: "17:00" } : r));
    expect(hoursFromRows(rows)).toEqual({ wed: ["09:00", "17:00"] });
  });
});

describe("same hours every day", () => {
  it("sees when every day matches, ignoring times on days that are not open", () => {
    const open = rowsFromHours({ mon: ["08:00", "20:00"], tue: ["08:00", "20:00"], wed: ["08:00", "20:00"], thu: ["08:00", "20:00"], fri: ["08:00", "20:00"], sat: ["08:00", "20:00"], sun: ["08:00", "20:00"] });
    expect(sameEveryDay(open)).toBe(true);
    expect(sameEveryDay(rowsFromHours(null))).toBe(true);
    expect(sameEveryDay(rowsFromHours({ mon: ["08:00", "20:00"] }))).toBe(false);
    expect(sameEveryDay(open.map((r, i) => (i === 3 ? { ...r, closes: "22:00" } : r)))).toBe(false);
  });
  it("copies one day to all, overnight included", () => {
    const rows = copyToAll(rowsFromHours(null), { day: "fri", state: "open", opens: "18:00", closes: "02:00", overnight: true });
    expect(rows.map((r) => r.day)).toEqual(["mon", "tue", "wed", "thu", "fri", "sat", "sun"]);
    expect(hoursFromRows(rows)?.sun).toEqual(["18:00", "02:00"]);
    expect(rows.every((r) => r.overnight)).toBe(true);
  });
});
