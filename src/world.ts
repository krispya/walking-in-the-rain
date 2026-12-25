import { createWorld as createKootaWorld } from 'koota';
import { Idle } from './actor/traits.ts';
import { Pose } from './body/traits.ts';
import { cameraActions } from './camera/actions.ts';
import { Viewport } from './camera/traits.ts';
import { Trodden } from './footprints/traits.ts';
import { Activity, LookInput, MoveInput } from './input/traits.ts';
import { Painting } from './painting/traits.ts';
import { physicsActions } from './physics/actions.ts';
import type { PhysicsContext } from './physics/context.ts';
import { placeActions } from './place/actions.ts';
import type { PlaceMap } from './place/load.ts';
import { playerActions } from './player/actions.ts';
import { CHILD_SCALE } from './player/config.ts';
import { Time } from './time/traits.ts';
import { trafficActions } from './traffic/actions.ts';
import { START } from './walk/config.ts';
import { Walk } from './walk/traits.ts';

/** The path by the creek, a child standing on it in the rain, and a sheet of white paper. */
export function createWorld(physics: PhysicsContext, place: PlaceMap) {
  const world = createKootaWorld();
  world.add(
    Time,
    MoveInput,
    LookInput,
    Activity,
    Idle,
    Viewport,
    Painting,
    Trodden,
    Walk({ along: START })
  );
  physicsActions(world).connect(physics);
  placeActions(world).settle(place);
  trafficActions(world).open(place);

  const [x, z] = place.pointAt(START);
  const actions = playerActions(world);
  const player = actions.spawn([x, place.floorHeight(x, z), z], place.yawAt(START));
  actions.resize(CHILD_SCALE);
  player.add(Pose);
  const camera = cameraActions(world);
  camera.activate(camera.spawnBehind(player));
  return world;
}
