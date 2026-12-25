import { R, type World } from 'koota';
import { mat4, vec3, type Mat4, type Vec3 } from 'math';
import { UNBIND } from '../../body/bind.ts';
import { partIndex, PARTS, Pose, type Part } from '../../body/traits.ts';
import { IsActive, View } from '../../camera/traits.ts';
import { Painting } from '../../painting/traits.ts';
import { BODY_HEIGHT } from '../../player/config.ts';
import { IsPlayer, Stature } from '../../player/traits.ts';
import { Transform } from '../../spatial/traits.ts';
import { Time } from '../../time/traits.ts';
import { Car } from '../../traffic/traits.ts';
import { aimSun, SHADES, TO_SUN } from './sun.ts';

// Where each field of Frame in common.wgsl begins, in floats.
const DRAWN = 0;
const INVERSE = 16;
const PREVIOUS = 32;
const STEADY = 48;
const CAMERA = 64;
const VIEWPORT = 68;
const DISPLAY = 72;
/** Where the child stands, and how tall. */
export const CHILD = 76;
const PAINTING = 80;
const SUN = 84;
const DETAIL = 88;
export const SUN_VIEWS = 92;
const RAINED_BALLS = SUN_VIEWS + SHADES.length * 16;

/** Balls that stand for the child where the rain hits. The first is the hood. */
const BALLS: { part: Part; at: Vec3; radius: number }[] = [
  { part: 'head', at: [0, 0.1, 0.012], radius: 0.125 },
  { part: 'trunk', at: [-0.1, 0.285, 0.005], radius: 0.066 },
  { part: 'trunk', at: [0.1, 0.285, 0.005], radius: 0.066 },
  { part: 'trunk', at: [0, 0.19, 0.01], radius: 0.142 },
  { part: 'leftForearm', at: [0, -0.06, 0], radius: 0.052 },
  { part: 'rightForearm', at: [0, -0.06, 0], radius: 0.052 },
  { part: 'leftBoot', at: [0, -0.02, -0.05], radius: 0.05 },
  { part: 'rightBoot', at: [0, -0.02, -0.05], radius: 0.05 },
];
export const RAINED = BALLS.length;

const BODY = RAINED_BALLS + RAINED * 4;
const PREVIOUS_BODY = BODY + PARTS.length * 16;
/** The cars nearest the eye, which keep the light off the road under them. */
export const STANDING = 4;
const CARS = PREVIOUS_BODY + PARTS.length * 16;
export const FRAME_FLOATS = CARS + STANDING * 4;

export type FrameSize = {
  renderWidth: number;
  renderHeight: number;
  width: number;
  height: number;
  /** Pixels along a side of each of the sun's shadow maps. */
  shadeSize: number;
  /** How far off less begins to be drawn, in metres, and how many times further off it all counts as. */
  sparse: number;
  coarse: number;
  /** Which of the shadow maps are drawn again this frame. The others stay where they are. */
  isShadeDue: (index: number, isCut: boolean) => boolean;
  /** The upscaler's shift for this frame, in pixels of the scene. */
  jitter?: { x: number; y: number };
};

const _inverse = mat4.create();
const _ball = vec3.create();
const _part = mat4.create();
const _middle = vec3.create();

/** Writes where the nearest cars stand, and their yaw. Where there are none they are far below. */
function writeStanding(frame: Float32Array, world: World, eye: ArrayLike<number>) {
  const near: { away: number; at: number[] }[] = [];
  world.query(R(Transform), Car).each(({ position, rotation }) => {
    const { $0: x, $1: y, $2: z } = position;
    const away = Math.hypot(x - eye[0]!, z - eye[2]!);
    near.push({ away, at: [x, y, z, 2 * Math.atan2(rotation.$1, rotation.$3)] });
  });
  near.sort((a, b) => a.away - b.away);
  for (let i = 0; i < STANDING; i++) frame.set(near[i]?.at ?? [0, -1e3, 0, 0], CARS + i * 4);
}

/** How hard the wind blows on whatever bends. */
const WIND = 0.75;

/**
 * Writes what every shader reads. Keeps last frame's views in place first, so it has to be called
 * once a frame. Returns whether the camera cut to somewhere else.
 */
export function writeFrame(frame: Float32Array, world: World, size: FrameSize) {
  const view = world.queryFirst(View, IsActive)!.get(View)!;
  const player = world.queryFirst(IsPlayer)!;
  const { matrices } = player.get(Pose)!;
  const time = world.get(Time)!;
  const { walked, lines, color, child } = world.get(Painting)!;

  frame.copyWithin(PREVIOUS, STEADY, STEADY + 16);
  frame.copyWithin(PREVIOUS_BODY, BODY, PREVIOUS_BODY);
  const cut =
    Math.hypot(
      view.position[0] - frame[CAMERA]!,
      view.position[1] - frame[CAMERA + 1]!,
      view.position[2] - frame[CAMERA + 2]!
    ) > 1;

  frame.set(view.viewProjection, STEADY);
  frame.set(view.viewProjection, DRAWN);
  const jitter = size.jitter ?? { x: 0, y: 0 };
  for (let column = 0; column < 16; column += 4) {
    const w = view.viewProjection[column + 3]!;
    frame[DRAWN + column]! -= ((2 * jitter.x) / size.renderWidth) * w;
    frame[DRAWN + column + 1]! += ((2 * jitter.y) / size.renderHeight) * w;
  }
  mat4.invert(_inverse, view.viewProjection);
  frame.set(_inverse, INVERSE);
  frame.set([...view.position, time.elapsed], CAMERA);
  frame.set([size.renderWidth, size.renderHeight, view.near, view.far], VIEWPORT);
  frame.set([size.width, size.height, jitter.x, jitter.y], DISPLAY);
  const { position } = player.get(Transform)!;
  frame.set([...position, BODY_HEIGHT * player.get(Stature)!.scale], CHILD);
  frame.set([lines, color, child, walked], PAINTING);
  frame.set([...TO_SUN, WIND], SUN);
  frame.set([size.coarse, Math.min(size.sparse, 1e9)], DETAIL);
  // The last row of a perspective view is the way the camera faces
  const [aheadX, aheadZ] = [view.viewProjection[3]!, view.viewProjection[11]!];
  for (const [i, { radius, ahead }] of SHADES.entries()) {
    if (!size.isShadeDue(i, cut)) continue;
    vec3.set(_middle, position[0] + aheadX * ahead, position[1], position[2] + aheadZ * ahead);
    aimSun(frame.subarray(SUN_VIEWS + i * 16), _middle, radius, size.shadeSize);
  }
  for (const [part, unbind] of UNBIND.entries()) {
    const start = part * 16;
    for (let k = 0; k < 16; k++) _part[k] = matrices[start + k]!;
    frame.set(mat4.multiply(_part, _part, unbind), BODY + start);
  }
  for (const [i, { part, at, radius }] of BALLS.entries()) {
    const start = partIndex(part) * 16;
    for (let k = 0; k < 16; k++) _part[k] = matrices[start + k]!;
    vec3.transformMat4(_ball, at, _part);
    frame.set([_ball[0], _ball[1], _ball[2], radius], RAINED_BALLS + i * 4);
  }
  writeStanding(frame, world, view.position);
  return cut;
}

/**
 * The same frame, looked at from somewhere else and in small. Everything is taken to be `coarse`
 * times further off when it comes to how much of it to draw, and less of it past `sparse`.
 */
export function aimFrame(
  out: Float32Array,
  frame: Float32Array,
  viewProjection: Mat4,
  eye: Vec3,
  size: number,
  coarse: number,
  sparse: number
) {
  out.set(frame);
  for (const at of [DRAWN, PREVIOUS, STEADY]) out.set(viewProjection, at);
  out.set(mat4.invert(_inverse, viewProjection)!, INVERSE);
  out.set(eye, CAMERA);
  out.set([size, size], VIEWPORT);
  out.set([size, size, 0, 0], DISPLAY);
  out.set([coarse, sparse], DETAIL);
}
