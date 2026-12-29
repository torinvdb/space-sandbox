// The star system view. Plain WebGPU, no libraries.
// Bodies move on Kepler orbits or under full N-body gravity (sim/orbit.js).
// Rocky worlds use the same baked colour maps as the planet view.
import { loadPlanet } from './data.js';
import { detailName, embedded, hidePanels, keepDetail, nextFrame, offerPictures, offerStream, renderScale, rest, tell, textureToCanvas, textureToRgba } from './embed.js';
import { createPerfHud } from './perf.js';
import { starColour } from './sim/starlight.js';
import { AU_KM, G, Sim, SUN_EARTH_MASSES, centreMass, keplerState, period } from './sim/orbit.js';
import { cometFacts, createDeepSpace } from './deepspace.js';
import { perihelia, systemEvents } from './sim/smallbodies.js';
import { BODY, LINES, SKY, TONE } from './system-shaders.js';
import { createTimeline } from './timeline.js';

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
if (params.get('ui') === '0') for (const id of ['panel', 'info', 'note', 'labels', 'time']) $(id).style.display = 'none';
keepDetail('system');
const perf = createPerfHud({ kind: 'system', adapter });
hidePanels(['panel', 'info', 'note']);
if (params.get('ui') === 'labels') for (const id of ['panel', 'info', 'note', 'time']) $(id).style.display = 'none';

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

const cameraData = new Float32Array(36);
const cameraBuffer = device.createBuffer({ size: cameraData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
const cameraBind = device.createBindGroup({ layout: cameraLayout, entries: [{ binding: 0, resource: { buffer: cameraBuffer } }] });
const deep = await createDeepSpace(device, { compile, cameraLayout, cameraBind, format: HDR, blend: premultiplied });
const toneData = new Float32Array(4);
const toneBuffer = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

const MAX_BODIES = 104, STRIDE = 256;
const bodyData = new Float32Array((MAX_BODIES * STRIDE) / 4);
const bodyBuffer = device.createBuffer({ size: MAX_BODIES * STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
const blank = device.createTexture({ size: [1, 1, 6], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING });
const blankBind = device.createBindGroup({
  layout: bodyLayout,
  entries: [{ binding: 0, resource: { buffer: bodyBuffer, size: STRIDE } }, { binding: 1, resource: sampler }, { binding: 2, resource: blank.createView({ dimension: 'cube' }) }],
});

const ORBIT_POINTS = 160, TRAIL_POINTS = 240;
const lineCapacity = MAX_BODIES * Math.max(ORBIT_POINTS, TRAIL_POINTS) * 2 + 8 * 600 * 2;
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

const DAYS_PER_YEAR = 365.25;
const fmt = (v, digits = 2) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en') : Number(v.toPrecision(digits + 1)).toString());

const state = {
  system: null, sim: null, worlds: new Map(), focus: 'star', from: null, blend: 1,
  yaw: num('yaw', 0.6), pitch: num('pitch', 0.45), dist: num('dist', 0), paused: false,
  trails: [], rogues: 0, colour: [1, 1, 1], orbitShapes: [], zoom: null, infoAt: 0,
};

function bodyRecord(id) { return state.system.bodies.find((b) => b.id === id); }
function simBody(id) { return state.sim.bodies[state.sim.index.get(id)]; }
function cometRecord(id) { return (state.system.comets ?? []).find((c) => c.id === id); }
/** A comet is framed by its coma, which is far wider than its nucleus. */
const COMET_VIEW_AU = 60000 / AU_KM;
function radiusAu(id) { return cometRecord(id) ? COMET_VIEW_AU : simBody(id).radiusKm / AU_KM; }

async function chooseSystem(id) {
  const system = await fetch(`data/${id}/system.json`).then((r) => (r.ok ? r.json() : null));
  if (!system) fail(`Could not read out/${id}/system.json.`);
  state.system = system;
  state.id = id;
  state.colour = starColour(system.star.temperatureK);
  state.colour2 = system.companion ? starColour(system.companion.temperatureK) : [0, 0, 0];
  deep.load(system);
  timeline.refresh();
  resetSim();
  const outer = Math.max(...system.bodies.filter((b) => b.parent === 'star').map((b) => b.orbit.a * (1 + b.orbit.e)));
  if (!state.dist) state.dist = outer * 2.4;
  state.focus = params.get('focus') && (system.bodies.some((b) => b.id === params.get('focus')) || cometRecord(params.get('focus'))) ? params.get('focus') : 'star';
  if (params.has('focus') && !params.has('dist')) state.dist = framing(state.focus);
  // Arriving back from a planet: start close to it and pull out.
  if (params.get('fly') === 'out' && state.focus !== 'star') { flyOut(state.focus); $('fade').style.opacity = '0'; }
  buildLabels();
  showInfo();
  document.title = `${id} | space-sandbox`;
  // Load the colour maps of every rocky world: the one in view first, then planets.
  const rank = (b) => (b.id === state.focus ? 0 : b.parent === 'star' ? 1 : 2);
  state.worlds = new Map();
  const order = [...system.bodies].filter((b) => b.world).sort((a, b) => rank(a) - rank(b));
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
  // Orbit shapes: one turn of each Kepler orbit, relative to its parent. Even steps in
  // eccentric anomaly keep the sharp end of a long orbit smooth.
  const around = (orbit, mu, count = ORBIT_POINTS) => Array.from({ length: count }, (_, k) => {
    const E = (k / count) * 2 * Math.PI;
    return keplerState({ ...orbit, meanAnomalyDeg: ((E - orbit.e * Math.sin(E)) * 180) / Math.PI }, mu, 0).pos;
  });
  state.orbitShapes = state.system.bodies.map((b) => {
    const parentMass = b.parent === 'star' ? centreMass(state.system) : bodyRecord(b.parent).massEarth;
    const mu = G * (parentMass + b.massEarth);
    const T = period(b.orbit, mu);
    return { id: b.id, parent: b.parent, pts: around(b.orbit, mu), periodYears: T };
  });
  // Each star of a close pair has its own ellipse about the balance point; a wide one circles the first star.
  const pair = sim.pair;
  if (pair) {
    const mu = G * pair.centre.mass, pts = around(pair.orbit, mu), share = pair.close ? pair.body.mass / pair.centre.mass : 0, periodYears = period(pair.orbit, mu);
    state.orbitShapes.push({ id: 'star2', parent: 'star', pts: pts.map((p) => p.map((v) => v * (1 - share))), periodYears });
    if (pair.close) state.orbitShapes.push({ id: 'star', parent: 'star', pts: pts.map((p) => p.map((v) => -v * share)), periodYears });
  }
  for (const c of state.system.comets ?? []) {
    const mu = G * centreMass(state.system);
    state.orbitShapes.push({ id: c.id, parent: 'star', comet: true, pts: around(c.orbit, mu, 600), periodYears: period(c.orbit, mu) });
  }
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
  add('star', state.system.star.blackHole ? `${state.id} (black hole)` : `${state.id} (${state.system.star.spectralClass} star)`, false);
  if (state.system.companion) add('star2', `${state.id} B (${state.system.companion.spectralClass} star)`, false);
  for (const c of state.system.comets ?? []) add(c.id, c.name, true);
  for (const b of state.system.bodies) add(b.id, b.name.replace(`${state.id} `, ''), b.parent !== 'star');
}

function focusOn(id) {
  if (id === state.focus) return;
  state.from = focusPosition();
  state.blend = 0;
  state.focus = id;
  tell('focus', { id });
  const r = radiusAu(id);
  // Frame the body and its moons.
  const moons = state.system.bodies.filter((b) => b.parent === id);
  const reach = moons.length ? Math.max(...moons.map((m) => m.orbit.a)) * 2.2 : r * 6;
  state.dist = id === 'star' ? state.dist : cometRecord(id) ? framing(id) : Math.max(r * 3, reach);
  showInfo();
}

/** A camera distance that shows a body well: eight radii, or a comet with its tails. */
function framing(id) {
  if (!cometRecord(id)) return radiusAu(id) * 8;
  const p = simBody(id).pos, s = state.sim.bodies[0].pos;
  return Math.max(0.05, Math.min(0.9, 0.55 * Math.hypot(p[0] - s[0], p[1] - s[1], p[2] - s[2])));
}

function focusPosition() {
  const p = (state.focus === 'star' ? state.sim.anchor('star') : simBody(state.focus))?.pos ?? [0, 0, 0];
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
/** Pulls back from close to a world until its moons are in view. */
function flyOut(id) {
  if (state.focus !== id) { focusOn(id); state.blend = 1; }
  const moons = state.system.bodies.filter((b) => b.parent === id), r = radiusAu(id), end = daySide(id);
  state.yaw = end.yaw; state.pitch = end.pitch; state.dist = r * 3.2; state.zoom = null;
  state.flight = { id, start: performance.now(), dist0: r * 3.2, dist1: Math.max(r * 8, moons.length ? Math.max(...moons.map((m) => m.orbit.a)) * 2.2 : 0), yaw0: end.yaw, pitch0: end.pitch, yaw1: end.yaw + 0.5, pitch1: end.pitch, out: true };
}
window.__view = { rest, focus: (id) => focusOn(id), fly: (id) => flyTo(id), out: (id) => flyOut(id) };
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
  const planet = `${state.id}/worlds/${f.id}`;
  const camera = {
    star: String(state.system.star.temperatureK),
    lon: Math.atan2(e1[0], e1[2]).toFixed(4), lat: Math.asin(Math.max(-1, Math.min(1, e1[1]))).toFixed(4), dist: '3.2',
    sun: (Math.atan2(s1[0], s1[2]) * deg).toFixed(1), season: Math.max(-60, Math.min(60, Math.asin(s1[1]) * deg)).toFixed(1),
  };
  if (embedded) { tell('arrive', { planet, camera }); return; }
  const query = new URLSearchParams({ planet, ...camera, fade: '1' });
  $('fade').style.opacity = '1';
  setTimeout(() => { location.href = `index.html?${query}`; }, 350);
}

function row(name, value) { return `<tr><td>${name}</td><td>${value}</td></tr>`; }

function showInfo() {
  const box = $('info');
  const s = state.system;
  if (state.focus === 'star') {
    const st = s.star;
    const small = `${s.belts?.length ? row('Belts', s.belts.map((b) => `${b.name}, ${fmt(b.innerAu)} to ${fmt(b.outerAu)} AU`).join('<br>')) : ''}${s.comets?.length ? row('Comets', s.comets.length) : ''}`;
    if (st.blackHole) {
      const h = st.blackHole;
      box.innerHTML = `<h1>${state.id}</h1><table>${row('Centre', 'Black hole')}${row('Mass', `${st.massSun} Sun`)}${row('Horizon', `${fmt(h.horizonKm)} km radius`)}${row('Shadow', `${fmt(h.shadowKm)} km radius`)}
        ${row('Gas disc', `${fmt(h.discInnerKm)} to ${fmt(h.discOuterKm)} km`)}${row('Hottest gas', `${fmt(h.discPeakK)} K`)}${row('Light', `${fmt(st.luminosity)} Sun, mostly X-rays`)}
        ${row('Habitable zone', `${s.zones.habitableInner} to ${s.zones.habitableOuter} AU, by total light`)}${row('Planets', s.bodies.filter((b) => b.parent === 'star').length)}${small}</table>
        <div class="row"><button id="close">See it close up</button></div>`;
      $('close').addEventListener('click', () => zoomTo((40 * h.horizonKm) / AU_KM));
      return;
    }
    box.innerHTML = `<h1>${state.id}</h1><table>${row('Star', `${st.spectralClass} class, ${st.temperatureK} K`)}${s.companion ? row('Second star', `${s.companion.spectralClass} class, ${s.companion.mode} pair, ${fmt(s.companion.orbit.a)} AU away`) : ''}${row('Mass', `${st.massSun} Sun`)}${row('Brightness', `${fmt(st.luminosity)} Sun`)}
      ${row('Radius', `${fmt(st.radiusKm)} km`)}${row('Habitable zone', `${s.zones.habitableInner} to ${s.zones.habitableOuter} AU`)}${row('Frost line', `${s.zones.frostLine} AU`)}
      ${row('Bodies', `${s.bodies.filter((b) => b.parent === 'star').length} planets, ${s.bodies.filter((b) => b.parent !== 'star').length} moons`)}${small}</table>`;
    return;
  }
  if (state.focus === 'star2') {
    const c = s.companion, days = state.sim.pair ? period(c.orbit, G * state.sim.pair.centre.mass) * DAYS_PER_YEAR : 0;
    box.innerHTML = `<h1>${state.id} B</h1><table>${row('Star', `${c.spectralClass} class, ${c.temperatureK} K`)}${row('Mass', `${c.massSun} Sun`)}${row('Brightness', `${fmt(c.luminosity)} Sun`)}
      ${row('Radius', `${fmt(c.radiusKm)} km`)}${row('Distance', `${fmt(c.orbit.a)} AU, e ${c.orbit.e}`)}${row('Orbit', days > 700 ? `${fmt(days / DAYS_PER_YEAR)} years` : `${fmt(days)} days`)}
      ${row('Planets last', c.mode === 'close' ? `outside ${fmt(c.stableAu)} AU` : `within ${fmt(c.stableAu)} AU`)}</table>`;
    return;
  }
  const comet = cometRecord(state.focus);
  if (comet) {
    const f = cometFacts(comet, s, state.sim);
    box.innerHTML = `<h1>${comet.name}</h1><table>${row('Kind', `${comet.family} comet`)}${row('Distance', `<span id="cometR"></span> AU`)}${row('Speed', `<span id="cometV"></span> km/s`)}${row('Gas', `<span id="cometQ"></span>`)}
      ${row('Closest', `${fmt(comet.perihelionAu, 3)} AU`)}${row('Orbit', `${fmt(comet.orbit.a)} AU, e ${comet.orbit.e}`)}${row('Year', `${fmt(f.periodDays / DAYS_PER_YEAR)} years`)}${row('Nucleus', `${comet.nucleusKm} km radius`)}
      ${comet.crosses ? row('Crosses', `the orbit of ${comet.crosses}, twice`) : ''}</table><div class="row"><button id="nextPass">Go to its closest approach</button></div>`;
    $('nextPass').addEventListener('click', () => {
      const t = state.sim.time, next = perihelia(comet, s, t + 1e-4, t + f.periodDays / DAYS_PER_YEAR + 1e-3)[0];
      if (next !== undefined) { jumpTo(next); state.dist = framing(comet.id); }
    });
    liveInfo();
    return;
  }
  const b = bodyRecord(state.focus);
  if (!b) { box.innerHTML = `<h1>${state.focus}</h1><table>${row('Kind', state.focus.startsWith('hole') ? 'Black hole' : 'Rogue planet')}${row('Mass', state.focus.startsWith('hole') ? `${fmt(simBody(state.focus).mass / SUN_EARTH_MASSES)} Sun` : `${fmt(simBody(state.focus).mass)} Earth`)}</table>`; return; }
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

/** The numbers in the panel that change as time runs. */
function liveInfo() {
  const comet = cometRecord(state.focus);
  if (!comet || !$('cometR')) return;
  const f = cometFacts(comet, state.system, state.sim);
  $('cometR').textContent = fmt(f.r); $('cometV').textContent = fmt(f.speed);
  $('cometQ').textContent = f.activity < 0.002 ? 'frozen, no tail' : `${fmt(f.activity * 100, 1)}% of its rate at 1 AU from the Sun`;
}

/** Moves the clock to a date. Only orbits on rails have a known place at every date. */
function jumpTo(years) {
  const sim = state.sim;
  if (sim.mode === 'gravity' || state.rogues) { $('mode').value = 'rails'; resetSim(); buildLabels(); if (!simBody(state.focus)) { state.focus = 'star'; showInfo(); } }
  state.sim.time = years;
  state.sim.placeOnRails(years);
}

function zoomTo(dist) { state.zoom = { from: state.dist, to: dist, start: performance.now() }; }

// Controls.
const eventCache = new Map();
const timeline = createTimeline($('time'), {
  clock: { time: () => state.sim?.time ?? 0, jump: jumpTo, paused: () => state.paused, setPaused: (v) => { state.paused = v; } },
  events: (from, to) => {
    if (!state.system) return [];
    const key = `${state.id}/${from.toFixed(6)}/${to.toFixed(6)}`;
    if (!eventCache.has(key)) eventCache.set(key, systemEvents(state.system, from, to));
    return eventCache.get(key);
  },
  onEvent: (e) => { if (state.focus === e.body) { state.dist = e.kind === 'comet' ? framing(e.body) : state.dist; showInfo(); } else focusOn(e.body); },
  speed: num('speed', 3),
});
const list = await fetch('api/systems').then((r) => r.json());
if (!list.length) fail('No baked star systems found. Run: space-sandbox bake sunlike');
for (const id of list) $('system').add(new Option(id, id));
const first = params.get('system') && list.includes(params.get('system')) ? params.get('system') : list[0];
$('system').value = first;
$('system').addEventListener('change', () => { state.dist = 0; chooseSystem($('system').value); });
if (params.has('mode')) $('mode').value = params.get('mode');
for (const id of ['boost', 'exposure']) if (params.has(id)) $(id).value = params.get(id);
for (const id of ['orbits', 'names', 'comets', 'belts']) if (params.get(id) === '0') $(id).checked = false;
$('mode').addEventListener('change', () => state.sim.setMode($('mode').value));
$('reset').addEventListener('click', () => { $('mode').value = 'rails'; resetSim(); buildLabels(); state.focus = 'star'; state.blend = 1; showInfo(); });
$('throw').addEventListener('click', throwPlanet);
$('throwHole').addEventListener('click', throwHole);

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
  addRogue(30, 25000, pos, vel);
}

/** A black hole of ten Suns coming in from beyond the last planet, slower than it would need to escape. */
function throwHole() {
  const star = state.sim.bodies[0], massSun = 10;
  const reach = Math.max(...state.system.bodies.filter((b) => b.parent === 'star').map((b) => b.orbit.a)) * 2;
  const speed = Math.sqrt((2 * G * (star.mass + massSun * SUN_EARTH_MASSES)) / reach);
  const pos = [star.pos[0] + reach, star.pos[1] + reach * 0.08, star.pos[2]];
  const vel = [star.vel[0] - speed * 0.85, star.vel[1], star.vel[2] + speed * 0.4];
  addRogue(massSun * SUN_EARTH_MASSES, 2.95325 * massSun, pos, vel, 'hole');
}

function addRogue(mass, radiusKm, pos, vel, kind = 'rogue') {
  const sim = state.sim;
  state.rogues++;
  const id = `${kind}-${state.rogues}`;
  sim.addBody(id, mass, radiusKm, pos, vel);
  state.trails.push({ points: [], next: 0 });
  $('mode').value = 'gravity';
  sim.setMode('gravity');
  const el = document.createElement('div');
  el.className = 'label';
  el.textContent = kind === 'hole' ? 'black hole' : id;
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
  const min = radiusAu(state.focus) * (isHole(state.focus) ? 4 : 1.2);
  state.zoom = null;
  state.dist = Math.max(min, Math.min(400, state.dist * Math.exp(e.deltaY * 0.0015)));
}, { passive: false });
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
  if (e.code === 'Space' && e.target.tagName !== 'BUTTON') { e.preventDefault(); state.paused = !state.paused; }
  if (e.code === 'Escape') focusOn('star');
  if (e.code === 'Enter') flyTo(state.focus);
  const n = Number(e.key);
  if (n >= 1 && n <= 9) { const planets = state.system.bodies.filter((b) => b.parent === 'star'); if (planets[n - 1]) focusOn(planets[n - 1].id); }
});

const isHole = (id) => id.startsWith('hole') || (id === 'star' && Boolean(state.system.star.blackHole));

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
    const parent = b.parent ? sim.anchor(b.parent) : null;
    const rel = parent ? b.pos.map((v, k) => v - parent.pos[k]) : [...b.pos];
    if (t.points.length < TRAIL_POINTS) t.points.push(rel); else t.points[t.next] = rel;
    t.next = (t.next + 1) % TRAIL_POINTS;
  });
}

let last = performance.now(), trailClock = 0;
function frame(now) {
  nextFrame(frame);
  if (!state.sim) return;
  const realDt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const sim = state.sim;
  if (!state.paused && !params.has('t')) {
    let dtYears = (timeline.daysPerSecond() * realDt) / DAYS_PER_YEAR;
    // Keep gravity mode responsive: at most 3000 sub-steps a frame.
    if (sim.mode === 'gravity') dtYears = Math.min(dtYears, sim.maxStep * 3000);
    sim.advance(dtYears);
    trailClock += realDt;
    if (sim.mode === 'gravity' && trailClock > 0.03) { trailClock = 0; recordTrails(); }
  }
  state.blend = Math.min(1, state.blend + realDt * 1.5);
  if (state.flight) flyStep(now);
  if (state.zoom) {
    const p = Math.min(1, (now - state.zoom.start) / 3500), e = p * p * (3 - 2 * p);
    state.dist = Math.exp(Math.log(state.zoom.from) * (1 - e) + Math.log(state.zoom.to) * e);
    if (p >= 1) state.zoom = null;
  }
  timeline.draw();
  if (now - state.infoAt > 250) { state.infoAt = now; liveInfo(); }

  const dpr = Math.min(2, window.devicePixelRatio || 1) * renderScale();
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
  const second = sim.pair?.body ?? null;
  const exposure = Number($('exposure').value) / 100;
  cameraData.set([...right, 0, ...up, 0, ...fwd, 0, tanHalf, aspect, now / 1000, exposure, ...starRel, state.system.star.radiusKm / AU_KM, ...state.colour, 1,
    ...rel(sim.anchor('star').pos), 0, ...(second ? rel(second.pos) : [0, 0, 1]), second ? second.radiusKm / AU_KM : 0, ...state.colour2, second ? Math.sqrt(state.system.companion.luminosity / state.system.star.luminosity) : 0]);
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

  // The black hole drawn, if one is wide enough on screen to show its shape: the centre, or one thrown in.
  let hole = null, holeId = null;
  for (const b of sim.bodies) {
    if (!isHole(b.id)) continue;
    const away = Math.hypot(...rel(b.pos)), at = b.radiusKm / AU_KM;
    if ((at * 14) / away < pixelAngle * 1.5 || (hole && hole.away < away)) continue;
    const facts = b.id === 'star' ? state.system.star.blackHole : null;
    const tilt = ((facts?.discTiltDeg ?? 0) * Math.PI) / 180;
    // The disc's real light is X-rays. It is shown as if it peaked at this temperature, so its colours can be seen.
    hole = { pos: b.pos, horizonKm: b.radiusKm, away, peakK: num('discK', 6000), disc: facts ? { axis: [Math.sin(tilt), Math.cos(tilt), 0], outer: facts.discOuterKm / facts.horizonKm } : null };
    holeId = b.id;
  }
  deep.update({ sim, rel, pixelAngle, time: now / 1000, hole });

  // Bodies: star first, then the rest, each with a display radius.
  const draws = [];
  screen = [];
  const lumStrength = Math.sqrt(state.system.star.luminosity);
  sim.bodies.forEach((sb, i) => {
    const record = i === 0 ? null : bodyRecord(sb.id);
    const comet = record || i === 0 ? null : cometRecord(sb.id);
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
    if (sb === second) r = Math.max(trueR, Math.max(1.6, 3 * Math.min(1, second.radiusKm / state.system.star.radiusKm)) * pixelAngle * dist);
    if (i === 0) r = Math.max(trueR, 3 * pixelAngle * dist);
    // What lies behind a black hole's disc or shadow is not seen in its true place, so it is left out.
    if (hole && sb.id !== holeId && dist > hole.away) {
      const to = rel(hole.pos), cosine = (p[0] * to[0] + p[1] * to[1] + p[2] * to[2]) / (dist * hole.away);
      if (Math.acos(Math.min(1, cosine)) < ((hole.disc?.outer ?? 5) * hole.horizonKm) / AU_KM / hole.away) hidden = true;
    }
    const s = toScreen(p);
    const label = state.labels.get(sb.id);
    if (label) {
      const show = s && !hidden && $('names').checked && (!comet || $('comets').checked);
      label.style.display = show ? '' : 'none';
      if (show) { label.style.left = `${s.x}px`; label.style.top = `${s.y}px`; }
      label.classList.toggle('selected', sb.id === state.focus);
    }
    if (s && !hidden) screen.push({ id: sb.id, x: s.x, y: s.y, r: r / (s.z * pixelAngle) });
    // Comets and black holes have their own passes.
    if (hidden || comet || sb.id === holeId) return;
    draws.push({ sb, record, p, dist, r, i });
  });
  draws.sort((a, b) => b.dist - a.dist);
  if (draws.length > MAX_BODIES) draws.length = MAX_BODIES;

  draws.forEach((d, slot) => {
    const o = (slot * STRIDE) / 4;
    const { sb, record, p, r } = d;
    const star = d.i === 0 || sb === second;
    const kind = star ? 2 : record && record.kind !== 'rocky' ? 1 : 0;
    const rings = record?.rings ?? null;
    const half = star ? r * 1.02 : r * (rings ? rings[1] * 1.02 : 1.06);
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
      ...(star ? (d.i === 0 ? state.colour : state.colour2) : [0.45, 0.42, 0.4]), spin,
      ...axis, (sb.id.charCodeAt(0) % 17) + 0.37,
    ], o);
    // Shadow casters: a moon's planet and sister moons, or a planet's own moons.
    const parentId = record?.parent;
    const casters = star ? [] : draws.filter((e) => e !== d && e.i !== 0 && (e.record?.parent === sb.id || e.sb.id === parentId || (parentId && parentId !== 'star' && e.record?.parent === parentId)))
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
    // The second star's light, set against the first by how much of each arrives.
    if (second && !star) {
      const to = second.pos.map((v, k) => v - sb.pos[k]), away = Math.hypot(...to) || 1;
      const share = (state.system.companion.luminosity * ds * ds) / (state.system.star.luminosity * away * away);
      bodyData.set([...to.map((v) => v / away), strength * Math.min(1.5, Math.sqrt(share))], o + 60);
    } else bodyData.set([0, 0, 0, 0], o + 60);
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
        const base = rel(sim.anchor(shape.parent).pos);
        const moon = shape.parent !== 'star';
        const size = Math.hypot(...shape.pts[0]);
        // Moon orbits fade in as the camera comes close to their planet.
        const near = Math.hypot(...base);
        const alpha = (shape.comet ? 0.45 * $('comets').checked : 1) * (moon ? Math.min(1, Math.max(0, (size / (near * pixelAngle) - 8) / 40)) : 1) * (shape.id === state.focus ? 0.9 : 0.35);
        if (alpha <= 0.01) continue;
        for (let k = 0; k < shape.pts.length; k++) {
          const a = shape.pts[k], b = shape.pts[(k + 1) % shape.pts.length];
          push([base[0] + a[0], base[1] + a[1], base[2] + a[2]], [base[0] + b[0], base[1] + b[1], base[2] + b[2]], alpha, shape.id === state.focus ? 1 : 0);
        }
      }
    } else {
      sim.bodies.forEach((b, i) => {
        const t = state.trails[i];
        if (t.points.length < 2) return;
        const parent = b.parent ? sim.anchor(b.parent) : null;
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
  // Close to a black hole the orbits are straight lines across the picture.
  if (hole && (hole.horizonKm * 14) / AU_KM / hole.away > 0.02) lines = 0;
  if (lines) device.queue.writeBuffer(lineBuffer, 0, lineData, 0, lines * 5);

  perf.tick(now, { w, h, scale: renderScale(), detail: detailName(), lod: 1 });
  window.__frames = (window.__frames || 0) + 1;
  state.pending = { draws, lines };
  if (!context) return;
  render(context.getCurrentTexture().createView(), tonePipeline, toneBind, draws, lines);
}

function render(targetView, tone, toneGroup, draws, lines) {
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({ colorAttachments: [{ view: hdrView, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
  if (deep.hole) deep.drawHole(pass);
  else { pass.setPipeline(skyPipeline); pass.setBindGroup(0, cameraBind); pass.draw(3); }
  if (lines) { pass.setPipeline(linePipeline); pass.setBindGroup(0, cameraBind); pass.setVertexBuffer(0, lineBuffer); pass.draw(lines); }
  deep.draw(pass, { belts: $('belts').checked, comets: $('comets').checked });
  pass.setPipeline(bodyPipeline); pass.setBindGroup(0, cameraBind);
  draws.forEach((d, slot) => { pass.setBindGroup(1, d.bind, [slot * STRIDE]); pass.draw(6); });
  pass.end();
  const post = encoder.beginRenderPass({ colorAttachments: [{ view: targetView, loadOp: 'clear', storeOp: 'store' }] });
  post.setPipeline(tone); post.setBindGroup(0, toneGroup); post.draw(3); post.end();
  device.queue.submit([encoder.finish()]);
}

// Sets the date in days, for recording a clip frame by frame. Returns the count of frames drawn so far.
window.__seek = (days) => { jumpTo(days / DAYS_PER_YEAR); return window.__frames; };
// Declarative Director hook for smooth automated camera and simulation choreography.
window.__direct = (d = {}) => {
  if (d.yaw !== undefined) state.yaw = d.yaw;
  if (d.pitch !== undefined) state.pitch = d.pitch;
  if (d.dist !== undefined) state.dist = d.dist;
  if (d.focus !== undefined && d.focus !== state.focus) { state.focus = d.focus; state.blend = 1; }
  if (d.exposure !== undefined) $('exposure').value = String(d.exposure);
  if (d.boost !== undefined) $('boost').value = String(d.boost);
  if (d.t !== undefined) jumpTo(d.t / DAYS_PER_YEAR);
  return window.__frames || 0;
};

let capTarget = null, capTone = null;
function captureIntoTarget() {
  if (!capTone) capTone = tonePipelineFor('rgba8unorm');
  if (!capTarget || capTarget.width !== canvas.width || capTarget.height !== canvas.height) {
    capTarget?.destroy();
    capTarget = device.createTexture({ size: [canvas.width, canvas.height], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  }
  const group = device.createBindGroup({ layout: capTone.getBindGroupLayout(0), entries: [{ binding: 0, resource: hdrView }, { binding: 1, resource: { buffer: toneBuffer } }] });
  render(capTarget.createView(), capTone, group, state.pending.draws, state.pending.lines);
  return capTarget;
}
// Draws the current view into a texture of its own, for pictures and direct RGBA streaming.
window.__view.picture = offerPictures(async () => textureToCanvas(device, captureIntoTarget()));
offerStream(async () => textureToRgba(device, captureIntoTarget()));

await chooseSystem(first);
requestAnimationFrame(frame);
