import { describe, expect, it } from "vitest";
import type { MenuRow } from "./menu-form";
import { groupRows, isBlank, moveRow, movesFor, rowSummary } from "./menu-list";

const row = (name: string, section = "", price = ""): MenuRow => ({ name, price, section, note: "" });
const names = (rows: MenuRow[]) => rows.map((r) => r.name);

// Coffee and Pastries interleaved, plus one item without a section.
const menu = [row("Latte", "Coffee", "140"), row("Croissant", "Pastries"), row("Mocha", "Coffee"), row("Water"), row("Flat white", "Coffee "), row("Cookie", "Pastries")];

describe("groupRows", () => {
  it("groups by section in first-seen order, items without a section last", () => {
    const groups = groupRows(menu);
    expect(groups.map((g) => g.section)).toEqual(["Coffee", "Pastries", ""]);
    expect(groups[0]!.items.map((i) => [i.row.name, i.index])).toEqual([["Latte", 0], ["Mocha", 2], ["Flat white", 4]]);
  });
});

describe("rowSummary", () => {
  it("reads like the menu", () => {
    expect(rowSummary(row("Latte", "", "140"))).toEqual({ name: "Latte", price: "₱140" });
    expect(rowSummary(row("Cake", "", "1,250"))).toEqual({ name: "Cake", price: "₱1,250" });
    expect(rowSummary(row("Tea"))).toEqual({ name: "Tea", price: "" });
    expect(rowSummary(row("", "", "abc"))).toEqual({ name: "Untitled item", price: "abc" });
  });
});

describe("moving within a section", () => {
  it("offers only the moves that make sense", () => {
    expect(movesFor(menu, 0)).toEqual(["down", "bottom"]);
    expect(movesFor(menu, 2)).toEqual(["up", "down"]);
    expect(movesFor(menu, 4)).toEqual(["up", "top"]);
    expect(movesFor(menu, 3)).toEqual([]);
  });

  it("moves past items of other sections without disturbing them", () => {
    const down = moveRow(menu, 0, "down");
    expect(names(down.rows)).toEqual(["Mocha", "Croissant", "Latte", "Water", "Flat white", "Cookie"]);
    expect(down.rows[down.index]!.name).toBe("Latte");
    const up = moveRow(menu, 4, "up");
    expect(names(up.rows)).toEqual(["Latte", "Croissant", "Flat white", "Water", "Mocha", "Cookie"]);
    expect(up.rows[up.index]!.name).toBe("Flat white");
  });

  it("moves to the top or bottom of the section", () => {
    const top = moveRow(menu, 4, "top");
    expect(names(groupRows(top.rows)[0]!.items.map((i) => i.row))).toEqual(["Flat white", "Latte", "Mocha"]);
    expect(top.rows[top.index]!.name).toBe("Flat white");
    const bottom = moveRow(menu, 0, "bottom");
    expect(names(groupRows(bottom.rows)[0]!.items.map((i) => i.row))).toEqual(["Mocha", "Flat white", "Latte"]);
    expect(bottom.rows[bottom.index]!.name).toBe("Latte");
  });

  it("does nothing for a move that isn't possible", () => {
    expect(moveRow(menu, 0, "up")).toEqual({ rows: menu, index: 0 });
  });
});

it("knows a blank row", () => {
  expect(isBlank(row(" "))).toBe(true);
  expect(isBlank(row("", "Coffee"))).toBe(false);
});
