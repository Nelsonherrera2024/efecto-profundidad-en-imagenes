// Depth parallax: the photo is displaced by its nearness map, reacting to the
// pointer or device tilt, with optional depth of field focused under the pointer.
struct Uniforms {
  resolution: vec2f,   // canvas size, device px
  depth_size: vec2f,
  colour_size: vec2f,
  pointer: vec2f,      // -1..1
  strength: f32,       // max shift, fraction of image height
  focus: f32,          // nearness that stays still (and in focus)
  has_result: f32,
  view: f32,           // 0 = colour, 1 = depth map
  blur: f32,           // depth-of-field amount, 0..1
  // object-fit: image uv = canvas uv * fit_scale + fit_offset (outside 0..1 is letterbox).
  fit_scale: vec2f,
  fit_offset: vec2f,
  // 0 = depth parallax, 1 = only what is nearer than `cutoff`, 2 = the whole image as a flat plate,
  // 3 = only what is farther than `cutoff`, the gap filled (fill-background.wgsl).
  layer: f32,
  cutoff: f32,
};

@group(0) @binding(0) var<uniform> uniforms: Uniforms;
@group(0) @binding(1) var<storage, read> nearness: array<f32>;
@group(0) @binding(2) var<storage, read> colour: array<u32>;
// Eased depth-of-field focus, maintained by focus.wgsl.
@group(0) @binding(3) var<storage, read> focus_state: array<f32>;
// The photo with the foreground filled in, at colour resolution (level 0 of the fill pyramid).
// Only read by layer 3; the other layers bind the colour buffer here.
@group(0) @binding(4) var<storage, read> filled: array<u32>;

const MAX_STEPS: i32 = 64;
/** Half-width, in taps, of the background fill for revealed pixels. */
const HOLE_TAPS: i32 = 4;
/** Nearness jump between two march steps that marks an occlusion edge. */
const DISOCCLUSION_JUMP: f32 = 0.12;
/** Blur radius at blur = 1 and the farthest defocus, in image heights. */
const MAX_BLUR: f32 = 0.014;
const BLUR_TAPS: i32 = 16;
const GOLDEN_ANGLE: f32 = 2.39996323;

fn nearness_at(texel: vec2i) -> f32 {
  let size = vec2i(uniforms.depth_size);
  let c = clamp(texel, vec2i(0), size - vec2i(1));
  return nearness[u32(c.y) * u32(size.x) + u32(c.x)];
}

fn nearness_sample(uv: vec2f) -> f32 {
  let p = clamp(uv, vec2f(0.0), vec2f(1.0)) * uniforms.depth_size - vec2f(0.5);
  let base = floor(p);
  let f = p - base;
  let i = vec2i(base);
  let top = mix(nearness_at(i), nearness_at(i + vec2i(1, 0)), f.x);
  let bottom = mix(nearness_at(i + vec2i(0, 1)), nearness_at(i + vec2i(1, 1)), f.x);
  return mix(top, bottom, f.y);
}

fn colour_at(texel: vec2i) -> vec3f {
  let size = vec2i(uniforms.colour_size);
  let c = clamp(texel, vec2i(0), size - vec2i(1));
  let packed = colour[u32(c.y) * u32(size.x) + u32(c.x)];
  return vec3f(
    f32(packed & 0xffu),
    f32((packed >> 8u) & 0xffu),
    f32((packed >> 16u) & 0xffu),
  ) / 255.0;
}

fn filled_at(texel: vec2i) -> vec3f {
  let size = vec2i(uniforms.colour_size);
  let c = clamp(texel, vec2i(0), size - vec2i(1));
  let packed = filled[u32(c.y) * u32(size.x) + u32(c.x)];
  return vec3f(
    f32(packed & 0xffu),
    f32((packed >> 8u) & 0xffu),
    f32((packed >> 16u) & 0xffu),
  ) / 255.0;
}

fn filled_sample(uv: vec2f) -> vec3f {
  let p = clamp(uv, vec2f(0.0), vec2f(1.0)) * uniforms.colour_size - vec2f(0.5);
  let base = floor(p);
  let f = p - base;
  let i = vec2i(base);
  let top = mix(filled_at(i), filled_at(i + vec2i(1, 0)), f.x);
  let bottom = mix(filled_at(i + vec2i(0, 1)), filled_at(i + vec2i(1, 1)), f.x);
  return mix(top, bottom, f.y);
}

fn colour_sample(uv: vec2f) -> vec3f {
  let p = clamp(uv, vec2f(0.0), vec2f(1.0)) * uniforms.colour_size - vec2f(0.5);
  let base = floor(p);
  let f = p - base;
  let i = vec2i(base);
  let top = mix(colour_at(i), colour_at(i + vec2i(1, 0)), f.x);
  let bottom = mix(colour_at(i + vec2i(0, 1)), colour_at(i + vec2i(1, 1)), f.x);
  return mix(top, bottom, f.y);
}

struct March {
  s: vec2f,
  /** 1 when the pixel was hidden in the photo (filled from the background). */
  hole: f32,
  /** Background nearness at the hole's edge. */
  background: f32,
};

fn hit(s: vec2f) -> March {
  return March(s, 0.0, 0.0);
}

// A surface point s with nearness n appears at u = s + o * (n - focus).
// March layers from near to far and take the first s whose surface is at or
// above the layer, so near content correctly covers what is behind it.
fn parallax_uv(u: vec2f, o: vec2f) -> March {
  let shift_px = length(o * uniforms.depth_size);
  if (shift_px < 0.01) {
    return hit(u);
  }
  let steps = clamp(i32(ceil(shift_px * 2.0)), 4, MAX_STEPS);

  var prev_s = u - o * (1.0 - uniforms.focus);
  var prev_n = nearness_sample(prev_s);
  var prev_diff = prev_n - 1.0;
  if (prev_diff >= 0.0) {
    return hit(prev_s);
  }
  var s = prev_s;
  for (var i = 1; i <= steps; i = i + 1) {
    let h = 1.0 - f32(i) / f32(steps);
    s = u - o * (h - uniforms.focus);
    let n = nearness_sample(s);
    let diff = n - h;
    if (diff >= 0.0) {
      // Stepping from far onto a much nearer surface means this pixel was hidden
      // behind that surface in the photo: there is no real colour for it. Fill it
      // from the background beside the edge (see `hole_colour`) instead of
      // stretching the subject's edge across it. Depth edges are sharp enough
      // for this because the map is upsampled against the photo and sharpened.
      if (n - prev_n > DISOCCLUSION_JUMP) {
        // Two texels further into the background, past the edge's mixed pixels.
        let away = (prev_s - s) * uniforms.depth_size;
        let len = max(length(away), 1e-4);
        return March(prev_s + away / len * 2.0 / uniforms.depth_size, 1.0, prev_n);
      }
      // Interpolate between the last miss and this hit for a smooth surface.
      let t = prev_diff / (prev_diff - diff);
      return hit(mix(prev_s, s, t));
    }
    prev_s = s;
    prev_n = n;
    prev_diff = diff;
  }
  return hit(s);
}

// Revealed background: average a short run of background-depth samples across
// the direction of motion, so the gap reads as a soft continuation of what is
// behind instead of one edge pixel smeared into lines.
fn hole_colour(m: March, o: vec2f) -> vec3f {
  let dir = normalize(o * uniforms.depth_size + vec2f(1e-6, 0.0));
  let across = vec2f(-dir.y, dir.x) / uniforms.depth_size;
  let along = dir / uniforms.depth_size;
  var sum = vec3f(0.0);
  var weight = 0.0;
  for (var k = -HOLE_TAPS; k <= HOLE_TAPS; k = k + 1) {
    for (var j = 0; j < 3; j = j + 1) {
      // Fan out across the motion, and a little deeper into the background.
      // The march advances along `o`, so the background side is `-along`.
      let p = m.s + across * f32(k) * 2.0 - along * f32(j) * 3.0;
      let n = nearness_sample(p);
      if (n <= m.background + 0.08) {
        let w = 1.0 / (1.0 + abs(f32(k)) * 0.35);
        sum += colour_sample(p) * w;
        weight += w;
      }
    }
  }
  if (weight <= 0.0) {
    return colour_sample(m.s);
  }
  return sum / weight;
}

// Depth of field: a golden-angle disk gather whose radius grows with the
// distance from the focus depth (the depth under the pointer). Taps that are both nearer and more in focus
// than the centre are skipped, so sharp foreground does not bleed into a
// blurred background as a halo.
fn defocused(s: vec2f, n: f32, aspect: f32) -> vec3f {
  let focus = focus_state[0];
  let defocus = smoothstep(0.04, 0.55, abs(n - focus));
  let radius = uniforms.blur * MAX_BLUR * defocus;
  let centre = colour_sample(s);
  if (radius * uniforms.colour_size.y < 0.5) {
    return centre;
  }
  var sum = centre;
  var weight = 1.0;
  for (var i = 0; i < BLUR_TAPS; i = i + 1) {
    let k = f32(i) + 0.5;
    let r = radius * sqrt(k / f32(BLUR_TAPS));
    let a = k * GOLDEN_ANGLE;
    let tap = s + vec2f(cos(a) / aspect, sin(a)) * r;
    let tap_n = nearness_sample(tap);
    let sharper_in_front = tap_n > n + 0.08 && abs(tap_n - focus) < abs(n - focus);
    let w = select(1.0, 0.0, sharper_in_front);
    sum += colour_sample(tap) * w;
    weight += w;
  }
  return sum / weight;
}

// Flat layers for stacking content inside a photo, like a lock-screen depth effect.
// Each moves rigidly as one plane. A cut-out (1) and the whole photo (2) share the
// foreground's average depth, so they stay in lockstep and nothing is ever revealed.
// The filled background (3) sits at the background's average depth instead: the
// cut-out slides over it, uncovering the fill where the subject was.
fn flat_layer(u: vec2f, o: vec2f, aspect: f32) -> vec4f {
  let is_background = uniforms.layer > 2.5;
  let plane = select((1.0 + uniforms.cutoff) * 0.5, uniforms.cutoff * 0.5, is_background);
  let s = u - o * (plane - uniforms.focus);
  if (any(s < vec2f(0.0)) || any(s > vec2f(1.0))) {
    return vec4f(0.0);
  }
  let n = nearness_sample(s);
  var alpha = 1.0;
  if (uniforms.layer < 1.5) {
    alpha = smoothstep(uniforms.cutoff - 0.03, uniforms.cutoff + 0.03, n);
    if (alpha <= 0.0) {
      return vec4f(0.0);
    }
  }
  if (is_background) {
    // Where the foreground was, the fill; elsewhere this is the photo itself.
    var rgb = filled_sample(s);
    if (uniforms.view > 0.5) {
      rgb = vec3f(0.04 + 0.92 * min(n, uniforms.cutoff));
    }
    else if (uniforms.blur > 0.0 && n < uniforms.cutoff - 0.06) {
      rgb = defocused(s, n, aspect);
    }
    return vec4f(clamp(rgb, vec3f(0.0), vec3f(1.0)), 1.0);
  }
  var rgb = colour_sample(s);
  if (uniforms.view > 0.5) {
    rgb = vec3f(0.04 + 0.92 * n);
  }
  else if (uniforms.blur > 0.0) {
    rgb = defocused(s, n, aspect);
  }
  rgb = clamp(rgb, vec3f(0.0), vec3f(1.0));
  // Premultiplied, so content behind shows through a cut-out's soft edge.
  return vec4f(rgb * alpha, alpha);
}

@fragment
fn fs_main(@builtin(position) position: vec4f) -> @location(0) vec4f {
  if (uniforms.has_result < 0.5) {
    return vec4f(0.0);
  }
  let uv = (position.xy / max(uniforms.resolution, vec2f(1.0))) * uniforms.fit_scale + uniforms.fit_offset;
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) {
    return vec4f(0.0);
  }
  let aspect = uniforms.colour_size.x / max(uniforms.colour_size.y, 1.0);
  // Offset in image heights so x and y move equally on screen.
  let o = -uniforms.pointer * uniforms.strength * vec2f(1.0 / aspect, 1.0);

  // Zoom in just enough that shifted edges never reveal outside the image,
  // scaled by the pointer so the resting frame matches the plain <img>.
  let pull = max(abs(uniforms.pointer.x), abs(uniforms.pointer.y));
  let reach = uniforms.strength * max(uniforms.focus, 1.0 - uniforms.focus) * pull;
  let zoom = 1.0 - 2.0 * max(reach / aspect, reach);
  let u = vec2f(0.5) + (uv - vec2f(0.5)) * zoom;

  if (uniforms.layer > 0.5) {
    return flat_layer(u, o, aspect);
  }

  let m = parallax_uv(u, o);
  let s = m.s;
  let n = nearness_sample(s);
  var rgb: vec3f;
  if (uniforms.view > 0.5) {
    rgb = vec3f(0.04 + 0.92 * select(n, m.background, m.hole > 0.5));
  }
  else if (m.hole > 0.5) {
    rgb = hole_colour(m, o);
  }
  else if (uniforms.blur > 0.0) {
    rgb = defocused(s, n, aspect);
  }
  else {
    rgb = colour_sample(s);
  }
  return vec4f(clamp(rgb, vec3f(0.0), vec3f(1.0)), 1.0);
}
