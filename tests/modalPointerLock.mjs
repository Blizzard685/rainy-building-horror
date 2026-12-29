import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { HTML_PATH, CHROME_PATH, CHROME_ARGS } from './urlHelper.mjs';

// The usual ?test flag disables both the menu on unlock and relocking.
const browser = await chromium.launch({ executablePath: CHROME_PATH, args: CHROME_ARGS });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 800 } });
  page.setDefaultTimeout(60000);
  await page.goto(pathToFileURL(HTML_PATH).href + '?q=low&seed=20261225');
  await page.waitForFunction(() => window.__rainReady);
  const locked = () => page.waitForFunction(() => document.pointerLockElement === window.__rain.renderer.domElement);
  await page.click('#startBtn');
  await locked();

  for (const kind of ['journal', 'note']) {
    if (kind === 'journal') await page.keyboard.press('Tab');
    else await page.evaluate(() => window.__rain.ctx.game.showNote('测试', '阅读纸条'));
    await page.waitForSelector('#' + kind + 'Modal');
    await page.waitForFunction(() => !document.pointerLockElement);
    assert.equal(await page.evaluate(() => window.__rain.getState()), 'playing', kind);
    assert.equal(await page.isVisible('#overlay'), false);
    if (kind === 'journal') await page.keyboard.press('Tab');
    else await page.click('#noteCloseBtn');
    await locked();
    assert.equal(await page.evaluate(() => window.__rain.ctx.game.modalOpen), null);
    console.log(kind, 'returned to locked gameplay');
  }

  await page.evaluate(() => document.exitPointerLock());
  await page.waitForSelector('#overlay');
  assert.equal(await page.evaluate(() => window.__rain.getState()), 'menu');
  console.log('ordinary unlock opened menu');
} finally {
  await browser.close();
}
