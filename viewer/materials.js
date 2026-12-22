// Bulk mass fractions drive an artistic tint, not a prediction of crust chemistry.
// Multipliers act on linear reflectance. Old and standalone bakes stay neutral.
export function mineralTints(elements = []) {
  const { Fe = 0, Mg = 0, Si = 0, S = 0, C = 0 } = Object.fromEntries(elements);
  const rock = Fe + Mg + Si;
  const iron = rock ? Fe / rock : 0;
  const basalt = rock ? Mg / rock : 0;
  const sulphur = Math.min(1, S * 6);
  const dark = 1 - 0.8 * Math.min(1, C * 10);
  const tint = (rust, grey, yellow) => [0, 1, 2].map((i) =>
    dark * (1 + rust[i] * iron + grey[i] * basalt + yellow[i] * sulphur));
  return {
    rock: tint([0.28, -0.41, -0.64], [-0.58, -0.5, -0.4], [0.32, 0.25, -0.18]),
    soil: tint([0.29, -0.52, -0.76], [-0.4, -0.34, -0.23], [0.3, 0.26, -0.15]),
    sand: tint([0.18, -0.48, -0.83], [-0.28, -0.22, -0.12], [0.26, 0.23, -0.12]),
  };
}

export async function surfaceInfo(id) {
  const [system, body] = id.split('/worlds/');
  if (!body) return {};
  const response = await fetch(`data/${system}/system.json`);
  if (!response.ok) return {};
  const info = await response.json();
  const world = info.bodies.find((b) => b.id === body);
  return { elements: world?.composition?.elements, kelvin: info.star.temperatureK, world, info };
}

// Eight 128 square tiles cover two metres each. The first eight layers store
// linear colour gain at half scale and roughness. The rest store normal and height.
const GENERATE = /* wgsl */ `
@group(0) @binding(0) var tiles: texture_storage_2d_array<rgba8unorm, write>;
@group(0) @binding(1) var<uniform> palette: array<vec4f, 8>;

fn grain(p: vec2i, period: i32, layer: i32) -> f32 {
  let q = vec2u(p & vec2i(period - 1));
  var h = q.x * 38183u + q.y * 147163u + u32(layer) * 7919u;
  h = (h ^ (h >> 13u)) * 2654435761u;
  return f32(h ^ (h >> 16u)) / 4294967296.0;
}

fn periodic(p: vec2f, period: i32, layer: i32) -> f32 {
  let uv = p * f32(period);
  let i = vec2i(floor(uv));
  let w = smoothstep(vec2f(0), vec2f(1), fract(uv));
  return mix(mix(grain(i, period, layer), grain(i + vec2i(1,0), period, layer), w.x),
             mix(grain(i + vec2i(0,1), period, layer), grain(i + vec2i(1,1), period, layer), w.x), w.y);
}

fn relief(p: vec2f, k: i32) -> f32 {
  let a = periodic(p, 8, k);
  let b = periodic(p, 32, k);
  let c = periodic(p, 128, k);
  switch k {
    case 0: { return 0.3*a + 0.7*periodic(p * vec2f(4,1), 32, k); } // thatch
    case 1: { return 0.6*smoothstep(0.3, 0.6, b) + 0.4*c; } // litter
    case 2: { return 0.45 + 0.22*sin(6.2831853*(p.x*6.0 + p.y*3.0) + a*3.0) + 0.25*(c-0.5); }
    case 3: { return 0.45*a + 0.25*b + 0.3*c; } // soil
    case 4: { return 0.7*abs(a*2.0-1.0) + 0.2*b + 0.1*c; } // stone
    case 5: { return 0.8*smoothstep(0.2, 0.7, b) + 0.2*c; } // scree
    case 6: { return 0.35 + 0.2*a + 0.1*c; } // snow
    default: { return 0.6*a + 0.4*b; } // mud
  }
}

@compute @workgroup_size(8,8)
fn generate(@builtin(global_invocation_id) id: vec3u) {
  let step = 1.0 / vec2f(textureDimensions(tiles));
  let p = (vec2f(id.xy) + 0.5) * step;
  let k = i32(id.z);
  let h = relief(p, k);
  let dx = relief(p + vec2f(step.x,0), k) - relief(p - vec2f(step.x,0), k);
  let dz = relief(p + vec2f(0,step.y), k) - relief(p - vec2f(0,step.y), k);
  let n = normalize(vec3f(-dx, 1, -dz));
  let base = palette[k];
  textureStore(tiles, vec2i(id.xy), k, vec4f(base.rgb * (0.35 + 0.3*h), base.a + 0.14*(h-0.5)));
  textureStore(tiles, vec2i(id.xy), k+8, vec4f(n * 0.5 + 0.5, h));
}
`;

export async function buildMaterials(device, elements) {
  const { sand, soil, rock } = mineralTints(elements);
  const data = new Float32Array([
    1, 1, 1, 0.85, 1, 1, 1, 0.8, ...sand, 0.72, ...soil, 0.83,
    ...rock, 0.6, ...rock, 0.74, 1, 1, 1, 0.88, ...soil, 0.4,
  ]);
  const palette = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(palette, 0, data);
  const tiles = device.createTexture({
    size: [128, 128, 16], format: 'rgba8unorm',
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
  }).createView({ dimension: '2d-array' });
  const pipeline = await device.createComputePipelineAsync({
    layout: 'auto', compute: { module: device.createShaderModule({ code: GENERATE }), entryPoint: 'generate' },
  });
  const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [
    { binding: 0, resource: tiles }, { binding: 1, resource: { buffer: palette } },
  ] });
  const encoder = device.createCommandEncoder();
  const pass = encoder.beginComputePass();
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, group);
  pass.dispatchWorkgroups(16, 16, 8);
  pass.end();
  device.queue.submit([encoder.finish()]);
  return { tiles, palette };
}
