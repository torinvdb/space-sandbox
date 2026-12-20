// Optional browser check with the local sunlike demo and Playwright.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startViewer } from '../src/serve.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch();
const { server, port } = await startViewer('out', 0);
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 844 }, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`http://127.0.0.1:${port}/#/system/sunlike`);
    await page.waitForSelector('#bodyPick');
    const types = await page.locator('.body-row .glyph').evaluateAll(nodes => nodes.map(n => n.dataset.icon));
    assert.deepEqual([...new Set(types)].sort(), ['gas giant', 'ice giant', 'moon', 'rocky']);
    for (const theme of ['visor', 'observatory', 'archive']) {
      await page.selectOption('#theme', theme);
      assert.ok(await page.evaluate(() => {
        const icons = [...document.querySelectorAll('svg.glyph')];
        return icons.length > 0 && icons.every(el =>
          el.getAttribute('aria-hidden') === 'true' && el.getAttribute('focusable') === 'false' &&
          el.querySelector('path').getTotalLength() > 0 && el.parentElement.textContent.trim()) &&
          document.documentElement.scrollWidth <= innerWidth;
      }), theme);
    }
    await page.emulateMedia({ forcedColors: 'active' });
    await page.focus('#clean');
    await page.keyboard.press('Tab');
    assert.ok(await page.evaluate(() => document.activeElement.id === 'fileButton' &&
      getComputedStyle(document.activeElement).outlineStyle !== 'none'));
    await page.click('#clean');
    await page.keyboard.press('Escape');
    assert.equal(await page.inputValue('#bodyPick'), 'f');
    await page.reload();
    await page.waitForSelector('#bodyPick');
    assert.equal(await page.inputValue('#theme'), 'archive');
    await page.click('a[href^="#/planet/"]');
    await page.waitForSelector('#placeKm', { state: 'attached' });
    await page.click('#exportButton');
    const options = await page.locator('#product option').evaluateAll(nodes => nodes.map(o => o.value));
    assert.ok(options.includes('relief'));
    for (const value of options) {
      await page.selectOption('#product', value);
      assert.equal(await page.getAttribute('#outputGlyph svg', 'data-icon'), value);
      assert.ok(await page.locator('dialog[open]').evaluate(el => el.scrollWidth <= el.clientWidth));
    }
    assert.deepEqual(errors, []);
    console.log(width, 'themes, focus, classifications and exports', options);
    await page.close();
  }
} finally {
  server.close();
  await browser.close();
}
