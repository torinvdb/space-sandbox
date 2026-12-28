// Hardware-GPU trailer director for Space Sandbox.
// Reads a declarative JSON storyboard, drives all five WebGPU viewers via window.__direct(),
// streams raw RGBA frames directly into FFmpeg NVENC (zero base64/PNG round-trips),
// renders Orbitron/Saira typography and optional animated vector brand outros, and mixes a calm ambient score.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LOGO_DURATION, LOGO_VIEWBOX, spaceSandboxLogoDefs, spaceSandboxLogoFrame } from './brand-logo.ts';
import { startViewer } from './serve.ts';
import { buildTrailerWav } from './soundtrack.ts';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export interface ShotKey {
  at: number;
  yaw?: number;
  pitch?: number;
  dist?: number;
  d?: number;
  lon?: number;
  lat?: number;
  sun?: number;
  season?: number;
  clouds?: number;
  aurora?: number;
  x?: number;
  z?: number;
  h?: number;
  hour?: number;
  rain?: number;
  wind?: number;
  fov?: number;
  far?: number;
  ax?: number;
  ay?: number;
  act?: string;
  bones?: boolean;
  like?: string;
  exposure?: number;
  boost?: number;
  t?: number;
}

export interface ShotOverlay {
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  style?: 'hero' | 'caption';
  position?: 'center' | 'bottom-left' | 'bottom-center';
  fadeIn?: number;
  fadeOut?: number;
}

export interface ShotSpec {
  id: string;
  kind: 'system' | 'planet' | 'ground' | 'creature' | 'cosmos' | 'title' | 'brandIntro';
  target?: string;
  region?: string;
  source?: string;
  background?: string;
  query?: Record<string, string | number>;
  duration: number;
  ease?: 'linear' | 'smooth' | 'inOut' | 'out' | 'spline';
  logKeys?: string[];
  crossfade?: number;
  fadeIn?: number;
  fadeOut?: number;
  overlay?: ShotOverlay;
  keys?: ShotKey[];
}

export interface Storyboard {
  title: string;
  width?: number;
  height?: number;
  fps?: number;
  letterbox?: number;
  codec?: 'h264_nvenc' | 'hevc_nvenc' | 'libx264';
  crf?: number;
  audio?: boolean;
  out?: string;
  shots: ShotSpec[];
}

export interface FilmOptions {
  preview?: boolean;
  cpu?: boolean;
  out?: string;
  width?: number;
  height?: number;
  fps?: number;
  dataDir?: string;
}

interface SparseOverlay {
  offsets: Uint32Array;
  r: Uint8Array;
  g: Uint8Array;
  b: Uint8Array;
  a: Uint8Array;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function easeValue(t: number, mode: ShotSpec['ease'] = 'inOut'): number {
  const u = clamp01(t);
  if (mode === 'linear' || mode === 'spline') return u;
  if (mode === 'out') return 1 - Math.pow(1 - u, 3);
  if (mode === 'smooth') return u * u * (3 - 2 * u);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
}

/** Monotone cubic Hermite (Fritsch-Carlson) interpolation for smooth, non-stopping multi-keyframe camera pulls. */
function evalMonotoneSpline(ts: number[], ys: number[], x: number): number {
  const n = ts.length;
  if (n === 1) return ys[0];
  if (x <= ts[0]) return ys[0];
  if (x >= ts[n - 1]) return ys[n - 1];
  const d = new Array<number>(n - 1);
  const h = new Array<number>(n - 1);
  for (let i = 0; i < n - 1; i++) {
    h[i] = Math.max(1e-6, ts[i + 1] - ts[i]);
    d[i] = (ys[i + 1] - ys[i]) / h[i];
  }
  const m = new Array<number>(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  let seg = 0;
  while (seg + 1 < n - 1 && ts[seg + 1] <= x) seg++;
  const u = (x - ts[seg]) / h[seg];
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * ys[seg] + (u3 - 2 * u2 + u) * h[seg] * m[seg]
    + (-2 * u3 + 3 * u2) * ys[seg + 1] + (u3 - u2) * h[seg] * m[seg + 1];
}

const NUMERIC_KEYS: (keyof ShotKey)[] = [
  'yaw', 'pitch', 'dist', 'd', 'lon', 'lat', 'sun', 'season', 'clouds', 'aurora',
  'x', 'z', 'h', 'hour', 'rain', 'wind', 'fov', 'far', 'ax', 'ay', 'exposure', 'boost', 't',
];

/** Evaluates interpolated camera and scene parameters at normalized shot progress u in [0, 1]. */
export function sampleKeys(keys: ShotKey[] | undefined, u: number, ease: ShotSpec['ease'], logKeys?: string[]): Record<string, unknown> {
  if (!keys || keys.length === 0) return {};
  if (keys.length === 1) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(keys[0])) if (k !== 'at' && v !== undefined) out[k] = v;
    return out;
  }
  const sorted = [...keys].sort((a, b) => a.at - b.at);
  const clamped = clamp01(u);
  const logSet = new Set(logKeys ?? ['d']);
  const out: Record<string, unknown> = {};

  if (ease === 'spline' && sorted.length >= 3) {
    for (const k of NUMERIC_KEYS) {
      const ts: number[] = [];
      const ys: number[] = [];
      let allPos = true;
      for (const s of sorted) {
        const v = s[k];
        if (typeof v === 'number') {
          ts.push(s.at);
          ys.push(v);
          if (v <= 0) allPos = false;
        }
      }
      if (ys.length === 0) continue;
      if (ys.length === 1) { out[k] = ys[0]; continue; }
      const useLog = logSet.has(k) && allPos;
      const mapped = useLog ? ys.map((v) => Math.log(v)) : ys;
      const val = evalMonotoneSpline(ts, mapped, clamped);
      out[k] = useLog ? Math.exp(val) : val;
    }
  } else {
    let i = 0;
    while (i + 1 < sorted.length - 1 && sorted[i + 1].at <= clamped) i++;
    const a = sorted[i];
    const b = sorted[Math.min(sorted.length - 1, i + 1)];
    const span = Math.max(1e-6, b.at - a.at);
    const local = easeValue((clamped - a.at) / span, ease);
    for (const k of NUMERIC_KEYS) {
      const va = a[k];
      const vb = b[k];
      if (typeof va === 'number' && typeof vb === 'number') {
        out[k] = logSet.has(k) && va > 0 && vb > 0 ? Math.exp(Math.log(va) + (Math.log(vb) - Math.log(va)) * local) : va + (vb - va) * local;
      } else if (typeof va === 'number') out[k] = va;
      else if (typeof vb === 'number') out[k] = vb;
    }
  }

  let seg = 0;
  while (seg + 1 < sorted.length - 1 && sorted[seg + 1].at <= clamped) seg++;
  const a = sorted[seg];
  const b = sorted[Math.min(sorted.length - 1, seg + 1)];
  for (const k of ['act', 'like', 'bones'] as const) {
    const pick = clamped >= b.at ? (b[k] ?? a[k]) : (a[k] ?? b[k]);
    if (pick !== undefined) out[k] = pick;
  }
  return out;
}

/** Launches Playwright Chromium with hardware GPU WebGPU by default, falling back to SwiftShader if needed. */
export async function launchWebGpuBrowser(playwright: any, useCpu = false) {
  const gpuArgs = ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'];
  const cpuArgs = ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist'];
  if (!useCpu) {
    for (const opts of [
      { headless: true, channel: 'chromium', args: gpuArgs },
      { headless: true, args: [...gpuArgs, '--use-angle=d3d11'] },
    ]) {
      try {
        return { browser: await playwright.chromium.launch(opts), hardware: true };
      } catch { /* fall through */ }
    }
  }
  return { browser: await playwright.chromium.launch({ headless: true, args: cpuArgs }), hardware: false };
}

function detectEncoder(preferred?: Storyboard['codec']): string {
  const check = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' });
  const list = check.stdout || '';
  if (preferred && list.includes(preferred)) return preferred;
  if (list.includes('h264_nvenc')) return 'h264_nvenc';
  return 'libx264';
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Loads bundled SIL OFL Orbitron & Saira fonts as inline CSS @font-face rules (cached once per run). */
let cachedFontCss: string | null = null;
function loadBrandFontCss(): string {
  if (cachedFontCss !== null) return cachedFontCss;
  const fontsDir = join(REPO_ROOT, 'trailers', 'fonts');
  const rules: string[] = [];
  const orbitronPath = join(fontsDir, 'Orbitron-Variable.ttf');
  if (existsSync(orbitronPath)) {
    const b64 = readFileSync(orbitronPath).toString('base64');
    rules.push(`@font-face { font-family: "Orbitron"; src: url("data:font/ttf;base64,${b64}") format("truetype"); font-weight: 100 900; font-style: normal; }`);
  }
  const sairaPath = join(fontsDir, 'saira-latin-standard-normal.woff2');
  if (existsSync(sairaPath)) {
    const b64 = readFileSync(sairaPath).toString('base64');
    rules.push(`@font-face { font-family: "Saira"; src: url("data:font/woff2;base64,${b64}") format("woff2"); font-weight: 100 900; font-stretch: 50% 125%; font-style: normal; }`);
  }
  cachedFontCss = rules.join('\n');
  return cachedFontCss;
}

function packSparseOverlay(rgba: Uint8Array): SparseOverlay {
  let count = 0;
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i] > 1) count++;
  const offsets = new Uint32Array(count);
  const r = new Uint8Array(count);
  const g = new Uint8Array(count);
  const b = new Uint8Array(count);
  const a = new Uint8Array(count);
  let k = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const av = rgba[i + 3];
    if (av > 1) {
      offsets[k] = i;
      r[k] = rgba[i];
      g[k] = rgba[i + 1];
      b[k] = rgba[i + 2];
      a[k] = av;
      k++;
    }
  }
  return { offsets, r, g, b, a };
}

/** Renders a stylized Orbitron/Saira RGBA overlay layer (no horizontal divider lines) using Chromium once per shot. */
async function renderOverlayRgba(page: any, width: number, height: number, overlay: ShotOverlay, opaqueBg = false): Promise<Uint8Array> {
  const pos = overlay.position ?? 'center';
  const isHero = overlay.style === 'hero' || pos === 'center';
  const align = pos === 'bottom-left' ? 'flex-end; align-items: flex-start; padding: 0 0 11.5% 7%; text-align: left'
    : pos === 'bottom-center' ? 'flex-end; align-items: center; padding: 0 0 12.5% 0; text-align: center'
      : 'center; align-items: center; padding: 0 8%; text-align: center';
  const fontCss = loadBrandFontCss();
  const titleSize = Math.round(height * (isHero ? 0.074 : 0.044));
  const subSize = Math.round(height * (isHero ? 0.026 : 0.020));
  const html = `<!doctype html><html><head><style>
    ${fontCss}
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: ${width}px; height: ${height}px; overflow: hidden; background: ${opaqueBg ? '#080f1c' : 'transparent'}; font-family: "Saira", "Segoe UI", system-ui, sans-serif; color: #f7faff; }
    .wrap { width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: ${align}; gap: ${Math.round(height * 0.016)}px; }
    .eyebrow { font-family: "Saira", sans-serif; font-size: ${Math.round(height * 0.016)}px; font-weight: 500; font-stretch: 115%; letter-spacing: 0.30em; text-transform: uppercase; color: rgba(210, 232, 255, 0.88); text-shadow: 0 2px 16px rgba(0,0,0,0.9); }
    .title {
      font-family: "Orbitron", "Saira", sans-serif;
      font-size: ${titleSize}px;
      font-weight: ${isHero ? 800 : 700};
      letter-spacing: ${isHero ? '0.20em' : '0.14em'};
      line-height: 1.12;
      text-transform: uppercase;
      color: ${isHero ? '#e4f7ff' : '#ffffff'};
      text-shadow: ${isHero
        ? '0 0 28px rgba(95, 224, 255, 0.75), 0 0 64px rgba(56, 175, 245, 0.42), 0 8px 30px rgba(0,0,0,0.92), 0 2px 4px rgba(0,0,0,0.95)'
        : '0 0 24px rgba(130, 215, 255, 0.25), 0 4px 26px rgba(0,0,0,0.88), 0 1px 4px rgba(0,0,0,0.92)'};
    }
    .sub {
      font-family: "Saira", sans-serif;
      font-size: ${subSize}px;
      font-weight: 500;
      font-stretch: 118%;
      letter-spacing: 0.22em;
      text-transform: uppercase;
      color: rgba(232, 244, 255, 0.94);
      max-width: 78%;
      text-shadow: 0 3px 20px rgba(0,0,0,0.92), 0 1px 4px rgba(0,0,0,0.92);
    }
  </style></head><body><div class="wrap">
    ${overlay.eyebrow ? `<div class="eyebrow">${escapeHtml(overlay.eyebrow)}</div>` : ''}
    ${overlay.title ? `<div class="title">${escapeHtml(overlay.title)}</div>` : ''}
    ${overlay.subtitle ? `<div class="sub">${escapeHtml(overlay.subtitle)}</div>` : ''}
  </div></body></html>`;
  await page.setViewportSize({ width, height });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  const png: Buffer = await page.screenshot({ type: 'png', omitBackground: !opaqueBg });
  const b64 = png.toString('base64');
  const rgba: number[] = await page.evaluate(async (src: string) => {
    const res = await fetch(`data:image/png;base64,${src}`);
    const bmp = await createImageBitmap(await res.blob());
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0);
    return Array.from(ctx.getImageData(0, 0, bmp.width, bmp.height).data);
  }, b64);
  return new Uint8Array(rgba);
}

/** Bundles an external deterministic SVG brand intro module (e.g., intro.ts) via esbuild for frame-accurate Chromium playback. */
async function bundleBrandIntro(sourcePath: string): Promise<string | null> {
  const resolved = resolve(REPO_ROOT, sourcePath);
  if (!existsSync(resolved)) return null;
  // Walk upward from the brand source to locate esbuild (no runtime dependency added to space-sandbox).
  let dir = dirname(resolved);
  let esbuildEntry: string | null = null;
  for (let i = 0; i < 8; i++) {
    const candidate = join(dir, 'node_modules', 'esbuild', 'lib', 'main.js');
    if (existsSync(candidate)) { esbuildEntry = candidate; break; }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  if (!esbuildEntry) return null;
  const { build } = await import(pathToFileURL(esbuildEntry).href);
  const res = await build({
    stdin: {
      contents: `import * as I from "./${resolved.replace(/\\/g, '/').split('/').pop()}"; globalThis.__BRAND_INTRO = I;`,
      resolveDir: dirname(resolved),
      loader: 'ts',
    },
    bundle: true,
    format: 'iife',
    write: false,
    target: 'es2022',
    logLevel: 'silent',
  });
  return res.outputFiles[0].text;
}

/** Prepares a page on the local origin to render the built-in Space Sandbox animated vector logo to raw RGBA. */
async function prepareSpaceSandboxLogoPage(page: any, port: number, width: number, height: number, bg = '#080f1c') {
  const fontCss = loadBrandFontCss();
  const defs = spaceSandboxLogoDefs(fontCss);
  await page.setViewportSize({ width, height });
  await page.goto(`http://127.0.0.1:${port}/api/systems`);
  await page.setContent(`<!doctype html><html><head><style>
    ${fontCss}
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { width: ${width}px; height: ${height}px; overflow: hidden; background: ${bg}; display: flex; align-items: center; justify-content: center; }
    svg { display: block; }
  </style></head><body><svg id="brand" xmlns="http://www.w3.org/2000/svg"></svg></body></html>`);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(({ w, h, bgColor, box, defsMarkup }: { w: number; h: number; bgColor: string; box: number[]; defsMarkup: string }) => {
    const maxW = Math.round(w * 0.90);
    const maxH = Math.round(h * 0.62);
    const aspect = box[2] / box[3];
    let svgW = maxW;
    let svgH = Math.round(svgW / aspect);
    if (svgH > maxH) { svgH = maxH; svgW = Math.round(svgH * aspect); }
    const svg = document.getElementById('brand')!;
    svg.setAttribute('viewBox', box.join(' '));
    svg.setAttribute('width', String(svgW));
    svg.setAttribute('height', String(svgH));
    svg.innerHTML = `${defsMarkup}<g data-frame=""></g>`;
    const layer = svg.querySelector('[data-frame]')!;
    const off = new OffscreenCanvas(w, h);
    const ctx = off.getContext('2d', { willReadFrequently: true })!;
    const dx = Math.round((w - svgW) * 0.5);
    const dy = Math.round((h - svgH) * 0.5);
    (window as any).__renderLogoMarkup = async (frameMarkup: string, streamUrl: string) => {
      layer.innerHTML = frameMarkup;
      const markup = new XMLSerializer().serializeToString(svg);
      const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      try {
        const img = new Image();
        await new Promise<void>((ok, no) => { img.onload = () => ok(); img.onerror = no; img.src = url; });
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, dx, dy, svgW, svgH);
      } finally {
        URL.revokeObjectURL(url);
      }
      const data = ctx.getImageData(0, 0, w, h).data;
      await fetch(streamUrl, { method: 'POST', body: data });
    };
  }, { w: width, h: height, bgColor: bg, box: [...LOGO_VIEWBOX], defsMarkup: defs });
}

/** Prepares a page on the local origin to render deterministic vector brand intro frames directly to raw RGBA. */
async function prepareBrandIntroPage(page: any, port: number, width: number, height: number, code: string, bg = '#080f1c') {
  await page.setViewportSize({ width, height });
  await page.goto(`http://127.0.0.1:${port}/api/systems`);
  await page.setContent(`<!doctype html><html><head><style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { width: ${width}px; height: ${height}px; overflow: hidden; background: ${bg}; display: flex; align-items: center; justify-content: center; }
    svg { display: block; }
  </style></head><body><svg id="brand" xmlns="http://www.w3.org/2000/svg"></svg></body></html>`);
  await page.addScriptTag({ content: code });
  await page.evaluate(({ w, h, bgColor }: { w: number; h: number; bgColor: string }) => {
    const B = (window as any).__BRAND_INTRO;
    const box: number[] = [...B.EXPORT_VIEWBOX];
    // Fit comfortably inside the 2.35:1 cinema area with clean breathing room.
    const maxW = Math.round(w * 0.86);
    const maxH = Math.round(h * 0.62);
    const aspect = box[2] / box[3];
    let svgW = maxW;
    let svgH = Math.round(svgW / aspect);
    if (svgH > maxH) { svgH = maxH; svgW = Math.round(svgH * aspect); }
    const svg = document.getElementById('brand')!;
    svg.setAttribute('viewBox', box.join(' '));
    svg.setAttribute('width', String(svgW));
    svg.setAttribute('height', String(svgH));
    svg.innerHTML = `${B.introDefs('x')}<g data-frame=""></g>`;
    const layer = svg.querySelector('[data-frame]')!;
    const off = new OffscreenCanvas(w, h);
    const ctx = off.getContext('2d', { willReadFrequently: true })!;
    const dx = Math.round((w - svgW) * 0.5);
    const dy = Math.round((h - svgH) * 0.5);
    (window as any).__brandAt = async (t: number, streamUrl: string) => {
      const state = t >= B.INTRO_DURATION ? B.staticState() : B.stateAt(t);
      layer.innerHTML = B.introFrame(state, 'x');
      const markup = new XMLSerializer().serializeToString(svg);
      const blob = new Blob([markup], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      try {
        const img = new Image();
        await new Promise<void>((ok, no) => { img.onload = () => ok(); img.onerror = no; img.src = url; });
        ctx.fillStyle = bgColor;
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, dx, dy, svgW, svgH);
      } finally {
        URL.revokeObjectURL(url);
      }
      const data = ctx.getImageData(0, 0, w, h).data;
      await fetch(streamUrl, { method: 'POST', body: data });
    };
  }, { w: width, h: height, bgColor: bg });
}

/** Fast sparse overlay alpha-composite, optional fade-to-black, and cinematic letterbox bars in place on RGBA. */
function postProcessFrame(
  frame: Uint8Array,
  width: number,
  height: number,
  overlay: SparseOverlay | null,
  overlayAlpha: number,
  fade: number,
  letterbox: number,
): void {
  if (overlay && overlayAlpha > 0.002) {
    const { offsets, r, g, b, a } = overlay;
    const scaleA = overlayAlpha / 255;
    for (let i = 0; i < offsets.length; i++) {
      const o = offsets[i];
      const al = a[i] * scaleA;
      const inv = 1 - al;
      frame[o] = (frame[o] * inv + r[i] * al + 0.5) | 0;
      frame[o + 1] = (frame[o + 1] * inv + g[i] * al + 0.5) | 0;
      frame[o + 2] = (frame[o + 2] * inv + b[i] * al + 0.5) | 0;
    }
  }
  if (fade < 0.998) {
    const k = Math.max(0, fade);
    for (let o = 0; o < frame.length; o += 4) {
      frame[o] = (frame[o] * k + 0.5) | 0;
      frame[o + 1] = (frame[o + 1] * k + 0.5) | 0;
      frame[o + 2] = (frame[o + 2] * k + 0.5) | 0;
    }
  }
  if (letterbox > 0) {
    const bar = Math.round(height * letterbox);
    const rowBytes = width * 4;
    frame.fill(0, 0, bar * rowBytes);
    frame.fill(0, (height - bar) * rowBytes, height * rowBytes);
    for (let o = 3; o < bar * rowBytes; o += 4) frame[o] = 255;
    for (let o = (height - bar) * rowBytes + 3; o < height * rowBytes; o += 4) frame[o] = 255;
  }
}

function buildShotUrl(port: number, shot: ShotSpec, initial: Record<string, unknown>): { url: string; waitExpr: string } {
  const q = new URLSearchParams({ ui: '0', offscreen: '1' });
  if (shot.query) for (const [k, v] of Object.entries(shot.query)) q.set(k, String(v));
  for (const [k, v] of Object.entries(initial)) {
    if (v !== undefined && k !== 'bones' && k !== 'like') q.set(k, String(v));
  }
  if (shot.kind === 'system') {
    q.set('system', shot.target ?? 'sunlike');
    return { url: `http://127.0.0.1:${port}/system.html?${q}`, waitExpr: '(window.__loaded && window.__frames > 3) || window.__error' };
  }
  if (shot.kind === 'planet') {
    q.set('planet', shot.target ?? 'temperate');
    return { url: `http://127.0.0.1:${port}/index.html?${q}`, waitExpr: 'window.__frames > 3 || window.__error' };
  }
  if (shot.kind === 'ground') {
    q.set('planet', shot.target ?? 'temperate');
    q.set('region', shot.region ?? 'forest');
    return { url: `http://127.0.0.1:${port}/ground.html?${q}`, waitExpr: 'window.__frames > 3 || window.__error' };
  }
  if (shot.kind === 'cosmos') {
    return { url: `http://127.0.0.1:${port}/cosmos.html?${q}`, waitExpr: 'window.__frames > 3 || window.__error' };
  }
  q.set('like', String(initial.like ?? shot.target ?? 'lion'));
  if (initial.bones) q.set('bones', '1');
  return { url: `http://127.0.0.1:${port}/creature.html?${q}`, waitExpr: 'window.__ready || window.__error' };
}

/** Runs a declarative storyboard JSON to produce either a preview contact sheet or a full 1080p60 MP4 trailer. */
export async function runDirector(storyboardPath: string, opts: FilmOptions = {}) {
  const board = JSON.parse(readFileSync(storyboardPath, 'utf8')) as Storyboard;
  const width = opts.width ?? board.width ?? 1920;
  const height = opts.height ?? board.height ?? 1080;
  const fps = opts.fps ?? board.fps ?? 60;
  const letterbox = board.letterbox ?? 0;
  const dataRoot = resolve(opts.dataDir ?? 'out');
  const outPath = resolve(opts.out ?? board.out ?? join('out', 'trailer.mp4'));
  mkdirSync(dirname(outPath), { recursive: true });

  const require = createRequire(import.meta.url);
  let playwright: { chromium: { launch(o: object): Promise<any> } };
  try {
    const paths = [process.cwd(), ...(process.env.NODE_PATH ?? '').split(delimiter).filter(Boolean)];
    playwright = require(require.resolve('playwright', { paths }));
  } catch {
    throw new Error('Playwright is not installed. Run: npm install --no-save playwright && npx playwright install chromium');
  }

  let frameResolve: ((buf: Uint8Array) => void) | null = null;
  const { server, port } = await startViewer(dataRoot, 0, '127.0.0.1', (buf) => {
    const cb = frameResolve;
    frameResolve = null;
    cb?.(buf);
  });
  const streamUrl = `http://127.0.0.1:${port}/__frame`;

  const { browser, hardware } = await launchWebGpuBrowser(playwright, Boolean(opts.cpu));
  const t0 = Date.now();
  process.stderr.write(`Director: "${board.title}" | ${width}x${height} @ ${fps}fps | GPU=${hardware ? 'hardware' : 'swiftshader'} | ${board.shots.length} shots\n`);

  const overlayPage = await browser.newPage({ viewport: { width, height } });
  const scenePage = await browser.newPage({ viewport: { width, height } });
  scenePage.on('console', (m: any) => { if (m.type() === 'error') process.stderr.write(`[viewer] ${m.text()}\n`); });
  scenePage.on('pageerror', (e: Error) => { process.stderr.write(`[pageerror] ${e.stack ?? e.message}\n`); });

  try {
    if (opts.preview) {
      const previewDir = join(dirname(outPath), 'preview');
      mkdirSync(previewDir, { recursive: true });
      const shotPngs: string[] = [];
      for (const shot of board.shots) {
        const s0 = Date.now();
        let frame: Uint8Array;
        const ovRaw = shot.overlay ? await renderOverlayRgba(overlayPage, width, height, shot.overlay, shot.kind === 'title') : null;
        const ov = ovRaw && shot.kind !== 'title' ? packSparseOverlay(ovRaw) : null;
        if (shot.kind === 'brandIntro') {
          if (!shot.source || shot.source === 'space-sandbox') {
            await prepareSpaceSandboxLogoPage(scenePage, port, width, height, shot.background ?? '#080f1c');
            const waitBuf = new Promise<Uint8Array>((r) => { frameResolve = r; });
            const markup = spaceSandboxLogoFrame(Math.min(LOGO_DURATION, shot.duration * 0.85));
            await scenePage.evaluate(({ m, u }: { m: string; u: string }) => (window as any).__renderLogoMarkup(m, u), { m: markup, u: streamUrl });
            frame = new Uint8Array(await waitBuf);
            postProcessFrame(frame, width, height, null, 0, 1, letterbox);
          } else {
            const code = await bundleBrandIntro(shot.source);
            if (code) {
              await prepareBrandIntroPage(scenePage, port, width, height, code, shot.background ?? '#080f1c');
              const waitBuf = new Promise<Uint8Array>((r) => { frameResolve = r; });
              await scenePage.evaluate(({ t, u }: { t: number; u: string }) => (window as any).__brandAt(t, u), { t: Math.min(5.6, shot.duration * 0.85), u: streamUrl });
              frame = new Uint8Array(await waitBuf);
              postProcessFrame(frame, width, height, null, 0, 1, letterbox);
            } else {
              frame = ovRaw ? new Uint8Array(ovRaw) : new Uint8Array(width * height * 4);
              postProcessFrame(frame, width, height, null, 0, 1, letterbox);
            }
          }
        } else if (shot.kind === 'title') {
          frame = ovRaw ? new Uint8Array(ovRaw) : new Uint8Array(width * height * 4);
          if (letterbox > 0) postProcessFrame(frame, width, height, null, 0, 1, letterbox);
        } else {
          const previewU = shot.id.includes('spider') ? 0.08 : 0.42;
          const mid = sampleKeys(shot.keys, previewU, shot.ease, shot.logKeys);
          const { url, waitExpr } = buildShotUrl(port, shot, mid);
          await scenePage.goto(url);
          await scenePage.waitForFunction(waitExpr, null, { timeout: 240000 });
          const err = await scenePage.evaluate('window.__error');
          if (err) throw new Error(`Shot ${shot.id}: ${err}`);
          const drawn = await scenePage.evaluate((d: any) => (window as any).__direct?.(d), mid);
          if (shot.kind !== 'creature') await scenePage.waitForFunction(`window.__frames > ${Number(drawn) + 1} || window.__error`, null, { timeout: 120000 });
          const waitBuf = new Promise<Uint8Array>((r) => { frameResolve = r; });
          await scenePage.evaluate((u: string) => (window as any).__streamFrame(u), streamUrl);
          frame = new Uint8Array(await waitBuf);
          postProcessFrame(frame, width, height, ov, 1, 1, letterbox);
        }
        const pngPath = join(previewDir, `${shot.id}.png`);
        const ff = spawnSync('ffmpeg', ['-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-i', 'pipe:0', '-frames:v', '1', pngPath], { input: Buffer.from(frame) });
        if (ff.status !== 0) throw new Error(`FFmpeg preview PNG failed for ${shot.id}: ${ff.stderr?.toString()}`);
        shotPngs.push(pngPath);
        process.stderr.write(`  preview ${shot.id} (${((Date.now() - s0) / 1000).toFixed(2)}s)\n`);
      }
      const cols = Math.min(3, Math.ceil(Math.sqrt(shotPngs.length)));
      const sheetPath = join(previewDir, 'contact-sheet.png');
      const inputs = shotPngs.flatMap((p) => ['-i', p]);
      const filter = `${shotPngs.map((_, i) => `[${i}:v]scale=480:270[v${i}]`).join(';')};${shotPngs.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${shotPngs.length}:layout=${shotPngs.map((_, i) => `${(i % cols) * 480}_${Math.floor(i / cols) * 270}`).join('|')}`;
      spawnSync('ffmpeg', ['-y', ...inputs, '-filter_complex', filter, sheetPath]);
      return { ok: true, mode: 'preview', hardware, sheet: sheetPath, shots: shotPngs, seconds: Number(((Date.now() - t0) / 1000).toFixed(2)) };
    }

    const shotStarts: number[] = [];
    let totalSeconds = 0;
    for (let si = 0; si < board.shots.length; si++) {
      const s = board.shots[si];
      const xf = si > 0 ? Math.min(s.crossfade ?? 0, s.duration * 0.45, board.shots[si - 1].duration * 0.45) : 0;
      totalSeconds -= xf;
      shotStarts.push(totalSeconds);
      totalSeconds += s.duration;
    }
    let audioPath: string | null = null;
    if (board.audio !== false) {
      audioPath = join(dirname(outPath), '.trailer-score.wav');
      writeFileSync(audioPath, buildTrailerWav(totalSeconds, shotStarts));
    }

    const encoder = detectEncoder(board.codec);
    const crf = board.crf ?? 17;
    const encArgs = encoder.includes('nvenc')
      ? ['-c:v', encoder, '-preset', 'p5', '-rc', 'vbr', '-cq', String(crf), '-b:v', '0', '-pix_fmt', 'yuv420p']
      : ['-c:v', encoder, '-preset', 'medium', '-crf', String(crf), '-pix_fmt', 'yuv420p'];
    const ffArgs = [
      '-y',
      '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', String(fps), '-i', 'pipe:0',
      ...(audioPath ? ['-i', audioPath, '-c:a', 'aac', '-b:a', '256k', '-shortest'] : []),
      ...encArgs, '-movflags', '+faststart', outPath,
    ];
    process.stderr.write(`Encoder: ${encoder} -> ${outPath}\n`);
    const ff = spawn('ffmpeg', ffArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
    let ffErr = '';
    ff.stderr.on('data', (d: Buffer) => { ffErr += d.toString(); });
    const ffDone = new Promise<number | null>((r) => ff.on('close', r));

    const writeFrame = (buf: Uint8Array) => new Promise<void>((resolveWrite, rejectWrite) => {
      if (ff.stdin.destroyed) { rejectWrite(new Error('FFmpeg stdin closed early')); return; }
      const ok = ff.stdin.write(Buffer.from(buf.buffer, buf.byteOffset, buf.byteLength));
      if (ok) resolveWrite(); else ff.stdin.once('drain', resolveWrite);
    });

    let totalFrames = 0;
    let lastPageKey = '';
    let carryFrames: Uint8Array[] = [];
    for (let si = 0; si < board.shots.length; si++) {
      const shot = board.shots[si];
      const nextShot = board.shots[si + 1];
      const s0 = Date.now();
      const count = Math.max(1, Math.round(shot.duration * fps));
      const inXf = si > 0 ? Math.min(carryFrames.length, Math.round((shot.crossfade ?? 0) * fps)) : 0;
      const outXf = nextShot ? Math.min(Math.floor(count * 0.45), Math.round((nextShot.crossfade ?? 0) * fps)) : 0;
      const ovRaw = shot.overlay ? await renderOverlayRgba(overlayPage, width, height, shot.overlay, shot.kind === 'title') : null;
      const ov = ovRaw && shot.kind !== 'title' ? packSparseOverlay(ovRaw) : null;
      const fIn = inXf > 0 ? 0 : (shot.fadeIn ?? 0.35);
      const fOut = outXf > 0 ? 0 : (shot.fadeOut ?? 0.35);
      const ovIn = shot.overlay?.fadeIn ?? 0.45;
      const ovOut = shot.overlay?.fadeOut ?? 0.45;
      const ovStart = inXf > 0 ? Math.max(0.18, (shot.crossfade ?? 0) * 0.45) : 0.12;
      const ovEndMargin = outXf > 0 ? Math.max(0.22, (nextShot?.crossfade ?? 0) * 0.65) : 0.15;

      let brandMode: 'none' | 'builtin' | 'external' = 'none';
      if (shot.kind === 'brandIntro') {
        if (!shot.source || shot.source === 'space-sandbox') {
          await prepareSpaceSandboxLogoPage(scenePage, port, width, height, shot.background ?? '#080f1c');
          lastPageKey = 'brandIntro|space-sandbox';
          brandMode = 'builtin';
        } else {
          const code = await bundleBrandIntro(shot.source);
          if (code) {
            await prepareBrandIntroPage(scenePage, port, width, height, code, shot.background ?? '#080f1c');
            lastPageKey = `brandIntro|${shot.source}`;
            brandMode = 'external';
          }
        }
      } else if (shot.kind !== 'title') {
        const firstParams = sampleKeys(shot.keys, 0, shot.ease, shot.logKeys);
        const pageKey = `${shot.kind}|${shot.target ?? ''}|${shot.region ?? ''}|${JSON.stringify(shot.query ?? {})}`;
        if (pageKey !== lastPageKey) {
          const { url, waitExpr } = buildShotUrl(port, shot, firstParams);
          await scenePage.goto(url);
          await scenePage.waitForFunction(waitExpr, null, { timeout: 240000 });
          const err = await scenePage.evaluate('window.__error');
          if (err) throw new Error(`Shot ${shot.id}: ${err}`);
          lastPageKey = pageKey;
        }
      }

      const nextCarry: Uint8Array[] = [];
      for (let f = 0; f < count; f++) {
        const u = count > 1 ? f / (count - 1) : 0;
        const sec = f / fps;
        const fade = Math.min(fIn > 0 ? clamp01(sec / fIn) : 1, fOut > 0 ? clamp01((shot.duration - sec) / fOut) : 1);
        const ovAlpha = Math.min(ovIn > 0 ? clamp01((sec - ovStart) / ovIn) : 1, ovOut > 0 ? clamp01((shot.duration - sec - ovEndMargin) / ovOut) : 1);
        let frame: Uint8Array;
        if (shot.kind === 'brandIntro' && brandMode === 'builtin') {
          const waitBuf = new Promise<Uint8Array>((r) => { frameResolve = r; });
          const markup = spaceSandboxLogoFrame(sec);
          await scenePage.evaluate(({ m, urlStr }: { m: string; urlStr: string }) => (window as any).__renderLogoMarkup(m, urlStr), { m: markup, urlStr: streamUrl });
          frame = new Uint8Array(await waitBuf);
        } else if (shot.kind === 'brandIntro' && brandMode === 'external') {
          const waitBuf = new Promise<Uint8Array>((r) => { frameResolve = r; });
          await scenePage.evaluate(({ t, urlStr }: { t: number; urlStr: string }) => (window as any).__brandAt(t, urlStr), { t: sec, urlStr: streamUrl });
          frame = new Uint8Array(await waitBuf);
        } else if (shot.kind === 'title' || shot.kind === 'brandIntro') {
          frame = ovRaw ? new Uint8Array(ovRaw) : new Uint8Array(width * height * 4);
        } else {
          const params = sampleKeys(shot.keys, u, shot.ease, shot.logKeys);
          const drawn = await scenePage.evaluate((d: any) => (window as any).__direct(d), params);
          if (shot.kind !== 'creature') {
            await scenePage.waitForFunction(`window.__frames > ${Number(drawn)} || window.__error`, null, { timeout: 60000 });
          }
          const waitBuf = new Promise<Uint8Array>((r) => { frameResolve = r; });
          await scenePage.evaluate((urlStr: string) => (window as any).__streamFrame(urlStr), streamUrl);
          frame = new Uint8Array(await waitBuf);
        }

        // Keep clean full-resolution frames for natural lossless dissolve into the next scene.
        if (outXf > 0 && f >= count - outXf) {
          nextCarry.push(frame);
          continue;
        }

        if (f < inXf) {
          const prev = carryFrames[f];
          const mix = easeValue((f + 1) / (inXf + 1), 'smooth');
          const inv = 1 - mix;
          for (let k = 0; k < frame.length; k += 4) {
            frame[k] = (prev[k] * inv + frame[k] * mix + 0.5) | 0;
            frame[k + 1] = (prev[k + 1] * inv + frame[k + 1] * mix + 0.5) | 0;
            frame[k + 2] = (prev[k + 2] * inv + frame[k + 2] * mix + 0.5) | 0;
          }
        }
        postProcessFrame(frame, width, height, brandMode !== 'none' ? null : ov, ovAlpha, fade, letterbox);
        await writeFrame(frame);
        totalFrames++;
      }
      carryFrames = nextCarry;
      const elapsed = (Date.now() - s0) / 1000;
      process.stderr.write(`  shot ${shot.id.padEnd(20)} ${count} frames in ${elapsed.toFixed(1)}s (${(count / Math.max(elapsed, 0.01)).toFixed(1)} fps)\n`);
    }
    for (const rem of carryFrames) {
      postProcessFrame(rem, width, height, null, 0, 1, letterbox);
      await writeFrame(rem);
      totalFrames++;
    }

    ff.stdin.end();
    const code = await ffDone;
    if (audioPath && existsSync(audioPath)) unlinkSync(audioPath);
    if (code !== 0) throw new Error(`FFmpeg exited with ${code}:\n${ffErr.slice(-800)}`);
    const seconds = Number(((Date.now() - t0) / 1000).toFixed(2));
    return { ok: true, out: outPath, width, height, fps, frames: totalFrames, durationS: Number(totalSeconds.toFixed(2)), encoder, hardware, seconds };
  } finally {
    await browser.close();
    server.close();
  }
}
