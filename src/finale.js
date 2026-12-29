import * as THREE from 'three';
import { createDoor, interactDoor } from './doors.js';

// Round 4 Module 4: Finale — gate key triggers whole-building red lamps, entity on upper floor, 10s countdown,
// equal-speed (4.6 m/s) chase to courtyard gate, unlock/open gate with key-gate, escape across gate line -> victory.
export function createFinale(ctx) {
  const W = ctx.world, scene = ctx.scene;

  // Build two outward-swinging iron gate leaves at courtyard south gate (Z = 26.0, opening X in [-2.2, 2.2]).
  // Bottom at y = -0.30 clears street curb (-0.33) cleanly; closed leaves cover X from -2.08 to +2.08.
  const left = createDoor(ctx, {
    id: 'courtyard-gate-L', hx: -2.08, hy: -0.3, hz: 26.0,
    width: 2.06, height: 2.35, thick: 0.07,
    closedRotY: 0, openDelta: -1.72, initialAngle: 0,
    matKey: 'ironGreen', locked: true, label: '院子大门左扇',
    isGate: true, keyId: 'key-gate'
  });
  const right = createDoor(ctx, {
    id: 'courtyard-gate-R', hx: 2.08, hy: -0.3, hz: 26.0,
    width: 2.06, height: 2.35, thick: 0.07,
    closedRotY: Math.PI, openDelta: 1.72, initialAngle: 0,
    matKey: 'ironGreen', locked: true, label: '院子大门右扇',
    isGate: true, keyId: 'key-gate'
  });
  const gateDoors = [left, right];

  for (const d of gateDoors) {
    d.isGate = true; d.unitGate = false; d.isCourtyardGate = true;
    d.keyId = 'key-gate'; d.roomNum = '院门'; d.aptIndex = null;
    d.keepOpen = true; d.autoClose = false; d.autoTimer = 0;
    d.lockText = '［院子大门的铁锁锁死了——需要主线最后一把「院子大门的钥匙」。］';
    d.aptIndex = null; // prevent gameplay tryUnlockDoor treating as apartment door

    // Add horizontal steel ribs on both sides of leaf so it reads as a heavy iron gate leaf
    for (const yOff of [0.25, 1.05, 1.85]) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(d.width - 0.1, 0.06, d.thick + 0.03), ctx.materials.ironDark);
      rib.position.set(d.width * 0.5, yOff, 0);
      rib.castShadow = false; rib.receiveShadow = true;
      d.group.add(rib);
    }
  }

  // Padlock & chain bar on left leaf at meeting edge (removed visually once unlocked)
  const lockGroup = new THREE.Group();
  {
    const lockBody = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.13, 0.05), ctx.materials.ironDark);
    lockBody.position.set(0, 0, 0);
    lockGroup.add(lockBody);
    const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 8, 14, Math.PI), ctx.materials.chrome);
    shackle.position.set(0, 0.065, 0);
    lockGroup.add(shackle);
    const latchBar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.045, 0.03), ctx.materials.rust);
    latchBar.position.set(0.18, 0.08, 0);
    lockGroup.add(latchBar);
  }
  lockGroup.position.set(left.width - 0.06, 1.08, 0.05);
  left.group.add(lockGroup);

  // Small iron gate threshold strip on floor at Z = 26.0 (low walkable visual, floor ground -0.45)
  // Existing fence colliders at X<-2.2 and X>2.2 remain untouched; opengate inner leaves at x=+-1.5..2.08 remain open side frames.

  const state = {
    active: false,
    startedAt: 0, gateKeyPickedAt: 0, redLightAt: 0,
    entitySpawnAt: 0, entityFloorY: 0, playerFloorYAtStart: 0,
    upperFloorSpawnPos: null,
    countdown: 10, countdownDuration: 10,
    chaseStarted: false, chaseStartAt: 0, chaseDuration: 0,
    gateUnlocked: false, gateOpened: false,
    escaped: false, escapeAt: 0,
    redLightActive: false,
    caught: false, caughtCount: 0,
    forceStartedForTest: false
  };

  function computeUpperSpawn(playerPos) {
    // Normal story floors 0..5 (y0 = 0,3,..,15) -> upper story y0+3 (3..18, where 18 is roof platform)
    let py = playerPos.y;
    let inBR = false;
    if (ctx.backrooms3 && ctx.backrooms3.contains(playerPos)) {
      inBR = true;
      py = ctx.player && Number.isFinite(ctx.player._lastMainFloorY) ? ctx.player._lastMainFloorY : 0;
    }
    if (py >= 17.5) {
      // Player on roof y=18 -> entity spawns on far roof/stair-penthouse floor (y=18 real walkable ground; rooftop y=21.6 no longer exists)
      const cands = [[0, -4.4], [0.95, -0.3], [-0.95, 0.8], [0, 4.4]];
      for (const [cx, cz] of cands) {
        const gr = ctx.world.groundAt(cx, cz, 0.25, 18.4, 0.6);
        if (Math.abs(gr.y - 18) < 0.2 && Math.hypot(cx - playerPos.x, cz - playerPos.z) > 2.0) {
          return { pos: new THREE.Vector3(cx, gr.y, cz), floorY: gr.y, fallback: true, inBR };
        }
      }
      return { pos: new THREE.Vector3(0, 18, 4.4), floorY: 18, fallback: true, inBR };
    }
    const k = Math.max(0, Math.min(5, Math.floor((py + 0.05) / 3)));
    const targetY = (k + 1) * 3; // 3..18
    return { pos: new THREE.Vector3(0, targetY, 0.95), floorY: targetY, fallback: false, inBR };
  }

  function updateBanner() {
    const el = document.getElementById('finaleBanner');
    if (!el) return;
    if (!state.active || state.escaped || !ctx.game || ctx.game.escaped) { el.style.display = 'none'; return; }
    el.style.display = 'block';
    if (!state.chaseStarted) {
      el.textContent = '全院冒红光！它就在上一层 —— ' + Math.max(0, Math.ceil(state.countdown)) + ' 秒后开始追逐 · 趁现在往楼下跑！';
      el.style.background = 'rgba(60,6,6,0.88)';
    } else {
      const p = ctx.player.pos, ep = ctx.entity3.pos;
      const d = Math.hypot(p.x - ep.x, p.z - ep.z, (p.y - ep.y) * 1.4);
      el.textContent = state.gateUnlocked
        ? ('院门已开！冲出去！（它在身后约 ' + d.toFixed(1) + ' 米）')
        : ('它追来了！到南墙铁大门用院门钥匙开门（E 或直接撞门）！（约 ' + d.toFixed(1) + ' 米）');
      el.style.background = d < 7 ? 'rgba(120,8,8,0.92)' : 'rgba(60,6,6,0.88)';
    }
  }

  function start(opts = {}) {
    const g = ctx.game;
    if (!g || state.active || g.escaped) return false;
    if (!opts.force && !g.keysHeld.has('key-gate')) return false;

    state.active = true;
    state.forceStartedForTest = !!opts.force && !g.keysHeld.has('key-gate');
    g.phase = 'finale';
    state.startedAt = g.playTime;
    state.gateKeyPickedAt = g.playTime;
    state.redLightAt = g.playTime;
    state.redLightActive = true;
    state.countdown = state.countdownDuration;
    state.chaseStarted = false;
    state.chaseDuration = 0; state._chaseAcc = 0;
    state.escaped = false;
    state.lastTickSec = 11;

    // 1. Whole building lamps turn red (including previously off lamps & overrides fullDark/aging)
    if (ctx.atmosphere) ctx.atmosphere.setFinaleRed(true);

    // 2. Entity appears on floor above player
    const player = ctx.player;
    state.playerFloorYAtStart = player.pos.y;
    const up = computeUpperSpawn(player.pos);
    ctx.entity3.spawnFinaleAtUpperFloor(up.pos, up.floorY);
    state.entityFloorY = ctx.entity3.pos.y;
    state.entitySpawnAt = g.playTime;
    state.upperFloorSpawnPos = { x: ctx.entity3.pos.x, y: ctx.entity3.pos.y, z: ctx.entity3.pos.z, fallback: up.fallback };

    // Dramatic sting: real lightning + metallic slam + whisper swell
    if (ctx.atmosphere) ctx.atmosphere.triggerLightning(true);
    const ep = state.upperFloorSpawnPos;
    ctx.audio.playClip('door_slam_heavy', { pos: { x: ep.x, y: ep.y + 1.5, z: ep.z }, volume: 1.0, refDist: 3.0, maxDist: 50, tag: 'finale_slam', priority: true });
    ctx.audio.playClip('whisper_four', { pos: { x: ep.x, y: ep.y + 1.4, z: ep.z }, volume: 0.85, refDist: 3.5, tag: 'finale_whisper', priority: true });

    g.notifyStatsDirty = true;
    ctx.notify('［咔！整栋楼所有灯泡一齐冒出红光——楼上的天花板上传来一声怪叫！还有 10 秒，拿上院门钥匙往下跑！］', 7.5);
    if (ctx.fireHook) ctx.fireHook('finaleStart', { gateKeyId: 'key-gate', playTime: g.playTime, entityFloorY: state.entityFloorY });
    if (g.updateObjective) g.updateObjective();
    if (g.updateHUD) g.updateHUD(true);
    updateBanner();
    return true;
  }

  function unlockGate() {
    const g = ctx.game;
    if (!g || !g.keysHeld.has('key-gate')) return false;
    state.gateUnlocked = true;
    for (const d of gateDoors) {
      d.locked = false;
      d.lockText = '';
      d.keepOpen = true;
      d.open = true;
      d.everOpened = true;
      d.autoTimer = 0;
      d.targetAngle = d.openDelta;
    }
    lockGroup.visible = false;
    state.gateOpened = true;
    const gp = { x: 0, y: -0.3 + 1.2, z: 26.0 };
    if (ctx.audio) {
      ctx.audio.unlockClick();
      ctx.audio.playClip('door_squeak', { pos: gp, volume: 1.0, refDist: 2.5, tag: 'gate_open_creak' });
      ctx.audio.playClip('metal_hit', { pos: gp, volume: 0.6, tag: 'gate_lock_drop' });
    }
    ctx.notify('［咔哒——大铁锁掉在地上，两扇铁门向外荡开！快冲出去！］', 5.0);
    if (ctx.fireHook) { ctx.fireHook('gateUnlocked', {}); ctx.fireHook('gateOpen', {}); }
    return true;
  }

  function escape() {
    const g = ctx.game;
    if (state.escaped) return false;
    state.escaped = true;
    state.escapeAt = g.playTime;
    state.chaseDuration = state._chaseAcc || 0;
    state.redLightActive = false;
    state.active = false;
    g.phase = 'escaped';
    g.escaped = true;

    if (ctx.entity3) ctx.entity3.stopForEscape();
    if (ctx.atmosphere) ctx.atmosphere.setFinaleRed(false);
    if (g.hide && g.hide.inCabinet && ctx.hideMgr) ctx.hideMgr.exit('escaped');

    const sB = document.getElementById('stolenBanner'); if (sB) sB.style.display = 'none';
    const dP = document.getElementById('detectorPanel'); if (dP) dP.style.display = 'none';
    const safeB = document.getElementById('safeBanner'); if (safeB) safeB.style.display = 'none';
    updateBanner();

    // Trigger escape victory overlay + win hooks (in gameplay.js)
    if (g.triggerEscape) g.triggerEscape();
    return true;
  }

  const api = {
    state, gateDoors, leftDoor: left, rightDoor: right,

    start,
    unlockGate,
    escape,
    interactGate() {
      if (!ctx.game.keysHeld.has('key-gate')) { interactDoor(ctx, left, ctx.player.pos); return false; }
      return unlockGate();
    },
    isEscapeLineCrossed() {
      const p = ctx.player.pos;
      return p.z > 26.25 && Math.abs(p.x) < 2.25 && p.y < 1.2;
    },

    update(dt) {
      const g = ctx.game;
      if (!g) return;
      if (!state.active || g.escaped || state.escaped) {
        if (g.escaped) {
          const el = document.getElementById('finaleBanner'); if (el) el.style.display = 'none';
        }
        return;
      }

      if (state.redLightActive && ctx.atmosphere && !ctx.atmosphere.finaleRed) ctx.atmosphere.setFinaleRed(true);

      if (!state.chaseStarted) {
        state.countdown = Math.max(0, state.countdown - dt);
        // Last 5 seconds audible countdown ticks (metallic knock from above)
        const secLeft = Math.ceil(state.countdown);
        if (secLeft <= 5 && secLeft >= 1 && secLeft !== state.lastTickSec) {
          state.lastTickSec = secLeft;
          const ep = state.upperFloorSpawnPos || { x: 0, y: state.entityFloorY, z: 0.95 };
          ctx.audio.playClip('metal_hit', { pos: { x: ep.x, y: ep.y + 0.5, z: ep.z }, volume: 0.75, rate: 0.65, refDist: 4.0, tag: 'countdown_tick' });
        }
        if (state.countdown <= 0) {
          state.chaseStarted = true;
          state.chaseStartAt = g.playTime;
          state._chaseAcc = 0;
          ctx.entity3.beginFinaleChase();
          const ep = ctx.entity3.pos;
          ctx.audio.playClip('laugh_evil', { pos: { x: ep.x, y: ep.y + 1.6, z: ep.z }, volume: 1.0, rate: 0.85, refDist: 4.0, maxDist: 60, tag: 'chase_roar', priority: true });
          ctx.audio.playClip('door_slam_heavy', { pos: { x: ep.x, y: ep.y + 1.2, z: ep.z }, volume: 0.95, refDist: 4.0, tag: 'chase_slam', priority: true });
          ctx.notify('［十秒到了——它从楼上一层嚎叫着冲下来了！跑！去院子大门！］', 5.5);
          if (ctx.fireHook) ctx.fireHook('finaleChaseStart', { playTime: g.playTime });
        }
      } else {
        state._chaseAcc = (state._chaseAcc || 0) + dt;
        state.chaseDuration = state._chaseAcc;

        if (!state.gateOpened && state.gateUnlocked && gateDoors.some(d => d.open || Math.abs(d.angle) > 0.2)) {
          state.gateOpened = true;
          if (ctx.fireHook) ctx.fireHook('gateOpen', {});
        }
        // Keep tabs on catches for stats
        state.caughtCount = ctx.entity3.state.caughtCount || 0;
        state.caught = state.caughtCount > 0;

        // Escape line check: player passed courtyard gate south line (gate must be unlocked & open)
        const p = ctx.player.pos;
        if (state.gateUnlocked && p.z > 26.25 && Math.abs(p.x) < 2.25 && p.y < 1.2 && (state.gateOpened || gateDoors.some(d => Math.abs(d.angle) > 0.35))) {
          escape();
          return;
        }
      }
      updateBanner();
    },

    getState() { return { ...state, entityPos: { ...ctx.entity3.pos }, entityState: ctx.entity3.state.state, playerPos: { x: ctx.player.pos.x, y: ctx.player.pos.y, z: ctx.player.pos.z } }; },

    // Debug / test helper: open gate leaves directly via real interact (only when unlocked)
    openGateByInteract() {
      return unlockGate();
    }
  };

  void W; void scene;
  ctx.finale3 = api;
  if (ctx.navGraph) ctx.navGraph.attachCourtyardGate(gateDoors);
  return api;
}
