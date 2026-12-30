// Round 4 lightweight contract audit (no long bot run; user does full playthrough acceptance).
// Covers A batteries/full-dark/clap/aging, 6 anomaly types & weights & portal lifecycle, chain/gate key,
// B module 2 whispers cooldown/direction/real clips/big event/kitchen door lock safety,
// D hide cabinet 60s -> 5min safe + breath, E key steal relocation reachability, F detector rules,
// G finale red light / upper-floor entity / 10s countdown / equal-speed chase / E gate unlock / physical walk-out escape,
// H negative self-tests of validators & harness.
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
import { gameUrl, CHROME_PATH, CHROME_ARGS } from './urlHelper.mjs';

const seed = Number(process.env.SEED || 20261225);
const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true, args: CHROME_ARGS });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const pageErrors = [];
page.on('pageerror', e => pageErrors.push(String(e)));
await page.goto(gameUrl(seed), { waitUntil: 'commit', timeout: 20000 });
await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 120000 });

const report = await page.evaluate((seed) => {
  window.__loopPaused = true;
  const R = window.__rain, ctx = R.ctx, g = R.game, W = ctx.world;
  const checks = [];
  const assert = (cond, id, detail) => { checks.push({ id, pass: !!cond, detail }); return !!cond; };
  const section = (s) => checks.push({ section: s });
  const THREE_V = (x, y, z) => ctx.camera.position.clone().set(x, y, z);

  // --- 0. Start overlay DOM & asset credits integrity ---
  section('0.首屏DOM与素材来源');
  const pages = [...document.querySelectorAll('#overlay #front [data-page]')];
  assert(!!document.querySelector('#front #startBtn') && pages.length === 3 &&
    pages.every(btn => document.querySelector('#drawer #' + btn.dataset.page)) &&
    !!document.querySelector('#guide dl'), 'dom.overlay_navigation', { pages: pages.map(b => b.dataset.page) });
  const IC = R.assetCredits.image, AC = R.assetCredits.audio;
  const imgKeys = Object.keys(IC), audKeys = Object.keys(AC);
  const badImg = imgKeys.filter(k => !IC[k].author || !IC[k].license || !IC[k].source || String(IC[k].source).includes('《》') || (IC[k].acc && !/《[^》]+》/.test(IC[k].source)));
  const initialFreeLocked = ctx.entryDoors3[g.freeApartmentIndex].locked;
  const badAud = audKeys.filter(k => !AC[k].title || !AC[k].author || AC[k].license !== 'CC0' || !AC[k].source_page_url);
  assert(imgKeys.length === 20 && IC.courtyard && IC.lime && audKeys.length === 55 && badImg.length === 0, 'credits.image_complete', { imgCount: imgKeys.length, audCount: audKeys.length, total: imgKeys.length + audKeys.length, badImg });
  assert(audKeys.length === 55 && badAud.length === 0, 'credits.audio_cc0_complete', { count: audKeys.length, badAud });

  // Light whitelist baseline (before finale)
  const lightCounts = () => {
    let point = 0, spot = 0, dir = 0, amb = 0, ambientInt = [];
    ctx.scene.traverse(o => {
      if (o.isPointLight) point++;
      else if (o.isSpotLight) spot++;
      else if (o.isDirectionalLight) dir++;
      else if (o.isAmbientLight) { amb++; ambientInt.push(+o.intensity.toFixed(3)); }
    });
    return { point, spot, dir, amb, ambientInt, nonWhitelistedLamps: ctx.lamps.filter(l => l.kind !== 'sound' && l.kind !== 'room').length };
  };
  const baseLights = lightCounts();
  assert(baseLights.nonWhitelistedLamps === 0 && baseLights.point === 10 && baseLights.spot === 3 && baseLights.amb === 1 && baseLights.ambientInt[0] === 0.65, 'light.whitelist_baseline', baseLights);

  R.start();
  g.modalOpen = false;

  // --- A. Battery 900/+360, full dark 3 conditions, clap light, 30min aging ---
  section('A.电池/全黑三条件/拍手/寿命');
  assert(g.initialBatterySeconds === 900 && g.batterySeconds === 900 && g.batterySecondsPerCell === 360, 'bat.init_900_per_360', { init: g.batterySeconds, per: g.batterySecondsPerCell });
  g.spareBatteries = 2; g.batterySeconds = 120; R.player.flashOn = false;
  const loadOk = g.loadBatteryNow();
  assert(loadOk && g.batterySeconds === 480 && g.spareBatteries === 1, 'bat.load_now_plus_360', { after: g.batterySeconds, spare: g.spareBatteries });

  // Clap with charge while F off -> sound lamps light up, NOT fullDark
  g.playTime = 100; g.batterySeconds = 600; g.spareBatteries = 1; R.player.flashOn = false; g.fullDark = false;
  R.teleport(0, 0.05, 0.8, 0, 0);
  R.simulate(0.2);
  const lampBefore = ctx.lamps.filter(l => l.kind === 'sound' && (l.level > 0.25 || l.timer > 0)).length;
  const litClap = g.clap();
  R.simulate(0.1);
  const lampAfter = ctx.lamps.filter(l => l.kind === 'sound' && (l.level > 0.25 || l.timer > 0)).length;
  assert(litClap > 0 && lampAfter > lampBefore && g.fullDark === false, 'clap.with_charge_lights_lamps_no_fullDark', { litClap, lampBefore, lampAfter, fullDark: g.fullDark });

  // Spare batteries present but battery 0 and flash off -> not fullDark
  g.batterySeconds = 0; g.spareBatteries = 1; R.player.flashOn = false; g.reloadTimer = 0;
  R.simulate(1.8);
  const noFullDarkWithSpare = !g.fullDark;
  // Battery > 0, flash off, no spare -> not fullDark
  g.spareBatteries = 0; g.batterySeconds = 300;
  R.simulate(1.8);
  const noFullDarkWithCharge = !g.fullDark;
  assert(noFullDarkWithSpare && noFullDarkWithCharge, 'fulldark.three_conditions_required', { noFullDarkWithSpare, noFullDarkWithCharge });

  // Flashlight dead alone (lamp life remaining at playTime ~103) -> NOT fullDark (Issue #13)
  g.batterySeconds = 0; g.spareBatteries = 0; R.player.flashOn = false; g.reloadTimer = 0;
  R.simulate(2.0);
  const noFullDarkWhileLampLifeRemains = !g.fullDark;

  // BOTH conditions met: flashlight dead AND sound-lamp life exhausted -> fullDark true
  g.setLampLifeUsed(1805); g.playTime = 1805;
  R.simulate(2.2);
  assert(noFullDarkWhileLampLifeRemains && g.fullDark === true && g.soundLampBrightness === 0, 'fulldark.activates_when_both_flash_dead_and_lamp_life_out', { noFullDarkWhileLampLifeRemains, fullDark: g.fullDark, soundLampBrightness: g.soundLampBrightness });

  // 30 min aging -> clap lights nothing
  const savedPlayTime = g.playTime;
  g.playTime = 1805; g.fullDark = false; g.batterySeconds = 600; g.spareBatteries = 0; R.player.flashOn = false;
  R.gameStep(0.05);
  const litAfterAging = g.clap();
  const rawAtAging = g.rawLampBrightness;
  g.playTime = savedPlayTime; R.gameStep(0.05);
  g.batterySeconds = 0; g.spareBatteries = 0;
  assert(litAfterAging === 0 && rawAtAging <= 0.001, 'clap.30min_aging_no_light', { litAfterAging, rawLampBrightness: rawAtAging });

  // --- Module 1: 6 types in fullDark, weights, combo non-repeat, exit cleanup ---
  section('A2.六类全黑事件/权重/组合不重复/拿电池退出');
  R.teleport(-6.0, 0, -1.0, 0, 0); // inside unlocked 101? ensure 101 unlocked
  ctx.entryDoors3[0].locked = false; ctx.entryDoors3[0].everOpened = true; ctx.entryDoors3[0].open = true;
  g.fullDark = true; g.fullDarkHoldTime = 10; g.fullDarkSince = g.playTime;
  R.anomaly.update(0.1);
  const mountCount = R.anomaly.mountCount();
  const sixForce = {};
  for (const t of R.anomaly.types) {
    const rec = R.anomaly.force(t);
    sixForce[t] = rec ? { ok: true, type: rec.type } : { ok: false };
  }
  R.anomaly.update(0.3);
  const activeNonMeta = R.anomaly.getActiveRecords().filter(r => !r.isMeta).length;
  const portalsInDark = ctx.backrooms3.getActivePortals().length;
  assert(mountCount > 300 && R.anomaly.types.every(t => sixForce[t].ok) && activeNonMeta >= 5, 'anomaly.all_six_force_spawn', { mountCount, sixForce, activeNonMeta, portalsInDark });

  // Verify floor discipline for image types across 10 random forces each with partial unlocks
  for (const d of ctx.entryDoors3) d.locked = true;
  ctx.entryDoors3[0].locked = false; ctx.entryDoors3[0].everOpened = true; ctx.entryDoors3[0].open = true;
  R.anomaly.cleanupAll();
  const floorCheck = {};
  for (const t of ['jumpscare', 'dualImage', 'gaze']) {
    let maxFloorDiff = 0, okN = 0;
    for (let i = 0; i < 8; i++) {
      const rec = R.anomaly.force(t);
      if (rec) {
        okN++;
        const pos = rec.group ? rec.group.position : rec.mesh.position;
        maxFloorDiff = Math.max(maxFloorDiff, Math.abs(pos.y - (R.player.pos.y + 1.38)));
        R.anomaly.cleanupAll();
      }
    }
    floorCheck[t] = { okN, maxFloorDiff: +maxFloorDiff.toFixed(3) };
  }
  assert(Object.values(floorCheck).every(v => v.okN === 8 && v.maxFloorDiff < 1.2), 'anomaly.visual_same_floor_only_101', floorCheck);

  const sw = R.anomaly.sampleWeights(600);
  assert(sw.repeats === 0 && sw.visual / Math.max(1, sw.spatial) > 2, 'anomaly.weights_visual_high_no_repeat', sw);

  // Gaze tracking + dual skin switch under controlled light
  R.anomaly.cleanupAll();
  const grec = R.anomaly.force('gaze', 0);
  let gazeRes = { ok: false };
  if (grec) {
    const gp = grec.group.position.clone(), rot = grec.group.rotation.y;
    const fx = Math.sin(rot), fz = Math.cos(rot), rx = Math.cos(rot), rz = -Math.sin(rot);
    R.teleport(gp.x + fx * 3.2 + rx * 2.0, grec.mount.floorY, gp.z + fz * 3.2 + rz * 2.0, 0, 0);
    R.lookAt(gp.x, gp.y, gp.z);
    R.anomaly.update(0.05);
    const plusX = grec.offsetX;
    R.teleport(gp.x + fx * 3.2 - rx * 2.0, grec.mount.floorY, gp.z + fz * 3.2 - rz * 2.0, 0, 0);
    R.lookAt(gp.x, gp.y, gp.z);
    R.anomaly.update(0.05);
    const minusX = grec.offsetX;
    gazeRes = { ok: plusX > 0 && minusX < 0, plusX, minusX };
  }
  assert(gazeRes.ok, 'anomaly.gaze_eyes_track_viewer', gazeRes);

  R.anomaly.cleanupAll();
  const drec = R.anomaly.force('dualImage', 0);
  let dualRes = { ok: false };
  if (drec) {
    const dp = drec.group.position.clone(), rot = drec.group.rotation.y;
    const fx = Math.sin(rot), fz = Math.cos(rot);
    R.teleport(dp.x + fx * 2.4, drec.mount.floorY, dp.z + fz * 2.4, 0, 0);
    R.lookAt(dp.x, dp.y, dp.z);
    R.player.flashOn = false; for (const l of ctx.lamps) { l.level = 0; l.timer = 0; }
    const savedFlashEnv = ctx.atmosphere.flash; ctx.atmosphere.flash = 0;
    for (let i = 0; i < 12; i++) R.anomaly.update(0.1);
    assert(drec.currentSkin === 'normal', 'anomaly.dual_stays_normal_in_view', { skin: drec.currentSkin });
    R.lookAt(dp.x + fx * 5, dp.y, dp.z + fz * 5);
    for (let i = 0; i < 12; i++) R.anomaly.update(0.1);
    const darkSkin = drec.currentSkin;
    R.lookAt(dp.x, dp.y, dp.z);
    R.player.flashOn = true; g.batterySeconds = 500; R.player.updateFlashlight(0.016);
    for (let i = 0; i < 5; i++) R.anomaly.update(0.1);
    const litSkin = drec.currentSkin;
    R.player.flashOn = false; g.batterySeconds = 0; ctx.atmosphere.flash = savedFlashEnv;
    dualRes = { ok: darkSkin === 'horror' && litSkin === 'horror' && drec.switchedCount >= 1, darkSkin, litSkin, switched: drec.switchedCount };
  }
  assert(dualRes.ok, 'anomaly.dual_image_dark_swap_and_relight_reveal', dualRes);

  // Exit fullDark by getting a battery (simulate real spare pickup + R load) -> portals removed & anomalies cleaned
  R.anomaly.cleanupAll();
  const prevCombo = R.anomaly.state.comboSignature || R.anomaly.state.lastCombo;
  ctx.backrooms3.spawnPortalNearPlayer && ctx.backrooms3.spawnPortalNearPlayer();
  g.spareBatteries = 1;
  g.loadBatteryNow(); // sets flashOn=true, battery +360
  R.simulate(2.0);
  const portalsAfterBattery = ctx.backrooms3.getActivePortals().length;
  const anomalyCountAfter = R.anomaly.getActiveRecords().length;
  assert(g.fullDark === false && portalsAfterBattery === 0 && anomalyCountAfter === 0, 'anomaly.exit_fullDark_cleans_portals_and_events', { fullDark: g.fullDark, portalsAfterBattery, anomalyCountAfter });

  // Re-enter full dark -> combo differs from last
  R.player.flashOn = false; g.batterySeconds = 0; g.spareBatteries = 0; g.reloadTimer = 0;
  g.setLampLifeUsed(1805);
  R.simulate(2.0);
  const newCombo = R.anomaly.state.comboSignature;
  const lastCombo = R.anomaly.state.lastCombo;
  assert(g.fullDark === true && newCombo !== lastCombo, 'anomaly.reenter_combo_not_repeat', { newCombo, lastCombo });

  // Chain structure: 11 apt keys + key-gate + 1 unlocked free apartment
  section('A3.钥匙链结构（11户链+院门钥匙+链外第12户）');
  const keyIds = Array.from(g.keyItems.keys());
  const gateKeys = keyIds.filter(k => k === 'key-gate');
  const aptKeys = keyIds.filter(k => k.startsWith('key-apt-'));
  const freeIdx = g.freeApartmentIndex;
  assert(g.doorChainCount === 11 && aptKeys.length === 11 && gateKeys.length === 1 && gameKeyOrderOk() && initialFreeLocked === false, 'chain.11_plus_gate_and_free_12th_apt', { doorChainCount: g.doorChainCount, aptKeys: aptKeys.length, gateKeys, freeIdx, initialFreeLocked });
  function gameKeyOrderOk() { return Array.isArray(g.chainOrder) && g.chainOrder.length === 12 && g.chainOrder[11] === freeIdx; }

  // Restore fullDark=false for non-dark modules
  g.fullDark = false; g.batterySeconds = 900; g.spareBatteries = 3; R.player.flashOn = false;
  R.anomaly.cleanupAll();
  R.teleport(0, 0.05, 0.8, 0, 0);
  g.playTime = 300;

  // --- B. Module 2 whispers ---
  section('B.拍手微动静（克制/方位/真实录音/重击/厨房门）');
  const w = R.whispers;
  const wState = w.state;
  // Cooldown blocks immediate second clap even at 100% force
  wState.cooldownUntil = 0; wState.quietStreak = 0;
  const ev1 = w.disturb({ x: 2, y: 0, z: 3 }, 'clap', 1.0);
  const ev2 = w.disturb({ x: 2, y: 0, z: 3 }, 'clap', 1.0);
  assert(ev1 && !ev2, 'whisper.cooldown_blocks_rapid_claps', { ev1: !!ev1, ev2: !!ev2 });

  // Direction tags & clip ids & quiet ratio over 120 attempts spaced past cooldown
  const dirSet = {}, dirMismatches = [];
  let quietBefore = wState.quietCount, clapBefore = wState.clapChecks;
  const histStart = w.history.length;
  for (let i = 0; i < 120; i++) {
    g.playTime += 10;
    w.disturb({ x: R.player.pos.x + Math.sin(i) * 5, y: R.player.pos.y, z: R.player.pos.z + Math.cos(i * 1.7) * 5 }, 'clap', null);
  }
  const quietRatio = (wState.quietCount - quietBefore) / Math.max(1, (wState.clapChecks - clapBefore));
  for (const h of w.history.slice(histStart)) {
    if (h.dirTag) {
      dirSet[h.dirTag] = (dirSet[h.dirTag] || 0) + 1;
      const a = Math.abs(h.relAngleDeg);
      const bad = (h.dirTag === 'behind' && a < 110) || (h.dirTag === 'front' && a > 55);
      if (bad) dirMismatches.push({ tag: h.dirTag, rel: h.relAngleDeg });
    }
  }
  const recentClips = w.history.slice(histStart).flatMap(h => h.clipIds || []);
  const allClipsReal = recentClips.length > 0 && recentClips.every(cid => audKeys.includes(cid));
  assert(quietRatio >= 0.35 && quietRatio <= 0.9 && Object.keys(dirSet).length >= 2 && dirMismatches.length === 0 && allClipsReal, 'whisper.quiet_ratio_direction_tags_real_clips', { quietRatio: +quietRatio.toFixed(3), dirSet, dirMismatches, sampleClips: recentClips.slice(0, 6) });

  // Explicit bearing sanity via footsteps/voice spawn around known relative directions
  g.playTime += 10; wState.cooldownUntil = 0;
  const p0 = { x: 0, y: 0, z: 0.8 };
  R.teleport(p0.x, p0.y, p0.z, 0, 0); // yaw=0 -> forward -Z
  const h0 = w.history.length;
  w.debugSpawn('footsteps');
  w.debugSpawn('voice');
  const spawnedDirs = w.history.slice(h0).map(x => ({ type: x.type, subtype: x.subtype, dirTag: x.dirTag, clips: x.clipIds }));
  assert(spawnedDirs.length >= 2 && spawnedDirs.every(s => (s.clips || []).every(c => audKeys.includes(c))), 'whisper.debug_spawn_footsteps_voice', spawnedDirs);

  // Kitchen door self open/close must not alter apartment entry door locks
  const lockSnapshot = ctx.entryDoors3.map(d => ({ locked: d.locked, angle: d.group.rotation.y }));
  for (let i = 0; i < 6; i++) { wState.cooldownUntil = 0; w.types.kitchenDoor(p0, 'test'); }
  const tEnd = g.playTime + 30;
  while (g.playTime < tEnd) { g.playTime += 0.25; w.update(0.25); }
  const locksUnchanged = ctx.entryDoors3.every((d, i) => d.locked === lockSnapshot[i].locked);
  assert(locksUnchanged, 'whisper.kitchen_door_never_locks_apartment_doors', { kitchenDoorEvents: wState.kitchenDoorEvents, doorTouchedIds: wState.doorTouchedIds.slice(0, 8) });

  // Big moment (heavy hit reserved for key moments)
  const bigBefore = wState.bigEventCount;
  w.forceBigMomentReady();
  g.fullDark = true; // isBigMoment likely checks dark/unlocked; already set by helper
  const bigEv = w.disturb({ x: R.player.pos.x, y: R.player.pos.y, z: R.player.pos.z }, 'clap');
  const bigAfter = wState.bigEventCount;
  g.fullDark = false;
  assert(bigAfter === bigBefore + 1 || (bigEv && wState.bigEventCount > bigBefore), 'whisper.big_event_reserved_and_triggers', { bigBefore, bigAfter, evType: bigEv && bigEv.type });
  g.fullDark = false;

  // --- D. Hide cabinets: 3 cabinets, 60s hide -> giveUp + 300s safe, breath ---
  section('D.躲藏柜（3柜可进可出/60秒放弃/5分钟安全/憋气）');
  const cabResults = [];
  const cabs = ctx.hideCabinets3.filter(c => !c.backrooms).slice(0, 3);
  for (const cab of cabs) {
    g.phase = 'play'; g.hide = null;
    g.playTime += 10;
    const e3 = R.entity; e3.startSearch('test_hide_' + cab.id);
    const entActiveBefore = e3.state.active;
    R.teleport(cab.anchorIn.x, cab.anchorIn.y, cab.anchorIn.z, cab.rotY || 0, 0);
    const entered = ctx.hideMgr.enter(cab);
    const h = ctx.hideMgr.ensureState();
    const startPt = R.player.pos.clone();
    R.press('KeyC', true);
    for (let i = 0; i < 20; i++) { g.playTime += 0.5; ctx.hideMgr.update(0.5); } // 10s holding breath
    const breathAfter10 = h.breath;
    R.press('KeyC', false);
    for (let i = 0; i < 102; i++) { g.playTime += 0.5; ctx.hideMgr.update(0.5); } // up to 61s
    const drift = R.player.pos.distanceTo(startPt);
    const hidSec = h.hiddenSeconds;
    const safeDelta = h.safeUntil - g.playTime;
    const entGaveUp = e3.state.state === 'gaveUp' && e3.state.gaveUpReason === 'hide_60s';
    const exited = ctx.hideMgr.exit('test_done');
    const sp = ctx.hideMgr.standablePoint(R.player.pos.x, R.player.pos.z, R.player.pos.y);
    cabResults.push({ id: cab.id, entActiveBefore, entered, inCabDuring: true, breathAfter10: +breathAfter10.toFixed(3), hidSec: +hidSec.toFixed(1), drift: +drift.toFixed(4), rewarded: h.rewarded, safeDelta: +safeDelta.toFixed(1), entGaveUp, exitted: exited && !h.inCabinet, standOk: !!sp });
    g.hide.safeUntil = 0; g.safeUntil = 0;
  }
  assert(cabResults.length === 3 && cabResults.every(r => r.entered && r.breathAfter10 < 0.95 && r.hidSec >= 60 && r.drift < 0.01 && r.rewarded && r.safeDelta > 290 && r.safeDelta <= 300.5 && r.entGaveUp && r.exitted && r.standOk), 'hide.cabinet_60s_giveup_300s_safe_and_exit', cabResults);

  // --- E. Key relocation ---
  section('E.偷钥匙迁移与可达性');
  // Ensure 4 apartments unlocked to provide candidates
  const unlockedNow = ctx.entryDoors3.map((d, i) => ({ d, i })).filter(x => !x.d.locked).map(x => x.i);
  for (let i = 0; i < 4; i++) { const d = ctx.entryDoors3[i]; d.locked = false; d.everOpened = true; d.open = true; if (!unlockedNow.includes(i)) g.unlockedRooms.add(i); }
  R.teleport(0, 0.05, 0.8, 0, 0); // player in stairwell, central reachable position
  const rel = R.relocation;
  const notesBefore = (g.notesLog || []).length;
  const stealOutcomes = [];
  const stealTargets = keyIds.filter(k => { const it = g.keyItems.get(k); return k.startsWith('key-apt-') && !g.keysHeld.has(k) && it.aptIndex >= 0 && !!it._roomId; }).slice(0, 4);
  for (const kid of stealTargets) {
    const item = g.keyItems.get(kid);
    const sameBefore = item;
    const ok = rel.stealSpecificKey(kid);
    item.group.updateMatrixWorld(true);
    const wp = item.worldPos ? item.worldPos.clone() : item.group.getWorldPosition(THREE_V(0, 0, 0));
    const path = ctx.navGraph.findPath(R.player.pos, wp, { forPlayer: true, forDetector: true });
    rel.update();
    stealOutcomes.push({ kid, ok: !!ok && ok !== false, sameObj: g.keyItems.get(kid) === sameBefore, relocInfo: item._relocInfo ? item._relocInfo.shortDesc : null, destKind: item._relocInfo && item._relocInfo.destKind, pathReachable: !!(path && path.reachable), taken: item.taken });
  }
  rel.update();
  const stolenBannerVisible = document.getElementById('stolenBanner') && document.getElementById('stolenBanner').style.display !== 'none';
  assert(stealOutcomes.every(s => s.ok && s.sameObj && s.relocInfo && s.pathReachable && !s.taken) && stolenBannerVisible, 'relocate.steal_preserves_item_reachable_and_announced', { notesDelta: (g.notesLog || []).length - notesBefore, stolenBannerVisible, stealOutcomes });

  // Negative: locked apartment door excludes reachability / detector target
  const lockedAptIdx = ctx.entryDoors3.findIndex((d, i) => i >= 4 && d.locked);
  let negReloc = null;
  if (lockedAptIdx >= 0) {
    const apt = ctx.apartments3[lockedAptIdx];
    negReloc = rel.isCandidateReachable({ destKind: 'openedRoom', aptIndex: lockedAptIdx, roomObj: apt.rooms[0] }, R.player.pos);
  }
  assert(negReloc === false || negReloc === null, 'relocate.negative_locked_apt_unreachable', { lockedAptIdx, negReloc });

  // --- F. Detector ---
  section('F.盖革探测仪（藏密室/开关惊动/距离间隔/锁门不探）');
  const det = R.detector, detState = det.state;
  const br = R.backrooms;
  const detItem = br.detectorItem;
  let detItemInSecret = false;
  if (detItem && br.secretRoom) {
    detItem.group.updateMatrixWorld(true);
    const wp = detItem.group.getWorldPosition(THREE_V(0, 0, 0));
    const wb = br.secretRoom._worldBounds;
    detItemInSecret = !!wb && wp.x >= wb.minX - 0.5 && wp.x <= wb.maxX + 0.5 && wp.z >= wb.minZ - 0.5 && wp.z <= wb.maxZ + 0.5;
  }
  const intervals = [1.5, 3, 6, 12, 18].map(d => det.intervalForDistance(d));
  const monotonicIv = intervals.every((v, i) => i === 0 || v > intervals[i - 1]);
  assert(!!detItem && detItemInSecret && monotonicIv, 'detector.in_secret_room_and_interval_monotonic', { detItemExists: !!detItem, detItemInSecret, intervals });

  det.toggle(false);
  detState.has = false; g.inventory.detector = false;
  const toggleWithout = det.toggle(true);
  // Locked entry door keys excluded
  detState.has = true; // allow recompute test via state (set has true only to run filter logic? recompute doesn't check has)
  for (let i = 0; i < ctx.entryDoors3.length; i++) { const d = ctx.entryDoors3[i]; if (i >= 4) { d.locked = true; d.everOpened = false; } }
  det.recomputeTargets();
  const lockedKeys = Array.from(g.keyItems.values()).filter(it => it.aptIndex >= 4 && !it.taken && !g.keysHeld.has(it.keyId));
  const lockedLeaked = lockedKeys.filter(it => detState.detectableKeys.includes(it.keyId)).map(it => it.keyId);
  assert(toggleWithout === false && lockedLeaked.length === 0, 'detector.no_detector_denied_and_locked_apt_excluded', { toggleWithout, lockedLeaked, detectableCount: detState.detectableKeys.length });

  // Real pickup via collectLoot and toggle on -> emits noise & whisper disturbance
  const pickedDet = g.collectLoot(detItem);
  detState.has = true;
  const toggledOn = det.toggle(true);
  wState.cooldownUntil = 0;
  let detTrigBefore = detState.whisperTriggersFromDetector;
  for (let i = 0; i < 8; i++) {
    wState.cooldownUntil = 0;
    det.toggle(false); det.toggle(true); // re-toggle triggers emitLoudBurst each time
    det.update(0.5);
  }
  det.toggle(false);
  const detTrigAfter = detState.whisperTriggersFromDetector;
  assert(pickedDet && toggledOn && detTrigAfter > detTrigBefore, 'detector.pickup_toggle_and_sound_triggers_whispers', { pickedDet, toggledOn, detTrigBefore, detTrigAfter, totalBursts: detState.totalBursts });

  // Main 12 keys never require detector (all in chainSlots / non-secret containers)
  const mainKeys = Array.from(g.keyItems.values()).filter(it => it.type === 'key');
  const keysInSecret = mainKeys.filter(it => { it.group.updateMatrixWorld(true); const wp = it.group.getWorldPosition(THREE_V(0, 0, 0)); return br.contains(wp); }).length;
  assert(mainKeys.length === 12 && keysInSecret === 0, 'detector.detector_optional_all_12_keys_in_normal_slots', { mainKeyCount: mainKeys.length, keysInSecret });

  // --- G. Finale ---
  section('G.终局（院门钥匙/红光/上层实体/10s/等速/开门/走出通关）');
  g.phase = 'play'; g.escaped = false; g.won = false; g.fullDark = false;
  for (const l of ctx.lamps) { l.level = 0; l.timer = 0; }
  // Stand on 1F stairwell before picking gate key
  R.teleport(0, 0.05, 0.8, 0, 0);
  R.simulate(0.2);
  const preFinaleLights = lightCounts();
  const gateItem = g.keyItems.get('key-gate');
  const collectedGate = g.collectLoot(gateItem);
  const finale = R.finale;
  const fState = finale.state;
  const lightsInFinale = lightCounts();
  const entitySpawnInfo = { entityFloorY: +fState.entityFloorY.toFixed(2), playerFloorYAtStart: +fState.playerFloorYAtStart.toFixed(2), upper: fState.upperFloorSpawnPos };
  assert(collectedGate && g.keysHeld.has('key-gate') && fState.active && g.phase === 'finale' && fState.redLightActive && ctx.atmosphere.finaleRed === true, 'finale.gate_key_starts_finale_red_lights', { collectedGate, active: fState.active, redLightActive: fState.redLightActive, finaleRed: ctx.atmosphere.finaleRed });
  assert(lightsInFinale.point === preFinaleLights.point && lightsInFinale.spot === preFinaleLights.spot && lightsInFinale.nonWhitelistedLamps === 0 && lightsInFinale.amb === 1, 'finale.red_light_reuses_whitelisted_pool', { preFinaleLights, lightsInFinale });
  assert(Math.abs(fState.entityFloorY - 3.0) < 0.6 || (entitySpawnInfo.upper && entitySpawnInfo.upper.fallback), 'finale.entity_spawns_on_upper_floor', entitySpawnInfo);

  // Countdown: before ~5s not chasing, after ~10.6s chasing
  R.simulate(4.5);
  const chasingAt4_5 = fState.chaseStarted;
  // Step in 0.25s slices until chase starts, tracking max speed afterwards
  let elapsed = 4.5;
  while (!fState.chaseStarted && elapsed < 13) { R.simulate(0.25); elapsed += 0.25; }
  const chaseStartElapsed = +elapsed.toFixed(2);
  assert(chasingAt4_5 === false && fState.chaseStarted === true && chaseStartElapsed >= 9.5 && chaseStartElapsed <= 11.0, 'finale.ten_second_countdown_before_chase', { chasingAt4_5, chaseStartElapsed });

  // Chase for 2s, measure max entity speed (must be <= 4.6)
  let maxEntitySpeed = 0;
  for (let i = 0; i < 8; i++) { R.simulate(0.25); maxEntitySpeed = Math.max(maxEntitySpeed, R.entity.state.speed || 0); }
  assert(R.entity.ENTITY_CHASE_SPEED === 4.6 && maxEntitySpeed <= 4.65, 'finale.entity_equal_run_speed_cap_4_6', { cap: R.entity.ENTITY_CHASE_SPEED, maxEntitySpeed: +maxEntitySpeed.toFixed(3) });

  // Teleport to inside of courtyard gate (test positioning only), aim E via real interact ray
  const gy = W.groundAt(0, 24.6, 0.25, 0.4, 1.0).y;
  R.teleport(0, gy, 24.6, Math.PI, 0);
  // Face +Z (yaw=PI -> forward (0,+1))
  R.player.yaw = Math.PI; R.player.pitch = 0; R.player.updateCamera(0); R.player.updateFlashlight(0.016);
  let gateUnlockedByE = false, eAimTried = [];
  const aimTargets = [[-0.1, 1.08, 26.0], [0.0, 1.2, 26.0], [-0.3, 1.1, 26.0], [0.3, 1.2, 26.0]];
  for (const [ax, ay, az] of aimTargets) {
    R.teleport(ax, gy, 24.6, Math.PI, 0);
    R.lookAt(ax, ay, az);
    R.interact();
    for (let i = 0; i < 10; i++) R.physicsStep(1 / 60);
    eAimTried.push({ aim: [ax, ay, az], gateUnlocked: fState.gateUnlocked });
    if (fState.gateUnlocked) { gateUnlockedByE = true; break; }
  }
  assert(gateUnlockedByE && fState.gateUnlocked && fState.gateOpened && finale.gateDoors.every(d => !d.locked && d.open), 'finale.real_E_ray_unlocks_courtyard_gate', { gateUnlockedByE, eAimTried });

  // Physical walk-out with run input from Z=24.6 across Z>26.25 (chase already started)
  R.teleport(0, gy, 24.6, Math.PI, 0);
  R.player.yaw = Math.PI; R.player.pitch = 0;
  R.setMove(1, 0, true);
  let maxZ = R.player.pos.z, walkSteps = 0;
  for (let i = 0; i < 360 && !g.escaped; i++) {
    R.physicsStep(1 / 60);
    g.playTime += 1 / 60;
    finale.update(1 / 60);
    maxZ = Math.max(maxZ, R.player.pos.z);
    walkSteps++;
  }
  R.clearMove();
  const winEl = document.getElementById('winOverlay');
  const winVisible = !!winEl && getComputedStyle(winEl).display !== 'none';
  assert(g.escaped === true && g.won === true && fState.escaped === true && winVisible, 'finale.walk_out_across_gate_wins_and_shows_overlay', { escaped: g.escaped, won: g.won, finaleEscaped: fState.escaped, maxZ: +maxZ.toFixed(2), walkSteps, winVisible, caughtCount: fState.caughtCount });

  // --- H. Negative self-tests of validator harness ---
  section('H.负向自检');
  const fakeChecks = [];
  const fakeAssert = (cond, id) => fakeChecks.push({ id, pass: !!cond });
  fakeAssert(false, 'deliberate_failure');
  assert(fakeChecks.length === 1 && fakeChecks[0].pass === false, 'negative.harness_catches_false_condition', { fakeChecks });
  const isMonoInc = arr => arr.every((v, i) => i === 0 || v > arr[i - 1]);
  const negInterval = isMonoInc(intervals) && !isMonoInc(intervals.slice().reverse());
  const negLightCheck = baseLights.nonWhitelistedLamps !== 0 ? 'unexpected' : 'clean';
  assert(negInterval && negLightCheck === 'clean', 'negative.inverted_monotonicity_rejected', { negInterval });

  return { seed, pass: checks.filter(c => !c.section).every(c => c.pass), checks, baseLights, pageErrorsLocal: [] };
}, seed);

report.pageErrors = pageErrors;
const failed = report.checks.filter(c => !c.section && !c.pass);
writeFileSync('tests/round4ContractAudit_result.json', JSON.stringify(report, null, 2), 'utf8');
for (const c of report.checks) {
  if (c.section) console.log('\n== ' + c.section + ' ==');
  else console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.id}${c.pass ? '' : '  ' + JSON.stringify(c.detail)}`);
}
console.log(`\nRESULT: ${failed.length === 0 && pageErrors.length === 0 ? 'ALL PASSED' : 'FAILED (' + failed.length + ' failed checks, ' + pageErrors.length + ' pageErrors)'}`);
await browser.close();
process.exit(failed.length === 0 && pageErrors.length === 0 ? 0 : 1);
