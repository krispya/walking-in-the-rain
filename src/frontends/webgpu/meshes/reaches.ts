import type { Vec3 } from 'math';
import { emptyBox, growBox } from '../sight.ts';
import type { Range } from '../scenery.ts';

export const CREEK_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: 32,
  stepMode: 'instance',
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x4' },
    { shaderLocation: 1, offset: 16, format: 'float32x4' },
  ],
};

/** Group nearby instances by about ten metres of creek, including room for them to move.
 * The first three numbers are the anchor, the remaining five describe its shape or motion. */
export function creekInstances(sections: number) {
  const reach = 5;
  const groups = Array.from({ length: Math.ceil(sections / reach) }, () => ({
    box: emptyBox(),
    values: [] as number[],
  }));
  return {
    add(
      section: number,
      room: number,
      position: Vec3,
      attributes: [number, number, number, number, number],
      count = 1
    ) {
      const group = groups[Math.floor(section / reach)]!;
      growBox(group.box, position, room);
      for (let i = 0; i < count; i++) group.values.push(...position, ...attributes);
    },
    build() {
      const blocks: Range[] = [];
      const data = new Float32Array(groups.reduce((sum, g) => sum + g.values.length, 0));
      let at = 0;
      for (const { box, values } of groups) {
        if (!values.length) continue;
        blocks.push({ box, first: at / 8, count: values.length / 8 });
        data.set(values, at);
        at += values.length;
      }
      return { data, blocks };
    },
  };
}
