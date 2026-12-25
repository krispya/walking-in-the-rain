import { vec3, type Vec3 } from 'math';
import type { Shape } from '../../../traffic/config.ts';
import { createBuilder, type Mesh } from './builder.ts';

type Builder = ReturnType<typeof createBuilder>;

/** One slice across the body: how far back it is, its lower and its upper edge, and half its width. */
type Slice = [z: number, low: number, high: number, half: number];
/** The glass and the roof over it: how far back and how high each corner is, seen from the side. */
type Cabin = {
  windshield: [low: [number, number], high: [number, number]];
  rear: [low: [number, number], high: [number, number]];
  /** Half the width at the foot of the glass and at the roof. */
  half: [low: number, high: number];
  /** The posts between the side windows, as shares of the way back. */
  posts: number[];
};
type Plan = {
  body: Slice[];
  cabin: Cabin;
  wheels: { front: number; rear: number; radius: number; out: number };
  /** The height of the lamps in front and behind, and how tall those behind are. */
  lamps: [front: number, rear: number, tall: number];
};

/** A car faces negative z, and stands on zero. All in metres. */
const PLANS: Record<Shape, Plan> = {
  sedan: {
    body: [
      [-2.36, 0.34, 0.6, 0.7],
      [-2.28, 0.24, 0.71, 0.8],
      [-1.95, 0.22, 0.79, 0.88],
      [-1.0, 0.22, 0.91, 0.92],
      [0.2, 0.22, 0.93, 0.93],
      [1.5, 0.22, 0.97, 0.92],
      [2.05, 0.24, 0.98, 0.87],
      [2.28, 0.28, 0.93, 0.8],
      [2.36, 0.36, 0.72, 0.74],
    ],
    cabin: {
      windshield: [
        [-1.02, 0.9],
        [-0.22, 1.42],
      ],
      rear: [
        [1.72, 0.96],
        [0.98, 1.4],
      ],
      half: [0.8, 0.58],
      posts: [0.46],
    },
    wheels: { front: -1.42, rear: 1.4, radius: 0.33, out: 0.93 },
    lamps: [0.63, 0.82, 0.07],
  },
  wagon: {
    body: [
      [-2.3, 0.4, 0.74, 0.72],
      [-2.22, 0.3, 0.88, 0.82],
      [-1.9, 0.28, 0.98, 0.9],
      [-1.05, 0.28, 1.06, 0.93],
      [0.4, 0.28, 1.08, 0.94],
      [1.9, 0.28, 1.1, 0.92],
      [2.24, 0.32, 1.1, 0.87],
      [2.34, 0.42, 0.98, 0.82],
    ],
    cabin: {
      windshield: [
        [-1.1, 1.05],
        [-0.42, 1.66],
      ],
      rear: [
        [2.24, 1.08],
        [1.9, 1.64],
      ],
      half: [0.83, 0.66],
      posts: [0.34, 0.66],
    },
    wheels: { front: -1.38, rear: 1.38, radius: 0.36, out: 0.94 },
    lamps: [0.79, 0.95, 0.15],
  },
  pickup: {
    body: [
      [-2.66, 0.46, 0.86, 0.78],
      [-2.58, 0.36, 1.04, 0.88],
      [-2.2, 0.34, 1.1, 0.95],
      [-1.3, 0.34, 1.15, 0.97],
      [0.62, 0.34, 1.17, 0.97],
      [2.5, 0.36, 1.15, 0.97],
      [2.66, 0.44, 1.12, 0.95],
    ],
    cabin: {
      windshield: [
        [-1.34, 1.13],
        [-0.72, 1.76],
      ],
      rear: [
        [0.66, 1.16],
        [0.5, 1.76],
      ],
      half: [0.85, 0.68],
      posts: [0.52],
    },
    wheels: { front: -1.74, rear: 1.68, radius: 0.39, out: 0.97 },
    lamps: [0.92, 0.94, 0.17],
  },
};

const SIDES = [-1, 1] as const;

/** A smooth skin over rows of points, each row as long as the next, that faces away from the middle. */
function addSkin(builder: Builder, rows: Vec3[][]) {
  const at = (i: number, j: number) =>
    rows[Math.min(rows.length - 1, Math.max(0, i))]![Math.min(rows[0]!.length - 1, Math.max(0, j))]!;
  const [down, over, n] = [vec3.create(), vec3.create(), vec3.create()];
  const names = rows.map((row, i) =>
    row.map((p, j) => {
      vec3.subtract(down, at(i + 1, j), at(i - 1, j));
      vec3.subtract(over, at(i, j + 1), at(i, j - 1));
      vec3.normalize(n, vec3.cross(n, over, down));
      if (n[0] * p[0] + n[1] * (p[1] - 0.6) < 0) vec3.negate(n, n);
      return builder.vertex(p, n);
    })
  );
  for (let i = 1; i < rows.length; i++) {
    for (let j = 1; j < rows[0]!.length; j++) {
      const [a, b, c, d] = [
        names[i - 1]![j - 1]!,
        names[i - 1]![j]!,
        names[i]![j - 1]!,
        names[i]![j]!,
      ];
      builder.triangle(a, c, b);
      builder.triangle(b, c, d);
    }
  }
}

/** Half a slice of the body, from under the sill, out over the side and in to the middle of the top. */
const halfSlice = ([z, low, high, half]: Slice, side: number): Vec3[] => {
  const tall = high - low;
  return [
    [side * half * 0.86, low, z],
    [side * half * 0.97, low + tall * 0.12, z],
    [side * half, low + tall * 0.5, z],
    [side * half * 0.975, high - tall * 0.14, z],
    [side * half * 0.9, high - tall * 0.03, z],
    [side * half * 0.78, high + 0.005, z],
    [0, high + 0.03, z],
  ];
};

function addBody(builder: Builder, slices: Slice[]) {
  builder.kind('bodywork');
  for (const side of SIDES)
    addSkin(
      builder,
      slices.map((slice) => halfSlice(slice, side))
    );
  for (const [slice, away] of [
    [slices[0]!, -1],
    [slices.at(-1)!, 1],
  ] as const) {
    const outline = [...halfSlice(slice, -1), ...halfSlice(slice, 1).reverse().slice(1)];
    builder.polygon(outline, [0, 0, away]);
  }
}

function addCabin(builder: Builder, { windshield, rear, half, posts }: Cabin) {
  const [[z0, y0], [z1, y1]] = windshield;
  const [[z3, y3], [z2, y2]] = rear;
  const [wide, narrow] = half;
  const pane = (corners: Vec3[]) => {
    builder.kind('pane');
    builder.polygon(corners);
  };
  pane([
    [-wide, y0, z0],
    [wide, y0, z0],
    [narrow, y1, z1],
    [-narrow, y1, z1],
  ]);
  pane([
    [wide, y3, z3],
    [-wide, y3, z3],
    [-narrow, y2, z2],
    [narrow, y2, z2],
  ]);
  // The roof rounds over at the sides, and hangs a little over the glass
  const brow = (z: number, y: number): Vec3[] =>
    [-1.06, -0.98, -0.8, -0.4, 0, 0.4, 0.8, 0.98, 1.06].map((share) => [
      narrow * share,
      y - 0.05 * Math.abs(share) ** 6 + 0.035 * (1 - share * share),
      z,
    ]);
  builder.kind('bodywork');
  const middle = (z1 + z2) / 2;
  addSkin(builder, [
    brow(z1 - 0.05, y1 - 0.02),
    brow(z1 + 0.12, y1 + 0.03),
    brow(middle, Math.max(y1, y2) + 0.045),
    brow(z2 - 0.12, y2 + 0.03),
    brow(z2 + 0.05, y2 - 0.02),
  ]);
  for (const side of SIDES) {
    // Along the foot of the side windows and along the top, each from the front to the back
    const foot = (s: number): Vec3 => [side * wide, y0 + (y3 - y0) * s, z0 + (z3 - z0) * s];
    const head = (s: number): Vec3 => [side * narrow, y1 + (y2 - y1) * s, z1 + (z2 - z1) * s];
    pane([foot(0), foot(1), head(1), head(0)]);
    builder.kind('bodywork');
    // The posts stand just proud of the glass
    const out = (p: Vec3): Vec3 => [p[0] + side * 0.012, p[1] + 0.004, p[2]];
    const n = vec3.normalize(vec3.create(), [side, (wide - narrow) / (y1 - y0), 0]);
    const post = (at: number, thick: number) =>
      builder.polygon(
        [foot(at - thick), foot(at + thick), head(at + thick), head(at - thick)].map(out),
        n
      );
    post(0.03, 0.03);
    for (const at of posts) post(at, 0.018);
    post(0.93, 0.07);
    // A mirror by the front of each door
    builder.box([side * (wide + 0.17), y0 + 0.1, z0 + 0.42], [0.1, 0.065, 0.05]);
  }
}

/** A round slab facing out to one side, as the wheels are and the arches over them. */
function addDisc(builder: Builder, x: number, y: number, z: number, radius: number, inner = 0) {
  const steps = 18;
  const side = Math.sign(x);
  const ring = (r: number) =>
    Array.from({ length: steps + 1 }, (_, i): Vec3 => {
      const angle = (i / steps) * Math.PI * 2;
      return [x, y + Math.sin(angle) * r, z + Math.cos(angle) * r];
    });
  const n: Vec3 = [side, 0, 0];
  const [outside, inside] = [ring(radius), ring(inner)].map((points) =>
    points.map((p) => builder.vertex(p, n))
  ) as [number[], number[]];
  for (let i = 1; i <= steps; i++) {
    builder.triangle(outside[i - 1]!, outside[i]!, inside[i - 1]!);
    builder.triangle(inside[i - 1]!, outside[i]!, inside[i]!);
  }
}

function addWheels(builder: Builder, { front, rear, radius, out }: Plan['wheels']) {
  for (const side of SIDES) {
    for (const z of [front, rear]) {
      // The arch, dark under the bodywork
      builder.kind('rubber');
      addDisc(builder, side * (out + 0.004), radius + 0.03, z, radius + 0.075);
      // The shader turns whatever is marked with an axle about it
      builder.kind('rubber', radius, z);
      const steps = 18;
      const tread = Array.from({ length: steps + 1 }, (_, i) => {
        const angle = (i / steps) * Math.PI * 2;
        const n: Vec3 = [0, Math.sin(angle), Math.cos(angle)];
        const at = (x: number): Vec3 => [side * x, radius + n[1] * radius, z + n[2] * radius];
        return [builder.vertex(at(out - 0.2), n), builder.vertex(at(out + 0.035), n)] as const;
      });
      for (let i = 1; i <= steps; i++) {
        const [[a, b], [c, d]] = [tread[i - 1]!, tread[i]!];
        builder.triangle(a, b, c);
        builder.triangle(c, b, d);
      }
      addDisc(builder, side * (out + 0.035), radius, z, radius, radius * 0.6);
      builder.kind('rim', radius, z);
      addDisc(builder, side * (out + 0.028), radius, z, radius * 0.62);
    }
  }
}

function addTrim(builder: Builder, { body, lamps }: Plan) {
  const [low, high, tall] = lamps;
  const [nose, brow] = [body[0]!, body[1]!];
  const [tail, rump] = [body.at(-1)!, body.at(-2)!];
  const [nx, tx] = [nose[3], tail[3]];
  for (const side of SIDES) {
    // Each lamp wraps round its corner
    builder.kind('headlamp');
    builder.box([side * (nx - 0.13), low, nose[0] + 0.03], [0.15, 0.055, 0.05]);
    builder.box([side * (brow[3] - 0.03), low + 0.01, brow[0] + 0.06], [0.05, 0.05, 0.1]);
    builder.kind('taillamp');
    builder.box([side * (tx - 0.1), high, tail[0] - 0.03], [0.12, tall, 0.05]);
    builder.box([side * (rump[3] - 0.03), high, rump[0] - 0.05], [0.035, tall, 0.09]);
  }
  builder.kind('rubber');
  builder.box([0, low - 0.02, nose[0] + 0.02], [nx - 0.34, 0.05, 0.035]);
  builder.box([0, nose[1] + 0.05, nose[0] + 0.03], [nx, 0.06, 0.06]);
  builder.box([0, tail[1] + 0.05, tail[0] - 0.03], [tx, 0.06, 0.06]);
  builder.kind('plate');
  builder.box([0, nose[1] + 0.06, nose[0] - 0.035], [0.15, 0.075, 0.008]);
  builder.box([0, (tail[1] + tail[2]) / 2, tail[0] + 0.01], [0.15, 0.075, 0.012]);
}

/** Each shape of car, one mesh after another, and where each begins. */
export function buildCars(shapes: readonly Shape[]) {
  const builder = createBuilder();
  const ends = shapes.map((shape) => {
    const plan = PLANS[shape];
    addBody(builder, plan.body);
    addCabin(builder, plan.cabin);
    addWheels(builder, plan.wheels);
    // Dark underneath
    const [nose, tail] = [plan.body[1]!, plan.body.at(-2)!];
    builder.kind('rubber');
    builder.box(
      [0, nose[1] + 0.02, (nose[0] + tail[0]) / 2],
      [nose[3] * 0.94, 0.04, (tail[0] - nose[0]) / 2]
    );
    addTrim(builder, plan);
    if (shape === 'pickup') {
      // The inside of the bed shows dark from above
      builder.kind('rubber');
      builder.polygon(
        [
          [-0.8, 1.21, 0.76],
          [0.8, 1.21, 0.76],
          [0.8, 1.19, 2.54],
          [-0.8, 1.19, 2.54],
        ],
        [0, 1, 0]
      );
    }
    return builder.build().indices.length;
  });
  const mesh: Mesh = builder.build();
  const ranges = ends.map((end, i) => ({ first: ends[i - 1] ?? 0, count: end - (ends[i - 1] ?? 0) }));
  return { ...mesh, ranges };
}
