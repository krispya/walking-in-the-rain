import { Global, R, system } from 'koota';
import { Shot } from '../camera/traits.ts';
import { Painting } from '../painting/traits.ts';
import { placeCharacter } from '../physics/context.ts';
import { Character, Physics } from '../physics/traits.ts';
import { Place } from '../place/traits.ts';
import { IsPlayer } from '../player/traits.ts';
import { Transform } from '../spatial/traits.ts';
import { walkActions } from './actions.ts';
import { REST, START, STRAY } from './config.ts';
import { Walk } from './traits.ts';

/** The lowest a camera flies over the ground. */
const CLEARANCE = 0.4;

/** Keeps track of how far along the child is, and does not let them wander off the map. */
export const trackWalk = system((world) => {
  world
    .query(Transform, R(Character), Global(Walk), R(Global(Place, Physics)), IsPlayer)
    .each((transform, body, walk, place, physics) => {
      const { $0: x, $1: y, $2: z } = transform.position;
      const { along, across } = place.nearest(x, z, walk.along);
      walk.along = along;
      walk.across = across;
      if (across <= STRAY) return;
      const [px, pz] = place.pointAt(along);
      const back = STRAY / across;
      transform.position.write([px + (x - px) * back, y, pz + (z - pz) * back]);
      placeCharacter(physics, body, [px + (x - px) * back, y, pz + (z - pz) * back]);
    });
});

/** At the end the rain washes the picture away, and the walk begins again on the white paper. */
export const endWalk = system((world) => {
  const { along } = world.get(Walk)!;
  const { child, color, lines, isFading } = world.get(Painting)!;
  if (!isFading) {
    if (child > 0.97 && along > world.get(Place)!.length - REST - 0.6)
      world.set(Painting, { isFading: true });
    return;
  }
  if (Math.max(child, color, lines) > 0.004) return;
  world.set(Painting, { isFading: false, walked: 0, lines: 0, color: 0, child: 0 });
  walkActions(world).goTo(START);
});

/** Keeps every camera out of the banks of the creek. */
export const clearGround = system((world) => {
  world.query(Shot, R(Global(Place))).each((shot, place) => {
    const [x, y, z] = shot.position;
    shot.position[1] = Math.max(y, place.floorHeight(x, z) + CLEARANCE);
  });
});
