import { describe, expect, it } from 'vitest';
import { LIP, lipShape, SECOND, seawardOf, shoreMap, swellWay, waveNumber, waveShape } from '../viewer/sim/shore.js';

const n = 160, cell = 10, TAU = 2 * Math.PI;
/** A straight beach that faces west and falls 1 in 60. The first `flat` metres of the patch are deep. */
const beach = (c: number) => Math.max(0, (1300 - (c % n) * cell) / 60);

describe('a swell coming ashore', () => {
  it('has the wave number of linear theory in deep and in shallow water', () => {
    expect(waveNumber(60, 200)).toBeCloseTo(TAU / 60, 6);
    const shallow = TAU / 60 / Math.sqrt((TAU / 60) * 0.3);
    expect(waveNumber(60, 0.3) / shallow).toBeCloseTo(1, 1);
    // The relation itself, in between.
    const k = waveNumber(60, 6);
    expect(k * Math.tanh(k * 6)).toBeCloseTo(TAU / 60, 5);
  });

  it('turns its crests toward the shore as Snell\'s law says', () => {
    const angle = 0.6, map = shoreMap(n, cell, beach, { dir: [Math.cos(angle), Math.sin(angle)], length: 60 })!;
    const at = (i: number) => { const q = ((n >> 1) * n + i) * 4; return Math.atan2(map.slope[q + 1], map.slope[q]); };
    const deep = TAU / 60;
    for (const i of [90, 110, 120]) {
      const wanted = Math.asin((deep * Math.sin(angle)) / waveNumber(60, beach(i)));
      expect(Math.abs(at(i) - wanted)).toBeLessThan(0.09);
    }
    expect(at(125)).toBeLessThan(0.45 * angle);
  });

  it('stands up over the slope, then breaks at about 0.78 of the depth', () => {
    const top = (d: number) => waveShape(0, 1.2, d, 60);
    expect(top(3).height).toBeGreaterThan(top(8).height);
    expect(top(8).broken).toBe(0);
    let at = 8;
    while (at > 0.2 && top(at).broken < 0.5) at -= 0.02;
    expect(top(at).height / at).toBeGreaterThan(0.65);
    expect(top(at).height / at).toBeLessThan(0.85);
    expect(top(at / 3).broken).toBe(1);
    expect(top(at / 3).height).toBeLessThan(0.55 * (at / 3));
  });

  it('leans forward, keeps its water and joins up at the troughs', () => {
    for (const d of [10, 3, 1.4, 0.7]) {
      let sum = 0;
      for (let i = 0; i < 400; i++) sum += waveShape((i / 400) * TAU, 1.2, d, 60).lift;
      expect(Math.abs(sum / 400)).toBeLessThan(0.12 * waveShape(0, 1.2, d, 60).height);
      const w = waveShape(0.4, 1.2, d, 60), e = 1e-4, step = (waveShape(0.4 + e, 1.2, d, 60).lift - waveShape(0.4 - e, 1.2, d, 60).lift) / (2 * e);
      expect(w.rate).toBeCloseTo(step, 3);
    }
    const steep = waveShape(0.6, 1.2, 1.4, 60).lift, back = waveShape(-0.6, 1.2, 1.4, 60).lift;
    expect(steep).toBeLessThan(back);
  });

  it('leaves calm water in the lee of an island, and fills in farther on', () => {
    const island = (c: number) => (Math.hypot((c % n) - 60, Math.floor(c / n) - 80) < 14 ? 0 : 30);
    const map = shoreMap(n, cell, island, { dir: [1, 0], length: 60 })!, reach = (i: number, j: number) => map.phase[(j * n + i) * 4 + 2];
    expect(reach(30, 80)).toBeGreaterThan(0.95);
    expect(reach(78, 80)).toBeLessThan(0.35);
    expect(reach(150, 80)).toBeGreaterThan(reach(78, 80));
    expect(shoreMap(n, cell, () => 0, { dir: [1, 0], length: 60 })).toBeNull();
  });

  it('never runs off the land', () => {
    const seaward = seawardOf(n, (c: number) => beach(c) > 0);
    expect(seaward[0]).toBeLessThan(0);
    for (let a = 0; a < TAU; a += 0.3) expect(swellWay([Math.cos(a), Math.sin(a)], seaward)[0]).toBeGreaterThan(0.6);
    expect(SECOND.length).toBeLessThan(1);
  });

  it('throws a lip that curls over an open tube and lands in the trough', () => {
    const height = 2, over = LIP.from + LIP.fall, crest = height * 0.7;
    // The surface ahead of the crest, each point carried forward and down by the lip.
    const line = Array.from({ length: 200 }, (_, i) => { const ahead = i * 0.015, l = lipShape(ahead, over, height); return { ahead, x: ahead + l.reach, y: l.lift }; });
    const tip = line.reduce((a, b) => (b.x > a.x ? b : a));
    // It hangs over: further along the surface the water is behind the tip.
    expect(line.some((p, i) => i > line.indexOf(tip) && p.x < tip.x - 0.2 * height)).toBe(true);
    expect(tip.x).toBeGreaterThan(height);
    expect(Math.min(...line.map((p) => p.y))).toBeLessThan(-crest);
    // Falling freely, the tip drops as the square of how far it has come.
    const half = lipShape(LIP.root * height, LIP.from + LIP.fall / 2, height), full = lipShape(LIP.root * height, over, height);
    expect(half.reach / full.reach).toBeCloseTo(0.5, 5);
    expect((half.lift - half.reach * 0.25) / (full.lift - full.reach * 0.25)).toBeCloseTo(0.25, 5);
    // None before the wave is steep enough, and none once it is all foam.
    expect(lipShape(0.5, LIP.from - 0.01, height).reach).toBe(0);
    expect(lipShape(0.5, LIP.gone + 0.01, height).reach).toBe(0);
  });

  it('gives the slope of the lip as it is drawn', () => {
    for (const over of [1, 1.1, 1.3]) for (const ahead of [0.1, 0.5, 0.9, 1.4]) {
      const h = 1e-4, a = lipShape(ahead - h, over, 2), b = lipShape(ahead + h, over, 2), at = lipShape(ahead, over, 2);
      expect((b.reach - a.reach) / (2 * h)).toBeCloseTo(at.reachRate, 3);
      expect((b.lift - a.lift) / (2 * h)).toBeCloseTo(at.liftRate, 3);
    }
  });
});
