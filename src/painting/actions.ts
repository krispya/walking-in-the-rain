import { createActions } from 'koota';
import { STAGES } from './config.ts';
import { Painting } from './traits.ts';

export const paintingActions = createActions((world) => ({
  /** Goes to a stage of the picture, counted from 0. The paint takes a moment to run in or out. */
  showStage: (stage: number) => {
    const walked = STAGES[stage];
    if (walked !== undefined) world.set(Painting, { walked });
  },
  /** Goes to where the picture is after so many metres. */
  goTo: (walked: number) => world.set(Painting, { walked }),
  /** Holds the picture to what it is after so many metres, however far the child walks. */
  hold: (until: number) => world.set(Painting, { until }),
}));
