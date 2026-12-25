import { Global, R, Self, system } from 'koota';
import { quat } from 'math';
import { Pose } from '../body/traits.ts';
import { Gait, IsPlayer } from '../player/traits.ts';
import { Transform } from '../spatial/traits.ts';
import { Time } from '../time/traits.ts';
import { LIFETIME } from './config.ts';
import { Footprint, Trodden } from './traits.ts';

const _rotation = quat.create();

/** Leaves a mark under each foot as it lands. */
export const pressFootprints = system((world) => {
  world
    .query(Global(Trodden), R(Pose, Gait, Transform), IsPlayer)
    .each((trodden, pose, gait, transform) => {
      if (gait.steps === trodden.steps) return;
      trodden.steps = gait.steps;
      const side = gait.steps % 2;
      const [x, y, z] = pose.soles[side]!;
      transform.rotation.read(_rotation);
      const yaw = 2 * Math.atan2(_rotation[1], _rotation[3]);
      world.spawn(Footprint({ position: [x, y, z], yaw, isLeft: side === 0 }));
    });
});

/** Lets the rain wash them out again. */
export const washFootprints = system((world) => {
  world.query(Footprint, R(Global(Time)), Self).each((footprint, time, entity) => {
    footprint.age += time.delta;
    if (footprint.age > LIFETIME) entity.destroy();
  });
});
