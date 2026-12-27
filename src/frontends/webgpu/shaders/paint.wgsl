// The painter. Takes the finished world and puts on the paper only as much of it as the walk has
// earned: wet marks first, then pencil lines, then washes of color, and last of all the child. Once
// the color has settled the paper is forgotten, and it is a picture lit by a low sun.

// Only how wet it is, in the last of its four numbers
@group(1) @binding(0) var lights: texture_2d<f32>;
@group(1) @binding(1) var surfaces: texture_2d<f32>;
@group(1) @binding(2) var glows: texture_2d<f32>;
// The finished colors, and how much of each pixel is the child
@group(1) @binding(3) var pictures: texture_2d<f32>;
// The strokes that the child is being painted in, over nothing
@group(1) @binding(4) var strokes: texture_2d<f32>;
@group(1) @binding(5) var bilinear: sampler;

const PAPER = vec3f(0.955, 0.950, 0.935);
const PENCIL = vec3f(0.050, 0.060, 0.105);
const WET = vec3f(0.17, 0.25, 0.40);

struct PaintOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  // The part of the screen that the child is in, from its least corner to its most
  @location(1) @interpolate(flat) child: vec4f,
};

@vertex
fn paintVertex(@builtin(vertex_index) vertex: u32) -> PaintOut {
  let screen = cornerOfScreen(vertex);
  var least = vec2f(1.0);
  var most = vec2f(0.0);
  for (var i = 0; i < 8; i++) {
    let side = vec3f(f32(i & 1), f32((i >> 1) & 1), f32(i >> 2));
    let corner = frame.child.xyz + mix(vec3f(-0.6, -0.15, -0.6), vec3f(0.6, 0.15 + frame.child.w, 0.6), side);
    let clip = frame.steadyViewProjection * vec4f(corner, 1.0);
    if (clip.w < 0.1) { least = vec2f(0.0); most = vec2f(1.0); break; }
    let at = clip.xy / clip.w * vec2f(0.5, -0.5) + 0.5;
    least = min(least, at);
    most = max(most, at);
  }
  return PaintOut(screen.clip, screen.uv, vec4f(least - 0.02, most + 0.02));
}

fn surfaceAt(uv: vec2f) -> vec4f {
  return textureSampleLevel(surfaces, bilinear, uv, 0.0);
}

// Watercolor darkens where more of it lies: light passes through the pigment twice.
fn pigment(c: vec3f, density: f32) -> vec3f {
  return max(c - (c - c * c) * (density - 1.0), vec3f(0.0));
}

// Simplifies the world into flat dabs: of four squares round a pixel, the smoothest wins.
// The child is left out, or their color would run into the paper around them.
fn dabs(uv: vec2f, texel: vec2f) -> vec3f {
  var total = vec4f(0.0);
  for (var sector = 0; sector < 4; sector++) {
    let toward = vec2f(f32(sector & 1), f32(sector >> 1)) * 2.0 - 1.0;
    var sum = vec4f(0.0);
    var squares = vec3f(0.0);
    for (var i = 0; i < DABS * DABS; i++) {
      // Two samples that each fall between pixels do for three that do not
      let reach = select(vec2f(0.35, 0.35) + vec2f(f32(i % DABS), f32(i / DABS)) * 1.25, vec2f(f32(i % DABS), f32(i / DABS)), DABS == 3);
      let c = textureSampleLevel(pictures, bilinear, uv + reach * toward * texel, 0.0);
      let w = 1.001 - c.a;
      sum += vec4f(c.rgb * w, w);
      squares += c.rgb * c.rgb * w;
    }
    let mean = sum.rgb / sum.w;
    let spread = max(squares / sum.w - mean * mean, vec3f(0.0));
    let w = sum.w / pow(0.004 + spread.r + spread.g + spread.b, 2.0);
    total += vec4f(mean * w, w);
  }
  return total.rgb / total.w;
}

struct Edges {
  // Between the things in the world, and where the child is in front of it
  world: f32,
  outline: f32,
  // Between the parts of the child
  folds: f32,
};

fn findEdges(uv: vec2f, reach: vec2f) -> Edges {
  let middle = surfaceAt(uv);
  var out: Edges;
  var low = middle.z;
  var high = middle.z;
  var least = 1.0;
  var most = 0.0;
  var bend = 0.0;
  var turn = 0.0;
  var offsets = array<vec2f, 4>(vec2f(1, 0), vec2f(0, 1), vec2f(0.7, 0.7), vec2f(0.7, -0.7));
  let inverse = 1.0 / middle.w;
  for (var i = 0; i < 4; i++) {
    let a = surfaceAt(uv + offsets[i] * reach);
    let b = surfaceAt(uv - offsets[i] * reach);
    low = min(low, min(a.z, b.z));
    high = max(high, max(a.z, b.z));
    least = min(least, min(childCover(a.z), childCover(b.z)));
    most = max(most, max(childCover(a.z), childCover(b.z)));
    // One over the distance runs straight across anything flat, so only real steps show
    bend = max(bend, abs(1.0 / a.w + 1.0 / b.w - 2.0 * inverse) / inverse);
    turn = max(turn, length(a.xy - b.xy));
  }
  let inside = childCover(middle.z);
  let ids = smoothstep(0.22, 0.6, high - low);
  let steps = smoothstep(0.05, 0.16, bend);
  let creases = smoothstep(0.5, 1.0, turn);
  out.outline = most - least;
  out.world = max(max(ids, steps), creases * 0.8) * (1.0 - most);
  out.folds = max(ids, creases * 0.6) * inside * least;
  return out;
}

@fragment
fn paintFragment(in: PaintOut) -> @location(0) vec4f {
  let size = frame.viewport.xy;
  // Line widths and the grain of the paper follow the height of the picture, not its pixels
  let scale = size.y / 900.0;
  let texel = 1.0 / size;
  let px = in.uv * size / scale;
  let time = frame.camera.w;
  // When the wash has dried, what is left of the paper goes, and all that went into it with it
  let settled = smoothstep(0.80, 1.0, frame.painting.y);
  let isDry = settled >= 1.0;
  let isByChild = all(in.uv > in.child.xy) && all(in.uv < in.child.zw);
  let isDrawn = frame.painting.x > 0.0 && settled * (1.0 - PENCIL_LEFT) < 1.0;

  var filled = in.uv;
  var grain = 0.5;
  var paper = PAPER;
  var blooms = 0.5;
  if (!isDry || isDrawn || isByChild) {
    grain = noise(px * 0.55) * 0.5 + noise(px * 1.3 + 20.0) * 0.5;
  }
  if (!isDry) {
    let loose = vec2f(noise(px / 70.0 + 11.0), noise(px / 70.0 + 83.0)) - 0.5;
    filled += loose * 7.0 * scale * texel * (1.0 - settled);
    blooms = noise(px / 130.0) * 0.6 + noise(px / 37.0 + 5.0) * 0.4;
    paper = PAPER * (1.0 - 0.035 * (grain - 0.5)) * (1.0 - 0.02 * blooms);
  }

  // Where this is in the world, for the paint to spread over
  let dir = lookThrough(in.uv);
  let surface = surfaceAt(in.uv);
  let along = surface.w / max(dot(dir, facing()), 0.01);
  let p = frame.camera.xyz + dir * along;

  // It spreads from the child's feet, along the ground before it climbs. In the end it is everywhere.
  var sketched = 1.0;
  var soak = 1.0;
  if (frame.painting.x < 1.0 || frame.painting.y < 1.0) {
    let distant = smoothstep(100.0, 200.0, along);
    // The evening is laid on a stroke at a time
    var sky = vec4f(dir, 0.5);
    let evening = eveningIn(offSun(dir)) * smoothstep(700.0, 800.0, along);
    if (evening > 0.0 && frame.painting.y < 1.0) {
      let stroke = strokeAt(dir);
      sky = vec4f(normalize(mix(dir, stroke.xyz, evening)), mix(0.5, stroke.w, evening));
    }
    let spread = length(p.xz - frame.child.xz) + 1.15 * max(p.y - frame.child.y, 0.0) * (1.0 - distant)
      + 700.0 * max(sky.y, 0.0) * distant;
    let runs = mix(
      0.5 * noise((p.xz + p.y * 0.7) * 0.25) + 0.32 * noise((p.xz - p.y) * 0.88) + 0.18 * noise(p.xz * 3.75),
      0.5 * noise(sky.xy * 9.0) + 0.3 * noise(sky.xy * 31.0) + 0.2 * sky.w, distant);
    let front = spread * (RUNNING + 0.9 * runs) + 0.6 * runs;
    let linesReach = pow(EVERYTHING, frame.painting.x) - 1.0;
    let colorReach = pow(EVERYTHING, frame.painting.y) - 1.0;
    sketched = smoothstep(0.0, 0.3, 1.0 - front / max(linesReach, 0.001));
    soak = 1.0 - front / max(colorReach, 0.001);
  }
  let washed = smoothstep(0.0, 0.035, soak);

  // A hand is not steady, and draws it a little differently a few times a second
  var edges = Edges(0.0, 0.0, 0.0);
  if (isByChild || (isDrawn && sketched > 0.0)) {
    let beat = floor(time * 5.0);
    let shake = vec2f(noise(px / 46.0 + beat * 7.3), noise(px / 46.0 + 40.0 - beat * 5.1)) - 0.5;
    edges = findEdges(in.uv + shake * 3.0 * scale * texel, 1.15 * scale * texel);
  }
  let childHere = childCover(surface.z);

  // Color. It pools at the edge of a wash as that spreads, and settles into the paper.
  var picture = paper;
  if (washed > 0.0 && childHere < 1.0) {
    // The further off, the broader the brush
    let broad = mix(1.35, mix(0.55, 1.25, smoothstep(6.0, 60.0, along)), settled);
    let flat = dabs(filled, broad * scale * texel);
    picture = flat;
    if (!isDry) {
      let rim = smoothstep(0.0, 0.03, soak) * (1.0 - smoothstep(0.03, 0.16, soak));
      let density = 1.0 + 0.9 * (blooms - 0.5) + 0.7 * (grain - 0.5) + 0.9 * rim;
      let strength = washed * mix(0.45, 0.97, smoothstep(0.0, 0.45, soak));
      let watered = paper * mix(vec3f(1.0), pigment(flat, density), strength);
      picture = mix(watered, flat, settled);
    }
  }

  // Pencil, pressed harder in some places than others and fainter far away
  var pressure = 0.0;
  if (edges.world > 0.0 || isByChild) {
    pressure = 0.45 + 0.55 * noise(px / 19.0 + 30.0);
    let tooth = smoothstep(0.18, 0.55, grain + 0.35 * pressure);
    let faint = mix(1.0, 0.42, smoothstep(12.0, 90.0, along)) * mix(1.0, 0.45, washed) * (1.0 - (1.0 - PENCIL_LEFT) * settled);
    picture *= mix(vec3f(1.0), PENCIL + 0.12, edges.world * sketched * pressure * tooth * faint * 0.86);
  }

  // The marks of the wet
  let wet = saturate(textureSampleLevel(lights, bilinear, in.uv, 0.0).a);
  picture *= mix(vec3f(1.0), mix(WET, vec3f(0.46, 0.48, 0.55), settled), wet * (1.0 - childHere));

  // The child, who is only paper with the rain running round it until the very end
  let nearness = saturate(4.5 / max(surface.w, 0.5));
  let painted = frame.painting.z;
  let isWet = painted > 0.002 && painted < 0.998;
  if (isByChild && (childHere > 0.0 || edges.outline > 0.0 || isWet)) {
    // Water finds its way down the outline in beads and breaks
    let fall = noise(vec2f(px.x * 0.11, px.y * 0.085 - time * 5.5));
    let beads = smoothstep(0.34, 0.62, fall + 0.25 * noise(px * 0.23 - vec2f(0.0, time * 9.0)));
    let rain = saturate(edges.outline * (0.30 + 0.72 * beads) + edges.folds * 0.34 * beads);

    // The rain lets go of them as the brush comes near. When the last of the paint is dry it is the
    // picture itself, and nothing hangs over the edges.
    let outlined = smoothstep(0.0, 0.06, painted);
    let dried = select(smoothstep(0.88, 1.0, painted), 1.0, painted >= 0.998);

    // The color of the child alone, without what is behind
    var sum = vec4f(0.0);
    var ring = array<vec2f, 5>(vec2f(0, 0), vec2f(1, 0), vec2f(-1, 0), vec2f(0, 1), vec2f(0, -1));
    for (var i = 0; i < 5; i++) {
      let c = textureSampleLevel(pictures, bilinear, in.uv + ring[i] * mix(1.2, 0.45, dried) * scale * texel, 0.0);
      let w = c.a * select(0.25, 1.0, i == 0) + 0.0001;
      sum += vec4f(c.rgb * w, w);
    }
    let finished = mix(picture, sum.rgb / sum.w, childHere);
    picture = mix(picture, PAPER * 1.03, childHere);

    let wetLine = rain * (1.0 - outlined) * mix(0.75, 1.0, nearness);
    picture *= mix(vec3f(1.0), WET * 1.15, wetLine);
    // The pen goes on before the paint, which all but hides it
    let penLine = saturate(edges.outline * 0.92 + edges.folds * 0.66) * outlined * (0.62 + 0.38 * pressure);
    let pen = mix(vec3f(1.0), PENCIL + 0.05, penLine * 0.88);
    if (isWet) {
      let laid = textureSampleLevel(strokes, bilinear, in.uv, 0.0);
      picture = picture * pen * (1.0 - laid.a) + laid.rgb * mix(vec3f(1.0), pen, 0.35);
    }
    picture = mix(picture, finished * mix(vec3f(1.0), PENCIL + 0.05, penLine * 0.42), dried);
  }

  // Bright light spills over what is next to it, in front of the child too once there is any color
  let spill = textureSampleLevel(glows, bilinear, in.uv, 0.0).rgb * 0.085;
  let lit = settled * mix(1.0, mix(0.15, 1.0, smoothstep(0.5, 1.0, painted)), childHere);
  picture = 1.0 - (1.0 - picture) * exp(-spill * lit);

  // The corners of the picture fall away
  let corner = in.uv - 0.5;
  picture *= 1.0 - settled * 0.42 * smoothstep(0.18, 0.62, dot(corner, corner) * 1.35);
  // A soft sky would come out in bands where each color has few steps. The upscaler takes the grain out.
  if (GRAIN > 0.0) { picture += GRAIN * (2.0 * hashCell(i32(in.clip.x), i32(in.clip.y) + i32(frame.camera.w * 60.0)) - 1.0); }
  return vec4f(picture, 1.0);
}
