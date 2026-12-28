// Sound for the ground view, made from filtered noise: wind, rain, surf and thunder.
// Thunder follows its flash by the time sound takes to cover the distance, and
// distant thunder loses its high notes on the way.

/** Speed of sound in m/s for a gas of mean molar mass (g/mol) and temperature. */
export function soundSpeed(molarMass, kelvin, gamma = 1.4) {
  return Math.sqrt((gamma * 8.314 * kelvin) / (molarMass / 1000));
}

export function createSound({ speed = 343 } = {}) {
  let ctx = null, wind, rain, surf, master, noise;
  function start() {
    ctx = new AudioContext();
    master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
    const seconds = 4, data = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate), a = data.getChannelData(0);
    for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
    noise = data;
    const bed = (type, hz, q) => {
      const src = ctx.createBufferSource(); src.buffer = data; src.loop = true; src.loopStart = Math.random();
      const filter = ctx.createBiquadFilter(); filter.type = type; filter.frequency.value = hz; filter.Q.value = q;
      const gain = ctx.createGain(); gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(master); src.start();
      return { filter, gain };
    };
    wind = bed('bandpass', 260, 0.7); rain = bed('highpass', 1800, 0.3); surf = bed('lowpass', 480, 0.4);
  }
  const ease = (param, value) => param.setTargetAtTime(value, ctx.currentTime, 0.25);
  return {
    get on() { return ctx?.state === 'running' && master.gain.value > 0; },
    toggle(on) {
      if (on && !ctx) start();
      if (!ctx) return;
      if (on) ctx.resume();
      ease(master.gain, on ? 0.6 : 0);
    },
    /** speed in m/s, rain 0 to 1, snow share of the rain, sea 0 to 1 (how close the surf is), t in seconds. */
    set({ windSpeed, rainAmount, snow, sea, waves, gust, underwater }) {
      if (!ctx) return;
      const muffle = underwater ? 0.15 : 1;
      ease(wind.gain.gain, Math.min(0.5, (windSpeed / 22) ** 1.4) * (0.7 + 0.5 * gust) * muffle);
      ease(wind.filter.frequency, 160 + windSpeed * 24 * (0.8 + 0.4 * gust));
      ease(rain.gain.gain, 0.32 * rainAmount * (1 - snow) * muffle);
      ease(surf.gain.gain, sea * Math.min(0.5, 0.12 + waves * 0.12) * (0.6 + 0.4 * Math.sin(ctx.currentTime * 0.75)));
    },
    thunder(distance, power = 1) {
      if (!ctx || master.gain.value < 0.01) return;
      const at = ctx.currentTime + distance / speed;
      // Rolls: sound from different heights of the bolt arrives over a second or more.
      for (let k = 0; k < 5; k++) {
        const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        src.buffer = noise; src.loop = true;
        f.type = 'lowpass'; f.frequency.value = Math.max(70, 900 * Math.exp(-distance / 1800)) * (1 - k * 0.12);
        const t0 = at + k * (0.12 + 0.25 * Math.random()), loud = (power * 2.2) / (1 + distance / 900) * (1 - k * 0.15);
        g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(loud, t0 + 0.02 + distance / 40000);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 1.2 + k * 0.7 + distance / 3000);
        src.connect(f).connect(g).connect(master); src.start(t0, Math.random() * 3); src.stop(t0 + 6 + distance / 3000);
      }
    },
  };
}
