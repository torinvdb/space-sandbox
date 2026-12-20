// The star system view. Plain WebGPU, no libraries.
// Bodies move on Kepler orbits or under full N-body gravity (sim/orbit.js).
// Rocky worlds use the same baked colour maps as the planet view.
import { loadPlanet } from './data.js';
import { AU_KM, G, Sim, SUN_EARTH_MASSES, keplerState, period } from './sim/orbit.js';
import { BODY, LINES, SKY, TONE } from './system-shaders.js';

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
const offscreen = params.get('offscreen') === '1';
const context = offscreen ? null : canvas.getContext('webgpu');
const format = offscreen ? 'rgba8unorm' : navigator.gpu.getPreferredCanvasFormat();
if (context) context.configure({ device, format, alphaMode: 'opaque' });
if (params.get('ui') === '0') for (const id of ['panel', 'info', 'note', 'labels']) $(id).style.display = 'none';
if (params.get('ui') === 'labels') for (const id of ['panel', 'info', 'note']) $(id).style.display = 'none';

async function compile(code) {
  const module = device.createShaderModule({ code });
  const info = await module.getCompilationInfo();
  const problems = info.messages.filter((m) => m.type === 'error');
  if (problems.length) fail('Shader error: ' + problems.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join(' | '));
  return module;
}

const HDR = 'rgba16float';
const premultiplied = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
const [skyModule, lineModule, bodyModule, toneModule] = await Promise.all([SKY, LINES, BODY, TONE].map(compile));

const cameraLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} }] });
const bodyLayout = device.createBindGroupLayout({
  entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { hasDynamicOffset: true } },
    { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
    { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { viewDimension: 'cube' } },
  ],
});
const skyPipeline = device.createRenderPipeline({
  layout: device.createPipelineLayout({ bindGroupLayouts: [cameraLayout] }),
  vertex: { module: skyModule, entryPoint: 'vs' }, fragment: { module: skyModule, entryPoint: 'fs', targets: [{ format: HDR }] },
});
const linePipeline = device.createRenderPipeline({
  layout: device.createPipelineLayout({ bindGroupLayouts: [cameraLayout] }),
  vertex: {
    module: lineModule, entryPoint: 'vs',
    buffers: [{ arrayStride: 20, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32' }, { shaderLocation: 2, offset: 16, format: 'float32' }] }],
  },
  fragment: { module: lineModule, entryPoint: 'fs', targets: [{ format: HDR, blend: premultiplied }] },
  primitive: { topology: 'line-list' },
});
const bodyPipeline = device.createRenderPipeline({
  layout: device.createPipelineLayout({ bindGroupLayouts: [cameraLayout, bodyLayout] }),
  vertex: { module: bodyModule, entryPoint: 'vs' }, fragment: { module: bodyModule, entryPoint: 'fs', targets: [{ format: HDR, blend: premultiplied }] },
});
function tonePipelineFor(target) {
  return device.createRenderPipeline({ layout: 'auto', vertex: { module: toneModule, entryPoint: 'vs' }, fragment: { module: toneModule, entryPoint: 'fs', targets: [{ format: target }] } });
}
const tonePipeline = tonePipelineFor(format);

const cameraData = new Float32Array(24);
const cameraBuffer = device.createBuffer({ size: cameraData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
const cameraBind = device.createBindGroup({ layout: cameraLayout, entries: [{ binding: 0, resource: { buffer: cameraBuffer } }] });
const toneData = new Float32Array(4);
const toneBuffer = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

const MAX_BODIES = 96, STRIDE = 256;
const bodyData = new Float32Array((MAX_BODIES * STRIDE) / 4);
const bodyBuffer = device.createBuffer({ size: MAX_BODIES * STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
const blank = device.createTexture({ size: [1, 1, 6], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING });
const blankBind = device.createBindGroup({
  layout: bodyLayout,
  entries: [{ binding: 0, resource: { buffer: bodyBuffer, size: STRIDE } }, { binding: 1, resource: sampler }, { binding: 2, resource: blank.createView({ dimension: 'cube' }) }],
});

const ORBIT_POINTS = 160, TRAIL_POINTS = 240;
const lineCapacity = MAX_BODIES * Math.max(ORBIT_POINTS, TRAIL_POINTS) * 2;
const lineData = new Float32Array(lineCapacity * 5);
const lineBuffer = device.createBuffer({ size: lineData.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });

let hdr = null, hdrView = null, toneBind = null;
function ensureTargets(w, h) {
  if (hdr && hdr.width === w && hdr.height === h) return;
  hdr?.destroy();
  hdr = device.createTexture({ size: [w, h], format: HDR, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
  hdrView = hdr.createView();
  toneBind = device.createBindGroup({ layout: tonePipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: hdrView }, { binding: 1, resource: { buffer: toneBuffer } }] });
}

// Colour of a black body, fitted to the CIE colour matching functions. Good from
// 1000 K to 40000 K. After Tanner Helland's fit, normalised to the brightest channel.
function starColour(kelvin) {
  const t = kelvin / 100;
  const r = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332;
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  const c = [r, g, b].map((v) => Math.max(0, Math.min(255, v)) / 255);
  const m = Math.max(...c);
  return c.map((v) => v / m);
}

const DAYS_PER_YEAR = 365.25;
const fmt = (v, digits = 2) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en') : Number(v.toPrecision(digits + 1)).toString());

const state = {
  system: null, sim: null, worlds: new Map(), focus: 'star', from: null, blend: 1,
  yaw: num('yaw', 0.6), pitch: num('pitch', 0.45), dist: num('dist', 0), paused: false,
  trails: [], rogues: 0, colour: [1, 1, 1], orbitShapes: [],
};

function bodyRecord(id) { return state.system.bodies.find((b) => b.id === id); }
function simBody(id) { return state.sim.bodies[state.sim.index.get(id)]; }
function radiusAu(id) { return id === 'star' ? state.system.star.radiusKm / AU_KM : simBody(id).radiusKm / AU_KM; }

async function chooseSystem(id) {
  const system = await fetch(`data/${id}/system.json`).then((r) => (r.ok ? r.json() : null));
  if (!system) fail(`Could not read out/${id}/system.json.`);
  state.system = system;
  state.id = id;
  state.colour = starColour(system.star.temperatureK);
  resetSim();
  const outer = Math.max(...system.bodies.filter((b) => b.parent === 'star').map((b) => b.orbit.a * (1 + b.orbit.e)));
  if (!state.dist) state.dist = outer * 2.4;
  state.focus = params.get('focus') && system.bodies.some((b) => b.id === params.get('focus')) ? params.get('focus') : 'star';
  if (params.has('focus') && !params.has('dist')) state.dist = radiusAu(state.focus) * 8;
  // Arriving back from a planet: start close to it and pull out.
  if (params.get('fly') === 'out' && state.focus !== 'star') {
    const moons = system.bodies.filter((b) => b.parent === state.focus);
    const r = radiusAu(state.focus);
    const end = daySide(state.focus);
    state.yaw = end.yaw; state.pitch = end.pitch;
    state.dist = r * 3.2;
    state.flight = { id: state.focus, start: performance.now(), dist0: r * 3.2, dist1: Math.max(r * 8, moons.length ? Math.max(...moons.map((m) => m.orbit.a)) * 2.2 : 0), yaw0: end.yaw, pitch0: end.pitch, yaw1: end.yaw + 0.5, pitch1: end.pitch, out: true };
    $('fade').style.opacity = '0';
  }
  buildLabels();
  showInfo();
  document.title = `${id} | space-sandbox`;
  // Load the colour maps of every rocky world, planets first.
  state.worlds = new Map();
  const order = [...system.bodies].filter((b) => b.world).sort((a, b) => (a.parent === 'star' ? 0 : 1) - (b.parent === 'star' ? 0 : 1));
  for (const b of order) {
    if (state.system !== system) return;
    try {
      const world = await loadPlanet(device, `${id}/worlds/${b.id}`, 1, b.composition?.elements);
      state.worlds.set(b.id, {
        world,
        bind: device.createBindGroup({
          layout: bodyLayout,
          entries: [{ binding: 0, resource: { buffer: bodyBuffer, size: STRIDE } }, { binding: 1, resource: sampler }, { binding: 2, resource: world.colour.createView({ dimension: 'cube' }) }],
        }),
      });
    } catch (err) { console.error(`No colour map for ${b.id}: ${err.message}`); }
  }
  window.__loaded = true;
}

function resetSim() {
  const sim = new Sim(state.system);
  state.sim = sim;
  state.rogues = 0;
  state.trails = sim.bodies.map(() => ({ points: [], next: 0 }));
  sim.setMode($('mode').value);
  if (params.has('t')) { sim.advance(num('t', 0) / DAYS_PER_YEAR); }
  // Orbit shapes: one period of each Kepler orbit, relative to its parent.
  state.orbitShapes = state.system.bodies.map((b) => {
    const parentMass = b.parent === 'star' ? state.system.star.massSun * SUN_EARTH_MASSES : bodyRecord(b.parent).massEarth;
    const mu = G * (parentMass + b.massEarth);
    const T = period(b.orbit, mu);
    const pts = [];
    for (let k = 0; k < ORBIT_POINTS; k++) pts.push(keplerState(b.orbit, mu, (k / ORBIT_POINTS) * T).pos);
    return { id: b.id, parent: b.parent, pts, periodYears: T };
  });
}

// Labels.
function buildLabels() {
  const box = $('labels');
  box.textContent = '';
  state.labels = new Map();
  const add = (id, text, moon) => {
    const el = document.createElement('div');
    el.className = 'label' + (moon ? ' moon' : '');
    el.textContent = text;
    el.addEventListener('click', () => focusOn(id));
    box.appendChild(el);
    state.labels.set(id, el);
  };
  add('star', `${state.id} (${state.system.star.spectralClass} star)`, false);
  for (const b of state.system.bodies) add(b.id, b.name.replace(`${state.id} `, ''), b.parent !== 'star');
}

function focusOn(id) {
  if (id === state.focus) return;
  state.from = focusPosition();
  state.blend = 0;
  state.focus = id;
  const r = radiusAu(id);
  // Frame the body and its moons.
  const moons = state.system.bodies.filter((b) => b.parent === id);
  const reach = moons.length ? Math.max(...moons.map((m) => m.orbit.a)) * 2.2 : r * 6;
  state.dist = id === 'star' ? state.dist : Math.max(r * 3, reach);
  showInfo();
}

function focusPosition() {
  const p = simBody(state.focus)?.pos ?? [0, 0, 0];
  if (state.blend >= 1 || !state.from) return [...p];
  const t = state.blend * state.blend * (3 - 2 * state.blend);
  return p.map((v, k) => state.from[k] + (v - state.from[k]) * t);
}

/** A body's spin axis and its turning east and south axes at a time in years. */
function bodyFrame(record, time) {
  // Spin axis tipped by the axial tilt, turning once a day.
  const tilt = ((record?.axialTiltDeg ?? 0) * Math.PI) / 180, node = ((record?.orbit.nodeDeg ?? 0) * Math.PI) / 180;
  const axis = [Math.sin(tilt) * Math.cos(node), Math.cos(tilt), Math.sin(tilt) * Math.sin(node)];
  let e1 = [axis[1], -axis[0], 0]; const el = Math.hypot(...e1); e1 = e1.map((v) => v / el);
  const e3 = [axis[1] * e1[2] - axis[2] * e1[1], axis[2] * e1[0] - axis[0] * e1[2], axis[0] * e1[1] - axis[1] * e1[0]];
  const shape = record ? state.orbitShapes.find((o) => o.id === record.id) : null;
  const dayYears = record ? (record.dayHours > 0 ? record.dayHours / 8766 : shape.periodYears) : 25 / DAYS_PER_YEAR;
  const spin = ((time / dayYears) % 1) * Math.PI * 2;
  const c = Math.cos(spin), sn = Math.sin(spin);
  return { axis, spin, bx: e1.map((v, k) => v * c + e3[k] * sn), bz: e1.map((v, k) => -v * sn + e3[k] * c) };
}

// ---- Flying to a world and back ----------------------------------------------
const FLY_SECONDS = 2.6;
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const dotv = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Camera angles that look at a body from its day side, a little off the line to the star. */
function daySide(id) {
  const toStar = unit(state.sim.bodies[0].pos.map((v, k) => v - simBody(id).pos[k]));
  const side = unit([toStar[2], 0, -toStar[0]]);
  const d = unit(toStar.map((v, k) => v * 0.75 + side[k] * 0.55 + (k === 1 ? 0.25 : 0)));
  return { yaw: Math.atan2(d[0], d[2]), pitch: Math.asin(d[1]) };
}
function flyTo(id) {
  if (state.flight || !bodyRecord(id)?.world) return;
  if (state.focus !== id) focusOn(id);
  const end = daySide(id);
  state.flight = { id, start: performance.now(), dist0: state.dist, dist1: radiusAu(id) * 3.2, yaw0: state.yaw, pitch0: state.pitch, yaw1: end.yaw, pitch1: end.pitch, out: false };
}
function flyStep(now) {
  const f = state.flight;
  const p = Math.min(1, (now - f.start) / (FLY_SECONDS * 1000));
  const e = p * p * (3 - 2 * p);
  // The world keeps moving along its orbit, so aim at where its day side is now.
  if (!f.out) { const end = daySide(f.id); f.yaw1 = end.yaw; f.pitch1 = end.pitch; }
  state.dist = Math.exp(Math.log(f.dist0) + (Math.log(f.dist1) - Math.log(f.dist0)) * e);
  let turn = f.yaw1 - f.yaw0;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  state.yaw = f.yaw0 + turn * e;
  state.pitch = f.pitch0 + (f.pitch1 - f.pitch0) * e;
  if (p < 1) return;
  state.flight = null;
  if (f.out) return;
  // Hand over to the planet view with the same view of the world and its star.
  const record = bodyRecord(f.id);
  const { axis, bx, bz } = bodyFrame(record, state.sim.time);
  const cp = Math.cos(state.pitch);
  const eye = [cp * Math.sin(state.yaw), Math.sin(state.pitch), cp * Math.cos(state.yaw)];
  const toStar = unit(state.sim.bodies[0].pos.map((v, k) => v - simBody(f.id).pos[k]));
  const local = (v) => [dotv(bx, v), dotv(axis, v), dotv(bz, v)];
  const e1 = local(eye), s1 = local(toStar);
  const deg = 180 / Math.PI;
  const query = new URLSearchParams({
    planet: `${state.id}/worlds/${f.id}`, star: String(state.system.star.temperatureK),
    lon: Math.atan2(e1[0], e1[2]).toFixed(4), lat: Math.asin(Math.max(-1, Math.min(1, e1[1]))).toFixed(4), dist: '3.2',
    sun: (Math.atan2(s1[0], s1[2]) * deg).toFixed(1), season: Math.max(-60, Math.min(60, Math.asin(s1[1]) * deg)).toFixed(1), fade: '1',
  });
  $('fade').style.opacity = '1';
  setTimeout(() => { location.href = `index.html?${query}`; }, 350);
}

function row(name, value) { return `<tr><td>${name}</td><td>${value}</td></tr>`; }

function showInfo() {
  const box = $('info');
  const s = state.system;
  if (state.focus === 'star') {
    const st = s.star;
    box.innerHTML = `<h1>${state.id}</h1><table>${row('Star', `${st.spectralClass} class, ${st.temperatureK} K`)}${row('Mass', `${st.massSun} Sun`)}${row('Brightness', `${fmt(st.luminosity)} Sun`)}
      ${row('Radius', `${fmt(st.radiusKm)} km`)}${row('Habitable zone', `${s.zones.habitableInner} to ${s.zones.habitableOuter} AU`)}${row('Frost line', `${s.zones.frostLine} AU`)}
      ${row('Bodies', `${s.bodies.filter((b) => b.parent === 'star').length} planets, ${s.bodies.filter((b) => b.parent !== 'star').length} moons`)}</table>`;
    return;
  }
  const b = bodyRecord(state.focus);
  if (!b) { box.innerHTML = `<h1>${state.focus}</h1><table>${row('Kind', 'Rogue planet')}${row('Mass', `${fmt(simBody(state.focus).mass)} Earth`)}</table>`; return; }
  const shape = state.orbitShapes.find((o) => o.id === b.id);
  const days = shape.periodYears * DAYS_PER_YEAR;
  const w = b.world;
  box.innerHTML = `<h1>${b.name}</h1><table>${row('Kind', b.parent === 'star' ? b.kind : `moon of ${bodyRecord(b.parent).name}`)}
    ${row('Mass', `${fmt(b.massEarth, 3)} Earth`)}${row('Radius', `${fmt(b.radiusKm)} km`)}
    ${row('Orbit', b.parent === 'star' ? `${fmt(b.orbit.a, 3)} AU, e ${b.orbit.e}` : `${fmt(b.orbit.a * AU_KM)} km, e ${b.orbit.e}`)}
    ${row('Year', days > 700 ? `${fmt(days / DAYS_PER_YEAR)} years` : `${fmt(days)} days`)}
    ${row('Surface', `${Math.round(b.surfaceK - 273.15)} C mean`)}${row('Air', b.atmosphere)}
    ${w ? row('Sea', w.oceanFraction ? `${Math.round(w.oceanFraction * 100)}% of the surface` : 'none') : ''}
    ${b.rings ? row('Rings', `${b.rings[0]} to ${b.rings[1]} radii`) : ''}</table>
    ${w ? `<div class="row"><button id="go">Fly to this world</button></div>` : ''}`;
  if (w) $('go').addEventListener('click', () => flyTo(b.id));
}

// Controls.
const list = await fetch('api/systems').then((r) => r.json());
if (!list.length) fail('No baked star systems found. Run: space-sandbox bake sunlike');
for (const id of list) $('system').add(new Option(id, id));
const first = params.get('system') && list.includes(params.get('system')) ? params.get('system') : list[0];
$('system').value = first;
$('system').addEventListener('change', () => { state.dist = 0; chooseSystem($('system').value); });
if (params.has('mode')) $('mode').value = params.get('mode');
for (const id of ['boost', 'exposure', 'speed']) if (params.has(id)) $(id).value = params.get(id);
if (params.get('orbits') === '0') $('orbits').checked = false;
$('mode').addEventListener('change', () => state.sim.setMode($('mode').value));
$('play').addEventListener('click', () => { state.paused = !state.paused; $('play').textContent = state.paused ? 'Play' : 'Pause'; });
$('reset').addEventListener('click', () => { $('mode').value = 'rails'; resetSim(); buildLabels(); state.focus = 'star'; state.blend = 1; showInfo(); });
$('throw').addEventListener('click', throwPlanet);

const daysPerSecond = () => 10 ** (-1 + Number($('speed').value) * 0.05);
function updateSpeedText() {
  const d = daysPerSecond();
  $('speedText').textContent = d < 1 ? `${fmt(d * 24)} hours a second` : d < 400 ? `${fmt(d)} days a second` : `${fmt(d / DAYS_PER_YEAR)} years a second`;
}
$('speed').addEventListener('input', updateSpeedText);
updateSpeedText();

// A rogue planet thrown across the orbit of the selected body (or 1 AU out).
function throwPlanet() {
  const sim = state.sim;
  const target = state.focus === 'star' ? null : simBody(state.focus);
  const star = sim.bodies[0];
  const rel = target ? target.pos.map((v, k) => v - star.pos[k]) : [1, 0, 0];
  const r = Math.hypot(...rel);
  const out = rel.map((v) => (v / r) * 1.7);
  const pos = star.pos.map((v, k) => v + rel[k] * 1.7);
  const vCirc = Math.sqrt((G * star.mass) / (r * 1.7));
  // Moving along the orbit, falling inward, so it crosses the target's path.
  const tangent = [-out[2], 0, out[0]].map((v) => v / 1.7);
  const vel = tangent.map((v, k) => star.vel[k] + v * vCirc * 0.55 - (out[k] / 1.7) * vCirc * 0.35);
  state.rogues++;
  const id = `rogue-${state.rogues}`;
  sim.addBody(id, 30, 25000, pos, vel);
  state.trails.push({ points: [], next: 0 });
  $('mode').value = 'gravity';
  sim.setMode('gravity');
  const el = document.createElement('div');
  el.className = 'label';
  el.textContent = id;
  el.addEventListener('click', () => focusOn(id));
  $('labels').appendChild(el);
  state.labels.set(id, el);
}

let drag = null;
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: 0 }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointerup', (e) => {
  if (drag && drag.moved < 4) pick(e.clientX, e.clientY);
  drag = null;
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.moved += Math.abs(dx) + Math.abs(dy);
  drag.x = e.clientX; drag.y = e.clientY;
  state.yaw -= dx * 0.005;
  state.pitch = Math.max(-1.5, Math.min(1.5, state.pitch + dy * 0.005));
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const min = radiusAu(state.focus) * 1.2;
  state.dist = Math.max(min, Math.min(400, state.dist * Math.exp(e.deltaY * 0.0015)));
}, { passive: false });
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.code === 'Space') { e.preventDefault(); $('play').click(); }
  if (e.code === 'Escape') focusOn('star');
  if (e.code === 'Enter') flyTo(state.focus);
  const n = Number(e.key);
  if (n >= 1 && n <= 9) { const planets = state.system.bodies.filter((b) => b.parent === 'star'); if (planets[n - 1]) focusOn(planets[n - 1].id); }
});

let screen = [];
function pick(x, y) {
  const rect = canvas.getBoundingClientRect();
  let best = null, bestD = 14;
  for (const s of screen) {
    const d = Math.hypot(s.x - (x - rect.left), s.y - (y - rect.top));
    if (d < Math.max(bestD, s.r + 4)) { best = s.id; bestD = d; }
  }
  if (best) focusOn(best);
}

function recordTrails() {
  const sim = state.sim;
  sim.bodies.forEach((b, i) => {
    const t = state.trails[i];
    const parent = b.parent ? simBody(b.parent) : null;
    const rel = parent ? b.pos.map((v, k) => v - parent.pos[k]) : [...b.pos];
    if (t.points.length < TRAIL_POINTS) t.points.push(rel); else t.points[t.next] = rel;
    t.next = (t.next + 1) % TRAIL_POINTS;
  });
}

let last = performance.now(), trailClock = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (!state.sim) return;
  const realDt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const sim = state.sim;
  if (!state.paused && !params.has('t')) {
    let dtYears = (daysPerSecond() * realDt) / DAYS_PER_YEAR;
    // Keep gravity mode responsive: at most 3000 sub-steps a frame.
    if (sim.mode === 'gravity') dtYears = Math.min(dtYears, sim.maxStep * 3000);
    sim.advance(dtYears);
    trailClock += realDt;
    if (sim.mode === 'gravity' && trailClock > 0.03) { trailClock = 0; recordTrails(); }
  }
  state.blend = Math.min(1, state.blend + realDt * 1.5);
  if (state.flight) flyStep(now);
  const years = sim.time;
  $('clock').textContent = `Year ${Math.floor(years)}, day ${Math.floor((((years % 1) + 1) % 1) * DAYS_PER_YEAR)}${sim.mode === 'gravity' ? ', gravity' : ''}`;

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ensureTargets(w, h);

  // Camera on a sphere around the focus.
  const focus = focusPosition();
  const cp = Math.cos(state.pitch);
  const offset = [state.dist * cp * Math.sin(state.yaw), state.dist * Math.sin(state.pitch), state.dist * cp * Math.cos(state.yaw)];
  const eye = focus.map((v, k) => v + offset[k]);
  const fwd = offset.map((v) => -v / state.dist);
  let right = [fwd[2], 0, -fwd[0]].map((v) => -v);
  const rl = Math.hypot(...right) || 1; right = right.map((v) => v / rl);
  const up = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
  const tanHalf = Math.tan((45 * Math.PI) / 360), aspect = w / h;
  const rel = (p) => [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]];
  const starPos = sim.bodies[0].pos;
  const starRel = rel(starPos);
  const exposure = Number($('exposure').value) / 100;
  cameraData.set([...right, 0, ...up, 0, ...fwd, 0, tanHalf, aspect, now / 1000, exposure, ...starRel, state.system.star.radiusKm / AU_KM, ...state.colour, 1]);
  device.queue.writeBuffer(cameraBuffer, 0, cameraData);
  toneData[0] = exposure;
  device.queue.writeBuffer(toneBuffer, 0, toneData);

  const toScreen = (p) => {
    const z = p[0] * fwd[0] + p[1] * fwd[1] + p[2] * fwd[2];
    if (z <= 0) return null;
    const x = (p[0] * right[0] + p[1] * right[1] + p[2] * right[2]) / (z * tanHalf * aspect);
    const y = (p[0] * up[0] + p[1] * up[1] + p[2] * up[2]) / (z * tanHalf);
    return { x: (x * 0.5 + 0.5) * canvas.clientWidth, y: (0.5 - y * 0.5) * canvas.clientHeight, z };
  };
  const pixelAngle = (2 * tanHalf) / canvas.clientHeight;
  const boostPx = Number($('boost').value);

  // Bodies: star first, then the rest, each with a display radius.
  const draws = [];
  screen = [];
  const lumStrength = Math.sqrt(state.system.star.luminosity);
  sim.bodies.forEach((sb, i) => {
    const record = i === 0 ? null : bodyRecord(sb.id);
    const p = rel(sb.pos);
    const dist = Math.hypot(...p);
    const trueR = sb.radiusKm / AU_KM;
    let r = Math.max(trueR, boostPx * pixelAngle * dist * 0.5);
    let hidden = false;
    // A moon is hidden when it sits inside its parent's dot, and never drawn bigger than a third of its distance.
    if (record && record.parent !== 'star') {
      const parent = simBody(record.parent);
      const sep = Math.hypot(sb.pos[0] - parent.pos[0], sb.pos[1] - parent.pos[1], sb.pos[2] - parent.pos[2]);
      r = Math.min(r, Math.max(trueR, sep * 0.3));
      if (sep / (dist * pixelAngle) < 6) hidden = true;
    }
    if (i === 0) r = Math.max(trueR, 3 * pixelAngle * dist);
    const s = toScreen(p);
    const label = state.labels.get(sb.id);
    if (label) {
      const show = s && !hidden && $('names').checked;
      label.style.display = show ? '' : 'none';
      if (show) { label.style.left = `${s.x}px`; label.style.top = `${s.y}px`; }
      label.classList.toggle('selected', sb.id === state.focus);
    }
    if (s && !hidden) screen.push({ id: sb.id, x: s.x, y: s.y, r: r / (s.z * pixelAngle) });
    if (hidden) return;
    draws.push({ sb, record, p, dist, r, i });
  });
  draws.sort((a, b) => b.dist - a.dist);
  if (draws.length > MAX_BODIES) draws.length = MAX_BODIES;

  draws.forEach((d, slot) => {
    const o = (slot * STRIDE) / 4;
    const { sb, record, p, r } = d;
    const kind = d.i === 0 ? 2 : record && record.kind !== 'rocky' ? 1 : 0;
    const rings = record?.rings ?? null;
    const half = d.i === 0 ? r * 1.02 : r * (rings ? rings[1] * 1.02 : 1.06);
    const { axis, bx, bz, spin } = bodyFrame(record, sim.time);
    const toStar = rel(starPos).map((v, k) => v - p[k]);
    const ds = Math.hypot(...toStar) || 1;
    // Real light falls with the square of distance. A softer fall keeps the outer worlds visible.
    const strength = Math.max(0.35, Math.min(3, (1.5 * lumStrength) / Math.sqrt(ds)));
    const world = state.worlds.get(sb.id);
    const air = record ? { none: 0, thin: 0.35, standard: 1, thick: 2 }[record.atmosphere] * (kind === 1 ? 0.4 : 1) : 0;
    const look = record?.look ?? { hue: 30, contrast: 0.5, bands: 8, storms: 0 };
    bodyData.set([
      ...p, r,
      half, kind, rings ? rings[0] : 0, rings ? rings[1] : 0,
      ...bx, air,
      ...axis, record?.world?.oceanFraction > 0 ? 1 : 0,
      ...bz, world ? 1 : 0,
      ...toStar.map((v) => v / ds), strength,
      ...state.colour, sb.id === state.focus ? 1 : 0,
      look.hue, look.contrast, look.bands, look.storms,
      0.45, 0.42, 0.4, spin,
      ...axis, (sb.id.charCodeAt(0) % 17) + 0.37,
    ], o);
    // Shadow casters: a moon's planet and sister moons, or a planet's own moons.
    const parentId = record?.parent;
    const casters = d.i === 0 ? [] : draws.filter((e) => e !== d && e.i !== 0 && (e.record?.parent === sb.id || e.sb.id === parentId || (parentId && parentId !== 'star' && e.record?.parent === parentId)))
      .sort((a, b) => b.r - a.r).slice(0, 4);
    for (let k = 0; k < 4; k++) bodyData.set(casters[k] ? [...casters[k].p, casters[k].r] : [0, 0, 0, 0], o + 40 + k * 4);
    // Light thrown back by the planet onto its moon: strongest when the planet is seen full from the moon.
    const parent = parentId && parentId !== 'star' ? draws.find((e) => e.sb.id === parentId) : null;
    if (parent) {
      const to = parent.p.map((v, k) => v - p[k]), dist = Math.hypot(...to) || 1;
      const dir = to.map((v) => v / dist);
      const full = 0.5 - 0.5 * (dir[0] * toStar[0] + dir[1] * toStar[1] + dir[2] * toStar[2]) / ds;
      bodyData.set([...dir, Math.min(0.25, 0.6 * (parent.r / dist) ** 2 * 40) * full], o + 56);
    } else bodyData.set([0, 0, 0, 0], o + 56);
    d.bind = world ? world.bind : blankBind;
  });
  device.queue.writeBuffer(bodyBuffer, 0, bodyData, 0, (draws.length * STRIDE) / 4);

  // Orbit ellipses on rails, trails under gravity.
  let lines = 0;
  const push = (a, b, alpha, tint) => {
    if (lines + 2 > lineCapacity) return;
    lineData.set([...a, alpha, tint, ...b, alpha, tint], lines * 5);
    lines += 2;
  };
  if ($('orbits').checked) {
    if (sim.mode === 'rails') {
      for (const shape of state.orbitShapes) {
        const parent = simBody(shape.parent);
        const base = rel(parent.pos);
        const moon = shape.parent !== 'star';
        const size = Math.hypot(...shape.pts[0]);
        // Moon orbits fade in as the camera comes close to their planet.
        const near = Math.hypot(...base);
        const alpha = (moon ? Math.min(1, Math.max(0, (size / (near * pixelAngle) - 8) / 40)) : 1) * (shape.id === state.focus ? 0.9 : 0.35);
        if (alpha <= 0.01) continue;
        for (let k = 0; k < ORBIT_POINTS; k++) {
          const a = shape.pts[k], b = shape.pts[(k + 1) % ORBIT_POINTS];
          push([base[0] + a[0], base[1] + a[1], base[2] + a[2]], [base[0] + b[0], base[1] + b[1], base[2] + b[2]], alpha, shape.id === state.focus ? 1 : 0);
        }
      }
    } else {
      sim.bodies.forEach((b, i) => {
        const t = state.trails[i];
        if (t.points.length < 2) return;
        const parent = b.parent ? simBody(b.parent) : null;
        const base = parent ? rel(parent.pos) : rel([0, 0, 0]);
        const n = t.points.length;
        const start = n < TRAIL_POINTS ? 0 : t.next;
        for (let k = 0; k < n - 1; k++) {
          const a = t.points[(start + k) % n], c = t.points[(start + k + 1) % n];
          const alpha = ((k + 1) / n) * (b.id === state.focus ? 0.9 : 0.5);
          push([base[0] + a[0], base[1] + a[1], base[2] + a[2]], [base[0] + c[0], base[1] + c[1], base[2] + c[2]], alpha, b.id.startsWith('rogue') || b.id === state.focus ? 1 : 0);
        }
      });
    }
  }
  if (lines) device.queue.writeBuffer(lineBuffer, 0, lineData, 0, lines * 5);

  window.__frames = (window.__frames || 0) + 1;
  state.pending = { draws, lines };
  if (!context) return;
  render(context.getCurrentTexture().createView(), tonePipeline, toneBind, draws, lines);
}

function render(targetView, tone, toneGroup, draws, lines) {
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({ colorAttachments: [{ view: hdrView, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
  pass.setPipeline(skyPipeline); pass.setBindGroup(0, cameraBind); pass.draw(3);
  if (lines) { pass.setPipeline(linePipeline); pass.setBindGroup(0, cameraBind); pass.setVertexBuffer(0, lineBuffer); pass.draw(lines); }
  pass.setPipeline(bodyPipeline); pass.setBindGroup(0, cameraBind);
  draws.forEach((d, slot) => { pass.setBindGroup(1, d.bind, [slot * STRIDE]); pass.draw(6); });
  pass.end();
  const post = encoder.beginRenderPass({ colorAttachments: [{ view: targetView, loadOp: 'clear', storeOp: 'store' }] });
  post.setPipeline(tone); post.setBindGroup(0, toneGroup); post.draw(3); post.end();
  device.queue.submit([encoder.finish()]);
}

// Draws the current view into a texture and returns it as a PNG data URL.
window.__capture = async () => {
  const w = canvas.width, h = canvas.height;
  const target = device.createTexture({ size: [w, h], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  const tone = tonePipelineFor('rgba8unorm');
  const group = device.createBindGroup({ layout: tone.getBindGroupLayout(0), entries: [{ binding: 0, resource: hdrView }, { binding: 1, resource: { buffer: toneBuffer } }] });
  render(target.createView(), tone, group, state.pending.draws, state.pending.lines);
  const rowBytes = Math.ceil((w * 4) / 256) * 256;
  const buffer = device.createBuffer({ size: rowBytes * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const encoder = device.createCommandEncoder();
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

await chooseSystem(first);
requestAnimationFrame(frame);
