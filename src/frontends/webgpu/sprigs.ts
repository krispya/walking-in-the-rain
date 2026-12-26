/** How many widths of leaf there are sprigs of, and how many different ones of each. */
export const WIDTHS = 16;
export const SPRIGS = 2;
/** How many different clumps of grass there are pictures of, after the sprigs. */
export const TUFTS = 4;
const LAYERS = WIDTHS * SPRIGS + TUFTS;

/**
 * Draws the sprigs that leaves are cut out by and the clumps of grass, at every size they are seen at. Working out the edge
 * of each leaf over again in every pixel of every tree is most of a frame in Safari.
 */
export function pressSprigs(device: GPUDevice, press: GPUComputePipeline, size: number) {
  const sprigs = device.createTexture({
    label: 'Sprigs',
    size: [size, size, LAYERS],
    format: 'rgba8unorm',
    mipLevelCount: Math.log2(size) + 1,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING,
  });
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass({ label: 'Sprigs' });
  pass.setPipeline(press);
  const layout = press.getBindGroupLayout(0);
  for (let baseMipLevel = 0; baseMipLevel < sprigs.mipLevelCount; baseMipLevel++) {
    const resource = sprigs.createView({ dimension: '2d-array', baseMipLevel, mipLevelCount: 1 });
    pass.setBindGroup(0, device.createBindGroup({ layout, entries: [{ binding: 0, resource }] }));
    const groups = Math.ceil((size >> baseMipLevel) / 8);
    pass.dispatchWorkgroups(groups, groups, Math.ceil(LAYERS / 4));
  }
  pass.end();
  device.queue.submit([encoder.finish()]);
  return sprigs;
}
