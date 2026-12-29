// One continuous view from the neighbourhood of a star, out of its galaxy, to the pattern the galaxies make.
import { DISC_WGSL, MAP_WGSL, POST_WGSL, SPRITE_WGSL } from './cosmos-shaders.js';
import { offerStream, textureToRgba } from './embed.js';
import { createPerfHud } from './perf.js';
import { layClusters, layGalaxies, layStars, SUN_RADIUS } from './sim/universe.js';

const $ = (id) => document.getElementById(id), params = new URLSearchParams(location.search), num = (k, d) => (params.has(k) ? Number(params.get(k)) : d);
const fail = (m) => { window.__error = m; $('error').textContent = m; $('error').style.display = 'flex'; throw new Error(m); };
const adapter = await navigator.gpu?.requestAdapter(); if (!adapter) fail('This view needs WebGPU. Use a current Chrome, Edge or Safari.');
const device = await adapter.requestDevice(), canvas = $('view'), offscreen = params.has('offscreen');
const perf = createPerfHud({ kind: 'cosmos', adapter });
if (params.get('ui') === '0') $('panel').style.display = $('note').style.display = 'none';
const HDR = 'rgba16float', format = offscreen ? 'rgba8unorm' : navigator.gpu.getPreferredCanvasFormat(), context = offscreen ? null : canvas.getContext('webgpu');
context?.configure({ device, format, alphaMode: 'opaque' });

/** Distance from the sun in light years, and where the camera stands around it. */
const state = window.__cosmos = { d: num('d', 9), yaw: num('yaw', 0.5), pitch: num('pitch', 0.62), roll: 0, time: 0, fov: num('fov', 38), exposure: num('exposure', 1), aim: null };

const module = (code) => device.createShaderModule({ code }), S = { map: module(MAP_WGSL), disc: module(DISC_WGSL), sprite: module(SPRITE_WGSL), post: module(POST_WGSL) };
const add = { color: { srcFactor: 'one', dstFactor: 'one' }, alpha: { srcFactor: 'one', dstFactor: 'one' } };
const full = (m, entryPoint, f, blend) => device.createRenderPipeline({ layout: 'auto', vertex: { module: m, entryPoint: 'vsFull' }, fragment: { module: m, entryPoint, targets: [{ format: f, blend }] } });
const attrs = (n) => Array.from({ length: n }, (_, i) => ({ shaderLocation: i, offset: i * 16, format: 'float32x4' }));
const sprites = (entryPoint, n) => device.createRenderPipeline({ layout: 'auto', vertex: { module: S.sprite, entryPoint, buffers: [{ arrayStride: n * 16, stepMode: 'instance', attributes: attrs(n) }] }, fragment: { module: S.sprite, entryPoint: 'fs', targets: [{ format: HDR, blend: add }] }, primitive: { topology: 'triangle-strip' } });
const P = { map: full(S.map, 'fs', HDR), disc: full(S.disc, 'fs', HDR), star: sprites('vsStar', 2), galaxy: sprites('vsGalaxy', 3), copy: full(S.post, 'copy', HDR), bright: full(S.post, 'bright', HDR), across: full(S.post, 'across', HDR), down: full(S.post, 'down', HDR), show: full(S.post, 'show', format) };
const upload = (data) => { const b = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(b, 0, data); return b; };
const seed = num('seed', 7), stars = layStars({ seed }), clusters = layClusters({ seed }), clusterBuffer = upload(clusters), galaxies = layGalaxies({ seed, side: num('side', 72) }), starBuffer = upload(stars), galaxyBuffer = upload(galaxies);
const uniforms = device.createBuffer({ size: 96, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }), smp = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
const texture = (w, h, f = HDR) => device.createTexture({ size: [w, h], format: f, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC });
const bind = (pipe, ...views) => device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: views.flatMap((v, i) => (v ? [{ binding: i, resource: v }] : [])) });
const pass = (enc, view, load, draw) => { const p = enc.beginRenderPass({ colorAttachments: [{ view, loadOp: load, storeOp: 'store', clearValue: [0, 0, 0, 1] }] }); draw(p); p.end(); };
const fullPass = (enc, view, pipe, group, load = 'clear') => pass(enc, view, load, (p) => { p.setPipeline(pipe); if (group) p.setBindGroup(0, group); p.draw(3); });

const map = texture(num('map', 3072), num('map', 3072));
{ const enc = device.createCommandEncoder(); fullPass(enc, map.createView(), P.map); device.queue.submit([enc.finish()]); }

let T = null;
function targets(w, h) {
  if (T?.w === w && T.h === h) return T;
  for (const k of ['hdr', 'half', 'q1', 'q2', 'out']) T?.[k]?.destroy();
  const u = { buffer: uniforms }; T = { w, h, hdr: texture(w, h), half: texture(Math.ceil(w / num('coarse', 1.5)), Math.ceil(h / num('coarse', 1.5))), q1: texture(w >> 2, h >> 2), q2: texture(w >> 2, h >> 2), out: offscreen ? texture(w, h, format) : null };
  const v = Object.fromEntries(['hdr', 'half', 'q1', 'q2'].map((k) => [k, T[k].createView()])); T.v = v;
  T.g = { disc: bind(P.disc, u, map.createView(), smp), star: bind(P.star, u), galaxy: bind(P.galaxy, u), copy: bind(P.copy, null, v.half, smp), bright: bind(P.bright, null, v.hdr, smp), across: bind(P.across, null, v.q1, smp), down: bind(P.down, null, v.q2, smp), show: bind(P.show, u, v.hdr, smp, v.q1) };
  return T;
}

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function draw(w, h) {
  const t = targets(w, h), D = state.d / 1000, cp = Math.cos(state.pitch);
  // The view starts centred on the sun and settles on the middle of the galaxy as that comes into frame.
  const pull = state.aim ?? smooth(Math.log(9), Math.log(110), Math.log(D)), aim = [SUN_RADIUS * pull, 0, 0];
  const eye = [cp * Math.sin(state.yaw) * D + aim[0], Math.sin(state.pitch) * D, cp * Math.cos(state.yaw) * D], fwd = unit(aim.map((v, k) => v - eye[k]));
  const side = unit(cross(fwd, [0, 1, 0])), over = cross(side, fwd), c = Math.cos(state.roll), s = Math.sin(state.roll), right = side.map((v, k) => v * c + over[k] * s), up = over.map((v, k) => v * c - side[k] * s);
  const tan = Math.tan((state.fov * Math.PI) / 360), inside = 1 - smooth(5, 60, D), out = 1 - smooth(1500, 9000, D);
  device.queue.writeBuffer(uniforms, 0, new Float32Array([...eye, D, ...right, tan, ...up, w / h, ...fwd, state.time, w, h, (0.5 + 0.35 * (1 - inside)) * (0.12 + 0.88 * smooth(0.05, 1.5, D)) * out, 1, smooth(60, 900, D) * (1 - 0.42 * smooth(5e4, 4e5, D)), state.exposure, 0, 1.6 + 7 * smooth(1.2e3, 1.2e5, D)]));
  const enc = device.createCommandEncoder(), v = t.v, g = t.g;
  fullPass(enc, v.half, P.disc, g.disc); fullPass(enc, v.hdr, P.copy, g.copy);
  pass(enc, v.hdr, 'load', (p) => {
    if (D < 70) { p.setPipeline(P.star); p.setBindGroup(0, g.star); p.setVertexBuffer(0, starBuffer); p.draw(4, stars.length / 8); }
    if (D > 6 && D < 1500) { p.setPipeline(P.star); p.setBindGroup(0, g.star); p.setVertexBuffer(0, clusterBuffer); p.draw(4, clusters.length / 8); }
    if (D > 60) { p.setPipeline(P.galaxy); p.setBindGroup(0, g.galaxy); p.setVertexBuffer(0, galaxyBuffer); p.draw(4, galaxies.length / 12); }
  });
  fullPass(enc, v.q1, P.bright, g.bright); fullPass(enc, v.q2, P.across, g.across); fullPass(enc, v.q1, P.down, g.down);
  fullPass(enc, (offscreen ? t.out : context.getCurrentTexture()).createView(), P.show, g.show);
  device.queue.submit([enc.finish()]);
  const ly = state.d; $('scale').textContent = ly < 1e3 ? `${ly.toPrecision(3)} light years` : ly < 1e6 ? `${(ly / 1e3).toPrecision(3)} thousand light years` : ly < 1e9 ? `${(ly / 1e6).toPrecision(3)} million light years` : `${(ly / 1e9).toPrecision(3)} billion light years`;
  $('zoom').value = Math.log10(ly);
}

window.__direct = (d = {}) => {
  if (d.d !== undefined) zoomTo(d.d);
  if (d.yaw !== undefined) state.yaw = d.yaw;
  if (d.pitch !== undefined) state.pitch = d.pitch;
  if (d.fov !== undefined) state.fov = d.fov;
  if (d.exposure !== undefined) state.exposure = d.exposure;
  if (d.t !== undefined) state.time = d.t;
  return window.__frames || 0;
};
offerStream(async () => {
  await device.queue.onSubmittedWorkDone();
  return textureToRgba(device, T.out);
});
window.__capture = async () => {
  await device.queue.onSubmittedWorkDone();
  const { data, width: w, height: h } = await textureToRgba(device, T.out);
  const img = new ImageData(new Uint8ClampedArray(data.buffer.slice(0)), w, h);
  const c = new OffscreenCanvas(w, h); c.getContext('2d').putImageData(img, 0, 0);
  const blob = await c.convertToBlob();
  return new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(blob); });
};

let drag = null;
canvas.addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('pointermove', (e) => { if (!drag) return; state.yaw -= (e.clientX - drag[0]) * 0.005; state.pitch = Math.max(-1.5, Math.min(1.5, state.pitch + (e.clientY - drag[1]) * 0.005)); drag = [e.clientX, e.clientY]; });
const LIMITS = [3, 9e8], zoomTo = (d) => { state.d = Math.max(LIMITS[0], Math.min(LIMITS[1], d)); };
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomTo(state.d * Math.exp(e.deltaY * 0.0015)); }, { passive: false });
$('zoom').addEventListener('input', () => { zoomTo(10 ** Number($('zoom').value)); });
$('fly').addEventListener('click', () => { state.flight = state.flight ? 0 : 1; if (state.d > 5e8) state.d = 6; });

let last = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000 || 0); last = now; state.time = now / 1000;
  if (state.flight) { zoomTo(state.d * Math.exp(dt * 0.75)); state.yaw += dt * 0.03; if (state.d >= LIMITS[1]) state.flight = 0; }
  const r = offscreen ? 1 : Math.min(devicePixelRatio, 2), w = Math.round(canvas.clientWidth * r), h = Math.round(canvas.clientHeight * r); if (!offscreen && (canvas.width !== w || canvas.height !== h)) { canvas.width = w; canvas.height = h; }
  draw(w, h);
  perf.tick(now, { w, h, scale: r, detail: 'full', lod: 1 });
  // With no window, wait for each picture, so slow ones do not pile up.
  const next = () => { window.__frames = (window.__frames ?? 0) + 1; requestAnimationFrame(frame); };
  if (offscreen) device.queue.onSubmittedWorkDone().then(next); else next();
}
device.addEventListener('uncapturederror', (e) => { window.__error = e.error.message; console.error(e.error.message); });
requestAnimationFrame(frame);
