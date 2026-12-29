// Live on-screen performance telemetry & frame-time sparkline HUD shared across WebGPU viewers.
// Displays smoothed FPS, frame time (avg & p95), rolling 90-frame sparkline graph,
// triangle/draw counts from window.__drawn, render resolution, active Detail/LOD preset,
// GPU adapter info, and a one-click Copy Spec Report button.

const SAMPLES = 90;

export function fmtCount(n) {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}k`;
  return String(Math.round(n));
}

function gpuName(adapter) {
  const info = adapter?.info;
  if (!info) return 'WebGPU';
  return info.description || [info.vendor, info.architecture].filter(Boolean).join(' ') || 'WebGPU';
}

/** Creates an unobtrusive performance HUD overlay. Automatically hidden in offscreen / ui=0 mode. */
export function createPerfHud({ kind = 'ground', adapter = null } = {}) {
  const params = new URLSearchParams(location.search);
  const silent = params.get('offscreen') === '1' || params.get('ui') === '0';
  const gpu = gpuName(adapter);
  const ring = new Float32Array(SAMPLES);
  let head = 0, filled = 0, prevNow = 0, lastPaint = 0;
  let hidden = localStorage.getItem('perf-hud') === '0';

  const state = {
    kind, gpu, fps: 0, ms: 0, p95Ms: 0, low1Fps: 0,
    w: 0, h: 0, scale: 1, detail: 'full', lod: 1,
    triangles: 0, shadow: 0, draws: 0, plants: 0,
  };
  window.__perf = state;

  if (silent) {
    return {
      tick(now, info) {
        if (prevNow > 0) {
          const dt = Math.min(250, Math.max(0.1, now - prevNow));
          ring[head] = dt;
          head = (head + 1) % SAMPLES;
          if (filled < SAMPLES) filled++;
          state.ms = dt;
          state.fps = 1000 / dt;
        }
        prevNow = now;
        if (info) Object.assign(state, info);
        if (info?.drawn) {
          state.triangles = info.drawn.triangles ?? 0;
          state.shadow = info.drawn.shadow ?? 0;
          state.draws = info.drawn.draws ?? 0;
          state.plants = info.drawn.plants ?? 0;
        }
      },
    };
  }

  const root = document.createElement('aside');
  root.id = 'perfHud';
  if (document.getElementById('info')) root.classList.add('perf-lower');
  root.setAttribute('aria-label', 'Performance metrics');
  root.innerHTML = `
    <div class="perf-head">
      <span class="perf-fps" id="perfFps">-- fps</span>
      <span class="perf-ms" id="perfMs">-- ms</span>
      <button type="button" class="perf-btn" id="perfCopy" title="Copy spec report for bug or performance reports">Copy</button>
      <button type="button" class="perf-btn perf-min" id="perfToggle" title="Toggle performance graph (P)">–</button>
    </div>
    <div class="perf-body" id="perfBody">
      <canvas id="perfGraph" width="196" height="38" aria-label="Frame time sparkline"></canvas>
      <div class="perf-rows" id="perfRows"></div>
    </div>
  `;
  document.body.appendChild(root);

  const elFps = root.querySelector('#perfFps');
  const elMs = root.querySelector('#perfMs');
  const elBody = root.querySelector('#perfBody');
  const elRows = root.querySelector('#perfRows');
  const elToggle = root.querySelector('#perfToggle');
  const elCopy = root.querySelector('#perfCopy');
  const graph = root.querySelector('#perfGraph');
  const ctx = graph.getContext('2d');

  const applyCollapsed = () => {
    elBody.hidden = hidden;
    elToggle.textContent = hidden ? '+' : '–';
    root.classList.toggle('collapsed', hidden);
  };
  applyCollapsed();

  const toggle = () => {
    hidden = !hidden;
    localStorage.setItem('perf-hud', hidden ? '0' : '1');
    applyCollapsed();
  };
  elToggle.addEventListener('click', toggle);
  window.addEventListener('keydown', (e) => {
    if (e.key.toLowerCase() !== 'p' || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName ?? '')) return;
    toggle();
  });

  elCopy.addEventListener('click', async () => {
    const lines = [
      `Space Sandbox Perf Report (${state.kind})`,
      `GPU: ${state.gpu}`,
      `Render: ${state.w}x${state.h} (${Math.round(state.scale * 100)}%) | Detail: ${state.detail} (LOD ${state.lod.toFixed(2)}x)`,
      `Perf: ${state.fps.toFixed(1)} fps | avg ${state.ms.toFixed(1)} ms | p95 ${state.p95Ms.toFixed(1)} ms | 1% low ${state.low1Fps.toFixed(1)} fps`,
    ];
    if (state.triangles > 0 || state.draws > 0) {
      lines.push(`Scene: ${fmtCount(state.triangles)} tris (+${fmtCount(state.shadow)} shadow) | ${state.draws} draws | ${fmtCount(state.plants)} plants`);
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      elCopy.textContent = 'Copied';
      setTimeout(() => { elCopy.textContent = 'Copy'; }, 1400);
    } catch {
      elCopy.textContent = 'Err';
      setTimeout(() => { elCopy.textContent = 'Copy'; }, 1400);
    }
  });

  function drawGraph() {
    if (hidden || !ctx) return;
    const W = graph.width, H = graph.height, maxMs = 50;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(4, 12, 18, 0.72)';
    ctx.fillRect(0, 0, W, H);

    // 60 fps (16.7 ms) and 30 fps (33.3 ms) reference lines.
    ctx.setLineDash([2, 2]);
    ctx.lineWidth = 1;
    for (const [ms, col] of [[16.67, 'rgba(95, 240, 255, 0.28)'], [33.33, 'rgba(255, 176, 64, 0.28)']]) {
      const y = Math.round(H - (ms / maxMs) * H) + 0.5;
      ctx.strokeStyle = col;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    }
    ctx.setLineDash([]);

    const step = W / SAMPLES;
    for (let i = 0; i < filled; i++) {
      const idx = (head - filled + i + SAMPLES) % SAMPLES;
      const ms = ring[idx];
      const barH = Math.max(1, Math.min(H, (ms / maxMs) * H));
      ctx.fillStyle = ms <= 18 ? '#5ff0ff' : ms <= 34 ? '#ffb040' : '#ff5e6c';
      ctx.fillRect(Math.floor(i * step), H - barH, Math.max(1, Math.ceil(step) - 1), barH);
    }
  }

  return {
    tick(now, info) {
      if (prevNow > 0) {
        const dt = Math.min(250, Math.max(0.1, now - prevNow));
        ring[head] = dt;
        head = (head + 1) % SAMPLES;
        if (filled < SAMPLES) filled++;
      }
      prevNow = now;
      if (info) {
        state.w = info.w ?? state.w;
        state.h = info.h ?? state.h;
        state.scale = info.scale ?? state.scale;
        state.detail = info.detail ?? state.detail;
        state.lod = info.lod ?? state.lod;
        if (info.drawn) {
          state.triangles = info.drawn.triangles ?? 0;
          state.shadow = info.drawn.shadow ?? 0;
          state.draws = info.drawn.draws ?? 0;
          state.plants = info.drawn.plants ?? 0;
        }
      }
      if (now - lastPaint < 200 || filled === 0) return;
      lastPaint = now;

      let sum = 0;
      const sorted = new Float32Array(filled);
      for (let i = 0; i < filled; i++) {
        const v = ring[(head - filled + i + SAMPLES) % SAMPLES];
        sum += v;
        sorted[i] = v;
      }
      sorted.sort();
      const avg = sum / filled;
      const p95 = sorted[Math.min(filled - 1, Math.floor(filled * 0.95))];
      const p99 = sorted[Math.min(filled - 1, Math.floor(filled * 0.99))];
      state.ms = avg;
      state.fps = 1000 / Math.max(0.1, avg);
      state.p95Ms = p95;
      state.low1Fps = 1000 / Math.max(0.1, p99);

      const tone = state.fps >= 50 ? 'good' : state.fps >= 25 ? 'warn' : 'bad';
      elFps.textContent = `${Math.round(state.fps)} fps`;
      elFps.dataset.tone = tone;
      elMs.textContent = `${avg.toFixed(1)} ms`;

      if (!hidden) {
        drawGraph();
        const tris = state.triangles > 0
          ? `<div class="perf-row"><span>Tris</span><b>${fmtCount(state.triangles)}${state.shadow > 0 ? ` <em>+${fmtCount(state.shadow)} shd</em>` : ''}</b></div>`
            + `<div class="perf-row"><span>Draws</span><b>${state.draws} · ${fmtCount(state.plants)} inst</b></div>`
          : '';
        elRows.innerHTML = `${tris}`
          + `<div class="perf-row"><span>Frame</span><b>p95 ${p95.toFixed(1)} ms · 1% ${Math.round(state.low1Fps)}</b></div>`
          + `<div class="perf-row"><span>Res</span><b>${state.w}×${state.h} (${Math.round(state.scale * 100)}%)</b></div>`
          + `<div class="perf-row"><span>Detail</span><b>${state.detail}${state.kind === 'ground' ? ` · LOD ${state.lod.toFixed(2)}×` : ''}</b></div>`
          + `<div class="perf-row perf-gpu"><span>GPU</span><b title="${gpu}">${gpu}</b></div>`;
      }
    },
  };
}
