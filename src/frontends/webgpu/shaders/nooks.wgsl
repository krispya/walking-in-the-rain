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

  // A step at the child's feet, and more of the big shapes further off
  let reach = 0.95 + 0.035 * depth;
  let wide = min(reach / (length(in.down) * depth), 0.14) * size.y;
  // Every pixel of a square of sixteen looks another way, and the mirror takes the mean of them
  let cell = vec2u(in.clip.xy) & vec2u(3u);
  let turn = f32((cell.x * 5u + cell.y * 11u + (cell.x ^ cell.y) * 3u) % 16u) / 16.0;
  let isPlant = surface.z < -0.3;
  let isChild = childCover(surface.z) > 0.5;
  let n = vec3f(surface.x, sqrt(max(1.0 - dot(surface.xy, surface.xy), 0.0)), surface.y);
  let p = in.ray * depth;

  var dark = 0.0;
  for (var i = 0; i < PAIRS; i++) {
    let share = (f32(i) + 0.25 + 0.75 * fract(turn * 7.0)) / f32(PAIRS);
    let angle = (turn + f32(i) * 0.6180) * TAU * 0.5;
    let o = vec2f(cos(angle), sin(angle)) * max(wide * pow(share, 1.4), 1.5);
    let a = textureLoad(surfaces, clamp(vec2i(here + o), vec2i(0), most), 0);
    let b = textureLoad(surfaces, clamp(vec2i(here - o), vec2i(0), most), 0);
    if (isPlant) {
      // What a leaf is lit by is not the way it faces. But one over the distance runs straight across
      // anything flat, so where the mean of two opposite points is nearer, this is in a hollow.
      let deep = ((1.0 / a.w + 1.0 / b.w) * 0.5 - 1.0 / depth) * depth * depth * 0.5 / reach;
      let before = (depth - min(a.w, b.w)) / reach;
      dark += smoothstep(0.01, 0.13, deep) * (1.0 - smoothstep(1.3, 3.2, before));
    } else {
      let q = (in.along * o.x / size.x + in.down * o.y / size.y);
      dark += 0.5 * (hides((in.ray + q) * a.w - p, n, a.z, isChild, reach) + hides((in.ray - q) * b.w - p, n, b.z, isChild, reach));
    }
  }
  // A few that meet something are enough for it to be dark, the more so on the ground, for only the
  // near side of what stands on it is seen. In a crown nearly all of them do.
  let strong = select(mix(5.0, 16.0, smoothstep(0.6, 0.95, n.y)), 1.5, isPlant);
  let much = 1.0 - pow(1.0 - min(dark / f32(PAIRS), 1.0), strong);
  return vec4f(much * away);
}

/** How much of the sky something keeps off a surface, by the way to it: only if close, and above it. */
fn hides(way: vec3f, n: vec3f, id: f32, isChild: bool, reach: f32) -> f32 {
  // The child has a shade of their own on the ground. See underChild.
  if (!isChild && childCover(id) > 0.0) { return 0.0; }
  let far = length(way);
  let close = saturate(1.0 - far / reach);
  // Low enough over it and it is only a bump in the ground
  return smoothstep(0.22, 0.65, dot(way, n) / max(far, 0.001)) * close * (2.0 - close);
}
