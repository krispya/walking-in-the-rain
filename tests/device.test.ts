import { strict as assert } from 'node:assert';
import { beforeEach, test } from 'node:test';
import { isRestarted, restart, takeUpWalk } from '../src/frontends/restart.ts';
import { createGpu, DeviceError, openBuffer } from '../src/frontends/webgpu/gpu.ts';

let page: EventTarget;
let store: Map<string, string>;
let reloads: number;
let isDestroyed: boolean;

/** Has the browser hand out a device with room for so many buffers. Safari gives the rest none at all. */
function offer(room: number) {
  const device = Object.assign(new EventTarget(), {
    createBuffer: ({ size, label = '' }: GPUBufferDescriptor) => {
      const bytes = room-- > 0 ? size : 0;
      return { size, label, getMappedRange: () => new ArrayBuffer(bytes), destroy() {} };
    },
    destroy: () => (isDestroyed = true),
  });
  const adapter = { features: new Set(), requestDevice: async () => device };
  const gpu = {
    getPreferredCanvasFormat: () => 'bgra8unorm',
    requestAdapter: async () => adapter,
  };
  Object.defineProperty(globalThis, 'navigator', { value: { gpu }, configurable: true });
}

const canvas = { getContext: () => ({ configure() {} }) } as unknown as HTMLCanvasElement;

beforeEach(() => {
  page = new EventTarget();
  store = new Map();
  reloads = 0;
  isDestroyed = false;
  Object.assign(globalThis, {
    window: page,
    document: Object.assign(new EventTarget(), { visibilityState: 'visible' }),
    location: { reload: () => reloads++ },
    sessionStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
    GPUBufferUsage: { VERTEX: 32 },
  });
});

await test('a device that is dead, or runs out of room, is told from a mistake', async () => {
  offer(0);
  await assert.rejects(createGpu(canvas), DeviceError);
  offer(1);
  const { device } = await createGpu(canvas);
  const buffer = device.createBuffer({ label: 'Child', size: 64, usage: 0, mappedAtCreation: true });
  assert.throws(
    () => openBuffer(buffer),
    (error) => error instanceof DeviceError && /no room for Child/.test(error.message)
  );
});

await test('a page that is left gives back all it had on the device', async () => {
  offer(Infinity);
  await createGpu(canvas);
  assert.equal(isDestroyed, false);
  page.dispatchEvent(new Event('pagehide'));
  assert.equal(isDestroyed, true);
});

await test('the walk goes on from where it was, once', async () => {
  assert.equal(isRestarted(), false);
  const from = { along: 400, walked: 90 };
  assert.equal(await restart(from), true);
  assert.equal(reloads, 1);
  assert.equal(isRestarted(), true);
  assert.deepEqual(takeUpWalk(), from);
  // Whoever reloads the page after that wants a new walk
  assert.equal(takeUpWalk(), undefined);
});

await test('a page that cannot be helped stops loading itself again', async () => {
  for (let i = 0; i < 3; i++) assert.equal(await restart(), true);
  assert.equal(await restart(), false);
  assert.equal(reloads, 3);
  // And one with no way to keep count never begins to
  Object.assign(globalThis, {
    sessionStorage: {
      getItem: () => null,
      setItem() {
        throw new Error('full');
      },
    },
  });
  assert.equal(await restart(), false);
  assert.equal(reloads, 3);
});
