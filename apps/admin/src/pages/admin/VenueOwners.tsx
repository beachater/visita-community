import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, Phone, Plus, X } from "lucide-react";
import { Button } from "@visita/ui/button";
import { Input } from "@visita/ui/input";
import { Label } from "@visita/ui/label";
import { supabase } from "@/lib/supabase";
import { inviteMessage, isEmail, isPhone, normalizeEmail } from "./owner-invites";

// Owner invites (approved 2026-12-08): the people who manage this cafe, and
// the Google emails invited to. An invited email becomes an owner the first
// time it signs in to the owner portal, with no claim form. The same email on
// several cafes gives that person all of them.

interface Owner {
  id: string;
  status: "pending" | "approved" | "rejected";
  role_title: string;
  contact_phone: string | null;
  name: string;
}

interface Invite {
  id: string;
  email: string;
  role_title: string;
  contact_phone: string | null;
}

export function VenueOwners({ venueId, venueName }: { venueId: string; venueName: string }) {
  const [owners, setOwners] = useState<Owner[] | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("Owner");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [o, i] = await Promise.all([
      supabase
        .from("venue_owners")
        .select("id, status, role_title, contact_phone, profiles!venue_owners_profile_id_fkey(display_name)")
        .eq("venue_id", venueId)
        .in("status", ["approved", "pending"])
        .order("created_at"),
      supabase.from("venue_owner_invites").select("id, email, role_title, contact_phone").eq("venue_id", venueId).is("claimed_at", null).order("created_at"),
    ]);
    setOwners(
      (o.data ?? []).map((r) => ({
        id: r.id,
        status: r.status,
        role_title: r.role_title,
        contact_phone: r.contact_phone,
        name: (r.profiles as { display_name: string | null } | null)?.display_name ?? "Visita member",
      })),
    );
    setInvites(i.data ?? []);
  }, [venueId]);

  useEffect(() => {
    void load();
  }, [load]);

  const invite = async () => {
    const address = normalizeEmail(email);
    if (!isEmail(address)) return setError("Enter the Google email they'll sign in with.");
    if (!role.trim()) return setError("Add their role, like Owner or Manager.");
    if (phone.trim() && !isPhone(phone)) return setError("That doesn't look like a phone number. Leave it empty if you don't have one.");
    setError(null);
    setBusy(true);
    const { error: e } = await supabase.from("venue_owner_invites").insert({ venue_id: venueId, email: address, role_title: role.trim(), contact_phone: phone.trim() || null });
    setBusy(false);
    if (e) return setError(e.code === "23505" ? "That email is already invited to this cafe." : "Couldn't add the invite. Try again.");
    setEmail("");
    setPhone("");
    setRole("Owner");
    toast.success(`Invited ${address}. Send them the sign-in message.`);
    void copy(address);
    void load();
  };

  const copy = async (address: string) => {
    try {
      await navigator.clipboard.writeText(inviteMessage(venueName, address, window.location.origin));
      toast.success("Invite message copied");
    } catch {
      toast.error("Couldn't copy. Select the message and copy it yourself.");
    }
  };

  const cancelInvite = async (id: string) => {
    const { error: e } = await supabase.from("venue_owner_invites").delete().eq("id", id);
    if (e) return toast.error("Couldn't remove the invite.");
    toast.success("Invite removed");
    void load();
  };

  const removeOwner = async (id: string) => {
    const { error: e } = await supabase.rpc("admin_remove_venue_owner", { p_owner_id: id });
    setRemoving(null);
    if (e) return toast.error("Couldn't remove the owner.");
    toast.success("Owner removed from this cafe");
    void load();
  };

  return (
    <section aria-labelledby="owners-h" className="grid gap-4 rounded-card border bg-card p-5 shadow-card">
      <div className="grid gap-1">
        <h2 id="owners-h" className="font-display text-xl font-semibold">
          Owners
        </h2>
        <p className="text-sm text-muted-foreground">
          Add the owner's Google email. When they sign in to the owner portal with it, this cafe is theirs: no claim form, no proof. Add the same email to their other cafes and they get all of them.
        </p>
      </div>

      {owners === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <ul className="grid gap-2">
          {owners.length === 0 && invites.length === 0 && <li className="rounded-2xl bg-muted px-4 py-3 text-sm text-muted-foreground">No owners yet.</li>}
          {owners.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-muted px-4 py-3">
              <span className="grid min-w-0 flex-1">
                <b className="truncate">{o.name}</b>
                <span className="text-sm text-muted-foreground">
                  {o.role_title} · {o.status === "approved" ? "Manages this cafe" : "Claim waiting for approval"}
                </span>
              </span>
              {o.contact_phone && (
                <a href={`tel:${o.contact_phone.replace(/[^0-9+]/g, "")}`} className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
                  <Phone className="size-3.5" aria-hidden="true" /> {o.contact_phone}
                </a>
              )}
              {o.status === "approved" &&
                (removing === o.id ? (
                  <span className="flex items-center gap-1.5">
                    <Button size="sm" variant="destructive" className="rounded-full" onClick={() => void removeOwner(o.id)}>
                      Remove
                    </Button>
                    <Button size="sm" variant="ghost" className="rounded-full" onClick={() => setRemoving(null)}>
                      Keep
                    </Button>
                  </span>
                ) : (
                  <Button size="sm" variant="ghost" className="rounded-full text-destructive" onClick={() => setRemoving(o.id)}>
                    Remove
                  </Button>
                ))}
            </li>
          ))}
          {invites.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl border border-dashed px-4 py-3">
              <span className="grid min-w-0 flex-1">
                <b className="truncate">{i.email}</b>
                <span className="text-sm text-muted-foreground">
                  {i.role_title} · Invited, waiting for them to sign in{i.contact_phone ? ` · ${i.contact_phone}` : ""}
                </span>
              </span>
              <Button size="sm" variant="outline" className="rounded-full" onClick={() => void copy(i.email)}>
                <Copy /> Copy message
              </Button>
              <Button size="sm" variant="ghost" className="rounded-full" aria-label={`Remove the invite for ${i.email}`} onClick={() => void cancelInvite(i.id)}>
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-3 border-t pt-4">
        <b className="text-sm">Invite an owner</b>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="grid gap-1.5">
            <Label htmlFor="inv-email">Google email</Label>
            <Input id="inv-email" type="email" inputMode="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="owner@gmail.com" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="inv-role">Role</Label>
            <Input id="inv-role" value={role} maxLength={80} onChange={(e) => setRole(e.target.value)} placeholder="Owner" />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="inv-phone">Phone (optional)</Label>
            <Input id="inv-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0917 123 4567" />
          </div>
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        <Button className="w-fit rounded-full" onClick={() => void invite()} disabled={busy}>
          <Plus /> {busy ? "Adding…" : "Add owner"}
        </Button>
        <p className="text-xs text-muted-foreground">Visita doesn't send emails yet: adding copies a sign-in message for you to send on Messenger, Viber or email.</p>
      </div>
    </section>
  );
}
