// Contact details from the admin (approved 2026-12-06, boards CtAdmin, CtPage,
// CtFooter). UI first: sample settings, local dev only. The backend will read
// these from platform_settings (contact_email, privacy_email, phone,
// show_phone, phone_viber) so they change without a deploy.

import { CONTACT_EMAIL, PRIVACY_EMAIL } from "../contact";

export const CONTACT_PREVIEW = import.meta.env.DEV;

export interface SiteContact {
  email: string;
  privacyEmail: string;
  /** As typed in the admin. */
  phone: string | null;
  showPhone: boolean;
  viber: boolean;
}

/** Sample: Andrew's email for now, the phone switched on so the row can be seen. */
export const SAMPLE_CONTACT: SiteContact = {
  email: "andrewbautro@example.com",
  privacyEmail: "andrewbautro@example.com",
  phone: "09xx xxx xxxx",
  showPhone: true,
  viber: true,
};

/** What the site shows today: the built site keeps these until the backend lands. */
export function siteContact(): SiteContact {
  return CONTACT_PREVIEW ? SAMPLE_CONTACT : { email: CONTACT_EMAIL, privacyEmail: PRIVACY_EMAIL, phone: null, showPhone: false, viber: false };
}

/** tel: link from a typed PH number ("0917 123 4567" → tel:+639171234567); null if it isn't one yet. */
export function telHref(phone: string | null): string | null {
  const digits = (phone ?? "").replace(/\D/g, "");
  if (/^09\d{9}$/.test(digits)) return `tel:+63${digits.slice(1)}`;
  if (/^639\d{9}$/.test(digits)) return `tel:+${digits}`;
  return null;
}

/** Viber chat link for the same number, or null. */
export function viberHref(phone: string | null): string | null {
  const tel = telHref(phone);
  return tel ? `viber://chat?number=${encodeURIComponent(tel.slice(4))}` : null;
}
