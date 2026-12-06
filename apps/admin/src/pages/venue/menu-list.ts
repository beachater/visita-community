import { parsePrice, type MenuRow } from "./menu-form";

// The phone menu editor (2026-12-06): compact rows grouped by section, a
// "Move" menu that moves an item within its section, and delete with Undo.
// Works on the same MenuRow list as menu-form.ts; nothing about the saved
// menu changes.

export interface MenuGroup {
  section: string;
  items: { row: MenuRow; index: number }[];
}

const sectionOf = (r: MenuRow) => r.section.trim();

/** Rows grouped by section, in the order sections first appear; items without a section last. */
export function groupRows(rows: MenuRow[]): MenuGroup[] {
  const groups = new Map<string, MenuGroup>();
  rows.forEach((row, index) => {
    const section = sectionOf(row);
    if (!groups.has(section)) groups.set(section, { section, items: [] });
    groups.get(section)!.items.push({ row, index });
  });
  const all = [...groups.values()];
  return [...all.filter((g) => g.section), ...all.filter((g) => !g.section)];
}

/** "Latte · ₱140" (or just the name when the price is blank). */
export function rowSummary(row: MenuRow): { name: string; price: string } {
  const name = row.name.trim() || "Untitled item";
  const parsed = parsePrice(row.price);
  const price = parsed.ok ? (parsed.value === undefined ? "" : `₱${parsed.value.toLocaleString("en-US")}`) : row.price.trim();
  return { name, price };
}

export type Move = "up" | "down" | "top" | "bottom";

/** Where an item can move within its section. */
export function movesFor(rows: MenuRow[], index: number): Move[] {
  const siblings = rows.map((r, i) => (sectionOf(r) === sectionOf(rows[index]!) ? i : -1)).filter((i) => i >= 0);
  const at = siblings.indexOf(index);
  const out: Move[] = [];
  if (at > 0) out.push("up");
  if (at < siblings.length - 1) out.push("down");
  if (at > 1) out.push("top");
  if (at < siblings.length - 2) out.push("bottom");
  return out;
}

/** Moves an item within its section; returns the new list and where the item ended up. */
export function moveRow(rows: MenuRow[], index: number, move: Move): { rows: MenuRow[]; index: number } {
  const siblings = rows.map((r, i) => (sectionOf(r) === sectionOf(rows[index]!) ? i : -1)).filter((i) => i >= 0);
  const at = siblings.indexOf(index);
  const target = { up: at - 1, down: at + 1, top: 0, bottom: siblings.length - 1 }[move];
  if (at < 0 || target < 0 || target >= siblings.length || target === at) return { rows, index };
  // Reorder the section's items among the places they already hold, so other
  // sections (and the order sections appear in) stay put.
  const items = siblings.map((i) => rows[i]!);
  const [item] = items.splice(at, 1);
  items.splice(target, 0, item!);
  const next = [...rows];
  siblings.forEach((pos, k) => (next[pos] = items[k]!));
  return { rows: next, index: siblings[target]! };
}

export const isBlank = (r: MenuRow) => !r.name.trim() && !r.price.trim() && !r.section.trim() && !r.note.trim();
