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
  // Where the leaves of a hedge make way for the eye, the dark inside of it sinks into the ground
  var p = position;
  if (u32(mark.x) == HEDGE) { p.y -= 3.0 * (1.0 - clearOfView(p)); }
  return landAt(p, normal, mark);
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

/** Rows of places for what is strewn about, each row pushed along by its own amount, so that nothing lines up across them. */
fn strewn(q: vec2f) -> vec2f {
  return vec2f(q.x + 9.0 * hashCell(i32(floor(q.y)), 733), q.y);
}

/** Small stones lying in what is laid on the ground: lighter or darker than it, from -1 to 1. */
fn stones(p: vec2f, wide: f32, share: f32, footprint: f32) -> f32 {
  // Smaller than a pixel, they are only gray
  if (footprint > wide * 0.5) { return 0.0; }
  let q = strewn(p / wide);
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

/**
 * What lies about at the end of a dry summer: twigs, chips of bark, acorns, crumbled leaves of last year
 * the color of the earth, and stalks of dead grass. Wood and stalks are how likely either is to lie on a
 * hand's breadth of ground.
 */
fn fallen(p: vec2f, wood: f32, stalks: f32, footprint: f32) -> vec4f {
  var out = vec4f(0.0);
  for (var i = 0; i < 2; i++) {
    let wide = 0.11 + 0.12 * f32(i);
    if (footprint > wide * 0.4) { continue; }
    // Squares that lie askew, or it would show that there are rows of them
    let q = vec2f(p.x * 0.83 - p.y * 0.56, p.x * 0.56 + p.y * 0.83) / wide + f32(i) * 7.3;
    let cell = vec2i(floor(q));
    let seed = hashCell(cell.x, cell.y);
    let isStalk = seed > 1.0 - stalks;
    if (seed > wood && !isStalk) { continue; }
    let turn = hashCell(cell.x + 31, cell.y) * TAU;
    let sort = hashCell(cell.x + 5, cell.y + 9);
    let isTwig = isStalk || sort < 0.34;
    let small = mix(0.45, 1.0, hashCell(cell.x + 43, cell.y + 3));
    let o = (fract(q) - 0.5 - (vec2f(hashCell(cell.x, cell.y + 57), hashCell(cell.x + 77, cell.y)) - 0.5) * select(0.62, 0.1, isTwig)) / small;
    var along = vec2f(cos(turn) * o.x + sin(turn) * o.y, cos(turn) * o.y - sin(turn) * o.x);
    // Neither a twig nor a stalk is quite straight, and each is thinner to one end
    along.y += (along.x * along.x - 0.04) * (sort - 0.17) * select(1.6, 0.5, isStalk);
    let thin = max(abs(along.y) * wide / select(0.028, 0.018, isStalk) + along.x * 0.12, abs(along.x) * 0.60);
    // A chip has corners, an acorn or a small stone has none
    let chip = max(abs(along.x) * 0.95 + abs(along.y) * 0.5, abs(along.y) * 2.1);
    let nut = length(along * vec2f(1.7, 2.3));
    let shape = select(select(nut, chip, sort < 0.82), thin, isTwig);
    let cover = (1.0 - smoothstep(0.24, 0.30, shape)) * saturate(select(1.5, 1.3, isTwig) - footprint / (wide * small) * select(3.4, 12.0, isTwig));
    var color = mix(srgb(0.36, 0.26, 0.18), srgb(0.55, 0.42, 0.29), hashCell(cell.x + 23, cell.y + 9));
    if (isStalk) { color = srgb(0.72, 0.61, 0.42); }
    out = mix(out, vec4f(color * (0.7 + 0.5 * hashCell(cell.x + 19, cell.y)), 1.0), cover);
  }
  return out;
}

fn layGround(p: vec3f, n: vec3f, away: f32, footprint: f32) -> Ground {
  let uv = mapUv(p.xz);
  let cover = fromEdge(textureSampleLevel(covers, smoothly, uv, 0.0));
  let groundMap = textureSampleLevel(damps, smoothly, uv, 0.0);
  let damp = groundMap.rgb;
  let broadly = octaves(p.xz * BROAD);
  let middling = octaves(p.xz * MID + 57.0);
  let broad = dot(broadly, OCTAVES);
  let mid = dot(middling, OCTAVES);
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
  var bare = 0.0;
  var overgrown = 0.0;
  if (max(trail, max(slab, road)) < 1.0) {
    // Grass, and earth wherever it is thin, darker under the trees with last year's leaves
    let tone = pow(textureSampleLevel(tones, smoothly, uv, 0.0).rgb, vec3f(2.2));
    color = meadow(p.xz, damp.r, tone, rough);
    let sward = swardAt(vec3f(broadly.xz, middling.y), cover.x, damp);
    bare = 1.0 - smoothstep(0.12, 0.62, sward + (rough - 0.5) * 0.35);
    // What little sky gets down between tall grass
    overgrown = 0.8 * smoothstep(0.25, 0.8, sward) * (1.0 - smoothstep(0.45, 0.62, damp.r));
    let shaded = smoothstep(0.25, 0.9, shade + (mid - 0.5) * 0.7) * (1.0 - 0.6 * smoothstep(0.5, 0.8, damp.r));
    let earth = mix(srgb(0.33, 0.25, 0.17), srgb(0.50, 0.38, 0.23), rough) * mix(vec3f(1.62, 1.66, 1.95), vec3f(1.0), shaded);
    color = inNook(mix(color, earth, max(bare, shaded)), overgrown);
  }

  // The high, pale gravel darkens down to a scalloped wet line.
  let bed = smoothstep(-0.3, 0.7, cover.w + (mid - 0.5) * 2.2);
  var waterline = 0.0;
  if (bed > 0.0) {
    let high = p.y - (groundMap.a - 0.5) * 8.0 + 0.083 * (fine - 0.5) + 0.097 * (mid - 0.5);
    waterline = 1.0 - smoothstep(0.023, 0.124, high);
    let beach = smoothstep(0.91, 0.99, n.y);
    let stones = gravelAt(p.xz, footprint);
    let pale = mix(stones, vec3f(0.405, 0.38, 0.36) + (stones - 0.24) * 1.31, beach * 0.90);
    color = mix(color, mix(pale, stones * vec3f(0.62, 0.66, 0.76), waterline), bed);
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
  // Feet and wheels keep the middle of a path clear. What they kick aside gathers along its edges, in
  // drifts, thickest under the trees.
  let inside = max(cover.x, max(cover.y, cover.z));
  let edge = exp(-pow((inside - 0.06) / 0.24, 2.0));
  let strewn = mix(0.10 + 0.42 * shade + 0.10 * bare, 0.0, smoothstep(0.0, 0.42, inside + (mid - 0.5) * 0.3)) + edge * (0.14 + 0.5 * shade);
  let litter = fallen(p.xz, saturate(strewn * smoothstep(0.30, 0.68, 0.5 * mid + 0.5 * broad + 0.22 * shade)) * (1.0 - water) * (1.0 - bed), 0.8 * bare * mid * (1.0 - max(made, bed)), footprint);
  color = mix(color, litter.rgb, litter.a * 0.9);
  id = mix(id, id + 0.22, litter.a * made);

  // Everything is darker for being wet, and standing water shows the sky
  let film = max(road * 0.30, max(slab * 0.20, trail * 0.14));
  color *= mix(1.0, 0.66, max(film, bed * 0.28));
  color = mix(color, color * vec3f(0.42, 0.44, 0.48), water * (1.0 - litter.a));
  out.color = color;
  out.id = mix(id, id + 0.3, water * made);
  out.gloss = max(max(film * (0.6 + 0.8 * mid), water), 0.09 * waterline * bed) * (1.0 - litter.a);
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

/** What build.py says of a house: its roof in the top three bits, its walls in the next, and a number of its own. */
fn houseCode(mark: f32) -> u32 {
  return u32(mark * 256.0 + 0.5);
}

/** Only the church is white under a grey roof. */
fn isChurch(code: u32) -> bool {
  return code >> 2u == 27u;
}

/** The church and the plain house across from it have dark boards along their edges. */
fn hasDarkTrim(code: u32) -> bool {
  return isChurch(code) || ((code >> 2u) & 7u) == 6u;
}

/** In the order of WALLS in build.py: cream, clay, mist, white, tan, siding, taupe and slate. */
fn wallColor(code: u32) -> vec3f {
  switch (code >> 2u) & 7u {
    case 0u: { return srgb(0.80, 0.70, 0.56); }
    case 1u: { return srgb(0.57, 0.41, 0.35); }
    case 2u: { return srgb(0.62, 0.68, 0.66); }
    case 3u: { return srgb(0.88, 0.86, 0.81); }
    case 4u: { return srgb(0.68, 0.61, 0.51); }
    case 5u: { return srgb(0.89, 0.87, 0.82); }
    case 6u: { return srgb(0.60, 0.51, 0.40); }
    default: { return srgb(0.40, 0.43, 0.45); }
  }
}

/** White boards or gray ones, each lapped over the next one down. */
fn isLapped(code: u32) -> bool {
  let wall = (code >> 2u) & 7u;
  return wall == 5u || wall == 7u;
}

/** In the order of ROOFS in build.py: light, brown, red, grey, tan and black. */
fn roofColor(code: u32) -> vec3f {
  switch code >> 5u {
    case 0u: { return srgb(0.70, 0.68, 0.65); }
    case 1u: { return srgb(0.43, 0.36, 0.32); }
    case 2u: { return srgb(0.56, 0.31, 0.24); }
    case 3u: { return srgb(0.36, 0.37, 0.41); }
    case 4u: { return srgb(0.53, 0.47, 0.40); }
    default: { return srgb(0.25, 0.27, 0.31); }
  }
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
  // Under a roof the normal is short, by how much of the sky is out of sight. See addHouses.
  it.open = saturate((length(in.normal) - 0.25) / 0.72);
  // and nothing but the floor lights a ceiling
  if (it.n.y < -0.35) { it.open *= 0.45; }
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
      let creek = creekAt(p, in.mark, toEye, footprint);
      it.color = creek.color;
      it.n = normalize(vec3f(creek.slope.x, 1.0, creek.slope.y));
      normal = it.n;
      gloss = creek.gloss;
      glow = vec3f(0.22, 0.28, 0.30) * creek.foam;
      id = CREEK_ID;
      // Marks on the paper. Once there is color, rings are drawn over the picture. See ringVertex.
      let near = (1.0 - smoothstep(12.0, 34.0, away)) * (1.0 - smoothstep(0.55, 0.95, frame.painting.y));
      if (near > 0.0) { wet = 0.5 * near * max(ripples(p.xz, 0.5, 70, footprint), ripples(p.xz + 0.4, 0.7, 700, footprint)); }
    }
    case ROCK: {
      let high = p.y - in.mark.y + (grain - 0.5) * 0.04;
      let dry = smoothstep(0.01, 0.12, high);
      let face = flat * sign(dot(flat, toEye));
      it.n = normalize(mix(it.n, face, 0.28));
      // Cool seams and flecks of ochre on the planes that catch the light.
      let tint = fract(in.mark.x * 2.0);
      let stone = mix(srgb(0.29, 0.32, 0.36), srgb(0.56, 0.48, 0.39), tint);
      let seam = noise(vec2f(p.x - p.z, p.y * 3.4 + p.z) * 8.0 + grain * 3.0);
      let facet = 0.65 + 0.43 * smoothstep(0.41, 0.54, grain + (seam - 0.5) * 0.23) + 0.18 * it.wander;
      let light = smoothstep(0.67, 0.74, it.wander * 0.61 + seam * 0.39) * saturate(it.n.y);
      it.color = mix(stone * facet, srgb(0.75, 0.67, 0.50), light * 0.65);
      if (footprint < 0.05) {
        let streak = noise3(p * vec3f(4.7, 6.1, 4.7));
        let vein = abs(fract(dot(p, vec3f(1.4, 5.8, -0.7)) + 0.62 * streak + 0.125 * seam) - 0.5);
        let speck = noise3(p * 44.0);
        let near = 1.0 - smoothstep(0.014, 0.05, footprint);
        it.color *= 1.0 + near * (0.64 * (speck - 0.5) + 0.52 * (streak - 0.5));
        it.color += near * (1.0 - smoothstep(0.012, 0.059, vein)) * smoothstep(0.46, 0.76, streak) * vec3f(0.088, 0.073, 0.056);
      }
      it.color *= mix(vec3f(0.30, 0.44, 0.51), vec3f(1.0), dry);
      let moss = wetMoss(p, p.y - in.mark.y, normalize(in.normal), in.mark.x, footprint);
      it.color = mix(it.color, moss.rgb, moss.a);
      it.open = 0.57 + 0.43 * dry;
      gloss = (1.0 - dry) * 0.24 * (1.0 - 0.87 * moss.a);
      id += 0.62 * tint;
    }
    case STUCCO: {
      // Which house, and a color to go with its roof
      let house = in.mark.y;
      it.color = wallColor(houseCode(house)) * mix(0.88, 1.06, grain);
      let along = dot(p, normalize(vec3f(-in.normal.z, 0.0, in.normal.x) + vec3f(1e-5, 0.0, 0.0)));
      let base = groundAt(p.xz);
      // Some have panes of their own, where they really are
      let isOwn = (houseCode(house) & 3u) == 3u;
      if (isChurch(houseCode(house))) {
        // Upright boards, with a groove between each and the next
        let groove = 0.5 - abs(fract(along / 0.41) - 0.5);
        it.color *= 1.0 - 0.2 * (1.0 - smoothstep(0.02, 0.05 + footprint * 2.0, groove)) * (1.0 - smoothstep(0.02, 0.09, footprint));
        if (isOwn) { break; }
        // Tall, narrow and dark, three to a group
        let group = abs((fract(along / 6.4) - 0.5) * 6.4);
        let q = vec2f(select(abs(group - 0.72), group, group < 0.36), p.y - base - 1.45);
        let pane = step(q.x, 0.17) * step(abs(q.y), 0.95);
        it.color = mix(it.color, srgb(0.12, 0.14, 0.18), pane);
        gloss = pane * 0.35;
        id += 0.8 * pane;
        break;
      }
      if (isLapped(houseCode(house))) {
        let lap = fract((p.y - base) / 0.19);
        it.color *= 1.0 - 0.3 * (1.0 - smoothstep(0.03, 0.12 + footprint * 3.0, lap)) * (1.0 - smoothstep(0.03, 0.12, footprint));
      }
      if (isOwn) { break; }
      // Windows along the walls, and a lamp on behind some of them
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
      let code = houseCode(in.mark.y);
      let own = f32(code & 3u) / 3.0;
      it.color = roofColor(code);
      // Rows of shingles, one shade and then another
      let row = p.y * 7.0 + 0.3 * own;
      it.color *= mix(0.84, 1.1, hashCell(i32(floor(row)), i32(floor((p.x + p.z) * 1.7 + 0.5 * floor(row))))) * mix(0.9, 1.1, own);
      gloss = 0.22;
    }
    case PANE: {
      // Dark by day, but for those with a lamp on behind them, and the roof lights that have the sky in them
      let isLit = step(0.4, in.mark.x) * step(in.mark.x, 0.7);
      let isSky = step(0.7, in.mark.x);
      it.color = mix(srgb(0.11, 0.14, 0.18), srgb(0.55, 0.68, 0.74), isSky);
      let rooms = noise(vec2f((p.x + p.z) * 1.3, p.y * 1.1));
      glow = isLit * vec3f(1.05, 0.56, 0.20) * smoothstep(0.25, 0.8, rooms) * (0.5 + 0.7 * grain);
      gloss = 0.45;
      id += 0.9 * isLit;
    }
    // Under the eaves, or whiter, the rails along the bank
    case TRIM: { it.color = mix(select(srgb(0.80, 0.77, 0.72), srgb(0.20, 0.18, 0.18), hasDarkTrim(houseCode(in.mark.y))), srgb(0.90, 0.90, 0.87) * mix(0.8, 1.05, grain), step(0.5, in.mark.x)); }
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
    // Left to rust, which keeps it from rusting through, or painted black for a lamp
    case STEEL: { it.color = mix(mix(srgb(0.30, 0.17, 0.12), srgb(0.50, 0.29, 0.18), grain), srgb(0.13, 0.14, 0.16), step(0.5, in.mark.x)); gloss = 0.1; }
    case ROAD: {
      it.color = mix(mix(srgb(0.26, 0.27, 0.30), srgb(0.40, 0.40, 0.43), grain), srgb(0.58, 0.56, 0.53) * mix(0.84, 1.06, grain), step(0.5, in.mark.x));
      gloss = 0.3 * saturate(it.n.y) * (0.5 + grain);
      id = 0.0;
    }
    // Bare, or a curb that is painted red to keep cars from it
    case CONCRETE: { it.color = mix(srgb(0.60, 0.59, 0.57), srgb(0.66, 0.20, 0.17), step(0.5, in.mark.x)) * mix(0.82, 1.08, grain); }
    case CASTIRON: {
      // Red paint that the sun has turned to pink, but not where it is sheltered, a pale ring, a dark top and worn nuts
      let stuff = u32(in.mark.x * 4.0);
      let open = in.mark.y;
      let runs = noise(vec2f((p.x - p.z) * 34.0, p.y * 4.0)) * 0.6 + noise(p.xz * 60.0 + p.y * 45.0) * 0.4;
      let faded = saturate(smoothstep(0.35, 0.95, open) * 0.85 + 0.25 * it.n.y + 0.7 * (runs - 0.5));
      it.color = mix(srgb(0.55, 0.23, 0.19), srgb(0.83, 0.61, 0.55), faded);
      if (stuff == 1u) { it.color = mix(srgb(0.66, 0.45, 0.38), srgb(0.88, 0.77, 0.69), faded); }
      if (stuff == 2u) { it.color = srgb(0.16, 0.16, 0.18) * mix(0.8, 1.3, runs); }
      if (stuff == 3u) { it.color = mix(srgb(0.33, 0.18, 0.13), srgb(0.66, 0.42, 0.35), faded); }
      // Rust runs out of the seams
      it.color = mix(it.color, srgb(0.34, 0.19, 0.13), 0.6 * smoothstep(0.55, 0.2, open) * f32(stuff != 2u));
      // Most of what light there is in the shade comes from where the sun is, and none out of a seam
      let bright = 0.5 + 0.5 * dot(it.n, normalize(vec3f(frame.sun.x, 0.8, frame.sun.z)));
      it.open = open * open * mix(0.1, 1.0, bright);
      it.color *= mix(0.42, 1.0, smoothstep(0.15, 0.85, open)) * mix(0.66, 1.06, bright);
      gloss = 0.4 * mix(0.5, 1.0, runs);
      id += f32(stuff) * 0.7;
    }
    case PAINT: {
      it.color = array<vec3f, 3>(srgb(0.86, 0.86, 0.83), srgb(0.88, 0.62, 0.12), srgb(0.24, 0.42, 0.72))[u32(in.mark.y + 0.5)] * mix(0.7, 1.0, grain);
      gloss = 0.3;
      id = 1.0;
    }
    case STAIN: {
      it.color = mix(srgb(0.19, 0.16, 0.15), srgb(0.29, 0.25, 0.23), grain);
      gloss = 0.15;
    }
    case BLADE: {
      it.color = mix(srgb(0.27, 0.38, 0.25), srgb(0.50, 0.58, 0.40), grain) * mix(0.55, 1.05, smoothstep(0.0, 0.4, p.y - groundAt(p.xz)));
      it.thin = 0.25;
    }
    case BRICK: {
      // Courses of brick with pale mortar between them. Flat on the ground they lie the same way.
      let isFlat = abs(in.normal.y) > 0.6;
      let along = dot(p, normalize(vec3f(-in.normal.z, 0.0, in.normal.x) + vec3f(1e-5, 0.0, 0.0)));
      if (in.mark.x > 0.5) {
        // or blocks of tan concrete, stained where the rain runs down and where it splashes up
        let high = p.y - groundAt(p.xz);
        var b = vec2f(along, high) / vec2f(0.406, 0.203);
        b.x += 0.5 * (floor(b.y) - 2.0 * floor(floor(b.y) * 0.5));
        let near = 1.0 - smoothstep(0.03, 0.12, footprint);
        let gap = max(smoothstep(0.465, 0.485, abs(fract(b.x) - 0.5)), smoothstep(0.43, 0.47, abs(fract(b.y) - 0.5)));
        let runs = noise(vec2f(along * 2.3, high * 0.25));
        it.color = srgb(0.62, 0.54, 0.44) * mix(1.0, mix(0.88, 1.08, hashCell(i32(floor(b.x)), i32(floor(b.y)))), near) * mix(0.84, 1.06, grain);
        it.color *= (1.0 - 0.30 * gap * near) * (1.0 - 0.24 * smoothstep(0.45, 0.8, runs) * smoothstep(0.4, 1.9, high)) * mix(0.72, 1.0, smoothstep(0.0, 0.45, high + 0.2 * (grain - 0.5)));
        break;
      }
      var q = vec2f(along, p.y) / vec2f(0.215, 0.076);
      if (isFlat) { q = p.xz / vec2f(0.215, 0.108); }
      let course = floor(q.y);
      q.x += 0.5 * (course - 2.0 * floor(course * 0.5));
      let one = hashCell(i32(floor(q.x)), i32(course));
      let near = 1.0 - smoothstep(0.02, 0.07, footprint);
      let joint = max(smoothstep(0.44, 0.48, abs(fract(q.x) - 0.5)), smoothstep(0.36, 0.44, abs(fract(q.y) - 0.5)));
      let baked = mix(srgb(0.36, 0.26, 0.23), srgb(0.56, 0.42, 0.36), mix(0.5, one, 0.3 + 0.7 * near)) * mix(0.84, 1.1, grain);
      it.color = mix(baked, srgb(0.55, 0.50, 0.45), 0.7 * joint * near);
      gloss = 0.2 * saturate(it.n.y);
    }
    case HEDGE: { it.color = mix(srgb(0.12, 0.20, 0.09), srgb(0.22, 0.33, 0.13), grain); it.open = 0.7; }
    case PALM: {
      // Diamonds where old leaves were cut, all the way up. Near the walk the trunk is built with a boss
      // for each, as many round and as many to the metre as here: see addPalm.
      let radial = normalize(in.normal);
      let built = in.mark.x;
      let turn = atan2(radial.z, radial.x) / TAU * 11.0;
      // Where they are built they have to be where the corners of the mesh are
      let warp = (noise(vec2f(turn * 1.7, p.y * 3.1) + in.mark.y * 40.0) - 0.5) * 0.34 * (1.0 - built);
      let cut = vec2f(turn + p.y * 3.3, turn - p.y * 3.3) + warp;
      let q = fract(cut) - 0.5;
      let one = hashCell(i32(floor(cut.x)), i32(floor(cut.y)));
      let scar = smoothstep(0.50, 0.26, max(abs(q.x), abs(q.y)) + 0.08 * one);
      // Each scar juts out at its lower lip
      let lip = saturate(0.5 - (q.x - q.y) * 0.9);
      it.color = mix(srgb(0.30, 0.245, 0.21), mix(srgb(0.42, 0.35, 0.29), srgb(0.58, 0.49, 0.40), one), scar * mix(0.55, 1.0, lip));
      it.color *= mix(0.85, 1.12, grain);
      it.open = mix(0.6, 1.0, scar);
      id += 0.2 * one;
      // The boss is a low pyramid with its point toward that lip. Higher up, and on a palm far from the
      // walk, the light falls as if it were there, and where it is built the mesh says how it lies.
      let point = vec2f(-0.15, 0.15);
      let off = q - point;
      let reach = vec2f(0.5) - sign(off) * point;
      let share = abs(off) / reach;
      let rise = (0.7 + 0.6 * one) * 0.05 * -select(vec2f(0.0, sign(off.y) / reach.y), vec2f(sign(off.x) / reach.x, 0.0), share.x > share.y);
      let lit = normalize(radial - vec3f(-radial.z, 0.0, radial.x) * (rise.x + rise.y) * 4.4 - vec3f(0.0, (rise.x - rise.y) * 3.3, 0.0));
      let facet = flat * sign(dot(flat, toEye));
      // Only part of the way, or half of every boss is black where the sun comes from the side
      it.n = normalize(mix(radial, mix(lit, facet, built), 0.62 * (1.0 - smoothstep(0.03, 0.12, footprint))));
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
