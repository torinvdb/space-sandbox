// A clock that follows another without its hitches.
//
// The weather is worked out in steps, so its clock can stall and then jump when the
// machine is busy. Moons drawn from it would snap back and forth. This clock runs at
// the other's average rate, is drawn gently toward it, and never runs backward.

const SETTLE_S = 2;

export function createSmoothClock(hour = 0) {
  let at = hour, seen = hour, rate = null;
  return {
    get hour() { return at; },
    /** Moves on by some seconds of viewing toward the target hour. A gap of more than `jump` hours is taken at once. */
    follow(target, seconds, jump = 12) {
      if (Math.abs(target - at) > jump) { at = seen = target; rate = null; return at; }
      if (seconds <= 0) return at;
      const now = (target - seen) / seconds;
      seen = target;
      rate = rate === null ? now : rate + (now - rate) * (1 - Math.exp(-seconds / SETTLE_S));
      at += Math.max(0, rate + (target - at) / (2 * SETTLE_S)) * seconds;
      return at;
    },
  };
}
