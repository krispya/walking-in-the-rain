import { Global, R, system } from 'koota';
import { mat4, quat, vec3, type Mat4, type Vec3 } from 'math';
import { Place } from '../place/traits.ts';
import { strideLength } from '../player/config.ts';
import { Gait, IsPlayer, Stature, Velocity } from '../player/traits.ts';
import { Transform } from '../spatial/traits.ts';
import { Time } from '../time/traits.ts';
import {
  ANKLE,
  HIP_HEIGHT,
  HIP_WIDTH,
  LIFT,
  NECK,
  POSES,
  SHIN,
  SHOULDER_OUT,
  SHOULDER_UP,
  THIGH,
  UPPER_ARM,
} from './config.ts';
import { partIndex, Pose, type Part } from './traits.ts';

const TAU = Math.PI * 2;

const _yaw = quat.create();
const _turn = quat.create();
const _local = mat4.create();
const _trunk = mat4.create();
const _matrix = mat4.create();
const _arm = mat4.create();
const _hip = vec3.create();
const _ankle = vec3.create();
const _knee = vec3.create();
const _reach = vec3.create();
const _bend = vec3.create();
const _forward = vec3.create();
const _x = vec3.create();
const _y = vec3.create();
const _z = vec3.create();

/** A bone hangs from its upper end: its own Y runs up from the lower one. */
function boneMatrix(out: Mat4, top: Vec3, bottom: Vec3, forward: Vec3) {
  vec3.normalize(_y, vec3.subtract(_y, top, bottom));
  vec3.normalize(_x, vec3.cross(_x, forward, _y));
  vec3.cross(_z, _x, _y);
  out[0] = _x[0];
  out[1] = _x[1];
  out[2] = _x[2];
  out[3] = 0;
  out[4] = _y[0];
  out[5] = _y[1];
  out[6] = _y[2];
  out[7] = 0;
  out[8] = _z[0];
  out[9] = _z[1];
  out[10] = _z[2];
  out[11] = 0;
  out[12] = top[0];
  out[13] = top[1];
  out[14] = top[2];
  out[15] = 1;
}

/**
 * Stands the body on its feet. A foot that is down stays where it landed while the hips pass over
 * it, so the steps, the footprints and the ground covered all agree.
 */
export const poseBody = system((world) => {
  world
    .query(Pose, R(Transform, Gait, Velocity, Stature, Global(Time, Place)), IsPlayer)
    .each((pose, transform, gait, velocity, stature, time, place) => {
      const { matrices, soles } = pose;
      const next = Math.floor(time.elapsed * POSES);
      const isHeld = next === pose.held;
      pose.held = next;
      const { $0: px, $1: py, $2: pz } = transform.position;
      transform.rotation.read(_yaw);
      const yaw = 2 * Math.atan2(_yaw[1], _yaw[3]);
      const sin = Math.sin(yaw);
      const cos = Math.cos(yaw);
      vec3.set(_forward, -sin, 0, -cos);

      const speed = Math.hypot(velocity.value.$0, velocity.value.$2);
      const stride = strideLength(speed, stature.scale);
      const walk = Math.min(1, gait.amount * 1.6);
      const { phase } = gait;
      const step = phase * TAU;
      const swing = Math.sin(phase * Math.PI);
      const breath = Math.sin(time.elapsed * 1.7);

      const put = (part: Part, matrix: Mat4) => {
        if (!isHeld) matrices.set(matrix, partIndex(part) * 16);
      };

      // The hips are lowest with both feet down, and swing over the leg that carries them
      const drop = walk * (0.018 + 0.011 * Math.cos(step));
      const sway = walk * 0.011 * swing;
      const lean = -0.035 * walk - 0.012 * breath * (1 - walk);
      quat.rotateY(_turn, _yaw, 0.09 * walk * Math.cos(phase * Math.PI));
      quat.rotateX(_turn, _turn, lean);
      quat.rotateZ(_turn, _turn, -0.028 * walk * swing);
      mat4.fromRotationTranslation(_trunk, _turn, [
        px + cos * sway,
        py + HIP_HEIGHT - drop + 0.003 * breath,
        pz - sin * sway,
      ]);
      put('trunk', _trunk);

      // It looks about as it goes, and up into the rain when it stands
      const glance = 0.34 * Math.sin(time.elapsed * 0.43) * Math.sin(time.elapsed * 0.19 + 1);
      quat.setAxisAngle(_turn, [0, 1, 0], glance - 0.07 * walk * Math.cos(phase * Math.PI));
      quat.rotateX(_turn, _turn, 0.3 * (1 - walk) + 0.03 * walk * Math.sin(step));
      quat.rotateZ(_turn, _turn, 0.05 * walk * swing);
      mat4.fromRotationTranslation(_local, _turn, [0, NECK, 0]);
      put('head', mat4.multiply(_matrix, _trunk, _local));

      for (const side of [0, 1] as const) {
        const out = side === 0 ? -1 : 1;
        // Counts from each time this foot lands: down for one step, then off the ground for one
        const u = (((phase + side) % 2) + 2) % 2;
        const down = u < 1;
        const s = down ? u : u - 1;
        const eased = s * s * (3 - 2 * s);
        const ahead = walk * stride * (down ? 0.5 - s : eased - 0.5);
        const lift = walk * (down ? 0 : LIFT * Math.sin(Math.PI * s));

        const footX = px + cos * out * HIP_WIDTH - sin * ahead;
        const footZ = pz - sin * out * HIP_WIDTH - cos * ahead;
        const sole = soles[side]!;
        sole[0] = footX;
        sole[1] = place.floorHeight(footX, footZ);
        sole[2] = footZ;

        // The heel peels up before the foot leaves, and the toe comes up to meet the ground
        const peel = down ? -0.62 * Math.max(0, (s - 0.6) / 0.4) ** 2 : -0.62 * (1 - s) ** 2;
        const toe = down ? 0.24 * Math.max(0, 1 - s * 7) : 0.24 * s * s;
        const pitch = walk * (peel + toe);
        const heel = Math.max(0, -Math.sin(pitch)) * 0.11;
        vec3.set(_ankle, footX, sole[1] + ANKLE + lift + heel, footZ);

        vec3.transformMat4(_hip, [out * HIP_WIDTH, 0, 0], _trunk);
        vec3.subtract(_reach, _ankle, _hip);
        const longest = (THIGH + SHIN) * 0.998;
        const distance = vec3.length(_reach);
        if (distance > longest) {
          vec3.scaleAndAdd(_ankle, _hip, _reach, longest / distance);
          vec3.subtract(_reach, _ankle, _hip);
        }
        // Equal bones, so the knee is halfway down and pushed out towards the front
        const half = Math.min(distance, longest) / 2;
        const along = vec3.dot(_forward, _reach) / vec3.squaredLength(_reach);
        vec3.normalize(_bend, vec3.scaleAndAdd(_bend, _forward, _reach, -along));
        vec3.scaleAndAdd(_knee, _hip, _reach, 0.5);
        vec3.scaleAndAdd(_knee, _knee, _bend, Math.sqrt(Math.max(0, THIGH * THIGH - half * half)));

        boneMatrix(_matrix, _hip, _knee, _forward);
        put(side === 0 ? 'leftThigh' : 'rightThigh', _matrix);
        boneMatrix(_matrix, _knee, _ankle, _forward);
        put(side === 0 ? 'leftShin' : 'rightShin', _matrix);
        quat.rotateX(_turn, _yaw, pitch);
        mat4.fromRotationTranslation(_matrix, _turn, _ankle);
        put(side === 0 ? 'leftBoot' : 'rightBoot', _matrix);

        // Each arm goes with the other leg, held out by the jacket, and bends as it comes forward
        const swing = 0.4 * walk * Math.cos(phase * Math.PI + side * Math.PI) * -1;
        quat.setAxisAngle(_turn, [0, 0, 1], out * (0.25 + 0.015 * breath));
        quat.rotateX(_turn, _turn, swing - 0.04);
        mat4.fromRotationTranslation(_local, _turn, [out * SHOULDER_OUT, SHOULDER_UP, 0]);
        mat4.multiply(_arm, _trunk, _local);
        put(side === 0 ? 'leftArm' : 'rightArm', _arm);
        quat.setAxisAngle(_turn, [1, 0, 0], 0.26 + 0.12 * walk + 0.55 * Math.max(0, swing));
        mat4.fromRotationTranslation(_local, _turn, [0, -UPPER_ARM, 0]);
        put(side === 0 ? 'leftForearm' : 'rightForearm', mat4.multiply(_matrix, _arm, _local));
      }
    });
});
