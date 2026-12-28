// Clean-room procedural cinematic trailer soundtrack synthesizer.
// Produces a stereo 48 kHz 16-bit PCM WAV synced to storyboard shot transitions:
// warm detuned harmonic pads, deep sub-bass drone, filtered risers, transition impacts,
// and delicate crystalline arpeggios, with soft limiting and zero external samples.

const SAMPLE_RATE = 48000;
const TAU = Math.PI * 2;

const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// D minor / Dorian cinematic progression (roots & lush 9th/sus2 pad voicings).
const PROGRESSION: { bass: number; pad: number[]; arp: number[] }[] = [
  { bass: 38, pad: [50, 57, 62, 64, 69], arp: [62, 69, 74, 76, 81] }, // Dm9
  { bass: 34, pad: [46, 53, 58, 62, 69], arp: [58, 65, 69, 74, 77] }, // Bbmaj7
  { bass: 41, pad: [48, 53, 57, 60, 67], arp: [60, 65, 69, 72, 79] }, // Fadd9
  { bass: 36, pad: [48, 55, 60, 62, 67], arp: [60, 67, 72, 74, 79] }, // Csus2
  { bass: 43, pad: [50, 55, 58, 62, 69], arp: [62, 67, 70, 74, 81] }, // Gm9
  { bass: 34, pad: [46, 53, 58, 60, 65], arp: [58, 65, 70, 72, 77] }, // Bbsus2
  { bass: 45, pad: [52, 57, 60, 64, 69], arp: [64, 69, 72, 76, 81] }, // Am7
  { bass: 38, pad: [50, 57, 62, 66, 69], arp: [62, 69, 74, 78, 81] }, // D major Picardy lift
];

/** Synthesizes a stereo 16-bit WAV buffer synced to the storyboard's shot boundaries. */
export function buildTrailerWav(totalSeconds: number, shotStarts: number[]): Buffer {
  const frames = Math.max(1, Math.ceil(totalSeconds * SAMPLE_RATE));
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);

  // Deterministic PRNG for gentle air/noise swells (no external audio assets).
  let seed = 0x51a7c0de >>> 0;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return (seed / 4294967296) * 2 - 1;
  };

  // Pick 4-5 major beat markers for deep impacts & risers (title reveal, descent, wildlife, finale).
  const majorCuts = shotStarts.filter((t, i) => i === 0 || i === 2 || i === 4 || i === 6 || i === shotStarts.length - 1);
  const chordDur = totalSeconds / PROGRESSION.length;
  const padPhasesL = new Float64Array(10);
  const padPhasesR = new Float64Array(10);
  let bassPhase = 0;
  let subPhase = 0;
  let arpPhase = 0;
  let noiseLpL = 0;
  let noiseLpR = 0;

  for (let i = 0; i < frames; i++) {
    const t = i / SAMPLE_RATE;
    const progress = t / Math.max(totalSeconds, 1);

    // Overall narrative energy arc: mysterious opening -> expansive mid -> driving wildlife -> resolute ending.
    const envIn = smoothstep(0, 1.8, t);
    const envOut = 1 - smoothstep(totalSeconds - 2.6, totalSeconds, t);
    const arc = 0.48 + 0.52 * Math.sin(Math.PI * Math.pow(progress, 0.88));

    // Chord interpolation with smooth 1.4s crossfade between voicings.
    const cPos = t / chordDur;
    const cIdx = Math.min(PROGRESSION.length - 1, Math.floor(cPos));
    const chord = PROGRESSION[cIdx];
    const inChord = (cPos - cIdx) * chordDur;
    const chordEnv = smoothstep(0, 0.6, inChord) * (1 - 0.18 * smoothstep(chordDur - 0.5, chordDur, inChord));

    // 1. Deep sub-bass & warm bowed bass foundation.
    const fBass = midiHz(chord.bass);
    bassPhase += (TAU * fBass) / SAMPLE_RATE;
    subPhase += (TAU * fBass * 0.5) / SAMPLE_RATE;
    const bassPulse = 0.68 + 0.32 * Math.sin(TAU * 0.5 * t);
    const bass = (Math.sin(subPhase) * 0.42 + Math.sin(bassPhase) * 0.35 + Math.sin(bassPhase * 2) * 0.14) * bassPulse * chordEnv;

    // 2. Wide stereo detuned string/brass-like harmonic pad.
    let padL = 0;
    let padR = 0;
    const shimmer = 0.18 + 0.22 * arc;
    for (let n = 0; n < chord.pad.length; n++) {
      const f = midiHz(chord.pad[n]);
      const det = 1 + (n % 2 ? 0.0024 : -0.0024);
      padPhasesL[n] += (TAU * f * det) / SAMPLE_RATE;
      padPhasesR[n] += (TAU * f / det) / SAMPLE_RATE;
      const w = 1 / chord.pad.length;
      const pL = Math.sin(padPhasesL[n]) + shimmer * Math.sin(padPhasesL[n] * 2) + 0.08 * Math.sin(padPhasesL[n] * 3);
      const pR = Math.sin(padPhasesR[n]) + shimmer * Math.sin(padPhasesR[n] * 2) + 0.08 * Math.sin(padPhasesR[n] * 3);
      const pan = (n / (chord.pad.length - 1)) * 0.7 + 0.15;
      padL += pL * w * (1 - pan * 0.35);
      padR += pR * w * (0.65 + pan * 0.35);
    }
    padL *= chordEnv * (0.42 + 0.35 * arc);
    padR *= chordEnv * (0.42 + 0.35 * arc);

    // 3. Crystalline arpeggio pulse (active in middle 75% of the trailer).
    const arpWindow = smoothstep(4.0, 8.0, t) * (1 - smoothstep(totalSeconds - 6.5, totalSeconds - 2.5, t));
    let arpL = 0;
    let arpR = 0;
    if (arpWindow > 0.001) {
      const stepRate = 3.2; // notes per second
      const stepPos = t * stepRate;
      const stepIdx = Math.floor(stepPos);
      const frac = stepPos - stepIdx;
      const note = chord.arp[stepIdx % chord.arp.length];
      arpPhase += (TAU * midiHz(note)) / SAMPLE_RATE;
      const pluck = Math.exp(-frac * 6.5) * smoothstep(0, 0.012, frac);
      const tone = (Math.sin(arpPhase) + 0.25 * Math.sin(arpPhase * 2)) * pluck * arpWindow * 0.14;
      const pan = 0.5 + 0.38 * Math.sin(stepIdx * 1.1);
      arpL = tone * (1 - pan);
      arpR = tone * pan;
    }

    // 4. Driving low cinematic pulse during middle/creature showcase.
    const pulseWin = smoothstep(totalSeconds * 0.25, totalSeconds * 0.35, t) * (1 - smoothstep(totalSeconds * 0.85, totalSeconds * 0.93, t));
    let throb = 0;
    if (pulseWin > 0.001) {
      const beat = (t * 1.6) % 1;
      const kick = Math.exp(-beat * 14) * Math.sin(TAU * (52 + 65 * Math.exp(-beat * 26)) * beat);
      throb = kick * pulseWin * 0.28;
    }

    // 5. Transition booms & filtered air risers synced to major cuts.
    let fxL = 0;
    let fxR = 0;
    const nL = rand();
    const nR = rand();
    let riserAmt = 0;
    for (let k = 0; k < majorCuts.length; k++) {
      const cut = majorCuts[k];
      const dt = t - cut;
      if (dt >= 0 && dt < 2.2) {
        // Deep cinematic sub-drop boom.
        const fDrop = 46 + 48 * Math.exp(-dt * 7.5);
        const boom = Math.sin(TAU * fDrop * dt) * Math.exp(-dt * 2.1) * smoothstep(0, 0.015, dt);
        fxL += boom * 0.34;
        fxR += boom * 0.34;
      } else if (dt < 0 && dt > -2.4 && cut > 2.5) {
        // Smooth filtered air riser leading into the cut.
        const u = 1 + dt / 2.4;
        riserAmt = Math.max(riserAmt, u * u);
      }
    }
    const cutoff = 0.01 + 0.18 * riserAmt;
    noiseLpL += (nL - noiseLpL) * cutoff;
    noiseLpR += (nR - noiseLpR) * cutoff;
    fxL += noiseLpL * riserAmt * 0.26;
    fxR += noiseLpR * riserAmt * 0.26;

    // Mix with soft tanh mastering limiter.
    const master = envIn * envOut * 0.72;
    const rawL = (bass * 0.42 + padL * 0.56 + arpL + throb + fxL) * master;
    const rawR = (bass * 0.42 + padR * 0.56 + arpR + throb + fxR) * master;
    left[i] = Math.tanh(rawL * 1.15);
    right[i] = Math.tanh(rawR * 1.15);
  }

  // Encode standard 16-bit stereo RIFF WAV.
  const dataBytes = frames * 4;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(2, 22); // stereo
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < frames; i++) {
    const o = 44 + i * 4;
    buf.writeInt16LE(Math.round(clamp(left[i], -1, 1) * 32767), o);
    buf.writeInt16LE(Math.round(clamp(right[i], -1, 1) * 32767), o + 2);
  }
  return buf;
}
