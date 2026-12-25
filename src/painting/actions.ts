import { createActions } from 'koota';
import { STAGES } from './config.ts';
import { Painting } from './traits.ts';

export const paintingActions = createActions((world) => ({
  /** Goes to a stage of the picture, counted from 0. The paint takes a moment to run in or out. */
  showStage: (stage: number) => {
    const walked = STAGES[stage];
    if (walked !== undefined) world.set(Painting, { walked });
  },
  /** Keeps the paper white however far the child walks, until there is something to paint. */
  wait: () => world.set(Painting, { isWaiting: true }),
  begin: () => world.set(Painting, { isWaiting: false }),
}));
