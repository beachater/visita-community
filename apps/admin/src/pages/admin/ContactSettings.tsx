import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@visita/ui/button";
import { Input } from "@visita/ui/input";
import { Switch } from "@visita/ui/switch";
import { SAMPLE_CONTACT, isEmail, isRealPhone, type ContactSettings as Contact } from "@/lib/content/preview";

// Admin › Settings › Contact (approved 2026-12-06, board CtAdmin): what the
// site shows on Contact, the Privacy policy and the Terms. UI first: sample
// values, Save says what would happen.

export function ContactSettings() {
  const [c, setC] = useState<Contact>(SAMPLE_CONTACT);
  const [dirty, setDirty] = useState(false);
  const set = (patch: Partial<Contact>) => {
    setC((x) => ({ ...x, ...patch }));
    setDirty(true);
  };
  const phoneOk = isRealPhone(c.phone);
  const errors = [!isEmail(c.email) && "Contact email", !isEmail(c.privacyEmail) && "Privacy email"].filter(Boolean);

  const save = () => {
    if (errors.length) return toast.error(`Check the ${errors.join(" and ")}.`);
    setDirty(false);
    toast.success("Preview only: nothing was saved yet.");
  };

  return (
    <section aria-labelledby="contact-settings" className="grid gap-4 rounded-card bg-card p-5 shadow-card">
      <div className="flex items-start justify-between gap-4">
        <div className="grid gap-1">
          <h2 id="contact-settings" className="font-display text-xl font-semibold">Contact</h2>
          <p className="text-sm text-muted-foreground">What the site shows on Contact, the Privacy policy and the Terms. Changes show on the next page load, no deploy.</p>
        </div>
        <Button className="rounded-full" disabled={!dirty} onClick={save}>Save</Button>
      </div>
      <p className="rounded-2xl bg-[#FFF4E2] px-4 py-2.5 text-sm text-[#6B3D05]"><b>UI preview.</b> Sample values; nothing is saved yet.</p>

      <label className="grid gap-1.5 text-sm font-medium">
        Contact email
        <Input type="email" value={c.email} onChange={(e) => set({ email: e.target.value })} aria-invalid={!isEmail(c.email)} />
      </label>
      <label className="grid gap-1.5 text-sm font-medium">
        Privacy email
        <Input type="email" value={c.privacyEmail} onChange={(e) => set({ privacyEmail: e.target.value })} aria-invalid={!isEmail(c.privacyEmail)} />
        <span className="text-xs font-normal text-muted-foreground">Keep it the same as the contact email until there's an official one.</span>
      </label>
      <label className="grid gap-1.5 text-sm font-medium">
        Phone number
        <Input inputMode="tel" value={c.phone} onChange={(e) => set({ phone: e.target.value })} placeholder="0917 123 4567" />
        {!phoneOk && <span className="text-xs font-normal text-muted-foreground">Not a full mobile number yet, so it can't show on the site.</span>}
      </label>

      <div className="flex items-start justify-between gap-4 border-t pt-4">
        <div className="grid gap-0.5">
          <label htmlFor="show-phone" className="text-sm font-medium">Show phone number on the site</label>
          <p className="text-xs text-muted-foreground">Adds a Phone row and a Call button on the Contact page.</p>
        </div>
        <Switch id="show-phone" checked={c.showPhone} disabled={!phoneOk} onCheckedChange={(v) => set({ showPhone: v })} />
      </div>
      <div className="flex items-start justify-between gap-4">
        <div className="grid gap-0.5">
          <label htmlFor="viber" className="text-sm font-medium">Viber on this number</label>
          <p className="text-xs text-muted-foreground">Adds a Viber button next to the number.</p>
        </div>
        <Switch id="viber" checked={c.viber} disabled={!phoneOk || !c.showPhone} onCheckedChange={(v) => set({ viber: v })} />
      </div>
    </section>
  );
}
