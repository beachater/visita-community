import type { ReactNode } from "react";

// Icons for markers in 3D scans (approved 2026-12-08, boards MkEditor and
// MkVisitor*): one stroke drawing per kind of the kit, the same in the admin
// editor and the visitor walkthrough.

type MarkerKind = "outlet" | "restroom" | "wifi" | "order" | "water" | "charging" | "stairs" | "exit" | "smoking" | "pet" | "custom";

const PATHS: Record<MarkerKind, ReactNode> = {
  outlet: <path d="M9 2v6M15 2v6M6 8h12v4a6 6 0 0 1-12 0zM12 18v4" />,
  restroom: (
    <>
      <circle cx="7" cy="5" r="2" />
      <path d="M5.5 22v-6H4l1.5-6h3L10 16H8.5v6" />
      <circle cx="17" cy="5" r="2" />
      <path d="M15 22V10h4v12" />
    </>
  ),
  wifi: (
    <>
      <path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M2 9a15 15 0 0 1 20 0" />
      <circle cx="12" cy="19.5" r="1" />
    </>
  ),
  order: (
    <>
      <path d="M6 2h12v20l-3-2-3 2-3-2-3 2z" />
      <path d="M9 7h6M9 11h6M9 15h4" />
    </>
  ),
  water: <path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" />,
  charging: (
    <>
      <rect x="3" y="7" width="16" height="10" rx="2" />
      <path d="M21 11v2M11 8.5 8.5 12h4L10 15.5" />
    </>
  ),
  stairs: <path d="M4 20h4v-4h4v-4h4V8h4" />,
  exit: (
    <>
      <path d="M14 3h5v18h-5" />
      <path d="M10 8l-4 4 4 4M6 12h10" />
    </>
  ),
  smoking: <path d="M2 15h14v4H2zM18 15h1.5v4H18zM21 15h1v4h-1M16 11c0-2 2-2 2-4M19 11c0-2 2-2 2-4" />,
  pet: (
    <>
      <circle cx="6.5" cy="10" r="1.8" />
      <circle cx="12" cy="6.5" r="1.8" />
      <circle cx="17.5" cy="10" r="1.8" />
      <path d="M8 18c0-3 2-5.5 4-5.5s4 2.5 4 5.5c0 2-2 2.5-4 2.5S8 20 8 18z" />
    </>
  ),
  custom: (
    <>
      <path d="M3 12V3h9l9 9-9 9z" />
      <circle cx="7.5" cy="7.5" r="1.5" />
    </>
  ),
};

/** `kind` is a marker kind from @visita/shared-types (scan-markers); anything else shows the tag. */
export function MarkerIcon({ kind, className = "size-4.5" }: { kind: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {PATHS[kind as MarkerKind] ?? PATHS.custom}
    </svg>
  );
}
