// What is too far off to walk to: the hills round Livermore as they stand, and rain clouds with the sun
// coming in under them.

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

/** The height of the hills, as the tangent of the angle over the horizon, by how far round it is. */
fn skylineAt(turn: f32) -> f32 {
  let wide = i32(textureDimensions(skyline).x);
  let x = turn * f32(wide) - 0.5;
  let i = i32(floor(x)) + wide;
  let a = textureLoad(skyline, vec2i(i % wide, 0), 0).r;
  let b = textureLoad(skyline, vec2i((i + 1) % wide, 0), 0).r;
  return mix(a, b, fract(x));
}

struct Hill {
  color: vec3f,
  // In kilometers
  away: f32,
};

/** The color of the air at the foot of the sky, by how near the sun it is. */
fn hazeAt(near: f32) -> vec3f {
  return mix(srgb(0.58, 0.65, 0.79), vec3f(1.35, 0.80, 0.44), pow(near, 2.2));
}

/** How high the trees of the town stand in front of the hills, by how far round it is. */
fn treetopsAt(turn: f32) -> f32 {
  let groves = noise(vec2f(turn * 110.0, 3.0));
  let crowns = noise(vec2f(turn * 620.0, 8.0));
  let twigs = noise(vec2f(turn * 2900.0, 5.0));
  return 0.004 + 0.015 * groves * groves + 0.009 * sqrt(crowns) * (0.4 + groves) + 0.0022 * twigs;
}

/**
 * The hills at a point under the skyline: gold grass, a few dark oaks, and all the air in front. Their
 * shape is in the light on them, from the picture that scripts/place/hills.py takes.
 */
fn hillAt(turn: f32, up: f32, top: f32, near: f32) -> Hill {
  let size = vec2f(textureDimensions(slopes));
  let row = clamp(1.0 - up / max(top, 0.0001), 0.5 / size.y, 1.0 - 0.5 / size.y);
  let at = vec2f(turn, row);
  let slope = textureSampleLevel(slopes, smoothly, at, 0.0);
  let away = exp2(slope.g * 6.3);

  // Holes in the clouds let the sun onto one hill and then the next
  let time = frame.camera.w;
  let open = noise(vec2f(turn * 40.0 + time * 0.02, slope.g * 9.0 - time * 0.013));
  let sun = saturate((slope.r - 0.22) / 0.72) * mix(0.72, 1.12, smoothstep(0.3, 0.6, open));
  // Round, with the edge of a brush here and there
  let lit = saturate(0.6 * sun + 0.2 * smoothstep(0.22, 0.34, sun) + 0.2 * smoothstep(0.50, 0.62, sun));

  // The first rains have brought up some green in the low ground
  let green = saturate(slope.a * 0.9 + noise(vec2f(turn * 60.0, up * 40.0)) * 0.7 - 0.4 + 0.3 * smoothstep(9.0, 30.0, away));
  // The hollows see less of the sky
  let shade = mix(srgb(0.42, 0.36, 0.44), srgb(0.34, 0.39, 0.44), green) * mix(0.50, 1.10, smoothstep(0.0, 0.3, slope.r));
  var color = mix(shade, mix(srgb(1.0, 0.79, 0.47), srgb(0.88, 0.77, 0.45), green), lit);
  // and the tops are the first that the sun gets to
  color += vec3f(0.32, 0.19, 0.05) * smoothstep(0.72, 1.0, lit) * smoothstep(0.55, 0.1, slope.a);

  // An oak is light on the side that is up and toward the sun, and throws a shadow to the other
  let toward = vec2f(1.1e-3 / TAU, -1.4e-3 / max(top, 0.0001));
  let behind = textureSampleLevel(slopes, smoothly, at + toward, 0.0).b;
  let thrower = textureSampleLevel(slopes, smoothly, at + toward * vec2f(1.6, 0.4), 0.0).b;
  color *= 1.0 - 0.35 * lit * smoothstep(0.42, 0.60, thrower);
  let crown = mix(srgb(0.17, 0.25, 0.28), srgb(0.50, 0.52, 0.24), (0.25 + 0.75 * lit) * smoothstep(0.02, 0.14, slope.b - behind));
  color = mix(color, crown, smoothstep(0.44, 0.56, slope.b));

  // The rain in the air takes the color out of them, the more the further off, and mist lies between them
  let air = hazeAt(near);
  let mist = 0.62 * smoothstep(0.35, 1.0, slope.a);
  let clear = exp(-away / mix(62.0, 15.0, near)) * (1.0 - mist);
  color = mix(air, color, clear);
  return Hill(color, away);
}

@fragment
fn skyFragment(in: SkyOut) -> SceneOut {
  let far = frame.inverseViewProjection * vec4f(in.ndc, 1.0, 1.0);
  let dir = normalize(far.xyz / far.w - frame.camera.xyz);
  // How far round it is, clockwise from a little east of north, where there is no seeing past the trees
  let turn = fract(atan2(dir.z, dir.x) / TAU + 1.0 / 6.0);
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
  // They stop short of the hills, and leave a strip of bare, bright sky for those to stand against
  let strip = smoothstep(0.17, 0.07, dir.y + 0.06 * (bank - 0.5));
  color = mix(color, mix(vec3f(0.74, 0.86, 1.02), vec3f(1.6, 1.02, 0.60), pow(near, 1.6)), strip * 0.8);
  var id = 40.0;
  var away = 820.0;

  let top = skylineAt(turn);
  let hill = smoothstep(0.0, pixel, top - up);
  if (hill > 0.0) {
    let seen = hillAt(turn, up, top, near);
    color = mix(color, seen.color, hill);
    // Far enough apart for a line to be drawn round each hill, but not down the length of it
    let steps = log2(seen.away);
    id = mix(id, 10.0 + steps * 4.0, hill);
    away = mix(away, 400.0 + steps * 50.0, hill);
  }

  // Between here and there is the rest of the town, of which nobody sees more than the trees
  let treetops = treetopsAt(turn);
  let town = smoothstep(0.0, pixel, treetops - up);
  if (town > 0.0) {
    // Rounded, and in no rows
    let at = vec2f(turn * TAU, up) * 210.0;
    let slanted = vec2f(at.x * 0.8 - at.y * 0.6, at.x * 0.6 + at.y * 0.8);
    let crown = 0.65 * noise(slanted) + 0.35 * noise(vec2f(at.x * 0.6 + at.y * 1.9, at.y * 0.6 - at.x * 1.9) + 17.0);
    let sunny = smoothstep(0.50, 0.58, crown + 0.5 * smoothstep(0.012, 0.0, treetops - up) - 0.2);
    let leaves = mix(srgb(0.27, 0.35, 0.40), srgb(0.47, 0.52, 0.39), sunny);
    color = mix(color, mix(leaves, hazeAt(near), 0.34 + 0.45 * smoothstep(0.008, -0.004, up)), town);
    id = mix(id, 6.0, town);
    away = mix(away, 390.0, town);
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
