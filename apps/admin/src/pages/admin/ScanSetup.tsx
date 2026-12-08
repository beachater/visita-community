import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Link } from "react-router";
import { ArrowDown, ArrowLeft, ArrowUp, CircleHelp, Maximize2, Minimize2, RotateCcw, Trash2 } from "lucide-react";
import type { Json, Point2, ScanExperience, ScanFloor, ScanMarker, ScanObstacle, ScanPose, ScanStairs, ScanStop } from "@visita/shared-types";
import { emptyScanExperience, eyeHeight, GROUND_FLOOR, parseScanExperience, scanExperienceError, scanFloors } from "@visita/shared-types";
import { Button } from "@visita/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@visita/ui/dialog";
import { Input } from "@visita/ui/input";
import { Label } from "@visita/ui/label";
import { CONSUMER_URL, supabase } from "@/lib/supabase";
import { ScanPreview, type ScanPreviewHandle } from "./ScanPreview";
import { UseAComputerNotice, useWalkEditor, useWideScreen, WalkInspector, WalkToolbar, WalkViewBar } from "./walk-editor";
import { MarkerPanel, MarkerPlacingBar, useMarkerEditor } from "./marker-editor";

export interface ScanDraft {
  id: string;
  version: number;
  splat_key: string;
  preview_key: string | null;
  experience: Json;
  status: string;
}

function readDraft(raw: Json): ScanExperience {
  const value = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const empty = emptyScanExperience();
  return {
    rotation: Array.isArray(value.rotation) && value.rotation.length === 3 ? value.rotation as ScanExperience["rotation"] : empty.rotation,
    start: value.start && typeof value.start === "object" ? value.start as ScanPose : null,
    walkable: Array.isArray(value.walkable) ? value.walkable as Point2[] : [],
    stops: Array.isArray(value.stops) ? value.stops as ScanStop[] : [],
    obstacles: Array.isArray(value.obstacles) ? value.obstacles as ScanObstacle[] : [],
    // New setups start with a 0.25 m body; older ones keep 0 until an admin changes it.
    bodyRadius: typeof value.bodyRadius === "number" ? value.bodyRadius : Array.isArray(value.walkable) && value.walkable.length ? undefined : 0.25,
    ...(typeof value.floorY === "number" ? { floorY: value.floorY } : {}),
    ...(typeof value.floorName === "string" ? { floorName: value.floorName } : {}),
    ...(Array.isArray(value.floors) ? { floors: value.floors as ScanFloor[] } : {}),
    ...(Array.isArray(value.stairs) ? { stairs: value.stairs as ScanStairs[] } : {}),
    ...(Array.isArray(value.markers) ? { markers: value.markers as ScanMarker[] } : {}),
  };
}

/**
 * page: the walkthrough setup as its own full-screen page (approved
 * 2026-12-08), with a slim top bar instead of the admin frame and the preview
 * filling the screen.
 */
export function ScanSetup({ scan, onPublished, onCancel, page }: { scan: ScanDraft; onPublished: () => void; onCancel?: () => void; page?: { title: string; backHref: string } }) {
  const editingPublished = scan.status === "published";
  const hasSavedSetup = parseScanExperience(scan.experience) !== null;
  const viewer = useRef<ScanPreviewHandle>(null);
  const [experience, setExperience] = useState(() => readDraft(scan.experience));
  const [current, setCurrent] = useState<ScanPose | null>(null);
  const [label, setLabel] = useState("");
  const [jumpPosition, setJumpPosition] = useState<[string, string, string]>(["0", "0.8", "2.4"]);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  useEffect(() => { setExperience(readDraft(scan.experience)); setDirty(false); setPreviewReady(false); setError(null); setStep(0); }, [scan.id, scan.experience]);

  const update = (next: ScanExperience) => { setExperience(next); setDirty(true); setError(null); };
  const pose = () => viewer.current?.pose() ?? null;
  const save = async (value = experience) => {
    const { error: issue } = await supabase.from("venue_scans").update({ experience: value as unknown as Json }).eq("id", scan.id).eq("status", "draft");
    if (issue) throw issue;
    setDirty(false);
  };
  const saveDraft = async () => {
    setBusy(true);
    try { await save(); toast.success("Walkthrough draft saved"); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Couldn't save the draft."); }
    finally { setBusy(false); }
  };
  const savePublished = async () => {
    if (!previewReady) { setError("Wait for the scan preview to load before saving."); return; }
    const issue = scanExperienceError(experience);
    if (issue) { setError(issue); return; }
    setBusy(true);
    try {
      const { error: saveError } = await supabase.rpc("update_published_scan_experience", {
        p_scan_id: scan.id,
        p_experience: experience as unknown as Json,
      });
      if (saveError) throw saveError;
      setDirty(false);
      toast.success("Published walkthrough updated");
      onPublished();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Couldn't update the walkthrough."); }
    finally { setBusy(false); }
  };
  const publish = async () => {
    if (!previewReady) { setError("Wait for the scan preview to load before publishing."); return; }
    const issue = scanExperienceError(experience);
    if (issue) { setError(issue); return; }
    setBusy(true);
    try {
      await save();
      const { error: publishError } = await supabase.rpc("publish_venue_scan", { p_scan_id: scan.id });
      if (publishError) throw publishError;
      toast.success(`Scan v${scan.version} is live`);
      onPublished();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Couldn't publish the scan."); }
    finally { setBusy(false); }
  };
  const captureStart = () => { const at = pose(); if (at) update({ ...experience, start: at }); viewer.current?.focus(); };
  const captureCorner = () => {
    const at = pose(); if (!at) return;
    const corner: Point2 = [at.position[0], at.position[2]];
    const area = editor.here.walkable;
    if (area.some((p) => Math.hypot(p[0] - corner[0], p[1] - corner[1]) < 0.15)) return setError("Move farther from the previous corner.");
    editor.commit(editor.put(experience, { walkable: [...area, corner] }));
    viewer.current?.focus();
  };
  const addStop = () => {
    const at = pose(); if (!at) return;
    if (!experience.start) return setError("Set the entrance view before adding stops.");
    if (!label.trim()) return setError("Name this stop first.");
    // A stop is on the floor chosen in the walking area editor, at that floor's eye height.
    const floor = editor.here;
    at.position[1] = floor.floorY + eyeHeight(experience);
    viewer.current?.goTo(at);
    const stop: ScanStop = { id: crypto.randomUUID(), label: label.trim(), pose: at, ...(floor.id !== GROUND_FLOOR ? { floorId: floor.id } : {}) };
    update({ ...experience, stops: [...experience.stops, stop] });
    setLabel("");
    viewer.current?.focus();
  };
  const moveStop = (index: number, by: number) => {
    const stops = [...experience.stops];
    const [item] = stops.splice(index, 1);
    if (!item) return;
    stops.splice(index + by, 0, item);
    update({ ...experience, stops });
  };
  const src = `${CONSUMER_URL}/assets/${scan.splat_key}`;
  const editor = useWalkEditor({ experience, update, viewer, current, active: step === 2 });
  const drawing = step === 2;
  const wide = useWideScreen();
  const testBoundary = drawing && editor.tool === "test";
  const marking = step === 4;
  const markerEditor = useMarkerEditor({ experience, update, editor, active: marking });
  useEffect(() => {
    if (!expanded) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape" && e.shiftKey) setExpanded(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [expanded]);

  // Leaving the page with unsaved changes asks first.
  useEffect(() => {
    if (!page || !dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [page, dirty]);

  const tall = page ? "h-full" : expanded ? "xl:h-[calc(100dvh-7rem)]" : "xl:h-[calc(100dvh-16rem)]";
  const heading = `${editingPublished ? hasSavedSetup ? "Edit published" : "Set up existing" : "Set up"} scan v${scan.version}`;
  return <section className={page ? "flex h-dvh min-w-0 flex-col gap-3 bg-background p-3" : expanded ? "fixed inset-0 z-50 grid min-w-0 content-start gap-4 overflow-y-auto bg-background p-4" : "grid min-w-0 gap-4"} aria-labelledby="setup-h">
    <header className={page ? "flex min-h-14 flex-wrap items-center gap-3 rounded-card border bg-card px-3 py-2 shadow-card" : "flex flex-wrap items-start justify-between gap-3"}>
      {page ? <>
        <Button asChild variant="ghost" size="sm"><Link to={page.backHref} onClick={(e) => { if (dirty && !window.confirm("Leave without saving your changes?")) e.preventDefault(); }}><ArrowLeft /> Back</Link></Button>
        <div className="min-w-0 flex-1"><h1 id="setup-h" className="truncate font-display text-lg font-bold leading-tight">{page.title} · {heading}</h1><p className="truncate text-xs text-muted-foreground">{editingPublished ? "Visitors keep seeing the current setup until you save." : "Nothing goes live until you publish."}</p></div>
      </> : <div><h3 id="setup-h" className="text-xl font-semibold">{heading}</h3><p className="text-sm text-muted-foreground">{editingPublished ? "Adjust the walkthrough for this scan. Visitors keep seeing the current setup until you save." : "Prepare the entrance, safe walking area, and optional guided stops before this scan goes live."}</p></div>}
      <div className="hidden flex-wrap gap-2 lg:flex">{!page && <Button variant="outline" onClick={() => setExpanded(!expanded)}>{expanded ? <><Minimize2 /> Exit full screen</> : <><Maximize2 /> Full screen</>}</Button>}
      <Dialog><DialogTrigger asChild><Button variant="outline"><CircleHelp /> How to set up a scan</Button></DialogTrigger>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl"><DialogHeader><DialogTitle>Walkthrough setup guide</DialogTitle><DialogDescription>Use the large preview as if you were walking through the cafe. Your changes stay in a draft until you publish.</DialogDescription></DialogHeader>
          <ol className="grid gap-3 text-sm leading-relaxed">
            <li><strong>1. Face the scan correctly.</strong> Adjust orientation only if the room appears tilted or upside down. Most current exports use X = 180°. Do this first because changing orientation clears saved positions.</li>
            <li><strong>2. Choose the entrance.</strong> Click inside the preview, drag to look, and use W/A/S/D to walk. W moves in the direction you face, A moves left. Q/E changes camera height; Shift walks faster. Press “Set start here” when the view feels right.</li>
            <li><strong>3. Draw the walking area.</strong> Set the floor height until the drawn lines sit on the real floor. With the Boundary tool (B), click the floor at each corner of the room, in order; click the first corner to finish. Then mark what visitors must not walk through: a No-go box (R, drag) for tables and counters, a No-go shape (P) for odd shapes, and a Barrier line (L) for glass, railings or counter fronts. Top-down gives exact shapes; 3D shows whether they sit on the furniture. Select (V) to drag points or whole shapes, click an edge of the selection to add a point, Delete to remove, Ctrl+Z to undo. Set the body radius, then Test walk (T) and try to walk into everything.</li>
            <li><strong>4. Add stops if useful.</strong> Face a feature such as the counter, name it, then add the stop. The visitor will see these in the order shown. You can reorder or remove them.</li>
            <li><strong>5. Mark useful spots (optional).</strong> Pick a kind such as Power outlet or Restroom, click the floor under the spot, then lift it with the height slider. Drag a pin to move it; Delete removes it. Visitors see these as pins in the room.</li>
            <li><strong>6. Save and test.</strong> {editingPublished ? "Saving updates the visitor walkthrough immediately. The scan file stays the same." : "Save as often as you like. Publishing switches the cafe to this scan and setup together."}</li>
          </ol>
        </DialogContent></Dialog></div>
    </header>
    {!wide ? <UseAComputerNotice /> : <div className={page ? "grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(22rem,26rem)] gap-3" : "grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,27rem)] xl:items-start"}>
    <div className={page ? "grid min-h-0 min-w-0 grid-rows-[minmax(0,1fr)_auto] gap-3" : `grid min-w-0 gap-3 xl:sticky xl:top-4 ${tall} xl:min-h-[28rem] xl:grid-rows-[minmax(0,1fr)_auto]`}>
      <div className="relative min-h-0">
        <ScanPreview key={scan.id} ref={viewer} src={src} rotation={experience.rotation} scene={editor.scene} testBoundary={testBoundary} onPose={setCurrent} onReady={() => setPreviewReady(true)}
          mode={drawing ? editor.mode : "walk"} floorY={editor.floorY} sliceHeight={editor.sliceHeight}
          overlay={marking ? markerEditor.overlay : editor.overlay} onFloorPointer={marking ? undefined : editor.onFloorPointer} onFloorClick={marking ? markerEditor.onFloorClick : editor.onFloorClick} />
        {drawing && previewReady && <><WalkToolbar editor={editor} /><WalkViewBar editor={editor} /></>}
        {marking && previewReady && <MarkerPlacingBar m={markerEditor} />}
      </div>
      <div className="grid gap-2 rounded-card border bg-card p-3 shadow-card">
        <p className="text-xs text-muted-foreground">Click the viewer to move · Drag to look · W/A/S/D walk · Q/E height · Shift faster</p>
        {current && <p className="text-xs text-muted-foreground">Current position: {current.position.map((n) => n.toFixed(2)).join(", ")} · Facing: {current.rotation.map((n) => n.toFixed(0)).join(", ")}</p>}
        <details className="text-sm"><summary className="cursor-pointer font-medium">Advanced: jump to coordinates</summary><div className="mt-3 flex flex-wrap items-end gap-2">
      {(["X", "Y (height)", "Z"] as const).map((axis, index) => <div key={axis} className="grid w-24 gap-1"><Label htmlFor={`jump-${index}`}>{axis}</Label><Input id={`jump-${index}`} type="number" step="0.1" value={jumpPosition[index]} onChange={(e) => setJumpPosition((all) => { const next = [...all] as typeof all; next[index] = e.target.value; return next; })} /></div>)}
      <Button variant="outline" onClick={() => { const position = jumpPosition.map(Number); if (position.every(Number.isFinite)) viewer.current?.goTo({ position: position as ScanPose["position"], rotation: pose()?.rotation ?? [0, 0, 0] }); else setError("Enter valid camera coordinates."); }}>Go to coordinates</Button>
      <Button variant="ghost" disabled={!current} onClick={() => current && setJumpPosition(current.position.map((n) => n.toFixed(2)) as typeof jumpPosition)}>Copy current</Button>
        </div></details>
      </div>
    </div>
    <div className={`flex min-w-0 flex-col rounded-card border bg-card shadow-card ${page ? "min-h-0" : `${tall} xl:min-h-[28rem]`}`}>
      <nav aria-label="Scan setup steps" className="grid grid-cols-2 gap-2 border-b p-3">
        {["1 · Orientation", "2 · Entrance", "3 · Walking area", "4 · Tour stops", "5 · Markers"].map((name, index) => <Button key={name} size="sm" className={index === 4 ? "col-span-2" : undefined} variant={step === index ? "default" : "outline"} onClick={() => setStep(index)} aria-current={step === index ? "step" : undefined}>{name}</Button>)}
      </nav>
      <div className={`grid min-h-0 content-start gap-4 overflow-y-auto p-4 ${page ? "flex-1" : "xl:flex-1"}`}>

    {step === 0 && <div className="grid gap-4">
      <h4 className="text-lg font-semibold">Make the room upright</h4>
      <p className="text-sm leading-relaxed text-muted-foreground">Look around the preview. If the floor and walls are already in the right place, leave these values alone. If the room is tilted or upside down, adjust one angle at a time. Most of our current scan exports need X set to 180°.</p>
      <p className="text-sm leading-relaxed text-muted-foreground">Set this before marking the entrance or walking area. Changing any angle clears those saved positions because they may no longer match the room.</p>
      <div className="grid grid-cols-3 gap-2">{(["X", "Y", "Z"] as const).map((axis, index) => <div key={axis} className="grid gap-1"><Label htmlFor={`rot-${axis}`}>{axis} rotation (°)</Label><Input id={`rot-${axis}`} type="number" value={experience.rotation[index]} onChange={(e) => { const rotation = [...experience.rotation] as ScanExperience["rotation"]; rotation[index] = Number(e.target.value); update({ ...emptyScanExperience(), rotation }); }} /></div>)}</div>
      <Button className="w-fit" onClick={() => setStep(1)}>Next: entrance view</Button>
    </div>}

    {step === 1 && <div className="grid gap-4">
      <h4 className="text-lg font-semibold">Choose what visitors see first</h4>
      <p className="text-sm leading-relaxed text-muted-foreground">Click inside the preview, then walk to a welcoming spot near the entrance. Drag until you are facing into the cafe. The position and direction you save here become the first view for every visitor.</p>
      <div className="flex flex-wrap gap-2"><Button onClick={captureStart} disabled={!previewReady}>Set start here</Button>{experience.start && <Button variant="outline" onClick={() => viewer.current?.goTo(experience.start!)}><RotateCcw /> Preview saved start</Button>}</div>
      {experience.start ? <p className="text-sm text-success">Entrance view saved. You can reposition and set it again.</p> : <p className="text-sm text-muted-foreground">No entrance view saved yet.</p>}
      <Button className="w-fit" variant="outline" onClick={() => setStep(2)}>Next: walking area</Button>
    </div>}

    {step === 2 && <div className="grid gap-4">
      <WalkInspector editor={editor} experience={experience} onAddCornerAtCamera={captureCorner} previewReady={previewReady} previewEye={() => viewer.current?.pose()?.position[1] ?? null} />
      <Button className="w-fit" variant="outline" onClick={() => setStep(3)}>Next: tour stops</Button>
    </div>}

    {step === 3 && <div className="grid gap-4">
      <h4 className="text-lg font-semibold">Make a guided tour</h4>
      <p className="text-sm leading-relaxed text-muted-foreground">Stops are optional. Walk to a useful spot, face what visitors should notice, and give it a simple name such as “Counter” or “Window seating.” Visitors can use Previous and Next to jump between stops and can still explore freely.</p>
      <div className="grid gap-2"><Label htmlFor="stop-name">Name this view</Label><div className="flex flex-wrap gap-2"><Input id="stop-name" className="min-w-40 flex-1" placeholder="Counter, seating, entrance…" maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} /><Button onClick={addStop} disabled={!previewReady}>Add stop here</Button></div></div>
      {experience.stops.length === 0 && <p className="text-sm text-muted-foreground">No tour stops yet. They are optional.</p>}
      <Button className="w-fit" variant="outline" onClick={() => setStep(4)}>Next: markers</Button>
      <ol className="grid gap-2">{experience.stops.map((stop, index) => <li key={stop.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2"><span className="min-w-0 flex-1 text-sm">{index + 1}. {stop.label}{experience.floors?.length ? <span className="text-muted-foreground"> · {scanFloors(experience).find((f) => f.id === (stop.floorId ?? GROUND_FLOOR))?.name}</span> : null}</span><Button variant="ghost" size="icon-sm" aria-label={`Go to ${stop.label}`} onClick={() => viewer.current?.goTo(stop.pose)}><RotateCcw /></Button><Button variant="ghost" size="icon-sm" aria-label={`Move ${stop.label} up`} disabled={index === 0} onClick={() => moveStop(index, -1)}><ArrowUp /></Button><Button variant="ghost" size="icon-sm" aria-label={`Move ${stop.label} down`} disabled={index === experience.stops.length - 1} onClick={() => moveStop(index, 1)}><ArrowDown /></Button><Button variant="ghost" size="icon-sm" aria-label={`Remove ${stop.label}`} onClick={() => update({ ...experience, stops: experience.stops.filter((item) => item.id !== stop.id) })}><Trash2 /></Button></li>)}</ol>
    </div>}

    {step === 4 && <MarkerPanel m={markerEditor} editor={editor} previewReady={previewReady} />}
      </div>
      <footer className="grid gap-2 border-t bg-card p-3">
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap items-center gap-2">{editingPublished ? <><Button disabled={busy || !dirty || !previewReady} onClick={() => void savePublished()}>{busy ? "Saving…" : "Save live changes"}</Button>{onCancel && <Button variant="outline" disabled={busy} onClick={onCancel}>Cancel editing</Button>}</> : <><Button variant="outline" disabled={busy || !dirty} onClick={() => void saveDraft()}>{busy ? "Working…" : "Save draft"}</Button><Button disabled={busy || !previewReady} onClick={() => void publish()}>Publish scan</Button></>}<span className="text-xs text-muted-foreground">{dirty ? "Unsaved changes" : editingPublished ? hasSavedSetup ? "Live setup loaded" : "Existing scan loaded" : "Draft saved"}</span></div>
      </footer>
    </div>
    </div>}
  </section>;
}
