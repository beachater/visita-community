import { describe, expect, it } from "vitest";
import { telHref, viberHref } from "./preview";

describe("phone links", () => {
  it("turns a PH mobile into tel/viber links", () => {
    expect(telHref("0917 123 4567")).toBe("tel:+639171234567");
    expect(telHref("+63 917 123 4567")).toBe("tel:+639171234567");
    expect(viberHref("0917-123-4567")).toBe("viber://chat?number=%2B639171234567");
  });
  it("gives nothing for a placeholder", () => {
    expect(telHref("09xx xxx xxxx")).toBeNull();
    expect(telHref(null)).toBeNull();
  });
});
