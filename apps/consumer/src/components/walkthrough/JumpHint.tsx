import { useEffect, useState } from "react";

// A one-time hint once the room is open (approved 2026-12-08): "Space to
// jump" on computers, "Double-tap to jump" on phones. Shown for a few seconds,
// then never again on this device.

const KEY = "visita:jump-hint";

export function JumpHint() {
  const [show, setShow] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const coarse = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;

  useEffect(() => {
    try {
      if (localStorage.getItem(KEY)) return;
      localStorage.setItem(KEY, "1");
    } catch {
      return;
    }
    const t1 = window.setTimeout(() => setShow(true), 1200);
    const t2 = window.setTimeout(() => setLeaving(true), 5200);
    const t3 = window.setTimeout(() => setShow(false), 5600);
    return () => [t1, t2, t3].forEach(window.clearTimeout);
  }, []);

  if (!show) return null;
  return (
    <p
      role="status"
      className={`pointer-events-none absolute top-[calc(env(safe-area-inset-top,0px)+4.5rem)] left-1/2 z-10 -translate-x-1/2 rounded-full bg-[rgba(4,44,83,0.72)] px-4 py-2 text-sm font-medium whitespace-nowrap text-white backdrop-blur-sm ${
        leaving ? "animate-out fade-out-0 duration-400 fill-mode-forwards" : "animate-in fade-in-0 slide-in-from-top-1 duration-400 ease-out-soft"
      }`}
    >
      {coarse ? "Double-tap to jump" : "Press Space to jump"}
    </p>
  );
}
