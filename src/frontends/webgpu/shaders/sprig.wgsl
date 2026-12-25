// Leaves on a stem, cut out of a square.

struct Sprig {
  // How much of the pixel there is leaf in, which leaf, and how near its rib
  cover: f32,
  pick: f32,
  rib: f32,
};

/** Leaves along a stem to either side of it, cut out of a square. */
fn sprigAt(p: vec2f, leaf: vec2f, pixel: f32) -> Sprig {
  let wide = leaf.x;
  // Broad leaves are fewer and larger
  let count = select(7, 4, wide > 0.8);
  let long = select(0.40, 0.56, wide > 0.8);
  var cover = 1.0 - smoothstep(0.0, max(pixel, 0.004), abs(p.y) - 0.012);
  cover *= step(p.x, 0.8);
  var pick = 0.5;
  var rib = 0.0;
  for (var i = 0; i < count; i++) {
    let t = f32(i) / f32(count - 1);
    let hand = f32(i & 1) * 2.0 - 1.0;
    let turn = hash1(u32(leaf.y * 65536.0) + u32(i) * 77u) - 0.5;
    let angle = select(hand * (0.95 - 0.35 * t), 0.0, i == count - 1) + turn * 0.7;
    let own = long * (1.0 - 0.3 * t) * (1.0 + turn * 0.4);
    let foot = vec2f(mix(0.06, 0.66, t), 0.0);
    let toward = vec2f(cos(angle), sin(angle));
    let q = vec2f(dot(p - foot, toward), dot(p - foot, vec2f(-toward.y, toward.x))) / own;
    if (q.x < 0.0 || q.x > 1.0) { continue; }
    let half = 0.5 * wide * pow(4.0 * q.x * (1.0 - q.x), 0.8) * (1.15 - 0.45 * q.x);
    let here = 1.0 - smoothstep(-0.5, 0.5, (abs(q.y) - half) * own / max(pixel, 0.002));
    if (here > 0.4) {
      pick = turn + 0.5;
      rib = 1.0 - smoothstep(0.02, 0.05, abs(q.y));
    }
    cover = max(cover, here);
  }
  // Too far off to tell one leaf from the next, it is a ragged blot
  let blot = 1.0 - smoothstep(0.30, 0.42, length((p - vec2f(0.5, 0.0)) * vec2f(0.85, 1.0 + 0.4 * (1.0 - wide))) + 0.06 * (leaf.y - 0.5));
  cover = mix(cover, blot * 0.86, smoothstep(0.07, 0.17, pixel));
  return Sprig(cover, pick, rib);
}
