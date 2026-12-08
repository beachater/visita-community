import { Menu } from "lucide-react";

// The menu button beside search in the phone map's sheet (option D, approved
// 2026-12-06; changed 2026-12-08). It opens the site menu (You, Events, Blog,
// For cafes, About). Your picture lives in the header's account chip at the
// top, so the button that opens pages looks like a menu, not like you.
//
// One sheet at a time: data-menu on <html> slides the search sheet down
// before the menu comes up (global.css), and brings it back once the menu
// has closed, whichever way it closes (✕, backdrop, Esc, a link).

export function MenuButton() {
  const open = () => {
    const menu = document.getElementById("site-menu") as HTMLDialogElement | null;
    if (!menu || menu.open) return;
    const root = document.documentElement;
    root.dataset.menu = "open";
    menu.addEventListener("close", () => delete root.dataset.menu, { once: true });
    menu.showModal();
  };
  return (
    <button
      type="button"
      onClick={open}
      aria-label="Open menu"
      aria-haspopup="dialog"
      className="grid size-12 shrink-0 place-items-center rounded-full bg-accent text-primary shadow-float transition-colors hover:bg-mist/60"
    >
      <Menu className="size-5.5" aria-hidden="true" />
    </button>
  );
}
