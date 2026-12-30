/**
 * The trees and shrubs along the walk, in step with SPECIES in scripts/flora/species.py. Garden,
 * pistache, hedge, cypress and sheoak stand for what people plant in yards, and the cedars and redwoods
 * in town were planted too. The rest grow wild along the creek, or did once somebody had planted them
 * there. Weeds are whatever stands dead at the end of the summer. A pole and a wire are no plants, but the
 * power line is made as limbs are. The birch, the maple and the pine are each in one place, on Peppertree.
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
  'birch',
  'maple',
  'pine',
] as const;
export type Species = (typeof SPECIES)[number];
