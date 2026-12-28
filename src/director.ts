// Agent-native hardware-GPU trailer director for Space Sandbox.
// Reads a declarative JSON storyboard, drives all four WebGPU viewers via window.__direct(),
// streams raw RGBA frames directly into FFmpeg NVENC (zero base64/PNG round-trips),
// composites crisp typography title cards, letterbox bars & fades, and mixes a synced soundtrack.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { startViewer } from './serve.ts';
import { buildTrailerWav } from './soundtrack.ts';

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
  position?: 'center' | 'bottom-left' | 'bottom-center';
  fadeIn?: number;
  fadeOut?: number;
}

export interface ShotSpec {
  id: string;
  kind: 'system' | 'planet' | 'ground' | 'creature' | 'cosmos' | 'title';
  target?: string;
  region?: string;
  query?: Record<string, string | number>;
  duration: number;
  ease?: 'linear' | 'smooth' | 'inOut' | 'out';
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

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function easeValue(t: number, mode: ShotSpec['ease'] = 'inOut'): number {
  const u = clamp01(t);
  if (mode === 'linear') return u;
  if (mode === 'out') return 1 - Math.pow(1 - u, 3);
  if (mode === 'smooth') return u * u * (3 - 2 * u);
  return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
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
  let i = 0;
  while (i + 1 < sorted.length - 1 && sorted[i + 1].at <= clamped) i++;
  const a = sorted[i];
  const b = sorted[Math.min(sorted.length - 1, i + 1)];
  const span = Math.max(1e-6, b.at - a.at);
  const local = easeValue((clamped - a.at) / span, ease);
  const logSet = new Set(logKeys ?? ['d']);
  const out: Record<string, unknown> = {};
  for (const k of NUMERIC_KEYS) {
    const va = a[k];
    const vb = b[k];
    if (typeof va === 'number' && typeof vb === 'number') {
      out[k] = logSet.has(k) && va > 0 && vb > 0 ? Math.exp(Math.log(va) + (Math.log(vb) - Math.log(va)) * local) : va + (vb - va) * local;
    } else if (typeof va === 'number') out[k] = va;
    else if (typeof vb === 'number') out[k] = vb;
  }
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
    // Full Chromium (channel: 'chromium') exposes native D3D12/Vulkan hardware WebGPU on Windows/Linux/macOS.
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

/** Renders a crisp transparent RGBA overlay layer using Chromium's native text/CSS engine once per shot. */
async function renderOverlayRgba(page: any, width: number, height: number, overlay: ShotOverlay, opaqueBg = false): Promise<Uint8Array> {
  const pos = overlay.position ?? 'center';
  const align = pos === 'bottom-left' ? 'flex-end; align-items: flex-start; padding: 0 0 11% 7%; text-align: left'
    : pos === 'bottom-center' ? 'flex-end; align-items: center; padding: 0 0 10.5% 0; text-align: center'
      : 'center; align-items: center; padding: 0 8%; text-align: center';
  const html = `<!doctype html><html><head><style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: ${width}px; height: ${height}px; overflow: hidden; background: ${opaqueBg ? 'radial-gradient(ellipse at 50% 48%, #0d1624 0%, #05080f 65%, #020306 100%)' : 'transparent'}; font-family: "Segoe UI", system-ui, -apple-system, sans-serif; color: #f6f8fc; }
    .wrap { width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: ${align}; }
    .eyebrow { font-size: ${Math.round(height * 0.017)}px; font-weight: 600; letter-spacing: 0.34em; text-transform: uppercase; color: #7cc7ff; margin-bottom: ${Math.round(height * 0.012)}px; text-shadow: 0 2px 14px rgba(0,0,0,0.85); }
    .title { font-size: ${Math.round(height * (pos === 'center' ? 0.072 : 0.044))}px; font-weight: 700; letter-spacing: ${pos === 'center' ? '0.16em' : '0.06em'}; line-height: 1.08; color: #ffffff; text-shadow: 0 6px 32px rgba(0,0,0,0.88), 0 1px 4px rgba(0,0,0,0.9); }
    .rule { width: ${Math.round(width * (pos === 'center' ? 0.08 : 0.045))}px; height: 2px; background: linear-gradient(90deg, #56b9ff, #ffd58a); margin: ${Math.round(height * 0.016)}px ${pos === 'bottom-left' ? '0' : 'auto'}; opacity: 0.9; }
    .sub { font-size: ${Math.round(height * (pos === 'center' ? 0.024 : 0.02))}px; font-weight: 400; letter-spacing: 0.08em; color: rgba(232, 240, 250, 0.92); max-width: 72%; text-shadow: 0 3px 18px rgba(0,0,0,0.92); }
  </style></head><body><div class="wrap">
    ${overlay.eyebrow ? `<div class="eyebrow">${escapeHtml(overlay.eyebrow)}</div>` : ''}
    ${overlay.title ? `<div class="title">${escapeHtml(overlay.title)}</div>` : ''}
    ${overlay.title && overlay.subtitle ? `<div class="rule"></div>` : ''}
    ${overlay.subtitle ? `<div class="sub">${escapeHtml(overlay.subtitle)}</div>` : ''}
  </div></body></html>`;
  await page.setViewportSize({ width, height });
  await page.setContent(html);
  const png: Buffer = await page.screenshot({ type: 'png', omitBackground: !opaqueBg });
  // Decode PNG to raw RGBA via OffscreenCanvas in the same page (zero extra Node dependencies).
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

/** Alpha-composites a pre-rendered overlay, optional cinematic letterbox bars, and fade-to-black in place on RGBA. */
function postProcessFrame(
  frame: Uint8Array,
  width: number,
  height: number,
  overlay: Uint8Array | null,
  overlayAlpha: number,
  fade: number,
  letterbox: number,
): void {
  const total = width * height;
  if (overlay && overlayAlpha > 0.002) {
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const a = (overlay[o + 3] / 255) * overlayAlpha;
      if (a > 0.002) {
        const inv = 1 - a;
        frame[o] = Math.round(frame[o] * inv + overlay[o] * a);
        frame[o + 1] = Math.round(frame[o + 1] * inv + overlay[o + 1] * a);
        frame[o + 2] = Math.round(frame[o + 2] * inv + overlay[o + 2] * a);
      }
    }
  }
  if (fade < 0.998) {
    const k = Math.max(0, fade);
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      frame[o] = Math.round(frame[o] * k);
      frame[o + 1] = Math.round(frame[o + 1] * k);
      frame[o + 2] = Math.round(frame[o + 2] * k);
    }
  }
  if (letterbox > 0) {
    const bar = Math.round(height * letterbox);
    const rowBytes = width * 4;
    frame.fill(0, 0, bar * rowBytes);
    frame.fill(0, (height - bar) * rowBytes, height * rowBytes);
    // Keep opaque alpha on black letterbox bars.
    for (let y = 0; y < bar; y++) for (let x = 0; x < width; x++) frame[(y * width + x) * 4 + 3] = 255;
    for (let y = height - bar; y < height; y++) for (let x = 0; x < width; x++) frame[(y * width + x) * 4 + 3] = 255;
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
  // Creature Lab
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

  let playwright: any;
  try { playwright = await import('playwright'); } catch {
    throw new Error('Playwright is not installed. Run: npm install --no-save playwright && npx playwright install chromium');
  }

  // Reuse startViewer() so all /api/* and /data/* routes work identically to the live app, plus POST /__frame raw RGBA intake.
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
    // Preview mode: capture 1 hero frame (u = 0.5) per shot and assemble a contact sheet PNG.
    if (opts.preview) {
      const previewDir = join(dirname(outPath), 'preview');
      mkdirSync(previewDir, { recursive: true });
      const shotPngs: string[] = [];
      for (const shot of board.shots) {
        const s0 = Date.now();
        let frame: Uint8Array;
        const ov = shot.overlay ? await renderOverlayRgba(overlayPage, width, height, shot.overlay, shot.kind === 'title') : null;
        if (shot.kind === 'title') {
          frame = ov ? new Uint8Array(ov) : new Uint8Array(width * height * 4);
        } else {
          const mid = sampleKeys(shot.keys, 0.5, shot.ease, shot.logKeys);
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
          if (ov) postProcessFrame(frame, width, height, ov, 1, 1, letterbox);
          else if (letterbox > 0) postProcessFrame(frame, width, height, null, 0, 1, letterbox);
        }
        const pngPath = join(previewDir, `${shot.id}.png`);
        const ff = spawnSync('ffmpeg', ['-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-i', 'pipe:0', '-frames:v', '1', pngPath], { input: Buffer.from(frame) });
        if (ff.status !== 0) throw new Error(`FFmpeg preview PNG failed for ${shot.id}: ${ff.stderr?.toString()}`);
        shotPngs.push(pngPath);
        process.stderr.write(`  preview ${shot.id} (${((Date.now() - s0) / 1000).toFixed(2)}s)\n`);
      }
      // Build a tiled contact sheet PNG.
      const cols = Math.min(4, Math.ceil(Math.sqrt(shotPngs.length)));
      const rows = Math.ceil(shotPngs.length / cols);
      const sheetPath = join(previewDir, 'contact-sheet.png');
      const inputs = shotPngs.flatMap((p) => ['-i', p]);
      const filter = `${shotPngs.map((_, i) => `[${i}:v]scale=480:270[v${i}]`).join(';')};${shotPngs.map((_, i) => `[v${i}]`).join('')}xstack=inputs=${shotPngs.length}:layout=${shotPngs.map((_, i) => `${(i % cols) * 480}_${Math.floor(i / cols) * 270}`).join('|')}`;
      spawnSync('ffmpeg', ['-y', ...inputs, '-filter_complex', filter, sheetPath]);
      return { ok: true, mode: 'preview', hardware, sheet: sheetPath, shots: shotPngs, seconds: Number(((Date.now() - t0) / 1000).toFixed(2)) };
    }

    // Full motion render: compute timeline (accounting for crossfade overlaps), synthesize audio WAV, and stream raw RGBA straight to FFmpeg NVENC.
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
      const ov = shot.overlay ? await renderOverlayRgba(overlayPage, width, height, shot.overlay, shot.kind === 'title') : null;
      const fIn = inXf > 0 ? 0 : (shot.fadeIn ?? 0.35);
      const fOut = outXf > 0 ? 0 : (shot.fadeOut ?? 0.35);
      const ovIn = shot.overlay?.fadeIn ?? 0.45;
      const ovOut = shot.overlay?.fadeOut ?? 0.45;

      if (shot.kind !== 'title') {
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
        const ovAlpha = Math.min(ovIn > 0 ? clamp01((sec - 0.15) / ovIn) : 1, ovOut > 0 ? clamp01((shot.duration - sec - 0.1) / ovOut) : 1);
        let frame: Uint8Array;
        if (shot.kind === 'title') {
          frame = ov ? new Uint8Array(ov) : new Uint8Array(width * height * 4);
          postProcessFrame(frame, width, height, null, 0, fade, letterbox);
        } else {
          const params = sampleKeys(shot.keys, u, shot.ease, shot.logKeys);
          const drawn = await scenePage.evaluate((d: any) => (window as any).__direct(d), params);
          if (shot.kind !== 'creature') {
            await scenePage.waitForFunction(`window.__frames > ${Number(drawn)} || window.__error`, null, { timeout: 60000 });
          }
          const waitBuf = new Promise<Uint8Array>((r) => { frameResolve = r; });
          await scenePage.evaluate((urlStr: string) => (window as any).__streamFrame(urlStr), streamUrl);
          frame = new Uint8Array(await waitBuf);
          postProcessFrame(frame, width, height, ov, ovAlpha, fade, letterbox);
        }
        // Motion-to-motion cross-dissolve with outgoing frames from previous shot.
        if (f < inXf) {
          const prev = carryFrames[f];
          const mix = easeValue((f + 1) / (inXf + 1), 'smooth');
          const inv = 1 - mix;
          for (let k = 0; k < frame.length; k += 4) {
            frame[k] = Math.round(prev[k] * inv + frame[k] * mix);
            frame[k + 1] = Math.round(prev[k + 1] * inv + frame[k + 1] * mix);
            frame[k + 2] = Math.round(prev[k + 2] * inv + frame[k + 2] * mix);
          }
        }
        if (outXf > 0 && f >= count - outXf) {
          nextCarry.push(frame);
        } else {
          await writeFrame(frame);
          totalFrames++;
        }
      }
      carryFrames = nextCarry;
      const elapsed = (Date.now() - s0) / 1000;
      process.stderr.write(`  shot ${shot.id.padEnd(18)} ${count} frames in ${elapsed.toFixed(1)}s (${(count / Math.max(elapsed, 0.01)).toFixed(1)} fps)\n`);
    }
    for (const rem of carryFrames) { await writeFrame(rem); totalFrames++; }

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
