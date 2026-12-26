import { vec3, type Vec3 } from 'math';
import { VERTEX_FLOATS } from '../gpu.ts';

/** What a surface is made of, for the scene shader to pick its colors by. */
export const KINDS = [
  'ground',
  'water',
  'stucco',
  'roof',
  'flatRoof',
  'trim',
  'fence',
  'tank',
  'timber',
  'steel',
  'road',
  'concrete',
  'paint',
  'palm',
  // Of cars
  'bodywork',
  'pane',
  'rubber',
  'rim',
  'headlamp',
  'taillamp',
  'plate',
  // Of front yards: wood under a dark stain, the leaves of agaves, brick, and what is under the leaves of a hedge
  'stain',
  'blade',
  'brick',
  'hedge',
  // The hydrant. Its shares are its materials, and its numbers how open it is.
  'castIron',
  'rock',
] as const;
export type Kind = (typeof KINDS)[number];

/** What the child is made of, in the same way. In step with CLOTHES in scripts/child.py. */
export const CLOTHES = [
  'jacket',
  'fleece',
  'seam',
  'zip',
  'label',
  'jeans',
  'boot',
  'sole',
  'skin',
  'hair',
  'white',
  'iris',
  'eye',
  'gleam',
  'thread',
  'knit',
] as const;

/** The same names as constants, to put in front of a shader. */
export const kindConstants = [KINDS, CLOTHES]
  .flatMap((names) => names.map((name, i) => `const ${name.toUpperCase()}: u32 = ${i}u;`))
  .join('\n');

export type Mesh = { vertices: Float32Array; indices: Uint32Array };

/** Which way a flat polygon faces. */
export const faceOf = (points: Vec3[]) =>
  vec3.normalize(
    vec3.create(),
    vec3.cross(
      vec3.create(),
      vec3.subtract(vec3.create(), points[1]!, points[0]!),
      vec3.subtract(vec3.create(), points[2]!, points[0]!)
    )
  );

/**
 * Collects triangles. Each vertex carries a position, a normal and two numbers the shader reads as
 * it likes.
 */
export function createBuilder() {
  const vertices: number[] = [];
  const indices: number[] = [];
  let u = 0;
  let v = 0;

  const builder = {
    /** Marks what follows as a kind of surface, with a number from 0 to 1 and one of any size. */
    kind(kind: Kind, share = 0, number = 0) {
      u = KINDS.indexOf(kind) + Math.min(0.99, Math.max(0, share));
      v = number;
    },
    /** Extra is added to the second number of the kind. */
    vertex(p: ArrayLike<number>, n: ArrayLike<number>, extra = 0) {
      vertices.push(p[0]!, p[1]!, p[2]!, n[0]!, n[1]!, n[2]!, u, v + extra);
      return vertices.length / VERTEX_FLOATS - 1;
    },
    triangle(a: number, b: number, c: number) {
      indices.push(a, b, c);
    },
    /** A flat polygon with its corners in order. Without a normal it takes the one it has. */
    polygon(points: Vec3[], normal?: Vec3, extra?: number[]) {
      const n = normal ?? faceOf(points);
      const first = builder.vertex(points[0]!, n, extra?.[0]);
      for (let i = 1; i < points.length; i++) {
        builder.vertex(points[i]!, n, extra?.[i]);
        if (i > 1) builder.triangle(first, first + i - 1, first + i);
      }
    },
    /** A box around a middle, turned by a function from its own space into the world. */
    box(middle: Vec3, half: Vec3, place: (p: Vec3) => Vec3 = (p) => p) {
      for (let axis = 0; axis < 3; axis++) {
        const a = (axis + 1) % 3;
        const b = (axis + 2) % 3;
        for (const sign of [-1, 1]) {
          const corners = [
            [-1, -1],
            [1, -1],
            [1, 1],
            [-1, 1],
          ].map(([da, db]) => {
            const p: Vec3 = [...middle];
            p[axis] = p[axis]! + sign * half[axis]!;
            p[a] = p[a]! + da! * half[a]!;
            p[b] = p[b]! + db! * half[b]!;
            return place(p);
          });
          if (sign < 0) corners.reverse();
          builder.polygon(corners);
        }
      }
    },
    /** A round skin about an upright axis, over rings of a height and a radius from the foot up. */
    lathe([x, y, z]: Vec3, rings: [height: number, radius: number][], sides: number) {
      const first = vertices.length / VERTEX_FLOATS;
      for (const [i, [height, radius]] of rings.entries()) {
        const [above, aboveRadius] = rings[Math.min(i + 1, rings.length - 1)]!;
        const [below, belowRadius] = rings[Math.max(i - 1, 0)]!;
        const n = vec3.create();
        for (let side = 0; side <= sides; side++) {
          const angle = (side / sides) * Math.PI * 2;
          const [c, s] = [Math.cos(angle), Math.sin(angle)];
          vec3.normalize(n, [c * (above - below), belowRadius - aboveRadius, s * (above - below)]);
          builder.vertex([x + c * radius, y + height, z + s * radius], n);
        }
      }
      for (let i = 0; i < rings.length - 1; i++) {
        for (let side = 0; side < sides; side++) {
          const a = first + i * (sides + 1) + side;
          const b = a + sides + 1;
          builder.triangle(a, b, a + 1);
          builder.triangle(a + 1, b, b + 1);
        }
      }
    },
    build: (): Mesh => ({
      vertices: new Float32Array(vertices),
      indices: new Uint32Array(indices),
    }),
  };
  return builder;
}
export type Builder = ReturnType<typeof createBuilder>;
