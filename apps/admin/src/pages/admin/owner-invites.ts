// Owner invites (approved 2026-12-08): helpers for the Owners card.

/** Stored and matched lowercase, like the database does. */
export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export const isEmail = (email: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && email.length <= 254;

/** Same rule as venue_owners.contact_phone: mobiles and landlines like "(088) 856-1234". */
export const isPhone = (phone: string) => /^\+?[0-9(][0-9 ()-]{6,19}$/.test(phone.trim());

/** The message an admin sends the owner (Visita has no email service yet). */
export function inviteMessage(cafe: string, email: string, portal: string): string {
  return `Hi! You can now manage ${cafe} on Visita: your listing, menu, hours, events and monthly summary. Sign in at ${portal} with your Google account ${email} and the cafe will be there.`;
}
