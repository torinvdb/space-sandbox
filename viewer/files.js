import { canEncode, turntable } from './turntable.js';
import { atlas, still, png } from './atlas.js';

const el = (id) => document.getElementById(id);
const limit = 256 * 1024;

async function deliver(folder, { name, blob }) {
  if (!folder) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    return `Download requested for ${name}`;
  }
  try {
    await folder.getFileHandle(name);
    if (!confirm(`Replace ${name} in ${folder.name}?`)) return 'Replacement cancelled.';
  } catch (err) {
    if (err.name !== 'NotFoundError') throw err;
  }
  const handle = await folder.getFileHandle(name, { create: true });
  const stream = await handle.createWritable();
  try {
    await stream.write(blob);
    await stream.close();
  } catch (err) {
    await stream.abort().catch(() => {});
    throw err;
  }
  return `Saved ${name} in ${folder.name}`;
}

export function setupFiles(api, active, toast, openDraft) {
  const dialog = el('files'), product = el('product'), resolution = el('resolution');
  // Opening and saving happen from the menu, so their outcome shows as a toast.
  const status = (text) => { if (dialog.open) el('fileStatus').textContent = text; else if (text) toast(text); };
  let folder, result, controller, generation = 0;
  const destination = () => {
    el('forget').hidden = !folder;
    el('folder').querySelector('span').textContent = folder ? `Folder: ${folder.name}` : 'Choose folder';
    el('download').querySelector('span').textContent = folder ? 'Write to folder' : 'Download';
  };
  const reset = () => {
    controller?.abort();
    generation++;
    dialog.close();
    el('exportButton').disabled = el('saveProject').disabled = true;
  };
  function action(id, handler) {
    const button = el(id);
    button.onclick = async () => {
      const run = generation;
      button.disabled = true;
      try {
        status('');
        const message = await handler(run);
        if (message && run === generation) status(message);
      } catch (err) {
        if (run === generation) status(err.name === 'AbortError' ? 'Cancelled.' : err.message);
      } finally { button.disabled = false; }
    };
  }
  el('directory').hidden = typeof window.showDirectoryPicker !== 'function';
  action('folder', async (run) => {
    const choice = await window.showDirectoryPicker({ mode: 'readwrite' });
    if (await choice.requestPermission({ mode: 'readwrite' }) !== 'granted') throw new Error('Folder access denied.');
    if (run === generation) { folder = choice; destination(); }
  });
  action('forget', () => { folder = null; destination(); });
  action('saveProject', async (run) => {
    const { recipe, settings, editor } = active();
    const mode = localStorage.getItem('view') === 'real' ? 'real' : 'holo';
    const tab = editor ? document.querySelector('.left [aria-selected=true]')?.dataset.tab : undefined;
    const file = await api('project/save', { format: 'space-sandbox', version: 1, recipe, settings: { ...settings, mode, tab } });
    const blob = new Blob([JSON.stringify(file, null, 2) + '\n'], { type: 'application/json' });
    if (blob.size > limit) throw new Error('Project exceeds 256 KiB.');
    if (run === generation) return deliver(folder, { name: file.recipe.id + '.space.json', blob });
  });
  el('openProject').onclick = () => el('upload').click();
  el('upload').onchange = async (event) => {
    const file = event.target.files[0], run = generation;
    event.target.value = '';
    if (!file) return;
    el('openProject').disabled = true;
    try {
      if (file.size > limit) throw new Error('File exceeds 256 KiB.');
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer());
      const project = await api('project/open', JSON.parse(text));
      if (run !== generation) return;
      openDraft(project);
      dialog.close();
    } catch (err) {
      if (run === generation) status(`Project unchanged. ${err instanceof SyntaxError ? 'Invalid JSON.' : err.message}`);
    } finally { el('openProject').disabled = false; }
  };

  function clearOutput() {
    result = null;
    el('proof').hidden = el('download').hidden = true;
    status('');
  }
  function choices() {
    clearOutput();
    const type = product.value;
    const rotating = type === 'spin' || type === 'movie';
    const map = type !== 'still' && !rotating;
    const extra = type === 'relief' ? 88 : 0;
    resolution.replaceChildren(...(map ? [512, 1024, 2048].map((w) => new Option(`${w} × ${w / 2 + extra}`, w)) : [new Option('As shown', 0)]));
    if (rotating) resolution.replaceChildren(new Option('640 × 360', 640), new Option('1280 × 720', 1280));
    resolution.disabled = type === 'still';
    el('formatInfo').textContent = rotating ? '4 seconds, 12 frames a second, drawn as a hologram.' : { natural: 'North up, equirectangular.', relief: 'North up, equirectangular, with a scale in metres.', height: '16-bit greyscale. Subtract 32768 for metres.' }[type] ?? '';
  }
  product.onchange = choices;
  resolution.onchange = clearOutput;
  el('cancelExport').onclick = () => controller?.abort();
  action('generate', async () => {
    clearOutput();
    controller = new AbortController();
    const { signal } = controller;
    const { globe, recipe } = active();
    const type = product.value, width = Number(resolution.value);
    const bar = el('progress');
    const progress = (fraction) => { bar.value = fraction; status(`Preparing ${Math.round(fraction * 100)}%`); };
    bar.hidden = el('cancelExport').hidden = false;
    product.disabled = resolution.disabled = true;
    progress(0);
    try {
      let canvas, blob, name;
      if (type === 'still') {
        canvas = await still();
        blob = await png(canvas);
        name = recipe.id;
      } else if (type === 'spin' || type === 'movie') {
        ({ canvas, blob } = await turntable(active(), width, type === 'movie', signal, progress));
        name = recipe.id;
      } else {
        ({ canvas, blob } = await atlas(globe, width, type, signal, progress));
        name = globe.recipe.id;
      }
      signal.throwIfAborted();
      const proof = el('proof');
      proof.width = Math.min(canvas.width, 480);
      proof.height = Math.round(canvas.height * proof.width / canvas.width);
      proof.getContext('2d').drawImage(canvas, 0, 0, proof.width, proof.height);
      proof.hidden = el('download').hidden = false;
      const ext = type === 'spin' ? 'zip' : type === 'movie' ? 'webm' : 'png';
      result = { name: `${name}-${type}-${canvas.width}x${canvas.height}.${ext}`, blob };
      return `Ready: ${result.name} (${Math.ceil(blob.size / 1024)} KiB)`;
    } finally {
      product.disabled = false;
      resolution.disabled = product.value === 'still';
      bar.hidden = el('cancelExport').hidden = true;
    }
  });
  action('download', () => deliver(folder, result));
  function show() {
    generation++;
    clearOutput();
    const item = active(), { globe } = item;
    product.replaceChildren(new Option('This view, PNG', 'still'));
    if (item.scene) {
      const label = item.system ? 'Orbit video' : 'Spin video';
      product.add(new Option(`${label}, PNG frames in a ZIP`, 'spin'));
      const run = generation;
      Promise.all([canEncode(640), canEncode(1280)]).then((support) => {
        if (run === generation && support.every(Boolean)) product.add(new Option(`${label}, WebM`, 'movie'));
      });
    }
    if (globe) for (const [key, label] of [['natural', 'Colour map, PNG'], ['relief', 'Height map in colour, PNG'], ['height', 'Height data, 16-bit PNG']]) product.add(new Option(label, key));
    choices();
    destination();
    dialog.showModal();
  }
  dialog.onclose = () => { controller?.abort(); generation++; };
  el('closeFile').onclick = () => dialog.close();
  el('exportButton').onclick = show;
  return { reset, refresh: () => { el('exportButton').disabled = el('saveProject').disabled = !active(); } };
}
