import { useEffect, useState } from "react";

// Motion helpers (2026-12-06, main-flow audit). CSS motion already respects
// "reduce motion" through the global rule in tokens.css; these cover what
// JavaScript times (exits, dips, delays).

const QUERY = "(prefers-reduced-motion: reduce)";

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia(QUERY).matches;
}

export function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(prefersReducedMotion);
  useEffect(() => {
    const media = window.matchMedia(QUERY);
    const update = () => setReduce(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return reduce;
}

/**
 * Keeps something mounted while it animates out. Returns whether to render it
 * and its state: "open" while shown, "closed" during the exit (style it with
 * data-[state=closed]:…), then unmounts after `exitMs`. Reduced motion: at once.
 */
export function usePresence(open: boolean, exitMs = 160): { mounted: boolean; state: "open" | "closed" } {
  const reduce = useReducedMotion();
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) return setMounted(true);
    if (reduce) return setMounted(false);
    const t = window.setTimeout(() => setMounted(false), exitMs);
    return () => window.clearTimeout(t);
  }, [open, exitMs, reduce]);
  return { mounted: open || mounted, state: open ? "open" : "closed" };
}

/** Holds the last non-null value while something animates out (a card keeps its content as it leaves). */
export function useLatest<T>(value: T | null): T | null {
  const [last, setLast] = useState(value);
  useEffect(() => {
    if (value !== null) setLast(value);
  }, [value]);
  return value ?? last;
}
