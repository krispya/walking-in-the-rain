// A child of six in leather boots, in metres, standing upright. The joints are MakeHuman's.
// scripts/child.py reads these numbers, so run it again after changing one.
export const HIP_HEIGHT = 0.565;
/** Half the distance between the feet. */
export const HIP_WIDTH = 0.062;
export const THIGH = 0.25;
export const SHIN = 0.245;
/** From the sole of a boot to the ankle. */
export const ANKLE = 0.072;
/** From the hips up to the neck, and up and out to the shoulders. */
export const NECK = 0.388;
export const SHOULDER_UP = 0.317;
export const SHOULDER_OUT = 0.112;
export const UPPER_ARM = 0.162;
export const FOREARM = 0.165;
/**
 * How the model holds its arms, in radians, with its hands in the pockets of its jacket: the upper
 * arm out from the side and back, the elbow bent, and the forearm turned in across the body.
 */
export const ARM_OUT = 0.523;
export const ARM_BACK = 0.05;
export const ELBOW = 1.306;
export const ELBOW_IN = 0.944;
/**
 * How far a step swings the arms, in radians: the elbow about the line from shoulder to hand, and
 * the hand with its pocket about the shoulder.
 */
export const ELBOW_SWING = 0.48;
export const HAND_SWING = 0.06;
/** How high a foot is lifted as it swings. */
export const LIFT = 0.085;
/** Poses a second. Animators call twelve working on twos. The walk under them goes on smoothly. */
export const POSES = 12;
