// The child, painted in flat planes: light, shade and a bright rim, on real cloth folds.

struct ChildOut {
  @builtin(position) clip: vec4f,
  @location(0) previous: vec4f,
  @location(1) world: vec3f,
  // The normal, and how open to the air it is: a fold in the jacket is not
  @location(2) normal: vec4f,
  // Where it is on the model at rest, for brushwork that stays put, and how flushed the skin is
  // or how faded the jeans are
  @location(3) rest: vec4f,
  @location(4) @interpolate(flat) cloth: u32,
};

@vertex
fn childVertex(
  @location(0) position: vec3f,
  @location(1) normal: vec4f,
  // The two parts it moves with, how much it goes with the first, and what it is made of
  @location(2) skin: vec4u
) -> ChildOut {
  var out: ChildOut;
  let share = f32(skin.z) / 255.0;
  let part = frame.parts[skin.x] * share + frame.parts[skin.y] * (1.0 - share);
  let before = frame.previousParts[skin.x] * share + frame.previousParts[skin.y] * (1.0 - share);
  let world = part * vec4f(position, 1.0);
  out.cloth = skin.w & 15u;
  out.rest = vec4f(position, f32(skin.w >> 4u) / 15.0);
  out.world = world.xyz;
  out.normal = vec4f((part * vec4f(normal.xyz, 0.0)).xyz, normal.w);
  out.clip = project(world.xyz);
  out.previous = frame.previousViewProjection * (before * vec4f(position, 1.0));
  return out;
}

// What is gathered round the child is dimmer than the flat light the rest of the world is given,
// which stands in for light that has bounced more than once
const AROUND = 1.9;

/** The light from around, with its color laid on thicker, as a painter would. */
fn gathered(n: vec3f) -> vec3f {
  let light = bounced(n);
  let gray = max(luminance(light), 0.001);
  return gray * pow(light / gray, vec3f(1.38)) * AROUND;
}

@fragment
fn childFragment(in: ChildOut, @builtin(front_facing) isOutside: bool) -> SceneOut {
  // The jacket is lined with fleece, which shows wherever the inside of it does
  let isInside = in.cloth == JACKET && !isOutside;
  let n = normalize(in.normal.xyz) * select(1.0, -1.0, isInside);
  let open = in.normal.w * select(1.0, 0.55, isInside);
  let toEye = normalize(frame.camera.xyz - in.world);
  let toSun = frame.sun.xyz;
  // Broad strokes across the cloth, and finer ones along them
  let q = in.rest.xyz;
  let strokes = noise(vec2f(q.x * 9.0 + q.y * 5.0, q.y * 26.0 + q.z * 9.0)) * 0.6 + noise(vec2f(q.x * 31.0 - q.z * 17.0, q.y * 74.0)) * 0.4;
  // Not a pure teal, or a warm light would have nothing in it to show on
  var color = srgb(0.12, 0.56, 0.56);
  // How wet it shines, how the sky catches its edges, and how much light gets into it
  var shine = 0.6;
  var rim = 1.0;
  var soft = 0.0;
  switch select(in.cloth, FLEECE, isInside) {
    case FLEECE: {
      // The pile stands up in tufts, and holds no shine at all
      let pile = noise(q.xz * 260.0 + q.y * 190.0);
      color = srgb(0.13, 0.16, 0.36) * mix(0.82, 1.16, pile);
      shine = 0.0; rim = 0.45; soft = 0.25;
    }
    case KNIT: { color = srgb(0.12, 0.15, 0.33); shine = 0.0; rim = 0.3; }
    case SEAM: { color = srgb(0.08, 0.40, 0.37); shine = 0.2; }
    case ZIP: { color = srgb(0.10, 0.12, 0.29); shine = 0.5; rim = 0.5; }
    case LABEL: { color = srgb(0.90, 0.93, 0.95); shine = 0.0; }
    case JEANS: {
      color = mix(srgb(0.22, 0.27, 0.36), srgb(0.58, 0.63, 0.67), saturate(in.rest.w * 1.1 + (strokes - 0.5) * 0.35));
      // They have soaked up the path as far as the shins
      color *= mix(vec3f(0.42, 0.40, 0.40), vec3f(1.0), smoothstep(0.09, 0.21, q.y + (strokes - 0.5) * 0.10));
      shine = 0.0; rim = 0.5;
    }
    case BOOT: {
      // Scuffed pale at the toe and the heel, and dark with rain at the welt
      let scuffed = smoothstep(0.07, 0.12, abs(q.z + 0.035)) * smoothstep(0.35, 0.70, strokes);
      color = mix(srgb(0.33, 0.19, 0.11), srgb(0.58, 0.40, 0.26), scuffed * 0.8 + 0.12) * mix(0.55, 1.0, smoothstep(0.018, 0.045, q.y));
      shine = 0.55; rim = 0.7;
    }
    case THREAD: { color = srgb(0.62, 0.50, 0.32); shine = 0.0; rim = 0.3; }
    case SOLE: { color = srgb(0.15, 0.12, 0.11); shine = 0.1; rim = 0.2; }
    case SKIN: {
      color = mix(srgb(0.80, 0.60, 0.50), srgb(0.80, 0.44, 0.38), in.rest.w * 0.85);
      shine = 0.12; rim = 0.6; soft = 0.35;
    }
    case HAIR: { color = mix(srgb(0.20, 0.12, 0.09), srgb(0.38, 0.24, 0.16), strokes); shine = 0.35; rim = 0.6; }
    case WHITE: { color = srgb(0.86, 0.84, 0.80); shine = 0.0; rim = 0.0; }
    case IRIS: { color = srgb(0.36, 0.23, 0.12); shine = 0.0; rim = 0.0; }
    case EYE: { color = srgb(0.06, 0.045, 0.05); shine = 0.0; rim = 0.0; }
    default: {}
  }
  color *= mix(0.84, 1.12, strokes);
  // The open sky over one shoulder of whoever is looking models them, in three flat tones with a
  // brushed edge between them. The dark one leans to violet and the light one to gold
  let across = normalize(cross(vec3f(0.0, 1.0, 0.0), toEye));
  let shape = dot(n, normalize(toEye * 0.55 + vec3f(0.0, 0.75, 0.0) - across * 0.62)) + (strokes - 0.5) * 0.20;
  let half = smoothstep(0.20, 0.27, shape) * smoothstep(0.16, 0.34, open);
  let light = smoothstep(0.70, 0.76, shape) * half;
  let flat = 1.0 - select(0.0, 0.65, in.cloth == SKIN);
  color = mix(color, mix(color * vec3f(0.50, 0.50, 0.78) + vec3f(0.006, 0.002, 0.018), color, half), flat);
  color = mix(color, color * vec3f(1.34, 1.18, 0.96) + vec3f(0.018, 0.014, 0.004), light * flat);
  var it: Lit;
  it.color = color;
  it.n = n;
  it.open = open * open;
  it.sun = sunAt(in.world, n);
  it.thin = soft * 0.5;
  it.wander = strokes;
  let fill = open * (0.10 + 0.32 * half + 0.34 * light);
  // All of it is light that the world around them gives back
  let around = gathered(n) * mix(0.30, 1.0, it.open);
  let over = gathered(normalize(n + vec3f(0.0, 0.8, 0.0)));
  var lit = lightWith(in.world, it, around) + color * over * fill;
  // Where the sun lets go of a form the color burns warm, as it does at the edge of a wash
  let turning = dot(n, toSun) + (strokes - 0.5) * 0.16;
  let ember = smoothstep(-0.10, 0.03, turning) * (1.0 - smoothstep(0.08, 0.30, turning));
  lit += ember * it.sun * (color * vec3f(1.5, 0.55, 0.25) + vec3f(0.10, 0.030, 0.012)) * mix(0.5, 1.0, open);
  // The low sun runs round the edges of whatever is between it and the eye
  let square = saturate(dot(n, toEye));
  let behind = smoothstep(-0.25, 0.55, dot(-toEye, toSun));
  let toward = smoothstep(-0.10, 0.35, dot(n, toSun));
  let edge = smoothstep(0.52, 0.72, 1.0 - square) * toward * open;
  let low = mix(gathered(normalize(vec3f(toSun.x, 0.0, toSun.z))) * 0.6, SUNLIGHT, it.sun);
  lit += rim * edge * mix(0.35, 1.0, behind) * low * mix(color, vec3f(0.55), 0.42) * 1.15;
  // Wet cloth takes the sky in clean shapes, and few of them
  let glint = dot(n, normalize(toSun + toEye));
  let sheen = dot(n, normalize(vec3f(0.1, 1.0, 0.0) + toEye));
  lit += shine * open * (smoothstep(0.955, 0.975, glint + (strokes - 0.5) * 0.02) * it.sun * SUNLIGHT * 0.34
    + smoothstep(0.945, 0.96, sheen + (strokes - 0.5) * 0.05) * gathered(vec3f(0.0, 1.0, 0.0)) * 0.26);
  // and turned away from the eye, whatever is beyond it
  let slant = 1.0 - square;
  lit += (0.10 + 0.45 * shine) * open * (0.02 + 0.42 * slant * slant * slant) * gathered(reflect(-toEye, n));
  if (in.cloth == GLEAM) { lit = vec3f(1.4); }
  var out: SceneOut;
  out.color = vec4f(haze(lit, in.world), 0.0);
  out.surface = vec4f(n.xz, CHILD_ID + f32(in.cloth) * 0.8 + select(0.0, 0.42, in.cloth == JACKET && in.rest.w > 0.5), 1.0 / in.clip.w);
  out.velocity = motionVector(in.clip.xy, in.previous);
  out.gloss = vec2f(0.0);
  return out;
}
