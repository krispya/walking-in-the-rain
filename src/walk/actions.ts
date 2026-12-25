import { createActions } from 'koota';
import { cameraActions } from '../camera/actions.ts';
import { Footprint } from '../footprints/traits.ts';
import { Place } from '../place/traits.ts';
import { playerActions } from '../player/actions.ts';
import { IsPlayer, Look } from '../player/traits.ts';
import { Transform } from '../spatial/traits.ts';
import { Walk } from './traits.ts';

export const walkActions = createActions((world) => ({
  /** Stands the child so many metres along the walk, facing the way it goes, on ground with no prints. */
  goTo: (along: number) => {
    const place = world.get(Place)!;
    const player = world.queryFirst(IsPlayer)!;
    const before = player.get(Transform)!.position;
    const [x, z] = place.pointAt(along);
    const y = place.floorHeight(x, z);
    const yaw = place.yawAt(along);
    // A cut along the path changes the bearing, but keeps the tilt of the shot.
    const { pitch } = player.get(Look)!;
    playerActions(world).teleport([x, y, z], yaw, pitch);
    cameraActions(world).carry(player, x - before[0], z - before[2], y - before[1]);
    cameraActions(world).face(player, yaw, pitch);
    world.query(Footprint).destroyAll();
    world.set(Walk, { along, across: 0, isOff: false });
  },
}));
