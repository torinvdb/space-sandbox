// The studio: a library of everything baked, editors for star systems and
// planets with live previews on the holo table, and the physics of every world.
// Plain JavaScript, no libraries. Talks to the local server under /api/studio.

import { createHolo, loadHoloMap } from './holo.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const view = $('#view');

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
    requestAnimationFrame(draw);
  };
  addEventListener('resize', resize);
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

function systemScene(system, selected = null) {
  return {
    kind: 'system', system, selected,
    starRgb: cssRgb(starColour(system.star.temperatureK)),
    colours: Object.fromEntries(system.bodies.map((b) => [b.id, cssRgb(bodyColour(b))])),
  };
}

/** Readouts beside a planet hologram. */
function planetLabels(recipe, metrics, body) {
  const labels = [['Radius', `${fmt(body?.radiusKm ?? recipe.radiusKm, 0)} km`]];
  if (body?.composition) labels.push(['Gravity', `${fmt(body.composition.interior.gravity, 2)} m/s²`]);
  labels.push(['Sea', pct(metrics ? 1 - metrics.landFraction : recipe.oceanFraction, 0)]);
  if (body?.composition) labels.push(['Density', `${fmt(body.composition.interior.density / 1000, 2)} g/cm³`]);
  labels.push(['Air', AIR_LABEL[recipe.atmosphere] ?? '-']);
  labels.push(['Mean', `${fmt(body ? kToC(body.surfaceK) : (recipe.equatorTempC + recipe.poleTempC) / 2, 0)} °C`]);
  return labels;
}

function planetInfo(recipe, metrics, body = null, moons = 0, labels = true) {
  return {
    atmosphere: recipe.atmosphere, tiltDeg: recipe.axialTiltDeg, moons,
    hot: recipe.equatorTempC > 100, labels: labels ? planetLabels(recipe, metrics, body) : null,
  };
}

/** A holo table on a canvas, showing a baked planet. */
async function holoPlanet(canvas, planetId, entry, opts = {}) {
  const holo = createHolo(canvas, opts);
  const map = await loadHoloMap(planetId, entry?.bakedAt ?? '');
  if (map) holo.set({ kind: 'planet', map, info: planetInfo(map.recipe, entry?.metrics, opts.body, opts.moons ?? 0, !opts.mini) });
  return holo;
}

const stageChrome = '<div class="frame"></div><div class="ruler l"></div><div class="ruler r"></div>';

// ---- Holo or rendered ----------------------------------------------------------------
// Every stage can show the hologram or the rendered view. The last choice is kept,
// so the next page opens the same way. V switches from the keyboard.

const switchHtml = '<div class="seg mode" id="mode" style="width:240px"><button data-mode="holo">Holo</button><button data-mode="real">Rendered</button></div>';
let toggleView = null;

/**
 * Wires the #mode switch. holo() and real() fill the stage; real is null when there is
 * nothing rendered to show yet, and noReal says why.
 */
function viewSwitch({ holo, real, holoHint, realHint, noReal = '' }) {
  const buttons = $$('#mode button');
  const realBtn = buttons.find((b) => b.dataset.mode === 'real');
  realBtn.disabled = !real;
  realBtn.title = real ? 'Rendered view (V)' : noReal;
  buttons.find((b) => b.dataset.mode === 'holo').title = 'Holo table (V)';
  const show = (mode) => {
    if (mode === 'real' && !real) mode = 'holo';
    buttons.forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    (mode === 'real' ? real : holo)();
    const hint = $('#hint');
    if (hint) hint.textContent = mode === 'real' ? realHint : holoHint;
    return mode;
  };
  let mode = show(localStorage.getItem('view') === 'real' ? 'real' : 'holo');
  const pick = (m) => { mode = show(m); localStorage.setItem('view', m); };
  buttons.forEach((b) => b.addEventListener('click', () => pick(b.dataset.mode)));
  toggleView = () => { if (real) pick(mode === 'real' ? 'holo' : 'real'); };
}

addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() !== 'v' || e.metaKey || e.ctrlKey || e.altKey || e.target.closest?.('input, textarea, select')) return;
  toggleView?.();
});

const frameSrc = (src, title) => `<iframe src="${src}" title="${title}"></iframe>`;

// ---- Tabs, menus and key stats -------------------------------------------------------

/**
 * A tab bar over panes. items: [{ key, label, count, html }]. The open tab is kept per
 * group for the session, so moving between bodies keeps you on the same tab.
 */
function tabs(group, items) {
  items = items.filter(Boolean);
  const saved = sessionStorage.getItem(`tab-${group}`);
  const open = items.some((t) => t.key === saved) ? saved : items[0].key;
  return `<div class="tabs" data-tabs="${group}"><div class="tabbar" role="tablist">${items.map((t) => `<button type="button" role="tab" data-tab="${t.key}" class="${t.key === open ? 'on' : ''}" aria-selected="${t.key === open}">${esc(t.label)}${t.count ? `<span class="count">${t.count}</span>` : ''}</button>`).join('')}</div>
    ${items.map((t) => `<div class="pane" role="tabpanel" data-pane="${t.key}" ${t.key === open ? '' : 'hidden'}>${t.html}</div>`).join('')}</div>`;
}

document.addEventListener('click', (e) => {
  const tab = e.target.closest('[data-tab]');
  if (tab) {
    const box = tab.closest('[data-tabs]');
    for (const b of $$(':scope > .tabbar > [data-tab]', box)) { const on = b === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); }
    for (const pane of $$(':scope > [data-pane]', box)) pane.hidden = pane.dataset.pane !== tab.dataset.tab;
    sessionStorage.setItem(`tab-${box.dataset.tabs}`, tab.dataset.tab);
  }
  // Drop-down menus: one open at a time, closed by any click outside.
  const opener = e.target.closest('[data-menu]');
  for (const m of $$('.menu.open')) if (m !== opener?.parentElement) m.classList.remove('open');
  if (opener) opener.parentElement.classList.toggle('open');
});

const menu = (label, items) => `<div class="menu"><button type="button" class="btn" data-menu>${label}<span class="caret"></span></button><div class="menu-list">${items}</div></div>`;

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
  const rows = interior.layers.map((l) => `<tr><td><i class="L-${l.material}" style="display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:6px"></i>${esc(l.phases.join(', '))}</td><td>${fmt(l.outerKm, 0)} km</td></tr>
    <tr><td class="faint" style="padding-left:14px">${fmt(l.meanDensity / 1000, 2)} g/cm³, ${fmt(l.bottomGPa, l.bottomGPa < 10 ? 1 : 0)} to ${fmt(l.topGPa, l.topGPa < 10 ? 1 : 0)} GPa</td><td></td></tr>`).join('');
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
  const cell = (e) => `<div class="cell ${catClass(e.category)}${e.synthetic ? ' synthetic' : ''}${lit(e)}" data-el="${e.symbol}"><span class="z">${e.z}</span><span class="s">${e.symbol}</span></div>`;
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
  root.addEventListener('pointermove', (ev) => {
    const el = ev.target.closest('[data-el]');
    if (!el) { tip.style.display = 'none'; return; }
    const e = bySymbol[el.dataset.el];
    const f = fractions?.[e.symbol];
    tip.innerHTML = `<b>${esc(e.name)}</b> <span class="dim">${e.symbol} · ${e.z}</span>
      <div class="row"><span>Atomic weight</span><span>${e.mass}</span></div>
      <div class="row"><span>Density</span><span>${e.density === null ? '-' : `${e.density} g/cm³`}</span></div>
      <div class="row"><span>At 20 °C</span><span>${e.phase}</span></div>
      <div class="row"><span>Group</span><span>${esc(e.category)}</span></div>
      ${e.solarLogEps !== null ? `<div class="row"><span>In the Sun</span><span>${sig(10 ** (e.solarLogEps - 12), 3)} per H</span></div>` : ''}
      ${f !== undefined ? `<div class="row"><span>Share of this body</span><span>${f < 0.001 ? sig(f * 100, 2) : fmt(f * 100, 3)}%</span></div>` : fractions ? '<div class="row"><span>Share of this body</span><span>trace</span></div>' : ''}
      ${e.synthetic ? '<div class="row"><span>Made in labs, not found in bulk</span><span></span></div>' : ''}`;
    tip.style.display = 'block';
    const x = Math.min(ev.clientX + 16, innerWidth - tip.offsetWidth - 10), y = Math.min(ev.clientY + 16, innerHeight - tip.offsetHeight - 10);
    tip.style.left = `${x}px`; tip.style.top = `${y}px`;
  });
  root.addEventListener('pointerleave', () => { tip.style.display = 'none'; });
}

function gasChips(atm, air) {
  const kept = atm.kept.map((g) => `<span class="chip good">${g}</span>`).join('');
  const lost = atm.lost.map((g) => `<span class="chip bad">${g}</span>`).join('');
  const main = air?.length ? `<div class="legend" style="margin-top:10px">${air.map(([g, s]) => `<span>${g} <span class="num">${pct(s, s < 0.01 ? 2 : 0)}</span></span>`).join('')}</div>` : '';
  return `<div class="chips">${kept}${lost}</div>${main}`;
}

function stat(k, v, unit = '') { return `<div class="stat"><div class="k">${k}</div><div class="v">${v}${unit ? `<small>${unit}</small>` : ''}</div></div>`; }

const OLD_BAKE = '<p class="dim">This system was baked before worlds had compositions. Bake it again to see what this body is made of.</p>';

/** One body's make-up as tabs: overview, interior, air and elements. */
function bodyTabs(body, system) {
  const c = body.composition;
  if (!c) return [{ key: 'overview', label: 'Overview', html: OLD_BAKE }];
  const i = c.interior;
  const fractions = Object.fromEntries(c.elements);
  const parent = body.parent === 'star' ? null : system.bodies.find((b) => b.id === body.parent);
  const centralMass = parent ? parent.massEarth / 332946 : system.star.massSun + body.massEarth / 332946;
  const yearDays = periodDays(body.orbit.a, centralMass);
  return [
    { key: 'overview', label: 'Overview', html: section('Physical', `<div class="stats">
      ${stat('Mass', sig(body.massEarth, 3), 'Earths')}${stat('Radius', fmt(body.radiusKm, 0), 'km')}
      ${stat('Density', fmt(i.density / 1000, 2), 'g/cm³')}${stat('Surface gravity', fmt(i.gravity, 2), 'm/s²')}
      ${stat('Escape speed', fmt(i.escapeKms, 2), 'km/s')}${stat('Moment of inertia', fmt(i.inertiaFactor, 3), 'MR²')}</div>`)
      + section('Orbit and climate', `<div class="stats">
      ${stat(parent ? `Distance from ${esc(parent.id)}` : 'Distance from star', parent ? fmt(body.orbit.a * AU_KM, 0) : fmt(body.orbit.a, 3), parent ? 'km' : 'AU')}
      ${stat(parent ? 'Month' : 'Year', yearDays < 2 ? fmt(yearDays * 24, 1) : fmt(yearDays, yearDays < 100 ? 1 : 0), yearDays < 2 ? 'hours' : 'days')}
      ${stat('Eccentricity', fmt(body.orbit.e, 3))}${stat('Axial tilt', fmt(body.axialTiltDeg, 1), '°')}
      ${stat('Equilibrium', fmt(kToC(body.equilibriumK), 0), '°C')}${stat('Surface mean', fmt(kToC(body.surfaceK), 0), '°C')}
      ${body.world ? stat('Sea cover', pct(body.world.oceanFraction, 0)) : ''}${c.waterLayerKm ? stat('Surface water', fmt(c.waterLayerKm, 2), 'km if spread') : ''}</div>`) },
    { key: 'interior', label: 'Interior', html: section('Bulk make-up', layerBar(c.bulk))
      + section('Layers from the centre out', crossSection(i))
      + section('Centre', `<div class="stats">${i.centralPressureGPa ? stat('Pressure', fmt(i.centralPressureGPa, 0), 'GPa') : ''}${i.centralDensity ? stat('Density', fmt(i.centralDensity / 1000, 1), 'g/cm³') : ''}</div>`)
      + (c.formed || c.notes.length ? `<p class="note">${esc(c.formed ? `Formed ${c.formed}.` : '')} ${c.notes.map(esc).join(' ')}</p>` : '') },
    { key: 'air', label: 'Air', html: section('Gases it keeps', `<p class="note" style="margin-top:0">Green stays for billions of years, red escapes to space. Exobase ${fmt(c.atmosphere.exobaseK, 0)} K, escape speed ${fmt(i.escapeKms, 2)} km/s.</p>${gasChips(c.atmosphere, c.air)}`) },
    { key: 'elements', label: 'Elements', html: section('Top ten by mass', elementBars(c.elements)) + section('Periodic table', periodicTable(fractions, true)) },
  ];
}

// ---- Jobs --------------------------------------------------------------------------

const waiting = new Map();

async function pollJobs() {
  try { store.jobs = await api('jobs'); } catch { return; }
  const running = store.jobs.filter((j) => j.state === 'running');
  $('#jobsDot').className = running.length ? 'pulse' : '';
  $('#jobsLabel').textContent = running.length ? `Baking ${running.length}` : 'Bakes';
  renderJobs();
  for (const j of store.jobs) {
    const w = waiting.get(j.id);
    if (!w || j.state === 'running') continue;
    waiting.delete(j.id);
    if (j.state === 'done') { toast(`${j.title}: done in ${fmt(j.seconds, 0)} s`); await loadLibrary(); w(j); }
    else toast(`${j.title} failed: ${j.error}`);
  }
  setTimeout(pollJobs, running.length ? 800 : 3000);
}

function jobLink(j) {
  if (j.open.region) return `ground.html?planet=${encodeURIComponent(j.open.planet)}&region=${encodeURIComponent(j.open.region)}`;
  if (j.open.system) return `#/system/${encodeURIComponent(j.open.system)}`;
  return `#/planet/${encodeURIComponent(j.open.planet)}`;
}

function renderJobs() {
  const box = $('#jobs');
  if (!store.jobs.length) { box.innerHTML = '<div class="job dim">Nothing baked yet in this session.</div>'; return; }
  box.innerHTML = store.jobs.map((j) => `<div class="job">
    <div class="head"><b>${esc(j.title)}</b><span class="num dim">${fmt(j.seconds, 0)} s</span></div>
    <div class="bar ${j.state === 'running' && !j.total ? 'busy' : ''}"><span style="width:${j.state === 'done' ? 100 : j.total ? (j.done / j.total) * 100 : 0}%"></span></div>
    ${j.state === 'running' ? `<div class="log">${esc(j.log[j.log.length - 1] ?? 'Starting')}</div>` : j.state === 'done' ? `<a href="${jobLink(j)}">Open</a>` : `<div class="errors">${esc(j.error)}</div>`}
  </div>`).join('');
}

$('#jobsButton').addEventListener('click', () => $('#jobs').classList.toggle('open'));
document.addEventListener('click', (e) => { if (!e.target.closest('#jobs, #jobsButton')) $('#jobs').classList.remove('open'); });

async function startBake(path, body, then) {
  try {
    const job = await api(path, body);
    waiting.set(job.id, then);
    $('#jobsDot').className = 'pulse';
    toast(`${job.title} started. It runs on, wherever you go in the studio.`);
    setTimeout(pollJobs, 300);
    return job;
  } catch (err) { toast(err.message); return null; }
}

// ---- Library ------------------------------------------------------------------------

const STARTS = [
  { title: 'A Sun-like system', text: 'A yellow G star with a temperate world in its habitable zone.', recipe: { starMass: 1, seed: 'dawn' } },
  { title: 'A red dwarf', text: 'A small, cool M star with tight orbits and tidally warmed worlds.', recipe: { starMass: 0.3, seed: 'ember' } },
  { title: 'A metal-rich star', text: 'Rich in heavy elements, so giant planets form more often.', recipe: { starMass: 1.2, metallicity: 0.35, seed: 'forge' } },
  { title: 'A hot white star', text: 'A bright A star: the habitable zone sits far out.', recipe: { starMass: 1.9, seed: 'glare' } },
];

async function libraryView() {
  const lib = await loadLibrary();
  const empty = !lib.systems.length && !lib.planets.length;
  const systemCards = lib.systems.map(({ id, system }) => {
    const planets = system.bodies.filter((b) => b.parent === 'star');
    const moons = system.bodies.length - planets.length;
    const habitable = system.bodies.filter((b) => b.world && b.world.oceanFraction > 0 && b.surfaceK > 263 && b.surfaceK < 310).length;
    return `<a class="card" href="#/system/${encodeURIComponent(id)}"><canvas class="art" data-holo-system="${esc(id)}"></canvas><span class="code">SYS ${String(system.bodies.length).padStart(2, '0')} BODIES</span>
      <div class="meta"><div class="row"><h3>${esc(id)}</h3><span class="num dim">${system.star.spectralClass} · ${fmt(system.star.massSun, 2)} M☉</span></div>
      <div class="chips"><span class="chip">${planets.length} planets</span><span class="chip">${moons} moons</span>${habitable ? `<span class="chip good">${habitable} temperate with seas</span>` : ''}</div></div></a>`;
  }).join('');
  const planetCards = lib.planets.map((p) => `<a class="card" href="#/planet/${encodeURIComponent(p.id)}"><canvas class="art" data-holo-planet="${esc(p.id)}"></canvas><span class="code">${esc(p.recipe?.seed ?? '')}</span>
    <div class="meta"><div class="row"><h3>${esc(p.id)}</h3><span class="num dim">${fmt(p.recipe?.radiusKm, 0)} km</span></div>
    <div class="chips"><span class="chip">${AIR_LABEL[p.recipe?.atmosphere] ?? ''}</span><span class="chip">${pct(p.recipe?.oceanFraction ?? 0, 0)} sea</span>${p.regions.length ? `<span class="chip accent">${p.regions.length} ${p.regions.length === 1 ? 'place' : 'places'}</span>` : ''}</div></div></a>`).join('');
  view.className = '';
  view.innerHTML = `
    <div class="hero">
      <div class="eyebrow">Holo studio</div>
      <h1>${empty ? 'Make a universe' : 'Your universe'}</h1>
      <p class="lede">Star systems with real orbits and gravity, worlds built from the periodic table, and ground you can walk on.</p>
      <div class="boot">${lib.systems.length} systems <b>loaded</b> · ${lib.planets.length + lib.systems.reduce((n, x) => n + Object.keys(x.worlds).length, 0)} worlds <b>loaded</b> · ${[...lib.planets, ...lib.systems.flatMap((x) => Object.values(x.worlds))].reduce((n, w) => n + w.regions.length, 0)} places <b>loaded</b></div>
    </div>
    ${empty ? `<div class="section"><h2>Start from</h2><div class="starts">${STARTS.map((s, i) => `<button class="start" data-start="${i}"><b>${s.title}</b><span>${s.text}</span></button>`).join('')}</div></div>` : ''}
    <div class="section"><div class="head" style="margin-bottom:12px"><h2 style="margin:0">Star systems</h2><a class="btn" href="#/new/system">New system</a></div>
      <div class="grid">${systemCards}<a class="card add" href="#/new/system"><div><div class="plus"><span>+</span></div><strong>New star system</strong><span>Pick a star, then shape every world</span></div></a></div></div>
    <div class="section"><div class="head" style="margin-bottom:12px"><h2 style="margin:0">Single planets</h2><a class="btn" href="#/new/planet">New planet</a></div>
      <div class="grid">${planetCards}<a class="card add" href="#/new/planet"><div><div class="plus"><span>+</span></div><strong>New planet</strong><span>One world on its own, from its recipe</span></div></a></div></div>`;
  for (const c of $$('[data-holo-system]')) createHolo(c, { mini: true }).set(systemScene(lib.systems.find((x) => x.id === c.dataset.holoSystem).system));
  for (const c of $$('[data-holo-planet]')) { const p = lib.planets.find((x) => x.id === c.dataset.holoPlanet); holoPlanet(c, p.id, p, { mini: true }); }
  $$('[data-start]').forEach((b) => b.addEventListener('click', () => {
    const s = STARTS[Number(b.dataset.start)];
    sessionStorage.setItem('draft-system', JSON.stringify({ ...store.defaults.system, id: s.recipe.seed, ...s.recipe }));
    location.hash = '#/new/system';
  }));
}

// ---- System page ---------------------------------------------------------------------

function bodyList(system, selected, worlds = {}) {
  const rows = [];
  for (const p of system.bodies.filter((b) => b.parent === 'star')) {
    for (const b of [p, ...system.bodies.filter((m) => m.parent === p.id)]) {
      const moon = b.parent !== 'star';
      const places = worlds[b.id]?.regions?.length ?? 0;
      rows.push(`<div class="body-row ${moon ? 'moon' : ''} ${b.id === selected ? 'on' : ''}" data-id="${b.id}">
        <span class="dot" style="background:${bodyColour(b)};color:${bodyColour(b)}"></span>
        <div><div class="name">${esc(b.id)} <span class="dim">${moon ? 'moon' : KIND_LABEL[b.kind]}</span>${places ? ` <span class="chip accent">${places} ${places === 1 ? 'place' : 'places'}</span>` : ''}${system.recipe.edits?.[b.id] ? ' <span class="edited">edited</span>' : ''}</div>
        <div class="sub">${sig(b.massEarth, 2)} Earths · ${fmt(b.radiusKm, 0)} km · ${kToC(b.surfaceK)} °C · ${AIR_LABEL[b.atmosphere]}</div></div>
        <span class="tag">${moon ? '' : `${fmt(b.orbit.a, 2)} AU`}</span></div>`);
    }
  }
  return `<div class="bodies">${rows.join('')}</div>`;
}

/** A drop-down of every body, each moon listed under its planet. */
function bodyPicker(system, selected) {
  const opt = (b, moon) => `<option value="${b.id}" ${b.id === selected ? 'selected' : ''}>${moon ? '\u00a0\u00a0\u21b3 ' : ''}${esc(b.id.toUpperCase())} · ${moon ? 'moon' : KIND_LABEL[b.kind].toLowerCase()} · ${moon ? `${fmt(b.radiusKm, 0)} km` : `${fmt(b.orbit.a, 2)} AU`} · ${kToC(b.surfaceK)} °C</option>`;
  return `<select id="bodyPick">${system.bodies.filter((b) => b.parent === 'star').map((p) => opt(p, false) + system.bodies.filter((m) => m.parent === p.id).map((m) => opt(m, true)).join('')).join('')}</select>`;
}

function starBlock(system) {
  const s = system.star;
  return `<div class="stats">
    ${stat('Class', s.spectralClass)}${stat('Mass', fmt(s.massSun, 2), 'Sun')}
    ${stat('Luminosity', sig(s.luminosity, 3), 'Sun')}${stat('Surface', fmt(s.temperatureK, 0), 'K')}
    ${stat('Radius', fmt(s.radiusKm, 0), 'km')}${stat('Metallicity', `${s.metallicity >= 0 ? '+' : ''}${fmt(s.metallicity ?? 0, 2)}`, '[Fe/H]')}
    ${stat('Habitable zone', `${fmt(system.zones.habitableInner, 2)}-${fmt(system.zones.habitableOuter, 2)}`, 'AU')}${stat('Frost line', fmt(system.zones.frostLine, 2), 'AU')}
  </div>`;
}

function placesBlock(planetId, entry) {
  const regions = entry?.regions ?? [];
  const biomes = Object.entries(entry?.metrics?.biomeShare ?? {}).filter(([, v]) => v > 0.002).sort((a, b) => b[1] - a[1]);
  const seabeds = Object.entries(entry?.metrics?.seabedShare ?? {}).filter(([k, v]) => v > 0.002 && k !== 'land').sort((a, b) => b[1] - a[1]);
  return `<section>
    <h2>Places to walk</h2>
    ${regions.length ? `<div class="bodies">${regions.map((r) => `<a class="body-row" style="grid-template-columns:1fr auto" href="ground.html?planet=${encodeURIComponent(planetId)}&region=${encodeURIComponent(r.name)}">
      <div><div class="name">${esc(r.name.replace(/-/g, ' '))}</div><div class="sub">${r.sizeM ? `${fmt(r.sizeM / 1000, 1)} km across · ` : ''}${r.setting ? `${fmt(r.setting.tempC, 0)} °C · ${fmt(r.setting.rainMm, 0)} mm rain` : ''}</div></div><span class="chip accent">Walk</span></a>`).join('')}</div>` : '<div class="dim" style="font-size:13px">No places baked on this world yet.</div>'}
    <div class="form" style="margin-top:14px">
      <div class="field"><label for="placeKind">New place</label></div><div class="inline"><select id="placeKind" aria-label="Kind of place">
        ${biomes.length ? `<optgroup label="Land">${biomes.map(([k, v]) => `<option value="biome:${esc(k)}">${esc(k)} · ${pct(v, 0)}</option>`).join('')}</optgroup>` : ''}
        ${seabeds.length ? `<optgroup label="Sea floor">${seabeds.map(([k, v]) => `<option value="seabed:${esc(k)}">${esc(k)} · ${pct(v, 0)}</option>`).join('')}</optgroup>` : ''}
      </select><select id="placeKm" style="flex:0 0 96px"><option value="2">2 km</option><option value="4" selected>4 km</option><option value="8">8 km</option></select></div>
      <button class="btn primary" id="bakePlace" ${biomes.length || seabeds.length ? '' : 'disabled'}>Bake this place</button>
      <div class="help">A few km of ground or sea floor you can walk, fly or dive through. Takes a minute or two.</div>
    </div>
  </section>`;
}

function wirePlaces(planetId, done) {
  const btn = $('#bakePlace');
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const [kind, name] = $('#placeKind').value.split(':');
    btn.disabled = true;
    await startBake('region', { planet: planetId, [kind]: name, km: Number($('#placeKm').value) }, done);
    btn.disabled = false;
  });
}

async function systemView(id, selected) {
  const lib = store.library ?? await loadLibrary();
  const entry = lib.systems.find((s) => s.id === id);
  if (!entry) { view.className = ''; view.innerHTML = `<p class="dim">No star system called ${esc(id)}. <a href="#/">Back to the library</a></p>`; return; }
  const { system, worlds } = entry;
  selected = selected ?? system.bodies.find((b) => b.world && b.world.oceanFraction > 0 && b.surfaceK > 263 && b.surfaceK < 310)?.id ?? system.bodies[0].id;
  const body = system.bodies.find((b) => b.id === selected);
  const planetId = `${id}/worlds/${body.id}`;
  const hasGlobe = !!worlds[body.id];
  view.className = 'full';
  view.innerHTML = `<div class="split">
    <div class="stage"><div id="stageHost" style="position:absolute;inset:0"></div>${stageChrome}
      <div class="overlay"><div><a class="back" href="#/">← Library</a><h1 style="margin-top:4px">${esc(id)}</h1><div class="dim">${esc(system.recipe.description || `${system.star.spectralClass} class star, ${system.bodies.length} bodies`)}</div>
        </div>
      <div class="actions"><a class="btn primary" href="#/new/system?from=${encodeURIComponent(id)}">Edit system</a>${menu('More', `<a class="menu-item" href="system.html?system=${encodeURIComponent(id)}">Open rendered view full screen</a><button type="button" class="menu-item danger" id="del">Delete this system</button>`)}</div></div>
      <div class="hint" id="hint"></div>${switchHtml}</div>
    <div class="side">
      <div class="block picker">
        <div class="field"><label for="bodyPick">Body <span class="faint">${system.bodies.length} in this system</span></label>${bodyPicker(system, selected)}</div>
        <div class="eyebrow" style="margin-top:12px">${body.parent === 'star' ? KIND_LABEL[body.kind] : `Moon of ${esc(body.parent)}`}${system.recipe.edits?.[body.id] ? ' · edited by hand' : ''}</div>
        <h1 style="font-size:20px">${esc(body.name)}</h1>
        ${keyStats([['Mass', sig(body.massEarth, 3), 'Earths'], ['Radius', fmt(body.radiusKm, 0), 'km'], ['Gravity', body.composition ? fmt(body.composition.interior.gravity, 1) : '-', 'm/s²'], ['Surface', kToC(body.surfaceK), '°C']])}
        <div class="actions" style="margin-top:12px">${hasGlobe ? `<a class="btn primary" href="#/planet/${encodeURIComponent(planetId)}">Open world</a>` : ''}<a class="btn" href="#/new/system?from=${encodeURIComponent(id)}&body=${encodeURIComponent(body.id)}">Change it</a>${menu('More', `<a class="menu-item" href="system.html?system=${encodeURIComponent(id)}&focus=${encodeURIComponent(body.id)}">Fly to it in the rendered view</a>${hasGlobe ? `<a class="menu-item" href="index.html?planet=${encodeURIComponent(planetId)}">Rendered globe full screen</a>` : ''}`)}</div>
      </div>
      ${tabs('system-side', [
        ...bodyTabs(body, system),
        hasGlobe && { key: 'places', label: 'Places', count: worlds[body.id].regions.length, html: placesBlock(planetId, worlds[body.id]) },
        { key: 'system', label: 'System', html: section('Star', starBlock(system)) + section('All bodies', bodyList(system, selected, worlds)) },
      ])}
    </div></div>`;
  const pick = (bodyId) => { location.hash = `#/system/${encodeURIComponent(id)}/${bodyId}`; };
  $$('.body-row[data-id]').forEach((r) => r.addEventListener('click', () => pick(r.dataset.id)));
  $('#bodyPick').addEventListener('change', (e) => pick(e.target.value));
  const showMap = () => {
    $('#stageHost').innerHTML = '<canvas class="holo"></canvas>';
    const holo = createHolo($('#stageHost canvas'));
    holo.set(systemScene(system, body.parent === 'star' ? body.id : body.parent));
    holo.onPick = pick;
  };
  viewSwitch({
    holo: showMap,
    real: () => { $('#stageHost').innerHTML = frameSrc(`system.html?system=${encodeURIComponent(id)}&ui=labels&focus=${encodeURIComponent(body.parent === 'star' ? body.id : body.parent)}`, 'Star system'); },
    holoHint: '30 days a second · drag to turn · scroll to zoom · click a planet · V for rendered',
    realHint: 'Rendered at true scale · drag to turn · scroll to zoom · V for holo',
  });
  wireElementTips($('.side'), Object.fromEntries(body.composition?.elements ?? []));
  wirePlaces(planetId, () => route());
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
    return `<div class="elbars">${rows.map(([k, v]) => `<div class="elbar" style="grid-template-columns:130px 1fr 52px"><span>${esc(k)}</span><span class="track"><span class="fill" style="width:${(v / rows[0][1]) * 100}%"></span></span><span class="pc">${pct(v, 1)}</span></div>`).join('')}</div>`;
  };
  return section('Height', `<div class="stats">${stat('Land', pct(m.landFraction, 0))}${stat('Highest', fmt(m.highestM, 0), 'm')}${stat('Lowest', fmt(m.lowestM, 0), 'm')}</div>`)
    + section('Biomes, share of the whole surface', bars(m.biomeShare, null))
    + (m.seabedShare ? section('Sea floor, share of the sea', bars(m.seabedShare, 'land')) : '');
}

async function planetView(id) {
  const lib = store.library ?? await loadLibrary();
  let entry = lib.planets.find((p) => p.id === id);
  let systemId = null;
  if (!entry && id.includes('/worlds/')) {
    systemId = id.split('/worlds/')[0];
    entry = lib.systems.find((s) => s.id === systemId)?.worlds[id.split('/worlds/')[1]];
  }
  if (!entry) { view.className = ''; view.innerHTML = `<p class="dim">No planet called ${esc(id)}. <a href="#/">Back to the library</a></p>`; return; }
  const r = entry.recipe;
  const sysSystem = systemId ? lib.systems.find((s) => s.id === systemId)?.system : null;
  const sysBody = sysSystem?.bodies.find((b) => b.id === id.split('/worlds/')[1]) ?? null;
  view.className = 'full';
  view.innerHTML = `<div class="split">
    <div class="stage"><div id="stageHost" style="position:absolute;inset:0"><canvas class="holo"></canvas></div>${stageChrome}
      <div class="overlay"><div><a class="back" href="${systemId ? `#/system/${encodeURIComponent(systemId)}/${encodeURIComponent(id.split('/worlds/')[1])}` : '#/'}">← ${systemId ? esc(systemId) : 'Library'}</a><h1 style="margin-top:4px">${esc(r.id)}</h1><div class="dim">${esc(r.description)}</div></div>
      <div class="actions">${systemId ? `<a class="btn" href="#/system/${encodeURIComponent(systemId)}/${encodeURIComponent(id.split('/worlds/')[1])}">Back to its system</a>` : `<a class="btn primary" href="#/new/planet?from=${encodeURIComponent(id)}">Edit planet</a>`}${menu('More', `<a class="menu-item" href="index.html?planet=${encodeURIComponent(id)}">Open rendered globe full screen</a>${systemId ? '' : '<button type="button" class="menu-item danger" id="del">Delete this planet</button>'}`)}</div></div>
      <div class="hint" id="hint"></div>${switchHtml}</div>
    <div class="side">
      <div class="block picker">
        <div class="eyebrow">${systemId ? `World of ${esc(systemId)}` : 'Single planet'}</div><h1 style="font-size:20px">${esc(r.id)}</h1>
        ${keyStats([['Radius', fmt(r.radiusKm, 0), 'km'], ['Land', entry.metrics ? pct(entry.metrics.landFraction, 0) : '-', ''], ['Air', { none: 'None', thin: 'Thin', standard: 'Earth', thick: 'Thick' }[r.atmosphere], ''], ['Mean', sysBody ? kToC(sysBody.surfaceK) : fmt((r.equatorTempC + r.poleTempC) / 2, 0), '°C']])}
      </div>
      ${tabs('planet-side', [
        { key: 'surface', label: 'Surface', html: surfacePane(entry) },
        ...(sysBody?.composition ? bodyTabs(sysBody, sysSystem).filter((t) => t.key !== 'overview') : []),
        { key: 'recipe', label: 'Recipe', html: section('Recipe', `<div class="stats">${Object.entries(FIELD_INFO).map(([k, [name, unit]]) => stat(name, k === 'oceanFraction' || k === 'continentalShare' ? pct(r[k], 0) : fmt(r[k], 2), unit)).join('')}${stat('Atmosphere', AIR_LABEL[r.atmosphere])}${stat('Seed', esc(r.seed))}</div>`) },
        { key: 'places', label: 'Places', count: entry.regions.length, html: placesBlock(id, entry) },
      ])}
    </div></div>`;
  const sysEntry = systemId ? lib.systems.find((s) => s.id === systemId) : null;
  const body = sysEntry?.system.bodies.find((b) => b.id === id.split('/worlds/')[1]) ?? null;
  const moons = body ? sysEntry.system.bodies.filter((b) => b.parent === body.id).length : 0;
  const showHolo = () => { $('#stageHost').innerHTML = '<canvas class="holo"></canvas>'; holoPlanet($('#stageHost canvas'), id, entry, { body, moons }); };
  viewSwitch({
    holo: showHolo,
    real: () => { $('#stageHost').innerHTML = frameSrc(`index.html?planet=${encodeURIComponent(id)}&ui=0&turn=1&dist=2.6`, 'Globe'); },
    holoHint: 'Hologram from the baked globe · drag to turn · scroll to zoom · V for rendered',
    realHint: 'Rendered globe with air and clouds · drag to turn · scroll to zoom · V for holo',
  });
  wirePlaces(id, () => route());
  $('#del')?.addEventListener('click', async () => {
    if (!confirm(`Delete the planet ${id} and every place baked on it? This cannot be undone.`)) return;
    await api('delete', { path: id });
    store.library = null;
    location.hash = '#/';
  });
}

// ---- Editors ---------------------------------------------------------------------------

function slider(name, label, value, min, max, step, unit = '', help = '', shown = null) {
  const p = ((value - min) / (max - min)) * 100;
  return `<div class="field"><label for="f-${name}">${label}<output id="o-${name}">${shown ?? fmt(value, 3)}${unit ? ` ${unit}` : ''}</output></label>
    <input type="range" id="f-${name}" name="${name}" min="${min}" max="${max}" step="${step}" value="${value}" style="--p:${p}%">${help ? `<div class="help">${help}</div>` : ''}</div>`;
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
  const recipe = existing ? structuredClone(existing.system.recipe) : draft ? JSON.parse(draft) : { ...store.defaults.system, id: 'new-system', seed: randomSeed(), starMass: 1 };
  recipe.edits = recipe.edits ?? {};
  recipe.metallicity = recipe.metallicity ?? 0;
  let system = null;
  let selected = params.get('body');
  const R = store.defaults.systemRanges;
  view.className = 'full';
  view.innerHTML = `<div class="editor">
    <div class="col left">
      <div class="block"><a class="back" href="${existing ? `#/system/${encodeURIComponent(from)}` : '#/'}">← ${existing ? esc(from) : 'Library'}</a><div class="eyebrow" style="margin-top:10px">${existing ? 'Edit' : 'New'} star system</div><h1 id="title">${esc(recipe.id)}</h1></div>
      ${tabs('system-edit', [
        { key: 'star', label: 'Star', html: `<div class="form">
          ${slider('starMass', 'Mass', recipe.starMass, R.starMass[0], R.starMass[1], 0.01, '', 'In Sun masses. 0 lets the seed choose. Below 0.08 is a brown dwarf.', recipe.starMass ? fmt(recipe.starMass, 2) : 'from seed')}
          ${slider('metallicity', 'Metallicity', recipe.metallicity, R.metallicity[0], R.metallicity[1], 0.01, '[Fe/H]', 'Heavy elements in the star against the Sun, in dex. Metal-rich stars form more giant planets.')}
          </div>${section('What it makes', '<div id="starStats"></div>')}` },
        { key: 'planets', label: 'Planets', html: `<div class="form">
          ${slider('planets', 'How many', recipe.planets, R.planets[0], R.planets[1], 1, '', '0 lets the seed choose.', recipe.planets || 'from seed')}
          ${slider('moons', 'Moons', recipe.moons, R.moons[0], R.moons[1], 0.05, '', '0 is none, 1 is usual, 2 is twice as many.')}
          <label class="toggle"><input type="checkbox" id="f-habitable" ${recipe.habitable ? 'checked' : ''}> Put a world in the habitable zone</label>
          <div class="help">To change one planet, click it on the table and use the panel on the right.</div></div>` },
        { key: 'name', label: 'Name and seed', html: `<div class="form">
          <div class="field"><label for="f-id">Name</label><input type="text" id="f-id" value="${esc(recipe.id)}" spellcheck="false"><div class="help">Folder name under out/. Lowercase, digits and dashes.</div></div>
          <div class="field"><label for="f-seed">Seed</label><div class="inline"><input type="text" id="f-seed" value="${esc(recipe.seed)}" spellcheck="false"><button class="btn" id="dice" title="New seed">Reroll</button></div><div class="help">Same seed, same system. Change it for a new one.</div></div>
          <div class="field"><label for="f-description">Notes</label><textarea id="f-description">${esc(recipe.description)}</textarea></div></div>` },
      ])}
      <div class="bakebar"><button class="btn primary" id="bake">Bake system</button><span class="dim" style="font-size:12px" id="bakeNote">Bakes a globe for every rocky world.</span></div>
    </div>
    <div class="col mid stage"><div id="stageHost" style="position:absolute;inset:0"><canvas class="holo" id="holo"></canvas></div>${stageChrome}<div class="errors" id="errors" style="position:absolute;left:24px;bottom:44px;z-index:2"></div>
      <div style="position:absolute;left:24px;top:20px;z-index:2" class="eyebrow" id="summary"></div>
      <div class="hint" id="hint"></div>${switchHtml}</div>
    <div class="col right" id="bodyPanel"></div>
  </div>`;

  const update = debounce(async () => {
    $('#errors').textContent = '';
    try { system = await api('system/preview', { recipe }); } catch (err) { $('#errors').textContent = err.message; return; }
    if (!system.bodies.find((b) => b.id === selected)) selected = system.bodies.find((b) => b.world && b.world.oceanFraction > 0 && b.surfaceK > 263 && b.surfaceK < 310)?.id ?? system.bodies[0].id;
    $('#starStats').innerHTML = starBlock(system);
    $('#summary').textContent = `${system.bodies.filter((b) => b.parent === 'star').length} planets · ${system.bodies.filter((b) => b.parent !== 'star').length} moons`;
    drawOrrery();
    drawBody();
  }, 260);

  let holo = null;
  const makeHolo = () => {
    $('#stageHost').innerHTML = '<canvas class="holo"></canvas>';
    holo = createHolo($('#stageHost canvas'));
    holo.onPick = (id) => { selected = id; drawOrrery(); drawBody(); };
    if (system) drawOrrery();
  };
  const drawOrrery = () => holo?.canvas.isConnected && holo.set(systemScene(system, selected?.replace(/\d+$/, '')));
  const baked = lib.systems.some((x) => x.id === recipe.id);
  viewSwitch({
    holo: makeHolo,
    real: baked ? () => { holo = null; $('#stageHost').innerHTML = frameSrc(`system.html?system=${encodeURIComponent(recipe.id)}&ui=labels`, 'Star system'); } : null,
    noReal: 'Bake the system to see it rendered.',
    holoHint: 'Live preview · drag to turn · scroll to zoom · click a planet',
    realHint: 'The last bake, rendered · your changes show after you bake again',
  });

  function drawBody() {
    const body = system.bodies.find((b) => b.id === selected);
    const edit = recipe.edits[body.id] ?? {};
    const rocky = body.kind === 'rocky';
    const c = body.composition;
    const iron = edit.iron ?? c.bulk.iron, water = edit.water ?? c.bulk.water;
    const panel = $('#bodyPanel');
    const parent = body.parent === 'star' ? null : system.bodies.find((b) => b.id === body.parent);
    panel.innerHTML = `
      <div class="block picker">
        <div class="field"><label for="bodyPick">Body</label>${bodyPicker(system, body.id)}</div>
        <div class="eyebrow" style="margin-top:12px">${parent ? `Moon of ${esc(parent.id)}` : KIND_LABEL[body.kind]}${recipe.edits[body.id] ? ' · edited by hand' : ''}</div><h1 style="font-size:20px">${esc(body.name)}</h1>
        ${keyStats([['Radius', fmt(body.radiusKm, 0), 'km'], ['Density', fmt(c.interior.density / 1000, 2), 'g/cm³'], ['Gravity', fmt(c.interior.gravity, 1), 'm/s²'], ['Surface', kToC(body.surfaceK), '°C']])}
      </div>
      ${tabs('system-edit-body', [{ key: 'shape', label: 'Shape it', html: `<div class="form"><div class="head"><span class="note" style="margin:0">Solved again as you drag.</span>${recipe.edits[body.id] ? '<button class="btn quiet" id="reset">Reset to the physics</button>' : ''}</div>
        ${slider('massEarth', 'Mass', toLog(body.massEarth), -3, 3.7, 0.01, 'Earths', 'Past 10 Earth masses a planet pulls in gas and becomes a giant.', sig(body.massEarth, 3))}
        ${rocky ? slider('iron', 'Iron core', iron, 0.01, 0.9, 0.01, '', 'Share of the mass in the core. Earth is 0.32, Mercury 0.7.', pct(iron, 0)) : ''}
        ${rocky ? slider('water', 'Water and ice', water, 0, 0.8, 0.0005, '', 'Earth holds 0.0002 to 0.001. Icy moons hold 0.3 to 0.5.', water < 0.01 ? sig(water, 2) : pct(water, 1)) : ''}
        ${slider('a', parent ? 'Distance from planet' : 'Distance from star', toLog(body.orbit.a), parent ? toLog(Math.max(body.orbit.a / 20, 1e-6)) : -1.7, parent ? toLog(body.orbit.a * 5) : 2.3, 0.005, parent ? 'km' : 'AU', '', parent ? fmt(body.orbit.a * AU_KM, 0) : fmt(body.orbit.a, 3))}
        ${slider('e', 'Eccentricity', body.orbit.e, 0, 0.9, 0.005, '', '0 is a circle.', fmt(body.orbit.e, 3))}
        ${slider('axialTiltDeg', 'Axial tilt', body.axialTiltDeg, 0, 180, 0.5, '°', '', fmt(body.axialTiltDeg, 1))}
        <div class="help">Radius, density, gravity, air and seas follow from these through the physics. Hill spacing is not checked for hand-set orbits.</div>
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
    wireElementTips(panel, Object.fromEntries(c.elements));
  }

  const bind = (id, key, parse = (v) => v) => {
    const el = $(`#f-${id}`);
    el.addEventListener('input', () => {
      if (el.type === 'range') paintSlider(el);
      recipe[key] = parse(el.type === 'checkbox' ? el.checked : el.value);
      if (id === 'id') $('#title').textContent = recipe.id;
      const out = $(`#o-${id}`);
      if (out) out.textContent = id === 'starMass' ? (recipe.starMass ? fmt(recipe.starMass, 2) : 'from seed') : id === 'planets' ? (recipe.planets || 'from seed') : id === 'metallicity' ? `${fmt(recipe.metallicity, 2)} [Fe/H]` : fmt(recipe[key], 2);
      update();
    });
  };
  bind('id', 'id', (v) => v.toLowerCase().replace(/[^a-z0-9-]+/g, '-'));
  bind('seed', 'seed');
  bind('description', 'description');
  bind('starMass', 'starMass', (v) => { const m = Number(v); return m > 0 && m < 0.08 ? 0.08 : m; });
  bind('metallicity', 'metallicity', Number);
  bind('planets', 'planets', Number);
  bind('moons', 'moons', Number);
  bind('habitable', 'habitable');
  $('#dice').addEventListener('click', () => { recipe.seed = randomSeed(); $('#f-seed').value = recipe.seed; recipe.edits = {}; update(); });
  $('#bake').addEventListener('click', async () => {
    const replacing = lib.systems.some((s) => s.id === recipe.id);
    if (replacing && !confirm(`There is already a system called ${recipe.id}. Baking replaces its worlds; places baked on them stay but may no longer match the ground. Go on?`)) return;
    $('#bake').disabled = true;
    $('#bakeNote').textContent = 'Baking. You can keep working; it shows under Bakes.';
    const id = recipe.id;
    await startBake('bake', { recipe }, () => { store.library = null; if (location.hash.startsWith('#/new/system')) location.hash = `#/system/${encodeURIComponent(id)}`; });
    $('#bake').disabled = false;
  });
  update();
}

async function planetEditor(params) {
  const lib = store.library ?? await loadLibrary();
  const from = params.get('from');
  const existing = from ? lib.planets.find((p) => p.id === from) : null;
  const D = store.defaults;
  const recipe = existing ? structuredClone(existing.recipe) : { ...D.planet, id: 'new-planet', seed: randomSeed() };
  const physics = { iron: 0.32, water: 0.0005 };
  const R = D.planetRanges;
  const shownRange = { radiusKm: [500, 20000], equatorTempC: [-200, 1200], poleTempC: [-250, 1200], reliefKm: [0.5, 30] };
  const steps = { radiusKm: 10, oceanFraction: 0.01, reliefKm: 0.1, plates: 1, continentalShare: 0.01, age: 0.01, equatorTempC: 1, poleTempC: 1, wetness: 0.01, axialTiltDeg: 0.5, craters: 0.01 };
  const fieldSliders = (keys) => keys.map((k) => { const [name, unit, help] = FIELD_INFO[k]; const [lo, hi] = shownRange[k] ?? R[k]; return slider(k, name, recipe[k], lo, hi, steps[k], unit, help, k === 'oceanFraction' || k === 'continentalShare' ? pct(recipe[k], 0) : fmt(recipe[k], 2)); }).join('');
  view.className = 'full';
  view.innerHTML = `<div class="editor planet">
    <div class="col left">
      <div class="block"><a class="back" href="${existing ? `#/planet/${encodeURIComponent(from)}` : '#/'}">← ${existing ? esc(from) : 'Library'}</a><div class="eyebrow" style="margin-top:10px">${existing ? 'Edit' : 'New'} planet</div><h1 id="title">${esc(recipe.id)}</h1></div>
      ${tabs('planet-edit', [
        { key: 'basics', label: 'Basics', html: `<div class="form">
          <div class="field"><label for="example">Start from</label><select id="example"><option value="">Keep what is here</option>${D.examples.filter((e) => e.recipe.kind !== 'system').map((e) => `<option value="${esc(e.name)}">${esc(e.name)}</option>`).join('')}</select><div class="help">Copies an example's settings, keeping the name.</div></div>
          <div class="field"><label for="f-id">Name</label><input type="text" id="f-id" value="${esc(recipe.id)}" spellcheck="false"></div>
          <div class="field"><label for="f-seed">Seed</label><div class="inline"><input type="text" id="f-seed" value="${esc(recipe.seed)}" spellcheck="false"><button class="btn" id="dice">Reroll</button></div></div>
          <div class="field"><label>Atmosphere</label><div class="seg" id="air">${D.atmospheres.map((a) => `<button data-air="${a}" class="${recipe.atmosphere === a ? 'on' : ''}">${AIR_LABEL[a].replace(' air', '').replace('Earth-like', 'Earth')}</button>`).join('')}</div></div></div>` },
        { key: 'shape', label: 'Shape', html: `<div class="form">${fieldSliders(['radiusKm', 'oceanFraction', 'reliefKm', 'plates', 'continentalShare', 'age', 'craters'])}</div>` },
        { key: 'climate', label: 'Climate', html: `<div class="form">${fieldSliders(['equatorTempC', 'poleTempC', 'wetness', 'axialTiltDeg'])}</div>` },
        { key: 'makeup', label: 'Make-up', html: `<div class="form">
          ${slider('pIron', 'Iron core', physics.iron, 0.01, 0.9, 0.01, '', 'Share of the mass. Sets the mass this radius needs.', pct(physics.iron, 0))}
          ${slider('pWater', 'Water and ice', physics.water, 0, 0.6, 0.0005, '', 'Share of the mass. Earth holds 0.0002 to 0.001.', sig(physics.water, 2))}
          <div class="help">These feed the physics on the right. The surface comes from the other tabs.</div></div>` },
      ])}
      <div class="bakebar"><select id="size" style="width:auto"><option value="128">Quick, 128</option><option value="256" selected>Standard, 256</option><option value="512">Fine, 512</option></select><button class="btn primary" id="bake">Bake planet</button></div>
    </div>
    <div class="col mid" style="display:grid;grid-template-columns:1fr 400px">
      <div class="stage" style="position:relative"><div id="stageHost" style="position:absolute;inset:0"></div>${stageChrome}
        <div class="overlay"><div class="eyebrow" id="previewNote">Live preview · low detail · the bake is finer</div></div><div class="errors" id="errors" style="position:absolute;left:24px;bottom:44px;z-index:2"></div>
        <div class="hint" id="hint"></div>${switchHtml}</div>
      <div class="side" id="physics"><div class="block dim">Working out the physics.</div></div>
    </div>
  </div>`;
  let holo = null, physicsBody = null, preview = null, mode = 'holo';
  const paint = async () => {
    if (!preview) return;
    if (mode === 'real') {
      const src = `index.html?planet=${encodeURIComponent(preview.planet)}&ui=0&turn=1&dist=2.7`;
      const frame = $('#stageHost iframe');
      if (frame?.getAttribute('src') !== src) $('#stageHost').innerHTML = frameSrc(src, 'Preview');
      return;
    }
    if (!holo?.canvas.isConnected) { $('#stageHost').innerHTML = '<canvas class="holo"></canvas>'; holo = createHolo($('#stageHost canvas')); }
    const map = await loadHoloMap(preview.planet);
    if (map && mode === 'holo') holo.set({ kind: 'planet', map, info: planetInfo(recipe, preview.metrics, physicsBody) });
  };
  viewSwitch({
    holo: () => { mode = 'holo'; paint(); },
    real: () => { mode = 'real'; holo = null; paint(); },
    holoHint: 'Hologram of the preview · drag to turn · V for rendered',
    realHint: 'Rendered preview with air and clouds · V for holo',
  });
  const refresh = debounce(async () => {
    $('#errors').textContent = '';
    if (recipe.atmosphere === 'none') recipe.oceanFraction = 0;
    try {
      preview = await api('planet/preview', { recipe });
      await paint();
    } catch (err) { $('#errors').textContent = err.message; }
  }, 450);
  const refreshPhysics = debounce(async () => {
    try {
      const out = await api('planet/physics', { radiusKm: recipe.radiusKm, iron: physics.iron, water: physics.water, meanC: (recipe.equatorTempC + recipe.poleTempC) / 2 });
      const c = out.composition, i = c.interior;
      physicsBody = { radiusKm: recipe.radiusKm, composition: c, surfaceK: (recipe.equatorTempC + recipe.poleTempC) / 2 + 273.15 };
      if (holo?.scene?.kind === 'planet') holo.set({ ...holo.scene, info: planetInfo(recipe, preview?.metrics, physicsBody) });
      const holds = recipe.atmosphere === 'none' || c.atmosphere.kept.includes('CO2');
      $('#physics').innerHTML = `<div class="block picker"><div class="eyebrow">Physics of this make-up</div>
        ${keyStats([['Mass', sig(out.massEarth, 3), 'Earths'], ['Density', fmt(i.density / 1000, 2), 'g/cm³'], ['Gravity', fmt(i.gravity, 1), 'm/s²'], ['Escape', fmt(i.escapeKms, 1), 'km/s']])}</div>
        ${tabs('planet-physics', [
          { key: 'overview', label: 'Overview', html: section('Physical', `<div class="stats">
            ${stat('Mass', sig(out.massEarth, 3), 'Earths')}${stat('Density', fmt(i.density / 1000, 2), 'g/cm³')}
            ${stat('Surface gravity', fmt(i.gravity, 2), 'm/s²')}${stat('Escape speed', fmt(i.escapeKms, 2), 'km/s')}
            ${stat('Central pressure', fmt(i.centralPressureGPa, 0), 'GPa')}${stat('Moment of inertia', fmt(i.inertiaFactor, 3), 'MR²')}</div>`)
            + (holds ? '' : '<p class="errors" style="margin:12px 0 0">This world is too small or too hot to keep any heavy gas for long. Real air would escape to space.</p>') },
          { key: 'interior', label: 'Interior', html: section('Bulk make-up', layerBar(c.bulk)) + section('Layers from the centre out', crossSection(i)) },
          { key: 'air', label: 'Air', html: section('Gases it keeps', `<p class="note" style="margin-top:0">Green stays for billions of years, red escapes to space.</p>${gasChips(c.atmosphere, recipe.atmosphere === 'none' ? [] : c.air)}`) },
          { key: 'elements', label: 'Elements', html: section('Top ten by mass', elementBars(c.elements)) + section('Periodic table', periodicTable(Object.fromEntries(c.elements), true)) },
        ])}`;
      wireElementTips($('#physics'), Object.fromEntries(c.elements));
    } catch (err) { $('#physics').innerHTML = `<div class="block errors">${esc(err.message)}</div>`; }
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
    if (lib.planets.some((p) => p.id === recipe.id) && !confirm(`There is already a planet called ${recipe.id}. Baking replaces it; places baked on it stay but may no longer match the ground. Go on?`)) return;
    const id = recipe.id;
    await startBake('bake', { recipe, size: Number($('#size').value) }, () => { store.library = null; if (location.hash.startsWith('#/new/planet')) location.hash = `#/planet/${encodeURIComponent(id)}`; });
  });
  refresh(); refreshPhysics();
}

// ---- Elements page -------------------------------------------------------------------

function elementsView() {
  view.className = '';
  const cats = [...new Set(store.elements.map((e) => e.category))];
  view.innerHTML = `<div class="hero"><div class="eyebrow">Reference</div><h1>The elements</h1>
    <p class="lede">All 118, with IUPAC 2021 standard atomic weights and densities from the CRC Handbook. The Sun's abundances are from Asplund et al. (2009). Worlds in the studio are built from these.</p></div>
    <div class="panel pad section">${periodicTable()}<div class="legend" style="margin-top:16px">${cats.map((c) => `<span><i class="${catClass(c)}" style="background:rgba(var(--c),0.6)"></i>${esc(c)}</span>`).join('')}</div></div>
    <div class="section panel pad"><h2>What rocky worlds are made of</h2><p class="dim" style="margin:0;max-width:760px">A rocky world forms from the dust around its star, so it carries the star's iron, magnesium, silicon, calcium and aluminium. Iron that stays metal sinks into the core with nickel; the rest of the rock is a mantle of oxides like olivine and bridgmanite. Past the frost line, water condenses into ice and can make up half of a moon. The studio solves each world's interior layer by layer with the laboratory equations of state for iron, rock and ice, so radius, density and gravity follow from what it is made of.</p></div>`;
  wireElementTips(view);
}

// ---- Router ---------------------------------------------------------------------------

async function route() {
  $('#tip').style.display = 'none';
  toggleView = null;
  $('#prompt').textContent = `space-sandbox ${location.hash.slice(1) || '/'}`;
  const [path, query] = location.hash.slice(1).split('?');
  const parts = (path || '/').split('/').filter(Boolean).map(decodeURIComponent);
  const params = new URLSearchParams(query ?? '');
  const nav = parts[0] === 'new' ? parts[1] : parts[0] === 'elements' ? 'elements' : parts.length ? '' : 'library';
  $$('nav a').forEach((a) => a.classList.toggle('on', a.dataset.nav === nav));
  try {
    if (!parts.length) await libraryView();
    else if (parts[0] === 'system') await systemView(parts[1], parts[2]);
    else if (parts[0] === 'planet') await planetView(parts.slice(1).join('/'));
    else if (parts[0] === 'new' && parts[1] === 'system') await systemEditor(params);
    else if (parts[0] === 'new' && parts[1] === 'planet') await planetEditor(params);
    else if (parts[0] === 'elements') elementsView();
    else location.hash = '#/';
  } catch (err) {
    view.className = '';
    view.innerHTML = `<div class="panel pad"><h2>Something went wrong</h2><p class="errors">${esc(err.message)}</p><p class="dim">Check that the server is still running: <span class="num">space-sandbox view</span></p></div>`;
  }
}

// ---- Terminal chrome -------------------------------------------------------------------

function clock() {
  $('#clock').textContent = new Date().toLocaleTimeString('en-GB', { hour12: false });
  setTimeout(clock, 1000 - (Date.now() % 1000));
}

function counts() {
  const lib = store.library;
  if (!lib) return;
  const worlds = lib.planets.length + lib.systems.reduce((n, x) => n + Object.keys(x.worlds).length, 0);
  $('#counts').innerHTML = `Systems <b>${lib.systems.length}</b> · Worlds <b>${worlds}</b> · Elements <b>${store.elements.length}</b>`;
}

/** Start-up lines, once a session. Purely visual: the page underneath is already live. */
function boot() {
  const box = $('#boot');
  if (sessionStorage.getItem('booted') || matchMedia('(prefers-reduced-motion: reduce)').matches) { box.remove(); return; }
  sessionStorage.setItem('booted', '1');
  const lines = ['SPACE SANDBOX // HOLO STUDIO', '', 'periodic table ........ <b>118 elements</b>', 'interior solver ....... <b>ready</b>', 'orbit integrator ...... <b>ready</b>', 'holo emitter .......... <b>online</b>', '', '<i>&gt; open library_</i>'];
  let k = 0;
  const step = () => {
    $('#bootText').innerHTML = lines.slice(0, ++k).join('\n');
    if (k < lines.length) setTimeout(step, 70);
    else setTimeout(() => { box.classList.add('done'); setTimeout(() => box.remove(), 450); }, 280);
  };
  step();
}

addEventListener('hashchange', () => { route().then(counts); });
boot();
clock();
await loadBase();
await route();
if (!store.library) await loadLibrary();
counts();
pollJobs();
window.__studioReady = true;
