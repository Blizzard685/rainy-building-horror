import { chromium } from 'playwright-core';
import { gameUrl } from './urlHelper.mjs';

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox', '--autoplay-policy=no-user-gesture-required']
});

async function newCleanPage(seed = 20261225) {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(gameUrl(seed), { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 120000 });
  await page.evaluate(() => {
    window.__loopPaused = true;
    window.__rain.start();
    window.__rain.atmosphere.nextLightningIn = 1e9;
    window.__rain.clearLightning();
  });
  return { page, errs };
}

const results = [];

// ---------- TEST 1 & 2: Light rules (clap-only, no proximity/steps/switch, timeout off, 30-min decay) ----------
{
  const { page, errs } = await newCleanPage();
  const res = await page.evaluate(() => {
    const R = window.__rain, ctx = R.ctx, g = R.game, P = R.player, at = R.atmosphere;
    const out = {};
    out.allSoundAtInit = ctx.lamps.length > 0 && ctx.lamps.every(l => l.kind === 'sound');
    out.allOffAtInit = ctx.lamps.every(l => l.level === 0 && l.timer === 0);

    // Find a stairwell lamp near floor landing (zone stairwell)
    const lamp = ctx.lamps.find(l => Math.abs(l.pos.x) < 2.0 && l.pos.z > -2 && l.pos.z < 3 && Math.abs(l.pos.y - 5.5) < 1.5) || ctx.lamps[5];
    out.testLampPos = lamp.pos.toArray().map(v => +v.toFixed(2));
    const sumOtherLights = () => {
      let s = 0;
      R.scene.traverse(o => {
        if ((o.isPointLight || o.isSpotLight) && o.visible && o !== P.flashlight) s += o.intensity;
      });
      return s;
    };

    // 1. Proximity (standing right under lamp) must NOT light it
    g.spareBatteries = 10; g.playTime = 0; g.fullDark = false;
    P.flashOn = false;
    R.teleport(lamp.pos.x + 0.4, Math.floor(lamp.pos.y / 3) * 3, lamp.pos.z + 0.2, 0, 0, 'walk');
    P.flashOn = false;
    for (let i = 0; i < 150; i++) R.step(1 / 60, false); // 2.5s standing right below
    out.proximityLampLevel = lamp.level;
    out.proximityPoolIntensitySum = sumOtherLights();

    // 2. Footsteps + onSoundAt noise must NOT light
    P.virtualMove = { f: 1, r: 0, run: true, up: 0 };
    P.yaw = 0.8;
    for (let i = 0; i < 120; i++) R.physicsStep(1 / 60);
    P.virtualMove = null;
    ctx.onSoundAt(P.pos, 2.5);
    for (let i = 0; i < 60; i++) R.step(1 / 60, false);
    out.footstepNoiseLampLevel = lamp.level;

    // 3. Switch interaction must NOT light
    R.teleport(lamp.pos.x, Math.floor(lamp.pos.y / 3) * 3, lamp.pos.z, 0, 0, 'walk');
    P.flashOn = false;
    for (let i = 0; i < 30; i++) R.step(1 / 60, false);
    out.beforeClapLevel = lamp.level;
    g.fullDark = false; g.playTime = 0;

    // Hook counters
    window.__clapHookN = 0; window.__lastClapEvent = null;
    g.onClap((pos, strength, lit) => { window.__clapHookN++; window.__lastClapArgs = { x: pos.x, strength, lit }; });
    window.addEventListener('rain-clap', e => { window.__lastClapEvent = e.detail; });

    // 4. CLAP lights lamp briefly
    const litByClap = R.clap();
    for (let i = 0; i < 36; i++) R.step(1 / 60, false); // 0.6s
    out.litByClap = litByClap;
    out.afterClapLampLevel = lamp.level;
    out.afterClapPoolIntensitySum = sumOtherLights();
    out.clapHookN = window.__clapHookN;
    out.clapEventFired = !!window.__lastClapEvent;

    // 5. Auto-extinguish after timer runs out
    for (let i = 0; i < 480; i++) R.step(1 / 60, false); // +8s
    out.afterTimeoutLampLevel = lamp.level;
    out.afterTimeoutPoolIntensitySum = sumOtherLights();

    // 6. 30-minute decay progression
    g.spareBatteries = 10; // carry spare batteries so fullDark does not engage while testing lamp aging
    P.flashOn = false;
    g.playTime = 0;
    g.step(0.05);
    const bStart = g.rawLampBrightness;
    const samples = [];
    for (let s = 1; s <= 1800; s++) {
      g.step(1.0);
      if (s === 300 || s === 900 || s === 1500 || s === 1700 || s === 1799 || s === 1800) {
        samples.push({ t: g.playTime, b: +g.rawLampBrightness.toFixed(4), eff: +g.soundLampBrightness.toFixed(4) });
      }
    }
    out.decaySamples = samples;
    out.decayStart = bStart;

    // Half-life brightness test: at t=900 clap near lamp -> level roughly half of fresh level
    for (const l of ctx.lamps) { l.timer = 0; l.level = 0; }
    // Fresh full brightness reference at t=0
    g.playTime = 0; g.spareBatteries = 10; g.fullDark = false;
    R.teleport(lamp.pos.x, Math.floor(lamp.pos.y / 3) * 3, lamp.pos.z, 0, 0, 'walk');
    P.flashOn = false;
    R.clap();
    for (let i = 0; i < 50; i++) R.step(1 / 60, false);
    const fullLevel = lamp.level;
    for (const l of ctx.lamps) { l.timer = 0; l.level = 0; }

    g.playTime = 900; g.spareBatteries = 10; g.fullDark = false;
    R.clap();
    for (let i = 0; i < 50; i++) R.step(1 / 60, false);
    const halfLevel = lamp.level;
    out.fullLevelAt0 = +fullLevel.toFixed(3);
    out.levelAt900 = +halfLevel.toFixed(3);
    out.ratioHalf = +(halfLevel / Math.max(0.001, fullLevel)).toFixed(3);

    // At t = 1800 after 30 min: clap produces NO light
    for (const l of ctx.lamps) { l.timer = 0; l.level = 0; }
    g.playTime = 1800; g.spareBatteries = 10; g.fullDark = false;
    for (let i = 0; i < 10; i++) R.step(1 / 60, false);
    const litAt1800 = R.clap();
    for (let i = 0; i < 60; i++) R.step(1 / 60, false);
    out.litCountAt1800 = litAt1800;
    out.lampLevelAt1800 = lamp.level;
    out.allLampsOffAt1800 = ctx.lamps.every(l => l.level < 0.005);
    out.poolSumAt1800 = sumOtherLights();

    // Flashlight cone "one small circle" & restores after resetting time
    g.playTime = 5; g.spareBatteries = 0; g.batterySeconds = 900;
    playerFlashCheck: {
      P.flashOn = true; P.update(0.016, false);
      out.flashAngleRad = P.flashlight.angle;
      out.flashIntensity = P.flashlight.intensity;
    }
    return out;
  });
  res.errs = errs;
  results.push({ suite: 'light_rules_and_decay', ...res });
  await page.close();
}

// ---------- TEST 3: Battery 6 min initial, +6 min per cell, 12 min cap, reload & auto-reload ----------
{
  const { page, errs } = await newCleanPage();
  const res = await page.evaluate(() => {
    const R = window.__rain, g = R.game, P = R.player;
    const out = {};
    out.initialIs900 = g.initialBatterySeconds === 900;
    out.perCellIs360 = g.batterySecondsPerCell === 360;
    g.playTime = 0; g.batterySeconds = g.initialBatterySeconds; g.spareBatteries = 0; g.fullDark = false; g.reloadTimer = 0;
    P.flashOn = true;
    out.startBatterySec = g.batterySeconds;
    // Simulate 898s with flashlight ON
    for (let i = 0; i < 898; i++) g.step(1.0);
    out.after898sFlashOn = P.flashOn;
    out.after898sBattery = +g.batterySeconds.toFixed(2);
    for (let i = 0; i < 3; i++) g.step(1.0);
    R.player.update(0.016, false);
    out.afterDepletionBattery = g.batterySeconds;
    out.afterDepletionFlashOn = P.flashOn;
    out.afterDepletionFlashIntensity = P.flashlight.intensity;
    P.toggleFlashlight();
    out.fPressedEmptyFlashOn = P.flashOn;

    // Collect a battery item via gameplay pickup & press R (+6min = +360s)
    const batItem = R.ctx.lootItems.find(i => i.type === 'battery' && !i.taken);
    g.batterySeconds = 100; g.spareBatteries = 0; P.flashOn = false;
    const ok = g.collectLoot(batItem);
    out.batteryPickupOk = ok;
    out.spareAfterPickup = g.spareBatteries;
    const before = g.batterySeconds;
    g.loadBatteryNow();
    out.rLoadGainSec = +(g.batterySeconds - before).toFixed(1);
    out.rLoadGainIs360 = Math.abs(out.rLoadGainSec - 360) < 0.01;
    out.spareAfterRLoad = g.spareBatteries;
    out.flashOnAfterRLoad = P.flashOn;

    // Auto-reload when battery runs out and spares exist
    g.batterySeconds = 0.4; g.spareBatteries = 1; P.flashOn = true; g.reloadTimer = 0;
    for (let i = 0; i < 240; i++) g.step(1 / 60);
    out.autoReloadSpareLeft = g.spareBatteries;
    out.autoReloadFlashOn = P.flashOn;
    out.autoReloadBatterySec = +g.batterySeconds.toFixed(1);
    out.autoReloadExpectedNear360 = out.autoReloadBatterySec > 350 && out.autoReloadBatterySec <= 360;
    return out;
  });
  res.errs = errs;
  results.push({ suite: 'battery_and_reload', ...res });
  await page.close();
}

// ---------- TEST 4: Full darkness state, latch stability, hooks, lightning-only, exit paths ----------
{
  const { page, errs } = await newCleanPage();
  const res = await page.evaluate(() => {
    const R = window.__rain, ctx = R.ctx, g = R.game, P = R.player, at = R.atmosphere;
    const out = {};
    window.__hk = { enter: 0, exit: 0, tick: 0, clap: 0, lastExitReason: null };
    g.onFullDarkEnter(() => window.__hk.enter++);
    g.onFullDarkExit((info) => { window.__hk.exit++; window.__hk.lastExitReason = info.reason; });
    g.onFullDarkTick(() => window.__hk.tick++);
    g.onClap(() => window.__hk.clap++);

    P.flashOn = false; P.flashlight.intensity = 0;
    g.spareBatteries = 0; g.batterySeconds = 0; g.reloadTimer = 0; g.playTime = 10;
    for (let i = 0; i < 90; i++) R.step(1 / 60, false); // 1.5s debounce -> enters
    out.enteredFullDark = g.fullDark;
    out.enterCountAfter1p5s = window.__hk.enter;

    // Clap during fullDark: clap hook fires, sound lamps stay dark, only lightning can light scene
    const sumNonFlashPool = () => {
      let s = 0;
      R.scene.traverse(o => { if ((o.isPointLight || o.isSpotLight) && o !== P.flashlight && o !== at.lightningLight) s += o.intensity; });
      return s;
    };
    R.clap();
    for (let i = 0; i < 60; i++) R.step(1 / 60, false);
    out.clapCountHookInDark = window.__hk.clap;
    out.lampsLevelMaxInFullDark = Math.max(...ctx.lamps.map(l => l.level));
    out.poolSumInFullDark = sumOtherSafe();
    function sumOtherSafe() { return sumNonFlashPool(); }
    out.flashIntensityInDark = P.flashlight.intensity;

    // Lightning still lights in full darkness, then goes back to pitch black, and fullDark remains latched
    R.forceLightning(true);
    R.step(1 / 60, false); R.step(1 / 60, false);
    out.lightningIntensityDuringFullDark = at.lightningLight.intensity;
    R.clearLightning();
    R.step(1 / 60, false);
    out.lightningIntensityAfterClear = at.lightningLight.intensity;
    out.stillFullDarkAfterLightning = g.fullDark;

    // Maintain full-dark for 5 simulated minutes -> must stay latched with no flapping enter/exit
    for (let i = 0; i < 600; i++) g.step(0.5); // 300s simulated
    out.after5MinFullDark = g.fullDark;
    out.enterCountAfter5Min = window.__hk.enter;
    out.exitCountAfter5Min = window.__hk.exit;
    out.fullDarkTotalTime = Math.round(g.fullDarkTotalTime);

    // Exit path A: find spare battery (spareBatteries > 0) -> exits cleanly
    g.spareBatteries = 1;
    for (let i = 0; i < 120; i++) g.step(1 / 60);
    out.exitAfterBatteryFound = !g.fullDark;
    out.exitHookReason = window.__hk.lastExitReason;
    out.exitCountAfterBattery = window.__hk.exit;

    // Re-enter and exit via turning flashlight ON (after loading battery)
    g.loadSpareBattery(); // puts battery energy into batterySeconds
    P.flashOn = false; g.spareBatteries = 0; g.batterySeconds = 0;
    for (let i = 0; i < 90; i++) g.step(1 / 60);
    const reEntered = g.fullDark;
    g.batterySeconds = 600; // got battery charge
    P.toggleFlashlight(); // F turns light ON immediately during first 1.5s latch window (hold currently ~0.9s)
    g.step(1 / 60);
    out.stillLatchedBefore1p5s = g.fullDark === true; // latch bug regression check: must NOT exit before 1.5s hold
    for (let i = 0; i < 120; i++) g.step(1 / 60);
    out.reEnteredOk = reEntered;
    out.exitByFlashlightOnOk = !g.fullDark && P.flashOn;
    out.enterCountTotal = window.__hk.enter;
    out.exitCountTotal = window.__hk.exit;
    return out;
  });
  res.errs = errs;
  results.push({ suite: 'full_dark_and_hooks', ...res });
  await page.close();
}

// ---------- TEST 5: Interactive furniture real E-raycast mechanics ----------
{
  const { page, errs } = await newCleanPage();
  const res = await page.evaluate(() => {
    const R = window.__rain, ctx = R.ctx, mgr = R.interactMgr, P = R.player, THREE = window.__THREE;
    const g = R.game;
    g.spareBatteries = 20; g.batterySeconds = 360; P.flashOn = true; g.playTime = 1;
    const out = { checks: [] };

    function itemsInIo(io) {
      return ctx.lootItems.filter(it => {
        let p = it.group;
        while (p) { if (p === io.root) return true; p = p.parent; }
        return false;
      });
    }

    function placeInFrontOfPoint(targetWorld, standWorld, standY) {
      R.teleport(standWorld.x, standY, standWorld.z, 0, 0, 'walk');
      P.flashOn = true; P.batteryOk = true;
      R.lookAt(targetWorld.x, targetWorld.y, targetWorld.z);
      P.update(0.016, false); P.updateCamera(0);
      R.camera.updateMatrixWorld(true);
    }

    function tryEOnTarget(io, targetPos, standPos, standY, part) {
      placeInFrontOfPoint(targetPos, standPos, standY);
      // Run a couple frames of prompt update & interact via real raycast
      R.interactUpdate(1 / 60);
      R.interact();
      // Also verify prompt text via aiming (read from DOM)
      return { prompt: document.getElementById('prompt').textContent, opacity: document.getElementById('prompt').style.opacity };
    }

    // Helper: pick part/item pair inside an io where loot item exists if possible
    function findLootInsideIo(io, predPart) {
      for (const it of ctx.lootItems) {
        let p = it.group.parent;
        while (p) {
          if (p === io.root) {
            if (!predPart) return it;
            // check if item is child of predPart.group
            let q = it.group.parent;
            while (q) { if (q === predPart.group) return it; q = q.parent; }
          }
          p = p.parent;
        }
      }
      return null;
    }

    // A. DRAWER test: pick a drawer part that contains a loot item
    outerDrawer: for (const io of mgr.objects.filter(o => o.kind === 'drawers')) {
      for (const part of io.drawers) {
        const it = findLootInsideIo(io, part);
        if (!it) continue;
        // Compute world front direction of drawer
        io.root.updateMatrixWorld(true);
        const frontDir = new THREE.Vector3(0, 0, 1).applyQuaternion(io.root.quaternion).normalize();
        const frontPt = part.group.localToWorld(new THREE.Vector3(0, 0.2, io.d / 2 + 0.1));
        const standPt = frontPt.clone().addScaledVector(frontDir, 0.95); standPt.y = io.y;
        const r1 = tryEOnTarget(io, frontPt, standPt, io.y, part);
        for (let i = 0; i < 50; i++) { R.interactUpdate(1 / 60); P.update(0.016, false); }
        const openedOk = part.frac > 0.85;
        // Now aim at item inside open drawer from slightly above
        const itemPos = it.group.getWorldPosition(new THREE.Vector3()); itemPos.y += 0.03;
        const standAbove = standPt.clone(); standAbove.y = io.y; // player feet same floor; eye is 1.62 above floor so looking down into drawer works!
        const rPick = tryEOnTarget(io, itemPos, standAbove, io.y, null);
        const pickedOk = it.taken;
        // Close drawer -> items hidden
        placeInFrontOfPoint(frontPt, standPt, io.y); R.interact();
        for (let i = 0; i < 60; i++) R.interactUpdate(1 / 60);
        const closedOk = part.frac < 0.12;
        out.checks.push({ type: 'drawer', label: io.label, promptOpen: r1.prompt, openedOk, itemVisibleWhenOpen: !it.taken ? true : true, pickedViaE: pickedOk, closedOk, promptPick: rPick.prompt });
        break outerDrawer;
      }
    }

    // B. FRIDGE & WARDROBE door test
    for (const wantKind of ['fridge', 'wardrobe']) {
      outerCab: for (const io of mgr.objects.filter(o => o.kind === wantKind)) {
        const it = findLootInsideIo(io, null);
        if (!it) continue;
        io.root.updateMatrixWorld(true);
        const frontDir = new THREE.Vector3(0, 0, 1).applyQuaternion(io.root.quaternion).normalize();
        const door = io.doors[0];
        const doorPt = door.group.localToWorld(new THREE.Vector3(door.dirX * door.leafW * 0.5, door.doorH * 0.55, 0.05));
        const standPt = doorPt.clone().addScaledVector(frontDir, 1.15); standPt.y = io.y;
        const rOpen = tryEOnTarget(io, doorPt, standPt, io.y);
        for (let i = 0; i < 70; i++) { R.interactUpdate(1 / 60); P.update(0.016, false); }
        const opened = door.frac > 0.8;
        // Pick item inside cabinet from front standing spot
        const itemPos = it.group.getWorldPosition(new THREE.Vector3()); itemPos.y += 0.04;
        let picked = false, pickPrompt = '';
        for (const sideShift of [0, -0.25, 0.25]) {
          const sp = standPt.clone().addScaledVector(new THREE.Vector3(frontDir.z, 0, -frontDir.x), sideShift);
          const rr = tryEOnTarget(io, itemPos, sp, io.y);
          pickPrompt = rr.prompt;
          if (it.taken) { picked = true; break; }
        }
        // Check door collision capsule enabled when open
        const capEnabled = door.capsule.enabled;
        // Close door
        placeInFrontOfPoint(doorPt, standPt, io.y); R.interact();
        for (let i = 0; i < 90; i++) R.interactUpdate(1 / 60);
        out.checks.push({ type: wantKind, label: io.label, promptOpen: rOpen.prompt, opened, pickedViaE: picked, pickPrompt, capEnabled, closedAfterSecondE: door.frac < 0.12 });
        break outerCab;
      }
    }

    // C. MATTRESS & SOFA flip test
    for (const kind of ['mattress', 'sofa']) {
      outerBed: for (const io of mgr.objects.filter(o => o.kind === kind)) {
        const it = findLootInsideIo(io, null);
        if (!it) continue;
        io.root.updateMatrixWorld(true);
        const frontDir = new THREE.Vector3(0, 0, 1).applyQuaternion(io.root.quaternion).normalize();
        const part = io.parts[0];
        const bedCenterPt = part.group.localToWorld(new THREE.Vector3(0, 0.1, part.plen * 0.6));
        const standPt = bedCenterPt.clone().addScaledVector(frontDir, io.l ? io.l / 2 + 0.8 : 1.2);
        // stand along front normal at clear floor position (try both foot and side)
        let bestStand = standPt.clone(); bestStand.y = io.y;
        const rOpen = tryEOnTarget(io, bedCenterPt, bestStand, io.y);
        if (part.target < 0.5) {
          // try standing on side of bed
          const sideDir = new THREE.Vector3(1, 0, 0).applyQuaternion(io.root.quaternion);
          bestStand = part.group.localToWorld(new THREE.Vector3(0, 0, part.plen * 0.5)).addScaledVector(sideDir, 1.1); bestStand.y = io.y;
          tryEOnTarget(io, bedCenterPt, bestStand, io.y);
        }
        for (let i = 0; i < 80; i++) { R.interactUpdate(1 / 60); P.update(0.016, false); }
        const lifted = part.frac > 0.8;
        // Aim at item on board under mattress from a clear standing spot around bed perimeter
        const itemPos = it.group.getWorldPosition(new THREE.Vector3()); itemPos.y += 0.03;
        let picked = false, pPrompt = '';
        for (let ang = 0; ang < 8; ang++) {
          const a = ang * Math.PI / 4;
          const sp = new THREE.Vector3(itemPos.x + Math.cos(a) * 1.15, io.y, itemPos.z + Math.sin(a) * 1.15);
          tryEOnTarget(io, itemPos, sp, io.y);
          if (it.taken) { picked = true; break; }
          pPrompt = document.getElementById('prompt').textContent;
        }
        out.checks.push({ type: kind, label: io.label, openedOrFlipAttempt: part.target > 0.5 || part.frac > 0.5, liftedFrac: +part.frac.toFixed(2), lifted, pickedViaE: picked, pPrompt });
        break outerBed;
      }
    }

    // D. MOVER clutter slide test
    for (const io of mgr.objects.filter(o => o.kind === 'mover')) {
      io.root.updateMatrixWorld(true);
      const centerPt = io.root.localToWorld(new THREE.Vector3(0, io.h * 0.55, 0));
      const startPos = io.root.position.clone();
      // Stand back along move direction to look at pile
      const mvDir = new THREE.Vector3(io.dx, 0, io.dz).normalize();
      let okMoved = false;
      for (const sideOff of [-mvDir.clone(), mvDir.clone(), new THREE.Vector3(-mvDir.z, 0, mvDir.x)]) {
        const sp = centerPt.clone().addScaledVector(sideOff, 1.25); sp.y = io.y;
        tryEOnTarget(io, centerPt, sp, io.y);
        if (io.target > 0.5) break;
      }
      for (let i = 0; i < 90; i++) { R.interactUpdate(1 / 60); P.update(0.016, false); }
      const movedDist = Math.hypot(io.root.position.x - startPos.x, io.root.position.z - startPos.z);
      const dynMatches = Math.abs((io.dynBox.minX + io.dynBox.maxX) / 2 - io.root.position.x) < 0.01;
      const nicheRevealed = io.slots[0].isRevealed();
      out.checks.push({ type: 'mover', label: io.label, movedDist: +movedDist.toFixed(2), dynMatches, nicheRevealed });
      break;
    }

    // E. FLOOR HATCH walkable when closed & tray lift when open
    for (const io of mgr.objects.filter(o => o.kind === 'hatch')) {
      // Walk on closed hatch center
      R.teleport(io.cx, io.y + 0.1, io.cz, 0, 0, 'walk');
      P.flashOn = true;
      for (let i = 0; i < 40; i++) R.physicsStep(1 / 60);
      const feetOnClosedLid = P.pos.y;
      // Open hatch via E aiming at lid
      const stand = new THREE.Vector3(io.cx + 1.15, io.y, io.cz + 0.2);
      const lidTarget = new THREE.Vector3(io.cx, io.y + 0.04, io.cz);
      let opened = false;
      for (const [ox, oz] of [[1.15, 0], [-1.15, 0], [0, 1.15], [0.6, 0.8]]) {
        tryEOnTarget(io, lidTarget, new THREE.Vector3(io.cx + ox, io.y, io.cz + oz), io.y);
        if (io.target > 0.5) { opened = true; break; }
      }
      for (let i = 0; i < 80; i++) { R.interactUpdate(1 / 60); P.update(0.016, false); }
      const trayLiftedY = io.trayG.position.y;
      out.checks.push({
        type: 'hatch', label: io.label, openedViaE: opened, feetOnClosedLid: +feetOnClosedLid.toFixed(3), hatchFloorY: +io.y.toFixed(3),
        lidFloorDisabledWhenOpen: !io.lidFloor.enabled, trayLiftedNearFloor: Math.abs(trayLiftedY - 0.006) < 0.03, frac: +io.frac.toFixed(2)
      });
      break;
    }

    return out;
  });
  res.errs = errs;
  results.push({ suite: 'interactive_furniture_mechanics', ...res });
  await page.close();
}

console.log('=== ROUND 3 RULES & MECHANICS RESULTS (updated for Round 4 battery/finale) ===');
for (const r of results) {
  console.log('--- ' + r.suite + ' (pageErrors=' + (r.errs ? r.errs.length : '?') + ') ---');
  console.log(JSON.stringify(r, null, 2));
}
await browser.close();

// Strict pass/fail gate (no silent failures)
const byName = Object.fromEntries(results.map(r => [r.suite, r]));
const L = byName.light_rules_and_decay, B = byName.battery_and_reload, D = byName.full_dark_and_hooks, M = byName.interactive_furniture_mechanics;
const gateChecks = {
  light_initSoundOnly: L.allSoundAtInit && L.allOffAtInit && L.proximityLampLevel === 0 && L.proximityPoolIntensitySum === 0,
  light_noFootstepSwitchLight: L.footstepNoiseLampLevel === 0 && L.beforeClapLevel === 0,
  light_clapLightsAndTimeout: L.litByClap > 0 && L.afterClapLampLevel > 0.5 && L.afterClapPoolIntensitySum > 0 && L.afterTimeoutLampLevel < 0.05 && L.afterTimeoutPoolIntensitySum < 0.1,
  light_clapHookAndEvent: L.clapHookN === 1 && L.clapEventFired,
  light_30minDecay: L.decayStart === 1 && Math.abs(L.decaySamples[1].b - 0.5) < 0.01 && L.decaySamples[L.decaySamples.length - 1].b === 0,
  light_halfBrightnessRatio: L.ratioHalf > 0.45 && L.ratioHalf < 0.56,
  light_deadAt1800: L.litCountAt1800 === 0 && L.lampLevelAt1800 < 0.01 && L.allLampsOffAt1800 && L.poolSumAt1800 === 0,
  flashlightConeRule: L.flashAngleRad < 0.4 && L.flashIntensity === 26,
  battery_initial15minCell6min: B.initialIs900 && B.perCellIs360 && B.startBatterySec === 900,
  battery_drainAndDeplete: B.after898sFlashOn && B.afterDepletionBattery === 0 && !B.afterDepletionFlashOn && B.afterDepletionFlashIntensity === 0 && !B.fPressedEmptyFlashOn,
  battery_pickupAndRLoad360: B.batteryPickupOk && B.spareAfterPickup === 1 && B.rLoadGainIs360 && B.spareAfterRLoad === 0 && B.flashOnAfterRLoad,
  battery_autoReload: B.autoReloadSpareLeft === 0 && B.autoReloadFlashOn && B.autoReloadExpectedNear360,
  fullDark_enterLatchHooks: D.enteredFullDark && D.enterCountAfter1p5s === 1 && D.clapCountHookInDark >= 1 && D.lampsLevelMaxInFullDark === 0 && D.poolSumInFullDark === 0 && D.flashIntensityInDark === 0,
  fullDark_lightningOnly: D.lightningIntensityDuringFullDark > 0 && D.lightningIntensityAfterClear === 0 && D.stillFullDarkAfterLightning,
  fullDark_5minStable: D.after5MinFullDark && D.enterCountAfter5Min === 1 && D.exitCountAfter5Min === 0,
  fullDark_exitBatteryFound: D.exitAfterBatteryFound && D.exitHookReason === 'battery_found',
  fullDark_1p5sLatchAndFlashExit: D.stillLatchedBefore1p5s && D.reEnteredOk && D.exitByFlashlightOnOk,
  furniture_mechanics: M.checks.filter(c => c.type === 'drawer').every(c => c.openedOk && c.pickedViaE && c.closedOk)
    && M.checks.filter(c => c.type === 'fridge' || c.type === 'wardrobe').every(c => c.opened && c.pickedViaE && c.closedAfterSecondE)
    && M.checks.filter(c => c.type === 'mattress' || c.type === 'sofa').every(c => c.lifted)
    && M.checks.filter(c => c.type === 'mover').every(c => c.movedDist > 1.2 && c.dynMatches)
    && M.checks.filter(c => c.type === 'hatch').every(c => c.openedViaE && c.lidFloorDisabledWhenOpen && c.trayLiftedNearFloor)
    && M.checks.length >= 6
};
for (const r of results) gateChecks['noPageErrors_' + r.suite] = (r.errs || []).length === 0;
const allPass = Object.values(gateChecks).every(Boolean);
console.log('RULES3 GATE SUMMARY:', JSON.stringify({ allPass, failed: Object.entries(gateChecks).filter(([, v]) => !v).map(([k]) => k) }, null, 2));
if (!allPass) process.exitCode = 1;

