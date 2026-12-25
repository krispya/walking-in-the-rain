/** Metres from the middle of the street to the middle of a lane. */
export const LANE = 2.2;
/** How long and wide a car is taken to be, whatever its shape, and from its middle to an axle. */
export const CAR_LENGTH = 4.8;
export const CAR_WIDTH = 1.86;
export const AXLE = 1.4;

/** The bodies there are. */
export const SHAPES = ['sedan', 'wagon', 'pickup'] as const;
export type Shape = (typeof SHAPES)[number];
/** The paints there are, the common ones first. In step with PAINTS in cars.wgsl. */
export const PAINTS = [
  'white',
  'silver',
  'charcoal',
  'black',
  'navy',
  'red',
  'bronze',
  'sand',
] as const;
export type Paint = (typeof PAINTS)[number];

/** Metres per second in the rain, from the slowest driver to the fastest. */
export const CRUISE = [11.5, 14.5] as const;
/** Seconds from one car to the next in each lane. It is a quiet street. */
export const ARRIVALS = [7, 24] as const;
/** Moving cars on the street at any one time. */
export const MOST_CARS = 12;

/** Metres per second each second: pulling away, slowing down in good time, and as hard as it can. */
export const PULL = 1.9;
export const EASY = 2.4;
export const HARD = 7;
/** Metres left to the car in front when both stand still, and to where the child crosses. */
export const GAP = 2.4;
export const STOP_SHORT = 6;
/** The least there is ever left to the child, however late it is seen. */
export const TOUCH = 1;

/** How near the middle of the street the child has to come to be crossing it. The sidewalks are further out. */
export const ROADWAY = 5.4;
/** Seconds ahead that a driver sees the child coming, and then how long they may take to get over. */
export const NOTICE = 3.6;
export const CROSSING = 12;

/**
 * Cars that stand by the walk in the pictures from the air: two on the shoulder past the bridge, one in
 * front of the last garage, one on South L Street, four in driveways and three in the church lot.
 */
export const PARKED: { shape: Shape; paint: Paint; x: number; z: number; yaw: number }[] = [
  { shape: 'sedan', paint: 'navy', x: 70.9, z: 67.3, yaw: 0.27 },
  { shape: 'pickup', paint: 'white', x: 73.2, z: 74.8, yaw: 0.27 },
  { shape: 'wagon', paint: 'silver', x: 17.9, z: 87.8, yaw: 0.25 },
  { shape: 'wagon', paint: 'black', x: 32.5, z: -148.5, yaw: 0 },
  { shape: 'wagon', paint: 'white', x: 56.2, z: -76.6, yaw: Math.PI },
  { shape: 'sedan', paint: 'sand', x: 4.7, z: -79, yaw: Math.PI },
  { shape: 'sedan', paint: 'white', x: 10.2, z: -104.6, yaw: -2.5 },
  { shape: 'wagon', paint: 'silver', x: 2.6, z: -100.6, yaw: -1.9 },
  { shape: 'wagon', paint: 'white', x: 103.7, z: -132.7, yaw: -0.5 },
  { shape: 'wagon', paint: 'white', x: 116, z: -138, yaw: Math.PI - 0.5 },
  { shape: 'pickup', paint: 'charcoal', x: 117, z: -103.4, yaw: -0.5 },
];
