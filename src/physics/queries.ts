import {
  castRay,
  castShape,
  createClosestCastRayCollector,
  createAnyCastShapeCollector,
  createDefaultCastRaySettings,
  createDefaultCastShapeSettings,
  filter,
  type Vec3,
} from 'tumble.js';
import type { CharacterBody, PhysicsContext } from './context.ts';

/** Reuse the two collectors while surveying paths and sight lines in the loaded world. */
export function createProbes({ world }: PhysicsContext, body: CharacterBody) {
  const sweep = createAnyCastShapeCollector();
  const shapeSettings = createDefaultCastShapeSettings();
  const ray = createClosestCastRayCollector();
  const raySettings = createDefaultCastRaySettings();
  return {
    clear(from: Vec3, to: Vec3, scale: number) {
      sweep.reset();
      castShape(
        world,
        sweep,
        shapeSettings,
        body.shape,
        from,
        [0, 0, 0, 1],
        [scale, scale, scale],
        [to[0] - from[0], to[1] - from[1], to[2] - from[2]]
      );
      return !sweep.hit.status;
    },
    visible(from: Vec3, to: Vec3, onTarget?: (id: number) => boolean) {
      const x = to[0] - from[0],
        y = to[1] - from[1],
        z = to[2] - from[2];
      const length = Math.hypot(x, y, z);
      if (length === 0) return true;
      ray.reset();
      castRay(world, ray, raySettings, from, [x / length, y / length, z / length], length);
      return !ray.hit.status || !!onTarget?.(ray.hit.bodyIdB);
    },
  };
}
export type Probes = ReturnType<typeof createProbes>;

/** Measures how much of the way from one place to another is clear of some bodies, from 0 to 1. */
export function createSightline({ world }: PhysicsContext) {
  const ray = createClosestCastRayCollector();
  const settings = createDefaultCastRaySettings();
  const bodies = filter.create(world);
  return (from: Vec3, to: Vec3, blocks: ReadonlySet<number>) => {
    const [x, y, z] = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const length = Math.hypot(x, y, z);
    if (!length || !blocks.size) return 1;
    bodies.bodyFilter = (id) => blocks.has(id);
    ray.reset();
    castRay(world, ray, settings, from, [x / length, y / length, z / length], length, bodies);
    return ray.hit.status ? ray.hit.fraction : 1;
  };
}
