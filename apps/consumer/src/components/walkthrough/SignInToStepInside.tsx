import { Button } from "@visita/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@visita/ui/dialog";
import { authCookieRef, hasAuthCookie } from "@/lib/visitor/merge";

const COOKIE_REF = authCookieRef(import.meta.env.PUBLIC_SUPABASE_URL);

// 3D walkthroughs are for signed-in visitors; everything else on the site
// stays open. The "Step inside" buttons look the same for everyone, so the
// first time someone sees one it doesn't read as locked: this prompt only
// appears when a signed-out visitor clicks it. Signing in comes straight back
// into that cafe's walkthrough (?walkthrough=1 on the cafe page opens it).
// The embed widget on cafes' own sites stays open; it doesn't use this.

/** Whether this browser holds a Visita session (checked on the client). */
export function isSignedIn(): boolean {
  return typeof document !== "undefined" && hasAuthCookie(document.cookie, COOKIE_REF);
}

/** Where sign-in returns to: the cafe page with its walkthrough open. */
export function walkthroughReturn(slug: string): string {
  return `/cafe/${slug}?walkthrough=1`;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cafeName: string;
  slug: string;
}

const ROOM_BG = {
  backgroundImage:
    "radial-gradient(circle at 70% 30%, rgba(55,138,221,0.45) 0, transparent 60%), linear-gradient(180deg, #0C447C 0%, #042C53 100%)",
};

export function SignInToStepInside({ open, onOpenChange, cafeName, slug }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="gap-4 p-6 sm:max-w-[460px] sm:p-8 max-sm:top-auto max-sm:bottom-0 max-sm:max-w-full max-sm:translate-y-0 max-sm:rounded-b-none max-sm:pt-3 max-sm:pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))] max-sm:data-[state=open]:duration-420 max-sm:data-[state=open]:ease-sheet max-sm:data-[state=open]:zoom-in-100 max-sm:data-[state=open]:slide-in-from-bottom max-sm:data-[state=closed]:zoom-out-100 max-sm:data-[state=closed]:slide-out-to-bottom"
      >
        <span className="mx-auto h-1.5 w-10 rounded-full bg-border sm:hidden" aria-hidden="true" />
        <div className="relative grid h-[150px] place-items-center overflow-hidden rounded-[1.25rem] sm:h-[170px]" style={ROOM_BG} aria-hidden="true">
          <span className="grid size-14 place-items-center rounded-[1.1rem] border-[1.5px] border-white/40 bg-white/15 backdrop-blur-sm">
            <img src="/brand/visita-mark.svg" alt="" className="size-8 brightness-0 invert" />
          </span>
          <span className="absolute bottom-3 left-3.5 max-w-[calc(100%-1.75rem)] truncate rounded-full bg-[rgba(4,44,83,0.65)] px-3 py-1 text-xs font-semibold text-[#E6F1FB]">
            {cafeName} · 3D
          </span>
        </div>
        <div className="grid gap-1.5 text-left">
          <DialogTitle className="font-display text-[1.375rem] leading-tight font-extrabold tracking-tight sm:text-2xl">Sign in to step inside</DialogTitle>
          <DialogDescription className="text-sm leading-relaxed">
            3D walkthroughs are for Visita members. It's free, takes one tap with Google, and you'll come straight back to this cafe.
          </DialogDescription>
        </div>
        <form method="post" action="/auth/google" className="grid gap-1">
          <input type="hidden" name="next" value={walkthroughReturn(slug)} />
          <Button type="submit" size="lg" className="h-12 w-full">
            <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
              <path fill="#fff" d="M21.35 11.1H12v2.98h5.35c-.23 1.4-1.66 4.1-5.35 4.1a5.94 5.94 0 0 1 0-11.87c1.84 0 3.07.78 3.78 1.46l2.58-2.49C16.72 3.74 14.56 2.8 12 2.8a9.2 9.2 0 1 0 0 18.4c5.3 0 8.83-3.73 8.83-8.98 0-.6-.07-1.06-.15-1.52z" />
            </svg>
            Continue with Google
          </Button>
          <Button type="button" variant="ghost" className="w-full text-primary" onClick={() => onOpenChange(false)}>
            Not now, keep browsing
          </Button>
        </form>
        <p className="text-center text-xs text-muted-foreground">Everything else (the map, cafe pages, menus and reviews) stays open without an account.</p>
      </DialogContent>
    </Dialog>
  );
}
