import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildBeast } from '../viewer/beasts.js';
import { ANIMALS, TRAITS, animal, cross, evolve, express, fitness, massOf, mutate, randomCreature, readGenome, roleOf, speedOf } from '../viewer/sim/genome.js';

const CLI = join(import.meta.dirname, '..', 'src', 'cli.ts');
function cli(args: string[], cwd: string) {
  const run = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });
  return { code: run.status, out: run.stdout ? JSON.parse(run.stdout) : null, err: run.stderr ? JSON.parse(run.stderr) : null };
}
const folder = () => mkdtempSync(join(tmpdir(), 'creature-'));

describe('creature traits', () => {
  it('weighs the known animals as much as adults weigh in the wild', () => {
    // Field weights in kg, smallest female to largest male.
    const range: Record<string, [number, number]> = {
      'red deer': [100, 240], giraffe: [700, 1930], zebra: [220, 450], bison: [360, 1270], rhinoceros: [1400, 3600], wolf: [23, 80], lion: [110, 250], cheetah: [21, 65], ostrich: [90, 160], dolphin: [130, 650],
    };
    for (const [name, [low, high]] of Object.entries(range)) {
      const kg = massOf(animal(name));
      expect(kg, name).toBeGreaterThan(low);
      expect(kg, name).toBeLessThan(high);
    }
  });
  it('runs a cheetah faster than anything else on land, at 90 to 115 km/h', () => {
    const fast = speedOf(animal('cheetah')) * 3.6;
    expect(fast).toBeGreaterThan(90);
    expect(fast).toBeLessThan(115);
    for (const name of Object.keys(ANIMALS)) if (name !== 'cheetah') expect(speedOf(animal(name)) * 3.6, name).toBeLessThan(fast);
  });
  it('gives the same creature for the same seed and another for another', () => {
    expect(randomCreature(7, { wild: 0.6 })).toEqual(randomCreature(7, { wild: 0.6 }));
    expect(randomCreature(7, { wild: 0.6 })).not.toEqual(randomCreature(8, { wild: 0.6 }));
  });
  it('keeps every trait in its range through chance, breeding and change', () => {
    let state = 1;
    const r = () => { state = (state * 48271) % 2147483647; return state / 2147483647; };
    for (let seed = 1; seed <= 40; seed++) {
      const child = mutate(cross(randomCreature(seed, { wild: 1 }), randomCreature(seed + 100, { wild: 1 }), r), r, 0.5, 0.5);
      for (const [key, t] of Object.entries(TRAITS)) {
        if (t.range) { expect(child[key], key).toBeGreaterThanOrEqual(t.range[0]); expect(child[key], key).toBeLessThanOrEqual(t.range[1]); }
        if (t.choices) expect(t.choices, key).toContain(child[key]);
      }
      expect(readGenome(JSON.parse(JSON.stringify(child)))).toEqual(child);
    }
  });
  it('draws only creatures it can read back', () => {
    for (let seed = 1; seed <= 3000; seed++) {
      const saved = JSON.parse(JSON.stringify(randomCreature(seed, { wild: (seed % 5) / 4 })));
      expect(readGenome(saved), `seed ${seed}`).toEqual(saved);
    }
  });
  it('evolves toward what the world asks for', () => {
    const world = { gravity: 9.8, tempC: 12, air: 1.2, light: 1, plants: 0.6, trees: 5 };
    for (const seed of [1, 2, 4]) {
      const start = randomCreature(seed, { wild: 0.6 }), end = evolve(start, world, { generations: 20, seed });
      expect(end.fit).toBeGreaterThan(fitness(start, world).fit);
      expect(end.creature).toEqual(evolve(start, world, { generations: 20, seed }).creature);
    }
  });
  it('asks for stouter legs where gravity is stronger', () => {
    const deer = animal('red deer');
    expect(fitness(deer, { gravity: 25 }).fit).toBeLessThan(fitness(deer, { gravity: 9.8 }).fit);
  });
  it('finds the part each animal is made for', () => {
    expect(['red deer', 'rhinoceros', 'wolf', 'pterosaur', 'shark'].map((n) => roleOf(animal(n)))).toEqual(['grazer', 'heavy', 'hunter', 'flyer', 'swimmer']);
  });
  it('builds a sound body for any creature, every corner with a direction to face', () => {
    const all = [...Object.keys(ANIMALS).map(animal), ...Array.from({ length: 24 }, (_, i) => randomCreature(i + 1, { wild: 1 }))];
    for (const g of all) {
      const v = buildBeast(express(g), 2);
      expect(v.length % 42, g.name).toBe(0);
      expect(v.every(Number.isFinite), g.name).toBe(true);
      let blind = 0;
      for (let i = 0; i < v.length; i += 14) if (Math.hypot(v[i + 3], v[i + 4], v[i + 5]) < 0.5) blind++;
      expect(blind, g.name).toBe(0);
    }
  }, 60000);
});

describe('the creature command', () => {
  it('makes, changes and saves a creature, and exports glTF binary (.glb)', () => {
    const cwd = folder(), made = cli(['creature', '--like', 'wolf', '--set', 'leg=1.4', '--out', 'long.json', '--glb', 'wolf.glb'], cwd);
    expect(made.code).toBe(0);
    expect(made.out.creature.leg).toBe(1.4);
    expect(JSON.parse(readFileSync(join(cwd, 'long.json'), 'utf8')).leg).toBe(1.4);
    expect(cli(['creature', 'long.json'], cwd).out.creature).toEqual(made.out.creature);
    const glb = readFileSync(join(cwd, 'wolf.glb'));
    const view = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
    expect(view.getUint32(0, true)).toBe(0x46546c67); // "glTF"
    expect(view.getUint32(4, true)).toBe(2);
    expect(view.getUint32(8, true)).toBe(glb.byteLength);
    const jsonLen = view.getUint32(12, true);
    const json = JSON.parse(glb.subarray(20, 20 + jsonLen).toString('utf8'));
    expect(json.asset.version).toBe('2.0');
    expect(json.meshes[0].primitives[0].attributes).toMatchObject({ POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, COLOR_0: 3 });
  });
  it('says what is wrong and what to do about it', () => {
    const cwd = folder();
    for (const args of [['--like', 'unicorn'], ['--like', 'wolf', '--set', 'leg=99'], ['--like', 'wolf', '--set', 'wheels=4'], ['missing.json']]) {
      const run = cli(['creature', ...args], cwd);
      expect(run.code).toBe(2);
      expect(run.err.ok).toBe(false);
      expect(run.err.fix).toMatch(/space-sandbox creature/);
    }
  });
  it('puts a creature on a planet, and takes it off again', () => {
    const cwd = folder(), dir = join(cwd, 'out', 'home');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'recipe.json'), JSON.stringify({ id: 'home', radiusKm: 6371, atmosphere: 'standard', oceanFraction: 0.6 }));
    writeFileSync(join(dir, 'manifest.json'), '{}');
    writeFileSync(join(dir, 'metrics.json'), JSON.stringify({ tempC: { mean: 14 }, biomeShare: { ocean: 0.6, savanna: 0.2, desert: 0.2 } }));
    const file = join(dir, 'creatures', 'swimmer.json');
    expect(cli(['creature', '--like', 'red deer', '--on', 'out/home', '--place', '--role', 'swimmer'], cwd).code).toBe(2);
    const placed = cli(['creature', '--like', 'shark', '--on', 'out/home', '--place'], cwd);
    expect(placed.code).toBe(0);
    expect(existsSync(file)).toBe(true);
    expect(cli(['creature', '--on', 'out/home', '--remove', 'swimmer'], cwd).code).toBe(0);
    expect(existsSync(file)).toBe(false);
  });
});
