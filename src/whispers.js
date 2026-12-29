import * as THREE from 'three';
import { makeRng } from './constants3.js';
import { buildEntityModel } from './entityModel.js';

// Round 4 Module 2: Clap-triggered "disturbance" micro-events using REAL recorded CC0 audio + HRTF directionality.
export function createWhispers(ctx, opts = {}) {
  const seed = (ctx.gameSeed || 20261225) ^ 0x1f2e3d4c;
  const rng = makeRng(seed);

  const state = {
    clapChecks: 0, quietCount: 0, eventCount: 0,
    cooldownUntil: 0, lastEventAt: -999, minIntervalObserved: 999,
    quietStreak: 0, lastEvent: null, history: [],
    bigEventCount: 0, bigEventAt: 0, bigEventMaxPerRun: 1,
    typeCounts: { footsteps: 0, voice: 0, kitchenDoor: 0, objectTrace: 0 },
    doorTouchedIds: [], movingSoundCount: 0, propTraceCount: 0, kitchenDoorEvents: 0
  };

  const movingSounds = []; // { voice, from:Vector3, to:Vector3, t, dur, tag }
  const timers = [];       // { at, fn }
  const spawnedCups = [];
  let cupGroupShared = null;
  let apparition = null;   // big-event model

  const now = () => (ctx.game ? ctx.game.playTime : 0);

  function schedule(delaySec, fn) { timers.push({ at: now() + delaySec, fn }); }

  // Compute world direction for a relative bearing phi (0 = camera forward, + = right, PI = behind)
  function bearingDir(yaw, phi) {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const c = Math.cos(phi), s = Math.sin(phi);
    const x = fx * c + rx * s, z = fz * c + rz * s;
    const l = Math.hypot(x, z) || 1;
    return { x: x / l, z: z / l };
  }

  function relAngleDeg(player, pos) {
    const dx = pos.x - player.pos.x, dz = pos.z - player.pos.z;
    const phi = Math.atan2(dx, dz); // not used
    void phi;
    const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
    const rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
    const l = Math.hypot(dx, dz) || 1;
    const ux = dx / l, uz = dz / l;
    const dotF = ux * fx + uz * fz;
    const dotR = ux * rx + uz * rz;
    return Math.atan2(dotR, dotF) * 180 / Math.PI; // -180..180, 0 = front, +-180 = behind
  }

  function tagForBearing(deg) {
    const a = Math.abs(deg);
    if (a >= 125) return 'behind';
    if (a <= 40) return 'front';
    return deg < 0 ? 'left' : 'right';
  }

  function recordEvent(rec) {
    const t = now();
    if (state.lastEventAt > -900) {
      const gap = t - state.lastEventAt;
      if (gap < state.minIntervalObserved) state.minIntervalObserved = gap;
    }
    state.lastEventAt = t;
    state.eventCount++;
    state.lastEvent = { ...rec, at: t, timeText: t.toFixed(2) };
    state.history.push(state.lastEvent);
    if (state.history.length > 120) state.history.shift();
    state.quietStreak = 0;
    if (ctx.fireHook) ctx.fireHook('whisperEvent', state.lastEvent);
    return state.lastEvent;
  }

  // 1. Footsteps approaching or receding (moving 3D source, real recorded footsteps)
  function spawnFootsteps(pos, sourceType = 'clap') {
    const player = ctx.player;
    const approach = rng.chance(0.56); // 由远及近 slightly more common -> tension
    // Footsteps come from behind (38%), front (32%) or left/right (30%)
    const r = rng.next();
    let basePhi;
    if (r < 0.38) basePhi = Math.PI + rng.range(-0.45, 0.45);
    else if (r < 0.7) basePhi = rng.range(-0.55, 0.55);
    else basePhi = (rng.chance(0.5) ? -1 : 1) * rng.range(1.05, 1.6);
    const dir = bearingDir(player.yaw, basePhi);
    const farDist = rng.range(10.5, 14.0), nearDist = rng.range(2.9, 3.8);
    const d0 = approach ? farDist : nearDist, d1 = approach ? nearDist : farDist;
    const from = new THREE.Vector3(pos.x + dir.x * d0, pos.y + 0.4, pos.z + dir.z * d0);
    const to = new THREE.Vector3(pos.x + dir.x * d1, pos.y + 0.4, pos.z + dir.z * d1);
    const clips = ['step_wood_walk', 'step_concrete_walk', 'step_far_neighbour'];
    const clipId = approach ? (rng.chance(0.5) ? 'step_wood_walk' : 'step_concrete_walk') : 'step_far_neighbour';
    void clips;
    const dur = rng.range(6.2, 8.4);
    const voice = ctx.audio.playClip(clipId, {
      pos: { x: from.x, y: from.y, z: from.z }, loop: true,
      volume: approach ? 0.85 : 0.72, refDist: 1.9, maxDist: 40, rolloff: 1.55,
      reverbSend: 0.55, fadeIn: 0.35, tag: 'whisper_footsteps', priority: true
    });
    if (voice) {
      movingSounds.push({ voice, from, to, t: 0, dur, tag: 'footsteps' });
      state.movingSoundCount++;
    }
    const angleDeg = relAngleDeg(player, from);
    const subtype = approach ? 'approaching' : 'receding';
    return recordEvent({
      type: 'footsteps', subtype, clipIds: [clipId], dirTag: tagForBearing(angleDeg), relAngleDeg: +angleDeg.toFixed(1),
      approach, source: sourceType,
      pos: { x: from.x, y: from.y, z: from.z },
      fromPos: { x: from.x, y: from.y, z: from.z }, toPos: { x: to.x, y: to.y, z: to.z },
      voiceStarted: !!voice
    });
  }

  // 2. Whistle / breath / laughter with clear spatial placement (behind, side, far, above)
  function spawnVoiceSound(pos, sourceType = 'clap') {
    const player = ctx.player;
    const kinds = [
      { k: 'whistle', clips: ['whistle_happy', 'whistle_02'] },
      { k: 'breath', clips: ['breath_agitated', 'breath_heavy'] },
      { k: 'laugh', clips: ['laugh_evil', 'laugh_woman'] },
      { k: 'whisper', clips: ['whisper_creepy'] }
    ];
    const kindObj = rng.pick(kinds);
    const clipId = rng.pick(kindObj.clips);
    const placements = [
      { tag: 'behind', label: 'behind_near', phi: Math.PI + rng.range(-0.3, 0.3), dist: rng.range(2.3, 3.4), dy: 1.25, refDist: 1.3, vol: 0.85 },
      { tag: 'behind', label: 'behind_far', phi: Math.PI + rng.range(-0.4, 0.4), dist: rng.range(9, 13), dy: 1.2, refDist: 2.4, vol: 0.95 },
      { tag: 'left', label: 'left_close', phi: -rng.range(1.25, 1.65), dist: rng.range(2.8, 4.2), dy: 1.25, refDist: 1.5, vol: 0.85 },
      { tag: 'right', label: 'right_close', phi: rng.range(1.25, 1.65), dist: rng.range(2.8, 4.2), dy: 1.25, refDist: 1.5, vol: 0.85 },
      { tag: 'front', label: 'above_stairs', phi: rng.range(-0.4, 0.4), dist: rng.range(4.0, 6.0), dy: 3.1, refDist: 2.0, vol: 0.85 }
    ];
    const pl = rng.pick(placements);
    const dir = bearingDir(player.yaw, pl.phi);
    const p = { x: pos.x + dir.x * pl.dist, y: pos.y + pl.dy, z: pos.z + dir.z * pl.dist };
    const voice = ctx.audio.playClip(clipId, {
      pos: p, volume: pl.vol, refDist: pl.refDist, maxDist: 42, rolloff: 1.35,
      reverbSend: 0.6, tag: 'whisper_voice', priority: true
    });
    const angleDeg = relAngleDeg(player, p);
    const subtype = kindObj.k + '_' + pl.label;
    // For behind_near tag bearing tag explicitly by computed angle
    return recordEvent({
      type: 'voice', subtype, voiceKind: kindObj.k, placement: pl.label,
      clipIds: [clipId], dirTag: tagForBearing(angleDeg), relAngleDeg: +angleDeg.toFixed(1),
      dist: +pl.dist.toFixed(2), source: sourceType,
      pos: p, voiceStarted: !!voice
    });
  }

  // 3. Kitchen door opens or closes by itself (real door object; NEVER locks, NEVER blocks permanently)
  function spawnKitchenDoor(pos, sourceType = 'clap') {
    const player = ctx.player;
    let kitchenDoors = ctx.doors.filter(d => d.role === 'kitchen' && !d.locked);
    const sortByDist = (arr) => arr.slice().sort((a, b) => Math.hypot(a.hx - pos.x, a.hz - pos.z, (a.hy - pos.y) * 2) - Math.hypot(b.hx - pos.x, b.hz - pos.z, (b.hy - pos.y) * 2));
    let pool = sortByDist(kitchenDoors).filter(d => {
      const dd = Math.hypot(d.hx - pos.x, d.hz - pos.z);
      return dd >= 1.6 && dd <= 16 && Math.abs(d.hy - player.pos.y) < 3.5;
    });
    let door = pool[0];
    let isKitchen = true;
    if (!door) {
      // Fallback to nearest unlocked interior wooden door on player's floor (never entry/security doors)
      const inner = ctx.doors.filter(d => !d.locked && !d.isGate && !d.unitGate && !d.isCourtyardGate && d.aptIndex !== null && d.aptIndex !== undefined && d.id.startsWith('int3-') && Math.abs(d.hy - player.pos.y) < 1.2);
      const near = sortByDist(inner).filter(d => Math.hypot(d.hx - pos.x, d.hz - pos.z) >= 2.0 && Math.hypot(d.hx - pos.x, d.hz - pos.z) <= 14);
      door = near[0] || sortByDist(kitchenDoors)[0] || null;
      isKitchen = false;
    }
    if (!door) return spawnVoiceSound(pos, sourceType);

    const wantOpen = !d_isOpen(door);
    door.open = wantOpen;
    door.targetAngle = wantOpen ? (door.openDelta || door.mag || 1.5) : 0;
    door.autoTimer = 0; door.autoClose = false;
    door.locked = false; // hard guarantee: never lock a door from a scare
    door.spoofUntil = now() + 3.0;

    const p = { x: door.hx + Math.cos(door.closedRotY) * door.width * 0.4, y: door.hy + 1.1, z: door.hz - Math.sin(door.closedRotY) * door.width * 0.4 };
    const clipId = wantOpen ? (rng.chance(0.6) ? 'door_creak' : 'door_squeak') : 'door_slam_interior';
    ctx.audio.playClip(clipId, { pos: p, volume: wantOpen ? 0.95 : 1.0, refDist: 2.0, maxDist: 40, rolloff: 1.35, reverbSend: 0.6, tag: 'whisper_door', priority: true });
    // Also original wooden creak engine accent (consistent timbre with world doors)
    if (ctx.audio.woodCreak) ctx.audio.woodCreak(new THREE.Vector3(p.x, p.y, p.z), wantOpen);

    state.kitchenDoorEvents++;
    state.doorTouchedIds.push(door.id);
    const angleDeg = relAngleDeg(player, p);
    return recordEvent({
      type: 'kitchenDoor', subtype: wantOpen ? 'self_open' : 'self_close',
      isKitchenRoomDoor: isKitchen, doorId: door.id, doorLockedAfter: door.locked,
      opened: wantOpen, clipIds: [clipId], dirTag: tagForBearing(angleDeg), relAngleDeg: +angleDeg.toFixed(1),
      pos: p, source: sourceType
    });
  }

  function d_isOpen(d) { return d.angle !== undefined ? Math.abs(d.angle) > 0.6 : !!d.open; }

  // 4. Everyday object traces: drawer slides open, cabinet door ajar, porcelain cup tips over (persists)
  function spawnObjectTrace(pos, sourceType = 'clap') {
    const player = ctx.player;
    const nearIos = ctx.interact.objects.filter(io => {
      if (!io || !io.root || io.kind === 'hideCabinet') return false;
      const ix = io.cx ?? io.root.position.x, iy = io.y ?? 0, iz = io.cz ?? io.root.position.z;
      const d = Math.hypot(ix - pos.x, iz - pos.z);
      return d >= 2.2 && d <= 11.0 && Math.abs(iy - player.pos.y) < 1.5 && Math.abs(io.y - pos.y) < 2.2;
    });
    const drawerIos = nearIos.filter(io => io.kind === 'drawers' && io.drawers && io.drawers.length);
    const cabIos = nearIos.filter(io => (io.kind === 'wood' || io.kind === 'wardrobe' || io.kind === 'filing') && io.doors && io.doors.length);

    const mode = (drawerIos.length && cabIos.length) ? rng.pick(['drawer', 'cabinet', 'cup']) : (drawerIos.length ? (rng.chance(0.65) ? 'drawer' : 'cup') : (cabIos.length ? (rng.chance(0.6) ? 'cabinet' : 'cup') : 'cup'));

    if (mode === 'drawer') {
      const io = rng.pick(drawerIos.slice(0, 5));
      const dp = rng.pick(io.drawers);
      const beforeTarget = dp.target;
      dp.target = dp.target > 0.5 ? 0 : 0.58; // opens or closes half-way by itself, stays as a trace
      const wp = new THREE.Vector3();
      dp.group.getWorldPosition(wp);
      ctx.audio.playClip('drawer_move', { pos: { x: wp.x, y: wp.y + 0.4, z: wp.z }, volume: 0.9, refDist: 1.8, tag: 'whisper_obj' });
      state.propTraceCount++;
      const angleDeg = relAngleDeg(player, wp);
      return recordEvent({
        type: 'objectTrace', subtype: dp.target > beforeTarget ? 'drawer_self_open' : 'drawer_self_close',
        traceKind: 'drawer', ioId: io.id, clipIds: ['drawer_move'], dirTag: tagForBearing(angleDeg),
        pos: { x: wp.x, y: wp.y + 0.3, z: wp.z }, targetFrac: dp.target, source: sourceType
      });
    }
    if (mode === 'cabinet') {
      const io = rng.pick(cabIos.slice(0, 5));
      const dp = io.doors[0];
      const beforeTarget = dp.target;
      dp.target = dp.target > 0.5 ? 0 : 0.52;
      const wp = new THREE.Vector3();
      io.root.getWorldPosition(wp);
      ctx.audio.playClip('door_creak', { pos: { x: wp.x, y: wp.y + 1.1, z: wp.z }, volume: 0.85, refDist: 1.8, tag: 'whisper_obj' });
      state.propTraceCount++;
      const angleDeg = relAngleDeg(player, wp);
      return recordEvent({
        type: 'objectTrace', subtype: dp.target > beforeTarget ? 'cabinet_self_open' : 'cabinet_self_close',
        traceKind: 'cabinetDoor', ioId: io.id, clipIds: ['door_creak'], dirTag: tagForBearing(angleDeg),
        pos: { x: wp.x, y: wp.y + 1.1, z: wp.z }, targetFrac: dp.target, source: sourceType
      });
    }

    // Cup tips over on nearby cabinet/drawer surface with clink sound, stays lying on its side
    const surfaceIo = nearIos.filter(io => io.w && io.h && io.h > 0.6 && io.h < 2.1)[0] || nearIos[0] || null;
    let cx = pos.x + Math.cos(player.yaw) * 3, cy = pos.y + 0.8, cz = pos.z + 3, topY = pos.y + 0.8;
    if (surfaceIo) {
      cx = surfaceIo.cx ?? surfaceIo.root.position.x;
      cz = surfaceIo.cz ?? surfaceIo.root.position.z;
      topY = (surfaceIo.y ?? 0) + (surfaceIo.h || 1.0);
      // Place on front-left rim of surface
      cx += Math.cos(surfaceIo.rotY || 0) * ((surfaceIo.w || 0.9) * 0.26) + Math.sin(surfaceIo.rotY || 0) * ((surfaceIo.d || 0.5) * 0.32);
      cz += -Math.sin(surfaceIo.rotY || 0) * ((surfaceIo.w || 0.9) * 0.26) + Math.cos(surfaceIo.rotY || 0) * ((surfaceIo.d || 0.5) * 0.32);
    } else {
      topY = cy; cy = topY;
    }

    if (!cupGroupShared) {
      const cupMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c2, roughness: 0.38, metalness: 0.02 });
      const geoBody = new THREE.CylinderGeometry(0.038, 0.03, 0.085, 14);
      const geoSaucer = new THREE.CylinderGeometry(0.062, 0.05, 0.01, 14);
      cupGroupShared = { cupMat, geoBody, geoSaucer };
    }
    const g = new THREE.Group();
    const cup = new THREE.Mesh(cupGroupShared.geoBody, cupGroupShared.cupMat);
    cup.position.y = 0.05; cup.castShadow = true; cup.receiveShadow = true;
    const saucer = new THREE.Mesh(cupGroupShared.geoSaucer, cupGroupShared.cupMat);
    saucer.position.y = 0.005; saucer.receiveShadow = true;
    const pivot = new THREE.Group();
    pivot.add(cup);
    g.add(saucer); g.add(pivot);
    g.position.set(cx, topY + 0.008, cz);
    g.rotation.y = rng.range(0, Math.PI * 2);
    ctx.scene.add(g);
    spawnedCups.push(g);
    if (spawnedCups.length > 24) { const old = spawnedCups.shift(); ctx.scene.remove(old); }

    const startY = 0, endY = 1.42;
    timers.push({ at: now(), cupAnim: { pivot, startY, endY, t: 0, dur: 0.38, startSoundDone: false, pos: { x: cx, y: topY + 0.1, z: cz } } });

    state.propTraceCount++;
    const angleDeg = relAngleDeg(player, { x: cx, y: topY, z: cz });
    return recordEvent({
      type: 'objectTrace', subtype: 'cup_tips_over', traceKind: 'cup',
      clipIds: ['cup_saucer'], dirTag: tagForBearing(angleDeg),
      pos: { x: cx, y: topY, z: cz }, cupVisible: true, source: sourceType
    });
  }

  // The rare BIG hit — once per run, reserved for key dramatic moments
  function spawnBigEvent(pos, sourceType = 'clap') {
    state.bigEventCount++;
    state.bigEventAt = now();
    state.cooldownUntil = now() + 45; // long silence afterwards
    state.quietStreak = 0;

    const player = ctx.player;
    const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
    const behindPos = { x: pos.x - fx * 1.3, y: pos.y + 1.3, z: pos.z - fz * 1.3 };
    const frontPos = { x: pos.x + fx * 3.4, y: pos.y + 1.4, z: pos.z + fz * 3.4 };
    const sidePos = { x: pos.x + Math.cos(player.yaw) * 2.2, y: pos.y + 1.0, z: pos.z - Math.sin(player.yaw) * 2.2 };

    ctx.audio.playClip('door_slam_heavy', { pos: behindPos, volume: 1.0, refDist: 2.2, maxDist: 45, rolloff: 1.1, reverbSend: 0.8, tag: 'big_door', priority: true });
    ctx.audio.playClip('metal_hit', { pos: sidePos, volume: 0.95, rate: 0.8, refDist: 2.0, tag: 'big_metal', priority: true });
    schedule(0.28, () => {
      ctx.audio.playClip('metal_multi', { pos: frontPos, volume: 0.85, rate: 0.85, tag: 'big_metal2', priority: true });
      ctx.audio.playClip('whisper_four', { pos: frontPos, volume: 0.95, refDist: 2.5, reverbSend: 0.7, tag: 'big_whisper', priority: true });
    });
    schedule(0.85, () => {
      ctx.audio.playClip('laugh_woman', { pos: behindPos, volume: 0.85, rate: 0.9, tag: 'big_laugh', priority: true });
    });

    // Real lightning flash (one of the 3 whitelisted light types!) + reveal a figure in the flash for 1.1s
    if (ctx.atmosphere) ctx.atmosphere.triggerLightning(true);
    player.shakeTime = Math.max(player.shakeTime || 0, 0.7);

    if (!apparition) {
      apparition = buildEntityModel(ctx, { tint: 0xffffff });
      ctx.scene.add(apparition.root);
    }
    // Place figure on a standable spot ~3.6m in front or to front-side (never inside wall)
    const stand = (ctx.navGraph && ctx.navGraph.nearestPassablePoint)
      ? ctx.navGraph.nearestPassablePoint(pos.x + fx * 3.8, pos.z + fz * 3.8, pos.y, 0.25)
      : null;
    const sx = stand ? stand.x : (pos.x + fx * 3.5), sz = stand ? stand.z : (pos.z + fz * 3.5);
    const sy = ctx.world.groundAt(sx, sz, 0.2, pos.y + 0.5, 0.6).y;
    apparition.root.position.set(sx, sy > -500 ? sy : pos.y, sz);
    apparition.root.rotation.y = Math.atan2(pos.x - sx, pos.z - sz); // model forward is +Z -> face player
    apparition.root.visible = true;
    apparition.animate(0, 0, 'chase');

    schedule(1.25, () => {
      if (apparition) apparition.root.visible = false;
      // Kill nearby sound lamps immediately after figure vanishes -> plunge back into dark
      for (const l of ctx.lamps) {
        if (l.kind === 'sound' && Math.hypot(l.pos.x - pos.x, l.pos.z - pos.z) < 10) l.timer = 0;
      }
    });

    return recordEvent({
      type: 'bigEvent', subtype: 'lightning_figure_slam',
      clipIds: ['door_slam_heavy', 'metal_hit', 'metal_multi', 'whisper_four', 'laugh_woman'],
      dirTag: 'surround', pos: { x: sx, y: sy, z: sz }, figureRevealed: true, source: sourceType
    });
  }

  function isBigMoment(sourceType) {
    const g = ctx.game;
    if (!g || state.bigEventCount >= state.bigEventMaxPerRun) return false;
    if (sourceType !== 'clap') return false; // only player's own clap triggers the big clap scare
    if (g.fullDark && g.fullDarkHoldTime > 38 && (g.unlockedRooms.size >= 3 || g.fullDarkTotalTime > 150) && state.quietStreak >= 2) return true;
    return false;
  }

  function doSpawn(sourceType) {
    const g = ctx.game, pos = g ? g.playerPos || (ctx.player && ctx.player.pos) : null;
    const p = ctx.player.pos;
    const r = rng.next();
    if (r < 0.38) return spawnFootsteps(p, sourceType);
    if (r < 0.64) return spawnVoiceSound(p, sourceType);
    if (r < 0.81) return spawnKitchenDoor(p, sourceType);
    return spawnObjectTrace(p, sourceType);
  }

  // Public disturb entry: kind = 'clap' (normal hook) or 'detector' / custom noise
  function disturb(pos, sourceType = 'clap', forceChance = null) {
    const g = ctx.game;
    if (!g || g.escaped) return null;
    state.clapChecks++;
    const t = now();
    if (g.phase === 'finale') return null; // finale has its own scripted horror curve; keep it clean & fair

    if (sourceType === 'clap' && isBigMoment(sourceType)) {
      return spawnBigEvent(pos, sourceType);
    }
    if (t < state.cooldownUntil) { state.quietCount++; state.quietStreak++; return null; }

    const pTrigger = forceChance !== null ? forceChance : (sourceType === 'detector' ? 0.85 : 0.36);
    if (rng.next() >= pTrigger) {
      state.quietCount++;
      state.quietStreak++;
      state.cooldownUntil = t + 0.9; // debounce rapid clap mashing
      return null;
    }
    state.cooldownUntil = t + (sourceType === 'detector' ? rng.range(3.0, 4.5) : rng.range(3.4, 6.2));
    return doSpawn(sourceType);
  }

  // Hook into clap
  ctx.hooks.clap.push((pos, strength) => { disturb(pos, 'clap'); });

  const api = {
    state, history: state.history, types: { footsteps: spawnFootsteps, voice: spawnVoiceSound, kitchenDoor: spawnKitchenDoor, objectTrace: spawnObjectTrace, bigEvent: spawnBigEvent },
    disturb,

    forceBigMomentReady() {
      const g = ctx.game;
      g.fullDark = true; g.fullDarkHoldTime = 45; g.fullDarkTotalTime = Math.max(g.fullDarkTotalTime, 200);
      if (g.unlockedRooms.size < 3) for (let i = 0; i < 3; i++) g.unlockedRooms.add(i);
      state.quietStreak = 3;
      state.cooldownUntil = 0;
    },

    update(dt) {
      const t = now();
      // Timers & cup tipping anims
      for (let i = timers.length - 1; i >= 0; i--) {
        const item = timers[i];
        if (item.cupAnim) {
          const ca = item.cupAnim;
          ca.t += dt;
          if (!ca.startSoundDone) {
            ca.startSoundDone = true;
            if (ctx.audio) ctx.audio.playClip('cup_saucer', { pos: ca.pos, volume: 0.95, refDist: 1.6, tag: 'whisper_cup' });
          }
          const k = Math.min(1, ca.t / ca.dur);
          ca.pivot.rotation.z = ca.startY + (ca.endY - ca.startY) * (k * k);
          if (k >= 1) timers.splice(i, 1);
        } else if (t >= item.at) {
          timers.splice(i, 1);
          try { item.fn(); } catch (e) { console.error('[whispers timer]', e); }
        }
      }
      // Moving footsteps sources
      for (let i = movingSounds.length - 1; i >= 0; i--) {
        const m = movingSounds[i];
        m.t += dt;
        const k = Math.min(1, m.t / m.dur);
        const x = m.from.x + (m.to.x - m.from.x) * k, y = m.from.y + (m.to.y - m.from.y) * k, z = m.from.z + (m.to.z - m.from.z) * k;
        m.voice.setPos({ x, y, z });
        if (k >= 1 || m.voice.stopped) {
          m.voice.stop(0.35);
          movingSounds.splice(i, 1);
        }
      }
    },

    debugSpawn(type) {
      const p = ctx.player.pos;
      if (type === 'footsteps') return spawnFootsteps(p, 'debug');
      if (type === 'voice') return spawnVoiceSound(p, 'debug');
      if (type === 'kitchenDoor') return spawnKitchenDoor(p, 'debug');
      if (type === 'objectTrace') return spawnObjectTrace(p, 'debug');
      if (type === 'bigEvent') return spawnBigEvent(p, 'debug');
      return null;
    }
  };

  ctx.whispers3 = api;
  return api;
}
