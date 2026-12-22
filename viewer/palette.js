// The command palette: one box that finds any system, world, place or action by name.

/** How well a query fits a name: every word has to appear. Higher is better, 0 is no match. */
export function score(query, item) {
  const name = item.label.toLowerCase(), all = `${name} ${(item.group ?? '').toLowerCase()} ${(item.words ?? '').toLowerCase()}`;
  let total = 1;
  for (const word of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    if (name.startsWith(word)) total += 6;
    else if (new RegExp(`(^|[^a-z0-9])${word.replace(/[^a-z0-9]/g, '\\$&')}`).test(name)) total += 4;
    else if (name.includes(word)) total += 2;
    else if (all.includes(word)) total += 1;
    else return 0;
  }
  return total - name.length / 1000;
}

/** The items to list for a query, best first. With no query, the order given. */
export function search(items, query, most = 40) {
  if (!query.trim()) return items.slice(0, most);
  return items.map((item, k) => ({ item, k, s: score(query, item) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.k - b.k).slice(0, most).map((x) => x.item);
}

export function createPalette(dialog, listItems) {
  dialog.innerHTML = `<input id="paletteInput" type="text" role="combobox" aria-expanded="true" aria-controls="paletteList" aria-autocomplete="list" aria-label="Find a place or a command" placeholder="Find a system, world, place or command" autocomplete="off" spellcheck="false">
    <div id="paletteList" role="listbox" aria-label="Results"></div><p id="paletteNote" role="status"></p>`;
  const input = dialog.querySelector('input'), list = dialog.querySelector('[role=listbox]'), note = dialog.querySelector('#paletteNote');
  let items = [], shown = [], at = 0;

  function mark(k) {
    at = Math.max(0, Math.min(shown.length - 1, k));
    [...list.querySelectorAll('[role=option]')].forEach((el, i) => { el.setAttribute('aria-selected', i === at); if (i === at) el.scrollIntoView({ block: 'nearest' }); });
    if (shown.length) input.setAttribute('aria-activedescendant', `option-${at}`); else input.removeAttribute('aria-activedescendant');
  }
  function draw() {
    shown = search(items, input.value);
    list.replaceChildren(...shown.map((item, k) => {
      const el = document.createElement('div');
      el.id = `option-${k}`; el.setAttribute('role', 'option');
      const name = document.createElement('span'), group = document.createElement('span');
      name.textContent = item.label; group.textContent = item.keys ? `${item.group} · ${item.keys}` : item.group; group.className = 'group';
      el.append(name, group);
      el.onclick = () => run(k);
      el.onpointermove = () => { if (at !== k) mark(k); };
      return el;
    }));
    note.textContent = shown.length ? '' : 'Nothing by that name.';
    mark(0);
  }
  function run(k) {
    const item = shown[k];
    if (!item) return;
    dialog.close();
    item.run();
  }
  input.oninput = draw;
  input.onkeydown = (e) => {
    const move = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key];
    if (move) { e.preventDefault(); mark(at + move); }
    if (e.key === 'Enter') { e.preventDefault(); run(at); }
  };
  dialog.onclick = (e) => { if (e.target === dialog) dialog.close(); };
  return {
    open() {
      if (dialog.open) return;
      items = listItems();
      input.value = '';
      dialog.showModal();
      draw();
      input.focus();
    },
  };
}
