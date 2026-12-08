import { prefersReducedMotion, usePresence } from "@/lib/motion";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import type * as PC from "playcanvas";
import type { CameraControls } from "playcanvas/scripts/esm/camera-controls.mjs";
import { floorEntry, GROUND_FLOOR, lookAngles, markerIcon, nearestTurn, normalizeScanPose, scanFloors, walkScene, type ScanExperience, type ScanMarker, type ScanPose } from "@visita/shared-types";
import { MarkerIcon } from "@visita/ui/marker-icon";
import { X } from "lucide-react";
import type { DeviceProfile } from "../../lib/splat/device";
import { splatFormat } from "../../lib/splat/source";
import { createWalkController } from "@visita/splat/walk-controller";
import { isDoubleTap, type TapPoint } from "@visita/splat/hop";
import { JumpHint } from "./JumpHint";
import { MovePad } from "./MovePad";
import { SplatLoader, type LoadProgress } from "./SplatLoader";

export type ViewerPhase = "engine" | "downloading" | "preparing" | "first-view" | "complete" | "error";

export interface ViewerStats {
  fps: number;
  splats: number;
}

export interface SplatViewerProps {
  /** Loadable URL of a bundled `.sog` or a streamed `lod-meta.json`. */
  src: string;
  /**
   * Optional small, decimated `.sog` of the same scan. Shown first so the
   * room appears in seconds, then swapped for `src` once that's on screen.
   */
  previewSrc?: string;
  profile: DeviceProfile;
  /** Overrides the profile's streamed-SOG splat budget. */
  splatBudget?: number;
  /** Fired as loading advances; `ms` is time since the viewer started. */
  onPhase?: (phase: ViewerPhase, ms: number) => void;
  /** Sampled twice a second while mounted. */
  onStats?: (stats: ViewerStats) => void;
  /** Shown under "Stepping inside…" while the room opens. */
  cafeName?: string;
  experience?: ScanExperience | null;
  /** Pins at outlets, the restroom and other spots (approved 2026-12-08). On unless switched off. */
  showMarkers?: boolean;
}

export interface SplatViewerHandle {
  goTo(pose: ScanPose): void;
  /** Move behind a quick fade to navy and back (tour stops, floors): never an animated camera flight. */
  dipTo(pose: ScanPose): void;
  /** Turn to face the nearest of these markers (moving floors first if needed) and open its card. */
  face(markers: ScanMarker[]): void;
}

// Brand navy (#042C53) behind the scan.
const CLEAR_COLOR: [number, number, number] = [0.016, 0.173, 0.325];

/** Background download of full detail while the preview is on screen. */
type DetailState = { received: number; total: number | null } | { failed: true } | null;

/**
 * The walkthrough: a PlayCanvas Gaussian splat viewer. The engine is
 * dynamically imported, so it only downloads when a walkthrough mounts.
 *
 * Bundled .sog (the default): an optional preview file shows first, then the
 * full scan replaces it in place. Streamed SOG (kept for lab comparison) uses
 * the engine's "fast first frame" pattern. Once the scene settles it renders
 * on demand, so an idle view leaves the GPU (and the phone's battery) alone.
 */
export const SplatViewer = forwardRef<SplatViewerHandle, SplatViewerProps>(function SplatViewer({ src, previewSrc, profile, splatBudget, onPhase, onStats, experience, cafeName, showMarkers = true }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [progress, setProgress] = useState<LoadProgress>({ stage: "engine" });
  const [error, setError] = useState<string | null>(null);
  const [, setDetail] = useState<DetailState>(null);
  const [joystick, setJoystick] = useState<[number, number, number, number] | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [floor, setFloor] = useState(0);
  const experienceRef = useRef(experience);
  experienceRef.current = experience;
  const goToRef = useRef<(pose: ScanPose) => void>(() => {});
  // Jump (approved 2026-12-08): Space on computers, double-tap on phones.
  const jumpRef = useRef<() => void>(() => {});
  // A quick dip to navy hides a camera jump (motion audit 2026-12-06): fade in
  // 200 ms, move while covered, fade out 320 ms. Reduced motion: just move.
  const [dipping, setDipping] = useState(false);
  const dipTimers = useRef<number[]>([]);
  useEffect(() => () => dipTimers.current.forEach(window.clearTimeout), []);
  const dipTo = (pose: ScanPose) => {
    if (prefersReducedMotion()) return goToRef.current(pose);
    setDipping(true);
    dipTimers.current.push(window.setTimeout(() => goToRef.current(pose), 215));
    dipTimers.current.push(window.setTimeout(() => setDipping(false), 250));
  };
  const dipRef = useRef(dipTo);
  dipRef.current = dipTo;

  // Markers (approved 2026-12-08): pins on this floor follow their spot every
  // frame (positioned directly, no re-render); far ones shrink and fade.
  const [selectedMarker, setSelectedMarker] = useState<string | null>(null);
  const pinEls = useRef(new Map<string, HTMLButtonElement>());
  const cardEl = useRef<HTMLDivElement>(null);
  const floors = experience ? scanFloors(experience) : [];
  const floorId = floors[floor]?.id ?? GROUND_FLOOR;
  const visibleMarkers = showMarkers ? (experience?.markers ?? []).filter((m) => (m.floorId ?? GROUND_FLOOR) === floorId) : [];
  const openMarker = visibleMarkers.find((m) => m.id === selectedMarker) ?? null;
  const markerState = useRef({ list: visibleMarkers, selected: selectedMarker });
  markerState.current = { list: visibleMarkers, selected: selectedMarker };
  const floorRef = useRef(floor);
  floorRef.current = floor;
  const turnRef = useRef<(to: ScanMarker) => void>(() => {});
  const faceMarkers = (markers: ScanMarker[]) => {
    const exp = experienceRef.current;
    if (!exp || !markers.length) return;
    const all = scanFloors(exp);
    const here = all[floorRef.current]?.id ?? GROUND_FLOOR;
    const sameFloor = markers.filter((m) => (m.floorId ?? GROUND_FLOOR) === here);
    const target = (sameFloor.length ? sameFloor : markers)[0]!;
    const pick = sameFloor.length > 1 ? nearestRef.current(sameFloor) ?? target : target;
    const targetFloor = all.findIndex((f) => f.id === (pick.floorId ?? GROUND_FLOOR));
    if (targetFloor >= 0 && targetFloor !== floorRef.current) {
      const entry = floorEntry(exp, targetFloor);
      if (entry) dipRef.current(entry);
      dipTimers.current.push(window.setTimeout(() => { turnRef.current(pick); setSelectedMarker(pick.id); }, 600));
      return;
    }
    turnRef.current(pick);
    setSelectedMarker(pick.id);
  };
  const nearestRef = useRef<(list: ScanMarker[]) => ScanMarker | null>(() => null);
  useImperativeHandle(ref, () => ({ goTo: (pose) => goToRef.current(pose), dipTo: (pose) => dipRef.current(pose), face: (markers) => faceMarkers(markers) }), []);
  useEffect(() => {
    if (!selectedMarker) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") setSelectedMarker(null); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [selectedMarker]);

  // Callbacks change identity every render; read them through a ref so they
  // don't restart the engine.
  const callbacks = useRef({ onPhase, onStats });
  callbacks.current = { onPhase, onStats };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const started = performance.now();
    const phase = (p: ViewerPhase) => callbacks.current.onPhase?.(p, performance.now() - started);

    let disposed = false;
    let app: PC.Application | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let statsTimer = 0;

    const fail = (message: string) => {
      if (disposed) return;
      setError(message);
      phase("error");
    };

    // iOS Safari drops WebGL contexts under memory pressure (PRD 5.6 step 8).
    const onContextLost = (event: Event) => {
      event.preventDefault();
      fail("The 3D view stopped, usually because the device ran low on memory.");
    };
    canvas.addEventListener("webglcontextlost", onContextLost);

    setError(null);
    setDetail(null);
    setProgress({ stage: "engine" });
    phase("engine");

    (async () => {
      const [pc, { CameraControls: Controls }] = await Promise.all([
        import("playcanvas"),
        import("playcanvas/scripts/esm/camera-controls.mjs"),
      ]);
      if (disposed) return;

      const instance = new pc.Application(canvas, {
        // Splats are fill-rate bound: no MSAA, no alpha, capped pixel ratio.
        graphicsDeviceOptions: { antialias: false, alpha: false, powerPreference: "high-performance" },
      });
      app = instance;
      // Lab pages expose the engine for debugging from the console.
      if (location.pathname.startsWith("/lab")) (window as unknown as { visitaApp?: unknown }).visitaApp = instance;
      instance.graphicsDevice.maxPixelRatio = Math.min(window.devicePixelRatio || 1, profile.maxPixelRatio);
      instance.setCanvasFillMode(pc.FILLMODE_NONE);
      instance.setCanvasResolution(pc.RESOLUTION_AUTO);
      instance.scene.gsplat.splatBudget = splatBudget ?? profile.splatBudget;
      // Distance mode keeps less data resident than error mode (2.22's default).
      instance.scene.gsplat.lodMode = pc.GSPLAT_LODMODE_DISTANCE;
      instance.start();

      const gsplatSystem = instance.systems.gsplat;
      if (!gsplatSystem) throw new Error("gsplat system missing from this engine build");

      resizeObserver = new ResizeObserver(() => {
        instance.resizeCanvas(canvas.clientWidth, canvas.clientHeight);
        instance.renderNextFrame = true;
      });
      resizeObserver.observe(canvas);

      const camera = new pc.Entity("camera");
      camera.addComponent("camera", {
        clearColor: new pc.Color(...CLEAR_COLOR),
        fov: 60,
        nearClip: 0.05,
        farClip: 200,
      });
      const start = experienceRef.current?.start;
      camera.setPosition(...(start?.position ?? [0, 0.8, 2.4]));
      if (start) camera.setEulerAngles(...start.rotation);
      instance.root.addChild(camera);
      camera.addComponent("script");
      const controls = camera.script!.create(Controls) as unknown as CameraControls;
      // Walk the room at eye height: virtual joystick on the left half of the
      // screen, drag to look on the right half. The walk controller replaces
      // the fly controller before fly mode attaches it.
      const walker = createWalkController(pc, walkScene(experienceRef.current), setFloor);
      (controls as unknown as { _flyController: PC.FlyController })._flyController = walker;
      jumpRef.current = () => {
        if (walker.jump()) instance.renderNextFrame = true;
      };
      // Facing a marker: set where the walk controller is heading; it turns there smoothly.
      turnRef.current = (to) => {
        const fly = walker as unknown as { _pose: PC.Pose; _targetPose: PC.Pose };
        const at = fly._pose.position;
        const [pitch, yaw] = lookAngles([at.x, at.y, at.z], to.position);
        fly._targetPose.angles.set(Math.max(-60, Math.min(60, pitch)), nearestTurn(fly._pose.angles.y, yaw), 0);
        instance.renderNextFrame = true;
      };
      nearestRef.current = (list) => {
        const p = camera.getPosition();
        let best: ScanMarker | null = null, bestD = Infinity;
        for (const m of list) { const d = Math.hypot(m.position[0] - p.x, m.position[1] - p.y, m.position[2] - p.z); if (d < bestD) { bestD = d; best = m; } }
        return best;
      };
      controls.enableOrbit = false;
      controls.enableFly = true;
      controls.enablePan = false;
      controls.moveSpeed = 2;
      controls.moveFastSpeed = 5;
      controls.moveSlowSpeed = 1;
      controls.mobileInputLayout = "joystick-touch";
      const setPose = (pose: ScanPose) => {
        const normalized = normalizeScanPose(pose);
        const controlPose = (controls as unknown as { _pose: PC.Pose })._pose;
        const fly = (controls as unknown as { _flyController: { _pose: PC.Pose; _targetPose: PC.Pose } })._flyController;
        for (const item of [controlPose, fly._pose, fly._targetPose]) {
          item.position.set(...normalized.position);
          item.angles.set(...normalized.rotation);
        }
        camera.setPosition(...normalized.position);
        camera.setEulerAngles(...normalized.rotation);
        instance.renderNextFrame = true;
      };
      goToRef.current = setPose;
      if (start) setPose(start);
      instance.on("joystick:left", (bx: number, by: number, sx: number, sy: number) => {
        setJoystick(bx < 0 ? null : [bx, by, sx, sy]);
      });

      // On-demand rendering: redraw when the camera moves or streaming has
      // something new to show.
      const lastPos = new pc.Vec3();
      const lastRot = new pc.Quat();
      const markerAt = new pc.Vec3();
      const onScreen = new pc.Vec3();
      const placePins = () => {
        const { list, selected } = markerState.current;
        if (!list.length) return;
        const p = camera.getPosition();
        const f = camera.forward;
        for (const m of list) {
          const el = pinEls.current.get(m.id);
          if (!el) continue;
          markerAt.set(m.position[0], m.position[1], m.position[2]);
          const dx = markerAt.x - p.x, dy = markerAt.y - p.y, dz = markerAt.z - p.z;
          if (dx * f.x + dy * f.y + dz * f.z < 0.2) { el.style.visibility = "hidden"; if (m.id === selected && cardEl.current) cardEl.current.style.visibility = "hidden"; continue; }
          camera.camera!.worldToScreen(markerAt, onScreen);
          const d = Math.hypot(dx, dy, dz);
          const scale = Math.min(1, Math.max(0.7, 3 / d));
          el.style.visibility = "visible";
          el.style.opacity = String(d < 5 ? 1 : d > 12 ? 0.5 : 1 - ((d - 5) / 7) * 0.5);
          el.style.transform = `translate(${onScreen.x}px, ${onScreen.y}px) translate(-50%, -50%) scale(${m.id === selected ? 1 : scale})`;
          if (m.id === selected && cardEl.current?.dataset.follow === "1") {
            cardEl.current.style.visibility = "visible";
            cardEl.current.style.transform = `translate(${onScreen.x + 26}px, ${onScreen.y - 24}px) translateY(-100%)`;
          }
        }
      };
      instance.on("update", () => {
        placePins();
        const pos = camera.getPosition();
        const rot = camera.getRotation();
        if (!pos.equals(lastPos) || !rot.equals(lastRot)) {
          instance.renderNextFrame = true;
          lastPos.copy(pos);
          lastRot.copy(rot);
        }
      });
      gsplatSystem.on("frame:request", () => {
        instance.renderNextFrame = true;
      });

      // ── Loading helpers ─────────────────────────────────────────────────
      const loadAsset = (url: string, onBytes?: (received: number, total: number | null) => void) =>
        new Promise<PC.Asset>((resolve, reject) => {
          const asset = new pc.Asset(url, "gsplat", { url });
          if (onBytes) asset.on("progress", (r: number, t: number) => onBytes(r, t > 0 ? t : null));
          asset.once("load", () => resolve(asset));
          asset.once("error", (err: unknown) => reject(err));
          instance.assets.add(asset);
          instance.assets.load(asset);
        });

      const addScan = (asset: PC.Asset) => {
        const scan = new pc.Entity("scan");
        scan.addComponent("gsplat", { asset });
        // Scans are exported Y-down.
        scan.setLocalEulerAngles(...(experienceRef.current?.rotation ?? [180, 0, 0]));
        instance.root.addChild(scan);
        return scan;
      };

      const splatCount = (asset: PC.Asset) => (asset.resource as { numSplats?: number } | null)?.numSplats ?? 0;

      // Resolves once a rendered frame is fully loaded and sorted AND its
      // drawn splat count satisfies `accept`. "Ready" alone isn't proof: right
      // after a scan is added or removed, the next frame can still report
      // ready for the previous scene, before the change has registered.
      // Resolves false if that never happens within `timeoutMs`.
      const drawn = (accept: (splats: number) => boolean = () => true, timeoutMs = 30_000) =>
        new Promise<boolean>((resolve) => {
          const timer = window.setTimeout(() => finish(false), timeoutMs);
          const onReady = (_camera: unknown, _layer: unknown, ready: boolean, loadingCount: number) => {
            if (ready && loadingCount === 0 && accept(instance.stats.frame.gsplats)) finish(true);
            else instance.renderNextFrame = true;
          };
          const finish = (ok: boolean) => {
            window.clearTimeout(timer);
            gsplatSystem.off("frame:ready", onReady);
            resolve(ok);
          };
          gsplatSystem.on("frame:ready", onReady);
          instance.renderNextFrame = true;
        });

      const settle = () => {
        phase("complete");
        instance.autoRender = false;
        instance.renderNextFrame = true;
      };

      // ── Bundled .sog, optionally preview first ─────────────────────────
      // With a preview, a small decimated copy of the same scan shows the
      // room within seconds while the full file downloads. The camera is a
      // separate entity, so swapping scans never moves the visitor, and both
      // files share one coordinate space, so the room doesn't shift.
      const loadBundled = async () => {
        let preview: PC.Entity | null = null;
        let previewAsset: PC.Asset | null = null;

        if (previewSrc) {
          phase("downloading");
          try {
            previewAsset = await loadAsset(previewSrc, (received, total) =>
              setProgress({ stage: "downloading", received, total }),
            );
          } catch {
            // No usable preview: load the full scan on its own instead.
            previewAsset = null;
          }
          if (disposed) return;
        }

        if (previewAsset) {
          phase("preparing");
          setProgress({ stage: "preparing", fraction: null });
          preview = addScan(previewAsset);
          await drawn((n) => n > 0);
          if (disposed) return;
          setProgress({ stage: "done" });
          phase("first-view");
          setDetail({ received: 0, total: null });
        } else {
          phase("downloading");
        }

        let fullAsset: PC.Asset;
        try {
          fullAsset = await loadAsset(src, (received, total) =>
            preview
              ? setDetail({ received, total })
              : setProgress({ stage: "downloading", received, total }),
          );
        } catch {
          // Keep the preview on screen; it's still the real room.
          if (preview) setDetail({ failed: true });
          else fail("The scan didn't load. Check your connection and try again.");
          return;
        }
        if (disposed) return;

        if (!preview) {
          phase("preparing");
          setProgress({ stage: "preparing", fraction: null });
        }
        // Counts come from rendered frames, which may skip splats outside the
        // view, so compare against the preview rather than exact totals.
        const previewSplats = previewAsset ? splatCount(previewAsset) : 0;
        const full = addScan(fullAsset);

        if (preview && previewAsset) {
          // 1. Wait until frames draw more than the preview alone, i.e. the
          //    full scan is on screen, so removing the preview leaves no gap.
          const shown = await drawn((n) => n > previewSplats);
          if (disposed) return;
          if (!shown) {
            // Full detail never made it on screen. Keep the preview (it's
            // still the real room) and let the visitor retry.
            full.destroy();
            setDetail({ failed: true });
            return;
          }
          // 2. Remove the preview and let a frame render without it. (The
          //    engine reference-counts splat data, so this is belt and braces.)
          preview.destroy();
          await drawn();
          if (disposed) return;
          // 3. Only now free its memory.
          previewAsset.unload();
          instance.assets.remove(previewAsset);
          setDetail(null);
        } else {
          await drawn((n) => n > 0);
          if (disposed) return;
          setProgress({ stage: "done" });
          phase("first-view");
        }
        settle();
      };

      // ── Streamed SOG (lab comparison) ───────────────────────────────────
      const loadStreamed = async () => {
        phase("downloading");
        const asset = await loadAsset(src);
        if (disposed) return;
        phase("preparing");
        setProgress({ stage: "preparing", fraction: null });

        const gsplat = addScan(asset).gsplat!;
        const lodLevels: number =
          (gsplat.resource as { octree?: { lodLevels?: number } } | null)?.octree?.lodLevels ?? 0;
        if (lodLevels > 0) {
          gsplat.lodRangeMin = lodLevels - 1;
          gsplat.lodRangeMax = lodLevels - 1;
        }

        let firstView = false;
        let maxLoading = 0;
        // Frames since the LOD range opened. Opening it doesn't queue loads
        // until the engine next evaluates LOD, so "nothing loading" right
        // after isn't "finished"; allow a grace period before trusting it.
        let framesSinceOpen = 0;
        const onFrameReady = (_camera: unknown, _layer: unknown, ready: boolean, loadingCount: number) => {
          maxLoading = Math.max(maxLoading, loadingCount);
          if (!firstView && maxLoading > 0) {
            setProgress({ stage: "preparing", fraction: (maxLoading - loadingCount) / maxLoading });
          }
          if (firstView) framesSinceOpen += 1;
          if (!ready || loadingCount > 0) return;
          if (firstView && lodLevels > 0 && maxLoading === 0 && framesSinceOpen < 30) return;

          if (!firstView) {
            firstView = true;
            setProgress({ stage: "done" });
            phase("first-view");
            if (lodLevels > 0) {
              // Coarse view is up; let detail stream in within the budget.
              gsplat.lodRangeMin = 0;
              gsplat.lodRangeMax = lodLevels - 1;
              maxLoading = 0;
              return;
            }
          }
          gsplatSystem.off("frame:ready", onFrameReady);
          settle();
        };
        gsplatSystem.on("frame:ready", onFrameReady);
      };

      setProgress({ stage: "downloading", received: 0, total: null });
      const load = splatFormat(src) === "streamed" ? loadStreamed : loadBundled;
      load().catch(() => fail("The scan didn't load. Check your connection and try again."));

      statsTimer = window.setInterval(() => {
        callbacks.current.onStats?.({ fps: instance.stats.frame.fps, splats: instance.stats.frame.gsplats });
      }, 500);
    })().catch(() => fail("The 3D viewer couldn't start. Try again, or open this cafe on another device."));

    return () => {
      disposed = true;
      window.clearInterval(statsTimer);
      resizeObserver?.disconnect();
      canvas.removeEventListener("webglcontextlost", onContextLost);
      app?.destroy();
      app = null;
      goToRef.current = () => {};
      jumpRef.current = () => {};
      turnRef.current = () => {};
      nearestRef.current = () => null;
    };
  }, [src, previewSrc, profile, splatBudget, attempt]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest("input, textarea, select, button, a, [contenteditable], [role=button], dialog")) return;
      e.preventDefault();
      jumpRef.current();
    };
    window.addEventListener("keydown", onKey);
    const canvas = canvasRef.current;
    let down: TapPoint | null = null;
    let lastTap: TapPoint | null = null;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === "touch") down = { x: e.clientX, y: e.clientY, time: e.timeStamp };
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerType !== "touch" || !down) return;
      const tap = { x: e.clientX, y: e.clientY, time: e.timeStamp };
      // A tap, not a drag or a hold.
      const quick = tap.time - down.time < 250 && Math.hypot(tap.x - down.x, tap.y - down.y) < 12;
      down = null;
      if (!quick) return;
      if (isDoubleTap(lastTap, tap)) {
        lastTap = null;
        jumpRef.current();
      } else lastTap = tap;
    };
    canvas?.addEventListener("pointerdown", onDown);
    canvas?.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      canvas?.removeEventListener("pointerdown", onDown);
      canvas?.removeEventListener("pointerup", onUp);
    };
  }, []);

  // Computers: the card sits beside its pin. Phones: above the cafe bar.
  const followCard = typeof window !== "undefined" && !window.matchMedia("(max-width: 767px)").matches;

  // The loader stays a moment after loading finishes so it can fade out, showing its last (full) progress.
  const loader = usePresence(progress.stage !== "done", 560);
  const lastLoading = useRef(progress);
  if (progress.stage !== "done") lastLoading.current = progress;
  const shownProgress = progress.stage === "done" ? lastLoading.current : progress;

  return (
    <div style={{ position: "absolute", inset: 0, background: "var(--navy)", isolation: "isolate" }}>
      <canvas
        ref={canvasRef}
        aria-label="3D walkthrough. Use the left side of the screen to move and the right side to look around."
        style={{ width: "100%", height: "100%", display: "block", touchAction: "none" }}
      />
      {/* Approved 2026-11-14: a fixed movement pad, a calm loader with no
          download sizes, and full detail swapping in without a status pill
          (if it fails, the preview, which is the real room, simply stays). */}
      <div aria-hidden="true" className={`pointer-events-none absolute inset-0 bg-scan transition-opacity ${dipping ? "opacity-100 duration-200 ease-in-soft" : "opacity-0 duration-320 ease-out-soft"}`} />
      {/* Loader → room (motion audit 2026-12-06): the controls fade in just after
          the loader fades out, instead of a hard cut. */}
      {!error && progress.stage === "done" && (
        <div className="walk-controls-in" style={{ display: "contents" }}>
          <MovePad touchStick={joystick} />
          <JumpHint />
          {visibleMarkers.map((m) => (
            <button
              key={m.id}
              type="button"
              ref={(el) => { if (el) pinEls.current.set(m.id, el); else pinEls.current.delete(m.id); }}
              aria-label={m.note ? `${m.label}: ${m.note}` : m.label}
              aria-pressed={m.id === selectedMarker}
              onClick={() => setSelectedMarker((id) => (id === m.id ? null : m.id))}
              className={`walk-marker ${m.id === selectedMarker ? "is-on" : ""}`}
              style={{ visibility: "hidden" }}
            >
              <MarkerIcon kind={markerIcon(m)} className="size-[18px]" />
            </button>
          ))}
          {openMarker && (
            <div ref={cardEl} role="dialog" aria-label={openMarker.label} data-follow={followCard ? "1" : "0"} className={`walk-marker-card ${followCard ? "is-follow" : "is-docked"}`} style={followCard ? { visibility: "hidden" } : undefined}>
              {!followCard && <span className="walk-marker-card-icon"><MarkerIcon kind={markerIcon(openMarker)} className="size-[18px]" /></span>}
              <span className="min-w-0 flex-1">
                <b className="block font-display text-[0.9375rem] leading-tight">{openMarker.label}</b>
                {openMarker.note && <span className="mt-0.5 block text-[0.8125rem] text-muted-foreground">{openMarker.note}</span>}
              </span>
              <button type="button" aria-label="Close" onClick={() => setSelectedMarker(null)} className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-navy">
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          )}
          {experience && <FloorSwitch experience={experience} floor={floor} onPick={(i) => { const pose = floorEntry(experience, i); if (pose) dipTo(pose); }} />}
        </div>
      )}
      {!error && loader.mounted && (
        <div data-state={loader.state} className="pointer-events-none absolute inset-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:duration-560 data-[state=closed]:ease-in-soft data-[state=closed]:fill-mode-forwards">
          <SplatLoader progress={shownProgress} cafeName={cafeName} />
        </div>
      )}
      {error && (
        <div role="alert" style={overlayStyle}>
          <p style={{ margin: "0 0 1rem", maxWidth: "22rem", textAlign: "center" }}>{error}</p>
          <button type="button" onClick={() => setAttempt((n) => n + 1)} style={buttonStyle}>
            Try again
          </button>
        </div>
      )}
    </div>
  );
});


/** "Ground · Upstairs": jump between floors. Only shown for scans with more than one. */
function FloorSwitch({ experience, floor, onPick }: { experience: ScanExperience; floor: number; onPick: (index: number) => void }) {
  const floors = scanFloors(experience);
  if (floors.length < 2) return null;
  return (
    <div role="group" aria-label="Floor" className="walkthrough-floor-switch">
      {floors.map((f, i) => (
        <button key={f.id} type="button" aria-pressed={i === floor} onClick={() => onPick(i)} className={i === floor ? "is-on" : undefined}>
          {f.name}
        </button>
      ))}
    </div>
  );
}

const overlayStyle = {
  position: "absolute" as const,
  inset: 0,
  display: "flex",
  flexDirection: "column" as const,
  alignItems: "center",
  justifyContent: "center",
  padding: "1rem",
  color: "var(--cloud)",
  background: "var(--navy)",
};

const buttonStyle = {
  font: "inherit",
  padding: "0.6rem 1.2rem",
  borderRadius: "999px",
  border: "1px solid var(--mist)",
  background: "transparent",
  color: "var(--cloud)",
  cursor: "pointer",
};
