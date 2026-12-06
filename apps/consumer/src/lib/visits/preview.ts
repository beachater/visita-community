// Cafes visited (approved 2026-12-06, boards CkButton, CkDone, VisitsYou).
// UI first: sample data, local dev only.
//
// Backend later: check_ins (already in the database: distance only, never
// your position) plus a verify step and the check-in points rule.

import { haversineMeters, type Coords } from "../venue/distance";

export const VISITS_PREVIEW = import.meta.env.DEV;

export interface VisitStats {
  cafes: number;
  visits: number;
  /** Weeks in a row with at least one check-in. */
  streakWeeks: number;
  newThisMonth: number;
  favourite: { name: string; visits: number } | null;
}

export interface Visit {
  slug: string;
  name: string;
  visits: number;
  isNew: boolean;
  last: string;
  tone: string;
}

export const SAMPLE_STATS: VisitStats = { cafes: 12, visits: 31, streakWeeks: 4, newThisMonth: 5, favourite: { name: "Sonny's", visits: 8 } };

export const SAMPLE_VISITS: Visit[] = [
  { slug: "kapehan-sa-corrales", name: "Kapehan sa Corrales", visits: 3, isNew: false, last: "Today", tone: "#6B4A33" },
  { slug: "sonnys", name: "Sonny's Coffee + Diner", visits: 8, isNew: false, last: "2 Dec", tone: "#3A5A40" },
  { slug: "litos", name: "Lito's Meals and Cafe", visits: 1, isNew: true, last: "28 Nov", tone: "#8C6A4F" },
];

/** Check-in shows within this distance of the cafe. */
export const CHECK_IN_RADIUS_M = 150;

/** Close enough to the cafe for Check in to show. */
export function isNearCafe(here: Coords, cafe: { lat: number | null; lng: number | null }, radius = CHECK_IN_RADIUS_M): boolean {
  if (cafe.lat === null || cafe.lng === null) return false;
  return haversineMeters(here, { lat: cafe.lat, lng: cafe.lng }) <= radius;
}

/** "12th", "3rd" … */
export function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
}

/** What checking in at a cafe adds (sample): first time there is a new cafe. */
export function afterCheckIn(stats: VisitStats, visitsHere: number): { stats: VisitStats; cafeNumber: number; visitNumber: number } {
  const first = visitsHere === 0;
  const next = { ...stats, visits: stats.visits + 1, cafes: stats.cafes + (first ? 1 : 0), newThisMonth: stats.newThisMonth + (first ? 1 : 0) };
  return { stats: next, cafeNumber: first ? next.cafes : stats.cafes, visitNumber: visitsHere + 1 };
}
