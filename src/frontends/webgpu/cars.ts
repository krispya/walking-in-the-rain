import { R, Self, type World } from 'koota';
import { MOST_CARS, PARKED, SHAPES } from '../../traffic/config.ts';
import { Car, Drive } from '../../traffic/traits.ts';
import { Transform } from '../../spatial/traits.ts';
import { Time } from '../../time/traits.ts';
import { buildCars } from './meshes/cars.ts';
import type { createUploads } from './scenery.ts';

/** Where it stands and its yaw, how it is going, and its paint and lamps. See carVertex. */
const CAR_FLOATS = 11;
const MOST = MOST_CARS + PARKED.length;
/** Past this a car is only a speck in the haze. */
const CAR_SIGHT = 320;
/** How far the nose goes down for each metre per second a second of braking. */
const DIVE = 0.0045;

export const CAR_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: CAR_FLOATS * 4,
  stepMode: 'instance',
  attributes: [
    { shaderLocation: 3, offset: 0, format: 'float32x4' },
    { shaderLocation: 4, offset: 16, format: 'float32x4' },
    { shaderLocation: 5, offset: 32, format: 'float32x3' },
  ],
};

export type Cars = ReturnType<typeof createCars>;

export function createCars({ uploadMesh, upload }: ReturnType<typeof createUploads>) {
  const mesh = buildCars(SHAPES);
  const data = new Float32Array(MOST * CAR_FLOATS);
  return {
    ...uploadMesh('Cars', mesh),
    ranges: mesh.ranges,
    data,
    places: upload('Cars in sight', data, GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST),
    /** How many of each shape there are to draw, one shape after another. */
    counts: SHAPES.map(() => 0),
  };
}

/** Writes where every car is for the GPU, those of one shape next to each other. */
export function writeCars(
  queue: GPUQueue,
  { data, places, counts }: Cars,
  world: World,
  eye: ArrayLike<number>
) {
  const { delta } = world.get(Time)!;
  const cars = world.query(R(Transform, Car), Self);
  let total = 0;
  for (const shape of SHAPES.keys()) {
    const before = total;
    cars.each((transform, car, entity) => {
      const { $0: x, $1: y, $2: z } = transform.position;
      if (car.shape !== shape || total === MOST) return;
      if (Math.hypot(x - eye[0]!, z - eye[2]!) > CAR_SIGHT) return;
      const yaw = 2 * Math.atan2(transform.rotation.$1, transform.rotation.$3);
      const drive = entity.get(Drive);
      const { speed, push, along, heading, isBraking } = drive ?? {
        speed: 0,
        push: 0,
        along: 0,
        heading: 1,
        isBraking: false,
      };
      data.set([x, y, z, yaw], total * CAR_FLOATS);
      data.set([car.slope, push * DIVE, speed * delta, along * heading], total * CAR_FLOATS + 4);
      const [front, rear] = [drive ? 1 : 0, isBraking ? 1.6 : drive ? 0.35 : 0];
      data.set([car.paint, front, rear], total * CAR_FLOATS + 8);
      total++;
    });
    counts[shape] = total - before;
  }
  if (total) queue.writeBuffer(places, 0, data, 0, total * CAR_FLOATS);
}

export function drawCars(
  pass: GPURenderPassEncoder,
  pipeline: GPURenderPipeline,
  { vertices, indices, places, ranges, counts }: Cars
) {
  if (!counts.some(Boolean)) return;
  pass.setPipeline(pipeline);
  pass.setVertexBuffer(0, vertices);
  pass.setVertexBuffer(1, places);
  pass.setIndexBuffer(indices, 'uint32');
  let at = 0;
  for (const [shape, { first, count }] of ranges.entries()) {
    if (counts[shape]) pass.drawIndexed(count, counts[shape], first, 0, at);
    at += counts[shape]!;
  }
}
