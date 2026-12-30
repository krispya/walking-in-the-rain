// Everything that grows. A crown is thousands of dabs of leaf round the points where the lidar
// struck it, the wood under it is tapered limbs, and grass comes up wherever nothing else covers
// the ground.

struct PlantOut {
  @builtin(position) clip: vec4f,
  @location(0) previous: vec4f,
  @location(1) world: vec3f,
  // The normal it is lit by, and how open to the sky it is
  @location(2) normal: vec4f,
  // Its color, and how much light comes through it
  @location(3) color: vec4f,
  @location(4) @interpolate(flat) id: f32,
  // Where it is on a sprig of leaves, how wide next to its length each leaf is, and its number
  @location(5) sprig: vec2f,
  @location(6) @interpolate(flat) leaf: vec2f,
};

// In place of a width, for the needles of a cedar and those of a she-oak. See sprigAt.
const SPRAY = 0.96;
const TASSEL = 0.03;

struct Foliage {
  // Two colors a tree can be between
  one: vec3f,
  two: vec3f,
  // How long a leaf is next to its clump, and how wide next to its length. Needles are SPRAY or TASSEL
  long: f32,
  wide: f32,
  // How far it hangs, how flat it lies, and how much of the crown it leaves bare
  droop: f32,
  level: f32,
  bare: f32,
};

/** In spring, in the order of SPECIES: new leaf on all that were bare, pale, yellow or bronze before it is green. */
fn foliage(kind: u32) -> Foliage {
  switch kind {
    // Live oak: small, dark and dense, with its new shoots and catkins a dull gold over it
    case 0u: { return Foliage(srgb(0.20, 0.31, 0.15), srgb(0.44, 0.47, 0.20), 0.25, 0.60, 0.15, 0.2, 0.0); }
    // Valley oak: just out, a haze of chartreuse and pale yellow
    case 1u: { return Foliage(srgb(0.45, 0.60, 0.22), srgb(0.66, 0.70, 0.36), 0.29, 0.62, 0.25, 0.1, 0.16); }
    // Sycamore: broad leaves, new and downy, a pale gray green
    case 2u: { return Foliage(srgb(0.50, 0.60, 0.33), srgb(0.70, 0.70, 0.44), 0.39, 0.88, 0.35, 0.1, 0.25); }
    // Cottonwood: the brightest green there is
    case 3u: { return Foliage(srgb(0.40, 0.60, 0.19), srgb(0.60, 0.72, 0.24), 0.27, 0.92, 0.45, 0.0, 0.12); }
    // Arroyo willow, a thicket of twigs that stand up: long and thin, grey under, yellow green with catkins
    case 4u: { return Foliage(srgb(0.42, 0.56, 0.24), srgb(0.68, 0.70, 0.30), 0.40, 0.19, 0.10, 0.0, 0.14); }
    // Buckeye: the first in leaf, apple green
    case 5u: { return Foliage(srgb(0.30, 0.52, 0.18), srgb(0.48, 0.64, 0.22), 0.30, 0.40, 0.80, 0.0, 0.15); }
    // Walnut: late, and bronze as it comes out
    case 6u: { return Foliage(srgb(0.46, 0.56, 0.21), srgb(0.64, 0.52, 0.27), 0.36, 0.34, 0.50, 0.0, 0.20); }
    // Deodar cedar: blue-green sprays, level, with their tips hanging
    case 7u: { return Foliage(srgb(0.15, 0.27, 0.22), srgb(0.29, 0.41, 0.30), 0.56, SPRAY, 0.55, 0.7, 0.0); }
    // Redwood
    case 8u: { return Foliage(srgb(0.17, 0.27, 0.15), srgb(0.30, 0.37, 0.19), 0.46, SPRAY, 0.40, 0.6, 0.0); }
    // Whatever grows in a yard
    case 9u: { return Foliage(srgb(0.24, 0.37, 0.17), srgb(0.47, 0.50, 0.20), 0.29, 0.58, 0.20, 0.1, 0.05); }
    // Chinese pistache: late too, light green, and bronze where it is only just out
    case 10u: { return Foliage(srgb(0.48, 0.62, 0.23), srgb(0.64, 0.53, 0.25), 0.32, 0.36, 0.35, 0.1, 0.10); }
    // Coyote brush
    case 11u: { return Foliage(srgb(0.36, 0.42, 0.25), srgb(0.47, 0.49, 0.32), 0.21, 0.50, 0.00, 0.0, 0.0); }
    // Mule fat
    case 12u: { return Foliage(srgb(0.37, 0.46, 0.25), srgb(0.55, 0.56, 0.31), 0.39, 0.18, 0.10, 0.0, 0.05); }
    // Tamarisk: feathery, gray green, in pink plumes
    case 13u: { return Foliage(srgb(0.42, 0.52, 0.32), srgb(0.80, 0.58, 0.62), 0.44, 0.11, 0.40, 0.0, 0.10); }
    // Elder
    case 14u: { return Foliage(srgb(0.34, 0.52, 0.20), srgb(0.56, 0.66, 0.28), 0.31, 0.38, 0.40, 0.0, 0.12); }
    // Italian cypress: dark, dense and upright
    case 16u: { return Foliage(srgb(0.13, 0.24, 0.13), srgb(0.22, 0.33, 0.17), 0.30, 0.20, -0.9, 0.0, 0.0); }
    // She-oak: olive needles as fine as hair, hanging
    case 17u: { return Foliage(srgb(0.27, 0.32, 0.18), srgb(0.45, 0.47, 0.25), 0.58, TASSEL, 1.30, 0.0, 0.0); }
    // Eucalyptus: grey-green sickles, hanging
    case 18u: { return Foliage(srgb(0.27, 0.35, 0.25), srgb(0.46, 0.50, 0.32), 0.44, 0.16, 0.95, 0.0, 0.06); }
    // Elm: small leaves, light green
    case 19u: { return Foliage(srgb(0.38, 0.56, 0.20), srgb(0.60, 0.68, 0.27), 0.27, 0.54, 0.30, 0.1, 0.12); }
    // Weeping birch: small leaves just out, strung along twigs as fine as string that hang straight down
    case 24u: { return Foliage(srgb(0.31, 0.38, 0.20), srgb(0.44, 0.48, 0.28), 0.50, TASSEL, 3.20, 0.0, 0.30); }
    // Maple: in flower as its leaves come out, all of it chartreuse, with the boughs still showing through
    case 25u: { return Foliage(srgb(0.41, 0.48, 0.24), srgb(0.57, 0.58, 0.35), 0.145, 0.76, 0.30, 0.1, 0.0); }
    // Pine: gray olive needles in tufts that turn up at the ends of the boughs, with the dark between them
    case 26u: { return Foliage(srgb(0.21, 0.27, 0.16), srgb(0.43, 0.47, 0.27), 0.50, SPRAY, -0.35, 0.0, 0.0); }
    // Mustard, hemlock and thistle, up with the rain: stalks that stand up
    case 21u: { return Foliage(srgb(0.27, 0.36, 0.15), srgb(0.58, 0.64, 0.25), 0.72, TASSEL, -1.7, 0.0, 0.10); }
    default: { return Foliage(srgb(0.20, 0.33, 0.17), srgb(0.33, 0.43, 0.20), 0.21, 0.62, 0.00, 0.0, 0.0); }
  }
}

/** The same for one tree. Of what grows in a yard, a few are in blossom, and a plum is purple after it. */
fn foliageOf(kind: u32, tree: u32) -> Foliage {
  var looks = foliage(kind);
  if (kind != 9u) { return looks; }
  let which = hash1(tree * 131u + 9u);
  if (which < 0.09) {
    // A pear, white all over, with the first green in it
    looks.one = srgb(0.84, 0.85, 0.78);
    looks.two = srgb(0.68, 0.76, 0.52);
  } else if (which < 0.16) {
    // A plum in pink
    looks.one = srgb(0.82, 0.60, 0.66);
    looks.two = srgb(0.60, 0.36, 0.40);
  } else if (which < 0.22) {
    looks.one = srgb(0.40, 0.23, 0.25);
    looks.two = srgb(0.56, 0.34, 0.28);
  }
  return looks;
}

/** The four corners of a leaf from the numbers 0 to 3: its foot, either side, and its tip. */
fn leafCorner(corner: u32) -> vec2f {
  return array<vec2f, 4>(vec2f(0.0, 0.0), vec2f(0.46, 0.5), vec2f(0.46, -0.5), vec2f(1.0, 0.0))[corner];
}

/** How long and wide a dab is. A plain one is a stroke of the brush, or trees would have the corners of a box. */
fn strokeOf() -> vec2f {
  return select(vec2f(1.0, 0.9), vec2f(1.15, 0.56), DAB && VIEW == 0u);
}

/** Nothing grows between the eye and the child, or right in front of the eye. */
fn clearOfView(p: vec3f) -> f32 {
  if (VIEW > 0u) { return 1.0; }
  let head = frame.child.xyz + vec3f(0.0, 0.8, 0.0);
  let run = head - frame.camera.xyz;
  let t = saturate(dot(p - frame.camera.xyz, run) / dot(run, run));
  return smoothstep(0.55, 1.25, distance(p, frame.camera.xyz + run * t)) * smoothstep(1.2, 2.8, distance(p, frame.camera.xyz));
}

/** The same for something round, all of which has to be out of the way. */
fn clearOfMass(p: vec3f, radius: f32) -> f32 {
  if (VIEW > 0u) { return 1.0; }
  let eye = frame.camera.xyz;
  let run = frame.child.xyz + vec3f(0.0, 0.8, 0.0) - eye;
  let t = saturate(dot(p - eye, run) / dot(run, run));
  return smoothstep(0.5, 1.4, distance(p, eye + run * t) - radius) * smoothstep(2.4, 5.0, distance(p, eye) - radius);
}

/** Leaves have numbers under nothing, for them to be told from what has a flat side. See nooks.wgsl. */
fn leafyId(kind: u32, own: f32) -> f32 {
  return -0.6 - f32(kind) * 0.65 - own * 3.0;
}

fn hidden() -> PlantOut {
  var out: PlantOut;
  out.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  return out;
}

/** The same for a limb, by the part of it that comes nearest to the eye or to the line to the child. */
fn clearOfLimb(a: vec3f, b: vec3f) -> f32 {
  if (VIEW > 0u) { return 1.0; }
  var least = 1.0;
  for (var i = 0; i <= 4; i++) { least = min(least, clearOfView(mix(a, b, f32(i) / 4.0))); }
  return least;
}

// How much of each thing is drawn at a distance, in step with detail.ts.

/**
 * How far off something is taken to be, when choosing how much of it to draw. For its shadow that is
 * from the child, for one that changed as the camera went round would be seen to.
 */
fn awayFrom(p: vec3f) -> f32 {
  return distance(p, whoLooks()) * frame.detail.x;
}

fn whoLooks() -> vec3f {
  return select(frame.camera.xyz, frame.child.xyz, VIEW > 0u);
}

/** How many clumps of leaves are left, of all there are. */
fn clumpShare(away: f32) -> f32 {
  return pow(min(1.0, 2.0 * frame.detail.y / max(away, 1.0)), 1.1);
}

/** How many times as large a clump is as those near the walk, and so how much nearer it is taken to be. */
fn grainOf(size: f32) -> f32 {
  return max(1.0, size / CLUMP);
}

fn leafletCount(away: f32) -> f32 {
  return clamp(f32(PINNAE) * frame.detail.y * 0.6 / max(away, 1.0), 7.0, f32(PINNAE));
}

/** The radius of the thinnest limb worth drawing. */
fn finestLimb(away: f32) -> f32 {
  return max(select(0.0, away * 0.0004, frame.detail.y < 1e6), TWIGS[VIEW]);
}

// Whether each is a plain dab, for those too far off to tell the leaves of
override DAB: bool = false;

struct Shoot {
  foot: vec3f,
  tip: vec3f,
};

/** Where the twig of a clump comes from, next to the middle of it. In step with twigs.ts. */
fn twigBack(twig: u32) -> vec3f {
  return -unpack4x8snorm(twig).xyz * 4.0;
}

/** One of the shoots round the end of a twig, that its leaves are on. The first is the end of it. Those of a cedar lie flat. */
fn shootOf(middle: vec3f, size: f32, around: vec3f, twig: u32, instance: u32, shoot: u32, kind: u32) -> Shoot {
  let back = twigBack(twig);
  let gap = max(length(back), 0.01);
  let ahead = -back / gap;
  if (shoot == 0u) { return Shoot(middle, middle + (ahead * 0.45 + around * 0.2) * size); }
  let salt = instance * 97u + shoot * 1301u;
  let r = vec3f(hash1(salt), hash1(salt + 1u), hash1(salt + 2u));
  // Round it by a little more than a third of a turn from one to the next, more of them to the light
  let side = normalize(cross(ahead, select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(ahead.y) > 0.9)));
  let turn = (f32(shoot) + 0.6 * r.x) * 2.4 + f32(instance & 63u);
  let level = vec3f(1.0, select(1.0, 0.2, kind == 7u), 1.0);
  let out_ = (side * cos(turn) + cross(ahead, side) * sin(turn)) * level;
  let foot = middle - ahead * min(gap * 0.8, size * 0.62 * (f32(shoot) - 0.6 * r.y) / f32(SHOOTS));
  return Shoot(foot, foot + (normalize(out_ + (ahead * mix(0.2, 0.9, r.y) + around * 0.45) * level)) * size * mix(0.5, 0.82, r.z));
}

/**
 * The same for a clump, which goes as one with its twig, or the last of its leaves would hang in the air.
 * It is soon done, too: there is nothing small about a leaf this close that has shrunk to a speck.
 */
fn clearOfClump(middle: vec3f, twig: u32) -> f32 {
  if (VIEW > 0u || distance(middle, frame.camera.xyz) > distance(frame.child.xyz, frame.camera.xyz) + 5.0) { return 1.0; }
  return smoothstep(0.4, 0.7, clearOfLimb(middle, middle + twigBack(twig)));
}

@vertex
fn leafVertex(
  // Where the clump is, and in the fourth what kind it is and how big
  @location(0) packed: vec4u,
  @location(1) facing: u32,
  @location(2) more: u32,
  @location(3) twig: u32,
  @builtin(vertex_index) index: u32,
  @builtin(instance_index) instance: u32
) -> PlantOut {
  let middle = vec3f(AREA.x + f32(packed.x) / 64.0, f32(packed.y) / 256.0 - 10.0, AREA.y + f32(packed.z) / 64.0);
  let kind = packed.w & 255u;
  let size = f32(packed.w >> 8u) * 0.02;
  let around = unpack4x8snorm(facing).xyz;
  let state = unpack4x8unorm(more);
  let open = unpack4x8unorm(facing).w;
  let tree = u32(state.x * 255.0 + 0.5);
  let leaf = index >> 2u;
  let looks = foliageOf(kind, tree);

  // Fewer, larger dabs further off. The last of them shrinks away rather than going out.
  let away = awayFrom(middle);
  // Whole clumps go too in the end, from the last in the block, and the rest grow to cover for them
  let share = clumpShare(away / grainOf(size)) * select(1.0, FAR_SHADE_SHARE, VIEW > 1u);
  let stays = saturate((1.2 * share - f32(more >> 16u) / 65535.0) / (0.2 * share));
  if (stays <= 0.0) { return hidden(); }
  // A shadow needs only a few of them, if each is larger. In the far one what is inside the crowns
  // throws most of it.
  let most = f32(array<u32, 3>(LEAVES, SHADE_LEAVES, u32(LEAST_LEAF_DABS))[VIEW]);
  let count = clamp(most * pow(15.0 / max(away, 15.0), 0.92), LEAST_LEAF_DABS, most);
  let kept = saturate(count - f32(leaf));
  let seed = hash1(instance * 61u + leaf * 7919u + 11u);
  if (kept <= 0.0 || seed < looks.bare) { return hidden(); }
  let r = vec3f(hash1(instance * 61u + leaf * 7919u + 12u), hash1(instance * 61u + leaf * 7919u + 13u), hash1(instance * 61u + leaf * 7919u + 14u));
  let s = vec3f(hash1(instance * 61u + leaf * 7919u + 15u), hash1(instance * 61u + leaf * 7919u + 16u), hash1(instance * 61u + leaf * 7919u + 17u)) - 0.5;

  // Somewhere in a ball round the point, more of them out towards the light
  let turn = r.x * TAU;
  let level = r.y * 2.0 - 1.0;
  let ball = vec3f(cos(turn) * sqrt(1.0 - level * level), level * mix(1.0, 0.45, looks.level), sin(turn) * sqrt(1.0 - level * level));
  var foot = middle + (ball * pow(r.z, 0.4) * 0.66 + around * 0.12) * size;
  let larger = sqrt(f32(LEAVES) / (count * min(1.0, 1.1 * share))) * kept * stays * mix(0.75, 1.25, s.x + 0.5);
  // A bush is of a few clumps, with none behind them to fill in for the leaves that are left out
  let filled = 1.0 + 0.5 * smoothstep(20.0, 45.0, away) * f32(any(BUSH_STEMS == vec2u(twig >> 24u)));
  let normal = normalize(around * 0.9 + ball * 0.7 + s * 1.5 + vec3f(0.0, 0.35 + looks.level, 0.0));
  var way = ball * 0.3;
  if (twig >> 24u != 0u) {
    // On a shoot of the twig: one at its tip, and then to one side and the other of it on the way back
    let shoot = shootOf(middle, size, around, twig, instance, leaf % SHOOTS, kind);
    let rank = leaf / SHOOTS;
    let back = select((f32(rank) - 0.7 * r.x) / ceil(f32(LEAVES) / f32(SHOOTS)), 0.0, rank == 0u);
    foot = mix(shoot.tip, shoot.foot, back * 0.85);
    let run = normalize(shoot.tip - shoot.foot);
    let hand = select(-1.0, 1.0, (rank & 1u) == 0u);
    way = 1.5 * run + (hand * normalize(cross(run, normal)) * select(1.2, 0.0, rank == 0u) + s * 0.8);
  }
  let long = looks.long * size * larger * filled * 1.75 * clearOfClump(middle, twig) * smoothstep(0.4, 0.7, clearOfView(foot));
  if (long <= 0.0) { return hidden(); }

  let axis = normalize(cross(normal, vec3f(s.y, s.z, s.x)) + vec3f(0.0, -looks.droop, 0.0) + way);
  let side = normalize(cross(axis, normal));
  // A square that a sprig is cut out of. Far off its shadow is only a blot, about as large.
  let square = vec2f(f32(index & 1u), f32((index >> 1u) & 1u) - 0.5);
  let corner = select(square, leafCorner(index & 3u), VIEW > 1u || DAB);
  let wind = windAt(foot) * (0.12 + 0.25 * state.y) * min(1.0, size);
  let stroke = strokeOf();
  let p = foot + axis * corner.x * long * stroke.x + side * corner.y * long * stroke.y
    + normal * (abs(corner.y) - 0.3) * long * 0.12 + wind * (0.5 + 0.5 * corner.x);

  var out: PlantOut;
  out.world = p;
  out.clip = project(p);
  out.previous = frame.previousViewProjection * vec4f(p, 1.0);
  // Lit as the whole crown is, with some of its own turn, so that it reads as masses of light and shade
  out.normal = vec4f(normalize(around * 1.0 + ball * 0.45 + normal * 0.55), mix(0.25, 1.0, open) * mix(0.72, 1.0, r.z));
  let own = hash1(tree * 131u + 7u);
  var color = mix(looks.one, looks.two, saturate(0.15 + 0.7 * own + (s.y) * 0.6 + 0.25 * (state.y - 0.5)));
  color *= mix(0.80, 1.22, s.z + 0.5) * mix(0.9, 1.1, hash1(tree * 131u + 8u));
  out.color = vec4f(color, select(select(0.62, 0.36, kind == 17u), 0.22, kind == 7u || kind == 8u || kind == 26u || kind == 0u || kind == 16u));
  out.id = leafyId(kind, own);
  out.sprig = vec2f(square.x, square.y * 0.9);
  out.leaf = vec2f(looks.wide, seed);
  return out;
}

/** The dark inside of a crown: a round heap of large dabs, close under its leaves. See crowns.ts. */
@vertex
fn massVertex(
  @location(0) packed: vec4u,
  @location(1) facing: u32,
  @location(2) more: u32,
  // How large the clumps round it are
  @location(3) clump: u32,
  @builtin(vertex_index) index: u32,
  @builtin(instance_index) instance: u32
) -> PlantOut {
  let middle = vec3f(AREA.x + f32(packed.x) / 64.0, f32(packed.y) / 256.0 - 10.0, AREA.y + f32(packed.z) / 64.0);
  let kind = packed.w & 255u;
  let around = unpack4x8snorm(facing).xyz;
  let state = unpack4x8unorm(more);
  let tree = u32(state.x * 255.0 + 0.5);
  let looks = foliageOf(kind, tree);
  let away = awayFrom(middle);
  let share = clumpShare(away / grainOf(f32(clump & 65535u) * 0.02));
  let stays = saturate((1.2 * share - f32(more >> 16u) / 65535.0) / (0.2 * share));
  // Where a tree has lost its leaves there is sky
  if (stays <= 0.0 || hash1(instance * 53u + 5u) < looks.bare * 1.3) { return hidden(); }
  let whole = f32(packed.w >> 8u) * 0.02 * inverseSqrt(min(1.0, 1.1 * share));
  let radius = whole * stays * clearOfMass(middle, whole);
  let dab = index >> 2u;
  let count = select(max(f32(LEAST_MASS_DABS), f32(MASS_DABS) * pow(15.0 / max(away, 15.0), 0.92)), f32(LEAST_MASS_DABS), VIEW > 0u);
  // The back of it is never seen, so each goes to whichever end of its line is in front. It is too
  // small to see while it changes over.
  let front = dot(DAB_WAYS[dab], normalize(select(frame.camera.xyz - middle, frame.sun.xyz, VIEW > 0u)));
  let toward = DAB_WAYS[dab] * select(-1.0, 1.0, front > 0.0);
  let kept = saturate(count - f32(dab)) * smoothstep(0.0, 0.12, abs(front));
  if (radius * kept <= 0.0) { return hidden(); }

  let salt = instance * 61u + (dab + select(MASS_DABS, 0u, front > 0.0)) * 7919u;
  let s = vec3f(hash1(salt + 3u), hash1(salt + 4u), hash1(salt + 5u)) - 0.5;
  let normal = normalize(toward + s * 0.9);
  let axis = normalize(cross(normal, vec3f(s.y, s.z, s.x)) + vec3f(0.0, -looks.droop, 0.0));
  let side = normalize(cross(axis, normal));
  let square = vec2f(f32(index & 1u), f32((index >> 1u) & 1u) - 0.5);
  let corner = select(square, leafCorner(index & 3u), VIEW > 1u || DAB);
  // Close by, its leaves are as large as those outside it. Further off it has only to be solid.
  let fine = mix(min(1.0, looks.long * 1.4 / whole), 1.0, smoothstep(34.0, 90.0, away));
  let long = radius * 1.5 * fine * sqrt(f32(MASS_DABS) / count) * kept * mix(0.8, 1.2, s.x + 0.5);
  let heart = middle - around * 0.15 + toward * vec3f(1.0, mix(1.0, 0.6, looks.level), 1.0) * radius * mix(0.7, 1.0, s.y + 0.5);
  let stroke = strokeOf();
  let p = heart + (axis * (corner.x - 0.5) * stroke.x + side * corner.y * stroke.y) * long + windAt(middle) * 0.15;

  var out: PlantOut;
  out.world = p;
  out.clip = project(p);
  out.previous = frame.previousViewProjection * vec4f(p, 1.0);
  out.normal = vec4f(normalize(around + toward * 0.6 + normal * 0.4), mix(0.15, 0.75, unpack4x8unorm(facing).w));
  let own = hash1(tree * 131u + 7u);
  let color = mix(looks.one, looks.two, saturate(0.1 + 0.7 * own + s.z * 0.6)) * mix(0.9, 1.1, hash1(tree * 131u + 8u));
  // Deeper in color as well as in shade
  out.color = vec4f(pow(color, vec3f(1.15)) * mix(0.6, 1.05, s.x + 0.5), 0.5);
  out.id = leafyId(kind, own);
  out.sprig = vec2f(square.x, square.y * 0.9);
  out.leaf = vec2f(looks.wide, s.y + 0.5);
  return out;
}

@fragment
fn plantFragment(in: PlantOut) -> SceneOut {
  var it: Lit;
  it.color = in.color.rgb;
  it.n = normalize(in.normal.xyz);
  it.open = in.normal.w;
  it.thin = in.color.a;
  it.wander = 0.5;
  if (in.color.a == 0.0) {
    // Bark, in ridges up and down, or on a sycamore in patches where it has flaked away
    let p = in.world;
    let round = atan2(in.normal.z, in.normal.x);
    var ridges = noise(vec2f(round * 5.0, dot(p, vec3f(1.1, 1.6, 1.3))));
    if (in.leaf.x == 7.0 || in.leaf.x == 8.0 || in.leaf.x == 17.0) {
      // Long plates with deep cracks between them, as a few strokes of a dry brush would have it
      let girth = select(0.10, 0.42, in.leaf.y > 0.15);
      let at = vec2f(round * girth, p.y * 0.42 + 0.3 * noise(vec2f(round * girth * 5.0, p.y * 1.3)));
      let plates = noise(at * vec2f(13.0, 2.6)) * 0.65 + noise(at * vec2f(31.0, 5.0) + 7.0) * 0.35;
      ridges = 0.46 * smoothstep(0.34, 0.42, plates) + 0.54 * smoothstep(0.52, 0.62, plates);
      it.color *= mix(vec3f(0.86, 0.90, 1.06), vec3f(1.04, 1.0, 0.95), ridges);
    }
    let patches = smoothstep(0.50, 0.56, cloudy(vec2f(p.x + p.z, p.y) * 3.4 + round * 0.6));
    it.wander = ridges;
    if (in.leaf.x == 18.0) {
      // Smooth, with long strips on it that have not come off yet
      let strips = smoothstep(0.50, 0.60, noise(vec2f(round * 2.4 + 0.2 * p.y, p.y * 0.32 + dot(p.xz, vec2f(0.7, 0.9)))));
      it.color *= mix(vec3f(1.08), vec3f(0.80, 0.62, 0.50), strips);
    } else if (in.leaf.x == 24.0) {
      // Dark lines across it, and black where the bark has split toward the foot or a bough left it
      let lines = smoothstep(0.62, 0.70, noise(vec2f(round * 1.6 + 9.0, p.y * 15.0)));
      let split = smoothstep(0.60, 0.70, noise(vec2f(round * 2.2, p.y * 2.1 + dot(p.xz, vec2f(0.7, 0.9)))));
      it.color *= mix(1.0, 0.30, saturate(0.55 * lines + split)) * mix(0.94, 1.04, ridges);
    } else {
      it.color *= select(mix(0.72, 1.18, ridges), mix(1.08, 0.55, patches), in.leaf.x == 2.0);
    }
  }
  it.sun = sunOnLeaf(in.world);
  var out: SceneOut;
  out.color = vec4f(haze(lightUp(in.world, it), in.world), 0.0);
  out.surface = vec4f(it.n.xz, in.id, 1.0 / in.clip.w);
  out.velocity = motionVector(in.clip.xy, in.previous);
  out.gloss = vec2f(0.0);
  return out;
}

struct LeafOut {
  @location(0) color: vec4f,
  @location(1) surface: vec4f,
  @location(2) velocity: vec2f,
  @location(3) gloss: vec2f,
  @builtin(sample_mask) mask: u32,
};

/** What the sun sees of a sprig near the child: a rough cut of the same leaves, slanting off a stem. */
@fragment
fn leafShadeFragment(in: PlantOut) {
  let p = in.sprig;
  let out_ = abs(p.y) / mix(0.24, 0.42, in.leaf.x);
  let gap = abs(fract(p.x * mix(4.0, 2.6, in.leaf.x) - abs(p.y) * 1.6 + step(0.0, p.y) * 0.5 + in.leaf.y) - 0.5);
  if (out_ > 1.5 * sqrt(max(p.x * (1.0 - p.x), 0.0)) * (1.35 - 2.4 * gap) + 0.06) { discard; }
}

/** One of the sprigs drawn beforehand, by how wide its leaves are and a number of its own. */
fn pressed(p: vec2f, leaf: vec2f) -> Sprig {
  let number = u32(leaf.y * 4096.0);
  let layer = min(u32(leaf.x * f32(WIDTHS)), WIDTHS - 1u) * SPRIGS + number % SPRIGS;
  // Turned over as often as not, for twice as many
  let hand = select(1.0, -1.0, (number / SPRIGS) % 2u == 1u);
  let found = textureSample(sprigs, smoothly, vec2f(p.x, p.y * hand / 0.9 + 0.5), layer);
  return Sprig(found.r, found.g, found.b);
}

/** Which samples of a pixel are painted, by how much of it is covered. */
fn coverMask(cover: f32) -> u32 {
  if (SAMPLES == 1u) { return select(0u, 1u, cover > 0.5); }
  return array<u32, 5>(0u, 1u, 9u, 7u, 15u)[u32(saturate(cover) * 4.0 + 0.5)];
}

@fragment
fn leafFragment(in: PlantOut) -> LeafOut {
  let sprig = pressed(in.sprig, in.leaf);
  var out: LeafOut;
  out.mask = coverMask(sprig.cover);
  if (out.mask == 0u) { discard; }
  var it: Lit;
  it.color = in.color.rgb * mix(0.80, 1.20, sprig.pick) * (1.0 + 0.18 * sprig.rib);
  it.n = normalize(in.normal.xyz);
  it.open = in.normal.w;
  it.thin = in.color.a;
  it.wander = sprig.pick;
  it.sun = sunOnLeaf(in.world);
  out.color = vec4f(haze(lightUp(in.world, it), in.world), 0.0);
  out.surface = vec4f(it.n.xz, in.id, 1.0 / in.clip.w);
  out.velocity = motionVector(in.clip.xy, in.previous);
  out.gloss = vec2f(0.0);
  return out;
}

/** A sprig from far off is one flat dab. With nothing cut out of it, what it hides costs nothing. */
@fragment
fn dabFragment(in: PlantOut) -> SceneOut {
  var it: Lit;
  it.color = in.color.rgb * mix(0.85, 1.15, in.leaf.y);
  it.n = normalize(in.normal.xyz);
  it.open = in.normal.w;
  it.thin = in.color.a;
  it.wander = 0.5;
  it.sun = sunOnLeaf(in.world);
  var out: SceneOut;
  out.color = vec4f(haze(lightUp(in.world, it), in.world), 0.0);
  out.surface = vec4f(it.n.xz, in.id, 1.0 / in.clip.w);
  out.velocity = motionVector(in.clip.xy, in.previous);
  out.gloss = vec2f(0.0);
  return out;
}

/** Which way an end of a limb is cut, from twelve bits. In step with packWay in plants.ts. */
fn cutOf(bits: u32, square: vec3f) -> vec3f {
  if ((bits & 0xfffu) == 0u) { return square; }
  let o = (vec2f(f32(bits & 63u), f32((bits >> 6u) & 63u)) - 1.0) / 31.0 - 1.0;
  var way = vec3f(o.x, 1.0 - abs(o.x) - abs(o.y), o.y);
  if (way.y < 0.0) { way = vec3f((1.0 - abs(o.y)) * select(1.0, -1.0, o.x < 0.0), way.y, (1.0 - abs(o.x)) * select(1.0, -1.0, o.y < 0.0)); }
  return normalize(way);
}

fn barkOf(kind: u32) -> vec3f {
  switch kind {
    // Sycamore is pale and patched, and cedar and redwood are warm
    case 2u: { return srgb(0.66, 0.59, 0.48); }
    case 3u, 5u: { return srgb(0.47, 0.42, 0.37); }
    case 7u: { return srgb(0.31, 0.26, 0.23); }
    case 8u: { return srgb(0.40, 0.26, 0.19); }
    case 17u: { return srgb(0.57, 0.53, 0.48); }
    // A eucalyptus is smooth and pale where its bark has come off
    case 18u: { return srgb(0.72, 0.65, 0.55); }
    case 20u: { return srgb(0.45, 0.39, 0.33); }
    // A pole that was tarred once, and the wires on it
    case 22u: { return srgb(0.42, 0.35, 0.29); }
    case 23u: { return srgb(0.17, 0.17, 0.19); }
    // Birch is white, and a maple of this age gray and smooth
    case 24u: { return srgb(0.86, 0.84, 0.79); }
    case 25u: { return srgb(0.47, 0.44, 0.40); }
    // and pine is a dull red brown
    case 26u: { return srgb(0.37, 0.28, 0.23); }
    default: { return srgb(0.33, 0.27, 0.23); }
  }
}

/** The twig that a clump of leaves is on, and then the shoots at the end of it: strips that face the eye. */
@vertex
fn twigVertex(
  @location(0) packed: vec4u,
  @location(1) facing: u32,
  @location(2) more: u32,
  @location(3) twig: u32,
  @builtin(vertex_index) index: u32,
  @builtin(instance_index) instance: u32
) -> PlantOut {
  let part = index >> 2u;
  let middle = vec3f(AREA.x + f32(packed.x) / 64.0, f32(packed.y) / 256.0 - 10.0, AREA.y + f32(packed.z) / 64.0);
  let girth = f32(twig >> 24u) / 4000.0;
  let sight = select(TWIG_SIGHT * select(SHOOT_SIGHT, 1.0, part == 0u), STEM_SIGHT, part == 0u && girth > STEM);
  let stays = 1.0 - smoothstep(0.55 * sight, sight, awayFrom(middle));
  if (stays <= 0.0 || twig >> 24u == 0u) { return hidden(); }
  let kind = packed.w & 255u;
  let size = f32(packed.w >> 8u) * 0.02;
  var run = Shoot(middle + twigBack(twig), middle);
  var ends = vec2f(girth, max(girth * 0.65, 0.003));
  if (part > 0u) {
    run = shootOf(middle, size, unpack4x8snorm(facing).xyz, twig, instance, part - 1u, kind);
    ends = vec2f(max(min(girth * 0.65, 0.0065), 0.003), 0.0015);
  }
  let end = f32((index >> 1u) & 1u);
  let hand = f32(index & 1u) * 2.0 - 1.0;
  let at = mix(run.foot, run.tip, end);
  let toEye = normalize(frame.camera.xyz - at);
  let side = normalize(cross(run.tip - run.foot + vec3f(0.0, 1e-4, 0.0), toEye) + vec3f(1e-5));
  // A little thicker than it is, further off, where its leaves would seem to hang in the air
  let finest = min(awayFrom(middle), 26.0) * select(0.00035, 0.0006, part == 0u);
  let radius = max(mix(ends.x, ends.y, end), finest) * stays * clearOfClump(middle, twig);
  // It moves as the leaves on it do
  let p = at + side * hand * radius + windAt(at) * (0.12 + 0.25 * unpack4x8unorm(more).y) * 0.5 * min(1.0, size);
  var out: PlantOut;
  out.world = p;
  out.clip = project(p);
  out.previous = frame.previousViewProjection * vec4f(p, 1.0);
  out.normal = vec4f(normalize(side * hand + toEye * 0.8), 0.5);
  out.color = vec4f(barkOf(kind) * 0.9, 0.0);
  out.id = 36.0;
  out.leaf = vec2f(f32(kind), girth);
  return out;
}

@vertex
fn limbVertex(
  @location(0) foot: vec4u,
  @location(1) tip: vec4u,
  @location(2) more: u32,
  @builtin(vertex_index) index: u32
) -> PlantOut {
  let a = vec3f(AREA.x + f32(foot.x) / 64.0, f32(foot.y) / 256.0 - 10.0, AREA.y + f32(foot.z) / 64.0);
  let b = vec3f(AREA.x + f32(tip.x) / 64.0, f32(tip.y) / 256.0 - 10.0, AREA.y + f32(tip.z) / 64.0);
  let kind = more & 255u;
  let end = f32(index / LIMB_SIDES);
  let angle = f32(index % LIMB_SIDES) / f32(LIMB_SIDES) * TAU;
  let run = normalize(b - a + vec3f(0.0, 1e-4, 0.0));
  let side = normalize(cross(run, select(vec3f(0.0, 0.0, 1.0), vec3f(0.0, 1.0, 0.0), abs(run.y) < 0.9)));
  let out_ = side * cos(angle) + cross(run, side) * sin(angle);
  let at = mix(a, b, end);
  // A twig tapers away to nothing as it becomes too thin to see
  let finest = finestLimb(awayFrom(a));
  let stays = select(1.0, smoothstep(finest * 0.8, finest * 1.3, f32(foot.w) / 8192.0), finest > 0.0);
  // One that would be in the way tapers off to where it is, for the next to it not to end as if sawn
  let ends = vec2f(clearOfView(a), clearOfView(b));
  let clear = mix(ends.x, ends.y, end) * mix(1.0, clearOfLimb(a, b), min(ends.x, ends.y));
  let radius = mix(f32(foot.w), f32(tip.w), end) / 8192.0 * stays * clear;
  let knot = 1.0 + 0.16 * (noise(at.xz * 1.9 + at.y * 1.3 + out_.xz * 0.7) - 0.5);
  // Each end is cut slantwise where another limb goes on from it, so that the two meet
  let cut = cutOf(select(more >> 8u, more >> 20u, index >= LIMB_SIDES), run);
  let slant = run * dot(out_, cut) / max(dot(run, cut), 0.4);
  let p = at + (out_ - slant) * radius * knot + windAt(at) * 0.02;
  var out: PlantOut;
  out.world = p;
  out.clip = project(p);
  out.previous = frame.previousViewProjection * vec4f(p, 1.0);
  out.normal = vec4f(out_, 0.62);
  out.color = vec4f(barkOf(kind) * mix(0.8, 1.15, noise(vec2f(angle * 4.0, at.y * 5.0))), 0.0);
  out.id = 36.0;
  out.leaf = vec2f(f32(kind), f32(foot.w) / 8192.0);
  return out;
}

/**
 * A leaf of a Mexican fan palm: a stalk, and a pleated fan at the end of it that is whole as far as the
 * middle and then parts into fingers with hanging tips. Its leaflets are the fingers, but for the pair
 * that is there from furthest off, which is the stalk.
 */
fn fanLeaf(head: vec3f, heading: vec3f, frond: vec4f, corner: vec2f, hand: f32, isStalk: bool, t: f32, wider: f32) -> PlantOut {
  let dead = frond.w;
  let sway = windAt(head + heading) * 0.05 * (1.0 - dead);
  let along = heading * cos(frond.x) + vec3f(0.0, sin(frond.x), 0.0);
  let across = vec3f(-heading.z, 0.0, heading.x);
  let hub = head + along * -frond.y + sway;
  // The fan tips over from the way its stalk goes, by its weight
  let over = frond.x - mix(0.55, 0.15, dead);
  let ahead = heading * cos(over) + vec3f(0.0, sin(over), 0.0);
  let up = cross(across, ahead) * -1.0;
  var p: vec3f;
  var normal = up;
  if (isStalk) {
    p = mix(head, hub, corner.x) + across * corner.y * hand * 0.05;
  } else {
    let size = mix(0.92, 1.18, frond.z) * mix(1.0, 0.8, dead);
    // Fingers from the middle round to either side of the stalk, and folded up on both sides of it
    let turn = hand * t * mix(2.25, 1.1, dead);
    let finger = ahead * cos(turn) + across * sin(turn);
    let side = across * cos(turn) - ahead * sin(turn);
    let long = size * mix(1.0, 0.72, t * t) * mix(0.9, 1.08, hash1(u32(t * 997.0) + u32(frond.z * 4096.0)));
    let width = 1.55 * 2.25 / f32(PINNAE) * long * min(wider, 2.6);
    p = hub + (finger * corner.x + side * corner.y * width) * long + up * (0.16 * sin(abs(turn)) * corner.x * long);
    p.y -= (corner.x * corner.x * corner.x) * long * mix(0.34, 0.12, dead);
    normal = normalize(up + side * (corner.y * 1.1 + hand * 0.25));
  }
  var out: PlantOut;
  out.world = p;
  out.clip = project(p);
  out.previous = frame.previousViewProjection * vec4f(p, 1.0);
  out.normal = vec4f(normalize(normal + normalize(p - head + vec3f(0.0, 0.4, 0.0)) * 0.6), mix(0.45, 1.0, saturate(frond.x + 0.7)));
  var color = mix(srgb(0.23, 0.38, 0.16), srgb(0.47, 0.57, 0.24), 0.25 + 0.45 * corner.x + 0.3 * frond.z);
  color = mix(color, srgb(0.52, 0.39, 0.24) * mix(0.75, 1.1, frond.z), dead);
  out.color = vec4f(color, mix(0.36, 0.12, dead));
  out.id = leafyId(20u, 0.5);
  return out;
}

// ---- The palms at the church are Canary Island date palms: a stout trunk, and a round head of stiff
// fronds that stand up when they are new and hang by the trunk when they are old. Each is a narrow
// feather, solid but for its teeth, pale from above and dark from under.

@vertex
fn frondVertex(
  // Where the head of the palm is, and which way this one goes
  @location(0) head: vec4f,
  // How steeply it leaves, how long it is, a number of its own, and how dead it is
  @location(1) frond: vec4f,
  @builtin(vertex_index) index: u32
) -> PlantOut {
  // Leaflets go in pairs down the rib
  let leaflet = index >> 2u;
  let corner = leafCorner(index & 3u);
  let hand = f32(leaflet & 1u) * 2.0 - 1.0;
  let t = (f32(leaflet >> 1u) + 0.5) / f32(PINNAE);
  // Fewer of them further off, and those that are left are wider
  let count = leafletCount(awayFrom(head.xyz));
  let kept = saturate(count - f32(LEAFLET_RANK[leaflet >> 1u]));
  if (kept <= 0.0) { return hidden(); }
  let heading = vec3f(cos(head.w), 0.0, sin(head.w));
  if (frond.y < 0.0) { return fanLeaf(head.xyz, heading, frond, corner, hand, LEAFLET_RANK[leaflet >> 1u] == 0u, t, kept * f32(PINNAE) / count); }
  let long = frond.y;
  // It is stiff, and its own weight brings it over only toward the tip
  let sway = windAt(head.xyz + heading * long) * 0.16;
  let bend = (1.0 - 0.3 * abs(frond.x - 0.35) + sway.y) * 0.6 * pow(t, 1.6);
  let rise = frond.x - bend;
  let reach = long * t;
  let goes = rise - atan(1.6 * bend);
  let along = normalize(heading * cos(goes) + vec3f(0.0, sin(goes), 0.0));
  let rib = head.xyz + heading * reach * cos(rise) + vec3f(0.0, reach * sin(rise), 0.0) + sway * t * t * 2.0;
  let across = normalize(cross(along, vec3f(0.0, 1.0, 0.0)) + vec3f(1e-4, 0.0, 0.0));
  let up = cross(across, along);
  // One pair stands up from the rib and the next lies out, so that it is about as thick as it is wide from
  // wherever it is seen. They are long until close to the tip, which is blunt
  let few = 1.0 - count / f32(PINNAE);
  let own = hash1(index / 4u + u32(frond.z * 997.0));
  let lift = select(-0.05, 1.05, ((leaflet >> 1u) & 1u) == 1u) + 0.24 * (own - 0.5);
  let blade = 0.128 * long * (1.0 + 0.3 * few) * smoothstep(-0.04, 0.24, t) * (1.0 - 0.42 * pow(t, 5.0)) * (0.92 + 0.16 * own);
  let aim = normalize(across * hand + along * (1.45 + 0.3 * few + 0.9 * pow(t, 5.0)) + up * (lift - 0.6 * frond.w) - vec3f(0.0, 0.2 * t, 0.0));
  let flat = normalize(cross(aim, along));
  // Wider where they leave the rib than they are apart, and hardly narrower further out, so that together
  // they are a solid feather with teeth and nothing shows between them
  let far = smoothstep(10.0, 40.0, distance(head.xyz, whoLooks()));
  let width = long / count * mix(1.5, 1.9, max(far, f32(VIEW > 0u))) * kept;
  // Close by each comes to a point. From afar their ends make one edge, with a notch here and there
  let near = array<vec2f, 4>(vec2f(0.0, -0.5), vec2f(0.0, 0.5), vec2f(0.72, -0.44), vec2f(1.0, 0.08))[index & 3u];
  let afar = array<vec2f, 4>(vec2f(0.0, -0.5), vec2f(0.0, 0.5), vec2f(0.88, -0.5), vec2f(1.0, 0.42))[index & 3u];
  let foot = mix(near, afar, max(smoothstep(6.0, 22.0, distance(head.xyz, whoLooks())), f32(VIEW > 0u)));
  let p = rib + aim * foot.x * blade + along * foot.y * width;
  var out: PlantOut;
  out.world = p;
  out.clip = project(p);
  out.previous = frame.previousViewProjection * vec4f(p, 1.0);
  let outward = normalize(p - head.xyz + vec3f(0.0, 0.6, 0.0));
  // Dark among the others, where they all come from, and on the ones that the rest hang over
  out.normal = vec4f(normalize(outward + flat * hand * 0.35), mix(0.45, 1.0, saturate(frond.x + 0.6)) * mix(0.5, 1.0, smoothstep(0.1, 0.7, t)));
  let above = smoothstep(-0.25, 0.25, dot(up, normalize(whoLooks() - rib)));
  var color = mix(srgb(0.20, 0.27, 0.15), srgb(0.43, 0.47, 0.28), above * (0.75 + 0.25 * frond.z));
  color = mix(srgb(0.50, 0.42, 0.22), color, smoothstep(0.04, 0.16, t));
  color = mix(color, srgb(0.41, 0.35, 0.27) * mix(0.75, 1.1, frond.z), saturate(frond.w * mix(0.7, 1.5, t)));
  out.color = vec4f(color, mix(0.16, 0.03, saturate(2.0 * frond.w)));
  out.id = leafyId(9u, 0.5);
  return out;
}

// ---- Grass, in rings round the eye. Each square of ground has a tuft of its own, so walking on
// only brings up new ones at the far edge.
//
// A ring can also thin out as it goes, blade by blade. Two rings that change places do it at a line
// that keeps ahead of whoever walks, however soft it is. A blade that is there from far off to close
// by, a little narrower with every step, is not seen to do anything.

override CELL: f32 = 0.3;
// How far off a lawn starts to come up and is all there, and where it starts to go and is all gone
override INNER: f32 = 0.0;
override FULL: f32 = 0.0;
override FADES: f32 = 6.0;
override REACH: f32 = 10.0;
// Where the blades begin to thin out. In step with bladeShare in detail.ts.
override THINS: f32 = 1e6;

/** How far up a tuft is, by a number of its own. They come and go one by one, and not at a line. */
fn rise(away: f32, own: f32) -> f32 {
  let comes = select(1.0, saturate((1.4 * (away - INNER) / max(FULL - INNER, 0.01) - own) / 0.4), INNER > 0.0);
  let goes = saturate((1.4 * (REACH - away) / (REACH - FADES) - own) / 0.4);
  return min(comes, goes);
}

/**
 * The square a blade stands in, by its place in the order they go in, and how wide the square is, in
 * cells. The first few of a tile have most of it each and the last have a cell, so that however many
 * are left they are spread as evenly.
 */
fn plotOf(order: u32) -> vec3u {
  var plot = vec3u(0u, 0u, TILE);
  for (var rest = order % (TILE * TILE); rest > 0u; rest >>= 2u) {
    plot.z >>= 1u;
    plot += vec3u(vec2u(rest & 1u, (rest >> 1u) & 1u) * plot.z, 0u);
  }
  if (order >= TILE * TILE) { plot.z = 1u; }
  return plot;
}

struct Stand {
  // Nothing where nothing grows
  tall: f32,
  // From what is watered to what grows wild, how much of a mown lawn it is, and how deep in the shade of trees
  wild: f32,
  lawn: f32,
  shade: f32,
  // Metres from the edge of whatever is paved or trodden
  room: f32,
};

/** The grass at a point, by a number of its own, and whether it is oats, which stand taller. */
fn standAt(root: vec2f, seed: f32, oat: f32) -> Stand {
  var out: Stand;
  let uv = mapUv(root);
  let cover = fromEdge(textureSampleLevel(covers, smoothly, uv, 0.0));
  let damp = textureSampleLevel(damps, smoothly, uv, 0.0).rgb;
  let paved = max(cover.y, cover.z);
  let inside = max(cover.x, paved);
  let bed = cover.w;
  if (inside > 0.02 - 0.3 * seed || paved > -0.05) { return out; }
  if (bed > -0.4 + seed || seed < 0.75 * damp.g - 0.12) { return out; }

  // Where it is thin there are fewer blades and shorter ones, down to a weed here and there
  let patches = patchesAt(root);
  let sward = swardAt(patches, cover.x, damp);
  if (fract(seed * 61.7) > smoothstep(0.03, 0.45, sward)) { return out; }
  let stands = smoothstep(0.5, 0.95, sward);
  out.lawn = smoothstep(0.45, 0.62, damp.r);
  // What nobody waters is lighter and yellower, and most so where it stands thick
  out.wild = (1.0 - smoothstep(0.30, 0.62, damp.r + (patches.x - 0.5) * 0.17)) * mix(0.55, 1.0, smoothstep(0.1, 0.5, sward));
  out.shade = damp.g;
  out.room = -inside;
  // Up to the knee where it is thick, and in some places to the waist
  let most = mix(0.40, 0.76, smoothstep(0.28, 0.66, patches.x));
  var tall = mix(mix(0.07, 0.26, smoothstep(0.05, 0.55, sward)), most, stands) * mix(0.65, 1.25, seed);
  tall = mix(tall * mix(1.0, 1.28, oat * stands), 0.075, out.lawn);
  // Short on the edge of the bank, where the water shows over it
  tall *= mix(1.0, 0.4, smoothstep(-3.9, -1.0, bed));
  // and mown along a street
  out.tall = tall * mix(1.0, 0.3, smoothstep(-3.6, -2.4, paved));
  return out;
}

/**
 * The color of a blade so far up it, for the others that stand round it: darker toward the foot, the
 * more so where they stand tall, and some more than others. It goes with the blade, so unlike what is
 * found in the picture it never flickers. See nooks.wgsl.
 */
fn amongBlades(color: vec3f, t: f32, tall: f32, seed: f32) -> vec3f {
  return inNook(color, (1.0 - smoothstep(0.0, mix(0.85, 1.5, seed), t)) * 0.95 * smoothstep(0.02, 0.30, tall));
}

/** The color of a blade so far up it, by a number of its own. */
fn grassColor(t: f32, seed: f32, unwatered: f32, old: f32) -> vec3f {
  // Spring, and it rains: wild oats and brome are up and green, lighter and yellower to the tip
  let wild = mix(srgb(0.21, 0.31, 0.11), mix(srgb(0.52, 0.65, 0.25), srgb(0.40, 0.57, 0.20), seed), t);
  // with a straw of last year's standing among them here and there
  let straw = mix(srgb(0.40, 0.36, 0.18), srgb(0.74, 0.70, 0.40), t);
  let fresh = mix(srgb(0.17, 0.29, 0.11), mix(srgb(0.44, 0.56, 0.20), srgb(0.33, 0.49, 0.17), seed), t);
  return mix(fresh, mix(wild, straw, 0.55 * old * step(0.6, seed)), unwatered);
}

@vertex
fn grassVertex(
  // Which square of tufts this is, for the ones in sight
  @location(0) tile: vec2i,
  @builtin(vertex_index) index: u32
) -> PlantOut {
  let order = index / 5u;
  let corner = index % 5u;
  let plot = plotOf(order);
  let i = tile * i32(TILE) + vec2i(plot.xy);
  let salt = i32(order / (TILE * TILE)) * 53;
  let root = (vec2f(i) + vec2f(hashCell(i.x + salt, i.y), hashCell(i.x, i.y + salt + 7)) * f32(plot.z)) * CELL;
  let ray = root - frame.camera.xz;
  let away = length(ray);
  // From where it begins to narrow, it is gone in half as far again
  let share = pow(THINS / max(away, 0.1), 1.7);
  let rank = (f32(order) + hashCell(i.x + salt + 31, i.y + 47)) / f32(TILE * TILE * BLADES);
  let stays = saturate((LAST_BLADE * share - rank) / (0.7 * share));
  // Nothing that another ring draws
  let up = rise(away, hashCell(i.x + salt + 57, i.y + 23));
  if (min(stays, up) <= 0.0) { return hidden(); }

  let seed = hashCell(i.x + salt + 19, i.y + 91);
  // Some of it is oats gone to seed, thin at the foot and heavy at the top
  let oats = step(0.62, hashCell(i.x + salt + 71, i.y + 13));
  let stand = standAt(root, seed, oats);
  if (stand.tall <= 0.0) { return hidden(); }
  let tall = stand.tall * up;
  let lawn = stand.lawn;
  let oat = oats * (1.0 - lawn);
  let turn = hashCell(i.x + salt + 3, i.y + 5) * TAU;
  let lean = vec2f(cos(turn), sin(turn));
  let y0 = groundAt(root);
  let wind = windAt(vec3f(root.x, y0, root.y));
  // It parts round the child
  let aside = root - frame.child.xz;
  let pushed = normalize(aside + vec2f(1e-4, 0.0)) * 0.5 * exp(-dot(aside, aside) * 7.0);
  let bow = (lean * mix(0.35, 0.15, lawn) + wind.xz * 0.62 + pushed) * tall;
  let t = array<f32, 5>(0.0, 0.0, 0.55, 0.55, 1.0)[corner] + select(0.0, 0.22, (corner == 2u || corner == 3u) && oat > 0.0);
  let hand = array<f32, 5>(-1.0, 1.0, -1.0, 1.0, 0.0)[corner];
  let stout = mix(mix(1.0, 0.75, t), mix(0.45, 1.5, step(0.5, t)), oat);
  // Those that are left cover for the ones that are gone
  let width = 0.0054 * stout * mix(1.0, 1.4, seed) * mix(1.0, 0.8, lawn) * stays * inverseSqrt(min(1.0, share));
  let across = normalize(vec2f(-ray.y, ray.x) / max(away, 0.01) + lean * 0.5);
  let p = vec3f(root.x + bow.x * t * t + across.x * hand * width, y0 + tall * t * (1.0 - 0.18 * t) - 0.01, root.y + bow.y * t * t + across.y * hand * width);

  var out: PlantOut;
  out.world = p;
  out.clip = project(p);
  out.previous = frame.previousViewProjection * vec4f(p, 1.0);
  out.normal = vec4f(normalize(vec3f(lean.x * 0.5, 1.2, lean.y * 0.5)), mix(0.42, 1.0, t) * (1.0 - 0.3 * stand.shade));
  let old = step(0.72, hashCell(i.x + 40, i.y + salt + 40));
  out.color = vec4f(amongBlades(grassColor(t, seed, stand.wild, old), t, stand.tall, fract(seed * 13.7)), 0.52 * t);
  out.id = GRASS_ID;
  return out;
}

/** A clump of grass too far off to see round: a card that faces the eye, more or less. See tuftAt. */
@vertex
fn swathVertex(@location(0) tile: vec2i, @builtin(vertex_index) index: u32) -> PlantOut {
  let tuft = index >> 2u;
  let i = tile * i32(TILE) + vec2i(vec2u(tuft % TILE, tuft / TILE));
  let root = (vec2f(i) + vec2f(hashCell(i.x, i.y), hashCell(i.x, i.y + 7))) * CELL;
  let ray = root - frame.camera.xz;
  let away = length(ray);
  let up = rise(away, hashCell(i.x + 57, i.y + 23));
  if (up <= 0.0) { return hidden(); }
  let seed = hashCell(i.x + 19, i.y + 91);
  let stand = standAt(root, seed, 1.0);
  if (stand.tall <= 0.0) { return hidden(); }

  let hand = f32(index & 1u) - 0.5;
  let t = f32((index >> 1u) & 1u);
  let turn = atan2(ray.x, -ray.y) + (hashCell(i.x + 3, i.y + 5) - 0.5) * 1.1;
  // About as wide as it is tall, for its blades to look like the ones close by, but no wider than
  // there is room for beside the path
  let width = min(max(CELL, stand.tall * mix(1.3, 1.8, hashCell(i.x + 83, i.y))), 2.0 * max(stand.room, 0.0) + 0.3);
  let foot = root + vec2f(cos(turn), sin(turn)) * hand * width;
  let y0 = groundAt(foot);
  // Only the tallest of its blades reach the top of the card
  let tall = stand.tall * 1.25 * up;
  let bow = windAt(vec3f(root.x, y0, root.y)).xz * 0.45 * tall * t;
  let p = vec3f(foot.x + bow.x, y0 + tall * t - 0.02, foot.y + bow.y);

  var out: PlantOut;
  out.world = p;
  out.clip = project(p);
  out.previous = frame.previousViewProjection * vec4f(p, 1.0);
  out.normal = vec4f(0.0, 1.0, 0.0, 1.0 - 0.3 * stand.shade);
  out.color = vec4f(stand.wild, stand.tall, 0.0, 1.0);
  out.id = GRASS_ID;
  // Turned over as often as not, for twice as many
  out.sprig = vec2f(select(0.5 + hand, 0.5 - hand, seed > 0.5), t);
  out.leaf = vec2f(floor(hashCell(i.x + 29, i.y + 61) * f32(TUFTS)), seed);
  return out;
}

@fragment
fn swathFragment(in: PlantOut) -> LeafOut {
  let tuft = textureSample(sprigs, smoothly, in.sprig, WIDTHS * SPRIGS + u32(in.leaf.x));
  var out: LeafOut;
  out.mask = coverMask(tuft.r);
  if (out.mask == 0u) { discard; }
  let own = saturate(tuft.g * 0.8 + in.leaf.y * 0.2);
  let t = in.sprig.y;
  var it: Lit;
  // The picture on the card has some of the shade already, and the foot of a short one would show as a line
  let clump = grassColor(t, own, in.color.r, tuft.a) * mix(0.82, 1.18, tuft.g);
  it.color = mix(clump, amongBlades(clump, t, in.color.g, tuft.b), 0.6 * smoothstep(0.10, 0.45, in.color.g));
  it.n = normalize(vec3f(tuft.g - 0.5, 1.2, in.leaf.y - 0.5));
  it.open = in.normal.w * mix(0.56, 1.0, t) * mix(0.75, 1.0, tuft.b);
  it.thin = 0.52 * t;
  it.wander = own;
  it.sun = sunOnLeaf(in.world);
  out.color = vec4f(haze(lightUp(in.world, it), in.world), 0.0);
  out.surface = vec4f(it.n.xz, in.id, 1.0 / in.clip.w);
  out.velocity = motionVector(in.clip.xy, in.previous);
  out.gloss = vec2f(0.0);
  return out;
}
