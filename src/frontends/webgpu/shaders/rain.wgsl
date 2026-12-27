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
  let ground = vec3f(at.x, floorAt(at), at.y);
  let turn = hash1(throwSeed + 2u) * TAU;
  let throwOut = vec3f(cos(turn) * 0.35, 1.0, sin(turn) * 0.35);
  let rise = 0.11 * age * (1.6 - age);
  let a = ground + throwOut * rise;
  let b = a + throwOut * 0.024 * (1.0 - age);
  let strength = (1.0 - age) * (1.0 - smoothstep(reach * 0.5, reach, away)) * 0.62;
  return strokeCorner(a, b, vertex, frame.display.y / 900.0 * clamp(4.5 / away, 0.6, 1.2), strength);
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
