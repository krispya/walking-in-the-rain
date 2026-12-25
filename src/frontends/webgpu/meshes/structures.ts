import type { Vec3 } from 'math';
import { mulberry32 } from 'math/random';
import { HOUSE_BYTES, unpack, type PlaceMap } from '../../../place/load.ts';
import { VERTEX_FLOATS } from '../gpu.ts';
import type { Range } from '../scenery.ts';
import { emptyBox, growBox } from '../sight.ts';
import { createBuilder, type Builder, type Kind, type Mesh } from './builder.ts';

/** What a corner of a house is, in the order build.py numbers them. */
const HOUSE_KINDS: Kind[] = ['roof', 'stucco', 'flatRoof', 'trim'];

const FENCE_HEIGHT = 1.83;
const BOARD = 0.143;

/** Everything people have built along the way. */
export function buildStructures(place: PlaceMap): Mesh {
  const builder = createBuilder();
  const state = mulberry32.create(41);
  const roll = () => mulberry32.sample(state);
  addHouses(builder, place);
  addFences(builder, place, roll);
  addDecks(builder, place, roll);
  addCreek(builder, place);
  addLines(builder, place);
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
  for (const [x, y, z, height] of place.palms) {
    // Swollen at the foot, straight, and thick again under the head where the old leaves were cut
    const head = height - 2.3;
    const girth = 0.36 + 0.09 * roll();
    builder.kind('palm', 0, roll());
    builder.lathe(
      [x, y - 0.2, z],
      [
        [0, girth * 1.75],
        [0.35, girth * 1.45],
        [1, girth * 1.12],
        [2.4, girth],
        [head * 0.6, girth * 0.95],
        [head - 2, girth * 1.06],
        [head - 1.5, girth * 1.5],
        [head - 0.7, girth * 1.95],
        [head, girth * 1.6],
        [head + 0.5, girth * 0.6],
        [head + 0.6, 0],
      ],
      18
    );
  }
  return builder.build();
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

function addHouses(builder: Builder, { houses, area }: PlaceMap) {
  const view = new DataView(houses);
  for (let at = 0; at < view.byteLength; at += HOUSE_BYTES * 3) {
    const corners = [0, 1, 2].map((k) => {
      const from = at + k * HOUSE_BYTES;
      return unpack(
        area,
        view.getUint16(from, true),
        view.getUint16(from + 2, true),
        view.getUint16(from + 4, true)
      );
    });
    builder.kind(HOUSE_KINDS[view.getUint8(at + 6)]!, 0, view.getUint8(at + 7) / 256);
    builder.polygon(corners);
  }
}

/** Boards side by side on posts, a little uneven, as they are after some winters. */
function addFences(builder: Builder, { fences }: PlaceMap, roll: () => number) {
  let board = 0;
  for (const line of fences) {
    for (let i = 0; i < line.length - 1; i++) {
      const [a, b] = [line[i]!, line[i + 1]!];
      const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const along: Vec3 = [(b[0] - a[0]) / length, (b[1] - a[1]) / length, (b[2] - a[2]) / length];
      const at = (s: number, up: number, out: number): Vec3 => [
        a[0] + along[0] * s - along[2] * out,
        a[1] + along[1] * s + up,
        a[2] + along[2] * s + along[0] * out,
      ];
      const count = Math.max(1, Math.round(length / BOARD));
      const wide = length / count;
      for (let k = 0; k < count; k++) {
        const top = FENCE_HEIGHT + (roll() - 0.5) * 0.035;
        const lean = (roll() - 0.5) * 0.02;
        const out = (roll() - 0.5) * 0.012;
        const [s0, s1] = [k * wide + 0.003, (k + 1) * wide - 0.003];
        builder.kind('fence', roll(), board++);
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
  for (const { kind, points, width } of decks) {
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
        const curb = half - 1.75;
        builder.kind('road');
        builder.box([length / 2, -0.35, 0], [length / 2 + 0.15, 0.36, curb], at);
        builder.kind('concrete');
        for (const side of [-1, 1]) {
          builder.box(
            [length / 2, -0.28, side * (half - 0.875)],
            [length / 2 + 0.15, 0.42, 0.875],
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
          [length / planks / 2 - 0.005, 0.03, half],
          at
        );
      }
      builder.kind('steel');
      const posts = Math.max(1, Math.round(length / 1.9));
      for (const side of [-1, 1]) {
        builder.box([length / 2, -0.27, side * (half - 0.25)], [length / 2, 0.2, 0.09], at);
        builder.box([length / 2, 1.16, side * half], [length / 2, 0.03, 0.035], at);
        builder.box([length / 2, 0.12, side * half], [length / 2, 0.02, 0.02], at);
        for (let k = 0; k <= posts; k++) {
          builder.box([(k / posts) * length, 0.5, side * half], [0.035, 0.68, 0.035], at);
        }
        const bars = Math.round(length / 0.125);
        for (let k = 0; k < bars; k++) {
          builder.box([((k + 0.5) / bars) * length, 0.64, side * half], [0.008, 0.5, 0.008], at);
        }
      }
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

/** The creek, as a ribbon that the banks close in on. */
function addCreek(builder: Builder, { creek }: PlaceMap) {
  builder.kind('water');
  let along = 0;
  let last: [number, number] | undefined;
  for (const [i, [x, y, z, half]] of creek.entries()) {
    const before = creek[Math.max(0, i - 1)]!;
    const after = creek[Math.min(creek.length - 1, i + 1)]!;
    const length = Math.hypot(after[0] - before[0], after[2] - before[2]) || 1;
    const across = [-(after[2] - before[2]) / length, (after[0] - before[0]) / length] as const;
    along += Math.hypot(x - before[0], z - before[2]);
    const reach = half * 1.5;
    const pair: [number, number] = [
      builder.vertex([x + across[0] * reach, y, z + across[1] * reach], [0, 1, 0], along),
      builder.vertex([x - across[0] * reach, y, z - across[1] * reach], [0, 1, 0], along),
    ];
    if (last) {
      builder.triangle(last[0], pair[0], last[1]);
      builder.triangle(last[1], pair[0], pair[1]);
    }
    last = pair;
  }
}

/** Two yellow lines down the middle of each street, and a white one beside either bicycle lane. */
function addLines(builder: Builder, { streets, stripes, floorHeight }: PlaceMap) {
  builder.kind('paint');
  for (const [x0, z0, x1, z1] of stripes) {
    const length = Math.hypot(x1 - x0, z1 - z0);
    const [dx, dz] = [((x1 - x0) / length) * 0.055, ((z1 - z0) / length) * 0.055];
    const steps = Math.ceil(length);
    for (let k = 0; k < steps; k++) {
      const at = (step: number, side: number): Vec3 => {
        const x = x0 + ((x1 - x0) * step) / steps - dz * side;
        const z = z0 + ((z1 - z0) * step) / steps + dx * side;
        return [x, floorHeight(x, z) + 0.022, z];
      };
      builder.polygon([at(k, -1), at(k + 1, -1), at(k + 1, 1), at(k, 1)], [0, 1, 0]);
    }
  }
  for (const { points, width } of streets) {
    const lane = width / 2 - 1.7;
    for (const [out, wide, yellow] of [
      [-0.13, 0.055, 1],
      [0.13, 0.055, 1],
      [-lane, 0.06, 0],
      [lane, 0.06, 0],
    ] as const) {
      builder.kind('paint', 0, yellow);
      let last: [number, number] | undefined;
      for (let i = 0; i < points.length - 1; i++) {
        const [ax, az] = points[i]!;
        const [bx, bz] = points[i + 1]!;
        const length = Math.hypot(bx - ax, bz - az);
        const [dx, dz] = [(bx - ax) / length, (bz - az) / length];
        const steps = Math.max(1, Math.ceil(length));
        for (let k = i ? 1 : 0; k <= steps; k++) {
          const s = (k / steps) * length;
          const pair = [out - wide, out + wide].map((side) => {
            const [x, z] = [ax + dx * s - dz * side, az + dz * s + dx * side];
            return builder.vertex([x, floorHeight(x, z) + 0.022, z], [0, 1, 0]);
          }) as [number, number];
          if (last) {
            builder.triangle(last[0], pair[0], last[1]);
            builder.triangle(last[1], pair[0], pair[1]);
          }
          last = pair;
        }
      }
    }
  }
}
