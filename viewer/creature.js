// The creature lab: change any part of a creature, draw a random one, breed it, let it evolve to fit
// a world, watch it move, and put it on a planet. Creatures are the plain files of sim/genome.js.
import { CREATURE_WGSL } from './creature-shaders.js';
import { offerStream, textureToRgba } from './embed.js';
import { VERTEX_FLOATS } from './flora.js';
import { exportGlb } from './gltf.js';
import { uploadMesh } from './mesh.js';
import { ANIMALS, GROUPS, TRAITS, animal, evolve, express, fitness, mutate, randomCreature, readGenome, roleOf, speedOf } from './sim/genome.js';
import { BONE_COUNT, gaitAt, plantAll, pose, SHELLS, skeleton, stepFeet } from './sim/gait.js';

const $ = (id) => document.getElementById(id), params = new URLSearchParams(location.search), num = (k, d) => (params.has(k) ? Number(params.get(k)) : d), offscreen = params.has('offscreen');
const fail = (m) => { window.__error = m; $('error').textContent = m; $('error').style.display = 'flex'; throw new Error(m); };
const adapter = await navigator.gpu?.requestAdapter(); if (!adapter) fail('This view needs WebGPU. Use a current Chrome, Edge or Safari.');
const device = await adapter.requestDevice(); device.addEventListener('uncapturederror', (e) => { window.__error = e.error.message; console.error(e.error.message); });
const canvas = $('view'), format = offscreen ? 'rgba8unorm' : navigator.gpu.getPreferredCanvasFormat(), context = offscreen ? null : canvas.getContext('webgpu'), SHADOW = 2048, SAMPLES = 4;
context?.configure({ device, format, alphaMode: 'opaque' });
if (params.get('ui') === '0') for (const id of ['panel', 'traits', 'acts']) $(id).style.display = 'none';

// ---- Drawing ----------------------------------------------------------------
const module = device.createShaderModule({ code: CREATURE_WGSL });
const buffers = [{ arrayStride: VERTEX_FLOATS * 4, attributes: [['float32x3', 0], ['float32x3', 12], ['float32x2', 24], ['float32x3', 32], ['float32x3', 44]].map(([f, offset], i) => ({ shaderLocation: i, offset, format: f })) }];
const V = GPUShaderStage.VERTEX, F = GPUShaderStage.FRAGMENT;
const own = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: V | F, buffer: {} }, { binding: 1, visibility: V, buffer: { type: 'read-only-storage' } }] }), shade = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: F, texture: { sampleType: 'depth' } }, { binding: 1, visibility: F, sampler: { type: 'comparison' } }] });
const layout = device.createPipelineLayout({ bindGroupLayouts: [own, shade] }), depthOf = (write, compare = 'less') => ({ format: 'depth32float', depthWriteEnabled: write, depthCompare: compare });
const over = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one' } };
const pipe = (vs, fs, vertex, depthStencil, blend) => device.createRenderPipeline({ layout, vertex: { module, entryPoint: vs, buffers: vertex }, fragment: { module, entryPoint: fs, targets: [{ format, blend }] }, depthStencil, multisample: { count: SAMPLES } });
const P = {
  body: pipe('vsBody', 'fsBody', buffers, depthOf(true)),
  fur: pipe('vsBody', 'fsBody', buffers, depthOf(false, 'less-equal'), over),
  glass: pipe('vsBody', 'fsBody', buffers, depthOf(false), over),
  floor: pipe('vsFloor', 'fsFloor', [], depthOf(true)),
  back: pipe('vsBack', 'fsBack', [], depthOf(false, 'less-equal')),
  shadow: device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [own] }), vertex: { module, entryPoint: 'vsShadow', buffers }, depthStencil: { ...depthOf(true), depthBias: 2, depthBiasSlopeScale: 1.5 } }),
};
const uniforms = new Float32Array(60), uniformStep = 256, uniformBuffer = device.createBuffer({ size: uniformStep * 3, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }), boneData = new Float32Array(BONE_COUNT * 12), boneBuffer = device.createBuffer({ size: boneData.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
// Three sets of numbers: the skin, its layers of fur, and the skin as a faint shell.
const groups = [0, 1, 2].map((i) => device.createBindGroup({ layout: own, entries: [{ binding: 0, resource: { buffer: uniformBuffer, offset: i * uniformStep, size: 240 } }, { binding: 1, resource: { buffer: boneBuffer } }] }));
const shadowTex = device.createTexture({ size: [SHADOW, SHADOW], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }), shadowGroup = device.createBindGroup({ layout: shade, entries: [{ binding: 0, resource: shadowTex.createView() }, { binding: 1, resource: device.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' }) }] });
const upload = (data) => uploadMesh(device, data);

const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const times = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
const lookAt = (eye, aim) => { const f = unit(eye.map((v, i) => v - aim[i])), r = unit(cross([0, 1, 0], f)), u = cross(f, r); return new Float32Array([r[0], u[0], f[0], 0, r[1], u[1], f[1], 0, r[2], u[2], f[2], 0, -dot(r, eye), -dot(u, eye), -dot(f, eye), 1]); };
const lens = (fov, aspect, near, far) => { const t = 1 / Math.tan(fov / 2); return new Float32Array([t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, far / (near - far), -1, 0, 0, (near * far) / (near - far), 0]); };
const flat = (r, far) => new Float32Array([1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -1 / far, 0, 0, 0, 0, 1]);

/** Draws a creature to a view. what: { mesh, frame, s, a, gait, camera }. */
function draw(target, w, h, what, { bones = false, furry = true } = {}) {
  const { s, a, gait, camera: c } = what, size = a.size, tall = c.reach * size, aim = [a.x + c.aim[0] * size, c.aim[1] * size, c.aim[2] * size], eye = [aim[0] + tall * c.far * Math.cos(c.pitch) * Math.sin(c.yaw), Math.max(0.04 * size, aim[1] + tall * c.far * Math.sin(c.pitch)), tall * c.far * Math.cos(c.pitch) * Math.cos(c.yaw) + aim[2]], view = lookAt(eye, aim), sun = unit([0.42, 0.72, 0.55]);
  const reach = tall * 1.5, middle = [a.x, size * 0.6, 0];
  uniforms.set(times(lens(0.55, w / h, tall * 0.02, tall * 60), view), 0); uniforms.set(times(flat(reach, reach * 4), lookAt(middle.map((v, i) => v + sun[i] * reach * 2), middle)), 16);
  uniforms.set([...eye, Math.sin(-c.pitch), ...sun, 0, 3.3, 3.02, 2.62, 0, 0.36, 0.43, 0.52, 0, 0.16, 0.145, 0.13, 0, 0.05, 0.056, 0.064, size > 3 ? 5 : size > 0.8 ? 1 : 0.25], 32);
  [[1, 0], [SHELLS, 0], [1, 1]].forEach((v, i) => { uniforms.set([...v, a.x, size * Math.max(1, c.reach / 2)], 56); device.queue.writeBuffer(uniformBuffer, i * uniformStep, uniforms); });
  pose(s, a, gait, boneData); device.queue.writeBuffer(boneBuffer, 0, boneData);
  const enc = device.createCommandEncoder(), shown = bones && what.frame ? what.frame : what.mesh, put = (p, m, n = 1, first = 0) => { p.setVertexBuffer(0, m.buffer); p.setIndexBuffer(m.index, 'uint32'); p.drawIndexed(m.count, n, 0, 0, first); };
  const sp = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: shadowTex.createView(), depthLoadOp: 'clear', depthStoreOp: 'store', depthClearValue: 1 } });
  sp.setPipeline(P.shadow); sp.setBindGroup(0, groups[0]); put(sp, what.mesh); sp.end();
  const t = targets(w, h), p = enc.beginRenderPass({ colorAttachments: [{ view: t.colour, resolveTarget: target, loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 1] }], depthStencilAttachment: { view: t.depth, depthLoadOp: 'clear', depthStoreOp: 'discard', depthClearValue: 1 } });
  p.setBindGroup(0, groups[0]); p.setBindGroup(1, shadowGroup); p.setPipeline(P.back); p.draw(3); p.setPipeline(P.floor); p.draw(6); p.setPipeline(P.body); put(p, shown);
  if (!bones && furry && s.plan.skin === 'fur') { p.setPipeline(P.fur); p.setBindGroup(0, groups[1]); put(p, what.mesh, SHELLS, 1); }
  if (bones) { p.setPipeline(P.glass); p.setBindGroup(0, groups[2]); put(p, what.mesh); }
  p.end(); device.queue.submit([enc.finish()]);
}
const kept = new Map();
function targets(w, h) {
  const key = `${w} ${h}`; if (kept.has(key)) return kept.get(key);
  if (kept.size > 3) { const [k, old] = kept.entries().next().value; for (const x of old.all) x.destroy(); kept.delete(k); }
  const all = [format, 'depth32float'].map((f) => device.createTexture({ size: [w, h], format: f, sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT })), t = { all, colour: all[0].createView(), depth: all[1].createView() }; kept.set(key, t); return t;
}

// ---- The creature -----------------------------------------------------------
const state = window.__lab = { genome: null, body: null, act: params.get('act') ?? 'walk', bones: params.has('bones'), spin: false, aimOff: [0, 0], litter: [], world: null, worlds: [], orbit: { yaw: num('yaw', 0.55), pitch: num('pitch', 0.16), far: num('far', offscreen ? 2.35 : Math.min(5.5, 2.35 * Math.max(1, 1.45 * innerWidth / Math.max(300, innerWidth - 600)))) }, ready: false, group: GROUPS[0], still: params.has('still') };
const worker = new Worker('creature-worker.js', { type: 'module' }), waiting = new Map(); let asked = 0;
worker.onerror = (e) => fail(e.message || 'The model could not be built.');
worker.onmessage = ({ data }) => { waiting.get(data.id)?.(data); waiting.delete(data.id); };
const build = (genome, q, bones = false) => new Promise((done) => { const id = ++asked; waiting.set(id, done); worker.postMessage({ id, genome, q, bones }); });

/** What the camera must take in: its height, length and wings. */
function framing(plan, s, act) {
  const back = Math.min(...s.tail.map((p) => p[0]), s.dock[0]), nose = Math.max(s.nose[0], plan.length / 2), top = Math.max(1, s.poll[1] + plan.skull * 2 + (plan.horns === 'none' ? 0 : plan.horn * 0.7)), wide = plan.wings && (act === 'fly' || plan.swim) ? plan.wings.span : 0;
  return { reach: Math.max(top * 1.15, (nose - back) * 0.72, wide * 0.7), aim: [(nose + back) / 2, plan.swim ? plan.back - plan.girth : top * 0.48, 0] };
}
/** Which movements a body can make, with the speed of each in m/s. */
function acts(genome) {
  const fast = speedOf(genome), walk = 0.42 * Math.sqrt(9.81 * 0.78 * genome.size);
  if (genome.life !== 'land') return { swim: fast * 0.25, sprint: fast * 0.8 };
  return { stand: 0, walk, trot: walk * 2, run: fast * 0.85, [genome.diet === 'plants' ? 'graze' : 'stalk']: genome.diet === 'plants' ? 0 : walk * 0.5, rest: 0, ...(genome.wings !== 'none' ? { fly: fast * 0.9 } : {}) };
}

let turn = 0, quick = null;
/** Shows a genome: a rough model at once and the fine one when the hand rests. */
async function show(genome, { fine = true, panel = true } = {}) {
  state.genome = genome = readGenome(genome); const mine = ++turn; clearTimeout(quick);
  if (panel) { drawSliders(); } facts(); if (!(state.act in acts(genome))) state.act = genome.life === 'land' ? 'walk' : 'swim'; drawActs();
  const put = async (q) => {
    const { mesh, frame } = await build(genome, q, true); if (mine !== turn) return;
    const plan = express(genome), s = skeleton(plan), old = state.body; state.body = { raw: mesh, mesh: upload(mesh), frame: upload(frame), s, plan, q, a: old?.a ?? { x: 0, y: 0, z: 0, turn: 0, walk: 0, speed: 0, breath: 0, flap: 0 } }; Object.assign(state.body.a, { size: genome.size, feet: null });
    old?.mesh.buffer.destroy(); old?.mesh.index?.destroy(); old?.frame.buffer.destroy(); old?.frame.index?.destroy(); if (q === 0) state.ready = true;
  };
  if (!state.body || !fine) await put(1);
  if (mine === turn && fine) await new Promise((done) => { quick = setTimeout(() => put(0).then(done), state.body && !offscreen ? 180 : 0); });
}

const ease = (now, to, dt, rate) => now + (to - now) * (1 - Math.exp(-dt * rate));
/** Moves the creature on by dt seconds in what it is doing. */
function move(body, act, dt, time) {
  const a = body.a, speed = acts(state.genome)[act] ?? 0, hurry = dt > 0.5 ? 1e3 : 2.6, swim = !!body.plan.swim, flying = act === 'fly';
  a.speed = ease(a.speed, speed, dt, hurry); for (const [k, v] of Object.entries({ down: act === 'graze' ? 1 : 0, crouch: act === 'stalk' ? 0.8 : 0, lie: act === 'rest' ? 1 : 0, fly: flying ? 1 : 0, spread: flying ? 1 : 0, up: act === 'stand' ? 0.3 : 0 })) a[k] = ease(a[k] ?? 0, v, dt, hurry);
  const gait = body.gait = gaitAt(a.speed * (1 - a.fly), a.size, { rotary: body.plan.hunter, pairs: Math.max(1, body.s.pairs) });
  a.walk = (a.walk + (dt * a.speed) / gait.stride) % 1000; a.x += a.speed * dt; a.breath += dt * (1.1 + a.speed * 0.4); a.chew = act === 'graze' ? time * 1.1 : 0; a.wag = 0.35 * Math.sin(time * 1.7); a.look = act === 'stand' ? 0.5 * Math.sin(time * 0.4) : 0;
  // Wings beat, and tails sweep, slower the larger the animal (Pennycuick 1996; Bainbridge 1958).
  a.flap += dt * (swim ? (0.35 + a.speed / (1.4 * a.size * body.plan.length)) : 1.15 / Math.sqrt(a.size * body.plan.wings?.span || 1) * 2.2);
  if (swim) a.feet = []; else if (dt > 0 && a.feet) stepFeet(body.s, a, gait, dt, () => 0); else plantAll(body.s, a, gait, () => 0);
  if (a.fly > 0.01 || swim) a.y = 0;
}
window.__framing = framing;
const cameraOf = (body, act) => { const f = framing(body.plan, body.s, act); return { ...f, aim: [f.aim[0] + state.aimOff[0], f.aim[1] + state.aimOff[1], f.aim[2]], ...state.orbit }; };

// ---- Panels -----------------------------------------------------------------
const said = (text) => { $('said').textContent = text; }, round = (v) => (Math.abs(v) >= 100 ? Math.round(v) : Number(v.toPrecision(3)));
const pressed = (b, on) => b.setAttribute('aria-pressed', on);
function button(text, on, click) { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; pressed(b, on); b.addEventListener('click', click); return b; }
function drawActs() {
  $('acts').replaceChildren(...Object.keys(acts(state.genome)).map((name) => button(name, name === state.act, () => { state.act = name; drawActs(); })), Object.assign(document.createElement('span'), { className: 'sep' }), button('Skin', !state.bones, () => { state.bones = false; drawActs(); }), button('Skeleton', state.bones, () => { state.bones = true; drawActs(); }));
}
function drawSliders() {
  $('name').value = state.genome.name; $('tabs').replaceChildren(...GROUPS.map((g) => button(g, g === state.group, () => { state.group = g; drawSliders(); })));
  const list = [];
  for (const [key, t] of Object.entries(TRAITS)) {
    if (t.group !== state.group) continue;
    const label = document.createElement('label'), out = document.createElement('output'), value = state.genome[key]; label.htmlFor = `t-${key}`; label.append(t.label, out);
    const input = document.createElement(t.choices ? 'select' : 'input'); input.id = `t-${key}`;
    if (t.choices) { input.append(...t.choices.map((c) => new Option(c, c, c === value, c === value))); input.addEventListener('change', () => show({ ...state.genome, [key]: input.value })); } else if (t.colour) { input.type = 'color'; input.value = value; input.addEventListener('input', () => show({ ...state.genome, [key]: input.value }, { panel: false })); } else {
      const [lo, hi] = t.range, write = (v) => { out.textContent = t.unit === 'rad' ? `${Math.round((v * 180) / Math.PI)}\u00b0` : `${round(v)}${t.unit ? ` ${t.unit}` : ''}`; };
      Object.assign(input, { type: 'range', min: t.log ? Math.log(lo) : lo, max: t.log ? Math.log(hi) : hi, step: t.whole ? 1 : (hi - lo) / 400 }); input.value = t.log ? Math.log(value) : value; write(value);
      const read = () => Math.min(hi, Math.max(lo, t.log ? Math.exp(Number(input.value)) : Number(input.value)));
      input.addEventListener('input', () => { write(read()); show({ ...state.genome, [key]: read() }, { fine: false, panel: false }); }); input.addEventListener('change', () => show({ ...state.genome, [key]: read() }));
    }
    list.push(label, input);
  }
  $('sliders').replaceChildren(...list);
}
function facts() {
  $('role').value = roleOf(state.genome);
  const f = fitness(state.genome, state.world ?? {}), rows = Object.entries(f.reasons).map(([k, v]) => { const d = document.createElement('div'); d.className = `bar${v < 0.5 ? ' low' : ''}`; const i = document.createElement('i'), b = document.createElement('b'); b.style.width = `${Math.round(v * 100)}%`; i.append(b); d.append(k, i, `${Math.round(v * 100)}`); return d; });
  $('facts').textContent = `${round(f.massKg)} kg, ${round(f.speedMs * 3.6)} km/h at most`; const total = document.createElement('div'); total.id = 'fit'; total.textContent = `Fit: ${Math.round(f.fit * 100)} of 100`; $('reasons').replaceChildren(total, ...rows);
}
/** Six young of the creature on show, each a little different. Picking one makes it the parent of the next. */
async function litter() {
  const r = Math.random, mine = (state.litterTurn = (state.litterTurn ?? 0) + 1), young = Array.from({ length: 6 }, () => mutate(state.genome, r, 0.35, 0.3));
  const cells = young.map((genome) => { const b = button('', false, () => { show(genome); litter(); }), c = document.createElement('canvas'); c.width = 144; c.height = 116; b.append(c); b.title = 'Make this one the parent'; return { b, c, genome }; });
  $('young').replaceChildren(...cells.map((x) => x.b));
  for (const { c, genome } of cells) {
    const { mesh } = await build(genome, 1); if (mine !== state.litterTurn) return;
    const plan = express(genome), s = skeleton(plan), a = { x: 0, y: 0, z: 0, turn: 0, walk: 0.1, speed: 0.4, size: genome.size, breath: 0, flap: 0.1, feet: [] }, gait = gaitAt(a.speed, a.size, { pairs: Math.max(1, s.pairs) }), m = upload(mesh); if (!plan.swim) plantAll(s, a, gait, () => 0);
    const cc = c.getContext('webgpu'); cc.configure({ device, format, alphaMode: 'opaque' }); draw(cc.getCurrentTexture().createView(), c.width, c.height, { mesh: m, s, a, gait, camera: { ...framing(plan, s, 'walk'), yaw: 0.5, pitch: 0.14, far: 2.3 } }, { furry: false }); device.queue.onSubmittedWorkDone().then(() => { m.buffer.destroy(); m.index?.destroy(); });
  }
}
const ask = async (route, body) => { const r = await fetch(`/api/studio/${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), v = await r.json(); if (!r.ok) throw new Error(v.errors?.join(' ') ?? 'The studio could not do that.'); return v; };
async function pickWorld() { const id = $('planet').value; state.world = null; if (id) try { state.world = (await ask('creature/world', { planet: id })).world; } catch (e) { said(e.message); } $('place').disabled = !id; facts(); }
/** Runs evolution in steps so that each stage of the line can be seen. */
async function evolveHere() {
  const { creature, fit, history } = evolve(state.genome, state.world ?? {}, { generations: Number($('gens').value), seed: Math.floor(Math.random() * 1e9) }), stages = history.filter((h) => h.sample);
  $('evolve').disabled = true;
  for (const h of stages.slice(1, -1)) { said(`Generation ${h.generation}: fit ${Math.round(h.best * 100)} of 100`); await show(h.sample, { fine: false }); await new Promise((r) => setTimeout(r, 650)); }
  await show(creature); said(`After ${history.length - 1} generations: fit ${Math.round(history[0].best * 100)} became ${Math.round(fit * 100)} of 100.`); $('evolve').disabled = false; litter();
}

if (!offscreen) {
  $('like').append(new Option('Pick an animal', ''), ...Object.keys(ANIMALS).map((n) => new Option(n, n))); $('like').addEventListener('change', () => { if ($('like').value) { show(animal($('like').value)); litter(); } });
  const wild = () => { $('wildOut').textContent = `${Math.round($('wild').value * 100)}%`; $('gensOut').textContent = $('gens').value; }; wild(); $('wild').addEventListener('input', wild); $('gens').addEventListener('input', wild);
  $('random').addEventListener('click', () => { $('like').value = ''; const g = randomCreature(Math.floor(Math.random() * 4294967296), { wild: Number($('wild').value) }); show(g); litter(); });
  $('litter').addEventListener('click', litter); $('evolve').addEventListener('click', evolveHere); $('planet').addEventListener('change', pickWorld);
  $('name').addEventListener('change', () => { state.genome = { ...state.genome, name: $('name').value.trim() || 'creature' }; });
  $('place').addEventListener('click', async () => { try { const r = await ask('creature/place', { planet: $('planet').value, role: $('role').value, creature: state.genome }); said(`${state.genome.name} now lives there. Open a place there to meet it.`); } catch (e) { said(e.message); } });
  $('save').addEventListener('click', () => { const url = URL.createObjectURL(new Blob([`${JSON.stringify({ format: 'space-sandbox-creature-1', ...state.genome }, null, 2)}\n`], { type: 'application/json' })), a = document.createElement('a'); a.href = url; a.download = `${state.genome.name.replace(/[^\w-]+/g, '-')}.creature.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); });
  $('glb').addEventListener('click', () => { if (!state.body?.raw) return; const bytes = exportGlb(state.body.raw, { name: state.genome.name, scale: state.genome.size }), url = URL.createObjectURL(new Blob([bytes], { type: 'model/gltf-binary' })), a = document.createElement('a'); a.href = url; a.download = `${state.genome.name.replace(/[^\w-]+/g, '-')}.glb`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); said(`Exported ${state.genome.name}.glb (${Math.round(bytes.byteLength / 1024)} KB)`); });
  const setCam = (yaw, pitch, far, ax = 0, ay = 0) => { state.spin = false; pressed($('camSpin'), false); Object.assign(state.orbit, { yaw, pitch, far }); state.aimOff = [ax, ay]; };
  $('cam34').addEventListener('click', () => setCam(0.55, 0.16, 2.3));
  $('camSide').addEventListener('click', () => setCam(0, 0.08, 2.2));
  $('camHead').addEventListener('click', () => setCam(0.45, 0.12, 0.95, (state.body?.s.poll[0] ?? 0.5) * 0.5, (state.body?.s.poll[1] ?? 1.0) * 0.25));
  $('camSpin').addEventListener('click', () => { state.spin = !state.spin; pressed($('camSpin'), state.spin); });
  $('open').addEventListener('click', () => $('file').click()); $('file').addEventListener('change', async () => { try { await show(readGenome(JSON.parse(await $('file').files[0].text()))); litter(); said(''); } catch (e) { said(e.message); } $('file').value = ''; });
  fetch('/api/planets').then((r) => r.json()).then((ids) => { $('planet').append(new Option('Earth', ''), ...ids.map((id) => new Option(id.replace('/worlds/', ' '), id))); if (params.get('planet')) $('planet').value = params.get('planet'); pickWorld(); }).catch(() => {});
  let held = null; canvas.addEventListener('pointerdown', (e) => { held = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); }); canvas.addEventListener('pointerup', () => { held = null; });
  canvas.addEventListener('pointermove', (e) => { if (!held) return; state.orbit.yaw -= (e.clientX - held[0]) * 0.006; state.orbit.pitch = Math.min(1.45, Math.max(-0.1, state.orbit.pitch + (e.clientY - held[1]) * 0.005)); held = [e.clientX, e.clientY]; });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); state.orbit.far = Math.min(6, Math.max(0.25, state.orbit.far * Math.exp(e.deltaY * 0.0012))); }, { passive: false });
}

const start = params.get('genome') ? JSON.parse(params.get('genome')) : params.has('random') ? randomCreature(params.get('random'), { wild: num('wild', 0.6) }) : animal(params.get('like') ?? 'lion');
await show(start).catch((e) => fail(e.message));
if (offscreen) {
  let simAt = -1, simAct = null, simBody = null, capTex = null;
  const renderCreatureRgba = async (w, h, t) => {
    const b = state.body;
    // Step incrementally O(1) when advancing sequentially through a clip, instead of re-simulating from t=0 each frame.
    if (simBody !== b || simAct !== state.act || t < simAt - 1e-6 || simAt < 0) {
      Object.assign(b.a, { x: 0, walk: 0, speed: 0, flap: 0, breath: 0, feet: null });
      move(b, state.act, 10, 0); Object.assign(b.a, { x: 0, walk: 0, flap: 0 }); b.a.feet = null; move(b, state.act, 0, 0);
      for (let left = t; left > 1e-6; left -= 1 / 60) move(b, state.act, Math.min(left, 1 / 60), t - left);
    } else if (t > simAt + 1e-6) {
      let cur = simAt;
      while (t - cur > 1e-6) { const step = Math.min(t - cur, 1 / 60); move(b, state.act, step, cur); cur += step; }
    }
    simBody = b; simAct = state.act; simAt = t;
    if (!capTex || capTex.width !== w || capTex.height !== h) {
      capTex?.destroy();
      capTex = device.createTexture({ size: [w, h], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    }
    const cam = cameraOf(b, state.act);
    cam.aim = [cam.aim[0] + num('ax', 0), cam.aim[1] + num('ay', 0), 0];
    draw(capTex.createView(), w, h, { ...b, gait: b.gait, camera: cam }, { bones: state.bones });
    return textureToRgba(device, capTex);
  };
  /** Draws one picture t seconds into the movement and returns base64 PNG. */
  window.__picture = async (w, h, t) => {
    const { data } = await renderCreatureRgba(w, h, t);
    const c = new OffscreenCanvas(w, h); c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.buffer.slice(0)), w, h), 0, 0);
    const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
    let text = ''; for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768)); return btoa(text);
  };
  let at = num('t', 0.4); window.__frames = 9; window.__seek = (t) => { at = t; window.__frames += 2; return window.__frames - 2; };
  window.__direct = async (d = {}) => {
    if (d.like && d.like !== state.genome?.name) { await show(animal(d.like)); simAt = -1; }
    if (d.act !== undefined) state.act = d.act;
    if (d.yaw !== undefined) state.orbit.yaw = d.yaw;
    if (d.pitch !== undefined) state.orbit.pitch = d.pitch;
    if (d.far !== undefined) state.orbit.far = d.far;
    if (d.ax !== undefined || d.ay !== undefined) state.aimOff = [d.ax ?? state.aimOff[0], d.ay ?? state.aimOff[1]];
    if (d.bones !== undefined) state.bones = Boolean(d.bones);
    if (d.t !== undefined) at = d.t;
    window.__frames += 2; return window.__frames - 2;
  };
  window.__capture = async () => `data:image/png;base64,${await window.__picture(innerWidth, innerHeight, at)}`;
  offerStream(async () => renderCreatureRgba(innerWidth, innerHeight, at));
  window.__ready = true;
} else {
  litter(); let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000), scale = Math.min(2, devicePixelRatio), w = Math.max(1, Math.round(canvas.clientWidth * scale)), h = Math.max(1, Math.round(canvas.clientHeight * scale)); last = now;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    if (state.body) { if (state.spin) state.orbit.yaw += dt * 0.55; move(state.body, state.act, state.still ? 0 : dt, now / 1000); draw(context.getCurrentTexture().createView(), w, h, { ...state.body, gait: state.body.gait, camera: cameraOf(state.body, state.act) }, { bones: state.bones }); }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
