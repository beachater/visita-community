import type { Weekday, WeeklyHours } from "@visita/shared-types";

// OpenStreetMap's opening_hours for the other cafes on the regular map
// (2026-12-08), turned into the WeeklyHours our cafe cards already read (one
// span per day). Only the common forms are understood: "24/7",
// "Mo-Sa 08:00-22:00; Su 09:00-20:00", "Mo,We 10:00-18:00", "Su off". Anything
// else (two spans in a day, holidays, sunrise, months) returns null, and the
// card shows no hours rather than a guess. The full opening_hours library is
// about 100 KB; this covers what CDO's cafes use.

const DAYS: Record<string, Weekday> = { mo: "mon", tu: "tue", we: "wed", th: "thu", fr: "fri", sa: "sat", su: "sun" };
const ORDER: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

function days(spec: string): Weekday[] | null {
  const out: Weekday[] = [];
  for (const token of spec.split(",")) {
    const [from, to, extra] = token.split("-");
    const a = DAYS[from?.toLowerCase() ?? ""];
    if (!a || extra !== undefined) return null;
    if (to === undefined) {
      out.push(a);
      continue;
    }
    const b = DAYS[to.toLowerCase()];
    if (!b) return null;
    // Ranges can wrap the week: "Fr-Mo".
    for (let i = ORDER.indexOf(a); ; i = (i + 1) % 7) {
      out.push(ORDER[i]!);
      if (ORDER[i] === b) break;
    }
  }
  return out;
}

function time(t: string, isClose: boolean): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (min > 59 || h > 24 || (h === 24 && (min > 0 || !isClose))) return null;
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}

export function parseOsmHours(raw: string | null | undefined): WeeklyHours | null {
  const s = raw?.trim().replace(/\s*-\s*/g, "-").replace(/\s+/g, " ");
  if (!s) return null;
  if (s === "24/7") return Object.fromEntries(ORDER.map((d) => [d, ["00:00", "00:00"]])) as WeeklyHours;

  // Unmentioned days are closed (OSM's rule); later rules override earlier ones.
  const hours: WeeklyHours = Object.fromEntries(ORDER.map((d) => [d, null]));
  // "Mo-Sa 08:00-22:00, Su 09:00-20:00": a comma after a time also starts a new rule.
  const rules = s.split(/;|(?<=\d|off|closed),\s*(?=(?:Mo|Tu|We|Th|Fr|Sa|Su)\b)/i).map((r) => r.trim()).filter(Boolean);
  if (!rules.length) return null;
  for (const rule of rules) {
    const m = /^(?:([A-Za-z,-]+) )?(off|closed|\d{1,2}:\d{2}-\d{1,2}:\d{2})$/i.exec(rule);
    if (!m) return null;
    const which = m[1] ? days(m[1]) : ORDER;
    if (!which) return null;
    let span: [string, string] | null = null;
    if (!/^(off|closed)$/i.test(m[2]!)) {
      const [o, c] = m[2]!.split("-");
      const open = time(o!, false);
      const close = time(c!, true);
      if (!open || !close) return null;
      span = [open, close];
    }
    for (const d of which) hours[d] = span;
  }
  return hours;
}
