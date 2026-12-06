import { useEffect, type ReactNode } from "react";
import { Button } from "@visita/ui/button";

// A Save bar that appears only when there are unsaved changes and sticks to
// the bottom of the screen while its section is in view: just above the
// cafe tab bar on phones, at the bottom edge on computers. Put it last in the
// section it saves.

export function SaveBar({
  dirty,
  saving,
  disabled,
  onSave,
  label = "Save",
  note,
}: {
  dirty: boolean;
  saving: boolean;
  disabled?: boolean;
  onSave: () => void;
  label?: string;
  note?: ReactNode;
}) {
  if (!dirty && !saving) return null;
  return (
    <div className="sticky bottom-[calc(env(safe-area-inset-bottom,0px)+5.75rem)] z-30 lg:bottom-4 print:hidden">
      <div className="flex items-center gap-3 rounded-full border bg-card py-1.5 pr-1.5 pl-5 shadow-lg">
        <p className="min-w-0 flex-1 text-sm font-medium" aria-live="polite">{note ?? "You have unsaved changes"}</p>
        <Button onClick={onSave} disabled={saving || disabled}>
          {saving ? "Saving…" : label}
        </Button>
      </div>
    </div>
  );
}

/** Tells a parent (the Listing tabs) whether this editor has unsaved changes. */
export function useReportDirty(dirty: boolean, onDirty?: (dirty: boolean) => void) {
  useEffect(() => {
    onDirty?.(dirty);
  }, [dirty, onDirty]);
}
