import { useEffect, useState } from "react";
import { Check, Loader2, MapPin } from "lucide-react";
import { cn } from "@visita/ui/utils";
import { openReviewSheet } from "@/lib/reviews/open";
import { currentPosition, locationAlreadyAllowed } from "@/lib/venue/distance";
import { afterCheckIn, isNearCafe, ordinal, SAMPLE_STATS, SAMPLE_VISITS } from "@/lib/visits/preview";

// "Are you here?" (approved 2026-12-06, boards CkButton, CkDone). Shows only
// when you're within 150 m of the cafe: if location is already allowed for
// Visita, it's read quietly on the device (never sent); otherwise the card
// stays hidden rather than asking. ?near=1 shows it anyway in local dev, for
// testing away from the cafe. UI first: sample numbers after checking in.

interface Props {
  slug: string;
  lat: number | null;
  lng: number | null;
  tone?: "light" | "dark";
}

export function CheckInCard({ slug, lat, lng, tone = "light" }: Props) {
  const [near, setNear] = useState(false);
  const [step, setStep] = useState<"idle" | "checking" | "done">("idle");

  useEffect(() => {
    let live = true;
    if (import.meta.env.DEV && new URLSearchParams(window.location.search).has("near")) {
      setNear(true);
      return;
    }
    void (async () => {
      if (lat === null || lng === null || !(await locationAlreadyAllowed())) return;
      try {
        const here = await currentPosition();
        if (live) setNear(isNearCafe(here, { lat, lng }));
      } catch {
        // Location unavailable: stay hidden.
      }
    })();
    return () => {
      live = false;
    };
  }, [lat, lng]);
  const dark = tone === "dark";
  const here = SAMPLE_VISITS.find((v) => v.slug === slug)?.visits ?? 0;
  const result = afterCheckIn(SAMPLE_STATS, here);

  if (!near) return null;

  const checkIn = () => {
    setStep("checking");
    window.setTimeout(() => setStep("done"), 1100);
  };

  return (
    <section aria-label="Check in" className={cn("grid gap-2.5 rounded-[1.125rem] p-4", dark ? "bg-glass-positive/10 ring-1 ring-white/10" : step === "done" ? "bg-success/10" : "bg-gradient-to-br from-success/10 to-accent")}>
      {step !== "done" ? (
        <>
          <b className="text-[0.9375rem]">Are you here?</b>
          <p className={cn("text-[0.8125rem] leading-relaxed", dark ? "text-white/75" : "text-muted-foreground")}>
            Check in to add this cafe to your visits. We check your phone is at the cafe, then keep only how far away it was, never where you are.
          </p>
          <button
            type="button"
            onClick={checkIn}
            disabled={step === "checking"}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-success text-sm font-semibold text-white hover:bg-success/90 disabled:opacity-80"
          >
            {step === "checking" ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <MapPin className="size-4" aria-hidden="true" />}
            {step === "checking" ? "Checking you're here…" : "Check in"}
          </button>
        </>
      ) : (
        <div role="status" className="grid gap-2 animate-in fade-in slide-in-from-bottom-1">
          <b className={cn("flex items-center gap-1.5 text-[0.9375rem]", dark ? "text-glass-positive" : "text-success")}>
            <Check className="size-4" aria-hidden="true" /> Checked in
          </b>
          <p className="text-[0.8125rem] leading-relaxed">
            {here === 0 ? (
              <>Your <b>{ordinal(result.cafeNumber)} cafe</b>, and your first visit here.</>
            ) : (
              <>Your <b>{ordinal(result.visitNumber)} visit</b> here.</>
            )}{" "}
            Stay 10 minutes to count toward your streak.
          </p>
          <span className="flex flex-wrap gap-1.5 text-xs font-semibold">
            <span className={cn("rounded-full px-2.5 py-1", dark ? "bg-white/10 text-glass-positive" : "bg-card text-success")}>+10 points</span>
            <span className={cn("rounded-full px-2.5 py-1", dark ? "bg-white/10" : "bg-card text-primary")}>Streak: {result.stats.streakWeeks} weeks</span>
          </span>
          <button type="button" onClick={() => openReviewSheet(slug)} className={cn("mt-1 h-10 rounded-full text-sm font-semibold", dark ? "ring-1 ring-white/25 hover:bg-white/10" : "bg-card ring-1 ring-border hover:bg-muted")}>
            Write a review while you're here
          </button>
        </div>
      )}
      <p className={cn("text-[0.6875rem]", dark ? "text-white/55" : "text-muted-foreground")}>Preview: you're near this cafe; the numbers after checking in are samples.</p>
    </section>
  );
}
