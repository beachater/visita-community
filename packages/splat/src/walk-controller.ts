import type * as PC from "playcanvas";
import { HOP_SECONDS, hopHeight } from "./hop";
import { constrainWalk, syncWalkState, walkSceneStep, type Point2, type WalkScene, type WalkState, type WalkWorld } from "@visita/shared-types";

// Walking, not flying: look anywhere, but movement stays on the level plane,
// so eye height never drifts toward the floor or ceiling. Identical to the
// engine's FlyController except that forward/right use yaw only and the
// vertical move axis (Q/E) is ignored.

type FlyUpdate = PC.FlyController["update"];
interface PoseInternals {
  _pose: PC.Pose;
  _targetPose: PC.Pose;
}

const damp = (damping: number, dt: number) => 1 - Math.pow(damping, dt * 1000);

export type WalkController = PC.FlyController & {
  /** Starts a hop (Space, or double-tap on phones). False while one is already in the air. */
  jump(): boolean;
};

export function createWalkController(pc: typeof PC, limits: WalkScene | WalkWorld | Point2[] = [], onFloor?: (index: number) => void): WalkController {
  const scene: WalkScene | null = !Array.isArray(limits) && "floors" in limits ? limits : null;
  const world: WalkWorld = Array.isArray(limits) ? { walkable: limits, obstacles: [], bodyRadius: 0 } : "floors" in limits ? limits.floors[0]!.world : limits;
  let state: WalkState = { floor: 0, stairs: null };
  let reported = -1;
  const offset = new pc.Vec3();
  const angles = new pc.Vec3();
  const forward = new pc.Vec3();
  const right = new pc.Vec3();
  const rotation = new pc.Quat();
  // A hop lifts the pose handed to the camera, never the walking pose itself.
  let hopT = -1;
  const lifted = new pc.Pose();

  class WalkingController extends pc.FlyController {
    jump(): boolean {
      if (hopT >= 0) return false;
      hopT = 0;
      return true;
    }

    override update(frame: Parameters<FlyUpdate>[0], dt: number): ReturnType<FlyUpdate> {
      const self = this as unknown as PoseInternals;
      const { move, rotate } = frame.read();
      // Input frames are fixed-length: move is [x, y, z], rotate is [yaw, pitch, roll].
      const [moveX = 0, , moveZ = 0] = move;
      const [yaw = 0, pitch = 0] = rotate;
      self._targetPose.rotate(angles.set(-pitch, -yaw, 0));

      rotation.setFromEulerAngles(0, self._pose.angles.y, 0);
      rotation.transformVector(pc.Vec3.FORWARD, forward);
      rotation.transformVector(pc.Vec3.RIGHT, right);
      offset.set(0, 0, 0);
      offset.add(forward.mulScalar(moveZ));
      offset.add(right.mulScalar(moveX));
      self._targetPose.move(offset);

      if (scene && scene.floors.some((f) => f.world.walkable.length >= 3)) {
        // A tour stop or floor jump moves the camera directly; pick the floor up from there.
        const p = self._targetPose.position;
        state = syncWalkState(state, [p.x, p.y, p.z], scene);
        const current: Point2 = [self._pose.position.x, self._pose.position.z];
        const step = walkSceneStep(state, current, [p.x, p.z], scene);
        state = step.state;
        p.x = step.at[0];
        p.z = step.at[1];
        if (step.y !== null) p.y = step.y;
        if (state.floor !== reported) { reported = state.floor; onFloor?.(state.floor); }
      } else if (world.walkable.length >= 3) {
        const current: Point2 = [self._pose.position.x, self._pose.position.z];
        const target: Point2 = [self._targetPose.position.x, self._targetPose.position.z];
        const limited = constrainWalk(current, target, world);
        self._targetPose.position.x = limited[0];
        self._targetPose.position.z = limited[1];
      }

      const pose = self._pose.lerp(self._pose, self._targetPose, damp(this.moveDamping, dt), damp(this.rotateDamping, dt));
      if (hopT < 0) return pose;
      hopT += dt;
      const lift = hopHeight(hopT);
      if (hopT >= HOP_SECONDS) hopT = -1;
      lifted.copy(pose);
      lifted.position.y += lift;
      return lifted;
    }
  }

  return new WalkingController();
}
