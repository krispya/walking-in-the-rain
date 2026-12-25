import { required, trait } from 'koota';
import type { mulberry32 } from 'math/random';
import type { Street } from './street.ts';

/** A car, moving or parked: which of SHAPES and PAINTS it has, and how steep the road is under it, uphill ahead. */
export const Car = trait({ shape: 0, paint: 0, slope: 0 });

/**
 * How a car gets on along the street. Heading is 1 the way the street is drawn and -1 back up it, and
 * push is how hard it gathers speed or brakes, in metres per second each second. It is yielding from
 * when it begins to slow down for the child until they are over.
 */
export const Drive = trait({
  along: 0,
  heading: 1,
  speed: 0,
  cruise: 13,
  push: 0,
  isBraking: false,
  isYielding: false,
});

/** The street, and the seconds until another car comes each way. A world trait. */
export const Traffic =
  trait(
    required<{
      street: Street;
      wait: [down: number, up: number];
      random: ReturnType<typeof mulberry32.create>;
    }>()
  );
