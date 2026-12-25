// The child being painted, in big strokes as of calligraphy: the brush is planted, pressed as it sweeps,
// and lifted. The paint is thick, and as solid at the end of a stroke as where it began. Every stroke is
// a ribbon that wraps the cloth and goes with it, loaded with the color of the finished child under it. They are drawn on a sheet of their own, which the painter lays
// over the bare paper. See strokes.ts for where they are and when.

@group(1) @binding(0) var pictures: texture_2d<f32>;
@group(1) @binding(1) var surfaces: texture_2d<f32>;
@group(1) @binding(2) var bilinear: sampler;

struct StrokeOut {
  @builtin(position) clip: vec4f,
  // How far along the stroke it is from 0 to 1, across it from -1 to 1, and how much more it is pressed
  // there than elsewhere
  @location(0) stroke: vec3f,
  // What the brush is loaded with, and how sure that is
  @location(1) paint: vec4f,
  @location(2) depth: f32,
  // How long it is, half its width, how far the brush has come from 0 to 1, and its own number, the whole
  // of which is its coat
  @location(3) @interpolate(flat) size: vec4f,
  // To which side it runs out, its slant, and how dark and how warm it is mixed
  @location(4) @interpolate(flat) hand: vec4f,
};

fn carry(skin: vec4u) -> mat4x4f {
  let share = f32(skin.z) / 255.0;
  return frame.parts[skin.x] * share + frame.parts[skin.y] * (1.0 - share);
}

// The finished child as seen at a point of them, for as much as that can be seen. A glint counts for less
// than the cloth it is on, or it would color the whole of a stroke, and an edge has the road in it.
fn colorAt(p: vec3f) -> vec4f {
  let clip = frame.viewProjection * vec4f(p, 1.0);
  let uv = clip.xy / clip.w * vec2f(0.5, -0.5) + 0.5;
  let away = textureLoad(surfaces, vec2i(uv * vec2f(textureDimensions(surfaces))), 0).w;
  let c = textureSampleLevel(pictures, bilinear, uv, 0.0);
  let w = smoothstep(0.7, 1.0, c.a) * (1.0 - smoothstep(0.03, 0.08, abs(away - clip.w))) / (0.2 + dot(c.rgb, vec3f(0.3, 0.5, 0.2)));
  return vec4f(c.rgb * w, w);
}

@vertex
fn strokeVertex(
  @location(0) place: vec4f,
  @location(1) middle: vec4f,
  @location(2) early: vec4f,
  @location(3) late: vec4f,
  @location(4) facing_: vec4f,
  @location(5) size: vec3f,
  @location(6) skin: vec4u,
  @location(7) middleSkin: vec4u,
  @location(8) earlySkin: vec4u,
  @location(9) lateSkin: vec4u
) -> StrokeOut {
  var out: StrokeOut;
  out.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  let gone = saturate((frame.painting.z - early.w) / late.w);
  if (gone <= 0.0) { return out; }
  let part = carry(skin);
  let p = (part * vec4f(place.xyz * 2.0, 1.0)).xyz;
  let n = normalize((part * vec4f(facing_.xyz, 0.0)).xyz);
  out.clip = frame.viewProjection * vec4f(p + n * 0.009, 1.0);
  out.depth = out.clip.w;
  // The far side is painted too, where nobody sees it
  let seen = smoothstep(-0.45, -0.1, dot(n, normalize(frame.camera.xyz - p)));
  if (seen <= 0.0) { return out; }

  // The brush is loaded once, and picks up only a little on its way. Where nothing of that can be seen it
  // is what is under this side of the brush.
  let m = (carry(middleSkin) * vec4f(middle.xyz * 2.0, 1.0)).xyz;
  let sum = colorAt((carry(earlySkin) * vec4f(early.xyz * 2.0, 1.0)).xyz)
    + colorAt((carry(lateSkin) * vec4f(late.xyz * 2.0, 1.0)).xyz)
    + colorAt(m) + colorAt(mix(m, p, 0.5)) * 0.1 + colorAt(p) * 0.05 + vec4f(0.0, 0.0, 0.0, 0.0001);
  // Where only the bright rim of a thing is seen, that is not the color of the thing
  let load = sum.rgb / sum.w;
  let bright = dot(load, vec3f(0.3, 0.5, 0.2));
  let toned = load * mix(1.0, 0.3 / max(bright, 0.3), 0.75);
  out.paint = vec4f(toned, 1.0) * saturate(sum.w * 40.0) * seen;

  let share = middle.w;
  let own = fract(size.z);
  let number = u32(size.z * 8192.0);
  // Planted, then swept, then lifted
  out.size = vec4f(size.x, size.y * 0.5, mix(gone, gone * gone * (3.0 - 2.0 * gone), 0.8), size.z);
  let uneven = (noise(vec2f(share * size.x * 14.0, own * 71.0 + sign(facing_.w) * 4.0)) - 0.5) * 0.07;
  out.stroke = vec3f(share, facing_.w, uneven);
  out.hand = vec4f(
    (hash1(number + 5u) - 0.5) * 0.8,
    select(-0.2, 0.2, hash1(number + 9u) > 0.5),
    (hash1(number) - 0.45) * 0.45,
    (hash1(number + 7u) - 0.5) * 1.2);
  return out;
}

@fragment
fn strokeFragment(in: StrokeOut) -> @location(0) vec4f {
  // A corner of it that nothing is known of takes after the others
  let sure = in.paint.a;
  if (sure < 0.004) { discard; }

  // Something is in front of it, or it hangs over a part of the child well behind. Where two parts meet
  // a pixel is as far off as neither, so those round it have a say.
  let pixel = vec2i(in.clip.xy);
  let surface = textureLoad(surfaces, pixel, 0);
  var least = surface.w;
  var most = surface.w;
  let isChild = childCover(surface.z);
  var isNear = isChild;
  for (var i = 0; i < 4; i++) {
    let o = vec2i(i & 1, i >> 1) * 2 - 1;
    let beside = textureLoad(surfaces, pixel + o, 0);
    most = max(most, beside.w);
    if (beside.z > 99.0) { least = min(least, beside.w); }
    isNear = max(isNear, childCover(beside.z));
  }
  let clear = (1.0 - smoothstep(0.045, 0.052, in.depth - most))
    * (1.0 - select(0.0, smoothstep(0.066, 0.074, least - in.depth), surface.z > 99.0));
  if (clear <= 0.01) { discard; }

  let share = in.stroke.x;
  let across = in.stroke.y;
  let long = in.size.x;
  let half = in.size.y;
  let along = share * long;
  let coat = floor(in.size.w);
  let own = fract(in.size.w);
  let slant = in.hand.y;

  // How hard it is pressed: hard as it is planted, less as it gets going, and harder again on the way
  var press = 0.98 - 0.09 * smoothstep(0.08, 0.3, share) + 0.07 * smoothstep(0.4, 0.75, share);
  var lean = 0.0;
  if (own < 0.33) {
    // Lifted while it is still going, so that it narrows to one side
    let lift = smoothstep(0.6, 1.0, share);
    press *= 1.0 - 0.5 * lift * lift;
    lean = in.hand.x * lift * lift;
  }
  press += in.stroke.z;
  // The brush comes down at a slant, and leaves at one
  let start = 1.0 - saturate((along / half + across * slant - abs(slant)) / 0.5);
  let tip = 1.0 - saturate(((in.size.z * long - along) / half - across * slant - abs(slant)) / 0.5);
  let edge = press * sqrt((1.0 - start * start) * (1.0 - tip * tip)) - abs(across - lean);
  let slope = vec2f(dpdx(edge), dpdy(edge));
  var cover = smoothstep(0.0, 0.05, edge) * clear;
  // It may run over onto the next thing, but does not hang in the air
  cover *= isNear;
  if (cover <= 0.01) { discard; }

  // The first coat is flat color, and the second is closer to what is really there
  let flat = in.paint.rgb / sure;
  let picture = textureLoad(pictures, pixel, 0).rgb;
  var color = mix(flat, picture, isChild * 0.6 * coat);
  // No two are mixed quite the same
  let strength = 1.0 - 0.45 * coat;
  color *= 1.0 + strength * in.hand.z;
  color *= mix(vec3f(1.0), vec3f(1.14, 1.0, 0.80), strength * in.hand.w);
  // It is so thick that it stands up along the edge, bright toward the sky and dark below
  let ridge = smoothstep(0.02, 0.1, edge) * (1.0 - smoothstep(0.1, 0.34, edge));
  let up = slope / max(length(slope), 0.00001);
  color *= 1.0 + strength * ridge * 0.26 * dot(up, vec2f(0.45, 0.89));
  cover *= smoothstep(0.004, 0.03, sure);
  return vec4f(color * cover, cover);
}
