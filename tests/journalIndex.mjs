import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { gameUrl, CHROME_PATH, CHROME_ARGS } from './urlHelper.mjs';

const browser = await chromium.launch({ executablePath: CHROME_PATH, args: CHROME_ARGS });
try {
  const page = await browser.newPage({ viewport: { width: 1024, height: 800 } });
  await page.goto(gameUrl(20261225, '&q=low'));
  await page.waitForFunction(() => window.__rainReady, null, { timeout: 60000 });
  await page.evaluate(() => {
    window.__loopPaused = true;
    window.__rain.start();
  });
  const filters = page.locator('#journalFilters button');
  const cards = page.locator('#journalClues article:visible');
  await page.keyboard.press('Tab');
  assert.equal(await filters.count(), 0);
  assert.match(await page.innerText('#journalClues'), /还没有/);
  await page.keyboard.press('Tab');
  await page.evaluate(() => {
    const game = window.__rain.ctx.game;
    game.playTime = 125.8;
    for (const kind of ['note', 'sticky', 'item', 'key', 'place']) {
      game.addNoteToLog('记录 ' + kind, '测试正文', kind);
    }
    game.addNoteToLog('钥匙被拿走了', '新位置在楼梯间\n<原样显示>', 'stolen');
    for (let i = 0; i < 10; i++) game.addNoteToLog('纸条 ' + i, '旧楼里的留言', 'note');
  });
  await page.keyboard.press('Tab');
  assert.deepEqual(await filters.allTextContents(), ['全部 16', '纸条与便签 12', '拾取 2', '失窃 1', '地点 1']);
  assert.match(await cards.first().innerText(), /纸条 9/);
  await page.locator('#journalClues').evaluate(el => { el.scrollTop = el.scrollHeight; });
  for (const [name, expected] of [['失窃', ['stolen']], ['拾取', ['key', 'item']], ['地点', ['place']]]) {
    await filters.filter({ hasText: name }).click();
    assert.deepEqual(await cards.evaluateAll(nodes => nodes.map(n => n.dataset.kind)), expected);
    if (name === '失窃') assert.match(await cards.innerText(), /02:05[\s\S]*楼梯间\n<原样显示>/);
  }
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  assert.equal(await cards.count(), 16);
  assert.equal(await page.locator('#journalClues').evaluate(el => el.scrollTop), 0);
  for (const width of [1024, 640]) {
    await page.setViewportSize({ width, height: 800 });
    assert.ok(await page.locator('#journalModal .dark-panel').evaluate(el => el.scrollWidth <= el.clientWidth));
  }
  console.log('Journal empty state, filters, time, reopen and width checks passed');
} finally {
  await browser.close();
}
