import { mat4, quat, type Mat4 } from 'math';
import {
  ANKLE,
  ARM_OUT,
  ELBOW,
  HIP_HEIGHT,
  HIP_WIDTH,
  NECK,
  SHOULDER_OUT,
  SHOULDER_UP,
  THIGH,
  UPPER_ARM,
} from './config.ts';
import { PARTS, type Part } from './traits.ts';

const ELBOW_OUT = SHOULDER_OUT + Math.sin(ARM_OUT) * UPPER_ARM;
const ELBOW_UP = HIP_HEIGHT + SHOULDER_UP - Math.cos(ARM_OUT) * UPPER_ARM;

/** Where each part is in the model as scripts/child.py builds it: standing at rest, arms held out. */
const REST: Record<Part, [x: number, y: number, tilt?: number, bend?: number]> = {
  trunk: [0, HIP_HEIGHT],
  head: [0, HIP_HEIGHT + NECK],
  leftArm: [-SHOULDER_OUT, HIP_HEIGHT + SHOULDER_UP, -ARM_OUT],
  rightArm: [SHOULDER_OUT, HIP_HEIGHT + SHOULDER_UP, ARM_OUT],
  leftForearm: [-ELBOW_OUT, ELBOW_UP, -ARM_OUT, ELBOW],
  rightForearm: [ELBOW_OUT, ELBOW_UP, ARM_OUT, ELBOW],
  leftThigh: [-HIP_WIDTH, HIP_HEIGHT],
  rightThigh: [HIP_WIDTH, HIP_HEIGHT],
  leftShin: [-HIP_WIDTH, HIP_HEIGHT - THIGH],
  rightShin: [HIP_WIDTH, HIP_HEIGHT - THIGH],
  leftBoot: [-HIP_WIDTH, ANKLE],
  rightBoot: [HIP_WIDTH, ANKLE],
};

/** From the model to each part's own space. A pose times this moves the skin that goes with it. */
export const UNBIND = PARTS.map((part): Mat4 => {
  const [x, y, tilt = 0, bend = 0] = REST[part];
  const turned = quat.setAxisAngle(quat.create(), [0, 0, 1], tilt);
  quat.rotateX(turned, turned, bend);
  const rest = mat4.fromRotationTranslation(mat4.create(), turned, [x, y, 0]);
  return mat4.invert(mat4.create(), rest)!;
});
