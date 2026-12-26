export type Gpu = {
  device: GPUDevice;
  context: GPUCanvasContext;
  format: GPUTextureFormat;
  canvas: HTMLCanvasElement;
};

/** Shared vertex format for generated geometry and loaded models. */
export const VERTEX_FLOATS = 8;
export const VERTEX_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: VERTEX_FLOATS * 4,
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' },
    { shaderLocation: 1, offset: 12, format: 'float32x3' },
    { shaderLocation: 2, offset: 24, format: 'float32x2' },
  ],
};

/** Says that the device is gone or out of memory, and nothing is wrong with what was asked of it. */
export class DeviceError extends Error {}
export const LOST = 'The graphics device was lost. Reload to try again.';

/**
 * The room in a buffer that was made mapped. Safari gives none at all to a buffer it could not
 * make, as when the device is gone or out of memory, and reports nothing. Left alone, the first
 * write into it fails with "Range consisting of offset and length are out of bounds".
 */
export function openBuffer(buffer: GPUBuffer) {
  const room = buffer.getMappedRange();
  if (room.byteLength < buffer.size) {
    const what = buffer.label || 'a buffer';
    throw new DeviceError(`The graphics device has no room for ${what}. Reload to try again.`);
  }
  return room;
}

/** Whether a device makes what it is asked to. One that was lost before it was handed over does not. */
function isAlive(device: GPUDevice) {
  const probe = device.createBuffer({
    size: 4,
    usage: GPUBufferUsage.VERTEX,
    mappedAtCreation: true,
  });
  const isMade = probe.getMappedRange().byteLength === probe.size;
  probe.destroy();
  return isMade;
}

async function openDevice() {
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('No WebGPU adapter is available.');
  // The upscaler does some of its sums in half floats where it can
  const optional: GPUFeatureName[] = ['shader-f16'];
  return adapter.requestDevice({
    requiredFeatures: optional.filter((feature) => adapter.features.has(feature)),
  });
}

export async function createGpu(canvas: HTMLCanvasElement): Promise<Gpu> {
  if (!('gpu' in navigator)) throw new Error('This browser has no WebGPU.');
  const device = await openDevice();
  // A phone that is short of memory, or has the page out of sight, can hand over one that is lost already
  if (!isAlive(device)) throw new DeviceError(LOST);
  device.addEventListener('uncapturederror', (event) => {
    console.error('WebGPU:', event.error.message);
  });
  // Safari holds on to all that a page had on the GPU until well after the next one has begun. On a
  // reload that is this same page, and a phone may have no room for it twice.
  window.addEventListener('pagehide', () => device.destroy(), { once: true });

  const context = canvas.getContext('webgpu');
  if (!context) throw new Error('The canvas has no WebGPU context.');
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  return { device, context, format, canvas };
}

/** A triangle that covers the screen, drawn with three vertices and no buffer. */
export function drawFullscreen(pass: GPURenderPassEncoder, instances = 1, firstInstance = 0) {
  pass.draw(3, instances, 0, firstInstance);
}
