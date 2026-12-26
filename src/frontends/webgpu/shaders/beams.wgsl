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
  // Next to the glow, there is nearly twice as much of it
  return vec4f(sum / f32(LOOKS) * front * front * 1.88, 0.0);
}
