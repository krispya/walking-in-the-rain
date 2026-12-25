/**
 * The trees and shrubs along the walk, in step with SPECIES in scripts/place/build.py. Garden,
 * pistache and hedge stand for what people plant in yards. The rest grow wild along the creek.
 */
export const SPECIES = [
  'liveOak',
  'valleyOak',
  'sycamore',
  'cottonwood',
  'willow',
  'buckeye',
  'walnut',
  'cedar',
  'redwood',
  'garden',
  'pistache',
  'coyoteBrush',
  'muleFat',
  'tamarisk',
  'elder',
  'hedge',
] as const;
export type Species = (typeof SPECIES)[number];
