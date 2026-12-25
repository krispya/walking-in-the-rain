import { f32, trait } from 'koota';

/** A wet mark left by one foot: where it is, which way it points, and how long ago in seconds. */
export const Footprint = trait({ position: f32([0, 0, 0]), yaw: 0, isLeft: false, age: 0 });

/** How many steps have already left their mark. A world trait. */
export const Trodden = trait({ steps: 0 });
