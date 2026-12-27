// Pale, water-worn chips of quartz, ochre and slate. Give each a dark seat
// in the grit and an off-centre plane facing the sun, even below the surface.
// Laid in rows that run the way of `turn`, a cosine and a sine, for no two sizes to line up.
fn peaGravel(p: vec2f, size: f32, turn: vec2f, footprint: f32) -> vec4f {
  let pixel = footprint / size;
  if (pixel >= 0.72) { return vec4f(0.0); }
  // Each row is pushed along by its own amount, so that no chip stands over the one in the next
  let q = strewn(vec2f(turn.x * p.x - turn.y * p.y, turn.y * p.x + turn.x * p.y) / size);
  let i = vec2i(floor(q));
  let seed = hashCell(i.x, i.y + 86);
  let fleck = hashCell(i.x + 318, i.y);
  let angle = TAU * hashCell(i.x, i.y + 124);
  let axis = vec2f(cos(angle), sin(angle));
  // They are of all sizes, most of them small. Each lies where it likes in the room it has, and here and there none does
  let edge = 0.12 + 0.29 * pow(hashCell(i.x + 21, i.y), 1.25);
  let room = max(0.46 - 1.15 * edge, 0.0);
  let offset = fract(q) - 0.5 - (vec2f(hashCell(i.x + 5, i.y + 61), hashCell(i.x + 43, i.y + 7)) * 2.0 - 1.0) * room;
  let there = step(hashCell(i.x + 57, i.y + 9), 0.88);
  let o = vec2f(dot(offset, axis), dot(offset, vec2f(-axis.y, axis.x)));
  let worn = noise(q * 4.7 + 11.0);
  let corner = max(abs(o.x + 0.35 * o.y), abs(o.y - 0.18 * o.x) * (0.83 + fleck));
  let dist = mix(length(o * vec2f(1.0, 0.84 + fleck)), corner, 0.67) + 0.104 * (worn - 0.5);
  let aa = 0.03 + pixel * 0.29;
  let face = there * (1.0 - smoothstep(edge - aa, edge + aa, dist));
  let seat = there * (1.0 - smoothstep(edge - aa, edge + aa + 0.09, dist));
  let pebble = mix(srgb(0.26, 0.275, 0.30), srgb(0.78, 0.75, 0.695), seed);
  let tint = mix(pebble, pebble * vec3f(1.14, 0.86, 0.64), smoothstep(0.57, 0.99, fleck));
  let sun = normalize(frame.sun.xz);
  let lit = 0.50 + 0.63 * smoothstep(-0.10, 0.20, dot(offset, vec2f(turn.x * sun.x - turn.y * sun.y, turn.y * sun.x + turn.x * sun.y)) + 0.18 * worn);
  return vec4f(tint * (0.23 + 0.77 * face) * lit * (0.75 + 0.49 * worn), seat * (1.0 - smoothstep(0.29, 0.72, pixel)));
}

fn gravelAt(p: vec2f, footprint: f32) -> vec3f {
  let bars = cloudy(p * vec2f(0.55, 0.92));
  let q = p + 0.15 * vec2f(noise(p * 1.8), noise(p * 1.4 + 29.0))
    + 0.046 * vec2f(noise(p * 10.7), noise(p * 9.3 + 18.0));
  let sand = mix(srgb(0.385, 0.325, 0.26), srgb(0.715, 0.63, 0.51), bars);
  let rubble = 0.74 * stones(q, 0.37, 0.78, footprint);
  var color = sand * (0.76 + 0.35 * noise(p * 9.0) + rubble);
  let fine = peaGravel(q + 5.8, 0.042, vec2f(0.8253, 0.5646), footprint);
  let coarse = peaGravel(q + 0.6, 0.102, vec2f(0.9211, -0.3894), footprint);
  let scatter = smoothstep(0.28, 0.64, bars * 0.55 + 0.45 * noise(p * 2.8));
  color *= 1.0 + (noise(p * 47.0) - 0.5) * 0.78 * (1.0 - smoothstep(0.01, 0.043, footprint));
  color = mix(color, fine.rgb, fine.a * (0.44 + 0.54 * scatter));
  return mix(color, coarse.rgb, coarse.a * (0.29 + 0.69 * scatter));
}

// Water darkens the roots of the moss. Warm yellow-green tips catch light on the exposed faces.
fn wetMoss(p: vec3f, high: f32, normal: vec3f, mark: f32, footprint: f32) -> vec4f {
  if (mark < 0.5 || footprint >= 0.25 || high > 0.32) { return vec4f(0.0); }
  // Lasting shelter from the canopy and north-facing stone. Today's passing
  // shadows change the light on a patch, never the shape of the patch itself.
  let canopy = textureSampleLevel(damps, smoothly, mapUv(p.xz), 0.0).g;
  let shelter = saturate(0.14 + 0.84 * canopy - 0.33 * normal.z - 0.12 * normal.y);
  let q = p + fract(2.0 * mark) * 37.0;
  let carpet = 0.65 * noise3(q * 4.2) + 0.35 * noise3(q * 11.5 + 8.0);
  let nap = noise3(q * 49.0);
  let mottled = carpet + 0.19 * (nap - 0.5);
  let dampLine = 0.067 + 0.155 * shelter + 0.085 * (carpet - 0.5);
  let moist = 1.0 - smoothstep(0.36 * dampLine, dampLine + 0.05, high);
  let growth = smoothstep(0.60, 0.80, mottled + 0.17 * shelter + 0.062 * moist) * moist;
  let tips = smoothstep(0.39, 0.88, carpet * 0.43 + nap * 0.57);
  let color = mix(srgb(0.10, 0.165, 0.058), srgb(0.325, 0.404, 0.151), tips);
  return vec4f(color * mix(0.49, 1.0, smoothstep(0.0, 0.15, high)), growth * (1.0 - smoothstep(0.04, 0.25, footprint)));
}

// Thin shells follow the actual rock. Every layer samples the same roots so the tips
// stay attached under a moving camera. The highest layers let the stone show through.
struct MossOut {
  @builtin(position) clip: vec4f,
  @location(0) root: vec3f,
  @location(1) normal: vec3f,
  @location(2) mark: vec2f,
  @location(3) @interpolate(flat) height: f32,
  @location(4) world: vec3f,
};

@vertex
fn mossVertex(@location(0) p: vec3f, @location(1) normal: vec3f, @location(2) mark: vec2f, @builtin(instance_index) layer: u32) -> MossOut {
  var out: MossOut;
  let height = 1.0 - f32(layer) / MOSS_LAYERS;
  let near = 1.0 - smoothstep(8.0, 15.0, distance(p, frame.camera.xyz));
  let up = normalize(normal + vec3f(0.0, 0.23, 0.0));
  let world = p + up * (0.033 * height * near);
  out.clip = project(world);
  out.root = p;
  out.world = world;
  out.normal = normal;
  out.mark = vec2f(fract(mark.x),mark.y);
  out.height = height;
  return out;
}

@fragment
fn mossFragment(in: MossOut) -> SceneOut {
  let n = normalize(in.normal);
  let high = in.root.y - in.mark.y;
  let moss = wetMoss(in.root, high, n, in.mark.x, 0.0);
  let fiber = noise3(in.root * 117.0);
  let tufts = noise3(in.root * 23.0 + 40.0);
  let length = moss.a * (0.19 + 0.41 * tufts + 0.53 * fiber) * smoothstep(-0.02, 0.07, high);
  if (in.height > length) { discard; }
  let sun = sunOnLeaf(in.world);
  let tip = smoothstep(0.27, 0.94, in.height + 0.26 * (fiber - 0.5));
  let color = mix(moss.rgb * 0.65, srgb(0.38, 0.49, 0.185), tip);
  let light = saturate(dot(n, frame.sun.xyz) * 0.74 + 0.26 + (tufts - 0.5) * 0.65);
  let sky = SKYLIGHT * (0.51 + 0.66 * in.height);
  let lit = color * (sky + SUNLIGHT * light * sun) * (0.75 + 0.46 * fiber);
  var out: SceneOut;
  out.color = vec4f(haze(lit, in.world), 0.0);
  out.surface = vec4f(n.xz, 6.0 + f32(ROCK) * 1.7 + fract(2.0 * in.mark.x) * 0.62, 1.0 / in.clip.w);
  out.velocity = motionVector(in.clip.xy, frame.previousViewProjection * vec4f(in.world,1.0));
  return out;
}

// The same current carries the brush strokes, bubbles and trailing strands.
const CREEK_PACE = 0.56;

struct Stream {
  color: vec3f,
  slope: vec2f,
  gloss: f32,
  foam: f32,
};

fn creekAt(p: vec3f, mark: vec2f, eye: vec3f, footprint: f32) -> Stream {
  let size = vec2f(textureDimensions(eddies));
  let uv = vec2f(mark.y * CURRENT_SCALE / size.x, mark.x);
  let current = textureSampleLevel(eddies, smoothly, uv, 0.0);
  let pocket = textureSampleLevel(pockets, smoothly, uv, 0.0);
  let bend = (current.rg * 255.0 - 128.0) / 128.0;
  let channel = vec2f(mark.y, (mark.x - 0.5) * size.y / CURRENT_SCALE);
  let bow = 0.55 * noise(channel * vec2f(0.55, 0.64));
  // Short, crossing wakes at a riffle still carry the same underlying current.
  let stream = channel + bend * vec2f(0.67, 0.83) + vec2f(0.0, bow);
  // The survey starts upstream. Follow it around the bends, with finer ripples overtaking the broad strokes.
  let time = frame.camera.w * CREEK_PACE;
  let flow = stream - vec2f(time * 0.83, 0.0);
  let wash = noise(flow * vec2f(0.94, 2.8));
  let curl = vec2f(noise(flow * 2.6 + 8.0), wash) - 0.5;
  let sweep = flow + curl * (0.21 + current.b * 0.35);
  let brush = noise(sweep * vec2f(3.2, 10.0) + wash * 1.6);
  let chop = noise((stream - vec2f(time * 1.07, 0.0)) * vec2f(5.2, 8.6) + curl * 2.3);
  let near = 1.0 - smoothstep(0.045, 0.22, footprint);
  let broken = mix(wash, 0.70 * brush + 0.30 * chop, near);
  let roll = (pocket.rg * 255.0 - 128.0) / 127.0;
  var slope = ((vec2f(broken, chop) - 0.5) * (0.095 + current.b * 0.16) + roll * 0.06) * near;

  // Little standing waves form over submerged shoulders. Fine ripples overtake
  // them and break into glints, separated by smooth stretches in the lee.
  let fine = (1.0 - smoothstep(0.012, 0.068, footprint)) * (1.0 - 0.78 * pocket.b);
  var flash = 0.0;
  if (fine > 0.0) {
    let wave = noise((channel - vec2f(time * 0.74, 0.0)) * vec2f(14.0, 23.0) + wash * 3.0);
    let crossWave = noise((channel - vec2f(time * 1.18, 0.0)) * vec2f(25.0, 10.0) + wave * 1.7);
    let ridge = smoothstep(0.56, 0.89, wave * 0.62 + crossWave * 0.38);
    slope += fine * (0.038 + 0.16 * current.b) * (vec2f(wave, crossWave) - 0.5);
    flash = fine * ridge * (0.036 + current.b * 0.61);
  }

  // A fixed bed seen through a moving lens. Little pools of jade between warm gravel shelves.
  let gravel = cloudy(p.xz * 1.65);
  let shelf = 0.16 * smoothstep(0.4, 0.85, gravel) + 0.035 * noise(p.xz * 14.0);
  let depth = p.y - groundAt(p.xz);
  let covered = smoothstep(-0.025, 0.025, depth);
  let bottom = p.xz - (eye.xz * 0.59 + slope * 1.65) * depth;
  let deep = 1.0 - exp(-max(depth - shelf * 0.43, depth * 0.62) * 4.4);
  let pool = mix(srgb(0.11, 0.27, 0.28), srgb(0.24, 0.44, 0.395), noise(p.xz * 0.63));
  let bed = gravelAt(bottom, footprint) * mix(vec3f(0.79, 0.71, 0.65), vec3f(0.62, 0.80, 0.74), covered);
  var color = mix(bed, pool, saturate(deep)) * (1.0 - 0.64 * current.a);
  color *= 0.82 + covered * (0.19 * wash + 0.29 * smoothstep(0.49, 0.60, broken));

  // A little submerged growth under the floating islands. Leave clear
  // gravel between them and keep both the spray and exposed bars free of it.
  var mat = 0.0;
  if (depth > 0.0 && depth < 0.29) {
    let root = channel + bend * 0.44 + vec2f(0.23, 0.38) * gravel;
    let weed = cloudy(root * vec2f(1.82, 2.9));
    let tendrils = noise(root * vec2f(11.0, 24.0) + curl * 0.35);
    let shallow = covered * (1.0 - smoothstep(0.07, 0.29, depth));
    let still = max(pocket.a, current.a * 0.58) * (1.0 - current.b);
    mat = smoothstep(0.70, 0.88, weed + 0.19 * still + 0.13 * tendrils) * shallow;
    let strands = mix(srgb(0.115, 0.23, 0.12), srgb(0.31, 0.39, 0.17), tendrils);
    color = mix(color, strands, mat * 0.72);
  }

  // A little pale water over the stones. The individual bubbles are drawn over it.
  let glint = smoothstep(0.80, 0.88, broken) * near * covered;
  let foam = (flash + (0.05 + 0.14 * smoothstep(0.37, 0.83, chop)) * current.b) * near * covered;
  color = mix(color, srgb(0.61, 0.79, 0.79), glint * 0.34);
  color = mix(color, srgb(0.68, 0.81, 0.80), foam);
  let gloss = covered * (1.0 - 0.70 * mat) * (0.48 + 0.38 * deep) * (1.0 - foam) * (1.0 - 0.52 * current.a);
  return Stream(color, slope, gloss, foam);
}
