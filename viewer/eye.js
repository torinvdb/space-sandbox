// The eye, or camera, that looks at a finished scene: it meters the light, spreads
// a little of it as glare, and turns what is left into colours a screen can show.
//
// The scene comes in as linear light. Four steps:
//   1. The picture is halved again and again (13 taps, Jimenez 2014).
//   2. A compute pass meters a small copy and moves the exposure toward it.
//   3. The halves are added back up with a tent filter. That is the glare.
//   4. Exposure, tone curve (AgX), vignette and dither.

const HDR = 'rgba16float', LEVELS = 7;

/** Turns linear light, already multiplied by the exposure, into display values. */
export const TONE = /* wgsl */ `
// AgX by Troy Sobotka, with the polynomial fit by Benjamin Wrensch (MIT). Bright
// colours fade toward white as they do on film, and hues hold on the way there.
fn agx(c: vec3f) -> vec3f {
  let to = mat3x3f(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  let back = mat3x3f(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  let x = clamp((log2(max(to * c, vec3f(1e-10))) + 12.47393) / 16.5, vec3f(0.0), vec3f(1.0));
  let x2 = x * x; let x4 = x2 * x2;
  let curve = 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
  // More contrast and colour than the neutral look, set by eye.
  let look = pow(max(curve, vec3f(0.0)), vec3f(1.35));
  let grey = dot(look, vec3f(0.2126, 0.7152, 0.0722));
  return clamp(back * (grey + 1.34 * (look - grey)), vec3f(0.0), vec3f(1.0));
}
`;

const FULL = /* wgsl */ `
struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  return VOut(vec4f(p * 2.0 - 1.0, 0.0, 1.0), vec2f(p.x, 1.0 - p.y));
}
@group(0) @binding(0) var smp: sampler;
@group(0) @binding(1) var src: texture_2d<f32>;
fn lum(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
`;

const SPREAD = FULL + /* wgsl */ `
override first: bool = false;
fn at(uv: vec2f, x: f32, y: f32) -> vec3f {
  let size = vec2f(textureDimensions(src));
  return min(textureSampleLevel(src, smp, uv + vec2f(x, y) / size, 0.0).rgb, vec3f(2e4));
}
@fragment fn fsDown(in: VOut) -> @location(0) vec4f {
  let uv = in.uv;
  var boxes = array<vec3f, 5>(
    (at(uv, -1.0, -1.0) + at(uv, 1.0, -1.0) + at(uv, -1.0, 1.0) + at(uv, 1.0, 1.0)) * 0.25,
    (at(uv, -2.0, -2.0) + at(uv, 0.0, -2.0) + at(uv, -2.0, 0.0) + at(uv, 0.0, 0.0)) * 0.25,
    (at(uv, 2.0, -2.0) + at(uv, 0.0, -2.0) + at(uv, 2.0, 0.0) + at(uv, 0.0, 0.0)) * 0.25,
    (at(uv, -2.0, 2.0) + at(uv, 0.0, 2.0) + at(uv, -2.0, 0.0) + at(uv, 0.0, 0.0)) * 0.25,
    (at(uv, 2.0, 2.0) + at(uv, 0.0, 2.0) + at(uv, 2.0, 0.0) + at(uv, 0.0, 0.0)) * 0.25);
  var sum = vec3f(0.0); var total = 0.0;
  for (var i = 0; i < 5; i++) {
    var w = select(0.125, 0.5, i == 0);
    // On the first halving a lone bright pixel counts for less, so glints do not flicker.
    if (first) { w /= 1.0 + 0.05 * lum(boxes[i]); }
    sum += boxes[i] * w; total += w;
  }
  return vec4f(sum / total, 1.0);
}
@fragment fn fsUp(in: VOut) -> @location(0) vec4f {
  let uv = in.uv; let r = 1.0;
  let sum = at(uv, 0.0, 0.0) * 4.0 + (at(uv, -r, 0.0) + at(uv, r, 0.0) + at(uv, 0.0, -r) + at(uv, 0.0, r)) * 2.0
    + at(uv, -r, -r) + at(uv, r, -r) + at(uv, -r, r) + at(uv, r, r);
  return vec4f(sum / 16.0, 1.0);
}
`;

const METER = /* wgsl */ `
// want: exposure set by hand and by the time of day, share of the way to move, strength, 0
@group(0) @binding(0) var<uniform> want: vec4f;
@group(0) @binding(1) var src: texture_2d<f32>;
@group(0) @binding(2) var<storage, read_write> now: vec4f;
@compute @workgroup_size(1) fn meter() {
  let size = textureDimensions(src);
  var sum = 0.0; var total = 0.0;
  for (var y = 0u; y < size.y; y++) { for (var x = 0u; x < size.x; x++) {
    let l = clamp(dot(textureLoad(src, vec2u(x, y), 0).rgb, vec3f(0.2126, 0.7152, 0.0722)) * want.x, 1e-4, 40.0);
    let q = (vec2f(f32(x), f32(y)) + 0.5) / vec2f(size) * 2.0 - 1.0;
    // The middle counts for more, and so does the light: a photographer
    // who faces the sun keeps the sky and lets the land go dark.
    let w = (1.0 - 0.55 * min(dot(q, q), 1.0)) * pow(l + 0.004, 0.3);
    sum += w * log2(l); total += w;
  } }
  let off = clamp((log2(1.9) - sum / max(total, 1e-6)) * want.z, -2.4, 1.3);
  let goal = want.x * exp2(off);
  now.x = select(exp2(mix(log2(now.x), log2(goal), want.y)), goal, now.x <= 0.0 || want.y >= 1.0);
}
`;

const SHOW = FULL + TONE + /* wgsl */ `
@group(0) @binding(2) var glare: texture_2d<f32>;
@group(0) @binding(3) var<uniform> now: vec4f;
struct Lens {
  // how much of the light is glare, vignette, tan of half the view, aspect
  view: vec4f,
  // gain for red, green and blue that takes most of the tint out of the light, 0
  white: vec4f,
};
@group(0) @binding(4) var<uniform> lens: Lens;
@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let scene = min(textureLoad(src, vec2i(in.pos.xy), 0).rgb, vec3f(2e4));
  var c = mix(scene, textureSampleLevel(glare, smp, in.uv, 0.0).rgb, lens.view.x) * lens.white.rgb;
  // Dark ground is opened a little and a bright sky held back, each judged by the light round about, as the eye itself does.
  let round1 = lum(textureSampleLevel(glare, smp, in.uv, 0.0).rgb) * now.x;
  c *= clamp(pow(0.9 / max(round1, 0.02), 0.12), 0.86, 1.4);
  // Light falls off to the corners with the fourth power of the cosine, partly corrected.
  let q = (in.uv * 2.0 - 1.0) * vec2f(lens.view.w, 1.0) * lens.view.z;
  let cosine = 1.0 / (1.0 + dot(q, q));
  c *= mix(1.0, cosine * cosine, lens.view.y) * now.x;
  let grain = fract(52.9829189 * fract(dot(in.pos.xy, vec2f(0.06711056, 0.00583715))));
  return vec4f(agx(c * 0.2) + (grain - 0.5) / 255.0, 1.0);
}
`;

/**
 * Gains that take part of the tint out of the light, as eyes and cameras do. Some is left in, so evening still looks like evening.
 * light is red, green and blue. The gains leave the brightness of white alone.
 */
export function whiteBalance(light, share = 0.55) {
  const most = Math.max(...light);
  if (!(most > 0)) return [1, 1, 1];
  // Past a point the light is no longer taken for white.
  const gain = light.map((v) => Math.max(v / most, 0.3) ** -share), grey = 0.2126 * gain[0] + 0.7152 * gain[1] + 0.0722 * gain[2];
  return gain.map((v) => v / grey);
}

/** Makes an eye for pictures of one format. Draw the scene into `target(w, h)`, then call `look`. */
export function createEye(device, { glare = 0.055, vignette = 0.45, strength = 0.62 } = {}) {
  const compile = (code, label) => device.createShaderModule({ code, label });
  const spread = compile(SPREAD, 'eye spread'), show = compile(SHOW, 'eye'), meter = compile(METER, 'eye meter');
  const flat = (module, entryPoint, format, extra = {}) => device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint, constants: extra.constants, targets: [{ format, blend: extra.blend }] } });
  const add = { color: { srcFactor: 'constant', dstFactor: 'one-minus-constant' }, alpha: { srcFactor: 'one', dstFactor: 'zero' } };
  const down0 = flat(spread, 'fsDown', HDR, { constants: { first: 1 } }), down = flat(spread, 'fsDown', HDR), up = flat(spread, 'fsUp', HDR, { blend: add });
  const metering = device.createComputePipeline({ layout: 'auto', compute: { module: meter, entryPoint: 'meter' } });
  const shows = new Map(), sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  const buffer = (usage, size = 16) => device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST });
  const want = buffer(GPUBufferUsage.UNIFORM), lens = buffer(GPUBufferUsage.UNIFORM, 32), now = buffer(GPUBufferUsage.STORAGE | GPUBufferUsage.UNIFORM);
  let t = null;
  const sized = (w, h) => {
    if (t?.w === w && t.h === h) return t;
    t?.scene.destroy(); t?.chain.destroy();
    const levels = Math.max(2, Math.min(LEVELS, Math.floor(Math.log2(Math.max(4, Math.min(w, h)))) - 1));
    const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING;
    const scene = device.createTexture({ size: [w, h], format: HDR, usage });
    const chain = device.createTexture({ size: [Math.max(1, w >> 1), Math.max(1, h >> 1)], format: HDR, mipLevelCount: levels, usage });
    const views = Array.from({ length: levels }, (_, i) => chain.createView({ baseMipLevel: i, mipLevelCount: 1 }));
    const bind = (pipe, view) => device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: sampler }, { binding: 1, resource: view }] });
    // Metering reads the level nearest to 40 pixels high.
    let read = 0; while (read < levels - 1 && (h >> (read + 1)) > 44) read++;
    t = {
      w, h, scene, chain, view: scene.createView(), views,
      downs: views.map((_, i) => bind(i ? down : down0, i ? views[i - 1] : scene.createView())), ups: views.map((v) => bind(up, v)),
      meter: device.createBindGroup({ layout: metering.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: want } }, { binding: 1, resource: views[read] }, { binding: 2, resource: { buffer: now } }] }),
      shows: new Map(),
    };
    return t;
  };
  const draw = (encoder, view, pipe, bind, clear) => {
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view, loadOp: clear ? 'clear' : 'load', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
    pass.setPipeline(pipe); pass.setBindGroup(0, bind); return pass;
  };
  return {
    /** Where to draw the scene, in linear light. */
    target: (w, h) => sized(w, h).view,
    /**
     * Shows the scene. `outs` is a list of [view, format]. `exposure` is where the eye would settle by
     * the clock alone, `light` the colour of the sunlight, `seconds` the time since the last picture; 0 settles at once, for single pictures.
     */
    look(encoder, outs, { exposure, seconds = 0, tanHalf, aspect, glareShare = glare, light = [1, 1, 1] }) {
      device.queue.writeBuffer(want, 0, new Float32Array([exposure, seconds > 0 ? 1 - Math.exp(-seconds * 1.6) : 1, strength, 0]));
      device.queue.writeBuffer(lens, 0, new Float32Array([glareShare, vignette, tanHalf, aspect, ...whiteBalance(light), 0]));
      t.views.forEach((view, i) => { const p = draw(encoder, view, i ? down : down0, t.downs[i], true); p.draw(3); p.end(); });
      { const p = encoder.beginComputePass(); p.setPipeline(metering); p.setBindGroup(0, t.meter); p.dispatchWorkgroups(1); p.end(); }
      // Each size of blur takes over a share of the one above it, so the glare has a narrow core and long skirts.
      for (let i = t.views.length - 1; i > 0; i--) { const p = draw(encoder, t.views[i - 1], up, t.ups[i], false); p.setBlendConstant({ r: 0.6, g: 0.6, b: 0.6, a: 1 }); p.draw(3); p.end(); }
      for (const [view, format] of outs) {
        if (!shows.has(format)) shows.set(format, flat(show, 'fs', format));
        const pipe = shows.get(format);
        if (!t.shows.has(format)) t.shows.set(format, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: sampler }, { binding: 1, resource: t.view }, { binding: 2, resource: t.views[0] }, { binding: 3, resource: { buffer: now } }, { binding: 4, resource: { buffer: lens } }] }));
        const p = draw(encoder, view, pipe, t.shows.get(format), true); p.draw(3); p.end();
      }
    },
  };
}
