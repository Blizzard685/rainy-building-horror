import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { HTML_PATH, CHROME_PATH, CHROME_ARGS } from './urlHelper.mjs';

// Single page, fixed observation points. No key collection or route solver.
const browser = await chromium.launch({ executablePath: CHROME_PATH, args: CHROME_ARGS });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  page.setDefaultTimeout(60000);
  const errors = [], requests = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('request', req => { if (/^https?:/.test(req.url())) requests.push(req.url()); });
  await page.goto(pathToFileURL(HTML_PATH).href + '?q=low&seed=20261225');
  await page.waitForFunction(() => window.__rainReady);
  await page.evaluate(() => { window.__loopPaused = true; });
  const locked = () => page.waitForFunction(() => document.pointerLockElement === document.querySelector('#scene'));
  const key = code => page.keyboard.press(code);
  const active = () => page.innerText('#surveySheets [aria-pressed=true]');
  const modal = () => page.evaluate(() => window.__rain.ctx.game.modalOpen);
  const plan = page.locator('#surveyPlan');
  const rooms = page.locator('#surveyRooms button');
  await page.click('#startBtn');
  await locked();
  await page.evaluate(() => {
    const r = window.__rain;
    r.simStep();
    r.setMove(1, 0);
    for (let i = 0; i < 35; i++) r.simStep(0.04);
    r.clearMove();
  });
  await key('b');
  await page.waitForFunction(() => !document.pointerLockElement);
  assert.equal(await modal(), 'survey');
  assert.ok(Number(await page.getAttribute('#surveyRange', 'max')) >= 3);
  assert.equal(await active(), '院落');
  assert.equal(await page.isVisible('#overlay'), false);
  assert.equal(await page.evaluate(() => {
    const r = window.__rain;
    const before = r.ctx.game.playTime;
    r.simStep();
    return r.ctx.game.playTime === before;
  }), true);
  await page.getByRole('button', { name: '1F', exact: true }).click();
  assert.equal(await rooms.count(), 0);
  await key('Escape');
  await locked();

  // Reject both a locked sightseeing preset and the off-plan space.
  await page.evaluate(() => {
    const r = window.__rain;
    r.preset('room101'); r.simStep();
  });
  await key('b');
  assert.equal(await modal(), null);
  await page.evaluate(() => {
    const r = window.__rain;
    r.player.pos.set(0, -60, 0);
  });
  await key('b');
  assert.equal(await modal(), null);

  // The fixture opens only two front doors. Draw one room, then a loft.
  await page.evaluate(() => {
    const r = window.__rain;
    const a = r.ctx.apartments3[0];
    r.ctx.entryDoors3[0].locked = false;
    const f = a.foyer.freePoint;
    r.teleport(a.planToWorldX(f.u), a.y0, f.z);
    r.simStep();
  });
  await key('b');
  await page.waitForFunction(() => !document.pointerLockElement);
  assert.equal(await active(), '1F');
  assert.equal(await rooms.count(), 1);
  assert.match(await rooms.innerText(), /101 玄关/);
  const point = await page.evaluate(() => {
    const a = window.__rain.ctx.apartments3[0], f = a.foyer;
    const box = document.querySelector('#surveyPlan').getBoundingClientRect();
    return {
      x: (720 + 23 * a.planToWorldX((f.u0 + f.u1) / 2)) * box.width / 1440,
      y: (369 + 23 * ((f.z0 + f.z1) / 2 + 1.5)) * box.height / 740
    };
  });
  await plan.click({ position: point });
  assert.match(await rooms.innerText(), /待查/);
  await rooms.click();
  assert.match(await rooms.innerText(), /已查/);
  await page.focus('#surveyRange');
  await key('Home');
  assert.equal(await active(), '院落');
  await page.click('#surveyReplay');
  await page.waitForFunction(() => document.querySelector('#surveyTime').textContent.startsWith('现在'));
  assert.equal(await active(), '1F');
  await page.focus('#surveyRange');
  await key('Home');
  await page.click('#surveyLocate');
  assert.equal(await active(), '1F');
  assert.match(await rooms.innerText(), /已查/);
  await key('b');
  await locked();

  await page.evaluate(() => {
    const r = window.__rain, a = r.ctx.apartments3[1];
    r.ctx.entryDoors3[1].locked = false;
    const loft = a.rooms.find(room => room.isMezz);
    r.teleport(a.planToWorldX(loft.freePoint.u), loft.floorY, loft.freePoint.z);
    r.simStep();
  });
  await key('b');
  await page.waitForFunction(() => !document.pointerLockElement);
  assert.equal(await active(), '1F');
  assert.match(await page.innerText('#surveyRooms'), /102 阁楼卧室/);
  assert.match(await page.innerText('#surveyRooms'), /101 玄关 · 已查/);
  const pending = page.waitForEvent('download');
  await page.click('#surveySave');
  const file = await pending;
  assert.match(file.suggestedFilename(), /20261225-1F-.*\.png$/);
  const bytes = await readFile(await file.path());
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG');
  assert.equal(bytes.readUInt32BE(16), 1440);
  assert.equal(bytes.readUInt32BE(20), 740);
  for (const button of await page.locator('#surveySheets button').all()) await button.click();
  assert.equal(await active(), '天台');
  await page.click('#surveyClose');
  await locked();

  await page.evaluate(() => {
    const r = window.__rain;
    r.teleport(1.8, -0.45, 16.2);
    r.ctx.game.hide.inCabinet = true;
  });
  await key('b');
  assert.equal(await modal(), null);
  await page.evaluate(() => {
    const g = window.__rain.ctx.game;
    g.hide.inCabinet = false;
    g.phase = 'finale';
  });
  await key('b');
  assert.equal(await modal(), null);
  assert.deepEqual(errors, []);
  assert.deepEqual(requests, []);
  console.log('Survey: 8 sheets, fog, marks, history, loft, PNG, pointer lock, restrictions and offline checks passed');
} finally {
  await browser.close();
}
