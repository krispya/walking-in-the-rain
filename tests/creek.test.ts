/// <reference types="node" />
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { VERTEX_FLOATS } from '../src/frontends/webgpu/gpu.ts';
import { backwaters, followBank, pool } from '../src/frontends/webgpu/meshes/backwaters.ts';
import { createBuilder, KINDS } from '../src/frontends/webgpu/meshes/builder.ts';
import { addCreek, addEddy, CURRENT_SCALE } from '../src/frontends/webgpu/meshes/creek.ts';
import { seedFoam } from '../src/frontends/webgpu/meshes/foam.ts';
import { gatherMats, type Patch } from '../src/frontends/webgpu/meshes/mats.ts';
import { CREEK_LAYOUT } from '../src/frontends/webgpu/meshes/reaches.ts';
import { riffles, stoneBeds } from '../src/frontends/webgpu/meshes/riffles.ts';
import { DROPS, seedRings } from '../src/frontends/webgpu/meshes/rings.ts';
import { markWaterline, seedShore } from '../src/frontends/webgpu/meshes/shore.ts';
import { CREEK_DROP, creekProfile } from '../src/place/creek.ts';
import { finish } from '../src/stream/breather.ts';
import { readPlace } from './place.ts';

await test('lower water exposes the bars but still runs through both bridges', async () => {
  const { channel, creek, groundHeight, floorHeight } = await readPlace();
  const wet = creekProfile(creek, groundHeight);
  let full = 0;
  let flowing = 0;
  for (const [i, s] of wet.entries()) {
    const high = channel[i]!;
    assert.ok(s.y < high.y && s.half === high.half);
    assert.ok(s.left > 0 && s.right > 0, `dry channel at section ${i}`);
    full += high.left + high.right;
    flowing += s.left + s.right;
    if (floorHeight(s.x, s.z) <= groundHeight(s.x, s.z)) continue;
    // Check the gaps between survey points too, where a hump can dam the creek.
    const next = wet[i + 1]!;
    for (let t = 0; t < 1; t += 0.125) {
      const bed = groundHeight(s.x + t * (next.x - s.x), s.z + t * (next.z - s.z));
      assert.ok(bed < s.y + t * (next.y - s.y), `dry under bridge at section ${i}`);
    }
  }
  assert.ok(flowing > full * 0.55 && flowing < full * 0.78);
});

await test('both banks carry the same downstream distance through every bend', async () => {
  const place = await readPlace();
  const builder = createBuilder();
  const { current, pockets, moss, foam } = finish(addCreek(builder, place));
  const { vertices } = builder.build();
  let edge = 0;
  let along = 0;
  for (let i = 0; i < vertices.length; i += VERTEX_FLOATS) {
    const kind = vertices[i + 6]!;
    if (Math.floor(kind) !== KINDS.indexOf('water')) continue;
    const section = Math.floor(edge / 2);
    const [x, y, z, half] = place.creek[section]!;
    const before = place.creek[Math.max(section - 1, 0)]!;
    assert.ok(y <= before[1]);
    if (edge % 2 === 0) along += Math.hypot(x - before[0], z - before[2]);
    const across = ((kind - Math.floor(kind) - 0.5) * current.height) / CURRENT_SCALE;
    assert.ok(Math.abs(across - (edge % 2 === 0 ? half : -half)) < 0.0001);
    assert.ok(Math.abs(vertices[i + 7]! - along) < 0.0001);
    edge++;
  }
  assert.equal(edge, 2 * place.creek.length);
  assert.ok(current.width >= along * CURRENT_SCALE && current.width < along * CURRENT_SCALE + 2);
  assert.ok(current.width <= 8192, 'the current must fit a baseline WebGPU texture');
  assert.equal(current.width, 2 * pockets.width);
  assert.equal(current.height, 2 * pockets.height);
  assert.ok(foam.blocks.length > 0);
  assert.ok(moss.length > 0 && moss.length % 3 === 0);
  const rock = KINDS.indexOf('rock');
  const nap = new Set(moss);
  let bare = 0;
  for (let i = 0; i < vertices.length; i += VERTEX_FLOATS) {
    const kind = vertices[i + 6]!;
    const stone = Math.floor(kind) === rock;
    const eligible = stone && kind - rock >= 0.5;
    assert.equal(nap.has(i / VERTEX_FLOATS), eligible);
    if (stone && !eligible) bare++;
  }
  assert.ok(bare > nap.size, 'most stones should remain bare');
  assert.ok(
    current.data.some((v, i) => i % 4 === 2 && v > 0),
    'no broken water'
  );
});

await test('the wet edge follows the downhill survey without changing grass or tree cover', async () => {
  const place = await readPlace();
  const { west, north, columns, rows } = place.area;
  const width = columns - 1;
  const height = rows - 1;
  const data = new Uint8Array(width * height * 4).fill(91);
  markWaterline(place, { data, width, height, channels: 4 });
  for (const [x, y, z] of place.creek) {
    const at = 4 * (Math.floor(z - north) * width + Math.floor(x - west));
    assert.deepEqual([...data.subarray(at, at + 3)], [91, 91, 91]);
    const level = (data[at + 3]! / 255 - 0.5) * 8;
    assert.ok(Math.abs(level - y) < 0.02);
  }
});

await test('gravel fans out over the surveyed bar and floating growth stays in quiet shallows', () => {
  const bed = (_x: number, z: number) => 0.12 * (Math.abs(z) - 3);
  const line = Array.from({ length: 10 }, (_, i) => ({
    x: -473 - i * 2,
    y: 0,
    z: 0,
    half: 5,
    along: i * 2,
    tx: -1,
    tz: 0,
    bed: bed(0, 0),
    left: 3,
    right: 3,
  }));
  const width = 18 * CURRENT_SCALE;
  const height = 12 * CURRENT_SCALE;
  const pockets = backwaters(width, height);
  const current = { width, height, channels: 4, data: new Uint8Array(width * height * 4) };
  const build = () => finish(seedShore(line, bed, current, pockets, CURRENT_SCALE)).data;
  const data = build();
  const stride = CREEK_LAYOUT.arrayStride / Float32Array.BYTES_PER_ELEMENT;
  let floating = 0;
  let wide = 0;
  for (let i = 0; i < data.length; i += stride) {
    const [x, y, z, rise] = data.subarray(i, i + 4);
    if (rise! < 0) {
      floating++;
      assert.equal(y, 0);
      assert.ok(bed(x!, z!) < y!);
    } else {
      assert.ok(Math.abs(bed(x!, z!) - y!) < 1e-6);
      assert.ok(z! < 4.3, 'the opposite bank has only a narrow fringe');
      if (z! < -4.5) wide++;
    }
  }
  assert.ok(floating > 0 && wide > 0);
  for (let i = 2; i < current.data.length; i += 4) current.data[i] = 255;
  const fast = build();
  assert.ok(fast.length > 0);
  for (let i = 3; i < fast.length; i += stride) assert.ok(fast[i]! > 0);
});

await test('floating neighbours share a broad surface until a fast channel separates them', () => {
  const line = Array.from({ length: 11 }, (_, i) => ({
    x: 2 * i,
    y: 0,
    z: 0,
    half: 5,
    along: 2 * i,
    tx: 1,
    tz: 0,
    bed: -0.12,
    left: 4,
    right: 4,
  }));
  const width = 20 * CURRENT_SCALE;
  const height = 12 * CURRENT_SCALE;
  const current = { width, height, channels: 4, data: new Uint8Array(width * height * 4) };
  const build = (patches: Patch[]) =>
    finish(gatherMats(patches, line, () => -0.12, current, CURRENT_SCALE));
  const patch = { along: 9, side: 0, phase: 0, spread: 1 };
  // No common surface for a single tuft or for a pair several metres apart.
  assert.equal(build([patch]).indices.length, 0);
  assert.equal(build([patch, { ...patch, along: 15 }]).indices.length, 0);

  const patches = [9, 10, 11].flatMap((along) =>
    [-0.7, 0, 0.7].map((side) => ({ ...patch, along, side, phase: side * 4 + along }))
  );
  const mat = build(patches);
  const { vertices, indices } = mat;
  assert.equal(mat.blocks.length, 2, 'the mat crosses a draw boundary');
  assert.equal(mat.blocks[1]!.first, mat.blocks[0]!.count);
  assert.ok(indices.length > 0);
  const touches = new Set(indices);
  const crest = [...touches].filter((i) => vertices[i * VERTEX_FLOATS + 3]! > 1.6);
  const across = crest.map((i) => vertices[i * VERTEX_FLOATS + 2]!);
  assert.ok(
    Math.max(...across) - Math.min(...across) > 1.5,
    'the surface should extend across the current'
  );
  assert.ok(
    crest.some(
      (i) => Math.hypot(vertices[i * VERTEX_FLOATS + 4]!, vertices[i * VERTEX_FLOATS + 5]!) > 0.1
    ),
    'the joined tufts still move'
  );
  // The same vertex indices on either side keep a single surface across reaches.
  function connected(mesh: typeof mat) {
    const split = mesh.blocks[1]!.first;
    const left = new Set(mesh.indices.subarray(0, split));
    return mesh.indices.subarray(split).some((index) => left.has(index));
  }
  assert.ok(connected(mat));
  for (let j = 0; j < height; j++) {
    for (let i = 9.5 * CURRENT_SCALE; i < 10.5 * CURRENT_SCALE; i++)
      current.data[4 * (j * width + i) + 2] = 255;
  }
  const divided = build(patches);
  assert.equal(divided.blocks.length, 2);
  assert.equal(connected(divided), false);
});

await test('a rock parts the current and leaves a wake only downstream', () => {
  const width = 12 * CURRENT_SCALE;
  const height = 6 * CURRENT_SCALE;
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = 128;
  const at = (x: number, side: number) =>
    4 * ((height / 2 + side * CURRENT_SCALE) * width + x * CURRENT_SCALE);
  addEddy({ width, height, channels: 4, data }, 6, 0, 1, 0.5);
  // The two sides sample nearer the centre, so incoming streaks bow out around the stone.
  assert.ok(data[at(6, -1) + 1]! > 128);
  assert.ok(data[at(6, 1) + 1]! < 128);
  assert.equal(data[at(6, 0) + 3], 255);
  assert.ok(data[at(9, 0) + 2]! > 0);
  assert.equal(data[at(3, 0) + 2], 0);
});

await test('a widening bank catches foam while leaving the centre of the channel open', () => {
  const map = backwaters(160, 96);
  const scale = CURRENT_SCALE / 2;
  const at = (along: number, side: number) =>
    4 * ((map.height / 2 + side * scale) * map.width + along * scale);
  followBank(
    map,
    scale,
    [
      { x: 100, along: 0, bank: 2 },
      { x: 96, along: 4, bank: 2 },
      { x: 92, along: 8, bank: 3.5 },
      { x: 88, along: 12, bank: 3.5 },
      { x: 84, along: 16, bank: 3.5 },
    ],
    1
  );
  const straight = at(2, 1.5);
  const shelf = at(8, 3);
  assert.equal(map.data[straight + 2], 0);
  assert.ok(map.data[at(8, 2.25) + 2]! > 180);
  assert.ok(map.data[shelf + 3]! > map.data[straight + 3]!);
  assert.equal(map.data[at(8, 0) + 3], 0);
  assert.equal(map.data[at(8, -3) + 3], 0);
});

await test('opposing eddies have distinct centres and a clear gap between them', () => {
  const map = backwaters(160, 96);
  const scale = CURRENT_SCALE / 2;
  pool(map, scale, 6, -2, 1.5, 1, 1, 0.9);
  pool(map, scale, 6, 2, 1.5, 1, -1, 0.9);
  const at = (side: number) => 4 * ((map.height / 2 + side * scale) * map.width + 6 * scale);
  assert.ok(map.data[at(-1.75) + 1]! > 128);
  assert.ok(map.data[at(2.25) + 1]! < 128);
  assert.equal(map.data[at(0) + 2], 0);
  const before = map.data.slice();
  pool(map, scale, 6.5, 2, 1, 1, 1, 1);
  assert.deepEqual(map.data, before);
  assert.equal(map.turns.length, 2);
});

await test('rain falls evenly on the creek, from bank to bank, and not under the bridges', async () => {
  const { creek, groundHeight, floorHeight } = await readPlace();
  const line = creekProfile(creek, groundHeight);
  const { data, blocks } = seedRings(line, floorHeight);
  const stride = CREEK_LAYOUT.arrayStride / Float32Array.BYTES_PER_ELEMENT;
  const total = data.length / stride;
  assert.equal(
    blocks.reduce((sum, { count }) => sum + count, 0),
    total
  );
  // A stretch is there once for each eight drops that fall on it
  const stretches = new Map<string, { drops: number; area: number }>();
  for (let i = 0; i < data.length; i += stride) {
    const [x, y, z, slope, tx, tz, run, wide] = data.subarray(i, i + stride) as unknown as number[];
    assert.ok(slope! <= 0 && Math.abs(Math.hypot(tx!, tz!) - 1) < 1e-5);
    assert.ok(floorHeight(x!, z!) <= y! + 0.5, 'it rains under a bridge');
    assert.ok(groundHeight(x!, z!) < y!, 'the middle of the stretch is dry');
    const key = `${x},${z}`;
    const stretch = stretches.get(key) ?? { drops: 0, area: run! * wide! };
    stretch.drops += DROPS;
    stretches.set(key, stretch);
  }
  // Only what the two bridges cover is left out
  assert.ok(stretches.size < line.length - 1 && stretches.size > line.length * 0.9);
  for (const { drops, area } of stretches.values()) {
    if (area > 6) assert.ok(drops / area > 2.5 && drops / area < 4.8);
  }
});

await test('foam follows the slope and handedness of each eddy and escapes downstream', () => {
  const line = Array.from({ length: 13 }, (_, i) => ({
    x: 100 - 2 * i,
    y: 1 - 0.02 * i,
    z: 0,
    along: 2 * i,
    tx: -1,
    tz: 0,
    left: 4,
    right: 4,
    bed: 0.68 - 0.02 * i,
    half: 5,
  }));
  const map = backwaters(192, 96);
  const scale = CURRENT_SCALE / 2;
  pool(map, scale, 6, -2, 1.5, 1, 1, 0.9);
  pool(map, scale, 16, 2, 1.5, 1, -1, 0.9);
  const { data, blocks } = seedFoam(line, [], map, scale);
  assert.deepEqual(data, seedFoam(line, [], map, scale).data);
  assert.equal(blocks.length, 2);
  const stride = CREEK_LAYOUT.arrayStride / Float32Array.BYTES_PER_ELEMENT;
  let total = 0;
  for (const { first, count } of blocks) {
    assert.equal(first, total);
    const hand = first === 0 ? 1 : -1;
    let escaped = false;
    const x = first === 0 ? 94 : 84;
    for (let i = first * stride; i < (first + count) * stride; i += stride) {
      const [px, py, pz, slope, tx, tz, length, width] = data.subarray(i, i + stride);
      assert.ok(Math.abs(py! - 0.01 * px!) < 1e-6);
      assert.ok(Math.abs(slope! + 0.01) < 1e-6);
      assert.equal(tx, -1);
      assert.equal(tz, 0);
      if (width === 0) {
        assert.ok(px! < x && length! < 0);
        escaped = true;
      } else {
        assert.equal(px, x);
        assert.equal(pz, 2 * hand);
        assert.equal(width, hand);
        assert.equal(length, 1.5);
      }
    }
    assert.ok(escaped);
    total += count;
  }
  assert.equal(total * stride, data.length);
});

await test('a drop in the bed makes a single riffle in an otherwise quiet reach', () => {
  const water = (x: number) => 1 - x * 0.004;
  const bed = (x: number) => water(x) - 0.28 - Math.min(0.16, Math.max(0, (x - 26) * 0.04));
  const line = Array.from({ length: 31 }, (_, i) => {
    const x = 2 * i;
    return { x, y: water(x), z: 0, half: 5, tx: 1, tz: 0, left: 4, right: 4, along: x, bed: bed(x) };
  });
  const crests = riffles(line);
  assert.equal(crests.length, 1);
  assert.ok(Math.abs(crests[0]!.along - 28) <= 2);
  const stones = stoneBeds(line, bed);
  assert.ok(stones.some((s) => s.radius > 0.5 && s.top > 0));
  const exposed = stoneBeds(line, bed, CREEK_DROP);
  for (const s of stones) {
    assert.ok(Math.abs(s.along - 28) < 8);
    assert.ok(Math.abs(s.y - s.depth - bed(s.x)) < 1e-6);
    const same = exposed.find((r) => r.x === s.x && r.z === s.z);
    assert.ok(same && same.radius === s.radius);
    assert.ok(Math.abs(s.depth - same.depth - CREEK_DROP) < 1e-6);
  }
  const even = line.map((s) => ({ ...s, bed: s.y - 0.28 }));
  assert.equal(stoneBeds(even, (x) => water(x) - 0.28).length, 0);
});

await test('a gravel shelf only gets large stones where its edge drops away', () => {
  const line = Array.from({ length: 25 }, (_, i) => ({
    x: -458 - i * 2,
    y: 0,
    z: 0,
    half: 6,
    tx: -1,
    tz: 0,
    left: 4,
    right: 4,
    along: i * 2,
    bed: -0.34,
  }));
  const shelf = (_x: number, z: number) => (z < -2 ? -0.16 : -0.34);
  const pebbles = stoneBeds(line, shelf);
  assert.ok(pebbles.length > 0 && pebbles.every((s) => s.radius < 0.35));
  const ledge = stoneBeds(line, (x, z) => (x < -482 ? -0.34 : shelf(x, z)));
  const rocks = ledge.filter((s) => s.radius > 0.35);
  assert.ok(rocks.length > 0);
  assert.ok(rocks.every((s) => s.side > 0 && Math.abs(s.x + 482) < 7));
});
