/// <reference types="node" />
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { LimbColumns } from '../src/flora/limbs.ts';
import { readPlanting } from '../src/flora/load.ts';
import { SPECIES } from '../src/flora/species.ts';
import { createGround } from '../src/frontends/audio/ground.ts';
import { FRONDS, growFronds, headDrop } from '../src/frontends/webgpu/meshes/plants.ts';
import { readPlace, readTrees } from './place.ts';

await test('no tree grows out of a street or a sidewalk', async () => {
  const place = await readPlace();
  const { limbs } = await readTrees(place);
  const [ax, ay, az, , , , foot, , kind] = limbs.columns as LimbColumns;
  const ground = createGround(place);
  const { west, north } = place.area;
  let [trunks, paved] = [0, 0];
  const check = (x: number, z: number) => {
    trunks++;
    if (ground.surfaceAt(x, z) === 'paving') paved++;
  };
  for (const [i, k] of kind.entries()) {
    if (['pole', 'wire', 'hedge', 'weeds'].includes(SPECIES[k]!) || foot[i]! < 60) continue;
    const [x, z] = [west + ax[i]! / 32, north + az[i]! / 32];
    if (ay[i]! / 32 - 10 < place.groundHeight(x, z) + 0.2) check(x, z);
  }
  for (const [x, , z] of readPlanting(place).palms) check(x, z);
  assert.ok(trunks > 1000, `only ${trunks} trunks`);
  assert.equal(paved, 0, `${paved} of ${trunks} stand on paving`);
});

await test('the head of each palm is as wide and as deep as it was measured', async () => {
  const flora = readPlanting(await readPlace());
  const fronds = growFronds(flora);
  for (const [i, [x, y, z, height, reach, depth]] of flora.palms.entries()) {
    assert.ok(reach >= 3 && reach <= 4.5 && depth >= 4.5 && depth <= 9, `${reach} by ${depth} m`);
    let lowest = Infinity;
    for (let k = i * FRONDS; k < (i + 1) * FRONDS; k++) {
      const [fx, fy, fz, , rise, long] = fronds.subarray(k * 8, k * 8 + 8);
      assert.ok(Math.hypot(fx! - x, fz! - z) < 0.01 && fy! <= y + height - headDrop(reach) + 0.01);
      assert.ok(long! > 0.8 * reach && long! < 1.3 * reach);
      // Where its tip is, as in frondVertex and with no wind
      const bend = (1 - 0.3 * Math.abs(rise! - 0.35)) * 0.6;
      lowest = Math.min(lowest, fy! + long! * Math.sin(rise! - bend));
    }
    const hangs = y + height - lowest;
    assert.ok(Math.abs(hangs - depth) < 0.9, `hangs ${hangs} m and not ${depth}`);
  }
});

await test('the trees that were measured in photographs stand as they did there', async () => {
  const place = await readPlace();
  const { limbs } = await readTrees(place);
  const [ax, ay, az, bx, by, bz, foot, tip, kind] = limbs.columns as LimbColumns;
  const { west, north } = place.area;
  // By how high up: how far the trunk is to the east and to the south of its foot, and its radius. They are what
  // scripts/flora/portraits.py makes of its traces
  const MEASURED = [
    {
      name: 'sheoak',
      x: 37.5,
      z: -74.8,
      at: [
        [1.3, 0.07, 0.1, 0.47],
        [4, 0.17, 0.33, 0.36],
        [7, 0.16, 0.61, 0.32],
        [9, 0.17, 0.9, 0.22],
        [12, 0.27, 1.35, 0.11],
      ],
    },
    {
      name: 'sheoak',
      x: 45.9,
      z: -56.5,
      at: [
        [1.3, -0.2, 0.13, 0.32],
        [4, -0.16, 0.03, 0.3],
        [7, 0.11, -0.43, 0.3],
        [9, -0.01, -0.88, 0.27],
      ],
    },
    {
      name: 'pine',
      x: 97.3,
      z: -19.6,
      at: [
        [1.3, 0.01, -0.06, 0.28],
        [4, -0.08, -0.33, 0.27],
        [7, 0.21, -0.29, 0.25],
        [12, 0.13, -0.38, 0.22],
      ],
    },
  ] as const;
  for (const { name, x, z, at } of MEASURED) {
    for (const [up, east, south, radius] of at) {
      const high = place.groundHeight(x, z) + up;
      let [nearest, thick] = [Infinity, 0];
      for (const [i, k] of kind.entries()) {
        const [low, top] = [ay[i]! / 32 - 10, by[i]! / 32 - 10];
        if (SPECIES[k] !== name || low > high || top < high || top === low) continue;
        const t = (high - low) / (top - low);
        const across = west + (ax[i]! + (bx[i]! - ax[i]!) * t) / 32 - x - east;
        const along = north + (az[i]! + (bz[i]! - az[i]!) * t) / 32 - z - south;
        if (Math.hypot(across, along) > nearest) continue;
        nearest = Math.hypot(across, along);
        thick = (foot[i]! + (tip[i]! - foot[i]!) * t) / 1000;
      }
      assert.ok(nearest < 0.3, `the ${name} is ${nearest.toFixed(2)} m off at ${up} m up`);
      assert.ok(
        Math.abs(thick - radius) < 0.06,
        `and ${thick.toFixed(2)} m thick there, not ${radius}`
      );
    }
  }
});

await test('the cedars by the drive to the church go down evenly from a long thin tip', async () => {
  const place = await readPlace();
  const { leaves } = await readTrees(place);
  const [x, y, z, kind, , , , , , tree] = leaves.columns;
  const { west, north } = place.area;
  // Where each comes out of the ground, how high it is and how high up its tip comes out of the rest, by the photograph,
  // and how far out it goes. The first is by the street, and went out less far than the lidar has it
  for (const [cx, cz, top, under, reach] of [
    [37.5, -126.8, 14.4, 11.2, 5.5],
    [44, -126.6, 14, 11.3, 5.5],
  ] as const) {
    const outOf = (i: number) => Math.hypot(west + x![i]! / 16 - cx, north + z![i]! / 16 - cz);
    const upOf = (i: number) => y![i]! / 16 - 10 - place.groundHeight(cx, cz);
    const isCedar = (i: number) => SPECIES[kind![i]!] === 'cedar';
    const own = tree!.findIndex((_, i) => isCedar(i) && outOf(i) < 0.8 && upOf(i) > under + 1);
    let [highest, widest, broad, furthest] = [0, 0, 0, 0];
    // How far it goes to the west, the east, the north and the south, for every meter up
    const sides = Array.from({ length: 16 }, () => [0, 0, 0, 0]);
    for (const i of kind!.keys()) {
      const [out, up] = [outOf(i), upOf(i)];
      if (!isCedar(i) || tree![i] !== tree![own] || out > 9) continue;
      highest = Math.max(highest, up);
      furthest = Math.max(furthest, out);
      const [east, south] = [west + x![i]! / 16 - cx, north + z![i]! / 16 - cz];
      const at = sides[Math.max(0, Math.floor(up))]!;
      for (const [k, far] of [-east, east, -south, south].entries()) at[k] = Math.max(at[k]!, far);
      if (up > under + 0.8) widest = Math.max(widest, out);
      if (up > under - 4 && up < under - 1.5) broad = Math.max(broad, out);
    }
    assert.ok(Math.abs(highest - top) < 0.5, `${highest.toFixed(1)} m high and not ${top}`);
    // Below the tip it is about as much wider with each meter, down to the lowest boughs
    const slope = (reach - 1) / (under - 4);
    for (let up = 4; up < Math.floor(under); up++) {
      const line = 1 + slope * (under - up - 0.5);
      const wide = sides[up]!.reduce((sum, far) => sum + far, 0) / 4;
      assert.ok(
        Math.abs(wide - line) < 0.8,
        `${wide.toFixed(1)} m out ${up} m up, not ${line.toFixed(1)}`
      );
    }
    assert.ok(Math.abs(furthest - reach) < 0.8, `${furthest.toFixed(1)} m out and not ${reach}`);
    assert.ok(
      widest < 1.6 && broad > 3,
      `${widest.toFixed(1)} m out in the tip, ${broad.toFixed(1)} under it`
    );
  }
});
