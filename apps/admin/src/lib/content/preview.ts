// Contact settings (approved 2026-12-06, board CtAdmin). UI first: sample
// data, local dev only (`vite dev`); nothing is saved. Backend later:
// platform_settings contact columns.

export const CONTENT_PREVIEW = import.meta.env.DEV;

export interface ContactSettings {
  email: string;
  privacyEmail: string;
  phone: string;
  showPhone: boolean;
  viber: boolean;
}

export const SAMPLE_CONTACT: ContactSettings = {
  email: "andrewbautro@example.com",
  privacyEmail: "andrewbautro@example.com",
  phone: "09xxxxx",
  showPhone: false,
  viber: false,
};

/** A PH mobile the site can link to; anything else stays hidden until it is one. */
export function isRealPhone(phone: string): boolean {
  const d = phone.replace(/\D/g, "");
  return /^09\d{9}$/.test(d) || /^639\d{9}$/.test(d);
}

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
