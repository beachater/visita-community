import { earnRules, eventLabel, nextBadge, reviewNotice, whenLabel, type Badge, type PointsSummary, type Reason, type Reward, type ReviewPointsNotice } from "./model";

// Points system reads, as the signed-in visitor (RLS: your own ledger only).
// Anything going wrong, including a database without the points tables yet,
// reads as "points off", so the site looks exactly as before.

type Db = NonNullable<App.Locals["supabase"]>;

export type PointsSwitches = { points: boolean; vouchers: boolean };

export async function pointsSwitches(db: Db | null): Promise<PointsSwitches> {
  if (!db) return { points: false, vouchers: false };
  const { data, error } = await db.from("platform_settings").select("points_enabled, vouchers_enabled").maybeSingle();
  if (error || !data) return { points: false, vouchers: false };
  return { points: data.points_enabled, vouchers: data.points_enabled && data.vouchers_enabled };
}

export async function pointsBalance(db: Db, userId: string): Promise<number> {
  const { data } = await db.from("point_balances").select("balance").eq("user_id", userId).maybeSingle();
  return data?.balance ?? 0;
}

const BADGE_ORDER = ["first_review", "founding_member", "explorer", "photographer", "fact_checker"];

export async function loadPointsSummary(db: Db, userId: string, now = new Date()): Promise<PointsSummary | null> {
  const switches = await pointsSwitches(db);
  if (!switches.points) return null;
  try {
    // Codes that ran out unused give points back; new badges (Founding member) show.
    await Promise.all([db.rpc("settle_my_vouchers"), db.rpc("refresh_my_badges")]);

    const [events, balance, badges, mine, rules, reviews, confirms] = await Promise.all([
      db.from("point_events").select("id, amount, reason, source_id, reverses, note, created_at").eq("user_id", userId).order("created_at", { ascending: false }).order("id", { ascending: false }).limit(20),
      pointsBalance(db, userId),
      db.from("badges").select("id, name, description, threshold").in("id", BADGE_ORDER),
      db.from("user_badges").select("badge_id").eq("user_id", userId),
      db.from("point_rules").select("reason, points, daily_limit, enabled"),
      db.from("reviews").select("venue_id, photo_url").eq("author_id", userId).eq("status", "visible"),
      db.from("amenity_reports").select("id", { count: "exact", head: true }).eq("profile_id", userId).eq("verdict", "confirm"),
    ]);
    if (events.error) throw events.error;

    const rows = events.data ?? [];
    // What each take-back undid, and where each row happened.
    const reversedIds = rows.map((e) => e.reverses).filter((x): x is number => x !== null);
    const reversed = reversedIds.length ? (await db.from("point_events").select("id, reason, source_id").in("id", reversedIds)).data ?? [] : [];
    const reversedBy = new Map(reversed.map((r) => [r.id, r]));
    const sourceOf = (e: (typeof rows)[number]) => (e.reason === "revoked" ? (reversedBy.get(e.reverses!)?.source_id ?? null) : e.source_id);
    const reasonOf = (e: (typeof rows)[number]) => (e.reason === "revoked" ? ((reversedBy.get(e.reverses!)?.reason as Reason | undefined) ?? null) : (e.reason as Reason));

    const venueSources = new Set<string>();
    const reportSources = new Set<string>();
    const redemptionSources = new Set<string>();
    for (const e of rows) {
      const src = sourceOf(e);
      const why = reasonOf(e);
      if (!src || !why) continue;
      if (why === "review" || why === "review_photo" || why === "first_review") venueSources.add(src);
      else if (why === "amenity_confirm" || why === "outdated_report") reportSources.add(src);
      else if (why === "voucher_redeem" || why === "voucher_refund") redemptionSources.add(src);
    }
    const reports = reportSources.size ? (await db.from("amenity_reports").select("id, venue_id").in("id", [...reportSources])).data ?? [] : [];
    reports.forEach((r) => venueSources.add(r.venue_id));
    const redemptions = redemptionSources.size ? (await db.from("voucher_redemptions").select("id, voucher_id").in("id", [...redemptionSources])).data ?? [] : [];
    const vouchers = redemptions.length ? (await db.from("vouchers").select("id, title, venue_id").in("id", redemptions.map((r) => r.voucher_id))).data ?? [] : [];
    vouchers.forEach((v) => venueSources.add(v.venue_id));
    const venues = venueSources.size ? (await db.from("venues").select("id, name").in("id", [...venueSources])).data ?? [] : [];
    const venueName = new Map(venues.map((v) => [v.id, v.name]));
    const reportVenue = new Map(reports.map((r) => [r.id, r.venue_id]));
    const redemptionVoucher = new Map(redemptions.map((r) => [r.id, vouchers.find((v) => v.id === r.voucher_id)]));

    const history = rows.map((e) => {
      const why = reasonOf(e);
      const src = sourceOf(e);
      let place = "";
      if (why === "review" || why === "review_photo" || why === "first_review") place = (src && venueName.get(src)) ?? "";
      else if (why === "amenity_confirm" || why === "outdated_report") place = (src && venueName.get(reportVenue.get(src) ?? "")) ?? "";
      else if (why === "voucher_redeem" || why === "voucher_refund") {
        const v = src ? redemptionVoucher.get(src) : undefined;
        place = v ? `${v.title} · ${venueName.get(v.venue_id) ?? ""}` : "";
      } else if (e.reason === "admin_adjustment") place = e.note ?? "";
      const label = e.reason === "voucher_redeem" ? "Reward" : eventLabel(e.reason as Reason, e.reason === "revoked" ? why : null);
      return { id: String(e.id), label, place, when: whenLabel(e.created_at, now), amount: e.amount };
    });

    const earned = new Set((mine.data ?? []).map((b) => b.badge_id));
    const badgeRows = (badges.data ?? []).sort((a, b) => BADGE_ORDER.indexOf(a.id) - BADGE_ORDER.indexOf(b.id));
    const badgeList: Badge[] = badgeRows.map((b) => ({ key: b.id, label: b.name, earned: earned.has(b.id), hint: b.description ?? "" }));
    const thresholds = Object.fromEntries(badgeRows.filter((b) => b.threshold).map((b) => [b.id, b.threshold!]));
    const reviewed = new Set((reviews.data ?? []).map((r) => r.venue_id)).size;
    const photos = (reviews.data ?? []).filter((r) => r.photo_url).length;

    return {
      balance,
      history,
      badges: badgeList,
      nextBadge: nextBadge(earned, { reviewed, photos, confirms: confirms.count ?? 0 }, thresholds),
      rules: earnRules(rules.data ?? []),
      vouchers: switches.vouchers,
    };
  } catch (err) {
    console.error("[points] couldn't load points", err);
    return null;
  }
}

/** The newest ledger row id for this person, noted just before a review is saved. */
export async function ledgerCursor(db: Db, userId: string): Promise<number> {
  const { data, error } = await db.from("point_events").select("id").eq("user_id", userId).order("id", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  return data?.id ?? 0;
}

/** The card after posting or deleting a review at `venueId`: the ledger rows written since `after`. */
export async function loadReviewNotice(db: Db, userId: string, venueId: string, action: "post" | "delete", after: number): Promise<ReviewPointsNotice | null> {
  if (!(await pointsSwitches(db)).points) return null;
  const { data: recent, error } = await db.from("point_events").select("id, amount, reason, source_id, reverses").eq("user_id", userId).gt("id", after);
  if (error) throw error;
  const reversedIds = (recent ?? []).map((e) => e.reverses).filter((x): x is number => x !== null);
  const reversed = reversedIds.length ? (await db.from("point_events").select("id, reason, source_id").in("id", reversedIds)).data ?? [] : [];
  const reversedBy = new Map(reversed.map((r) => [r.id, r]));
  const rows = (recent ?? [])
    .map((e) => {
      const orig = e.reverses !== null ? reversedBy.get(e.reverses) : null;
      return { reason: e.reason as Reason, amount: e.amount, reversed: (orig?.reason as Reason | undefined) ?? null, source: orig ? orig.source_id : e.source_id };
    })
    .filter((e) => e.source === venueId);
  const { count } = await db.from("point_events").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("reason", "review").eq("source_id", venueId);
  return reviewNotice(action, rows, (count ?? 0) > 0, await pointsBalance(db, userId));
}

/** Active beta-test vouchers with how many are left. */
export async function loadRewards(db: Db): Promise<Reward[]> {
  const { data, error } = await db.from("vouchers").select("id, title, cost, stock, venues(name, is_published)").eq("active", true).order("cost");
  if (error) throw error;
  const live = (data ?? []).filter((v) => v.venues?.is_published);
  const taken = await Promise.all(live.map((v) => db.rpc("voucher_taken", { p_voucher: v.id })));
  return live.map((v, i) => ({ id: v.id, title: v.title, cafe: v.venues?.name ?? "", cost: v.cost, left: Math.max(0, v.stock - (taken[i]!.data ?? 0)) }));
}
