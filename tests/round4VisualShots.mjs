import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
import { gameUrl, CHROME_PATH, CHROME_ARGS } from './urlHelper.mjs';

const shotDir = 'D:/临时下载/.screenshots/';
mkdirSync(shotDir, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true, args: CHROME_ARGS });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', e => errs.push(String(e)));
await page.goto(gameUrl(20261225), { waitUntil: 'commit', timeout: 20000 });
await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 120000 });

// 0. Start overlay (verify card layout & text)
await page.screenshot({ path: shotDir + 'r4v_00_start_overlay.png' });

const summary = {};
await page.evaluate(() => {
  window.__loopPaused = true;
  const R = window.__rain, g = R.game, ctx = R.ctx, P = R.player;
  R.start();
  ctx.entryDoors3[0].locked = false; ctx.entryDoors3[0].everOpened = true; ctx.entryDoors3[0].open = true;
  ctx.entryDoors3[0].angle = ctx.entryDoors3[0].openAngle || 1.4;
});

// Helper in node to position & shoot a forced type
async function shootImageAnomaly(type, variant, file, opts = {}) {
  const info = await page.evaluate(({ type, variant, opts }) => {
    const R = window.__rain, g = R.game, ctx = R.ctx, P = R.player;
    R.anomaly.cleanupAll();
    // Put player in a clean unlocked apartment spot for predictable walls
    const apt = ctx.apartments3[0];
    const room = apt.rooms.find(r => r.role === 'living' && !r.isMezz) || apt.rooms[0];
    const px = apt.planToWorldX(room.freePoint ? room.freePoint.u : (room.u0 + room.u1) / 2);
    const pz = room.freePoint ? room.freePoint.z : (room.z0 + room.z1) / 2;
    R.teleport(px, room.floorY, pz, 0, 0);
    g.fullDark = true; g.batterySeconds = 0; g.spareBatteries = 0; g.fullDarkHoldTime = 20; P.flashOn = false;
    R.anomaly.state.active = true;
    R.anomaly.update(0.02);
    const rec = R.anomaly.force(type, variant);
    if (!rec || rec.type !== type) return { ok: false, type: rec && rec.type };
    const obj = rec.group || rec.mesh || (rec.model && rec.model.root);
    const mp = obj.position.clone();
    const rot = rec.group ? rec.group.rotation.y : Math.atan2(rec.mount.nx, rec.mount.nz);
    const nx = Math.sin(rot), nz = Math.cos(rot);
    const dist = opts.dist || 2.5;
    R.teleport(mp.x + nx * dist, rec.mount ? rec.mount.floorY : mp.y - 1.38, mp.z + nz * dist);
    R.lookAt(mp.x, mp.y, mp.z);
    // Light with flashlight directly and advance anomaly only
    P.flashOn = true; g.batterySeconds = 600; P.updateFlashlight(0.016);
    for (let i = 0; i < 3; i++) { P.updateFlashlight(1/60); R.anomaly.update(1/60); }
    if (opts.mode === 'dualHorror') {
      // 1. Dark phase: flashlight off -> horror swap
      P.flashOn = false; P.updateFlashlight(1/60);
      for (let i = 0; i < 12; i++) R.anomaly.update(0.1);
      window.__dualDarkSkin = rec.currentSkin;
      // 2. Relight -> horror face held under real flashlight
      P.flashOn = true; g.batterySeconds = 600; P.updateFlashlight(1/60);
      for (let i = 0; i < 4; i++) { P.updateFlashlight(1/60); R.anomaly.update(1/60); R.composer.render(1/60); }
    } else {
      for (let i = 0; i < 3; i++) { P.updateFlashlight(1/60); R.composer.render(1/60); }
    }
    document.getElementById('overlay').style.display = 'none';
    return {
      ok: true, recType: rec.type, variant: rec.variantKey || rec.variantId,
      currentSkin: rec.currentSkin, darkSkin: window.__dualDarkSkin || null,
      revealed: rec.revealed, meshVisible: rec.mesh ? rec.mesh.visible : true,
      offsetX: rec.offsetX, horrorHoldTimer: rec.horrorHoldTimer,
      pos: [mp.x, mp.y, mp.z].map(v => +v.toFixed(2)), playerY: +R.player.pos.y.toFixed(2)
    };
  }, { type, variant, opts });
  await page.screenshot({ path: shotDir + file });
  return info;
}

summary.jumpscare = await shootImageAnomaly('jumpscare', 0, 'r4v_01_jumpscare_revealed.png', { dist: 2.4 });
summary.dualNormal = await shootImageAnomaly('dualImage', 0, 'r4v_02_dual_normal_lit.png', { dist: 2.3 });
summary.dualHorror = await shootImageAnomaly('dualImage', 0, 'r4v_03_dual_horror_relit.png', { dist: 2.3, mode: 'dualHorror' });
summary.gaze = await shootImageAnomaly('gaze', 0, 'r4v_04_gaze_portrait.png', { dist: 2.3 });
// Stand off to one side of the gaze painting so eye pupils visibly track toward viewer
summary.gazeSide = await page.evaluate(() => {
  const R = window.__rain, P = R.player, g = R.game;
  const rec = R.anomaly.getActiveRecords().find(r => r.type === 'gaze');
  if (!rec) return { ok: false };
  const rot = rec.group.rotation.y, gp = rec.group.position;
  const nx = Math.sin(rot), nz = Math.cos(rot), rx = Math.cos(rot), rz = -Math.sin(rot);
  // Viewer 1.55m to painting's right (+localX side) and 2.0m in front
  R.teleport(gp.x + nx * 2.0 + rx * 1.55, gp.y - 1.38, gp.z + nz * 2.0 + rz * 1.55);
  R.lookAt(gp.x, gp.y, gp.z);
  P.flashOn = true; g.batterySeconds = 600; P.updateFlashlight(0.016);
  for (let i = 0; i < 4; i++) { P.updateFlashlight(1/60); R.anomaly.update(1/60); R.composer.render(1/60); }
  return { ok: true, offsetX: rec.offsetX, aimAngleDeg: rec.aimAngleDeg };
});
await page.screenshot({ path: shotDir + 'r4v_04_gaze_portrait.png' });

// Backrooms entity apparition: spawn real model in room101 and place it 3.4m in front of camera
// (entity auto-despawns within 4.2m or under prolonged direct flashlight, so do NOT step entity/anomaly AI here)
summary.backroomsEntity = await page.evaluate(() => {
  const R = window.__rain, g = R.game, P = R.player;
  R.anomaly.cleanupAll();
  R.preset('room101');
  g.fullDark = true; g.batterySeconds = 0; g.spareBatteries = 0; P.flashOn = false;
  R.anomaly.state.active = true;
  const rec = R.anomaly.force('backroomsEntity', 0);
  if (!rec || !rec.model || !rec.model.root) return { ok: false };
  const px = P.pos.x, pz = P.pos.z, py = P.pos.y;
  const fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  const ex = px + fx * 3.4, ez = pz + fz * 3.4;
  rec.model.root.position.set(ex, py, ez);
  rec.model.root.rotation.y = Math.atan2(px - ex, pz - ez);
  rec.model.root.visible = true;
  rec.model.animate && rec.model.animate(1.0, 0, 'idle');
  P.pos.y = py; P.update(0.016, false);
  R.lookAt(ex, py + 1.3, ez);
  P.flashOn = true; g.batterySeconds = 600; P.updateFlashlight(0);
  R.atmosphere.update(0.016, 0.9, 'apt');
  document.getElementById('overlay').style.display = 'none';
  for (let i = 0; i < 2; i++) R.renderer.render(R.scene, R.camera);
  return { ok: true, recType: rec.type, modelVisible: rec.model.root.visible };
});
await page.screenshot({ path: shotDir + 'r4v_05_backrooms_entity.png' });

// Room mutation altar: find a visited room and force mutation directly if supported via force
summary.roomMutation = await page.evaluate(() => {
  const R = window.__rain, g = R.game, ctx = R.ctx;
  R.anomaly.cleanupAll();
  // Visit a room twice inside apt 0 so roomVisits knows it
  const apt = ctx.apartments3[0];
  const room = apt.rooms.find(r => r.role === 'living' && !r.isMezz) || apt.rooms[0];
  const rx = apt.planToWorldX(room.freePoint.u), rz = room.freePoint.z;
  R.teleport(rx, room.floorY, rz);
  g.roomVisits.set(apt.aptIndex + ':' + room.id, { count: 3, firstAt: 1, lastAt: 2 });
  g.fullDark = true; g.batterySeconds = 0; g.spareBatteries = 0;
  R.anomaly.state.active = true;
  const rec = R.anomaly.force('roomMutation');
  if (!rec) return { ok: false };
  // Use mutation anchor spot (wx, wz, rotY) facing back into the room, same as verified quickCheck framing
  if (rec.spot && rec.spot.wx !== undefined) {
    const cx = rec.spot.wx, cz = rec.spot.wz, rot = rec.spot.rotY || 0;
    const fx = Math.sin(rot), fz = Math.cos(rot);
    R.teleport(cx + fx * 3.0, room.floorY, cz + fz * 3.0);
    R.lookAt(cx, room.floorY + 1.1, cz);
  }
  R.player.flashOn = true; g.batterySeconds = 600; R.player.updateFlashlight(0.016);
  document.getElementById('overlay').style.display = 'none';
  R.atmosphere.update(0.016, 0.9, 'apt');
  for (let i = 0; i < 3; i++) { R.player.updateFlashlight(1/60); R.composer.render(1/60); }
  return { ok: true, recType: rec.type, hasSpot: !!(rec.spot && rec.spot.wx !== undefined) };
});
await page.screenshot({ path: shotDir + 'r4v_06_room_mutation.png' });

// Journal credits expanded
await page.evaluate(() => {
  const R = window.__rain;
  R.game.fullDark = false; R.game.batterySeconds = 600;
  R.openJournal();
  const det = document.querySelector('#journalModal details');
  if (det) det.open = true;
  const st = document.querySelector('#journalStats');
  if (st) st.scrollIntoView();
  window.scrollTo(0, 0);
});
await page.waitForTimeout(300);
await page.screenshot({ path: shotDir + 'r4v_07_journal_credits.png' });
await page.evaluate(() => { window.__rain.closeModals(); });

// Finale red lights in stairwell: use a fresh page + manual system ticks to avoid heavy 20x full stepLogic timeout
await page.goto(gameUrl(20261225), { waitUntil: 'commit', timeout: 20000 });
await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 120000 });
summary.finale = await page.evaluate(() => {
  window.__loopPaused = true;
  const R = window.__rain, g = R.game, ctx = R.ctx;
  R.start();
  document.getElementById('overlay').style.display = 'none';
  R.anomaly.cleanupAll();
  g.fullDark = false; g.batterySeconds = 600;
  R.teleport(0, 0.05, 4.5, 0, 0);
  const item = g.keyItems.get('key-gate');
  const got = g.collectLoot(item);
  ctx.atmosphere.update(0.08, 1, 'stairwell');
  ctx.finale3.update(0.05);
  R.gameStep(0.05);
  ctx.atmosphere.update(0.08, 1, 'stairwell');
  // Aim LAST so nothing in game/finale ticks overwrites camera orientation; look toward stairwell landing lamp
  R.lookAt(0, 2.1, -3.5);
  R.player.updateFlashlight(0);
  R.composer.render(0.016);
  return { got, finaleRed: ctx.atmosphere.finaleRed, redLampCount: ctx.lamps.filter(l => l.finaleRed).length, nonSoundLamps: ctx.lamps.filter(l => l.kind !== 'sound').length };
});
await page.screenshot({ path: shotDir + 'r4v_08_finale_red.png' });

console.log('VISUAL SHOTS SUMMARY:', JSON.stringify(summary, null, 2));
console.log('PAGE ERRORS:', JSON.stringify(errs));
await browser.close();
