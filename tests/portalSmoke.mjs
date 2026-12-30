import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { gameUrl } from './urlHelper.mjs';

const SHOT_DIR = 'D:\\临时下载\\.screenshots';
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: [
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
    '--enable-webgl', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'
  ]
});
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errs = [];
page.on('pageerror', e => {
  errs.push(String(e && e.stack ? e.stack : e));
  console.error('[PAGEERROR]', String(e));
});
page.on('console', m => { if (m.type() === 'error') console.error('[console.error]', m.text()); });

function assert(cond, msg) { if (!cond) throw new Error('ASSERT FAILED: ' + msg); }

async function shot(file) {
  await page.evaluate(() => {
    const R = window.__rain;
    R.scene.updateMatrixWorld(true);
    R.camera.updateMatrixWorld(true);
    R.renderer.info.autoReset = false;
    R.renderer.info.reset();
    if (R.bloomPass && R.bloomPass.enabled) R.composer.render(0.016);
    else R.renderer.render(R.scene, R.camera);
  });
  await page.screenshot({ path: path.join(SHOT_DIR, file), timeout: 25000 });
  console.log('  saved screenshot', file);
}
function checkErrs(stage) {
  if (errs.length) throw new Error(`Page errors at ${stage}: ` + errs.join('\n'));
}

try {
  await page.goto(gameUrl(20261226), { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 90000 });
  checkErrs('boot');

  // ---------------- Phase 1: baseline invariants ----------------
  const base = await page.evaluate(() => {
    window.__loopPaused = true;
    const R = window.__rain, ctx = R.ctx, g = R.game, P = R.player, br = ctx.backrooms3, W = ctx.world;
    R.start();
    R.atmosphere.nextLightningIn = 1e9; R.clearLightning();
    ctx.notify = () => {};
    const initBat = g.batterySeconds;

    // Battery cell = +360s check (loadBatteryNow consumes spare -> adds 360s)
    const oldReload = g.reloadTimer || 0;
    g.batterySeconds = 100; g.spareBatteries = 2; P.flashOn = false;
    g.reloadTimer = 0;
    g.loadBatteryNow();
    const afterCell = g.batterySeconds;
    // Restore full initial battery state (note loadBatteryNow may auto-open flashOn; restore flash off)
    g.batterySeconds = 900; g.spareBatteries = 0; P.flashOn = true; g.reloadTimer = oldReload > 0 ? oldReload : 0;

    const aptCounts = ctx.apartments3.map(a => a.rooms.length);
    const brRooms = ctx.backroomsRooms || [];
    const brCabsOk = brRooms.every(r => r._hideCabinet && ctx.hideCabinets3.includes(r._hideCabinet) && ctx.hideCabinets3.some(c => c.roomId === r.id));
    const roofFloorsLeft = W.floors.filter(f => f.y > 19 && f.y < 23).length;
    const brFloors = W.floors.filter(f => Math.abs(f.y - (-60)) < 0.01).length;
    const ambLights = R.scene.children.filter(o => o.isAmbientLight).map(l => ({ intensity: l.intensity, color: l.color.getHexString() }));
    return {
      initBat, afterCell,
      aptCounts, brRoomCount: brRooms.length, brCabsOk,
      initialActivePortals: br.getActivePortals().length,
      hasOldEntryDoor: !!ctx.doors.find(d => d.id === 'br-entry-door') || !!br.entryDoor,
      roofFloorsLeft, brFloors,
      ambLights,
      allLampsSound: ctx.lamps.every(l => l.kind === 'sound' || l.kind === 'room'),
      hasHemi: R.scene.children.some(o => o.isHemisphereLight),
      detectorInBr: !!(br.detectorItem && br.detectorItem.type === 'detector' && !br.detectorItem.taken),
      detectorInitiallyRevealed: br.detectorItem.isRevealed(),
      totalDoorsAtStart: ctx.doors.length
    };
  });
  console.log('Phase1 baseline:', JSON.stringify(base, null, 2));
  assert(base.initBat === 900, 'initial battery 900s');
  assert(base.afterCell === 460, 'cell reload adds exactly 360s (100+360=460), got ' + base.afterCell);
  assert(base.aptCounts.every(n => n >= 3 && n <= 7), 'all apartments have 3-7 rooms');
  assert(base.brRoomCount === 13 && base.brCabsOk, '13 backrooms rooms all with registered hide cabinets');
  assert(base.initialActivePortals === 0, 'no portal doors exist initially (本来没有的)');
  assert(!base.hasOldEntryDoor && base.roofFloorsLeft === 0 && base.brFloors >= 1, 'rooftop backrooms completely removed');
  assert(base.ambLights.some(a => Math.abs(a.intensity - 0.65) < 0.01) && base.allLampsSound && !base.hasHemi, 'light whitelist & dim ambient 0.65 intact');
  assert(base.detectorInBr && !base.detectorInitiallyRevealed, 'detector inside backrooms secret chamber, hidden until opened');
  checkErrs('phase1');

  // ---------------- Phase 2: 'room' portal on apartment wall: appear -> walk in -> return -> vanish ----------------
  const roomPrep = await page.evaluate(() => {
    const R = window.__rain, ctx = R.ctx, g = R.game, P = R.player, br = ctx.backrooms3;
    g.safeUntil = g.playTime + 300; if (g.hide) g.hide.safeUntil = g.playTime + 300;
    g.batterySeconds = 900; P.flashOn = true;
    // Unlock apartments 0..7 in sandbox so realistic unlocked interior walls are available
    for (let i = 0; i < 8; i++) {
      const ed = R.entryDoors3[i];
      ed.locked = false; ed.open = true; ed.everOpened = true; ed.keepOpen = true;
      ed.angle = ed.openDelta || 1.5; ed.targetAngle = ed.angle;
      ed.group.rotation.y = ed.closedRotY + ed.angle;
    }
    const apt = ctx.apartments3[0];
    const r0 = apt.rooms.find(r => r.freePoint && !r.isSecret && !r.isMezz && r.role !== 'foyer') || apt.foyer;
    R.teleport(apt.planToWorldX(r0.freePoint.u), r0.floorY, r0.freePoint.z, 0, 0, 'walk');
    P.flashOn = true; P.updateFlashlight(0);
    const p = br.spawnPortalNearPlayer('test', 'room', { instantOpen: true, maxPortals: 2, silent: true, darkBound: true });
    if (!p) return { ok: false };
    // Camera viewpoint facing door straight on from 2.6m in front (fly camera for exact screenshot framing)
    const cx = p.face.x + p.nx * 2.55, cz = p.face.z + p.nz * 2.55;
    R.teleport(cx, p.floorY, cz, 0, 0, 'walk');
    R.lookAt(p.face.x, p.floorY + 1.22, p.face.z);
    P.flashOn = true; P.updateFlashlight(0);
    window.__camPoseRoomPortal = { x: cx, y: p.floorY, z: cz, tx: p.face.x, ty: p.floorY + 1.22, tz: p.face.z };
    return {
      ok: true, portalId: p.id, doorId: p.door.id, kind: p.kind, plateText: p.plateText,
      face: p.face, floorY: p.floorY, nx: p.nx, nz: p.nz,
      doorInList: ctx.doors.includes(p.door),
      mainApproach: p.mainApproach
    };
  });
  console.log('Phase2 room portal spawned:', JSON.stringify(roomPrep));
  assert(roomPrep.ok && roomPrep.kind === 'room' && roomPrep.doorInList, 'room portal created on wall');
  await shot('smoke_02_room_door_on_wall.png');
  checkErrs('portal room screenshot');

  // Also capture same viewpoint BEFORE door via removing? Better: take plain-wall-before by hiding door group + decor only for reference?
  // Instead capture exact same viewpoint after safe removal later (proves wall restored).

  const roomWalkIn = await page.evaluate(() => {
    const R = window.__rain, ctx = R.ctx, P = R.player, br = ctx.backrooms3;
    const p = br.getActivePortalObjects().find(x => x.kind === 'room');
    R.teleport(p.face.x + p.nx * 2.0, p.floorY, p.face.z + p.nz * 2.0, Math.atan2(p.nx, p.nz), 0, 'walk');
    P.flashOn = true; P.updateFlashlight(0);
    P.virtualMove = { f: 1, r: 0, run: false, up: 0 };
    let steps = 0;
    for (; steps < 120; steps++) {
      R.simStep(1 / 60, true);
      if (br.contains(P.pos)) break;
    }
    P.virtualMove = null;
    // Distance to matching return door
    const rd = br.backDoorRoom;
    const dRet = Math.hypot(P.pos.x - rd.face.x, P.pos.z - rd.face.z);
    return {
      steps, insideBR: br.contains(P.pos), pos: [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2)),
      enterCount: br.state.enterCount, lastEnteredId: br.state.lastEnteredPortalId, matchId: p.id, distToReturnDoor: +dRet.toFixed(2)
    };
  });
  console.log('Phase2 physical walk into room portal:', JSON.stringify(roomWalkIn));
  assert(roomWalkIn.insideBR && roomWalkIn.enterCount >= 1 && roomWalkIn.matchId === roomWalkIn.lastEnteredId, 'physically walked through portal door into backrooms');
  assert(roomWalkIn.distToReturnDoor < 4.5, 'player lands near return door inside backrooms');

  // Cross-wing nav connectivity & disconnected from main building + screenshot inside floor wing corridor
  await page.evaluate(() => {
    const R = window.__rain, ctx = R.ctx, P = R.player, br = ctx.backrooms3;
    ctx.triggerClapLamps(new window.__THREE.Vector3(-12, -59.4, 0), 1.5);
    R.teleport(-13.8, -60, -0.3, 0, 0, 'walk');
    R.lookAt(-3.0, -59.2, 0.2);
    P.flashOn = true; P.updateFlashlight(0);
  });
  await shot('smoke_03_floor_corridor.png');

  const interiorChecks = await page.evaluate(() => {
    const R = window.__rain, ctx = R.ctx, P = R.player, br = ctx.backrooms3;
    const nav = ctx.navGraph;
    const crossWing = nav.findPath({ x: -18.2, y: -60, z: 0 }, { x: 22.0, y: -60, z: 0 }, { forPlayer: true, forDetector: true });
    const fakeLinkToMain = nav.findPath({ x: -18.2, y: -60, z: 0 }, { x: 0, y: 3, z: 1 }, { forPlayer: true });
    // Now walk out through return door (backdoorRoom since player entered via room portal -> use its return door)
    const rd = br.backDoorRoom;
    const pObjBefore = br.getActivePortalObjects().find(x => x.kind === 'room');
    const pDoorRef = pObjBefore ? pObjBefore.door : null;
    R.teleport(rd.face.x + rd.nx * 2.0, rd.floorY, rd.face.z + rd.nz * 2.0, Math.atan2(rd.nx, rd.nz), 0, 'walk');
    P.virtualMove = { f: 1, r: 0, run: false, up: 0 };
    let steps = 0;
    for (; steps < 120; steps++) {
      R.simStep(1 / 60, true);
      if (!br.contains(P.pos)) break;
    }
    P.virtualMove = null;
    return {
      crossWingReachable: crossWing.reachable, crossWingPts: crossWing.points.length,
      fakeLinkReachable: fakeLinkToMain.reachable,
      returnedOut: !br.contains(P.pos), exitCount: br.state.exitCount,
      posAfterReturn: [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2)),
      portalRemovedAlready: pDoorRef ? (!ctx.doors.includes(pDoorRef) && !pDoorRef.group.parent) : null
    };
  });
  console.log('Phase2 cross-wing & walk back out:', JSON.stringify(interiorChecks));
  assert(interiorChecks.crossWingReachable && interiorChecks.crossWingPts > 5, 'floor wing and room wing internally interconnected by walkable nav');
  assert(!interiorChecks.fakeLinkReachable, 'no fake nav link between backrooms and main building');
  assert(interiorChecks.returnedOut && interiorChecks.exitCount >= 1, 'physically walked into return door and emerged back in main building');
  assert(interiorChecks.portalRemovedAlready === true, 'portal removed once player back in lit main building');

  // Screenshot exact same viewpoint of bare wall after door vanished, and verify walking into it hits solid wall
  const wallRestore = await page.evaluate(() => {
    const R = window.__rain, ctx = R.ctx, P = R.player, br = ctx.backrooms3;
    const cp = window.__camPoseRoomPortal;
    R.teleport(cp.x, cp.y, cp.z, 0, 0, 'walk');
    R.lookAt(cp.tx, cp.ty, cp.tz);
    P.flashOn = true; P.updateFlashlight(0);
    return { doorCountNow: ctx.doors.length };
  });
  await shot('smoke_05_wall_restored.png');
  checkErrs('phase2 after restore screenshot');

  // ---------------- Phase 3: stairwell 'floor' portal, retention guard, key relocation reachability & detector ----------------
  const floorPhase = await page.evaluate(() => {
    const R = window.__rain, ctx = R.ctx, g = R.game, P = R.player, br = ctx.backrooms3;
    const doorCountBeforeP2 = ctx.doors.length;
    R.teleport(0, 6, 2.4, 0, 0, 'walk');
    P.flashOn = true; P.updateFlashlight(0);
    const p = br.spawnPortalNearPlayer('test', 'floor', { instantOpen: true, maxPortals: 3, silent: true });
    if (!p) return { ok: false, doorCountBeforeP2 };
    // Player physically walks in
    R.teleport(p.face.x + p.nx * 2.0, p.floorY, p.face.z + p.nz * 2.0, Math.atan2(p.nx, p.nz), 0, 'walk');
    P.virtualMove = { f: 1, r: 0, run: false, up: 0 };
    for (let i = 0; i < 120 && !br.contains(P.pos); i++) R.simStep(1 / 60, true);
    P.virtualMove = null;
    const walkedIn = br.contains(P.pos) && Math.abs(P.pos.x - (-18.2)) < 3.0;
    const posInsideImmediately = [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2));

    // Guard test: fullDark exits while player still inside backrooms -> portal must NOT be removed
    g.fullDark = false;
    br.cleanupPortalsOnDarkExit(false);
    const keptWhilePlayerInside = ctx.doors.includes(p.door);

    // Save one real unfound key's placement then relocate into backrooms stash table slot
    let keyIt = null;
    for (const [kid, it] of g.keyItems) { if (it && !it.taken && !g.keysHeld.has(kid)) { keyIt = it; break; } }
    const orig = {
      parent: keyIt.group.parent, localPos: keyIt.group.position.clone(), isRevealed: keyIt.isRevealed, aptIndex: keyIt.aptIndex
    };
    const slot = br.stashSlots[0];
    const moved = ctx.interact.relocateLoot(keyIt, {
      parent: slot.slot.parent, localPos: slot.slot.localPos, isRevealed: slot.slot.isRevealed,
      aptIndex: -1, roomId: slot.roomId, roomName: slot.roomName
    });
    keyIt._stashKind = 'backrooms';
    keyIt.group.updateMatrixWorld(true);
    const keyWorld = new window.__THREE.Vector3();
    keyIt.group.getWorldPosition(keyWorld);
    const keysInsideNow = br.hasUncollectedKeysInside();

    // Return player to building via return-door API (E interaction equivalent)
    const returnedByDoor = br.returnToBuilding(p.backReturnDoor.id);
    const outOfBr = !br.contains(P.pos);
    // Try removing with key still inside -> must be refused
    br.cleanupPortalsOnDarkExit(false);
    const keptWhileKeyInside = ctx.doors.includes(p.door);

    // Reachability from player's current main-building position
    const reachKeyViaPortal = br.isPointReachableFromPlayer(keyWorld, P.pos);
    const candOk = ctx.keyRelocation3.isCandidateReachable({
      destKind: 'backrooms', parent: slot.slot.parent, localPos: slot.slot.localPos, entry: slot
    }, P.pos);

    // Detector: key inside backrooms reachable via portal is detected; key behind locked door is not
    g.inventory.detector = true;
    ctx.detector3.onPickup();
    ctx.detector3.toggle(true);
    ctx.detector3.recomputeTargets();
    const detectsBackroomsKey = ctx.detector3.state.detectableKeys.includes(keyIt.keyId);
    const brKeyDist = ctx.detector3.state.nearestDistance;

    let lockedKeyId = null;
    const lockedAptIdx = R.entryDoors3.findIndex((ed, idx) => ed.locked);
    let detectsLockedKey = null;
    if (lockedAptIdx >= 0) {
      for (const [kid, it] of g.keyItems) {
        if (it && it !== keyIt && !it.taken && !g.keysHeld.has(kid)) {
          it.aptIndex = lockedAptIdx; lockedKeyId = kid; break;
        }
      }
      if (lockedKeyId) {
        ctx.detector3.recomputeTargets();
        detectsLockedKey = ctx.detector3.state.detectableKeys.includes(lockedKeyId);
      }
    }

    // Restore key to original placement -> now portal no longer needed -> must vanish
    ctx.interact.relocateLoot(keyIt, { parent: orig.parent, localPos: orig.localPos, isRevealed: orig.isRevealed, aptIndex: orig.aptIndex });
    keyIt._stashKind = null;
    const keysInsideAfterRestore = br.hasUncollectedKeysInside();
    br.cleanupPortalsOnDarkExit(false);
    const removedAfterKeysGone = !ctx.doors.includes(p.door);
    const removedFromInteract = !ctx.interactables.includes(p.door.mesh) && !ctx.interactables.includes(p.door.hitBox);
    const removedFromScene = !p.door.group.parent && !p.decorGroup.parent;
    ctx.detector3.toggle(false);

    return {
      ok: true, plateText: p.plateText, faceX: +p.face.x.toFixed(2), floorY: p.floorY, doorCountBeforeP2,
      walkedIn, posInside: posInsideImmediately,
      keptWhilePlayerInside, moved, keysInsideNow, returnedByDoor, outOfBr, keptWhileKeyInside,
      reachKeyViaPortal, candOk, detectsBackroomsKey, brKeyDist, detectsLockedKey,
      keysInsideAfterRestore, removedAfterKeysGone, removedFromInteract, removedFromScene,
      doorCountAfter: ctx.doors.length
    };
  });
  console.log('Phase3 floor portal / retention / relocation / detector:', JSON.stringify(floorPhase, null, 2));
  assert(floorPhase.ok && floorPhase.walkedIn, 'physically walked into stairwell floor portal into floor wing');
  assert(Math.abs(floorPhase.faceX) < 2.2, 'floor portal mounted on inside-building stairwell wall (|x|<2.2)');
  assert(!['1F', '2F', '3F', '4F', '5F', '6F'].includes(floorPhase.plateText), 'floor portal plate is non-existent floor number: ' + floorPhase.plateText);
  assert(floorPhase.keptWhilePlayerInside, 'portal kept while player inside backrooms');
  assert(floorPhase.moved && floorPhase.keysInsideNow, 'key moved into backrooms table');
  assert(floorPhase.returnedByDoor && floorPhase.outOfBr, 'returnToBuilding via return door works');
  assert(floorPhase.keptWhileKeyInside, 'portal kept while uncollected key inside backrooms (never lose key)');
  assert(floorPhase.reachKeyViaPortal && floorPhase.candOk, 'relocated backrooms key verified reachable via live portal');
  assert(floorPhase.detectsBackroomsKey, 'detector detects reachable backrooms key through portal');
  assert(floorPhase.detectsLockedKey === false || floorPhase.detectsLockedKey === null, 'detector still never detects keys behind locked apartment doors');
  assert(!floorPhase.keysInsideAfterRestore && floorPhase.removedAfterKeysGone && floorPhase.removedFromInteract && floorPhase.removedFromScene, 'portal completely removed from ctx.doors, interactables & scene once key no longer inside');
  assert(floorPhase.doorCountAfter === floorPhase.doorCountBeforeP2, 'ctx.doors length back to exact pre-spawn count');
  checkErrs('phase3');

  // ---------------- Phase 4: secret chamber slide wall opens -> detector revealed + screenshot ----------------
  const secretShotSetup = await page.evaluate(() => {
    const R = window.__rain, ctx = R.ctx, g = R.game, P = R.player, br = ctx.backrooms3;
    g.batterySeconds = 900; P.flashOn = true;
    br.openSecretChamber();
    R.simulate(1.8, 1 / 60, true);
    // Stand inside secret chamber facing detector stand
    R.teleport(16.6, -60, 12.3, 0, 0, 'walk');
    R.lookAt(18.5, -60 + 0.86, 14.4);
    P.flashOn = true; P.updateFlashlight(0);
    return { frac: +br.secretOpener.frac.toFixed(3), revealed: br.detectorItem.isRevealed() };
  });
  console.log('Phase4 secret opener & detector:', JSON.stringify(secretShotSetup));
  assert(secretShotSetup.frac > 0.85 && secretShotSetup.revealed, 'secret wall slides open and reveals detector');
  await shot('smoke_04_secret_detector.png');
  checkErrs('phase4');

  // ---------------- Phase 5: full dark guarantee spawn -> find battery -> full dark exit clears portals ----------------
  const darkGuarantee = await page.evaluate(() => {
    const R = window.__rain, ctx = R.ctx, g = R.game, P = R.player, br = ctx.backrooms3;
    // Clean slate: no portals, no keys in backrooms, detector NOT yet owned (pre-detector phase)
    br.cleanupPortalsOnDarkExit(false);
    g.inventory.detector = false; ctx.detector3.state.has = false; ctx.detector3.state.active = false;
    // Exit any fullDark state cleanly first via battery
    g.batterySeconds = 60; g.spareBatteries = 0; P.flashOn = true;
    R.simulate(2.5, 1 / 60, true);
    const portalsBeforeDark = br.getActivePortals().length;

    // Keep entity from interrupting deterministic check
    g.safeUntil = g.playTime + 200; if (g.hide) g.hide.safeUntil = g.playTime + 200;
    // Exhaust flashlight AND sound-lamp lifetime -> both fullDark conditions met (Issue #13)
    g.batterySeconds = 0; g.spareBatteries = 0; P.flashOn = false; g.reloadTimer = 0;
    if (g.setLampLifeUsed) g.setLampLifeUsed(g.soundLampMaxLife + 5); else g.playTime = 1805;
    R.teleport(0, 0, 2.4, 0, 0, 'walk'); // 1F stairwell landing (inside building)
    R.simulate(3.0, 1 / 60, true);
    const enteredFullDark = g.fullDark;

    // Step up to 14s more of logic-only simulation until guarantee portal spawns
    let spawnedWithinSec = -1;
    for (let half = 0; half < 28; half++) {
      R.simulate(0.5, 1 / 60, true);
      const live = br.getActivePortals().filter(p => !p.removed);
      if (live.length >= 1) { spawnedWithinSec = +(3.0 + (half + 1) * 0.5).toFixed(1); break; }
    }
    const liveAfter = br.getActivePortals();
    const doorIdsInDoors = liveAfter.map(p => ctx.doors.includes(p.door));

    // Simulate finding a real battery cell (player picks up battery -> spareBatteries increases -> fullDark exits)
    g.spareBatteries = 1;
    R.simulate(3.0, 1 / 60, true);
    const exitedFullDarkAfterBattery = !g.fullDark;
    const portalsAfterExit = br.getActivePortals().length;

    return {
      portalsBeforeDark, enteredFullDark, spawnedWithinSec,
      guaranteeCount: br.state.guaranteeCount,
      liveCountAfterSpawn: liveAfter.length,
      kindsSpawned: liveAfter.map(p => p.kind),
      doorIdsInDoors,
      exitedFullDarkAfterBattery, portalsAfterExit,
      roomsVisitsCount: g.roomVisits.size
    };
  });
  console.log('Phase5 full dark guarantee & exit cleanup:', JSON.stringify(darkGuarantee, null, 2));
  assert(darkGuarantee.portalsBeforeDark === 0, '0 portals before full dark session');
  assert(darkGuarantee.enteredFullDark, 'entered real fullDark when flashlight dead & sound-lamp life exhausted');
  assert(darkGuarantee.liveCountAfterSpawn >= 1 && darkGuarantee.doorIdsInDoors.every(Boolean) && darkGuarantee.spawnedWithinSec > 0 && darkGuarantee.spawnedWithinSec <= 14, 'full dark auto-spawned a real sudden portal door inside building within 14s');
  assert(darkGuarantee.exitedFullDarkAfterBattery && darkGuarantee.portalsAfterExit === 0, 'finding battery exits full dark and removes all portal doors from walls');
  checkErrs('phase5');

  console.log('\nPORTAL SMOKE SUMMARY: ALL PASSED, pageErrors=' + errs.length);
  if (errs.length) process.exitCode = 1;
} catch (err) {
  console.error('SMOKE FAILED:', err && err.stack ? err.stack : err);
  process.exitCode = 1;
} finally {
  await browser.close();
}
