// The time bar: play, speed, the date, and a track of dated events to scrub or jump to.
// A page gives it a clock to read and set, and a function that lists events between two times.
const YEAR = 365.25;
const SPANS = [[1, '1 year'], [10, '10 years'], [100, '100 years'], [1000, '1,000 years']];
const SPEEDS = [[1 / 86400, 'Real time'], [1 / 24, '1 hour'], [0.25, '6 hours'], [1, '1 day'], [3, '3 days'], [10, '10 days'], [30, '1 month'], [YEAR, '1 year'], [YEAR * 10, '10 years']];

export const dateText = (years) => {
  const y = Math.floor(years), d = Math.floor((years - y) * YEAR) + 1;
  return `Year ${y.toLocaleString('en')}, day ${d}`;
};

/**
 * host: the element to fill.
 * clock: { time(): years, jump(years), paused(): boolean, setPaused(boolean) }
 * events(from, to): [{ time, kind, body, title, detail }]
 * onEvent(event): called when an event is chosen, after the jump.
 */
export function createTimeline(host, { clock, events, onEvent, speed = 1 }) {
  host.classList.add('timeline');
  host.innerHTML = `
    <div class="tl-controls">
      <button type="button" data-act="prev" aria-label="Previous event" title="Previous event ([)">&#9198;</button>
      <button type="button" data-act="play" id="play" aria-label="Pause" title="Pause or play (Space)">Pause</button>
      <button type="button" data-act="next" aria-label="Next event" title="Next event (])">&#9197;</button>
    </div>
    <div class="tl-date"><strong id="clock"></strong><span class="tl-note" aria-live="polite"></span></div>
    <div class="tl-track" role="slider" tabindex="0" aria-label="Date" aria-valuemin="0"><div class="tl-years"></div><div class="tl-events"></div><div class="tl-now"></div></div>
    <label class="tl-pick">Each second <select data-pick="speed">${SPEEDS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>
    <label class="tl-pick">Show <select data-pick="span">${SPANS.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select></label>`;
  const q = (s) => host.querySelector(s);
  const track = q('.tl-track'), now = q('.tl-now'), note = q('.tl-note'), play = q('[data-act=play]'), date = q('#clock');
  const speedPick = q('[data-pick=speed]'), spanPick = q('[data-pick=span]');
  // The nearest listed speed to the one asked for.
  speedPick.value = String(SPEEDS.reduce((a, b) => (Math.abs(b[0] - speed) < Math.abs(a[0] - speed) ? b : a))[0]);
  spanPick.value = '10';
  let from = 0, span = 10, shown = [], key = '';

  function layout() {
    span = Number(spanPick.value);
    const t = clock.time();
    // Pages of the calendar: the track only moves when the date leaves it.
    const page = Math.floor(t / span) * span;
    const next = `${page}/${span}/${events.version ?? 0}`;
    if (next === key) return;
    key = next; from = page;
    shown = events(from, from + span);
    // Too many marks to tell apart: keep the rarer kind.
    if (shown.length > 120) shown = shown.filter((e) => e.kind !== 'shower');
    if (shown.length > 200) shown = shown.slice(0, 200);
    q('.tl-years').innerHTML = Array.from({ length: 11 }, (_, i) => `<span style="left:${i * 10}%">${i < 10 ? (from + (span * i) / 10).toLocaleString('en', { maximumFractionDigits: 1 }) : ''}</span>`).join('');
    const box = q('.tl-events');
    box.textContent = '';
    for (const e of shown) {
      const mark = document.createElement('button');
      mark.type = 'button'; mark.tabIndex = -1;
      mark.className = `tl-mark ${e.kind}`;
      mark.style.left = `${((e.time - from) / span) * 100}%`;
      mark.title = `${dateText(e.time)}: ${e.title}${e.detail ? `, ${e.detail}` : ''}`;
      mark.setAttribute('aria-label', mark.title);
      mark.addEventListener('pointerdown', (ev) => ev.stopPropagation());
      mark.addEventListener('click', (ev) => { ev.stopPropagation(); choose(e); });
      box.appendChild(mark);
    }
    track.setAttribute('aria-valuemin', String(from)); track.setAttribute('aria-valuemax', String(from + span));
  }

  function choose(e) {
    clock.jump(e.time);
    note.textContent = `${e.title}${e.detail ? `, ${e.detail}` : ''}`;
    onEvent?.(e);
  }
  /** Jumps to the next event after now, or the one before it, looking up to ten spans away. */
  function step(way) {
    const t = clock.time(), gap = 1e-4;
    for (let k = 1; k <= 1000; k *= 10) {
      const list = way > 0 ? events(t + gap, t + span * k) : events(t - span * k, t - gap);
      if (list.length) { choose(way > 0 ? list[0] : list[list.length - 1]); return; }
    }
  }
  host.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'play') clock.setPaused(!clock.paused());
    if (act === 'prev') step(-1);
    if (act === 'next') step(1);
  });
  const scrub = (e) => { const box = track.getBoundingClientRect(); clock.jump(from + Math.max(0, Math.min(0.9999, (e.clientX - box.left) / box.width)) * span); note.textContent = ''; };
  track.addEventListener('pointerdown', (e) => { track.setPointerCapture(e.pointerId); scrub(e); });
  track.addEventListener('pointermove', (e) => { if (track.hasPointerCapture(e.pointerId)) scrub(e); });
  track.addEventListener('keydown', (e) => {
    const move = { ArrowLeft: -1, ArrowRight: 1, PageDown: -10, PageUp: 10 }[e.key];
    if (move) { e.preventDefault(); clock.jump(clock.time() + (move * span) / 200); }
  });
  window.addEventListener('keydown', (e) => {
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key === '[') step(-1);
    if (e.key === ']') step(1);
  });

  return {
    daysPerSecond: () => Number(speedPick.value),
    /** Call once a frame. */
    draw() {
      layout();
      const t = clock.time();
      const text = dateText(t);
      if (date.textContent !== text) { date.textContent = text; track.setAttribute('aria-valuenow', t.toFixed(3)); track.setAttribute('aria-valuetext', text); }
      now.style.left = `${((t - from) / span) * 100}%`;
      const label = clock.paused() ? 'Play' : 'Pause';
      if (play.textContent !== label) { play.textContent = label; play.setAttribute('aria-label', label); }
    },
    refresh() { key = ''; },
  };
}
