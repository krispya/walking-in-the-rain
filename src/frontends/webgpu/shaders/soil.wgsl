// What the ground gives back of the light that falls on it: its color, and how much of the sun gets
// down to it past the trees and the houses. Drawn once from above, a pixel for every metre, and then
// spread wider and wider. See soil.ts, and offGround for how it is read.

@vertex
fn soilVertex(@builtin(vertex_index) vertex: u32) -> ScreenOut {
  return cornerOfScreen(vertex);
}

@fragment
fn soilFragment(in: ScreenOut) -> @location(0) vec4f {
  var sum = vec4f(0.0);
  for (var i = 0; i < 4; i++) {
    sum += soilAt(AREA.xy + in.clip.xy + (vec2f(f32(i & 1), f32(i >> 1)) - 0.5) * 0.5);
  }
  return sum / 4.0;
}

fn soilAt(p: vec2f) -> vec4f {
  let at = vec3f(p.x, groundAt(p), p.y);
  let up = vec3f(0.0, 1.0, 0.0);
  let uv = mapUv(p);
  let cover = fromEdge(textureSampleLevel(covers, smoothly, uv, 0.0));
  let damp = textureSampleLevel(damps, smoothly, uv, 0.0).rgb;
  var color = layGround(at, up, 1000.0, 0.25).color;
  // Where grass stands, light meets the blades and not the earth under them. In step with standAt.
  let patches = patchesAt(p);
  let grown = smoothstep(0.1, 0.6, swardAt(patches, cover.x, damp))
    * smoothstep(0.05, -0.15, max(cover.x, max(cover.y, cover.z)))
    * smoothstep(0.6, -0.4, cover.w) * (1.0 - 0.6 * damp.g);
  let wild = 1.0 - smoothstep(0.30, 0.62, damp.r + (patches.x - 0.5) * 0.17);
  color = mix(color, grassColor(0.7, 0.5, wild, 0.0), 0.9 * grown);
  // Next to nothing comes back up out of the creek but the sky
  color = mix(color, vec3f(0.06, 0.085, 0.095), smoothstep(0.0, 0.25, creekLevel(p) - at.y));
  // The trees keep off some of the sky as well
  color *= 1.0 - 0.42 * damp.g;

  let q = frame.sunViews[1] * vec4f(at + up * 0.15, 1.0);
  let sun = textureSampleCompareLevel(shades, shadeSampler, q.xy * vec2f(0.5, -0.5) + 0.5, 0, q.z - 0.0006);
  return vec4f(color, sun);
}
