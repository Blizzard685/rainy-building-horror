import { chromium } from 'playwright-core';
import { gameUrl } from './urlHelper.mjs';

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errs = [];
page.on('pageerror', e => { errs.push(String(e.stack || e)); });
page.on('console', m => { if (m.type() === 'error' || m.text().includes('RainBuilding')) console.log('CONSOLE', m.type(), m.text().slice(0, 300)); });

await page.goto(gameUrl(20261225), { waitUntil: 'domcontentloaded' });
try {
  await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 120000 });
} catch (e) {
  console.log('TIMEOUT waiting rainReady. Errors:', errs.slice(0, 5));
  await browser.close();
  process.exit(1);
}

await page.evaluate(() => { window.__loopPaused = true; window.__rain.start(); });

const info = await page.evaluate(() => {
  const R = window.__rain, g = R.game, ctx = R.ctx;
  const apts = R.apartments3.map(a => ({
    num: a.num, kind: a.kind, typeLabel: a.typeLabel, area: +a.clearArea.toFixed(1), volume: +a.volume.toFixed(0),
    ratio: +a.volumeRatio.toFixed(2), rooms: a.roomCount, ceilings: a.ceilingHeights,
    chainSlots: a.chainSlots.length, bonusSlots: a.bonusSlots.length,
    hasSecret: a.hasSecret, secretType: a.secretInfo ? a.secretInfo.type : null
  }));
  // Cross-apartment room AABB overlap check in (u, z, Y) including walls margin
  const overlaps = [];
  for (let i = 0; i < R.apartments3.length; i++) {
    for (let j = i + 1; j < R.apartments3.length; j++) {
      const A = R.apartments3[i], B = R.apartments3[j];
      if (A.side !== B.side) continue;
      for (const ra of A.rooms) {
        if (ra.isSecret) continue;
        for (const rb of B.rooms) {
          if (rb.isSecret) continue;
          const uOverlap = Math.min(ra.u1, rb.u1) - Math.max(ra.u0, rb.u0);
          const zOverlap = Math.min(ra.z1, rb.z1) - Math.max(ra.z0, rb.z0);
          const yA0 = ra.floorY, yA1 = ra.floorY + (ra.isLoftHall ? 5.86 : 2.86);
          const yB0 = rb.floorY, yB1 = rb.floorY + (rb.isLoftHall ? 5.86 : 2.86);
          const yOverlap = Math.min(yA1, yB1) - Math.max(yA0, yB0);
          if (uOverlap > 0.01 && zOverlap > 0.01 && yOverlap > 0.01) {
            overlaps.push({ a: A.num + '/' + ra.name, b: B.num + '/' + rb.name, u: +uOverlap.toFixed(2), z: +zOverlap.toFixed(2), y: +yOverlap.toFixed(2) });
          }
        }
      }
    }
  }
  const frontDoors = R.entryDoors3.map(d => ({ id: d.id, locked: d.locked, keyId: d.keyId, hasRoomPlate: d.roomNum }));
  // Check chain keys placement
  const chainKeys = [...g.keyItems.values()].map(k => ({
    id: k.keyId, label: k.label, taken: k.taken, isRevealedAtStart: k.isRevealed(), pos: k.group.position.toArray().map(v => +v.toFixed(2))
  }));
  return {
    apts, overlapsCount: overlaps.length, overlapsSample: overlaps.slice(0, 10),
    frontDoors, chainOrder: g.chainOrder, chainKeysCount: chainKeys.length,
    chainKeysInitiallyVisibleCount: chainKeys.filter(k => k.isRevealedAtStart).length,
    secretsCount: R.secrets3.length, secretsTypes: R.secrets3.map(s => s.type),
    totalLamps: ctx.lamps.length, nonSound: ctx.lamps.filter(l => l.kind !== 'sound').length,
    initialLampLit: ctx.lamps.filter(l => l.level > 0.01).length,
    batterySeconds: g.batterySeconds, rawLampBrightness: g.rawLampBrightness, fullDarkAtStart: g.fullDark
  };
});

console.log('=== ROUND 3 SMOKE INFO ===');
console.log(JSON.stringify(info, null, 2));
console.log('PAGE ERRORS:', errs.slice(0, 5));
await browser.close();
