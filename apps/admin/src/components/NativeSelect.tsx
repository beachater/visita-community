import type { ComponentProps } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@visita/ui/utils";

// The portal's one native select. 44px tall, and 16px text on phones so iOS
// doesn't zoom in when it's tapped; the phone's own picker opens on touch.

export function NativeSelect({ className, wrapperClassName, ...props }: ComponentProps<"select"> & { wrapperClassName?: string }) {
  return (
    <span className={cn("relative inline-flex min-w-0", wrapperClassName)}>
      <select
        className={cn(
          "h-11 w-full min-w-0 appearance-none truncate rounded-full border border-input bg-white py-1 pr-10 pl-4 text-base shadow-xs outline-none md:text-sm",
          "focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
        {...props}
      />
      <ChevronDown className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
    </span>
  );
}
