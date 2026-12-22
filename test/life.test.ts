import { describe, expect, it } from 'vitest';
import { makeEcosystem, YEAR } from '../viewer/sim/ecosystem.js';
import { lightAnswer, makeForest, seedOf, type Land, type Plants } from '../viewer/sim/forest.js';
import { forageNeed, miami } from '../viewer/sim/wildlife.js';

/** Level ground of one cover, with no plants on it yet or with a stand of one kind. */
function level(sizeM: number, cover: number, celsius: number, moist = 150): Land {
  const n = 64, cells = n * n;
  return { n, cellM: sizeM / n, sizeM, height: new Float32Array(cells).fill(200), cover: new Uint8Array(cells).fill(cover), moist: new Uint8Array(cells).fill(moist), temp: new Float32Array(cells).fill(celsius), wet: new Uint8Array(cells) };
}
function stand(sizeM: number, count: number, kind: number, scale: number): Plants {
  const place = new Float32Array(count * 4), look = new Uint8Array(count * 4), side = Math.ceil(Math.sqrt(count));
  for (let p = 0; p < count; p++) {
    place.set([(((p % side) + 0.5) / side - 0.5) * sizeM * 0.98, 200, ((Math.floor(p / side) + 0.5) / side - 0.5) * sizeM * 0.98, scale], p * 4);
    look[p * 4] = kind;
  }
  return { place, look, count };
}
const FOREST = 3, GRASS = 2;

describe('living world', () => {
  it('grows about as much plant matter as measured (Lieth 1975)', () => {
    // Dry matter in g per m2 a year: temperate forest about 1200, tropical rainforest about 2200, tundra about 140, savanna about 900.
    expect(miami(10, 1000)).toBeGreaterThan(1000); expect(miami(10, 1000)).toBeLessThan(1600);
    expect(miami(26, 2600)).toBeGreaterThan(2000); expect(miami(26, 2600)).toBeLessThan(2700);
    expect(miami(-10, 300)).toBeLessThan(400);
  });
  it('feeds an animal by its mass to the three quarters (Kleiber 1947)', () => {
    expect(forageNeed(420) / forageNeed(55)).toBeCloseTo((420 / 55) ** 0.75, 5);
    // A 55 kg antelope eats 1 to 2 kg of dry forage a day.
    expect(forageNeed(55)).toBeGreaterThan(1); expect(forageNeed(55)).toBeLessThan(2);
  });
  it('lets tolerant trees outgrow the others in shade and not in the open', () => {
    expect(lightAnswer(0.1, true)).toBeGreaterThan(lightAnswer(0.1, false) * 2);
    expect(lightAnswer(1, false)).toBeGreaterThan(lightAnswer(1, true));
  });
  it('replaces an old birch stand with shade tolerant broadleaf trees', () => {
    const seeds = stand(320, 700, 5, 0.6), mixed = { ...seeds, look: seeds.look.slice() };
    for (let p = 0; p < 700; p += 14) mixed.look[p * 4] = 0;
    const f = makeForest(level(320, FOREST, 9), { rainMm: 1100, swingC: 9 }, mixed, 3), share = () => { const k = f.measure().byKind; return k[0] / (k[0] + k[5]); };
    const before = share();
    for (let y = 0; y < 300; y += 2) f.step(2);
    expect(before).toBeLessThan(0.1);
    expect(share()).toBeGreaterThan(0.6);
    // A closed temperate broadleaf forest carries a leaf area of about 3 to 6 on good soil. The model runs a little open.
    expect(f.measure().leafArea).toBeGreaterThan(1.5); expect(f.measure().leafArea).toBeLessThan(7);
  }, 30000);
  it('thins a crowded young stand as it grows', () => {
    const f = makeForest(level(240, FOREST, 3), { rainMm: 600, swingC: 14 }, stand(240, 2400, 1, 0.25), 5);
    const young = f.measure();
    for (let y = 0; y < 80; y++) f.step(1);
    const old = f.measure();
    expect(old.tallestM).toBeGreaterThan(young.tallestM * 1.5);
    let grown = 0;
    for (let p = 0; p < f.count; p++) if (f.T.age[p] > 60 && f.T.kind[p] === 1) grown++;
    expect(grown).toBeLessThan(2400 * 0.75);
  }, 30000);
  const savanna = () => makeEcosystem({ land: level(1600, GRASS, 25, 110), setting: { rainMm: 740, tempC: 25, swingC: 3, seabed: 0 }, plants: stand(1600, 500, 4, 0.7), latDeg: 10, seed: seedOf('savanna') });
  it('keeps grazers in a savanna within the range seen in Africa, and burns it every few years', () => {
    const w = savanna();
    w.advance(40 * YEAR, 5);
    // East African savannas at 700 mm of rain carry 1 to 15 t of grazers per km2 (Coe, Cumming and Phillipson 1976).
    const last = w.years.slice(-25), tonnes = last.map((y) => (y.animals[0] * y.massKg[0] + y.animals[1] * y.massKg[1]) / 1000 / w.wildlife!.km2);
    const mean = tonnes.reduce((a, b) => a + b, 0) / tonnes.length;
    expect(mean).toBeGreaterThan(0.3); expect(mean).toBeLessThan(15);
    const share = w.burntHa / 256 / w.year;
    expect(1 / share).toBeGreaterThan(2); expect(1 / share).toBeLessThan(40);
  }, 60000);
  it('lives through the same years from the same seed', () => {
    const run = () => { const w = savanna(); w.advance(6 * YEAR, 5); return JSON.stringify([w.measure(), w.years, w.log]); };
    expect(run()).toBe(run());
  }, 60000);
});
