// Draws the sprigs once, at every size they are seen at, to be looked up from then on. The last
// sizes are the ragged blots that a sprig is from far off.

@group(0) @binding(0) var pressings: texture_storage_2d_array<rgba8unorm, write>;

@compute @workgroup_size(8, 8, 4)
fn press(@builtin(global_invocation_id) id: vec3u) {
  let size = textureDimensions(pressings).x;
  if (id.x >= size || id.y >= size || id.z >= WIDTHS * SPRIGS + TUFTS) { return; }
  let uv = (vec2f(id.xy) + 0.5) / f32(size);
  if (id.z >= WIDTHS * SPRIGS) {
    textureStore(pressings, id.xy, id.z, tuftAt(uv, id.z * 977u, 1.0 / f32(size)));
    return;
  }
  let wide = (f32(id.z / SPRIGS) + 0.5) / f32(WIDTHS);
  let sprig = sprigAt(vec2f(uv.x, (uv.y - 0.5) * 0.9), vec2f(wide, hash1(id.z + 5u)), 1.0 / f32(size));
  textureStore(pressings, id.xy, id.z, vec4f(sprig.cover, sprig.pick, sprig.rib, 1.0));
}
