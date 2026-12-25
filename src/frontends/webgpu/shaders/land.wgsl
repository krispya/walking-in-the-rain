// The ground, the creek, and what people have built.

struct LandOut {
  @builtin(position) clip: vec4f,
  @location(0) previous: vec4f,
  @location(1) world: vec3f,
  @location(2) normal: vec3f,
  // Two numbers that mean something to each kind of surface
  @location(3) mark: vec2f,
  @location(4) @interpolate(flat) kind: u32,
};

fn landAt(position: vec3f, normal: vec3f, mark: vec2f) -> LandOut {
  var out: LandOut;
  out.kind = u32(mark.x);
  out.world = position;
  out.normal = normal;
  out.mark = vec2f(fract(mark.x), mark.y);
  out.clip = project(position);
  out.previous = frame.previousViewProjection * vec4f(position, 1.0);
  return out;
}

@vertex
fn landVertex(
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) mark: vec2f
) -> LandOut {
  return landAt(position, normal, mark);
}

/** The bare ground, a block of it at a time, over the heights of the survey. See indexGround. */
@vertex
fn groundVertex(@builtin(vertex_index) index: u32, @builtin(instance_index) block: u32) -> LandOut {
  let across = (u32(AREA.z) + BLOCK) / BLOCK;
  let last = vec2i(AREA.zw);
  let corner = vec2u(index % (BLOCK + 1u), index / (BLOCK + 1u));
  let at = min(vec2i(vec2u(block % across, block / across) * BLOCK + corner), last);
  let slope = vec2f(
    textureLoad(heights, vec2i(max(at.x - 1, 0), at.y), 0).r - textureLoad(heights, vec2i(min(at.x + 1, last.x), at.y), 0).r,
    textureLoad(heights, vec2i(at.x, max(at.y - 1, 0)), 0).r - textureLoad(heights, vec2i(at.x, min(at.y + 1, last.y)), 0).r);
  let position = vec3f(AREA.x + f32(at.x), textureLoad(heights, at, 0).r, AREA.y + f32(at.y));
  return landAt(position, normalize(vec3f(slope.x, 2.0, slope.y)), vec2f(f32(GROUND), 0.0));
}

// Rings where drops land. Footprint is how many metres of ground a pixel covers.
fn ripples(p: vec2f, wide: f32, salt: i32, footprint: f32) -> f32 {
  let q = p / wide;
  let i = vec2i(floor(q));
  let seed = hashCell(i.x + salt, i.y);
  let age = fract(frame.camera.w * (0.9 + 0.6 * seed) + seed * 17.0);
  let shift = vec2f(hashCell(i.x + salt + 91, i.y), hashCell(i.x + salt + 173, i.y)) - 0.5;
  let r = length(fract(q) - 0.5 - shift * 0.34);
  let pixel = footprint / wide;
  let line = max(0.035, pixel * 0.9);
  let ring = 1.0 - smoothstep(0.0, line, abs(r - age * 0.32));
  return ring * (1.0 - age) * (1.0 - age) * step(seed, 0.8) * saturate(0.24 / max(pixel, 0.001) - 0.5);
}

/** Small stones lying in what is laid on the ground: lighter or darker than it, from -1 to 1. */
fn stones(p: vec2f, wide: f32, share: f32, footprint: f32) -> f32 {
  // Smaller than a pixel, they are only gray
  if (footprint > wide * 0.5) { return 0.0; }
  let q = p / wide;
  let cell = vec2i(floor(q));
  let seed = hashCell(cell.x + 211, cell.y);
  if (seed > share) { return 0.0; }
  let o = fract(q) - 0.5 - (vec2f(hashCell(cell.x, cell.y + 5), hashCell(cell.x + 9, cell.y)) - 0.5) * 0.5;
  let round = length(o * vec2f(1.0, 0.75 + 0.6 * hashCell(cell.x + 3, cell.y + 3)));
  let stone = 1.0 - smoothstep(0.17, 0.25, round);
  // Each has a lit side and a dark one
  let side = 0.55 + 0.45 * smoothstep(-0.06, 0.06, dot(o, normalize(frame.sun.xz)));
  return stone * (hashCell(cell.x + 17, cell.y + 31) * 2.0 - 0.8) * side * saturate(1.5 - footprint / wide * 3.0);
}

struct Ground {
  color: vec3f,
  id: f32,
  wet: f32,
  gloss: f32,
  n: vec3f,
};

/** Dry oats and brome gone to gold, and green where there is water or somebody waters it. */
fn meadow(p: vec2f, lush: f32, tone: vec3f, rough: f32) -> vec3f {
  let gold = mix(srgb(0.52, 0.40, 0.24), srgb(0.78, 0.66, 0.44), rough);
  let green = mix(srgb(0.22, 0.35, 0.15), srgb(0.40, 0.50, 0.20), rough);
  let color = mix(gold, green, smoothstep(0.30, 0.62, lush + (rough - 0.5) * 0.3));
  return color * mix(vec3f(1.0), tone / max(luminance(tone), 0.05), 0.22) * mix(0.8, 1.15, luminance(tone));
}

/** Leaves the wind has already brought down, in the colors of the trees over them. */
fn fallen(p: vec2f, amount: f32, footprint: f32) -> vec4f {
  var out = vec4f(0.0);
  for (var i = 0; i < 2; i++) {
    let wide = 0.16 + 0.09 * f32(i);
    if (footprint > wide * 0.53) { continue; }
    let q = p / wide + f32(i) * 7.3;
    let cell = vec2i(floor(q));
    let seed = hashCell(cell.x, cell.y);
    if (seed > amount) { continue; }
    let turn = hashCell(cell.x + 31, cell.y) * TAU;
    let o = fract(q) - 0.5 - (vec2f(hashCell(cell.x, cell.y + 57), hashCell(cell.x + 77, cell.y)) - 0.5) * 0.4;
    let along = vec2f(cos(turn) * o.x + sin(turn) * o.y, cos(turn) * o.y - sin(turn) * o.x);
    let leaf = length(along * vec2f(1.0, 1.9 + abs(along.x) * 2.0));
    let cover = (1.0 - smoothstep(0.24, 0.30, leaf)) * saturate(1.6 - footprint / wide * 3.0);
    let color = mix(srgb(0.86, 0.60, 0.16), srgb(0.62, 0.32, 0.13), hashCell(cell.x + 5, cell.y + 9));
    out = mix(out, vec4f(color * (0.7 + 0.5 * hashCell(cell.x + 19, cell.y)), 1.0), cover);
  }
  return out;
}

fn layGround(p: vec3f, n: vec3f, away: f32, footprint: f32) -> Ground {
  let uv = mapUv(p.xz);
  let cover = fromEdge(textureSampleLevel(covers, smoothly, uv, 0.0));
  let damp = textureSampleLevel(damps, smoothly, uv, 0.0).rg;
  let broad = cloudy(p.xz * 0.16);
  let mid = cloudy(p.xz * 1.3 + 57.0);
  let fine = noise(p.xz * 17.0);
  let rough = 0.55 * mid + 0.45 * mix(fine, 0.5, saturate(footprint * 12.0));
  var out: Ground;
  out.n = n;

  let shade = damp.g;
  let trail = smoothstep(-0.08, 0.16, cover.x + (mid - 0.5) * 0.7);
  let slab = smoothstep(-0.03, 0.03, cover.z);
  let road = smoothstep(-0.03, 0.03, cover.y);
  var color = vec3f(0.0);
  var id = 0.7;
  if (max(trail, max(slab, road)) < 1.0) {
    // Grass, and under the trees bare earth and last year's leaves
    let tone = pow(textureSampleLevel(tones, smoothly, uv, 0.0).rgb, vec3f(2.2));
    color = meadow(p.xz, damp.r, tone, rough);
    color = mix(color, mix(srgb(0.33, 0.25, 0.17), srgb(0.50, 0.38, 0.23), rough), smoothstep(0.25, 0.9, shade + (mid - 0.5) * 0.7) * (1.0 - 0.6 * smoothstep(0.5, 0.8, damp.r)));
  }

  // The creek bed is bars of tan gravel, with silt between them and a few larger cobbles
  let bed = smoothstep(-0.3, 0.7, cover.w + (mid - 0.5) * 2.2);
  if (bed > 0.0) {
    let rubble = mix(noise(p.xz * 5.0), 0.5, saturate(footprint * 4.0));
    let gravel = mix(srgb(0.42, 0.37, 0.31), srgb(0.64, 0.58, 0.49), saturate(0.65 * broad + 0.35 * mid + 0.3 * (rubble - 0.5)));
    color = mix(color, gravel * (1.0 + 0.34 * stones(p.xz, 0.30, 0.45, footprint) + 0.22 * stones(p.xz + 7.7, 0.13, 0.6, footprint)), bed);
    id = mix(id, 1.4, bed);
  }

  // The trail: packed dirt and a little gravel, with a rut for each wheel, where the rain stands
  var water = 0.0;
  if (trail > 0.0) {
    let dirt = mix(srgb(0.45, 0.35, 0.26), srgb(0.69, 0.57, 0.44), rough * 0.8 + 0.2 * fine);
    let rut = exp(-pow((cover.x - 0.72) / 0.34, 2.0));
    let pebbles = stones(p.xz, 0.045, 0.62, footprint) * 0.30 + stones(p.xz + 3.1, 0.021, 0.7, footprint) * 0.24;
    color = mix(color, dirt * mix(1.0, 0.72, rut) * (1.0 + pebbles * mix(1.0, 0.35, rut)), trail);
    id = mix(id, 0.0, trail);
    water = trail * smoothstep(0.60, 0.66, broad * 0.62 + 0.20 * mid + 0.17 * rut);
  }

  // Concrete, with a joint every step or so
  if (slab > 0.0) {
    let e = 1.0;
    let slope = vec2f(
      textureSampleLevel(covers, smoothly, uv + vec2f(e, 0.0) / AREA.zw, 0.0).b - textureSampleLevel(covers, smoothly, uv - vec2f(e, 0.0) / AREA.zw, 0.0).b,
      textureSampleLevel(covers, smoothly, uv + vec2f(0.0, e) / AREA.zw, 0.0).b - textureSampleLevel(covers, smoothly, uv - vec2f(0.0, e) / AREA.zw, 0.0).b);
    let run = select(p.x, p.z, abs(slope.x) > abs(slope.y)) / 1.52;
    let joint = 1.0 - smoothstep(0.006, 0.016 + footprint, abs(fract(run) - 0.5) * 1.52);
    var paving = mix(srgb(0.55, 0.54, 0.54), srgb(0.72, 0.70, 0.67), 0.35 + 0.4 * mid + 0.25 * fine);
    paving *= (1.0 + 0.16 * stones(p.xz, 0.014, 0.5, footprint)) * mix(0.86, 1.05, hashCell(i32(floor(run + 0.5)), 3)) * (1.0 - 0.5 * joint);
    color = mix(color, paving, slab);
    id = mix(id, 0.36, slab);
    water = max(water * (1.0 - slab), slab * smoothstep(0.60, 0.68, broad * 0.7 + 0.3 * mid));
  }

  // Asphalt, black with wet, and a stream down each gutter
  if (road > 0.0) {
    let worn = mix(srgb(0.25, 0.26, 0.29), srgb(0.42, 0.42, 0.45), 0.35 * fine + 0.65 * mid);
    color = mix(color, worn * (1.0 + 0.45 * stones(p.xz, 0.016, 0.6, footprint)), road);
    id = mix(id, 0.0, road);
    let gutter = road * (1.0 - smoothstep(0.3, 0.75, cover.y + (mid - 0.5) * 0.4));
    water = max(water * (1.0 - road), road * max(smoothstep(0.62, 0.655, broad * 0.75 + 0.25 * mid), gutter * 0.8));
  }
  // and the curb it runs along
  let curb = (1.0 - smoothstep(0.05, 0.09, abs(cover.y + 0.08))) * smoothstep(-0.5, -0.1, cover.z);
  color = mix(color, srgb(0.66, 0.65, 0.63), curb);
  id = mix(id, 1.1, curb);

  let made = max(trail, max(slab, road));
  let leaves = fallen(p.xz, saturate(shade * 0.55 + 0.03) * mix(1.0, 0.55, water) * (1.0 - bed), footprint);
  color = mix(color, leaves.rgb, leaves.a * 0.92);
  id = mix(id, id + 0.5, leaves.a * made);

  // Everything is darker for being wet, and standing water shows the sky
  let film = max(road * 0.30, max(slab * 0.20, trail * 0.14));
  color *= mix(1.0, 0.66, max(film, bed * 0.6));
  color = mix(color, color * vec3f(0.42, 0.44, 0.48), water * (1.0 - leaves.a));
  out.color = color;
  out.id = mix(id, id + 0.3, water * made);
  out.gloss = max(film * (0.6 + 0.8 * mid), water) * (1.0 - leaves.a);
  let near = 1.0 - smoothstep(9.0, 24.0, away);
  var rings = 0.0;
  if (near > 0.0) {
    rings = max(ripples(p.xz, 0.44, 0, footprint), ripples(p.xz + 0.31, 0.62, 400, footprint));
  }
  out.wet = rings * near * (0.34 + 0.3 * water) * mix(1.0, made, frame.painting.y);
  // Rings tip the water, and so the reflection in it
  let tip = water * near * rings;
  out.n = normalize(n + vec3f(0.35 * tip, 0.0, 0.25 * tip));
  return out;
}

@fragment
fn landFragment(in: LandOut) -> SceneOut {
  let p = in.world;
  let flat = normalize(cross(dpdx(p), dpdy(p)));
  let footprint = max(length(dpdx(p.xz)), length(dpdy(p.xz)));
  let away = distance(frame.camera.xyz, p);
  let toEye = (frame.camera.xyz - p) / away;
  var it: Lit;
  it.n = normalize(in.normal);
  if (dot(it.n, toEye) < 0.0 && in.kind != GROUND) { it.n = -it.n; }
  it.open = 1.0;
  it.thin = 0.0;
  it.wander = cloudy(p.xz * 3.1 + p.y * 2.7);
  var grain = 0.0;
  if (in.kind != GROUND) { grain = cloudy(vec2f(p.x + p.z, p.y * 1.3) * 2.6); }
  var id = 6.0 + f32(in.kind) * 1.7;
  var wet = 0.0;
  var gloss = 0.0;
  var glow = vec3f(0.0);
  var normal = it.n;

  switch in.kind {
    case GROUND: {
      let ground = layGround(p, it.n, away, footprint);
      it.color = ground.color;
      it.n = ground.n;
      it.open = 1.0 - 0.42 * textureSampleLevel(damps, smoothly, mapUv(p.xz), 0.0).g;
      id = ground.id;
      wet = ground.wet;
      gloss = ground.gloss;
      normal = ground.n * 0.35;
      // The child's feet are in the wet, and take a little of the light
      let q = p.xz - frame.child.xz;
      let under = exp(-dot(q, q) * 16.0) * step(abs(p.y - frame.child.y), 0.3);
      wet += 0.16 * under;
      it.open *= 1.0 - 0.5 * under;
    }
    case WATER: {
      let time = frame.camera.w;
      let flow = vec2f(in.mark.y * 0.5 + time * 0.55, dot(p.xz, vec2f(0.3, 1.0)) * 2.2);
      let streaks = cloudy(flow * 1.7);
      // Brown with what the rain has washed down
      it.color = mix(srgb(0.17, 0.19, 0.17), srgb(0.46, 0.43, 0.35), streaks);
      it.n = normalize(vec3f((noise(flow * 5.0) - 0.5) * 0.16, 1.0, (noise(flow * 5.0 + 31.0) - 0.5) * 0.16));
      gloss = 0.9;
      id = 2.4;
      let near = 1.0 - smoothstep(12.0, 34.0, away);
      wet = 0.5 * near * max(ripples(p.xz, 0.5, 70, footprint), ripples(p.xz + 0.4, 0.7, 700, footprint));
      normal = vec3f(0.0);
    }
    case STUCCO: {
      // Which house, and a color to go with its roof
      let house = in.mark.y;
      let pick = fract(house * 7.31);
      it.color = mix(srgb(0.80, 0.70, 0.56), srgb(0.70, 0.56, 0.44), step(0.35, pick));
      it.color = mix(it.color, srgb(0.62, 0.68, 0.66), step(0.72, pick));
      it.color *= mix(0.88, 1.06, grain);
      // Windows along the walls, and a lamp on behind some of them
      let along = dot(p, normalize(vec3f(-flat.z, 0.0, flat.x) + vec3f(1e-5, 0.0, 0.0)));
      let base = groundAt(p.xz);
      let bay = along / 3.1 + house * 13.0;
      let q = vec2f(abs(fract(bay) - 0.5) * 3.1, p.y - base - 1.5);
      let seed = hashCell(i32(floor(bay)), i32(house * 4096.0));
      if (seed < 0.62 && abs(q.y) < 0.68 && q.x < 0.80) {
        let pane = step(abs(q.y), 0.58) * step(q.x, 0.70) * step(0.035, q.x);
        let lamp = step(seed, 0.27);
        it.color = mix(srgb(0.85, 0.83, 0.79), srgb(0.13, 0.16, 0.20), pane);
        glow = pane * lamp * vec3f(2.3, 1.22, 0.42) * (0.75 + 0.35 * noise(vec2f(q.x * 9.0, floor(bay))));
        gloss = pane * 0.35;
        id += 0.8 * pane + 0.4;
      }
    }
    case ROOF, FLATROOF: {
      let family = floor(in.mark.y * 4.0);
      let own = fract(in.mark.y * 4.0);
      it.color = srgb(0.70, 0.68, 0.65);
      if (family == 1.0) { it.color = srgb(0.43, 0.36, 0.32); }
      if (family == 2.0) { it.color = srgb(0.56, 0.31, 0.24); }
      if (family == 3.0) { it.color = srgb(0.36, 0.37, 0.41); }
      // Rows of shingles, one shade and then another
      let row = p.y * 7.0 + 0.3 * own;
      it.color *= mix(0.84, 1.1, hashCell(i32(floor(row)), i32(floor((p.x + p.z) * 1.7 + 0.5 * floor(row))))) * mix(0.9, 1.1, own);
      gloss = 0.22;
    }
    // Under the eaves, or whiter, the rails along the bank
    case TRIM: { it.color = mix(srgb(0.80, 0.77, 0.72), srgb(0.90, 0.90, 0.87) * mix(0.8, 1.05, grain), step(0.5, in.mark.x)); }
    case FENCE: {
      // Redwood, red while it is new and silver in the end, and darker at the foot where it stays wet
      let board = floor(in.mark.y);
      let own = hashCell(i32(board), 5);
      it.color = mix(mix(srgb(0.44, 0.24, 0.16), srgb(0.62, 0.40, 0.27), own), mix(srgb(0.38, 0.33, 0.29), srgb(0.58, 0.52, 0.46), own), smoothstep(0.15, 0.85, in.mark.x));
      it.color *= mix(0.78, 1.12, noise(vec2f((p.x + p.z) * 46.0, p.y * 3.0)));
      it.color = mix(it.color, srgb(0.27, 0.24, 0.21), 0.5 * smoothstep(0.5, 0.0, in.mark.y - board));
      id += in.mark.x * 0.6;
    }
    case TANK: {
      it.color = srgb(0.74, 0.76, 0.70) * mix(0.9, 1.05, noise(vec2f((p.x + p.z) * 0.9, p.y * 0.25)));
      gloss = 0.12;
    }
    case TIMBER: {
      it.color = mix(srgb(0.33, 0.27, 0.23), srgb(0.52, 0.44, 0.37), fract(in.mark.y * 5.3)) * mix(0.84, 1.1, grain);
      gloss = 0.3 * saturate(it.n.y);
      wet = 0.3 * saturate(it.n.y) * ripples(p.xz, 0.4, 900, footprint) * (1.0 - smoothstep(6.0, 18.0, away));
      id += in.mark.x * 1.2;
    }
    // Left to rust, which keeps it from rusting through
    case STEEL: { it.color = mix(srgb(0.30, 0.17, 0.12), srgb(0.50, 0.29, 0.18), grain); gloss = 0.1; }
    case ROAD: {
      it.color = mix(mix(srgb(0.26, 0.27, 0.30), srgb(0.40, 0.40, 0.43), grain), srgb(0.58, 0.56, 0.53) * mix(0.84, 1.06, grain), step(0.5, in.mark.x));
      gloss = 0.3 * saturate(it.n.y) * (0.5 + grain);
      id = 0.0;
    }
    case CONCRETE: { it.color = srgb(0.60, 0.59, 0.57) * mix(0.82, 1.08, grain); }
    case PAINT: { it.color = mix(srgb(0.86, 0.86, 0.83), srgb(0.88, 0.62, 0.12), step(0.5, in.mark.y)) * mix(0.7, 1.0, grain); gloss = 0.3; id = 1.0; }
    case PALM: {
      // Diamonds where old leaves were cut, all the way up
      let turn = atan2(it.n.z, it.n.x) / TAU * 11.0;
      let warp = (noise(vec2f(turn * 1.7, p.y * 3.1) + in.mark.y * 40.0) - 0.5) * 0.34;
      let cut = vec2f(turn + p.y * 3.3, turn - p.y * 3.3) + warp;
      let q = fract(cut) - 0.5;
      let one = hashCell(i32(floor(cut.x)), i32(floor(cut.y)));
      let scar = smoothstep(0.50, 0.26, max(abs(q.x), abs(q.y)) + 0.08 * one);
      // Each scar juts out at its lower lip
      let lip = saturate(0.5 - (q.x - q.y) * 0.9);
      it.color = mix(srgb(0.33, 0.27, 0.23), mix(srgb(0.42, 0.35, 0.29), srgb(0.58, 0.49, 0.40), one), scar * mix(0.55, 1.0, lip));
      it.color *= mix(0.85, 1.12, grain);
      it.open = mix(0.75, 1.0, scar);
      id += 0.2 * one;
    }
    default: {}
  }
  it.sun = sunAt(p, flat * sign(dot(flat, toEye)));
  // Even the glow of the wet is less in the shadow of the child or a car
  let under = max(underChild(p), underCar(p)) * step(0.5, it.n.y);
  it.open *= 1.0 - under;
  it.color *= 1.0 - 0.45 * under;
  gloss *= 1.0 - 0.6 * under;
  var out: SceneOut;
  out.color = vec4f(haze(lightUp(p, it) + glow, p), wet);
  out.surface = vec4f(normal.xz, id, 1.0 / in.clip.w);
  out.velocity = motionVector(in.clip.xy, in.previous);
  out.gloss = vec2f(gloss, step(0.75, it.n.y));
  return out;
}

struct PrintOut {
  @builtin(position) clip: vec4f,
  @location(0) sole: vec2f,
  @location(1) @interpolate(flat) age: f32,
};

@vertex
fn printVertex(
  @location(0) place: vec4f,
  // How far it has washed out, from 0 to 1, and which foot
  @location(1) state: vec2f,
  @builtin(vertex_index) vertex: u32
) -> PrintOut {
  let corner = vec2f(f32(vertex & 1u), f32(vertex >> 1u)) * 2.0 - 1.0;
  let q = corner * 0.26;
  let s = sin(place.w);
  let c = cos(place.w);
  var out: PrintOut;
  // y runs towards the toe, which is towards negative z before it is turned
  var world = vec3f(place.x + c * q.x - s * q.y, place.y, place.z - s * q.x - c * q.y);
  world.y = max(place.y, floorAt(world.xz)) + 0.012;
  out.sole = vec2f(q.x * mix(1.0, -1.0, state.y), q.y);
  out.age = state.x;
  out.clip = frame.viewProjection * vec4f(world, 1.0);
  return out;
}

@fragment
fn printFragment(in: PrintOut) -> SceneOut {
  // The sole of a boot runs from 6 cm behind the ankle to 14 in front of it
  let p = in.sole + (noise(in.sole * 70.0) - 0.5) * 0.006;
  let ball = length((p - vec2f(0.003, 0.083)) / vec2f(0.047, 0.066));
  let heel = length((p - vec2f(-0.002, -0.034)) / vec2f(0.040, 0.034));
  let print = 1.0 - smoothstep(0.88, 1.04, min(ball, heel));
  let tread = 0.66 + 0.34 * smoothstep(-0.3, 0.3, sin(p.y * 360.0));
  // The wet it squeezed out runs a little way round it, and a ring goes out as it lands
  let round = length((p - vec2f(0.0, 0.04)) * vec2f(1.25, 1.0));
  let soaked = 0.36 * (1.0 - smoothstep(0.085, 0.17, round + (noise(in.sole * 28.0) - 0.5) * 0.07));
  let since = in.age * 48.0;
  let ring = (1.0 - smoothstep(0.0, 0.007, abs(round - 0.07 - since * 0.26))) * saturate(1.0 - since * 1.7);
  let left = pow(1.0 - in.age, 1.4);
  var out: SceneOut;
  out.color = vec4f(0.0, 0.0, 0.0, max(print * tread, soaked) * left + 0.5 * ring);
  return out;
}
