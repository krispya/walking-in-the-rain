// Low, overlapping lobes at the margin. One topology serves a rounded pebble
// and a floating tangle of filaments. Only the latter flexes in the current.
struct ShoreOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) @interpolate(flat) material: vec4f,
};

@vertex
fn shoreVertex(
  @location(0) base: vec4f,
  @location(1) shape: vec4f,
  @builtin(vertex_index) vertex: u32,
  @builtin(instance_index) instance: u32
) -> ShoreOut {
  let key = instance * 7919u;
  let seed = hash1(key);
  let floating = base.w < 0.0;
  let side = (max(1u, vertex) - 1u) / 2u;
  let edge = vertex > 0u && (vertex & 1u) == 0u;
  let jitter = hash1(key + 2u * side + 1u);
  let angle = TAU * ((f32(side) + jitter * 0.52) / SHORE_SIDES + seed);
  let radial = vec2f(cos(angle), sin(angle));
  let variation = (hash1(key + 2u * side + 2u) - 0.5) * select(0.43, 0.87, floating);
  let ring = select(0.62, 1.06, edge);
  let uv = select(radial * ring * (1.0 + variation), vec2f(0.0), vertex == 0u);
  let forward = normalize(shape.xy);
  let across = vec2f(-forward.y, forward.x);
  let near = 1.0 - smoothstep(15.0, 25.0, distance(base.xyz, frame.camera.xyz));
  var xz = base.xz + (shape.xy * uv.x + across * shape.z * uv.y) * near;
  var rise = select(0.68 + 0.28 * jitter, -0.56, edge);
  if (vertex == 0u) { rise = 1.0; }
  if (floating) {
    // One end stays caught. Wavelets pass along the trailing end, raising
    // some of the fringe above the surface and letting it sink again.
    let trail = saturate(0.53 + 0.48 * uv.x);
    let phase = frame.camera.w * CREEK_PACE * 2.3 - dot(xz, forward) * 9.1 + 1.57 * shape.w;
    let wave = sin(phase) + 0.47 * sin(phase * 1.73 + seed * TAU);
    let drift = cos(phase * 0.72 + 0.8 * uv.x);
    xz += (forward * (0.014 * wave) + across * (0.031 * drift)) * trail * near;
    rise += 0.42 * (jitter - 0.5) + wave * (0.12 + 0.19 * trail);
  }
  let h = abs(base.w) * rise * near;
  let world = vec3f(xz.x, base.y + h, xz.y);
  let slope = (forward * uv.x + across * uv.y * 1.42) * select(0.79, 2.5, edge) * select(1.0, 0.73, floating);
  var out: ShoreOut;
  out.clip = project(world);
  out.world = world;
  out.normal = vec3f(slope.x, 1.0, slope.y);
  out.uv = uv;
  out.material = vec4f(base.w, shape.w, seed, hash1(key + 93u));
  return out;
}

@fragment
fn shoreFragment(in: ShoreOut) -> SceneOut {
  let seed = in.material.z;
  let p = in.world;
  let r = length(in.uv);
  let n = normalize(in.normal);
  let q = in.uv + 41.0 * seed;
  let tuft = noise(q * 5.7);
  let grit = noise(q * 22.0);
  let facing = dot(n, frame.sun.xyz);
  let rim = smoothstep(0.38, 0.95, r);
  let light = sunOnLeaf(p);
  var gloss = 0.0;
  var color: vec3f;
  var id = 1.42;
  if (in.material.x < 0.0) {
    // Broken rims, little openings to the water, and finer threads in the current.
    let strands = noise(q * vec2f(8.0, 43.0) + tuft * 3.2);
    if (r + 0.41 * (strands - 0.5) + 0.35 * (grit - 0.5) > 0.91 || tuft + 0.39 * strands < 0.22) { discard; }
    let tips = 0.28 * in.material.y + 0.16 * seed + 0.24 * tuft + 0.22 * strands + 0.10 * grit;
    let weed = mix(srgb(0.185, 0.275, 0.12), srgb(0.62, 0.635, 0.28), smoothstep(0.29, 0.74, tips));
    color = mix(weed, srgb(0.09, 0.18, 0.09), 0.66 * rim);
    color *= 0.51 + 0.63 * grit + 0.30 * strands;
    color += vec3f(0.63, 0.64, 0.40) * smoothstep(0.77, 0.96, 0.55 * grit + 0.45 * strands);
    gloss = 0.035 + 0.08 * rim;
    id = 2.12;
  } else {
    let wet = 1.0 - smoothstep(0.012, 0.115, in.material.y);
    let quartz = mix(srgb(0.30, 0.29, 0.285), srgb(0.85, 0.765, 0.64), seed);
    let slate = mix(srgb(0.215, 0.23, 0.25), srgb(0.65, 0.64, 0.59), seed);
    color = mix(quartz, slate, smoothstep(0.46, 0.69, in.material.w));
    color *= (0.82 + 0.35 * grit) * (1.0 - 0.41 * wet);
    gloss = wet * 0.095;
  }
  let sun = saturate(0.22 + 0.75 * facing + 0.42 * (tuft - 0.5));
  let lit = color * (SKYLIGHT * (0.55 + 0.45 * n.y) + SUNLIGHT * light * sun) * (1.0 - 0.45 * rim);
  var out: SceneOut;
  out.color = vec4f(haze(lit, p), 0.0);
  out.surface = vec4f(n.xz, id + 0.11 * seed, 1.0 / in.clip.w);
  out.gloss = vec2f(gloss, 0.0);
  out.velocity = motionVector(in.clip.xy, frame.previousViewProjection * vec4f(p, 1.0));
  return out;
}

// The common surface spans neighbouring patches. Thin joins settle into the
// water as they separate. The higher, denser middle rolls as a single sheet.
struct MatOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) channel: vec2f,
  @location(2) density: f32,
};

@vertex
fn matsVertex(
  @location(0) base: vec3f,
  @location(1) field: vec3f,
  @location(2) channel: vec2f
) -> MatOut {
  let time = frame.camera.w * CREEK_PACE;
  let drift = time * 0.97;
  let wave = sin(3.4 * channel.x - 1.55 * time + 1.4 * channel.y);
  let density = field.x + dot(field.yz, vec2f(sin(drift), cos(drift)));
  let press = noise(channel * vec2f(0.87, 1.45));
  let binding = density - 0.63 * smoothstep(0.55, 0.86, press);
  let near = 1.0 - smoothstep(15.0, 25.0, distance(base, frame.camera.xyz));
  let thick = smoothstep(0.96, 2.62, binding);
  let rise = thick * (0.017 + 0.004 * wave + 0.019 * noise(channel * vec2f(3.4, 5.3)));
  let world = base + vec3f(0.0, mix(-0.04, rise - 0.004, near), 0.0);
  var out: MatOut;
  out.clip = project(world);
  out.world = world;
  out.channel = channel;
  out.density = binding;
  return out;
}

@fragment
fn matsFragment(in: MatOut) -> SceneOut {
  let p = in.world;
  let q = in.channel;
  let broad = noise(q * vec2f(1.32, 2.7));
  let tuft = noise(q * vec2f(5.4, 9.1) + broad * 1.8);
  let curl = noise(q * vec2f(12.0, 21.0) + 2.2 * tuft);
  let strand = noise(q * vec2f(29.0, 93.0) + 3.2 * curl);
  let nap = noise(q * 136.0);
  // Soft seams run between neighbouring cushions. Some carry a ribbon
  // of open water, others are shallow folds with a dark, wet bottom.
  let line = noise(q * vec2f(0.94, 1.86) + 0.25 * broad + 0.086 * tuft);
  let gap = abs(line - 0.48);
  let seam = (1.0 - smoothstep(0.003, 0.113, gap)) * smoothstep(0.18, 0.64, broad);
  let density = in.density + 0.64 * (tuft - 0.5) + 0.52 * (strand - 0.5) - 2.26 * seam;
  let rim = 1.0 - smoothstep(1.28, 1.94, density);
  let normal = normalize(cross(dpdx(p),dpdy(p)));
  if (density < 1.30 || 0.38 * tuft + 0.37 * curl + 0.25 * strand < 0.184) { discard; }
  let n = normal * sign(normal.y);
  let tips = 0.16 * broad + 0.22 * tuft + 0.28 * curl + 0.18 * strand + 0.16 * nap;
  var color = mix(srgb(0.18, 0.265, 0.12), srgb(0.525, 0.555, 0.308), smoothstep(0.29, 0.762, tips));
  color = mix(color, srgb(0.09, 0.18, 0.09), 0.71 * rim);
  color *= (0.46 + 0.69 * nap + 0.29 * strand) * (1.0 - 0.54 * seam);
  let sun = saturate(dot(n, frame.sun.xyz) * 0.74 + 0.16 + 0.61 * (curl - 0.5));
  let lit = color * (SKYLIGHT + SUNLIGHT * sunOnLeaf(p) * sun) * (1.0 - 0.39 * rim);
  var out: SceneOut;
  out.color = vec4f(haze(lit, p), 0.0);
  out.surface = vec4f(n.xz, 2.12 + 0.11 * broad, 1.0 / in.clip.w);
  out.gloss = vec2f(0.031 + 0.08 * rim, 0.0);
  out.velocity = motionVector(in.clip.xy, frame.previousViewProjection * vec4f(p, 1.0));
  return out;
}
