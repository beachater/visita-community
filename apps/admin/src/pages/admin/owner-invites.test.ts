import { describe, expect, it } from "vitest";
import { inviteMessage, isEmail, isPhone, normalizeEmail } from "./owner-invites";

describe("owner invites", () => {
  it("stores emails lowercase and checks them", () => {
    expect(normalizeEmail("  Maria.Santos@Gmail.com ")).toBe("maria.santos@gmail.com");
    expect(isEmail("maria@gmail.com")).toBe(true);
    expect(isEmail("maria@")).toBe(false);
    expect(isEmail("maria gmail.com")).toBe(false);
  });
  it("accepts mobiles and landlines", () => {
    expect(isPhone("0917 123 4567")).toBe(true);
    expect(isPhone("(088) 856-1234")).toBe(true);
    expect(isPhone("+63 917 123 4567")).toBe(true);
    expect(isPhone("call me")).toBe(false);
  });
  it("writes a sign-in message with the cafe, the email and the portal", () => {
    const m = inviteMessage("Lito's Meals and Cafe", "maria@gmail.com", "https://portal.visita.today");
    expect(m).toContain("Lito's Meals and Cafe");
    expect(m).toContain("maria@gmail.com");
    expect(m).toContain("https://portal.visita.today");
  });
});
