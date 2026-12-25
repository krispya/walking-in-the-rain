// Puts the finished picture on the display.

@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var linearSampler: sampler;

struct ScreenOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
};

@vertex
fn vs(@builtin(vertex_index) vertex: u32) -> ScreenOut {
  var out: ScreenOut;
  let corner = vec2f(f32((vertex << 1u) & 2u), f32(vertex & 2u));
  out.clip = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2f(corner.x, 1.0 - corner.y);
  return out;
}

@fragment
fn fsPresent(in: ScreenOut) -> @location(0) vec4f {
  // The paint is already between black and paper white, so it needs no tone mapping
  let color = clamp(textureSampleLevel(source, linearSampler, in.uv, 0.0).rgb, vec3f(0.0), vec3f(1.0));
  let encoded = select(1.055 * pow(color, vec3f(1.0 / 2.4)) - 0.055, 12.92 * color, color < vec3f(0.0031308));
  return vec4f(encoded, 1.0);
}
