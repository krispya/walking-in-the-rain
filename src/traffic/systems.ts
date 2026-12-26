import { Global, R, system, type World } from 'koota';
import { quat } from 'math';
import { placeCharacter } from '../physics/context.ts';
import { Character, Physics } from '../physics/traits.ts';
import { Place } from '../place/traits.ts';
import { BODY_RADIUS, CHILD_SCALE } from '../player/config.ts';
import { IsPlayer, Velocity } from '../player/traits.ts';
import { Transform } from '../spatial/traits.ts';
import { Time } from '../time/traits.ts';
import { trafficActions } from './actions.ts';
import {
  AXLE,
  CAR_LENGTH,
  CAR_WIDTH,
  CROSSING,
  EASY,
  GAP,
  HARD,
  LANE,
  MOST_CARS,
  NOTICE,
  PULL,
  ROADWAY,
  STOP_SHORT,
  TOUCH,
} from './config.ts';
import type { Street } from './street.ts';
import { Car, Drive, Traffic } from './traits.ts';

const HALF = CAR_LENGTH / 2;
const _rotation = quat.create();

/** Lets another car onto the street each way every so often, where there is room for it. */
export const sendCars = system((world) => {
  const { delta } = world.get(Time)!;
  const traffic = world.get(Traffic);
  if (!traffic) return;
  const { street, wait } = traffic;
  const drives = world.query(R(Drive));
  for (const [lane, heading] of [1, -1].entries()) {
    wait[lane]! -= delta;
    if (wait[lane]! > 0) continue;
    let room = drives.length < MOST_CARS;
    drives.each((drive) => {
      const on = drive.heading > 0 ? drive.along : street.length - drive.along;
      if (drive.heading === heading && on < 30) room = false;
    });
    wait[lane] = room ? trafficActions(world).nextWait() : 1;
    if (room) trafficActions(world).send(heading);
  }
});

/** The stretch of street the child is on or about to step onto, if there is one. */
function findCrossing(world: World, street: Street) {
  const player = world.queryFirst(IsPlayer)!;
  const [x, , z] = player.get(Transform)!.position;
  const [vx, , vz] = player.get(Velocity)!.value;
  const { along: at, across } = street.nearest(x, z);
  const isOnRoad = Math.abs(across) < ROADWAY;
  if (Math.abs(across) > ROADWAY + NOTICE * Math.hypot(vx, vz)) return undefined;
  let from = Infinity;
  let to = -Infinity;
  for (let t = 0; t < CROSSING; t += 0.3) {
    const { along, across } = street.nearest(x + vx * t, z + vz * t);
    if (Math.abs(across) > ROADWAY) {
      if (from <= to || t > NOTICE) break;
      continue;
    }
    from = Math.min(from, along);
    to = Math.max(to, along);
  }
  return from <= to ? { from, to, at, isOnRoad } : undefined;
}

/**
 * Drives every car down its lane, no faster than lets it stop behind the one in front, and stops it for
 * the child. One that is too near to stop goes by before the child is on the road.
 */
export const driveCars = system((world) => {
  const { delta } = world.get(Time)!;
  const street = world.get(Traffic)?.street;
  if (!street || delta <= 0) return;
  const crossing = findCrossing(world, street);
  // How far each has come down its lane, the first of them first
  const cars = [...world.query(Drive)]
    .map((car) => ({ car, drive: car.get(Drive)! }))
    .sort((a, b) => b.drive.along * b.drive.heading - a.drive.along * a.drive.heading);
  const behind = new Map<number, number>();
  for (const { car, drive } of cars) {
    const { heading, cruise } = drive;
    const on = drive.along * heading;
    let { speed, push, isYielding } = drive;
    // Metres to where it means to stop, and to where it stops whatever it means to do
    let room = (behind.get(heading) ?? Infinity) - GAP - HALF - on;
    let limit = room + GAP / 2;
    if (crossing) {
      const { from, to, at, isOnRoad } = crossing;
      const line = (heading > 0 ? from : -to) - HALF - on;
      const child = at * heading - HALF - on;
      const short = line - STOP_SHORT;
      isYielding ||= short > (speed * speed) / (2 * HARD);
      // Once it has stopped it waits until they are over, and does not pull away right beside them
      isYielding &&= child > (speed < 0.4 ? -CAR_LENGTH - TOUCH : 0);
      if (isYielding) room = Math.min(room, speed < 0.4 ? 0 : short);
      if (isOnRoad && child > 0) {
        room = Math.min(room, child - STOP_SHORT / 2);
        limit = Math.min(limit, child - TOUCH);
      }
    } else {
      isYielding = false;
    }
    const wanted = Math.min(cruise, Math.sqrt(2 * EASY * Math.max(0, Math.min(room, limit))));
    const want = Math.max(-HARD, Math.min(PULL, (wanted - speed) / 0.3));
    push += (want - push) * (1 - Math.exp(-delta * 7));
    speed = Math.min(Math.max(0, speed + push * delta), Math.max(0, limit) / delta);
    const along = drive.along + speed * delta * heading;
    behind.set(heading, along * heading - HALF);
    if (along < 0 || along > street.length) {
      car.destroy();
      continue;
    }
    const isBraking = push < -0.35 || speed < 0.1;
    car.set(Drive, { along, speed, push, isBraking, isYielding });
  }
});

/** Stands every car that moves on the road, over both of its axles. */
export const placeCars = system((world) => {
  world
    .query(Transform, Car, R(Drive, Global(Place, Traffic)))
    .each((transform, car, { along, heading }, { floorHeight }, { street }) => {
      const across = LANE * heading;
      const [fx, fz] = street.pointAt(along + AXLE * heading, across);
      const [rx, rz] = street.pointAt(along - AXLE * heading, across);
      const [front, rear] = [floorHeight(fx, fz), floorHeight(rx, rz)];
      car.slope = (front - rear) / (2 * AXLE);
      transform.position.write([(fx + rx) / 2, (front + rear) / 2, (fz + rz) / 2]);
      transform.rotation.write(quat.setAxisAngle(_rotation, [0, 1, 0], Math.atan2(rx - fx, rz - fz)));
    });
});

/** Keeps the child from walking through a car. A bumper is round, so whoever walks into it slides off its side. */
export const keepOffCars = system((world) => {
  const cars = world.query(R(Transform), Car);
  const reach = BODY_RADIUS * CHILD_SCALE;
  world.query(Transform, R(Character, Global(Physics)), IsPlayer).each((transform, body, physics) => {
    const { $0: x, $1: y, $2: z } = transform.position;
    cars.each((car) => {
      const [dx, dz] = [x - car.position.$0, z - car.position.$2];
      if (dx * dx + dz * dz > 16 || Math.abs(y - car.position.$1) > 2) return;
      car.rotation.read(_rotation);
      const yaw = 2 * Math.atan2(_rotation[1], _rotation[3]);
      const [s, c] = [Math.sin(yaw), Math.cos(yaw)];
      const [side, back] = [c * dx - s * dz, s * dx + c * dz];
      const over = CAR_WIDTH / 2 + reach - Math.abs(side);
      const under = HALF + reach - Math.abs(back);
      if (over <= 0 || under <= 0) return;
      const [ox, oz] =
        over < under
          ? [Math.sign(side) * over, 0]
          : [((side * 2) / CAR_WIDTH) * under, Math.sign(back) * under];
      const to: [number, number, number] = [x + c * ox + s * oz, y, z - s * ox + c * oz];
      transform.position.write(to);
      placeCharacter(physics, body, to);
    });
  });
});
