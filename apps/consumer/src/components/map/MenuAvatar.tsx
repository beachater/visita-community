import { useEffect, useState } from "react";
import { UserRound } from "lucide-react";
import { isSignedIn } from "../walkthrough/SignInToStepInside";

// Your picture beside search in the phone map's sheet (approved 2026-12-06,
// option D, Apple Maps style). It opens the site menu (You, Events, Blog,
// For cafes, About). The picture is borrowed from the header's account chip,
// which the phone map hides; signed out it's a person icon and You leads to
// sign-in.

export function MenuAvatar() {
  const [pic, setPic] = useState<{ src: string | null; initial: string | null }>({ src: null, initial: null });
  const signedIn = typeof document !== "undefined" && isSignedIn();

  useEffect(() => {
    if (!signedIn) return;
    // The header's account chip is a server island: read it once it arrives.
    const read = () => {
      const link = document.querySelector<HTMLAnchorElement>('.account-chip a[href="/you"]');
      if (!link) return false;
      const img = link.querySelector("img");
      setPic({ src: img?.getAttribute("src") ?? null, initial: img ? null : (link.querySelector("span")?.textContent?.trim() ?? null) });
      return true;
    };
    if (read()) return;
    const chip = document.querySelector(".account-chip");
    if (!chip) return;
    const observer = new MutationObserver(() => read() && observer.disconnect());
    observer.observe(chip, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [signedIn]);

  const open = () => (document.getElementById("site-menu") as HTMLDialogElement | null)?.showModal();

  return (
    <button
      type="button"
      onClick={open}
      aria-label={signedIn ? "Your account and menu" : "Menu"}
      aria-haspopup="dialog"
      className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-full bg-primary text-lg font-semibold text-primary-foreground shadow-float"
    >
      {pic.src ? (
        <img src={pic.src} alt="" className="size-full object-cover" referrerPolicy="no-referrer" />
      ) : pic.initial ? (
        pic.initial
      ) : (
        <UserRound className="size-5.5" aria-hidden="true" />
      )}
    </button>
  );
}
