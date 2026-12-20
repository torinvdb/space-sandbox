// Moving water on the patch: a shallow-water model on the same grid as the ground.
//
// Each cell holds a depth of water and four "pipes" to its neighbours. Water is
// pushed through a pipe by the difference in surface height at its two ends,
// after O'Brien and Hodgins, "Dynamic Simulation of Splashing Fluids" (1995),
// in the grid form of Mei, Decaudin and Hu, "Fast Hydraulic Erosion Simulation
// and Visualization on GPU" (2007). Written from the papers; see REFERENCES.md.
//
// Two departures from the books, both stated plainly:
// - Baked rivers, lakes and the sea are fed and drained by gentle springs that
//   pull each such cell toward its baked depth, so a river keeps running without
//   the country upstream of the patch being simulated.
// - Rain runs off far faster than real rain would, so a storm fills hollows and
//   swells streams in a minute of watching, not a day.

const HEAD = /* wgsl */ `
struct P { dt: f32, cell: f32, rain: f32, seep: f32 };
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var heightTex: texture_2d<f32>;
@group(0) @binding(3) var depthIn: texture_2d<f32>;
@group(0) @binding(4) var fluxIn: texture_2d<f32>;
fn size() -> vec2i { return vec2i(textureDimensions(heightTex)); }
fn inside(c: vec2i) -> vec2i { return clamp(c, vec2i(0), size() - 1); }
fn ground(c: vec2i) -> f32 { return textureLoad(heightTex, inside(c), 0).r; }
fn depth(c: vec2i) -> f32 { return textureLoad(depthIn, inside(c), 0).r; }
// Pipes: x toward west, y toward east, z toward the row before, w toward the row after.
fn flux(c: vec2i) -> vec4f {
  let s = size();
  if (c.x < 0 || c.y < 0 || c.x >= s.x || c.y >= s.y) { return vec4f(0.0); }
  return textureLoad(fluxIn, c, 0);
}
`;

const FLUX = HEAD + /* wgsl */ `
@group(0) @binding(5) var fluxOut: texture_storage_2d<rgba32float, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let c = vec2i(id.xy); let s = size();
  if (c.x >= s.x || c.y >= s.y) { return; }
  let d = depth(c); let top = ground(c) + d;
  let west = c + vec2i(-1, 0); let east = c + vec2i(1, 0); let before = c + vec2i(0, -1); let after = c + vec2i(0, 1);
  let drop = vec4f(top - ground(west) - depth(west), top - ground(east) - depth(east), top - ground(before) - depth(before), top - ground(after) - depth(after));
  var f = max(flux(c) * 0.996 + drop * (p.dt * p.cell * 9.81), vec4f(0.0));
  // Drag on the bed slows thin sheets of water more than deep channels.
  f *= 1.0 / (1.0 + p.dt * 0.35 / max(d, 0.02));
  // Nothing flows off the edge of the grid, and a cell cannot give more water than it holds.
  if (c.x == 0) { f.x = 0.0; } if (c.x == s.x - 1) { f.y = 0.0; }
  if (c.y == 0) { f.z = 0.0; } if (c.y == s.y - 1) { f.w = 0.0; }
  let asked = (f.x + f.y + f.z + f.w) * p.dt;
  let held = d * p.cell * p.cell;
  if (asked > held) { f *= held / max(asked, 1e-9); }
  textureStore(fluxOut, c, f);
}
`;

const DEPTH = HEAD + /* wgsl */ `
@group(0) @binding(2) var bakedTex: texture_2d<f32>;
@group(0) @binding(6) var depthOut: texture_storage_2d<r32float, write>;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let c = vec2i(id.xy); let s = size();
  if (c.x >= s.x || c.y >= s.y) { return; }
  let f = flux(c);
  let gain = flux(c + vec2i(-1, 0)).y + flux(c + vec2i(1, 0)).x + flux(c + vec2i(0, -1)).w + flux(c + vec2i(0, 1)).z;
  var d = depth(c) + p.dt * (gain - f.x - f.y - f.z - f.w) / (p.cell * p.cell);
  let baked = textureLoad(bakedTex, c, 0).r;
  d += p.dt * p.rain;
  if (baked > 0.0) { d += p.dt * 0.04 * (baked - d); }
  else { d -= p.dt * p.seep; }
  if (c.x == 0 || c.y == 0 || c.x == s.x - 1 || c.y == s.y - 1) { d = baked; }
  textureStore(depthOut, c, vec4f(max(d, 0.0), 0.0, 0.0, 0.0));
}
`;

// What the drawing code reads: the height of the water surface, and which way and how fast it runs.
const PUBLISH = HEAD + /* wgsl */ `
@group(0) @binding(7) var levelOut: texture_storage_2d<r32float, write>;
@group(0) @binding(8) var flowOut: texture_storage_2d<rgba8unorm, write>;
const SHOWS = 0.035;
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  let c = vec2i(id.xy); let s = size();
  if (c.x >= s.x || c.y >= s.y) { return; }
  let d = depth(c); let h = ground(c);
  var level = h - 0.4;
  if (d > SHOWS) { level = h + d; }
  else {
    // Dry cells beside water carry the water's level, so the surface meets the bank cleanly.
    var sum = 0.0; var count = 0.0;
    for (var j = -2; j <= 2; j++) { for (var i = -2; i <= 2; i++) {
      let q = c + vec2i(i, j); let dq = depth(q);
      if (dq > SHOWS && all(q == inside(q))) { let w = 1.0 / f32(i * i + j * j); sum += (ground(q) + dq) * w; count += w; }
    } }
    if (count > 0.0) { level = min(sum / count, h + 0.3); }
  }
  let f = flux(c);
  let east = (flux(c + vec2i(-1, 0)).y - f.x + f.y - flux(c + vec2i(1, 0)).x) * 0.5;
  let after = (flux(c + vec2i(0, -1)).w - f.z + f.w - flux(c + vec2i(0, 1)).z) * 0.5;
  let v = vec2f(east, -after) / (p.cell * max(d, 0.08));
  let speed = length(v);
  let dir = v / max(speed, 1e-4) * smoothstep(0.02, 0.15, speed);
  textureStore(levelOut, c, vec4f(level, 0.0, 0.0, 0.0));
  textureStore(flowOut, c, vec4f(dir * 0.5 + 0.5, clamp(speed / 2.5, 0.0, 1.0), 1.0));
}
`;

/** Sets up the water for one patch. `step` advances it and refreshes the textures the scene reads. */
export function createWaterSim(device, region) {
  const n = region.n, cells = n * n;
  const baked = new Float32Array(cells);
  for (let c = 0; c < cells; c++) baked[c] = region.wet[c] ? Math.max(0, region.level[c] - region.height[c]) : 0;
  const make = (format, usage) => device.createTexture({ size: [n, n], format, usage });
  const RW = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC;
  const bakedTex = make('r32float', GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST);
  device.queue.writeTexture({ texture: bakedTex }, baked, { bytesPerRow: n * 4 }, [n, n]);
  const depths = [make('r32float', RW), make('r32float', RW)];
  device.queue.writeTexture({ texture: depths[0] }, baked, { bytesPerRow: n * 4 }, [n, n]);
  const fluxes = [make('rgba32float', RW), make('rgba32float', RW)];
  const level = make('r32float', RW), flow = make('rgba8unorm', RW);
  const params = new Float32Array(4);
  const paramBuffer = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });

  const pipe = (code) => device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } });
  const fluxPipe = pipe(FLUX), depthPipe = pipe(DEPTH), publishPipe = pipe(PUBLISH);
  const bind = (pipeline, entries) => device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: entries.map(([binding, resource]) => ({ binding, resource })) });
  const U = { buffer: paramBuffer }, H = region.textures.height.createView();
  const v = (t) => t.createView();
  // Two sets, because each step reads one pair of textures and writes the other.
  const sets = [0, 1].map((a) => {
    const b = 1 - a;
    return {
      flux: bind(fluxPipe, [[0, U], [1, H], [3, v(depths[a])], [4, v(fluxes[a])], [5, v(fluxes[b])]]),
      depth: bind(depthPipe, [[0, U], [1, H], [2, v(bakedTex)], [3, v(depths[a])], [4, v(fluxes[b])], [6, v(depths[b])]]),
      publish: bind(publishPipe, [[0, U], [1, H], [3, v(depths[b])], [4, v(fluxes[b])], [7, v(level)], [8, v(flow)]]),
    };
  });
  let at = 0;
  const groups = Math.ceil(n / 8);
  return {
    level, flow,
    /** Advance by `steps` short steps under rain of the given strength (0 to 1). */
    step(steps, rain) {
      // Dry ground drinks stray water quickly. Soaked ground in a storm hardly drinks at all.
      const thirst = (1 - rain) * (1 - rain) * (1 - rain);
      params.set([0.2, region.cellM, rain * 3.5e-4, 1.5e-3 * thirst + 4e-5]);
      device.queue.writeBuffer(paramBuffer, 0, params);
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      let last = sets[at];
      for (let i = 0; i < steps; i++) {
        last = sets[at];
        pass.setPipeline(fluxPipe); pass.setBindGroup(0, last.flux); pass.dispatchWorkgroups(groups, groups);
        pass.setPipeline(depthPipe); pass.setBindGroup(0, last.depth); pass.dispatchWorkgroups(groups, groups);
        at = 1 - at;
      }
      pass.setPipeline(publishPipe); pass.setBindGroup(0, last.publish); pass.dispatchWorkgroups(groups, groups);
      pass.end();
      device.queue.submit([encoder.finish()]);
    },
  };
}
