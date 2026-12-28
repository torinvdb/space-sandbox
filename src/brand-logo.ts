// Clean-room deterministic vector logo & title animation for Space Sandbox.
// Features an isometric wooden play sandbox filled with cosmic starry sand:
// a luminous starlight ripple spreads across the stardust sand bed, revealing swirling spiral galaxies
// and glowing nebulae beneath the sand, alongside the Orbitron SPACE SANDBOX wordmark.

export const LOGO_DURATION = 5.6;
export const LOGO_VIEWBOX: readonly [number, number, number, number] = [0, 0, 1920, 620];

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const span = (t: number, a: number, b: number) => clamp01((t - a) / Math.max(1e-6, b - a));
const smooth = (x: number) => { const u = clamp01(x); return u * u * (3 - 2 * u); };
const easeOutCubic = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const f2 = (n: number) => (Math.abs(n) < 0.005 ? '0' : n.toFixed(2));

// Airtight isometric projection for the play sandbox on the left of the lockup.
// Box local coords: u in [-1, 1] (back-left to front-right), v in [-1, 1] (back-right to front-left), z = height up.
const CX = 304;
const CY = 338;
const ISO_X = 148;
const ISO_Y = 74;
const ISO_Z = 56;

const O = 1.00;      // outer wall half-width
const I = 0.80;      // inner sand bed half-width
const H = 0.82;      // top of wooden rim
const SAND_Z = 0.42; // recessed cosmic sand bed surface

function iso(u: number, v: number, z = 0): [number, number] {
  return [
    CX + (u - v) * ISO_X,
    CY + (u + v) * ISO_Y - z * ISO_Z,
  ];
}

function polyStr(pts: [number, number][]): string {
  return pts.map(([x, y]) => `${f2(x)},${f2(y)}`).join(' ');
}

function hash(i: number, salt: number): number {
  const s = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

// Cosmic sand starlight grains across the inner sand bed (golden stardust + crisp starlight specks).
const SAND_STARS = Array.from({ length: 185 }, (_, i) => {
  const u = (hash(i, 1.1) * 2 - 1) * 0.77;
  const v = (hash(i, 2.3) * 2 - 1) * 0.77;
  const dist = Math.hypot(u, v);
  const bright = hash(i, 3.7);
  const huePick = hash(i, 4.9);
  const col = huePick < 0.50 ? '#ffe09e' : huePick < 0.82 ? '#9ceeff' : '#d8baff';
  return { u, v, dist, r: 0.75 + bright * 1.75, phase: hash(i, 5.5) * Math.PI * 2, col, bright };
});

// Miniature galaxies revealed inside the sandbox sand as the ripple wavefront sweeps across them.
const GALAXIES: { u: number; v: number; size: number; arms: number; rot: number; core: string; arm: string; dust: string; spin: number }[] = [
  { u: 0.00, v: 0.00, size: 68, arms: 2, rot: 0.25, core: '#fff7de', arm: '#72e6ff', dust: '#7b68ff', spin: 0.40 },
  { u: -0.42, v: 0.22, size: 40, arms: 2, rot: 1.20, core: '#ffe8bd', arm: '#c098ff', dust: '#688eff', spin: -0.52 },
  { u: 0.42, v: -0.24, size: 38, arms: 2, rot: 2.35, core: '#e6f8ff', arm: '#5fd8ff', dust: '#8e74ff', spin: 0.48 },
  { u: -0.22, v: -0.44, size: 30, arms: 2, rot: 0.70, core: '#ffebd0', arm: '#ffb46e', dust: '#c77dff', spin: -0.56 },
  { u: 0.28, v: 0.40, size: 32, arms: 2, rot: 1.85, core: '#eaf7ff', arm: '#8fd0ff', dust: '#7a7cff', spin: 0.46 },
];

/** Draws a rich isometric spiral galaxy with soft dust halo, glowing spiral arms, star knots, and warm core. */
function drawGalaxy(g: typeof GALAXIES[number], reveal: number, t: number): string {
  if (reveal <= 0.01) return '';
  const [gx, gy] = iso(g.u, g.v, SAND_Z + 0.01);
  const s = g.size * (0.72 + 0.28 * easeOutCubic(reveal));
  const ang0 = g.rot + t * g.spin;
  const parts: string[] = [];

  // Soft outer nebula disc.
  parts.push(`<ellipse cx="${f2(gx)}" cy="${f2(gy)}" rx="${f2(s * 0.92)}" ry="${f2(s * 0.46)}" fill="${g.dust}" opacity="${f2(0.24 * reveal)}" filter="url(#ss-neb)"/>`);
  parts.push(`<ellipse cx="${f2(gx)}" cy="${f2(gy)}" rx="${f2(s * 0.62)}" ry="${f2(s * 0.31)}" fill="${g.arm}" opacity="${f2(0.22 * reveal)}" filter="url(#ss-neb)"/>`);

  for (let arm = 0; arm < g.arms; arm++) {
    const baseA = ang0 + (arm * Math.PI * 2) / g.arms;
    const pts: string[] = [];
    const steps = 20;
    for (let k = 0; k <= steps; k++) {
      const f = k / steps;
      const rad = 0.07 + f * 0.93;
      const theta = baseA + f * 3.15;
      const px = gx + Math.cos(theta) * rad * s;
      const py = gy + Math.sin(theta) * rad * s * 0.50;
      pts.push(`${k === 0 ? 'M' : 'L'}${f2(px)} ${f2(py)}`);
      // Star knots embedded along the spiral arm.
      if (k > 3 && k % 4 === 0) {
        parts.push(`<circle cx="${f2(px)}" cy="${f2(py)}" r="${f2(0.9 + (1 - f) * 1.4)}" fill="#ffffff" opacity="${f2((0.45 + 0.45 * (1 - f)) * reveal)}"/>`);
      }
    }
    const d = pts.join(' ');
    parts.push(`<path d="${d}" fill="none" stroke="${g.arm}" stroke-width="${f2(s * 0.11)}" stroke-linecap="round" opacity="${f2(0.42 * reveal)}" filter="url(#ss-soft)"/>`);
    parts.push(`<path d="${d}" fill="none" stroke="#ffffff" stroke-width="${f2(s * 0.036)}" stroke-linecap="round" opacity="${f2(0.58 * reveal)}"/>`);
  }

  // Luminous golden-white galactic core.
  parts.push(`<ellipse cx="${f2(gx)}" cy="${f2(gy)}" rx="${f2(s * 0.28)}" ry="${f2(s * 0.14)}" fill="${g.core}" opacity="${f2(0.90 * reveal)}" filter="url(#ss-soft)"/>`);
  parts.push(`<ellipse cx="${f2(gx)}" cy="${f2(gy)}" rx="${f2(s * 0.12)}" ry="${f2(s * 0.06)}" fill="#ffffff" opacity="${f2(0.98 * reveal)}"/>`);
  return `<g opacity="${f2(reveal)}">${parts.join('')}</g>`;
}

/** Returns reusable SVG <defs> (gradients, glow filters, airtight sand clip path, and Orbitron @font-face). */
export function spaceSandboxLogoDefs(fontCss: string): string {
  const bedPts = polyStr([iso(-I, -I, SAND_Z), iso(I, -I, SAND_Z), iso(I, I, SAND_Z), iso(-I, I, SAND_Z)]);
  return `<defs>
    <style>${fontCss}</style>
    <clipPath id="ss-sand-clip"><polygon points="${bedPts}"/></clipPath>
    <linearGradient id="ss-word" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="52%" stop-color="#def6ff"/>
      <stop offset="100%" stop-color="#7fd8ff"/>
    </linearGradient>
    <linearGradient id="ss-rim-top" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ecc084"/>
      <stop offset="48%" stop-color="#c28c4e"/>
      <stop offset="100%" stop-color="#8b5a2d"/>
    </linearGradient>
    <linearGradient id="ss-wall-left" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#9e6a37"/>
      <stop offset="100%" stop-color="#583518"/>
    </linearGradient>
    <linearGradient id="ss-wall-right" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#754923"/>
      <stop offset="100%" stop-color="#3c220f"/>
    </linearGradient>
    <linearGradient id="ss-inner-wall-l" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#5a371b"/>
      <stop offset="100%" stop-color="#1a121b"/>
    </linearGradient>
    <linearGradient id="ss-inner-wall-r" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#754a26"/>
      <stop offset="100%" stop-color="#241922"/>
    </linearGradient>
    <radialGradient id="ss-cosmic-sand" cx="50%" cy="50%" r="60%">
      <stop offset="0%" stop-color="#243154"/>
      <stop offset="48%" stop-color="#151b38"/>
      <stop offset="86%" stop-color="#0b1024"/>
      <stop offset="100%" stop-color="#060814"/>
    </radialGradient>
    <radialGradient id="ss-stardust-veil" cx="50%" cy="50%" r="60%">
      <stop offset="0%" stop-color="#d4b27c" stop-opacity="0.28"/>
      <stop offset="55%" stop-color="#8d78a6" stop-opacity="0.16"/>
      <stop offset="100%" stop-color="#1b2240" stop-opacity="0.06"/>
    </radialGradient>
    <radialGradient id="ss-sand-halo" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#6cd8ff" stop-opacity="0.24"/>
      <stop offset="52%" stop-color="#7052cc" stop-opacity="0.11"/>
      <stop offset="100%" stop-color="#080f1c" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="ss-sheen" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="50%" stop-color="#ffffff" stop-opacity="0.72"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
    <filter id="ss-glow" x="-25%" y="-35%" width="150%" height="170%">
      <feGaussianBlur stdDeviation="8" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <filter id="ss-soft" x="-25%" y="-25%" width="150%" height="150%">
      <feGaussianBlur stdDeviation="3.2" result="b"/>
      <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
    <filter id="ss-neb" x="-45%" y="-45%" width="190%" height="190%">
      <feGaussianBlur stdDeviation="8"/>
    </filter>
  </defs>`;
}

/** Renders the Cosmic Play Sandbox logo animation frame at time t in [0, inf). */
export function spaceSandboxLogoFrame(tRaw: number): string {
  const t = Math.max(0, Math.min(LOGO_DURATION, tRaw));

  // Timeline:
  // 0.00 - 0.90: Isometric wooden play sandbox enters & settles with shimmering golden-starlight cosmic sand
  // 0.62 - 1.15: Luminous starlight grain drops to center of the sand bed
  // 1.15 - 3.95: Concentric cosmic ripples sweep outward through the sand, parting the stardust & revealing swirling galaxies
  // 2.00 - 4.20: Glowing Orbitron SPACE SANDBOX wordmark smoothly reveals cleanly beside the sandbox
  // 4.30 - 5.25: Diagonal specular sheen glides across SPACE SANDBOX, settling cleanly into final lockup
  const boxIn = easeOutCubic(span(t, 0.0, 0.90));
  const boxYOff = lerp(22, 0, boxIn);

  const [dropCX, dropCY] = iso(0, 0, SAND_Z + 0.01);
  const dropU = span(t, 0.62, 1.15);
  const dropSvg = dropU > 0 && dropU < 1
    ? (() => {
        const y = lerp(dropCY - 120, dropCY, dropU * dropU);
        const op = Math.sin(dropU * Math.PI);
        return `<g opacity="${f2(op)}" filter="url(#ss-soft)">
          <line x1="${f2(dropCX)}" y1="${f2(y - 24)}" x2="${f2(dropCX)}" y2="${f2(y)}" stroke="#9cecff" stroke-width="2.4" stroke-linecap="round" opacity="0.72"/>
          <circle cx="${f2(dropCX)}" cy="${f2(y)}" r="4.5" fill="#fff6d6"/>
        </g>`;
      })()
    : '';

  const rippleT = Math.max(0, t - 1.15);
  const waveRadius = easeOutCubic(span(t, 1.15, 3.85)) * 1.38;
  const rippleRings: string[] = [];
  const ringDelays = [0, 0.36, 0.78];
  for (let rIdx = 0; rIdx < ringDelays.length; rIdx++) {
    const dt = rippleT - ringDelays[rIdx];
    if (dt <= 0 || dt > 2.85) continue;
    const u = dt / 2.85;
    const rad = easeOutCubic(u) * 1.28;
    const rx = rad * ISO_X * 1.22;
    const ry = rad * ISO_Y * 1.22;
    const fade = Math.pow(1 - u, 1.35) * (rIdx === 0 ? 0.94 : rIdx === 1 ? 0.65 : 0.40);
    const strokeCol = rIdx === 0 ? '#86ecff' : rIdx === 1 ? '#ffd88a' : '#b894ff';
    const sw = (rIdx === 0 ? 4.4 : 2.6) * (1 - u * 0.45);
    rippleRings.push(`<ellipse cx="${f2(dropCX)}" cy="${f2(dropCY)}" rx="${f2(rx)}" ry="${f2(ry)}" fill="none" stroke="${strokeCol}" stroke-width="${f2(sw)}" opacity="${f2(fade)}" filter="url(#ss-soft)"/>`);
  }

  // Delicate settled ripple rings glowing softly across the cosmic sand bed.
  const settledRipples = smooth(span(t, 2.2, 4.0)) * 0.25;
  const sandContours = settledRipples > 0.005
    ? [0.35, 0.64, 0.92].map((r, i) =>
        `<ellipse cx="${f2(dropCX)}" cy="${f2(dropCY)}" rx="${f2(r * ISO_X * 1.10)}" ry="${f2(r * ISO_Y * 1.10)}" fill="none" stroke="${i === 1 ? '#ffd685' : '#7ae6ff'}" stroke-width="1.35" opacity="${f2(settledRipples * (1 - i * 0.20))}"/>`,
      ).join('')
    : '';

  const haloOp = (0.50 + 0.50 * smooth(span(t, 1.15, 2.8))) * boxIn;
  const halo = `<ellipse cx="${f2(CX)}" cy="${f2(CY - 12)}" rx="265" ry="145" fill="url(#ss-sand-halo)" opacity="${f2(haloOp)}"/>`;

  // Outer visible wooden sandbox walls (exact bottom z = 0 up to rim z = H).
  const wallLeft = `<polygon points="${polyStr([iso(-O, O, H), iso(O, O, H), iso(O, O, 0), iso(-O, O, 0)])}" fill="url(#ss-wall-left)" stroke="#2b180a" stroke-width="1.5" stroke-linejoin="round"/>`;
  const wallRight = `<polygon points="${polyStr([iso(O, -O, H), iso(O, O, H), iso(O, O, 0), iso(O, -O, 0)])}" fill="url(#ss-wall-right)" stroke="#231308" stroke-width="1.5" stroke-linejoin="round"/>`;
  const seamLeft = `<line x1="${f2(iso(-O, O, H * 0.48)[0])}" y1="${f2(iso(-O, O, H * 0.48)[1])}" x2="${f2(iso(O, O, H * 0.48)[0])}" y2="${f2(iso(O, O, H * 0.48)[1])}" stroke="#3e2410" stroke-width="1.5" opacity="0.65"/>`;
  const seamRight = `<line x1="${f2(iso(O, -O, H * 0.48)[0])}" y1="${f2(iso(O, -O, H * 0.48)[1])}" x2="${f2(iso(O, O, H * 0.48)[0])}" y2="${f2(iso(O, O, H * 0.48)[1])}" stroke="#2a170a" stroke-width="1.5" opacity="0.65"/>`;

  // Inner recessed sandbox walls (exact top z = H down to exact sand surface z = SAND_Z — zero gap!).
  const innerBackL = `<polygon points="${polyStr([iso(-I, -I, H), iso(I, -I, H), iso(I, -I, SAND_Z), iso(-I, -I, SAND_Z)])}" fill="url(#ss-inner-wall-l)"/>`;
  const innerBackR = `<polygon points="${polyStr([iso(-I, -I, H), iso(-I, I, H), iso(-I, I, SAND_Z), iso(-I, -I, SAND_Z)])}" fill="url(#ss-inner-wall-r)"/>`;

  // Cosmic sand bed at z = SAND_Z (starts veiled in golden stardust, parting into deep galaxy space as ripple spreads).
  const sandBed = `<polygon points="${polyStr([iso(-I, -I, SAND_Z), iso(I, -I, SAND_Z), iso(I, I, SAND_Z), iso(-I, I, SAND_Z)])}" fill="url(#ss-cosmic-sand)"/>`;
  const veilAlpha = lerp(0.95, 0.25, smooth(span(t, 1.35, 3.6)));
  const stardustVeil = `<polygon points="${polyStr([iso(-I, -I, SAND_Z), iso(I, -I, SAND_Z), iso(I, I, SAND_Z), iso(-I, I, SAND_Z)])}" fill="url(#ss-stardust-veil)" opacity="${f2(veilAlpha)}"/>`;

  // Ambient nebulae blooming inside the sand bed as the ripple passes.
  const nebReveal = smooth(span(t, 1.30, 3.40));
  const [n1x, n1y] = iso(-0.18, -0.06, SAND_Z);
  const [n2x, n2y] = iso(0.22, 0.14, SAND_Z);
  const nebulaLayer = nebReveal > 0.01
    ? `<g opacity="${f2(nebReveal * 0.44)}" filter="url(#ss-neb)">
         <ellipse cx="${f2(n1x)}" cy="${f2(n1y)}" rx="88" ry="42" fill="#4698ff"/>
         <ellipse cx="${f2(n2x)}" cy="${f2(n2y)}" rx="82" ry="38" fill="#9a5cff"/>
       </g>`
    : '';

  // Galaxies revealed as the ripple sweeps across the sand!
  const galaxiesSvg = GALAXIES.map((g) => {
    const dist = Math.hypot(g.u, g.v);
    const rev = smooth((waveRadius - dist * 0.90) / 0.34);
    return drawGalaxy(g, rev, t);
  }).join('');

  // Shimmering stardust sand grains lifting along the ripple crest.
  const starsSvg = SAND_STARS.map((st) => {
    const waveDelta = Math.abs(waveRadius - st.dist);
    const crestLift = rippleT > 0 ? Math.exp(-waveDelta * waveDelta * 26) : 0;
    const [sx, sy] = iso(st.u, st.v, SAND_Z + crestLift * 0.15);
    const twinkle = 0.56 + 0.44 * Math.sin(t * 2.8 + st.phase);
    const revealed = smooth((waveRadius - st.dist * 0.85) / 0.35);
    const op = clamp01((0.42 + 0.44 * revealed + crestLift * 0.55) * twinkle);
    const r = st.r * (0.85 + 0.45 * crestLift);
    return `<circle cx="${f2(sx)}" cy="${f2(sy)}" r="${f2(r)}" fill="${crestLift > 0.35 ? '#ffffff' : st.col}" opacity="${f2(op)}"/>`;
  }).join('');

  // Top beveled wooden sandbox rim frame + 4 classic triangular corner seat boards.
  const rimPath = [
    `M ${polyStr([iso(-O, -O, H), iso(O, -O, H), iso(O, O, H), iso(-O, O, H)]).replace(/ /g, ' L ')} Z`,
    `M ${polyStr([iso(-I, -I, H), iso(-I, I, H), iso(I, I, H), iso(I, -I, H)]).replace(/ /g, ' L ')} Z`,
  ].join(' ');
  const rimTop = `<path d="${rimPath}" fill="url(#ss-rim-top)" fill-rule="evenodd" stroke="#f7dbb0" stroke-opacity="0.48" stroke-width="1.3" stroke-linejoin="round"/>`;

  const S = 0.33;
  const cornerSeats = [
    [iso(-I, -I, H + 0.015), iso(-I + S, -I, H + 0.015), iso(-I, -I + S, H + 0.015)],
    [iso(I, -I, H + 0.015), iso(I - S, -I, H + 0.015), iso(I, -I + S, H + 0.015)],
    [iso(I, I, H + 0.015), iso(I - S, I, H + 0.015), iso(I, I - S, H + 0.015)],
    [iso(-I, I, H + 0.015), iso(-I + S, I, H + 0.015), iso(-I, I - S, H + 0.015)],
  ].map((pts) =>
    `<polygon points="${polyStr(pts as [number, number][])}" fill="#dea967" stroke="#6c431d" stroke-width="1.25" stroke-linejoin="round"/>`,
  ).join('');

  // Soft cyan starlight reflection along the inner rim lip once the galaxies glow.
  const rimGlowOp = smooth(span(t, 1.4, 3.2)) * 0.56;
  const rimGlow = rimGlowOp > 0.01
    ? `<polygon points="${polyStr([iso(-I, -I, H), iso(I, -I, H), iso(I, I, H), iso(-I, I, H)])}" fill="none" stroke="#7de8ff" stroke-width="1.5" opacity="${f2(rimGlowOp)}" filter="url(#ss-soft)"/>`
    : '';

  const sandboxGroup = `<g transform="translate(0 ${f2(boxYOff)})" opacity="${f2(boxIn)}">
    ${halo}
    ${wallLeft}${wallRight}${seamLeft}${seamRight}
    ${innerBackL}${innerBackR}
    <g clip-path="url(#ss-sand-clip)">
      ${sandBed}${stardustVeil}${nebulaLayer}${sandContours}${galaxiesSvg}${starsSvg}${rippleRings.join('')}
    </g>
    ${rimTop}${cornerSeats}${rimGlow}
    ${dropSvg}
  </g>`;

  // Wordmark "SPACE SANDBOX" cleanly spaced to the right of the sandbox (zero overlap, balanced center composition).
  const wordLeft = 656;
  const wordRight = 1860;
  const wordY = 342;
  const wordProg = smooth(span(t, 1.95, 4.15));
  const revealX = lerp(wordLeft - 14, wordRight, wordProg);
  const wordOp = smooth(span(t, 1.95, 2.55));
  const wordSvg = wordProg > 0.005
    ? `<clipPath id="ss-word-clip"><rect x="${wordLeft - 14}" y="140" width="${f2(Math.max(0, revealX - (wordLeft - 14)))}" height="340"/></clipPath>
       <g clip-path="url(#ss-word-clip)" opacity="${f2(wordOp)}">
         <text x="${wordLeft}" y="${wordY}" font-family="Orbitron, sans-serif" font-size="102" font-weight="800" letter-spacing="9" fill="url(#ss-word)" filter="url(#ss-glow)">SPACE SANDBOX</text>
       </g>`
    : '';

  // Gentle stardust motes drifting from the sandbox across the letters during reveal.
  const driftU = span(t, 1.95, 4.35);
  let driftSvg = '';
  if (driftU > 0 && driftU < 1) {
    const dots: string[] = [];
    for (let i = 0; i < 18; i++) {
      const f = i / 18;
      if (wordProg < f * 0.92) continue;
      const age = (wordProg - f * 0.92) / 0.35;
      if (age <= 0 || age >= 1) continue;
      const x = lerp(wordLeft, wordRight - 60, f) + (hash(i, 7.1) - 0.5) * 32;
      const y = wordY - 34 + (hash(i, 8.3) - 0.5) * 86 - age * 22;
      const op = Math.sin(age * Math.PI) * 0.78;
      dots.push(`<circle cx="${f2(x)}" cy="${f2(y)}" r="${f2(1.4 + hash(i, 9.4) * 2.0)}" fill="${i % 2 === 0 ? '#9cecff' : '#ffe2a0'}" opacity="${f2(op)}"/>`);
    }
    driftSvg = `<g>${dots.join('')}</g>`;
  }

  // Diagonal specular sheen sweep across the finished wordmark.
  const sheenU = span(t, 4.30, 5.25);
  let sheenSvg = '';
  if (sheenU > 0 && sheenU < 1) {
    const sx = lerp(560, 1920, smooth(sheenU));
    sheenSvg = `<clipPath id="ss-sheen-clip"><text x="${wordLeft}" y="${wordY}" font-family="Orbitron, sans-serif" font-size="102" font-weight="800" letter-spacing="9">SPACE SANDBOX</text></clipPath>
      <g clip-path="url(#ss-sheen-clip)">
        <rect x="${f2(sx - 90)}" y="180" width="180" height="240" transform="skewX(-24)" fill="url(#ss-sheen)"/>
      </g>`;
  }

  return `${sandboxGroup}${wordSvg}${driftSvg}${sheenSvg}`;
}

/** Builds a complete standalone SVG document for the Space Sandbox logo at time t. */
export function buildSpaceSandboxLogoSvg(t: number, fontCss: string, width = 1920, height = 620): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${LOGO_VIEWBOX.join(' ')}" width="${width}" height="${height}">${spaceSandboxLogoDefs(fontCss)}${spaceSandboxLogoFrame(t)}</svg>`;
}
