// Rain over the finished frame, at the size of the display: falling, bursting on the ground, and
// breaking on the child, which is what gives them a shape while the paper is still white. The low
// sun behind it turns it to gold.

@group(1) @binding(0) var painted: texture_2d<f32>;
@group(1) @binding(1) var surfaces: texture_2d<f32>;
@group(1) @binding(2) var glosses: texture_2d<f32>;

const WIND = vec3f(1.1, -8.9, 0.5);
// The rain falls in a box that goes along with the camera, and wraps round in it.
const BOX = vec3f(22.0, 13.0, 22.0);
// Drops burst in squares of ground this wide, this many to a side
const SQUARE = 0.34;

struct DropOut {
  @builtin(position) clip: vec4f,
  // How strong it is, and how much of the sun is in it
  @location(0) @interpolate(flat) light: vec2f,
  // Along the stroke, then across it
  @location(1) stroke: vec2f,
  @location(2) depth: f32,
};

fn nothing() -> DropOut {
  var out: DropOut;
  out.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  return out;
}

/** How much a drop shines: most of all with the sun behind it. */
fn sunIn(p: vec3f) -> f32 {
  let toward = saturate(dot(normalize(p - frame.camera.xyz), frame.sun.xyz));
  return 0.10 + 0.90 * toward * toward * toward * mix(0.4, 1.0, frame.detail.z);
}

// One corner of a stroke between two points, as wide as asked in pixels of the display.
fn strokeCorner(a: vec3f, b: vec3f, vertex: u32, width: f32, strength: f32) -> DropOut {
  let ca = frame.steadyViewProjection * vec4f(a, 1.0);
  let cb = frame.steadyViewProjection * vec4f(b, 1.0);
  if (ca.w < 0.15 || cb.w < 0.15) { return nothing(); }
  var out: DropOut;
  let size = frame.display.xy;
  let sa = ca.xy / ca.w * size;
  let sb = cb.xy / cb.w * size;
  let run = sb - sa;
  let along = run / max(length(run), 0.001);
  let side = vec2f(-along.y, along.x) * (f32(vertex >> 1u) * 2.0 - 1.0);
  let end = f32(vertex & 1u);
  let clip = mix(ca, cb, end);
  out.clip = vec4f(clip.xy + side * width / size * clip.w, clip.z, clip.w);
  out.stroke = vec2f(end, f32(vertex >> 1u) * 2.0 - 1.0);
  out.light = vec2f(strength, sunIn(a));
  out.depth = clip.w;
  return out;
}

@vertex
fn fallVertex(@builtin(instance_index) drop: u32, @builtin(vertex_index) vertex: u32) -> DropOut {
  let seed = vec3f(hash1(drop * 3u), hash1(drop * 3u + 1u), hash1(drop * 3u + 2u));
  let corner = frame.camera.xyz - BOX * vec3f(0.5, 0.45, 0.5);
  let moved = seed * BOX + WIND * frame.camera.w * (0.85 + 0.3 * seed.x);
  let p = corner + fract((moved - corner) / BOX) * BOX;
  let away = distance(p, frame.camera.xyz);
  let tail = p - WIND * (0.030 + 0.034 * seed.y);
  let strength = smoothstep(0.7, 2.2, away) * (1.0 - smoothstep(7.0, 10.8, away)) * (0.30 + 0.70 * seed.z * seed.z);
  let width = frame.display.y / 900.0 * clamp(4.8 / away, 0.8, 2.6);
  return strokeCorner(p, tail, vertex, width, strength * mix(0.92, 0.62, 1.0 - frame.painting.y));
}

// Where drops burst on the ground: little ticks thrown up, somewhere new in each square every time.
@vertex
fn burstVertex(@builtin(instance_index) drop: u32, @builtin(vertex_index) vertex: u32) -> DropOut {
  let cell = vec2i(floor(frame.camera.xz / SQUARE)) + vec2i(i32(drop % BURST_SIDE), i32(drop / BURST_SIDE)) - i32(BURST_SIDE / 2u);
  let own = hashCell(cell.x, cell.y);
  let clock = frame.camera.w * (2.3 + own) + own * 31.0;
  let age = fract(clock);
  let throwSeed = u32(own * 16777216.0) + u32(clock) * 7919u;
  let at = (vec2f(cell) + vec2f(hash1(throwSeed), hash1(throwSeed + 1u))) * SQUARE;
  let away = distance(at, frame.camera.xz);
  let reach = f32(BURST_SIDE) * 0.5 * SQUARE;
  if (away > reach || dot(at - frame.camera.xz, facing().xz) < 0.0) { return nothing(); }
  let ground = vec3f(at.x, max(floorAt(at), creekLevel(at)), at.y);
  let turn = hash1(throwSeed + 2u) * TAU;
  let throwOut = vec3f(cos(turn) * 0.35, 1.0, sin(turn) * 0.35);
  let rise = 0.11 * age * (1.6 - age);
  let a = ground + throwOut * rise;
  let b = a + throwOut * 0.024 * (1.0 - age);
  let strength = (1.0 - age) * (1.0 - smoothstep(reach * 0.5, reach, away)) * 0.62;
  return strokeCorner(a, b, vertex, frame.display.y / 900.0 * clamp(4.5 / away, 0.6, 1.2), strength);
}

struct RingOut {
  @builtin(position) clip: vec4f,
  // In metres from where the drop fell
  @location(0) off: vec2f,
  // How high it throws the water, and how far the waves have come
  @location(1) @interpolate(flat) ring: vec2f,
  // From there to the eye, and whether it is the creek
  @location(2) @interpolate(flat) eye: vec4f,
};

/** One drop that keeps falling, somewhere new every time. */
struct Falling {
  age: f32,
  // Since it fell
  seconds: f32,
  // Of this time alone
  seed: u32,
};

fn fallingAt(own: f32, drop: u32) -> Falling {
  let pace = mix(0.95, 1.45, own);
  let clock = frame.camera.w * pace + own * 61.0;
  let age = fract(clock);
  return Falling(age, age / pace, drop * 131u + u32(clock) * 7919u);
}

fn noRing() -> RingOut {
  var out: RingOut;
  out.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  return out;
}

/** How well a ring shows from here. Far off they crowd together, so each fades at a distance of its own. */
fn ringStrength(middle: vec3f, own: f32) -> f32 {
  let reach = RING_SIGHT * mix(0.45, 1.0, fract(own * 91.7));
  return (1.0 - smoothstep(reach * 0.6, reach, distance(middle, frame.camera.xyz)))
    * smoothstep(0.80, 0.97, frame.painting.y);
}

fn ringCorner(middle: vec3f, falling: Falling, strength: f32, isCreek: bool, vertex: u32) -> RingOut {
  // Most drops are small
  let size = hash1(falling.seed + 2u);
  let front = 0.012 + 0.30 * falling.seconds;
  // They sink as they spread, and have gone before the next drop falls
  let high = mix(0.22, 0.50, size * size) * exp(-falling.seconds / 0.5) * sqrt(0.06 / (front + 0.05))
    * smoothstep(-0.06, 0.16, falling.seconds) * (1.0 - smoothstep(0.7, 1.0, falling.age));
  var out: RingOut;
  out.off = (vec2f(f32(vertex & 1u), f32((vertex >> 1u) & 1u)) * 2.0 - 1.0) * (front + 0.012);
  out.clip = frame.steadyViewProjection * vec4f(middle + vec3f(out.off.x, 0.0, out.off.y), 1.0);
  out.ring = vec2f(high * strength, front);
  out.eye = vec4f(frame.camera.xyz - middle, f32(isCreek));
  return out;
}

// Rings where drops land on the creek. Each floats off down the stream with the water it is in.
@vertex
fn creekRingVertex(
  // The middle of a stretch of water and how steep it is, then the way it runs, how long it is and how wide
  @location(0) origin: vec4f,
  @location(1) path: vec4f,
  @builtin(instance_index) stretch: u32,
  @builtin(vertex_index) vertex: u32
) -> RingOut {
  let drop = stretch * DROPS + (vertex >> 2u);
  let own = hash1(drop + 90001u);
  let falling = fallingAt(own, drop);
  let across = hash1(falling.seed) - 0.5;
  // The water is quickest in the middle
  let gone = falling.seconds * CREEK_PACE * (1.0 - 2.8 * across * across);
  let along = (hash1(falling.seed + 1u) - 0.5) * path.z + gone;
  let at = origin.xz + path.xy * along + vec2f(-path.y, path.x) * across * path.w;
  let middle = vec3f(at.x, origin.y + origin.w * along, at.y);
  let strength = ringStrength(middle, own);
  if (strength <= 0.0 || groundAt(at) > middle.y - 0.01) { return noRing(); }
  return ringCorner(middle, falling, strength, true, vertex);
}

// The same on the pools that stand on the paths and the road, as thick and as large. Every square of the
// ground before the eye has a drop, and those that miss the water leave no ring.
@vertex
fn poolRingVertex(@builtin(instance_index) square: u32, @builtin(vertex_index) vertex: u32) -> RingOut {
  let ahead = facing().xz * f32(RING_SIDE) * RING_SQUARE * 0.45;
  let cell = vec2i(floor((frame.camera.xz + ahead) / RING_SQUARE))
    + vec2i(i32(square % RING_SIDE), i32(square / RING_SIDE)) - i32(RING_SIDE / 2u);
  let own = hashCell(cell.x + 4099, cell.y);
  let falling = fallingAt(own, u32(own * 16777216.0));
  let at = (vec2f(cell) + vec2f(hash1(falling.seed), hash1(falling.seed + 1u))) * RING_SQUARE;
  if (dot(at - frame.camera.xz, facing().xz) < -0.5) { return noRing(); }
  let cover = fromEdge(textureSampleLevel(covers, smoothly, mapUv(at), 0.0)).xyz;
  if (max(cover.x, max(cover.y, cover.z)) < -0.45) { return noRing(); }
  let middle = vec3f(at.x, groundAt(at), at.y);
  let strength = ringStrength(middle, own);
  if (strength <= 0.0 || poolAt(cover, cloudy(at * BROAD), cloudy(at * MID + 57.0)) < 0.4) { return noRing(); }
  return ringCorner(middle, falling, strength, false, vertex);
}

/** How much of a pixel is the water that a ring is in, and not what stands in it or before it. */
fn waterUnder(pixel: vec2i, eye: vec4f, away: f32) -> f32 {
  let surface = textureLoad(surfaces, pixel, 0);
  if (eye.w > 0.5) { return step(abs(surface.z - CREEK_ID), 0.06); }
  // A pool is as smooth as a mirror, and what is damp round it is not. What is seen has to be as low as
  // the water, for a car shines as well.
  let gloss = textureLoad(glosses, pixel, 0).rg;
  let high = eye.y * (1.0 - surface.w / away);
  return smoothstep(0.42, 0.62, gloss.r) * step(0.5, gloss.g) * step(abs(high), 0.07);
}

/**
 * How steep the water is, outward from where a drop fell, then how far up its waves it is, from a trough at
 * -1 to a crest at 1. The finest waves run in front and longer ones come after them. Those too fine for the
 * pixels they are seen in leave nothing.
 */
fn rippleAt(r: f32, front: f32, pixel: f32) -> vec2f {
  let behind = max(front - r, 0.0);
  let lead = smoothstep(-0.012, 0.004, front - r) * smoothstep(0.0, 0.010, r);
  let finest = 0.022 + 0.045 * front;
  let stretch = 7.0;
  let long = finest * (1.0 + stretch * behind);
  let phase = TAU * log(1.0 + stretch * behind) / (stretch * finest);
  let blur = 1.6 * pixel / long;
  return lead * exp(-behind / (0.022 + 0.20 * front)) * exp(-blur * blur) * vec2f(sin(phase), cos(phase));
}

/** How much of the light water throws back, by how squarely it is looked at. */
fn mirrored(square: f32) -> f32 {
  return 0.03 + 0.97 * pow(1.0 - saturate(square), 5.0);
}

/** As the display wants it. The paint is kept in light, and the last pass encodes it the same way. */
fn encoded(color: vec3f) -> vec3f {
  return select(1.055 * pow(color, vec3f(1.0 / 2.4)) - 0.055, 12.92 * color, color < vec3f(0.0031308));
}

@fragment
fn ringFragment(in: RingOut) -> @location(0) vec4f {
  let r = length(in.off);
  let pixel = length(vec2f(dpdx(r), dpdy(r)));
  let size = vec2f(textureDimensions(surfaces));
  let uv = in.clip.xy / frame.display.xy;
  let water = waterUnder(vec2i(uv * size), in.eye, 1.0 / in.clip.w);
  if (water <= 0.0) { discard; }
  let wave = rippleAt(r, in.ring.y, pixel) * in.ring.x;
  let slope = in.off / max(r, 0.0001) * wave.x;
  let n = normalize(vec3f(-slope.x, 1.0, -slope.y));
  let toEye = normalize(in.eye.xyz - vec3f(in.off.x, 0.0, in.off.y));

  // Tilted, it shows what flat water shows somewhere else on the screen, if there is water there
  var ray = reflect(-toEye, n);
  ray.y = max(ray.y, 0.02);
  let there = frame.steadyViewProjection * vec4f(ray.x, -ray.y, ray.z, 0.0);
  let shifted = there.xy / max(there.w, 0.01) * vec2f(0.5, -0.5) + 0.5;
  let here = textureSampleLevel(painted, smoothly, uv, 0.0).rgb;
  // What lies under the water stays where it is. Only what the water mirrors goes with it.
  let square = mirrored(toEye.y);
  var shown = here;
  let from_ = vec2i(shifted * size);
  if (there.w > 0.01 && all(shifted > vec2f(0.0)) && all(shifted < vec2f(1.0))) {
    let surface = textureLoad(surfaces, from_, 0);
    let isWater = select(textureLoad(glosses, from_, 0).r > 0.55, abs(surface.z - CREEK_ID) < 0.06, in.eye.w > 0.5);
    if (isWater) { shown = mix(here, textureSampleLevel(painted, smoothly, shifted, 0.0).rgb, saturate(0.2 + 1.6 * square)); }
  }
  // It throws back more of the light the more it leans away, and lets one see into it where it leans
  // toward the eye. High enough up there is only sky.
  let sky = develop(mix(clearSky(ray) + sunburst(ray), vec3f(0.50, 0.47, 0.58), 0.45));
  let light = mix(shown * 1.5, sky, smoothstep(0.18, 0.55, ray.y));
  let more = mirrored(dot(n, toEye)) - square;
  // Each crest gathers light on the bottom, and each trough spreads it. The far side shows the most of it.
  let far = dot(in.off, -normalize(in.eye.xz)) / max(r, 0.0001);
  let gathered = (shown + 0.03) * wave.y * select(3.2, 6.5, wave.y > 0.0) * (1.0 + 0.4 * far);
  let color = shown + gathered + (light * 1.5 - shown * 0.5) * more * 2.0;
  return vec4f(encoded(saturate(color)), saturate(length(wave) * 30.0) * water);
}

// Where it breaks on the child, thrown off the top of whatever it hit.
@vertex
fn sprayVertex(@builtin(instance_index) drop: u32, @builtin(vertex_index) vertex: u32) -> DropOut {
  let offset = hash1(drop + 7000u);
  let clock = frame.camera.w * (3.1 + offset) + offset * 53.0;
  let age = fract(clock);
  let throwSeed = drop * 131u + u32(clock) * 7919u;
  // The hood takes the most of it
  let pick = hash1(throwSeed);
  let ball = frame.rained[select(1u + u32(hash1(throwSeed + 1u) * f32(RAINED - 1)), 0u, pick < 0.42)];
  let round = hash1(throwSeed + 2u) * TAU;
  let up = 0.12 + 0.88 * hash1(throwSeed + 3u);
  let level = sqrt(1.0 - up * up);
  let out = vec3f(cos(round) * level, up, sin(round) * level);
  let velocity = out * (0.45 + 0.5 * hash1(throwSeed + 4u)) + vec3f(0.12, 0.55, 0.0);
  let t = age * 0.24;
  let a = ball.xyz + out * ball.w + velocity * t - vec3f(0.0, 4.9 * t * t, 0.0);
  let b = a + (velocity - vec3f(0.0, 9.8 * t, 0.0)) * 0.017;
  return strokeCorner(a, b, vertex, frame.display.y / 900.0 * 0.95, (1.0 - age) * 0.85);
}

@fragment
fn dropFragment(in: DropOut) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(surfaces));
  let at = vec2i(in.clip.xy / frame.display.xy * size);
  // Hidden behind whatever is nearer
  if (textureLoad(surfaces, at, 0).w < in.depth - 0.04) { discard; }
  let below = textureLoad(painted, at, 0).rgb;
  let taper = smoothstep(0.0, 0.25, in.stroke.x) * smoothstep(1.0, 0.55, in.stroke.x)
    * (1.0 - in.stroke.y * in.stroke.y * 0.6);
  // Blue pencil on white paper, and light scratched out of the paint
  let onPaper = smoothstep(0.55, 0.85, luminance(below)) * (1.0 - smoothstep(0.55, 0.95, frame.painting.y));
  let shining = mix(vec3f(0.62, 0.70, 0.84), vec3f(1.0, 0.88, 0.62), saturate(in.light.y * 1.3));
  let color = mix(shining, vec3f(0.43, 0.51, 0.64), onPaper);
  let strength = in.light.x * mix(mix(0.50, 1.10, in.light.y), 0.8, onPaper);
  return vec4f(color, saturate(strength * taper));
}
