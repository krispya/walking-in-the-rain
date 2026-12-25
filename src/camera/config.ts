import { basicMultiChannelPerlin } from '@pmndrs/klipp';

// The slow sway of a camera held by hand. Angles are in degrees.
export const BALANCE = basicMultiChannelPerlin.createParams({
  positionAmplitude: [0.03, 0.02, 0.02],
  positionFrequency: [0.25, 0.3, 0.22],
  rotationAmplitude: [0.22, 0.26, 0.12],
  rotationFrequency: [0.21, 0.17, 0.14],
});
