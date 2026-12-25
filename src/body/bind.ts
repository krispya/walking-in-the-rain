import { mat4, quat, vec3, type Mat4, type Quat } from 'math';
import {
  ANKLE,
  ARM_BACK,
  ARM_OUT,
  ELBOW,
  ELBOW_IN,
  FOREARM,
  HIP_HEIGHT,
  HIP_WIDTH,
  NECK,
  SHOULDER_OUT,
  SHOULDER_UP,
  THIGH,
  UPPER_ARM,
} from './config.ts';
import { PARTS, type Part } from './traits.ts';

/** How an upper arm is turned from the trunk as the model holds it. The left side is -1. */
export function turnArm(out: Quat, side: number) {
  quat.setAxisAngle(out, [0, 0, 1], side * ARM_OUT);
  return quat.rotateX(out, out, -ARM_BACK);
}

/** How a forearm is turned from its upper arm, to bring the hand round to its pocket. */
export function turnForearm(out: Quat, side: number) {
  quat.setAxisAngle(out, [0, 1, 0], side * ELBOW_IN);
  return quat.rotateX(out, out, ELBOW);
}

function stand(x: number, y: number) {
  return mat4.fromTranslation(mat4.create(), [x, y, 0]);
}

function holdArm(side: number) {
  const turn = turnArm(quat.create(), side);
  return mat4.fromRotationTranslation(mat4.create(), turn, [
    side * SHOULDER_OUT,
    HIP_HEIGHT + SHOULDER_UP,
    0,
  ]);
}

function holdForearm(side: number) {
  const turn = turnForearm(quat.create(), side);
  const local = mat4.fromRotationTranslation(mat4.create(), turn, [0, -UPPER_ARM, 0]);
  return mat4.multiply(local, holdArm(side), local);
}

/** Where each part is in the model as scripts/child.py builds it: standing, hands in its pockets. */
const REST: Record<Part, Mat4> = {
  trunk: stand(0, HIP_HEIGHT),
  head: stand(0, HIP_HEIGHT + NECK),
  leftArm: holdArm(-1),
  rightArm: holdArm(1),
  leftForearm: holdForearm(-1),
  rightForearm: holdForearm(1),
  leftThigh: stand(-HIP_WIDTH, HIP_HEIGHT),
  rightThigh: stand(HIP_WIDTH, HIP_HEIGHT),
  leftShin: stand(-HIP_WIDTH, HIP_HEIGHT - THIGH),
  rightShin: stand(HIP_WIDTH, HIP_HEIGHT - THIGH),
  leftBoot: stand(-HIP_WIDTH, ANKLE),
  rightBoot: stand(HIP_WIDTH, ANKLE),
};

/** From the model to each part's own space. A pose times this moves the skin that goes with it. */
export const UNBIND = PARTS.map((part) => mat4.invert(mat4.create(), REST[part])!);

/**
 * The way from each shoulder to its wrist, left first. With the hand held in a pocket, this line
 * is all an arm has left to turn about.
 */
export const REACH = [-1, 1].map((side) => {
  const shoulder = vec3.transformMat4(vec3.create(), [0, 0, 0], holdArm(side));
  const wrist = vec3.transformMat4(vec3.create(), [0, -FOREARM, 0], holdForearm(side));
  return vec3.normalize(wrist, vec3.subtract(wrist, wrist, shoulder));
});
