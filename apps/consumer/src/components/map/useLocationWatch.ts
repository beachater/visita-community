import { useEffect, useState } from "react";
import { toFix, type LocationFix } from "@/lib/discovery/location-dot";

// Keeps the blue dot moving (added 2026-12-08). Only runs once the visitor has
// already allowed location (a locate tap or directions found them), so opening
// the map never asks. Stops while the tab is hidden and when the map goes away,
// so the phone isn't kept awake on GPS. The position lives only in React state:
// never stored, never sent, never in analytics.

export function useLocationWatch(enabled: boolean): LocationFix | null {
  const [fix, setFix] = useState<LocationFix | null>(null);

  useEffect(() => {
    if (!enabled || !("geolocation" in navigator)) return;
    let watchId: number | null = null;
    const start = () => {
      if (watchId !== null || document.visibilityState !== "visible") return;
      watchId = navigator.geolocation.watchPosition(
        (pos) => setFix(toFix(pos.coords)),
        (err) => {
          // Turned off mid-visit: take the dot away rather than leave it stale.
          if (err.code === err.PERMISSION_DENIED) {
            stop();
            setFix(null);
          }
        },
        { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 },
      );
    };
    const stop = () => {
      if (watchId === null) return;
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    };
    const onVisibility = () => (document.visibilityState === "visible" ? start() : stop());
    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      stop();
    };
  }, [enabled]);

  return enabled ? fix : null;
}
