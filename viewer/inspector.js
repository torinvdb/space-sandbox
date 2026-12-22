// Shows a viewer's own controls inside the studio's side panel. The viewer keeps the real
// control and stays the only place that acts on it. The copy here follows it both ways.

const TEXT = {
  hour: (v) => `${String(Math.floor(v)).padStart(2, '0')}:${String(Math.floor((v % 1) * 60)).padStart(2, '0')}`,
  lens: (v) => `${v}°`, sun: (v) => `${Math.round(v)}°`, season: (v) => `${Math.round(v)}°`,
  month: null, ago: null, warming: null,
};

const labelOf = (source) => {
  const label = source.labels?.[0];
  if (!label) return source.getAttribute('aria-label') ?? source.id;
  return [...label.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim().replace(/:$/, '');
};

function copyOf(source, id) {
  const wrap = document.createElement('div');
  if (source.matches('input[type=checkbox]')) {
    const input = Object.assign(document.createElement('input'), { type: 'checkbox', id });
    const label = Object.assign(document.createElement('label'), { className: 'toggle', htmlFor: id });
    label.append(input, labelOf(source));
    wrap.append(label);
    input.onchange = () => { if (input.checked !== source.checked) source.click(); };
    return { wrap, sync: () => { input.checked = source.checked; } };
  }
  if (source.matches('input[type=range], select')) {
    const range = source.matches('input');
    const input = source.cloneNode(true);
    input.id = id; input.removeAttribute('style');
    const label = Object.assign(document.createElement('label'), { htmlFor: id }), output = document.createElement('output');
    label.append(labelOf(source), output);
    wrap.className = 'field';
    wrap.append(label, input);
    const own = source.labels?.[0]?.querySelector('output');
    const show = () => {
      if (!range) return;
      input.style.setProperty('--p', `${((input.value - input.min) / (input.max - input.min)) * 100}%`);
      const text = own ? own.textContent : (TEXT[source.id] ?? String)(Number(input.value));
      if (output.textContent !== text) output.textContent = text;
      if (text !== input.value) input.setAttribute('aria-valuetext', text);
    };
    const send = () => { source.value = input.value; source.dispatchEvent(new Event(range ? 'input' : 'change')); show(); };
    input.addEventListener(range ? 'input' : 'change', send);
    return {
      wrap,
      sync() {
        if (!range && input.options.length !== source.options.length) input.innerHTML = source.innerHTML;
        // Leave it alone while a hand is on it.
        if (!input.matches(':active') && input.value !== source.value) input.value = source.value;
        show();
      },
    };
  }
  if (source.matches('button')) {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: 'btn', id, title: source.title });
    button.onclick = () => source.click();
    wrap.append(button);
    return { wrap, sync: () => { if (button.textContent !== source.textContent) button.textContent = source.textContent; } };
  }
  if (source.matches('canvas')) {
    const canvas = Object.assign(document.createElement('canvas'), { width: source.width, height: source.height, className: 'chart' });
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', source.getAttribute('aria-label') ?? '');
    wrap.append(canvas);
    const g = canvas.getContext('2d');
    return { wrap, sync: () => { g.clearRect(0, 0, canvas.width, canvas.height); g.drawImage(source, 0, 0); } };
  }
  // A readout or a log.
  const list = source.matches('ol');
  const box = document.createElement(list ? 'ol' : 'pre');
  box.className = list ? 'log' : 'readout-text';
  wrap.append(box);
  return { wrap, sync: () => { if (list ? box.innerHTML !== source.innerHTML : box.textContent !== source.textContent) { if (list) box.replaceChildren(...[...source.children].map((n) => document.importNode(n, true))); else box.textContent = source.textContent; } wrap.hidden = !source.textContent; } };
}

/**
 * Fills every [data-mirror="id id ..."] under root with copies of the controls with those ids
 * in the viewer's page. Stops by itself when root or the frame leaves the page.
 */
export function mirrorControls(root, frame) {
  const doc = frame.contentDocument, copies = [];
  for (const host of root.querySelectorAll('[data-mirror]')) {
    host.replaceChildren();
    for (const id of host.dataset.mirror.split(' ')) {
      const source = doc.getElementById(id);
      if (!source) continue;
      const copy = copyOf(source, `view-${id}`);
      host.append(copy.wrap);
      copies.push({ ...copy, source });
    }
  }
  const sync = () => {
    if (!root.isConnected || !frame.isConnected) { clearInterval(timer); return; }
    for (const { wrap, source, sync: update } of copies) {
      const off = Boolean(source.closest('[hidden]'));
      wrap.hidden = off;
      if (!off) update();
    }
    for (const host of root.querySelectorAll('[data-mirror]')) host.closest('section')?.toggleAttribute('hidden', host.children.length > 0 && [...host.children].every((n) => n.hidden));
  };
  const timer = setInterval(sync, 250);
  sync();
}

export const mirror = (ids) => `<div class="form" data-mirror="${ids}"><p class="note">These controls work in the Rendered view.</p></div>`;
