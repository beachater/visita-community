import { describe, expect, it } from "vitest";
import { isEmail, isRealPhone } from "./preview";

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
});
