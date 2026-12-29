import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { CHROME_ARGS, CHROME_PATH, gameUrl } from './urlHelper.mjs';

const browser = await chromium.launch({ executablePath: CHROME_PATH, args: CHROME_ARGS });
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const errors = [], remote = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text().slice(0, 180)); });
  page.on('request', req => { if (/^https?:/.test(req.url())) remote.push(req.url()); });
  page.setDefaultTimeout(90000);
  await page.goto(gameUrl(20261225, '&q=low'));
  await page.waitForFunction(() => window.__rainReady);
  await page.evaluate(() => { window.__loopPaused = true; });
  const press = key => page.keyboard.press(key);
  assert.equal(await page.isVisible('#drawer'), false);
  for (const id of ['visit', 'guide', 'preferences']) {
    await page.click('[data-page="' + id + '"]');
    assert.ok(await page.isVisible('#' + id));
    if (id === 'preferences') await page.check('#detailsToggle');
    await press('Escape');
    assert.ok(await page.isVisible('#startBtn'));
  }
  await page.click('#startBtn');
  assert.ok(await page.isVisible('#questPanel'));
  await press('h');
  for (const id of ['questPanel', 'survivalPanel', 'hints', 'zoneLabel', 'modeBadge']) {
    assert.equal(await page.isVisible('#' + id), false, id);
  }
  assert.ok(await page.isVisible('#cell'));
  await press('Tab');
  assert.match(await page.innerText('#journalGoal'), /院/);
  await page.locator('#journalStats summary').last().click();
  assert.equal(await page.locator('#journalStats li').count(), 51);
  await press('Tab');

  // Read the generated records in place. No door is opened or key collected.
  const clues = await page.evaluate(() => {
    const { game: g, apartments3 } = window.__rain.ctx;
    return [...g.keyTargetBySourceApt].map(([i, entry]) => {
      const note = apartments3[i].pocketNoteItem.text;
      return note.includes(entry.containerDesc) &&
        note.includes(entry.isGateKey ? '南墙' : entry.keyItem.roomTarget);
    });
  });
  assert.equal(clues.length, 11);
  assert.ok(clues.every(Boolean));

  const trace = await page.evaluate(() => {
    const r = window.__rain, g = r.ctx.game;
    r.teleport(0, 3, 1);
    const count = () => r.scene.getObjectByName('landingTrace')?.children.length || 0;
    r.player.flashOn = false;
    r.gameStep(1);
    const charged = count();
    g.batterySeconds = g.spareBatteries = 0;
    r.gameStep(0.7);
    if (document.querySelector('#darkBanner').getClientRects().length) throw Error('Duplicate power notice');
    r.lookAt(0, 3, 4.7);
    const advance = n => { for (let i = 0; i < n; i++) r.ctx.anomaly.update(0.05); };
    advance(75);
    const watched = count();
    r.lookAt(0, 3, -2);
    advance(4);
    const away = count();
    const print = r.scene.getObjectByName('landingTrace')?.children[0];
    const unlit = print?.material.isMeshStandardMaterial && print.material.emissive.getHex() === 0;
    r.lookAt(0, 3, 4.2);
    advance(25);
    const paused = count();
    r.lookAt(0, 3, -2);
    advance(4);
    const resumed = count();
    g.spareBatteries = 1;
    r.gameStep(1.6);
    return { charged, watched, away, paused, resumed, cleared: count(), unlit };
  });
  assert.deepEqual(trace, { charged: 0, watched: 0, away: 1, paused: 1, resumed: 2, cleared: 0, unlit: true });
  const painting = await page.evaluate(() => {
    const r = window.__rain;
    r.game.spareBatteries = 0;
    r.gameStep(0.7);
    r.clearLightning();
    const frame = r.anomaly.force('dualImage', 0);
    const p = frame.group.position;
    const fx = Math.sin(frame.group.rotation.y), fz = Math.cos(frame.group.rotation.y);
    r.teleport(p.x + fx * 1.8, frame.mount.floorY, p.z + fz * 1.8);
    r.lookAt(p.x, p.y, p.z);
    for (let i = 0; i < 10; i++) r.anomaly.update(0.1);
    const first = frame.currentSkin;
    r.lookAt(p.x + fx * 4, p.y, p.z + fz * 4);
    r.anomaly.update(0.1);
    const second = frame.currentSkin;
    r.lookAt(p.x, p.y, p.z);
    r.ctx.atmosphere.flash = 0.55;
    r.anomaly.update(0.1);
    return [first, second, frame.switchedCount];
  });
  assert.deepEqual(painting, ['normal', 'horror', 1]);
  assert.deepEqual(errors, []);
  assert.deepEqual(remote, []);
  console.log('Menu, HUD, 51 credits, 11 clue links and offline load passed', trace);
} finally {
  await browser.close();
}
