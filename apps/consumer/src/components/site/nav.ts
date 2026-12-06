// One definition of the site's navigation, shared by the header, the mobile
// menu and the footer.

export interface NavLink {
  href: string;
  label: string;
}

/** Primary navigation, visitor-first. About lives in the footer (and the phone menu). */
export const PRIMARY_NAV: NavLink[] = [
  { href: "/explore", label: "Explore" },
  { href: "/events", label: "Events" },
  { href: "/blog", label: "Blog" },
  { href: "/you", label: "You" },
  { href: "/for-cafes", label: "For cafes" },
];

/** The phone menu has room for About too. */
export const MENU_NAV: NavLink[] = [...PRIMARY_NAV, { href: "/about", label: "About" }];

export const FOOTER_NAV: { heading: string; links: NavLink[] }[] = [
  {
    heading: "Visita",
    links: [
      { href: "/explore", label: "Explore cafes" },
      { href: "/about", label: "About" },
      { href: "/faq", label: "FAQ" },
      { href: "/contact", label: "Contact" },
    ],
  },
  {
    heading: "For cafes",
    links: [
      { href: "/for-cafes", label: "List your cafe" },
      // The owner and admin app is a separate site (apps/admin); linked once deployed.
    ],
  },
  {
    heading: "Legal",
    links: [
      { href: "/privacy", label: "Privacy policy" },
      { href: "/terms", label: "Terms of use" },
    ],
  },
];

/** The share URL path for a request path (prerendered pages see `/cafe/x.html`). */
export function pagePath(pathname: string): string {
  return pathname.replace(/(\/index)?\.html$/, "").replace(/\/+$/, "") || "/";
}

/** Sign-in link that returns to `path` afterwards. */
export function loginHref(path: string): string {
  return path === "/" ? "/auth/login" : `/auth/login?next=${encodeURIComponent(path)}`;
}

/** True when `href` is the current page or a section containing it. */
export function isCurrent(href: string, pathname: string): boolean {
  const path = pagePath(pathname);
  return href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`);
}
