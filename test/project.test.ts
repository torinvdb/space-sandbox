import { describe, expect, it } from 'vitest';
import { project } from '../src/project.ts';

const planet = { id: 'home', seed: 'red' };
const system = { ...planet, kind: 'system', planets: 9, edits: { b: { a: 0.4, e: 0.05 } } };
const roundTrip = (value: unknown) => project(JSON.parse(JSON.stringify(value)));

describe('portable studio project', () => {
  it('upgrades plain legacy planet and system recipes without dropping overrides', () => {
    for (const recipe of [planet, system]) {
      const file = project(recipe);
      expect(file.recipe).toMatchObject(recipe);
      expect(roundTrip(file)).toEqual(file);
    }
  });
  it('checks saved orbits and body hierarchy against the recipe', () => {
    const file = project(system);
    if (!('bodies' in file)) throw new Error('Missing system');
    expect(file.bodies[0].orbit).toMatchObject({ a: 0.4, e: 0.05 });
    file.bodies[0].parent = 'other';
    expect(() => roundTrip(file)).toThrow(/hierarchy/);
  });
  it('keeps view settings and rejects unsupported versions or unrecognised input', () => {
    const settings = { mode: 'real', size: 512, physics: { iron: 0.3, water: 0 }, tab: 'shape' };
    const file = { ...project(planet), settings };
    expect(roundTrip(file).settings).toEqual(settings);
    for (const bad of [null, [], {}, { ...file, version: 3 }, { ...file, recipe: planet },
      { ...file, settings: { mode: 'url' } }, { ...file, settings: { size: 8192 } },
      { ...planet, id: '../bad' }, { ...planet, href: 'https://example.invalid' },
      { ...system, edits: { b: { e: 10 } } }, JSON.parse('{"__proto__":{}}')]) {
      expect(() => project(bad)).toThrow();
    }
  });
  it('bounds size, depth, text and numbers before generation', () => {
    expect(() => project(Array(80).fill('x'.repeat(4000)).reduce((v, text, i) => ({ ...v, [i]: text }), {}))).toThrow(/256/);
    expect(() => project({ ...planet, seed: 'x'.repeat(4097) })).toThrow(/4096/);
    expect(() => project([[[[[[[[[[]]]]]]]]]])).toThrow(/deep/);
    expect(() => project({ ...planet, age: Infinity })).toThrow(/finite/);
  });
});
