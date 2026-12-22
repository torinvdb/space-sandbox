// Camera mode: the scene alone, with a frame to compose in and a button that saves a picture.

const SHAPES = [['Fill the window', 0], ['16:9', 16 / 9], ['2.39:1', 2.39], ['3:2', 3 / 2], ['1:1', 1], ['4:5', 4 / 5], ['9:16', 9 / 16]];

/** The largest box of a shape that fits, centred. A shape of 0 fills it. */
export function fitShape(width, height, shape) {
  if (!shape) return { left: 0, top: 0, width, height };
  const w = Math.min(width, height * shape), h = w / shape;
  return { left: Math.round((width - w) / 2), top: Math.round((height - h) / 2), width: Math.round(w), height: Math.round(h) };
}

export function createCamera(bar, { picture, name, onChange, icon }) {
  bar.innerHTML = `
    <label>Shape <select id="cameraShape">${SHAPES.map(([label, v]) => `<option value="${v}">${label}</option>`).join('')}</select></label>
    <label class="toggle"><input id="cameraGrid" type="checkbox"> Thirds</label>
    <div id="cameraLens" data-mirror="lens exposure"></div>
    <button type="button" class="btn primary" id="cameraTake">${icon('still')}Take picture</button>
    <button type="button" class="btn" id="cameraExit">Done</button>
    <span id="cameraNote" role="status"></span>`;
  const q = (id) => bar.querySelector(`#${id}`), shape = q('cameraShape'), grid = q('cameraGrid'), note = q('cameraNote');
  let on = false;

  function fit() {
    const host = document.querySelector('#stageHost');
    if (!host) return;
    if (!on) { host.removeAttribute('style'); host.classList.remove('thirds'); return; }
    const box = fitShape(innerWidth, innerHeight, Number(shape.value));
    for (const [k, v] of Object.entries(box)) host.style.setProperty(k, `${v}px`, 'important');
    host.style.setProperty('right', 'auto', 'important'); host.style.setProperty('bottom', 'auto', 'important');
    host.classList.toggle('thirds', grid.checked);
  }
  function set(value) {
    if (value === on) return;
    on = value;
    document.body.classList.toggle('clean', on);
    bar.hidden = !on;
    note.textContent = '';
    fit();
    onChange(on);
    if (on) q('cameraTake').focus();
  }
  async function take() {
    note.textContent = 'Saving';
    try {
      const blob = await picture(), link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${name()}.png`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      note.textContent = `Saved ${link.download}`;
    } catch (err) { note.textContent = err.message; }
  }
  shape.onchange = grid.onchange = fit;
  q('cameraTake').onclick = take;
  q('cameraExit').onclick = () => set(false);
  addEventListener('resize', fit);
  return { get on() { return on; }, set, take, toggleBar: () => { bar.hidden = !bar.hidden; } };
}
