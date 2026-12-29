import { chromium } from 'playwright-core';
import path from 'path';
import { gameUrl, CHROME_PATH, CHROME_ARGS } from './urlHelper.mjs';

const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true, args: CHROME_ARGS });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errs = [];
page.on('pageerror', e => errs.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });

await page.goto(gameUrl(20261225), { waitUntil: 'commit', timeout: 20000 });
let fatalErr = null;
page.on('pageerror', e => { if (!fatalErr) fatalErr = e; });
const tStart = Date.now();
while (Date.now() - tStart < 120000) {
  if (fatalErr) { console.error('FATAL PAGE ERROR DURING STARTUP:', fatalErr.stack || String(fatalErr)); await browser.close(); process.exit(1); }
  const ready = await page.evaluate(() => window.__rainReady === true).catch(() => false);
  if (ready) break;
  await new Promise(r => setTimeout(r, 1000));
}
const isReady = await page.evaluate(() => window.__rainReady === true);
console.log('Page ready after', ((Date.now() - tStart) / 1000).toFixed(1), 's, ready =', isReady);
if (!isReady) { await browser.close(); process.exit(1); }

const out = await page.evaluate(() => {
  window.__loopPaused = true;
  const R = window.__rain, ctx = R.ctx, g = R.game, P = R.player;
  R.start(); document.getElementById('overlay').style.display = 'none';
  const stepN = (n, dt = 1 / 60) => { for (let i = 0; i < n; i++) R.step(dt, false); };
  R.atmosphere.nextLightningIn = 1e9; R.clearLightning();
  const res = {};
  res.rainErrors = R.errors.slice();
  res.battery = { init: g.initialBatterySeconds, cur: g.batterySeconds, perCell: g.batterySecondsPerCell };

  // Room counts & area & overlap & volume ratio per apartment
  let minAll = 999, maxAll = 0, minNS = 999, maxNS = 0, minFloor = 999, maxFloor = 0, minRoomArea = 999, maxRoomArea = 0;
  const perApt = [];
  for (const apt of R.apartments3) {
    const all = apt.rooms.length;
    const ns = apt.rooms.filter(r => !r.isSecret).length;
    const floor = apt.rooms.filter(r => !r.isSecret && !r.isMezz).length;
    const areas = apt.rooms.filter(r => !r.isSecret).map(r => +((r.u1 - r.u0) * (r.z1 - r.z0)).toFixed(1));
    minAll = Math.min(minAll, all); maxAll = Math.max(maxAll, all);
    minNS = Math.min(minNS, ns); maxNS = Math.max(maxNS, ns);
    minFloor = Math.min(minFloor, floor); maxFloor = Math.max(maxFloor, floor);
    for (const a of areas) { minRoomArea = Math.min(minRoomArea, a); maxRoomArea = Math.max(maxRoomArea, a); }
    perApt.push({ num: apt.num, kind: apt.kind, all, ns, floor, ratio: +apt.volumeRatio.toFixed(2), avgArea: +(areas.reduce((s, x) => s + x, 0) / areas.length).toFixed(1) });
  }
  res.roomStats = { minAll, maxAll, minNS, maxNS, minFloor, maxFloor, minRoomArea, maxRoomArea, perApt };

  // Overlaps across apartments (non-mezz non-secret)
  let overlaps = 0;
  for (let i = 0; i < R.apartments3.length; i++) for (let j = i + 1; j < R.apartments3.length; j++) {
    const A = R.apartments3[i], B = R.apartments3[j];
    if (A.side !== B.side) continue;
    for (const ra of A.rooms) for (const rb of B.rooms) {
      if (ra.isMezz || rb.isMezz) continue;
      const iu = Math.min(ra.u1, rb.u1) - Math.max(ra.u0, rb.u0), iz = Math.min(ra.z1, rb.z1) - Math.max(ra.z0, rb.z0);
      const yEndA = ra.floorY + (ra.isLoftHall ? 5.86 : 2.86), yEndB = rb.floorY + (rb.isLoftHall ? 5.86 : 2.86);
      if (iu > 0.01 && iz > 0.01 && Math.min(yEndA, yEndB) - Math.max(ra.floorY, rb.floorY) > 0.01) overlaps++;
    }
  }
  res.overlaps = overlaps;

  // Hide cabinet coverage
  const roomsWithCab = R.apartments3.reduce((s, a) => s + a.rooms.filter(r => ctx.hideCabinets3.some(c => c.aptIndex === a.aptIndex && c.roomId === r.id)).length, 0);
  const totalAptRooms = R.apartments3.reduce((s, a) => s + a.rooms.length, 0);
  res.hideCab = { roomsWithCab, totalAptRooms, brCabs: ctx.hideCabinets3.filter(c => c.backrooms).length };

  // Bug fix 2 test: flashlight off with charge left + 0 spare batteries -> clap MUST light sound lamps (before 30min)
  g.spareBatteries = 0; g.batterySeconds = 600; g.playTime = 20; P.flashOn = true;
  P.toggleFlashlight(); // turn flashlight OFF via real F toggle
  stepN(150); // 2.5s > 0.6s old bug debounce
  res.afterFlashOff = { flashOn: P.flashOn, batterySeconds: g.batterySeconds, fullDark: g.fullDark };
  // Stand near a sound lamp on 1F landing
  R.teleport(0, 0, 0.95);
  P.flashOn = false;
  stepN(5);
  const litByClap = R.clap();
  stepN(40);
  const lampLevels = ctx.lamps.filter(l => l.pos.distanceTo(P.pos) < 6).map(l => +l.level.toFixed(3));
  res.clapAfterFlashOffBefore30Min = { litByClap, maxLampLevel: Math.max(0, ...lampLevels) };

  // At 30 minutes (aging exhausted) -> clap does NOT light lamps
  for (const l of ctx.lamps) { l.timer = 0; l.level = 0; }
  g.playTime = 1801; g.step(0.05); g.soundLampBrightness = 0; g.rawLampBrightness = 0;
  P.flashOn = false;
  const litAt1800 = R.clap();
  stepN(30);
  res.clapAt30Min = { litByClap: litAt1800, maxLampLevel: Math.max(0, ...ctx.lamps.map(l => l.level)) };
  // Restore clean state for screenshots
  g.playTime = 30; g.rawLampBrightness = 1 - 30 / 1800; g.soundLampBrightness = g.rawLampBrightness;
  g.spareBatteries = 10; g.batterySeconds = 900;

  // Dim ambient info
  const ambs = [];
  R.scene.traverse(o => { if (o.isAmbientLight) ambs.push(o.intensity); });
  res.ambientIntensities = ambs;

  // Setup a nice room camera pose for screenshot comparison (living room of apartment 1, unlocked)
  const apt = R.apartments3[0];
  const living = apt.rooms.find(r => r.role === 'living') || apt.rooms.find(r => r.role === 'bedroom');
  const ed = ctx.entryDoors3[apt.aptIndex];
  ed.locked = false; ed.open = true; ed.angle = ed.openDelta; ed.targetAngle = ed.openDelta; ed.group.rotation.y = ed.closedRotY + ed.angle;
  window.__shotRoom = { aptIndex: apt.aptIndex, u: (living.u0 + living.u1) / 2, z: (living.z0 + living.z1) / 2, y: living.floorY, name: living.name, w: living.u1 - living.u0, d: living.z1 - living.z0 };
  return res;
});

console.log('QUICK CHECK DATA:');
console.log(JSON.stringify(out, null, 2));

const shotDir = 'D:\\临时下载\\.screenshots\\';
import fs from 'fs';
fs.mkdirSync(shotDir, { recursive: true });

// Screenshot 1: dim ambient visibility with flashlight OFF & lamps OFF
await page.evaluate(() => {
  const R = window.__rain, g = R.game, P = R.player, ctx = R.ctx;
  R.clearLightning(); ctx.atmosphere.nextLightningIn = 1e9;
  for (const l of ctx.lamps) { l.timer = 0; l.level = 0; }
  const s = window.__shotRoom;
  const apt = R.apartments3[s.aptIndex];
  // Stand near one side of room looking across toward interior furniture
  const sx = apt.planToWorldX(s.u - s.w * 0.28), sz = s.z - s.d * 0.28;
  R.teleport(sx, s.y, sz);
  R.lookAt(apt.planToWorldX(s.u + s.w * 0.15), s.y + 1.25, s.z + s.d * 0.15);
  P.flashOn = false; P.update(0.016, false); P.updateFlashlight(0);
  g.spareBatteries = 10; g.fullDark = false;
  R.renderPass && 0;
  // Render frame via step
  document.getElementById('overlay').style.display = 'none'; R.atmosphere.update(0.016, 0.9, 'apt'); R.renderer.render(R.scene, R.camera);
});
await page.screenshot({ path: shotDir + 'r4_dim_ambient.png' });

// Screenshot 2: flashlight ON same viewpoint
await page.evaluate(() => {
  const R = window.__rain, P = R.player;
  P.flashOn = true;
  document.getElementById('overlay').style.display = 'none'; R.atmosphere.update(0.016, 0.9, 'apt'); R.renderer.render(R.scene, R.camera);
});
await page.screenshot({ path: shotDir + 'r4_flashlight_on.png' });

// Screenshot 3: 3D entity model lit by flashlight in front of camera
await page.evaluate(() => {
  const R = window.__rain, P = R.player, g = R.game;
  R.entity.spawnFinaleAtUpperFloor({ x: 0, y: 0, z: 0 }, 0); // uses real entity model at custom pos
  const px = P.pos.x, pz = P.pos.z, py = P.pos.y;
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  R.entity.pos.set(px + fx * 3.2, py, pz + fz * 3.2);
  R.entity.model.root.position.set(px + fx * 3.2, py, pz + fz * 3.2);
  R.entity.model.root.rotation.y = Math.atan2(px - (px + fx * 3.2), pz - (pz + fz * 3.2));
  R.entity.model.root.visible = true;
  R.entity.model.animate(1.2, 0, 'idle');
  P.flashOn = true;
  document.getElementById('overlay').style.display = 'none'; R.atmosphere.update(0.016, 0.9, 'apt'); R.player.updateFlashlight(0); for (let i = 0; i < 3; i++) R.renderer.render(R.scene, R.camera);
});
await page.screenshot({ path: shotDir + 'r4_entity_model.png' });

// Screenshot 4: ritual altar mutation lit by flashlight in a big visited room
await page.evaluate(() => {
  const R = window.__rain, g = R.game, P = R.player, ctx = R.ctx;
  R.entity.state.active = false; R.entity.state.state = 'idle';
  R.entity.model.root.visible = false;
  const s = window.__shotRoom;
  const apt = R.apartments3[s.aptIndex];
  const room = apt.rooms.find(r => r.name === s.name) || apt.rooms[0];
  // Mark room visited and force roomMutation session inside room
  g.roomVisits.set(apt.aptIndex + ':' + room.id, { count: 2, firstAt: 1, lastAt: 10 });
  // Trigger via roomMutation force through anomaly internal: use force with sessionType and a visited setup
  R.anomaly.state.sessionType = 'roomMutation';
  const before = R.anomaly.state.typeCounts.roomMutation;
  // Call spawnRoomMutation via scheduler by temporarily setting only this room visited
  const savedVisits = new Map(g.roomVisits);
  g.roomVisits.clear();
  g.roomVisits.set(apt.aptIndex + ':' + room.id, { count: 1, firstAt: 1, lastAt: 10 });
  R.anomaly.force('roomMutation');
  g.roomVisits = savedVisits;
  const rec = R.anomaly.getActiveRecords().find(r => r.type === 'roomMutation');
  if (rec) {
    const cx = rec.spot.wx, cz = rec.spot.wz, rot = rec.spot.rotY;
    const fx = Math.sin(rot), fz = Math.cos(rot);
    R.teleport(cx + fx * 3.0, room.floorY, cz + fz * 3.0);
    R.lookAt(cx, room.floorY + 1.1, cz);
    P.flashOn = true; g.batterySeconds = 900;
    document.getElementById('overlay').style.display = 'none'; R.atmosphere.update(0.016, 0.9, 'apt'); R.renderer.render(R.scene, R.camera);
  }
  window.__altarSpawned = !!rec;
});
await page.screenshot({ path: shotDir + 'r4_ritual_altar.png' });

const post = await page.evaluate(() => ({ altarSpawned: window.__altarSpawned, errors: window.__rain.errors, roomsInfo: window.__rain.info() }));
console.log('SCREENSHOT POST INFO:', JSON.stringify(post, null, 2));
await page.evaluate(() => {
  const R = window.__rain, P = R.player, ctx = R.ctx;
  // Force a gaze painting and light it with flashlight from front for visual eye alignment check.
  // Keep fullDark=true and only step anomaly+flashlight directly (otherwise anomaly.update cleans it up when fullDark=false).
  R.anomaly.cleanupAll();
  R.game.fullDark = true; R.game.batterySeconds = 0; R.game.spareBatteries = 0; P.flashOn = false;
  const rec = R.anomaly.force('gaze', 1) || R.anomaly.force('gaze', 0);
  window.__gazeSpawnOk = !!rec;
  if (rec && rec.type === 'gaze') {
    window.__gazeRec = rec.variantId;
    R.anomaly.state.active = true;
    const gpos = rec.group.position, rot = rec.group.rotation.y;
    const nx = Math.sin(rot), nz = Math.cos(rot), rx = Math.cos(rot), rz = -Math.sin(rot);
    R.teleport(gpos.x + nx * 2.4 + rx * 0.5, rec.mount.floorY, gpos.z + nz * 2.4 + rz * 0.5);
    R.lookAt(gpos.x, gpos.y, gpos.z);
    P.flashOn = true; R.game.batterySeconds = 900;
    P.updateFlashlight(0.016);
    R.anomaly.update(1/60);
    window.__gazeOffsetX = rec.offsetX;
    R.composer.render(1/60);
  }
  document.getElementById('overlay').style.display = 'none';
});
await page.screenshot({ path: shotDir + 'r4_gaze.png' });

import fs2 from 'fs';
fs2.writeFileSync('tests/quickCheck_result.json', JSON.stringify({ ...out, post, errs }, null, 2), 'utf8');
console.log('ROOM STATS SUMMARY:', JSON.stringify({ minAll: out.roomStats.minAll, maxAll: out.roomStats.maxAll, minNS: out.roomStats.minNS, maxNS: out.roomStats.maxNS, minFloor: out.roomStats.minFloor, maxFloor: out.roomStats.maxFloor, minRoomArea: out.roomStats.minRoomArea, maxRoomArea: out.roomStats.maxRoomArea, overlaps: out.overlaps }));
console.log('PAGE ERRORS:', errs);
await browser.close();
