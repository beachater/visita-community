import { useEffect, useState, type ReactNode } from "react";
import { BottomSheet } from "@visita/ui/bottom-sheet";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@visita/ui/dialog";
import { cn } from "@visita/ui/utils";

// Shared bits for the points screens.

/** Computers get a centred window; phones the bottom sheet. */
export function useWide(): boolean {
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches);
  useEffect(() => {
    const media = window.matchMedia("(min-width: 768px)");
    const update = () => setWide(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  return wide;
}

export function Panel({ title, description, open, onOpenChange, children, className }: { title: string; description?: string; open: boolean; onOpenChange: (o: boolean) => void; children: ReactNode; className?: string }) {
  const wide = useWide();
  if (!wide)
    return (
      <BottomSheet title={title} description={description} open={open} onOpenChange={onOpenChange}>
        {children}
      </BottomSheet>
    );
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("max-w-lg rounded-[1.75rem] p-7", className)}>
        <DialogTitle className="font-display text-2xl">{title}</DialogTitle>
        <DialogDescription className={description ? "" : "sr-only"}>{description ?? title}</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function BadgeIcon({ earned, className }: { earned: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "grid size-13 place-items-center rounded-full",
        earned ? "bg-accent text-primary" : "border-[1.5px] border-dashed border-border bg-muted text-muted-foreground/50",
        className,
      )}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" className="size-5.5" fill="currentColor"><path d="M12 2l3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z" /></svg>
    </span>
  );
}
