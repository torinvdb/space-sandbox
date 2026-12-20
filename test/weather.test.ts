import { describe, expect, it } from 'vitest';
import { seaState, stepWeather, weatherAt, windSpeed } from '../viewer/weather.js';

describe('sea state', () => {
  it('matches a fully developed sea for a long fetch', () => {
    // Pierson and Moskowitz: about 2.1 m significant height and a 7.3 s period at 10 m/s.
    const s = seaState(10, 1e7);
    expect(s.hs).toBeGreaterThan(1.9);
    expect(s.hs).toBeLessThan(2.4);
    expect(s.period).toBeGreaterThan(6.8);
    expect(s.period).toBeLessThan(7.8);
  });
  it('grows with the wind and is limited by a short fetch', () => {
    expect(seaState(15, 3e5).hs).toBeGreaterThan(seaState(8, 3e5).hs);
    expect(seaState(15, 2000).hs).toBeLessThan(seaState(15, 3e5).hs / 4);
  });
});

describe('wind and currents', () => {
  const run = (wind: number, rain: number, seconds: number) => {
    const s = {};
    let out = stepWeather(s, 0, 0, { wind, rain });
    for (let t = 0.5; t <= seconds; t += 0.5) out = stepWeather(s, t, 0.5, { wind, rain });
    return out;
  };
  it('turns the sliders into a wind speed in m/s', () => {
    expect(windSpeed(0, 0)).toBe(0);
    expect(windSpeed(1, 1)).toBeGreaterThan(20);
  });
  it('carries the air downwind at about the wind speed', () => {
    const out = run(0.5, 0, 60);
    const moved = Math.hypot(out.air[0], out.air[1]);
    expect(moved).toBeGreaterThan(windSpeed(0.5, 0) * 60 * 0.7);
    expect(moved).toBeLessThan(windSpeed(0.5, 0) * 60 * 1.3);
    expect(Math.hypot(...out.dir)).toBeCloseTo(1, 6);
  });
  it('makes a storm gustier and its sea rougher than a calm day', () => {
    const calm = run(0.1, 0, 10), storm = run(0.9, 0.9, 10);
    expect(storm.gustiness).toBeGreaterThan(calm.gustiness);
    expect(storm.waves.hs).toBeGreaterThan(calm.waves.hs * 3);
    expect(calm.waves.hs).toBeGreaterThanOrEqual(0.5);
  });
  it('turns the tide every few minutes', () => {
    const s = {};
    const sign = (t: number) => {
      const out = stepWeather(s, t, 0, { wind: 0.3, rain: 0 });
      return Math.sign(out.tide[0] || out.tide[1]);
    };
    expect(sign(60)).not.toBe(sign(300));
  });
});

describe('weather that changes by itself', () => {
  it('brings rain some of the time and clear skies at other times', () => {
    let wet = 0, clear = 0;
    for (let t = 0; t < 1200; t += 5) {
      const w = weatherAt(t);
      for (const v of [w.clouds, w.rain, w.wind]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
      if (w.rain > 0.2) wet++;
      if (w.clouds < 0.35) clear++;
    }
    expect(wet).toBeGreaterThan(5);
    expect(clear).toBeGreaterThan(5);
  });
});
