// The air tables of sim/air.js on the graphics card, and the shader code that reads them.
import { MULTI, TRANSMIT_H, TRANSMIT_W, airTables, scaleAir } from './sim/air.js';
import { toHalfArray } from './half.js';

export const AIR_FLOATS = 32;

// Expects uniform `air`, textures `transmitTex`, `multiTex` and `skyLightTex`, a clamping sampler
// `smp` and PI. Heights are in planet radii above the ground.
export const AIR_WGSL = /* wgsl */ `
struct Air {
  rayleigh: vec4f,    // scattering at the ground, scale height
  mieScatter: vec4f,  // dust and haze: scattering, scale height
  mieExtinct: vec4f,  // scattering and absorption, how much taller than life the air is drawn
  forward: vec4f,     // how strongly dust scatters forward, by colour
  ozone: vec4f,       // absorption, height of the layer
  top: vec4f,         // top of the air, half width of the ozone layer
};
fn airStretch() -> f32 { return air.mieExtinct.w; }
fn airDensities(h: f32) -> vec3f {
  return vec3f(exp(-h / air.rayleigh.w), exp(-h / air.mieScatter.w), max(0.0, 1.0 - abs(h - air.ozone.w) / max(air.top.y, 1e-9)));
}
// Share of sunlight that reaches height h when the sun's direction makes cosine mu with straight up.
fn sunTransmit(h0: f32, mu: f32) -> vec3f {
  let top = air.top.x; let h = clamp(h0, 0.0, top);
  let r = 1.0 + h; let rho = sqrt(h * (2.0 + h)); let H = sqrt(top * (2.0 + top));
  // The ground hides the sun over the width of its disc.
  let seen = smoothstep(-0.0046, 0.0046, mu + rho / r);
  if (seen <= 0.0) { return vec3f(0.0); }
  let m = max(mu, -rho / r);
  let d = -r * m + sqrt(max((top - h) * (2.0 + top + h) + r * r * m * m, 0.0));
  let dMin = top - h;
  let x = (d - dMin) / max(rho + H - dMin, 1e-9);
  let uv = vec2f(0.5 + clamp(x, 0.0, 1.0) * ${TRANSMIT_W - 1}.0, 0.5 + clamp(rho / H, 0.0, 1.0) * ${TRANSMIT_H - 1}.0) / vec2f(${TRANSMIT_W}.0, ${TRANSMIT_H}.0);
  return textureSampleLevel(transmitTex, smp, uv, 0.0).rgb * seen;
}
// Light that arrives after two or more bounces, for a sun of strength 1.
fn multiScatter(h: f32, mu: f32) -> vec3f {
  let uv = vec2f((0.5 + clamp(mu * 0.5 + 0.5, 0.0, 1.0) * ${MULTI - 1}.0) / ${MULTI}.0, sqrt(clamp(h / air.top.x, 0.0, 1.0)));
  return textureSampleLevel(multiTex, smp, uv, 0.0).rgb;
}
// Brightness of a white surface lit by the whole sky at height h, for a sun of strength 1.
fn skyGlow(h: f32, mu: f32) -> vec3f {
  let x = (0.5 + clamp(mu * 0.5 + 0.5, 0.0, 1.0) * ${MULTI - 1}.0) / ${MULTI}.0;
  // Higher up there is less sky overhead, and more light comes from below.
  return textureSampleLevel(skyLightTex, smp, vec2f(x, 0.5), 0.0).rgb * mix(0.5, 1.0, exp(-h / air.rayleigh.w));
}
fn phaseHG(mu: f32, g: f32) -> f32 {
  return (1.0 - g * g) / (4.0 * PI * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
}
fn miePhase(mu: f32) -> vec3f {
  let g = air.forward.rgb;
  return 3.0 / (8.0 * PI) * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, vec3f(1.5)));
}
`;

/** Holds the uniform and the tables. set() works them out again for new air. */
export function createAirTables(device) {
  const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST;
  const transmit = device.createTexture({ size: [TRANSMIT_W, TRANSMIT_H], format: 'rgba16float', usage });
  const multi = device.createTexture({ size: [MULTI, MULTI], format: 'rgba16float', usage });
  const sky = device.createTexture({ size: [MULTI, 1], format: 'rgba16float', usage });
  const buffer = device.createBuffer({ size: AIR_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let key = '';
  const it = {
    transmit, multi, sky, buffer, scaled: null, tables: null,
    /** air: from airOf. stretch: how much taller to draw it. density: 1 is as given. */
    set(air, stretch = 1, density = 1) {
      const wanted = JSON.stringify([air, stretch, density]);
      if (!air || wanted === key) return false;
      key = wanted;
      const a = it.scaled = scaleAir(air, stretch, density);
      const t = it.tables = airTables(a);
      device.queue.writeTexture({ texture: transmit }, toHalfArray(t.transmit), { bytesPerRow: TRANSMIT_W * 8 }, [TRANSMIT_W, TRANSMIT_H]);
      device.queue.writeTexture({ texture: multi }, toHalfArray(t.multi), { bytesPerRow: MULTI * 8 }, [MULTI, MULTI]);
      device.queue.writeTexture({ texture: sky }, toHalfArray(t.sky), { bytesPerRow: MULTI * 8 }, [MULTI, 1]);
      device.queue.writeBuffer(buffer, 0, new Float32Array([
        ...a.rayleigh, a.height, ...a.mieScatter, a.mieHeight, ...a.mieExtinct, stretch, ...a.g, 0,
        ...a.ozone, a.ozoneCentre, a.top, a.ozoneWidth, 0, 0,
      ]));
      return true;
    },
  };
  return it;
}
