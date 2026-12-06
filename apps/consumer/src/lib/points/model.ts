// Points system (approved 2026-12-06): the shapes the screens use and the pure
// rules for turning ledger rows into what a visitor reads. Loading lives in
// ./server.ts; the earning itself happens in the database (points_system
// migration), so nothing here can give points.

export type Reason =
  | "review" | "review_photo" | "first_review" | "amenity_confirm" | "outdated_report"
  | "check_in" | "streak" | "referral" | "referral_milestone" | "award_given" | "award_received"
  | "admin_adjustment" | "revoked" | "voucher_redeem" | "voucher_refund";

export type EarnRule = { key: string; label: string; note: string; points: number };
export type Badge = { key: string; label: string; earned: boolean; hint: string };
export type PointEvent = { id: string; label: string; place: string; when: string; amount: number };
export type NextBadge = { label: string; done: number; of: number; unit: string };
export type Reward = { id: string; title: string; cafe: string; cost: number; left: number };

export interface PointsSummary {
  balance: number;
  history: PointEvent[];
  badges: Badge[];
  nextBadge: NextBadge | null;
  rules: EarnRule[];
  vouchers: boolean;
}

const RULE_LABEL: Partial<Record<Reason, string>> = {
  review: "Write a review",
  review_photo: "Add a photo to your review",
  first_review: "First review of a cafe",
  outdated_report: "Report outdated info",
  amenity_confirm: "Confirm a cafe detail",
  referral: "Invite a friend",
  check_in: "Check in at a cafe",
};

const RULE_ORDER: Reason[] = ["review", "review_photo", "first_review", "outdated_report", "amenity_confirm", "referral", "check_in"];

/** The "How to earn" list from the admin's current values: only actions that are on. */
export function earnRules(rows: { reason: string; points: number; daily_limit: number | null; enabled: boolean }[]): EarnRule[] {
  return RULE_ORDER.flatMap((key) => {
    const r = rows.find((x) => x.reason === key);
    if (!r || !r.enabled || r.points <= 0) return [];
    const limit = r.daily_limit ? `Up to ${r.daily_limit} a day` : "";
    const note =
      key === "review" ? "One per cafe"
      : key === "first_review" ? "Bonus on top"
      : key === "outdated_report" ? ["When it's confirmed", limit].filter(Boolean).join(" · ")
      : key === "referral" ? "After their first review"
      : limit;
    return [{ key, label: RULE_LABEL[key]!, note, points: r.points }];
  });
}

/** What a ledger row says in "Recent points". `reversed` is the reason a take-back undoes. */
export function eventLabel(reason: Reason, reversed?: Reason | null): string {
  switch (reason) {
    case "review": return "Review";
    case "review_photo": return "Photo with review";
    case "first_review": return "First review of a cafe";
    case "amenity_confirm": return "Confirmed a cafe detail";
    case "outdated_report": return "Reported outdated info";
    case "referral": return "Invited a friend";
    case "check_in": return "Check-in";
    case "admin_adjustment": return "From Visita";
    case "voucher_redeem": return "Reward";
    case "voucher_refund": return "Reward code ran out, points back";
    case "revoked":
      return reversed === "review" ? "Review removed"
        : reversed === "review_photo" ? "Photo removed"
        : reversed === "first_review" ? "First-review bonus removed"
        : "Points removed";
    default: return "Points";
  }
}

/** "today", "yesterday" or "2 Dec", in Manila. */
export function whenLabel(iso: string, now: Date): string {
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila" }).format(d);
  const d = new Date(iso);
  if (day(d) === day(now)) return "today";
  if (day(d) === day(new Date(now.getTime() - 86_400_000))) return "yesterday";
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Manila", day: "numeric", month: "short" }).format(d);
}

// ---------------------------------------------------------------------------
// The card after posting or deleting a review.

export type ReviewPointsNotice =
  | { kind: "earned"; lines: { label: string; amount: number }[]; balance: number }
  | { kind: "removed"; lines: { label: string; amount: number }[]; balance: number }
  | { kind: "none"; balance: number };

const REVIEW_LINE: Partial<Record<Reason, string>> = { review: "Review", review_photo: "Photo", first_review: "First review of this cafe" };

/**
 * From the review's ledger rows written just now. Posting: what it earned, or
 * "none" when this cafe was already rewarded once (delete-and-repost). Deleting:
 * what was taken back. Null when there's nothing to say (points off, or never earned).
 */
export function reviewNotice(
  action: "post" | "delete",
  recent: { reason: Reason; amount: number; reversed: Reason | null }[],
  earnedBefore: boolean,
  balance: number,
): ReviewPointsNotice | null {
  const order = ["review", "review_photo", "first_review"] as Reason[];
  const sort = (a: { label: string }, b: { label: string }) =>
    order.indexOf(Object.keys(REVIEW_LINE).find((k) => REVIEW_LINE[k as Reason] === a.label) as Reason) -
    order.indexOf(Object.keys(REVIEW_LINE).find((k) => REVIEW_LINE[k as Reason] === b.label) as Reason);
  if (action === "post") {
    const lines = recent.filter((e) => e.amount > 0 && REVIEW_LINE[e.reason]).map((e) => ({ label: REVIEW_LINE[e.reason]!, amount: e.amount })).sort(sort);
    if (lines.length) return { kind: "earned", lines, balance };
    return earnedBefore ? { kind: "none", balance } : null;
  }
  const lines = recent
    .filter((e) => e.reason === "revoked" && e.reversed && REVIEW_LINE[e.reversed])
    .map((e) => ({ label: REVIEW_LINE[e.reversed!]!, amount: e.amount }))
    .sort(sort);
  return lines.length ? { kind: "removed", lines, balance } : null;
}

/** Progress toward the next badge: Explorer, then Photographer, then Fact checker. */
export function nextBadge(earned: Set<string>, counts: { reviewed: number; photos: number; confirms: number }, thresholds: Record<string, number>): NextBadge | null {
  const steps: [string, string, number, string][] = [
    ["explorer", "Explorer", counts.reviewed, "cafes reviewed"],
    ["photographer", "Photographer", counts.photos, "review photos"],
    ["fact_checker", "Fact checker", counts.confirms, "cafe details confirmed"],
  ];
  for (const [key, label, done, unit] of steps) {
    const of = thresholds[key];
    if (!of || earned.has(key)) continue;
    return { label, done: Math.min(done, of), of, unit };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Voucher codes.

/** mm:ss for the voucher countdown. */
export function countdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
