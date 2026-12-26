/**
 * The trees and shrubs along the walk, in step with SPECIES in scripts/place/build.py. Garden,
 * pistache, hedge, cypress and sheoak stand for what people plant in yards, and the cedars and redwoods
 * in town were planted too. The rest grow wild along the creek, or did once somebody had planted them
 * there. Weeds are whatever stands dead at the end of the summer. Last is what is no plant, but is made
 * as limbs are: the poles of a power line, and its wires.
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
  'cypress',
  'sheoak',
  'eucalyptus',
  'elm',
  'fanPalm',
  'weeds',
  'pole',
  'wire',
] as const;
export type Species = (typeof SPECIES)[number];
