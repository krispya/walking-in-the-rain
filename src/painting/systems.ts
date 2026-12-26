import { Global, R, system } from 'koota';
import { IsPlayer, Velocity } from '../player/traits.ts';
import { Time } from '../time/traits.ts';
import { CHILD, COLOR, LINES, SOAK, WASH } from './config.ts';
import { Painting } from './traits.ts';

const progress = (walked: number, [begin, end]: readonly [number, number]) =>
  Math.min(1, Math.max(0, (walked - begin) / (end - begin)));

/** Paints a little more of the picture with every metre walked. */
export const updatePainting = system((world) => {
  world
    .query(Global(Painting), R(Velocity, Global(Time)), IsPlayer)
    .each((painting, velocity, { delta }) => {
      const { isFading, until } = painting;
      // However long it is held, it goes on from there and does not rush to catch up
      if (painting.walked < Math.max(until, LINES[0]))
        painting.walked += Math.hypot(velocity.value.$0, velocity.value.$2) * delta;
      const walked = isFading ? 0 : Math.min(until, painting.walked);
      const soak = 1 - Math.exp(-delta / (isFading ? WASH : SOAK));
      painting.lines += (progress(walked, LINES) - painting.lines) * soak;
      painting.color += (progress(walked, COLOR) - painting.color) * soak;
      painting.child += (progress(walked, CHILD) - painting.child) * soak;
    });
});
