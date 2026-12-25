// Gathers what the child would see all round them into the light that falls on a surface facing each
// of six ways. The world is drawn very small in every direction, already lit, so this is the glow of
// the sky, of a sunny path and of whatever tree they are under.

@group(0) @binding(0) var sides: texture_2d_array<f32>;

// How much of what is new goes in each time, for the light to change slowly as they walk
override SHARE: f32 = 1.0;

const FACES = 6;

fn way(face: i32) -> vec3f {
  let sign = 1.0 - 2.0 * f32(face & 1);
  return select(select(vec3f(0.0, 0.0, sign), vec3f(0.0, sign, 0.0), face < 4), vec3f(sign, 0.0, 0.0), face < 2);
}

/** Which way is up in a side's picture, in step with SIDES in bounce.ts. */
fn above(face: i32) -> vec3f {
  return select(vec3f(0.0, 1.0, 0.0), vec3f(0.0, 0.0, 1.0), face == 2 || face == 3);
}

@vertex
fn bounceVertex(@builtin(vertex_index) vertex: u32) -> @builtin(position) vec4f {
  return vec4f(vec2f(f32((vertex << 1u) & 2u), f32(vertex & 2u)) * 2.0 - 1.0, 0.0, 1.0);
}

@fragment
fn bounceFragment(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let n = way(i32(at.x));
  let size = i32(textureDimensions(sides).x);
  var sum = vec4f(0.0);
  for (var face = 0; face < FACES; face++) {
    let ahead = way(face);
    // Nothing behind a surface lights it
    if (dot(n, ahead) < -0.5) { continue; }
    let up = above(face);
    let right = cross(ahead, up);
    for (var i = 0; i < size * size; i++) {
      let pixel = vec2i(i % size, i / size);
      let q = (vec2f(pixel) + 0.5) / f32(size) * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0);
      let far = 1.0 + dot(q, q);
      // A pixel in a corner is further off, and turned away, so it takes up less of the view
      let weight = max(dot(n, ahead + right * q.x + up * q.y), 0.0) / (far * far);
      sum += vec4f(min(textureLoad(sides, pixel, face, 0).rgb, vec3f(6.0)), 1.0) * weight;
    }
  }
  return vec4f(sum.rgb / sum.w, SHARE);
}
