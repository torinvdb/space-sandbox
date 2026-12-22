import { describe, expect, it } from 'vitest';
import { angleBetween, direction, groundPath, landingHour, localHour, nearestPlace, planetPath, sunLonFor } from '../viewer/sim/flight.js';

const deg = Math.PI / 180;

describe('camera flights', () => {
  it('keeps local solar time: 15 degrees of longitude is an hour, and east is later', () => {
    expect(localHour(0, 0)).toBeCloseTo(12, 9);
    expect(localHour(15 * deg, 0)).toBeCloseTo(13, 9);
    expect(localHour(-90 * deg, 0)).toBeCloseTo(6, 9);
    expect(localHour(170 * deg, -170 * deg)).toBeCloseTo(12 - 20 / 15, 9);
    for (const hour of [1, 8, 12, 16.5, 23]) expect(localHour(50 * deg, sunLonFor(50 * deg, hour))).toBeCloseTo(hour, 9);
  });
  it('lands by day', () => {
    expect(landingHour(13)).toBe(13);
    expect(landingHour(3)).toBe(8);
    expect(landingHour(22)).toBe(16.5);
  });
  it('flies from one camera to another and never goes below either', () => {
    const from = { lon: 170 * deg, lat: 10 * deg, dist: 2.6 }, to = { lon: -150 * deg, lat: -33 * deg, dist: 1.01 };
    const path = planetPath(from, to);
    expect(angleBetween(path(0), from)).toBeLessThan(1e-4);
    expect(path(0).dist).toBeCloseTo(2.6, 9);
    expect(angleBetween(path(1), to)).toBeLessThan(1e-4);
    expect(path(1).dist).toBeCloseTo(1.01, 9);
    let turned = 0;
    for (let k = 1; k <= 50; k++) { turned += angleBetween(path((k - 1) / 50), path(k / 50)); expect(path(k / 50).dist).toBeGreaterThanOrEqual(1.01 - 1e-9); }
    // The short way round, across the date line.
    expect(turned).toBeCloseTo(angleBetween(from, to), 3);
  });
  it('rises between two places far apart, and stays low between two near ones', () => {
    const low = { lon: 0, lat: 0, dist: 1.02 };
    const highest = (to: { lon: number; lat: number; dist: number }) => Math.max(...Array.from({ length: 40 }, (_, k) => planetPath(low, to)(k / 39).dist));
    expect(highest({ lon: 1.5, lat: 0, dist: 1.02 })).toBeGreaterThan(1.8);
    expect(highest({ lon: 0.01, lat: 0, dist: 1.02 })).toBeLessThan(1.021);
  });
  it('comes down to eye height and levels out', () => {
    const path = groundPath(800, 1.7, -0.07);
    expect(path(0)).toEqual({ above: expect.closeTo(800, 6), pitch: -1.5 });
    expect(path(1).above).toBeCloseTo(1.7, 9);
    expect(path(1).pitch).toBeCloseTo(-0.07, 9);
    for (let k = 1; k <= 40; k++) expect(path(k / 40).above).toBeLessThanOrEqual(path((k - 1) / 40).above + 1e-9);
  });
  it('finds the nearest place', () => {
    const places = [{ name: 'a', lon: 0, lat: 0 }, { name: 'b', lon: 90 * deg, lat: 0 }];
    const near = nearestPlace(places, { lon: 80 * deg, lat: 0 }, 6371);
    expect(near?.name).toBe('b');
    expect(near?.km).toBeCloseTo(1112, 0);
    expect(nearestPlace([], { lon: 0, lat: 0 }, 6371)).toBeNull();
    expect(direction(90 * deg, 0)[0]).toBeCloseTo(1, 9);
  });
});
