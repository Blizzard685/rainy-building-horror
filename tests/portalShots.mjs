import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { gameUrl, CHROME_PATH, CHROME_ARGS } from './urlHelper.mjs';

const SHOT_DIR = 'D:\\临时下载\\.screenshots';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: [...(CHROME_ARGS || ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox']), '--autoplay-policy=no-user-gesture-required']
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', e => { errs.push(String(e)); console.error('[PAGEERROR]', e); });

async function shot(name) {
  await page.evaluate(() => {
    const R = window.__rain, P = R.player;
    P.keys.clear(); P.virtualMove = null;
    R.step(0.001, false); // tiny logic tick: refreshes HUD label & light pool assignments without moving camera
    R.scene.updateMatrixWorld(true);
    R.camera.updateMatrixWorld(true);
    R.renderer.info.autoReset = false;
    R.renderer.info.reset();
    if (R.bloomPass && R.bloomPass.enabled) R.composer.render(0.016);
    else R.renderer.render(R.scene, R.camera);
  });
  await page.screenshot({ path: path.join(SHOT_DIR, name), timeout: 25000 });
  console.log('saved', name);
}

try {
  await page.goto(gameUrl(20261226), { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 90000 });

  // Pick an interior non-foyer room wall with clear LOS from a standing camera spot to the door
  const pick = await page.evaluate(() => {
    window.__loopPaused = true;
    const R = window.__rain, ctx = R.ctx, g = R.game, P = R.player, br = ctx.backrooms3;
    R.start(); ctx.notify = () => {};
    R.atmosphere.nextLightningIn = 1e9; R.clearLightning();
    g.batterySeconds = 900; P.flashOn = true; g.reloadTimer = 0;
    for (let i = 0; i < 8; i++) {
      const ed = R.entryDoors3[i];
      ed.locked = false; ed.open = true; ed.everOpened = true; ed.keepOpen = true;
      ed.angle = ed.openDelta; ed.targetAngle = ed.angle; ed.group.rotation.y = ed.closedRotY + ed.angle;
    }
    const mounts = br.buildPortalMountCatalog().filter(m =>
      m.zone === 'apt' && !m.entryLocked && m.roomObj && m.roomObj.role !== 'foyer'
    );
    let found = null;
    for (const m of mounts) {
      if (!br._debug.fullMountCheck(m)) continue;
      for (const d of [3.0, 3.4, 2.6]) {
        const cx = m.x + m.nx * d, cz = m.z + m.nz * d;
        if (ctx.isBlockedLOS && ctx.isBlockedLOS({ x: cx, y: m.floorY + 1.5, z: cz }, { x: m.x, y: m.floorY + 1.2, z: m.z })) continue;
        R.teleport(cx, m.floorY, cz, Math.atan2(m.nx, m.nz), 0, 'walk');
        R.physicsStep(1 / 60);
        if (Math.hypot(P.pos.x - cx, P.pos.z - cz) < 0.08 && Math.abs(P.pos.y - m.floorY) < 0.1) {
          found = { m, cx: P.pos.x, cz: P.pos.z, floorY: m.floorY };
          break;
        }
      }
      if (found) break;
    }
    if (!found) return { ok: false };
    window.__shotMount = found.m;
    R.teleport(found.cx, found.floorY, found.cz, 0, 0, 'walk');
    R.lookAt(found.m.x, found.floorY + 1.15, found.m.z);
    P.flashOn = true; P.updateFlashlight(0.1);
    window.__shotCam = { x: P.pos.x, y: found.floorY, z: P.pos.z };
    return { ok: true, cam: [found.cx, found.floorY + 1.62, found.cz].map(v => +v.toFixed(2)), face: { x: found.m.x, z: found.m.z }, roomName: found.m.roomName };
  });
  console.log('picked mount with clear LOS:', JSON.stringify(pick));
  if (!pick.ok) throw new Error('no clean LOS mount found');

  await shot('portal_01_wall_plain_before.png');

  const spawned = await page.evaluate(() => {
    const R = window.__rain, P = R.player, br = window.__rain.backrooms;
    const m = window.__shotMount, cam = window.__shotCam;
    const p = br.spawnPortal('room', 'test', { mount: m, instantOpen: false, darkBound: true, silent: true });
    if (!p) return { ok: false };
    window.__shotPortal = p;
    // Door materialized CLOSED on previously bare wall
    p.door.open = false; p.door.angle = 0; p.door.targetAngle = 0; p.door.group.rotation.y = p.door.closedRotY;
    R.teleport(cam.x, cam.y, cam.z, 0, 0, 'walk');
    R.lookAt(m.x, m.floorY + 1.15, m.z);
    P.flashOn = true; P.updateFlashlight(0.1);
    return { ok: true, plate: p.plateText, doorId: p.door.id };
  });
  console.log('spawned on same wall (closed):', JSON.stringify(spawned));
  if (!spawned.ok) throw new Error('failed to spawn on chosen mount');
  await shot('portal_02_room_door_on_wall.png');

  // Then it creaks itself half open: show open leaf + pitch-black doorway (slight side angle to see open leaf)
  await page.evaluate(() => {
    const R = window.__rain, P = R.player, p = window.__shotPortal, m = window.__shotMount;
    p.pendingOpen = false;
    p.door.open = true; p.door.everOpened = true; p.door.angle = p.door.openDelta * 0.86; p.door.targetAngle = p.door.angle;
    p.door.group.rotation.y = p.door.closedRotY + p.door.angle;
    R.teleport(m.x + m.tx * 0.8 + m.nx * 2.4, m.floorY, m.z + m.tz * 0.8 + m.nz * 2.4, 0, 0, 'walk');
    R.lookAt(m.x - m.tx * 0.05, m.floorY + 1.18, m.z);
    P.flashOn = true; P.updateFlashlight(0.1);
  });
  await shot('portal_02b_portal_creaked_open.png');

  // Physical walk through door into backrooms
  const walkedIn = await page.evaluate(() => {
    const R = window.__rain, P = R.player, br = window.__rain.backrooms;
    const p = window.__shotPortal;
    R.teleport(p.face.x + p.nx * 2.0, p.floorY, p.face.z + p.nz * 2.0, Math.atan2(p.nx, p.nz), 0, 'walk');
    P.flashOn = true;
    P.virtualMove = { f: 1, r: 0, run: false, up: 0 };
    for (let i = 0; i < 120 && !br.contains(P.pos); i++) R.simStep(1 / 60, true);
    P.virtualMove = null;
    return { inside: br.contains(P.pos), pos: P.pos.toArray().map(v => +v.toFixed(2)) };
  });
  console.log('walked into backrooms:', JSON.stringify(walkedIn));

  // Inside floor wing: place player at spot FIRST, then clap lamps & let point pool bind, then frame camera
  await page.evaluate(() => {
    const R = window.__rain, ctx = R.ctx, P = R.player;
    g_prep(R, ctx);
    function g_prep(R, ctx) {
      R.teleport(-18.8, -60, -0.3, 0, 0, 'walk');
      P.flashOn = true; R.game.batterySeconds = 900;
      ctx.triggerClapLamps(P.pos, 3.5);
      R.simulate(0.35, 1 / 60, true);
      ctx.triggerClapLamps({ x: -12, y: -58, z: 0 }, 3.5);
      R.simulate(0.2, 1 / 60, true);
      R.teleport(-18.8, -60, -0.3, 0, 0, 'walk');
      R.lookAt(-3.0, -58.8, 0.1);
      P.flashOn = true; P.updateFlashlight(0.1);
      ctx.atmosphere._assignLights(0.016);
    }
  });
  await shot('portal_03_impossible_floor_interior.png');

  // Room wing corridor looking south toward impossible rooms + return corridor
  await page.evaluate(() => {
    const R = window.__rain, ctx = R.ctx, P = R.player;
    R.teleport(15.2, -60, -6.5, 0, 0, 'walk');
    P.flashOn = true; R.game.batterySeconds = 900;
    ctx.triggerClapLamps(P.pos, 3.5);
    R.simulate(0.3, 1 / 60, true);
    ctx.triggerClapLamps({ x: 15, y: -58, z: 4 }, 3.5);
    R.simulate(0.2, 1 / 60, true);
    R.teleport(15.2, -60, -6.5, 0, 0, 'walk');
    R.lookAt(16.2, -58.7, 6.5);
    P.flashOn = true; P.updateFlashlight(0.1);
    ctx.atmosphere._assignLights(0.016);
  });
  await shot('portal_04_impossible_rooms_corridor.png');

  // Return to building via return door -> dark-bound door vanishes -> exact same viewpoint as shot 01/02 shows bare wall
  const restoreInfo = await page.evaluate(() => {
    const R = window.__rain, ctx = R.ctx, P = R.player, br = ctx.backrooms3;
    const m = window.__shotMount, cam = window.__shotCam;
    const ok = br.returnToBuilding('backdoor-room-wing');
    const gone = !ctx.doors.includes(window.__shotPortal.door);
    R.game.batterySeconds = 900;
    R.teleport(cam.x, cam.y, cam.z, 0, 0, 'walk');
    R.lookAt(m.x, m.floorY + 1.15, m.z);
    P.flashOn = true; P.updateFlashlight(0.1);
    return { ok, gone, activeLeft: br.getActivePortals().length };
  });
  console.log('after return door door-gone status:', JSON.stringify(restoreInfo));
  await shot('portal_05_wall_restored_same_view.png');

  // Secret chamber with detector revealed (open push wall, clap light in chamber, flashlight on stand)
  await page.evaluate(() => {
    const R = window.__rain, ctx = R.ctx, P = R.player, br = ctx.backrooms3;
    br.openSecretChamber();
    R.simulate(1.8, 1 / 60, true);
    R.teleport(16.8, -60, 12.0, 0, 0, 'walk');
    ctx.triggerClapLamps({ x: 17.2, y: -57.5, z: 13.2 }, 3.2);
    R.simulate(0.35, 1 / 60, true);
    R.teleport(16.8, -60, 12.0, 0, 0, 'walk');
    R.lookAt(18.45, -60 + 0.8, 14.4);
    P.flashOn = true; P.updateFlashlight(0.1);
    ctx.atmosphere._assignLights(0.016);
  });
  await shot('portal_06_secret_chamber_detector.png');

  // Bonus: stairwell "non-existent floor" green iron door with wrong floor plate on stair landing wall
  const floorDoorShot = await page.evaluate(() => {
    const R = window.__rain, ctx = R.ctx, P = R.player, br = ctx.backrooms3;
    R.teleport(0, 6, 2.4, 0, 0, 'walk');
    P.flashOn = true; R.game.batterySeconds = 900;
    const mounts = br.buildPortalMountCatalog();
    let p = null;
    for (const m of mounts) {
      if (m.zone !== 'stairwell') continue;
      const fullM = br._debug.fullMountCheck(m);
      if (!fullM) continue;
      const cand = br.spawnPortal('floor', 'test', { mount: m, instantOpen: false, darkBound: true, silent: true });
      if (cand) { p = cand; break; }
    }
    if (!p) return { ok: false };
    const cx = p.face.x + p.nx * 2.7, cz = p.face.z + p.nz * 2.7;
    R.teleport(cx, p.floorY, cz, 0, 0, 'walk');
    R.lookAt(p.face.x, p.floorY + 1.2, p.face.z);
    P.flashOn = true; P.updateFlashlight(0.1);
    return { ok: true, plate: p.plateText, face: p.face, floorY: p.floorY };
  });
  console.log('stairwell floor portal shot:', JSON.stringify(floorDoorShot));
  await shot('portal_07_stairwell_floor_door.png');

  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  console.log('ALL 6 SCREENSHOTS CAPTURED, 0 page errors');
} catch (e) {
  console.error('SHOTS FAILED:', e && e.stack ? e.stack : e);
  process.exitCode = 1;
} finally {
  await browser.close();
}
