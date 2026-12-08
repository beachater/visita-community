import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { supabase } from "@/lib/supabase";
import { ScanSetup, type ScanDraft } from "./ScanSetup";

// Walkthrough setup on its own page (approved 2026-12-08): no admin sidebar
// or header, the preview filling the screen. Opened from the cafe's 3D scan
// page; saving, publishing or Back return there.

export function ScanSetupPage() {
  const { venueId = "", scanId = "" } = useParams();
  const navigate = useNavigate();
  const [scan, setScan] = useState<ScanDraft | null | undefined>(undefined);
  const [cafe, setCafe] = useState("");
  const back = `/admin/venues/${venueId}/scan`;

  useEffect(() => {
    let live = true;
    void Promise.all([
      supabase.from("venue_scans").select("id,version,splat_key,preview_key,experience,status").eq("id", scanId).eq("venue_id", venueId).maybeSingle(),
      supabase.from("venues").select("name").eq("id", venueId).maybeSingle(),
    ]).then(([s, v]) => {
      if (!live) return;
      setScan(s.data ?? null);
      setCafe(v.data?.name ?? "Cafe");
    });
    return () => {
      live = false;
    };
  }, [venueId, scanId]);

  if (scan === undefined) return <p className="grid h-dvh place-items-center text-muted-foreground">Loading the scan…</p>;
  if (scan === null)
    return (
      <div className="grid h-dvh place-items-center">
        <div className="grid justify-items-center gap-3 text-center">
          <p>This scan doesn't exist, or it was replaced.</p>
          <Link to={back} className="font-semibold text-primary hover:underline">Back to the cafe's 3D scan</Link>
        </div>
      </div>
    );
  return <ScanSetup scan={scan} page={{ title: cafe, backHref: back }} onPublished={() => navigate(back)} onCancel={() => navigate(back)} />;
}
