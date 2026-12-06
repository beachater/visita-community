import { useEffect, useRef, useState } from "react";
import { Heart } from "lucide-react";
import { cn } from "@visita/ui/utils";

// The save heart: filled when saved, with a small spring pop only at the
// moment you save (not when a card opens on a cafe already saved).
// Motion audit 2026-12-06; reduced motion turns the pop off via tokens.css.
export function SaveHeart({ saved, className }: { saved: boolean; className?: string }) {
  const was = useRef(saved);
  const [pop, setPop] = useState(0);
  useEffect(() => {
    if (saved && !was.current) setPop((n) => n + 1);
    was.current = saved;
  }, [saved]);
  return <Heart key={pop} className={cn(className, saved && "fill-current", pop > 0 && saved && "animate-pop")} aria-hidden="true" />;
}
