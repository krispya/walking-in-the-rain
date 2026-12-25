// The app with no frontend: the child strolls along the path, and the picture fills in.

import { readFile } from 'node:fs/promises';
import { Footprint } from './footprints/traits.ts';
import { Painting } from './painting/traits.ts';
import { createPhysics } from './physics/context.ts';
import { loadPlace } from './place/load.ts';
import { Gait, Head, IsPlayer } from './player/traits.ts';
import { runSchedule } from './schedule.ts';
import { createWorld } from './world.ts';

const read = async (name: string) =>
  new Uint8Array(await readFile(new URL(`../public/assets/place/${name}`, import.meta.url))).buffer;
const world = createWorld(await createPhysics(), await loadPlace(read));

let frame = 0;
setInterval(() => {
  runSchedule(world, performance.now());
  if (frame++ % 30 !== 0) return;
  const { walked, lines, color, child } = world.get(Painting)!;
  const footprints = world.query(Footprint).length;
  world.query(Head, Gait, IsPlayer).each((head, gait) => {
    const [x, y, z] = head.position.read();
    console.log(
      `eyes ${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}  steps ${gait.steps}  footprints ${footprints}  ` +
        `walked ${walked.toFixed(1)}  lines ${lines.toFixed(2)}  color ${color.toFixed(2)}  child ${child.toFixed(2)}`
    );
  });
}, 1000 / 60);
