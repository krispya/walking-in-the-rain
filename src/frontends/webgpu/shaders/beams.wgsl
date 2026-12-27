// Light that streams past whatever stands between the eye and the sun. It is as soft as the glow it is
// taken from, and goes in with it.

@group(1) @binding(0) var glows: texture_2d<f32>;
@group(1) @binding(1) var bilinear: sampler;

@vertex
fn beamsVertex(@builtin(vertex_index) vertex: u32) -> ScreenOut {
  return cornerOfScreen(vertex);
}

/** Looks taken on the way to the sun. */
const LOOKS = 20;

@fragment
fn beamsFragment(in: ScreenOut) -> @location(0) vec4f {
  let sun = frame.steadyViewProjection * vec4f(frame.sun.xyz, 0.0);
  let front = smoothstep(0.1, 0.7, dot(facing(), frame.sun.xyz));
  if (front <= 0.0) { return vec4f(0.0); }
  let at = sun.xy / max(sun.w, 0.001) * vec2f(0.5, -0.5) + 0.5;
  let run = (at - in.uv) * 0.75;
  // Each point starts a little further along than the next, or the looks would show as steps
  let start = fract(52.9829189 * fract(dot(in.clip.xy, vec2f(0.06711056, 0.00583715))));
  var sum = vec3f(0.0);
  for (var i = 0; i < LOOKS; i++) {
    let t = (f32(i) + start) / f32(LOOKS);
    let q = in.uv + run * t;
    // Past the edge of the picture it is as bright as at the edge, and less and less sure to be
    let seen = clamp(q, vec2f(0.004), vec2f(0.996));
    let past = length(q - seen);
    sum += textureSampleLevel(glows, bilinear, seen, 0.0).rgb * (1.0 - t * 0.6) * exp(-past * 9.0);
  }
  // The clouds let it through in some places and not in others, so it comes in shafts that fan out from
  // the sun, and slowly change
  let from_ = (in.uv - at) * vec2f(frame.viewport.x / frame.viewport.y, 1.0);
  let way = from_ / max(length(from_), 0.0001);
  let time = frame.camera.w;
  let gaps = 0.6 * noise(way * 4.2 + time * 0.017 + 20.0) + 0.4 * noise(way * 10.0 - time * 0.027 + 50.0);
  // More of it falls to the ground than shows against the sky
  let shafts = mix(0.28, 1.7, smoothstep(0.34, 0.66, gaps)) * mix(0.27, 1.15, smoothstep(-0.35, 0.45, way.y));
  let strength = mix(0.8, shafts, smoothstep(0.02, 0.20, length(from_)));
  return vec4f(sum / f32(LOOKS) * front * front * strength * vec3f(2.45, 1.93, 1.33), 0.0);
}
