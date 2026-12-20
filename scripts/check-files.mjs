// Optional browser tests. Use local Playwright, Chromium and a baked sunlike/f.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startViewer } from '../src/serve.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
const root = await mkdtemp(join(tmpdir(), 'file-check-'));
const original = await startViewer('out', 0);
const fresh = await startViewer(root, 0);
const errors = [];
async function session(port) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction(() => window.__studioReady);
  return page;
}
async function save(page) {
  await page.click('#fileButton');
  const download = page.waitForEvent('download');
  await page.click('#saveProject');
  const file = await download;
  await page.click('#closeFile');
  return readFile(await file.path());
}

try {
  const page = await session(original.port);
  await page.click('a[href="#/system/sunlike"]');
  await page.waitForSelector('#bodyPick');
  await page.selectOption('#bodyPick', 'f');
  await page.waitForSelector('a[href="#/planet/sunlike%2Fworlds%2Ff"]');
  await page.click('#clean');
  await page.keyboard.press('Escape');
  assert.equal(await page.inputValue('#bodyPick'), 'f');
  for (const kind of ['system', 'planet']) {
    if (kind === 'planet') {
      await page.click('a[href="#/planet/sunlike%2Fworlds%2Ff"]');
      await page.waitForSelector('#placeKm', { state: 'attached' });
    }
    const buffer = await save(page);
    const copy = await session(fresh.port);
    const upload = (data) => copy.setInputFiles('#upload', { name: 'input.json', mimeType: 'application/json', buffer: data });
    await copy.click('#fileButton');
    await upload(buffer);
    await copy.waitForSelector('#f-id', { state: 'attached' });
    if (kind === 'system') await copy.waitForSelector('#bodyPick');
    assert.deepEqual(JSON.parse(await save(copy)), JSON.parse(buffer));
    const id = await copy.inputValue('#f-id');
    await copy.click('#fileButton');
    for (const invalid of [Buffer.from('{'), Buffer.from('{"format":"space-sandbox","version":4}'), Buffer.alloc(262145)]) {
      await upload(invalid);
      await copy.waitForFunction(() => !document.querySelector('#openProject').disabled);
      assert.match(await copy.textContent('#fileStatus'), /unchanged/);
      assert.equal(await copy.inputValue('#f-id'), id);
    }
    await copy.close();
    console.log(kind, 'clean round trip and invalid input passed');
  }
  await page.click('#exportButton');
  await page.selectOption('#product', 'spin');
  await page.click('#generate');
  await page.click('#cancelExport');
  await page.waitForFunction(() => !document.querySelector('#generate').disabled);
  assert.equal(await page.isVisible('#download'), false);
  await page.selectOption('#product', 'relief');
  await page.click('#generate');
  await page.waitForSelector('#download');
  const download = page.waitForEvent('download');
  await page.click('#download');
  const bytes = await readFile(await (await download).path());
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [512, 344]);
  assert.deepEqual(errors, []);
  console.log('Turntable cancellation and relief PNG passed');
} finally {
  await browser.close();
  original.server.close();
  fresh.server.close();
  await rm(root, { recursive: true, force: true });
}
