import { Global, R, system } from 'koota';
import { Activity, Guidance, LookInput, MoveInput } from '../input/traits.ts';
import { skyWash } from '../painting/config.ts';
import { Painting } from '../painting/traits.ts';
import type { PlaceMap } from '../place/load.ts';
import { Homeward, Place } from '../place/traits.ts';
import { IsPlayer, Look } from '../player/traits.ts';
import { Transform } from '../spatial/traits.ts';
import { Time } from '../time/traits.ts';
import { REST } from '../walk/config.ts';
import { Walk } from '../walk/traits.ts';
import { FIRST_IDLE_DELAY, Idle, IDLE_DELAY, LINGER_DELAY } from './traits.ts';

const WARMUP_SECONDS = 2.2;
/** How much of the speed it could walk at it does. */
const STROLL = 0.88;
/** Metres ahead that the feet and the eyes aim for. */
const STEP_AHEAD = 1.8;
const LOOK_AHEAD = 5;
/** How far down the view looks: at the footprints on the white paper, and then out at the picture. */
const LOOK_DOWN = -0.34;
const LOOK_OUT = 0.1;
const LOOK_UP = 0.22;

/** How far the view leans toward the creek, in radians, and how near it has to be, in metres. */
const GLANCE = 0.3;
const GLANCE_REACH = 24;

const wrap = (angle: number) => angle - Math.PI * 2 * Math.round(angle / (Math.PI * 2));

/** Leans toward the creek where it runs close by, and not when it is straight ahead or underfoot. */
function glanceAtCreek({ creek }: PlaceMap, x: number, z: number, yaw: number) {
  let nearest = creek[0]!;
  let away = Infinity;
  for (const point of creek) {
    const distance = Math.hypot(point[0] - x, point[2] - z);
    if (distance < away) [nearest, away] = [point, distance];
  }
  const left = Math.sin(yaw) * (nearest[2] - z) - Math.cos(yaw) * (nearest[0] - x);
  return (
    GLANCE * Math.max(-1, Math.min(1, left / 9)) * Math.max(0, Math.min(1, (GLANCE_REACH - away) / 9))
  );
}

/** Eases the view into a turn as well as out of it. Rates are in radians per second. */
function turn(rate: number, error: number, limit: number, dt: number) {
  const want = limit * Math.tanh((1.3 * error) / limit);
  return rate + (want - rate) * (1 - Math.exp(-dt * 3));
}

/** Reads real input before the player uses it up. Any of it takes the walk over. */
export const watchControls = system((world) => {
  world
    .query(Global(Idle, Activity), R(Global(MoveInput, LookInput, Time)))
    .each((idle, activity, move, look, time) => {
      const touched =
        activity.changed || activity.held || move.x || move.y || look.dx || look.dy || look.turnRate;
      if (!touched) {
        if (idle.lastInput < 0) idle.lastInput = time.current;
        return;
      }
      activity.changed = false;
      idle.first = false;
      if (look.dy) idle.hasTilted = true;
      idle.lastInput = time.current;
      idle.warmup = idle.yawRate = idle.pitchRate = 0;
      if (world.has(Guidance)) world.remove(Guidance);
    });
});

/**
 * Strolls along the walk when nobody else is, lets the view drift round, and stops at the end. Goes back
 * to the walk first if somebody has left it.
 */
export const stroll = system((world) => {
  const { current } = world.get(Time)!;
  const { lastInput, first, hasTilted, lastPitch } = world.get(Idle)!;
  const { color, child } = world.get(Painting)!;
  const { isOff } = world.get(Walk)!;
  const delay = first ? FIRST_IDLE_DELAY : isOff ? LINGER_DELAY : IDLE_DELAY;
  const lift = color * color * (3 - 2 * color);
  const sky = skyWash(color, child);
  const pitch = LOOK_DOWN + (LOOK_OUT - LOOK_DOWN) * lift + (LOOK_UP - LOOK_OUT) * sky;
  if (current - lastInput < delay) {
    // Frame the first shot, then follow the wash even when someone is walking the child.
    // Leave a deliberate tilt alone until the child takes over again.
    if (!hasTilted && pitch !== lastPitch) {
      world.queryFirst(IsPlayer)!.set(Look, { pitch });
      world.set(Idle, { lastPitch: pitch });
    }
    return;
  }
  if (!world.has(Guidance)) world.add(Guidance);
  // Nobody has gone far before it is there
  const wayBack = world.get(Homeward)?.wayBack;
  world
    .query(Global(Idle, Guidance), R(Transform, Look, Global(Time, Place, Walk)), IsPlayer)
    .each((idle, guidance, transform, look, { delta, elapsed }, place, { along }) => {
      const { $0: x, $2: z } = transform.position;
      idle.lastPitch = pitch;
      idle.hasTilted = false;
      idle.warmup = Math.min(1, idle.warmup + delta / WARMUP_SECONDS);
      const pace = idle.warmup * idle.warmup * (3 - 2 * idle.warmup);
      const left = Math.max(0, place.length - REST - along);

      // Nobody keeps to the exact middle of a path
      const [nx, nz] = place.pointAt(along + STEP_AHEAD);
      const facing = place.yawAt(along + STEP_AHEAD);
      const weave = 0.22 * Math.sin(elapsed * 0.23);
      let dx = nx + Math.cos(facing) * weave - x;
      let dz = nz - Math.sin(facing) * weave - z;
      const back = isOff ? wayBack?.(x, z) : undefined;
      if (back) [dx, dz] = [back[0] - x, back[1] - z];
      const ahead = back ? Math.atan2(-dx, -dz) : place.yawAt(along + LOOK_AHEAD, 4);
      // One who has to turn round first does that, and then sets off
      const ready = back ? Math.max(0, Math.cos(wrap(ahead - look.yaw))) : 1;
      const stride =
        (pace * STROLL * ready * Math.min(1, left / 1.5)) / Math.max(0.01, Math.hypot(dx, dz));
      guidance.x = dx * stride;
      guidance.z = dz * stride;

      const drift = (0.2 * color + 0.08 * sky) * Math.sin(elapsed * 0.085);
      const glance = back ? 0 : glanceAtCreek(place, x, z, ahead) * color;
      const yaw = ahead + drift + glance;
      const driftUp = 0.04 * Math.sin(elapsed * 0.11) * lift * (1 - sky);
      idle.yawRate = turn(idle.yawRate, wrap(yaw - look.yaw), 0.6, delta);
      idle.pitchRate = turn(idle.pitchRate, pitch + driftUp - look.pitch, 0.3, delta);
      guidance.yaw = idle.yawRate * delta * pace;
      guidance.pitch = idle.pitchRate * delta * pace;
    });
});
