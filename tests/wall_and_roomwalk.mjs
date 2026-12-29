import { chromium } from 'playwright-core';
import { gameUrl } from './urlHelper.mjs';
import fs from 'fs';
const botSrc = fs.readFileSync(new URL('./chainBot.mjs', import.meta.url), 'utf8');
const installCode = botSrc.match(/await page\.evaluate\(\(\) => \{([\s\S]*?)\n\}\);\n\nconst t0 = Date\.now\(\);/)[1];
const browser = await chromium.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--enable-webgl','--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 400, height: 300 } });
await page.addInitScript(() => { window.__recordGeoAudit = true; });
await page.goto(gameUrl(424242), { waitUntil: 'commit' });
await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 180000 });
await page.evaluate(installCode);
const r = await page.evaluate(() => {
  const R = window.__rain, ctx = R.ctx, W = ctx.world, boxes = window.__auditBoxes || [];
  function covered(b) {
    const hw = (Math.abs(b.w*Math.cos(b.ry)) + Math.abs(b.d*Math.sin(b.ry)))/2, hd = (Math.abs(b.w*Math.sin(b.ry)) + Math.abs(b.d*Math.cos(b.ry)))/2;
    const minX = b.cx - hw, maxX = b.cx + hw, minZ = b.cz - hd, maxZ = b.cz + hd, minY = b.cy - b.h/2;
    const cands = W.queryGrid(W.colGrid, b.cx, b.cz, Math.max(hw,hd)+0.5);
    let hits = 0;
    for (const fx of [0.2,0.5,0.8]) for (const fz of [0.2,0.5,0.8]) {
      const px = minX + (maxX-minX)*fx, pz = minZ + (maxZ-minZ)*fz; let ok = false;
      for (const c of cands) { if (c.enabled === false) continue; if (px>=c.minX-0.02&&px<=c.maxX+0.02&&pz>=c.minZ-0.02&&pz<=c.maxZ+0.02&&c.minY<=minY+0.35&&c.maxY>=Math.min(b.cy+b.h/2,minY+0.75)) { ok = true; break; } }
      if (!ok) for (const d of ctx.dynAabbs) if (d.enabled !== false && px>=d.minX-0.03&&px<=d.maxX+0.03&&pz>=d.minZ-0.03&&pz<=d.maxZ+0.03&&d.minY<=minY+0.35&&d.maxY>=minY+0.7) { ok = true; break; }
      if (ok) hits++;
    }
    return hits >= 7;
  }
  const nonStairUncoll = boxes.filter(b => {
    if (b.mat === 'stairTop') return false;
    const mn = Math.min(b.w,b.d), mx = Math.max(b.w,b.d);
    return b.h >= 1.3 && mx >= 0.65 && mn >= 0.03 && mn <= 0.38 && !covered(b);
  }).map(b => ({ cx: +b.cx.toFixed(2), cy: +b.cy.toFixed(2), cz: +b.cz.toFixed(2), w: +b.w.toFixed(2), h: +b.h.toFixed(2), d: +b.d.toFixed(2), mat: b.mat })).slice(0, 20);

  // Test walkTo for every room freePoint in 3 sample apartments on seed 424242 with bot's B.walkTo
  const P = R.player, B = window.__bot;
  const failedRooms = [];
  let tested = 0;
  for (const apt of [R.apartments3[0], R.apartments3[4], R.apartments3[11]]) {
    // Unlock entry door & open
    const ed = R.entryDoors3[apt.aptIndex];
    ed.locked = false; ed.open = true; ed.angle = ed.openDelta; ed.targetAngle = ed.openDelta; ed.group.rotation.y = ed.closedRotY + ed.angle;
    for (let i = 0; i < 30; i++) B.tick(1/60);
    R.teleport(apt.side * 2.6, apt.y0, 1.1, 0, 0, 'walk');
    for (let i = 0; i < 10; i++) B.tick(1/60);
    for (const room of apt.rooms.filter(r => !r.isSecret && !r.isMezz)) {
      tested++;
      const tx = apt.planToWorldX(room.freePoint.u), tz = room.freePoint.z;
      const res = B.walkTo(tx, room.floorY, tz, { tol: 0.32, acceptRadius: 0.7, maxSec: 12 });
      if (!res.ok) failedRooms.push({ apt: apt.num, name: room.name, target: [tx.toFixed(1), tz.toFixed(1)], endPos: res.pos, doorOpenAngles: 'ok' });
    }
  }
  return { nonStairUncollidedCount: nonStairUncoll.length, nonStairSample: nonStairUncoll.slice(0, 6), testedRooms: tested, failedWalkCount: failedRooms.length, failedRooms };
});
console.log(JSON.stringify(r, null, 2));
await browser.close();
