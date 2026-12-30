import * as THREE from 'three';
import { makeRng } from './constants3.js';
import { buildEntityModel } from './entityModel.js';
import { pushOutAABB, resolveDynCapsules } from './player.js';
import { resolveDoorCollisions, interactDoor, doorSweepClear } from './doors.js';

export const ENTITY_CHASE_SPEED = 4.6;      // EXACT match to player run speed (player.js stepWalk run speed = 4.6)
export const ENTITY_SEARCH_SPEED = 2.25;
export const ENTITY_DARK_CHASE_SPEED = 4.1; // slightly slower than player 4.6 sprint so sprinting breaks away
const ENTITY_RADIUS = 0.23, ENTITY_HEIGHT = 1.8, ENTITY_STEP_H = 0.45;

export function createEntitySystem(ctx) {
  const rng = makeRng(((ctx.gameSeed || 20261225) ^ 0x33445566) >>> 0);
  const model = buildEntityModel(ctx);
  model.root.visible = false;
  ctx.scene.add(model.root);

  const pos = new THREE.Vector3(0, 0, 0.95);
  const state = {
    state: 'idle', // 'idle' | 'searching' | 'chasing' | 'finaleWait' | 'finaleChase' | 'gaveUp' | 'caught' | 'escaped'
    active: false,
    pos: { x: 0, y: 0, z: 0 },
    speed: 0,
    maxSpeedCap: 4.6,
    searchSessionCount: 0,
    gaveUpCount: 0,
    caughtCount: 0,
    recoverCount: 0, // local repath recoveries (never teleports)
    searchStartedAt: 0,
    searchEndsAt: 0,
    gaveUpAt: 0,
    gaveUpReason: null,
    lastStolenAt: 0,
    chaseStartedAt: 0,
    lastSeenPlayerAt: 0,
    roomsVisited: [],
    targetRoomName: '',
    searchCooldownRemaining: 0,
    pauseTimer: 0, // e.g. pausing in front of hide cabinet listening
    pathLength: 0
  };

  let pathPoints = [], pathIdx = 0, repathTimer = 0, goalPos = new THREE.Vector3();
  let stepAcc = 0, breathAcc = 0, animTime = 0;
  let lingerTimer = 0, searchBudgetTimer = 0;
  let patrolQueue = [];
  let cabinetListen = null; // { io, timer }
  let cabinetSpottedTimer = -1; // when player hid in full view of chaser
  let lastRoomKey = null;
  let stuckTimer = 0, lastStuckCheckPos = new THREE.Vector3(), stuckCheckAcc = 0;
  let actualSpeedEMA = 0;

  // Hooks into game.fullDark via main hook registry
  ctx.hooks.fullDarkEnter.push(() => {
    if (state.state === 'finaleWait' || state.state === 'finaleChase') return;
    state.searchCooldownRemaining = rng.range(9, 14); // first visitor arrives ~10s into full dark
  });
  ctx.hooks.fullDarkExit.push((info) => {
    if (state.state === 'finaleWait' || state.state === 'finaleChase') return;
    if (state.state === 'searching') lingerTimer = 14; // keeps searching briefly after light returns, then leaves
    void info;
  });

  function syncPos() { state.pos.x = pos.x; state.pos.y = pos.y; state.pos.z = pos.z; }

  function hasWallBetween(a, b) {
    const W = ctx.world;
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.5) return false;
    const steps = Math.min(28, Math.max(3, Math.ceil(dist / 0.35)));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const px = a.x + dx * t, py = a.y + dy * t + 1.1, pz = a.z + dz * t;
      for (const c of W.queryGrid(W.colGrid, px, pz, 0.06)) {
        if (c.enabled === false || c.tag !== 'wall') continue;
        if (px > c.minX + 0.01 && px < c.maxX - 0.01 && pz > c.minZ + 0.01 && pz < c.maxZ - 0.01 && py > c.minY && py < c.maxY) return true;
      }
    }
    return false;
  }

  function openNearbyUnlockedDoors() {
    for (const d of ctx.doors) {
      if (d.locked || d.open || d.isBackroomsPortal || d.portalBackRef) continue;
      if (Math.abs(d.hy - pos.y) > 1.2) continue; // same floor only (3.0m story height -> 2.1m used to push doors on half-level landings above/below)
      const ex = d.hx + d.width * Math.cos(d.closedRotY), ez = d.hz - d.width * Math.sin(d.closedRotY);
      const mx = (d.hx + ex) / 2, mz = (d.hz + ez) / 2;
      if (Math.hypot(mx - pos.x, mz - pos.z) < 1.35) {
        if (!doorSweepClear(ctx, d, d.openDelta, { checkPlayer: false })) continue; // never push a leaf into a wall or furniture
        d.open = true;
        d.everOpened = d.everOpened || false;
        if (d.isGate || d.unitGate) d.everOpened = true;
        d.targetAngle = d.openDelta || d.mag || 1.45;
        d.autoTimer = 0;
        d.keepOpen = d.unitGate ? true : false;
        if (ctx.audio) ctx.audio.doorSwing(new THREE.Vector3(d.hx, d.hy + 1, d.hz), true, false);
        // door swing sound from real clip
        ctx.audio.playClip('door_creak', { pos: { x: d.hx, y: d.hy + 1.1, z: d.hz }, volume: 0.7, tag: 'entity_door' });
      }
    }
  }

  function computePathTo(tx, ty, tz, opts = {}) {
    if (!ctx.navGraph) return false;
    const r = ctx.navGraph.findPath({ x: pos.x, y: pos.y, z: pos.z }, { x: tx, y: ty, z: tz }, { forEntity: true, ...opts });
    if (!r || !r.reachable || !r.points.length) { pathPoints = []; pathIdx = 0; state.pathLength = 0; return false; }
    pathPoints = r.points;
    pathIdx = 0;
    goalPos.set(tx, ty, tz);
    state.pathLength = pathPoints.length;
    return true;
  }

  function stepPhysics(dt, targetX, targetZ, speed) {
    const dx = targetX - pos.x, dz = targetZ - pos.z;
    const d = Math.hypot(dx, dz);
    const maxStep = 0.016;
    let rem = Math.min(dt, 0.1);
    let movedTotal = 0;

    while (rem > 1e-6) {
      const h = Math.min(maxStep, rem);
      rem -= h;
      const curDx = targetX - pos.x, curDz = targetZ - pos.z;
      const curD = Math.hypot(curDx, curDz) || 1e-6;
      const stepLen = Math.min(curD, speed * h);
      if (stepLen <= 1e-6) break;
      const ux = curDx / curD, uz = curDz / curD;
      const prevX = pos.x, prevZ = pos.z;
      pos.x += ux * stepLen;
      pos.z += uz * stepLen;

      // Static + dynamic AABB pushout (identical structure to player.stepWalk -> no wall clipping)
      for (let pass = 0; pass < 3; pass++) {
        let any = false;
        const cands = ctx.world.queryGrid(ctx.world.colGrid, pos.x, pos.z, ENTITY_RADIUS + 0.6);
        for (const c of cands) { if (pushOutAABB(pos, ENTITY_RADIUS, ENTITY_HEIGHT, ENTITY_STEP_H, c)) any = true; }
        for (const b of ctx.dynAabbs) { if (b.enabled !== false && pushOutAABB(pos, ENTITY_RADIUS, ENTITY_HEIGHT, ENTITY_STEP_H, b)) any = true; }
        if (!any) break;
      }
      resolveDoorCollisions(ctx.doors, pos, ENTITY_RADIUS, ENTITY_HEIGHT);
      resolveDynCapsules(ctx.dynCapsules, pos, ENTITY_RADIUS, ENTITY_HEIGHT);
      for (const b of ctx.dynAabbs) { if (b.enabled !== false) pushOutAABB(pos, ENTITY_RADIUS, ENTITY_HEIGHT, ENTITY_STEP_H, b); }

      // Vertical ground snap on stairs / floors
      const g = ctx.world.groundAt(pos.x, pos.z, ENTITY_RADIUS, pos.y + 0.2, ENTITY_STEP_H);
      if (g.y > -500) {
        const diffY = g.y - pos.y;
        if (Math.abs(diffY) < 0.55) pos.y += diffY * Math.min(1, h * 26);
      }

      movedTotal += Math.hypot(pos.x - prevX, pos.z - prevZ);
      if (stepLen > 0.001) {
        const targetYaw = Math.atan2(ux, uz); // model forward is +Z
        let dyaw = targetYaw - model.root.rotation.y;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        model.root.rotation.y += dyaw * Math.min(1, h * 10);
      }
    }

    const horizSpeed = movedTotal / Math.max(dt, 1e-6);
    actualSpeedEMA += (horizSpeed - actualSpeedEMA) * Math.min(1, dt * 8);
    state.speed = actualSpeedEMA;
    return { d, moved: movedTotal };
  }

  function followPath(dt, speed) {
    if (!pathPoints.length) return { arrived: true, dGoal: Math.hypot(goalPos.x - pos.x, goalPos.z - pos.z) };
    // Advance waypoint index while close horizontally and on comparable height
    while (pathIdx < pathPoints.length - 1) {
      const wp = pathPoints[pathIdx];
      const hd = Math.hypot(wp.x - pos.x, wp.z - pos.z);
      if (hd < 0.46 && Math.abs(wp.y - pos.y) < 1.3) pathIdx++;
      else break;
    }
    const wp = pathPoints[Math.min(pathIdx, pathPoints.length - 1)];
    // If wp.door is closed unlocked, open it proactively and pause slightly until leaf clears
    if (wp.door && !wp.door.locked && !wp.door.open) {
      interactDoor(ctx, wp.door, pos);
      wp.door.autoTimer = 0;
    }
    const beforeX = pos.x, beforeZ = pos.z;
    stepPhysics(dt, wp.x, wp.z, speed);
    // Final segment goal check
    const dGoal = Math.hypot(goalPos.x - pos.x, goalPos.z - pos.z);
    const dLast = Math.hypot(wp.x - pos.x, wp.z - pos.z);
    const arrived = (pathIdx >= pathPoints.length - 1 && dLast < 0.65) || dGoal < 0.55;

    // Stuck detection -> local repath (NEVER teleport)
    stuckCheckAcc += dt;
    if (stuckCheckAcc >= 0.6) {
      const moved = Math.hypot(pos.x - lastStuckCheckPos.x, pos.z - lastStuckCheckPos.z);
      if (moved < 0.1 && !arrived && dGoal > 1.0) {
        stuckTimer += stuckCheckAcc;
      } else {
        stuckTimer = Math.max(0, stuckTimer - stuckCheckAcc * 0.5);
      }
      lastStuckCheckPos.set(pos.x, 0, pos.z);
      stuckCheckAcc = 0;
      if (stuckTimer > 1.2) {
        stuckTimer = 0;
        state.recoverCount++;
        if (ctx.navGraph) ctx.navGraph.clearCache();
        computePathTo(goalPos.x, goalPos.y, goalPos.z);
      }
    }
    void beforeX; void beforeZ;
    return { arrived, dGoal };
  }

  function spawnAt(x, y, z) {
    pos.set(x, y, z);
    const gr = ctx.world.groundAt(pos.x, pos.z, 0.2, y + 0.5, 0.8);
    if (gr.y > -500) pos.y = gr.y;
    model.root.position.copy(pos);
    model.root.visible = true;
    syncPos();
    lastStuckCheckPos.set(pos.x, 0, pos.z);
    pathPoints = []; pathIdx = 0; stuckTimer = 0;
  }

  function hideEntity() {
    model.root.visible = false;
    state.active = false;
    pathPoints = []; pathIdx = 0;
    cabinetListen = null; cabinetSpottedTimer = -1;
    state.speed = 0; actualSpeedEMA = 0;
  }

  function buildPatrolTargets() {
    const player = ctx.player;
    const loc = ctx.navGraph ? ctx.navGraph.locateRoom(player.pos) : null;
    const targets = [];
    // 1. Player's current room or stairwell position near player
    if (loc && loc.apt && !loc.room.isSecret && !loc.aptIsLocked) {
      const ed = ctx.entryDoors3[loc.apt.aptIndex];
      if (ed && !ed.locked) {
        targets.push({ pos: new THREE.Vector3(loc.room.freePoint ? loc.apt.planToWorldX(loc.room.freePoint.u) : player.pos.x, loc.room.floorY, loc.room.freePoint ? loc.room.freePoint.z : player.pos.z), room: loc.room, apt: loc.apt });
      } else {
        targets.push({ pos: new THREE.Vector3(0, Math.round(player.pos.y / 3) * 3, 1.05), room: null, apt: null });
      }
    } else {
      // Player in stairwell/courtyard or inside backrooms (entity cannot enter backrooms): patrol main-building stair landings
      const baseY = (ctx.backrooms3 && ctx.backrooms3.contains(player.pos)) ? pos.y : player.pos.y;
      const fy = Math.max(0, Math.min(18, Math.round(baseY / 1.5) * 1.5));
      targets.push({ pos: new THREE.Vector3(0, fy, fy % 3 === 0 ? 1.05 : -4.2), room: null, apt: null });
    }

    // 2. Add nearby room hubs in unlocked apartments on player floor or adjacent floor
    const candidates = [];
    for (const apt of ctx.apartments3) {
      const ed = ctx.entryDoors3[apt.aptIndex];
      if (!ed || ed.locked) continue;
      for (const r of apt.rooms) {
        if (r.isSecret || !r.freePoint) continue;
        const d = Math.hypot(apt.planToWorldX(r.freePoint.u) - pos.x, r.z0 - pos.z) + Math.abs(r.floorY - pos.y) * 2;
        if (d < 32) candidates.push({ r, apt, d });
      }
    }
    candidates.sort((a, b) => a.d - b.d);
    for (const c of candidates.slice(0, 5)) {
      if (loc && c.r === loc.room) continue;
      targets.push({
        pos: new THREE.Vector3(c.apt.planToWorldX(c.r.freePoint.u), c.r.floorY, c.r.freePoint.z),
        room: c.r, apt: c.apt
      });
    }
    return targets.slice(0, 4);
  }

  function onEnterEntityRoom() {
    if (!ctx.navGraph) return;
    const loc = ctx.navGraph.locateRoom(pos);
    const rk = (loc && loc.apt) ? (loc.apt.aptIndex + ':' + loc.room.id) : ('other:' + Math.round(pos.x) + ':' + Math.round(pos.z) + ':' + Math.round(pos.y));
    if (rk === lastRoomKey) return;
    lastRoomKey = rk;
    if (loc && loc.apt && !loc.room.isSecret) {
      state.roomsVisited.push(loc.room.name);
      if (state.roomsVisited.length > 40) state.roomsVisited.shift();
      state.targetRoomName = loc.room.name;
      // Steal unfound key in this room!
      if (ctx.keyRelocation3) {
        const rec = ctx.keyRelocation3.onEntityEnterRoom(loc.room, loc.apt, pos);
        if (rec) { state.lastStolenAt = ctx.game ? ctx.game.playTime : 0; }
      }
    }

    // Check hide cabinet in this room: does entity hear player breathing inside?
    const g = ctx.game, h = g && g.hide;
    if (h && h.inCabinet) {
      const cab = ctx.hideMgr.findById(h.cabinetId);
      if (cab && loc && cab.roomId === loc.room.id && Math.abs(cab.y - pos.y) < 1.5) {
        const dCab = Math.hypot(cab.cx - pos.x, cab.cz - pos.z);
        if (dCab < 6.5) {
          if (!h.holdBreath || h.gaspLock || (h.noisyUntil || 0) > g.playTime) {
            // Heard breathing -> rip cabinet open!
            cabinetListen = { io: cab, timer: 1.6, angry: true };
            state.pauseTimer = 1.6;
          } else {
            // Player holding breath -> footsteps stop outside door for a few seconds, then move on
            cabinetListen = { io: cab, timer: 4.2, angry: false };
            state.pauseTimer = 4.2;
            ctx.notify('［C　屏息］', 2.5);
          }
        }
      }
    }
  }

  function giveUp(reason = 'timeout') {
    const g = ctx.game;
    const prevState = state.state;
    hideEntity();
    state.state = 'gaveUp';
    state.gaveUpCount++;
    state.gaveUpAt = g ? g.playTime : 0;
    state.gaveUpReason = reason;
    if (g) {
      state.searchCooldownRemaining = 26 + rng.next() * 12; // next search in 26-38s of dark (sustained pressure)
      if (reason === 'hide_60s') {
        if (g.hide) g.hide.safeUntil = g.playTime + 300;
        g.safeUntil = g.playTime + 300;
        state.searchCooldownRemaining = 300;
      } else if (g.hide && (g.hide.safeUntil || 0) > g.playTime) {
        state.searchCooldownRemaining = (g.hide.safeUntil - g.playTime) + 5;
      }
      if (g.entity) Object.assign(g.entity, state);
    }
    if (ctx.fireHook) ctx.fireHook('entityGaveUp', { reason, prevState, gaveUpCount: state.gaveUpCount });
    return true;
  }

  function onPlayerCaught(kind) {
    const g = ctx.game, player = ctx.player;
    state.caughtCount++;
    state.lastCaughtKind = kind;
    state.lastCaughtAt = g.playTime;
    player.shakeTime = Math.max(player.shakeTime || 0, 0.85);
    flashHurt(0.95);
    if (ctx.audio) {
      ctx.audio.playClip('door_slam_heavy', { pos: { x: player.pos.x, y: player.pos.y + 1.3, z: player.pos.z }, volume: 1.0, refDist: 2.5, rolloff: 1.0, tag: 'caught_slam', priority: true });
      ctx.audio.playClip('laugh_evil', { pos: { x: player.pos.x + 0.4, y: player.pos.y + 1.4, z: player.pos.z + 0.4 }, volume: 0.95, rate: 1.05, tag: 'caught_laugh', priority: true });
    }
    if (kind === 'dark_hide' || kind === 'dark_chase') {
      if (ctx.hideMgr && g.hide && g.hide.inCabinet) ctx.hideMgr.exit('entity_found');
      giveUp('caught_player');
      // Real consequence: dragged into a "non-existent room" maze punishment (keeps all keys & batteries).
      const sentToMaze = ctx.backrooms3 && ctx.backrooms3.startPunishment ? ctx.backrooms3.startPunishment(kind) : false;
      if (sentToMaze) {
        state.searchCooldownRemaining = 55; // entity does not camp stairwell upon return
        ctx.fireHook('entityCaughtPlayer', { kind, caughtCount: state.caughtCount, punishment: 'maze' });
        return;
      }
      // Fallback safety if backrooms unavailable: keep brief escape window
      ctx.notify('［快跑。］', 2.8, true);
      state.searchCooldownRemaining = 45;
      return;
    }
    if (kind === 'finale') {
      // Finale: never dead-end. Entity pauses stunned for 4.5s (trips/staggers back half a step), player keeps all keys & momentum
      state.state = 'finaleChase';
      state.stunUntil = g.playTime + 4.5;
      ctx.notify('［快跑。］', 2.5, true);
      ctx.fireHook('entityCaughtPlayer', { kind, caughtCount: state.caughtCount, stunSeconds: 4.5 });
      return;
    }
  }

  let hurtFlash = 0;
  function flashHurt(v) {
    hurtFlash = Math.max(hurtFlash, v);
    const el = document.getElementById('hurtFlash');
    if (el) el.style.opacity = String(hurtFlash);
  }

  const api = {
    model, state, pos, ENTITY_CHASE_SPEED, ENTITY_SEARCH_SPEED,
    giveUp,
    isActiveNear(p, dist) {
      if (!state.active || !model.root.visible) return false;
      return pos.distanceTo(p) <= dist;
    },

    onNoiseHeard(srcPos, strength = 1, sourceType = 'noise') {
      if (!ctx.game || ctx.game.escaped) return;
      if (state.state === 'finaleWait' || state.state === 'finaleChase' || state.state === 'finaleStun') return;
      if ((ctx.game.hide && ctx.game.hide.safeUntil || 0) > ctx.game.playTime) return;
      if (!state.active || state.state === 'searching') {
        // Heard noise -> investigate source position if reachable!
        if (state.state !== 'searching') {
          if (!ctx.game.fullDark) return; // only roams in full dark or linger
          startSearch('noise_' + sourceType, srcPos);
        }
        goalPos.set(srcPos.x, srcPos.y, srcPos.z);
        computePathTo(srcPos.x, srcPos.y, srcPos.z);
        patrolQueue = [{ pos: new THREE.Vector3(srcPos.x, srcPos.y, srcPos.z), room: null, apt: null }, ...patrolQueue.slice(0, 2)];
      }
    },

    startSearch(reason = 'timer', customStart) {
      const g = ctx.game;
      if (!g || g.escaped || g.phase === 'finale') return false;
      if ((g.hide && g.hide.safeUntil || 0) > g.playTime) return false;

      // Choose a spawn point in stairwell near player floor, at least 7m from player (or customStart for tests)
      let sx, sy, sz;
      if (customStart) { sx = customStart.x; sy = customStart.y; sz = customStart.z; }
      else {
        const fy = Math.max(0, Math.min(5, Math.round(ctx.player.pos.y / 3))) * 3;
        const cands = [
          { x: 0, y: fy, z: 0.95 }, { x: 0, y: fy + 1.5, z: -4.3 },
          { x: 0, y: Math.min(18, fy + 3), z: 0.95 }, { x: 0, y: Math.max(0, fy - 3), z: 0.95 }
        ];
        let best = cands[0], bestD = -1;
        for (const c of cands) {
          const d = Math.hypot(c.x - ctx.player.pos.x, c.z - ctx.player.pos.z);
          const score = (d >= 6 && d <= 22) ? d : d * 0.2;
          if (score > bestD) { bestD = score; best = c; }
        }
        sx = best.x; sy = best.y; sz = best.z;
      }
      spawnAt(sx, sy, sz);
      state.active = true;
      state.state = 'searching';
      state.searchSessionCount++;
      state.searchStartedAt = g.playTime;
      searchBudgetTimer = 115;
      lingerTimer = 0;
      patrolQueue = buildPatrolTargets();
      if (patrolQueue.length) {
        const t = patrolQueue[0];
        computePathTo(t.pos.x, t.pos.y, t.pos.z);
      } else computePathTo(ctx.player.pos.x, ctx.player.pos.y, ctx.player.pos.z);
      lastRoomKey = null;
      state.targetRoomName = '搜寻中';
      if (g.entity) Object.assign(g.entity, state);
      if (ctx.fireHook) ctx.fireHook('entitySearch', { reason, session: state.searchSessionCount, pos: { x: pos.x, y: pos.y, z: pos.z } });
      return true;
    },

    // ---- Finale interface (used by finale.js) ----
    spawnFinaleAtUpperFloor(spawnPos, floorY) {
      spawnAt(spawnPos.x, spawnPos.y, spawnPos.z);
      state.active = true;
      state.state = 'finaleWait';
      state.stunUntil = 0;
      state.finaleFloorY = floorY;
      model.root.visible = true;
      if (ctx.game.entity) Object.assign(ctx.game.entity, state);
      return true;
    },

    beginFinaleChase() {
      state.active = true;
      state.state = 'finaleChase';
      state.chaseStartedAt = ctx.game.playTime;
      model.root.visible = true;
      computePathTo(ctx.player.pos.x, ctx.player.pos.y, ctx.player.pos.z);
      repathTimer = 0.3;
      if (ctx.game.entity) Object.assign(ctx.game.entity, state);
    },

    stopForEscape() {
      hideEntity();
      state.state = 'escaped';
    },

    // Advance animation & visual model for scenarios without full logic (tests)
    tickVisual(dt) {
      animTime += dt;
      model.animate(animTime, actualSpeedEMA, state.state);
      model.root.position.copy(pos);
      syncPos();
    },

    update(dt) {
      const g = ctx.game, player = ctx.player;
      if (!g) return;
      const playerInBR = !!(ctx.backrooms3 && ctx.backrooms3.contains(player.pos));
      if (!g.entity) g.entity = state;
      else {
        // Keep live reference fields synced on game.entity (game.entity is separate object in gameplay? We assign reference once)
        if (g.entity !== state) g.entity = state;
      }

      // Hurt overlay fade
      if (hurtFlash > 0) {
        hurtFlash = Math.max(0, hurtFlash - dt * 1.4);
        const el = document.getElementById('hurtFlash');
        if (el) el.style.opacity = hurtFlash.toFixed(3);
      }

      // Finale states take precedence
      if (state.state === 'finaleWait' || state.state === 'finaleChase') {
        if (g.phase !== 'finale' && state.state === 'finaleChase' && g.escaped) { api.stopForEscape(); return; }
        animTime += dt;
        if (state.state === 'finaleWait') {
          // Face player from upstairs, breathing heavily, no movement toward player
          const dx = player.pos.x - pos.x, dz = player.pos.z - pos.z;
          model.root.rotation.y = Math.atan2(dx, dz);
          breathAcc += dt;
          if (breathAcc > 2.2) {
            breathAcc = 0;
            ctx.audio.playClip('breath_agitated', { pos: { x: pos.x, y: pos.y + 1.7, z: pos.z }, volume: 0.95, refDist: 3.5, maxDist: 40, tag: 'finale_wait_breath' });
          }
          api.tickVisual(dt);
          return;
        }

        // finaleChase (with stun window after catch — frozen in place, never teleports)
        state.speed = ENTITY_CHASE_SPEED;
        state.maxSpeedCap = ENTITY_CHASE_SPEED;
        if (state.stunUntil && g.playTime < state.stunUntil) {
          actualSpeedEMA = 0; state.speed = 0;
          api.tickVisual(dt);
          return;
        }
        repathTimer -= dt;
        if (repathTimer <= 0) {
          repathTimer = 0.5;
          if (playerInBR) {
            const fy = Math.max(0, Math.min(15, Math.round(pos.y / 3) * 3));
            computePathTo(0, fy, 1.05);
          } else computePathTo(player.pos.x, player.pos.y, player.pos.z);
        }
        openNearbyUnlockedDoors();
        const prevX = pos.x, prevZ = pos.z;
        followPath(dt, ENTITY_CHASE_SPEED);
        const movedH = Math.hypot(pos.x - prevX, pos.z - prevZ);
        // Hard guarantee: never exceed player run speed per update
        if (movedH > ENTITY_CHASE_SPEED * dt + 1e-4) {
          const k = (ENTITY_CHASE_SPEED * dt) / movedH;
          pos.x = prevX + (pos.x - prevX) * k;
          pos.z = prevZ + (pos.z - prevZ) * k;
          model.root.position.copy(pos);
        }
        state.speed = movedH / Math.max(dt, 1e-6); // actual horizontal m/s (<= 4.6)
        stepFootsteps(dt, state.speed > 0.5);

        // Catch check in finale
        const dPlayer = Math.hypot(player.pos.x - pos.x, player.pos.z - pos.z);
        const dy = Math.abs(player.pos.y - pos.y);
        if (!playerInBR && dPlayer < 0.78 && dy < 1.5 && !player.hidden && !(state.stunUntil && g.playTime < state.stunUntil)) {
          onPlayerCaught('finale');
        }
        api.tickVisual(dt);
        return;
      }

      // Non-finale states
      if (g.phase === 'finale' || g.escaped) {
        if (state.active) hideEntity();
        state.state = 'idle';
        return;
      }

      if (!state.active) {
        state.speed = 0;
        if (state.state !== 'gaveUp' || g.playTime - state.gaveUpAt > 0.5) {
          if (state.state !== 'gaveUp') state.state = 'idle';
        }
        // Only full-dark searching schedule when fullDark active
        if (g.fullDark) {
          if ((g.hide && g.hide.safeUntil || 0) <= g.playTime) {
            state.searchCooldownRemaining -= dt;
            if (state.searchCooldownRemaining <= 0) {
              api.startSearch('timer');
              return;
            }
          }
        }
        return;
      }

      // Active searching / chasing
      animTime += dt;
      const h = g.hide;
      const inSafe = (h && h.safeUntil || 0) > g.playTime || (g.safeUntil || 0) > g.playTime;
      if (inSafe) { giveUp('safe_period_active'); return; }

      // Track search budget & light-return linger
      searchBudgetTimer -= dt;
      if (!g.fullDark) {
        lingerTimer -= dt;
        if (lingerTimer <= 0 && state.state !== 'chasing') { giveUp('light_returned'); return; }
        if (lingerTimer < -25) { giveUp('light_returned'); return; }
      } else {
        lingerTimer = Math.max(lingerTimer, 14);
      }
      if (searchBudgetTimer <= 0) { giveUp('timeout'); return; }

      if (state.pauseTimer > 0) {
        state.pauseTimer -= dt;
        if (cabinetListen) {
          cabinetListen.timer -= dt;
          if (cabinetListen.angry && cabinetListen.timer <= 0) {
            // Opened cabinet & found player!
            cabinetListen.io.doorPart.target = 1;
            cabinetListen = null;
            onPlayerCaught('dark_hide');
            return;
          }
          if (cabinetListen.timer <= 0) { cabinetListen = null; state.pauseTimer = 0; }
        } else state.pauseTimer = 0;
        if (state.pauseTimer <= 0) {
          // resume patrol after listening pause
          if (patrolQueue.length) { const t = patrolQueue[0]; computePathTo(t.pos.x, t.pos.y, t.pos.z); }
        }
        state.speed = 0; actualSpeedEMA = 0;
        api.tickVisual(dt);
        return;
      }

      if (state.state === 'chasing') {
        if (playerInBR) {
          // Player slipped through an impossible portal door: entity loses them and searches main building
          state.state = 'searching';
          state.lastSeenPlayerAt = g.playTime - 12;
          patrolQueue = buildPatrolTargets();
          if (patrolQueue.length) computePathTo(patrolQueue[0].pos.x, patrolQueue[0].pos.y, patrolQueue[0].pos.z);
        } else {
        const locP = ctx.navGraph ? ctx.navGraph.locateRoom(player.pos) : null;
        repathTimer -= dt;
        if (repathTimer <= 0) {
          repathTimer = 0.7;
          computePathTo(player.pos.x, player.pos.y, player.pos.z);
        }
        openNearbyUnlockedDoors();
        stepPhysics(dt, pathPoints.length ? pathPoints[Math.min(pathIdx, pathPoints.length - 1)].x : player.pos.x, pathPoints.length ? pathPoints[Math.min(pathIdx, pathPoints.length - 1)].z : player.pos.z, ENTITY_DARK_CHASE_SPEED);
        // advance path index in chase
        while (pathIdx < pathPoints.length - 1 && Math.hypot(pathPoints[pathIdx].x - pos.x, pathPoints[pathIdx].z - pos.z) < 0.5) pathIdx++;
        onEnterEntityRoom();

        const distP = pos.distanceTo(player.pos);
        const eyeA = { x: pos.x, y: pos.y + 1.5, z: pos.z }, eyeB = { x: player.pos.x, y: player.pos.y + 1.4, z: player.pos.z };
        const losClear = !hasWallBetween(eyeA, eyeB);
        if (losClear && !player.hidden) state.lastSeenPlayerAt = g.playTime;

        if (player.hidden && h && h.inCabinet) {
          // Did it watch player hide right in front of it?
          const cab = ctx.hideMgr.findById(h.cabinetId);
          if (cab && distP < 6.0) {
            cabinetListen = { io: cab, timer: 2.8, angry: true };
            state.pauseTimer = 2.8;
            state.state = 'searching';
            if (ctx.detailedHints) ctx.notify('它看见你了。', 2.4);
          } else {
            state.state = 'searching';
            // Resume patrol in area
            patrolQueue = buildPatrolTargets();
            if (patrolQueue.length) computePathTo(patrolQueue[0].pos.x, patrolQueue[0].pos.y, patrolQueue[0].pos.z);
          }
        } else if (!player.hidden && distP < 0.95 && Math.abs(player.pos.y - pos.y) < 1.4 && losClear) {
          onPlayerCaught('dark_chase');
          return;
        } else if ((g.playTime - state.lastSeenPlayerAt) > 9 && (losClear === false || distP > 14)) {
          state.state = 'searching';
          patrolQueue = buildPatrolTargets();
          if (patrolQueue.length) computePathTo(patrolQueue[0].pos.x, patrolQueue[0].pos.y, patrolQueue[0].pos.z);
        }
        void locP;
        stepFootsteps(dt, true);
        api.tickVisual(dt);
        return;
        }
      }

      // mode === 'searching'
      if (!pathPoints.length || pathIdx >= pathPoints.length) {
        // Advance patrol queue
        if (patrolQueue.length) {
          patrolQueue.shift();
        }
        if (!patrolQueue.length) patrolQueue = buildPatrolTargets();
        if (patrolQueue.length) {
          const t = patrolQueue[0];
          computePathTo(t.pos.x, t.pos.y, t.pos.z);
        } else {
          computePathTo(player.pos.x, player.pos.y, player.pos.z);
        }
      }
      repathTimer -= dt;
      if (repathTimer <= 0 && pathPoints.length) {
        repathTimer = 4.0;
        if (patrolQueue.length) computePathTo(patrolQueue[0].pos.x, patrolQueue[0].pos.y, patrolQueue[0].pos.z);
      }

      openNearbyUnlockedDoors();
      followPath(dt, ENTITY_SEARCH_SPEED);
      onEnterEntityRoom();
      stepFootsteps(dt, true);

      // Detection of unhidden player (LOS + range/motion/hearing)
      const dPlayer = pos.distanceTo(player.pos);
      const eyeA = { x: pos.x, y: pos.y + 1.5, z: pos.z }, eyeB = { x: player.pos.x, y: player.pos.y + 1.4, z: player.pos.z };
      const los = !hasWallBetween(eyeA, eyeB);
      const playerSpeed = Math.hypot(player.vel.x, player.vel.z);
      let detect = false;
      if (!player.hidden && los && !playerInBR && dPlayer < 20 && Math.abs(player.pos.y - pos.y) < 12) {
        if (dPlayer < 4.2) detect = true;
        else if (dPlayer < 11 && (playerSpeed > 0.4 || player.flashOn)) detect = true;
      }
      // If player inside hiding cabinet very close and breathing loudly -> handled in onEnterEntityRoom
      if (detect && !player.hidden) {
        state.state = 'chasing';
        state.chaseStartedAt = g.playTime;
        state.lastSeenPlayerAt = g.playTime;
        computePathTo(player.pos.x, player.pos.y, player.pos.z);
        if (ctx.detailedHints) ctx.notify('快跑。', 2.5, true);
        if (ctx.audio) ctx.audio.playClip('evil_laugh' in {} ? 'evil_laugh' : 'laugh_evil', { pos: { x: pos.x, y: pos.y + 1.6, z: pos.z }, volume: 0.95, rate: 1.15, tag: 'entity_spot' });
      }

      // Sync game.entity mirror
      api.tickVisual(dt);
    },

    getState() { return { ...state, modelVisible: model.root.visible, pathLen: pathPoints.length }; }
  };

  function stepFootsteps(dt, moving) {
    if (!moving) return;
    stepAcc += dt;
    const interval = state.state === 'chasing' || state.state === 'finaleChase' ? 0.34 : 0.62;
    if (stepAcc >= interval) {
      stepAcc = 0;
      ctx.audio.playClip('step_wood_single', { pos: { x: pos.x, y: pos.y + 0.1, z: pos.z }, volume: 0.95, rate: 0.92 + rng.next() * 0.16, refDist: 2.2, maxDist: 38, rolloff: 1.3, reverbSend: 0.6, tag: 'entity_step' });
      // Deeper thud companion for body weight
      if (state.state === 'finaleChase') ctx.audio.playClip('metal_hit', { pos: { x: pos.x, y: pos.y + 0.1, z: pos.z }, volume: 0.16, rate: 0.45, refDist: 2.5, tag: 'entity_step_low' });
    }
    breathAcc += dt;
    if (breathAcc > 4.5) {
      breathAcc = 0;
      ctx.audio.playClip('breath_heavy', { pos: { x: pos.x, y: pos.y + 1.6, z: pos.z }, volume: 0.65, refDist: 2.0, tag: 'entity_breath' });
    }
  }

  if (ctx.game) ctx.game.entity = state;
  ctx.entity3 = api;
  return api;
}
