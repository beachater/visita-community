import { useEffect, useState } from "react";
import { Gift } from "lucide-react";
import { Button } from "@visita/ui/button";
import { cn } from "@visita/ui/utils";
import { countdown, type Reward } from "@/lib/points/model";
import { useWide } from "./ui";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@visita/ui/dialog";

// Rewards, beta test vouchers (approved 2026-12-06, boards PtsVoucherPhone,
// PtsCodePhone, PtsRewardsDesktop, PtsCodeDesktop). Redeeming spends points
// in the database (redeem_voucher) and returns a code that lasts 15 minutes;
// asking again for the same reward shows the same running code.

interface Props {
  rewards: Reward[];
  balance: number;
  signedIn: boolean;
  loginHref: string;
}

export function Rewards({ rewards: initialRewards, balance: initialBalance, signedIn, loginHref }: Props) {
  const [rewards, setRewards] = useState(initialRewards);
  const [balance, setBalance] = useState(initialBalance);
  const [active, setActive] = useState<{ reward: Reward; code: string; until: number } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const redeem = async (reward: Reward) => {
    if (!signedIn) return window.location.assign(loginHref);
    setBusy(reward.id);
    setError(null);
    try {
      const res = await fetch("/api/points/redeem", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ voucherId: reward.id }) });
      const data = (await res.json().catch(() => ({}))) as { code?: string; expiresAt?: string; balance?: number; error?: string };
      if (!res.ok || !data.code || !data.expiresAt) return setError(data.error ?? "Couldn't redeem that. Try again.");
      // A running code for the same reward comes back as-is: points and stock unchanged.
      if (data.balance !== undefined && data.balance !== balance) setRewards((rs) => rs.map((x) => (x.id === reward.id ? { ...x, left: Math.max(0, x.left - 1) } : x)));
      setBalance(data.balance ?? balance);
      setActive({ reward, code: data.code, until: new Date(data.expiresAt).getTime() });
    } catch {
      setError("You're offline. Try again when you're connected.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-4xl leading-[1.05] sm:text-5xl">Rewards</h1>
        {signedIn && <span className="rounded-full bg-accent px-3.5 py-1.5 text-sm font-semibold text-primary">You have {balance.toLocaleString("en-PH")} points</span>}
      </div>
      <p className="rounded-2xl bg-[#FFF4E2] px-4 py-3 text-sm text-[#6B3D05]">
        <b>Beta test.</b> Rewards from partner cafes while we try this out. Redeem at the cafe: the code lasts 15 minutes.
      </p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {rewards.length === 0 && <p className="text-muted-foreground">No rewards right now. Check back soon.</p>}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {rewards.map((r) => {
          const short = signedIn ? r.cost - balance : 0;
          const out = r.left <= 0;
          return (
            <li key={r.id} className="overflow-hidden rounded-card bg-card shadow-card">
              <div className="grid h-24 place-items-center bg-gradient-to-br from-primary to-navy text-white/90 sm:h-30" aria-hidden="true">
                <Gift className="size-8" strokeWidth={1.6} />
              </div>
              <div className="grid gap-2.5 p-4">
                <span className="grid gap-0.5">
                  <b>{r.title}</b>
                  <span className="text-sm text-muted-foreground">{r.cafe} · {r.left} left</span>
                </span>
                <span className="flex items-center justify-between gap-2">
                  <b className={short > 0 ? "text-muted-foreground" : "text-primary"}>{r.cost} points</b>
                  {out ? (
                    <span className="rounded-full bg-muted px-4 py-2 text-sm font-semibold text-muted-foreground">All claimed</span>
                  ) : short > 0 ? (
                    <span className="rounded-full bg-muted px-4 py-2 text-sm font-semibold text-muted-foreground">{short} more</span>
                  ) : (
                    <Button className="rounded-full" disabled={busy !== null} onClick={() => void redeem(r)}>
                      {busy === r.id ? "Redeeming…" : signedIn ? "Redeem" : "Sign in to redeem"}
                    </Button>
                  )}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      {active && (
        <CodeScreen
          {...active}
          onDone={() => setActive(null)}
          onExpired={() => {
            setBalance((b) => b + active.reward.cost);
            setActive(null);
          }}
        />
      )}
    </div>
  );
}

function CodeScreen({ reward, code, until, onDone, onExpired }: { reward: Reward; code: string; until: number; onDone: () => void; onExpired: () => void }) {
  const wide = useWide();
  const [left, setLeft] = useState(() => (until - Date.now()) / 1000);
  useEffect(() => {
    const t = window.setInterval(() => {
      const s = (until - Date.now()) / 1000;
      setLeft(s);
      if (s <= 0) onExpired();
    }, 1000);
    return () => window.clearInterval(t);
  }, [until, onExpired]);

  const body = (
    <div className="grid gap-3 text-white">
      <p className="text-sm text-white/70">Show this to the cashier</p>
      <DialogTitle className="font-display text-3xl text-white">{reward.title}</DialogTitle>
      <DialogDescription className="text-sm text-white/70">{reward.cafe}</DialogDescription>
      <div className="mt-2 grid justify-items-center gap-3 rounded-[1.5rem] bg-white p-6 text-foreground">
        <span className="text-[0.6875rem] font-bold tracking-[0.1em] text-muted-foreground uppercase">Code</span>
        <b className="font-display text-4xl tracking-[0.12em] sm:text-5xl">{code}</b>
        <span className="flex items-center gap-2 text-sm">
          <span className="relative flex size-2.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-60" />
            <span className="relative inline-flex size-2.5 rounded-full bg-success" />
          </span>
          Valid for <b className="tabular-nums">{countdown(left)}</b>
        </span>
        <span className="text-center text-xs text-muted-foreground">The moving dot shows it's live, not a screenshot.</span>
      </div>
      <p className="text-center text-sm text-white/70">
        {reward.cost} points used. If the time runs out unused, they come back.
        {wide && " Tip: redeem on your phone at the counter."}
      </p>
      <Button variant="outline" className="h-12 rounded-full border-white/40 bg-transparent text-white hover:bg-white/10 hover:text-white" onClick={onDone}>
        Done
      </Button>
    </div>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onDone()}>
      <DialogContent
        showCloseButton={false}
        className={cn("border-0 bg-navy p-7", wide ? "rounded-[1.75rem] sm:max-w-md" : "top-0 left-0 h-dvh max-w-none translate-x-0 translate-y-0 content-center rounded-none sm:max-w-none")}
      >
        {body}
      </DialogContent>
    </Dialog>
  );
}
