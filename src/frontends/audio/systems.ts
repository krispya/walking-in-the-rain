import { Global, R, Self, system, type World } from 'koota';
import { quat, vec3 } from 'math';
import { POSES } from '../../body/config.ts';
import { Pose } from '../../body/traits.ts';
import { IsActive, View } from '../../camera/traits.ts';
import { Painting } from '../../painting/traits.ts';
import { Flora } from '../../flora/traits.ts';
import { Place } from '../../place/traits.ts';
import { Gait, IsPlayer } from '../../player/traits.ts';
import { Transform } from '../../spatial/traits.ts';
import { Time } from '../../time/traits.ts';
import { Drive } from '../../traffic/traits.ts';
import { playStep } from './footsteps.ts';
import { gustAt, noise } from './ground.ts';
import { mixRain } from './mix.ts';
import { levelRain, shed } from './rain.ts';
import { ease } from './rig.ts';
import { hearCalls, hearCars, hearCreek, hearWind, type Passing } from './scape.ts';
import { Audio } from './traits.ts';

/** How loud everything is together, and how high the child's ears are, in metres. */
const VOLUME = 0.95;
const EARS = 1.08;

const _rotation = quat.create();
const _ahead = vec3.create();
const _up = vec3.create();

/** The rig once it can be heard, with where the child is. Nothing is scheduled while it cannot. */
function listen(world: World) {
  const rig = world.get(Audio);
  if (rig?.context.state !== 'running') return;
  const [x, y, z] = world.queryFirst(IsPlayer)!.get(Transform)!.position;
  return { rig, x, y, z, now: rig.context.currentTime };
}

/** Listens from the child, turned the way the camera looks, so that left on screen is on the left. */
export const updateListener = system((world) => {
  const heard = listen(world);
  if (!heard) return;
  const { rig, x, y, z, now } = heard;
  const { rotation } = world.queryFirst(View, IsActive)!.get(View)!;
  quat.copy(_rotation, rotation);
  vec3.transformQuat(_ahead, [0, 0, -1], _rotation);
  vec3.transformQuat(_up, [0, 1, 0], _rotation);
  const { listener } = rig.context;
  listener.positionX.value = x;
  listener.positionY.value = y + EARS;
  listener.positionZ.value = z;
  listener.forwardX.value = _ahead[0];
  listener.forwardY.value = _ahead[1];
  listener.forwardZ.value = _ahead[2];
  listener.upX.value = _up[0];
  listener.upY.value = _up[1];
  listener.upZ.value = _up[2];
  ease(rig.master.gain, rig.isMuted ? 0 : VOLUME, now, rig.isMuted ? 0.08 : 0.5);
});

/** Rains as hard, and on as much of the place, as there is of the picture. */
export const updateRain = system((world) => {
  const heard = listen(world);
  if (!heard) return;
  const { rig, x, z, now } = heard;
  const { lines, color, child } = world.get(Painting)!;
  const canopy = rig.ground?.canopyAt(x, z) ?? 0;
  // It comes and goes over half a minute or so
  const swell = 0.78 + 0.44 * noise(world.get(Time)!.elapsed * 0.05, 7.5);
  const mix = mixRain({ lines, color, child, canopy, swell });
  levelRain(rig, mix, now);
  const { rotation } = world.queryFirst(View, IsActive)!.get(View)!;
  vec3.transformQuat(_ahead, [1, 0, 0], rotation);
  shed(rig, {
    rate: mix.drops,
    x,
    z,
    right: [_ahead[0], _ahead[2]],
    canopy: canopy * color,
    drawn: lines,
    ground: rig.ground,
  });
});

/** Brings in the creek, the wind and the cars with the color. */
export const updateScape = system((world) => {
  const heard = listen(world);
  if (!heard) return;
  const { rig, x, z } = heard;
  const place = world.get(Place)!;
  const { color } = world.get(Painting)!;
  const gust = gustAt(x, z, world.get(Time)!.elapsed);
  hearCreek(rig, place, x, z, color);
  hearWind(rig, world.get(Flora)!, { x, z, gust, canopy: rig.ground?.canopyAt(x, z) ?? 0, color });
  hearCalls(rig, color);
  const passing: Passing[] = [];
  world.query(R(Transform, Drive), Self).each(({ position }, { speed }, car) => {
    passing.push({ car, x: position.$0, y: position.$1, z: position.$2, speed });
  });
  hearCars(rig, passing, x, z, color);
});

/** Plays every footfall since the last frame, on whatever is under that foot. */
export const playFootsteps = system((world) => {
  world
    .query(R(Pose, Gait), R(Global(Audio, Painting, Time)), IsPlayer)
    .each((pose, gait, rig, { lines }, { elapsed }) => {
      const { footsteps, ground } = rig;
      const before = footsteps.heard ?? gait.steps;
      footsteps.heard = gait.steps;
      // There is nothing to catch up on after a pause
      if (rig.context.state !== 'running' || gait.steps === before || gait.steps - before > 2) return;
      const [x, , z] = pose.soles[gait.steps % 2]!;
      playStep(rig, {
        surface: ground?.surfaceAt(x, z) ?? 'path',
        drawn: lines,
        puddle: (ground?.puddleAt(x, z) ?? 0) * lines,
        pace: gait.amount,
        isLeft: gait.steps % 2 === 0,
        // The body is held in each pose for a moment, so the foot is seen to land with the next
        delay: 1 / POSES - (elapsed % (1 / POSES)),
      });
    });
});
