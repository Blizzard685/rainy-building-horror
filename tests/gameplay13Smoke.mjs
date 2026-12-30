// Issue #13 core gameplay smoke test (single page, logic-first; NOT a full playthrough bot per AGENTS.md §5).
// Verifies: door anti-clipping & sweep safety, 5-8x volume ratio + non-empty room fill + room persistent lamps/switches,
// sound-lamp life/clap/fullDark 2-condition state machine, real CC0 audio assets & playback, resident horror paintings,
// agitation-driven sustained non-continuous whispers (roar / corner peek with glowing eyes), and caught-punishment maze.
import { chromium } from 'playwright-core';
import { writeFileSync } from 'node:fs';
import { gameUrl, CHROME_PATH, CHROME_ARGS } from './urlHelper.mjs';

const seed = Number(process.env.SEED || 20261225);
const browser = await chromium.launch({ executablePath: CHROME_PATH, headless: true, args: CHROME_ARGS });
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
const pageErrors = [];
page.on('pageerror', e => pageErrors.push(String(e && e.stack ? e.stack : e)));
page.on('console', m => { if (m.type() === 'error') pageErrors.push('console.error: ' + m.text()); });

try {
  await page.goto(gameUrl(seed), { waitUntil: 'commit', timeout: 30000 });
  await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 120000 });

  const report = await page.evaluate(async () => {
    window.__loopPaused = true;
    const R = window.__rain, ctx = R.ctx, g = R.game, P = R.player, W = ctx.world;
    R.start();
    g.modalOpen = null; g.phase = 'explore';
    ctx.notify = () => {}; // silence subtitle spam during checks
    R.atmosphere.nextLightningIn = 1e9; R.clearLightning();
    document.getElementById('overlay').style.display = 'none';

    const checks = [];
    window.__smokeChecks = checks;
    const check = (id, cond, detail = null) => { checks.push({ id, pass: !!cond, detail }); };
    const sim = (sec, dt = 0.05) => { R.simulate(sec, dt, true); };

    function leafWallPenetrations(ignoreAngleArg) {
      let hits = 0;
      const badIds = [];
      for (const d of ctx.doors) {
        const rot = d.closedRotY + (ignoreAngleArg !== undefined ? ignoreAngleArg : d.angle);
        for (let f = 0.2; f <= 0.99; f += 0.06) {
          const px = d.hx + Math.cos(rot) * d.width * f, pz = d.hz - Math.sin(rot) * d.width * f;
          const py = d.hy + 1.0;
          for (const c of W.queryGrid(W.colGrid, px, pz, 0.05)) {
            if (c && c.enabled !== false && c.tag === 'wall' && px > c.minX + 0.012 && px < c.maxX - 0.012 && pz > c.minZ + 0.012 && pz < c.maxZ - 0.012 && py > c.minY && py < c.maxY) {
              hits++; badIds.push(d.id); break;
            }
          }
        }
      }
      return { hits, badIds: [...new Set(badIds)] };
    }

    // ========== 0. Audio assets & real CC0 decode ==========
    await ctx.audio.loadClips();
    const AC = R.assetCredits.audio;
    const audKeys = Object.keys(AC);
    const badAud = audKeys.filter(k => !AC[k].title || !AC[k].author || AC[k].license !== 'CC0' || !AC[k].source_page_url);
    const clapIds = ['clap_1', 'clap_2', 'clap_3', 'clap_4'];
    const newNeeded = [...clapIds, 'roar_angry', 'roar_angry_2', 'heartbeat_loop', 'dark_rumble', 'knock_wood', 'temple_bell', 'sob_cry', 'wood_stress_1', 'paper_rustle', 'gasp_breath', 'step_concrete_1'];
    check('audio.cc0_credits_and_24_new_real_clips', audKeys.length === 55 && badAud.length === 0 && newNeeded.every(k => audKeys.includes(k)), { count: audKeys.length, badAud });
    check('audio.all_55_clips_decoded_into_webaudio_buffers', ctx.audio.buffers.size === audKeys.length && clapIds.every(k => ctx.audio.buffers.has(k)), { decoded: ctx.audio.buffers.size, total: audKeys.length });

    // Real clap triggers CC0 recording instead of synthetic white noise
    P.flashOn = false; g.batterySeconds = 900; g.spareBatteries = 5; g.playTime = 20;
    ctx.audio.clap();
    const lastClap = ctx.audio.playedClipLog.filter(x => x.tag === 'player_clap').slice(-1)[0];
    check('audio.clap_uses_real_cc0_recording', !!lastClap && clapIds.includes(lastClap.id), lastClap);

    // ========== 1. Light pool baseline & room persistent lamps ==========
    let point = 0, spot = 0, amb = 0, ambInt = 0, hemi = 0;
    ctx.scene.traverse(o => {
      if (o.isPointLight) point++;
      else if (o.isSpotLight) spot++;
      else if (o.isAmbientLight) { amb++; ambInt = o.intensity; }
      else if (o.isHemisphereLight) hemi++;
    });
    check('light.fixed_pool_and_ambient_065_unchanged', point === 10 && spot === 3 && amb === 1 && Math.abs(ambInt - 0.65) < 0.001 && hemi === 0, { point, spot, amb, ambInt, hemi });
    const roomLamps = ctx.lamps.filter(l => l.kind === 'room');
    const soundLamps = ctx.lamps.filter(l => l.kind === 'sound');
    const roomSwitchCount = ctx.switches.filter(s => s.roomLamp).length;
    check('lamps.indoor_rooms_persistent_room_lamps_and_switches', roomLamps.length >= 55 && soundLamps.length >= 40 && roomLamps.every(l => !l.roomOn && l.level === 0), { roomLamps: roomLamps.length, soundLamps: soundLamps.length, roomSwitches: roomSwitchCount });
    const groupsWithSwitch = new Set(ctx.switches.filter(s => s.roomLamp).map(s => s.roomLamp.groupKey));
    const groupsTotal = new Set(roomLamps.map(l => l.groupKey));
    check('lamps.every_room_lamp_group_has_wall_switch', groupsWithSwitch.size === groupsTotal.size, { covered: groupsWithSwitch.size, total: groupsTotal.size });

    // ========== 2. Door anti-clipping & volume ratio 5-8x & room fill ==========
    const maxDelta = Math.max(...ctx.doors.map(d => Math.abs(d.openDelta)));
    const leafWallAtOpen = leafWallPenetrations();
    check('doors.all_open_angles_under_90deg_and_no_initial_wall_clip', maxDelta <= Math.PI / 2 + 1e-4 && leafWallAtOpen.hits === 0, { maxDelta: +maxDelta.toFixed(4), penetrations: leafWallAtOpen.hits, badIds: leafWallAtOpen.badIds.slice(0, 8) });

    const ratios = ctx.apartments3.map(a => +a.volumeRatio.toFixed(3));
    check('rooms.all_12_volume_ratios_in_5_to_8x', ratios.every(r => r >= 5.0 && r <= 8.0), { min: Math.min(...ratios), max: Math.max(...ratios), ratios });
    let nonSecretRooms = 0, walkOkRooms = 0, roomsWithCab = 0, piecesSum = 0, normalRoomsForPieces = 0, overlaps = 0;
    for (const apt of ctx.apartments3) {
      for (const r of apt.rooms) {
        if (!r.isSecret) {
          nonSecretRooms++;
          if (apt._computeRoomWalkGrid(r).ok) walkOkRooms++;
          if (ctx.hideCabinets3.some(c => c.aptIndex === apt.aptIndex && c.roomId === r.id)) roomsWithCab++;
          if (r.role !== 'foyer' && !r.isMezz) { normalRoomsForPieces++; piecesSum += (apt._placedFurn.get(r.id) || []).length; }
        }
      }
      for (const other of ctx.apartments3) {
        if (other.aptIndex <= apt.aptIndex || other.side !== apt.side) continue;
        for (const a of apt.rooms) for (const b of other.rooms) {
          if (a.isMezz || b.isMezz || a.isSecret || b.isSecret) continue;
          const ya = a.floorY + (a.isLoftHall ? 5.86 : 2.86), yb = b.floorY + (b.isLoftHall ? 5.86 : 2.86);
          if (Math.min(ya, yb) - Math.max(a.floorY, b.floorY) <= 0.01) continue; // stacked floors do not overlap physically
          if (Math.min(a.u1, b.u1) > Math.max(a.u0, b.u0) + 0.01 && Math.min(a.z1, b.z1) > Math.max(a.z0, b.z0) + 0.01) overlaps++;
        }
      }
    }
    check('rooms.walk_connectivity_hide_cabinets_no_overlap_and_furnished', walkOkRooms === nonSecretRooms && roomsWithCab === nonSecretRooms && overlaps === 0 && (piecesSum / Math.max(1, normalRoomsForPieces)) >= 6, { walkOkRooms, nonSecretRooms, roomsWithCab, overlaps, avgPiecesPerRoom: +(piecesSum / normalRoomsForPieces).toFixed(2) });

    // ========== 3. Room lamp persistent, switch toggling & sound-lamp acceleration ==========
    const sw = ctx.switches.find(s => s.roomLamp && s.roomLamp.groupKey);
    const lamp = sw.roomLamp, room = ctx.apartments3[lamp.aptIndex].rooms.find(r => r.id === lamp.roomId);
    // Turn room off first, record drain with OFF
    ctx.setRoomLampOn(lamp.groupKey, false);
    R.teleport(lamp.pos.x, room.floorY, lamp.pos.z + 0.5); // inside room under lamp
    g.batterySeconds = 900; P.flashOn = false; g.playTime = 60; g.fullDark = false;
    sim(0.3);
    const drainOff = g.lampDrainMultiplier;
    // Turn ON via wall switch toggle API (same one E uses)
    const toggledOn = ctx.toggleRoomLamp(lamp);
    R.atmosphere._updateLamps(1.0, R.atmosphere.time + 1, 0.9); R.atmosphere._assignLights(0.05);
    const levelWhenOn = lamp.level;
    // Stay in room 10s with room lamp ON -> life consumed must exceed real seconds & drain > 1
    const lifeUsed0 = g.lampLifeUsed, pt0 = g.playTime;
    g.step(10);
    const lifeDeltaOn = g.lampLifeUsed - lifeUsed0, realDeltaOn = g.playTime - pt0;
    // Turn OFF via switch -> drain returns to 1 & lamp fades out
    ctx.toggleRoomLamp(lamp);
    for (let i = 0; i < 40; i++) R.atmosphere._updateLamps(0.1, R.atmosphere.time + i * 0.1, 0.9);
    g.step(0.1);
    check('roomlamp.persistent_light_switch_and_life_acceleration', toggledOn === true && levelWhenOn > 0.6 && drainOff === 1 && lifeDeltaOn > realDeltaOn * 1.2 && lamp.roomOn === false && lamp.level < 0.02, { drainOff, levelWhenOn: +levelWhenOn.toFixed(3), lifeDeltaOn: +lifeDeltaOn.toFixed(2), realDeltaOn, drainMulWhenOnReported: +(g.roomLampAccelPerLamp).toFixed(2), levelAfterOff: +lamp.level.toFixed(4) });

    // Room lamp cannot turn on during fullDark (checked in section 5 below after entering fullDark)

    // ========== 4. Clap logic & fullDark BOTH conditions ==========
    // Stand near 1F stairwell lamp; battery 0 & flash OFF but lamp life remaining -> NO fullDark AND clap lights lamps!
    R.teleport(0, 0, 0.95); P.flashOn = false; g.batterySeconds = 0; g.spareBatteries = 0; g.reloadTimer = 0;
    g.setLampLifeUsed(0); g.playTime = 60; g.fullDark = false;
    for (const l of ctx.lamps) { if (l.kind === 'sound') { l.timer = 0; l.level = 0; } }
    sim(2.5);
    const noFullDarkWhenLampAlive = !g.fullDark;
    const litCount = g.clap();
    sim(0.3);
    const soundLevelAfterClap = Math.max(...ctx.lamps.filter(l => l.kind === 'sound' && l.level > 0).map(l => l.level), 0);
    check('clap.lights_sound_lamps_when_flashlight_dead_but_lamp_life_remains', noFullDarkWhenLampAlive && litCount > 0 && soundLevelAfterClap > 0.25, { noFullDarkWhenLampAlive, litCount, soundLevelAfterClap: +soundLevelAfterClap.toFixed(3) });

    // Single clap brightness visibly fades over lit duration (perceptible gradient)
    const lRef = ctx.lamps.filter(l => l.kind === 'sound').sort((a, b) => a.pos.distanceTo(P.pos) - b.pos.distanceTo(P.pos))[0];
    g.clap();
    const levels = [];
    for (let i = 0; i < 10; i++) { R.atmosphere._updateLamps(0.42, R.atmosphere.time + i * 0.42, 0.9); levels.push(+lRef.level.toFixed(3)); }
    let monoDrops = 0; for (let i = 1; i < levels.length; i++) if (levels[i] < levels[i - 1] - 0.02) monoDrops++;
    check('soundlamp.perceptible_dimming_during_single_clap', levels[0] > 0.5 && levels[levels.length - 1] < levels[0] * 0.45, { samples: levels });

    // Battery dead but lamp life NOT exhausted -> never fullDark even at 20 min? Test at playTime=900 (lamp life 50%)
    g.playTime = 900; g.setLampLifeUsed(900); g.batterySeconds = 0; g.spareBatteries = 0; P.flashOn = false;
    sim(3.0);
    const stillNotFullDarkAt15min = !g.fullDark && g.rawLampBrightness > 0.2;
    const rawAt900 = +g.rawLampBrightness.toFixed(3);
    // Lamp life exhausted (playTime 1810) but flashlight STILL has power (600s) -> NOT fullDark
    g.setLampLifeUsed(1810); g.playTime = 1810; g.batterySeconds = 600; g.spareBatteries = 0; P.flashOn = false;
    sim(2.5);
    const notFullDarkIfBatteryHasCharge = !g.fullDark;
    check('fulldark.requires_both_flashlight_dead_and_lamp_life_exhausted', stillNotFullDarkAt15min && notFullDarkIfBatteryHasCharge, { stillNotFullDarkAt15min, notFullDarkIfBatteryHasCharge, rawAt900 });

    // Unlock apartments 0..3 so ritual altars & rooms have space; enter REAL fullDark (battery 0 + lamp life 0)
    for (let i = 0; i < 4; i++) { const ed = ctx.entryDoors3[i]; ed.locked = false; ed.everOpened = true; ed.open = true; }
    // Place player in an unlocked room so ritual altar has visited room candidates
    const apt0 = ctx.apartments3[0];
    const room0 = apt0.rooms.find(r => !r.isSecret && !r.isMezz && r.role !== 'foyer');
    g.roomVisits.set(apt0.aptIndex + ':' + room0.id, { count: 2, firstAt: 0, lastAt: 10 });
    R.teleport(apt0.planToWorldX(room0.freePoint.u), room0.floorY, room0.freePoint.z);
    // Turn one room lamp ON before entering fullDark to verify it gets cut off
    ctx.setRoomLampOn(lamp.groupKey, true); lamp.level = 1;
    g.batterySeconds = 0; g.spareBatteries = 0; P.flashOn = false; g.reloadTimer = 0;
    g.setLampLifeUsed(1805); g.playTime = 1805; g.fullDark = false;
    sim(2.5);
    const enteredRealFullDark = g.fullDark === true;
    const roomLampForcedOff = ctx.roomLamps.every(l => !l.roomOn);
    const roomSwitchBlockedInDark = ctx.toggleRoomLamp(lamp) === false && lamp.roomOn === false;
    const litInFullDark = g.clap();
    sim(10); // simulate 10s more inside fullDark
    const ritualSpawnedInDark = R.anomaly.getActiveRecords().some(r => r.type === 'roomMutation') || R.anomaly.state.roomMutationCount >= 1;
    check('fulldark.enters_on_both_turns_off_room_lamps_no_clap_light_spawns_ritual', enteredRealFullDark && roomLampForcedOff && roomSwitchBlockedInDark && litInFullDark === 0 && g.darkDread > 0.05 && ritualSpawnedInDark, { enteredRealFullDark, roomLampForcedOff, roomSwitchBlockedInDark, litInFullDark, darkDread: +g.darkDread.toFixed(3), ritualSpawnedInDark, ritualCount: R.anomaly.state.roomMutationCount });

    // Exit fullDark with battery
    g.spareBatteries = 1; g.loadBatteryNow(); sim(2.5);
    check('fulldark.exits_cleanly_on_battery_and_cleans_events', !g.fullDark && R.anomaly.getActiveRecords().length === 0, { fullDark: g.fullDark, activeAnomalies: R.anomaly.getActiveRecords().length });

    // ========== 5. Resident horror paintings (initial normal -> unlit horror -> relight reveal -> normal) ==========
    const rp = ctx.roomPaintings3;
    const allNonEmissive = rp.paintings.every(p => p.mat.emissive && p.mat.emissive.getHex() === 0);
    const initiallyNormal = rp.state.initialAllNormal;
    check('paintings.resident_from_start_non_emissive_normal', rp.paintings.length >= 50 && allNonEmissive && initiallyNormal === true, { count: rp.paintings.length, nonEmissive: allNonEmissive, initialAllNormal: initiallyNormal });

    const p0 = rp.paintings[0];
    // Stand 2.5m in front of painting; turn off room lamps & sound lamps & flashlight, look away
    ctx.setRoomLampOn(`room-${p0.aptIndex}-${p0.room.id}`, false);
    for (const l of ctx.roomLamps) l.level = 0;
    for (const l of ctx.lamps) { l.level = 0; if (l.kind === 'sound') l.timer = 0; }
    const nx = Math.sin(p0.group.rotation.y), nz = Math.cos(p0.group.rotation.y);
    R.teleport(p0.pos.x + nx * 2.4, p0.room.floorY, p0.pos.z + nz * 2.4);
    P.flashOn = false; g.batterySeconds = 900; g.spareBatteries = 2; g.fullDark = false;
    // Face AWAY from painting: forward = (-sin yaw, -cos yaw) must equal (+nx, +nz) -> yaw = atan2(-nx, -nz)
    P.yaw = Math.atan2(-nx, -nz); P.pitch = 0; P.updateCamera(0);
    R.clearLightning(); R.atmosphere.nextLightningIn = 1e9;
    p0.horrorHoldTimer = 0; p0.darkSwitched = false; p0.wasLit = false; p0.setSkin('normal'); p0.darkTimer = 0;
    for (let i = 0; i < 25; i++) rp.update(0.1); // 2.5s in dark, out of view
    const skinAfterDark = p0.currentSkin;
    const paintDebug = { skinBeforeDark: 'normal', skinAfterDark, darkTimer: +p0.darkTimer.toFixed(2), litNow: p0.litNow };
    // Now relight directly with flashlight pointed at painting
    P.flashOn = true; g.batterySeconds = 800; R.lookAt(p0.pos.x, p0.pos.y, p0.pos.z); P.update(0.05, false); P.updateFlashlight(0);
    rp.update(0.1);
    const skinOnRelightInstant = p0.currentSkin;
    for (let i = 0; i < 45; i++) { P.updateFlashlight(0.05); rp.update(0.1); }
    const skinAfterRelightHold = p0.currentSkin;
    check('paintings.normal_until_unlit_then_horror_and_relight_delay_restore', skinAfterDark === 'horror' && skinOnRelightInstant === 'horror' && skinAfterRelightHold === 'normal', { ...paintDebug, skinOnRelightInstant, skinAfterRelightHold });

    // ========== 6. Whispers: agitation, sustained non-continuous after clap stops, new roar/peek types ==========
    const w = R.whispers, ws = w.state;
    // Ensure inside apartment 0 room with walls/corners; safe period 0; non-dark normal state
    g.fullDark = false; g.safeUntil = 0; if (g.hide) g.hide.safeUntil = 0; g.phase = 'play';
    P.flashOn = true; g.batterySeconds = 900; g.spareBatteries = 2; // keep playTime monotonically advancing (never rewind debug clock)
    R.teleport(apt0.planToWorldX(room0.freePoint.u), room0.floorY, room0.freePoint.z);
    ws.agitation = 0; ws.cooldownUntil = 0; ws.quietWindowUntil = 0; ws.scheduleTimer = 3; ws.roarCooldownUntil = 0; ws.peekCooldownUntil = 0; ws.burstCooldownUntil = 0;
    const hBefore = w.history.length;
    // Clap 9 times spaced 1.2s apart via real Q-clap entry
    for (let i = 0; i < 9; i++) { g.clap(); sim(1.2); }
    const agAfterClaps = ws.agitation;
    const evDuringClaps = w.history.length - hBefore;
    const markAfterClaps = w.history.length, tStopClap = g.playTime;
    // Stop clapping for 60s -> events must CONTINUE occurring (not one-shot) but never continuously (min natural gap >= 3s)
    sim(60);
    const eventsAfterStopping = w.history.slice(markAfterClaps).filter(e => e.source !== 'debug' && e.source !== 'test').length;
    const typesSeen = new Set(w.history.slice(hBefore).map(e => e.type));
    check('whispers.accumulate_sustained_after_claps_non_continuous', agAfterClaps >= 55 && evDuringClaps >= 1 && eventsAfterStopping >= 4 && ws.minNaturalGap >= 3.0, { agAfterClaps: +agAfterClaps.toFixed(1), evDuringClaps, eventsAfterStopping, minNaturalGap: ws.minNaturalGap, typesSeen: [...typesSeen] });

    // Directly verify roar and corner peek with glowing eyes work
    const roarRec = w.debugSpawn('roar');
    ws.roarCooldownUntil = 0; ws.cooldownUntil = 0;
    let peekRec = null;
    for (let t = 0; t < 6; t++) {
      ws.peekCooldownUntil = 0;
      const r = w.debugSpawn('peek');
      if (r && r.type === 'peek') { peekRec = r; break; }
      sim(0.5);
    }
    let peekActiveVisible = false;
    ctx.scene.traverse(o => {
      if (!o.visible || !o.geometry || o.geometry.type !== 'SphereGeometry' || !o.material || !o.material.isMeshBasicMaterial) return;
      let p = o.parent, chainVis = true;
      while (p) { if (!p.visible) { chainVis = false; break; } p = p.parent; }
      if (chainVis && o.position.z > 0.1) peekActiveVisible = true; // eye glint on face front of visible head group
    });
    check('whispers.roar_and_glowing_eye_peek_events_spawn', roarRec && roarRec.type === 'roar' && peekRec && peekRec.type === 'peek' && peekRec.glowingEyes === true && peekActiveVisible, { roar: roarRec && roarRec.type, peek: peekRec && peekRec.type, peekVisible: peekActiveVisible });
    sim(4.5); // let peek retreat cleanly

    // ========== 7. Caught punishment -> teleported into non-existent maze -> exit door back to building ==========
    // Enter real fullDark (flashlight 0, spare 0, lamp life exhausted) — entity only hunts in darkness punishment
    g.phase = 'play'; g.fullDark = false; g.safeUntil = 0; if (g.hide) g.hide.safeUntil = 0;
    g.spareBatteries = 0; g.batterySeconds = 0; g.reloadTimer = 0; P.flashOn = false; g.setLampLifeUsed(1805);
    // Give player a key to verify keys are preserved through punishment
    const anyKey = [...g.keyItems.keys()].find(k => k.startsWith('key-apt-'));
    g.keysHeld.add(anyKey);
    const keysBefore = [...g.keysHeld].sort().join(',');
    const spareBefore = g.spareBatteries, battBefore = g.batterySeconds;
    R.teleport(0, 0, 2.3);
    sim(1.2); // real fullDark entry via state machine (0.6s debounce)
    const preCatchFullDark = g.fullDark;
    R.entity.giveUp('pre_catch_reset');
    g.safeUntil = 0; if (g.hide) g.hide.safeUntil = 0;
    const startOk = R.entity.startSearch('test_real_catch', { x: 0, y: 0, z: 1.15 });
    let catchSteps = 0;
    for (let i = 0; i < 240 && !(g.punishment && g.punishment.active); i++) { sim(0.05, 0.05); catchSteps++; }
    const inMazeAfterCatch = !!(g.punishment && g.punishment.active) && ctx.backrooms3.contains(P.pos) && Math.abs(P.pos.y - (-66)) < 1.5;
    const catchDebug = { preCatchFullDark, startOk, catchSteps, entityState: R.entity.state.state, entityActive: R.entity.state.active, entPos: [R.entity.pos.x, R.entity.pos.y, R.entity.pos.z].map(v => +v.toFixed(2)), playerPos: [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2)), caughtCount: R.entity.state.caughtCount };
    const keysKept = [...g.keysHeld].sort().join(',') === keysBefore && g.spareBatteries === spareBefore && g.batterySeconds === battBefore;

    // Maze nav reachability from maze start to exit front & NO cross-links to main building / classic backrooms
    const mi = ctx.backrooms3.mazeInfo();
    const navRes = ctx.navGraph.findPath(P.pos, mi.exitFront, { forPlayer: true });
    const isMazeNode = (id) => id.startsWith('MZ_');
    let crossLinks = 0;
    for (const [a, b] of ctx.backroomsNavSpec.links) if (isMazeNode(a) !== isMazeNode(b)) crossLinks++;
    // While player is inside maze/other-space, portal removal guard must refuse to remove portals
    const removedWhileInside = ctx.backrooms3.cleanupPortalsOnDarkExit(false);

    // Escape via real exit door swing open
    R.openDoorById(mi.exitDoorId, true);
    let exitSteps = 0;
    for (let i = 0; i < 120 && g.punishment && g.punishment.active; i++) { sim(0.05, 0.05); exitSteps++; }
    const outOfMaze = !(g.punishment && g.punishment.active) && !ctx.backrooms3.contains(P.pos) && P.pos.y > -1.5;
    const keysKeptAfterExit = [...g.keysHeld].sort().join(',') === keysBefore;
    check('punishment.real_catch_teleports_to_solvable_maze_preserves_keys_and_exit_returns', inMazeAfterCatch && keysKept && navRes.reachable && navRes.points.length >= 5 && crossLinks === 0 && removedWhileInside === 0 && outOfMaze && keysKeptAfterExit, { ...catchDebug, inMazeAfterCatch, keysKept, navReachable: navRes.reachable, navPoints: navRes.points.length, crossLinks, removedWhileInside, outOfMaze, exitSteps, returnPos: [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2)) });

    // ========== 8. Paranormal kitchen door scare never clips walls over its full animation ==========
    for (const d of ctx.doors) d.spoofUntil = 0;
    ws.cooldownUntil = 0;
    const doorEventsBefore = ws.kitchenDoorEvents;
    for (let i = 0; i < 6; i++) {
      for (const d of ctx.doors) d.spoofUntil = 0;
      w.types.kitchenDoor(P.pos, 'test');
      sim(1.2);
    }
    const afterScareWallHits = leafWallPenetrations().hits;
    check('doors.paranormal_door_motion_zero_wall_clipping', afterScareWallHits === 0, { doorEventsTriggered: ws.kitchenDoorEvents - doorEventsBefore, wallHits: afterScareWallHits });

    return { pass: checks.every(c => c.pass), checks };
  });

  // One real WebGL frame render to confirm new geometry/materials compile and render without GL/shader errors
  await page.evaluate(() => { window.__rain.step(0.016, true); });

  for (const c of report.checks) console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.id}${c.pass ? '' : '  ' + JSON.stringify(c.detail)}`);
  const ok = report.pass && pageErrors.length === 0;
  writeFileSync('tests/gameplay13Smoke_result.json', JSON.stringify({ pass: ok, checks: report.checks, pageErrors }, null, 2), 'utf8');
  if (pageErrors.length) console.error('PAGE ERRORS:\n' + pageErrors.join('\n'));
  console.log(ok ? '\nGAMEPLAY13 SMOKE: ALL PASSED' : '\nGAMEPLAY13 SMOKE: FAILED');
  await browser.close();
  process.exit(ok ? 0 : 1);
} catch (err) {
  console.error('SMOKE ERROR:', err && err.stack ? err.stack : err);
  try {
    const partial = await page.evaluate(() => window.__smokeChecks || []);
    for (const c of partial) console.log(`${c.pass ? 'PASS' : 'FAIL'}  ${c.id}  ${JSON.stringify(c.detail)}`);
  } catch (_) {}
  if (pageErrors.length) console.error('PAGE ERRORS:\n' + pageErrors.join('\n'));
  await browser.close();
  process.exit(1);
}
