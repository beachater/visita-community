import { describe, expect, it } from "vitest";
import { isEmail, isRealPhone, searchSnippet, slugify } from "./preview";

describe("content preview helpers", () => {
  it("only treats a real PH mobile as a phone", () => {
    expect(isRealPhone("09xxxxx")).toBe(false);
    expect(isRealPhone("0917 123 4567")).toBe(true);
    expect(isRealPhone("+63 917 123 4567")).toBe(true);
  });
  it("checks emails", () => {
    expect(isEmail("andrewbautro@example.com")).toBe(true);
    expect(isEmail("andrew@")).toBe(false);
  });
  it("makes slugs and search snippets", () => {
    expect(slugify("The best cafés to work from in CDO!")).toBe("the-best-cafes-to-work-from-in-cdo");
    expect(searchSnippet("## Intro\nWe spent two days [cafe:sonnys] working.")).toBe("Intro We spent two days working.");
    expect(searchSnippet("word ".repeat(60)).length).toBeLessThanOrEqual(155);
  });
});
