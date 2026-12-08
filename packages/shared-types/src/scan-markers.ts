// Markers in 3D scans (approved 2026-12-08): pins at outlets, the restroom
// and other spots inside the room. Admins place them in the scan editor
// (step 5); visitors see them as pins in the walkthrough and as "In this
// cafe" chips. Saved with the rest of the walkthrough setup (scan_experience).

import type { Vec3 } from "./scan-experience";

export type MarkerKind = "outlet" | "restroom" | "wifi" | "order" | "water" | "charging" | "stairs" | "exit" | "smoking" | "pet" | "custom";

export interface ScanMarker {
  id: string;
  kind: MarkerKind;
  /** Shown on the pin's card: "Outlets", "Restroom". */
  label: string;
  /** Optional detail: "2 under the window bar". */
  note?: string;
  /** Where the pin floats, in the oriented scan. */
  position: Vec3;
  /** The floor it's on (missing means the ground floor). */
  floorId?: string;
  /** Custom markers borrow an icon from the kit. */
  icon?: Exclude<MarkerKind, "custom">;
}

export interface MarkerKindInfo {
  kind: MarkerKind;
  /** The kit's button: "Power outlet". */
  name: string;
  /** The label a new marker starts with: "Outlets". */
  label: string;
  /** "In this cafe" chips: singular and plural. */
  one: string;
  many: string;
  /** Metres above the floor a new marker starts at. */
  height: number;
}

export const MARKER_KINDS: MarkerKindInfo[] = [
  { kind: "outlet", name: "Power outlet", label: "Outlets", one: "Outlet spot", many: "outlet spots", height: 0.4 },
  { kind: "restroom", name: "Restroom (CR)", label: "Restroom", one: "Restroom", many: "restrooms", height: 1.8 },
  { kind: "wifi", name: "Wi-Fi (best spot)", label: "Best Wi-Fi", one: "Best Wi-Fi", many: "Wi-Fi spots", height: 1.6 },
  { kind: "order", name: "Order here", label: "Order here", one: "Order here", many: "order points", height: 1.2 },
  { kind: "water", name: "Water station", label: "Water", one: "Water station", many: "water stations", height: 1.1 },
  { kind: "charging", name: "Charging", label: "Charging", one: "Charging", many: "charging spots", height: 1.0 },
  { kind: "stairs", name: "Stairs", label: "Stairs", one: "Stairs", many: "stairs", height: 1.6 },
  { kind: "exit", name: "Exit", label: "Exit", one: "Exit", many: "exits", height: 2.0 },
  { kind: "smoking", name: "Smoking area", label: "Smoking area", one: "Smoking area", many: "smoking areas", height: 1.6 },
  { kind: "pet", name: "Pet area", label: "Pet area", one: "Pet area", many: "pet areas", height: 1.0 },
  { kind: "custom", name: "Custom", label: "", one: "", many: "", height: 1.4 },
];

export const MAX_MARKERS = 60;
export const MAX_MARKER_HEIGHT = 3;
const KINDS = new Set<string>(MARKER_KINDS.map((k) => k.kind));

export const markerKind = (kind: MarkerKind): MarkerKindInfo => MARKER_KINDS.find((k) => k.kind === kind) ?? MARKER_KINDS[MARKER_KINDS.length - 1]!;

/** The icon a marker shows: its kind, or the icon a custom marker picked (a tag otherwise). */
export const markerIcon = (m: Pick<ScanMarker, "kind" | "icon">): MarkerKind => (m.kind === "custom" ? m.icon ?? "custom" : m.kind);

const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

/** What's wrong with one marker, or null. */
export function markerError(m: ScanMarker): string | null {
  const name = typeof m.label === "string" && m.label.trim() ? `“${m.label.trim()}”` : "A marker";
  if (!m || typeof m.id !== "string" || !m.id) return "A marker is missing its id.";
  if (!KINDS.has(m.kind)) return `${name} has an unknown kind.`;
  if (typeof m.label !== "string" || !m.label.trim() || m.label.length > 40) return "Each marker needs a label of 40 characters or fewer.";
  if (m.note !== undefined && (typeof m.note !== "string" || m.note.length > 120)) return `${name}: keep the note to 120 characters.`;
  if (!Array.isArray(m.position) || m.position.length !== 3 || !m.position.every(finite)) return `${name} has an invalid position.`;
  if (m.icon !== undefined && (m.icon === ("custom" as string) || !KINDS.has(m.icon))) return `${name} has an unknown icon.`;
  return null;
}

/** Markers that are fine to show: anything malformed is dropped, so one bad marker never hides a walkthrough. */
export function cleanMarkers(raw: unknown, floorIds: string[]): ScanMarker[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m): m is ScanMarker => Boolean(m) && typeof m === "object" && markerError(m as ScanMarker) === null)
    .filter((m) => floorIds.includes(m.floorId ?? floorIds[0]!))
    .slice(0, MAX_MARKERS);
}

export interface MarkerGroup {
  kind: MarkerKind;
  /** "2 outlet spots", "Restroom", or a custom marker's own label. */
  text: string;
  markers: ScanMarker[];
}

/** "In this cafe" chips: one per kind in kit order (custom markers one each, by label). */
export function markerGroups(markers: ScanMarker[]): MarkerGroup[] {
  const out: MarkerGroup[] = [];
  for (const info of MARKER_KINDS) {
    const of = markers.filter((m) => m.kind === info.kind);
    if (!of.length) continue;
    if (info.kind === "custom") {
      const byLabel = new Map<string, ScanMarker[]>();
      for (const m of of) byLabel.set(m.label.trim(), [...(byLabel.get(m.label.trim()) ?? []), m]);
      for (const [label, list] of byLabel) out.push({ kind: "custom", text: list.length > 1 ? `${list.length} × ${label}` : label, markers: list });
    } else out.push({ kind: info.kind, text: of.length > 1 ? `${of.length} ${info.many}` : info.one, markers: of });
  }
  return out;
}

/** Camera angles (pitch, yaw in degrees, PlayCanvas style) that look from `from` at `to`. */
export function lookAngles(from: Vec3, to: Vec3): [number, number] {
  const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2];
  const yaw = (Math.atan2(-dx, -dz) * 180) / Math.PI;
  const pitch = (Math.atan2(dy, Math.hypot(dx, dz)) * 180) / Math.PI;
  return [pitch, yaw];
}

/** The angle to turn to that is closest to `current` (no spinning the long way round). */
export function nearestTurn(current: number, target: number): number {
  return current + ((((target - current) % 360) + 540) % 360) - 180;
}
