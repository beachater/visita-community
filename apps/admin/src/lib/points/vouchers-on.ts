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
