// The interactive viewer. Plain WebGPU, no libraries.
import { loadPlanet } from './data.js';
import { SHADER } from './shader.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const num = (name, fallback) => (params.has(name) ? Number(params.get(name)) : fallback);

function fail(message) {
  const box = $('error');
  box.textContent = message;
  box.style.display = 'flex';
  window.__error = message;
  throw new Error(message);
}

if (!navigator.gpu) fail('This browser has no WebGPU. Use a current Chrome, Edge or Safari, or Firefox on Windows.');
const adapter = await navigator.gpu.requestAdapter();
if (!adapter) fail('WebGPU is present but no graphics adapter is available on this machine.');
const device = await adapter.requestDevice();
device.lost.then((l) => { if (l.reason === 'destroyed') return; window.__error = 'Graphics device lost: ' + l.message; console.error(window.__error); });
device.addEventListener('uncapturederror', (e) => { window.__error = 'Graphics error: ' + e.error.message; console.error(window.__error); });
const canvas = $('view');
// Check pictures are drawn off screen, because some windowless browsers cannot present a canvas.
const offscreen = params.get('offscreen') === '1';
const context = offscreen ? null : canvas.getContext('webgpu');
const format = offscreen ? 'rgba8unorm' : navigator.gpu.getPreferredCanvasFormat();
if (context) context.configure({ device, format, alphaMode: 'opaque' });

const module = device.createShaderModule({ code: SHADER });
const info = await module.getCompilationInfo();
const problems = info.messages.filter((m) => m.type === 'error');
if (problems.length) fail('Shader error: ' + problems.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join(' | '));
const pipeline = device.createRenderPipeline({
  layout: 'auto',
  vertex: { module, entryPoint: 'vs' },
  fragment: { module, entryPoint: 'fs', targets: [{ format }] },
});
const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
const uniforms = new Float32Array(36);
const uniformBuffer = device.createBuffer({ size: uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

// What the air of each kind of atmosphere looks like: density, colour, haze.
const AIR = {
  none: { density: 0, tint: [1, 1, 1], haze: 1 },
  thin: { density: 0.3, tint: [2.4, 1.25, 0.55], haze: 2.5 },
  standard: { density: 1, tint: [1, 1, 1], haze: 1 },
  thick: { density: 2.4, tint: [1.5, 1.15, 0.7], haze: 2.2 },
};

const state = {
  lon: num('lon', 0.4), lat: num('lat', 0.35), dist: num('dist', 3.2),
  planet: null, bind: null, air: AIR.standard, time: num('t', 0),
};

// Colour of a black body, after Tanner Helland's fit, normalised to the brightest channel.
function starColour(kelvin) {
  const t = kelvin / 100;
  const r = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332;
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  const c = [r, g, b].map((v) => Math.max(0, Math.min(255, v)) / 255);
  const m = Math.max(...c);
  return c.map((v) => v / m);
}

async function choose(id) {
  // Four colour texels to a baked cell: smooth coasts and drawn rivers.
  const planet = await loadPlanet(device, id, num('detail', 4));
  state.planet = planet;
  // A world in a star system is lit by its own star.
  const system = id.includes('/worlds/') ? id.split('/worlds/')[0] : null;
  let kelvin = num('star', 5772);
  if (system && !params.has('star')) {
    const info = await fetch(`data/${system}/system.json`).then((r) => (r.ok ? r.json() : null));
    if (info) kelvin = info.star.temperatureK;
  }
  state.sunColour = starColour(kelvin);
  // Our eyes adapt to the star's colour: keep the brightest channel and soften the tint.
  state.sunColour = state.sunColour.map((v) => 0.2 + 0.8 * v);
  $('back').style.display = system ? '' : 'none';
  $('back').href = `system.html?system=${encodeURIComponent(system ?? '')}&focus=${encodeURIComponent(id.split('/').pop())}&fly=out`;
  state.air = AIR[planet.recipe.atmosphere] ?? AIR.standard;
  if (!params.has('air')) $('air').value = String(Math.round(state.air.density * 100));
  // Water clouds need water: worlds too hot or too dry for it get only a thin haze of them.
  const r = planet.recipe;
  if (!params.has('clouds')) $('clouds').value = r.equatorTempC >= 300 ? '0' : r.equatorTempC >= 100 || r.wetness === 0 ? '6' : '45';
  state.bind = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: uniformBuffer } },
      { binding: 1, resource: sampler },
      { binding: 2, resource: planet.colour.createView({ dimension: 'cube' }) },
      { binding: 3, resource: planet.shape.createView({ dimension: 'cube' }) },
    ],
  });
  document.title = `${planet.recipe.id} | space-sandbox`;
}

const list = await fetch('api/planets').then((r) => r.json());
// The studio shows quick previews that are not in the library.
if (params.get('planet') && !list.includes(params.get('planet'))) list.push(params.get('planet'));
if (!list.length) fail('No baked planets found. Run: space-sandbox bake temperate');
for (const id of list) $('planet').add(new Option(id.replace('/worlds/', ' / '), id));
const first = params.get('planet') && list.includes(params.get('planet')) ? params.get('planet') : list[0];
$('planet').value = first;
$('planet').addEventListener('change', () => choose($('planet').value));
for (const id of ['sun', 'season', 'air', 'airHeight', 'clouds', 'relief', 'exposure']) if (params.has(id)) $(id).value = params.get(id);
if (params.get('ui') === '0') { $('panel').style.display = 'none'; $('note').style.display = 'none'; }
await choose(first);

// Arriving from the star system: start dark and fade in. Leaving: pull back, then fade out.
if (params.has('fade')) {
  $('fade').style.transition = 'none';
  $('fade').style.opacity = '1';
  requestAnimationFrame(() => requestAnimationFrame(() => { $('fade').style.transition = ''; $('fade').style.opacity = '0'; }));
}
$('back').addEventListener('click', (e) => {
  e.preventDefault();
  state.leaving = { start: performance.now(), dist: state.dist, href: $('back').href };
});

// Mouse and touch.
let drag = null;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, sun: e.button === 2 || e.shiftKey }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY;
  if (drag.sun) {
    $('sun').value = String(((Number($('sun').value) + dx * 0.4 + 540) % 360) - 180);
    $('season').value = String(Math.max(-60, Math.min(60, Number($('season').value) - dy * 0.3)));
    return;
  }
  // Turn slower when close, so the ground does not race past.
  const speed = 0.006 * Math.min(1, (state.dist - 1) * 0.9 + 0.02);
  state.lon -= dx * speed;
  state.lat = Math.max(-1.5, Math.min(1.5, state.lat + dy * speed));
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const height = (state.dist - 1) * Math.exp(e.deltaY * 0.0015);
  state.dist = 1 + Math.max(0.004, Math.min(9, height));
}, { passive: false });

function frame(now) {
  const dpr = Math.min(2, window.devicePixelRatio || 1) * num('scale', 1);
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  if ($('spin').checked && !params.has('t')) state.time = now / 1000;
  // The studio's embedded globe turns slowly on its own until it is dragged.
  if (params.get('turn') === '1' && !drag) state.lon += 0.0012;
  if (state.leaving) {
    const p = Math.min(1, (now - state.leaving.start) / 900);
    state.dist = 1 + (state.leaving.dist - 1) * Math.exp(p * p * 1.2);
    if (p > 0.55) $('fade').style.opacity = '1';
    if (p >= 1) { location.href = state.leaving.href; state.leaving = null; }
  }

  const cl = Math.cos(state.lat), eye = [state.dist * cl * Math.sin(state.lon), state.dist * Math.sin(state.lat), state.dist * cl * Math.cos(state.lon)];
  const fwd = eye.map((v) => -v / state.dist);
  let right = [fwd[2], 0, -fwd[0]].map((v) => -v);
  const rl = Math.hypot(...right) || 1; right = right.map((v) => v / rl);
  const up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
  const az = (Number($('sun').value) * Math.PI) / 180 + state.lon * 0, el = (Number($('season').value) * Math.PI) / 180;
  const sun = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
  const air = state.air;
  uniforms.set([...eye, state.planet.n, ...right, 0, ...up, 0, ...fwd, 0, ...sun, Number($('airHeight').value) / 10,
    Math.tan((38 * Math.PI) / 360), w / h, state.time, Number($('exposure').value) / 100,
    Number($('air').value) / 100, air.density > 0 ? Number($('clouds').value) / 100 : 0, Number($('relief').value), air.haze,
    ...air.tint, state.planet.recipe.oceanFraction > 0 ? 1 : 0,
    ...state.sunColour, Number($('season').value) / 60]);
  device.queue.writeBuffer(uniformBuffer, 0, uniforms);

  window.__frames = (window.__frames || 0) + 1;
  requestAnimationFrame(frame);
  if (!context) return;
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({ colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, state.bind);
  pass.draw(3);
  pass.end();
  device.queue.submit([encoder.finish()]);
  window.__frames = (window.__frames || 0) + 1;
}

// Draws the current view into a texture and returns it as a PNG data URL.
// Used for check pictures, where reading the on-screen canvas is not reliable.
window.__capture = async () => {
  const w = canvas.width, h = canvas.height;
  const target = device.createTexture({ size: [w, h], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  const shotPipeline = device.createRenderPipeline({
    layout: 'auto', vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] },
  });
  const bind = device.createBindGroup({
    layout: shotPipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: uniformBuffer } }, { binding: 1, resource: sampler },
      { binding: 2, resource: state.planet.colour.createView({ dimension: 'cube' }) },
      { binding: 3, resource: state.planet.shape.createView({ dimension: 'cube' }) },
    ],
  });
  const rowBytes = Math.ceil((w * 4) / 256) * 256;
  const buffer = device.createBuffer({ size: rowBytes * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store' }] });
  pass.setPipeline(shotPipeline); pass.setBindGroup(0, bind); pass.draw(3); pass.end();
  encoder.copyTextureToBuffer({ texture: target }, { buffer, bytesPerRow: rowBytes }, [w, h]);
  device.queue.submit([encoder.finish()]);
  await buffer.mapAsync(GPUMapMode.READ);
  const raw = new Uint8Array(buffer.getMappedRange());
  const flat = document.createElement('canvas'); flat.width = w; flat.height = h;
  const image = new ImageData(w, h);
  for (let y = 0; y < h; y++) image.data.set(raw.subarray(y * rowBytes, y * rowBytes + w * 4), y * w * 4);
  flat.getContext('2d').putImageData(image, 0, 0);
  buffer.unmap(); target.destroy();
  return flat.toDataURL('image/png');
};
requestAnimationFrame(frame);
