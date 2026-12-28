// Clean-room procedural ambient cinematic soundtrack synthesizer.
// Produces a steady, warm, low-volume 48 kHz 16-bit stereo PCM WAV with zero transition SFX,
// zero abrupt chord jumps (continuous equal-power voice crossfades), warm low-pass string pads,
// sparse felt-piano notes, and lush stereo Schroeder hall reverb.

const SAMPLE_RATE = 48000;
const TAU = Math.PI * 2;

const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// Warm, consonant cinematic progression (D minor -> Bb major -> F major -> C add9 -> G minor -> D add9).
const PROGRESSION: { bass: number; pad: number[]; piano: number[] }[] = [
  { bass: 38, pad: [50, 57, 62, 64], piano: [69, 74, 76, 62] }, // Dm9
  { bass: 34, pad: [46, 53, 58, 62], piano: [69, 65, 74, 62] }, // Bbmaj7
  { bass: 41, pad: [48, 53, 57, 60], piano: [67, 69, 72, 65] }, // Fadd9
  { bass: 36, pad: [48, 55, 60, 62], piano: [67, 72, 74, 64] }, // Csus2
  { bass: 43, pad: [50, 55, 58, 62], piano: [69, 70, 74, 67] }, // Gm9
  { bass: 38, pad: [50, 57, 62, 66], piano: [69, 74, 78, 69] }, // Dadd9 lift
];

// Simple stereo Schroeder/Freeverb-style algorithmic reverb (4 comb filters + 2 all-pass diffusers per channel).
interface Comb { buf: Float32Array; idx: number; fb: number; damp: number; store: number; }
interface AllPass { buf: Float32Array; idx: number; fb: number; }

function createReverbChannel(offsetSamples: number) {
  const combLens = [1557, 1617, 1491, 1422].map((n) => n + offsetSamples);
  const apLens = [225, 556].map((n) => n + offsetSamples);
  const combs: Comb[] = combLens.map((len) => ({ buf: new Float32Array(len), idx: 0, fb: 0.80, damp: 0.38, store: 0 }));
  const aps: AllPass[] = apLens.map((len) => ({ buf: new Float32Array(len), idx: 0, fb: 0.5 }));
  return (input: number): number => {
    let acc = 0;
    for (let c = 0; c < combs.length; c++) {
      const cb = combs[c];
      const out = cb.buf[cb.idx];
      cb.store = out * (1 - cb.damp) + cb.store * cb.damp;
      cb.buf[cb.idx] = input + cb.store * cb.fb;
      if (++cb.idx >= cb.buf.length) cb.idx = 0;
      acc += out;
    }
    let y = acc * 0.25;
    for (let a = 0; a < aps.length; a++) {
      const ap = aps[a];
      const bufOut = ap.buf[ap.idx];
      const out = -y + bufOut;
      ap.buf[ap.idx] = y + bufOut * ap.fb;
      if (++ap.idx >= ap.buf.length) ap.idx = 0;
      y = out;
    }
    return y;
  };
}

/** Synthesizes a consistent, calm, low-volume stereo 16-bit WAV ambient score (zero transition SFX or dropouts). */
export function buildTrailerWav(totalSeconds: number, _shotStarts: number[]): Buffer {
  const frames = Math.max(1, Math.ceil(totalSeconds * SAMPLE_RATE));
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);

  const nChords = PROGRESSION.length;
  const chordDur = Math.max(5.5, totalSeconds / nChords);
  const xfadeDur = Math.min(3.4, chordDur * 0.45);

  // Persistent per-chord oscillator phases so chord voices NEVER jump frequency or reset phase.
  const bassPhases = new Float64Array(nChords);
  const subPhases = new Float64Array(nChords);
  const padPhasesL = Array.from({ length: nChords }, () => new Float64Array(4));
  const padPhasesR = Array.from({ length: nChords }, () => new Float64Array(4));

  // Sparse gentle felt-piano note events (calmly spaced ~2.6s apart, never rapid or harsh).
  const pianoEvents: { start: number; freq: number; pan: number; amp: number }[] = [];
  const noteStep = 2.6;
  let noteIdx = 0;
  for (let t = 2.2; t < totalSeconds - 3.2; t += noteStep) {
    const cIdx = Math.min(nChords - 1, Math.floor(t / chordDur));
    const notes = PROGRESSION[cIdx].piano;
    const midi = notes[noteIdx % notes.length];
    pianoEvents.push({
      start: t,
      freq: midiHz(midi),
      pan: 0.5 + 0.24 * Math.sin(noteIdx * 1.3),
      amp: 0.11 + 0.025 * Math.cos(noteIdx * 0.9),
    });
    noteIdx++;
  }

  // Two-pole gentle low-pass filters for warm, silky string tone.
  let lp1L = 0, lp2L = 0, lp1R = 0, lp2R = 0;
  const lpAlpha = 0.085; // ~680 Hz warm cello/pad warmth at 48 kHz
  const revL = createReverbChannel(0);
  const revR = createReverbChannel(29);

  // Precompute constant note frequencies.
  const bassFreqs = PROGRESSION.map((c) => midiHz(c.bass));
  const padFreqs = PROGRESSION.map((c) => c.pad.map(midiHz));

  let activePianoStart = 0;

  for (let i = 0; i < frames; i++) {
    const t = i / SAMPLE_RATE;

    // Gentle fade-in (2.4s) and fade-out (3.0s); rock-steady consistent level across the body.
    const envIn = smoothstep(0, 2.4, t);
    const envOut = 1 - smoothstep(totalSeconds - 3.0, totalSeconds, t);
    const breath = 0.94 + 0.06 * Math.sin(TAU * 0.075 * t);

    // Equal-power overlapping chord weights: previous chord fades smoothly out while next fades smoothly in.
    const rawIdx = Math.floor(t / chordDur);
    const currIdx = Math.min(nChords - 1, rawIdx);
    const prevIdx = Math.max(0, currIdx - 1);
    const inChord = t - currIdx * chordDur;
    let wCurr = 1;
    let wPrev = 0;
    if (currIdx > 0 && inChord < xfadeDur) {
      const u = clamp(inChord / xfadeDur, 0, 1);
      const angle = u * (Math.PI * 0.5);
      wCurr = Math.sin(angle);
      wPrev = Math.cos(angle);
    }

    let dryL = 0;
    let dryR = 0;

    // Evaluate active chord(s) with phase-continuous oscillators (zero clicks, zero dropouts).
    for (let slot = 0; slot < 2; slot++) {
      const idx = slot === 0 ? currIdx : prevIdx;
      const w = slot === 0 ? wCurr : wPrev;
      if (w <= 1e-5 || (slot === 1 && prevIdx === currIdx)) continue;

      const fB = bassFreqs[idx];
      bassPhases[idx] += (TAU * fB) / SAMPLE_RATE;
      subPhases[idx] += (TAU * fB * 0.5) / SAMPLE_RATE;
      const bassSig = (Math.sin(bassPhases[idx]) * 0.52 + Math.sin(subPhases[idx]) * 0.30 + Math.sin(bassPhases[idx] * 2) * 0.06) * 0.34;

      let pL = 0;
      let pR = 0;
      const pf = padFreqs[idx];
      const phL = padPhasesL[idx];
      const phR = padPhasesR[idx];
      const vib = 1 + 0.0011 * Math.sin(TAU * 0.19 * t + idx);
      for (let n = 0; n < pf.length; n++) {
        const det = 1 + (n % 2 ? 0.0011 : -0.0011);
        const fL = pf[n] * det * vib;
        const fR = (pf[n] / det) * vib;
        phL[n] += (TAU * fL) / SAMPLE_RATE;
        phR[n] += (TAU * fR) / SAMPLE_RATE;
        const sL = Math.sin(phL[n]) + 0.13 * Math.sin(phL[n] * 2);
        const sR = Math.sin(phR[n]) + 0.13 * Math.sin(phR[n] * 2);
        const pan = 0.22 + (n / (pf.length - 1)) * 0.56;
        pL += sL * (1 - pan * 0.32);
        pR += sR * (0.68 + pan * 0.32);
      }
      const normPad = 0.25 * 0.52;
      dryL += (bassSig + pL * normPad) * w;
      dryR += (bassSig + pR * normPad) * w;
    }

    // Warm two-pole low-pass filter on the pad/bass bed.
    lp1L += (dryL - lp1L) * lpAlpha;
    lp2L += (lp1L - lp2L) * lpAlpha;
    lp1R += (dryR - lp1R) * lpAlpha;
    lp2R += (lp1R - lp2R) * lpAlpha;

    // Sparse, soft felt-piano notes (pure warm attack & gentle exponential decay, zero sharp pluck).
    let pnoL = 0;
    let pnoR = 0;
    while (activePianoStart < pianoEvents.length && t - pianoEvents[activePianoStart].start > 5.5) activePianoStart++;
    for (let e = activePianoStart; e < pianoEvents.length; e++) {
      const ev = pianoEvents[e];
      const dt = t - ev.start;
      if (dt < 0) break;
      if (dt > 5.5) continue;
      const env = smoothstep(0, 0.045, dt) * Math.exp(-dt * 0.85);
      const tone = (Math.sin(TAU * ev.freq * dt) + 0.11 * Math.sin(TAU * ev.freq * 2 * dt) * Math.exp(-dt * 2.4)) * env * ev.amp;
      pnoL += tone * (1 - ev.pan);
      pnoR += tone * ev.pan;
    }

    // Lush stereo hall reverb send (more reverb on piano so it floats softly inside the pad).
    const wetL = revL(lp2L * 0.55 + pnoL * 0.95);
    const wetR = revR(lp2R * 0.55 + pnoR * 0.95);

    // Lower, calm, consistent master volume (~ -20 dBFS RMS, clean headroom, zero clipping).
    const master = envIn * envOut * breath * 0.36;
    const outL = (lp2L * 0.72 + pnoL * 0.50 + wetL * 0.44) * master;
    const outR = (lp2R * 0.72 + pnoR * 0.50 + wetR * 0.44) * master;
    left[i] = Math.tanh(outL);
    right[i] = Math.tanh(outR);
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
