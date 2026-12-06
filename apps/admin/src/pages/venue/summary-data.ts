// The monthly summary (approved 2026-12-06): plain comparisons and a few
// highlights from fixed rules, from venue_monthly_summary(). Aggregates only.

export type Metric = "profile_view" | "search_appearance" | "walkthrough_open" | "directions_tap" | "saves" | "reviews";

export interface MonthNumbers {
  profile_view: number;
  walkthrough_open: number;
  directions_tap: number;
  search_appearance: number;
  reviews: number;
  review_average: number | null;
  saves: number;
  amenity_confirms: number;
  amenity_disputes: number;
  vouchers_used: number;
}

export interface Rating {
  average: number | null;
  count: number;
}

export type TimeBlock = "morning" | "afternoon" | "evening" | "night";

export interface MonthlySummary {
  month: string; // YYYY-MM-01
  /** Set while the month is in progress: `last` then covers the same days of last month. */
  partial_through?: string | null;
  first_month: string | null;
  this: MonthNumbers;
  last: MonthNumbers;
  rating_now: Rating;
  rating_before: Rating;
  busiest: { dow: number; block: TimeBlock; count: number } | null;
  filters: { filter: string; count: number }[];
}

export const METRIC_LABEL: Record<Metric, string> = {
  profile_view: "Page views",
  search_appearance: "Showed up in search",
  walkthrough_open: "Walkthrough opens",
  directions_tap: "Directions taps",
  saves: "Saves",
  reviews: "New reviews",
};

/**
 * This month against last month in words. A percentage only when last month
 * had at least 10, since small numbers make big, meaningless percentages.
 * `than` names what it is compared with ("Nov 1–6" while a month is in progress).
 */
export function compareText(now: number, before: number, than = "last month"): string {
  if (now === before) return before === 0 ? (than === "last month" ? "None either month" : `None, same as ${than}`) : `Same as ${than}`;
  if (before >= 10) {
    const pct = Math.round(((now - before) / before) * 100);
    if (pct === 0) return `About the same as ${than}`;
    return pct > 0 ? `Up ${pct}% from ${than}` : `Down ${-pct}% from ${than}`;
  }
  return now > before ? `Up from ${before} to ${now}` : `Down from ${before} to ${now}`;
}

export type Trend = "up" | "down" | "same";
export const trend = (now: number, before: number): Trend => (now > before ? "up" : now < before ? "down" : "same");

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const BLOCK_WORDS: Record<TimeBlock, string> = { morning: "mornings", afternoon: "afternoons", evening: "evenings", night: "nights" };

export const rating = (n: number) => n.toFixed(1);

/**
 * Two or three highlights, from fixed rules in a fixed order: numbers that
 * doubled, new reviews, the busiest time, the top filter, saves, then big
 * drops. Nothing is guessed: each rule needs enough data to say it plainly.
 */
export function highlights(s: MonthlySummary, filterLabel: (key: string) => string, max = 3): string[] {
  const out: string[] = [];
  const growth: { ratio: number; text: string }[] = [];
  const drops: { ratio: number; text: string }[] = [];
  for (const key of ["profile_view", "directions_tap", "walkthrough_open", "search_appearance", "saves"] as const) {
    const now = s.this[key];
    const before = s.last[key];
    const label = METRIC_LABEL[key];
    if (before >= 5 && now >= before * 2) {
      const ratio = now / before;
      const how = ratio >= 3 ? `went up ${Math.floor(ratio)} times` : "doubled";
      growth.push({ ratio, text: `${label} ${how}: ${before} → ${now}.` });
    } else if (before >= 10 && now * 2 <= before) {
      drops.push({ ratio: before / Math.max(1, now), text: `${label} fell by half or more: ${before} → ${now}.` });
    }
  }
  growth.sort((a, b) => b.ratio - a.ratio).forEach((g) => out.push(g.text));

  if (s.this.reviews > 0) {
    const n = s.this.reviews;
    const head = `${n} new ${n === 1 ? "review" : "reviews"}`;
    const now = s.rating_now.average;
    const before = s.rating_before.average;
    if (now === null) out.push(`${head}.`);
    else if (before === null) out.push(`${head}; your rating is ${rating(now)}.`);
    else if (rating(now) === rating(before)) out.push(`${head}; your rating stays at ${rating(now)}.`);
    else out.push(`${head}; your rating is ${rating(now)} (was ${rating(before)}).`);
  }

  if (s.busiest) {
    out.push(`Most people looked you up on ${DAY_NAMES[s.busiest.dow - 1]} ${BLOCK_WORDS[s.busiest.block]}.`);
  }

  const top = s.filters[0];
  if (top && top.count >= 3) {
    const label = filterLabel(top.filter);
    out.push(
      top.count * 2 >= s.this.profile_view
        ? `People who found you mostly had ${label} switched on.`
        : `${label} was the filter people used most to find you.`,
    );
  }

  if (s.this.saves >= 3) out.push(`${s.this.saves} people saved your cafe.`);

  drops.sort((a, b) => b.ratio - a.ratio).forEach((d) => out.push(d.text));
  return out.slice(0, max);
}

/** The Manila month (YYYY-MM-01) that `now` falls in. */
export function manilaMonth(now: Date): string {
  const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit" }).format(now).split("-");
  return `${y}-${m}-01`;
}

/** Months to pick from, newest first: this month back to the first one with data (at most 24). */
export function monthOptions(current: string, first: string | null, limit = 24): string[] {
  const out: string[] = [];
  let [y, m] = current.split("-").map(Number) as [number, number];
  const stop = first && first < current ? first : current;
  while (out.length < limit) {
    const key = `${y}-${String(m).padStart(2, "0")}-01`;
    out.push(key);
    if (key <= stop) break;
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return out;
}

export function monthLabel(month: string, current?: string): string {
  const label = new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}T00:00:00Z`));
  return month === current ? `${label} (so far)` : label;
}

/** What a month is compared with: "last month", or "Nov 1–6" while it is in progress. */
export function comparedWith(s: Pick<MonthlySummary, "month" | "partial_through">): string {
  if (!s.partial_through) return "last month";
  const prev = previousMonth(s.month);
  const name = new Intl.DateTimeFormat("en-PH", { month: "short", timeZone: "UTC" }).format(new Date(`${prev}T00:00:00Z`));
  const day = Number(s.partial_through.slice(8, 10));
  // No line break inside "Nov 1–6".
  return day === 1 ? `${name} 1` : `${name} 1–⁠${day}`;
}

export function previousMonth(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
}
