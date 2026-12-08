import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@visita/ui/button";
import { Input } from "@visita/ui/input";
import { Label } from "@visita/ui/label";
import { uploadScanFile } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { Link, useNavigate } from "react-router";
import type { ScanDraft } from "./ScanSetup";
import { PublishedScan } from "./PublishedScan";

const mb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export function ScanUpload({ venue, refreshToken, onDone }: { venue: { id: string; is_published: boolean; splat_url: string | null; scanned_at: string | null }; refreshToken: number; onDone: () => void }) {
  const [full, setFull] = useState<File | null>(null);
  const [preview, setPreview] = useState<File | null>(null);
  const [scannedOn, setScannedOn] = useState(() => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10));
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<ScanDraft[]>([]);
  const [published, setPublished] = useState<ScanDraft | null>(null);
  const navigate = useNavigate();

  const loadDrafts = async () => {
    const { data, error: issue } = await supabase.from("venue_scans")
      .select("id,version,splat_key,preview_key,experience,status")
      .eq("venue_id", venue.id).order("version", { ascending: false });
    if (issue) { setError(issue.message); return; }
    const nextDrafts = (data ?? []).filter((row) => row.status === "draft");
    setDrafts(nextDrafts);
    setPublished((data ?? []).find((row) => row.status === "published") ?? null);
  };
  useEffect(() => { void loadDrafts(); }, [venue.id, refreshToken]);

  const upload = async () => {
    if (!full) return setError("Choose the full .sog file.");
    if (!full.name.toLowerCase().endsWith(".sog") || (preview && !preview.name.toLowerCase().endsWith(".sog"))) return setError("Scans must be .sog files.");
    setError(null);
    try {
      const total = full.size + (preview?.size ?? 0);
      const f = await uploadScanFile(venue.id, full, "full", undefined, (sent) => setProgress(`Uploading ${mb(sent)} of ${mb(total)}`));
      let previewKey: string | null = null;
      if (preview) {
        const p = await uploadScanFile(venue.id, preview, "preview", f.version, (sent) => setProgress(`Uploading ${mb(full.size + sent)} of ${mb(total)}`));
        previewKey = p.key;
      }
      setProgress("Creating the setup draft…");
      const { data: draft, error: issue } = await supabase.from("venue_scans")
        .insert({ venue_id: venue.id, version: f.version, splat_key: f.key, preview_key: previewKey, scanned_at: `${scannedOn}T12:00:00+08:00` })
        .select("id").single();
      if (issue) throw new Error(`Files uploaded, but setup draft creation failed: ${issue.message}`);
      toast.success(`Scan v${f.version} uploaded as a draft`);
      setFull(null); setPreview(null);
      onDone();
      // Straight to the full-screen setup for the new draft.
      navigate(`/admin/venues/${venue.id}/scan/${draft.id}/setup`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The upload failed.");
    } finally { setProgress(null); }
  };

  return <div className="grid min-w-0 gap-5">
    {venue.splat_url && !venue.is_published && <p role="status" className="rounded-card border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">The scan is published, but this cafe listing is still unpublished. Visitors will see it after you publish the cafe in Venue details.</p>}
    <details open={drafts.length === 0 && !published} className="rounded-card border bg-card shadow-card">
      <summary className="cursor-pointer p-4 text-sm font-semibold">{published ? "Upload a replacement scan" : drafts.length ? "Upload another scan" : "Upload a scan to get started"}</summary>
    <section aria-labelledby="scan-h" className="grid gap-4 border-t p-5">
      <div>
        <h2 id="scan-h" className="text-lg font-semibold">3D scan</h2>
        <p className="text-sm text-muted-foreground">
          {venue.splat_url ? <>Published scan: <code>{venue.splat_url}</code>{venue.scanned_at && `, scanned ${new Date(venue.scanned_at).toLocaleDateString("en-PH", { timeZone: "Asia/Manila" })}`}.</> : "No published scan yet."}
          {" "}New uploads stay as drafts until you set up and publish the walkthrough.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="grid gap-1.5"><Label htmlFor="scan-full">Full scan (.sog)</Label><Input id="scan-full" type="file" accept=".sog" onChange={(e) => setFull(e.target.files?.[0] ?? null)} /></div>
        <div className="grid gap-1.5"><Label htmlFor="scan-preview">Preview (.sog, optional)</Label><Input id="scan-preview" type="file" accept=".sog" onChange={(e) => setPreview(e.target.files?.[0] ?? null)} /></div>
        <div className="grid gap-1.5"><Label htmlFor="scan-date">Scanned on</Label><Input id="scan-date" type="date" value={scannedOn} onChange={(e) => setScannedOn(e.target.value)} /></div>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {progress && <p role="status" className="text-sm">{progress}</p>}
      <Button className="w-fit" onClick={() => void upload()} disabled={progress !== null || !full}>{progress ? "Uploading…" : "Upload draft scan"}</Button>
    </section></details>
    {drafts.length > 0 && <div className="grid gap-3">
      <h2 className="text-lg font-semibold">Drafts</h2>
      <ul className="grid gap-2">{drafts.map((draft) => <li key={draft.id} className="flex flex-wrap items-center gap-3 rounded-card border bg-card p-4 shadow-card"><span className="min-w-0 flex-1"><b>Draft scan v{draft.version}</b><span className="block text-sm text-muted-foreground">Set up the entrance, walking area, stops and markers, then publish.</span></span><Button asChild><Link to={`/admin/venues/${venue.id}/scan/${draft.id}/setup`}>Set up and publish</Link></Button></li>)}</ul>
    </div>}
    {published && <PublishedScan scan={published} />}
  </div>;
}
