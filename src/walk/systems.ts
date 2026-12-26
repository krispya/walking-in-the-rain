import { Global, R, system } from 'koota';
import { BoomState, Following, Shot } from '../camera/traits.ts';
import { Painting } from '../painting/traits.ts';
import { placeCharacter } from '../physics/context.ts';
import { Character, Physics } from '../physics/traits.ts';
import { findGrounds, limitAt } from '../place/roam.ts';
import { Place } from '../place/traits.ts';
import { Head, IsPlayer } from '../player/traits.ts';
import { Transform } from '../spatial/traits.ts';
import { walkActions } from './actions.ts';
import { OFF_PATH, ON_PATH, REST, START } from './config.ts';
import { Walk } from './traits.ts';

/** The lowest a camera flies over the ground. */
const CLEARANCE = 0.9;
/** A bridge this far over the child's feet is one that they are beside, and not on. */
const BESIDE = 0.4;
/** And one this far over them is no floor for a camera to be kept above. */
const OVERHEAD = 1;

/** Keeps track of how far along the child is, and does not let them wander off the map. */
export const trackWalk = system((world) => {
  world
    .query(Transform, R(Character), Global(Walk), R(Global(Place, Physics)), IsPlayer)
    .each((transform, body, walk, place, physics) => {
      const { $0: x, $1: y, $2: z } = transform.position;
      const grounds = findGrounds(x, z);
      // Whoever cuts across the grass comes out much further along
      const guess = grounds.isOn ? undefined : walk.along;
      const { along, across, isLeft } = place.nearest(x, z, guess);
      walk.along = along;
      walk.across = across;
      const [px, pz] = place.pointAt(along);
      // Beside a bridge the walk is near, but overhead
      const isBeside = place.floorHeight(px, pz) > y + BESIDE;
      walk.isOff = isBeside || across > (walk.isOff ? ON_PATH : OFF_PATH);
      const most = limitAt(along, isLeft);
      if (across <= most || grounds.isOn) return;
      // Back to whichever edge is nearer, that of the grounds or as far from the walk as it goes
      const back = most / across;
      const [toX, toZ] =
        grounds.away < across - most ? grounds.edge : [px + (x - px) * back, pz + (z - pz) * back];
      transform.position.write([toX, y, toZ]);
      placeCharacter(physics, body, [toX, y, toZ]);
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

/** Keeps every camera out of the banks of the creek, and over the grass on them. */
export const clearGround = system((world) => {
  const feet = world.queryFirst(IsPlayer)!.get(Transform)!.position[1];
  const heads = world.query(R(Head));
  world
    .query(Shot, BoomState, Following(Head), R(Global(Place)))
    .each((shot, state, target, place) => {
      const [x, y, z] = shot.position;
      const lifted = Math.max(y, place.floorHeight(x, z, feet + OVERHEAD) + CLEARANCE);
      const head = heads.get(target).position;
      const away = Math.hypot(head.$0 - x, head.$2 - z);
      state.tip = Math.atan2(head.$1 - y, away) - Math.atan2(head.$1 - lifted, away);
      shot.position[1] = lifted;
    });
});
