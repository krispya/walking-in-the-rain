import { createWorld as createKootaWorld, type World } from 'koota';
import { Idle } from './actor/traits.ts';
import { Pose } from './body/traits.ts';
import { cameraActions } from './camera/actions.ts';
import { Viewport } from './camera/traits.ts';
import { floraActions } from './flora/actions.ts';
import { Trodden } from './footprints/traits.ts';
import { Activity, LookInput, MoveInput } from './input/traits.ts';
import { landActions, settle } from './land/actions.ts';
import type { LandMap, WholeLand } from './land/load.ts';
import { Painting } from './painting/traits.ts';
import { physicsActions } from './physics/actions.ts';
import type { PhysicsContext } from './physics/context.ts';
import { playerActions } from './player/actions.ts';
import { CHILD_SCALE } from './player/config.ts';
import { finish, type Spells } from './stream/breather.ts';
import { Time } from './time/traits.ts';
import { trafficActions } from './traffic/actions.ts';
import { START } from './walk/config.ts';
import { Walk } from './walk/traits.ts';
import { Sunshine } from './weather/traits.ts';

/** Where the path begins, a child standing on it in the rain, and a sheet of white paper. */
export function openWorld(physics: PhysicsContext, land: LandMap) {
  const world = createKootaWorld();
  world.add(
    Time,
    MoveInput,
    LookInput,
    Activity,
    Idle,
    Viewport,
    Painting,
    Sunshine,
    Trodden,
    Walk({ along: START })
  );
  physicsActions(world).connect(physics);
  landActions(world).open(land);
  floraActions(world).plant(land);

  const [x, z] = land.pointAt(START);
  const actions = playerActions(world);
  const player = actions.spawn([x, land.floorHeight(x, z), z], land.yawAt(START));
  actions.resize(CHILD_SCALE);
  player.add(Pose);
  const camera = cameraActions(world);
  camera.activate(camera.spawnBehind(player));
  return world;
}

/** The rest of the path by the creek, and the street and its cars, with a frame to draw at every yield. */
export function* fillWorld(world: World, land: WholeLand): Spells<void> {
  yield* settle(world, land, floraActions(world).listTrunks());
  trafficActions(world).open(land);
}

/** The whole of it at once. */
export function createWorld(physics: PhysicsContext, land: WholeLand) {
  const world = openWorld(physics, land);
  finish(fillWorld(world, land));
  return world;
}
