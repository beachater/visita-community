import type * as PC from "playcanvas";
import { constrainWalk, type Point2, type WalkWorld } from "@visita/shared-types";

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

export function createWalkController(pc: typeof PC, limits: WalkWorld | Point2[] = []): PC.FlyController {
  const world: WalkWorld = Array.isArray(limits) ? { walkable: limits, obstacles: [], bodyRadius: 0 } : limits;
  const offset = new pc.Vec3();
  const angles = new pc.Vec3();
  const forward = new pc.Vec3();
  const right = new pc.Vec3();
  const rotation = new pc.Quat();

  class WalkController extends pc.FlyController {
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

      if (world.walkable.length >= 3) {
        const current: Point2 = [self._pose.position.x, self._pose.position.z];
        const target: Point2 = [self._targetPose.position.x, self._targetPose.position.z];
        const limited = constrainWalk(current, target, world);
        self._targetPose.position.x = limited[0];
        self._targetPose.position.z = limited[1];
      }

      return self._pose.lerp(self._pose, self._targetPose, damp(this.moveDamping, dt), damp(this.rotateDamping, dt));
    }
  }

  return new WalkController();
}
