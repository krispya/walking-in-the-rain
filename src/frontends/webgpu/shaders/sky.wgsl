// What is too far off to walk to: the hills round the valley, and rain clouds with the sun coming
// in under them.

struct SkyOut {
  @builtin(position) clip: vec4f,
  @location(0) ndc: vec2f,
};

@vertex
fn skyVertex(@builtin(vertex_index) vertex: u32) -> SkyOut {
  var out: SkyOut;
  let corner = vec2f(f32((vertex << 1u) & 2u), f32(vertex & 2u));
  out.ndc = corner * 2.0 - 1.0;
  out.clip = vec4f(out.ndc, 1.0, 1.0);
  return out;
}

// A point on a cylinder round the eye, so that nothing painted on it has a seam.
fn around(toward: vec2f, wide: f32, up: f32) -> vec3f {
  return vec3f(toward.x * wide, up, toward.y * wide);
}

// Round on top with creases in between, at every size.
fn heaps(p: vec2f) -> f32 {
  let bent = p + 0.35 * vec2f(noise(p * 1.3 + 3.0), noise(p * 1.3 + 41.0));
  var sum = 0.0;
  var share = 0.5;
  var q = bent;
  for (var i = 0; i < 5; i++) {
    let n = noise(q);
    sum += share * mix(n, abs(2.0 * n - 1.0), select(0.55, 0.0, i == 0));
    q = vec2f(q.x * 1.68 - q.y * 1.27, q.x * 1.27 + q.y * 1.68) + 11.0;
    share *= 0.52;
  }
  return sum;
}

// The height of a line of hills, as the tangent of the angle above the horizon.
fn ridge(toward: vec2f, seed: f32, tall: f32) -> f32 {
  let rolling = noise3(around(toward, 2.1, seed)) + 0.45 * noise3(around(toward, 5.6, seed + 7.0));
  return tall * (0.25 + 0.62 * rolling + 0.05 * noise3(around(toward, 27.0, seed + 3.0)));
}

@fragment
fn skyFragment(in: SkyOut) -> SceneOut {
  let far = frame.inverseViewProjection * vec4f(in.ndc, 1.0, 1.0);
  let dir = normalize(far.xyz / far.w - frame.camera.xyz);
  let toward = dir.xz / max(length(dir.xz), 0.001);
  let up = dir.y / max(length(dir.xz), 0.001);
  let pixel = max(fwidth(up), 0.0008);
  let time = frame.camera.w;
  let toSun = frame.sun.xyz;
  let near = saturate(dot(dir, toSun));

  var color = clearSky(dir);

  // Clouds in heaps, dark under and lit along the side that is toward the sun. They hang on a flat
  // ceiling, so they crowd together further off.
  let high = dir.xz / (max(dir.y, 0.0) + 0.17);
  let drift = vec2f(time * 0.006, time * 0.003);
  let heap = heaps(high * 0.95 + drift);
  let toLight = heap - heaps(high * 0.95 + drift + normalize(toSun.xz) * 0.13);
  let bank = noise(high * 0.42 + 7.0 + drift * 0.5);
  let cover = smoothstep(0.40, 0.47, heap * 0.72 + bank * 0.36 - 0.20 * pow(near, 5.0));
  let deep = smoothstep(0.42, 0.72, heap);
  let belly = mix(mix(srgb(0.60, 0.63, 0.72), srgb(0.38, 0.43, 0.55), deep), srgb(0.76, 0.56, 0.50), pow(near, 2.0));
  let crown = mix(srgb(0.80, 0.78, 0.84), vec3f(1.65, 1.02, 0.60), pow(near, 1.5));
  // In two flat tones and a rim, as if laid on with a wide brush
  let light = 0.5 * smoothstep(0.0, 0.03, toLight) + 0.5 * smoothstep(0.06, 0.10, toLight);
  var cloud = mix(belly, crown, light);
  cloud += vec3f(1.5, 0.90, 0.42) * smoothstep(0.0, 0.5, cover) * smoothstep(1.0, 0.5, cover) * pow(near, 4.0);
  color = mix(color, cloud, cover * 0.97);
  var id = 40.0;
  var away = 820.0;

  // The hills to the south and east of the valley, gold and dotted with oaks
  var hills = array<vec4f, 3>(
    vec4f(srgb(0.44, 0.50, 0.66), 720.0),
    vec4f(srgb(0.55, 0.53, 0.55), 560.0),
    vec4f(srgb(0.60, 0.51, 0.38), 420.0));
  var talls = array<f32, 3>(0.17, 0.115, 0.066);
  for (var i = 0; i < 3; i++) {
    let layer = f32(i);
    let edge = ridge(toward, 3.0 + layer * 11.0, talls[i]);
    let hill = smoothstep(0.0, pixel, edge - up);
    let fold = noise3(around(toward, 13.0, up * 30.0 + layer * 5.0));
    var slope = hills[i].rgb * mix(0.86, 1.1, smoothstep(0.4, 0.55, fold));
    if (i > 0) {
      let grove = noise3(around(toward, 130.0, up * 150.0 + layer * 31.0));
      let sparse = noise3(around(toward, 11.0, up * 22.0 + 3.0));
      slope = mix(slope, slope * vec3f(0.55, 0.66, 0.62), smoothstep(0.60, 0.66, grove * 0.66 + sparse * 0.4));
    }
    slope = mix(slope, vec3f(1.35, 0.90, 0.50), pow(near, 3.0) * 0.62);
    color = mix(color, slope, hill);
    id = mix(id, 30.0 + layer * 3.0, hill);
    away = mix(away, hills[i].w, hill);
  }

  let world = frame.camera.xyz + dir * away;
  let old = frame.previousViewProjection * vec4f(world, 1.0);
  var out: SceneOut;
  out.color = vec4f(color, 0.0);
  out.surface = vec4f(0.0, 0.0, id, away * max(dot(dir, facing()), 0.01));
  out.velocity = motionVector(in.clip.xy, old);
  out.gloss = vec2f(0.0);
  return out;
}
