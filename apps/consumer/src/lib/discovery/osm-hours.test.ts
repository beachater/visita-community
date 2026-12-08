import { describe, expect, it } from "vitest";
import { parseOsmHours } from "./osm-hours";

const week = (span: [string, string] | null) => ({ mon: span, tue: span, wed: span, thu: span, fri: span, sat: span, sun: span });

describe("parseOsmHours", () => {
  it("reads 24/7 as open all day, every day", () => expect(parseOsmHours("24/7")).toEqual(week(["00:00", "00:00"])));

  it("reads one rule for the week", () => expect(parseOsmHours("Mo-Su 07:00-22:00")).toEqual(week(["07:00", "22:00"])));

  it("reads a time with no days as every day", () => expect(parseOsmHours("08:00-24:00")).toEqual(week(["08:00", "24:00"])));

  it("reads several rules, closed days and unmentioned days as closed", () =>
    expect(parseOsmHours("Mo-Fr 08:00-22:00; Sa 9:00-23:00; Su off")).toEqual({
      mon: ["08:00", "22:00"],
      tue: ["08:00", "22:00"],
      wed: ["08:00", "22:00"],
      thu: ["08:00", "22:00"],
      fri: ["08:00", "22:00"],
      sat: ["09:00", "23:00"],
      sun: null,
    }));

  it("reads day lists, wrapping ranges and later rules overriding earlier ones", () => {
    expect(parseOsmHours("Mo,We 10:00-18:00")).toEqual({ ...week(null), mon: ["10:00", "18:00"], wed: ["10:00", "18:00"] });
    expect(parseOsmHours("Fr-Mo 18:00-02:00")).toEqual({ ...week(null), fri: ["18:00", "02:00"], sat: ["18:00", "02:00"], sun: ["18:00", "02:00"], mon: ["18:00", "02:00"] });
    expect(parseOsmHours("Mo-Su 08:00-20:00; Tu closed")).toEqual({ ...week(["08:00", "20:00"]), tue: null });
  });

  it("tolerates spaces around dashes and commas between rules", () =>
    expect(parseOsmHours("Mo - Sa 08:00 - 22:00, Su 09:00-20:00")).toEqual({ ...week(["08:00", "22:00"]), sun: ["09:00", "20:00"] }));

  it("gives up on anything it can't read for sure", () => {
    for (const raw of ["Mo-Fr 10:00-14:00,16:00-22:00", "Mo-Fr 08:00-17:00; PH off", "sunrise-sunset", "Jan-Mar Mo 08:00-12:00", "Mo 25:00-26:00", "Mo 24:00-02:00", "Mo 08:00+", "open", "", null, undefined]) {
      expect(parseOsmHours(raw)).toBeNull();
    }
  });
});
