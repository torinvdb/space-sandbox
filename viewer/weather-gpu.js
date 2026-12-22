// The simulated global weather as textures for the planet view.
import { toHalfArray } from './half.js';
import { MAX_CYCLONES, NX, NY, STEP_HOURS } from './sim/globalweather.js';

/**
 * Six layers: the amounts of low cloud, tall cloud, ice veil and rain for the last
 * two hours, then two copies of the cloud texture coordinates for those hours.
 */
export function createWeatherTextures(device, weather) {
  const texture = device.createTexture({ size: [NX, NY, 6], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  const packed = new Float32Array(NX * NY * 4);
  let newest = 0, before = [];
  const put = (layer) => device.queue.writeTexture({ texture, origin: [0, 0, layer] }, toHalfArray(packed), { bytesPerRow: NX * 8, rowsPerImage: NY }, [NX, NY, 1]);
  function upload(slot) {
    const { low, deep, veil, rain } = weather.fields;
    for (let c = 0; c < NX * NY; c++) { packed[c * 4] = low[c]; packed[c * 4 + 1] = deep[c]; packed[c * 4 + 2] = veil[c]; packed[c * 4 + 3] = rain[c]; }
    put(slot);
    weather.grid.forEach((g, k) => {
      for (let c = 0; c < NX * NY; c++) { packed[c * 4] = g[c * 3]; packed[c * 4 + 1] = g[c * 3 + 1]; packed[c * 4 + 2] = g[c * 3 + 2]; }
      put(2 + k * 2 + slot);
    });
  }
  upload(0); upload(1);
  return {
    texture,
    get newest() { return newest; },
    /** Steps the weather up to an hour. most limits the steps in one call; it returns how far between the last two steps the hour falls. */
    advance(hour, most = Infinity) {
      for (let k = 0; weather.state.hour < hour && k < most; k++) {
        before = weather.cyclones.map((s) => ({ ...s }));
        weather.step();
        newest = 1 - newest;
        // Only the last two hours are ever shown.
        if (hour - weather.state.hour < 2 * STEP_HOURS || k === most - 1) upload(newest);
      }
      return Math.min(1, Math.max(0, 1 - (weather.state.hour - hour) / STEP_HOURS));
    },
    /** Cyclones as pairs of vec4 for the shader, part way between the last two steps. */
    storms(f) {
      const out = new Float32Array(MAX_CYCLONES * 8);
      weather.cyclones.slice(0, MAX_CYCLONES).forEach((s, i) => {
        const p = before.find((b) => b.id === s.id) ?? s;
        const lat = p.lat + (s.lat - p.lat) * f;
        let turn = s.lon - p.lon; turn -= Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
        const lon = p.lon + turn * f, wind = p.wind + (s.wind - p.wind) * f;
        const strength = Math.min(1, Math.max(0, (wind - 9) / 26));
        out.set([
          Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon), s.radius * 1.15,
          strength, s.spinAngle + (s.age + f) * wind * 0.004, s.side, 0,
        ], i * 8);
      });
      return out;
    },
  };
}
