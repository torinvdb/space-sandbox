import { CRAG_LODS, cragCells, gridIndex, pickCrags } from './crag.js';
import { detailProfile, hidePanels, keepDetail, nextFrame, offerPictures, offerStream, renderScale, rest, textureToCanvas, textureToRgba } from './embed.js';
import { createPerfHud } from './perf.js';
import { groundPath } from './sim/flight.js';
import { beetlePose, MAX_BEETLES, POSE_FLOATS, SCALE } from './beetle.js';
// The ground-level view. Plain WebGPU, no libraries.
import { buildLeafSheet, buildPlant, KINDS, PICK_STEP, SPARED, treeLevels, VARIANTS, VENT_TOP, VERTEX_FLOATS } from './flora.js';
import { drawMesh, uploadMesh } from './mesh.js';
import { buildCloudNoise } from './cloud-noise.js';
import { buildMaterials, surfaceInfo } from './materials.js';
import { BEND_FLOATS, createBend } from './sim/bend.js';
import { CHUNK, loadRegion } from './ground-data.js';
import { COUNTRY_SHADER, SHADE_SHADER, countryHeight, createCountry } from './country.js';
import { meteorsAt, sourcesAt } from './sim/meteors.js';
import { meteorShowers } from './sim/smallbodies.js';
import { secondSun, starColour } from './sim/starlight.js';
import { createWaterSim } from './water-sim.js';
import { stepWeather } from './weather.js';
import { createAirTables } from './air-gpu.js';
import { loadLocalWeather } from './localweather.js';
import { transmittance } from './sim/air.js';
import { createSound, soundSpeed } from './sound.js';
import { createFlocks, FLOCK_BYTES } from './flocks.js';
import { BONE_BYTES, startLife } from './life.js';
import { canopyOf, createRoamers, ROAM_BYTES } from './roamers.js';
import { seedOf } from './sim/forest.js';
import { waveLift } from './sim/waves.js';
import { createSurf, seaFan, SPRAY } from './surf.js';
import { AU_KM, SUN_EARTH_MASSES, centreMass } from './sim/orbit.js';
import { auroraColours, worldFacts } from './worldair.js';
import { CLOUD_SHADOW, MAX_LIGHTS, MAX_METEORS, POST, SCENE, SHADOW, SKY_BAKE, UNIFORM_FLOATS, VEIL } from './ground-shaders.js';
import { createWildfire } from './wildfire.js';
import { createWebScene } from './web.js';
import { createEye } from './eye.js';

const $ = (id) => document.getElementById(id);
// A script error stops the view; record it so a headless shot fails at once instead of waiting.
window.addEventListener('error', (e) => { window.__error = window.__error ?? e.message; });
window.addEventListener('unhandledrejection', (e) => { window.__error = window.__error ?? String(e.reason?.message ?? e.reason); });
const VENT_CELL = 45;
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

async function compile(code, label) {
  const module = device.createShaderModule({ code, label });
  const info = await module.getCompilationInfo();
  const problems = info.messages.filter((m) => m.type === 'error');
  if (problems.length) fail(`Shader error in ${label}: ` + problems.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join(' | '));
  return module;
}
const [sceneModule, shadowModule, skyModule, cloudShadowModule, postModule, veilModule, countryModule, shadeModule] = await Promise.all([
  compile(SCENE, 'scene'), compile(SHADOW, 'shadow'), compile(SKY_BAKE, 'sky'), compile(CLOUD_SHADOW, 'cloud shadow'), compile(POST, 'post'), compile(VEIL, 'flames and smoke'), compile(COUNTRY_SHADER, 'country'), compile(SHADE_SHADER, 'hill shade'),
]);

// ---- Layouts ---------------------------------------------------------------
const BOTH = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
const texEntry = (binding, sampleType) => ({ binding, visibility: BOTH, texture: { sampleType } });
const vol = (binding) => ({ binding, visibility: BOTH, texture: { sampleType: 'float', viewDimension: '3d' } });
const footData = new Float32Array(MAX_BEETLES * POSE_FLOATS);
const footTargets = device.createBuffer({ size: footData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
const footBuffer = device.createBuffer({ size: footData.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
const footEntry = { binding: 21, resource: { buffer: footBuffer } };
const boneBuffer = device.createBuffer({ size: BONE_BYTES + FLOCK_BYTES + ROAM_BYTES, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
const bend = createBend(), bendBuffer = device.createBuffer({ size: BEND_FLOATS * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
const bendEntry = { binding: 28, resource: { buffer: bendBuffer } };
const bendLayout = { binding: 28, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } };
const boneEntry = { binding: 27, resource: { buffer: boneBuffer } };
const boneLayout = { binding: 27, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } };
const fireLayout = { binding: 26, visibility: BOTH, buffer: { type: 'read-only-storage' } };
const footLayout = { binding: 21, visibility: BOTH, buffer: { type: 'read-only-storage' } };
const compute = GPUShaderStage.COMPUTE;
const gaitLayout = device.createBindGroupLayout({ entries: [
  { binding: 0, visibility: compute, buffer: {} }, { binding: 1, visibility: compute, sampler: {} },
  ...[3, 5, 6, 8].map(binding => ({ binding, visibility: compute, texture: { sampleType: binding === 3 ? 'unfilterable-float' : 'float', viewDimension: binding === 6 ? '2d-array' : '2d' } })),
  { binding: 22, visibility: compute, buffer: { type: 'storage' } }, { binding: 23, visibility: compute, buffer: {} },
] });
const gait = device.createComputePipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [gaitLayout] }),
  compute: { module: sceneModule, entryPoint: 'placeFeet' } });
const lightLayout = device.createBindGroupLayout({ entries: [
  footLayout, boneLayout, bendLayout,
  { binding: 0, visibility: BOTH, buffer: {} }, { binding: 1, visibility: BOTH, sampler: {} },
  texEntry(3, 'unfilterable-float'), texEntry(4, 'unfilterable-float'), texEntry(11, 'float'),
] });
const mainLayout = device.createBindGroupLayout({ entries: [
  { binding: 24, visibility: GPUShaderStage.FRAGMENT, texture: {} }, { binding: 25, visibility: GPUShaderStage.FRAGMENT, texture: {} },
  footLayout, boneLayout, bendLayout, fireLayout,
  { binding: 0, visibility: BOTH, buffer: {} }, { binding: 1, visibility: BOTH, sampler: {} },
  { binding: 2, visibility: BOTH, sampler: { type: 'comparison' } },
  texEntry(3, 'unfilterable-float'), texEntry(4, 'unfilterable-float'), texEntry(5, 'float'), { binding: 6, visibility: BOTH, texture: { viewDimension: '2d-array' } }, texEntry(7, 'float'), texEntry(8, 'float'),
  texEntry(9, 'float'), texEntry(10, 'depth'), texEntry(11, 'float'), texEntry(12, 'float'),
  texEntry(13, 'float'), vol(16), vol(17),
  { binding: 19, visibility: GPUShaderStage.FRAGMENT, texture: { viewDimension: '2d-array' } },
] });
// The sea reads the ground, the light and the map of the swell. It draws nothing else, so it stays within 16 textures.
const seaLayout = device.createBindGroupLayout({ entries: [
  { binding: 0, visibility: BOTH, buffer: {} }, { binding: 1, visibility: BOTH, sampler: {} }, { binding: 2, visibility: BOTH, sampler: { type: 'comparison' } },
  texEntry(3, 'unfilterable-float'), texEntry(4, 'unfilterable-float'), texEntry(7, 'float'), texEntry(9, 'float'), texEntry(10, 'depth'), texEntry(13, 'float'), vol(16), vol(17),
  texEntry(30, 'unfilterable-float'), texEntry(31, 'float'),
] });
// The cloud shadow bake reads only the noise volumes.
const volumeLayout = device.createBindGroupLayout({ entries: [
  { binding: 0, visibility: BOTH, buffer: {} }, { binding: 1, visibility: BOTH, sampler: {} }, vol(16), vol(17),
] });
// The last pass reads the finished scene and its depth.
const POST_ENTRIES = [
  { binding: 0, visibility: BOTH, buffer: {} }, { binding: 1, visibility: BOTH, sampler: {} },
  { binding: 2, visibility: BOTH, sampler: { type: 'comparison' } },
  texEntry(3, 'unfilterable-float'), texEntry(7, 'float'),
  texEntry(9, 'float'), texEntry(10, 'depth'), texEntry(13, 'float'), texEntry(14, 'float'), texEntry(15, 'depth'), vol(16), vol(17), texEntry(19, 'float'), texEntry(20, 'depth'),
  { binding: 18, visibility: BOTH, buffer: {} },
];
const farLayout = device.createBindGroupLayout({ entries: POST_ENTRIES });
// Clouds and beams are worked out on a smaller picture first, by the same shader.
const softLayout = device.createBindGroupLayout({ entries: [...POST_ENTRIES, texEntry(21, 'float'), texEntry(22, 'float')] });
// Flames and smoke read the ground, the depth of the scene and the noise volumes.
const veilLayout = device.createBindGroupLayout({ entries: [
  { binding: 0, visibility: BOTH, buffer: {} }, { binding: 1, visibility: BOTH, sampler: {} },
  texEntry(3, 'unfilterable-float'), texEntry(9, 'float'), texEntry(15, 'depth'), vol(16), vol(17), fireLayout, vol(28), { binding: 29, visibility: BOTH, sampler: {} },
] });
const skyLayout = device.createBindGroupLayout({ entries: [
  { binding: 0, visibility: BOTH, buffer: {} }, { binding: 1, visibility: BOTH, sampler: {} }, { binding: 2, visibility: BOTH, buffer: {} },
  texEntry(3, 'float'), texEntry(4, 'float'), texEntry(5, 'float'),
] });
const lightPipeLayout = device.createPipelineLayout({ bindGroupLayouts: [lightLayout] });
const mainPipeLayout = device.createPipelineLayout({ bindGroupLayouts: [mainLayout] });
const volumePipeLayout = device.createPipelineLayout({ bindGroupLayouts: [volumeLayout] });
const farPipeLayout = device.createPipelineLayout({ bindGroupLayouts: [farLayout] });
const postPipeLayout = device.createPipelineLayout({ bindGroupLayouts: [softLayout] });

const STRIDE = VERTEX_FLOATS * 4;
const plantBuffers = [
  { arrayStride: STRIDE, attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' },
    { shaderLocation: 2, offset: 24, format: 'float32x2' }, { shaderLocation: 3, offset: 32, format: 'float32x3' }, { shaderLocation: 4, offset: 44, format: 'float32x3' },
  ] },
  { arrayStride: 32, stepMode: 'instance', attributes: [{ shaderLocation: 5, offset: 0, format: 'float32x4' }, { shaderLocation: 6, offset: 16, format: 'float32x4' }] },
];
const cragBuffers = [{ arrayStride: 8, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x2' }] }];
const depthOn = { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' };
const depthOff = { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'always' };
const premultiplied = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
const SKY_W = 256, SKY_H = 128, SHADOW_SIZE = 2048, CLOUD_SHADOW_SIZE = 512, HDR = 'rgba16float';

// The sea is a fan of rings in front of the eye, close together near it and far apart at the horizon.
const SEA_RINGS = 620, SEA_SPOKES = 420;
const pipes = {
  skyBake: device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [skyLayout] }), vertex: { module: skyModule, entryPoint: 'vsFull' }, fragment: { module: skyModule, entryPoint: 'fs', targets: [{ format: 'rgba16float' }] } }),
  shadowTerrain: device.createRenderPipeline({ layout: lightPipeLayout, vertex: { module: shadowModule, entryPoint: 'vsTerrain' }, depthStencil: { ...depthOn, depthBias: 2, depthBiasSlopeScale: 2.5 } }),
  shadowPlant: device.createRenderPipeline({ layout: lightPipeLayout, vertex: { module: shadowModule, entryPoint: 'vsPlant', buffers: plantBuffers }, fragment: { module: shadowModule, entryPoint: 'fsPlant', targets: [] }, depthStencil: { ...depthOn, depthBias: 2, depthBiasSlopeScale: 2.5 } }),
  cloudShadow: device.createRenderPipeline({ layout: volumePipeLayout, vertex: { module: cloudShadowModule, entryPoint: 'vsFull' }, fragment: { module: cloudShadowModule, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] } }),
  far: device.createRenderPipeline({ layout: farPipeLayout, vertex: { module: postModule, entryPoint: 'vsFull' }, fragment: { module: postModule, entryPoint: 'fsFar', targets: [{ format: HDR }, { format: HDR }] } }),
  post: device.createRenderPipeline({ layout: postPipeLayout, vertex: { module: postModule, entryPoint: 'vsFull' }, fragment: { module: postModule, entryPoint: 'fs', targets: [{ format: HDR }] } }),
  terrain: device.createRenderPipeline({ layout: mainPipeLayout, vertex: { module: sceneModule, entryPoint: 'vsTerrain' }, fragment: { module: sceneModule, entryPoint: 'fsTerrain', targets: [{ format: HDR }] }, depthStencil: depthOn }),
  plant: device.createRenderPipeline({ layout: mainPipeLayout, vertex: { module: sceneModule, entryPoint: 'vsPlant', buffers: plantBuffers }, fragment: { module: sceneModule, entryPoint: 'fsPlant', targets: [{ format: HDR }] }, depthStencil: depthOn }),
  plantFur: device.createRenderPipeline({ layout: mainPipeLayout, vertex: { module: sceneModule, entryPoint: 'vsPlant', buffers: plantBuffers }, fragment: { module: sceneModule, entryPoint: 'fsPlant', targets: [{ format: HDR, blend: premultiplied }] }, depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'less-equal' } }),
  crags: CRAG_LODS.map(({ side }) => device.createRenderPipeline({ layout: mainPipeLayout, vertex: { module: sceneModule, entryPoint: 'vsCrag', constants: { cragSide: side }, buffers: cragBuffers }, fragment: { module: sceneModule, entryPoint: 'fsTerrain', targets: [{ format: HDR }] }, depthStencil: depthOn })),
  shadowCrags: CRAG_LODS.map(({ side }) => device.createRenderPipeline({ layout: lightPipeLayout, vertex: { module: shadowModule, entryPoint: 'vsCrag', constants: { cragSide: side }, buffers: cragBuffers }, depthStencil: { ...depthOn, depthBias: 2, depthBiasSlopeScale: 2.5 } })),
  detail: device.createRenderPipeline({ layout: mainPipeLayout, vertex: { module: sceneModule, entryPoint: 'vsDetail' }, fragment: { module: sceneModule, entryPoint: 'fsTerrain', targets: [{ format: HDR }] }, depthStencil: depthOn }),
  veil: device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [veilLayout] }), vertex: { module: veilModule, entryPoint: 'vsFull' }, fragment: { module: veilModule, entryPoint: 'fs', targets: [{ format: HDR }] } }),
  ember: device.createRenderPipeline({ layout: mainPipeLayout, vertex: { module: sceneModule, entryPoint: 'vsEmber', buffers: [{ arrayStride: 32, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'float32x4' }] }] },
    fragment: { module: sceneModule, entryPoint: 'fsEmber', targets: [{ format: HDR, blend: premultiplied }] }, depthStencil: { ...depthOn, depthWriteEnabled: false } }),
  water: device.createRenderPipeline({ layout: mainPipeLayout, vertex: { module: sceneModule, entryPoint: 'vsWater' }, fragment: { module: sceneModule, entryPoint: 'fsWater', targets: [{ format: HDR, blend: premultiplied }] }, depthStencil: depthOn }),
  spray: device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [seaLayout] }), vertex: { module: sceneModule, entryPoint: 'vsSpray', buffers: [{ arrayStride: 16, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }] }] },
    fragment: { module: sceneModule, entryPoint: 'fsSpray', targets: [{ format: HDR, blend: premultiplied }] }, depthStencil: { ...depthOn, depthWriteEnabled: false } }),
  sea: device.createRenderPipeline({ layout: device.createPipelineLayout({ bindGroupLayouts: [seaLayout] }), vertex: { module: sceneModule, entryPoint: 'vsSea', constants: { seaRings: SEA_RINGS, seaSpokes: SEA_SPOKES } }, fragment: { module: sceneModule, entryPoint: 'fsSea', targets: [{ format: HDR, blend: premultiplied }] }, depthStencil: depthOn }),
};

const sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat', maxAnisotropy: 4 });
const shadowSampler = device.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' });
const OFF = new Set((params.get('off') ?? '').split(','));
const uniforms = new Float32Array(UNIFORM_FLOATS);
// Stands in for the map of the living world while there is none: full grass, no soot, full shade.
const calmTex = device.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
device.queue.writeTexture({ texture: calmTex }, new Uint8Array([255, 0, 255, 255]), { bytesPerRow: 4 }, [1, 1]);
// The fine ground mesh that follows the eye: DETAIL_SIDE vertices a side, DETAIL_STEP metres apart.
const DETAIL_STEP = 0.25, DETAIL_SIDE = 193;
const detailIndex = new Uint32Array((DETAIL_SIDE - 1) * (DETAIL_SIDE - 1) * 6);
for (let j = 0, k = 0; j < DETAIL_SIDE - 1; j++) for (let i = 0; i < DETAIL_SIDE - 1; i++) {
  const a = j * DETAIL_SIDE + i;
  detailIndex[k++] = a; detailIndex[k++] = a + 1; detailIndex[k++] = a + DETAIL_SIDE;
  detailIndex[k++] = a + 1; detailIndex[k++] = a + DETAIL_SIDE + 1; detailIndex[k++] = a + DETAIL_SIDE;
}
const detailBuffer = device.createBuffer({ size: detailIndex.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
device.queue.writeBuffer(detailBuffer, 0, detailIndex);
// Cliffs: one instance of a finely cut square for every steep cell in reach (crag.js).
const cragIndex = CRAG_LODS.map(({ side }) => {
  const index = gridIndex(side), buffer = device.createBuffer({ size: index.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(buffer, 0, index);
  return { buffer, count: index.length };
});
const seaIndex = gridIndex(SEA_SPOKES - 1, SEA_RINGS - 1), seaBuffer = device.createBuffer({ size: seaIndex.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
device.queue.writeBuffer(seaBuffer, 0, seaIndex);
const uniformBuffer = device.createBuffer({ size: uniforms.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
const skyTex = device.createTexture({ size: [SKY_W, SKY_H], format: 'rgba16float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
const cloudShadowTex = device.createTexture({ size: [CLOUD_SHADOW_SIZE, CLOUD_SHADOW_SIZE], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
const noise = buildCloudNoise(device);
const vol3 = (tex) => tex.createView({ dimension: '3d' });
const BOLT_SEGMENTS = 32;
const boltData = new Float32Array(4 + BOLT_SEGMENTS * 8);
const boltBuffer = device.createBuffer({ size: boltData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
const wildfire = await createWildfire(device, { sampler, noise: vol3(noise.shape) });
const volumeBind = device.createBindGroup({ layout: volumeLayout, entries: [
  { binding: 0, resource: { buffer: uniformBuffer } }, { binding: 1, resource: sampler }, { binding: 16, resource: vol3(noise.shape) }, { binding: 17, resource: vol3(noise.detail) },
] });
const shadowTex = device.createTexture({ size: [SHADOW_SIZE, SHADOW_SIZE], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });

// The leaf sheet.
const sheet = buildLeafSheet();
const leafTex = device.createTexture({ size: [sheet[0].width, sheet[0].height], format: 'rgba8unorm-srgb', mipLevelCount: sheet.length, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
sheet.forEach((level, i) => device.queue.writeTexture({ texture: leafTex, mipLevel: i }, level.data, { bytesPerRow: level.width * 4 }, [level.width, level.height]));

// Plant models: kind, variant, level of detail.
const LODS = 4, NEAREST = [0, 2, 3, 1];
const models = new Array(KINDS.length * VARIANTS * LODS);
const modelIndex = (kind, variant, lod) => (kind * VARIANTS + variant) * LODS + lod;
/** Models are built the first time one is in view. */
const modelAt = (key) => (models[key] ??= uploadMesh(device, buildPlant(Math.floor(key / LODS / VARIANTS), Math.floor(key / LODS) % VARIANTS, key % LODS)));

const clampSampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
const airTables = createAirTables(device);
const skyBind = device.createBindGroup({ layout: skyLayout, entries: [
  { binding: 0, resource: { buffer: uniformBuffer } }, { binding: 1, resource: clampSampler }, { binding: 2, resource: { buffer: airTables.buffer } },
  { binding: 3, resource: airTables.transmit.createView() }, { binding: 4, resource: airTables.multi.createView() }, { binding: 5, resource: airTables.sky.createView() },
] });

const state = {
  weather: {}, weatherSeed: num('weatherseed', 0),
  region: null, water: null, soaked: false, land: { mean: 0, relief: 0, low: 0, tone: [0, 0, 0] }, bolt: null, mainBind: null, lightBind: null, facts: null, air: null, airKey: '', local: null, wx: null,
  // Hours of weather since the start, and snow on the ground from 0 to 1.
  weatherHour: num('hours', 0), snow: null,
  x: num('x', 0), z: num('z', 0), y: 0, above: num('h', 1.7), lamp: params.has('lamp') ? params.get('lamp') === '1' : undefined, yaw: (num('yaw', 0) * Math.PI) / 180, pitch: (num('pitch', -4) * Math.PI) / 180,
  time: num('t', 0), flash: num('flash', 0), instances: null, instanceBuffer: null, draws: [], lastPick: null, meshStep: num('step', 1),
  indexBuffer: null, indexCount: 0, grid: 0, skyKey: '',
};

// ---- Small matrix kit --------------------------------------------------------
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function lookAt(eye, f, upHint) {
  const r = normalize(cross(f, upHint)), up = cross(r, f);
  return [r[0], up[0], -f[0], 0, r[1], up[1], -f[1], 0, r[2], up[2], -f[2], 0, -dot(r, eye), -dot(up, eye), dot(f, eye), 1];
}
function multiply(a, b) {
  const o = new Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
}

// ---- The living world --------------------------------------------------------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// Days of the simulation in one second of viewing.
const SPEEDS = [['Paused', 0], ['Real time', 1 / 86400], ['1 minute a second', 1 / 1440], ['1 hour a second', 1 / 24], ['1 day a second', 1], ['1 month a second', 30.4], ['1 year a second', 365], ['10 years a second', 3650], ['100 years a second', 36500]];
for (const [name, days] of SPEEDS) $('speed').add(new Option(name, String(days)));
$('speed').value = params.get('speed') ?? String(1 / 86400);
const yearPhase = () => ((Number($('month').value) - 0.5) / 12) % 1;
const showMonth = () => { $('monthName').textContent = MONTHS[Math.floor(yearPhase() * 12) % 12]; };
function beginLife(region) {
  state.life?.stop(); state.life = null;
  const setting = region.info.setting, wanted = offscreen ? params.has('years') : params.get('life') !== '0';
  const can = wanted && setting && (!setting.seabed || creatures.flyer || creatures.swimmer) && region.recipe.atmosphere !== 'none' && region.recipe.wetness > 0;
  $('life').hidden = !can;
  if (!can) return;
  state.life = startLife(device, region, planetId, boneBuffer, {
    placed: creatures,
    planetSeed: seedOf(region.recipe.seed), seed: seedOf(`${region.recipe.seed}/${region.info.name}`), phase: yearPhase(), pace: Number($('speed').value), years: num('years', 0), warming: num('warming', 0), still: offscreen, fireHours: params.has('fire') ? num('fire') : null,
    eye: [state.x, state.z, state.yaw], onPlants: () => { state.lastPick = null; }, onState: showLife,
  });
}
const plural = (n, word) => `${n.toLocaleString('en')} ${word}${n === 1 ? '' : 's'}`;
function showLife(s) {
  if (params.get('ui') === '0') return;
  const w = s.now.wildlife?.species ?? [], f = s.now.forest, roaming = s.now.parties ?? [];
  // The speed actually reached, over the last few reports.
  const at = performance.now(), seen = (state.lifeSeen ??= []);
  seen.push([at, s.day]); while (seen.length > 8) seen.shift();
  const rate = seen.length > 1 ? (seen[seen.length - 1][1] - seen[0][1]) / Math.max(0.001, (at - seen[0][0]) / 1000) : 0;
  const asked = state.life?.pace ?? 0;
  $('lifeFacts').textContent = [
    `Year ${Math.floor(s.day / 365) + 1}${asked > 1 && rate < asked * 0.7 ? `, reaching ${rate > 365 ? `${(rate / 365).toFixed(1)} years` : `${rate.toFixed(0)} days`} a second` : ''}`,
    ...(f ? [`${plural(f.trees, 'tree')}, leaf area ${f.leafArea.toFixed(2)}`] : []),
    ...w.map((k, i) => `${plural(k.count, k.name)}${k.count ? `, ${k.massKg.toFixed(0)} kg` : ''}`),
    ...roaming.map((r) => `${r.name}: ${r.count}, ${r.young} of them young, in ${plural(r.parties, 'party').replace('partys', 'parties')}`),
    ...(f ? [s.fire ? 'Fire burning' : s.dry > 0.6 ? 'Fuel is dry' : 'Fuel is damp'] : []),
  ].join('\n');
  $('lifeLog').replaceChildren(...s.log.slice(-4).reverse().map((l) => { const li = document.createElement('li'); li.textContent = `Year ${Math.floor(l.year) + 1}: ${l.text}`; return li; }));
  drawLifeChart(s.years, f ? [] : null, roaming);
}
/** Leaf area and the three kinds of animal over the last centuries, each on its own scale. */
function drawLifeChart(years, land, roaming) {
  const c = $('lifeChart'), g = c.getContext('2d'), w = c.width, h = c.height;
  g.clearRect(0, 0, w, h);
  c.hidden = years.length < 2;
  if (c.hidden) return;
  const rows = [['Leaves', '#7ad38b', (y) => y.leafArea], ['Light grazers', '#ffc56b', (y) => y.animals[0] ?? 0], ['Heavy grazers', '#e08a5a', (y) => y.animals[1] ?? 0], ['Predators', '#ff6f7d', (y) => y.animals[2] ?? 0]];
  const colours = ['#9ad7ff', '#c79bff'];
  if (!land) rows.length = 0;
  roaming.forEach((r, i) => rows.push([r.name.slice(0, 13), colours[i], (y) => y.parties[i] ?? 0]));
  g.font = '16px ui-monospace, monospace'; g.lineWidth = 2;
  rows.forEach(([name, colour, of], i) => {
    const top = (i * h) / rows.length + 2, tall = h / rows.length - 6, most = Math.max(...years.map(of), 1e-6);
    g.strokeStyle = colour; g.beginPath();
    years.forEach((y, k) => { const px = 130 + ((w - 134) * k) / (years.length - 1), py = top + tall * (1 - of(y) / most); if (k) g.lineTo(px, py); else g.moveTo(px, py); });
    g.stroke(); g.fillStyle = colour; g.fillText(name, 0, top + tall * 0.75);
  });
}

async function choose(name) {
  const region = await loadRegion(device, planetId, name);
  state.region = region; state.web = null; state.hill = country.attach(region);
  beginLife(region);
  state.flocks = createFlocks(device, region, boneBuffer, BONE_BYTES);
  state.roamers = createRoamers(device, creatures, { ground: region.heightAt, top: (x, z) => region.waterAt(x, z), canopy: canopyOf(region.plants, region.size), span: region.size, seed: seedOf(`${region.recipe.seed}/${region.info.name}`) % 1000 }, boneBuffer, BONE_BYTES + FLOCK_BYTES);
  state.facts = worldFacts(region.recipe, surface.world, surface.info);
  state.airKey = ''; state.local = null; state.snow = null;
  const t = region.textures;
  const view = (tex) => tex.createView();
  // Moving water, unless switched off or the world has none.
  state.water = params.get('flow') === '0' || region.recipe.atmosphere === 'none' ? null : createWaterSim(device, region);
  state.soaked = false;
  const waterLevel = state.water ? state.water.level : t.water, waterFlow = state.water ? state.water.flow : t.flow;
  state.gaitBind = device.createBindGroup({ layout: gaitLayout, entries: [
    { binding: 0, resource: { buffer: uniformBuffer } }, { binding: 1, resource: sampler },
    { binding: 3, resource: view(t.height) }, { binding: 5, resource: view(t.normal) },
    { binding: 6, resource: view(t.splats) }, { binding: 8, resource: view(t.misc) },
    { binding: 22, resource: { buffer: footBuffer } }, { binding: 23, resource: { buffer: footTargets } },
  ] });
  state.lightBind = device.createBindGroup({ layout: lightLayout, entries: [
    footEntry, boneEntry, bendEntry,
    { binding: 0, resource: { buffer: uniformBuffer } }, { binding: 1, resource: sampler }, { binding: 3, resource: view(t.height) },
    { binding: 4, resource: view(waterLevel) }, { binding: 11, resource: view(leafTex) },
  ] });
  const bindMain = () => { state.mainBind = device.createBindGroup({ layout: mainLayout, entries: [
    { binding: 26, resource: { buffer: wildfire.buffer } },
    { binding: 24, resource: view(t.landform) }, { binding: 25, resource: view(state.life?.texture ?? calmTex) },
    footEntry, boneEntry, bendEntry,
    { binding: 19, resource: materials.tiles },
    { binding: 0, resource: { buffer: uniformBuffer } }, { binding: 1, resource: sampler }, { binding: 2, resource: shadowSampler },
    { binding: 3, resource: view(t.height) }, { binding: 4, resource: view(waterLevel) }, { binding: 5, resource: view(t.normal) },
    { binding: 6, resource: view(t.splats) }, { binding: 7, resource: view(state.hill) }, { binding: 8, resource: view(t.misc) },
    { binding: 9, resource: view(skyTex) }, { binding: 10, resource: view(shadowTex) }, { binding: 11, resource: view(leafTex) }, { binding: 12, resource: view(waterFlow) },
    { binding: 13, resource: view(cloudShadowTex) }, { binding: 16, resource: vol3(noise.shape) }, { binding: 17, resource: vol3(noise.detail) },
  ] });
  state.seaBind = state.surf && device.createBindGroup({ layout: seaLayout, entries: [
    { binding: 0, resource: { buffer: uniformBuffer } }, { binding: 1, resource: sampler }, { binding: 2, resource: shadowSampler },
    { binding: 3, resource: view(t.height) }, { binding: 4, resource: view(waterLevel) }, { binding: 7, resource: view(state.hill) }, { binding: 9, resource: view(skyTex) }, { binding: 10, resource: view(shadowTex) },
    { binding: 13, resource: view(cloudShadowTex) }, { binding: 16, resource: vol3(noise.shape) }, { binding: 17, resource: vol3(noise.detail) },
    { binding: 30, resource: view(state.surf.phase) }, { binding: 31, resource: view(state.surf.slope) },
  ] });
  state.veilBind = state.postBind = state.farBind = null; };
  state.surf = OFF.has('surf') ? null : createSurf(device, region);
  wildfire.attach(region, bindMain);
  bindMain();
  // Where the land or water surface lies, so the cloud base sits above it. Over the
  // deep sea this is the sea surface, not the floor.
  let low = Infinity, high = -Infinity, sum = 0;
  for (let j = 0; j < 24; j++) for (let i = 0; i < 24; i++) {
    const x = ((i + 0.5) / 24 - 0.5) * region.size, z = ((j + 0.5) / 24 - 0.5) * region.size;
    const hgt = Math.max(region.heightAt(x, z), region.waterAt(x, z));
    low = Math.min(low, hgt); high = Math.max(high, hgt); sum += hgt;
  }
  // The colour of the country around the patch: the mix of ground covers found in it.
  const TONES = [[0.03, 0.07, 0.08], [0.5, 0.43, 0.3], [0.13, 0.17, 0.05], [0.05, 0.1, 0.03], [0.33, 0.25, 0.16], [0.26, 0.25, 0.24], [0.31, 0.29, 0.27], [0.8, 0.82, 0.86], [0.11, 0.09, 0.06], [0.3, 0.28, 0.25], [0.78, 0.76, 0.72], [0.09, 0.085, 0.08], [0.055, 0.05, 0.05]];
  const tone = [0, 0, 0];
  for (let c = 0; c < region.cover.length; c += 7) { const k = TONES[region.cover[c]] ?? TONES[5]; tone[0] += k[0]; tone[1] += k[1]; tone[2] += k[2]; }
  const seen = Math.ceil(region.cover.length / 7);
  state.land = { mean: sum / 576, relief: high - low, low, tone: tone.map((v) => v / seen) };
  // The ground mesh: one vertex every few cells.
  const step = state.meshStep, g = Math.floor((region.n - 1) / step) + 1;
  const index = new Uint32Array((g - 1) * (g - 1) * 6);
  let k = 0;
  for (let j = 0; j < g - 1; j++) for (let i = 0; i < g - 1; i++) {
    const a = j * g + i;
    index[k++] = a; index[k++] = a + 1; index[k++] = a + g; index[k++] = a + 1; index[k++] = a + g + 1; index[k++] = a + g;
  }
  state.indexBuffer = device.createBuffer({ size: index.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(state.indexBuffer, 0, index);
  state.indexCount = index.length; state.grid = g;
  state.lastPick = null; state.skyKey = '';
  state.crag?.buffer.destroy();
  const steep = OFF.has('crags') ? new Float32Array(0) : cragCells(region.height, region.n, region.size, step);
  state.crag = { cells: steep, eye: null, ranges: [], buffer: device.createBuffer({ size: Math.max(8, (steep.length / 6) * 8), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }) };
  if (!params.has('x') && !params.has('z')) {
    // Start somewhere dry with a view: the first dry spot found walking out from the centre.
    for (let r = 0; r < region.size * 0.4; r += 20) {
      const x = Math.cos(r * 0.37) * r, z = Math.sin(r * 0.37) * r;
      if (region.waterAt(x, z) < -900) { state.x = x; state.z = z; break; }
    }
  }
  // On the deep sea floor, start just above the bed, near a vent if there is one, and fly.
  const bedKind = region.info.setting?.seabed ?? 0;
  const deep = region.waterAt(state.x, state.z) - region.heightAt(state.x, state.z);
  if (bedKind >= 6 && bedKind <= 8 && deep > 100 && !params.has('h')) {
    if (bedKind === 8 && !params.has('x') && !params.has('z')) {
      search: for (let ring = 0; ring < 6; ring++) for (let b = -ring; b <= ring; b++) for (let a = -ring; a <= ring; a++) {
        const v = ventAt(a, b);
        if (v) { state.x = v.x + 4; state.z = v.z + 15; state.yaw = -0.25; state.pitch = 0.22; break search; }
      }
    }
    if (bedKind === 7 && !params.has('x') && !params.has('z')) {
      // In a trench, start part way up one wall, looking along it.
      const floor = region.heightAt(state.x, state.z);
      search: for (let r = 10; r < region.size * 0.3; r += 5) for (let k = 0; k < 16; k++) {
        const x = Math.cos(k * 0.39) * r, z = Math.sin(k * 0.39) * r;
        if (region.heightAt(x, z) > floor + 60) {
          const e = 4, gx = region.heightAt(x + e, z) - region.heightAt(x - e, z), gz = region.heightAt(x, z + e) - region.heightAt(x, z - e);
          const uphill = Math.atan2(gx, -gz);
          state.x = x - Math.sin(uphill) * 18; state.z = z + Math.cos(uphill) * 18; state.yaw = uphill + 0.5; state.pitch = 0.05;
          break search;
        }
      }
    }
    $('walk').checked = false;
    state.above = -(region.waterAt(state.x, state.z) - region.heightAt(state.x, state.z)) + 5;
  }
  document.title = `${name} on ${planetId} | Ground view`;
}

const planets = await fetch('api/planets').then((r) => r.json());
const planetId = params.get('planet') && planets.includes(params.get('planet')) ? params.get('planet') : planets[0];
/** Creatures of your own making that live on this planet, by role. */
const creatures = await fetch(`api/creatures?planet=${encodeURIComponent(planetId)}`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
if (!planetId) fail('No baked planets found. Run: space-sandbox bake temperate');
const regions = await fetch(`api/regions?planet=${encodeURIComponent(planetId)}`).then((r) => r.json());
if (!regions.length) fail(`No ground patches baked for ${planetId}. Run: space-sandbox region ${planetId} --biome "temperate forest"`);
for (const id of regions) $('region').add(new Option(id, id));
const firstRegion = params.get('region') && regions.includes(params.get('region')) ? params.get('region') : regions[0];
$('region').value = firstRegion;
$('region').addEventListener('change', () => choose($('region').value));
$('back').href = `index.html?planet=${encodeURIComponent(planetId)}`;
// A world in a star system has the meteor showers its comets give it.
const [systemId, worldId] = planetId.split('/worlds/');
if (worldId) {
  const system = await fetch(`data/${systemId}/system.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const body = system?.bodies.find((b) => b.id === worldId);
  if (body?.parent === 'star') {
    state.sky = { system, body, showers: meteorShowers(system, worldId) };
    state.sky.showers.forEach((s, i) => $('shower').add(new Option(`${s.name}, ${s.perHour} an hour`, String(i))));
  }
}
for (const id of ['hour', 'month', 'warming', 'pace', 'clouds', 'ceiling', 'bank', 'cirrus', 'rain', 'wind', 'haze', 'mist', 'exposure', 'shower', 'meteors', 'aurora']) if (params.has(id)) $(id).value = params.get(id);
// Weather runs by itself unless a still picture or a set weather was asked for.
$('auto').checked = params.has('auto') ? params.get('auto') === '1' : !offscreen && !['clouds', 'rain', 'wind'].some((k) => params.has(k));
keepDetail('ground')?.addEventListener('change', () => { state.lastPick = null; });
const perf = createPerfHud({ kind: 'ground', adapter });
if (params.has('fov')) $('lens').value = params.get('fov');
if (params.get('ui') === '0') { $('panel').style.display = 'none'; $('note').style.display = 'none'; }
hidePanels(['panel', 'note']);
if (params.has('h') && (num('h', 1.7) > 3 || num('h', 1.7) < 0)) $('walk').checked = false;
showMonth();
$('month').addEventListener('input', () => { showMonth(); state.life?.setPhase(yearPhase()); });
$('speed').addEventListener('change', () => { state.lifeSeen = []; state.life?.setPace(Number($('speed').value)); });
$('warming').addEventListener('input', () => { const v = Number($('warming').value); $('warmingName').textContent = v ? `${v > 0 ? '+' : ''}${v} C` : 'none'; state.life?.setWarming(v); });
$('burn').addEventListener('click', () => {
  if (!state.life) return;
  // A front takes hours to cross the patch, so slow time down enough to watch it.
  if (Number($('speed').value) > 1 / 1440 || Number($('speed').value) === 0) $('speed').value = String(1 / 1440), state.life.setPace(1 / 1440);
  state.life.fire(state.x + Math.sin(state.yaw) * 90, state.z - Math.cos(state.yaw) * 90);
});
const surface = await surfaceInfo(planetId);
const materials = await buildMaterials(device, surface.elements, num('texels', offscreen ? 512 : 1024));
const country = createCountry(device, { module: countryModule, shadeModule, uniformBuffer, sampler, skyTex, cloudShadowTex, tiles: materials.tiles, format: HDR, depthFormat: 'depth32float', plantBuffers, treeModel: (kind, variant) => modelAt(modelIndex(kind, variant, 2)) });
await choose(firstRegion);
if (params.has('web')) await hangWeb(num('webx', state.x), num('webz', state.z), { yaw: (num('webyaw', 0) * Math.PI) / 180, seed: num('webseed', 1), drips: params.get('drips')?.split(',').map(Number) ?? null }).catch((e) => fail(e.message));

const sound = createSound({ speed: state.facts.air ? soundSpeed(state.facts.air.mass, state.facts.kelvin) : 343 });
$('sound').addEventListener('change', () => sound.toggle($('sound').checked));

// ---- Moving about ----------------------------------------------------------
const keys = new Set();
window.addEventListener('keydown', (e) => {
  keys.add(e.key.toLowerCase());
  // L switches the lamp on and off; the first press takes it off automatic.
  if (e.key.toLowerCase() === 'l') state.lamp = !state.lampOn;
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
let drag = null;
canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  state.yaw += (e.clientX - drag.x) * 0.004;
  state.pitch = Math.max(-1.5, Math.min(1.5, state.pitch - (e.clientY - drag.y) * 0.004));
  drag.x = e.clientX; drag.y = e.clientY;
});

// ---- Coming down from orbit, and going back up --------------------------------------
/** As high as the patch still fills the picture. */
const topHeight = () => Math.min(1200, state.region.size * 0.42);
if (params.get('arrive') === '1') state.flight = { path: groundPath(topHeight(), state.above, state.pitch), start: Infinity, seconds: 1, way: 1, done: () => {} };
function travel(way, seconds) {
  // Going up starts from wherever the eye is now. Coming down keeps the path it was held on.
  const path = way > 0 ? state.flight?.path : groundPath(topHeight(), Math.max(0.5, state.above), state.pitch);
  if (!path) return Promise.resolve();
  return new Promise((done) => { state.flight = { path, start: performance.now(), seconds, way, done }; });
}
function flightStep() {
  const f = state.flight, p = Math.max(0, Math.min(1, (performance.now() - f.start) / (f.seconds * 1000)));
  const at = f.path(f.way > 0 ? p : 1 - p);
  state.above = at.above; state.pitch = at.pitch;
  if (p < 1) return;
  if (f.way > 0) state.flight = null; else f.start = Infinity, f.path = () => at;
  f.done();
}
window.__view = {
  rest, land: (seconds = 5) => travel(1, seconds), rise: (seconds = 2.5) => travel(-1, seconds), 
  /** Takes over the hour and the month from the planet view. */
  setClock({ hour, month }) { $('hour').value = hour; $('month').value = month; $('month').dispatchEvent(new Event('input')); },
  /** Turns the camera without moving it, in degrees. */
  look: (yaw, pitch) => { state.yaw = (yaw * Math.PI) / 180; state.pitch = (pitch * Math.PI) / 180; },
};

function move(dt) {
  const region = state.region;
  const fast = keys.has('shift') ? 8 : 1;
  const walk = $('walk').checked;
  if (state.flight) { flightStep(); keys.clear(); }
  const speed = (walk ? 5 : 30) * fast * dt;
  const f = [Math.sin(state.yaw), -Math.cos(state.yaw)], r = [Math.cos(state.yaw), Math.sin(state.yaw)];
  let dx = 0, dz = 0;
  if (keys.has('w')) { dx += f[0]; dz += f[1]; } if (keys.has('s')) { dx -= f[0]; dz -= f[1]; }
  if (keys.has('d')) { dx += r[0]; dz += r[1]; } if (keys.has('a')) { dx -= r[0]; dz -= r[1]; }
  const half = region.size / 2 - 20;
  state.x = Math.max(-half, Math.min(half, state.x + dx * speed));
  state.z = Math.max(-half, Math.min(half, state.z + dz * speed));
  // Flying, Q takes the eye down through the water surface to the bed.
  if (!walk) { if (keys.has('e')) state.above += speed; if (keys.has('q')) state.above = Math.max(-12000, state.above - speed); }
  else if (!params.has('h') && !state.flight) state.above = 1.7;
  const bed = region.heightAt(state.x, state.z);
  const ground = Math.max(bed, region.waterAt(state.x, state.z));
  state.y = Math.max(bed + 0.6, ground + state.above);
}

// ---- Which plants to draw --------------------------------------------------
function hash(a, b) {
  let h = Math.imul(a | 0, 0x85ebca6b) ^ Math.imul(b | 0, 0xc2b2ae35);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
const FAR = num('far', 2600);
const UNDER_RANGE = [35, 110, 260], WOOD_RANGE = [16, 45, 150], ROCK_RANGE = [60, 250, 1500];
// Plants beside or behind the eye still throw shadows into the picture from this far.
const SPARE_FROM = 7, SHADE_REACH = 120, SHADOW_RANGE = 230;
// How far to the side of the view distant plants are still drawn, as a cosine. A long lens can take a higher one.
const SIDE = num('side', 0.42);
/** The vent chimney in grid square (a, b) of a vent field, if it has one. */
function ventAt(a, b) {
  if (hash(a * 13 + 1, b * 7 - 3) > 0.45) return null;
  const x = (a + 0.2 + 0.6 * hash(a, b + 3)) * VENT_CELL, z = (b + 0.2 + 0.6 * hash(a + 5, b)) * VENT_CELL;
  const half = state.region.size / 2 - 10;
  if (Math.abs(x) > half || Math.abs(z) > half) return null;
  return { x, z, variant: Math.floor(hash(a - 3, b + 9) * 3), scale: 0.8 + 0.6 * hash(a + 9, b - 9) };
}

// Coral grows on what stands above the sand round it. The same sum is in ground-shaders.js (reefProud).
function reefLife(region, x, z) {
  const R = 17, D = 12, at = (a, b) => region.heightAt(x + a, z + b);
  const steep = Math.hypot(at(4, 0) - at(-4, 0), at(0, 4) - at(0, -4)) / 8;
  const proud = 1.4 * smooth01((steep - 0.6) / 0.35) + region.heightAt(x, z) - (at(R, 0) + at(-R, 0) + at(0, R) + at(0, -R) + at(D, D) + at(-D, D) + at(D, -D) + at(-D, -D)) / 8;
  return smooth01((proud + 0.5 * (patchy(x, z, 6, 211) - 0.5) - 0.1) / 0.7);
}
// One piece of reef. What grows depends on the depth: staghorn, brain and pillar corals in the lagoon, tables on the crest where
// the swell is strong, plates, fans, sponges and soft corals down the slope. Each kind grows in thickets, so one leads every few metres.
const LAGOON_REEF = [[19, 0.5], [27, 0.1], [25, 0.12], [24, 0.12], [26, 0.06], [28, 0.1]];
const CREST_REEF = [[23, 0.28], [19, 0.4], [24, 0.14], [25, 0.06], [26, 0.07], [28, 0.05]];
const SLOPE_REEF = [[24, 0.34], [21, 0.14], [26, 0.18], [27, 0.12], [19, 0.12], [23, 0.1]];
const REEF_SIZE = { 19: [0.5, 1.7], 21: [0.8, 1.9], 23: [0.6, 2.0], 24: [0.6, 1.7], 25: [0.6, 1.4], 26: [0.6, 1.4], 27: [0.5, 1.5], 28: [0.7, 1.3] };
function reefPiece(put, gi, gj, x, y, z, deep, lod, buckets) {
  const table = deep < 3.4 ? CREST_REEF : deep < 6 ? LAGOON_REEF : deep < 12 ? CREST_REEF : SLOPE_REEF;
  const warpX = x + 4 * patchy(x, z, 5, 307), warpZ = z + 4 * patchy(x, z, 5, 331), bedX = Math.floor(warpX / 5.5), bedZ = Math.floor(warpZ / 5.5), led = hash(gi - 17, gj + 23) < 0.68;
  let roll = led ? hash(bedX * 3 + 5, bedZ * 7 + 1) : hash(gi * 3 + 1, gj * 5 + 2), kind = table[0][0];
  for (const [k, w] of table) { if (roll < w) { kind = k; break; } roll -= w; }
  const [lo, hi] = REEF_SIZE[kind], big = hash(gi - 4, gj + 8);
  // Most colonies are young. A few are old and large.
  const scale = lo + (hi - lo) * big * big;
  // In a thicket the colonies are the same coral. The dome of brain coral is the third form of kind 19.
  const variant = Math.floor((led && kind === 19 ? hash(bedX + 2, bedZ - 6) : hash(gi + 2, gj - 6)) * 3);
  put(kind, variant, lod, x, y, z, scale, hash(gi, gj - 1) * 6.28, 0.6 + 0.8 * hash(gi - 9, gj));
  if (kind === 28 && buckets) {
    const list = buckets.get(modelIndex(34, 1, 0)) ?? [];
    buckets.set(modelIndex(34, 1, 0), list);
    for (let f = 0; f < 2; f++) list.push(x, y + 0.22 * scale, z, 0.1, hash(gi, f) * 6.28 + f * 3, (f ? 1 : -1) * 0.22, 1, 0.22 * scale + 0.06 * f);
  }
}

// ---- Animals and small sea life around the eye ---------------------------
// None of these are stored. Each lives in a square of a grid around the eye and
// is chosen from a hash of that square, so it stays put as the eye moves.
// Stones, fallen sticks and dead leaves on the ground within about 20 m of the eye,
// by what the ground is made of. Ground covers: 1 sand, 2 grass, 3 forest floor,
// 4 dry earth, 5 rock, 6 scree, 8 mud, 9 gravel.
const CLUTTER = {
  1: [[43, 0.04, 0.05, 0.12]],
  2: [[43, 0.03, 0.05, 0.15], [45, 0.02, 0.8, 1.2]],
  3: [[45, 0.3, 0.8, 1.4], [44, 0.12, 0.7, 1.3], [43, 0.05, 0.06, 0.18], [50, 0.035, 0.8, 1.6]],
  4: [[43, 0.3, 0.04, 0.16], [44, 0.02, 0.6, 1.0]],
  5: [[43, 0.25, 0.08, 0.35]],
  6: [[43, 0.6, 0.06, 0.3]],
  8: [[44, 0.06, 0.6, 1.1], [43, 0.03, 0.04, 0.1]],
  9: [[43, 0.7, 0.03, 0.1]],
  11: [[43, 0.35, 0.03, 0.14]],
  12: [[43, 0.4, 0.08, 0.4]],
};
function placeClutter(region, buckets, clutterScale) {
  if (clutterScale <= 0) return;
  const cell = 0.9, reach = 22 * clutterScale, reach2 = reach * reach, half = region.size / 2 - 2;
  const gx = Math.floor(state.x / cell), gz = Math.floor(state.z / cell), span = Math.ceil(reach / cell);
  for (let j = -span; j <= span; j++) for (let i = -span; i <= span; i++) {
    const a = gx + i, b = gz + j;
    const x = (a + hash(a * 5 + 3, b)) * cell, z = (b + hash(a, b * 5 + 3)) * cell;
    const dx = x - state.x, dz = z - state.z, d2 = dx * dx + dz * dz;
    if (d2 > reach2 || Math.abs(x) > half || Math.abs(z) > half || region.waterAt(x, z) > -900) continue;
    const kinds = CLUTTER[region.cover[region.cellAt(x, z)]];
    if (!kinds) continue;
    let roll = hash(a * 11 - 7, b * 3 + 1);
    for (const [kind, chance, lo, hi] of kinds) {
      if (roll >= chance) { roll -= chance; continue; }
      const scale = lo + (hi - lo) * hash(a + 9, b - 4) ** 2;
      const key = modelIndex(kind, Math.floor(hash(a - 2, b + 6) * VARIANTS), d2 < 100 ? 0 : 1);
      let list = buckets.get(key);
      if (!list) { list = []; buckets.set(key, list); }
      const turn = hash(a, b - 8) * 6.28;
      // Stones sit a little into the ground.
      list.push(x, region.heightAt(x, z) - (kind === 43 ? 0.25 * scale : 0), z, scale, Math.sin(turn), Math.cos(turn), 0.8 + 0.4 * hash(a + 1, b + 1), 0);
      break;
    }
  }
}

/** Rock that has come down from a cliff: blocks strewn at its foot, a few large among many small. */
function placeTalus(region, put, lod) {
  const cell = 2.6, reach = 110 * Math.max(0.5, lod), reach2 = reach * reach, half = region.size / 2 - 30, gx = Math.floor(state.x / cell), gz = Math.floor(state.z / cell), span = Math.ceil(reach / cell), e = Math.max(4, region.size / region.n);
  for (let j = -span; j <= span; j++) for (let i = -span; i <= span; i++) {
    const a = gx + i, b = gz + j, x = (a + hash(a * 3 + 5, b)) * cell, z = (b + hash(a, b * 3 + 5)) * cell, dx = x - state.x, dz = z - state.z, d2 = dx * dx + dz * dz, r = hash(a * 17, b * 7 + 3);
    if (d2 > reach2 || d2 < 2.25 || Math.abs(x) > half || Math.abs(z) > half || region.waterAt(x, z) > -900) continue;
    const h = region.heightAt(x, z), sx = region.heightAt(x + 2, z) - region.heightAt(x - 2, z), sz = region.heightAt(x, z + 2) - region.heightAt(x, z - 2), slope = Math.hypot(sx, sz) / 4;
    if (slope > 1.1) continue;
    // How steeply the ground rises above this spot, within three cells up the hill.
    let above = 0; for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) for (const far of [1, 2, 3]) above = Math.max(above, (region.heightAt(x + u * e * far, z + v * e * far) - h) / (e * far));
    const fed = Math.min(1, Math.max(0, (above - 0.55) / 1.1));
    if (r > 0.12 + fed * 0.6 || fed <= 0) continue;
    // Sizes fall off as a power law, as broken rock does.
    const wide = Math.min(4.2, 0.35 * (0.02 + hash(a - 31, b + 13)) ** -0.62);
    put(11, Math.floor(hash(a, b + 41) * 3), d2 < 625 * lod * lod ? 0 : d2 < 4900 * lod * lod ? 1 : 2, x, h - wide * 0.02, z, wide, hash(b, a + 9) * 6.28, -0.5 + 0.7 * hash(a + 2, b));
  }
}
/** Fallen trees and stumps under woodland, where no simulation keeps track of them. */
function placeDeadwood(region, put, lod) {
  const cell = 11, reach = 90 * Math.max(0.5, lod), reach2 = reach * reach, half = region.size / 2 - 6, gx = Math.floor(state.x / cell), gz = Math.floor(state.z / cell), span = Math.ceil(reach / cell);
  for (let j = -span; j <= span; j++) for (let i = -span; i <= span; i++) {
    const a = gx + i, b = gz + j, x = (a + hash(a * 7 + 1, b)) * cell, z = (b + hash(a, b * 7 + 1)) * cell, dx = x - state.x, dz = z - state.z, d2 = dx * dx + dz * dz, r = hash(a * 13, b * 5 + 9);
    if (d2 > reach2 || Math.abs(x) > half || Math.abs(z) > half || region.cover[region.cellAt(x, z)] !== 3 || region.waterAt(x, z) > -900 || r > 0.42) continue;
    put(r < 0.3 ? 48 : 49, Math.floor(hash(a, b + 77) * 3), d2 < 324 * lod * lod ? 0 : d2 < 2025 * lod * lod ? 1 : 2, x, region.heightAt(x, z), z, 0.6 + 0.7 * hash(a + 3, b), hash(b, a) * 6.28, hash(a, b), 0);
  }
}
function placeAnimals(region, buckets, seaLife) {
  const half = region.size / 2 - 3;
  const lights = [];
  state.lightSpots = lights;
  const raw = (kind, variant, lod, x, y, z, scale, a, b, c, d) => {
    const key = modelIndex(kind, variant % VARIANTS, lod);
    let list = buckets.get(key);
    if (!list) { list = []; buckets.set(key, list); }
    list.push(x, y, z, scale, a, b, c, d);
  };
  const still = (kind, variant, lod, x, y, z, scale, turn) => raw(kind, variant, lod, x, y, z, scale, Math.sin(turn), Math.cos(turn), 1, 0);
  const around = (cell, reach, salt, visit) => {
    const gx = Math.floor(state.x / cell), gz = Math.floor(state.z / cell), span = Math.ceil(reach / cell);
    for (let j = -span; j <= span; j++) for (let i = -span; i <= span; i++) {
      const a = gx + i, b = gz + j;
      const x = (a + 0.15 + 0.7 * hash(a * 3 + salt, b)) * cell, z = (b + 0.15 + 0.7 * hash(a, b * 3 + salt)) * cell;
      const d = Math.hypot(x - state.x, z - state.z);
      if (d > reach || Math.abs(x) > half || Math.abs(z) > half) continue;
      visit(a, b, x, z, d, (k) => hash(a * 31 + k * 7 + salt, b * 17 - k * 5));
    }
  };
  const bed = (x, z) => region.heightAt(x, z);
  const top = (x, z) => region.waterAt(x, z);
  const depth = (x, z) => top(x, z) - bed(x, z);
  const lod = (d) => (d < 30 ? 0 : 1);
  const hasAir = region.recipe.atmosphere !== 'none';
  const sunY = state.sunY ?? 1;

  // ---- In the sea ----
  if (seaLife >= 2 && seaLife <= 5) {
    // Crabs scuttle to and fro; sea stars and urchins sit on the floor.
    around(6, 30, 11, (a, b, x, z, d, r) => {
      if (depth(x, z) < 0.3) return;
      if (r(0) < 0.3) raw(33, r(1) < 0.6 ? 0 : 1, lod(d), x, 0, z, 0.9 + 0.5 * r(2), r(3) * 6.28, 0.25 + 0.3 * r(4), 1, -(0.4 + 1.2 * r(5)));
      if (r(6) < 0.35) still(41, r(7) < 0.5 ? 0 : seaLife === 4 ? 2 : 1, lod(d), x + 2, bed(x + 2, z - 1), z - 1, 0.8 + 0.6 * r(8), r(9) * 6.28);
    });
    // Big swimmers cross open water: rays with slow wings, sharks and barracuda on patrol.
    around(85, 190, 15, (a, b, x, z, d, r) => {
      const deep = depth(x, z); if (deep < 2.2) return;
      const way = r(4) < 0.5 ? -1 : 1, y = bed(x, z) + Math.min(deep - 0.8, 1.2 + 5 * r(7));
      if (r(0) < 0.55) { const k = r(1) < 0.3 && deep > 5 ? 0 : r(1) < 0.7 ? 1 : 2; raw(52, k, lod(d), x, k === 2 ? bed(x, z) + 0.5 : y, z, [2.6, 1.3, 0.9][k] * (0.8 + 0.4 * r(2)), r(3) * 6.28, way * [1.3, 1.1, 0.5][k], 1, 9 + 12 * r(5)); }
      if (r(6) < 0.5) { const k = r(8) < 0.55 ? 0 : r(8) < 0.7 && deep > 5 ? 1 : 2; raw(53, k, lod(d), x + 20, Math.min(y, top(x, z) - 0.7), z - 15, [1.5, 2.6, 1.1][k], r(9) * 6.28, way * [1.2, 1.1, 0.9][k], 1, 12 + 14 * r(10)); }
    });
    // Animals of the floor: an octopus by the coral, clams, sea cucumbers, urchins, and garden eels in open sand.
    around(5, 34, 16, (a, b, x, z, d, r) => {
      if (depth(x, z) < 0.8) return;
      const reef = seaLife === 3, k = r(0);
      if (k < (reef ? 0.05 : 0.025)) still(54, Math.floor(r(1) * 3), lod(d), x, bed(x, z), z, 0.7 + 0.5 * r(2), r(3) * 6.28);
      else if (k < 0.32) still(55, r(1) < (reef ? 0.3 : 0) ? 0 : r(1) < 0.62 ? 2 : 1, lod(d), x, bed(x, z), z, 0.7 + 0.6 * r(2), r(3) * 6.28);
      else if (k > 0.86 && region.cover[region.cellAt(x, z)] <= 1 && Math.hypot(x - state.x, z - state.z) > 2.5) still(56, Math.floor(r(1) * 3), lod(d), x, bed(x, z), z, 0.9 + 0.5 * r(2), r(3) * 0.8);
    });
    // Turtles cruise the reef and seagrass.
    if (seaLife === 3 || seaLife === 5) around(70, 160, 12, (a, b, x, z, d, r) => {
      if (r(0) > 0.4 || depth(x, z) < 2) return;
      raw(35, r(1) < 0.5 ? 0 : 1, lod(d), x, bed(x, z) + Math.min(depth(x, z) * 0.5, 4), z, 1.0 + 0.3 * r(2), r(3) * 6.28, (r(4) < 0.5 ? -1 : 1) * 0.6, 1, 10 + 10 * r(5));
    });
    // Reef fish in small groups among the coral.
    if (seaLife === 3) around(12, 60, 13, (a, b, x, z, d, r) => {
      if (r(0) > 0.65 || depth(x, z) < 1) return;
      const kind = r(1) < 0.5 ? 0 : 2, count = 3 + Math.floor(r(2) * 8), radius = 1.5 + 3 * r(3);
      const y = bed(x, z) + 0.4 + Math.min(depth(x, z) - 0.6, 2) * r(4), speed = (r(5) < 0.5 ? -1 : 1) * (0.5 + 0.4 * r(6));
      for (let f = 0; f < count; f++) raw(34, kind, lod(d), x, y + (hash(a + f, b) - 0.5) * 0.6, z, (kind === 0 ? 0.26 : 0.18) * (0.85 + 0.3 * hash(f, a)), r(7) * 6.28 + f * 0.5, speed * (0.9 + 0.2 * hash(b, f)), 1, radius + (hash(f, b) - 0.5));
    });
    // Jellyfish drift over open water and through the kelp.
    around(25, 90, 14, (a, b, x, z, d, r) => {
      if (r(0) > (seaLife === 4 ? 0.35 : 0.15) || depth(x, z) < 4) return;
      const kind = seaLife === 4 || r(1) < 0.3 ? 1 : 0;
      for (let k = 0; k < 2 + Math.floor(r(2) * 4); k++) {
        const jx = x + (hash(a + k, b) - 0.5) * 12, jz = z + (hash(a, b + k) - 0.5) * 12;
        raw(32, kind, lod(d), jx, bed(jx, jz) + depth(jx, jz) * (0.3 + 0.5 * hash(k, a + b)), jz, 0.5 + 0.5 * hash(a - k, b), hash(k, b) * 6.28, 0, 1, 1 + 2 * hash(b, k));
      }
    });
  }

  // ---- The deep floor ----
  if (seaLife >= 6 && seaLife <= 8 && depth(state.x, state.z) > 100) {
    if (seaLife === 8) {
      const gx = Math.floor(state.x / VENT_CELL), gz = Math.floor(state.z / VENT_CELL);
      for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) {
        const a = gx + i, b = gz + j, v = ventAt(a, b);
        if (!v) continue;
        const d = Math.hypot(v.x - state.x, v.z - state.z);
        if (d > 240) continue;
        const y = bed(v.x, v.z), high = y + VENT_TOP[v.variant] * v.scale;
        still(30, v.variant, d < 60 ? 0 : d < 140 ? 1 : 2, v.x, y, v.z, v.scale, hash(a, b) * 6.28);
        for (let k = 0; k < 26; k++) raw(31, v.variant === 1 ? 2 : 0, d < 60 ? 0 : 1, v.x, high, v.z, 0.45 * v.scale, k / 26 + 0.02 * hash(k, a), 1.1 + 0.3 * hash(b, k), 0.5, 14 * v.scale);
        lights.push({ x: v.x, y: high + 0.6, z: v.z, r: 9, col: [1.0, 0.45, 0.15], power: 3 });
        // Tube worms crowd the warm water round the base; white crabs pick over them.
        for (let k = 0; k < 6; k++) {
          const ang = hash(a + k, b - k) * 6.28, out = 2 + 3.5 * hash(a - k, b + k);
          const wx = v.x + Math.cos(ang) * out, wz = v.z + Math.sin(ang) * out;
          still(29, 0, d < 50 ? 0 : 1, wx, bed(wx, wz), wz, 0.8 + 0.6 * hash(k, a), ang);
          raw(33, 2, d < 40 ? 0 : 1, wx + 0.8, 0, wz, 1.0, ang, 0.2, 1, -(0.4 + hash(k, b)));
        }
      }
    }
    // Brittle stars and urchins on the ooze.
    around(5, 30, 21, (a, b, x, z, d, r) => {
      if (r(0) < 0.3) still(41, r(1) < 0.75 ? 1 : 2, lod(d), x, bed(x, z), z, 1 + 0.5 * r(2), r(3) * 6.28);
    });
    // Glowing jellyfish and fish with lights of their own.
    around(18, 80, 22, (a, b, x, z, d, r) => {
      if (r(0) < 0.4) {
        const y = bed(x, z) + 3 + 25 * r(1);
        raw(32, 2, lod(d), x, y, z, 0.5 + 0.6 * r(2), r(3) * 6.28, 0, 1, 1.5 + 2 * r(4));
        lights.push({ x, y, z, r: 2.5, col: [0.25, 0.65, 1.0], power: 0.35 });
      }
      if (r(5) < 0.25) {
        const kind = r(6) < 0.4 ? 0 : r(6) < 0.7 ? 2 : 1, y = bed(x, z) + 2 + 10 * r(7);
        const count = kind === 1 ? 6 + Math.floor(r(8) * 10) : 1;
        for (let f = 0; f < count; f++) raw(40, kind, lod(d), x, y + (hash(f, a) - 0.5), z, kind === 1 ? 0.12 : kind === 0 ? 0.6 : 0.4, r(9) * 6.28 + f * 0.4, (r(10) < 0.5 ? -1 : 1) * (kind === 1 ? 0.8 : 0.25), 1, 3 + 4 * r(11) + hash(f, b));
        lights.push({ x, y, z, r: 2, col: [0.35, 0.95, 1.0], power: kind === 1 ? 0.25 : 0.4 });
      }
    });
  }

  // ---- On land and in the air ----
  if (hasAir) {
    const coverAt = (x, z) => region.cover[region.cellAt(x, z)];
    const wetNear = (x, z) => [[5, 0], [-5, 0], [0, 5], [0, -5]].some(([dx, dz]) => top(x + dx, z + dz) > bed(x + dx, z + dz));
    if (depth(state.x, state.z) < 0) {
      const warm = (region.info.setting?.tempC ?? 15) > 8;
      // Butterflies over grass and flowers by day, kept away from flames.
      const hot = (x, z) => wildfire.active && wildfire.fronts.some(([fx, fz]) => Math.hypot(fx - x, fz - z) < 45);
      if (warm && sunY > 0.1) around(10, 40, 32, (a, b, x, z, d, r) => {
        if (r(0) > 0.3 || coverAt(x, z) !== 2 || depth(x, z) > -0.05 || hot(x, z)) return;
        for (let k = 0; k < 1 + Math.floor(r(1) * 3); k++) raw(37, Math.floor(r(2) * 3), 0, x, bed(x, z) + 0.6 + 0.8 * hash(k, a), z, 1.4, r(3) * 6.28 + k * 2, (r(4) < 0.5 ? -1 : 1) * (0.6 + 0.6 * hash(k, b)), 1, 1 + 2 * hash(a, k));
      });
      // Dragonflies hawk along the water's edge.
      if (warm && sunY > 0.05) around(8, 45, 33, (a, b, x, z, d, r) => {
        if (r(0) > 0.35 || !wetNear(x, z) || hot(x, z)) return;
        raw(38, Math.floor(r(1) * 3), 0, x, Math.max(bed(x, z), top(x, z)) + 0.5 + r(2), z, 1.3, r(3) * 6.28, (r(4) < 0.5 ? -1 : 1) * (2.5 + 2 * r(5)), 1, 2 + 3 * r(6));
      });
      // Beetles walk the forest floor and bare earth.
      around(4, 14, 34, (a, b, x, z, d, r) => {
        const k = coverAt(x, z);
        if (r(0) > 0.22 || !(k === 2 || k === 3 || k === 4) || depth(x, z) > -0.05) return;
        const variant = Math.floor(r(1) * 3), angle = r(2) * 6.28;
        const speed = (r(3) < 0.5 ? -1 : 1) * (0.05 + 0.05 * r(4)), radius = 0.25 + 0.4 * r(5);
        if (d < 3 + PICK_STEP && state.beetles.length < MAX_BEETLES) {
          const slot = state.beetles.length;
          state.beetles.push({ x, z, angle, speed, radius });
          raw(39, variant, 0, x, slot, z, SCALE, angle, speed, 1, 0);
        } else {
          raw(39, variant, 1, x, 0, z, SCALE, angle, speed, 1, radius);
        }
      });
      // Crabs on sandy shores.
      around(5, 25, 35, (a, b, x, z, d, r) => {
        if (r(0) > 0.3 || coverAt(x, z) !== 1 || !wetNear(x, z) || depth(x, z) > 0.2) return;
        raw(33, 1, 0, x, 0, z, 1.0 + 0.4 * r(1), r(2) * 6.28, 0.3 + 0.3 * r(3), 1, -(0.5 + r(4)));
      });
      // Fireflies over grass and woodland at dusk and after dark.
      if (warm && sunY < 0.03) around(6, 45, 36, (a, b, x, z, d, r) => {
        const k = coverAt(x, z);
        if (r(0) > 0.45 || !(k === 2 || k === 3) || depth(x, z) > -0.05) return;
        const y = bed(x, z) + 0.5 + r(1);
        for (let f = 0; f < 2 + Math.floor(r(2) * 4); f++) raw(42, 0, 0, x, y + hash(f, a) * 0.6, z, 2.5, r(3) * 6.28 + f * 1.7, (hash(b, f) < 0.5 ? -1 : 1) * (0.3 + 0.3 * hash(f, b)), 1, 0.8 + 1.5 * hash(a, f));
        lights.push({ x, y, z, r: 1.2, col: [0.75, 1.0, 0.25], power: 0.08 });
      });
    }
  }
}

const smooth01 = (v) => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };
// Grass, herbs and seed heads each have ground of their own, so no two metres look alike.
const patchy = (x, z, sizeM, salt) => { const u = x / sizeM, v = z / sizeM, i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b), h = (p, q) => hash(p + salt, q - salt); return (h(i, j) * (1 - s) + h(i + 1, j) * s) * (1 - t) + (h(i, j + 1) * (1 - s) + h(i + 1, j + 1) * s) * t; };
let pickScratch = new Float32Array(0);
function pickPlants(fwd, view) {
  const region = state.region, { place, look, order, starts, side } = region.plants;
  const profile = detailProfile(), lod = profile.lod, grassScale = profile.grass;
  const buckets = new Map();
  const put = (kind, variant, level, x, y, z, scale, turn, tint) => {
    const key = modelIndex(kind, variant % VARIANTS, level);
    let b = buckets.get(key);
    if (!b) { b = []; buckets.set(key, b); }
    b.push(x, y, z, scale, Math.sin(turn), Math.cos(turn), tint, kind < 7 ? [1, -1, 0, 2][level] : 0);
  };
  const seaLife = region.info.setting?.seabed ?? 0;
  state.beetles = [];
  if (!OFF.has('animals')) placeAnimals(region, buckets, seaLife);
  if (!OFF.has('clutter') && profile.clutter > 0 && state.y - region.heightAt(state.x, state.z) < 40) placeClutter(region, buckets, profile.clutter);
  if (!OFF.has('talus') && (!seaLife || region.info.setting.coast)) placeTalus(region, put, lod);
  if (!state.life && !OFF.has('plants')) placeDeadwood(region, put, lod);
  const half = region.size / 2;
  const fl = Math.hypot(fwd[0], fwd[2]) || 1, fx = fwd[0] / fl, fz = fwd[2] / fl;
  const lookingDown = fwd[1] < -0.75;
  const maxFar = FAR * profile.far;
  // Squares near the eye go first, so what stands behind is hidden before it is shaded.
  const squares = [];
  for (let cj = 0; cj < side; cj++) for (let ci = 0; ci < side; ci++) {
    const mx = (ci + 0.5) * CHUNK - half - state.x, mz = (cj + 0.5) * CHUNK - half - state.z;
    const d = Math.hypot(mx, mz);
    if (d > maxFar + CHUNK) continue;
    // Skip squares behind the eye or well off to the side.
    if (d > CHUNK * 1.6 && !lookingDown && (mx * fx + mz * fz) / d < (d > 90 + CHUNK ? SIDE : Math.min(SIDE, 0.42))) continue;
    if (!OFF.has('plants')) squares.push([d, cj * side + ci]);
  }
  for (const [, c] of squares.sort((a, b) => a[0] - b[0])) {
    for (let s = starts[c]; s < starts[c + 1]; s++) {
      const p = order[s], kind = look[p * 4];
      const x = place[p * 4], y = place[p * 4 + 1], z = place[p * 4 + 2];
      const dist = Math.hypot(x - state.x, z - state.z, y - state.y);
      const range = kind === 11 ? ROCK_RANGE : kind === 48 || kind === 49 || kind === 51 ? WOOD_RANGE : UNDER_RANGE;
      if (dist > (kind < 7 ? maxFar : range[2] * Math.max(0.5, lod))) continue;
      // Past the middle distance, draw every other bush: the ground colour carries the rest.
      if (kind >= 7 && kind !== 11 && dist > range[1] * Math.max(0.5, lod) * 1.4 && (p & 1)) continue;
      // Far trees thin out the same way, and the ones that stay are drawn a little larger to close the gaps.
      const thinScale = Math.max(0.35, lod);
      const thin = kind < 7 && dist > 500 * thinScale ? (dist > 1100 * thinScale ? 3 : 1) : 0;
      if (p & thin) continue;
      const variant = look[p * 4 + 1], scale = place[p * 4 + 3] * (thin === 3 ? 1.6 : thin ? 1.3 : 1);
      // Broadleaved trees and bushes are marked so that they turn and drop their leaves.
      const turn = (look[p * 4 + 2] / 255) * 6.283, tint = look[p * 4 + 3] / 255 + (kind === 0 || kind === 5 || (kind === 51 && variant === 0) ? 2 : 0);
      if (kind < 7) {
        for (const lvl of treeLevels(dist / lod, PICK_STEP / lod)) put(kind, variant, lvl, x, y, z, scale, turn, tint);
      } else {
        put(kind, variant, dist < range[0] * lod ? (SPARED.has(kind) && dist > SPARE_FROM ? 3 : 0) : dist < range[1] * lod ? 1 : 2, x, y, z, scale, turn, tint);
      }
    }
  }
  // Grass and flowers are not stored. They grow around the eye from the ground cover.
  // Under shallow warm water, seagrass takes the place of grass.
  const seaBed = region.info.setting?.seabed ?? 0;
  const seagrass = seaBed === 5 ? 0.75 : seaBed === 3 ? 0.3 : seaBed === 2 ? 0.12 : 0;
  const grassOn = (x, z) => {
    if (Math.abs(x) > half - 2 || Math.abs(z) > half - 2) return 0;
    const deep = region.waterAt(x, z) - region.heightAt(x, z);
    if (deep > 0.3 && deep < 12 && seagrass) return seagrass * (1 - deep / 12);
    if (deep > -0.02) return 0;
    const cell = region.cellAt(x, z), k = region.cover[cell];
    const stand = state.life?.ready ? 0.12 + 0.88 * state.life.stand(x, z) : 1;
    return stand * (k === 2 ? 0.5 + 0.5 * (region.moist[cell] / 255) : k === 3 ? (state.life?.ready ? 0.14 + 0.45 * state.life.open(x, z) : 0.14) : k === 4 ? 0.1 : k === 8 ? 0.25 : 0);
  };
  if (state.region.recipe.atmosphere !== 'none' && !OFF.has('grass')) {
    const near = 24 * grassScale, near2 = near * near, stepN = 0.34;
    const gx0 = Math.floor((state.x - near) / stepN), gz0 = Math.floor((state.z - near) / stepN), span = Math.ceil((near * 2) / stepN);
    for (let j = 0; j < span; j++) for (let i = 0; i < span; i++) {
      const gi = gx0 + i, gj = gz0 + j;
      const x = (gi + hash(gi, gj)) * stepN, z = (gj + hash(gj + 91, gi)) * stepN;
      const dx = x - state.x, dz = z - state.z, d2 = dx * dx + dz * dz;
      if (d2 > near2) continue;
      const d = Math.sqrt(d2);
      const r = hash(gi * 7 + 3, gj * 13 + 5);
      if (seaBed === 3 && r < 0.16 && region.waterAt(x, z) > region.heightAt(x, z) + 1.4) {
        if (r > 0.004 + 0.156 * reefLife(region, x, z)) continue;
        reefPiece(put, gi, gj, x, region.heightAt(x, z), z, region.waterAt(x, z) - region.heightAt(x, z), d < SPARE_FROM ? 0 : 3, buckets);
        continue;
      }
      // Low kelp and young plants make an understory between the tall ones.
      if (seaBed === 4 && r < 0.045 * patchy(x, z, 5, 401) && region.waterAt(x, z) > region.heightAt(x, z) + 2) {
        put(18, Math.floor(r * 9973) % VARIANTS, 1, x, region.heightAt(x, z), z, 0.07 + 0.12 * hash(gi - 5, gj + 41), r * 900, hash(gi + 3, gj));
        continue;
      }
      if (state.surf && region.waterAt(x, z) > region.heightAt(x, z) && region.waterAt(x, z) < region.heightAt(x, z) + 1.6) continue;
      const chance = grassOn(x, z);
      if (r > chance * (0.55 + 0.75 * patchy(x, z, 3.1, 5)) * (1 - 0.5 * (d / near))) continue;
      const herbs = patchy(x, z, 7, 11), roll = hash(gi + 500, gj - 500);
      const flower = roll < 0.05 * chance * herbs, herb = !flower && roll > 1 - 0.34 * herbs * herbs, seeding = !flower && !herb && patchy(x, z, 11, 47) > 0.62 && hash(gi - 31, gj + 5) < 0.34;
      const wet = region.waterAt(x, z) > region.heightAt(x, z);
      const tall = 0.62 + 0.75 * patchy(x, z, 5, 23);
      put(wet ? 20 : flower ? 17 : herb ? 46 : seeding ? 47 : 15, Math.floor(r * 97) % VARIANTS, d < 9 ? 0 : 1, x, region.heightAt(x, z), z, (0.7 + 0.9 * hash(gi, gj + 77) * chance) * (herb ? 0.95 : tall) + (flower ? 0.2 : 0), r * 80, hash(gi - 9, gj));
    }
    // The woodland floor: ferns in the damp, moss and ivy in the shade between, each in drifts of its own.
    const under = 46 * grassScale, under2 = under * under, stepU = 0.62, ux = Math.floor((state.x - under) / stepU), uz = Math.floor((state.z - under) / stepU), spanU = Math.ceil((under * 2) / stepU);
    if (!seaBed || region.info.setting.coast) for (let j = 0; j < spanU; j++) for (let i = 0; i < spanU; i++) {
      const gi = ux + i, gj = uz + j, x = (gi + hash(gi + 411, gj)) * stepU, z = (gj + hash(gj, gi + 607)) * stepU, dx = x - state.x, dz = z - state.z, d2 = dx * dx + dz * dz;
      if (d2 > under2 || Math.abs(x) > half - 2 || Math.abs(z) > half - 2) continue;
      const d = Math.sqrt(d2);
      const cell = region.cellAt(x, z), floor = region.cover[cell], damp = region.moist[cell] / 255;
      if ((floor !== 3 && floor !== 8) || region.waterAt(x, z) > region.heightAt(x, z) - 0.02) continue;
      const r = hash(gi * 3 - 5, gj * 7 + 9), burnt = state.life?.ready ? state.life.stand(x, z) : 1, size = 0.7 + 0.6 * hash(gi, gj - 13);
      if (hash(gi + 9, gj + 9) > burnt) continue;
      const ferny = patchy(x, z, 9, 131) * smooth01((damp - 0.35) / 0.3), mossy = patchy(x, z, 3.4, 157) * smooth01((damp - 0.4) / 0.25), green = patchy(x, z, 14, 173);
      const kind = r < 0.34 * ferny * ferny ? 10 : r > 1 - 0.55 * mossy * mossy ? 57 : r > 0.42 && r < 0.42 + 0.4 * smooth01((green - 0.55) / 0.2) ? 58 : r > 0.36 && r < 0.36 + 0.1 * ferny ? 46 : -1;
      if (kind < 0 || (kind !== 10 && d > 30)) continue;
      put(kind, Math.floor(r * 997) % VARIANTS, d < (kind === 57 ? 4 : 8) ? 0 : d < 26 ? 1 : 2, x, region.heightAt(x, z), z, size * (kind === 57 ? 1.3 : kind === 58 ? 1.1 : 1), hash(gj, gi) * 6.283, hash(gi - 29, gj));
    }
    // Short new growth fills in between the tufts underfoot.
    const low = 9 * grassScale, low2 = low * low, stepL = 0.24, lx = Math.floor((state.x - low) / stepL), lz = Math.floor((state.z - low) / stepL), spanL = Math.ceil((low * 2) / stepL);
    for (let j = 0; j < spanL; j++) for (let i = 0; i < spanL; i++) {
      const gi = lx + i, gj = lz + j, x = (gi + hash(gi + 211, gj)) * stepL, z = (gj + hash(gj, gi + 307)) * stepL, dx = x - state.x, dz = z - state.z, d2 = dx * dx + dz * dz;
      if (d2 > low2 || region.waterAt(x, z) > region.heightAt(x, z)) continue;
      const d = Math.sqrt(d2);
      const r = hash(gi * 3 + 17, gj * 19 + 1);
      if (r > grassOn(x, z) * (0.35 + 0.65 * patchy(x, z, 1.7, 71)) * (1 - 0.6 * (d / low) ** 3)) continue;
      const herb = hash(gi + 77, gj - 13) < 0.3 * patchy(x, z, 7, 11);
      put(herb ? 46 : 15, herb ? 1 : Math.floor(r * 83) % VARIANTS, d < 3 ? 0 : 1, x, region.heightAt(x, z), z, (herb ? 0.5 : 0.32) + 0.3 * hash(gj, gi + 7), r * 90, hash(gi - 29, gj));
    }
    const far = 150 * Math.max(0.5, grassScale), far2 = far * far, nearMin2 = (near * 0.75) ** 2, stepF = 0.85;
    const fx0 = Math.floor((state.x - far) / stepF), fz0 = Math.floor((state.z - far) / stepF), spanF = Math.ceil((far * 2) / stepF);
    for (let j = 0; j < spanF; j++) for (let i = 0; i < spanF; i++) {
      const gi = fx0 + i, gj = fz0 + j;
      const x = (gi + hash(gi, gj + 1000)) * stepF, z = (gj + hash(gj + 1091, gi)) * stepF;
      const dx = x - state.x, dz = z - state.z, d2 = dx * dx + dz * dz;
      if (d2 > far2 || d2 < nearMin2) continue;
      const d = Math.sqrt(d2);
      if (d > 30 && (dx * fx + dz * fz) / d < 0.5) continue;
      const r = hash(gi * 5 + 1, gj * 11 + 7);
      const wet = region.waterAt(x, z) > region.heightAt(x, z) + 0.4;
      // On a reef, small coral heads fill in between the stored large ones.
      const deep = region.waterAt(x, z) - region.heightAt(x, z);
      // Nothing holds on where the breakers pound the sand.
      if (state.surf && deep > 0 && deep < (seaBed === 3 ? 1.4 : 1.6)) continue;
      if (deep > 1.4 && seaBed === 3 && r < 0.62) {
        if (r > 0.01 + 0.61 * reefLife(region, x, z)) continue;
        reefPiece(put, gi + 7000, gj, x, region.heightAt(x, z), z, region.waterAt(x, z) - region.heightAt(x, z), d < 40 ? 0 : 1, null);
        continue;
      }
      const chance = grassOn(x, z);
      if (r > chance * (1.1 - 0.6 * (d / far))) continue;
      put(wet ? 20 : 16, Math.floor(r * 89) % VARIANTS, d < 60 ? 1 : 2, x, region.heightAt(x, z), z, 1.0 + 1.3 * (d / far) + 0.5 * r, r * 60, hash(gi - 19, gj));
    }
  }
  let total = 0;
  for (const b of buckets.values()) total += b.length;
  if (pickScratch.length < total) pickScratch = new Float32Array(Math.max(total, (total * 1.35) | 0));
  const data = pickScratch;
  const draws = [], wide = view.tanHalf * view.aspect, sw = Math.hypot(1, wide), sh = Math.hypot(1, view.tanHalf), { right, up } = view;
  const shadowReach2 = (SHADOW_RANGE * (lod < 0.6 ? 0.75 : 1.25)) ** 2;
  const shadeReach2 = (SHADE_REACH * Math.max(0.6, lod)) ** 2;
  // Whether a plant may show in the picture, allowing for the eye to move and turn until the next choice.
  const inView = (b, i, kind) => {
    const dx = b[i] - state.x, dy = b[i + 1] + (kind < 7 ? 8 * b[i + 3] : 0) - state.y, dz = b[i + 2] - state.z;
    const zDot = dx * fwd[0] + dy * fwd[1] + dz * fwd[2];
    const reach = (kind < 7 ? 22 : 3) * Math.max(1, b[i + 3]) + PICK_STEP + 0.12 * Math.hypot(dx, dy, dz);
    return zDot > -reach && Math.abs(dx * right[0] + dy * right[1] + dz * right[2]) - zDot * wide < reach * sw && Math.abs(dx * up[0] + dy * up[1] + dz * up[2]) - zDot * view.tanHalf < reach * sh;
  };
  // Under closed crowns next to nothing shows of the trees far off, so every other one is enough.
  const hidden = region.canopyAt(state.x, state.z) > 0.35 && state.y - region.heightAt(state.x, state.z) < 5;
  let at = 0;
  // Fine models are the near ones, so they are drawn first. Plants out of the picture come last in each
  // list: they only throw shadows, and those too far away for that are left out.
  for (const [key, b] of [...buckets].sort((a, c) => NEAREST[a[0] % LODS] - NEAREST[c[0] % LODS])) {
    const kind = Math.floor(key / LODS / VARIANTS), first = at / 8, rest = [], moves = kind === 22 || (kind >= 31 && kind <= 42) || (kind >= 52 && kind <= 54);
    const level = key % LODS;
    let cast = 0;
    for (let i = 0; i < b.length; i += hidden && kind < 7 && level === 2 ? 16 : 8) {
      const dx = b[i] - state.x, dz = b[i + 2] - state.z, d2 = dx * dx + dz * dz;
      if (moves || inView(b, i, kind)) {
        for (let k = 0; k < 8; k++) data[at + k] = b[i + k];
        at += 8;
        if (d2 < shadowReach2) cast = at / 8 - first;
      } else if (kind < 7 && d2 < shadeReach2) rest.push(i);
    }
    const count = at / 8 - first;
    for (const i of rest) { for (let k = 0; k < 8; k++) data[at + k] = b[i + k]; at += 8; }
    if (at / 8 > first) draws.push({ model: modelAt(key), first, count, cast: rest.length ? at / 8 - first : cast, shade: modelAt((kind < 7 || SPARED.has(kind)) && level === 0 ? key + 3 : key) });
  }
  const uploadBytes = at * 4;
  if (!state.instanceBuffer || state.instanceBuffer.size < uploadBytes) {
    state.instanceBuffer?.destroy();
    state.instanceBuffer = device.createBuffer({ size: Math.max(1 << 20, (uploadBytes * 1.5) | 0) & ~3, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  }
  device.queue.writeBuffer(state.instanceBuffer, 0, data, 0, at);
  state.draws = draws;
  window.__drawn = { draws: draws.length, plants: draws.reduce((s, d) => s + d.count, 0), triangles: draws.reduce((s, d) => s + d.model.triangles * d.count, 0), corners: draws.reduce((s, d) => s + d.model.corners * d.count, 0), shadow: draws.reduce((s, d) => s + d.shade.triangles * d.cast, 0) };
}

// Works out the sky again when the haze changes. Returns the air as the ground sees it, or null.
const HAZE_BASE = { thin: 1, standard: 1.6, thick: 1 };
function airNow() {
  const { facts, region } = state;
  if (!facts.air) return null;
  const haze = Math.round((0.25 + (Number($('haze').value) / 100) * 2.5) * 20) / 20;
  if (state.airKey !== String(haze)) {
    state.airKey = String(haze);
    const k = haze * HAZE_BASE[region.recipe.atmosphere];
    state.air = { ...facts.air, mieScatter: facts.air.mieScatter.map((v) => v * k), mieExtinct: facts.air.mieExtinct.map((v) => v * k) };
    airTables.set(state.air);
    state.skyKey = '';
  }
  return state.air;
}
/** The second sun of a world with two: direction and angular radius, then the colour and brightness of its disc. */
function secondDisc(day, sunAt, pixel) {
  const system = state.sky?.system, body = state.sky?.body, none = [0, 0, 0, 0, 0, 0, 0, 0];
  const two = system?.companion ? secondSun(system, body, (yearPhase() + day / (2 * Math.PI * 365)) * Math.sqrt(body.orbit.a ** 3 / (centreMass(system) / SUN_EARTH_MASSES))) : null;
  if (!two) return none;
  // A star further east rises later.
  const at = sunAt(day - two.east, two.up);
  if (at[1] < -0.02) return none;
  // The first sun is drawn a little larger than life, so the second is too. A far one is a point, never less than a pixel wide.
  const first = system.star.radiusKm / AU_KM / body.orbit.a, wide = 0.0063 * (two.radius / first), drawn = Math.max(wide, pixel * 1.6);
  const tint = starColour(system.companion.temperatureK), base = starColour(system.star.temperatureK), light = sunColour(at[1], state.y);
  // Brightness of the disc is its light over the patch of sky it is drawn on.
  const power = 900 * two.light * (0.0063 / drawn) ** 2;
  return [...at, drawn, ...light.map((v, k) => (v * tint[k] * power) / base[k]), 0];
}
/** Sunlight left after its path through the air, as the ground receives it. */
function sunColour(sunY, height) {
  if (!state.facts.air) return [6.4, 6.4, 6.4].map((v) => v * Math.max(0, Math.min(1, sunY / 0.01 + 0.5)));
  const h = Math.max(height, 1) / state.air.radius;
  // The sun keeps shining on the eye a little past the horizon, as its light bends round.
  return transmittance(airTables.scaled, airTables.tables.transmit, h, Math.max(sunY, 0.002)).map((v) => 6.4 * v * Math.max(0, Math.min(1, (sunY + 0.02) / 0.03)));
}

const eyes = createEye(device);
let countryDepth, depthTex = null, colourTex = null, hdrTex = null, veilTex = null, farTex = null, beamTex = null;
// Flames and smoke are soft, so on screen they are drawn at half size.
const VEIL_SHARE = offscreen ? 1 : 0.5;
function targets(w, h) {
  if (depthTex && depthTex.width === w && depthTex.height === h) return;
  state.veilClear = false; state.veilBind = state.postBind = state.farBind = null;
  depthTex?.destroy(); colourTex?.destroy(); hdrTex?.destroy(); veilTex?.destroy();
  depthTex = device.createTexture({ size: [w, h], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
  countryDepth?.destroy(); farTex?.destroy(); beamTex?.destroy();
  [farTex, beamTex] = [0, 1].map(() => device.createTexture({ size: [Math.ceil(w / 2), Math.ceil(h / 2)], format: HDR, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }));
  countryDepth = device.createTexture({ size: [w, h], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
  hdrTex = device.createTexture({ size: [w, h], format: HDR, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
  // Smoke and flames, laid over the scene and its sky in the last pass.
  veilTex = device.createTexture({ size: [Math.max(1, Math.ceil(w * VEIL_SHARE)), Math.max(1, Math.ceil(h * VEIL_SHARE))], format: HDR, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
  colourTex = offscreen ? device.createTexture({ size: [w, h], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC }) : null;
}
const bindPost = (soft) => device.createBindGroup({ layout: soft ? softLayout : farLayout, entries: [
    { binding: 3, resource: state.region.textures.height.createView() }, { binding: 7, resource: state.hill.createView() },
    { binding: 0, resource: { buffer: uniformBuffer } }, { binding: 1, resource: sampler }, { binding: 2, resource: shadowSampler },
    { binding: 9, resource: skyTex.createView() }, { binding: 10, resource: shadowTex.createView() }, { binding: 13, resource: cloudShadowTex.createView() },
    { binding: 14, resource: hdrTex.createView() }, { binding: 15, resource: depthTex.createView() },
    { binding: 16, resource: vol3(noise.shape) }, { binding: 17, resource: vol3(noise.detail) }, { binding: 18, resource: { buffer: boltBuffer } }, { binding: 19, resource: veilTex.createView() }, { binding: 20, resource: countryDepth.createView() },
    ...(soft ? [{ binding: 21, resource: farTex.createView() }, { binding: 22, resource: beamTex.createView() }] : []),
] });

// ---- Lightning ---------------------------------------------------------------
// A bolt is a line from the cloud base to the ground, broken at its middle again and again, with side branches.
function strike(seed, x, z, top, bottom) {
  let k = 0;
  const rnd = () => hash(seed, k++) - 0.5;
  const path = (a, b, levels, wander) => {
    let pts = [a, b];
    for (let l = 0; l < levels; l++) {
      const next = [pts[0]];
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i - 1], q = pts[i];
        next.push([(p[0] + q[0]) / 2 + rnd() * wander, (p[1] + q[1]) / 2 + rnd() * wander * 0.3, (p[2] + q[2]) / 2 + rnd() * wander], q);
      }
      pts = next; wander *= 0.52;
    }
    return pts;
  };
  const drop = top - bottom;
  const main = path([x + rnd() * drop * 0.5, top, z + rnd() * drop * 0.5], [x, bottom, z], 4, drop * 0.22);
  const segs = [];
  for (let i = 1; i < main.length; i++) segs.push([main[i - 1], main[i], 1]);
  for (const at of [4, 7, 10]) {
    const from = main[at], reach = drop * (0.18 + 0.2 * (rnd() + 0.5));
    const branch = path(from, [from[0] + rnd() * reach * 2.4, from[1] - reach, from[2] + rnd() * reach * 2.4], 2, reach * 0.3);
    for (let i = 1; i < branch.length; i++) segs.push([branch[i - 1], branch[i], 0.45]);
  }
  boltData.fill(0);
  const count = Math.min(BOLT_SEGMENTS, segs.length);
  boltData[0] = count;
  for (let i = 0; i < count; i++) { boltData.set([...segs[i][0], segs[i][2]], 4 + i * 8); boltData.set([...segs[i][1], segs[i][2]], 8 + i * 8); }
  return { light: main[5], began: state.time };
}

/** Hangs a spider's web at the given place, or takes it down. */
async function hangWeb(x, z, { yaw = 0, height = 1.35, seed = 1, drips = null } = {}) {
  const ground = state.region.heightAt(x, z);
  const web = await createWebScene(device, { seed, hub: [x, ground + height, z], yaw, drop: height, drips });
  Object.assign(web, { yaw, face: 0, clock: state.time }); state.web = web; state.lastPick = null;
  return web;
}
/** Puts the eye at the web's hub for one of the six pictures of its surroundings. */
function lookAround(web, face) {
  if (!web.away || face === 0) web.away = { x: state.x, y: state.y, z: state.z, above: state.above };
  [state.x, state.y, state.z] = web.hub; state.lastPick = null;
  targets(web.faceSize, web.faceSize);
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const region = state.region;
  const profile = detailProfile();
  const dpr = Math.min(2, window.devicePixelRatio || 1) * profile.scale;
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const web = state.web, face = web && web.face < 6 ? web.face : -1;
  if (face >= 0) lookAround(web, face); else targets(w, h);
  if (!params.has('t')) state.time = now / 1000;
  if (face < 0) move(dt);

  const cp = Math.cos(state.pitch);
  const fwd = face < 0 ? [Math.sin(state.yaw) * cp, Math.sin(state.pitch), -Math.cos(state.yaw) * cp] : web.faces[face][0];
  const right = normalize(cross(fwd, face < 0 ? [0, 1, 0] : web.faces[face][1])), up = cross(right, fwd);
  const eye = [state.x, state.y, state.z];
  const fov = ((state.fov ?? Number($('lens').value)) * Math.PI) / 180, tanHalf = face < 0 ? Math.tan(fov / 2) : 1, aspect = face < 0 ? w / h : 1;
  const nearP = 0.25, farP = Math.max(40000, region.size * 3.2), f = 1 / tanHalf;
  const proj = [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, farP / (nearP - farP), -1, 0, 0, (nearP * farP) / (nearP - farP), 0];
  const viewProj = multiply(proj, lookAt(eye, fwd, up));

  if (state.life?.ready && !offscreen) {
    // Days pass on the clock and months on the calendar only while they are slow enough to watch without flicker.
    const pace = state.life.pace;
    if (pace > 0 && pace < 0.5) $('hour').value = (Number($('hour').value) + dt * pace * 24) % 24;
    if (pace < 200) { $('month').value = 0.5 + 12 * ((state.life.today() / 365) % 1); showMonth(); }
  }
  // Warmest in the middle of July in the north.
  const season = Math.cos((yearPhase() - 0.54) * 2 * Math.PI), place = region.info.centre ?? { latDeg: 0, lonDeg: 0 };
  // The sun rises in the east, stands in the south at noon and sets in the west.
  const hour = Number($('hour').value);
  const day = ((hour - 6) / 12) * Math.PI;
  const sunAt = (turn, lift = 0) => {
    const el = Math.sin(turn) * ((num('noon', 58) * Math.PI) / 180) + lift, az = Math.PI / 2 - turn;
    return normalize([Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)]);
  };
  const sun = sunAt(day);
  // Weather that changes by itself moves the sliders. It comes from the global simulation.
  const setting = region.info.setting;
  let hoursPast = 0;
  if ($('auto').checked && state.facts.air && region.recipe.wetness > 0) {
    if (!state.local) {
      state.local = 'loading';
      loadLocalWeather(planetId, region.recipe, state.facts, place, season, state.weatherHour).then((w) => { state.local = w; }).catch((e) => { state.local = 'failed'; console.error(e); });
    } else if (state.local.at) {
      // A capture at a set time steps the weather with that time, so it comes out the same every run.
      const was = state.weatherHour, pace = Number($('pace').value);
      state.weatherHour = params.has('t') ? num('hours', 0) + (state.time - num('t')) * pace : was + dt * pace;
      const wx = state.wx = state.local.at(state.weatherHour, season);
      state.weatherHour = wx.hour; hoursPast = Math.max(0, wx.hour - was);
      $('clouds').value = Math.round(wx.cloud * 85); $('rain').value = Math.round(100 * Math.min(1, wx.rain * (0.5 + 0.8 * wx.deep)));
      $('wind').value = Math.round(Math.min(100, (Math.hypot(...wx.wind) / 16) * 60));
    }
  }
  const clouds = Number($('clouds').value) / 100, rain = Number($('rain').value) / 100;
  // Broadleaves turn as the year cools and are bare in the depth of winter, in places with a cold season.
  const local = place.latDeg >= 0 ? 1 : -1, coldest = (setting?.tempC ?? 15) + Number($('warming').value) - (setting?.swingC ?? 0);
  const cooling = -Math.sin((yearPhase() - 0.54) * 2 * Math.PI) * local < 0, through = 0.5 + 0.5 * season * local;
  const share = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const autumn = (setting?.seabed ? 0 : 1) * share(13, 8, coldest) * (cooling ? share(0.5, 0.3, through) + share(0.3, 0.1, through) : 2 * share(0.32, 0.18, through));
  // Air temperature here and now: the yearly mean, the season, the time of day, and the air mass overhead.
  const mean = (setting?.tempC ?? 15) + Number($('warming').value) + (setting?.swingC ?? 0) * season * (place.latDeg >= 0 ? 1 : -1);
  const celsius = params.has('temp') ? num('temp') : (state.wx && $('auto').checked ? state.wx.celsius * 0.5 + mean * 0.5 : mean) + 4 * (1 - 0.7 * clouds) * Math.cos(((hour - 15) / 12) * Math.PI) - 3 * rain;
  const snowShare = Math.max(0, Math.min(1, (1.8 - celsius) / 2.5));
  // Snow builds up when it falls and melts when it is warm. It starts at what the season would have left.
  const usual = (setting?.rainMm ?? 0) > 60 ? Math.max(0, Math.min(1, (0.5 - mean) / 5)) : 0;
  if (params.has('snow')) state.snow = num('snow');
  else if (state.life && !offscreen && state.life.pace >= 1) state.snow = usual;
  else if (state.snow === null || !$('auto').checked) state.snow = Math.max(usual, params.has('t') || !$('auto').checked ? snowShare * Math.min(1, rain * 2) : 0);
  else state.snow = Math.max(0, Math.min(1, state.snow + hoursPast * (0.12 * rain * snowShare - 0.012 * Math.max(0, celsius - 0.5))));
  const weatherDt = Math.max(0, Math.min(1, state.time - (state.weatherTime ?? state.time)));
  state.weatherTime = state.time;
  const flow = stepWeather(state.weather, state.time, weatherDt, {
    wind: Number($('wind').value) / 100, rain, heading: state.wx && $('auto').checked ? Math.atan2(-state.wx.wind[1], state.wx.wind[0]) : (num('winddir', 35) * Math.PI) / 180, seed: state.weatherSeed, size: region.size,
  });
  const wind = flow.strength;
  const air = airNow(), hasAir = air ? 1 : 0;
  const overcast0 = Math.max(0, Math.min(1, (Math.max(clouds, rain) - 0.55) / 0.4));
  const cover = hasAir ? Math.max(clouds, rain * 0.6 + 0.4 * Math.min(1, rain * 4)) : 0;
  const planetR = region.recipe.radiusKm * 1000;
  const mist = Number($('mist').value) / 100;
  // The eye gets used to dim light, as a camera on automatic does.
  // Under deep water it adapts further, toward what the lamp and glowing things show.
  // The surface over the eye rises and falls with the waves. Far below them it counts as level.
  const stillWater = region.waterAt(state.x, state.z), waterDeep = stillWater - region.heightAt(state.x, state.z);
  state.surf?.step(weatherDt, flow, Number($('swell').value) / 10);
  const lift = Math.abs(stillWater) > 0.05 ? 0 : state.surf ? state.surf.liftAt(state.x, state.z, waterDeep) + waveLift(state.x, state.z, flow.waves, waterDeep, 0, 2) : waveLift(state.x, state.z, flow.waves, waterDeep, (region.size / region.n) * 3);
  const waterTop = stillWater + lift * Math.exp(-Math.max(0, stillWater - state.y) / (flow.waves.hs + 0.5));
  const under = state.y < waterTop - 0.02;
  const daylight = under ? Math.exp(-0.06 * (waterTop - state.y)) * Math.max(0.05, sun[1]) : 1;
  // Under water the eye adapts only part of the way, so going deeper looks darker,
  // as it does to a diver. Past about 150 m only the lamp and living lights show much.
  // The eye opens up as twilight fades, then the stars take over.
  // A fire nearby keeps it from opening.
  let glare = 0;
  for (const [fx, fz] of wildfire.fronts) glare += 625 / ((fx - state.x) ** 2 + (fz - state.z) ** 2 + 625);
  const down = -sun[1], twilight = !hasAir || down < 0 ? 1 : 1 + (60 * Math.min(1, down / 0.16) ** 2 * Math.max(0, Math.min(1, (0.3 - down) / 0.1))) / (1 + 9 * Math.min(1, glare));
  // The eye opens in the shade of a wood.
  const shaded = region.canopyAt(eye[0], eye[2]) * Math.max(0, Math.min(1, (13 - (eye[1] - region.heightAt(eye[0], eye[2]))) / 10));
  const auto = (1 + 1.6 * shaded) * (1 + 1.5 * (1 - Math.max(0, Math.min(1, sun[1] / 0.45))) + overcast0 * (1.0 + 1.6 * Math.max(0, Math.min(1, (rain - 0.25) / 0.6))))
    * (under ? 2.1 + 0.6 * (1 - Math.min(1, daylight * 4)) : 1);
  const sunCol = sunColour(sun[1], state.y);
  const overcast = Math.max(0, Math.min(1, (cover - 0.55) / 0.4));
  const storm = Math.max(0, Math.min(1, (rain - 0.25) / 0.6));
  // The ceiling slider runs from cloud that hides the peaks to fair weather heaps well above them.
  const ceiling = Number($('ceiling').value) / 100, { low: lowest, mean: middle, relief } = state.land;
  const cloudBase = lowest + 150 + 0.25 * relief + ceiling * (middle - lowest + 1650 + 0.3 * relief) - 450 * storm;
  // Low cloud fills the valleys up to about half the height of the hills round them.
  const bank = hasAir ? Number($('bank').value) / 100 : 0, bankDeep = Math.min(1100, 160 + 0.55 * relief);
  const cloudDeep = 2600 + 6400 * storm;

  // Lightning in a heavy storm: a few quick strokes down one path.
  const ahead = (dist, turn) => [state.x + Math.sin(state.yaw + turn) * dist, state.z - Math.cos(state.yaw + turn) * dist];
  const groundAt = (x, z) => (Math.abs(x) < region.size / 2 && Math.abs(z) < region.size / 2 ? Math.max(region.heightAt(x, z), region.waterAt(x, z)) : countryHeight(region.country, x, z) ?? state.land.mean);
  if (params.has('flash')) {
    if (state.flash > 0 && !state.bolt) {
      const [bx, bz] = ahead(num('boltdist', 2600), (num('boltturn', 8) * Math.PI) / 180);
      state.bolt = strike(num('boltseed', 7), bx, bz, cloudBase + 150, groundAt(bx, bz));
    }
  } else {
    if (state.bolt) {
      const age = state.time - state.bolt.began;
      state.flash = [0, 0.09, 0.17, 0.34].reduce((f, t0, i) => f + (age >= t0 ? Math.exp(-(age - t0) * 26) * (1 - i * 0.2) : 0), 0);
      if (age > 0.9) { state.bolt = null; state.flash = 0; }
    } else if (storm > 0.4 && Math.random() < dt * 0.22 * storm) {
      const [bx, bz] = ahead(900 + Math.random() * 5200, (Math.random() - 0.5) * 2.4);
      state.bolt = strike((Math.random() * 1e9) | 0, bx, bz, cloudBase + 150, groundAt(bx, bz));
      sound.thunder(Math.hypot(bx - state.x, bz - state.z), 0.6 + Math.random() * 0.6);
    }
  }
  boltData[1] = state.bolt ? Math.min(1.5, state.flash) : 0;
  device.queue.writeBuffer(boltBuffer, 0, boltData);
  const light = state.bolt ? state.bolt.light : [0, 0, 0];
  state.sunY = sun[1];

  // The shadow map follows the eye.
  const range = SHADOW_RANGE;
  const focus = [eye[0] + fwd[0] * range * 0.55, region.heightAt(eye[0] + fwd[0] * range * 0.55, eye[2] + fwd[2] * range * 0.55), eye[2] + fwd[2] * range * 0.55];
  const lightDir = sun[1] > 0.05 ? sun : normalize([sun[0], 0.05, sun[2]]);
  const lightEye = [focus[0] + lightDir[0] * 1500, focus[1] + lightDir[1] * 1500, focus[2] + lightDir[2] * 1500];
  const lightView = lookAt(lightEye, lightDir.map((v) => -v), Math.abs(lightDir[1]) > 0.98 ? [1, 0, 0] : [0, 1, 0]);
  const ln = 10, lf = 3000;
  const ortho = [1 / range, 0, 0, 0, 0, 1 / range, 0, 0, 0, 0, -1 / (lf - ln), 0, 0, 0, -ln / (lf - ln), 1];
  const shadowVP = multiply(ortho, lightView);

  const inWater = under, farLand = region.country.length > 1 && !inWater && !OFF.has('country');
  uniforms.set(viewProj, 0); uniforms.set(shadowVP, 16);
  uniforms.set([...eye, state.time, ...sun, 0, ...sunCol, 0, ...right, tanHalf, ...up, aspect, ...fwd, (Number($('exposure').value) / 100) * auto * twilight,
    cover, rain, wind, state.flash, hasAir, 1, planetR, Math.min(1, rain * 2.5) * (1 - snowShare),
    1, 1, 1, hasAir ? mist : 0, region.size, region.n, range, state.meshStep, flow.dir[0], flow.dir[1], state.grid, overcast,
    cloudBase, cloudDeep, storm, groundAt(state.x, state.z), ...light, state.bolt ? Math.min(1.5, state.flash) : 0,
    Math.round(96 * profile.quality), Math.round(20 * profile.quality), nearP, farP, ...state.land.tone, region.country.length ? -1e9 : state.land.low - 2,
    waterTop, under ? 1 : 0, region.info.setting?.seabed ?? 0, farLand ? region.size * 0.9 : 0], 32);

  // The moon stands where the sun will be in twelve hours, and lights the night when it is up.
  const moonDay = day + Math.PI;
  const moonEl = Math.sin(moonDay) * ((num('noon', 58) * Math.PI) / 180) * 0.9 + 0.12, moonAz = Math.PI / 2 - moonDay + 0.3;
  const moon = normalize([Math.cos(moonEl) * Math.sin(moonAz), Math.sin(moonEl), Math.cos(moonEl) * Math.cos(moonAz)]);
  const night = Math.max(0, Math.min(1, (0.04 - sun[1]) / 0.2));
  const moonPower = night * Math.max(0, Math.min(1, moon[1] * 4)) * num('moon', 1) * 0.22 * (1 - 0.7 * overcast) / twilight;
  // The lamp comes on by itself where little daylight is left: deep water or night under the sea.
  const lampOn = state.lamp ?? (under && daylight < 0.12);
  state.lampOn = lampOn;
  // Nearby lights: a lightning stroke first, then the closest glowing things.
  const spots = (state.lightSpots ?? []).map((l) => ({ ...l, d: Math.hypot(l.x - state.x, l.y - state.y, l.z - state.z) })).filter((l) => l.d < l.r * 8).sort((a, b) => a.d - b.d);
  // A lava lake lights the crater walls. The light nearest the eye stands for the whole lake.
  const lava = region.info.setting?.lava;
  if (lava) {
    const dx = state.x - lava.x, dz = state.z - lava.z, far = Math.hypot(dx, dz) || 1, k = Math.min(1, (lava.radiusM * 0.6) / far);
    spots.unshift({ x: lava.x + dx * k, y: lava.levelM + 25, z: lava.z + dz * k, r: lava.radiusM * 0.9, col: [1, 0.32, 0.07], power: (1.6 + 0.25 * Math.sin(state.time * 1.3)) / twilight ** 0.75 });
  }
  if (state.bolt && state.flash > 0.01) spots.unshift({ x: light[0], y: light[1], z: light[2], r: 900, col: [0.72, 0.8, 1.0], power: 5 * Math.min(1.5, state.flash) });
  const lit = spots.slice(0, MAX_LIGHTS);
  uniforms.set([lampOn ? 12 : 0, lit.length, 0, 0, ...moon, moonPower], 96);
  lit.forEach((l, i) => uniforms.set([l.x, l.y, l.z, l.r, l.col[0] * l.power, l.col[1] * l.power, l.col[2] * l.power, 0], 104 + i * 8));
  uniforms.set([
    flow.air[0], flow.air[1], flow.speed, flow.gustiness,
    flow.waves.hs, flow.waves.length, flow.waves.phase, profile.lod,
    flow.tide[0], flow.tide[1], flow.drift[0], flow.drift[1],
    flow.water[0], flow.water[1], flow.waves.dir[0], flow.waves.dir[1],
    flow.cloud[0], flow.cloud[1], flow.lake.hs, flow.lake.length,
  ], 168);
  state.flow = flow;
  // The fine ground mesh, centred on the eye, while the eye is near the ground.
  const detailOn = profile.relief && !OFF.has('relief') && state.y - region.heightAt(state.x, state.z) < 60;
  const snap = (v) => Math.round(v / DETAIL_STEP) * DETAIL_STEP;
  state.detailOn = detailOn;
  uniforms.set([snap(state.x), snap(state.z), detailOn ? ((DETAIL_SIDE - 1) / 2) * DETAIL_STEP : 0, DETAIL_STEP], 188);
  // Meteors, on worlds with air to burn them in.
  let streaks = [];
  if (night > 0 && hasAir) {
    const over = Number($('meteors').value);
    const sky = state.sky, shower = sky && Number($('shower').value) >= 0 ? sky.showers[Number($('shower').value)] : null;
    const sources = sky ? sourcesAt(sky.system, sky.body, shower ? [shower] : [], shower?.peak ?? 0, place.latDeg, hour) : [{ radiant: null, perHour: 8, speedKmS: 30 }];
    streaks = meteorsAt(state.time, sources.map((x) => ({ ...x, perHour: x.perHour * over })), state.weatherSeed + 1, MAX_METEORS);
  }
  uniforms.set([streaks.length, (2 * tanHalf) / h, ((hour - 12) * Math.PI) / 12, (place.latDeg * Math.PI) / 180], 192);
  streaks.forEach((m, i) => uniforms.set([...m.from, m.glow, ...m.to, m.green], 196 + i * 8));
  // The fire on the ground, if one burns here.
  const lifeDt = offscreen ? Math.max(0, state.time - (state.lifeTime ?? state.time)) : dt;
  state.lifeTime = state.time;
  if (state.life && offscreen) state.life.clip = (state.time - num('t', 0)) / 86400;
  const encoder = device.createCommandEncoder(), burning = state.life?.ready ? state.life.fireNow() : null;
  if (burning) state.fireBegan = burning.began;
  wildfire.update(encoder, { f: burning, hours: state.life ? (state.life.today() - (state.fireBegan ?? 0)) * 24 : 0, pace: offscreen ? 0 : state.life?.pace ?? 0, wind: { dir: normalize([...flow.dir, 0]), speed: flow.speed }, wait: lifeDt, time: state.time, eye, still: offscreen });
  // The air for haze in front of things, and the aurora ring as seen from this latitude.
  const poleLat = (Math.max(-90, Math.min(90, num('maglat', place.latDeg + 10 * Math.cos((place.lonDeg * Math.PI) / 180)))) * Math.PI) / 180;
  const magnetic = state.facts.magnetic, [glow, glowHigh] = auroraColours(state.facts);
  const auroraPower = hasAir && sun[1] < 0.05 ? (Number($('aurora').value) / 50) * Math.min(1.5, Math.sqrt(magnetic.equatorMicrotesla / 31)) : 0;
  uniforms.set([
    ...(air ? air.rayleigh : [0, 0, 0]), air?.height ?? 8000, ...(air ? air.mieScatter : [0, 0, 0]), air?.mieHeight ?? 1200,
    ...(air ? air.mieExtinct : [0, 0, 0]), state.snow, ...(air ? air.g : [0, 0, 0]), snowShare,
    0, Math.sin(poleLat), -Math.cos(poleLat), magnetic.ovalLat, ...glow, auroraPower, ...glowHigh, 0, twilight, setting?.landform === 8 ? 1 : 0, state.life?.ready && state.life.grows ? 1 : 0, autumn,
    ...(lava ? [lava.x, lava.z, lava.radiusM, lava.levelM] : [0, 0, 0, 0]),
    ...wildfire.uniforms,
  ], 252);
  uniforms.set(secondDisc(day, sunAt, tanHalf / h), 304);
  uniforms.set([lowest - 20, bankDeep, bank, 0, middle + 9000, hasAir ? Number($('cirrus').value) / 100 : 0, lowest + 0.45 * relief, 0,
    ...(state.surf?.uniforms ?? [0, 0, 0, 0]), ...seaFan(eye, state.yaw, state.pitch, tanHalf, aspect, region.size * 1.5)], 312);
  device.queue.writeBuffer(uniformBuffer, 0, uniforms);
  if (sound.on) {
    const sea = region.info.numbers?.seaShare > 0.02 || waterTop > -1 ? Math.max(0, 1 - Math.abs(state.y - Math.max(waterTop, 0)) / 60) : 0;
    sound.set({ windSpeed: flow.speed * hasAir, rainAmount: rain, snow: snowShare, sea, waves: flow.waves.hs, gust: flow.gustiness * Math.sin(state.time * 0.9), underwater: under });
  }
  if ((state.readAt ?? -1) !== Math.floor(now / 500)) {
    state.readAt = Math.floor(now / 500);
    $('facts').textContent = !hasAir ? 'No air' : [
      `${celsius.toFixed(0)} C, wind ${(flow.speed * 3.6).toFixed(0)} km/h`,
      state.local?.at ? `Weather day ${Math.floor(state.weatherHour / 24) + 1}, ${String(Math.floor(state.weatherHour % 24)).padStart(2, '0')}:00` : state.local === 'loading' ? 'Working out the weather' : 'Weather set by hand',
      rain > 0.02 ? (snowShare > 0.5 ? 'Snow' : storm > 0.4 ? 'Thunderstorm' : 'Rain') : clouds > 0.6 ? 'Overcast' : clouds > 0.25 ? 'Some cloud' : 'Clear',
    ].join('\n');
  }

  // Close to the web the ground is far out of focus, so the pictures taken from its hub stand in for it.
  const webFar = web ? Math.hypot(...eye.map((v, i) => v - web.hub[i])) : Infinity, live = Math.max(0, Math.min(1, state.live ?? (webFar - 0.5) / 0.6));
  if (web && face < 0) web.step(params.has('t') ? Math.max(0, Math.min(0.1, state.time - web.clock)) : dt, [flow.air[0] * 0.05, 0, flow.air[1] * 0.05]), web.clock = state.time;
  const drawWeb = (encoder, out) => web.draw(encoder, out, {
    w, h, eye, right, up, fwd, tanHalf, near: nearP, far: farP, sun, sunCol,
    live, depth: live > 0 ? depthTex : null, focus: state.focus ?? Math.max(0.05, webFar - 0.004), aperture: state.aperture ?? num('aperture', 4) / 1000, samples: state.samples ?? num('samples', 16),
  });
  // What the eye makes of the scene. A capture at a set time settles at once, so it comes out the same every run.
  const show = (encoder) => {
    eyes.look(encoder, [[(offscreen ? colourTex : context.getCurrentTexture()).createView(), format], ...(state.copy ? [[state.copy.texture.createView(), 'rgba8unorm']] : [])],
      { exposure: (Number($('exposure').value) / 100) * auto * twilight, seconds: offscreen ? 0 : dt, tanHalf, aspect, light: under || sun[1] < 0 ? undefined : sunCol });
  };
  if (web && face < 0 && live === 0) {
    drawWeb(encoder, eyes.target(w, h)); show(encoder);
    device.queue.submit([encoder.finish()]);
    device.queue.onSubmittedWorkDone().then(() => { window.__frames = (window.__frames || 0) + 1; nextFrame(frame); });
    return;
  }

  // Choose plants again only after moving or turning a little.
  const lp = state.lastPick;
  if (!lp || Math.hypot(lp.x - state.x, lp.z - state.z, lp.y - state.y) > PICK_STEP || Math.abs(lp.yaw - state.yaw) > 0.06 || Math.abs(lp.pitch - state.pitch) > 0.1) {
    pickPlants(fwd, { right, up, tanHalf, aspect });
    if (!OFF.has('plants')) country.plant({ eye, fwd, tanHalf, aspect });
    state.lastPick = { x: state.x, y: state.y, z: state.z, yaw: state.yaw, pitch: state.pitch };
  }

  state.lifeDraws = state.life && !OFF.has('animals') ? state.life.draw(eye, lifeDt, state.time, { fronts: wildfire.fronts, high: sun[1] }) : [];
  // Whoever walks here parts the grass; whoever dives parts the weed.
  const movers = [], low = state.y - region.heightAt(state.x, state.z) < 2.6;
  if (low && (!offscreen || params.has('walk'))) movers.push({ x: state.x, z: state.z, r: 0.75, weight: 0.8 });
  if (state.life?.herd && !OFF.has('animals')) for (const a of state.life.herd.animals.values()) if (Math.abs(a.x - state.x) < 16 && Math.abs(a.z - state.z) < 16) movers.push({ x: a.x, z: a.z, r: 0.45 + 0.55 * a.size, weight: 1 });
  if (movers.length || bend.awake || !state.bendSet) { device.queue.writeBuffer(bendBuffer, 0, bend.step(lifeDt || 1e-3, state.x, state.z, movers)); state.bendSet = true; }
  state.flockDraws = OFF.has('animals') ? [] : state.flocks.draw(eye, lifeDt, state.time, { day: sun[1] > -0.05, air: hasAir, still: offscreen, carcasses: state.life?.herd?.carcasses, hunters: state.roamers.hunters });
  state.roamDraws = OFF.has('animals') || !state.roamers.any ? [] : state.roamers.draw(eye, lifeDt, state.time, { still: offscreen, life: state.life?.ready ? state.life.state : null, schools: state.flocks.flocks });
  if (state.life?.error) window.__error = state.life.error;

  if (state.water) {
    // A still picture first lets the water run for a while, so it shows a settled state.
    const steps = state.soaked ? (params.has('t') ? 1 : 4) : Math.max(1, Math.round(num('soak', params.has('t') ? 30 : 2) / 0.2));
    for (let left = steps; left > 0; left -= 50) state.water.step(Math.min(50, left), rain);
    state.soaked = true;
  }
  if (state.beetles.length) {
    state.beetles.forEach((b, i) => beetlePose(b, state.time, footData, i * POSE_FLOATS));
    footData[3] = state.beetles.length;
    device.queue.writeBuffer(footTargets, 0, footData, 0, state.beetles.length * POSE_FLOATS);
    const pass = encoder.beginComputePass();
    pass.setPipeline(gait);
    pass.setBindGroup(0, state.gaitBind);
    pass.dispatchWorkgroups(state.beetles.length);
    pass.end();
  } else {
    encoder.clearBuffer(footBuffer, 0, 16);
  }
  const skyKey = [hour, state.airKey, Math.round(state.y / 50)].join();
  if (skyKey !== state.skyKey) {
    state.skyKey = skyKey;
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: skyTex.createView(), loadOp: 'clear', storeOp: 'store' }] });
    pass.setPipeline(pipes.skyBake); pass.setBindGroup(0, skyBind); pass.draw(3); pass.end();
  }
  // Cliffs are sorted again whenever the eye has moved a few metres.
  const crag = state.crag, eyeNow = [state.x, state.y, state.z];
  if (crag.cells.length && !(crag.eye && Math.hypot(...eyeNow.map((v, k) => v - crag.eye[k])) < 6 && dot(fwd, crag.fwd) > 0.98)) {
    const { data, ranges } = pickCrags(crag.cells, eyeNow, fwd);
    device.queue.writeBuffer(crag.buffer, 0, data); crag.eye = eyeNow; crag.fwd = fwd; crag.ranges = ranges;
  }
  // The shadow map is too coarse to show the finest cut, so there each cell takes the next one down.
  const drawCrags = (pass, pipelines, down = 0) => {
    crag.ranges.forEach(([first, count], lod) => {
      if (!count) return;
      const k = Math.min(lod + down, CRAG_LODS.length - 1);
      pass.setPipeline(pipelines[k]); pass.setVertexBuffer(0, crag.buffer); pass.setIndexBuffer(cragIndex[k].buffer, 'uint32'); pass.drawIndexed(cragIndex[k].count, count, 0, 0, first);
    });
    pass.setIndexBuffer(state.indexBuffer, 'uint32');
  };
  const drawPlants = (pass, mode = 'shadow') => {
    if (mode !== 'fur') {
      pass.setVertexBuffer(1, state.instanceBuffer);
      for (const d of state.draws) { const copies = mode === 'opaque' ? d.count : d.cast; if (copies) drawMesh(pass, mode === 'opaque' ? d.model : d.shade, copies, d.first); }
    }
    for (const [draws, instances] of [[state.lifeDraws, state.life?.instances], [state.flockDraws, state.flocks.instances], [state.roamDraws, state.roamers.instances]]) if (draws.length) {
      pass.setVertexBuffer(1, instances);
      for (const d of draws) if (mode === 'fur' ? d.fur : !d.fur) drawMesh(pass, d.model, d.count, d.first);
    }
  };
  {
    const pass = encoder.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: shadowTex.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } });
    pass.setBindGroup(0, state.lightBind);
    pass.setPipeline(pipes.shadowTerrain); pass.setIndexBuffer(state.indexBuffer, 'uint32'); pass.drawIndexed(state.indexCount);
    drawCrags(pass, pipes.shadowCrags, 1);
    if (state.draws.length && !OFF.has('shadows')) { pass.setPipeline(pipes.shadowPlant); drawPlants(pass); }
    pass.end();
  }
  {
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: cloudShadowTex.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 1, g: 1, b: 1, a: 1 } }] });
    pass.setPipeline(pipes.cloudShadow); pass.setBindGroup(0, volumeBind); pass.draw(3); pass.end();
  }
  const seen = { eye, fwd, right, up, tanHalf, aspect, planetR };
  if (sun[1] > -0.02) country.shade(encoder, sun, offscreen);
  {
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: hdrTex.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }],
      depthStencilAttachment: { view: countryDepth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
    });
    if (farLand) country.draw(pass, true, seen);
    pass.end();
  }
  {
    const pass = encoder.beginRenderPass({
      colorAttachments: [{ view: hdrTex.createView(), loadOp: 'load', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }],
      depthStencilAttachment: { view: depthTex.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
    });
    if (!inWater && !OFF.has('country')) state.countryTriangles = country.draw(pass, false, seen);
    pass.setBindGroup(0, state.mainBind);
    pass.setPipeline(pipes.terrain); pass.setIndexBuffer(state.indexBuffer, 'uint32'); pass.drawIndexed(state.indexCount);
    drawCrags(pass, pipes.crags);
    if (state.detailOn) { pass.setPipeline(pipes.detail); pass.setIndexBuffer(detailBuffer, 'uint32'); pass.drawIndexed(detailIndex.length); pass.setIndexBuffer(state.indexBuffer, 'uint32'); }
    if (state.draws.length) {
      pass.setPipeline(pipes.plant); drawPlants(pass, 'opaque');
      pass.setPipeline(pipes.plantFur); drawPlants(pass, 'fur');
      pass.setIndexBuffer(state.indexBuffer, 'uint32');
    }
    if (!OFF.has('water')) { pass.setPipeline(pipes.water); pass.drawIndexed(state.indexCount); }
    if (state.surf && !OFF.has('water')) { pass.setBindGroup(0, state.seaBind); pass.setPipeline(pipes.sea); pass.setIndexBuffer(seaBuffer, 'uint32'); pass.drawIndexed(seaIndex.length);
      const sites = inWater || OFF.has('spray') ? 0 : state.surf.spray(eye, state.roamers.splashes);
      if (sites) { pass.setPipeline(pipes.spray); pass.setVertexBuffer(0, state.surf.sites); pass.draw(6 * SPRAY, sites); }
      pass.setBindGroup(0, state.mainBind); }
    if (wildfire.embers && !OFF.has('embers')) { pass.setPipeline(pipes.ember); pass.setVertexBuffer(0, wildfire.emberBuffer); pass.draw(6, wildfire.embers); }
    pass.end();
  }
  const veiled = !OFF.has('smoke') && wildfire.active && (wildfire.burning > 0 || wildfire.smoky);
  if (veiled || !state.veilClear) {
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: veilTex.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }] });
    if (veiled) {
      state.veilBind ??= device.createBindGroup({ layout: veilLayout, entries: [
        { binding: 0, resource: { buffer: uniformBuffer } }, { binding: 1, resource: sampler }, { binding: 3, resource: region.textures.height.createView() }, { binding: 9, resource: skyTex.createView() },
        { binding: 15, resource: depthTex.createView() }, { binding: 16, resource: vol3(noise.shape) }, { binding: 17, resource: vol3(noise.detail) },
        { binding: 26, resource: { buffer: wildfire.buffer } }, { binding: 28, resource: wildfire.view }, { binding: 29, resource: wildfire.clamp },
      ] });
      pass.setPipeline(pipes.veil); pass.setBindGroup(0, state.veilBind); pass.draw(3);
    }
    pass.end();
    state.veilClear = !veiled;
  }
  {
    const finish = (view) => {
      const small = encoder.beginRenderPass({ colorAttachments: [farTex, beamTex].map((t) => ({ view: t.createView(), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } })) });
      small.setPipeline(pipes.far); small.setBindGroup(0, state.farBind ??= bindPost(false)); small.draw(3); small.end();
      const pass = encoder.beginRenderPass({ colorAttachments: [{ view, loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 1 } }] });
      pass.setPipeline(pipes.post); pass.setBindGroup(0, state.postBind ??= bindPost(true)); pass.draw(3); pass.end();
    };
    if (face >= 0 || (web && webFar < 60)) {
      const size = face >= 0 ? web.faceSize : null, view = web.sceneTarget(size ?? w, size ?? h);
      finish(view);
      if (face >= 0) web.keepFace(encoder, view, face); else { drawWeb(encoder, eyes.target(w, h)); show(encoder); }
    } else { finish(eyes.target(w, h)); show(encoder); }
  }
  device.queue.submit([encoder.finish()]);
  if (face >= 0) { web.face++; Object.assign(state, web.away); state.lastPick = null; device.queue.onSubmittedWorkDone().then(() => nextFrame(frame)); return; }
  state.copy?.done(); state.copy = null;
  perf.tick(now, { w, h, scale: profile.scale, detail: profile.name, lod: profile.lod, drawn: window.__drawn });
  // Wait for the graphics card before starting the next frame, so slow machines do not fall behind.
  device.queue.onSubmittedWorkDone().then(() => { if (!offscreen || (state.local !== 'loading' && (!state.life || state.life.ready))) window.__frames = (window.__frames || 0) + 1; nextFrame(frame); });
}

// Set the clock for the next frame (used to record clips). Returns the frames drawn so far.
window.__seek = (t) => { state.time = t; return window.__frames || 0; };
// Declarative Director hook for smooth ground/underwater camera, time-of-day, and weather choreography.
window.__direct = (d = {}) => {
  const setEl = (id, v) => { const e = $(id); if (e) e.value = String(v); };
  if (d.x !== undefined) state.x = d.x;
  if (d.z !== undefined) state.z = d.z;
  if (d.h !== undefined) state.above = d.h;
  if (d.yaw !== undefined) state.yaw = (d.yaw * Math.PI) / 180;
  if (d.pitch !== undefined) state.pitch = (d.pitch * Math.PI) / 180;
  if (d.t !== undefined) state.time = d.t;
  if (d.hour !== undefined) setEl('hour', d.hour);
  if (d.clouds !== undefined) setEl('clouds', d.clouds);
  if (d.rain !== undefined) setEl('rain', d.rain);
  if (d.wind !== undefined) setEl('wind', d.wind);
  if (d.fov !== undefined) { state.fov = d.fov; setEl('lens', d.fov); }
  if (d.exposure !== undefined) setEl('exposure', d.exposure);
  return window.__frames || 0;
};
// A picture of the last frame offscreen, and of the next one on screen.
window.__view.picture = offerPictures(async () => {
  await device.queue.onSubmittedWorkDone();
  if (colourTex) return textureToCanvas(device, colourTex);
  const texture = device.createTexture({ size: [canvas.width, canvas.height], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  await new Promise((done) => { state.copy = { texture, done }; });
  const picture = await textureToCanvas(device, texture);
  texture.destroy();
  return picture;
});
offerStream(async () => {
  await device.queue.onSubmittedWorkDone();
  if (colourTex) return textureToRgba(device, colourTex);
  const texture = device.createTexture({ size: [canvas.width, canvas.height], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
  await new Promise((done) => { state.copy = { texture, done }; });
  const res = await textureToRgba(device, texture);
  texture.destroy();
  return res;
});
requestAnimationFrame(frame);
