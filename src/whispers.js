import * as THREE from 'three';
import { makeRng } from './constants3.js';
import { buildEntityModel } from './entityModel.js';
import { doorSweepClear } from './doors.js';

// Clap-driven "disturbance" (恐怖小动静) system:
// - Claps ACCUMULATE agitation (0..100); agitation decays slowly over time so events keep happening AFTER clapping, not once and silent.
// - Non-continuous stochastic scheduler: randomized intervals + mandatory minimum gaps + "false calm" hush windows.
// - Higher agitation unlocks stronger scares: angry roars (real CC0 vocal recordings), head peeking from a wall corner with glowing eyes.
// - Additional micro-disturbances: knocking behind walls/doors, ceiling dragging, surround whispers, doors, drawers, cup traces.
// - All sounds use real recorded CC0 clips with HRTF panning. All figures/materials non-emissive EXCEPT the two tiny eye glints explicitly requested in Issue #13.
export function createWhispers(ctx, opts = {}) {
  const seed = (ctx.gameSeed || 20261225) ^ 0x1f2e3d4c;
  const rng = makeRng(seed);

  const MIN_NATURAL_GAP = 3.4; // hard minimum seconds between any two natural (non-debug) events

  const state = {
    clapChecks: 0, quietCount: 0, eventCount: 0,
    cooldownUntil: 0, lastEventAt: -999, minIntervalObserved: 999, minNaturalGap: 999,
    quietStreak: 0, lastEvent: null, history: [],
    bigEventCount: 0, bigEventAt: 0, bigEventMaxPerRun: 999,
    typeCounts: { footsteps: 0, voice: 0, kitchenDoor: 0, objectTrace: 0, knock: 0, ceilingDrag: 0, surroundWhisper: 0, roar: 0, peek: 0, bigEvent: 0 },
    doorTouchedIds: [], movingSoundCount: 0, propTraceCount: 0, kitchenDoorEvents: 0,
    agitation: 0, clapCombo: 0, lastClapAt: -999,
    scheduleTimer: 5.0, quietWindowUntil: 0, eventsInBurst: 0,
    roarCooldownUntil: 0, peekCooldownUntil: 0, burstCooldownUntil: 0,
    scheduledCount: 0
  };

  const movingSounds = []; // { voice, from:Vector3, to:Vector3, t, dur, tag }
  const timers = [];       // { at, fn, ... }
  const spawnedCups = [];
  let cupGroupShared = null;
  let apparition = null;   // big-event full model
  let peekPool = [];       // reusable head-only peek models { group, head, eyeL, eyeR }
  const activePeeks = [];

  const now = () => (ctx.game ? ctx.game.playTime : 0);

  function schedule(delaySec, fn) { timers.push({ at: now() + delaySec, fn }); }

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
    const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
    const rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
    const l = Math.hypot(dx, dz) || 1;
    const ux = dx / l, uz = dz / l;
    return Math.atan2(ux * rx + uz * rz, ux * fx + uz * fz) * 180 / Math.PI;
  }

  function angleFromViewDeg(pos) {
    const cam = ctx.camera.position;
    const p = ctx.player;
    const vx = pos.x - cam.x, vy = pos.y - cam.y, vz = pos.z - cam.z;
    const l = Math.hypot(vx, vy, vz) || 1e-6;
    const fx = -Math.sin(p.yaw) * Math.cos(p.pitch), fy = Math.sin(p.pitch), fz = -Math.cos(p.yaw) * Math.cos(p.pitch);
    return Math.acos(Math.max(-1, Math.min(1, (vx / l) * fx + (vy / l) * fy + (vz / l) * fz))) * 180 / Math.PI;
  }

  function isFlashLit(pos) {
    const player = ctx.player;
    if (!player.flashOn || (ctx.game && ctx.game.batterySeconds <= 0)) return false;
    const fp = player.flashlight.position;
    const vx = pos.x - fp.x, vy = pos.y - fp.y, vz = pos.z - fp.z;
    const d = Math.hypot(vx, vy, vz);
    if (d > 18 || d < 0.15) return false;
    const fd = player.flashDir;
    if ((vx / d) * fd.x + (vy / d) * fd.y + (vz / d) * fd.z < Math.cos(player.flashlight.angle * 0.9)) return false;
    return !wallLOSBlocked(fp, pos);
  }

  function wallLOSBlocked(a, b) {
    const W = ctx.world;
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(4, Math.ceil(dist / 0.3));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const px = a.x + (b.x - a.x) * t, py = a.y + (b.y - a.y) * t, pz = a.z + (b.z - a.z) * t;
      for (const c of W.queryGrid(W.colGrid, px, pz, 0.04)) {
        if (c && c.enabled !== false && c.tag === 'wall' && px > c.minX + 0.01 && px < c.maxX - 0.01 && pz > c.minZ + 0.01 && pz < c.maxZ - 0.01 && py > c.minY + 0.01 && py < c.maxY - 0.01) return true;
      }
    }
    return false;
  }

  function tagForBearing(deg) {
    const a = Math.abs(deg);
    if (a >= 125) return 'behind';
    if (a <= 40) return 'front';
    return deg < 0 ? 'left' : 'right';
  }

  function recordEvent(rec, opts = {}) {
    const t = now();
    const isNatural = !opts.manual && rec.source !== 'debug' && rec.source !== 'test';
    if (state.lastEventAt > -900 && isNatural) {
      const gap = t - state.lastEventAt;
      if (gap >= 0 && gap < state.minNaturalGap) state.minNaturalGap = +gap.toFixed(3);
      if (gap < 0) state.lastEventAt = t; // defensive: ignore external debug clock rewinds
    }
    state.lastEventAt = t;
    state.eventCount++;
    state.typeCounts[rec.type] = (state.typeCounts[rec.type] || 0) + 1;
    state.lastEvent = { ...rec, at: t, agitation: +state.agitation.toFixed(1), timeText: t.toFixed(2) };
    state.history.push(state.lastEvent);
    if (state.history.length > 120) state.history.shift();
    state.quietStreak = 0;
    if (ctx.fireHook) ctx.fireHook('whisperEvent', state.lastEvent);
    return state.lastEvent;
  }

  // 1. Footsteps approaching or receding (moving 3D source, real recorded footsteps)
  function spawnFootsteps(pos, sourceType = 'clap') {
    const player = ctx.player;
    const approach = rng.chance(0.56);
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
    const clipId = approach ? (rng.chance(0.5) ? 'step_wood_walk' : 'step_concrete_walk') : 'step_far_neighbour';
    const dur = rng.range(5.5, 7.8);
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
    return recordEvent({
      type: 'footsteps', subtype: approach ? 'approaching' : 'receding', clipIds: [clipId], dirTag: tagForBearing(angleDeg), relAngleDeg: +angleDeg.toFixed(1),
      approach, source: sourceType,
      pos: { x: from.x, y: from.y, z: from.z },
      fromPos: { x: from.x, y: from.y, z: from.z }, toPos: { x: to.x, y: to.y, z: to.z },
      voiceStarted: !!voice
    }, { manual: sourceType === 'debug' || sourceType === 'test' });
  }

  // 2. Whistle / breath / laughter / whisper with clear spatial placement
  function spawnVoiceSound(pos, sourceType = 'clap') {
    const player = ctx.player;
    const kinds = [
      { k: 'whistle', clips: ['whistle_happy', 'whistle_02'] },
      { k: 'breath', clips: ['breath_agitated', 'breath_heavy'] },
      { k: 'laugh', clips: ['laugh_evil', 'laugh_woman'] },
      { k: 'whisper', clips: ['whisper_creepy'] },
      { k: 'sob', clips: ['sob_soft', 'sob_cry'] }
    ];
    const kindObj = state.agitation >= 30 && rng.chance(0.18) ? kinds[4] : rng.pick(kinds);
    const clipId = rng.pick(kindObj.clips);
    const closeBoost = Math.min(0.35, state.agitation / 260);
    const placements = [
      { tag: 'behind', label: 'behind_near', phi: Math.PI + rng.range(-0.3, 0.3), dist: rng.range(2.0, 3.2) * (1 - closeBoost), dy: 1.25, refDist: 1.3, vol: 0.85 },
      { tag: 'behind', label: 'behind_far', phi: Math.PI + rng.range(-0.4, 0.4), dist: rng.range(9, 13), dy: 1.2, refDist: 2.4, vol: 0.95 },
      { tag: 'left', label: 'left_close', phi: -rng.range(1.25, 1.65), dist: rng.range(2.4, 3.8) * (1 - closeBoost), dy: 1.25, refDist: 1.5, vol: 0.85 },
      { tag: 'right', label: 'right_close', phi: rng.range(1.25, 1.65), dist: rng.range(2.4, 3.8) * (1 - closeBoost), dy: 1.25, refDist: 1.5, vol: 0.85 },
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
    return recordEvent({
      type: 'voice', subtype: kindObj.k + '_' + pl.label, voiceKind: kindObj.k, placement: pl.label,
      clipIds: [clipId], dirTag: tagForBearing(angleDeg), relAngleDeg: +angleDeg.toFixed(1),
      dist: +pl.dist.toFixed(2), source: sourceType,
      pos: p, voiceStarted: !!voice
    }, { manual: sourceType === 'debug' || sourceType === 'test' });
  }

  // 3. Door opens/closes by itself — STRICT same floor, spoof cooldown, sweep clearance, safe angle, never locked
  function d_isOpen(d) { return d.angle !== undefined ? Math.abs(d.angle) > 0.6 : !!d.open; }

  function spawnKitchenDoor(pos, sourceType = 'clap') {
    const player = ctx.player;
    const t = now();
    const sortByDist = (arr) => arr.slice().sort((a, b) => Math.hypot(a.hx - pos.x, a.hz - pos.z) - Math.hypot(b.hx - pos.x, b.hz - pos.z));
    const baseEligible = (d) => {
      if (!d || d.locked || d.isGate || d.unitGate || d.isCourtyardGate || d.isBackroomsPortal || d.portalBackRef) return false;
      if (!d.id.startsWith('int3-')) return false; // ordinary interior wooden doors only
      if (t < (d.spoofUntil || 0)) return false;
      if (Math.abs(d.hy - player.pos.y) >= 1.2) return false; // same floor ONLY
      const dd = Math.hypot(d.hx - pos.x, d.hz - pos.z);
      return dd >= 1.8 && dd <= 14.5;
    };
    const kitchenPool = sortByDist(ctx.doors.filter(d => baseEligible(d) && d.role === 'kitchen'));
    const innerPool = sortByDist(ctx.doors.filter(d => baseEligible(d)));
    const candidates = [...kitchenPool, ...innerPool.filter(d => d.role !== 'kitchen')];

    let door = null, wantOpen = false;
    for (const cand of candidates.slice(0, 8)) {
      const wOpen = !d_isOpen(cand);
      const targetAngle = wOpen ? (cand.openDelta || cand.mag || 1.45) : 0;
      if (!doorSweepClear(ctx, cand, targetAngle, { checkPlayer: true })) continue;
      door = cand; wantOpen = wOpen; break;
    }
    if (!door) {
      // No sweep-safe door nearby -> substitute a knock or voice instead of forcing a clipping door
      return rng.chance(0.55) ? spawnKnock(pos, sourceType) : spawnVoiceSound(pos, sourceType);
    }

    door.open = wantOpen;
    door.everOpened = true;
    door.targetAngle = wantOpen ? (door.openDelta || door.mag || 1.45) : 0;
    door.autoTimer = 0; door.autoClose = false;
    door.locked = false;
    door.spoofUntil = now() + 7.5;

    const p = { x: door.hx + Math.cos(door.closedRotY) * door.width * 0.4, y: door.hy + 1.1, z: door.hz - Math.sin(door.closedRotY) * door.width * 0.4 };
    const clipId = wantOpen ? (rng.chance(0.6) ? 'door_creak' : 'door_squeak') : 'door_slam_interior';
    ctx.audio.playClip(clipId, { pos: p, volume: wantOpen ? 0.95 : 1.0, refDist: 2.0, maxDist: 40, rolloff: 1.35, reverbSend: 0.6, tag: 'whisper_door', priority: true });

    state.kitchenDoorEvents++;
    state.doorTouchedIds.push(door.id);
    const angleDeg = relAngleDeg(player, p);
    return recordEvent({
      type: 'kitchenDoor', subtype: wantOpen ? 'self_open' : 'self_close',
      isKitchenRoomDoor: door.role === 'kitchen', doorId: door.id, doorLockedAfter: door.locked,
      opened: wantOpen, clipIds: [clipId], dirTag: tagForBearing(angleDeg), relAngleDeg: +angleDeg.toFixed(1),
      pos: p, source: sourceType
    }, { manual: sourceType === 'debug' || sourceType === 'test' });
  }

  // 4. Everyday object traces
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

    if (mode === 'drawer' && drawerIos.length) {
      const io = rng.pick(drawerIos.slice(0, 5));
      const dp = rng.pick(io.drawers);
      const beforeTarget = dp.target;
      dp.target = dp.target > 0.5 ? 0 : 0.58;
      const wp = new THREE.Vector3();
      dp.group.getWorldPosition(wp);
      ctx.audio.playClip('drawer_move', { pos: { x: wp.x, y: wp.y + 0.4, z: wp.z }, volume: 0.9, refDist: 1.8, tag: 'whisper_obj' });
      state.propTraceCount++;
      const angleDeg = relAngleDeg(player, wp);
      return recordEvent({
        type: 'objectTrace', subtype: dp.target > beforeTarget ? 'drawer_self_open' : 'drawer_self_close',
        traceKind: 'drawer', ioId: io.id, clipIds: ['drawer_move'], dirTag: tagForBearing(angleDeg),
        pos: { x: wp.x, y: wp.y + 0.3, z: wp.z }, targetFrac: dp.target, source: sourceType
      }, { manual: sourceType === 'debug' || sourceType === 'test' });
    }
    if (mode === 'cabinet' && cabIos.length) {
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
      }, { manual: sourceType === 'debug' || sourceType === 'test' });
    }

    const surfaceIo = nearIos.filter(io => io.w && io.h && io.h > 0.6 && io.h < 2.1)[0] || nearIos[0] || null;
    if (!surfaceIo) return spawnKnock(pos, sourceType);
    let cx = pos.x + Math.cos(player.yaw) * 3, cy = pos.y + 0.8, cz = pos.z + 3, topY = pos.y + 0.8;
    if (surfaceIo) {
      cx = surfaceIo.cx ?? surfaceIo.root.position.x;
      cz = surfaceIo.cz ?? surfaceIo.root.position.z;
      topY = (surfaceIo.y ?? 0) + (surfaceIo.h || 1.0);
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

    timers.push({ at: now(), cupAnim: { pivot, startY: 0, endY: 1.42, t: 0, dur: 0.38, startSoundDone: false, pos: { x: cx, y: topY + 0.1, z: cz } } });
    state.propTraceCount++;
    const angleDeg = relAngleDeg(player, { x: cx, y: topY, z: cz });
    return recordEvent({
      type: 'objectTrace', subtype: 'cup_tips_over', traceKind: 'cup',
      clipIds: ['cup_saucer'], dirTag: tagForBearing(angleDeg),
      pos: { x: cx, y: topY, z: cz }, cupVisible: true, source: sourceType
    }, { manual: sourceType === 'debug' || sourceType === 'test' });
  }

  // 5. NEW: Knocking from behind walls / on doors / from above — irregular rhythm real wood knocks
  function spawnKnock(pos, sourceType = 'clap') {
    const player = ctx.player;
    const kinds = ['behind_wall', 'door_knock', 'ceiling'];
    const kind = rng.pick(kinds);
    const phi = kind === 'ceiling' ? rng.range(-Math.PI, Math.PI) : rng.pick([Math.PI + rng.range(-0.6, 0.6), rng.range(-1.5, 1.5), -rng.range(1.0, 2.2)]);
    const dist = kind === 'ceiling' ? rng.range(2.0, 3.8) : rng.range(3.2, 7.5);
    const dir = bearingDir(player.yaw, phi);
    const p = {
      x: pos.x + dir.x * dist,
      y: kind === 'ceiling' ? pos.y + 2.75 : pos.y + 1.25,
      z: pos.z + dir.z * dist
    };
    const pattern = rng.pick([
      { clip: 'knock_wood', id: ['knock_wood'] },
      { clip: 'knock_soft', id: ['knock_soft'] },
      { multi: true, offsets: [0, 0.36 + rng.range(-0.05, 0.05), 0.92 + rng.range(-0.1, 0.12)], id: ['knock_single'] },
      { multi: true, offsets: [0, 0.28 + rng.range(-0.04, 0.04)], id: ['knock_single'] }
    ]);
    if (pattern.multi) {
      for (const off of pattern.offsets) {
        schedule(off, () => {
          ctx.audio.playClip('knock_single', { pos: p, volume: 0.85, rate: 0.88 + rng.next() * 0.18, refDist: 1.8, maxDist: 35, rolloff: 1.25, reverbSend: 0.75, tag: 'whisper_knock', priority: true });
        });
      }
    } else {
      ctx.audio.playClip(pattern.clip, { pos: p, volume: 0.9, rate: 0.95 + rng.next() * 0.1, refDist: 1.8, maxDist: 35, rolloff: 1.25, reverbSend: 0.75, tag: 'whisper_knock', priority: true });
    }
    const angleDeg = relAngleDeg(player, p);
    return recordEvent({
      type: 'knock', subtype: kind + '_knock', clipIds: pattern.id, dirTag: tagForBearing(angleDeg), relAngleDeg: +angleDeg.toFixed(1),
      pos: p, source: sourceType
    }, { manual: sourceType === 'debug' || sourceType === 'test' });
  }

  // 6. NEW: Overhead dragging / pacing footsteps directly across the ceiling above the player (moving HRTF source)
  function spawnCeilingDrag(pos, sourceType = 'clap') {
    const player = ctx.player;
    const isSteps = rng.chance(0.45);
    const angle = rng.range(0, Math.PI * 2);
    const dx = Math.cos(angle) * 7, dz = Math.sin(angle) * 7;
    const y = pos.y + 3.05;
    const from = new THREE.Vector3(pos.x - dx * 0.5, y, pos.z - dz * 0.5);
    const to = new THREE.Vector3(pos.x + dx * 0.5, y, pos.z + dz * 0.5);
    const clipId = isSteps ? 'step_far_neighbour' : (rng.chance(0.5) ? 'chair_drag' : 'chair_drag2');
    const dur = isSteps ? 6.5 : 3.2;
    const voice = ctx.audio.playClip(clipId, {
      pos: { x: from.x, y: from.y, z: from.z }, loop: isSteps, volume: 0.95, refDist: 2.4, maxDist: 38, rolloff: 1.15, reverbSend: 0.65,
      fadeIn: 0.2, tag: 'whisper_ceiling', priority: true
    });
    if (voice) {
      if (isSteps) movingSounds.push({ voice, from, to, t: 0, dur, tag: 'ceilingDrag' });
      else {
        // Non-looping chair scrape: move then repeat scrape across ceiling for 2 passes
        movingSounds.push({ voice, from, to, t: 0, dur, tag: 'ceilingDrag' });
        schedule(2.6, () => {
          const v2 = ctx.audio.playClip(clipId, { pos: { x: to.x, y, z: to.z }, volume: 0.85, refDist: 2.4, tag: 'whisper_ceiling2' });
          if (v2) movingSounds.push({ voice: v2, from: to.clone(), to: from.clone(), t: 0, dur: dur * 0.8, tag: 'ceilingDrag' });
        });
      }
      state.movingSoundCount++;
    }
    const angleDeg = relAngleDeg(player, { x: pos.x, y, z: pos.z });
    return recordEvent({
      type: 'ceilingDrag', subtype: isSteps ? 'overhead_steps' : 'overhead_chair_drag', clipIds: [clipId],
      dirTag: tagForBearing(angleDeg), relAngleDeg: +angleDeg.toFixed(1), pos: { x: pos.x, y, z: pos.z }, source: sourceType
    }, { manual: sourceType === 'debug' || sourceType === 'test' });
  }

  // 7. NEW: Two-sided surround whisper + close breath from opposite sides of head
  function spawnSurroundWhisper(pos, sourceType = 'clap') {
    const player = ctx.player;
    const leftDir = bearingDir(player.yaw, -Math.PI / 2 + rng.range(-0.2, 0.2));
    const rightDir = bearingDir(player.yaw, Math.PI / 2 + rng.range(-0.2, 0.2));
    const pL = { x: pos.x + leftDir.x * 1.5, y: pos.y + 1.45, z: pos.z + leftDir.z * 1.5 };
    const pR = { x: pos.x + rightDir.x * 1.4, y: pos.y + 1.42, z: pos.z + rightDir.z * 1.4 };
    ctx.audio.playClip('whisper_creepy', { pos: pL, volume: 0.88, rate: 0.95, refDist: 1.2, maxDist: 20, rolloff: 1.4, reverbSend: 0.45, tag: 'whisper_stereo_l', priority: true });
    schedule(0.48 + rng.next() * 0.25, () => {
      ctx.audio.playClip('breath_agitated', { pos: pR, volume: 0.75, rate: 1.05, refDist: 1.2, maxDist: 20, rolloff: 1.4, reverbSend: 0.4, tag: 'whisper_stereo_r', priority: true });
    });
    schedule(1.15, () => {
      const b = bearingDir(player.yaw, Math.PI);
      ctx.audio.playClip('whisper_creepy', { pos: { x: pos.x + b.x * 0.9, y: pos.y + 1.5, z: pos.z + b.z * 0.9 }, volume: 0.6, rate: 1.12, refDist: 1.0, tag: 'whisper_back_close' });
    });
    return recordEvent({
      type: 'surroundWhisper', subtype: 'stereo_whisper_breath', clipIds: ['whisper_creepy', 'breath_agitated'],
      dirTag: 'surround', relAngleDeg: -90, pos: { x: pL.x, y: pL.y, z: pL.z }, source: sourceType
    }, { manual: sourceType === 'debug' || sourceType === 'test' });
  }

  // 8. NEW: Angry roar from darkness (real human roar recordings) — heavy-tier scare
  function spawnRoar(pos, sourceType = 'clap', isBurst = false) {
    const player = ctx.player;
    const t = now();
    state.roarCooldownUntil = t + (isBurst ? 32 : 24);
    const useSharp = !isBurst && rng.chance(0.3);
    const clipId = useSharp ? 'roar_sharp' : (rng.chance(0.5) ? 'roar_angry' : 'roar_angry_2');
    const phi = Math.PI + rng.range(-1.1, 1.1);
    const dir = bearingDir(player.yaw, phi);
    const dist = isBurst ? 1.8 : rng.range(2.6, 4.6);
    const rp = { x: pos.x + dir.x * dist, y: pos.y + 1.5, z: pos.z + dir.z * dist };

    ctx.audio.playClip(clipId, {
      pos: rp, volume: 1.0, rate: 0.92 + rng.next() * 0.12, refDist: 2.2, maxDist: 55, rolloff: 1.1,
      reverbSend: 0.85, fadeIn: 0.01, tag: 'whisper_roar', priority: true
    });
    ctx.audio.playClip('door_slam_heavy', { pos: { x: rp.x, y: pos.y + 0.3, z: rp.z }, volume: 0.42, rate: 0.62, refDist: 2.5, tag: 'roar_thud' });
    player.shakeTime = Math.max(player.shakeTime || 0, isBurst ? 0.65 : 0.36);

    if (isBurst) {
      // Nearby sound lamps blow out / cut off right after the roar
      for (const l of ctx.lamps) {
        if (l.kind === 'sound' && Math.hypot(l.pos.x - pos.x, l.pos.z - pos.z) < 9) l.timer = 0;
      }
      schedule(1.4, () => {
        ctx.audio.playClip('knock_wood', { pos: { x: pos.x - dir.x * 2, y: pos.y + 1.2, z: pos.z - dir.z * 2 }, volume: 0.95, rate: 0.85, tag: 'roar_after_knock' });
      });
    }

    const angleDeg = relAngleDeg(player, rp);
    return recordEvent({
      type: 'roar', subtype: isBurst ? 'burst_roar' : 'angry_roar', clipIds: [clipId, 'door_slam_heavy'],
      dirTag: tagForBearing(angleDeg), relAngleDeg: +angleDeg.toFixed(1), pos: rp, source: sourceType
    }, { manual: sourceType === 'debug' || sourceType === 'test' });
  }

  // Head-only peek model: skull/hair/face from entityModel + tiny neck collar, non-emissive skin/cloth;
  // ONLY the two tiny eye glints use unlit pale material (explicit Issue #13 "眼睛发光窥视玩家" exemption).
  function getPeekModel(slotIdx) {
    if (peekPool[slotIdx]) return peekPool[slotIdx];
    const m = buildEntityModel(ctx, { tint: 0xffffff });
    const head = m.head;
    // Hide the rectangular hairBack slab on head-only peek model (skull sphere + face give clean rounded hair silhouette)
    for (const ch of head.children.slice()) if (ch.geometry && ch.geometry.type === 'BoxGeometry') ch.visible = false;
    head.position.set(0, 0, 0);
    // Reparent head out of bodyPivot so torso/limbs never poke through walls
    m.bodyPivot.remove(head);
    head.rotation.set(0, 0, 0);
    const group = new THREE.Group();
    group.add(head);
    // Thin short dark neck stub only (NO wide cone/collar — reads naturally from behind a wall corner without looking like a lampshade)
    const neckMat = new THREE.MeshStandardMaterial({ color: 0x262824, roughness: 0.92, emissive: 0x000000 });
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 0.11, 10), neckMat);
    neck.position.set(0, -0.155, -0.01); neck.receiveShadow = true;
    group.add(neck);

    // Glowing eyes (small pale glints on the face plane)
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfff1c2 });
    const eyeGeo = new THREE.SphereGeometry(0.0115, 8, 6);
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat), eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(-0.041, 0.012, 0.146); eyeR.position.set(0.041, 0.012, 0.146);
    head.add(eyeL); head.add(eyeR);

    group.visible = false;
    ctx.scene.add(group);
    const pm = { group, head, eyeL, eyeR };
    peekPool[slotIdx] = pm;
    return pm;
  }

  function findPeekCorner(playerPos) {
    const W = ctx.world;
    const p = playerPos;
    const walls = W.queryGrid(W.colGrid, p.x, p.z, 9.5).filter(c => c && c.enabled !== false && c.tag === 'wall' && (c.maxY - c.minY) >= 2.2);
    const dirs = [{ x: 1, z: 0 }, { x: -1, z: 0 }, { x: 0, z: 1 }, { x: 0, z: -1 }];
    const good = [];
    const eyeFrom = { x: p.x, y: p.y + 1.56, z: p.z };

    const inSolid = (px, pz) => {
      for (const c of walls) {
        if (px > c.minX + 0.01 && px < c.maxX - 0.01 && pz > c.minZ + 0.01 && pz < c.maxZ - 0.01) return true;
      }
      return false;
    };

    for (const c of walls) {
      if (c.minY > p.y + 1.0 || c.maxY < p.y + 1.6) continue;
      if (Math.abs(c.minY - p.y) > 2.2) continue;
      const corners = [[c.minX, c.minZ], [c.minX, c.maxZ], [c.maxX, c.minX], [c.maxX, c.maxZ]];
      for (const [cx, cz] of corners) {
        // Quick radial filter first
        const dCenter = Math.hypot(cx - p.x, cz - p.z);
        if (dCenter < 2.2 || dCenter > 9.8) continue;
        for (const n of dirs) {
          // Head position 0.17m outside the wall face along normal n; body/neck behind wall along -n
          const hx = cx + n.x * 0.18, hz = cz + n.z * 0.18;
          if (inSolid(hx, hz)) continue;
          if (!inSolid(cx - n.x * 0.09, cz - n.z * 0.09)) continue; // normal must point OUT of the wall face
          const gr = W.groundAt(hx, hz, 0.1, p.y + 0.4, 0.9);
          if (gr.y < -500 || Math.abs(gr.y - p.y) > 1.2) continue;
          const headY = gr.y + 1.46;
          const headPos = { x: hx, y: headY, z: hz };
          const ang = angleFromViewDeg(headPos);
          const absAng = Math.abs(ang);
          if (absAng < 34 || absAng > 168) continue;
          // Clear line of sight from player's eyes to the peeking head
          if (wallLOSBlocked(eyeFrom, headPos)) continue;
          const dist = Math.hypot(hx - p.x, hz - p.z);
          // Prefer 3~6m and peripheral 55~120 deg
          const score = (dist >= 2.8 && dist <= 6.5 ? 3 : 1) + (absAng >= 50 && absAng <= 125 ? 2 : 0) - Math.abs(dist - 4.3) * 0.35 + rng.next() * 1.2;
          // Retreat direction: step slightly along wall edge outward (-n moves head toward/into wall) and along wall tangent away from player
          good.push({ headPos, n: { x: n.x, z: n.z }, corner: { x: cx, z: cz }, floorY: gr.y, score });
        }
      }
    }
    if (!good.length) return null;
    good.sort((a, b) => b.score - a.score);
    return good[0];
  }

  function spawnPeek(pos, sourceType = 'clap', isBurst = false) {
    const player = ctx.player;
    const t = now();
    state.peekCooldownUntil = t + (isBurst ? 26 : 20);
    const spot = findPeekCorner(player.pos);
    if (!spot) return spawnRoar(pos, sourceType, false); // fallback to roar if nowhere to peek from (never float in mid-air)

    const pm = getPeekModel(activePeeks.length % 2);
    // Ensure no other active peek uses same model simultaneously
    if (activePeeks.some(a => a.pm === pm)) {
      // Rare overlap: just trigger roar instead of double-allocating
      return spawnRoar(pos, sourceType, false);
    }
    pm.group.visible = true;
    const startPos = new THREE.Vector3(spot.headPos.x - spot.n.x * 0.24, spot.headPos.y, spot.headPos.z - spot.n.z * 0.24);
    const showPos = new THREE.Vector3(spot.headPos.x, spot.headPos.y, spot.headPos.z);
    pm.group.position.copy(startPos);

    // Faint cue sound from the dark corner (subtle cloth rustle / breath) so attentive player notices
    ctx.audio.playClip('wood_stress_3', { pos: spot.headPos, volume: 0.24, rate: 0.7, refDist: 1.5, tag: 'peek_cue' });
    const angleDeg = relAngleDeg(player, spot.headPos);

    const pState = {
      pm, n: spot.n, startPos, showPos, age: 0, durTotal: isBurst ? 3.6 : (2.6 + rng.next() * 1.1),
      phase: 'peek', flashTime: 0, stareTime: 0, retreatSoundPlayed: false,
      cleanup() {
        pm.group.visible = false;
        const i = activePeeks.indexOf(pState);
        if (i >= 0) activePeeks.splice(i, 1);
      }
    };
    activePeeks.push(pState);
    if (isBurst) {
      schedule(0.65, () => {
        if (pState.phase === 'peek') {
          ctx.audio.playClip('roar_sharp', { pos: spot.headPos, volume: 0.85, rate: 0.95, tag: 'peek_roar' });
          player.shakeTime = Math.max(player.shakeTime || 0, 0.5);
        }
      });
    }
    return recordEvent({
      type: 'peek', subtype: isBurst ? 'burst_corner_peek' : 'corner_head_glowing_eyes',
      clipIds: ['wood_stress_3'], dirTag: tagForBearing(angleDeg), relAngleDeg: +angleDeg.toFixed(1),
      pos: { x: spot.headPos.x, y: spot.headPos.y, z: spot.headPos.z }, glowingEyes: true, source: sourceType
    }, { manual: sourceType === 'debug' || sourceType === 'test' });
  }

  function updatePeeks(dt) {
    for (let i = activePeeks.length - 1; i >= 0; i--) {
      const pk = activePeeks[i];
      pk.age += dt;
      const pm = pk.pm;
      if (pk.phase === 'peek') {
        // Emerge from behind wall corner over ~0.5s with slight hesitant step motion
        const k = Math.min(1, pk.age / 0.5);
        const ease = k * k * (3 - 2 * k);
        pm.group.position.lerpVectors(pk.startPos, pk.showPos, ease);
        const hp = pm.group.position;
        // Face the player & tilt head uncannily
        const dx = ctx.player.pos.x - hp.x, dz = ctx.player.pos.z - hp.z;
        pm.group.rotation.y = Math.atan2(dx, dz);
        pm.head.rotation.z = 0.24 + Math.sin(pk.age * 3.1) * 0.05;
        pm.head.rotation.x = 0.05;

        if (isFlashLit({ x: hp.x, y: hp.y + 0.02, z: hp.z })) pk.flashTime += dt; else pk.flashTime = Math.max(0, pk.flashTime - dt * 0.5);
        if (angleFromViewDeg(hp) < 15) pk.stareTime += dt; else pk.stareTime = Math.max(0, pk.stareTime - dt);
        // Retreat when: flashlight held on it (~0.32s), stared directly at (~1.55s), natural duration over, or player far away
        const distP = hp.distanceTo(ctx.player.pos);
        if (pk.flashTime > 0.32 || pk.stareTime > 1.55 || pk.age >= pk.durTotal || distP > 28) {
          pk.phase = 'retreat'; pk.age = 0;
          pk.retreatDur = pk.flashTime > 0.32 ? 0.22 : 0.42; // bolts back faster if flashlight hits it!
          if (!pk.retreatSoundPlayed) {
            pk.retreatSoundPlayed = true;
            ctx.audio.playClip('gasp_breath', { pos: { x: hp.x, y: hp.y, z: hp.z }, volume: pk.flashTime > 0.32 ? 0.8 : 0.45, rate: pk.flashTime > 0.32 ? 1.2 : 0.95, refDist: 1.4, tag: 'peek_gasp' });
            schedule(0.18, () => {
              ctx.audio.playClip('step_concrete_walk', { pos: { x: pk.startPos.x - pk.n.x * 1.2, y: pk.startPos.y - 1.4, z: pk.startPos.z - pk.n.z * 1.2 }, volume: 0.55, rate: 1.35, tag: 'peek_flee_steps' });
            });
          }
        }
      } else {
        const k = Math.min(1, pk.age / (pk.retreatDur || 0.4));
        pm.group.position.lerpVectors(pk.showPos, pk.startPos, k);
        if (k >= 1) pk.cleanup();
      }
    }
  }

  // Big dramatic burst event (lightning + figure slam) — retained and now reachable via agitation too
  function spawnBigEvent(pos, sourceType = 'clap') {
    state.bigEventCount++;
    state.bigEventAt = now();
    state.burstCooldownUntil = now() + rng.range(38, 55);
    state.cooldownUntil = now() + 6;
    state.quietWindowUntil = now() + rng.range(6, 11);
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

    if (ctx.atmosphere) ctx.atmosphere.triggerLightning(true);
    player.shakeTime = Math.max(player.shakeTime || 0, 0.7);

    if (!apparition) {
      apparition = buildEntityModel(ctx, { tint: 0xffffff });
      ctx.scene.add(apparition.root);
    }
    const stand = (ctx.navGraph && ctx.navGraph.nearestPassablePoint)
      ? ctx.navGraph.nearestPassablePoint(pos.x + fx * 3.8, pos.z + fz * 3.8, pos.y, 0.25)
      : null;
    const sx = stand ? stand.x : (pos.x + fx * 3.5), sz = stand ? stand.z : (pos.z + fz * 3.5);
    const sy = ctx.world.groundAt(sx, sz, 0.2, pos.y + 0.5, 0.6).y;
    apparition.root.position.set(sx, sy > -500 ? sy : pos.y, sz);
    apparition.root.rotation.y = Math.atan2(pos.x - sx, pos.z - sz);
    apparition.root.visible = true;
    apparition.animate(0, 0, 'chase');

    schedule(1.25, () => {
      if (apparition) apparition.root.visible = false;
      for (const l of ctx.lamps) {
        if (l.kind === 'sound' && Math.hypot(l.pos.x - pos.x, l.pos.z - pos.z) < 10) l.timer = 0;
      }
    });

    return recordEvent({
      type: 'bigEvent', subtype: 'lightning_figure_slam',
      clipIds: ['door_slam_heavy', 'metal_hit', 'metal_multi', 'whisper_four', 'laugh_woman'],
      dirTag: 'surround', pos: { x: sx, y: sy, z: sz }, figureRevealed: true, source: sourceType
    }, { manual: sourceType === 'debug' || sourceType === 'test' });
  }

  function isBigMoment(sourceType) {
    const g = ctx.game, t = now();
    if (!g || t < state.burstCooldownUntil) return false;
    if (sourceType !== 'clap') return false;
    // High accumulated agitation -> outburst (works in normal exploration too, not only 38s full dark!)
    if (state.agitation >= 82) return true;
    if (g.fullDark && g.fullDarkHoldTime > 38 && state.quietStreak >= 2 && state.agitation >= 35) return true;
    return false;
  }

  // Burst outburst picker at extreme agitation: roar+blackout, peek+screech, or lightning slam figure
  function spawnTier4Burst(sourceType) {
    const p = ctx.player.pos;
    const roll = rng.next();
    let rec;
    if (roll < 0.38) {
      rec = spawnRoar(p, sourceType, true);
      state.burstCooldownUntil = now() + rng.range(36, 50);
      state.quietWindowUntil = now() + rng.range(6, 10);
      state.cooldownUntil = now() + 6;
      state.bigEventCount++; state.bigEventAt = now();
    } else if (roll < 0.78) {
      rec = spawnPeek(p, sourceType, true);
      state.burstCooldownUntil = now() + rng.range(36, 50);
      state.quietWindowUntil = now() + rng.range(5, 9);
      state.cooldownUntil = now() + 6;
      state.bigEventCount++; state.bigEventAt = now();
    } else {
      rec = spawnBigEvent(p, sourceType); // already increments bigEventCount & burstCooldownUntil
    }
    // Post-outburst breather: drop some agitation and enforce hush so peak moments land with contrast
    state.agitation = Math.max(28, state.agitation - 26);
    state.quietStreak = 0;
    return rec;
  }

  // Tiered weighted choice ("拍得越多越明显": agitation gates heavy tiers & weights heavy scares higher)
  function doSpawn(sourceType = 'clap') {
    const p = ctx.player.pos;
    const t = now(), ag = state.agitation;
    const entries = [];
    const add = (w, fn, typeKey) => { if (w > 0) entries.push({ w, fn, typeKey }); };

    add(22, () => spawnFootsteps(p, sourceType), 'footsteps');
    add(18, () => spawnVoiceSound(p, sourceType), 'voice');
    add(16, () => spawnKnock(p, sourceType), 'knock');
    add(13, () => spawnObjectTrace(p, sourceType), 'objectTrace');
    if (ag >= 26 || sourceType === 'detector') {
      add(15, () => spawnKitchenDoor(p, sourceType), 'kitchenDoor');
      add(11, () => spawnCeilingDrag(p, sourceType), 'ceilingDrag');
      add(9, () => spawnSurroundWhisper(p, sourceType), 'surroundWhisper');
    }
    if (ag >= 54) {
      if (t >= state.roarCooldownUntil) add(12 + (ag - 54) * 0.45, () => spawnRoar(p, sourceType, false), 'roar');
      if (t >= state.peekCooldownUntil) add(15 + (ag - 54) * 0.5, () => spawnPeek(p, sourceType, false), 'peek');
    }
    if (!entries.length) return spawnFootsteps(p, sourceType);
    let total = 0; for (const e of entries) total += e.w;
    let r = rng.range(0, total);
    for (const e of entries) { r -= e.w; if (r <= 0) return e.fn(); }
    return entries[entries.length - 1].fn();
  }

  // Public disturb entry (compatible with detector & direct callers)
  function disturb(pos, sourceType = 'clap', forceChance = null) {
    const g = ctx.game;
    if (!g || g.escaped) return null;
    state.clapChecks++;
    const t = now();
    if (g.phase === 'finale') return null;

    // Enforce cooldown & natural minimum spacing FIRST for all natural triggers (including bursts) so scares NEVER fire continuously.
    if (t < state.cooldownUntil) { state.quietCount++; state.quietStreak++; return null; }
    if (t - state.lastEventAt < MIN_NATURAL_GAP && forceChance === null) { state.quietCount++; return null; }

    if (sourceType === 'clap' && isBigMoment(sourceType) && forceChance === null) {
      state.cooldownUntil = t + 5.5;
      state.scheduleTimer = Math.max(state.scheduleTimer, 5.0);
      return spawnTier4Burst(sourceType);
    }

    const pTrigger = forceChance !== null ? forceChance : (sourceType === 'detector' ? 0.85 : Math.min(0.8, 0.4 + state.agitation * 0.0038));
    if (rng.next() >= pTrigger) {
      state.quietCount++;
      state.quietStreak++;
      state.cooldownUntil = t + 1.1;
      return null;
    }
    const cd = sourceType === 'detector' ? rng.range(3.0, 4.5) : rng.range(3.6, 5.8);
    state.cooldownUntil = t + cd;
    state.scheduleTimer = Math.max(state.scheduleTimer, cd * 0.9);
    return doSpawn(sourceType);
  }

  // Hook: each clap accumulates agitation + attempts an immediate disturb + starts background rhythm
  ctx.hooks.clap.push((pos, strength) => {
    const g = ctx.game;
    if (!g || g.escaped || g.phase === 'finale') return;
    const t = now();
    const rapid = (t - state.lastClapAt) < 1.25;
    state.clapCombo = rapid ? Math.min(10, state.clapCombo + 1) : 0;
    const inc = 13 + state.clapCombo * 1.4 + (g.fullDark ? 4 : 0);
    state.agitation = Math.min(100, state.agitation + inc);
    state.lastClapAt = t;
    state.quietStreak = 0;
    // If quiet window was scheduled from an old lull, clapping again breaks the calm
    if (state.quietWindowUntil > t) state.quietWindowUntil = t + rng.range(2.5, 4.5);
    disturb(pos, 'clap');
    state.scheduleTimer = Math.min(state.scheduleTimer, rng.range(3.8, 6.2));
  });

  function schedulerTick(dt) {
    const g = ctx.game;
    if (!g || g.escaped || g.phase === 'finale') return;
    const t = now();

    // Agitation decay: slow normally (sustains scares after clapping stops), faster when hiding & holding breath or in safety period
    const safe = ((g.hide && g.hide.safeUntil) || 0) > t || (g.safeUntil || 0) > t;
    let decay = 1.55;
    if (g.hide && g.hide.inCabinet && g.hide.holdBreath) decay = 4.6;
    if (safe) decay = 14.0;
    state.agitation = Math.max(0, state.agitation - decay * dt);

    if (safe || state.agitation < 16) return;

    state.scheduleTimer -= dt;
    if (state.scheduleTimer > 0) return;

    // False-calm window active -> stay quiet until window ends (never fire inside it)
    if (t < state.quietWindowUntil) {
      state.scheduleTimer = (state.quietWindowUntil - t) + rng.range(0.4, 1.4);
      return;
    }
    // Enforce minimum spacing & cooldowns (never continuous)
    const sinceLast = t - state.lastEventAt;
    const minNeeded = Math.max(MIN_NATURAL_GAP, MIN_NATURAL_GAP + 0.2);
    if (sinceLast < minNeeded || t < state.cooldownUntil) {
      const wait = Math.max(minNeeded - sinceLast, state.cooldownUntil - t) + rng.range(0.3, 1.2);
      state.scheduleTimer = Math.max(0.5, wait);
      return;
    }

    // Fire a scheduled micro/heavy scare!
    state.scheduledCount++;
    let rec = null;
    if (state.agitation >= 84 && t >= state.burstCooldownUntil && rng.chance(0.55)) {
      rec = spawnTier4Burst('agitation');
    } else {
      rec = doSpawn('agitation');
    }
    void rec;

    // Schedule NEXT event: shorter at higher agitation, but always spaced with randomized intervals
    const norm = Math.max(0, Math.min(1, (state.agitation - 16) / 84));
    const baseGap = 12.5 - norm * 8.0; // ~12.5s at low agitation -> ~4.5s at max agitation
    const nextGap = Math.max(MIN_NATURAL_GAP + rng.range(0, 1.2), baseGap * rng.range(0.72, 1.42));
    state.eventsInBurst++;
    if (state.eventsInBurst >= 2 && rng.chance(0.42)) {
      // Insert a dramatic "false calm" hush window after 2-3 scares
      const hush = nextGap + rng.range(3.5, 8.0);
      state.quietWindowUntil = t + hush;
      state.eventsInBurst = 0;
      state.scheduleTimer = hush + rng.range(0.4, 1.5);
    } else {
      state.scheduleTimer = nextGap;
    }
    state.cooldownUntil = Math.max(state.cooldownUntil, t + MIN_NATURAL_GAP);
  }

  const api = {
    state, history: state.history,
    types: { footsteps: spawnFootsteps, voice: spawnVoiceSound, kitchenDoor: spawnKitchenDoor, objectTrace: spawnObjectTrace, bigEvent: spawnBigEvent, knock: spawnKnock, ceilingDrag: spawnCeilingDrag, surroundWhisper: spawnSurroundWhisper, roar: spawnRoar, peek: spawnPeek },
    disturb,

    forceBigMomentReady() {
      const g = ctx.game;
      g.fullDark = true; g.fullDarkHoldTime = 45; g.fullDarkTotalTime = Math.max(g.fullDarkTotalTime, 200);
      if (g.unlockedRooms.size < 3) for (let i = 0; i < 3; i++) g.unlockedRooms.add(i);
      state.quietStreak = 3;
      state.cooldownUntil = 0;
      state.lastEventAt = -999;
      state.burstCooldownUntil = 0;
      state.agitation = 92;
    },

    update(dt) {
      const t = now();
      schedulerTick(dt);
      updatePeeks(dt);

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
      // Moving sound sources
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
      const map = api.types;
      if (map[type]) return map[type](p, 'debug');
      return null;
    }
  };

  ctx.whispers3 = api;
  return api;
}
