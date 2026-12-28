import { icon, terrainIcon } from './icons.js';
import { setupFiles } from './files.js';
import { createScenes } from './scenes.js';
import { mirror, mirrorControls } from './inspector.js';
import { createPalette } from './palette.js';
import { createCamera } from './camera.js';
// The studio: a library of everything baked, editors for star systems and
// planets with live previews on the holo table, and the physics of every world.
// Plain JavaScript, no libraries. Talks to the local server under /api/studio.

import { SUN_EARTH_MASSES, centreMass } from './sim/orbit.js';
import { createHolo, loadHoloMap } from './holo.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const view = $('#view');

// Use the existing text for the accessible name. No icon participates in focus.
for (const control of $$('[data-glyph]')) {
  control.insertAdjacentHTML('afterbegin', icon(control.dataset.glyph));
}

const THEMES = { visor: 'Dark', observatory: 'High contrast', archive: 'Light' };
function setTheme(value) {
  const theme = Object.hasOwn(THEMES, value) ? value : 'visor';
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('studio-theme', theme);
  for (const b of $$('[data-theme-pick]')) b.setAttribute('aria-checked', b.dataset.themePick === theme);
}
$('#themes').innerHTML = Object.entries(THEMES).map(([k, name]) => `<button type="button" class="menu-item" role="menuitemradio" data-theme-pick="${k}">${name}</button>`).join('');
for (const b of $$('[data-theme-pick]')) b.onclick = () => setTheme(b.dataset.themePick);
setTheme(localStorage.getItem('studio-theme'));

async function api(path, body) {
  const res = await fetch(`api/studio/${path}`, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ errors: [`The server answered ${res.status}.`] }));
  if (!res.ok) throw Object.assign(new Error((data.errors ?? [data.error]).join(' ')), { errors: data.errors ?? [data.error] });
  return data;
}

function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 3200);
}

// ---- Numbers and colours -------------------------------------------------------

const AU_KM = 149597871;
const fmt = (v, d = 2) => (v === null || v === undefined || Number.isNaN(v) ? '-' : Number(v).toLocaleString('en', { maximumFractionDigits: d, minimumFractionDigits: 0 }));
const sig = (v, n = 3) => (v === 0 ? '0' : Math.abs(v) >= 1e5 || Math.abs(v) < 1e-3 ? Number(v).toExponential(n - 1) : Number(v.toPrecision(n)).toLocaleString('en'));
const pct = (v, d = 1) => `${fmt(v * 100, d)}%`;
const kToC = (k) => Math.round(k - 273.15);

/** Black body colour (Tanner Helland's fit), as a css colour. */
function starColour(kelvin, alpha = 1) {
  const t = kelvin / 100;
  const r = t <= 66 ? 255 : 329.7 * (t - 60) ** -0.1332;
  const g = t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755;
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04;
  const c = [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))));
  return `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`;
}

function bodyColour(b) {
  if (b.kind === 'gas giant' || b.kind === 'ice giant') return `hsl(${b.look?.hue ?? 30}, ${b.kind === 'ice giant' ? 55 : 45}%, ${b.kind === 'ice giant' ? 62 : 64}%)`;
  const ocean = b.world?.oceanFraction ?? 0;
  const t = b.surfaceK;
  if (t > 700) return '#ff7a3d';
  if (t > 360) return '#d9a266';
  if (ocean > 0.5) return t < 250 ? '#cfe6ff' : '#4fa3ff';
  if (ocean > 0.05) return t < 250 ? '#b7cde0' : '#6fb6a0';
  if (b.atmosphere === 'none') return '#a7a29a';
  return t < 220 ? '#c9d7e8' : '#c69a72';
}

const swatch = document.createElement('canvas').getContext('2d');
/** Any css colour as [r, g, b]. */
function cssRgb(css) {
  swatch.fillStyle = '#000'; swatch.fillStyle = css;
  const v = swatch.fillStyle;
  if (v.startsWith('#')) return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16));
  return v.match(/[0-9.]+/g).slice(0, 3).map(Number);
}

const KIND_LABEL = { rocky: 'Rocky', 'gas giant': 'Gas giant', 'ice giant': 'Ice giant' };
const AIR_LABEL = { none: 'No air', thin: 'Thin air', standard: 'Earth-like air', thick: 'Thick air' };

// ---- Background stars ----------------------------------------------------------

const reduced = matchMedia('(prefers-reduced-motion: reduce)');

(function sky() {
  const canvas = $('#sky'), ctx = canvas.getContext('2d');
  let stars = [];
  const resize = () => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    stars = Array.from({ length: Math.round((innerWidth * innerHeight) / 2600) }, () => ({
      x: rnd() * canvas.width, y: rnd() * canvas.height, r: (rnd() ** 3 * 1.4 + 0.25) * dpr, a: 0.25 + rnd() * 0.75, p: rnd() * 6.28, k: 4300 + rnd() * 7000,
    }));
  };
  const draw = (now) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const s of stars) {
      ctx.fillStyle = starColour(s.k, s.a * (0.75 + 0.25 * Math.sin(now / 1400 + s.p)));
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283); ctx.fill();
    }
    if (!reduced.matches) requestAnimationFrame(draw);
  };
  addEventListener('resize', () => { resize(); if (reduced.matches) draw(0); });
  resize();
  requestAnimationFrame(draw);
})();

// ---- Shared data ------------------------------------------------------------------

const store = { defaults: null, elements: null, library: null, jobs: [] };
const bySymbol = {};

async function loadBase() {
  [store.defaults, store.elements] = await Promise.all([api('defaults'), api('elements')]);
  for (const e of store.elements) bySymbol[e.symbol] = e;
}
async function loadLibrary() { store.library = await api('library'); return store.library; }

// ---- Holo table ------------------------------------------------------------------

const periodDays = (a, centralSunMasses) => 365.25 * Math.sqrt((a ** 3) / centralSunMasses);

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What a system holds, in one line. */
function bodyCounts(system) {
  const planets = system.bodies.filter((b) => b.parent === 'star').length, moons = system.bodies.length - planets;
  return [count(planets, 'planet'), moons && count(moons, 'moon'), system.comets?.length && count(system.comets.length, 'comet'), system.belts?.length && count(system.belts.length, 'belt')].filter(Boolean).join(', ');
}

function systemScene(system, selected = null) {
  return {
    kind: 'system', system, selected,
    starRgb: cssRgb(starColour(system.star.temperatureK)), star2Rgb: system.companion ? cssRgb(starColour(system.companion.temperatureK)) : null,
    colours: Object.fromEntries(system.bodies.map((b) => [b.id, cssRgb(bodyColour(b))])),
  };
}

function planetInfo(recipe, moons = 0) {
  return { atmosphere: recipe.atmosphere, tiltDeg: recipe.axialTiltDeg, moons, hot: recipe.equatorTempC > 100 };
}

/** A holo table on a canvas, showing a baked planet. */
async function holoPlanet(canvas, planetId, entry, opts = {}) {
  const holo = createHolo(canvas, opts);
  const map = await loadHoloMap(planetId, entry?.bakedAt ?? '');
  if (map) holo.set({ kind: 'planet', map, info: planetInfo(map.recipe, opts.moons ?? 0) });
  return holo;
}

// ---- Holo or rendered ----------------------------------------------------------------
// Every stage can show the hologram or the rendered view. The last choice is kept,
// so the next page opens the same way. V switches from the keyboard.

const switchHtml = `<div class="seg mode" id="mode"><button data-mode="holo">${icon('holo')}Holo</button><button data-mode="real">${icon('real')}Rendered</button></div>`;
let toggleView = null;

/**
 * Wires the #mode switch. holo() and real() fill the stage; real is null when there is
 * nothing rendered to show yet, and noReal says why.
 */
function viewSwitch({ holo, real, noReal = '' }) {
  const buttons = $$('#mode button');
  const realBtn = buttons.find((b) => b.dataset.mode === 'real');
  realBtn.disabled = !real;
  realBtn.title = real ? 'Rendered view (V)' : noReal;
  buttons.find((b) => b.dataset.mode === 'holo').title = 'Holo table (V)';
  const show = (mode) => {
    if (mode === 'real' && !real) mode = 'holo';
    buttons.forEach((b) => b.setAttribute('aria-pressed', b.classList.toggle('on', b.dataset.mode === mode)));
    (mode === 'real' ? real : holo)();
    document.body.dataset.mode = mode;
    // The View tab holds the rendered view's own controls, so it goes away with it.
    if (mode === 'holo') $('.side [data-tab=view][aria-selected=true]')?.parentElement.firstElementChild.click();
    return mode;
  };
  let mode = show(localStorage.getItem('view') === 'real' ? 'real' : 'holo');
  const pick = (m) => { mode = show(m); localStorage.setItem('view', m); };
  buttons.forEach((b) => b.addEventListener('click', () => pick(b.dataset.mode)));
  toggleView = () => { if (real) pick(mode === 'real' ? 'holo' : 'real'); };
}

// ---- The scene -------------------------------------------------------------------------
// System, planet and ground share one stage, which stays in place while the panels around
// it change. That lets a flight carry on from one viewer into the next.

let arrival = null;
const clean = $('#clean');
const scenes = createScenes({
  onFrame(win, frame) {
    fitFrame(frame);
    win.addEventListener('keydown', shortcut);
    mirrorAll();
  },
  onStatus: (text) => { $('#sceneStatus').textContent = text; },
});
function mirrorAll() {
  const { frame } = scenes;
  if (!frame?.contentDocument?.getElementById('panel')) return;
  const side = $('.side');
  if (side) mirrorControls(side, frame);
  mirrorControls($('#camera'), frame);
}
/** Tells a viewer how much of its edges the panels cover, for its own time bar. */
function fitFrame(frame = scenes.frame) {
  const root = frame?.contentDocument?.documentElement;
  if (!root) return;
  const wide = innerWidth > 1000 && !camera.on;
  const across = (el) => (wide && el?.offsetWidth ? el.offsetWidth + 14 : 0);
  root.style.setProperty('--left', `${across($('.tools'))}px`);
  root.style.setProperty('--right', `${across($('.side'))}px`);
  root.classList.toggle('bare', camera.on);
}
addEventListener('resize', () => fitFrame());

const camera = createCamera($('#camera'), {
  icon,
  name: () => location.hash.slice(2).replace(/[^a-z0-9]+/gi, '-') || 'space-sandbox',
  async picture() {
    if (scenes.view) return scenes.view.picture();
    const canvas = $('#stageHost canvas');
    if (!canvas) throw new Error('There is no scene to take a picture of.');
    return new Promise((done, failed) => canvas.toBlob((b) => (b ? done(b) : failed(new Error('The picture came out empty.')))));
  },
  onChange(on) { if (on) $('#jobs').classList.remove('open'); else clean.focus(); dispatchEvent(new Event('resize')); },
});
clean.onclick = () => camera.set(true);

const panels = $('#panels');
function setPanels(on) {
  document.body.classList.toggle('no-panels', !on);
  panels.setAttribute('aria-pressed', on);
  localStorage.setItem('panels', on ? 'on' : 'off');
  dispatchEvent(new Event('resize'));
}
const togglePanels = () => setPanels(document.body.classList.contains('no-panels'));
panels.onclick = togglePanels;
if (localStorage.getItem('panels') === 'off') setPanels(false);

/** Puts a page on screen. When the page before had a stage too, that stage is kept as it is. */
function mount(html) {
  const box = document.createElement('template');
  box.innerHTML = html;
  const fresh = box.content.firstElementChild, old = $('#view > .split'), host = old && $('#stageHost', old);
  view.className = 'full';
  if (!host) { view.replaceChildren(fresh); return; }
  const stage = host.parentElement;
  for (const node of [...stage.children]) if (node !== host) node.remove();
  for (const node of [...$('.stage', fresh).children]) if (node.id !== 'stageHost') stage.append(node);
  for (const part of ['.tools', '.side']) $(part, old).replaceWith($(part, fresh));
  mirrorAll();
}
/** An empty stage with a canvas for the holo table. */
function holoCanvas() {
  scenes.clear();
  $('#stageHost').innerHTML = '<canvas class="holo"></canvas>';
  return $('#stageHost canvas');
}

const planetKey = (id) => `planet:${id}`, systemKey = (id) => `system:${id}`;
const query = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null)).toString();

function showSystem(id, bodyId) {
  const from = scenes.key;
  scenes.show({
    key: systemKey(id), title: `Star system ${id}`,
    src: `system.html?${query({ system: id, embed: 1, focus: bodyId, fly: bodyId && from === planetKey(`${id}/worlds/${bodyId}`) ? 'out' : null })}`,
    leave: (old) => old.fly?.({ dist: 3.2, seconds: 0.9 }),
    same: (v) => { if (bodyId) v.focus(bodyId); },
  });
}
function showPlanet(id, entry) {
  const from = scenes.key, place = from?.startsWith(`ground:${id}/`) ? entry.regions.find((r) => `ground:${id}/${r.name}` === from)?.centre : null;
  const camera = arrival?.planet === id ? arrival.camera : null;
  arrival = null;
  const start = place ? { lon: (place.lonDeg * Math.PI) / 180, lat: (place.latDeg * Math.PI) / 180, dist: 1.03, sun: place.lonDeg } : camera ?? { turn: 1, dist: 2.6 };
  scenes.show({
    key: planetKey(id), title: `Planet ${id}`, src: `index.html?${query({ planet: id, embed: 1, ...start })}`,
    leave: (old) => old.rise?.(2),
    same: (v) => v.places(),
    async enter(v) {
      if (place) await v.fly({ dist: 2.6, seconds: 3.5 });
      else if (camera) await v.fly({ dist: 2.6, seconds: 1.5 });
    },
  });
}
function showGround(id, region) {
  const from = scenes.key, flying = from && !scenes.quiet();
  scenes.show({
    key: `ground:${id}/${region.name}`, title: `Ground, ${region.name}`,
    src: `ground.html?${query({ planet: id, region: region.name, embed: 1, arrive: flying ? 1 : null })}`,
    leave: (old) => {
      if (old.rise) return old.rise(2);
      // The planet turns to the place, waits for daylight there and comes down through the clouds.
      if (old.landingState && from === planetKey(id) && region.centre) return old.fly({ lonDeg: region.centre.lonDeg, latDeg: region.centre.latDeg, dist: 1.03, seconds: 4.5, land: true });
      return null;
    },
    enter: (v, clock) => { if (clock?.hour !== undefined) v.setClock(clock); return v.land(5); },
  });
}

addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.data?.from !== 'space-sandbox' || e.source !== scenes.frame?.contentWindow) return;
  const { type } = e.data, parts = location.hash.slice(2).split('/').map(decodeURIComponent);
  if (type === 'arrive') { arrival = e.data; location.hash = `#/planet/${encodeURIComponent(e.data.planet)}`; }
  if (type === 'place') location.hash = `#/region/${encodeURIComponent(scenes.key.slice(7))}/${encodeURIComponent(e.data.name)}`;
  if (type === 'spot') onSpot?.(e.data.spot);
  if (type === 'focus' && parts[0] === 'system' && e.data.id !== parts[2]) {
    const bodies = store.library?.systems.find((s) => s.id === parts[1])?.system.bodies;
    if (e.data.id === 'star' || bodies?.some((b) => b.id === e.data.id)) location.hash = `#/system/${encodeURIComponent(parts[1])}/${encodeURIComponent(e.data.id)}`;
  }
});
let onSpot = null;

// ---- Keys and commands -----------------------------------------------------------------

/** Sets one of the viewer's own controls, as a hand on it would. */
function setControl(id, value) {
  const el = scenes.frame?.contentDocument?.getElementById(id);
  if (!el) return;
  el.value = value;
  el.dispatchEvent(new Event(el.matches('select') ? 'change' : 'input'));
}
function pressControl(id) { scenes.frame?.contentDocument?.getElementById(id)?.click(); }

function commands() {
  const items = [], go = (label, group, hash, words) => items.push({ label, group, words, run: () => { location.hash = hash; } });
  const act = (label, run, keys, words, group = 'Command') => items.push({ label, group, keys, words, run });
  const kind = scenes.view ? scenes.key.split(':')[0] : null;
  if (kind === 'ground') {
    for (const [name, hour] of [['Dawn', 6.2], ['Morning', 9], ['Noon', 12], ['Dusk', 18.1], ['Midnight', 0]]) act(`Time of day: ${name}`, () => setControl('hour', hour), '', 'hour light sun night', 'This place');
    for (const [name, v] of [['Clear sky', [5, 0, 15]], ['Broken cloud', [45, 0, 30]], ['Steady rain', [85, 45, 35]], ['Thunderstorm', [100, 95, 75]]]) act(`Weather: ${name}`, () => { if (scenes.frame.contentDocument.getElementById('auto').checked) pressControl('auto'); ['clouds', 'rain', 'wind'].forEach((k, i) => setControl(k, v[i])); }, '', 'sky storm wind', 'This place');
    for (const [name, days] of [['real time', 1 / 86400], ['a day a second', 1], ['a year a second', 365], ['a century a second', 36500]]) act(`Speed of time: ${name}`, () => setControl('speed', String(days)), '', 'life evolve grow faster', 'This place');
    act('Start a fire ahead', () => pressControl('burn'), '', 'burn', 'This place');
    act('Go back up to orbit', () => { location.hash = $$('#trail a').at(-1).getAttribute('href'); }, '', 'planet leave rise', 'This place');
  }
  if (kind === 'planet') act('Play the last 400,000 years', () => pressControl('playPast'), '', 'ice age glacier past', 'This planet');
  if (kind === 'system') { act('Throw a planet', () => pressControl('throw'), '', 'rogue gravity', 'This system'); act('Throw a black hole', () => pressControl('throwHole'), '', 'gravity chaos', 'This system'); act('Reset the orbits', () => pressControl('reset'), '', '', 'This system'); }
  if ($('#stageHost')) act('Camera mode', () => camera.set(true), 'C', 'photo picture still clean');
  if (toggleView) act('Switch between Holo and Rendered', () => toggleView(), 'V', 'view real hologram');
  if ($('#stageHost')) act('Show or hide the side panels', togglePanels, '\\', 'hide clean full screen');
  const lib = store.library;
  for (const s of lib?.systems ?? []) {
    go(s.id, 'Star system', `#/system/${encodeURIComponent(s.id)}`);
    for (const b of s.system.bodies) go(b.name, b.parent === 'star' ? KIND_LABEL[b.kind] : 'Moon', `#/system/${encodeURIComponent(s.id)}/${encodeURIComponent(b.id)}`, `${b.kind} body`);
  }
  const worlds = [...(lib?.planets ?? []).map((p) => [p.id, p]), ...(lib?.systems ?? []).flatMap((s) => Object.entries(s.worlds).map(([k, w]) => [`${s.id}/worlds/${k}`, w]))];
  for (const [id, w] of worlds) {
    const name = id.replace('/worlds/', ' ');
    go(id.includes('/') ? `${name}, surface` : name, 'World', `#/planet/${encodeURIComponent(id)}`, 'planet globe');
    for (const r of w.regions) go(`${r.name.replace(/-/g, ' ')}, ${name}`, 'Place', `#/region/${encodeURIComponent(id)}/${encodeURIComponent(r.name)}`, `${r.setting?.biomeName ?? ''} ${r.setting?.landformName ?? ''} ground walk`);
  }
  go('Library', 'Page', '#/'); go('New star system', 'Page', '#/new/system', 'create make'); go('New planet', 'Page', '#/new/planet', 'create make'); go('Periodic table', 'Page', '#/elements', 'elements'); go('Creature maker', 'Page', 'creature.html', 'animal alien evolve breed');
  act('Open a project', () => $('#openProject').click(), '', 'file import'); act('Show the controls', () => help(), '?', 'help keys mouse'); if (activeProject) act('Save the project', () => $('#saveProject').click(), '', 'file json'); if (activeProject) act('Export a picture, map or turntable', () => $('#exportButton').click(), '', 'png video');
  for (const [k, name] of Object.entries(THEMES)) act(`Theme: ${name}`, () => setTheme(k), '', 'colour light dark contrast');
  for (const e of store.elements) go(`${e.name} (${e.symbol})`, 'Element', `#/elements/${e.symbol}`, `${e.category} ${e.z}`);
  return items;
}
const palette = createPalette($('#palette'), commands);
$('#find').onclick = palette.open;

// The controls that work on this page, in one short list.
const CONTROLS = {
  system: [['Drag', 'Turn'], ['Scroll', 'Zoom'], ['Click', 'Select a body'], ['Enter', 'Fly down to it'], ['Space', 'Pause time'], ['[  ]', 'Previous or next event']],
  planet: [['Drag', 'Turn'], ['Scroll', 'Zoom'], ['Right drag', 'Move the sun'], ['Double-click', 'Facts of a spot, and bake it']],
  region: [['Drag', 'Look'], ['W A S D', 'Move'], ['Shift', 'Go faster'], ['Q  E', 'Down and up, with walking off'], ['L', 'Lamp']],
  studio: [['/', 'Find anything'], ['V', 'Holo or rendered'], ['C', 'Camera'], ['\\', 'Panels'], ['?', 'This list']],
};
function help() {
  const parts = location.hash.slice(2).split('/'), page = parts[0] === 'new' ? parts[1]?.split('?')[0] : parts[0];
  const list = (rows) => `<dl class="keys">${rows.map(([k, v]) => `<dt><kbd>${esc(k)}</kbd></dt><dd>${v}</dd>`).join('')}</dl>`;
  $('#helpList').innerHTML = (CONTROLS[page] && page !== 'studio' ? list(CONTROLS[page]) : '') + list(CONTROLS.studio);
  $('#help').showModal();
}
$('#helpButton').onclick = help;
$('#closeHelp').onclick = () => $('#help').close();
$('#help').onclick = (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); };

/** Keys that work on the studio page and inside every viewer. */
function shortcut(e) {
  if (document.querySelector('dialog[open]')) return;
  const key = e.key.toLowerCase();
  if ((e.metaKey || e.ctrlKey) && key === 'k') { e.preventDefault(); palette.open(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input:not([type=range]):not([type=checkbox]), textarea, select')) return;
  const inside = e.view !== window;
  if (key === '/') { e.preventDefault(); palette.open(); }
  else if (key === '?') { e.preventDefault(); help(); }
  else if (key === 'v') toggleView?.();
  else if (key === 'c' && $('#stageHost')) camera.set(!camera.on);
  else if (key === 'h' && camera.on) camera.toggleBar();
  else if (key === '\\' && $('#stageHost')) togglePanels();
  else if (key === 'escape' && camera.on) camera.set(false);
  else if (key === 'escape' && inside) $('#enter, #mode button.on')?.focus();
}
addEventListener('keydown', shortcut);

/** The way here, in the top bar. Every step but the last is a link. */
function trail(steps) {
  document.title = `${steps.at(-1)[0]}, Space Sandbox`;
  $('#trail').innerHTML = steps.map(([label, url]) => url ? `<a href="${esc(url)}">${esc(label)}</a>` : `<span aria-current="page">${esc(label)}</span>`).join('<i aria-hidden="true">/</i>');
}

// Drafts live for the lifetime of this studio tab. Never persist them over a bake.
const drafts = new Map();
let activeProject;
const files = setupFiles(api, () => activeProject?.(), toast, (project) => {
  const { recipe, settings } = project;
  const kind = recipe.kind ?? 'planet';
  const key = `#/new/${kind}?copy=${crypto.randomUUID()}`;
  drafts.set(key, { recipe, ...settings });
  localStorage.setItem('view', settings.mode);
  sessionStorage.setItem(`tab-${kind}-edit`, settings.tab);
  location.hash = key;
});
let rememberEdit;
let lastEdit;

function finishBake(root, key, destination) {
  if (!root.isConnected) return;
  rememberEdit = null;
  drafts.delete(key);
  if (lastEdit === key) lastEdit = null;
  location.hash = destination;
}


// ---- Tabs, menus and key stats -------------------------------------------------------

/**
 * A tab bar over panes. items: [{ key, label, count, html }]. The open tab is kept per
 * group for the session, so moving between bodies keeps you on the same tab.
 */
function tabs(group, items) {
  items = items.filter(Boolean);
  const saved = sessionStorage.getItem(`tab-${group}`);
  const open = items.some((t) => t.key === saved) ? saved : items[0].key;
  return `<div class="tabs" data-tabs="${group}"><div class="tabbar" role="tablist">${items.map((t) => `<button type="button" role="tab" id="${group}-${t.key}" aria-controls="pane-${group}-${t.key}" tabindex="${t.key === open ? 0 : -1}" data-tab="${t.key}" class="${t.key === open ? 'on' : ''}" aria-selected="${t.key === open}">${esc(t.label)}${t.count ? `<span class="count">${t.count}</span>` : ''}</button>`).join('')}</div>
    ${items.map((t) => `<div class="pane" role="tabpanel" id="pane-${group}-${t.key}" aria-labelledby="${group}-${t.key}" data-pane="${t.key}" ${t.key === open ? '' : 'hidden'}>${t.html}</div>`).join('')}</div>`;
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const opener = $('.menu.open [data-menu], #jobsButton[aria-expanded="true"]');
    opener?.click();
    opener?.focus();
  }
  if (!e.target.matches('[data-tab]')) return;
  const buttons = $$('[data-tab]', e.target.parentElement);
  const i = buttons.indexOf(e.target);
  const next = { Home: 0, End: buttons.length - 1, ArrowLeft: i - 1, ArrowRight: (i + 1) % buttons.length }[e.key];
  if (next === undefined) return;
  e.preventDefault();
  buttons.at(next).click();
  buttons.at(next).focus();
});

document.addEventListener('click', (e) => {
  const tab = e.target.closest('[data-tab]');
  if (tab) {
    const box = tab.closest('[data-tabs]');
    for (const b of $$(':scope > .tabbar > [data-tab]', box)) { const on = b === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; }
    for (const pane of $$(':scope > [data-pane]', box)) pane.hidden = pane.dataset.pane !== tab.dataset.tab;
    sessionStorage.setItem(`tab-${box.dataset.tabs}`, tab.dataset.tab);
  }
  // Drop-down menus: one open at a time, closed by any click outside.
  const opener = e.target.closest('[data-menu]');
  for (const m of $$('.menu.open')) if (m !== opener?.parentElement) m.classList.remove('open');
  if (opener) opener.parentElement.classList.toggle('open');
  for (const b of $$('[data-menu]')) b.setAttribute('aria-expanded', b.parentElement.classList.contains('open'));
});

const menu = (label, items, name) => `<div class="menu"><button type="button" class="btn icon" data-menu aria-expanded="false" aria-label="${name}" title="${name}">${label}</button><div class="menu-list">${items}</div></div>`;

/** A row of the four numbers that matter most, above the tabs. */
const keyStats = (pairs) => `<div class="keystats">${pairs.map(([k, v, u]) => `<div><div class="k">${k}</div><div class="v">${v}${u ? `<small>${u}</small>` : ''}</div></div>`).join('')}</div>`;

const section = (title, html) => `<section><h2>${title}</h2>${html}</section>`;

// ---- Composition panel -----------------------------------------------------------

const LAYER_NAMES = { iron: 'Iron core', rock: 'Silicate rock', water: 'Water and ice', gas: 'Hydrogen and helium' };

function layerBar(bulk) {
  const keys = ['iron', 'rock', 'water', 'gas'].filter((k) => bulk[k] > 0);
  return `<div class="layers">${keys.map((k) => `<span class="L-${k}" style="width:${Math.max(bulk[k] * 100, 0.6)}%" title="${LAYER_NAMES[k]} ${pct(bulk[k])}"></span>`).join('')}</div>
    <div class="legend">${keys.map((k) => `<span><i class="L-${k}"></i>${LAYER_NAMES[k]} <span class="num">${bulk[k] < 0.001 ? sig(bulk[k] * 100, 2) + '%' : pct(bulk[k])}</span></span>`).join('')}</div>`;
}

const LAYER_FILL = { iron: '#ff9a40', rock: '#4fc4d6', water: '#5f9dff' };

function crossSection(interior) {
  if (!interior.layers?.length) return '';
  const R = interior.radiusKm;
  const rings = [...interior.layers].reverse().map((l, k) => { const r = Math.min((l.outerKm / R) * 60, 60 - k * 1.6).toFixed(2); const c = LAYER_FILL[l.material]; return `<circle cx="65" cy="65" r="${r}" fill="${c}" fill-opacity="0.16" stroke="${c}" stroke-width="1.2" style="filter:drop-shadow(0 0 3px ${c})"/>`; }).join('');
  const rows = interior.layers.map((l) => `<tr title="${fmt(l.bottomGPa, l.bottomGPa < 10 ? 1 : 0)} to ${fmt(l.topGPa, l.topGPa < 10 ? 1 : 0)} GPa"><td>${esc(l.phases.join(', '))}<br><span class="faint">${fmt(l.meanDensity / 1000, 2)} g/cm³</span></td><td>to ${fmt(l.outerKm, 0)} km</td></tr>`).join('');
  // Each layer at least a hairline thick, so a thin sea still shows.
  return `<div class="xsec"><svg viewBox="0 0 130 130">${rings}<circle cx="65" cy="65" r="64" fill="none" stroke="rgba(95,240,255,0.35)" stroke-dasharray="2 3"/><line x1="65" y1="0" x2="65" y2="130" stroke="rgba(95,240,255,0.18)"/><line x1="0" y1="65" x2="130" y2="65" stroke="rgba(95,240,255,0.18)"/></svg>
    <table>${rows}</table></div>`;
}

function elementBars(elements, count = 10) {
  const top = elements.slice(0, count);
  const max = top[0]?.[1] ?? 1;
  return `<div class="elbars">${top.map(([s, f]) => `<div class="elbar" data-el="${s}"><span class="sym">${s}</span><span class="track"><span class="fill" style="width:${(f / max) * 100}%"></span></span><span class="pc">${f < 0.001 ? sig(f * 100, 2) : fmt(f * 100, 2)}%</span></div>`).join('')}</div>`;
}

const catClass = (c) => `cat-${c.replace(/ /g, '-')}`;

/** The periodic table. With fractions, elements in the body light up by their share. */
function periodicTable(fractions = null, small = false) {
  const cells = [];
  const at = {};
  for (const e of store.elements) if (e.group) at[`${e.period}-${e.group}`] = e;
  const lit = (e) => {
    if (!fractions) return '';
    const f = fractions[e.symbol];
    if (!f) return ' unlit';
    // Brightness on a log scale from 0.01 percent to 50 percent.
    const w = Math.max(0.08, Math.min(1, (Math.log10(f) + 4) / 3.7));
    return ` lit" style="--w:${w.toFixed(3)}`;
  };
  const cell = (e) => `<div class="cell ${catClass(e.category)}${e.synthetic ? ' synthetic' : ''}${lit(e)}" data-el="${e.symbol}" role="img" aria-label="${esc(e.name)}${fractions?.[e.symbol] ? `, ${fractions[e.symbol] < 0.001 ? 'under 0.1' : fmt(fractions[e.symbol] * 100, 1)}%` : ''}" tabindex="${small ? -1 : 0}"><span class="z">${e.z}</span><span class="s">${e.symbol}</span></div>`;
  for (let p = 1; p <= 7; p++) for (let g = 1; g <= 18; g++) {
    const e = at[`${p}-${g}`];
    if (e) cells.push(cell(e));
    else if (g === 3 && p >= 6) cells.push(`<div class="cell marker">${p === 6 ? '57-71' : '89-103'}</div>`);
    else cells.push('<div class="cell gap"></div>');
  }
  cells.push('<div class="fgap"></div>');
  for (const period of [6, 7]) {
    cells.push('<div class="cell gap"></div>', '<div class="cell gap"></div>');
    for (const e of store.elements.filter((x) => x.period === period && x.fColumn !== null)) cells.push(cell(e));
    cells.push('<div class="cell gap"></div>');
  }
  return `<div class="ptable${small ? ' small' : ''}">${cells.join('')}</div>`;
}

/** Hover cards for any element symbol under the pointer. */
function wireElementTips(root, fractions = null) {
  const tip = $('#tip');
  const show = (ev) => {
    const el = ev.target.closest('[data-el]');
    if (!el) { tip.style.display = 'none'; return; }
    const e = bySymbol[el.dataset.el];
    const f = fractions?.[e.symbol];
    tip.innerHTML = `<b>${esc(e.name)}</b> <span class="dim">${e.symbol}  ${e.z}</span>
      <div class="row"><span>Atomic weight</span><span>${e.mass}</span></div>
      <div class="row"><span>Density</span><span>${e.density === null ? '-' : `${e.density} g/cm³`}</span></div>
      <div class="row"><span>At 20 °C</span><span>${e.phase}</span></div>
      <div class="row"><span>Group</span><span>${esc(e.category)}</span></div>
      ${e.solarLogEps !== null ? `<div class="row"><span>In the Sun</span><span>${sig(10 ** (e.solarLogEps - 12), 3)} per H</span></div>` : ''}
      ${f !== undefined ? `<div class="row"><span>Share of this body</span><span>${f < 0.001 ? sig(f * 100, 2) : fmt(f * 100, 3)}%</span></div>` : fractions ? '<div class="row"><span>Share of this body</span><span>trace</span></div>' : ''}
      ${e.synthetic ? '<div class="row"><span>Made in labs, not found in bulk</span><span></span></div>' : ''}`;
    tip.style.display = 'block';
    const box = el.getBoundingClientRect(), [px, py] = ev.type === 'focusin' ? [box.right, box.bottom] : [ev.clientX, ev.clientY];
    const x = Math.min(px + 16, innerWidth - tip.offsetWidth - 10), y = Math.min(py + 16, innerHeight - tip.offsetHeight - 10);
    tip.style.left = `${x}px`; tip.style.top = `${y}px`;
  };
  root.addEventListener('pointermove', show);
  root.addEventListener('focusin', show);
  for (const type of ['pointerleave', 'focusout']) root.addEventListener(type, () => { tip.style.display = 'none'; });
}

function gasChips(atm, air) {
  const chips = (gases, kind) => `<div class="chips">${gases.map((g) => `<span class="chip ${kind}">${g}</span>`).join('')}</div>`;
  return (air?.length ? section('In the air', `<div class="legend">${air.map(([g, s]) => `<span>${g} <span class="num">${pct(s, s < 0.01 ? 2 : 0)}</span></span>`).join('')}</div>`) : '')
    + (atm.kept.length ? section('Held for billions of years', chips(atm.kept, 'good')) : '') + (atm.lost.length ? section('Escapes to space', chips(atm.lost, 'bad')) : '');
}

function stat(k, v, unit = '') { return `<div class="stat"><div class="k">${k}</div><div class="v">${v}${unit ? `<small>${unit}</small>` : ''}</div></div>`; }

const OLD_BAKE = '<p class="dim">Bake this system again to see what it is made of.</p>';

/** One body's make-up as tabs: overview, interior, air and elements. */
function bodyTabs(body, system) {
  const c = body.composition;
  if (!c) return [{ key: 'overview', label: 'Overview', html: OLD_BAKE }];
  const i = c.interior;
  const fractions = Object.fromEntries(c.elements);
  const parent = body.parent === 'star' ? null : system.bodies.find((b) => b.id === body.parent);
  const centralMass = parent ? parent.massEarth / 332946 : (centreMass(system) + body.massEarth) / SUN_EARTH_MASSES;
  const yearDays = periodDays(body.orbit.a, centralMass);
  return [
    { key: 'overview', label: 'Overview', html: `<div class="stats">
      ${stat(parent ? `Distance from ${esc(parent.id)}` : 'Distance from star', parent ? fmt(body.orbit.a * AU_KM, 0) : fmt(body.orbit.a, 3), parent ? 'km' : 'AU')}
      ${stat(parent ? 'Month' : 'Year', yearDays < 2 ? fmt(yearDays * 24, 1) : fmt(yearDays, yearDays < 100 ? 1 : 0), yearDays < 2 ? 'hours' : 'days')}
      ${stat('Axial tilt', fmt(body.axialTiltDeg, 1), '°')}
      ${body.world ? stat('Sea cover', pct(body.world.oceanFraction, 0)) : ''}
      ${stat('Density', fmt(i.density / 1000, 2), 'g/cm³')}${stat('Escape speed', fmt(i.escapeKms, 2), 'km/s')}</div>
      <details><summary>More</summary><div class="stats">
      ${stat('Eccentricity', fmt(body.orbit.e, 3))}${stat('Equilibrium', fmt(kToC(body.equilibriumK), 0), '°C')}
      ${stat('Moment of inertia', fmt(i.inertiaFactor, 3), 'MR²')}
      ${c.waterLayerKm ? stat('Water, if spread evenly', fmt(c.waterLayerKm, 2), 'km deep') : ''}</div></details>` },
    { key: 'interior', label: 'Interior', html: section('By mass', layerBar(c.bulk))
      + section('Layers', crossSection(i))
      + section('Centre', `<div class="stats">${i.centralPressureGPa ? stat('Pressure', fmt(i.centralPressureGPa, 0), 'GPa') : ''}${i.centralDensity ? stat('Density', fmt(i.centralDensity / 1000, 1), 'g/cm³') : ''}</div>`)
      + (c.formed || c.notes.length ? `<p class="note">${esc(c.formed ? `Formed ${c.formed}.` : '')} ${c.notes.map(esc).join(' ')}</p>` : '') },
    { key: 'air', label: 'Air', html: gasChips(c.atmosphere, c.air) + `<div class="stats">${stat('Exobase', fmt(c.atmosphere.exobaseK, 0), 'K')}${stat('Escape speed', fmt(i.escapeKms, 2), 'km/s')}</div>` },
    { key: 'elements', label: 'Elements', html: section('Most common, by mass', elementBars(c.elements)) + section('All', periodicTable(fractions, true)) },
  ];
}

// ---- Jobs --------------------------------------------------------------------------

const waiting = new Map();

async function pollJobs() {
  try { store.jobs = await api('jobs'); } catch { return; }
  const running = store.jobs.filter((j) => j.state === 'running');
  $('#jobsDot').className = running.length ? 'pulse' : '';
  $('#jobsLabel').textContent = running.length ? `Baking ${running.length}` : 'Bakes';
  $('#jobsButton').hidden = !store.jobs.length;
  renderJobs();
  for (const j of store.jobs) {
    const w = waiting.get(j.id);
    if (!w || j.state === 'running') continue;
    waiting.delete(j.id);
    if (j.state === 'done') { toast(`${j.title} finished`); await loadLibrary(); w(j); }
    else toast(`${j.title} failed: ${j.error}`);
  }
  setTimeout(pollJobs, running.length ? 800 : 3000);
}

function jobLink(j) {
  if (j.open.region) return `#/region/${encodeURIComponent(j.open.planet)}/${encodeURIComponent(j.open.region)}`;
  if (j.open.system) return `#/system/${encodeURIComponent(j.open.system)}`;
  return `#/planet/${encodeURIComponent(j.open.planet)}`;
}

function renderJobs() {
  const box = $('#jobs');
  box.innerHTML = store.jobs.map((j) => `<div class="job">
    <div class="head"><b>${esc(j.title)}</b><span class="num dim">${fmt(j.seconds, 0)} s</span></div>
    <div class="bar ${j.state === 'running' && !j.total ? 'busy' : ''}"><span style="width:${j.state === 'done' ? 100 : j.total ? (j.done / j.total) * 100 : 0}%"></span></div>
    ${j.state === 'running' ? `<div class="log">${esc(j.log[j.log.length - 1] ?? 'Starting')}</div>` : j.state === 'done' ? `<a href="${jobLink(j)}">Open</a>` : `<div class="errors">${esc(j.error)}</div>`}
  </div>`).join('');
}

$('#jobsButton').addEventListener('click', () => $('#jobs').classList.toggle('open'));
document.addEventListener('click', (e) => { if (!e.target.closest('#jobs, #jobsButton') || e.target.closest('#jobs a')) $('#jobs').classList.remove('open'); $('#jobsButton').setAttribute('aria-expanded', $('#jobs').classList.contains('open')); });

async function startBake(path, body, then) {
  try {
    const job = await api(path, body);
    waiting.set(job.id, then);
    $('#jobsDot').className = 'pulse';
    toast(`${job.title} started`);
    setTimeout(pollJobs, 300);
    return job;
  } catch (err) { toast(err.message); return null; }
}

// ---- Library ------------------------------------------------------------------------

const STARTS = [
  { title: 'Sun-like', text: 'A G star with a temperate world', recipe: { starMass: 1, seed: 'dawn' } },
  { title: 'Red dwarf', text: 'A small, cool star with tight orbits', recipe: { starMass: 0.3, seed: 'ember' } },
  { title: 'Metal-rich', text: 'More giant planets', recipe: { starMass: 1.2, metallicity: 0.35, seed: 'forge' } },
  { title: 'Hot white star', text: 'A habitable zone far out', recipe: { starMass: 1.9, seed: 'glare' } },
  { title: 'Black hole', text: 'Planets round a hole of ten Suns', recipe: { centre: 'black hole', starMass: 10, seed: 'umbra' } },
  { title: 'Two suns', text: 'Every planet goes round both', recipe: { starMass: 1, companion: 'close', companionMass: 0.7, seed: 'twins' } },
  { title: 'Far companion', text: 'A second star outside the planets', recipe: { starMass: 1.1, companion: 'wide', companionMass: 0.6, seed: 'consort' } },
];

async function libraryView() {
  const lib = await loadLibrary();
  if (location.hash && location.hash !== '#/' && location.hash !== '#') return;
  const empty = !lib.systems.length && !lib.planets.length;
  const card = (href, art, name, facts) => `<a class="card" href="${href}">${art}<span class="meta"><b>${esc(name)}</b><span class="dim">${esc(facts)}</span></span></a>`;
  const systemCards = lib.systems.map(({ id, system }) => {
    const planets = system.bodies.filter((b) => b.parent === 'star').length;
    const mild = system.bodies.filter((b) => b.world && b.world.oceanFraction > 0 && b.surfaceK > 263 && b.surfaceK < 310).length;
    const centre = system.star.blackHole ? 'Black hole' : system.companion ? 'Two stars' : `${system.star.spectralClass} star`;
    return card(`#/system/${encodeURIComponent(id)}`, `<canvas class="art" data-holo-system="${esc(id)}"></canvas>`, id, `${centre}, ${count(planets, 'planet')}${mild ? `, ${mild} habitable` : ''}`);
  }).join('');
  const planetCards = lib.planets.map((p) => card(`#/planet/${encodeURIComponent(p.id)}`, `<canvas class="art" data-holo-planet="${esc(p.id)}"></canvas>`, p.id,
    `${pct(p.recipe?.oceanFraction ?? 0, 0)} sea, ${(AIR_LABEL[p.recipe?.atmosphere] ?? '').toLowerCase()}${p.regions.length ? `, ${count(p.regions.length, 'place')}` : ''}`)).join('');
  const group = (title, cards) => (cards ? `<section><h2>${title}</h2><div class="grid">${cards}</div></section>` : '');
  view.className = '';
  view.innerHTML = `
    ${lastEdit ? `<a class="btn" href="${esc(lastEdit)}">${icon('edit')}Continue editing ${esc(drafts.get(lastEdit).recipe.id)}</a>` : ''}
    ${empty ? `<section><h1>Pick a system to start from</h1><div class="starts">${STARTS.map((s, i) => `<button class="start" data-start="${i}"><b>${s.title}</b><span class="dim">${s.text}</span></button>`).join('')}</div></section>` : ''}
    ${group('Star systems', systemCards)}${group('Planets', planetCards)}`;
  for (const c of $$('[data-holo-system]')) createHolo(c, { mini: true }).set(systemScene(lib.systems.find((x) => x.id === c.dataset.holoSystem).system));
  for (const c of $$('[data-holo-planet]')) { const p = lib.planets.find((x) => x.id === c.dataset.holoPlanet); holoPlanet(c, p.id, p, { mini: true }); }
  $$('[data-start]').forEach((b) => b.addEventListener('click', () => {
    const s = STARTS[Number(b.dataset.start)];
    sessionStorage.setItem('draft-system', JSON.stringify({ ...store.defaults.system, id: s.recipe.seed, ...s.recipe }));
    location.hash = '#/new/system';
  }));
}

// ---- System page ---------------------------------------------------------------------

function bodyList(id, system, selected, worlds) {
  const row = (b, moon) => {
    const places = worlds[b.id]?.regions?.length ?? 0;
    return `<a href="#/system/${encodeURIComponent(id)}/${encodeURIComponent(b.id)}" class="body-row ${moon ? 'moon' : ''} ${b.id === selected ? 'on' : ''}" ${b.id === selected ? 'aria-current="true"' : ''}>
      ${icon(moon ? 'moon' : b.kind)}<span class="name">${esc(b.id)} <span class="dim">${moon ? 'Moon' : KIND_LABEL[b.kind]}</span></span>
      ${places ? `<span class="pin" title="${count(places, 'place')} to visit">${icon('region')}${places}</span>` : ''}<span class="tag">${moon ? '' : `${fmt(b.orbit.a, 2)} AU`}</span></a>`;
  };
  const star = `<a href="#/system/${encodeURIComponent(id)}/star" class="body-row ${selected === 'star' ? 'on' : ''}" ${selected === 'star' ? 'aria-current="true"' : ''}>${icon('star')}<span class="name">${system.star.blackHole ? 'Black hole' : 'Star'} <span class="dim">${system.star.blackHole ? '' : system.star.spectralClass}</span></span><span class="tag">${fmt(system.star.massSun, 2)} Sun</span></a>`;
  return `<div class="bodies">${star}${system.bodies.filter((b) => b.parent === 'star').map((p) => row(p, false) + system.bodies.filter((m) => m.parent === p.id).map((m) => row(m, true)).join('')).join('')}</div>`;
}

/** A drop-down of every body, each moon listed under its planet. */
function bodyPicker(system, selected) {
  const opt = (b, moon) => `<option value="${b.id}" ${b.id === selected ? 'selected' : ''}>${moon ? '\u00a0\u00a0\u21b3 ' : ''}${esc(b.id.toUpperCase())}  ${moon ? 'moon' : KIND_LABEL[b.kind].toLowerCase()}</option>`;
  return `<select id="bodyPick">${system.bodies.filter((b) => b.parent === 'star').map((p) => opt(p, false) + system.bodies.filter((m) => m.parent === p.id).map((m) => opt(m, true)).join('')).join('')}</select>`;
}

function starBlock(system) {
  const s = system.star;
  const zones = `${stat('Habitable zone', `${fmt(system.zones.habitableInner, 2)}-${fmt(system.zones.habitableOuter, 2)}`, 'AU')}${stat('Frost line', fmt(system.zones.frostLine, 2), 'AU')}`;
  if (s.blackHole) {
    const h = s.blackHole;
    return `<div class="stats">${stat('Kind', 'Black hole')}${stat('Mass', fmt(s.massSun, 2), 'Sun')}
      ${stat('Horizon', fmt(h.horizonKm, 1), 'km')}${stat('Shadow', fmt(h.shadowKm, 1), 'km')}
      ${stat('Gas disc', `${fmt(h.discInnerKm, 0)}-${fmt(h.discOuterKm, 0)}`, 'km')}${stat('Hottest gas', fmt(h.discPeakK, 0), 'K')}
      ${stat('Luminosity', sig(s.luminosity, 3), 'Sun')}${stat('Gas falling in', sig(h.feedEarthPerYear * 1e6, 2), 'µEarth/yr')}${zones}</div>
`;
  }
  const two = system.companion;
  const pair = two ? `<h2 class="gap">Second star</h2><div class="stats">${stat('Class', two.spectralClass)}${stat('Mass', fmt(two.massSun, 2), 'Sun')}${stat('Luminosity', sig(two.luminosity, 3), 'Sun')}${stat('Surface', fmt(two.temperatureK, 0), 'K')}
    ${stat('Distance', fmt(two.orbit.a, 2), 'AU')}${stat(two.mode === 'close' ? 'Planets last outside' : 'Planets last within', fmt(two.stableAu, 2), 'AU')}</div>` : '';
  return `<div class="stats">
    ${stat('Class', s.spectralClass)}${stat('Mass', fmt(s.massSun, 2), 'Sun')}
    ${stat('Luminosity', sig(s.luminosity, 3), 'Sun')}${stat('Surface', fmt(s.temperatureK, 0), 'K')}
    ${stat('Radius', fmt(s.radiusKm, 0), 'km')}${stat('Metallicity', `${s.metallicity >= 0 ? '+' : ''}${fmt(s.metallicity ?? 0, 2)}`, '[Fe/H]')}
    ${zones}
  </div>${pair}`;
}

function placesBlock(planetId, entry) {
  const regions = entry?.regions ?? [];
  const biomes = Object.entries(entry?.metrics?.biomeShare ?? {}).filter(([, v]) => v > 0.002).sort((a, b) => b[1] - a[1]);
  const forms = Object.entries(entry?.metrics?.landformShare ?? {}).filter(([k, v]) => v > 0.0005 && k !== 'sea').sort((a, b) => b[1] - a[1]);
  const seabeds = Object.entries(entry?.metrics?.seabedShare ?? {}).filter(([k, v]) => v > 0.002 && k !== 'land').sort((a, b) => b[1] - a[1]);
  return `<section>
    <h2>Places</h2>
    ${regions.length ? `<div class="bodies">${regions.map((r) => `<a class="body-row" href="#/region/${encodeURIComponent(planetId)}/${encodeURIComponent(r.name)}">
      ${terrainIcon(r.setting)}<span class="name">${esc(r.name.replace(/-/g, ' '))}</span><span class="tag">${r.setting ? `${fmt(r.setting.tempC, 0)} °C` : ''}</span></a>`).join('')}</div>` : ''}
    <details ${regions.length ? '' : 'open'}><summary>Bake a place</summary>
    <div class="form">
      <div class="inline"><select id="placeKind" aria-label="Kind of place">
        ${biomes.length ? `<optgroup label="Land">${biomes.map(([k, v]) => `<option value="biome:${esc(k)}">${esc(k)}  ${pct(v, 0)}</option>`).join('')}</optgroup>` : ''}
        ${forms.length ? `<optgroup label="Landform">${forms.map(([k, v]) => `<option value="landform:${esc(k)}">${esc(k)}  ${pct(v, v < 0.01 ? 1 : 0)}</option>`).join('')}</optgroup>` : ''}
        ${seabeds.length ? `<optgroup label="Sea floor">${seabeds.map(([k, v]) => `<option value="seabed:${esc(k)}">${esc(k)}  ${pct(v, 0)}</option>`).join('')}</optgroup>` : ''}
      </select><select aria-label="Width" id="placeKm"><option value="2">2 km</option><option value="4" selected>4 km</option><option value="8">8 km</option></select></div>
      <button class="btn primary wide" id="bakePlace" title="Takes a minute or two" ${biomes.length || seabeds.length ? '' : 'disabled'}>Bake</button>
    </div></details>
  </section>`;
}

function wirePlaces(planetId, done) {
  const btn = $('#bakePlace');
  if (!btn) return;
  for (const field of [$('#placeKind'), $('#placeKm')]) {
    const key = `${planetId}:${field.id}`;
    const value = sessionStorage.getItem(key);
    if (Array.from(field.options).some((o) => o.value === value)) field.value = value;
    field.onchange = () => {
      sessionStorage.setItem(key, field.value);
      // A volcano or a trough does not fit in 4 km.
      if (/volcano|glacial|fjord|canyon/.test(field.value)) $('#placeKm').value = '8';
    };
  }
  btn.addEventListener('click', async () => {
    const [kind, name] = $('#placeKind').value.split(':');
    btn.disabled = true;
    await startBake('region', { planet: planetId, [kind]: name, km: Number($('#placeKm').value) }, () => { if (btn.isConnected) done(); });
    btn.disabled = false;
  });
}

async function systemView(id, selected) {
  const lib = store.library ?? await loadLibrary();
  const entry = lib.systems.find((s) => s.id === id);
  if (!entry) { view.className = ''; view.innerHTML = `<p class="dim">There is no star system called ${esc(id)}. <a href="#/">Library</a></p>`; return; }
  const { system, worlds } = entry;
  const asked = selected;
  selected = selected ?? system.bodies.find((b) => b.world && b.world.oceanFraction > 0 && b.surfaceK > 263 && b.surfaceK < 310)?.id ?? system.bodies[0].id;
  const star = selected === 'star';
  const body = star ? null : system.bodies.find((b) => b.id === selected);
  if (!star && !body) throw new Error(`There is no body called ${selected} in this system.`);
  const planetId = `${id}/worlds/${selected}`;
  const hasGlobe = !!worlds[selected];
  activeProject = () => ({
    scene: () => systemScene(system, body?.id),
    recipe: system.recipe, settings: { selected: body?.id }, system,
    globe: hasGlobe ? { id: planetId, recipe: worlds[selected].recipe, elements: body.composition?.elements } : null,
  });
  trail([[id]]);
  const from = encodeURIComponent(id);
  const head = star
    ? `<div class="eyebrow">${system.star.blackHole ? 'Black hole' : system.companion ? 'Two stars' : 'Star'}</div><h1>${esc(id)}</h1>`
    : `<div class="eyebrow">${body.parent === 'star' ? `${KIND_LABEL[body.kind]}${body.kind === 'rocky' ? ' planet' : ''}` : `Moon of ${esc(body.parent)}`}${system.recipe.edits?.[body.id] ? ', edited' : ''}</div><h1>${esc(body.name)}</h1>
      ${keyStats([['Mass', sig(body.massEarth, 3), 'Earths'], ['Radius', fmt(body.radiusKm, 0), 'km'], ['Gravity', body.composition ? fmt(body.composition.interior.gravity, 1) : '-', 'm/s²'], ['Surface', kToC(body.surfaceK), '°C']])}
      <div class="actions">${hasGlobe ? `<a class="btn primary" id="openWorld" href="#/planet/${encodeURIComponent(planetId)}">Open world</a>` : ''}<a class="btn" href="#/new/system?from=${from}&body=${encodeURIComponent(body.id)}">Edit</a></div>`;
  mount(`<div class="split">
    <aside class="tools">
      <div class="title"><h1>${esc(id)}</h1>${menu(icon('more'), `<a class="menu-item" href="system.html?system=${from}">Open full screen</a><a class="menu-item" href="cosmos.html">Deep space</a><button type="button" class="menu-item danger" id="del">Delete</button>`, 'System actions')}</div>
      <p class="dim">${bodyCounts(system)}</p>
      ${bodyList(id, system, selected, worlds)}
      <a class="btn wide" href="#/new/system?from=${from}">${icon('edit')}Edit system</a>
    </aside>
    <div class="stage"><div id="stageHost"></div>${switchHtml}</div>
    <div class="side">
      <div class="block">${head}</div>
      ${tabs('system-side', [
        ...(star ? [{ key: 'overview', label: 'Overview', html: starBlock(system) }] : bodyTabs(body, system)),
        { key: 'view', label: 'View', html: section('Motion', mirror('mode throw throwHole reset')) + section('Show', mirror('orbits names comets belts boost')) + section('Picture', mirror('detail exposure')) },
      ])}
    </div></div>`);
  const pick = (bodyId) => { location.hash = `#/system/${encodeURIComponent(id)}/${encodeURIComponent(bodyId)}`; };
  const showMap = () => {
    const holo = createHolo(holoCanvas());
    holo.set(systemScene(system, body && (body.parent === 'star' ? body.id : body.parent)));
    holo.onPick = pick;
  };
  viewSwitch({
    holo: showMap,
    real: () => showSystem(id, asked),
  });
  $('#openWorld')?.addEventListener('click', (e) => {
    // Fly there when the rendered system is on screen. The viewer reports when it arrives.
    if (scenes.key !== systemKey(id) || !scenes.view || scenes.quiet()) return;
    e.preventDefault();
    scenes.view.fly(body.id);
  });
  wireElementTips($('.side'), Object.fromEntries(body?.composition?.elements ?? []));
  $('#del').addEventListener('click', async () => {
    if (!confirm(`Delete the star system ${id}, its worlds and every place baked on them? This cannot be undone.`)) return;
    await api('delete', { path: id });
    store.library = null;
    location.hash = '#/';
  });
}

// ---- Planet page -----------------------------------------------------------------------

const FIELD_INFO = {
  radiusKm: ['Radius', 'km', 'Earth is 6371 km.'],
  oceanFraction: ['Sea cover', '', 'Share of the surface under sea.'],
  reliefKm: ['Relief', 'km', 'How high mountains and how deep basins get. Earth is about 6.'],
  plates: ['Tectonic plates', '', 'More plates, more and smaller continents.'],
  continentalShare: ['Continental plates', '', 'Share of plates that carry land.'],
  age: ['Age', '', '0 is young and jagged, 1 is old and worn down.'],
  equatorTempC: ['Equator temperature', '°C', 'Mean at sea level.'],
  poleTempC: ['Pole temperature', '°C', 'Mean at sea level.'],
  wetness: ['Wetness', '', '0 is bone dry, 1 is drenched. 0.5 is Earth.'],
  axialTiltDeg: ['Axial tilt', '°', 'More tilt, stronger seasons.'],
  craters: ['Craters', '', 'Rain and rivers wear them away.'],
};

/** Height, land and the share of each biome and sea floor. */
function surfacePane(entry) {
  const m = entry.metrics;
  if (!m) return '<p class="dim">No numbers for this bake.</p>';
  const bars = (share, skip) => {
    const rows = Object.entries(share ?? {}).filter(([k, v]) => v > 0.004 && k !== skip).sort((a, b) => b[1] - a[1]);
    return `<div class="elbars">${rows.map(([k, v]) => `<div class="elbar named"><span>${esc(k)}</span><span class="track"><span class="fill" style="width:${(v / rows[0][1]) * 100}%"></span></span><span class="pc">${pct(v, 1)}</span></div>`).join('')}</div>`;
  };
  return `<div class="stats">${stat('Highest', fmt(m.highestM, 0), 'm')}${stat('Lowest', fmt(m.lowestM, 0), 'm')}</div>`
    + section('Surface', bars(m.biomeShare, null))
    + (m.seabedShare ? section('Sea floor', bars(m.seabedShare, 'land')) : '');
}

async function planetView(id, regionName) {
  const lib = store.library ?? await loadLibrary();
  let entry = lib.planets.find((p) => p.id === id);
  let systemId = null;
  if (!entry && id.includes('/worlds/')) {
    systemId = id.split('/worlds/')[0];
    entry = lib.systems.find((s) => s.id === systemId)?.worlds[id.split('/worlds/')[1]];
  }
  if (!entry) { view.className = ''; view.innerHTML = `<p class="dim">There is no planet called ${esc(id)}. <a href="#/">Library</a></p>`; return; }
  const r = entry.recipe;
  const sysSystem = systemId ? lib.systems.find((s) => s.id === systemId)?.system : null;
  const sysBody = sysSystem?.bodies.find((b) => b.id === id.split('/worlds/')[1]) ?? null;
  activeProject = () => ({
    scene: () => ({ kind: 'planet', info: planetInfo(r) }),
    recipe: r, settings: { size: entry.faceSize ?? 256 },
    globe: { id, version: entry.bakedAt, recipe: r, elements: sysBody?.composition?.elements }, regionName,
  });
  const path = systemId ? [[systemId, `#/system/${encodeURIComponent(systemId)}/${encodeURIComponent(sysBody.id)}`]] : [];
  const title = sysBody ? sysBody.id : id;
  if (regionName) {
    trail([...path, [title, `#/planet/${encodeURIComponent(id)}`], [regionName]]);
    return regionView(id, entry, regionName);
  }
  trail([...path, [title]]);
  const recipePane = `${r.description ? `<p class="dim">${esc(r.description)}</p>` : ''}<div class="stats">${Object.entries(FIELD_INFO).map(([k, [name, unit]]) => stat(name, k === 'oceanFraction' || k === 'continentalShare' ? pct(r[k], 0) : fmt(r[k], 2), unit)).join('')}${stat('Atmosphere', AIR_LABEL[r.atmosphere])}${stat('Seed', esc(r.seed))}</div>`;
  mount(`<div class="split">
    <aside class="tools">
      <section id="spot" hidden></section>
      ${placesBlock(id, entry)}
    </aside>
    <div class="stage"><div id="stageHost"></div>${switchHtml}</div>
    <div class="side">
      <div class="block">
        <div class="title"><div><div class="eyebrow">${systemId ? 'World' : 'Planet'}</div><h1>${esc(sysBody?.name ?? r.id)}</h1></div>
          ${menu(icon('more'), `<a class="menu-item" href="index.html?planet=${encodeURIComponent(id)}">Open full screen</a>${systemId ? '' : '<button type="button" class="menu-item danger" id="del">Delete</button>'}`, 'Planet actions')}</div>
        ${keyStats([['Radius', fmt(r.radiusKm, 0), 'km'], ['Land', entry.metrics ? pct(entry.metrics.landFraction, 0) : '-', ''], ['Air', { none: 'None', thin: 'Thin', standard: 'Earth-like', thick: 'Thick' }[r.atmosphere], ''], ['Mean', sysBody ? kToC(sysBody.surfaceK) : fmt((r.equatorTempC + r.poleTempC) / 2, 0), '°C']])}
        ${systemId ? '' : `<div class="actions"><a class="btn" href="#/new/planet?from=${encodeURIComponent(id)}">Edit</a></div>`}
      </div>
      ${tabs('planet-side', [
        { key: 'surface', label: 'Surface', html: `${surfacePane(entry)}<details><summary>Recipe</summary>${recipePane}</details>` },
        { key: 'view', label: 'View', html: section('Weather', mirror('facts clouds pace spin aurora')) + section('Ice ages', mirror('ago playPast pastFacts')) + section('Light and air', mirror('sun season air airHeight')) + section('Picture', mirror('relief detail exposure')) },
        ...(sysBody?.composition ? bodyTabs(sysBody, sysSystem).filter((t) => t.key !== 'overview') : []),
      ])}
    </div></div>`);
  const sysEntry = systemId ? lib.systems.find((s) => s.id === systemId) : null;
  const body = sysEntry?.system.bodies.find((b) => b.id === id.split('/worlds/')[1]) ?? null;
  const moons = body ? sysEntry.system.bodies.filter((b) => b.parent === body.id).length : 0;
  const showHolo = () => holoPlanet(holoCanvas(), id, entry, { moons });
  viewSwitch({
    holo: showHolo,
    real: () => showPlanet(id, entry),
  });
  wirePlaces(id, () => route());
  onSpot = (spot) => showSpot(id, spot);
  $('#del')?.addEventListener('click', async () => {
    if (!confirm(`Delete the planet ${id} and every place baked on it? This cannot be undone.`)) return;
    await api('delete', { path: id });
    store.library = null;
    location.hash = '#/';
  });
}

function regionView(id, entry, name) {
  const region = entry.regions.find((r) => r.name === name);
  if (!region) throw new Error('Region unavailable. Return to the body to choose another region.');
  const src = `ground.html?planet=${encodeURIComponent(id)}&region=${encodeURIComponent(name)}`;
  const n = region.numbers, s = region.setting;
  delete document.body.dataset.mode;
  mount(`<div class="split">
    <aside class="tools">${placesBlock(id, entry)}</aside>
    <div class="stage"><div id="stageHost"></div><button class="btn skip" id="enter">Move with the keyboard</button></div>
    <div class="side">
      <div class="block">
        <div class="title"><div><div class="eyebrow">${s?.seabed ? 'Sea floor' : esc(s?.landformName ?? 'Place')}</div><h1>${esc(name.replace(/-/g, ' '))}</h1></div>
          ${menu(icon('more'), `<a class="menu-item" href="${src}">Open full screen</a>`, 'Place actions')}</div>
        ${n ? keyStats([['Width', fmt(region.sizeM / 1000, 1), 'km'], ['Water', pct(n.waterShare, 0)], ['Lowest', fmt(n.lowestM, 0), 'm'], ['Highest', fmt(n.highestM, 0), 'm']]) : ''}
      </div>
      ${tabs('ground-side', [
        { key: 'time', label: 'Time', html: section('Clock', mirror('hour month')) + section('Life', mirror('speed lifeFacts lifeChart warming burn lifeLog')) },
        { key: 'weather', label: 'Weather', html: section('Now', mirror('facts auto pace')) + section('By hand', mirror('clouds rain wind haze mist')) },
        { key: 'night', label: 'Sky', html: section('At night', mirror('shower meteors aurora')) },
        { key: 'picture', label: 'Picture', html: section('Camera', mirror('walk lens exposure detail sound')) },
      ])}
    </div>
  </div>`);
  showGround(id, region);
  wirePlaces(id, () => route());
  $$('.tools a').find((a) => a.hash === location.hash)?.setAttribute('aria-current', 'page');
  $('#enter').onclick = () => scenes.frame?.contentWindow.focus();
}

/** The facts of a spot picked on the globe, with a way to bake the ground there. */
function showSpot(id, spot) {
  const box = $('#spot'), names = store.defaults, sea = spot.heightM < 0 && spot.seabed > 0;
  const what = sea ? names.seabeds[spot.seabed - 1] : names.biomes[spot.biome];
  const angle = (v, pos, neg) => `${fmt(Math.abs(v), 1)}° ${v >= 0 ? pos : neg}`;
  box.hidden = false;
  box.innerHTML = `<h2>This spot</h2><div class="stats">${stat('Ground', esc(what))}${stat(sea ? 'Depth' : 'Height', fmt(Math.abs(spot.heightM), 0), 'm')}
    ${stat('Mean', fmt(spot.tempC, 0), '°C')}${stat('Rain', fmt(spot.rainMm, 0), 'mm/yr')}${stat('Lat.', angle(spot.latDeg, 'N', 'S'))}${stat('Long.', angle(spot.lonDeg, 'E', 'W'))}</div>
    <div class="actions"><button type="button" class="btn primary wide" id="bakeSpot">Bake this spot</button></div>`;
  $('#bakeSpot').onclick = async (e) => {
    e.currentTarget.disabled = true;
    const name = `${what}-${angle(spot.latDeg, 'n', 's')}-${angle(spot.lonDeg, 'e', 'w')}`.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    await startBake('region', { planet: id, lat: spot.latDeg.toFixed(3), lon: spot.lonDeg.toFixed(3), km: 4, name }, () => {
      if (box.isConnected) location.hash = `#/region/${encodeURIComponent(id)}/${encodeURIComponent(name)}`;
    });
  };
}

// ---- Editors ---------------------------------------------------------------------------

/** A label whose explanation shows on hover and is read out with the control. */
const tipped = (label, help) => (help ? `<span class="tipped" title="${esc(help)}">${label}</span>` : label);
function slider(name, label, value, min, max, step, unit = '', help = '', shown = null) {
  const p = ((value - min) / (max - min)) * 100;
  return `<div class="field"><label for="f-${name}">${tipped(label, help)}<output id="o-${name}">${shown ?? fmt(value, 3)}${unit ? ` ${unit}` : ''}</output></label>
    <input type="range" id="f-${name}" name="${name}" min="${min}" max="${max}" step="${step}" value="${value}" style="--p:${p}%"${help ? ` aria-description="${esc(help)}"` : ''}></div>`;
}
function paintSlider(input) { input.style.setProperty('--p', `${((input.value - input.min) / (input.max - input.min)) * 100}%`); }

const randomSeed = () => { const w = ['amber', 'basalt', 'cinder', 'drift', 'ember', 'fjord', 'glint', 'halo', 'iris', 'jade', 'krill', 'lumen', 'mica', 'nadir', 'opal', 'quartz', 'rime', 'sable', 'tide', 'umbra', 'vela', 'wren', 'zephyr']; return `${w[Math.floor(Math.random() * w.length)]}-${Math.floor(Math.random() * 900 + 100)}`; };
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

// Log sliders for quantities that span decades.
const toLog = (v) => Math.log10(v), fromLog = (x) => 10 ** x;

async function systemEditor(params) {
  const lib = store.library ?? await loadLibrary();
  const from = params.get('from');
  const existing = from ? lib.systems.find((s) => s.id === from) : null;
  const draft = sessionStorage.getItem('draft-system');
  sessionStorage.removeItem('draft-system');
  const key = location.hash;
  const saved = draft ? null : drafts.get(key);
  const recipe = saved?.recipe ?? (existing ? structuredClone(existing.system.recipe) : draft ? JSON.parse(draft) : { ...store.defaults.system, id: 'new-system', seed: randomSeed(), starMass: 1 });
  recipe.edits = recipe.edits ?? {};
  recipe.metallicity = recipe.metallicity ?? 0;
  recipe.centre = recipe.centre ?? 'star';
  recipe.comets = recipe.comets ?? 3;
  recipe.belts = recipe.belts ?? 1;
  const massSlider = () => (recipe.centre === 'black hole'
    ? slider('starMass', 'Mass', recipe.starMass, 0, 40, 0.5, '', 'In Sun masses, from 3. 0 lets the seed choose.', recipe.starMass ? fmt(recipe.starMass, 1) : 'from seed')
    : slider('starMass', 'Mass', recipe.starMass, 0, 8, 0.01, '', 'In Sun masses. 0 lets the seed choose. Below 0.08 is a brown dwarf.', recipe.starMass ? fmt(recipe.starMass, 2) : 'from seed'));
  recipe.companion = recipe.companion ?? 'none'; recipe.companionMass = recipe.companionMass ?? 0; recipe.companionAu = recipe.companionAu ?? 0;
  // Close pairs sit within an AU or two, wide ones out to thousands, so the slider for each has its own span.
  const pairSliders = () => (recipe.centre !== 'star' || recipe.companion === 'none' ? '' : slider('companionMass', 'Its mass', recipe.companionMass, 0, recipe.starMass || 1, 0.01, '', 'In Sun masses, at most the first star. 0 lets the seed choose.', recipe.companionMass ? fmt(recipe.companionMass, 2) : 'from seed')
    + slider('companionAu', 'Its distance in AU', recipe.companionAu, 0, recipe.companion === 'close' ? 2 : 1000, recipe.companion === 'close' ? 0.01 : 1, '', recipe.companion === 'close' ? 'Planets start outside about three times this. 0 lets the seed choose.' : 'Planets past about a fifth of this are lost. 0 leaves room for all of them.', recipe.companionAu ? fmt(recipe.companionAu, 2) : 'from seed'));
  let system = null;
  let selected = saved?.selected ?? params.get('body');
  const R = store.defaults.systemRanges;
  trail([...(existing ? [[from, `#/system/${encodeURIComponent(from)}`]] : []), [existing ? 'Edit system' : 'New system']]);
  view.className = 'full';
  view.innerHTML = `<div class="editor">
    <div class="col left">
      <div class="block"><div class="eyebrow">${existing ? 'Edit' : 'New'} star system</div><h1 id="title">${esc(recipe.id)}</h1><p class="dim" id="summary"></p></div>
      ${tabs('system-edit', [
        { key: 'star', label: 'Star', html: `<div class="form">
          <div class="field"><label for="f-centre">Centre</label><select id="f-centre"><option value="star" ${recipe.centre === 'star' ? 'selected' : ''}>Star</option><option value="black hole" ${recipe.centre === 'black hole' ? 'selected' : ''}>Black hole</option></select></div>
          <div id="massField">${massSlider()}</div>
          <div class="field" id="pairField" ${recipe.centre === 'star' ? '' : 'hidden'}><label for="f-companion">Second star</label><select id="f-companion">${[['none', 'None'], ['close', 'Close pair, planets round both'], ['wide', 'Wide pair, planets round one']].map(([v, t]) => `<option value="${v}" ${recipe.companion === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
          <div id="pairSliders">${pairSliders()}</div>
          ${slider('metallicity', 'Metallicity', recipe.metallicity, R.metallicity[0], R.metallicity[1], 0.01, '[Fe/H]', 'Heavy elements against the Sun. Metal-rich stars form more giant planets.')}
          </div><div id="starStats"></div>` },
        { key: 'planets', label: 'Planets', html: `<div class="form">
          ${slider('planets', 'How many', recipe.planets, R.planets[0], R.planets[1], 1, '', '0 lets the seed choose.', recipe.planets || 'from seed')}
          ${slider('moons', 'Moons', recipe.moons, R.moons[0], R.moons[1], 0.05, '', '0 is none, 1 is usual, 2 is twice as many.')}
          ${slider('comets', 'Comets', recipe.comets, R.comets[0], R.comets[1], 1, '', 'The first one crosses the orbit of a temperate world and gives it meteor showers.', recipe.comets)}
          ${slider('belts', 'Belts', recipe.belts, R.belts[0], R.belts[1], 0.05, '', 'Debris in the asteroid and ice belts. 0 is none, 1 is like the solar system.')}
          <label class="toggle"><input type="checkbox" id="f-habitable" ${recipe.habitable ? 'checked' : ''}> One in the habitable zone</label></div>` },
        { key: 'name', label: 'Name', html: `<div class="form">
          <div class="field"><label for="f-id">${tipped('Name', 'Lowercase letters, digits and dashes. Also the folder name under out/.')}</label><input type="text" id="f-id" value="${esc(recipe.id)}" spellcheck="false"></div>
          <div class="field"><label for="f-seed">${tipped('Seed', 'The same seed always gives the same system.')}</label><input type="text" id="f-seed" value="${esc(recipe.seed)}" spellcheck="false"></div>
          <div class="field"><label for="f-description">Notes</label><textarea id="f-description">${esc(recipe.description)}</textarea></div></div>` },
      ])}
      <div class="bakebar"><button class="btn" id="dice" title="Try another seed">${icon('reroll')}Reroll</button><button class="btn primary" id="bake" title="Make a globe for every rocky world">Bake</button></div>
    </div>
    <div class="col mid stage"><div id="stageHost"><canvas class="holo" id="holo"></canvas></div><div class="errors" id="errors" role="alert"></div>${switchHtml}</div>
    <div class="col right" id="bodyPanel"></div>
  </div>`;
  const root = $('.editor');
  rememberEdit = () => {
    lastEdit = key;
    drafts.set(key, { recipe, selected });
  };


  activeProject = () => ({ recipe, system, settings: { selected }, editor: true });
  let revision = 0;
  const update = debounce(async () => {
    if (!root.isConnected) return;
    const request = ++revision;
    $('#errors').textContent = '';
    try {
      const result = await api('system/preview', { recipe });
      if (!root.isConnected || request !== revision) return;
      system = result;
    } catch (err) {
      if (root.isConnected && request === revision) $('#errors').textContent = err.message;
      return;
    }
    if (!system.bodies.find((b) => b.id === selected)) selected = system.bodies.find((b) => b.world && b.world.oceanFraction > 0 && b.surfaceK > 263 && b.surfaceK < 310)?.id ?? system.bodies[0].id;
    $('#starStats').innerHTML = starBlock(system);
    $('#summary').textContent = bodyCounts(system);
    drawOrrery();
    drawBody();
  }, 260);

  let holo = null;
  const makeHolo = () => {
    holo = createHolo(holoCanvas());
    holo.onPick = (id) => { selected = id; drawOrrery(); drawBody(); };
    if (system) drawOrrery();
  };
  const drawOrrery = () => holo?.canvas.isConnected && holo.set(systemScene(system, selected?.replace(/\d+$/, '')));
  const baked = lib.systems.some((x) => x.id === recipe.id);
  viewSwitch({
    holo: makeHolo,
    real: baked ? () => { holo = null; showSystem(recipe.id); } : null,
    noReal: 'Bake the system to see it rendered.',
  });

  function drawBody() {
    const body = system.bodies.find((b) => b.id === selected);
    const edit = recipe.edits[body.id] ?? {};
    const rocky = body.kind === 'rocky';
    const c = body.composition;
    const iron = edit.iron ?? c.bulk.iron, water = edit.water ?? c.bulk.water;
    const panel = $('#bodyPanel');
    const focused = panel.contains(document.activeElement) ? document.activeElement.id : null;
    const expanded = $('details', panel)?.open;
    const parent = body.parent === 'star' ? null : system.bodies.find((b) => b.id === body.parent);
    panel.innerHTML = `
      <div class="block">
        <div class="field"><label class="sr" for="bodyPick">Body</label>${bodyPicker(system, body.id)}</div>
        ${keyStats([['Radius', fmt(body.radiusKm, 0), 'km'], ['Density', fmt(c.interior.density / 1000, 2), 'g/cm³'], ['Gravity', fmt(c.interior.gravity, 1), 'm/s²'], ['Surface', kToC(body.surfaceK), '°C']])}
      </div>
      ${tabs('system-edit-body', [{ key: 'shape', label: 'Edit', html: `<div class="form">
        ${slider('massEarth', 'Mass', toLog(body.massEarth), -3, 3.7, 0.01, 'Earths', 'Past 10 Earth masses a planet pulls in gas and becomes a giant.', sig(body.massEarth, 3))}
        ${rocky ? slider('iron', 'Iron core', iron, 0.01, 0.9, 0.01, '', 'Share of the mass in the core. Earth is 0.32, Mercury 0.7.', pct(iron, 0)) : ''}
        ${rocky ? slider('water', 'Water and ice', water, 0, 0.8, 0.0005, '', 'Earth holds 0.0002 to 0.001. Icy moons hold 0.3 to 0.5.', water < 0.01 ? sig(water, 2) : pct(water, 1)) : ''}
        <details ${expanded ? 'open' : ''}><summary>Orbit and tilt</summary>
        ${slider('a', parent ? 'Distance from planet' : 'Distance from star', toLog(body.orbit.a), parent ? toLog(Math.max(body.orbit.a / 20, 1e-6)) : -1.7, parent ? toLog(body.orbit.a * 5) : 2.3, 0.005, parent ? 'km' : 'AU', '', parent ? fmt(body.orbit.a * AU_KM, 0) : fmt(body.orbit.a, 3))}
        ${slider('e', 'Eccentricity', body.orbit.e, 0, 0.9, 0.005, '', '0 is a circle.', fmt(body.orbit.e, 3))}
        ${slider('axialTiltDeg', 'Axial tilt', body.axialTiltDeg, 0, 180, 0.5, '°', '', fmt(body.axialTiltDeg, 1))}</details>
        ${recipe.edits[body.id] ? '<button class="btn" id="reset">Undo all changes to this body</button>' : ''}
      </div>` }, ...bodyTabs(body, system)])}`;
    $('#bodyPick', panel).addEventListener('change', (e) => { selected = e.target.value; drawOrrery(); drawBody(); });
    $('#reset', panel)?.addEventListener('click', () => { delete recipe.edits[body.id]; update(); });
    for (const input of $$('input[type=range]', panel)) {
      input.addEventListener('input', () => {
        paintSlider(input);
        const key = input.name;
        let v = Number(input.value);
        if (key === 'massEarth' || key === 'a') v = fromLog(v);
        const out = $(`#o-${key}`, panel);
        out.textContent = key === 'massEarth' ? `${sig(v, 3)} Earths` : key === 'a' ? (parent ? `${fmt(v * AU_KM, 0)} km` : `${fmt(v, 3)} AU`) : key === 'iron' ? pct(v, 0) : key === 'water' ? (v < 0.01 ? sig(v, 2) : pct(v, 1)) : fmt(v, 3);
        const e = (recipe.edits[body.id] ??= {});
        e[key] = key === 'massEarth' || key === 'a' ? Number(v.toPrecision(5)) : v;
        if (key === 'iron' || key === 'water') { e.iron = e.iron ?? iron; e.water = e.water ?? water; if (e.iron + e.water > 0.98) e.water = Math.max(0, 0.98 - e.iron); }
        update();
      });
    }
    if (focused) document.getElementById(focused)?.focus({ preventScroll: true });
    wireElementTips(panel, Object.fromEntries(c.elements));
  }

  const bind = (id, key, parse = (v) => v) => {
    const el = $(`#f-${id}`);
    el.addEventListener('input', () => {
      if (el.type === 'range') paintSlider(el);
      recipe[key] = parse(el.type === 'checkbox' ? el.checked : el.value);
      if (id === 'id') $('#title').textContent = recipe.id;
      const out = $(`#o-${id}`);
      if (out) out.textContent = id.startsWith('companion') ? (recipe[key] ? fmt(recipe[key], 2) : 'from seed') : id === 'starMass' ? (recipe.starMass ? fmt(recipe.starMass, 2) : 'from seed') : id === 'planets' ? (recipe.planets || 'from seed') : id === 'comets' ? recipe.comets : id === 'metallicity' ? `${fmt(recipe.metallicity, 2)} [Fe/H]` : fmt(recipe[key], 2);
      update();
    });
  };
  bind('id', 'id', (v) => v.toLowerCase().replace(/[^a-z0-9-]+/g, '-'));
  bind('seed', 'seed');
  bind('description', 'description');
  const bindMass = () => bind('starMass', 'starMass', (v) => { const m = Number(v), least = recipe.centre === 'black hole' ? 3 : 0.08; const mass = m > 0 && m < least ? least : m; if (mass && recipe.companionMass > mass) recipe.companionMass = mass; return mass; });
  bindMass();
  const bindPair = () => {
    if (!$('#f-companionMass')) return;
    bind('companionMass', 'companionMass', (v) => { const m = Number(v); return m > 0 && m < 0.08 ? 0.08 : m; });
    bind('companionAu', 'companionAu', Number);
  };
  const showPair = () => { $('#pairField').hidden = recipe.centre !== 'star'; $('#pairSliders').innerHTML = pairSliders(); bindPair(); };
  bindPair();
  $('#f-companion').addEventListener('change', (e) => { recipe.companion = e.target.value; recipe.companionMass = 0; recipe.companionAu = 0; showPair(); update(); });
  $('#f-centre').addEventListener('change', (e) => {
    recipe.centre = e.target.value;
    // Each kind has its own span of masses, so start from a common one.
    recipe.starMass = recipe.centre === 'black hole' ? 10 : 1;
    if (recipe.centre === 'black hole') { recipe.companion = 'none'; $('#f-companion').value = 'none'; }
    showPair();
    $('#massField').innerHTML = massSlider();
    bindMass();
    update();
  });
  bind('metallicity', 'metallicity', Number);
  bind('planets', 'planets', Number);
  bind('moons', 'moons', Number);
  bind('comets', 'comets', Number);
  bind('belts', 'belts', Number);
  bind('habitable', 'habitable');
  $('#dice').addEventListener('click', () => { recipe.seed = randomSeed(); $('#f-seed').value = recipe.seed; recipe.edits = {}; update(); });
  $('#bake').addEventListener('click', async () => {
    const latest = await loadLibrary();
    if (!root.isConnected) return;
    if (latest.planets.some((p) => p.id === recipe.id)) return toast('This name belongs to a single planet. Choose a different system name.');
    const replacing = latest.systems.some((s) => s.id === recipe.id);
    if (replacing && !confirm(`There is already a system called ${recipe.id}. Replace it? Places already baked on its worlds stay, but may no longer match.`)) return;
    $('#bake').disabled = true;
    const id = recipe.id;
    await startBake('bake', { recipe }, () => finishBake(root, key, `#/system/${encodeURIComponent(id)}`));
    if (root.isConnected) $('#bake').disabled = false;
  });
  update();
}

async function planetEditor(params) {
  const lib = store.library ?? await loadLibrary();
  const from = params.get('from');
  const existing = from ? lib.planets.find((p) => p.id === from) : null;
  const D = store.defaults;
  const key = location.hash;
  const saved = drafts.get(key);
  const recipe = saved?.recipe ?? (existing ? structuredClone(existing.recipe) : { ...D.planet, id: 'new-planet', seed: randomSeed() });
  const physics = saved?.physics ?? { iron: 0.32, water: 0.0005 };
  const R = D.planetRanges;
  const shownRange = { radiusKm: [500, 20000], equatorTempC: [-200, 1200], poleTempC: [-250, 1200], reliefKm: [0.5, 30] };
  const steps = { radiusKm: 10, oceanFraction: 0.01, reliefKm: 0.1, plates: 1, continentalShare: 0.01, age: 0.01, equatorTempC: 1, poleTempC: 1, wetness: 0.01, axialTiltDeg: 0.5, craters: 0.01 };
  const fieldSliders = (keys) => keys.map((k) => { const [name, unit, help] = FIELD_INFO[k]; const [lo, hi] = shownRange[k] ?? R[k]; return slider(k, name, recipe[k], lo, hi, steps[k], unit, help, k === 'oceanFraction' || k === 'continentalShare' ? pct(recipe[k], 0) : fmt(recipe[k], 2)); }).join('');
  trail([...(existing ? [[from, `#/planet/${encodeURIComponent(from)}`]] : []), [existing ? 'Edit planet' : 'New planet']]);
  view.className = 'full';
  view.innerHTML = `<div class="editor planet">
    <div class="col left">
      <div class="block"><div class="eyebrow">${existing ? 'Edit' : 'New'} planet</div><h1 id="title">${esc(recipe.id)}</h1></div>
      ${tabs('planet-edit', [
        { key: 'basics', label: 'Basics', html: `<div class="form">
          <div class="field"><label for="example">Start from</label><select id="example"><option value="">Current settings</option>${D.examples.filter((e) => e.recipe.kind !== 'system').map((e) => `<option value="${esc(e.name)}">${esc(e.name)}</option>`).join('')}</select></div>
          <div class="field"><label for="f-id">Name</label><input type="text" id="f-id" value="${esc(recipe.id)}" spellcheck="false"></div>
          <div class="field"><label for="f-seed">${tipped('Seed', 'The same seed always gives the same planet.')}</label><input type="text" id="f-seed" value="${esc(recipe.seed)}" spellcheck="false"></div>
          <div class="field"><label>Atmosphere</label><div class="seg" id="air">${D.atmospheres.map((a) => `<button data-air="${a}" class="${recipe.atmosphere === a ? 'on' : ''}">${AIR_LABEL[a].replace(' air', '').replace('Earth-like', 'Earth')}</button>`).join('')}</div></div></div>` },
        { key: 'shape', label: 'Shape', html: `<div class="form">${fieldSliders(['radiusKm', 'oceanFraction', 'reliefKm', 'plates', 'continentalShare', 'age', 'craters'])}</div>` },
        { key: 'climate', label: 'Climate', html: `<div class="form">${fieldSliders(['equatorTempC', 'poleTempC', 'wetness', 'axialTiltDeg'])}</div>` },
        { key: 'makeup', label: 'Make-up', html: `<div class="form">
          ${slider('pIron', 'Iron core', physics.iron, 0.01, 0.9, 0.01, '', 'Share of the mass. Sets the mass this radius needs.', pct(physics.iron, 0))}
          ${slider('pWater', 'Water and ice', physics.water, 0, 0.6, 0.0005, '', 'Share of the mass. Earth holds 0.0002 to 0.001.', sig(physics.water, 2))}</div>` },
      ])}
      <div class="bakebar"><button class="btn" id="dice" title="Try another seed">${icon('reroll')}Reroll</button><select aria-label="Resolution" id="size"><option value="128">Quick</option><option value="256" selected>Standard</option><option value="512">Fine</option></select><button class="btn primary" id="bake">Bake</button></div>
    </div>
    <div class="col mid">
      <div class="stage"><div id="stageHost"></div><div class="errors" id="errors" role="alert"></div>${switchHtml}</div>
      <div class="side" id="physics"></div>
    </div>
  </div>`;
  const root = $('.editor');
  if (saved) $('#size').value = saved.size;
  rememberEdit = () => {
    lastEdit = key;
    drafts.set(key, { recipe, physics, size: $('#size').value });
  };

  let holo = null, preview = null, mode = 'holo';
  activeProject = () => ({
    recipe, editor: true, settings: { physics, size: Number($('#size').value) },
  });
  const paint = async () => {
    if (!preview) return;
    if (mode === 'real') {
      const id = preview.planet;
      scenes.show({ key: planetKey(id), title: 'Preview', src: `index.html?${query({ planet: id, embed: 1, turn: 1, dist: 2.7 })}` });
      return;
    }
    if (!holo?.canvas.isConnected) holo = createHolo(holoCanvas());
    const current = preview;
    const map = await loadHoloMap(current.planet);
    if (!root.isConnected || current !== preview) return;
    if (map && mode === 'holo') holo.set({ kind: 'planet', map, info: planetInfo(recipe) });
  };
  viewSwitch({
    holo: () => { mode = 'holo'; paint(); },
    real: () => { mode = 'real'; holo = null; paint(); },
  });
  let revision = 0;
  const refresh = debounce(async () => {
    const request = ++revision;
    if (!root.isConnected) return;
    $('#errors').textContent = '';
    if (recipe.atmosphere === 'none') recipe.oceanFraction = 0;
    try {
      const result = await api('planet/preview', { recipe });
      if (!root.isConnected || request !== revision) return;
      preview = result;
      await paint();
    } catch (err) { if (root.isConnected) $('#errors').textContent = err.message; }
  }, 450);
  const refreshPhysics = debounce(async () => {
    try {
      const out = await api('planet/physics', { radiusKm: recipe.radiusKm, iron: physics.iron, water: physics.water, meanC: (recipe.equatorTempC + recipe.poleTempC) / 2 });
      if (!root.isConnected) return;
      const c = out.composition, i = c.interior;
      const holds = recipe.atmosphere === 'none' || c.atmosphere.kept.includes('CO2');
      $('#physics').innerHTML = `<div class="block">
        ${keyStats([['Mass', sig(out.massEarth, 3), 'Earths'], ['Density', fmt(i.density / 1000, 2), 'g/cm³'], ['Gravity', fmt(i.gravity, 1), 'm/s²'], ['Escape', fmt(i.escapeKms, 1), 'km/s']])}
        ${holds ? '' : '<p class="errors">Too small or too hot to keep this air for long.</p>'}</div>
        ${tabs('planet-physics', [
          { key: 'interior', label: 'Interior', html: section('By mass', layerBar(c.bulk)) + section('Layers', crossSection(i)) + section('Centre', `<div class="stats">${stat('Pressure', fmt(i.centralPressureGPa, 0), 'GPa')}${stat('Moment of inertia', fmt(i.inertiaFactor, 3), 'MR²')}</div>`) },
          { key: 'air', label: 'Air', html: gasChips(c.atmosphere, recipe.atmosphere === 'none' ? [] : c.air) },
          { key: 'elements', label: 'Elements', html: section('Most common, by mass', elementBars(c.elements)) + section('All', periodicTable(Object.fromEntries(c.elements), true)) },
        ])}`;
      wireElementTips($('#physics'), Object.fromEntries(c.elements));
    } catch (err) { if (root.isConnected) $('#physics').innerHTML = `<div class="block errors">${esc(err.message)}</div>`; }
  }, 350);
  const show = (k) => { const out = $(`#o-${k}`); if (!out) return; const v = recipe[k]; const unit = FIELD_INFO[k]?.[1]; out.textContent = (k === 'oceanFraction' || k === 'continentalShare' ? pct(v, 0) : fmt(v, 2)) + (unit ? ` ${unit}` : ''); };
  for (const k of Object.keys(FIELD_INFO)) {
    const el = $(`#f-${k}`);
    el.addEventListener('input', () => { paintSlider(el); recipe[k] = Number(el.value); if (k === 'equatorTempC' && recipe.poleTempC > recipe.equatorTempC) { recipe.poleTempC = recipe.equatorTempC; $('#f-poleTempC').value = recipe.poleTempC; show('poleTempC'); } show(k); refresh(); if (['radiusKm', 'equatorTempC', 'poleTempC'].includes(k)) refreshPhysics(); });
  }
  for (const [id, key, fmtv] of [['pIron', 'iron', (v) => pct(v, 0)], ['pWater', 'water', (v) => sig(v, 2)]]) {
    const el = $(`#f-${id}`);
    el.addEventListener('input', () => { paintSlider(el); physics[key] = Number(el.value); $(`#o-${id}`).textContent = fmtv(physics[key]); refreshPhysics(); });
  }
  $('#f-id').addEventListener('input', (e) => { recipe.id = e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, '-'); $('#title').textContent = recipe.id; });
  $('#f-seed').addEventListener('input', (e) => { recipe.seed = e.target.value; refresh(); });
  $('#dice').addEventListener('click', () => { recipe.seed = randomSeed(); $('#f-seed').value = recipe.seed; refresh(); });
  $$('#air button').forEach((b) => b.addEventListener('click', () => { recipe.atmosphere = b.dataset.air; $$('#air button').forEach((x) => x.classList.toggle('on', x === b)); refresh(); }));
  $('#example').addEventListener('change', (e) => {
    const ex = D.examples.find((x) => x.name === e.target.value);
    if (!ex) return;
    Object.assign(recipe, { ...D.planet, ...ex.recipe, id: recipe.id });
    for (const k of Object.keys(FIELD_INFO)) { $(`#f-${k}`).value = recipe[k]; paintSlider($(`#f-${k}`)); show(k); }
    $$('#air button').forEach((x) => x.classList.toggle('on', x.dataset.air === recipe.atmosphere));
    $('#f-seed').value = recipe.seed;
    refresh(); refreshPhysics();
  });
  $('#bake').addEventListener('click', async () => {
    const latest = await loadLibrary();
    if (!root.isConnected) return;
    if (latest.systems.some((p) => p.id === recipe.id)) return toast('This name belongs to a system. Choose a different planet name.');
    if (latest.planets.some((p) => p.id === recipe.id) && !confirm(`There is already a planet called ${recipe.id}. Replace it? Places already baked on it stay, but may no longer match.`)) return;
    const id = recipe.id;
    await startBake('bake', { recipe, size: Number($('#size').value) }, () => finishBake(root, key, `#/planet/${encodeURIComponent(id)}`));
  });
  refresh(); refreshPhysics();
}

// ---- Elements page -------------------------------------------------------------------

function elementsView(symbol) {
  view.className = '';
  const cats = [...new Set(store.elements.map((e) => e.category))];
  view.innerHTML = `<section class="elements">${periodicTable()}
    <div class="legend">${cats.map((c) => `<span><i class="${catClass(c)}"></i>${esc(c)}</span>`).join('')}</div>
    <p class="source">Weights: IUPAC 2021. Densities: CRC Handbook. Sun: Asplund et al. 2009.</p></section>`;
  wireElementTips(view);
  $(`[data-el="${CSS.escape(symbol ?? '')}"]`)?.focus();
}

// ---- Router ---------------------------------------------------------------------------

async function route() {
  camera.set(false);
  onSpot = null;
  files.reset();
  activeProject = null;
  rememberEdit?.();
  rememberEdit = null;
  document.title = 'Space Sandbox';
  $('#trail').replaceChildren();
  $('#sceneStatus').textContent = '';
  clean.hidden = panels.hidden = true;
  view.scrollTop = 0;
  view.focus({ preventScroll: true });
  $('#tip').style.display = 'none';
  toggleView = null;
  delete document.body.dataset.mode;
  const [path, query] = location.hash.slice(1).split('?');
  const parts = (path || '/').split('/').filter(Boolean).map(decodeURIComponent);
  const params = new URLSearchParams(query ?? '');
  const nav = parts[0] === 'elements' ? 'elements' : 'library';
  $$('nav a').forEach((a) => a.toggleAttribute('aria-current', a.dataset.nav === nav));
  try {
    const hash = location.hash;
    if (parts.length && !store.library) await loadLibrary();
    if (hash !== location.hash) return;
    if (!parts.length) await libraryView();
    else if (parts[0] === 'region') await planetView(parts[1], parts[2]);
    else if (parts[0] === 'system') await systemView(parts[1], parts[2]);
    else if (parts[0] === 'planet') await planetView(parts.slice(1).join('/'));
    else if (parts[0] === 'new' && parts[1] === 'system') await systemEditor(params);
    else if (parts[0] === 'new' && parts[1] === 'planet') await planetEditor(params);
    else if (parts[0] === 'elements') { document.title = 'Elements, Space Sandbox'; elementsView(parts[1]); }
    else location.hash = '#/';
    files.refresh();
    clean.hidden = panels.hidden = !$('#stageHost');
    fitFrame();
  } catch (err) {
    view.className = '';
    view.innerHTML = `<section class="problem"><h1>This page did not load</h1><p class="errors">${esc(err.message)}</p><p class="dim">Check that <code>space-sandbox view</code> is still running.</p></section>`;
  }
}

addEventListener('hashchange', route);
await loadBase();
await route();
if (!store.library) await loadLibrary();
pollJobs();
window.__studioReady = true;
