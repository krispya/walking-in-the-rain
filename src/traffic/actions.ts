import { createActions } from 'koota';
import { quat } from 'math';
import { mulberry32 } from 'math/random';
import type { PlaceMap } from '../place/load.ts';
import { Transform } from '../spatial/traits.ts';
import { ARRIVALS, AXLE, CRUISE, PAINTS, PARKED, SHAPES } from './config.ts';
import { createStreet } from './street.ts';
import { Car, Drive, Traffic } from './traits.ts';

const between = ([low, high]: readonly [number, number], share: number) => low + (high - low) * share;

export const trafficActions = createActions((world) => ({
  /** Measures the street, parks the cars that are parked on it, and puts the first ones on their way. */
  open: ({ traffic, floorHeight }: PlaceMap) => {
    const street = createStreet(traffic);
    const random = mulberry32.create(12);
    world.add(Traffic({ street, random, wait: [0, 0] }));
    for (const { shape, paint, x, z, yaw } of PARKED) {
      const [dx, dz] = [-Math.sin(yaw) * AXLE, -Math.cos(yaw) * AXLE];
      const [front, rear] = [floorHeight(x + dx, z + dz), floorHeight(x - dx, z - dz)];
      world.spawn(
        Car({
          shape: SHAPES.indexOf(shape),
          paint: PAINTS.indexOf(paint),
          slope: (front - rear) / (2 * AXLE),
        }),
        Transform({
          position: [x, (front + rear) / 2, z],
          rotation: quat.setAxisAngle(quat.create(), [0, 1, 0], yaw),
        })
      );
    }
    for (const [lane, heading] of [1, -1].entries()) {
      let on = between([0, 120], mulberry32.sample(random));
      for (; on < street.length; on += between(CRUISE, 0.5) * trafficActions(world).nextWait())
        trafficActions(world).send(heading, on);
      world.get(Traffic)!.wait[lane] = trafficActions(world).nextWait();
    }
  },

  /** Seconds until one more car comes along a lane. Most follow soon after the last. */
  nextWait: () => between(ARRIVALS, mulberry32.sample(world.get(Traffic)!.random) ** 1.5),

  /** Puts a car in one of the lanes, so many metres down it. */
  send: (heading: number, on = 0) => {
    const { street, random } = world.get(Traffic)!;
    const roll = () => mulberry32.sample(random);
    const cruise = between(CRUISE, roll());
    return world.spawn(
      Car({
        shape: Math.floor(roll() * SHAPES.length),
        paint: Math.floor(roll() ** 1.4 * PAINTS.length),
      }),
      Drive({ along: heading > 0 ? on : street.length - on, heading, cruise, speed: cruise }),
      Transform
    );
  },
}));
