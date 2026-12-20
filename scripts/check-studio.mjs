// Optional browser check. Uses an installed Playwright and a local sunlike demo with desert.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startViewer } from '../src/serve.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ args: ['--enable-unsafe-webgpu', '--use-angle=swiftshader', '--use-webgpu-adapter=swiftshader'] });
const scratch = await mkdtemp(join(tmpdir(), 'studio-check-'));
const errors = [];

async function check(root, width, height, bake = false) {
  const { server, port } = await startViewer(root, 0);
  const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(120000);
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(r.url()); });
  const find = (selector) => page.locator(selector).first();
  const click = (selector) => find(selector).click();
  const back = () => click('#trail .back');
  const layout = async (label) => {
    const result = await page.evaluate(() => {
      const shown = (el) => el.getClientRects().length > 0;
      const panels = [...document.querySelectorAll('html, main, .side, .tools, .col, header')].filter(shown);
      const text = [...document.querySelectorAll('label, button, summary, a, .k, .chip')].filter(shown);
      return {
        overflow: panels.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className || el.tagName),
        minimum: Math.min(...text.map((el) => parseFloat(getComputedStyle(el).fontSize))),
        missing: [...document.querySelectorAll('[aria-controls]')].filter((el) => !document.getElementById(el.getAttribute('aria-controls'))).length,
      };
    });
    console.log(width, label, result);
    assert.deepEqual(result.overflow, []);
    assert.ok(result.minimum >= 12);
    assert.equal(result.missing, 0);
  };
  try {
    await page.goto(`http://127.0.0.1:${port}/`);
    await page.waitForFunction(() => window.__studioReady);
    await layout('library');
    if (bake) {
      await click('[data-nav=planet]');
      await find('#f-id').fill('studio-check');
      const seed = await find('#f-seed').inputValue();
      await click('#dice');
      assert.notEqual(await find('#f-seed').inputValue(), seed);
      await find('#size').selectOption('128');
      await back();
      await click('.hero a');
      assert.equal(await find('#size').inputValue(), '128');
      assert.equal(await find('#f-id').inputValue(), 'studio-check');
      await find('#physics .keystats').waitFor();
      await layout('planet editor');
      await click('#bake');
      await page.waitForURL('**/planet/studio-check', { timeout: 120000 });
      await find('.side .keystats').waitFor();
      console.log('Scratch planet baked');
      return;
    }

    await click('a[href="#/system/sunlike"]');
    await find('#bodyPick').selectOption('f');
    await find('a[href="#/planet/sunlike%2Fworlds%2Ff"]').waitFor();
    await layout('system');
    const tab = find('[role=tab]');
    await tab.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-selected')), 'true');
    assert.equal(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'solid');
    await click('.tools [data-menu]');
    await page.keyboard.press('Escape');
    assert.equal(await find('.tools [data-menu]').getAttribute('aria-expanded'), 'false');
    await click('a[href="#/planet/sunlike%2Fworlds%2Ff"]');
    await find('#placeKm').waitFor({ state: 'attached' });
    await layout('body');
    await click('.tools summary');
    await find('#placeKm').selectOption('2');
    await click('a[href$="/desert"]');
    await find('#ground-hour').waitFor();
    await layout('region');
    const hour = find('#ground-hour');
    await hour.press('ArrowRight');
    assert.equal(await hour.inputValue(), await page.frameLocator('#stageHost iframe').locator('#hour').inputValue());
    await click('#enter');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'enter');
    await back();
    assert.equal(await find('#placeKm').inputValue(), '2');
    await back();
    assert.equal(await find('#bodyPick').inputValue(), 'f');
    await click('.tools a[href^="#/new/system"]');
    await find('#bodyPanel .keystats').waitFor();
    await layout('system editor');
    const mass = find('#f-starMass');
    const original = await mass.inputValue();
    await mass.press('ArrowRight');
    const changed = await mass.inputValue();
    assert.notEqual(original, changed);
    await back();
    await back();
    await click('.hero a');
    assert.equal(await mass.inputValue(), changed);
    await page.goBack();
    await find('.hero a').waitFor();
    await page.goForward();
    assert.equal(await mass.inputValue(), changed);
    console.log(width, 'Region controls, keyboard, Back, Continue and history passed', original, changed);
  } finally {
    await page.close();
    server.close();
  }
}

try {
  for (const [w, h] of [[1440, 900], [390, 844]]) await check('out', w, h);
  await check(scratch, 390, 844, true);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await rm(scratch, { recursive: true, force: true });
}
