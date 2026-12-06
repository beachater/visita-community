import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@visita/ui/utils";
import type { ReviewPointsNotice } from "@/lib/points/model";

// The card after posting or deleting a review (approved 2026-12-06, boards
// PtsEarnPhone / PtsEarnDesktop). Top of the screen on phones, top right on
// computers. It slides in, counts the points up, brings the lines in one by
// one, then slides away by itself. Reduced motion: it just appears and goes.

const SHOW_MS = 7000;
const LEAVE_MS = 260;

function useReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Counts from 0 to `to` with an ease-out, for the "+60". */
function useCountUp(to: number, run: boolean, ms = 700) {
  const [n, setN] = useState(run ? 0 : to);
  useEffect(() => {
    if (!run) return setN(to);
    let raf = 0;
    const start = performance.now() + 180;
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - start) / ms));
      setN(Math.round(to * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, run, ms]);
  return n;
}

export function PointsEarned({ notice, onClose }: { notice: ReviewPointsNotice; onClose: () => void }) {
  const reduce = useReducedMotion();
  const [phase, setPhase] = useState<"enter" | "shown" | "leave">(reduce ? "shown" : "enter");
  const lines = notice.kind === "none" ? [] : notice.lines;
  const total = lines.reduce((s, l) => s + l.amount, 0);
  const shown = useCountUp(Math.abs(total), !reduce);
  const closing = useRef(false);

  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    if (reduce) return onClose();
    setPhase("leave");
    window.setTimeout(onClose, LEAVE_MS);
  }, [onClose, reduce]);

  useEffect(() => {
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => setPhase((p) => (p === "enter" ? "shown" : p))));
    const t = window.setTimeout(close, SHOW_MS);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
  }, [close]);

  const minus = notice.kind === "removed";
  const title = notice.kind === "earned" ? `Review posted. +${total} points` : minus ? `Review deleted. −${Math.abs(total)} points` : "Review posted";
  const sub =
    notice.kind === "earned"
      ? `You now have ${notice.balance.toLocaleString("en-PH")} points`
      : minus
        ? "Points for a review come back off when it's deleted."
        : "No points this time: you've already earned points for reviewing this cafe.";

  return createPortal(
    <div
      role="status"
      className={cn(
        "glass fixed inset-x-4 top-[calc(env(safe-area-inset-top,0px)+5rem)] z-[200] grid origin-top gap-2.5 rounded-[1.375rem] p-4 md:inset-x-auto md:right-6 md:w-96",
        "transition-[opacity,transform] ease-[cubic-bezier(0.22,1.2,0.36,1)] motion-reduce:transition-none",
        phase === "enter" && "-translate-y-6 scale-95 opacity-0 duration-0",
        phase === "shown" && "translate-y-0 scale-100 opacity-100 duration-500",
        phase === "leave" && "-translate-y-4 scale-[0.97] opacity-0 duration-[260ms] ease-in",
      )}
    >
      <div className="flex items-center gap-3">
        <span
          className={cn(
            "grid size-11 shrink-0 place-items-center rounded-full font-display text-[0.9375rem] font-extrabold tabular-nums transition-transform delay-150 duration-500 ease-[cubic-bezier(0.34,1.8,0.64,1)] motion-reduce:transition-none",
            minus ? "bg-destructive/12 text-destructive" : notice.kind === "none" ? "bg-muted text-muted-foreground" : "bg-success/15 text-success",
            phase === "enter" ? "scale-50" : "scale-100",
          )}
          aria-hidden="true"
        >
          {notice.kind === "none" ? "0" : `${minus ? "−" : "+"}${shown}`}
        </span>
        <span className="grid flex-1 gap-0.5">
          <b className="text-[0.9375rem]">{title}</b>
          <span className="text-xs text-muted-foreground">{sub}</span>
        </span>
        <button type="button" onClick={close} className="grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-muted" aria-label="Close">
          <X className="size-4" />
        </button>
      </div>
      {lines.length > 0 && (
        <ul className="grid gap-1 pl-14 text-[0.8125rem]">
          {lines.map((l, i) => (
            <li
              key={l.label}
              className={cn(
                "flex justify-between transition-[opacity,transform] duration-300 ease-out motion-reduce:transition-none",
                phase === "enter" ? "translate-y-1.5 opacity-0" : "translate-y-0 opacity-100",
              )}
              style={{ transitionDelay: phase === "shown" ? `${260 + i * 110}ms` : "0ms" }}
            >
              <span>{l.label}</span>
              <b className={l.amount < 0 ? "text-destructive" : "text-success"}>{l.amount > 0 ? `+${l.amount}` : `−${Math.abs(l.amount)}`}</b>
            </li>
          ))}
        </ul>
      )}
      {notice.kind !== "removed" && (
        <a href="/you" className="pl-14 text-[0.8125rem] font-semibold text-primary hover:underline">See your points</a>
      )}
    </div>,
    document.body,
  );
}
