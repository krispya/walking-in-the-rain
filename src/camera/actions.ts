import { basicMultiChannelPerlin } from '@pmndrs/klipp';
import { createActions, type Entity } from 'koota';
import { quat } from 'math';
import { BALANCE } from './config.ts';
import {
  Boom,
  BoomState,
  Following,
  IsActive,
  Lag,
  LagState,
  Lens,
  LensState,
  Noise,
  NoiseOf,
  NoiseState,
  ShakenShot,
  Shot,
  Turn,
  View,
} from './traits.ts';

export const cameraActions = createActions((world) => ({
  /** A camera that walks a few metres behind target, slow enough to leave the bob of the steps out. */
  spawnBehind: (target: Entity) => {
    const camera = world.spawn(
      Shot,
      ShakenShot,
      View,
      Lag({ damping: [0.22, 0.5, 0.22] }),
      LagState,
      Turn({ damping: 0.32 }),
      Boom,
      BoomState,
      Lens({ fov: 40, near: 0.1, far: 900 }),
      LensState,
      Following(target)
    );
    world.spawn(NoiseOf(camera), Noise(BALANCE), NoiseState(basicMultiChannelPerlin.createState(7)));
    return camera;
  },

  /** Puts camera on screen in place of whichever was. */
  activate: (camera: Entity) => {
    world.query(IsActive).remove(IsActive);
    camera.add(IsActive);
  },

  /** Carries the cameras that follow a target along with it, with nothing in between. */
  carry: (target: Entity, dx: number, dz: number, dy = 0) => {
    world.query(LagState, Following(target)).each((state) => {
      state.x.value += dx;
      state.z.value += dz;
      state.y.value += dy;
    });
  },

  /** Turns the cameras that follow a target to look its way at once. */
  face: (target: Entity, yaw: number, pitch = 0) => {
    world.query(Shot, Following(target)).each((shot) => {
      quat.setAxisAngle(shot.quaternion, [0, 1, 0], yaw);
      quat.rotateX(shot.quaternion, shot.quaternion, pitch);
    });
  },
}));
