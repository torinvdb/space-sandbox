// Planting a patch by ecological rules.
//
// Each layer (trees, undergrowth, boulders, reeds) is a jittered grid: one
// candidate per grid square, kept or dropped by a chance that depends on the
// ground under it. This gives even spacing without overlaps, and the chance
// carries the ecology: forests thin on dry ridges and steep ground, trees
// follow water into grassland, the tree line follows summer warmth, and a
// slow noise opens glades and gathers clumps.

import { hash3 } from './hash.ts';
import { fbm, smoothstep } from './noise.ts';

export const PLANT_KINDS = [
  'broadleaf tree', 'conifer', 'tropical tree', 'palm', 'flat-top tree', 'birch', 'dead tree',
  'shrub', 'dry shrub', 'cactus', 'fern', 'boulder', 'reeds', 'heath', 'tussock',
  // Drawn by the viewer around the eye, never stored.
  'grass', 'far grass', 'flowers',
  // Sea life.
  'kelp', 'coral', 'seagrass', 'sea fan',
] as const;

export interface Plants {
  count: number;
  /** x (east), y (up), z (south) in metres from the patch centre, then scale. Four numbers per plant. */
  place: Float32Array;
  /** Kind, variant 0 to 3, turn 0 to 255, tint 0 to 255. Four bytes per plant. */
  look: Uint8Array;
  byKind: number[];
}

export interface ScatterInput {
  n: number; cellM: number; sizeM: number; seed: number;
  h: Float64Array; slope: Float32Array; moist: Uint8Array; cover: Uint8Array; temp: Int16Array; wdist: Uint8Array;
  swingC: number; rainMm: number; hasAir: boolean;
  /** Open sand with nothing growing on it, as in a sand sea. */
  bareSand?: boolean;
  /** Water depth over each cell in metres, 0 where dry. */
  depth?: Float32Array;
  /** Index into SEABEDS for the sea floor here. */
  seabed?: number;
  /** An open coast, where waves break. */
  surf?: boolean;
  classify: (t: number, sw: number, mm: number, hasAir: boolean) => number;
}

export function scatterPlants(s: ScatterInput): Plants {
  const { n, cellM, sizeM, seed, h } = s;
  let cap = 1 << 16, count = 0;
  let place = new Float32Array(cap * 4), look = new Uint8Array(cap * 4);
  const byKind = new Array<number>(PLANT_KINDS.length).fill(0);
  const add = (x: number, z: number, y: number, scale: number, kind: number, r: number) => {
    if (count === cap) {
      cap *= 2;
      const p = new Float32Array(cap * 4); p.set(place); place = p;
      const l = new Uint8Array(cap * 4); l.set(look); look = l;
    }
    place[count * 4] = x; place[count * 4 + 1] = y; place[count * 4 + 2] = z; place[count * 4 + 3] = scale;
    look[count * 4] = kind; look[count * 4 + 1] = r & 3; look[count * 4 + 2] = (r >>> 8) & 255; look[count * 4 + 3] = (r >>> 16) & 255;
    count++; byKind[kind]++;
  };
  const rnd = (layer: number, gi: number, gj: number, ch: number) => hash3(seed + layer * 977, gi, gj, ch) / 4294967296;
  const heightAt = (fx: number, fy: number): number => {
    const x = Math.min(n - 1.001, Math.max(0, fx - 0.5)), y = Math.min(n - 1.001, Math.max(0, fy - 0.5));
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j;
    const a = h[j * n + i], b = h[j * n + i + 1], c = h[(j + 1) * n + i], d = h[(j + 1) * n + i + 1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };

  // glade() says how open the woods are at a spot. It is slow, so it is read only where it matters.
  const layer = (id: number, spacing: number, pick: (c: number, kind: number, m: number, t: number, glade: () => number, r: number) => number) => {
    const g = Math.floor(sizeM / spacing);
    for (let gj = 0; gj < g; gj++) for (let gi = 0; gi < g; gi++) {
      const px = (gi + 0.15 + 0.7 * rnd(id, gi, gj, 0)) * spacing, py = (gj + 0.15 + 0.7 * rnd(id, gi, gj, 1)) * spacing;
      const fx = px / cellM, fy = py / cellM;
      const ci = Math.min(n - 1, Math.floor(fx)), cj = Math.min(n - 1, Math.floor(fy));
      if (ci < 2 || cj < 2 || ci > n - 3 || cj > n - 3) continue;
      const c = cj * n + ci;
      const m = s.moist[c] / 255, t = s.temp[c] / 100;
      const kind = s.classify(t, s.swingC, s.rainMm * (0.85 + 0.5 * m), s.hasAir);
      const glade = () => fbm(seed + 71, px * 0.011, py * 0.011, id * 3.1, 3);
      const chosen = pick(c, kind, m, t, glade, rnd(id, gi, gj, 2));
      if (chosen < 0) continue;
      const r = hash3(seed + id * 977, gi, gj, 3);
      const big = rnd(id, gi, gj, 4);
      let scale = 0.62 + 0.76 * big * (0.4 + 0.6 * big);
      if (chosen < 7) scale *= 0.7 + 0.45 * m;
      if (chosen === 11) scale = 0.25 + 2.6 * big * big * big;
      // Kelp grows until it reaches the surface and lies along it. Young plants are still on their way up.
      if (chosen === 18) scale = Math.min(2.2, ((s.depth?.[c] ?? 10) / 9) * (big < 0.25 ? 0.3 + 2 * big : 0.86 + 0.22 * big));
      if (chosen === 19 || chosen === 21) scale *= 1.8;
      // x east, z south: the map's row axis runs north, so z flips.
      add(px - sizeM * 0.5, sizeM * 0.5 - py, heightAt(fx, fy), scale, chosen, r);
    }
  };

  if (s.hasAir) {
    // Trees.
    layer(1, 3.6, (c, kind, m, t, glade, r) => {
      const cv = s.cover[c];
      if (cv === 0 || cv === 5 || cv === 6 || cv === 7 || cv === 13 || cv === 8 || cv === 10 || cv === 1 && s.bareSand) return -1;
      const steep = 1 - smoothstep(0.45, 0.8, s.slope[c]);
      const summer = smoothstep(9.5, 12.5, t + s.swingC);
      const riparian = smoothstep(0.62, 0.85, m);
      let chance = 0;
      if (kind === 4) chance = 0.36 * (0.3 + 0.7 * smoothstep(-0.3, 0.2, glade())) * smoothstep(0.18, 0.4, m);
      else if (kind === 3) chance = 0.4 * (0.25 + 0.75 * smoothstep(-0.3, 0.25, glade()));
      else if (kind === 8) chance = 0.4 * (0.5 + 0.5 * smoothstep(-0.45, 0.1, glade()));
      else if (kind === 7) chance = 0.004 + 0.012 * smoothstep(0.1, 0.4, glade()) + 0.1 * riparian;
      else if (kind === 5) chance = 0.0015 + 0.02 * smoothstep(0.25, 0.5, glade()) * m + 0.16 * riparian;
      else if (kind === 10) chance = 0.09 * riparian;
      else if (kind === 6) chance = 0.05 * smoothstep(0.75, 0.92, m);
      if (cv === 1) chance *= kind === 8 || kind === 7 ? 0.25 : 0;
      chance *= steep * summer;
      if (r >= chance) return -1;
      const q = r / chance;
      if (cv === 1) return 3;
      if (kind === 4) return q < 0.03 ? 6 : q < 0.6 - 0.2 * smoothstep(8, 3, t) ? 0 : q < 0.8 ? 5 : 1;
      if (kind === 3) return q < 0.05 ? 6 : q < 0.8 ? 1 : 5;
      if (kind === 8) return q < 0.55 ? 2 : q < 0.72 + 0.15 * riparian ? 3 : 0;
      if (kind === 7) return q < 0.08 ? 6 : q < 0.9 ? 4 : 3;
      if (kind === 6) return 3;
      return q < 0.55 ? 0 : 5;
    });
    // Undergrowth.
    layer(2, 2.3, (c, kind, m, t, glade, r) => {
      const cv = s.cover[c];
      if (cv === 0 || cv === 5 || cv === 7 || cv === 13 || cv === 8 || cv === 10 || cv === 1 && (kind !== 6 || s.bareSand)) return -1;
      const steep = 1 - smoothstep(0.6, 1.0, s.slope[c]);
      const options: [number, number][] =
        kind === 8 ? [[10, 0.26 * smoothstep(0.35, 0.6, m)], [7, 0.1]] :
        kind === 4 ? [[10, 0.13 * smoothstep(0.4, 0.7, m)], [7, 0.07]] :
        kind === 3 ? [[13, 0.1], [7, 0.04], [10, 0.04 * smoothstep(0.5, 0.8, m)]] :
        kind === 5 ? [[7, 0.004 + 0.05 * smoothstep(0.55, 0.8, m)], [14, 0.035]] :
        kind === 10 ? [[8, 0.045 * (0.4 + 0.6 * smoothstep(-0.2, 0.3, glade()))], [14, 0.07]] :
        kind === 7 ? [[8, 0.02], [14, 0.09], [7, 0.02 * m]] :
        kind === 6 ? [[8, 0.012 + 0.03 * smoothstep(0.1, 0.5, glade()) * m], [9, t > 15 ? 0.004 : 0]] :
        kind === 2 ? [[13, 0.13 * (0.4 + 0.6 * smoothstep(-0.2, 0.3, glade()))], [14, 0.06]] : [];
      let at = r / steep;
      for (const [plant, chance] of options) { if (at < chance) return plant; at -= chance; }
      return -1;
    });
    // Reeds at the water's edge.
    layer(4, 1.7, (c, kind, _m, t, glade, r) => {
      if (t < 3 || kind === 6 || kind === 1) return -1;
      const cv = s.cover[c];
      // Reeds stand in still, fresh water, not in surf.
      if (s.surf && cv !== 8) return -1;
      const edge = cv === 8 || (cv === 0 && s.wdist[c] === 0 && (s.cover[c + 1] !== 0 || s.cover[c - 1] !== 0 || s.cover[c + n] !== 0 || s.cover[c - n] !== 0));
      return edge && r < 0.55 * smoothstep(-0.25, 0.1, glade()) ? 12 : -1;
    });
  }
  // Sea life on the floor: coral heads and sea fans on reefs, kelp in cool water,
  // a little coral on warm shelves. Seagrass is drawn by the viewer near the eye.
  const depth = s.depth, bed = s.seabed ?? 0;
  if (depth && bed >= 2 && bed <= 5) {
    layer(5, 4.5, (c, _kind, _m, t, glade, r) => {
      const d = depth[c];
      if (d < 1.4) return -1;
      if (bed === 3) {
        // Coral needs firm ground above the drifting sand, so it covers what stands higher than the floor round it.
        const live = smoothstep(0.1, 0.9, proudAt(s.h, n, c, Math.max(1, Math.round(17 / s.cellM))));
        const chance = (0.45 + 0.4 * smoothstep(-0.25, 0.25, glade())) * smoothstep(1.4, 2.4, d) * (1 - smoothstep(26, 46, d)) * live;
        if (r >= chance) return -1;
        return d > 5 && r < chance * 0.18 ? 21 : 19;
      }
      if (bed === 4) {
        const chance = 0.9 * smoothstep(1.5, 5, d) * (1 - smoothstep(25, 40, d)) * (0.12 + 0.88 * smoothstep(-0.25, 0.1, glade()));
        return r < chance ? 18 : -1;
      }
      const warm = t >= 20 ? 1 : 0;
      return r < 0.035 * warm * smoothstep(1, 3, d) ? 19 : -1;
    });
  }

  // Boulders, on any world, and on the sea floor where kelp holds on.
  layer(3, 7, (c, kind, _m, _t, glade, r) => {
    const cv = s.cover[c];
    if (cv === 0 && !(depth && bed === 4 && depth[c] > 1)) return -1;
    let chance = 0.006 + 0.3 * smoothstep(0.5, 0.95, s.slope[c]) + (cv === 6 ? 0.18 : 0);
    if (kind === 2 || kind === 1) chance += 0.03;
    if (kind === 9 || kind === 6) chance += 0.05 * smoothstep(-0.1, 0.4, glade());
    return r < chance ? 11 : -1;
  });

  return { count, place: place.slice(0, count * 4), look: look.slice(0, count * 4), byKind };
}

/** How far a cell stands above the mean of eight points `reach` cells away, in metres. */
function proudAt(h: ArrayLike<number>, n: number, c: number, reach: number): number {
  const x = c % n, y = Math.floor(c / n), near = Math.max(1, Math.round(reach * 0.7)), at = (a: number, b: number) => h[Math.min(n - 1, Math.max(0, y + b)) * n + Math.min(n - 1, Math.max(0, x + a))];
  return h[c] - (at(reach, 0) + at(-reach, 0) + at(0, reach) + at(0, -reach) + at(near, near) + at(-near, near) + at(near, -near) + at(-near, -near)) / 8;
}
