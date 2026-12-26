// One moving bead per quad. Its centre follows the water and its round rim keeps its shape.
struct Bubble {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) center: vec3f,
  @location(2) tint: vec3f,
};

@vertex
fn foamVertex(
  @location(0) origin: vec4f,
  @location(1) path: vec4f,
  @builtin(instance_index) family: u32,
  @builtin(vertex_index) vertex: u32
) -> Bubble {
  let n = vertex >> 2u;
  let key = (family * 41u + n) * 127u;
  let pick = hash1(key + 41u);
  let size = hash1(key + 17u);
  let jitter = vec2f(hash1(key + 3u), hash1(key + 19u)) - 0.5;
  let time = frame.camera.w;
  let phase = hash1(family + 1187u);
  let pace = hash1(family + 9157u);
  let spread = hash1(family + 97u);
  let reach = path.z;
  let width = abs(path.w);
  let hand = sign(path.w);
  var speed = 0.12;
  if (reach < 0.0) { speed = 0.94 / (-reach + width); }
  if (reach == 0.0) { speed = 0.088; }
  speed *= CREEK_PACE;
  let life = time * speed * (0.78 + 0.4 * pace) + phase + jitter.x * 0.057;
  let age = fract(life);
  let cycle = hash1(family * 71u + u32(floor(life) + 1.0));
  var offset = vec2f(0.0);
  var lift = 0.0;
  var scatter = 0.16;
  var birth = 0.055 + 0.10 * pick;
  if (width == 0.0) {
    // The current pulls a knot into a long, broken thread as it leaves the eddy.
    offset = vec2f(-reach * age * (1.0 + 0.19 * jitter.y), 0.39 * (cycle - 0.5));
    offset.y += 0.093 * sin(phase * TAU + 4.0 * age);
    scatter = 0.11 + 0.21 * age;
  } else if (reach < 0.0) {
    // Part at the upstream lip, join the wake in loose, narrowing strings.
    let run = mix(-width * 0.92, -reach, age);
    let nose = smoothstep(-width * 1.12, 0.0, run);
    let tail = smoothstep(0.0, -reach, run);
    let across = width * (0.20 + 0.78 * nose - 0.41 * tail + 0.32 * (spread - 0.5));
    offset = vec2f(run, hand * across + (cycle - 0.5) * (0.11 + 0.31 * tail));
    scatter = 0.063 + 0.11 * age;
    // Occasional beads jump clear as they strike a rock, then fall back into the wake.
    if (pick < 0.08) {
      let seconds = age / (speed * (0.78 + 0.4 * pace));
      let flight = 0.10 + 0.075 * size;
      lift = 4.905 * seconds * max(0.0, flight - seconds);
      birth = 0.016 * speed;
    }
  } else if (reach > 0.0) {
    // Broken arcs. The inside of each turn overtakes the outer edge.
    let orbit = 0.49 + 0.31 * spread - age * 0.16 + 0.12 * (cycle - 0.5);
    // Most enter on the downstream-moving side of the eddy.
    let start = 4.62 + 0.73 * (cycle - 0.5);
    let turn = start + age * (7.3 - 1.4 * spread + 0.46 * jitter.y);
    offset = vec2f(reach * cos(turn), path.w * sin(turn)) * orbit;
    // The fast current pulls the outer arcs apart and takes some bubbles with it.
    let peel = smoothstep(0.63, 0.98, age) * smoothstep(0.33, 0.78, spread);
    offset.x += peel * reach * 0.74 - (1.0 - smoothstep(0.0, 0.22, age)) * 0.56 * reach;
    offset.y -= peel * path.w * 0.56;
    scatter = 0.052 + 0.072 * spread;
  } else {
    // Small islands of bubbles settle at the bank and break away a little at a time.
    offset = vec2f(0.24 * (age - 0.5) + 0.27 * (spread - 0.5), 0.18 * (pace - 0.5));
    offset.y += 0.036 * sin(time * 1.3 + cycle * TAU + age * 4.0);
    scatter = 0.103 + width * 0.065;
  }
  let wobble = time * (1.4 + 1.7 * pick) + TAU * size;
  offset += jitter * scatter * (0.29 + pick * pick * 1.71) + 0.008 * vec2f(sin(wobble),cos(wobble * 0.82));
  let xz = origin.xz + path.xy * offset.x + vec2f(-path.y, path.x) * offset.y;
  let water = origin.y + origin.w * offset.x;
  let depth = water - groundAt(xz);
  let center = vec3f(xz.x, water + 0.009 + lift, xz.y);
  let away = distance(center, frame.camera.xyz);
  let born = smoothstep(0.0, birth, age);
  let pop = smoothstep(0.68 + 0.25 * size, 0.79 + 0.21 * size, age);
  let visible = born * (1.0 - pop) * smoothstep(0.035, 0.135, depth) * (1.0 - smoothstep(11.0, 22.0, away));
  let packed = (1.0 - smoothstep(0.21, 0.68, pick)) * select(0.44, 1.0, reach == 0.0);
  let radius = (0.0032 + 0.0092 * size * size + 0.010 * packed) * (1.0 + 0.08 * sin(wobble) + pop * 0.28);
  let corner = vec2f(f32(vertex & 1u), f32((vertex >> 1u) & 1u)) * 2.0 - 1.0;
  // A low dome sits just proud of the water. Keep tiny specks soft when they recede.
  let pixel = away / frame.viewport.y;
  let extent = max(radius, pixel * select(1.2, 0.84, SAMPLES == 1u));
  let p = center + vec3f(corner.x, 0.0, corner.y) * (extent * 1.6);
  var out: Bubble;
  out.clip = project(p);
  out.uv = corner * 1.6;
  out.center = center;
  out.tint = vec3f(visible * radius / extent, size, pick);
  return out;
}

@fragment
fn foamFragment(in: Bubble) -> SceneOut {
  let r = length(in.uv);
  let aa = clamp(fwidth(r) * 0.53, 0.08, 0.53);
  // A cluster has a few tiny neighbours joined by thin films, with gaps opening
  // between them as each bubble thins. Smaller isolated beads keep a clear centre.
  let phi = TAU * in.tint.z;
  let axis = vec2f(cos(phi), sin(phi));
  let q = mat2x2f(axis, vec2f(-axis.y, axis.x)) * in.uv;
  let neighbour = min(length(q - vec2f(0.83, 0.37)) + 0.45, length(q + vec2f(0.14, 1.04)) + 0.66);
  let edge = min(r, neighbour + 0.64 * smoothstep(0.15, 0.82, in.tint.z));
  let rim = 1.0 - smoothstep(0.97 - aa, 0.97 + aa, edge);
  let hollow = (1.0 - smoothstep(0.16, 0.68, r)) * smoothstep(0.64, 0.96, in.tint.y);
  let cover = rim * in.tint.x * (0.95 - hollow * 0.58);
  if (cover < 0.015) { discard; }
  let light = sunOnLeaf(in.center);
  let pearl = (1.0 - smoothstep(0.13, 0.48, length(in.uv - frame.sun.xz * 0.57)));
  let color = mix(vec3f(0.60, 0.71, 0.79), vec3f(1.95, 1.83, 1.52), light);
  var out: SceneOut;
  out.color = vec4f(color * (0.70 + 0.47 * in.tint.z + 0.64 * pearl), cover);
  out.gloss = vec2f(cover, 0.0);
  return out;
}
