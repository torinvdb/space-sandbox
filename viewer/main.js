import { detailName, embedded, hidePanels, keepDetail, nextFrame, offerPictures, offerStream, renderScale, rest, tell, textureToCanvas, textureToRgba } from './embed.js';
import { createPerfHud } from './perf.js';
import { cellOfDirection } from './cubesphere.js';
import { direction, ease, landingHour, localHour, planetPath, sunLonFor, wrap } from './sim/flight.js';
import { surfaceInfo } from './materials.js';
// The interactive viewer. Plain WebGPU, no libraries.
import { loadPlanet } from './data.js';
import { createAirTables } from './air-gpu.js';
import { buildCloudNoise } from './cloud-noise.js';
import { starColour } from './sim/starlight.js';
import { MAX_MOONS, MAX_STORMS, SHADER, UNIFORM_FLOATS } from './shader.js';
import { createSmoothClock } from './sim/smoothclock.js';
import { createGlobalWeather } from './sim/globalweather.js';
import { createWeatherTextures } from './weather-gpu.js';
import { createEra } from './era.js';
import { auroraColours, worldFacts } from './worldair.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const deg = Math.PI / 180, TAN_HALF = Math.tan(19 * deg);
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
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
const tiling = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat' });
const noise = buildCloudNoise(device);
const airTables = createAirTables(device);
const era = createEra(device);
const uniforms = new Float32Array(UNIFORM_FLOATS);
const uniformBuffer = device.createBuffer({ size: uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

const state = { moons: [],
  lon: num('lon', 0.4), lat: num('lat', 0.35), dist: num('dist', 3.2),
  turning: params.get('turn') === '1', flight: null, view: null,
  planet: null, bind: null, facts: null, weather: null, clouds: null, time: num('t', 0),
  // Hours of weather since the start, and the hour to begin at.
  hour: num('hours', 0),
};

function bindFor(target) {
  const cube = (t) => t.createView({ dimension: 'cube' });
  return device.createBindGroup({
    layout: target.getBindGroupLayout(0),
    entries: [
      { buffer: uniformBuffer }, sampler, cube(state.planet.colour), cube(state.planet.shape), cube(state.planet.climate),
      state.clouds.texture.createView({ dimension: '2d-array' }), noise.shape.createView(), tiling,
      { buffer: airTables.buffer }, airTables.transmit.createView(), airTables.multi.createView(), airTables.sky.createView(),
      cube(era.colour), cube(era.ice),
    ].map((resource, binding) => ({ binding, resource })),
  });
}

/** 1 at northern midsummer, -1 at midwinter, from how high the sun stands. */
function seasonNow() {
  const tilt = Math.max(state.planet.recipe.axialTiltDeg, 1);
  return Math.max(-1, Math.min(1, Number($('season').value) / tilt));
}

function setAir() {
  if (state.facts.air) airTables.set(state.facts.air, Math.max(1, Number($('airHeight').value) / 10), Math.max(0.01, Number($('air').value) / 100));
}
let airTimer = 0;
for (const id of ['air', 'airHeight']) $(id).addEventListener('input', () => { clearTimeout(airTimer); airTimer = setTimeout(setAir, 60); });

/** Shows the age the slider stands at, working the past out on first use. */
function showPast() {
  const ago = Number($('ago').value) * 1000;
  if (ago > 0 && !era.history) { era.load(state.planet.maps, state.planet.n, state.planet.recipe, 400000); state.bind = bindFor(pipeline); }
  era.show(ago);
  const now = era.now;
  $('agoText').textContent = !ago ? 'today' : `${ago.toLocaleString('en')} years ago`;
  $('pastFacts').textContent = !now || !ago ? '' : `${now.cooling > 0.05 ? `${now.cooling.toFixed(1)} C colder` : now.cooling < -0.05 ? `${(-now.cooling).toFixed(1)} C warmer` : 'As warm as today'}, sea ${Math.abs(now.seaDrop) < 1 ? 'at today\'s level' : `${Math.abs(now.seaDrop).toFixed(0)} m ${now.seaDrop > 0 ? 'lower' : 'higher'}`}\nIce on ${(now.iceShare * 100).toFixed(0)}% of the land`;
}
$('ago').addEventListener('input', () => { state.playing = false; $('playPast').textContent = 'Play the last 400,000 years'; showPast(); });
$('playPast').addEventListener('click', () => {
  state.playing = !state.playing;
  if (state.playing && Number($('ago').value) <= 0) $('ago').value = $('ago').max;
  $('playPast').textContent = state.playing ? 'Stop' : 'Play the last 400,000 years';
});

const compass = (angle, pos, neg) => `${Math.abs(angle).toFixed(0)}\u00b0${angle >= 0 ? pos : neg}`;
/** The weather readout: the hour, wind belts, gases and named storms. */
function report() {
  const { facts, weather } = state, box = $('facts');
  if (!facts.air) { box.textContent = 'No air: no weather, no sky colour.'; return; }
  const gases = (facts.gases ?? [['N2', 0.78], ['O2', 0.21], ['Ar', 0.01]]).slice(0, 3).map(([f, x]) => `${f} ${Math.round(x * 100)}%`).join(', ');
  const lines = [
    `Day ${Math.floor(state.hour / 24) + 1}, ${String(Math.floor(state.hour % 24)).padStart(2, '0')}:00`,
    `Air ${facts.air.bar.toPrecision(2)} bar, ${facts.gases || state.planet.recipe.atmosphere === 'standard' ? gases : 'CO2'}`,
    `${weather.belts.cells} wind belt${weather.belts.cells > 1 ? 's' : ''} to each hemisphere, ${facts.dayHours.toFixed(0)} h day`,
    ...weather.cyclones.map((s) => `Cyclone ${compass((s.lat * 180) / Math.PI, 'N', 'S')} ${compass(((s.lon * 180) / Math.PI + 540) % 360 - 180, 'E', 'W')}, ${Math.round(s.wind * 3.6)} km/h`),
  ];
  box.textContent = lines.join('\n');
}

async function choose(id) {
  // Four colour texels to a baked cell: smooth coasts and drawn rivers.
  const surface = await surfaceInfo(id);
  const planet = await loadPlanet(device, id, num('texels', 4), surface.elements);
  state.planet = planet;
  era.clear();
  const r = planet.recipe;
  // A world in a star system is lit by its own star.
  const system = id.includes('/worlds/') ? id.split('/worlds/')[0] : null;
  const kelvin = num('star', surface.kelvin ?? 5772);
  state.sunColour = starColour(kelvin);
  // Our eyes adapt to the star's colour: keep the brightest channel and soften the tint.
  state.sunColour = state.sunColour.map((v) => 0.2 + 0.8 * v);
  state.moons = [];
  if (system) fetch(`data/${system}/system.json`).then((x) => (x.ok ? x.json() : null)).then((s) => {
    if (!s || state.planet !== planet) return;
    const own = id.split('/').pop(), earths = s.bodies.find((b) => b.id === own)?.massEarth ?? 1;
    // Kepler's third law: how many hours each moon takes to go round.
    state.moons = s.bodies.filter((b) => b.parent === own).slice(0, MAX_MOONS).map((b) => ({ r: b.radiusKm / r.radiusKm, a: (b.orbit.a * 149597870.7) / r.radiusKm, tilt: (b.orbit.inclinationDeg + r.axialTiltDeg * 0.25) * deg, at: b.orbit.meanAnomalyDeg * deg, hours: (2 * Math.PI * Math.sqrt((b.orbit.a * 149597870700) ** 3 / (3.986e14 * earths))) / 3600 }));
  }).catch(() => {});
  $('back').style.display = system ? '' : 'none';
  $('back').href = `system.html?system=${encodeURIComponent(system ?? '')}&focus=${encodeURIComponent(id.split('/').pop())}&fly=out`;
  const facts = state.facts = worldFacts(planet.recipe, surface.world, surface.info);
  // A placeholder keeps the tables valid on a world with no air, where the shader never reads them.
  if (facts.air) setAir(); else airTables.set(worldFacts({ atmosphere: 'standard', radiusKm: 6371, equatorTempC: 28, poleTempC: -30, oceanFraction: 0 }).air);
  state.weather = createGlobalWeather({ radiusKm: r.radiusKm, dayHours: facts.dayHours, seed: r.seed, hasSea: r.oceanFraction > 0, wetness: facts.air ? r.wetness : 0, maps: planet.weather });
  state.weather.reset(seasonNow(), facts.air && r.wetness > 0 ? 6 : 0);
  state.clouds = createWeatherTextures(device, state.weather);
  // Water clouds need water: worlds too hot or too dry for it get only a thin haze of them.
  if (!params.has('clouds')) $('clouds').value = r.equatorTempC >= 300 ? '0' : r.equatorTempC >= 100 || r.wetness === 0 ? '6' : '45';
  // Only a world with water and air has ice ages.
  state.hasPast = facts.air && r.wetness > 0 && r.poleTempC < 40 && r.equatorTempC > -20;
  $('past').hidden = !state.hasPast;
  state.bind = bindFor(pipeline);
  if (state.hasPast && num('ago', 0) > 0) { $('ago').value = String(num('ago') / 1000); showPast(); }
  report();
  document.title = `${planet.recipe.id} | space-sandbox`;
}

const list = await fetch('api/planets').then((r) => r.json());
// The studio shows quick previews that are not in the library.
if (params.get('planet') && !list.includes(params.get('planet'))) list.push(params.get('planet'));
if (!list.length) fail('No baked planets found. Run: space-sandbox bake temperate');
for (const id of list) $('planet').add(new Option(id.replace('/worlds/', ' / '), id));
const first = params.get('planet') && list.includes(params.get('planet')) ? params.get('planet') : list[0];
$('planet').value = first;
$('planet').addEventListener('change', () => { choose($('planet').value); loadPlaces($('planet').value); });
for (const id of ['sun', 'season', 'air', 'airHeight', 'clouds', 'relief', 'exposure', 'pace', 'aurora']) if (params.has(id)) $(id).value = params.get(id);
keepDetail('planet');
const perf = createPerfHud({ kind: 'planet', adapter });
if (params.get('ui') === '0') for (const id of ['panel', 'note', 'labels']) $(id).style.display = 'none';
hidePanels(['panel', 'note']);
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
canvas.addEventListener('pointerdown', (e) => { stopFlight(); state.turning = false; drag = { x: e.clientX, y: e.clientY, sun: e.button === 2 || e.shiftKey }; canvas.setPointerCapture(e.pointerId); });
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
  stopFlight();
  const height = (state.dist - 1) * Math.exp(e.deltaY * 0.0015);
  state.dist = 1 + Math.max(0.004, Math.min(9, height));
}, { passive: false });

// ---- Flights, places and spots ---------------------------------------------------------

/** Turns the camera to a spot and moves in or out. Resolves when it arrives, or when a drag takes over. */
function fly({ lonDeg, latDeg, dist, seconds = 4, land = false }) {
  stopFlight();
  state.turning = false;
  const to = { lon: lonDeg === undefined ? state.lon : lonDeg * deg, lat: latDeg === undefined ? state.lat : latDeg * deg, dist: dist ?? state.dist };
  const sun0 = Number($('sun').value) * deg;
  // A landing waits for daylight: the sun moves on while the camera comes down.
  const sun1 = land ? sunLonFor(to.lon, landingHour(localHour(to.lon, sun0))) : sun0;
  return new Promise((done) => {
    state.flight = { path: planetPath(state, to), start: performance.now(), seconds, sun0, turn: wrap(sun1 - sun0), land, done };
  });
}
function flightStep(now) {
  const f = state.flight, p = Math.min(1, Math.max(0, (now - f.start) / (f.seconds * 1000)));
  Object.assign(state, f.path(p));
  state.lat = Math.max(-1.5, Math.min(1.5, state.lat));
  if (f.turn) $('sun').value = String(wrap(f.sun0 + f.turn * ease(p)) / deg);
  if (p >= 1) stopFlight();
}
function stopFlight() {
  const f = state.flight;
  state.flight = null;
  f?.done(landingState());
}
/** What the ground view needs to take over: the hour of the day and the month under the camera. */
function landingState() {
  const s = seasonNow();
  return { hour: localHour(state.lon, Number($('sun').value) * deg), month: 0.5 + 12 * (((0.54 - Math.acos(s) / (2 * Math.PI)) + 1) % 1) };
}

/** The spot under a point of the screen, or null over space. */
function spotAt(clientX, clientY) {
  const box = canvas.getBoundingClientRect(), { eye, fwd, right, up, aspect } = state.view;
  const x = (((clientX - box.left) / box.width) * 2 - 1) * TAN_HALF * aspect, y = (1 - ((clientY - box.top) / box.height) * 2) * TAN_HALF;
  const ray = fwd.map((v, k) => v + right[k] * x + up[k] * y), len = Math.hypot(...ray), d = ray.map((v) => v / len);
  const b = d[0] * eye[0] + d[1] * eye[1] + d[2] * eye[2], c = eye[0] ** 2 + eye[1] ** 2 + eye[2] ** 2 - 1, disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc), hit = eye.map((v, k) => v + d[k] * t);
  const { maps, n } = state.planet, cell = cellOfDirection(n, ...hit);
  return {
    lonDeg: Math.atan2(hit[0], hit[2]) / deg, latDeg: Math.asin(Math.max(-1, Math.min(1, hit[1]))) / deg,
    heightM: maps.height[cell], tempC: maps.temp[cell] / 100, rainMm: maps.rain[cell], biome: maps.biome[cell], seabed: maps.seabed?.[cell] ?? 0,
  };
}
canvas.addEventListener('dblclick', (e) => {
  const spot = spotAt(e.clientX, e.clientY);
  if (!spot) return;
  mark(spot);
  tell('spot', { spot });
  if (!embedded) $('note').textContent = `${compass(spot.latDeg, 'N', 'S')} ${compass(spot.lonDeg, 'E', 'W')}, ${Math.round(spot.heightM)} m, ${spot.tempC.toFixed(0)} C, ${spot.rainMm} mm of rain a year`;
});

/** Names of the baked places, pinned to the globe. */
const labels = [];
function addLabel(text, className, lonDeg, latDeg, onPick) {
  const el = document.createElement(onPick ? 'button' : 'span');
  el.className = `label ${className}`;
  el.textContent = text;
  if (onPick) { el.type = 'button'; el.addEventListener('click', onPick); }
  $('labels').append(el);
  labels.push({ el, at: direction(lonDeg * deg, latDeg * deg), className });
}
function mark(spot) {
  for (const l of labels.filter((x) => x.className === 'spot')) { l.el.remove(); labels.splice(labels.indexOf(l), 1); }
  if (spot) addLabel('', 'spot', spot.lonDeg, spot.latDeg, null);
}
async function loadPlaces(id) {
  for (const l of labels.splice(0)) l.el.remove();
  if ($('labels').style.display === 'none') return;
  const names = await fetch(`api/regions?planet=${encodeURIComponent(id)}`).then((r) => (r.ok ? r.json() : []));
  const places = await Promise.all(names.map((name) => fetch(`data/${id}/regions/${name}/region.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
  for (const place of places) {
    if (!place?.centre) continue;
    addLabel(place.name.replace(/-/g, ' '), 'place', place.centre.lonDeg, place.centre.latDeg, () => {
      if (embedded) tell('place', { name: place.name });
      else location.href = `ground.html?planet=${encodeURIComponent(id)}&region=${encodeURIComponent(place.name)}`;
    });
  }
}
function placeLabels(eye, fwd, right, up, aspect) {
  state.view = { eye, fwd, right, up, aspect };
  for (const { el, at } of labels) {
    const rel = at.map((v, k) => v - eye[k]), depth = dot3(rel, fwd);
    const x = dot3(rel, right) / (depth * TAN_HALF * aspect), y = dot3(rel, up) / (depth * TAN_HALF);
    // Hidden behind the edge of the globe, or outside the picture.
    const seen = dot3(at, eye) > 1.0 && Math.abs(x) < 0.98 && Math.abs(y) < 0.98;
    el.hidden = !seen;
    if (seen) { el.style.left = `${(x + 1) * 50}%`; el.style.top = `${(1 - y) * 50}%`; }
  }
}
loadPlaces(first);

window.__view = {
  fly, mark, landingState, rest,
  places: () => loadPlaces($('planet').value),
  setTurning: (on) => { state.turning = on; },
};

/** Runs the weather up to the current hour, at most so many steps at once. */
function advanceWeather(most) {
  state.weather.setSeason(seasonNow());
  const day = Math.floor(state.hour);
  state.between = state.clouds.advance(state.hour, most);
  // The machine cannot keep up: hold the clock at what has been worked out.
  state.hour = Math.min(state.hour, state.weather.state.hour);
  if (day !== state.reported) { state.reported = day; report(); }
}

/** Where the moons stand, in planet radii. The view turns with the ground, so their angle is counted from the sun's. */
function moonsNow(sunAngle) {
  const out = new Float32Array(MAX_MOONS * 4);
  state.moons.forEach((m, i) => {
    const turn = sunAngle + (state.moonTurn ?? m.at + (2 * Math.PI * state.moonClock.hour) / m.hours), x = Math.sin(turn), z = Math.cos(turn);
    out.set([m.a * x * Math.cos(m.tilt), m.a * x * Math.sin(m.tilt), m.a * z, m.r], i * 4);
  });
  return out;
}

function frame(now) {
  const dpr = Math.min(2, window.devicePixelRatio || 1) * renderScale();
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const passed = Math.min(0.1, (now - (state.last ?? now)) / 1000);
  state.last = now;
  if ($('spin').checked && !params.has('t')) {
    state.time = now / 1000;
    if (state.facts.air) state.hour += passed * Number($('pace').value);
    // Without air there is no weather to wait for, but the moons still go round.
    else state.moonHour = (state.moonHour ?? state.hour) + passed * Number($('pace').value);
  }
  if (state.playing) {
    const left = Number($('ago').value) - passed * 8;
    $('ago').value = String(Math.max(0, left)); showPast();
    if (left <= 0) { state.playing = false; $('playPast').textContent = 'Play the last 400,000 years'; }
  }
  advanceWeather(params.has('t') ? Infinity : 3);
  // The weather clock moves in fits and starts on a busy machine. The moons follow it smoothly.
  const moonHour = state.facts.air ? state.hour : state.moonHour ?? state.hour;
  state.moonClock ??= createSmoothClock(moonHour);
  state.moonClock.follow(moonHour, passed, params.has('t') ? 0 : 12);
  // The studio's embedded globe turns slowly on its own until it is dragged.
  if (state.turning && !drag && !state.flight) state.lon += passed * 0.07;
  if (state.flight) flightStep(now);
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
  placeLabels(eye, fwd, right, up, w / h);
  const az = (Number($('sun').value) * Math.PI) / 180, el = (Number($('season').value) * Math.PI) / 180;
  const sun = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
  const { facts, clouds } = state, hasAir = facts.air ? 1 : 0;
  const tanHalf = TAN_HALF, stretch = Math.max(1, Number($('airHeight').value) / 10);
  // Tall clouds reach about 15 km on Earth, less under stronger gravity and on bigger worlds.
  const cloudScale = (6371 / state.planet.recipe.radiusKm) * Math.min(3, Math.max(0.4, 9.81 / facts.gravity)) * (1 + (stretch - 1) * 0.2);
  const [glow, glowHigh] = auroraColours(facts);
  const auroraPower = hasAir * (Number($('aurora').value) / 50) * Math.min(1.5, Math.sqrt(facts.magnetic.equatorMicrotesla / 31));
  // Magnetic poles stand about ten degrees off the spin axis, as on Earth.
  const lean = 0.17, poleLon = (state.planet.recipe.seed.length * 1.7) % 6.28;
  uniforms.set([...eye, state.planet.n, ...right, seasonNow(), ...up, state.between, ...fwd, state.weather.blend(state.hour), ...sun, cloudScale,
    tanHalf, w / h, state.time, Number($('exposure').value) / 100,
    hasAir, hasAir * Number($('clouds').value) / 100, Number($('relief').value), (2 * tanHalf) / h,
    clouds.newest, state.planet.recipe.oceanFraction > 0 ? 1 : 0, Math.min(MAX_STORMS, state.weather.cyclones.length), hasAir && state.planet.recipe.wetness > 0 ? 1 : 0,
    ...state.sunColour, auroraPower,
    Math.sin(lean) * Math.sin(poleLon), Math.cos(lean), Math.sin(lean) * Math.cos(poleLon), facts.magnetic.ovalLat,
    ...glow, era.seaDrop, ...glowHigh, era.cooling]);
  uniforms.set(clouds.storms(state.between), 48);
  uniforms.set(moonsNow(az), 96);
  device.queue.writeBuffer(uniformBuffer, 0, uniforms);

  window.__frames = (window.__frames || 0) + 1;
  nextFrame(frame);
  if (!context) return;
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({ colorAttachments: [{ view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, state.bind);
  pass.draw(3);
  pass.end();
  device.queue.submit([encoder.finish()]);
  perf.tick(now, { w, h, scale: renderScale(), detail: detailName(), lod: 1 });
  window.__frames = (window.__frames || 0) + 1;
}

// Declarative Director hook for smooth orbital camera, sun angle, and cloud choreography.
window.__direct = (d = {}) => {
  if (d.lon !== undefined) state.lon = d.lon;
  if (d.lat !== undefined) state.lat = d.lat;
  if (d.dist !== undefined) state.dist = d.dist;
  if (d.t !== undefined) state.time = d.t;
  if (d.sun !== undefined) $('sun').value = String(d.sun);
  if (d.season !== undefined) $('season').value = String(d.season);
  if (d.clouds !== undefined) $('clouds').value = String(d.clouds);
  if (d.aurora !== undefined) $('aurora').value = String(d.aurora);
  if (d.exposure !== undefined) $('exposure').value = String(d.exposure);
  return window.__frames || 0;
};
window.__seek = (t) => { state.time = t; return window.__frames || 0; };

let shotTex = null, shotPipe = null;
function renderToShotTex() {
  if (!shotPipe) shotPipe = device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] } });
  if (!shotTex || shotTex.width !== canvas.width || shotTex.height !== canvas.height) {
    shotTex?.destroy();
    shotTex = device.createTexture({ size: [canvas.width, canvas.height], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  }
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginRenderPass({ colorAttachments: [{ view: shotTex.createView(), loadOp: 'clear', storeOp: 'store' }] });
  pass.setPipeline(shotPipe); pass.setBindGroup(0, bindFor(shotPipe)); pass.draw(3); pass.end();
  device.queue.submit([encoder.finish()]);
  return shotTex;
}
// Draws the current view into a texture of its own, for pictures and direct RGBA streaming.
window.__view.picture = offerPictures(async () => textureToCanvas(device, renderToShotTex()));
offerStream(async () => textureToRgba(device, renderToShotTex()));
requestAnimationFrame(frame);
