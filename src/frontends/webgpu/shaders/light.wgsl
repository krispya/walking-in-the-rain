// What light there is: a low sun that has come out under the clouds while it still rains. It falls
// in flat bands with a brushed edge, over a cool shade that is never black.

struct SceneOut {
  // The light that leaves it, and how wet the ground is, which shows even on bare paper
  @location(0) color: vec4f,
  // The normal in x and z, which thing this is, and how far in front of the eye
  @location(1) surface: vec4f,
  // How far this pixel moved since the last frame, as a fraction of the screen with y down
  @location(2) velocity: vec2f,
  // How much like a mirror it is
  @location(3) gloss: vec2f,
};

@group(1) @binding(0) var shades: texture_depth_2d_array;
@group(1) @binding(1) var shadeSampler: sampler_comparison;
// The light that the world throws on the child from each of six ways, in step with bounce.wgsl
@group(1) @binding(2) var bounces: texture_2d<f32>;
// Sprigs of leaves drawn beforehand
@group(1) @binding(3) var sprigs: texture_2d_array<f32>;
// The color of the ground, and how much of the sun gets down to it. See soil.wgsl.
@group(1) @binding(4) var soils: texture_2d<f32>;

// Numbers for the things that lines are drawn between. The child is far from the rest, so that a
// pixel shared with the background still says how much of it is the child.
const CHILD_ID = 100.0;

const SUNLIGHT = vec3f(3.05, 2.02, 1.02);
const SKYLIGHT = vec3f(0.56, 0.68, 0.94);
// What the ground gives back of a sun this low, and what comes from the side, off whatever grows about
const GROUND_SUN = SUNLIGHT * 0.6;
const SIDELIGHT = vec3f(0.19, 0.20, 0.17);
// The planks of the footbridge, with the shadows of its rails on them
const PLANKS = vec4f(0.15, 0.105, 0.072, 0.55);

fn motionVector(pixel: vec2f, old: vec4f) -> vec2f {
  let before = old.xy / max(old.w, 0.001) * vec2f(0.5, -0.5) + 0.5;
  let now = (pixel + frame.display.zw) / frame.viewport.xy;
  return select(vec2f(0.0), now - before, old.w > 0.0);
}

fn shadeIn(view: u32, p: vec3f, bias: f32, reads: i32) -> f32 {
  let q = frame.sunViews[view] * vec4f(p, 1.0);
  let uv = q.xy * vec2f(0.5, -0.5) + 0.5;
  let texel = 1.0 / SHADE_SIZE;
  var sum = 0.0;
  for (var i = 0; i < reads; i++) {
    let o = select(vec2f(0.0), vec2f(f32(i & 1), f32(i >> 1)) - 0.5, reads > 1);
    sum += textureSampleCompareLevel(shades, shadeSampler, uv + o * texel * 1.3, view, q.z - bias);
  }
  return sum / f32(reads);
}

/** How much of the sun gets to a point, from 0 to 1. */
fn sunAt(p: vec3f, n: vec3f) -> f32 {
  return sunRead(p + n * 0.03, p + n * 0.12, 4);
}

/**
 * The same on a leaf. It is lit by the way its crown faces, not its own, so it can only get clear of
 * its own shadow towards the sun. Too little of one shows on a phone for the edge of a shadow to be
 * soft on it.
 */
fn sunOnLeaf(p: vec3f) -> f32 {
  return sunRead(p + frame.sun.xyz * 0.07, p + frame.sun.xyz * 0.30, select(4, 1, SAMPLES == 1u));
}

/** From a point a little off the surface, and one further off it for the wider and coarser view. */
fn sunRead(p: vec3f, wide: vec3f, reads: i32) -> f32 {
  // Some of it still comes through when a cloud is over the sun
  return shadeRead(p, wide, reads) * mix(0.30, 1.0, frame.detail.z);
}

fn shadeRead(p: vec3f, wide: vec3f, reads: i32) -> f32 {
  let q = abs((frame.sunViews[0] * vec4f(p, 1.0)).xy);
  // The two are drawn with more and with less, so one goes over into the other a little at a time
  let far = smoothstep(0.78, 0.98, max(q.x, q.y));
  if (far <= 0.0) { return shadeIn(0u, p, 0.00012, reads); }
  let r = abs((frame.sunViews[1] * vec4f(wide, 1.0)).xy);
  let sun = mix(shadeIn(1u, wide, 0.0006, reads), 0.75, smoothstep(0.80, 0.98, max(r.x, r.y)));
  if (far >= 1.0) { return sun; }
  return mix(shadeIn(0u, p, 0.00012, reads), sun, far);
}

/**
 * How much of the sky the child keeps off the ground, from 0 to 1, for them to stand on it where no
 * sun gets through. It is darkest under each boot, and lets go as that lifts. The rest is a soft
 * smear away from the bright side of the sky.
 */
fn underChild(p: vec3f) -> f32 {
  let from_ = p.xz - frame.child.xz;
  if (dot(from_, from_) > 6.0) { return 0.0; }
  let run = -normalize(frame.sun.xz) * 1.15;
  let t = saturate(dot(from_, run) / dot(run, run));
  let wide = mix(0.20, 0.42, t);
  let off = length(from_ - run * t) / wide;
  var light = 1.0 - 0.72 * (1.0 - t) * exp(-off * off);
  // The last two of the balls are the boots
  for (var i = RAINED - 2u; i < RAINED; i++) {
    let boot = frame.rained[i];
    let lift = max(boot.y - boot.w - p.y, 0.0);
    let close = length(p.xz - boot.xz) / (0.105 + lift * 0.8);
    light *= 1.0 - 0.75 * exp(-close * close) / (1.0 + lift * 9.0);
  }
  return 1.0 - light;
}

/** How much of the sky a car keeps off the road under it and close about it, from 0 to 1. */
fn underCar(p: vec3f) -> f32 {
  var under = 0.0;
  for (var i = 0u; i < STANDING; i++) {
    let car = frame.standing[i];
    let from_ = p - car.xyz;
    if (dot(from_, from_) > 14.0) { continue; }
    let q = abs(spun(from_, -car.w).xz) - CAR_HALF + 0.22;
    let out_ = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0);
    under = max(under, 0.86 * smoothstep(0.42, -0.22, out_));
  }
  return under;
}

/** Two steps of light where it turns away from the sun. Wander roughens the edge of each. */
fn banded(light: f32, wander: f32) -> f32 {
  let l = light + (wander - 0.5) * 0.16;
  return 0.56 * smoothstep(0.03, 0.11, l) + 0.44 * smoothstep(0.40, 0.50, l);
}

struct Lit {
  color: vec3f,
  n: vec3f,
  // How open it is to the sky, and how much sun reaches it
  open: f32,
  sun: f32,
  // How much light comes through it from behind
  thin: f32,
  wander: f32,
};

fn lightUp(p: vec3f, it: Lit) -> vec3f {
  return lightWith(p, it, mix(offGround(p, it.n), SKYLIGHT, it.n.y * 0.5 + 0.5) * mix(0.36, 1.0, it.open));
}

/**
 * What comes up off the ground to a surface that faces n: green over grass, gold over a sunny path and
 * next to nothing in the shade. The further up it is, the wider the patch of ground that it has it from.
 */
fn offGround(p: vec3f, n: vec3f) -> vec3f {
  // What lies flat gets none of it to speak of, and that is most of the picture
  if (n.y > 0.92) { return SIDELIGHT; }
  var high = max(p.y - groundAt(p.xz), 0.0);
  let out_ = p.xz + n.xz * min(0.4 + 0.7 * high, 12.0);
  var soil = textureSampleLevel(soils, smoothly, mapUv(out_), log2(max(1.5 * high, 1.0)));
  // Over the footbridge it is the planks
  let run = DECK_B.xz - DECK_A.xz;
  let t = dot(p.xz - DECK_A.xz, run) / dot(run, run);
  if (abs(t - 0.5) < 0.5 && distance(p.xz, DECK_A.xz + run * t) < DECK_HALF + 0.3 && p.y > mix(DECK_A.y, DECK_B.y, t) - 0.05) {
    soil = PLANKS;
  }
  // and the most of it at the foot, for things to be seen to stand where they do
  let much = 1.25 + 0.95 * exp(-high * 0.9);
  return SIDELIGHT + soil.rgb * (SKYLIGHT + GROUND_SUN * soil.a * mix(0.30, 1.0, frame.detail.z)) * much;
}

/** What comes to the child from the world about them, on a surface that faces n. */
fn bounced(n: vec3f) -> vec3f {
  let share = n * n;
  let ways = select(vec3i(0, 2, 4), vec3i(1, 3, 5), n < vec3f(0.0));
  return textureLoad(bounces, vec2i(ways.x, 0), 0).rgb * share.x
    + textureLoad(bounces, vec2i(ways.y, 0), 0).rgb * share.y
    + textureLoad(bounces, vec2i(ways.z, 0), 0).rgb * share.z;
}

/** The light of the sun, and with it whatever comes from everywhere else. */
fn lightWith(p: vec3f, it: Lit, sky: vec3f) -> vec3f {
  let toSun = frame.sun.xyz;
  let toEye = normalize(frame.camera.xyz - p);
  let direct = banded(dot(it.n, toSun), it.wander) * it.sun;
  // Leaves and blades of grass glow with the sun behind them
  let against = saturate(dot(-toEye, toSun));
  let through = it.thin * it.sun * (0.28 + 1.1 * against * against * against);
  let glowing = mix(it.color, it.color * it.color * 1.7 + it.color * 0.25, 0.6);
  // and then more of the light is the sky's
  return it.color * (sky * mix(1.16, 1.0, frame.detail.z) + SUNLIGHT * direct) + glowing * SUNLIGHT * through;
}

fn haze(color: vec3f, p: vec3f) -> vec3f {
  let air = airTo(p);
  return color * (1.0 - air.a) + air.rgb;
}

// One of the sun's views, or the eye's, whichever this pipeline draws
override VIEW: u32 = 0u;

fn project(p: vec3f) -> vec4f {
  if (VIEW == 1u) { return frame.sunViews[0] * vec4f(p, 1.0); }
  if (VIEW == 2u) { return frame.sunViews[1] * vec4f(p, 1.0); }
  return frame.viewProjection * vec4f(p, 1.0);
}
