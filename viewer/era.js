// Lays the planet's deep past over the globe: the biomes, ice and sea level of an earlier age.
// The past is worked out in the browser from the baked maps, by sim/deeptime.js.
import { LAND } from './data.js';
import { deepHistory } from './sim/deeptime.js';

const ICE = 1, SEA = 0;

export function createEra(device) {
  const cube = (side, format) => device.createTexture({ size: [side, side, 6], format, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  const era = { history: null, colour: cube(1, 'rgba8unorm-srgb'), ice: cube(1, 'r8unorm'), seaDrop: 0, cooling: 0, now: null };
  let shown = null, colours = null, sheets = null;

  era.clear = () => { era.history = null; era.now = null; era.seaDrop = 0; era.cooling = 0; shown = null; const blank = new Uint8Array(24); device.queue.writeTexture({ texture: era.colour }, blank.slice(0, 4), { bytesPerRow: 4 }, [1, 1, 1]); };
  /** Works out the past. The textures change size, so whoever draws must bind them again. */
  era.load = (maps, n, recipe, years) => {
    era.history = deepHistory(maps, n, { radiusKm: recipe.radiusKm, years });
    const s = era.history.side;
    era.colour = cube(s, 'rgba8unorm-srgb'); era.ice = cube(s, 'r8unorm');
    colours = new Uint8Array(s * s * 4); sheets = new Uint8Array(s * s); shown = null;
  };
  /** Shows the planet this many years ago, between the two nearest thousand-year steps. */
  era.show = (ago) => {
    const h = era.history;
    if (!h) return;
    const at = Math.max(0, Math.min(h.frames.length - 1, h.frames.length - 1 - ago / 1000)), f0 = Math.floor(at), f1 = Math.min(h.frames.length - 1, f0 + 1), t = at - f0;
    if (shown === at) return;
    shown = at;
    const a = h.frames[f0], b = h.frames[f1], mix = (x, y) => x + (y - x) * t;
    era.seaDrop = mix(a.seaDrop, b.seaDrop); era.cooling = mix(a.cooling, b.cooling);
    era.now = { ago, seaDrop: era.seaDrop, cooling: era.cooling, iceShare: mix(a.iceShare, b.iceShare) };
    const s = h.side, cells = 6 * s * s;
    for (let face = 0; face < 6; face++) {
      for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) {
        const c = face * s * s + j * s + i, p = (s - 1 - j) * s + i, o = p * 4, now = h.today[c];
        const k0 = h.biome[f0 * cells + c], k1 = h.biome[f1 * cells + c];
        // Under the sea, keep the colour of what would grow there, for when the shelf falls dry.
        const under = now === SEA, show = (k) => (k === ICE || k === SEA ? (under ? 2 : now) : k), A = LAND[show(k0)], B = LAND[show(k1)];
        for (let q = 0; q < 3; q++) colours[o + q] = mix(A[q], B[q]);
        colours[o + 3] = under ? 255 : 255 * mix(show(k0) !== now ? 1 : 0, show(k1) !== now ? 1 : 0);
        const always = now === ICE;
        sheets[p] = always ? 0 : 255 * mix(Math.min(1, h.sheet[f0 * cells + c] / 12), Math.min(1, h.sheet[f1 * cells + c] / 12));
      }
      device.queue.writeTexture({ texture: era.colour, origin: [0, 0, face] }, colours, { bytesPerRow: s * 4, rowsPerImage: s }, [s, s, 1]);
      device.queue.writeTexture({ texture: era.ice, origin: [0, 0, face] }, sheets, { bytesPerRow: s, rowsPerImage: s }, [s, s, 1]);
    }
  };
  return era;
}
