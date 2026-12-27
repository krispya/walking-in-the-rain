// The frame uniform, the map of the place and the noise every pass shares. The constants from
// index.ts are put in ahead of this.

const TAU = 6.28318530718;

struct Frame {
  // Drawn with. Shifted by a fraction of a pixel where the frame is upscaled.
  viewProjection: mat4x4f,
  // Without that shift: from the screen back to the world, last frame's, and this one's.
  inverseViewProjection: mat4x4f,
  previousViewProjection: mat4x4f,
  steadyViewProjection: mat4x4f,
  // The eye, and the time in seconds in w
  camera: vec4f,
  // The size the scene is drawn at, then the near and far planes
  viewport: vec4f,
  // The size of the canvas, then the shift in pixels
  display: vec4f,
  // Where the child stands, and how tall
  child: vec4f,
  // How far along the lines, the color and the child are, from 0 to 1, then metres walked
  painting: vec4f,
  // The way to the sun, and how hard the wind blows
  sun: vec4f,
  // How many times further off things are taken to be when choosing how much of each to draw, and
  // how far off less begins to be drawn, in metres. Then how far the sun is out from behind the clouds.
  detail: vec4f,
  // From the world to each of the sun's two shadow maps: close round the child, and further off
  sunViews: array<mat4x4f, 2>,
  // Balls that stand for the child where the rain hits: hood, shoulders, forearms, toes
  rained: array<vec4f, RAINED>,
  parts: array<mat4x4f, PARTS>,
  previousParts: array<mat4x4f, PARTS>,
  // Where the nearest cars stand, and their yaw
  standing: array<vec4f, STANDING>,
};

@group(0) @binding(0) var<uniform> frame: Frame;
// The height of the ground at every whole metre
@group(0) @binding(1) var heights: texture_2d<f32>;
// How far inside the edge of the trail, the asphalt, the concrete and the creek bed each point is
@group(0) @binding(2) var covers: texture_2d<f32>;
// Greenness, tree cover, thickness of the grass and the height of the nearby creek
@group(0) @binding(3) var damps: texture_2d<f32>;
// The color of the ground from the air
@group(0) @binding(4) var tones: texture_2d<f32>;
// How high the hills stand in each direction, all the way round, and what is seen of them from there
// down: how light it is, how far off, how near the middle of an oak, and how misty
@group(0) @binding(5) var skyline: texture_2d<f32>;
@group(0) @binding(6) var slopes: texture_2d<f32>;
@group(0) @binding(7) var eddies: texture_2d<f32>;
@group(0) @binding(8) var pockets: texture_2d<f32>;
@group(0) @binding(9) var smoothly: sampler;

/** A color as it is picked on screen, in linear light. */
fn srgb(r: f32, g: f32, b: f32) -> vec3f {
  return pow(vec3f(r, g, b), vec3f(2.2));
}

fn luminance(c: vec3f) -> f32 {
  return dot(c, vec3f(0.2126, 0.7152, 0.0722));
}

fn mixBits(v: u32) -> u32 {
  var h = v;
  h = (h ^ (h >> 16u)) * 0x7feb352du;
  h = (h ^ (h >> 15u)) * 0x846ca68bu;
  return h ^ (h >> 16u);
}

fn hashCell(x: i32, y: i32) -> f32 {
  return f32(mixBits((bitcast<u32>(x) * 0x9e3779b1u) ^ mixBits(bitcast<u32>(y))) >> 8u) / 16777216.0;
}

fn hash1(n: u32) -> f32 {
  return f32(mixBits(n) >> 8u) / 16777216.0;
}

fn blend4(a: f32, b: f32, c: f32, d: f32, f: vec2f) -> f32 {
  let s = f * f * (3.0 - 2.0 * f);
  return mix(mix(a, b, s.x), mix(c, d, s.x), s.y);
}

/** Smooth noise from 0 to 1, on a grid of whole numbers. */
fn noise(p: vec2f) -> f32 {
  let i = vec2i(floor(p));
  return blend4(
    hashCell(i.x, i.y), hashCell(i.x + 1, i.y),
    hashCell(i.x, i.y + 1), hashCell(i.x + 1, i.y + 1), fract(p));
}

/** The same in three dimensions, for what goes all the way round the sky. */
fn noise3(p: vec3f) -> f32 {
  let layer = floor(p.z);
  let f = p.z - layer;
  let low = noise(p.xy + layer * vec2f(37.0, 17.0));
  let high = noise(p.xy + (layer + 1.0) * vec2f(37.0, 17.0));
  return mix(low, high, f * f * (3.0 - 2.0 * f));
}

/** Three octaves of it. */
fn cloudy(p: vec2f) -> f32 {
  return dot(octaves(p), OCTAVES);
}

const OCTAVES = vec3f(0.57, 0.29, 0.14);

/** The same, before they are added up, for what goes by one of them alone. */
fn octaves(p: vec2f) -> vec3f {
  return vec3f(noise(p), noise(p * 2.13 + 17.0), noise(p * 4.37 + 41.0));
}

/** Where a point of the ground is on the maps of the place. */
fn mapUv(p: vec2f) -> vec2f {
  return (p - AREA.xy) / AREA.zw;
}

fn groundAt(p: vec2f) -> f32 {
  let q = clamp(p - AREA.xy, vec2f(0.0), AREA.zw - 1.001);
  let i = vec2i(floor(q));
  let f = fract(q);
  let top = mix(textureLoad(heights, i, 0).r, textureLoad(heights, i + vec2i(1, 0), 0).r, f.x);
  let below = mix(textureLoad(heights, i + vec2i(0, 1), 0).r, textureLoad(heights, i + vec2i(1, 1), 0).r, f.x);
  return mix(top, below, f.y);
}

/** The height of what the rain lands on, which is the bridge where there is one. */
fn floorAt(p: vec2f) -> f32 {
  let run = DECK_B.xz - DECK_A.xz;
  let t = dot(p - DECK_A.xz, run) / dot(run, run);
  if (t > 0.0 && t < 1.0 && distance(p, DECK_A.xz + run * t) < DECK_HALF) {
    return mix(DECK_A.y, DECK_B.y, t) + DECK_RISE * 4.0 * t * (1.0 - t);
  }
  return groundAt(p);
}

/** The height of the creek near a point, and far below ground where there is none. */
fn creekLevel(p: vec2f) -> f32 {
  return (textureSampleLevel(damps, smoothly, mapUv(p), 0.0).a - 0.5) * 8.0;
}

/** The ruts of the wheels along a trail, by how far in from its edge a point is. */
fn rutAt(inside: f32) -> f32 {
  let off = (inside - 0.72) / 0.34;
  return exp(-off * off);
}

/**
 * How deep the rain stands on what people walk and drive on, from 0 to 1. Cover is how far inside the
 * trail, the asphalt and the concrete a point is, and broad and mid are cloudy() there, at BROAD and MID.
 * In step with puddleAt in ground.ts.
 */
fn poolAt(cover: vec3f, broad: f32, mid: f32) -> f32 {
  let trail = smoothstep(-0.08, 0.16, cover.x + (mid - 0.5) * 0.7);
  let slab = smoothstep(-0.03, 0.03, cover.z);
  let road = smoothstep(-0.03, 0.03, cover.y);
  // In the ruts of a trail, in the hollows of the rest, and down each gutter
  let onTrail = trail * smoothstep(0.60, 0.66, broad * 0.62 + 0.20 * mid + 0.17 * rutAt(cover.x));
  let onSlab = slab * smoothstep(0.60, 0.68, broad * 0.7 + 0.3 * mid);
  let gutter = 0.8 * (1.0 - smoothstep(0.3, 0.75, cover.y + (mid - 0.5) * 0.4));
  let onRoad = road * max(smoothstep(0.62, 0.655, broad * 0.75 + 0.25 * mid), gutter);
  return max(max(onTrail * (1.0 - slab), onSlab) * (1.0 - road), onRoad);
}

// From light to the colors of the picture. Shade goes to blue, and light to gold.
fn develop(light: vec3f) -> vec3f {
  let x = max(light, vec3f(0.0)) * 0.62;
  let c = saturate(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14));
  let l = luminance(c);
  let toned = mix(vec3f(l), c, 1.16);
  let shaded = mix(toned, vec3f(0.050, 0.072, 0.130), 0.30 * pow(1.0 - l, 4.0));
  return saturate(shaded * mix(vec3f(0.97, 1.0, 1.07), vec3f(1.045, 1.0, 0.915), smoothstep(0.08, 0.6, l)));
}

/** Which thing the water of the creek is, by the number that every surface is drawn with. */
const CREEK_ID = 2.4;

/** The same current carries the brush strokes, bubbles, trailing strands and the rings of the rain. */
const CREEK_PACE = 0.56;

/** The maps keep distances from an edge as a byte. This gives them back in metres. */
fn fromEdge(v: vec4f) -> vec4f {
  return (v - 0.5) * 8.0;
}

/**
 * How thickly grass stands, from trodden earth at 0 to a stand of oats at 1. The large patches are the
 * real ones, seen from the air, and the small ones are made up, of patchesAt. Inside is how far in from
 * the edge of a path this is, in metres.
 */
fn swardAt(patches: vec3f, inside: f32, damp: vec3f) -> f32 {
  let own = damp.b * 0.75 + 0.24 + dot(patches - 0.5, vec3f(0.8, 0.9, 0.5)) - 0.2 * damp.g;
  // Feet and wheels keep the ground along a path bare, further out in some places than in others
  let wide = patches.x * 0.75 + patches.y * 0.25;
  let verge = smoothstep(-0.4 - 4.0 * wide * wide, 0.1, inside);
  // and somebody waters a lawn
  return mix(saturate(own - verge * 0.95), 1.0, smoothstep(0.45, 0.62, damp.r));
}

/** Patches of six metres, of a step or two, and of a tuft. layGround takes them out of noise it has. */
fn patchesAt(p: vec2f) -> vec3f {
  return vec3f(noise(p * BROAD), noise(p * BROAD * 4.37 + 41.0), noise((p * MID + 57.0) * 2.13 + 17.0));
}

/** How fine the noise is that lays the ground. */
const BROAD = 0.16;
const MID = 1.3;

/** Turns a point round the y axis. */
fn spun(p: vec3f, angle: f32) -> vec3f {
  let s = sin(angle);
  let c = cos(angle);
  return vec3f(c * p.x + s * p.z, p.y, c * p.z - s * p.x);
}

/** How the air pushes at a point: long gusts that travel, and a quick flutter. */
fn windAt(p: vec3f) -> vec3f {
  let time = frame.camera.w;
  let gust = noise(p.xz * 0.055 - vec2f(time * 0.55, time * 0.2)) - 0.35;
  let flutter = sin(time * 5.1 + p.x * 2.3 + p.y * 3.1) + sin(time * 3.7 + p.z * 2.9 - p.y * 1.7);
  return vec3f(gust * 1.3 + 0.10 * flutter, 0.05 * flutter, gust * 0.5 + 0.07 * flutter) * frame.sun.w;
}

/**
 * How far off the sun something is, from 0 at it to 1 square to it. Twenty degrees come to a quarter.
 */
fn offSun(dir: vec3f) -> f32 {
  return sqrt(max(1.0 - dot(dir, frame.sun.xyz), 0.0));
}

// The colors of the evening, as light. The film leaves next to no color in what is bright, so each has
// far less green and blue in it than it looks to have.
const GOLD = vec3f(2.40, 1.05, 0.38);
const CORAL = vec3f(1.95, 0.36, 0.16);
const ROSE = vec3f(1.12, 0.23, 0.22);
const ORCHID = vec3f(0.42, 0.21, 0.33);
const VIOLET = vec3f(0.135, 0.145, 0.285);
const PEACH = vec3f(1.18, 0.46, 0.33);
const LILAC = vec3f(0.42, 0.395, 0.50);
const CLEAR = vec3f(0.16, 0.34, 0.60);
const BLUE = vec3f(0.120, 0.315, 0.74);
const SLATE = vec3f(0.275, 0.300, 0.365);

/** Clear sky, washed out along the foot of it. */
fn blueSky(dir: vec3f) -> vec3f {
  return mix(srgb(0.60, 0.76, 0.91), BLUE, smoothstep(0.04, 0.48, dir.y));
}

/** The sky behind the clouds: gold right round the sun, and gray with rain or a washed blue away from it. */
fn clearSky(dir: vec3f) -> vec3f {
  let off = offSun(dir);
  let cool = blueSky(dir);
  // Rosy along the foot of it, and washed clear by the rain higher up
  let foot = mix(PEACH, LILAC, smoothstep(0.07, 0.28, off));
  var warm = mix(foot, CLEAR, smoothstep(0.08, 0.40, dir.y) * smoothstep(0.12, 0.40, off));
  warm = mix(GOLD, warm, smoothstep(0.01, 0.12, off));
  return mix(cool, warm, smoothstep(0.86, 0.42, off));
}

/** The sun itself and the shine round it, which gets through thin cloud. The beams between the trees are made of it. */
fn sunburst(dir: vec3f) -> vec3f {
  let near = saturate(dot(dir, frame.sun.xyz));
  // Redder the further out, or the shine would bleach the clouds. That much is left when they are over it.
  let out_ = frame.detail.z;
  return vec3f(0.40, 0.115, 0.04) * mix(0.45, 1.0, out_) * pow(near, 60.0)
    + vec3f(1.95, 0.85, 0.30) * out_ * pow(near, 300.0)
    + vec3f(8.0, 5.6, 2.8) * out_ * out_ * pow(near, 3600.0);
}

/**
 * The middle of the stroke of the brush that a point of the evening sky lies in, for all of the stroke
 * to be of the color that belongs there. They are broad and solid, bend with one another, and some lie
 * over the rest at another slant.
 */
fn strokeAt(dir: vec3f) -> vec4f {
  // The sky round the sun laid flat, with nothing stretched
  let toSun = frame.sun.xyz;
  let side = normalize(vec3f(-toSun.z, 0.0, toSun.x));
  let above = cross(side, toSun);
  let flat = vec2f(dot(dir, side), dot(dir, above)) / (1.0 + dot(dir, toSun));
  let bend = vec2f(noise(flat * 3.1 + 5.0), noise(flat * 3.1 + 61.0)) - 0.5;
  let edge = vec2f(noise(flat * 85.0 + 9.0), noise(flat * 85.0 + 71.0)) - 0.5;
  let bent = flat + bend * 0.34 + edge * 0.006;

  var middle = vec2f(0.0);
  var which = 0.0;
  for (var layer = 1; layer >= 0; layer--) {
    let turned = select(vec2f(0.94, 0.34), vec2f(0.98, -0.17), layer == 1);
    let long = select(vec2f(0.066, 0.0095), vec2f(0.046, 0.0072), layer == 1);
    let at = vec2f(dot(bent, turned), dot(bent, vec2f(-turned.y, turned.x))) / long;
    let row = floor(at.y);
    // One end of it is ahead of the other, by more in some than in others
    let start = hashCell(i32(row), 7 + layer);
    let along = at.x + start * 5.0 + (fract(at.y) - 0.5) * mix(0.15, 0.55, start);
    let cell = floor(along);
    which = hashCell(i32(cell) + layer * 911, i32(row) + 131);
    // Its ends are round
    let end = abs(fract(along) - 0.5) * 2.0;
    let across = abs(fract(at.y) - 0.5) * 2.0;
    if (layer == 1 && (which > 0.55 || pow(end, 6.0) + across * across * across > 0.95)) { continue; }
    let from_ = vec2f(cell + 0.5 - along, row + 0.5 - at.y) * long;
    middle = flat + from_.x * turned + from_.y * vec2f(-turned.y, turned.x);
    break;
  }
  let square = dot(middle, middle);
  return vec4f(normalize((side * middle.x + above * middle.y) * 2.0 + toSun * (1.0 - square)), fract(which * 17.0));
}

/** How much of the evening there is this far off the sun. The rest of the sky is not laid on in strokes. */
fn eveningIn(off: f32) -> f32 {
  return smoothstep(0.90, 0.45, off);
}

/**
 * The light of the air between here and there, blue with rain and rosy towards the sun, and how much
 * it hides of what is behind it.
 */
fn airTo(p: vec3f) -> vec4f {
  let ray = p - frame.camera.xyz;
  let away = length(ray);
  let toward = saturate(dot(ray / max(away, 0.001), frame.sun.xyz));
  let thick = airOver(away, toward);
  return vec4f(airToward(toward) * thick, thick);
}

/**
 * The color of that air, by how nearly it is looked through toward the sun. It is the color of the foot
 * of the sky behind it, so it is gold no further from the sun than the sky is. See clearSky.
 */
fn airToward(toward: f32) -> vec3f {
  let off = sqrt(max(1.0 - toward, 0.0));
  // Through rose and lilac, for blue and gold make brown
  let cool = mix(vec3f(0.42, 0.40, 0.53), vec3f(0.36, 0.44, 0.62), smoothstep(0.36, 0.62, off));
  let warm = mix(vec3f(1.70, 0.80, 0.42), PEACH * 0.8, smoothstep(0.08, 0.26, off));
  return mix(cool, warm, smoothstep(0.40, 0.14, off) * mix(0.45, 1.0, frame.detail.z));
}

/** How much so many meters of it hide. */
fn airOver(away: f32, toward: f32) -> f32 {
  return min(1.0 - exp(-away * mix(0.0036, 0.0066, toward * toward)), 0.93);
}

/** How much of a pixel is the child, by its number. Everything else has one under 55, and leaves have one under nothing. */
fn childCover(id: f32) -> f32 {
  return smoothstep(0.25, 0.75, (id - 45.0) / 55.0);
}

/** The number of a blade of grass. It is next to that of the ground, so that no line is drawn between them. */
const GRASS_ID = 0.71;

fn isGrass(id: f32) -> bool {
  return abs(id - GRASS_ID) < 0.007;
}

/** A color, or the light from one, where the sky hardly gets in: a deeper, bluer one of the same. */
fn inNook(color: vec3f, much: f32) -> vec3f {
  let hue = color / max(max(color.r, max(color.g, color.b)), 0.001);
  return color * (1.0 - (1.0 - mix(vec3f(0.10, 0.11, 0.18), hue, 0.22)) * much);
}

struct ScreenOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
};

/** A triangle that covers the screen, for the passes that work on the whole picture. */
fn cornerOfScreen(vertex: u32) -> ScreenOut {
  var out: ScreenOut;
  let corner = vec2f(f32((vertex << 1u) & 2u), f32(vertex & 2u));
  out.clip = vec4f(corner * 2.0 - 1.0, 0.0, 1.0);
  out.uv = vec2f(corner.x, 1.0 - corner.y);
  return out;
}

/** The way the eye looks through a point of the screen. */
fn lookThrough(uv: vec2f) -> vec3f {
  let ndc = vec2f(uv.x, 1.0 - uv.y) * 2.0 - 1.0;
  let far = frame.inverseViewProjection * vec4f(ndc, 1.0, 1.0);
  return normalize(far.xyz / far.w - frame.camera.xyz);
}

/** The way the eye faces, which is the fourth row of its view. */
fn facing() -> vec3f {
  return vec3f(frame.steadyViewProjection[0].w, frame.steadyViewProjection[1].w, frame.steadyViewProjection[2].w);
}
