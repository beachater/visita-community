import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import type { ScanPose, Point2, Vec3, WalkScene, WalkState } from "@visita/shared-types";
import { normalizeScanPose, syncWalkState, walkSceneStep } from "@visita/shared-types";
import { screenToFloor, type CameraView } from "./walk-view";

export interface ScanPreviewHandle {
  pose(): ScanPose | null;
  goTo(pose: ScanPose): void;
  focus(): void;
  /** Where a pointer (client coordinates) meets the floor. */
  toFloor(clientX: number, clientY: number): Point2 | null;
  /** Start moving the camera from a pointer that went down on the overlay (middle or right button). */
  startCamera(event: PointerEvent): void;
}

export type PreviewMode = "walk" | "top";
export type FloorPhase = "down" | "move" | "up" | "hover";

interface Props {
  src: string;
  rotation: Vec3;
  scene: WalkScene;
  testBoundary: boolean;
  onPose: (pose: ScanPose) => void;
  onReady?: () => void;
  /** "walk" is the eye-level 3D view; "top" looks straight down at a slice of one floor. */
  mode?: PreviewMode;
  floorY?: number;
  /** How far above the floor the top-down slice starts, so the ceiling doesn't hide the room. */
  sliceHeight?: number;
  /** Drawn over the scan, given the current camera. */
  overlay?: (view: CameraView) => ReactNode;
  /** Return true from "down" to take over this drag instead of looking or panning. */
  onFloorPointer?: (phase: FloorPhase, point: Point2 | null, event: PointerEvent) => boolean | void;
  onFloorClick?: (point: Point2, event: PointerEvent) => void;
}

const sameView = (a: CameraView | null, b: CameraView) => !!a && a.width === b.width && a.height === b.height && a.ortho === b.ortho && a.orthoHeight === b.orthoHeight && a.floorY === b.floorY
  && a.position.every((n, i) => n === b.position[i]) && a.back.every((n, i) => n === b.back[i]) && a.right.every((n, i) => n === b.right[i]);

/** The admin's scan preview. Walk: W/A/S/D move, Q/E height, drag to look. Top-down: drag to pan, scroll to zoom. */
export const ScanPreview = forwardRef<ScanPreviewHandle, Props>(function ScanPreview({ src, rotation, scene, testBoundary, onPose, onReady, mode = "walk", floorY = 0, sliceHeight = 2.2, overlay, onFloorPointer, onFloorClick }, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const state = useRef<{ pose: ScanPose; setPose: (pose: ScanPose) => void } | null>(null);
  const cameraStart = useRef<(event: PointerEvent) => void>(() => {});
  const options = useRef({ rotation, scene, testBoundary, onPose, onReady, mode, floorY, sliceHeight, onFloorPointer, onFloorClick });
  options.current = { rotation, scene, testBoundary, onPose, onReady, mode, floorY, sliceHeight, onFloorPointer, onFloorClick };
  const viewRef = useRef<CameraView | null>(null);
  const [view, setView] = useState<CameraView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  const toFloor = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current, v = viewRef.current;
    if (!canvas || !v) return null;
    const rect = canvas.getBoundingClientRect();
    return screenToFloor(v, clientX - rect.left, clientY - rect.top);
  };

  useImperativeHandle(ref, () => ({
    pose: () => state.current ? { position: [...state.current.pose.position] as Vec3, rotation: [...state.current.pose.rotation] as Vec3 } : null,
    goTo: (pose) => state.current?.setPose(pose),
    focus: () => canvasRef.current?.focus(),
    toFloor,
    startCamera: (event) => cameraStart.current(event),
  }), []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let disposed = false;
    let app: import("playcanvas").Application | null = null;
    let observer: ResizeObserver | null = null;
    let removeInput = () => {};
    setReady(false);
    setError(null);

    void import("playcanvas").then((pc) => {
      if (disposed) return;
      const instance = new pc.Application(canvas, { graphicsDeviceOptions: { antialias: false, alpha: false, powerPreference: "high-performance" } });
      app = instance;
      instance.graphicsDevice.maxPixelRatio = Math.min(devicePixelRatio || 1, 1.5);
      instance.setCanvasFillMode(pc.FILLMODE_NONE);
      instance.setCanvasResolution(pc.RESOLUTION_AUTO);
      instance.start();
      const camera = new pc.Entity("admin-camera");
      camera.addComponent("camera", { clearColor: new pc.Color(0.016, 0.173, 0.325), nearClip: 0.05, farClip: 200, fov: 65 });
      instance.root.addChild(camera);
      const pose: ScanPose = { position: [0, 0.8, 2.4], rotation: [0, 0, 0] };
      // The top-down camera: centre on the floor plan and half the visible height, in metres.
      const top = { center: [0, 0] as Point2, half: 4, fitted: false };
      let shownMode: PreviewMode = "walk";
      const applyCamera = () => {
        const cam = camera.camera!;
        const { mode: current, floorY: floor, sliceHeight: slice } = options.current;
        if (current === "top") {
          if (!top.fitted) {
            const area = options.current.scene.floors.flatMap((f) => f.world.walkable);
            if (area.length >= 3) {
              const xs = area.map((p) => p[0]), zs = area.map((p) => p[1]);
              top.center = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
              const aspect = Math.max(0.5, canvas.clientWidth / Math.max(1, canvas.clientHeight));
              top.half = Math.max(1.5, (Math.max(...zs) - Math.min(...zs)) / 2 + 0.8, ((Math.max(...xs) - Math.min(...xs)) / 2 + 0.8) / aspect);
            } else {
              top.center = [pose.position[0], pose.position[2]];
            }
            top.fitted = true;
          }
          cam.projection = pc.PROJECTION_ORTHOGRAPHIC;
          cam.orthoHeight = top.half;
          // Start the slice below the ceiling: anything above the camera isn't drawn.
          cam.nearClip = 0.01;
          cam.farClip = slice + 0.8;
          camera.setPosition(top.center[0], floor + slice, top.center[1]);
          camera.setEulerAngles(-90, 0, 0);
        } else {
          cam.projection = pc.PROJECTION_PERSPECTIVE;
          cam.nearClip = 0.05;
          cam.farClip = 200;
          camera.setPosition(...pose.position);
          camera.setEulerAngles(...pose.rotation);
        }
        shownMode = current;
        instance.renderNextFrame = true;
      };
      const publishView = () => {
        const cam = camera.camera!;
        const m = camera.getWorldTransform();
        const vx = new pc.Vec3(), vy = new pc.Vec3(), vz = new pc.Vec3(), t = new pc.Vec3();
        m.getX(vx); m.getY(vy); m.getZ(vz); m.getTranslation(t);
        const norm = (v: import("playcanvas").Vec3): Vec3 => { v.normalize(); return [v.x, v.y, v.z]; };
        const next: CameraView = {
          width: canvas.clientWidth, height: canvas.clientHeight,
          position: [t.x, t.y, t.z], right: norm(vx), up: norm(vy), back: norm(vz),
          fov: cam.fov, ortho: cam.projection === pc.PROJECTION_ORTHOGRAPHIC, orthoHeight: cam.orthoHeight,
          near: cam.nearClip, floorY: options.current.floorY,
        };
        if (sameView(viewRef.current, next)) return;
        viewRef.current = next;
        setView(next);
      };
      const setPose = (next: ScanPose) => {
        const normalized = normalizeScanPose(next);
        pose.position = normalized.position;
        pose.rotation = normalized.rotation;
        if (options.current.mode === "walk") applyCamera();
      };
      state.current = { pose, setPose };
      applyCamera();
      observer = new ResizeObserver(() => { instance.resizeCanvas(canvas.clientWidth, canvas.clientHeight); instance.renderNextFrame = true; });
      observer.observe(canvas);

      const keys = new Set<string>();
      const heading = new pc.Quat();
      const forwardDirection = new pc.Vec3();
      const rightDirection = new pc.Vec3();
      // Left drag: the active tool, else look (3D) / pan (top-down). Middle drag:
      // always grab the camera and slide it. Right drag: always look (3D) / pan.
      let gesture: "look" | "pan" | "tool" | null = null;
      let fromButton = 0;
      let startX = 0, startY = 0, lastX = 0, lastY = 0, moved = false;
      const floorAt = (e: PointerEvent) => { const v = viewRef.current; if (!v) return null; const r = canvas.getBoundingClientRect(); return screenToFloor(v, e.clientX - r.left, e.clientY - r.top); };
      const begin = (e: PointerEvent) => {
        startX = lastX = e.clientX; startY = lastY = e.clientY; moved = false; fromButton = e.button;
        try { canvas.setPointerCapture(e.pointerId); } catch { /* the pointer may already be released */ }
        canvas.focus();
      };
      const down = (e: PointerEvent) => {
        if (e.pointerType === "mouse" && e.button !== 0) {
          if (e.button !== 1 && e.button !== 2) return;
          e.preventDefault();
          begin(e);
          gesture = e.button === 1 || options.current.mode === "top" ? "pan" : "look";
          return;
        }
        begin(e);
        gesture = options.current.onFloorPointer?.("down", floorAt(e), e) ? "tool" : options.current.mode === "top" ? "pan" : "look";
      };
      cameraStart.current = (e: PointerEvent) => {
        if (e.button !== 1 && e.button !== 2) return;
        e.preventDefault();
        begin(e);
        gesture = e.button === 1 || options.current.mode === "top" ? "pan" : "look";
      };
      const noMenu = (e: Event) => e.preventDefault();
      // Stop the browser's middle-click autoscroll.
      const noAutoscroll = (e: MouseEvent) => { if (e.button === 1) e.preventDefault(); };
      const move = (e: PointerEvent) => {
        if (!gesture) { options.current.onFloorPointer?.("hover", floorAt(e), e); return; }
        if (Math.hypot(e.clientX - startX, e.clientY - startY) > 4) moved = true;
        if (gesture === "tool") { options.current.onFloorPointer?.("move", floorAt(e), e); lastX = e.clientX; lastY = e.clientY; return; }
        const dx = e.clientX - lastX, dy = e.clientY - lastY;
        const r = canvas.getBoundingClientRect();
        const v = viewRef.current;
        const before = v && screenToFloor(v, lastX - r.left, lastY - r.top);
        const after = v && screenToFloor(v, e.clientX - r.left, e.clientY - r.top);
        lastX = e.clientX; lastY = e.clientY;
        if (options.current.mode === "top") {
          const k = top.half / (canvas.clientHeight / 2);
          top.center = [top.center[0] - dx * k, top.center[1] - dy * k];
          applyCamera();
          return;
        }
        if (gesture === "pan") {
          // Grab the floor under the cursor and drag it, keeping eye height.
          if (before && after && Math.hypot(after[0] - before[0], after[1] - before[1]) < 2) {
            pose.position = [pose.position[0] + before[0] - after[0], pose.position[1], pose.position[2] + before[1] - after[1]];
          } else {
            heading.setFromEulerAngles(0, pose.rotation[1], 0);
            heading.transformVector(pc.Vec3.FORWARD, forwardDirection);
            heading.transformVector(pc.Vec3.RIGHT, rightDirection);
            const k = 0.01;
            pose.position = [pose.position[0] - rightDirection.x * dx * k + forwardDirection.x * dy * k, pose.position[1], pose.position[2] - rightDirection.z * dx * k + forwardDirection.z * dy * k];
          }
          setPose(pose);
          return;
        }
        pose.rotation[0] = Math.max(-89, Math.min(89, pose.rotation[0] - dy * 0.16));
        pose.rotation[1] -= dx * 0.16;
        setPose(pose);
      };
      const up = (e: PointerEvent) => {
        const was = gesture;
        gesture = null;
        if (was === "tool") { options.current.onFloorPointer?.("up", floorAt(e), e); return; }
        if ((was === "look" || was === "pan") && !moved && fromButton === 0) { const at = floorAt(e); if (at) options.current.onFloorClick?.(at, e); }
      };
      const cancel = () => { gesture = null; };
      const wheel = (e: WheelEvent) => {
        if (options.current.mode !== "top") return;
        e.preventDefault();
        const r = canvas.getBoundingClientRect();
        const before = viewRef.current && screenToFloor(viewRef.current, e.clientX - r.left, e.clientY - r.top);
        top.half = Math.max(0.5, Math.min(60, top.half * Math.exp(e.deltaY * 0.0012)));
        applyCamera(); publishView();
        const after = viewRef.current && screenToFloor(viewRef.current, e.clientX - r.left, e.clientY - r.top);
        if (before && after) { top.center = [top.center[0] + before[0] - after[0], top.center[1] + before[1] - after[1]]; applyCamera(); }
      };
      const keydown = (e: KeyboardEvent) => {
        if (document.activeElement !== canvas) return;
        if (["w", "a", "s", "d", "q", "e", "shift", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(e.key.toLowerCase())) {
          keys.add(e.key.toLowerCase()); e.preventDefault();
        }
      };
      const keyup = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
      const blur = () => keys.clear();
      canvas.addEventListener("pointerdown", down);
      canvas.addEventListener("contextmenu", noMenu);
      canvas.addEventListener("mousedown", noAutoscroll);
      canvas.addEventListener("pointermove", move);
      canvas.addEventListener("pointerup", up);
      canvas.addEventListener("pointercancel", cancel);
      canvas.addEventListener("wheel", wheel, { passive: false });
      window.addEventListener("keydown", keydown);
      window.addEventListener("keyup", keyup);
      window.addEventListener("blur", blur);
      removeInput = () => {
        canvas.removeEventListener("pointerdown", down); canvas.removeEventListener("pointermove", move);
        canvas.removeEventListener("pointerup", up); canvas.removeEventListener("pointercancel", cancel);
        canvas.removeEventListener("wheel", wheel);
        canvas.removeEventListener("contextmenu", noMenu); canvas.removeEventListener("mousedown", noAutoscroll);
        window.removeEventListener("keydown", keydown); window.removeEventListener("keyup", keyup); window.removeEventListener("blur", blur);
      };

      let lastReport = 0;
      let walking: WalkState = { floor: 0, stairs: null };
      let lastFloor = options.current.floorY, lastSlice = options.current.sliceHeight;
      instance.on("update", (dt: number) => {
        if (disposed) return;
        const { mode: current, floorY: floor, sliceHeight: slice } = options.current;
        if (current !== shownMode || floor !== lastFloor || slice !== lastSlice) { lastFloor = floor; lastSlice = slice; applyCamera(); }
        const forward = Number(keys.has("w") || keys.has("arrowup")) - Number(keys.has("s") || keys.has("arrowdown"));
        const strafe = Number(keys.has("d") || keys.has("arrowright")) - Number(keys.has("a") || keys.has("arrowleft"));
        const vertical = Number(keys.has("e")) - Number(keys.has("q"));
        if (current === "top" && (forward || strafe)) {
          const speed = (keys.has("shift") ? 2.5 : 1) * top.half * Math.min(dt, 0.05);
          top.center = [top.center[0] + strafe * speed, top.center[1] - forward * speed];
          applyCamera();
        } else if (current === "walk" && (forward || strafe || vertical)) {
          // Use the same yaw-only PlayCanvas basis as the public walkthrough.
          heading.setFromEulerAngles(0, pose.rotation[1], 0);
          heading.transformVector(pc.Vec3.FORWARD, forwardDirection);
          heading.transformVector(pc.Vec3.RIGHT, rightDirection);
          const speed = (keys.has("shift") ? 4 : 1.5) * Math.min(dt, 0.05) / Math.hypot(forward, strafe, vertical);
          const next: ScanPose = { position: [
            pose.position[0] + (forwardDirection.x * forward + rightDirection.x * strafe) * speed,
            pose.position[1] + vertical * speed,
            pose.position[2] + (forwardDirection.z * forward + rightDirection.z * strafe) * speed,
          ], rotation: [...pose.rotation] };
          const { scene: limits, testBoundary: limited } = options.current;
          if (limited && limits.floors.some((f) => f.world.walkable.length >= 3)) {
            walking = syncWalkState(walking, pose.position, limits);
            const step = walkSceneStep(walking, [pose.position[0], pose.position[2]], [next.position[0], next.position[2]], limits);
            walking = step.state;
            next.position[0] = step.at[0]; next.position[2] = step.at[1]; next.position[1] = step.y ?? pose.position[1];
          }
          setPose(next);
        }
        publishView();
        if (performance.now() - lastReport > 250) {
          lastReport = performance.now();
          options.current.onPose({ position: [...pose.position], rotation: [...pose.rotation] });
        }
      });

      const asset = new pc.Asset(src, "gsplat", { url: src });
      asset.once("load", () => {
        if (disposed) return;
        const scan = new pc.Entity("scan");
        scan.addComponent("gsplat", { asset });
        instance.root.addChild(scan);
        let previous = "";
        instance.on("update", () => {
          const value = options.current.rotation.join(",");
          if (value !== previous) { scan.setLocalEulerAngles(...options.current.rotation); previous = value; instance.renderNextFrame = true; }
        });
        setReady(true);
        options.current.onReady?.();
      });
      asset.once("error", () => { if (!disposed) setError("Couldn't load this scan. Check that the file uploaded successfully."); });
      instance.assets.add(asset);
      instance.assets.load(asset);
    }).catch(() => { if (!disposed) setError("The 3D preview couldn't start on this device."); });

    return () => { disposed = true; removeInput(); observer?.disconnect(); state.current = null; viewRef.current = null; app?.destroy(); };
  }, [src]);

  return <div className="relative h-[min(62vh,48rem)] min-h-80 overflow-hidden rounded-card bg-[#042c53] xl:h-full">
    <canvas ref={canvasRef} tabIndex={0} aria-label={mode === "top" ? "Top-down plan of the scan. Drag to pan, scroll to zoom, W A S D to move the view." : "Scan setup preview. Click and drag to look; W A S D move; Q and E change height."} className="h-full w-full touch-none outline-none focus-visible:ring-2 focus-visible:ring-primary" />
    {ready && view && overlay && <div className="pointer-events-none absolute inset-0" onContextMenu={(e) => e.preventDefault()}
      onPointerDownCapture={(e) => { if (e.pointerType === "mouse" && (e.button === 1 || e.button === 2)) { e.stopPropagation(); cameraStart.current(e.nativeEvent); } }}>{overlay(view)}</div>}
    {!ready && !error && <p className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-white">Loading scan…</p>}
    {error && <p role="alert" className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-white">{error}</p>}
  </div>;
});
