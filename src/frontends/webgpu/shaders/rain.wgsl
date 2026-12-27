// Rain over the finished frame, at the size of the display: falling, bursting on the ground, and
// breaking on the child, which is what gives them a shape while the paper is still white. The low
// sun behind it turns it to gold.

@group(1) @binding(0) var painted: texture_2d<f32>;
@group(1) @binding(1) var surfaces: texture_2d<f32>;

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
  // Its age from 0 to 1, how wide it gets, how strong it is, and how much of the sun is in it
  @location(1) @interpolate(flat) ring: vec4f,
  // The way to the eye along the water
  @location(2) @interpolate(flat) toEye: vec2f,
};

// Rings where drops land on the creek. Each floats off down the stream with the water it is in.
@vertex
fn ringVertex(
  // The middle of a stretch of water and how steep it is, then the way it runs, how long it is and how wide
  @location(0) origin: vec4f,
  @location(1) path: vec4f,
  @builtin(instance_index) stretch: u32,
  @builtin(vertex_index) vertex: u32
) -> RingOut {
  let drop = stretch * DROPS + (vertex >> 2u);
  let own = hash1(drop + 90001u);
  let pace = mix(0.80, 1.30, own);
  let clock = frame.camera.w * pace + own * 61.0;
  let age = fract(clock);
  let throwSeed = drop * 131u + u32(clock) * 7919u;
  let across = hash1(throwSeed) - 0.5;
  // The water is quickest in the middle
  let gone = age / pace * CREEK_PACE * (1.0 - 2.8 * across * across);
  let along = (hash1(throwSeed + 1u) - 0.5) * path.z + gone;
  let side = across * path.w;
  let at = origin.xz + path.xy * along + vec2f(-path.y, path.x) * side;
  let middle = vec3f(at.x, origin.y + origin.w * along, at.y);
  let away = distance(middle, frame.camera.xyz);
  // Far off they crowd together, so each fades at a distance of its own
  let reach = RING_SIGHT * mix(0.45, 1.0, hash1(drop + 30001u));
  let strength = (1.0 - smoothstep(reach * 0.6, reach, away)) * smoothstep(0.55, 0.95, frame.painting.y);
  var out: RingOut;
  out.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  if (strength <= 0.0 || groundAt(at) > middle.y - 0.01) { return out; }
  // Most drops are small
  let size = hash1(throwSeed + 2u);
  let wide = 0.085 + 0.17 * size * size;
  out.off = (vec2f(f32(vertex & 1u), f32((vertex >> 1u) & 1u)) * 2.0 - 1.0) * (wide + 0.02);
  out.clip = frame.steadyViewProjection * vec4f(middle + vec3f(out.off.x, 0.0, out.off.y), 1.0);
  out.ring = vec4f(age, wide, strength * mix(0.7, 1.0, size), sunIn(middle));
  out.toEye = normalize(frame.camera.xz - at);
  return out;
}

@fragment
fn ringFragment(in: RingOut) -> @location(0) vec4f {
  let r = length(in.off);
  let pixel = length(vec2f(dpdx(r), dpdy(r)));
  let at = vec2i(in.clip.xy / frame.display.xy * vec2f(textureDimensions(surfaces)));
  // Only on the water itself, not on a stone in it or on what stands before it
  if (abs(textureLoad(surfaces, at, 0).z - CREEK_ID) > 0.06) { discard; }
  let age = in.ring.x;
  let wide = in.ring.y;
  let front = wide * (1.0 - pow(1.0 - age, 1.7));
  // The first ring has fainter ones after it. The side of each that leans away from the eye has the sky
  // in it, and the other is dark.
  let leans = dot(in.off / max(r, 0.001), in.toEye);
  var shine = 0.0;
  for (var i = 0; i < 3; i++) {
    let line = front - f32(i) * 0.034;
    if (line < 0.006) { break; }
    // A line is never thinner than a pencil would draw it, or none would show from the bank
    let thick = max(0.0085, pixel * 1.15);
    let s = (r - line) / thick;
    let crest = exp(-s * s) * (1.0 - 0.32 * f32(i)) * pow(0.0085 / thick, 0.25);
    shine += crest * (0.85 - 1.5 * s * leans);
  }
  shine *= 1.0 - age * age;
  // and where it went in there is a glint
  shine += 1.4 * exp(-r * r / max(0.0003, pixel * pixel * 1.5)) * (1.0 - smoothstep(0.0, 0.18, age));
  let below = textureLoad(painted, at, 0).rgb;
  let bright = mix(mix(vec3f(0.80, 0.88, 0.92), vec3f(1.0, 0.92, 0.72), saturate(in.ring.w * 1.2)), below * 1.6, 0.3);
  let color = select(below * 0.35, bright, shine > 0.0);
  return vec4f(color, saturate(select(-0.55, 0.85, shine > 0.0) * shine * in.ring.z));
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
