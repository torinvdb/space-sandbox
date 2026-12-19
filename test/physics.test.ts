import { describe, expect, it } from 'vitest';
import { checkAtmosphere, coreFraction, elementsOf, rocheLimit } from '../src/core/composition.ts';
import { BY_SYMBOL, ELEMENTS, formulaMass } from '../src/core/elements.ts';
import { detExp, detLog, solveInterior } from '../src/core/interior.ts';
import { SYSTEM_DEFAULTS, buildSystem, validateSystemRecipe } from '../src/core/system.ts';

// Masses in Earth masses, core and water mass fractions from published interior
// models, radii in km (NASA planetary fact sheets).
const BODIES: [string, number, number, number, number][] = [
  ['Earth', 1, 0.325, 0, 6371],
  ['Venus', 0.815, 0.3, 0, 6052],
  ['Mars', 0.107, 0.24, 0, 3390],
  ['Moon', 0.0123, 0.02, 0, 1737],
  ['Ganymede', 0.0248, 0.25, 0.45, 2634],
];

describe('elements', () => {
  it('has all 118 with IUPAC atomic weights', () => {
    expect(ELEMENTS.length).toBe(118);
    expect(ELEMENTS.map((e) => e.z)).toEqual(ELEMENTS.map((_, i) => i + 1));
    expect(BY_SYMBOL.Fe.mass).toBeCloseTo(55.845, 3);
    expect(BY_SYMBOL.O.mass).toBeCloseTo(15.999, 3);
    expect(formulaMass({ H: 2, O: 1 })).toBeCloseTo(18.015, 2);
  });
});

describe('interior', () => {
  it('builds exp and log from arithmetic to full precision', () => {
    for (const x of [-5, -0.3, 0, 0.7, 12]) expect(detExp(x) / Math.exp(x)).toBeCloseTo(1, 12);
    for (const x of [1e-6, 0.5, 1, 7, 1e9]) expect(detLog(x)).toBeCloseTo(Math.log(x), 12);
  });
  it('gives solar system bodies their real radius to within 3.5 percent', () => {
    for (const [name, mass, core, water, radius] of BODIES) {
      const s = solveInterior(mass, { iron: core, rock: 1 - core - water, water });
      expect(Math.abs(s.radiusKm / radius - 1), name).toBeLessThan(0.035);
    }
  });
  it('puts Earth\'s centre near the measured pressure and moment of inertia', () => {
    const earth = solveInterior(1, { iron: 0.325, rock: 0.675, water: 0 });
    expect(earth.centralPressureGPa).toBeGreaterThan(300);
    expect(earth.centralPressureGPa).toBeLessThan(450);
    expect(earth.inertiaFactor).toBeCloseTo(0.3307, 1);
    expect(earth.gravity).toBeCloseTo(9.8, 0);
  });
});

describe('composition', () => {
  it('makes rock from the Sun\'s elements with an Earth-like core', () => {
    const core = coreFraction(0);
    expect(core).toBeGreaterThan(0.28);
    expect(core).toBeLessThan(0.36);
    const top = elementsOf({ iron: 0.325, rock: 0.675, water: 0, gas: 0 }).slice(0, 4).map(([s]) => s).sort();
    expect(top).toEqual(['Fe', 'Mg', 'O', 'Si']);
  });
  it('keeps and loses the gases that solar system bodies keep and lose', () => {
    const earth = checkAtmosphere(11.19, 255), moon = checkAtmosphere(2.38, 270), mars = checkAtmosphere(5.03, 210);
    expect(earth.kept).toContain('N2');
    expect(earth.lost).toEqual(['H2', 'He']);
    expect(moon.kept).not.toContain('CO2');
    expect(mars.kept).toContain('CO2');
    expect(checkAtmosphere(59.5, 110).kept).toContain('H2');
  });
  it('puts Saturn\'s ring edge at its Roche limit for ice', () => {
    expect(rocheLimit(687, 920)).toBeCloseTo(2.2, 1);
  });
});

describe('systems with physics', () => {
  const system = buildSystem({ ...SYSTEM_DEFAULTS, id: 'x', seed: 'physics', starMass: 1 });
  it('gives every body a composition whose density matches its mass and radius', () => {
    for (const b of system.bodies) {
      const r = b.radiusKm * 1000;
      const density = (b.massEarth * 5.9722e24) / ((4 / 3) * Math.PI * r * r * r);
      expect(Math.abs(density / b.composition.interior.density - 1), b.id).toBeLessThan(0.01);
    }
  });
  it('keeps rings inside the Roche limit and moons outside it', () => {
    for (const b of system.bodies) {
      if (b.rings) expect(b.rings[1]).toBeLessThanOrEqual(rocheLimit(b.composition.interior.density, 920) + 1e-9);
      if (b.parent !== 'star') {
        const p = system.bodies.find((q) => q.id === b.parent)!;
        expect((b.orbit.a * 149597871) / p.radiusKm).toBeGreaterThan(rocheLimit(p.composition.interior.density, b.composition.interior.density));
      }
    }
  });
  it('follows a hand edit: more iron makes a smaller, denser world of the same mass', () => {
    const id = system.bodies.find((b) => b.kind === 'rocky' && b.parent === 'star')!.id;
    const edited = buildSystem({ ...system.recipe, edits: { [id]: { iron: 0.7 } } });
    const before = system.bodies.find((b) => b.id === id)!, after = edited.bodies.find((b) => b.id === id)!;
    expect(after.massEarth).toBe(before.massEarth);
    expect(after.radiusKm).toBeLessThan(before.radiusKm);
    expect(after.composition.interior.density).toBeGreaterThan(before.composition.interior.density);
  });
  it('rejects edits that are not bodies or not fields', () => {
    expect(validateSystemRecipe({ kind: 'system', edits: { z: { iron: 0.3 } } }).errors[0]).toMatch(/not a body id/);
    expect(validateSystemRecipe({ kind: 'system', edits: { c: { colour: 1 } } }).errors[0]).toMatch(/not a field/);
    expect(validateSystemRecipe({ kind: 'system', edits: { c: { iron: 0.6, water: 0.5 } } }).errors[0]).toMatch(/no room/);
  });
});
