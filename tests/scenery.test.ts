/// <reference types="node" />
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { mat4, vec3 } from 'math';
import { readPlanting } from '../src/flora/load.ts';
import {
  faceAround,
  gatherMasses,
  LEAF_WORDS,
  LEAST_MASS_DABS,
  MASS_DABS,
} from '../src/frontends/webgpu/crowns.ts';
import {
  clumpShare,
  grainOf,
  groundLevel,
  isDab,
  leafDabs,
  leafletCount,
  limbSides,
  massDabs,
  spreadOrder,
} from '../src/frontends/webgpu/detail.ts';
import { indexGround } from '../src/frontends/webgpu/meshes/ground.ts';
import { buildStructures, sortByBlock } from '../src/frontends/webgpu/meshes/structures.ts';
import { createPool } from '../src/frontends/webgpu/pool.ts';
import { countThicker } from '../src/frontends/webgpu/scenery.ts';
import { awayFrom, createSight, emptyBox, growBox } from '../src/frontends/webgpu/sight.ts';
import { finish } from '../src/stream/breather.ts';
import { readPlace } from './place.ts';

await test('less is drawn the further off it is, and all of it without a limit', () => {
  const near = [1, 20, 40, 80, 160, 320];
  const falls = (amount: (away: number) => number) =>
    near.every((away, i) => i === 0 || amount(away) <= amount(near[i - 1]!));
  assert.ok(falls((away) => leafDabs(14, away)));
  assert.ok(falls(massDabs));
  assert.ok(falls((away) => clumpShare(away, 40)));
  assert.ok(falls((away) => leafletCount(34, away, 40)));
  assert.ok(falls((away) => limbSides(away, 40)));
  assert.ok(falls((away) => -groundLevel(away, 40)));
  for (const away of near) {
    assert.equal(clumpShare(away, Infinity), 1);
    assert.equal(leafletCount(34, away, Infinity), 34);
    assert.equal(limbSides(away, Infinity), 7);
    assert.equal(groundLevel(away, Infinity), 0);
    assert.equal(isDab(away, Infinity), false);
  }
});

await test('the dabs of a mass face every way, and so do the first few by themselves', () => {
  const ways = faceAround();
  assert.equal(ways.length, MASS_DABS);
  // From wherever it is seen, one end of some line comes close to facing the eye
  const furthest = (some: typeof ways) => {
    let worst = 1;
    for (let i = 0; i < 500; i++) {
      const y = 1 - (2 * i + 1) / 500;
      const turn = i * 2.39996;
      const flat = Math.sqrt(1 - y * y);
      const eye = [flat * Math.cos(turn), y, flat * Math.sin(turn)] as const;
      worst = Math.min(worst, Math.max(...some.map((way) => Math.abs(vec3.dot(way, eye)))));
    }
    return worst;
  };
  assert.ok(furthest(ways) > Math.cos(0.45));
  assert.ok(furthest(ways.slice(0, LEAST_MASS_DABS)) > Math.cos(0.7));
});

await test('clumps of one tree that are close together have a mass inside them, and loose ones none', () => {
  // Metres from the corner of the area, then the tree
  const clumps = [
    [2.1, 2.1, 2.1, 1],
    [3.3, 2.1, 2.1, 1],
    [2.1, 3.3, 3.3, 1],
    // Another tree in the same place, with too few to hide anything
    [2.2, 2.2, 2.2, 2],
    [3.2, 3.2, 3.2, 2],
    // and a twig far from the rest
    [40, 9, 40, 1],
  ] as const;
  const words = new Uint16Array(clumps.length * LEAF_WORDS);
  for (const [i, [x, y, z, tree]] of clumps.entries()) {
    words.set([x * 64, y * 256, z * 64, 3 | (50 << 8), 0, 0, tree, 0], i * LEAF_WORDS);
  }
  const masses = gatherMasses(words, 0, clumps.length);
  assert.equal(masses.length, LEAF_WORDS);
  assert.deepEqual(
    [masses[0]! / 64, masses[1]! / 256, masses[2]! / 64].map((v) => Math.round(v * 10) / 10),
    [2.5, 2.5, 2.5]
  );
  // Its kind and its tree are theirs, and it is no larger than they reach
  assert.equal(masses[3]! & 255, 3);
  assert.equal(masses[6]! & 255, 1);
  const radius = (masses[3]! >> 8) * 0.02;
  assert.ok(radius > 0.3 && radius < 1.2, `${radius}`);
});

await test('what is left of a crown over the edge of a cube is part of what is dark in it', () => {
  // The cubes are 1.9 metres across: three clumps in one, and one a little way into the next
  const clumps = [1.2, 1.5, 1.8, 2.3].map((x) => [x, 1, 1]);
  const words = new Uint16Array(clumps.length * LEAF_WORDS);
  for (const [i, [x, y, z]] of clumps.entries())
    words.set([x! * 64, y! * 256, z! * 64, 3 | (68 << 8), 0, 0, 1, 0], i * LEAF_WORDS);
  const masses = gatherMasses(words, 0, clumps.length);
  assert.equal(masses.length, LEAF_WORDS);
  assert.ok(Math.abs(masses[0]! / 64 - 1.7) < 0.05, `${masses[0]! / 64}`);
  // How large they are goes with it, for as many of the masses to be left out far off as of the clumps
  assert.equal(masses[8]!, 68);
});

await test('a tree of a few large clumps keeps more of them far off', () => {
  assert.equal(grainOf(0.5), 1);
  assert.equal(grainOf(0.8), 1);
  assert.ok(clumpShare(240 / grainOf(1.36), 40) > 1.6 * clumpShare(240, 40));
  assert.equal(clumpShare(240 / grainOf(2.7), 40), 1);
});

await test('any number of things from the first is spread over all of them', () => {
  const order = spreadOrder(34);
  assert.deepEqual(
    order.toSorted((a, b) => a - b),
    Array.from({ length: 34 }, (_, i) => i)
  );
  const eight = order.slice(0, 8).toSorted((a, b) => a - b);
  const gaps = eight.map((v, i) => v - (eight[i - 1] ?? 0));
  assert.ok(Math.max(...gaps) <= 8, `gaps of ${gaps.join(', ')}`);
});

await test('the ground has no gaps at any size of square, within a block or between two', () => {
  const block = 32;
  const { indices, ranges } = indexGround(block);
  for (const [level, [first, count]] of ranges.entries()) {
    let area = 0;
    const edges = new Map<string, number>();
    for (let i = first; i < first + count; i += 3) {
      const corners = [0, 1, 2].map((k) => {
        const index = indices[i + k]!;
        return [index % (block + 1), Math.floor(index / (block + 1))] as const;
      });
      const [a, b, c] = corners as [(typeof corners)[0], (typeof corners)[0], (typeof corners)[0]];
      const twice = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]);
      assert.ok(twice > 0, `level ${level} has a triangle with its back up`);
      area += twice / 2;
      for (const [p, q] of [
        [a, b],
        [b, c],
        [c, a],
      ] as const) {
        const [there, back] = [`${p.join()} ${q.join()}`, `${q.join()} ${p.join()}`];
        // Every side is shared with the triangle next to it, which goes along it the other way
        if (edges.has(back)) edges.delete(back);
        else edges.set(there, 1);
      }
    }
    assert.equal(area, block * block, `level ${level}`);
    // Only the rim is left, a metre at a time, the same for all of them
    assert.equal(edges.size, 4 * block, `level ${level}`);
  }
});

await test('structures keep every triangle when they are put in blocks', async () => {
  const place = await readPlace();
  const mesh = finish(buildStructures(place, readPlanting(place)));
  const sorted = sortByBlock(mesh, place.area);
  const key = (indices: Uint32Array, i: number) => indices.subarray(i, i + 3).join();
  const all = (indices: Uint32Array) =>
    Array.from({ length: indices.length / 3 }, (_, i) => key(indices, i * 3)).toSorted();
  assert.deepEqual(all(sorted.indices), all(mesh.indices));
  assert.equal(
    sorted.blocks.reduce((sum, { count }) => sum + count, 0),
    mesh.indices.length
  );
});

await test('limbs are left out from the thinnest up', () => {
  const girths = Uint16Array.from([9, 9, 90, 70, 70, 12, 3]);
  assert.equal(countThicker(girths, 2, 5, 0), 5);
  assert.equal(countThicker(girths, 2, 5, 12), 4);
  assert.equal(countThicker(girths, 2, 5, 70), 3);
  assert.equal(countThicker(girths, 2, 5, 100), 0);
});

await test('what is behind the eye or to one side is out of sight, and what is round it is not', () => {
  const view = mat4.lookAt(mat4.create(), [0, 2, 0], [0, 2, -10], [0, 1, 0]);
  const projection = mat4.perspectiveZO(mat4.create(), 1, 1, 0.1, 500);
  const sight = createSight(mat4.multiply(view, projection, view));
  const box = (x: number, z: number, room: number) => {
    const made = emptyBox();
    growBox(made, [x, 2, z], room);
    return made;
  };
  assert.ok(sight(box(0, -20, 1)));
  assert.ok(sight(box(0, 0, 40)));
  assert.ok(!sight(box(0, 20, 1)));
  assert.ok(!sight(box(40, -20, 1)));
  assert.equal(awayFrom(box(0, -20, 1), 0, 0), 19);
  assert.equal(awayFrom(box(0, 0, 5), 1, 1), 0);
});

await test('going back and forth between two sizes makes nothing new', () => {
  // The least of a graphics device that will do
  let made = 0;
  const gone = new Set<unknown>();
  const device = {
    createTexture: () => {
      const texture = { id: made++, destroy: () => gone.add(texture) };
      return texture;
    },
  } as unknown as GPUDevice;
  const pool = createPool(device);
  const labels = ['Color', 'Depth'];
  const draw = (size: number) =>
    [...labels.map((label) => ({ label, size })), { label: 'Output', size: 100 }].map(
      ({ label, size }) => pool.texture({ label, size: [size, size], format: 'r8unorm', usage: 0 })
    );
  let targets = draw(50);
  const change = (size: number, isLikelyBack = true) => {
    for (const target of targets) pool.give(target);
    targets = draw(size);
    pool.clear(isLikelyBack);
    assert.ok(targets.every((target) => !gone.has(target)));
    assert.equal(new Set(targets).size, targets.length);
  };
  change(40);
  // What stays the same size is the same texture still
  assert.equal(made, 5);
  for (let i = 0; i < 10; i++) change(i % 2 ? 40 : 50);
  assert.equal(made, 5);
  assert.equal(gone.size, 0);
  // Only one other size is kept, and none when the canvas is another size
  change(30);
  assert.equal(gone.size, 2);
  change(20, false);
  assert.equal(gone.size, 6);
});
