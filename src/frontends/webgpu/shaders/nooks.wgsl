// The soft dark where one thing meets another: under a hydrant, along the foot of a wall, in the
// folds of a crown. Drawn at half the size of the scene, and put on by the mirror before the wet
// picks anything up.

@group(1) @binding(0) var surfaces: texture_2d<f32>;

/** Pairs of opposite points looked at round each. */
const PAIRS = 5;

struct NooksOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  // From the eye through this point of the screen, one metre ahead, and how that changes across it
  @location(1) ray: vec3f,
  @location(2) @interpolate(flat) along: vec3f,
  @location(3) @interpolate(flat) down: vec3f,
};

fn rayThrough(uv: vec2f) -> vec3f {
  let dir = lookThrough(uv);
  return dir / dot(dir, facing());
}

@vertex
fn nooksVertex(@builtin(vertex_index) vertex: u32) -> NooksOut {
  let screen = cornerOfScreen(vertex);
  let first = rayThrough(vec2f(0.0));
  let along = rayThrough(vec2f(1.0, 0.0)) - first;
  let down = rayThrough(vec2f(0.0, 1.0)) - first;
  return NooksOut(screen.clip, screen.uv, first + along * screen.uv.x + down * screen.uv.y, along, down);
}

@fragment
fn nooksFragment(in: NooksOut) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(surfaces));
  let most = vec2i(size) - 1;
  let here = in.uv * size;
  let surface = textureLoad(surfaces, vec2i(here), 0);
  let depth = surface.w;
  let away = 1.0 - smoothstep(60.0, 150.0, depth);
  if (away <= 0.0) { return vec4f(0.0); }

  // Blades are thinner than a pixel and never still, so whatever is made of where they are flickers.
  // They keep nothing in the dark here, nor one another, and are painted with a shade of their own.
  // See amongBlades. What is solid still shades them as it does the ground they stand on.
  let isBlade = isGrass(surface.z);
  let isPlant = surface.z < -0.3;
  let isChild = childCover(surface.z) > 0.5;
  // Only what faces the eye is seen, so if it would not facing up it is the underside of something
  var n = vec3f(surface.x, sqrt(max(1.0 - dot(surface.xy, surface.xy), 0.0)), surface.y);
  if (isBlade) { n = vec3f(0.0, 1.0, 0.0); } else if (dot(n, in.ray) > 0.03 * length(in.ray)) { n.y = -n.y; }
  let isGround = smoothstep(0.35, 0.8, n.y);
  let isBuilt = !isPlant && !isChild;
  // A step at the child's feet, and more of the big shapes further off. Under a porch or an eave it is
  // dark from as far off as the roof is high.
  let reach = 0.95 + 0.035 * depth + select(0.0, 1.5 * (1.0 - isGround), isBuilt);
  let wide = min(reach / (length(in.down) * depth), 0.14) * size.y;
  // Every pixel of a square of sixteen looks another way, and the mirror takes the mean of them
  let cell = vec2u(in.clip.xy) & vec2u(3u);
  let turn = f32((cell.x * 5u + cell.y * 11u + (cell.x ^ cell.y) * 3u) % 16u) / 16.0;
  let p = in.ray * depth;

  var dark = 0.0;
  for (var i = 0; i < PAIRS; i++) {
    let share = (f32(i) + 0.25 + 0.75 * fract(turn * 7.0)) / f32(PAIRS);
    let angle = (turn + f32(i) * 0.6180) * TAU * 0.5;
    let o = vec2f(cos(angle), sin(angle)) * max(wide * pow(share, 1.4), 1.5);
    var a = textureLoad(surfaces, clamp(vec2i(here + o), vec2i(0), most), 0);
    var b = textureLoad(surfaces, clamp(vec2i(here - o), vec2i(0), most), 0);
    if (isPlant) {
      // What a leaf is lit by is not the way it faces. But one over the distance runs straight across
      // anything flat, so where the mean of two opposite points is nearer, this is in a hollow.
      if (isGrass(a.z)) { a.w = depth; }
      if (isGrass(b.z)) { b.w = depth; }
      let deep = ((1.0 / a.w + 1.0 / b.w) * 0.5 - 1.0 / depth) * depth * depth * 0.5 / reach;
      let before = (depth - min(a.w, b.w)) / reach;
      dark += smoothstep(0.01, 0.13, deep) * (1.0 - smoothstep(1.3, 3.2, before));
    } else {
      let q = (in.along * o.x / size.x + in.down * o.y / size.y);
      dark += 0.5 * (hides((in.ray + q) * a.w - p, n, a, isChild, reach) + hides((in.ray - q) * b.w - p, n, b, isChild, reach));
    }
  }
  // On the ground a few that meet something are enough for it to be dark, for only the near side of what
  // stands on it is seen. All round a wall there is something to meet, and a thin post in front of it
  // keeps off next to nothing. In a crown nearly all of them do.
  let strong = select(select(mix(2.3, 16.0, smoothstep(0.5, 0.95, n.y)), 5.0, isChild), 1.5, isPlant);
  let much = 1.0 - pow(1.0 - min(dark / f32(PAIRS), 1.0), strong);
  return vec4f(much * away);
}

/** How much of the sky something keeps off a surface, by the way to it: only if close, and above it. */
fn hides(way: vec3f, n: vec3f, there: vec4f, isChild: bool, reach: f32) -> f32 {
  // The child has a shade of their own on the ground. See underChild.
  if (isGrass(there.z) || (!isChild && childCover(there.z) > 0.0)) { return 0.0; }
  let far = length(way);
  let close = saturate(1.0 - far / reach);
  // Low enough over it and it is only a bump in the ground
  let square = smoothstep(0.22, 0.65, dot(way, n) / max(far, 0.001));
  // The ground in front of a wall gives back some of the light that it keeps off
  let isFloor = there.z > -0.3 && dot(there.xy, there.xy) < 0.2 && way.y < 0.0;
  return square * close * (2.0 - close) * select(1.0, 0.55, isFloor);
}
