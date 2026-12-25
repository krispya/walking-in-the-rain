// Light that streams past whatever stands between the eye and the sun. It is as soft as the glow it is
// taken from, and goes in with it.

@group(1) @binding(0) var glows: texture_2d<f32>;
@group(1) @binding(1) var bilinear: sampler;

@vertex
fn beamsVertex(@builtin(vertex_index) vertex: u32) -> ScreenOut {
  return cornerOfScreen(vertex);
}

@fragment
fn beamsFragment(in: ScreenOut) -> @location(0) vec4f {
  let sun = frame.steadyViewProjection * vec4f(frame.sun.xyz, 0.0);
  let front = smoothstep(0.1, 0.7, dot(facing(), frame.sun.xyz));
  if (front <= 0.0) { return vec4f(0.0); }
  let at = sun.xy / max(sun.w, 0.001) * vec2f(0.5, -0.5) + 0.5;
  let run = (at - in.uv) * 0.75;
  var sum = vec3f(0.0);
  for (var i = 0; i < 14; i++) {
    let t = (f32(i) + 0.5) / 14.0;
    let q = in.uv + run * t;
    let within = step(0.0, min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y)));
    sum += textureSampleLevel(glows, bilinear, q, 0.0).rgb * (1.0 - t * 0.6) * within;
  }
  // Next to the glow, there is nearly twice as much of it
  return vec4f(sum / 14.0 * front * front * 1.88, 0.0);
}
