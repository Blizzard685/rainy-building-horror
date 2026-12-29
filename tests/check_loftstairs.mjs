import { chromium } from 'playwright-core';
import { gameUrl } from './urlHelper.mjs';
const browser = await chromium.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--enable-webgl','--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
await page.goto(gameUrl(424242), { waitUntil: 'commit' });
await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 180000 });
const r = await page.evaluate(() => {
  window.__loopPaused = true;
  const R = window.__rain, W = R.ctx.world, P = R.player;
  R.start();
  // Non-stair wall boxes uncollided check using world.colliders count? Re-run geometry via scene meshes? Simpler check wall colliders exist along internal partition sample lines: all buildWall uses tag 'wall' — verify no interior 'wall' collider count anomalies and count 'wall' colliders
  const wallColliders = W.colliders.filter(c => c.tag === 'wall' && c.enabled !== false).length;

  const loftApts = R.apartments3.filter(a => a.loftStair);
  const out = [];
  for (const apt of loftApts) {
    const ls = apt.loftStair;
    // Teleport to loftHall near bottom approach for isolated internal stair physical test
    R.teleport(ls.bottomX, ls.floorY + 0.05, ls.bottomZ, 0, 0, 'walk');
    P.flashOn = true; R.game.spareBatteries = 10;
    for (let i = 0; i < 10; i++) R.physicsStep(1/60);
    // Climb straight along stair centerline to top waypoint then slightly onto mezz deck
    const waypoints = [
      [ls.bottomX, (ls.floorY + ls.mezzY) * 0.5, (ls.bottomZ + ls.topZ) * 0.5],
      [ls.topX, ls.mezzY, ls.topZ],
      [ls.topX, ls.mezzY, ls.topZ - 0.5]
    ];
    let maxYReached = P.pos.y;
    for (const [tx, ty, tz] of waypoints) {
      for (let i = 0; i < 420; i++) {
        const dx = tx - P.pos.x, dz = tz - P.pos.z, dh = Math.hypot(dx, dz);
        maxYReached = Math.max(maxYReached, P.pos.y);
        if (dh < 0.2 && Math.abs(P.pos.y - ty) < 0.5) break;
        P.yaw = Math.atan2(-dx, -dz);
        P.virtualMove = { f: 1, r: 0, run: false, up: 0 };
        R.physicsStep(1/60);
      }
    }
    P.virtualMove = null;
    const afterUp = [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2));
    const reachedMezz = Math.abs(P.pos.y - ls.mezzY) < 0.25;
    // Descend internal stairs back to bottom
    for (let i = 0; i < 420; i++) {
      const dx = ls.bottomX - P.pos.x, dz = ls.bottomZ - P.pos.z;
      if (Math.hypot(dx, dz) < 0.25 && Math.abs(P.pos.y - ls.floorY) < 0.4) break;
      P.yaw = Math.atan2(-dx, -dz);
      P.virtualMove = { f: 1, r: 0, run: false, up: 0 };
      R.physicsStep(1/60);
    }
    P.virtualMove = null;
    const afterDown = [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2));
    const returnedGround = Math.abs(P.pos.y - ls.floorY) < 0.25;
    out.push({ num: apt.num, reachedMezz, afterUp, returnedGround, afterDown, maxY: +maxYReached.toFixed(2), mezzY: ls.mezzY });
  }
  return { wallColliders, lofts: out, allLoftStairsOk: out.every(o => o.reachedMezz && o.returnedGround) };
});
console.log(JSON.stringify(r, null, 2));
await browser.close();
