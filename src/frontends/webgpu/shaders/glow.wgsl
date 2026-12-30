// Light that spills over its edges. The bright parts are shrunk step by step, and then added back
// on the way up.

@group(0) @binding(0) var source: texture_2d<f32>;
@group(0) @binding(1) var bilinear: sampler;

// The first step down leaves out what is not bright
override FIRST: bool = false;

struct GlowOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
};

@vertex
fn glowVertex(@builtin(vertex_index) vertex: u32) -> GlowOut {
  var out: GlowOut;
  let corner = vec2f(f32((vertex << 1u) & 2u), f32(vertex & 2u));
  out.clip = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2f(corner.x, 1.0 - corner.y);
  return out;
}

fn taken(uv: vec2f) -> vec3f {
  let c = textureSampleLevel(source, bilinear, uv, 0.0).rgb;
  if (!FIRST) { return c; }
  let bright = max(c.r, max(c.g, c.b));
  let over = max(bright - 0.95, 0.0);
  return min(c, vec3f(7.0)) * over / (over + 0.8);
}

@fragment
fn shrinkFragment(in: GlowOut) -> @location(0) vec4f {
  let texel = 1.0 / vec2f(textureDimensions(source));
  var sum = taken(in.uv) * 4.0;
  sum += taken(in.uv + texel * vec2f(1.0, 1.0)) + taken(in.uv + texel * vec2f(-1.0, 1.0));
  sum += taken(in.uv + texel * vec2f(1.0, -1.0)) + taken(in.uv + texel * vec2f(-1.0, -1.0));
  return vec4f(sum / 8.0, 1.0);
}

/** The same for all four, of what is not light. */
@fragment
fn spreadFragment(in: GlowOut) -> @location(0) vec4f {
  let texel = 1.0 / vec2f(textureDimensions(source));
  var sum = textureSampleLevel(source, bilinear, in.uv, 0.0) * 4.0;
  for (var i = 0; i < 4; i++) {
    sum += textureSampleLevel(source, bilinear, in.uv + texel * (vec2f(f32(i & 1), f32(i >> 1)) * 2.0 - 1.0), 0.0);
  }
  return sum / 8.0;
}

@fragment
fn growFragment(in: GlowOut) -> @location(0) vec4f {
  let texel = 1.0 / vec2f(textureDimensions(source));
  var sum = vec3f(0.0);
  for (var i = 0; i < 9; i++) {
    let o = vec2f(f32(i % 3), f32(i / 3)) - 1.0;
    let w = (2.0 - abs(o.x)) * (2.0 - abs(o.y));
    sum += textureSampleLevel(source, bilinear, in.uv + o * texel, 0.0).rgb * w;
  }
  return vec4f(sum / 16.0 * 0.85, 1.0);
}
