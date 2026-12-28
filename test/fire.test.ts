import { describe, expect, it } from 'vitest';
import { flameLength, frontField, intensity, nearFront } from '../viewer/sim/fire.js';

/** A front that crosses level ground from west to east at a steady speed in m/s. */
function sweep(side: number, sizeM: number, speed: number): Float32Array {
  const when = new Float32Array(side * side);
  for (let c = 0; c < when.length; c++) when[c] = (((c % side) + 0.5) * (sizeM / side)) / speed / 3600;
  return when;
}

describe('wildfire front', () => {
  it('gives flames of the length Byram measured (1959)', () => {
    // 100 kW/m, a gentle ground fire a person can work beside: about 0.6 m. 3500 kW/m: about 3.3 m.
    expect(flameLength(100)).toBeCloseTo(0.64, 1);
    expect(flameLength(3500)).toBeCloseTo(3.3, 1);
    // Half a kilogram of dry grass to the square metre at half a metre a second.
    expect(intensity(0.5, 0.5)).toBe(4500);
  });
  it('keeps the speed and the hour of arrival of a steady front', () => {
    const side = 32, sizeM = 512, field = frontField({ when: sweep(side, sizeM, 0.4), side, sizeM, nodes: 128, fuel: () => 0.4 });
    const at = (x: number, z: number) => field.subarray((z * 128 + x) * 4, (z * 128 + x) * 4 + 4);
    const [hour, share, speed, flame] = at(64, 64);
    expect(hour * 3600).toBeCloseTo((64.5 * 4) / 0.4, -1);
    expect(share).toBeCloseTo(1, 5);
    expect(speed).toBeCloseTo(0.4, 2);
    expect(flame).toBeCloseTo(flameLength(intensity(0.4, 0.4)), 1);
  });
  it('leaves ground the fire never reached unburnt', () => {
    const side = 32, when = sweep(side, 512, 0.4);
    for (let c = 0; c < when.length; c++) if (c % side > 15) when[c] = Infinity;
    const field = frontField({ when, side, sizeM: 512, nodes: 128, fuel: () => 0.4 });
    expect(field[(64 * 128 + 100) * 4 + 1]).toBe(0);
    expect(field[(64 * 128 + 20) * 4 + 1]).toBeCloseTo(1, 5);
  });
  it('measures how far each place is from the flames', () => {
    const side = 64, sizeM = 1024, { distance, burning } = nearFront({ when: sweep(side, sizeM, 0.5), side, sizeM, hours: 1024 / 2 / 0.5 / 3600, lasts: 0.004 });
    expect(burning.length).toBeGreaterThan(0);
    // The front stands in the middle, so the western edge is about half the patch away.
    expect(distance[32 * side]).toBeGreaterThan(400); expect(distance[32 * side]).toBeLessThan(512);
    expect(distance[32 * side + 32]).toBe(0);
  });
});
