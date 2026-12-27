// What the wet shows: every puddle, the asphalt and the creek pick up the picture upside down, and
// the sky where there is nothing in the way.

@group(1) @binding(0) var colors: texture_2d<f32>;
@group(1) @binding(1) var surfaces: texture_2d<f32>;
@group(1) @binding(2) var glosses: texture_2d<f32>;
@group(1) @binding(3) var nooks: texture_2d<f32>;
@group(1) @binding(4) var bilinear: sampler;

@vertex
fn mirrorVertex(@builtin(vertex_index) vertex: u32) -> ScreenOut {
  return cornerOfScreen(vertex);
}

struct MirrorOut {
  // The light, for whatever is bright to glow
  @location(0) light: vec4f,
  // The same in the colors of the picture, for the painter, and how much of it is the child
  @location(1) picture: vec4f,
};

// From light to the colors of the picture. Shade goes to blue, and light to gold.
fn develop(light: vec3f) -> vec3f {
  let x = max(light, vec3f(0.0)) * 0.62;
  let c = saturate(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14));
  let l = luminance(c);
  let toned = mix(vec3f(l), c, 1.16);
  let shaded = mix(toned, vec3f(0.050, 0.072, 0.130), 0.30 * pow(1.0 - l, 4.0));
  return saturate(shaded * mix(vec3f(0.97, 1.0, 1.07), vec3f(1.045, 1.0, 0.915), smoothstep(0.08, 0.6, l)));
}

/** Where a point is on the screen, and how far in front of the eye, from its place in clip space. */
fn onScreen(clip: vec4f) -> vec3f {
  return vec3f(clip.xy / clip.w * vec2f(0.5, -0.5) + 0.5, clip.w);
}

@fragment
fn mirrorFragment(in: ScreenOut) -> MirrorOut {
  let pixel = vec2i(in.clip.xy);
  var light = textureLoad(colors, pixel, 0);
  let surface = textureLoad(surfaces, pixel, 0);
  // On white paper there is no color for the wet to pick up
  if (frame.painting.y > 0.0) {
    light = vec4f(shaded(light.rgb, surface, in.uv), light.a);
    let gloss = textureLoad(glosses, pixel, 0).rg;
    if (gloss.r >= 0.02) { light = vec4f(reflected(light.rgb, gloss, surface, in.uv, pixel), light.a); }
  }
  return MirrorOut(light, vec4f(develop(light.rgb), childCover(surface.z)));
}

/** The light with the nooks in shade: a deeper, bluer color of the same. The sun still gets into some. */
fn shaded(color: vec3f, surface: vec4f, uv: vec2f) -> vec3f {
  // From the nearest corner of its pixels each of these is the mean of four, so together they take in
  // all sixteen ways that were looked, and no pattern is left of them
  let size = vec2f(textureDimensions(nooks));
  let corner = round(uv * size);
  var dark = 0.0;
  for (var i = 0; i < 4; i++) {
    let o = vec2f(f32(i & 1), f32(i >> 1)) * 2.0 - 1.0;
    dark += textureSampleLevel(nooks, bilinear, (corner + o) / size, 0.0).r;
  }
  if (dark <= 0.0) { return color; }
  // The air in front of it is as bright as ever
  let dir = lookThrough(uv);
  let own = max(color - airTo(frame.camera.xyz + dir * surface.w / dot(dir, facing())).rgb, vec3f(0.0));
  let much = dark * 0.25 * mix(1.0, 0.6, smoothstep(0.4, 1.6, luminance(own)))
    * mix(1.0, 0.45, childCover(surface.z));
  let hue = own / max(max(own.r, max(own.g, own.b)), 0.001);
  return color - own * (1.0 - mix(vec3f(0.10, 0.11, 0.18), hue, 0.22)) * much;
}

/** How much of the light a wet surface throws back, by how squarely it is looked at. */
fn fresnelOf(square: f32) -> f32 {
  return 0.05 + 0.95 * pow(1.0 - square, 4.0);
}

fn reflected(color: vec3f, gloss: vec2f, surface: vec4f, uv: vec2f, pixel: vec2i) -> vec3f {
  let dir = lookThrough(uv);
  let p = frame.camera.xyz + dir * surface.w / max(dot(dir, facing()), 0.01);

  // Looked down on, what is only damp shows so little that nobody could tell what it is
  let up = sqrt(max(1.0 - dot(surface.xy, surface.xy), 0.0));
  let faint = gloss.r * fresnelOf(saturate(-dot(dir, vec3f(surface.x, up, surface.y))));
  if (faint < 0.022) { return color; }

  // A wall only has the sky to show. Anything flat looks for what stands behind it.
  let level = gloss.g > 0.5;
  // Rain keeps the water moving, and more of it is out of focus the further off it is
  let q = p.xz * 7.0 + vec2f(frame.camera.w * 1.3, frame.camera.w * 2.2);
  let shiver = vec2f(noise(q) + noise(q * 2.3 + 9.0), noise(q + 43.0) + noise(q * 2.3 + 71.0)) * 0.5 - 0.5;
  let away = distance(p, frame.camera.xyz);
  let tip = shiver * mix(0.030, 0.006, smoothstep(3.0, 30.0, away));
  let n = select(normalize(vec3f(surface.x, 0.25, surface.y)), normalize(vec3f(surface.x * 0.5 + tip.x, 1.0, surface.y * 0.5 + tip.y)), level);
  var ray = reflect(dir, n);
  ray.y = max(ray.y, 0.02);
  ray = normalize(ray);
  var shown = mix(clearSky(ray) + sunburst(ray), vec3f(0.50, 0.47, 0.58), 0.45);

  if (level) {
    var t = 0.12 + 0.12 * hash1(u32(pixel.x) + u32(pixel.y) * 4099u);
    var last = 0.0;
    // A straight line in the world is one in clip space too
    let from_ = frame.steadyViewProjection * vec4f(p, 1.0);
    let along = frame.steadyViewProjection * vec4f(ray, 0.0);
    for (var i = 0; i < STEPS; i++) {
      let at = onScreen(from_ + along * t);
      if (at.z < 0.1 || any(at.xy < vec2f(0.0)) || any(at.xy > vec2f(1.0))) { break; }
      let behind = at.z - textureSampleLevel(surfaces, bilinear, at.xy, 0.0).w;
      if (behind > 0.0 && behind < 0.35 + (t - last) * 1.6) {
        // Go back and find where it first went behind
        var near = last;
        var far = t;
        for (var k = 0; k < 5; k++) {
          let middle = (near + far) * 0.5;
          let half = onScreen(from_ + along * middle);
          if (half.z > textureSampleLevel(surfaces, bilinear, half.xy, 0.0).w) { far = middle; } else { near = middle; }
        }
        let hit = onScreen(from_ + along * far);
        // Smeared up and down, as it is on anything wet
        let smear = vec2f(0.0, 0.003 + 0.022 * (1.0 - gloss.r));
        var found = vec3f(0.0);
        for (var k = -2; k <= 2; k++) {
          found += min(textureSampleLevel(colors, bilinear, hit.xy + smear * f32(k), 0.0).rgb, vec3f(6.0));
        }
        let edge = smoothstep(0.0, 0.07, min(min(hit.x, 1.0 - hit.x), min(hit.y, 1.0 - hit.y)));
        shown = mix(shown, found / 5.0, edge);
        break;
      }
      last = t;
      t *= STRIDE;
    }
  }
  let share = gloss.r * fresnelOf(saturate(-dot(dir, n))) * smoothstep(0.022, 0.045, faint);
  return color * (1.0 - share * 0.8) + min(shown, vec3f(8.0)) * share;
}
