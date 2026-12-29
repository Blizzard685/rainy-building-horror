import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
import { gameUrl, CHROME_PATH, CHROME_ARGS } from './urlHelper.mjs';

const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true, args: CHROME_ARGS });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const externalRequests = [];
const pageErrors = [];
page.on('request', (req) => {
  const u = req.url();
  if (!u.startsWith('file://') && !u.startsWith('data:') && !u.startsWith('blob:')) externalRequests.push(u);
});
page.on('pageerror', (e) => pageErrors.push(String(e)));

await page.goto(gameUrl(20261225), { waitUntil: 'commit', timeout: 20000 });
await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 120000 });

const summary = await page.evaluate(() => {
  window.__loopPaused = true;
  const R = window.__rain, g = R.game, ctx = R.ctx, P = R.player;
  R.start();
  document.getElementById('overlay').style.display = 'none';
  // Exercise systems that use textures/audio/portals/entity/finale
  g.fullDark = true; g.batterySeconds = 0; g.spareBatteries = 0; P.flashOn = false;
  // Put player inside an unlocked, visited room so indoor-only events (roomMutation) have a valid mount target
  ctx.entryDoors3[0].locked = false;
  const apt = ctx.apartments3[0];
  const room = apt.rooms.find(r => r.role === 'living' && !r.isMezz) || apt.rooms[0];
  g.roomVisits.set(apt.aptIndex + ':' + room.id, { count: 2, firstAt: 1, lastAt: 10 });
  R.teleport(apt.planToWorldX(room.freePoint.u), room.floorY, room.freePoint.z, 0, 0);
  R.anomaly.update(0.05);
  const spawned = R.anomaly.types.map((t, i) => {
    if (t === 'roomMutation') R.anomaly.cleanupAll(); // clean previous forced mounts so room can be re-picked
    const rec = R.anomaly.force(t, i % 2);
    return { t, ok: !!rec };
  });
  R.anomaly.cleanupAll();
  g.fullDark = false; g.batterySeconds = 900; g.spareBatteries = 3;
  for (let i = 0; i < 30; i++) R.step(1 / 60, false);
  return { spawned: spawned.filter(s => !s.ok), errors: R.errors.slice(), creditImageCount: R.assetCredits.image.length, creditAudioCount: R.assetCredits.audio.length };
});

const result = { externalRequests, pageErrors, summary, passed: externalRequests.length === 0 && pageErrors.length === 0 && summary.errors.length === 0 && summary.spawned.length === 0 };
writeFileSync('tests/offlineCheck_result.json', JSON.stringify(result, null, 2), 'utf8');
console.log('OFFLINE CHECK:', JSON.stringify(result, null, 2));
console.log(result.passed ? 'OFFLINE CHECK: PASSED' : 'OFFLINE CHECK: FAILED');
await browser.close();
process.exit(result.passed ? 0 : 1);
