import { vec3, type Vec3 } from 'math';
import { mulberry32 } from 'math/random';
import type { Planting } from '../../../flora/load.ts';
import type { PlaceMap, WholePlace } from '../../../place/load.ts';
import type { Spells } from '../../../stream/breather.ts';
import { VERTEX_FLOATS } from '../gpu.ts';
import type { Range } from '../scenery.ts';
import { emptyBox, growBox } from '../sight.ts';
import { createBuilder, faceOf, type Builder, type Kind, type Mesh } from './builder.ts';
import { addCreek } from './creek.ts';
import { headDrop } from './plants.ts';
import { createShelter, cutUp } from './shelter.ts';

/** What a corner of a house is, in the order build.py numbers them. */
const HOUSE_KINDS: [kind: Kind, share: number][] = [
  ['roof', 0],
  ['stucco', 0],
  ['flatRoof', 0],
  ['trim', 0],
  ['timber', 0],
  // Glass with the dark behind it, with a lamp on, and with the sky in it, and pale metal
  ['pane', 0],
  ['pane', 0.5],
  ['pane', 0.9],
  ['trim', 0.9],
  ['stain', 0],
  ['concrete', 0],
  // Brick, black iron, the dark inside of a hedge and bare steel
  ['brick', 0],
  ['steel', 0.9],
  ['hedge', 0],
  ['tank', 0],
  // Blocks of concrete
  ['brick', 0.9],
];

/** How long a normal is where there is no sky to see at all. In step with land.wgsl. */
const LEAST_OPEN = 0.25;

const FENCE_HEIGHT = 1.83;
const BOARD = 0.143;
/** Metres of fence that were put up together, about as wide as a yard. */
const LOT = 17;
/** How far the top of the footbridge is over its boards. */
const TRUSS = 1.18;

export type Structures = ReturnType<typeof buildStructures> extends Spells<infer T> ? T : never;

/** The fixed geometry along the walk, including the creek and the currents around its stones. */
export function* buildStructures(place: WholePlace, { palms, agaves }: Planting) {
  const builder = createBuilder();
  const state = mulberry32.create(41);
  const roll = () => mulberry32.sample(state);
  yield* addHouses(builder, place);
  addFences(builder, place, roll);
  yield;
  addDecks(builder, place, roll);
  yield;
  const creek = yield* addCreek(builder, place);
  yield;
  addPaint(builder, place);
  yield;
  addCurbs(builder, place);
  addLamps(builder, place);
  addLanterns(builder, place);
  addHydrants(builder, place);
  for (const [i, [x, y, z, radius, height]] of place.tanks.entries()) {
    builder.kind('tank', 0, i);
    builder.lathe(
      [x, y - 0.6, z],
      [
        [0, radius],
        [height, radius],
        [height + 0.12, radius + 0.12],
      ],
      72
    );
    builder.lathe(
      [x, y - 0.6, z],
      [
        [height + 0.12, radius + 0.12],
        [height + 1.9, 0.6],
        [height + 2, 0],
      ],
      72
    );
  }
  for (const [x, y, z, height, reach] of palms) {
    const girth = 0.36 + 0.09 * roll();
    addPalm(builder, place, [x, y, z], height - headDrop(reach) - 0.2, girth, roll());
  }
  addYards(builder, place, agaves, roll);
  yield;
  return { ...builder.build(), creek };
}

/** Leaf scars round a palm, and how many rows of them there are to a metre. In step with PALM in land.wgsl. */
const SCARS = 11;
const SCAR_ROWS = 24;
/** How far a scar stands out at its lower lip, in metres, and how far below the middle of the scar that is. */
const BOSS = 0.028;
const BOSS_DROP = 0.3;
/** How high up a trunk the scars are built, and how near the walk a palm has to be for any to be. */
const BUILT_SCARS = 3.2;
const BUILT_NEAR = 20;

/** A scar has its middle where the row and the place round the trunk are odd together, and its corners between. */
const isMiddle = (row: number, side: number) => Math.abs(row + side) % 2 === 1;

/** A number from 0 to 1 for a pair of whole ones, the same each time. */
function hashPair(a: number, b: number) {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * The trunk of a date palm: swollen at the foot, straight, and thick again under the head where the
 * old leaves were cut. Near the walk each leaf scar is a low boss with its point toward its lower lip,
 * so the trunk has an outline, and higher up or further off the shader lights it as if they were there.
 */
function addPalm(
  builder: Builder,
  { route }: PlaceMap,
  [x, y, z]: Vec3,
  head: number,
  girth: number,
  number: number
) {
  const foot = y - 0.2;
  const rings: [height: number, radius: number][] = [
    [0, girth * 1.75],
    [0.35, girth * 1.45],
    [1, girth * 1.12],
    [2.4, girth],
    [head * 0.6, girth * 0.95],
    [head - 2, girth * 1.06],
    [head - 1.5, girth * 1.2],
    [head - 0.7, girth * 1.32],
    [head, girth * 1.25],
    [head + 0.5, girth * 0.6],
    [head + 0.6, 0],
  ];
  let away = Infinity;
  for (const [rx, rz] of route) away = Math.min(away, Math.hypot(rx - x, rz - z));
  if (away > BUILT_NEAR) {
    builder.kind('palm', 0, number);
    builder.lathe([x, foot, z], rings, 18);
    return;
  }

  const radiusAt = (h: number) => {
    const i = Math.max(
      1,
      rings.findIndex(([up]) => up >= h)
    );
    const [low, lowRadius] = rings[i - 1]!;
    const [high, highRadius] = rings[i]!;
    return lowRadius + ((highRadius - lowRadius) * (h - low)) / (high - low);
  };
  // The rows are where the shader has them: at heights in the world, not above the foot
  const sides = SCARS * 2;
  const first = Math.ceil(foot * SCAR_ROWS);
  const rows = Math.floor(BUILT_SCARS * SCAR_ROWS);
  const corners: number[] = [];
  const n = vec3.create();
  for (let row = 0; row <= rows; row++) {
    const h = (first + row) / SCAR_ROWS - foot;
    // They come in from under the ground, and die away over the last ten rows
    const built = Math.min(1, (rows - row) / 10, row / 2);
    const below = Math.max(0, h - 0.05);
    const lean = (radiusAt(h + 0.05) - radiusAt(below)) / (h + 0.05 - below);
    builder.kind('palm', built, number);
    for (let side = 0; side < sides; side++) {
      const angle = (side / sides) * Math.PI * 2;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      const size = isMiddle(first + row, side)
        ? built * (0.65 + 0.7 * hashPair(first + row + side * 57, number * 91))
        : 0;
      const radius = radiusAt(h) + BOSS * size;
      vec3.normalize(n, [c, -lean, s]);
      corners.push(
        builder.vertex([x + c * radius, foot + h - (BOSS_DROP * size) / SCAR_ROWS, z + s * radius], n)
      );
    }
  }
  for (let row = 0; row < rows; row++) {
    for (let side = 0; side < sides; side++) {
      const a = corners[row * sides + side]!;
      const next = corners[row * sides + ((side + 1) % sides)]!;
      const b = corners[(row + 1) * sides + side]!;
      const nextAbove = corners[(row + 1) * sides + ((side + 1) % sides)]!;
      // Each square is folded along the groove between its two scars
      if (isMiddle(first + row, side)) {
        builder.triangle(a, b, next);
        builder.triangle(next, b, nextAbove);
      } else {
        builder.triangle(a, b, nextAbove);
        builder.triangle(a, nextAbove, next);
      }
    }
  }
  const top = (first + rows) / SCAR_ROWS - foot;
  builder.kind('palm', 0, number);
  builder.lathe([x, foot, z], [[top, radiusAt(top)], ...rings.filter(([up]) => up > top)], sides);
}

/** Puts the triangles that stand on each block of ground together, so that each can be left out. */
export function sortByBlock({ vertices, indices }: Mesh, area: PlaceMap['area']) {
  const across = Math.ceil(area.columns / area.block);
  const triangles = new Map<number, number[]>();
  for (let i = 0; i < indices.length; i += 3) {
    let x = 0;
    let z = 0;
    for (let k = 0; k < 3; k++) {
      x += vertices[indices[i + k]! * VERTEX_FLOATS]! / 3;
      z += vertices[indices[i + k]! * VERTEX_FLOATS + 2]! / 3;
    }
    const column = Math.floor((x - area.west) / area.block);
    const row = Math.floor((z - area.north) / area.block);
    const block = row * across + column;
    const corners = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
    const others = triangles.get(block);
    if (others) others.push(...corners);
    else triangles.set(block, corners);
  }
  let first = 0;
  const sorted = new Uint32Array(indices.length);
  const blocks = [...triangles.values()].map((corners): Range => {
    const box = emptyBox();
    for (const corner of corners) {
      const at = corner * VERTEX_FLOATS;
      growBox(box, vertices.subarray(at, at + 3));
    }
    sorted.set(corners, first);
    const count = corners.length;
    first += count;
    return { box, first: first - count, count };
  });
  return { vertices, indices: sorted, blocks };
}

/** How far from the walk anybody sees that it is darker in a porch, in metres. */
const PORCH_SIGHT = 36;
/** What the shade of a roof shows on: walls, doors, floors, and the posts and rails between them. */
const SHADED: ReadonlySet<Kind> = new Set(['stucco', 'trim', 'timber', 'stain', 'concrete', 'brick']);

function* addHouses(builder: Builder, place: WholePlace): Spells<void> {
  const shelter = yield* createShelter(place);
  // Told by the square, for there are thousands of corners and the whole walk to look through for each
  const near = new Map<string, boolean>();
  const isInSight = (x: number, z: number) => {
    const [i, j] = [Math.round(x / 4), Math.round(z / 4)];
    const key = `${i} ${j}`;
    const isNear = near.get(key) ?? place.nearest(i * 4, j * 4).across < PORCH_SIGHT;
    near.set(key, isNear);
    return isNear;
  };
  for (const { kind, tint, corners } of place.houses) {
    yield;
    const [what, share] = HOUSE_KINDS[kind]!;
    builder.kind(what, share, tint / 256);
    const [[x, , z]] = corners;
    if (!SHADED.has(what) || !isInSight(x, z) || !shelter.isNear(corners)) {
      builder.polygon(corners);
      continue;
    }
    const n = faceOf(corners);
    const [a, b, c] = corners;
    const middle = vec3.lerp(vec3.create(), vec3.lerp(vec3.create(), a, b, 0.5), c, 1 / 3);
    const level = Math.hypot(n[0], n[2]);
    const out = shelter.outward(middle, [n[0] / level, 0, n[2] / level]);
    const known = new Map<string, number>();
    const openAt = (p: Vec3) => {
      const key = p.map((v) => Math.round(v * 100)).join();
      const open = known.get(key) ?? (level < 0.4 ? shelter.openOver(p) : shelter.openAt(p, out));
      known.set(key, open);
      return open;
    };
    const made = new Map<Vec3, number>();
    // A normal is as long as there is sky to see from there
    const vertexAt = (p: Vec3) => {
      const long = LEAST_OPEN + (1 - LEAST_OPEN) * openAt(p);
      const vertex = made.get(p) ?? builder.vertex(p, vec3.scale(vec3.create(), n, long));
      made.set(p, vertex);
      return vertex;
    };
    cutUp(corners, openAt, (a, b, c) => builder.triangle(vertexAt(a), vertexAt(b), vertexAt(c)));
  }
}

/** A straight piece of steel or wood from one point to another, so thick across and so deep. */
function addBeam(builder: Builder, a: Vec3, b: Vec3, across: number, deep: number) {
  const run = vec3.subtract(vec3.create(), b, a);
  const length = vec3.length(run);
  vec3.scale(run, run, 1 / length);
  const level = Math.hypot(run[0], run[2]);
  // Off to one side, level with the ground, and then square to both
  const side: Vec3 = level > 1e-3 ? [-run[2] / level, 0, run[0] / level] : [1, 0, 0];
  const up = vec3.cross(vec3.create(), side, run);
  builder.box([length / 2, 0, 0], [length / 2, deep, across], ([s, h, out]) => [
    a[0] + run[0] * s + up[0] * h + side[0] * out,
    a[1] + run[1] * s + up[1] * h + side[1] * out,
    a[2] + run[2] * s + up[2] * h + side[2] * out,
  ]);
}

/** Three white rails between posts. */
function addRails(builder: Builder, line: Vec3[]) {
  builder.kind('trim', 0.9);
  const raised = (p: Vec3, up: number): Vec3 => [p[0], p[1] + up, p[2]];
  for (let i = 0; i < line.length - 1; i++) {
    const [a, b] = [line[i]!, line[i + 1]!];
    for (const up of [0.38, 0.72, 1.06]) addBeam(builder, raised(a, up), raised(b, up), 0.02, 0.06);
    const posts = Math.max(1, Math.round(vec3.distance(a, b) / 2.2));
    for (let k = i ? 1 : 0; k <= posts; k++) {
      const foot = vec3.lerp(vec3.create(), a, b, k / posts);
      addBeam(builder, raised(foot, -0.3), raised(foot, 1.2), 0.06, 0.06);
    }
  }
}

/**
 * Boards side by side on posts, a little uneven, as they are after some winters. Each yard has put up
 * its own, so they are not all as old or as high.
 */
function addFences(builder: Builder, { fences }: PlaceMap, roll: () => number) {
  let board = 0;
  let left = 0;
  let age = 0;
  let height = FENCE_HEIGHT;
  for (const { kind, points: line } of fences) {
    if (kind === 'rail') {
      addRails(builder, line);
      continue;
    }
    for (let i = 0; i < line.length - 1; i++) {
      const [a, b] = [line[i]!, line[i + 1]!];
      const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const along: Vec3 = [(b[0] - a[0]) / length, (b[1] - a[1]) / length, (b[2] - a[2]) / length];
      const at = (s: number, up: number, out: number): Vec3 => [
        a[0] + along[0] * s - along[2] * out,
        a[1] + along[1] * s + up,
        a[2] + along[2] * s + along[0] * out,
      ];
      left -= length;
      if (left < 0) {
        left = LOT * (0.75 + 0.5 * roll());
        age = roll();
        height = FENCE_HEIGHT + (roll() - 0.4) * 0.3;
      }
      const count = Math.max(1, Math.round(length / BOARD));
      const wide = length / count;
      for (let k = 0; k < count; k++) {
        const top = height + (roll() - 0.5) * 0.035;
        const lean = (roll() - 0.5) * 0.02;
        const out = (roll() - 0.5) * 0.012;
        const [s0, s1] = [k * wide + 0.003, (k + 1) * wide - 0.003];
        builder.kind('fence', 0.9 * age + 0.09 * roll(), board++);
        for (const side of [-1, 1]) {
          builder.polygon(
            [
              at(s0, -0.1, out + side * 0.01),
              at(s1, -0.1, out + side * 0.01),
              at(s1 + lean, top, out + side * 0.01),
              at(s0 + lean, top, out + side * 0.01),
            ],
            [-along[2] * side, 0, along[0] * side],
            [0, 0, 0.98, 0.98]
          );
        }
      }
      builder.kind('timber', 0.5, roll());
      const local = (p: Vec3) => at(p[0], p[1], p[2]);
      builder.box([0, 0.95, 0.07], [0.05, 0.95, 0.05], local);
      for (const up of [0.35, 1.5])
        builder.box([length / 2, up, 0.045], [length / 2, 0.045, 0.02], local);
    }
  }
}

function addDecks(builder: Builder, { decks }: PlaceMap, roll: () => number) {
  for (const { kind, points, width, walks } of decks) {
    for (let i = 0; i < points.length - 1; i++) {
      const [a, b] = [points[i]!, points[i + 1]!];
      const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const along = [(b[0] - a[0]) / length, (b[1] - a[1]) / length, (b[2] - a[2]) / length] as const;
      // s along the bridge, up, and out to its right
      const at = ([s, up, out]: Vec3): Vec3 => [
        a[0] + along[0] * s - along[2] * out,
        a[1] + along[1] * s + up,
        a[2] + along[2] * s + along[0] * out,
      ];
      const half = width / 2;
      if (kind === 'road') {
        const [west, east] = walks ?? [1.75, 1.75];
        // Pale concrete, with a walk for people on the one side and hardly a curb on the other
        builder.kind('road', 0.6);
        builder.box(
          [length / 2, -0.35, (east - west) / 2],
          [length / 2 + 0.15, 0.36, half - (west + east) / 2],
          at
        );
        builder.kind('concrete');
        for (const [side, walk] of [
          [1, west],
          [-1, east],
        ] as const) {
          builder.box(
            [length / 2, -0.28, side * (half - walk / 2)],
            [length / 2 + 0.15, 0.42, walk / 2],
            at
          );
          builder.box([length / 2, 0.45, side * (half + 0.1)], [length / 2 + 0.15, 0.62, 0.13], at);
          builder.box([length / 2, 1.1, side * (half + 0.1)], [length / 2 + 0.15, 0.05, 0.19], at);
        }
        continue;
      }
      const planks = Math.round(length / 0.15);
      for (let k = 0; k < planks; k++) {
        builder.kind('timber', roll(), roll());
        builder.box(
          [((k + 0.5) / planks) * length, -0.025, 0],
          [length / planks / 2 - 0.005, 0.03, half - 0.06],
          at
        );
      }
      // A truss to either side, of steel that is left to rust: a chord above and below, a post at each
      // joint, and a brace across every bay that leans in to the middle of the bridge
      builder.kind('steel');
      const bays = 2;
      const isBefore = i < (points.length - 1) / 2;
      for (const side of [-half, half]) {
        const joint = (k: number, up: number) => at([(k / bays) * length, up, side]);
        addBeam(builder, joint(0, -0.2), joint(bays, -0.2), 0.05, 0.1);
        addBeam(builder, joint(0, TRUSS), joint(bays, TRUSS), 0.05, 0.05);
        for (const up of [0.14, 0.34, 0.54, 0.74, 0.94])
          addBeam(builder, joint(0, up), joint(bays, up), 0.012, 0.012);
        for (let k = 0; k < bays; k++) {
          addBeam(builder, joint(k, -0.2), joint(k, TRUSS), 0.035, 0.035);
          const [low, high] = isBefore ? [k + 1, k] : [k, k + 1];
          addBeam(builder, joint(low, -0.14), joint(high, TRUSS), 0.025, 0.025);
        }
        if (i === points.length - 2)
          addBeam(builder, joint(bays, -0.2), joint(bays, TRUSS), 0.05, 0.05);
      }
      for (let k = 0; k < bays; k++)
        addBeam(
          builder,
          at([(k / bays) * length, -0.17, -half]),
          at([(k / bays) * length, -0.17, half]),
          0.05,
          0.08
        );
    }
    if (kind === 'road') continue;
    // The land comes up to either end of the footbridge on a block of concrete
    builder.kind('concrete');
    for (const [end, next] of [
      [points[0]!, points[1]!],
      [points.at(-1)!, points.at(-2)!],
    ]) {
      const length = Math.hypot(next![0] - end![0], next![2] - end![2]);
      const [dx, dz] = [(next![0] - end![0]) / length, (next![2] - end![2]) / length];
      builder.box([0, -0.62, 0], [0.45, 0.58, width / 2 + 0.25], ([s, up, out]) => [
        end![0] + dx * s - dz * out,
        end![1] + up,
        end![2] + dz * s + dx * out,
      ]);
    }
  }
}

/** How far apart the points of a line are taken, for it to follow the ground. */
const STEP = 1;
/** What number the paint of each color goes by, in step with PAINT in land.wgsl. */
const PAINT = { white: 0, yellow: 1, blue: 2, concrete: 3 } as const;
/** How far paint is over the asphalt. */
const THICK = 0.022;

type Flat = readonly [x: number, z: number];

/** Points along a line no more than a step apart, each with which way the line goes there. */
function pace(points: readonly Flat[], from = 0, to = Infinity) {
  const places: { x: number; z: number; dx: number; dz: number }[] = [];
  let start = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [[ax, az], [bx, bz]] = [points[i]!, points[i + 1]!];
    const length = Math.hypot(bx - ax, bz - az);
    const [first, last] = [Math.max(0, from - start), Math.min(length, to - start)];
    start += length;
    if (last <= first) continue;
    const [dx, dz] = [(bx - ax) / length, (bz - az) / length];
    const steps = Math.max(1, Math.ceil((last - first) / STEP));
    for (let k = places.length ? 1 : 0; k <= steps; k++) {
      const s = first + ((last - first) * k) / steps;
      places.push({ x: ax + dx * s, z: az + dz * s, dx, dz });
    }
  }
  return places;
}

const measure = (points: readonly Flat[]) =>
  points.reduce((sum, [x, z], i) => {
    const [px, pz] = points[Math.max(0, i - 1)]!;
    return sum + Math.hypot(x - px, z - pz);
  }, 0);

/** Lines and arrows, where they are on the real streets and in the church lot. */
function addPaint(builder: Builder, { paint, arrows, floorHeight }: PlaceMap) {
  const corner = (x: number, z: number) =>
    builder.vertex([x, floorHeight(x, z) + THICK, z], [0, 1, 0]);
  for (const { color, width, dash, points } of paint) {
    builder.kind('paint', 0, PAINT[color]);
    const length = measure(points);
    const [long, every] = dash ?? [length, length];
    for (let from = 0; from < length; from += every) {
      let last: [number, number] | undefined;
      for (const { x, z, dx, dz } of pace(points, from, from + long)) {
        const [across, down] = [(-dz * width) / 2, (dx * width) / 2];
        const pair: [number, number] = [corner(x - across, z - down), corner(x + across, z + down)];
        if (last) {
          builder.triangle(last[0], pair[0], last[1]);
          builder.triangle(last[1], pair[0], pair[1]);
        }
        last = pair;
      }
    }
  }
  builder.kind('paint', 0, PAINT.white);
  for (const [x, z, turn] of arrows) {
    const [dx, dz] = [Math.cos(turn), -Math.sin(turn)];
    const at = (along: number, out: number) =>
      corner(x + dx * along - dz * out, z + dz * along + dx * out);
    const [a, b, c, d] = [at(-1.1, -0.1), at(0.1, -0.1), at(0.1, 0.1), at(-1.1, 0.1)];
    builder.triangle(a, c, b);
    builder.triangle(a, d, c);
    builder.triangle(at(0.1, -0.38), at(0.1, 0.38), at(1.1, 0));
  }
}

/** How wide a curb is, how high at least, and how far it stands over what is behind it. */
const CURB = { width: 0.18, height: 0.1, rise: 0.012 } as const;

/** A step up from the asphalt to whatever is beside it. */
function addCurbs(builder: Builder, { curbs, groundHeight }: PlaceMap) {
  for (const { isRed, points } of curbs) {
    builder.kind('concrete', isRed ? 0.9 : 0);
    let last: { x: number; z: number; out: Flat; top: number; foot: number } | undefined;
    const isRound = points[0]!.join() === points.at(-1)!.join();
    const places = pace(points);
    for (const [i, { x, z, dx, dz }] of places.entries()) {
      const out: Flat = [(-dz * CURB.width) / 2, (dx * CURB.width) / 2];
      const [one, other] = [-1, 1].map((side) => {
        const away = side * CURB.width * 1.5;
        return groundHeight(x - dz * away, z + dx * away);
      });
      const foot = Math.min(one!, other!);
      // It comes down to the ground at either end, unless it goes all the way round
      const isEnd = !isRound && (i === 0 || i === places.length - 1);
      const top = isEnd
        ? groundHeight(x, z)
        : Math.max(Math.max(one!, other!) + CURB.rise, foot + CURB.height);
      const next = { x, z, out, top, foot: foot - 0.1 };
      if (last) {
        const [a, b] = [last, next];
        const at = (p: typeof next, side: number, y: number): Vec3 => [
          p.x + p.out[0] * side,
          y,
          p.z + p.out[1] * side,
        ];
        builder.polygon(
          [at(a, -1, a.top), at(a, 1, a.top), at(b, 1, b.top), at(b, -1, b.top)],
          [0, 1, 0]
        );
        for (const side of [-1, 1])
          builder.polygon(
            [at(a, side, a.foot), at(b, side, b.foot), at(b, side, b.top), at(a, side, a.top)],
            [-dz * side, 0, dx * side]
          );
      }
      last = next;
    }
  }
}

/** Slim poles, each with a flat head on top, or at the end of an arm over the street. */
function addLamps(builder: Builder, { lamps, groundHeight }: PlaceMap) {
  for (const [x, z, height, arm] of lamps) {
    const y = groundHeight(x, z);
    builder.kind('steel', 0.9);
    builder.lathe(
      [x, y - 0.2, z],
      [
        [0, 0.16],
        [0.5, 0.15],
        [0.55, 0.085],
        [height + 0.2, 0.06],
      ],
      10
    );
    const reach = arm === null ? 0 : 2.4;
    const [dx, dz] = [Math.cos(arm ?? 0), -Math.sin(arm ?? 0)];
    const top: Vec3 = [x, y + height, z];
    const head: Vec3 = [x + dx * reach, y + height + reach * 0.12, z + dz * reach];
    if (reach) addBeam(builder, top, head, 0.035, 0.035);
    builder.box([0, 0, 0], [0.36, 0.05, 0.2], ([s, up, out]) => [
      head[0] + dx * s - dz * out,
      head[1] + up,
      head[2] + dz * s + dx * out,
    ]);
  }
}

/** Black iron posts that swell toward the foot, each with a globe of milk glass under a cap. */
function addLanterns(builder: Builder, { lanterns, groundHeight }: PlaceMap) {
  for (const [x, z, height] of lanterns) {
    const at: Vec3 = [x, groundHeight(x, z) - 0.1, z];
    const post = height - 0.62;
    builder.kind('steel', 0.9);
    builder.lathe(
      at,
      [
        [0, 0.19],
        [0.32, 0.18],
        [0.36, 0.13],
        [0.95, 0.1],
        [1.02, 0.12],
        [1.08, 0.07],
        [post - 0.12, 0.05],
        [post - 0.06, 0.09],
        [post, 0.13],
      ],
      10
    );
    builder.kind('trim', 0.9);
    builder.lathe(
      at,
      [
        [post, 0.12],
        [post + 0.16, 0.19],
        [post + 0.34, 0.2],
        [post + 0.46, 0.15],
      ],
      10
    );
    builder.kind('steel', 0.9);
    builder.lathe(
      at,
      [
        [post + 0.44, 0.19],
        [post + 0.54, 0.12],
        [post + 0.6, 0.03],
        [post + 0.72, 0],
      ],
      10
    );
  }
}

/** The hydrant that was modeled, wherever there is one. In step with CASTIRON in land.wgsl. */
function addHydrants(builder: Builder, { hydrants, hydrant, groundHeight }: WholePlace) {
  const { positions, normals, open, stuff, indices } = hydrant;
  for (const [x, z] of hydrants) {
    const y = groundHeight(x, z);
    const corners = positions.map((p, i) => {
      builder.kind('castIron', (stuff[i]! + 0.5) / 4, open[i]);
      return builder.vertex([x + p[0], y + p[1], z + p[2]], normals[i]!);
    });
    for (let i = 0; i < indices.length; i += 3)
      builder.triangle(corners[indices[i]!]!, corners[indices[i + 1]!]!, corners[indices[i + 2]!]!);
  }
}

/** The turn from each leaf to the next that keeps any two from lying over each other. */
const GOLDEN = 2.4;

/** Agaves and yuccas, whose stiff leaves stand all round like a star. */
function addYards(
  builder: Builder,
  { groundHeight }: PlaceMap,
  agaves: Planting['agaves'],
  roll: () => number
) {
  builder.kind('blade');
  for (const [x, z, across] of agaves) {
    const y = groundHeight(x, z);
    for (let k = 0; k < 30; k++) {
      // From those that lie nearly flat to the ones that stand up in the middle
      const share = (k + 0.5) / 30;
      const [turn, lift] = [k * GOLDEN, 0.14 + 1.29 * share];
      const long = across * 0.56 * (1 - 0.12 * share) * (0.9 + 0.18 * roll());
      const [dx, dz] = [Math.cos(turn), Math.sin(turn)];
      // Widest near the middle, and folded along its rib
      const at = (t: number, side: number): Vec3 => {
        const out = 0.03 + long * Math.cos(lift) * t;
        const half = side * across * 0.085 * [0.35, 0.44, 0][t * 2]!;
        const up = long * Math.sin(lift) * t + Math.abs(half) * 0.5;
        return [x + dx * out - dz * half, y + up, z + dz * out + dx * half];
      };
      for (const side of [-1, 1]) {
        builder.polygon([at(0, side), at(0, 0), at(0.5, 0), at(0.5, side)]);
        builder.polygon([at(0.5, side), at(0.5, 0), at(1, 0)]);
      }
    }
  }
}
