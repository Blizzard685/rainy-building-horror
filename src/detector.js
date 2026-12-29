// Hidden Geiger counter detector: faster clicks near CURRENTLY REACHABLE keys, never points to keys behind locked doors.
// Using it emits real geiger hardware click sounds that trigger the "clap disturbance" whispers pipeline.

export function createDetector(ctx) {
  const state = {
    has: false,
    active: false,
    lastClickAt: -999,
    clickInterval: 1.9,
    nearestKeyId: null,
    nearestDistance: Infinity,
    detectableKeys: [],
    usedCount: 0,
    lastUsedAt: 0,
    toggleCount: 0,
    disturbCount: 0,
    totalClicks: 0,
    totalBursts: 0,
    whisperTriggersFromDetector: 0,
    lastBlockedKeyIds: []
  };

  // Also seed game.detector state object once game exists
  function ensureGameState() {
    const g = ctx.game;
    if (!g) return null;
    g.detector = state;
    return g;
  }

  // Pure mapping: distance (m) -> click interval (s). Strictly decreasing with distance.
  function intervalForDistance(d) {
    if (!Number.isFinite(d)) return 1.9; // idle background tick when no reachable key detected
    const t = Math.max(0, Math.min(1, (d - 1.2) / (18.0 - 1.2)));
    return +(0.055 + (1.35 - 0.055) * Math.pow(t, 0.85)).toFixed(4);
  }

  function itemLocationAptLocked(item) {
    if (!item || item.aptIndex === undefined || item.aptIndex === null || item.aptIndex < 0) return false;
    // If item is inside a specific room we trust current item.aptIndex unless relocated to stairwell/backrooms (aptIndex -1)
    const ed = ctx.entryDoors3 && ctx.entryDoors3[item.aptIndex];
    if (ed && ed.locked) return true;
    return false;
  }

  function recomputeTargets() {
    const g = ctx.game, player = ctx.player;
    state.detectableKeys = [];
    state.nearestKeyId = null;
    state.nearestDistance = Infinity;
    state.clickInterval = 1.9;
    if (!g || !player || !g.keyItems) return [];

    const candidates = [];
    const nav = ctx.navGraph;
    for (const [keyId, item] of g.keyItems) {
      if (!item || item.taken || g.keysHeld.has(keyId)) continue;
      if (itemLocationAptLocked(item)) {
        if (!state.lastBlockedKeyIds.includes(keyId)) state.lastBlockedKeyIds.push(keyId);
        continue; // behind locked entry door -> never detect
      }
      // Update worldPos from matrix even if drawer closed (interact3 keeps worldPos updated too)
      item.group.updateMatrixWorld(true);
      item.group.getWorldPosition(item.worldPos);
      let ok = false, d = Infinity;
      const inBR = ctx.backrooms3 && ctx.backrooms3.contains(item.worldPos);
      if (inBR) {
        // Key inside non-existent floor/room space: only detectable when an active portal connects it to player
        const evalR = ctx.backrooms3.evaluateBackroomsTarget ? ctx.backrooms3.evaluateBackroomsTarget(item.worldPos, player.pos) : null;
        ok = evalR ? evalR.reachable : ctx.backrooms3.isPointReachableFromPlayer(item.worldPos, player.pos);
        d = ok ? (evalR && Number.isFinite(evalR.distance) ? evalR.distance : ctx.backrooms3.detectorDistanceTo(item.worldPos, player.pos)) : Infinity;
      } else {
        if (nav) {
          const r = nav.findPath(player.pos, item.worldPos, { forPlayer: true, forDetector: true });
          ok = r.reachable;
        } else ok = true;
        d = Math.hypot(item.worldPos.x - player.pos.x, item.worldPos.y - player.pos.y, item.worldPos.z - player.pos.z);
      }
      if (!ok) {
        if (!state.lastBlockedKeyIds.includes(keyId)) state.lastBlockedKeyIds.push(keyId);
        continue;
      }
      candidates.push({ keyId, item, dist: d });
    }
    candidates.sort((a, b) => a.dist - b.dist);
    state.detectableKeys = candidates.map(c => c.keyId);
    if (candidates.length) {
      state.nearestKeyId = candidates[0].keyId;
      state.nearestDistance = +candidates[0].dist.toFixed(3);
      state.clickInterval = intervalForDistance(candidates[0].dist);
    }
    return state.detectableKeys.slice();
  }

  function playSingleClick() {
    state.totalClicks++;
    state.lastClickAt = ctx.game ? ctx.game.playTime : 0;
    const n = (state.totalClicks % 3) + 1;
    if (ctx.audio) ctx.audio.playClip('geiger_click' + n, { pos: null, volume: 0.62, rate: 0.95 + ((state.totalClicks * 37) % 11) * 0.01, reverbSend: 0.12, tag: 'detector_click' });
  }

  function emitLoudBurst() {
    const player = ctx.player, g = ctx.game;
    if (!player || !g) return;
    state.totalBursts++;
    const p = { x: player.pos.x, y: player.pos.y + 1.2, z: player.pos.z };
    if (ctx.audio) ctx.audio.playClip('geiger_burst', { pos: p, volume: 0.72, refDist: 2.0, maxDist: 30, rolloff: 1.4, tag: 'detector_burst' });
    // Audible noise in world -> noise hook + whisper disturbance pipeline + entity hearing
    if (ctx.onSoundAt) ctx.onSoundAt(player.pos, 1.2);
    if (ctx.whispers3) {
      const before = ctx.whispers3.state.eventCount;
      const ev = ctx.whispers3.disturb(p, 'detector', null);
      if ((ev || ctx.whispers3.state.eventCount > before) && (ev ? ev.source === 'detector' : true)) {
        state.disturbCount++;
      }
    }
    if (ctx.entity3 && ctx.entity3.onNoiseHeard) ctx.entity3.onNoiseHeard(player.pos, 1.3, 'detector');
  }

  ctx.hooks.whisperEvent = ctx.hooks.whisperEvent || [];

  const api = {
    state,
    intervalForDistance,
    recomputeTargets,
    onPickup() {
      state.has = true;
      state.active = false;
      ensureGameState();
      if (ctx.fireHook) ctx.fireHook('detectorPickup', { has: true });
      if (ctx.audio) ctx.audio.playClip('key_jingle_short', { pos: null, volume: 0.45, tag: 'detector_pickup' });
      ctx.notify('［拿到盖革探测仪（G 开关）］', 2.6);
    },

    toggle(force) {
      ensureGameState();
      if (!state.has && !(ctx.game && ctx.game.inventory && ctx.game.inventory.detector)) {
        ctx.notify('［还没有探测仪（全黑时留意楼里墙上多出来的门）］', 2.2);
        if (ctx.audio) ctx.audio.switchClick();
        return false;
      }
      state.has = true;
      const next = force !== undefined ? !!force : !state.active;
      state.active = next;
      state.toggleCount++;
      if (next) {
        state.usedCount++;
        state.lastUsedAt = ctx.game ? ctx.game.playTime : 0;
        recomputeTargets();
        state.clickAcc = 0;
        state.burstTimer = 1.1; // after initial burst & discovery chirp, periodic bursts keep costing sound
        emitLoudBurst(); // turning it on emits sound -> triggers whisper disturbance
        
      } else {
        
      }
      updatePanel();
      return state.active;
    },

    update(dt) {
      ensureGameState();
      const g = ctx.game;
      if (!g) return;
      if (g.inventory && g.inventory.detector) state.has = true;
      if (!state.active || !state.has) {
        state.active = false;
        updatePanel();
        return;
      }

      state.targetTimer = (state.targetTimer || 0) - dt;
      if (state.targetTimer <= 0) {
        state.targetTimer = 0.2;
        recomputeTargets();
      }

      // Click scheduler using real hardware click samples at variable intervals
      state.clickAcc = (state.clickAcc || 0) + dt;
      let safety = 0;
      const iv = state.detectableKeys.length ? state.clickInterval : 1.9;
      state.clickInterval = state.detectableKeys.length ? state.clickInterval : 1.9;
      while (state.clickAcc >= iv && safety++ < 4) {
        state.clickAcc -= iv;
        playSingleClick();
      }

      // Periodic audible bursts while instrument stays on -> cost of using detector
      state.burstTimer = (state.burstTimer ?? 2.5) - dt;
      if (state.burstTimer <= 0) {
        state.burstTimer = state.detectableKeys.length ? 5.5 : 7.5;
        emitLoudBurst();
      }

      updatePanel();
    },

    _internals: { itemLocationAptLocked }
  };

  function updatePanel() {
    const el = document.getElementById('detectorPanel');
    const fill = document.getElementById('detectorRateFill');
    const hint = document.getElementById('detectorHint');
    if (!el) return;
    el.style.display = state.active ? 'block' : 'none';
    if (!state.active) return;
    const iv = state.clickInterval;
    const rate = state.detectableKeys.length ? (1 - Math.min(1, Math.max(0, (iv - 0.05) / 1.3))) : 0;
    if (fill) fill.style.width = Math.max(4, Math.round(rate * 100)) + '%';
    if (hint) {
      if (state.nearestDistance === Infinity) hint.textContent = '未探测到可达钥匙（可能在锁着的门后）';
      else hint.textContent = `最近可达钥匙距离约 ${state.nearestDistance.toFixed(1)}m · 间隔 ${iv.toFixed(2)}s`;
    }
  }

  // Count whispers events sourced from detector for easy test assertions
  ctx.hooks.whisperEvent.push((ev) => {
    if (ev && ev.source === 'detector') state.whisperTriggersFromDetector++;
  });

  ensureGameState();
  ctx.detector3 = api;
  return api;
}
