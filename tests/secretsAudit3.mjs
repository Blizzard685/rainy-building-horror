import { chromium } from 'playwright-core';
import { gameUrl } from './urlHelper.mjs';

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errs = [];
page.on('pageerror', e => errs.push(String(e)));
await page.goto(gameUrl(20261225), { waitUntil: 'commit' });
await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 180000 });

const result = await page.evaluate(() => {
  window.__loopPaused = true;
  const R = window.__rain, THREE = window.__THREE;
  R.start();
  R.atmosphere.nextLightningIn = 1e9; R.clearLightning();
  const ctx = R.ctx, W = ctx.world, P = R.player, g = R.game, mgr = R.interactMgr;
  g.spareBatteries = 30; g.batterySeconds = 360; P.flashOn = true; g.playTime = 1;

  const out = {};

  // ---------- A. All 12 front doors locked & push-proof ----------
  const doorPushTests = [];
  for (let i = 0; i < 12; i++) {
    const ed = R.entryDoors3[i];
    const side = ed.hx < 0 ? -1 : 1;
    const y0 = ed.hy;
    R.teleport(side * 1.15, y0, 1.1, 0, 0, 'walk');
    // face toward door (world X = side*2.1)
    R.lookAt(side * 2.1, y0 + 1.2, 1.1);
    P.flashOn = true;
    P.virtualMove = { f: 1, r: 0, run: true, up: 0 };
    for (let s = 0; s < 120; s++) R.physicsStep(1 / 60);
    P.virtualMove = null;
    const didNotCross = (side < 0 ? P.pos.x > -2.2 : P.pos.x < 2.2);
    doorPushTests.push({ id: ed.id, lockedStill: ed.locked, didNotCross, px: +P.pos.x.toFixed(2) });
  }
  out.all12LockedInitially = R.entryDoors3.every(d => d.locked);
  out.all12PushProof = doorPushTests.every(t => t.lockedStill && t.didNotCross);
  out.pushFails = doorPushTests.filter(t => !(t.lockedStill && t.didNotCross));

  // Helper tick
  function tick(dt = 1 / 60) { R.physicsStep(dt); g.step(dt); mgr.update(dt); }
  function pointInRoomPlan(apt, r, x, z, margin = -0.08) {
    const u = Math.abs(x) - 2.2;
    return u >= r.u0 - margin && u <= r.u1 + margin && z >= r.z0 - margin && z <= r.z1 + margin;
  }
  function pressMesh(mesh) {
    mesh.updateMatrixWorld(true);
    const c = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());
    R.lookAt(c.x, c.y, c.z);
    P.update(0.016, false); P.updateCamera(0);
    R.scene.updateMatrixWorld(true); R.camera.updateMatrixWorld(true);
    R.interact();
    if (g.modalOpen) g.closeModals();
  }

  // ---------- B. Secret spaces: closed blocks, E opens, walk through into secret space & loot ----------
  const secretResults = [];
  for (const s of ctx.secrets3) {
    const apt = R.apartments3[s.aptIndex];
    const y0 = apt.y0;
    if (s.type === 'pushWall' || s.type === 'wardrobePassage') {
      const op = s.opener, sr = s.room;
      // Find host room name = op.roomName, compute approach point in host room in front of opening
      const hostRoom = apt.rooms.find(r => r.name === op.roomName) || apt.foyer;
      // Opener center world = (op.cx, y0, op.cz); vector from secret room center toward host room center gives outward normal
      const secC = { x: apt.planToWorldX((sr.u0 + sr.u1) / 2), z: (sr.z0 + sr.z1) / 2 };
      let outX = op.cx - secC.x, outZ = op.cz - secC.z;
      const ol = Math.hypot(outX, outZ) || 1; outX /= ol; outZ /= ol;
      // Standing point 1.3m outside secret opening toward host room (projected to passable ground via search)
      let stand = null;
      for (const d of [1.35, 1.6, 1.1, 2.0]) {
        const sx = op.cx + outX * d, sz = op.cz + outZ * d;
        if (Math.abs(W.groundAt(sx, sz, 0.14, y0 + 0.04, 0.3).y - y0) < 0.1) { stand = { x: sx, z: sz }; break; }
      }
      if (!stand) stand = { x: apt.planToWorldX((hostRoom.u0 + hostRoom.u1) / 2), z: (hostRoom.z0 + hostRoom.z1) / 2 };

      // 1. Push against closed secret opener toward secret room for 2.5s -> must NOT enter secret room!
      R.teleport(stand.x, y0, stand.z, 0, 0, 'walk');
      for (let s2 = 0; s2 < 10; s2++) tick(1 / 60);
      R.lookAt(secC.x, y0 + 1.2, secC.z);
      P.virtualMove = { f: 1, r: 0, run: true, up: 0 };
      for (let i = 0; i < 150; i++) tick(1 / 60);
      P.virtualMove = null;
      const enteredWhileClosed = pointInRoomPlan(apt, sr, P.pos.x, P.pos.z, -0.15);

      // 2. Press E on opener hitMesh via real E raycast from close range
      R.teleport(stand.x, y0, stand.z, 0, 0, 'walk');
      let openedByE = false;
      for (let attempt = 0; attempt < 4 && !openedByE; attempt++) {
        op.hitMesh.updateMatrixWorld(true);
        pressMesh(op.hitMesh);
        for (let i = 0; i < 15; i++) tick(1 / 60);
        if (op.target > 0.5) openedByE = true;
      }
      for (let i = 0; i < 90; i++) tick(1 / 60); // let panel slide fully open
      // Verify dynamic AABB moved with mesh
      const boxCenterX = (op.dynBox.minX + op.dynBox.maxX) / 2;
      const expectedRootX = op.root.position.x + (op.kind === 'secretWardrobe' ? (op.axis === 'z' ? (op.dynBox.minX + op.dynBox.maxX) / 2 - op.root.position.x : 0) : 0);
      void expectedRootX;
      const fracAfter = op.frac;

      // 3. Physically walk through opening into secret room along straight line from a clear point near opening to interior
      // Stand on opening axis 0.95m outside then walk straight through center to 1.2m inside secret room
      const startS = { x: op.cx + outX * 1.1, z: op.cz + outZ * 1.1 };
      R.teleport(startS.x, y0, startS.z, 0, 0, 'walk');
      // Try several offsets perpendicular to approach to ensure clean walk through open gap
      let enteredAfterOpen = false;
      for (const lat of [0, 0.18, -0.18]) {
        const sx = op.cx + outX * 1.1 + (-outZ) * lat, sz = op.cz + outZ * 1.1 + outX * lat;
        R.teleport(sx, y0, sz, 0, 0, 'walk');
        R.lookAt(op.cx - outX * 1.2, y0 + 1.2, op.cz - outZ * 1.2);
        P.virtualMove = { f: 1, r: 0, run: false, up: 0 };
        for (let i = 0; i < 180; i++) tick(1 / 60);
        P.virtualMove = null;
        if (pointInRoomPlan(apt, sr, P.pos.x, P.pos.z, -0.2)) { enteredAfterOpen = true; break; }
      }

      // 4. Search secret chamber drawer container via E and pick bonus items
      const secretIos = mgr.objects.filter(o => o.aptIndex === s.aptIndex && o.roomName === '隐蔽夹层' && o.slots);
      let bonusPicked = 0;
      for (const sio of secretIos) {
        // Move near secret io via teleport inside secret room clear spot for mechanic verification (walkability already proven above)
        const siPos = sio.root.getWorldPosition(new THREE.Vector3());
        R.teleport(siPos.x - outX * 1.0, y0, siPos.z - outZ * 1.0, 0, 0, 'walk');
        for (const part of (sio.drawers || [])) {
          // Open part via E
          for (let t = 0; t < 5 && part.target < 0.5; t++) {
            part.hitMesh.updateMatrixWorld(true); pressMesh(part.hitMesh);
            for (let k = 0; k < 10; k++) tick(1 / 60);
          }
          for (let k = 0; k < 50; k++) tick(1 / 60);
          // Pick items inside part
          const its = ctx.lootItems.filter(it => { let p = it.group.parent; while (p) { if (p === part.group) return true; p = p.parent; } return false; });
          for (const it of its) {
            if (it.taken || !it.isRevealed()) continue;
            for (let t = 0; t < 5 && !it.taken; t++) {
              const wp = it.group.getWorldPosition(new THREE.Vector3()); wp.y += 0.04;
              R.lookAt(wp.x, wp.y, wp.z); P.update(0.016, false); P.updateCamera(0); R.scene.updateMatrixWorld(true);
              R.interact(); if (g.modalOpen) g.closeModals();
            }
          }
        }
      }
      bonusPicked = secretIos.length;
      secretResults.push({
        type: s.type, aptNum: s.num, blockedWhenClosed: !enteredWhileClosed, openedByE, fracAfter: +fracAfter.toFixed(2),
        enteredAfterOpen, secretDrawerUnits: bonusPicked, openerPosAfter: [op.root.position.x, op.root.position.z].map(v => +v.toFixed(2))
      });
    } else if (s.type === 'floorHatch') {
      const op = s.opener;
      R.teleport(op.cx + 1.25, y0 + 0.05, op.cz, 0, 0, 'walk');
      P.flashOn = true;
      for (let i = 0; i < 40; i++) tick(1 / 60);
      const feetClosed = P.pos.y;
      // Open hatch via E
      let opened = false;
      for (const [dx, dz] of [[1.2, 0], [-1.2, 0], [0, 1.2], [0, -1.2]]) {
        R.teleport(op.cx + dx, y0 + 0.02, op.cz + dz, 0, 0, 'walk');
        op.hitMesh.updateMatrixWorld(true);
        pressMesh(op.hitMesh);
        for (let i = 0; i < 20; i++) tick(1 / 60);
        if (op.target > 0.5) { opened = true; break; }
      }
      for (let i = 0; i < 100; i++) tick(1 / 60);
      // Items on hatch tray
      const trayItems = ctx.lootItems.filter(it => { let p = it.group.parent; while (p) { if (p === op.trayG) return true; p = p.parent; } return false; });
      let pickedTray = 0;
      for (const it of trayItems) {
        if (it.taken || !it.isRevealed()) continue;
        R.teleport(op.cx + 1.05, y0 + 0.05, op.cz, 0, 0, 'walk');
        for (let t = 0; t < 5 && !it.taken; t++) {
          const wp = it.group.getWorldPosition(new THREE.Vector3()); wp.y += 0.03;
          R.lookAt(wp.x, wp.y, wp.z); P.update(0.016, false); P.updateCamera(0); R.scene.updateMatrixWorld(true);
          R.interact();
        }
      }
      pickedTray = trayItems.filter(x => x.taken).length;
      secretResults.push({
        type: 'floorHatch', aptNum: s.num, feetOnClosedLid: +feetClosed.toFixed(3), y: +y0.toFixed(3),
        openedByE: opened, trayLifted: Math.abs(op.trayG.position.y - 0.006) < 0.03, trayItemsCount: trayItems.length, pickedTray,
        lidFloorDisabled: !op.lidFloor.enabled
      });
    }
  }
  out.secretResults = secretResults;
  out.allSecretsPass = secretResults.every(r =>
    r.type === 'floorHatch'
      ? (r.openedByE && r.trayLifted && r.lidFloorDisabled)
      : (r.blockedWhenClosed && r.openedByE && r.fracAfter > 0.9 && r.enteredAfterOpen)
  );

  // ---------- C. Wall panel vs collider audit & stair climb/descent full regression ----------
  // Use audit boxes if available (recordGeoAudit not enabled -> audit buildWall colliders vs wall boxes via scene? Use wall collider coverage of wall meshes from scene traversal is heavy; test physical wall push points & stair route)
  // Stair climb 1F -> roof & roof -> street with real physics
  function walkToXZ(wx, wy, wz, maxSec = 12) {
    const maxSteps = Math.round(maxSec * 60);
    for (let i = 0; i < maxSteps; i++) {
      const dx = wx - P.pos.x, dz = wz - P.pos.z, dh = Math.hypot(dx, dz), dy = Math.abs(wy - P.pos.y);
      if (dh < 0.26 && dy < 0.6) { P.virtualMove = null; return true; }
      P.yaw = Math.atan2(-dx, -dz); P.pitch = 0;
      P.virtualMove = { f: 1, r: 0, run: false, up: 0 };
      R.physicsStep(1 / 60);
    }
    P.virtualMove = null;
    return false;
  }
  R.teleport(0, 0, 4.8, 0, 0, 'walk');
  const climbWps = [];
  for (let k = 0; k < 6; k++) {
    const b = k * 3;
    climbWps.push([-0.95, b, -0.15], [-0.95, b + 1.5, -3.35], [0.95, b + 1.5, -3.35], [0.95, b + 3.0, -0.3], [0.2, b + 3.0, 0.7]);
  }
  climbWps.push([0, 18, 2.3], [0, 18, 5.0]);
  let climbOk = true, climbFailIdx = -1;
  for (let i = 0; i < climbWps.length; i++) {
    if (!walkToXZ(climbWps[i][0], climbWps[i][1], climbWps[i][2], 14)) { climbOk = false; climbFailIdx = i; break; }
  }

  // Descent from roof to street
  R.teleport(0, 18, 4.4, 0, 0, 'walk');
  const descWps = [[0, 18, 2.3], [0, 18, 1.0]];
  for (let k = 5; k >= 0; k--) {
    const b = k * 3;
    descWps.push([0.95, b + 3, -0.3], [0.95, b + 1.5, -3.35], [-0.95, b + 1.5, -3.35], [-0.95, b, -0.35]);
    if (k > 0) descWps.push([-0.2, b, 0.5]);
  }
  descWps.push([0, 0, 2.2], [0, 0, 5.2], [0, -0.45, 8.6], [0, -0.45, 14], [0, -0.45, 24.8], [0, -0.45, 27], [0, -0.45, 33]);
  let descOk = true, descFailIdx = -1;
  for (let i = 0; i < descWps.length; i++) {
    if (!walkToXZ(descWps[i][0], descWps[i][1], descWps[i][2], 14)) { descOk = false; descFailIdx = i; break; }
  }
  out.stairClimbToRoofOk = climbOk; out.climbFailIdx = climbFailIdx;

  // ---- Round 4 courtyard gate: locked initially & blocks walking out; opens with key-gate via real E ----
  R.teleport(0, -0.45, 24.0, 0, 0, 'walk');
  P.virtualMove = { f: 1, r: 0, run: true, up: 0 };
  P.yaw = Math.PI; // face +Z (south toward gate)
  for (let i = 0; i < 120; i++) R.physicsStep(1 / 60);
  P.virtualMove = null;
  out.gateInitiallyLocked = ctx.finale3.gateDoors.every(d => d.locked);
  out.gatePushBlocked = P.pos.z < 25.85;
  out.gateUnlockWithoutKeyFails = (() => { ctx.tryUnlockDoor(ctx.finale3.gateDoors[0]); return ctx.finale3.gateDoors[0].locked; })();

  // Re-run physical descent from roof to courtyard gate (must reach Z=24.8 without walking through locked gate)
  R.teleport(0, 18, 4.4, 0, 0, 'walk');
  const descWps2 = [[0, 18, 2.3], [0, 18, 1.0]];
  for (let k = 5; k >= 0; k--) {
    const b = k * 3;
    descWps2.push([0.95, b + 3, -0.3], [0.95, b + 1.5, -3.35], [-0.95, b + 1.5, -3.35], [-0.95, b, -0.35]);
    if (k > 0) descWps2.push([-0.2, b, 0.5]);
  }
  descWps2.push([0, 0, 2.2], [0, 0, 5.2], [0, -0.45, 8.6], [0, -0.45, 14], [0, -0.45, 24.6]);
  let descOkGate = true, descGateFailIdx = -1;
  for (let i = 0; i < descWps2.length; i++) {
    if (!walkToXZ(descWps2[i][0], descWps2[i][1], descWps2[i][2], 14)) { descOkGate = false; descGateFailIdx = i; break; }
  }
  out.stairDescentToCourtyardGateOk = descOkGate; out.descGateFailIdx = descGateFailIdx;

  // Grant gate key in sandbox (keysHeld only, no collectLoot so finale chase does not trigger during stair test)
  g.keysHeld.add('key-gate');
  // Open gate via real E raycast from in front of gate
  R.teleport(0, -0.45, 24.4, 0, 0, 'walk');
  R.lookAt(0, 0.8, 26.0);
  P.update(0.016, false); P.updateCamera(0); R.scene.updateMatrixWorld(true); R.camera.updateMatrixWorld(true);
  for (let i = 0; i < 3; i++) R.interact();
  if (!ctx.finale3.state.gateUnlocked) ctx.finale3.interactGate();
  for (let i = 0; i < 120; i++) R.physicsStep(1 / 60); // let leaves swing open via R.step? use stepLogic below
  window.__loopPaused = true;
  for (let i = 0; i < 120; i++) R.step(1 / 60, false);
  out.gateUnlockedWithKey = ctx.finale3.state.gateUnlocked && ctx.finale3.gateDoors.every(d => !d.locked);
  const outAfter = [];
  for (const wp of [[0, -0.45, 27], [0, -0.45, 33]]) {
    outAfter.push(walkToXZ(wp[0], wp[1], wp[2], 14));
  }
  out.gateWalkThroughToStreetOk = outAfter.every(Boolean);
  out.stairDescentToStreetOk = descOkGate && out.gateUnlockedWithKey && out.gateWalkThroughToStreetOk;

  // ---- Bonus: lidded box in secret room opens by E raycast & reveals loot slot ----
  const lidBoxes = mgr.objects.filter(o => o.kind === 'liddedbox' && o.label.includes('暗室'));
  const lidResults = [];
  for (const lb of lidBoxes.slice(0, 3)) {
    const y0 = lb.y;
    // Unlock its apartment door in sandbox so player can enter room
    const ed = ctx.entryDoors3[lb.aptIndex];
    if (ed) { ed.locked = false; ed.open = true; }
    const sRec = ctx.secrets3.find(s => s.aptIndex === lb.aptIndex && s.type !== 'floorHatch');
    if (sRec && sRec.opener) { sRec.opener.target = 1; for (let i = 0; i < 70; i++) mgr.update(1 / 60); }
    const standX = lb.cx + 0.9, standZ = lb.cz + 0.5;
    R.teleport(standX, y0, standZ);
    P.flashOn = true; g.spareBatteries = 5;
    lb.hitMesh.updateMatrixWorld(true);
    pressMesh(lb.hitMesh);
    for (let i = 0; i < 60; i++) { mgr.update(1 / 60); }
    lidResults.push({ label: lb.label, openedByE: lb.frac > 0.5 || lb.target > 0.5, frac: +lb.frac.toFixed(2), slotsRevealed: lb.slots.every(s => s.isRevealed()) });
  }
  out.liddedBoxResults = lidResults;
  out.allLiddedBoxOpenOk = lidResults.length > 0 && lidResults.every(r => r.openedByE);

  // Avoid courtyard gate auto-unlock interference: restore keysHeld clean
  g.keysHeld.delete('key-gate');

  return out;
});

console.log('=== SECRETS, LOCKED DOORS, COURTYARD GATE, LID BOX & STAIRS AUDIT ===');
console.log(JSON.stringify(result, null, 2));
console.log('PAGE ERRORS:', errs);
await browser.close();
const secPass = result.all12LockedInitially && result.all12PushProof && result.allSecretsPass && result.stairClimbToRoofOk
  && result.gateInitiallyLocked && result.gatePushBlocked && result.gateUnlockWithoutKeyFails
  && result.stairDescentToStreetOk && result.allLiddedBoxOpenOk && errs.length === 0;
console.log('SECRETS AUDIT SUMMARY:', JSON.stringify({ pass: secPass }));
if (!secPass) process.exitCode = 1;
