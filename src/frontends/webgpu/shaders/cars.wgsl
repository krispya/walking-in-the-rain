// Cars, parked and going by.

// In step with PAINTS in src/traffic/config.ts
const PAINTS = array<vec3f, 8>(
  vec3f(0.80, 0.80, 0.77), vec3f(0.46, 0.49, 0.51), vec3f(0.095, 0.105, 0.12), vec3f(0.024, 0.026, 0.032),
  vec3f(0.035, 0.065, 0.17), vec3f(0.36, 0.035, 0.028), vec3f(0.17, 0.10, 0.055), vec3f(0.42, 0.33, 0.21));

struct CarOut {
  @builtin(position) clip: vec4f,
  @location(0) previous: vec4f,
  @location(1) world: vec3f,
  @location(2) normal: vec3f,
  // Where on the car it is, or how far from the axle if it is on a wheel
  @location(3) spot: vec3f,
  @location(4) @interpolate(flat) kind: u32,
  // Its paint, and how bright its lamps are in front and behind
  @location(5) @interpolate(flat) look: vec3f,
};

@vertex
fn carVertex(
  @location(0) position: vec3f,
  @location(1) normal: vec3f,
  @location(2) mark: vec2f,
  // Where it stands, and its yaw
  @location(3) place: vec4f,
  // How steep the road is, how far its nose is up, metres since the last frame, and how far its wheels have turned
  @location(4) going: vec4f,
  @location(5) look: vec3f
) -> CarOut {
  var out: CarOut;
  var p = position;
  var n = normal;
  let radius = fract(mark.x);
  out.spot = position;
  if (mark.y != 0.0) {
    let axle = vec3f(0.0, radius, mark.y);
    let s = sin(going.w / radius);
    let c = cos(going.w / radius);
    let q = p - axle;
    out.spot = q;
    p = axle + vec3f(q.x, c * q.y + s * q.z, c * q.z - s * q.y);
    n = vec3f(n.x, c * n.y + s * n.z, c * n.z - s * n.y);
  } else {
    // The body rocks on its springs
    p.y -= p.z * going.y;
  }
  p.y -= p.z * going.x;
  out.kind = u32(mark.x);
  out.look = look;
  out.world = place.xyz + spun(p, place.w);
  out.normal = spun(n, place.w);
  out.clip = project(out.world);
  let ahead = vec3f(-sin(place.w), going.x, -cos(place.w));
  out.previous = frame.previousViewProjection * vec4f(out.world - ahead * going.z, 1.0);
  return out;
}

@fragment
fn carFragment(in: CarOut) -> SceneOut {
  let p = in.world;
  let flat = normalize(cross(dpdx(p), dpdy(p)));
  let away = distance(frame.camera.xyz, p);
  let toEye = (frame.camera.xyz - p) / away;
  let pixel = max(length(dpdx(in.spot)), length(dpdy(in.spot)));
  var it: Lit;
  it.n = normalize(in.normal);
  if (dot(it.n, toEye) < 0.0) { it.n = -it.n; }
  it.open = 1.0;
  it.thin = 0.0;
  it.wander = cloudy(in.spot.zy * 2.1 + in.spot.x);
  let paint = PAINTS[u32(in.look.x)];
  var id = 31.0;
  var gloss = 0.0;
  var glow = vec3f(0.0);
  it.color = paint;
  switch in.kind {
    case BODYWORK: {
      // Dirt thrown up from the road, over the sills
      let dirt = 0.5 * smoothstep(0.62, 0.24, in.spot.y + 0.12 * it.wander);
      it.color = mix(paint, srgb(0.36, 0.32, 0.29), dirt);
      gloss = 0.55 * (1.0 - dirt);
      // The seams round the doors, and a handle on each
      let isSide = step(0.6, abs(in.normal.x) + abs(in.normal.z)) * step(0.55, abs(in.spot.x)) * step(0.32, in.spot.y) * step(in.spot.y, 1.0);
      let seams = min(min(abs(in.spot.z + 0.86), abs(in.spot.z - 0.18)), abs(in.spot.z - 1.12));
      let seam = isSide * (1.0 - smoothstep(0.008, 0.012 + pixel, seams));
      it.color *= 1.0 - 0.6 * seam;
    }
    case PANE: {
      // Dark inside, with the sky on it, and water running down
      it.color = srgb(0.13, 0.15, 0.18);
      gloss = 0.8 - 0.25 * noise(vec2f((in.spot.x + in.spot.z) * 21.0, in.spot.y * 3.0 + frame.camera.w * 0.7));
      id = 33.0;
    }
    case RUBBER: { it.color = srgb(0.15, 0.15, 0.16); id = 35.0; }
    case RIM: {
      // Five spokes, dark between them
      let q = in.spot.zy;
      let turn = abs(fract(atan2(q.y, q.x) / TAU * 5.0) - 0.5) * length(q) * 1.26;
      let gap = smoothstep(0.03, 0.045 + pixel, turn) * step(0.055, length(q)) * step(length(q), 0.19);
      it.color = mix(srgb(0.62, 0.63, 0.65), srgb(0.13, 0.13, 0.14), gap);
      id = 36.4;
      gloss = 0.3;
    }
    case HEADLAMP: {
      it.color = srgb(0.80, 0.82, 0.84);
      glow = vec3f(4.6, 3.9, 2.9) * in.look.y;
      gloss = 0.4;
      id = 38.0;
    }
    case TAILLAMP: {
      it.color = srgb(0.50, 0.07, 0.06);
      glow = vec3f(2.6, 0.14, 0.07) * in.look.z;
      gloss = 0.4;
      id = 39.6;
    }
    case PLATE: { it.color = srgb(0.84, 0.84, 0.80); id = 41.2; }
    default: {}
  }
  it.sun = sunAt(p, flat * sign(dot(flat, toEye)));
  // It keeps the light off its own underside
  it.open = select(smoothstep(0.0, 0.6, in.spot.y) * 0.6 + 0.4, 0.6, in.kind == RUBBER || in.kind == RIM);
  var out: SceneOut;
  out.color = vec4f(haze(lightUp(p, it) + glow, p), 0.0);
  out.surface = vec4f(it.n.xz, id, 1.0 / in.clip.w);
  out.velocity = motionVector(in.clip.xy, in.previous);
  out.gloss = vec2f(gloss, 0.0);
  return out;
}
