import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

// Whether beta-test vouchers are on (platform_settings), for the cafe's
// Rewards page in the sidebar. Read once per app load; off on any error.

let cached: Promise<boolean> | null = null;

export function useVouchersOn(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    cached ??= Promise.resolve(supabase.from("platform_settings").select("points_enabled, vouchers_enabled").maybeSingle()).then(
      ({ data }) => Boolean(data?.points_enabled && data.vouchers_enabled),
      () => false,
    );
    let live = true;
    void cached.then((v) => live && setOn(v));
    return () => {
      live = false;
    };
  }, []);
  return on;
}

/** Whether this cafe has rewards to check: vouchers on, and at least one active for it. */
export function useCafeHasVouchers(venueId: string): boolean {
  const on = useVouchersOn();
  const [has, setHas] = useState(false);
  useEffect(() => {
    if (!on) return setHas(false);
    let live = true;
    void Promise.resolve(supabase.from("vouchers").select("id").eq("venue_id", venueId).eq("active", true).limit(1)).then(
      ({ data }) => live && setHas(Boolean(data?.length)),
      () => live && setHas(false),
    );
    return () => {
      live = false;
    };
  }, [on, venueId]);
  return has;
}
