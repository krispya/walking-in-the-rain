import { openBuffer } from './gpu.ts';

type Kept = GPUTexture | GPUBuffer;

export type Pool = ReturnType<typeof createPool>;

/**
 * Keeps what the frame is drawn into when the size of it changes, for when it changes back. A phone
 * that cannot make up its mind between two sizes would otherwise make some seventy megabytes anew
 * each time, and Safari is slow to let go of the old ones.
 */
export function createPool(device: GPUDevice) {
  const keys = new Map<Kept, string>();
  let idle: Kept[] = [];
  /** What was given back since the last time the pool was cleared. */
  let fresh = new Set<Kept>();

  function take<T extends Kept>(key: string, create: () => T) {
    const at = idle.findIndex((kept) => keys.get(kept) === key);
    if (at >= 0) {
      const [kept] = idle.splice(at, 1) as [T];
      fresh.delete(kept);
      return { kept, isUsed: true };
    }
    const kept = create();
    keys.set(kept, key);
    return { kept, isUsed: false };
  }

  return {
    /** Something with the wrong picture still in it, or a new one. */
    texture(descriptor: GPUTextureDescriptor) {
      return take(JSON.stringify(descriptor), () => device.createTexture(descriptor)).kept;
    },
    /** A buffer with the same number all through it. */
    buffer(descriptor: { label: string; size: number; usage: number }, fill: number) {
      const usage = descriptor.usage | GPUBufferUsage.COPY_DST;
      const { kept, isUsed } = take(JSON.stringify(descriptor), () => {
        const buffer = device.createBuffer({ ...descriptor, usage, mappedAtCreation: true });
        new Uint32Array(openBuffer(buffer)).fill(fill);
        buffer.unmap();
        return buffer;
      });
      if (isUsed) device.queue.writeBuffer(kept, 0, new Uint32Array(descriptor.size / 4).fill(fill));
      return kept;
    },
    give(kept: Kept) {
      idle.push(kept);
      fresh.add(kept);
    },
    /** Lets go of what is idle, all but what was in use until just now if that may be wanted again. */
    clear(isLikelyBack = false) {
      for (const kept of idle) {
        if (isLikelyBack && fresh.has(kept)) continue;
        kept.destroy();
        keys.delete(kept);
      }
      idle = idle.filter((kept) => keys.has(kept));
      fresh = new Set();
    },
  };
}
