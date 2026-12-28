import { describe, expect, it } from 'vitest';
import { createSmoothClock } from '../viewer/sim/smoothclock.js';

describe('the clock the moons run on', () => {
  it('stays smooth while the weather clock stalls and jumps, and keeps up with it', () => {
    const clock = createSmoothClock(0), dt = 1 / 60;
    let target = 0, last = 0, most = 0, least = Infinity;
    for (let f = 0; f < 3600; f++) {
      // The weather manages one step every 12 frames.
      if (f % 12 === 0) target = f * dt * 1.5;
      const at = clock.follow(target, dt), step = at - last;
      last = at;
      if (f > 600) { most = Math.max(most, step); least = Math.min(least, step); }
    }
    expect(least).toBeGreaterThan(0);
    expect(most / least).toBeLessThan(1.35);
    expect(Math.abs(clock.hour - target)).toBeLessThan(0.5);
  });
  it('takes a large change at once', () => {
    const clock = createSmoothClock(5);
    expect(clock.follow(500, 0.016)).toBe(500);
  });
});
