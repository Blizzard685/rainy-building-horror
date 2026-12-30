import { createLandingTrace } from './landingTrace.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng, APT_NUMS } from './constants3.js';
import { getTex } from './entityModel.js';
import { IMAGE_CREDITS } from './generated/imageAssets.js';
import { buildEntityModel } from './entityModel.js';
import { passablePoint } from './entityNav.js';

// Round 4 Module 1: Six full-dark supernatural anomaly types.
// Strictly active ONLY while game.fullDark === true (flashlight off AND zero spare batteries).
// Finding a battery / leaving full dark cleans every anomaly up immediately; next dark session rolls a new non-repeating combo.

const GAZE_SPECS = [
  { key: 'gaze_1', eyes: [[0.435, 0.477], [0.556, 0.483]] },
  { key: 'gaze_2', eyes: [[0.366, 0.469], [0.529, 0.467]] },
  { key: 'gaze_3', eyes: [[0.354, 0.364], [0.528, 0.364]] }
];
const JUMPSCARE_KEYS = ['js_ghost', 'js_tall', 'js_red'];
const DUAL_IDS = [1, 2, 3];

const WEIGHTS = { jumpscare: 28, dualImage: 24, gaze: 20, backroomsEntity: 8, impossibleRoom: 8, roomMutation: 12 };

export function createAnomalySystem(ctx) {
  const seed = ((ctx.gameSeed || 20261225) ^ 0x66cc9944) >>> 0;
  const rng = makeRng(seed);
  const landingTrace = createLandingTrace(ctx);

  const state = {
    active: false,
    sessionId: 0,
    sessionType: null,
    comboSignature: null, // current session combo signature
    lastCombo: null,      // combo signature of previous session (kept across exit for inspection)
    previousCombo: null,
    recentCombos: [],
    recentTypes: [],
    lastType: null,
    typeCounts: { jumpscare: 0, dualImage: 0, gaze: 0, backroomsEntity: 0, impossibleRoom: 0, roomMutation: 0 },
    spawnCounts: { jumpscare: 0, dualImage: 0, gaze: 0, backroomsEntity: 0, impossibleRoom: 0, roomMutation: 0 },
    everTriggeredTypes: [],
    spawnedTotal: 0,
    sessionSpawned: [],
    cleanupCount: 0,
    lastSessionCleaned: 0,
    activeObjects: 0,
    cooldowns: { jumpscare: 0, dualImage: 0, gaze: 0, backroomsEntity: 0, impossibleRoom: 0, roomMutation: 0 },
    weights: { ...WEIGHTS },
    weightGroups: { visual: 78, spatial: 22 },
    jumpscareReveals: 0,
    jumpscareRelocations: 0,
    dualSwitches: 0,
    dualDarkSwaps: 0,
    gazeTrackTicks: 0,
    backroomsEntityVanishCount: 0,
    impossibleDoorCount: 0,
    impossibleDoorInteracted: 0,
    roomMutationCount: 0,
    mutationCleanups: 0,
    lastEvent: null,
    roomMutationThisSession: 0,
    disabledCollidersOnCleanup: 0,
    guaranteeRitualTried: 0,
    ritualAwakenings: 0,
    paperScatters: 0
  };

  let activeRecords = [];
  let mountsCache = null;
  let eventTimer = 6.0, secondaryTimer = 18.0;
  let lastRoomKeyGlobal = null;
  let lastRitualBellAt = -999;

  // Shared non-emissive materials & geometries (never disposed on cleanup)
  const shared = {};
  function initShared() {
    if (shared.ready) return;
    shared.frameMat = new THREE.MeshStandardMaterial({ color: 0x2b1e14, map: ctx.T.woodDark, roughness: 0.62 });
    shared.pupilMat = new THREE.MeshStandardMaterial({ color: 0x080605, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    shared.hitMat = new THREE.MeshBasicMaterial({ visible: false });
    shared.impDoorFrameMat = new THREE.MeshStandardMaterial({ map: ctx.T.woodDark, color: 0x9a8870, roughness: 0.58 });
    shared.impDoorLeafMat = new THREE.MeshStandardMaterial({ map: ctx.T.doorWood ? ctx.T.doorWood.map : ctx.T.woodMid, color: 0xb89a7c, roughness: 0.6 });
    shared.impDoorDarkMat = new THREE.MeshStandardMaterial({ color: 0x050608, roughness: 1.0, metalness: 0.0 });
    shared.ritualWoodMat = new THREE.MeshStandardMaterial({ map: ctx.T.woodDark, color: 0x8c7460, roughness: 0.66 });
    shared.redClothMat = new THREE.MeshStandardMaterial({ color: 0x7d1614, map: ctx.T.curtain, roughness: 0.92 });
    shared.whitePaperMat = new THREE.MeshStandardMaterial({ color: 0xe4decc, roughness: 0.88 });
    shared.whiteCandleMat = new THREE.MeshStandardMaterial({ color: 0xeae4d2, roughness: 0.55 });
    shared.flameMat = new THREE.MeshStandardMaterial({ color: 0xd9682c, roughness: 0.5 }); // NO emissive — lit by lights only
    shared.bronzeMat = new THREE.MeshStandardMaterial({ color: 0x5d4b2c, roughness: 0.42, metalness: 0.68 });
    shared.incenseMat = new THREE.MeshStandardMaterial({ color: 0x7a281c, roughness: 0.8 });
    shared.whiteFlowerMat = new THREE.MeshStandardMaterial({ color: 0xded9cb, roughness: 0.9 });
    shared.memPortraitMat = new THREE.MeshStandardMaterial({ map: getTex(ctx, 'gaze_2'), color: 0x9d9d9d, roughness: 0.85 });
    shared.blackClothMat = new THREE.MeshStandardMaterial({ color: 0x111113, roughness: 0.95, emissive: 0x000000 });
    shared.smokeMat = new THREE.MeshStandardMaterial({ color: 0x8f969c, transparent: true, opacity: 0.085, roughness: 1, depthWrite: false, emissive: 0x000000 });
    shared.talismanMat = null; // canvas texture cached below

    // Spirit money texture (yellow joss paper with coin square-hole print)
    const cMoney = document.createElement('canvas'); cMoney.width = 64; cMoney.height = 96;
    const xm = cMoney.getContext('2d');
    xm.fillStyle = '#cbb55a'; xm.fillRect(0, 0, 64, 96);
    xm.fillStyle = '#7d6824';
    for (let r = 0; r < 4; r++) { xm.fillRect(12, 10 + r * 21, 40, 14); xm.fillStyle = '#cbb55a'; xm.fillRect(28, 13 + r * 21, 8, 8); xm.fillStyle = '#7d6824'; }
    const tMoney = new THREE.CanvasTexture(cMoney); tMoney.colorSpace = THREE.SRGBColorSpace;
    shared.moneyMat = new THREE.MeshStandardMaterial({ map: tMoney, roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1 });

    // Ritual banners cache: variant 0 white funeral banners, variant 1 red ancestral banners
    const makeBannerTex = (text, bg, fg, border) => {
      const c = document.createElement('canvas'); c.width = 96; c.height = 512;
      const x = c.getContext('2d');
      x.fillStyle = bg; x.fillRect(0, 0, 96, 512);
      x.strokeStyle = border; x.lineWidth = 5; x.strokeRect(5, 5, 86, 502);
      x.fillStyle = fg; x.font = 'bold 56px "KaiTi", "STKaiti", "SimSun", serif';
      x.textAlign = 'center'; x.textBaseline = 'middle';
      const chars = Array.from(text);
      const step = 420 / Math.max(1, chars.length);
      chars.forEach((ch, i) => x.fillText(ch, 48, 56 + step * (i + 0.5)));
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.86 });
    };
    shared.bannerWhiteL = makeBannerTex('音容宛在', '#e8e2d0', '#1a1714', '#3a342c');
    shared.bannerWhiteR = makeBannerTex('笑貌长存', '#e8e2d0', '#1a1714', '#3a342c');
    shared.bannerRedL = makeBannerTex('祖宗庇佑', '#8e1f19', '#f0d488', '#3d120c');
    shared.bannerRedR = makeBannerTex('香火绵长', '#8e1f19', '#f0d488', '#3d120c');

    const makeDianTex = (isRed) => {
      const c = document.createElement('canvas'); c.width = 256; c.height = 256;
      const x = c.getContext('2d');
      x.fillStyle = isRed ? '#9a211a' : '#ece6d4'; x.fillRect(0, 0, 256, 256);
      x.strokeStyle = isRed ? '#f0d080' : '#1b1815'; x.lineWidth = 8; x.strokeRect(12, 12, 232, 232);
      x.fillStyle = isRed ? '#f4d98a' : '#161310';
      x.font = 'bold 170px "KaiTi", "STKaiti", "SimSun", serif';
      x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(isRed ? '祭' : '奠', 128, 136);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      return new THREE.MeshStandardMaterial({ map: t, roughness: 0.88 });
    };
    shared.dianWhiteMat = makeDianTex(false);
    shared.dianRedMat = makeDianTex(true);

    // Yellow talisman (符纸) texture
    const cT = document.createElement('canvas'); cT.width = 64; cT.height = 192;
    const xt = cT.getContext('2d');
    xt.fillStyle = '#d6bd52'; xt.fillRect(0, 0, 64, 192);
    xt.strokeStyle = '#a82318'; xt.lineWidth = 4; xt.lineCap = 'round';
    xt.strokeRect(6, 6, 52, 180);
    for (let s = 0; s < 5; s++) {
      xt.beginPath(); xt.moveTo(16, 26 + s * 30); xt.bezierCurveTo(48, 20 + s * 30, 14, 44 + s * 30, 48, 46 + s * 30); xt.stroke();
    }
    const tT = new THREE.CanvasTexture(cT); tT.colorSpace = THREE.SRGBColorSpace;
    shared.talismanMat = new THREE.MeshStandardMaterial({ map: tT, roughness: 0.85 });

    // Apparition door materials & geometries
    shared.impPlaneGeo = null;

    // Preload textures so data-URI images decode well before anomalies trigger
    for (const k of [...JUMPSCARE_KEYS, ...DUAL_IDS.flatMap(i => [`dual_${i}_normal`, `dual_${i}_horror`]), ...GAZE_SPECS.map(g => g.key), 'entity_face', 'entity_body']) {
      getTex(ctx, k);
    }
    shared.ready = true;
  }
  initShared();

  // ---------------- Wall mount catalog (built lazily from real static wall colliders) ----------------
  function buildMountCatalog() {
    if (mountsCache) return mountsCache;
    const W = ctx.world;
    const list = [];
    const seen = new Set();
    for (const c of W.colliders) {
      if (!c || c.enabled === false || c.tag !== 'wall') continue;
      const dx = c.maxX - c.minX, dz = c.maxZ - c.minZ, dy = c.maxY - c.minY;
      if (dy < 2.25) continue;
      const horizLen = Math.max(dx, dz), thick = Math.min(dx, dz);
      if (thick > 0.42 || thick < 0.08 || horizLen < 1.4) continue;
      // Exclude sloped stair-flight walls (Z in [-2.95,-0.35] near stair core) so paintings never sit behind sloped handrails
      if (Math.min(c.maxX, 2.1) > Math.max(c.minX, -2.1) && c.minZ < -0.35 && c.maxZ > -2.95 && c.minZ < -2.8 && c.maxZ < -0.3 && horizLen < 3.2) continue;
      if (Math.abs(c.minX) < 2.25 && Math.abs(c.maxX) < 2.25 && c.minZ > -2.95 && c.maxZ < -0.35) continue;
      // Skip backrooms walls (y > 20) from main catalog? Allow all, locateRoom/zones filter by distance anyway
      const alongX = dx >= dz;
      const segLo = alongX ? c.minX : c.minZ, segHi = alongX ? c.maxX : c.maxZ;
      for (const nSign of [-1, 1]) {
        const normal = alongX ? { x: 0, z: nSign } : { x: nSign, z: 0 };
        const faceCoord = alongX ? (nSign > 0 ? c.maxZ : c.minZ) : (nSign > 0 ? c.maxX : c.minX);
        const steps = Math.max(1, Math.floor((horizLen - 1.0) / 0.5));
        for (let s = 0; s <= steps; s++) {
          const posAlong = segLo + 0.5 + ((segHi - segLo - 1.0) * s) / steps;
          const cx = alongX ? posAlong : faceCoord;
          const cz = alongX ? faceCoord : posAlong;
          // Ground in front of mount (0.8m out along normal)
          const fx = cx + normal.x * 0.8, fz = cz + normal.z * 0.8;
          const gr = W.groundAt(fx, fz, 0.16, c.minY + 0.2, 0.3);
          if (gr.y < -500 || gr.y < c.minY - 0.25 || gr.y > c.minY + 1.2) continue;
          const yRef = gr.y;
          // Mount center 1.38m above floor
          const cy = yRef + 1.38;
          if (cy - 0.5 < c.minY + 0.05 || cy + 0.5 > c.maxY - 0.03) continue;
          // Standing spot in front must be clear & ceiling clearance above mount
          if (!passablePoint(ctx, fx, fz, yRef, 0.24)) continue;
          // Also 0.4m in front of mount center clear (no tall wardrobe hiding painting)
          if (!passablePoint(ctx, cx + normal.x * 0.42, cz + normal.z * 0.42, yRef, 0.2)) continue;

          // Determine zone (stairwell vs apartment room & whether entry door locked)
          let zone = 'stairwell', aptIndex = -1, roomId = null, entryLocked = false, roomName = '';
          if (Math.abs(cx) > 2.25 && cz > -10.35 && cz < 5.9 && yRef < 17.5) {
            // Inside apartment side
            const side = cx < 0 ? -1 : 1;
            for (const apt of ctx.apartments3) {
              if (apt.side !== side || Math.abs(yRef - apt.y0) > 1.4) continue;
              const u = Math.abs(cx) - 2.2;
              for (const r of apt.rooms) {
                if (u >= r.u0 - 0.25 && u <= r.u1 + 0.25 && cz >= r.z0 - 0.25 && cz <= r.z1 + 0.25 && Math.abs(r.floorY - yRef) < 1.4) {
                  aptIndex = apt.aptIndex; roomId = r.id; roomName = r.name; zone = 'apt';
                  const ed = ctx.entryDoors3[apt.aptIndex];
                  entryLocked = ed ? !!ed.locked : true;
                  break;
                }
              }
              if (aptIndex >= 0) break;
            }
            if (aptIndex < 0) continue;
          } else if (Math.abs(cx) <= 2.05 && cz >= -5.86 && cz <= 5.9 && yRef >= -0.2 && yRef <= 18.2) {
            zone = 'stairwell';
          } else continue;

          const key = zone + '|' + cx.toFixed(1) + '|' + cy.toFixed(1) + '|' + cz.toFixed(1) + '|' + normal.x + normal.z;
          if (seen.has(key)) continue;
          seen.add(key);
          list.push({
            x: cx, y: cy, z: cz, nx: normal.x, nz: normal.z, floorY: yRef,
            zone, aptIndex, roomId, roomName, entryLocked,
            pos: new THREE.Vector3(cx, cy, cz)
          });
        }
      }
    }
    mountsCache = list;
    return list;
  }

  function viewVector() {
    const p = ctx.player;
    return { x: -Math.sin(p.yaw) * Math.cos(p.pitch), y: Math.sin(p.pitch), z: -Math.cos(p.yaw) * Math.cos(p.pitch) };
  }

  function angleFromViewDeg(pos) {
    const cam = ctx.camera.position;
    const vx = pos.x - cam.x, vy = pos.y - cam.y, vz = pos.z - cam.z;
    const l = Math.hypot(vx, vy, vz) || 1e-6;
    const v = viewVector();
    const dot = (vx / l) * v.x + (vy / l) * v.y + (vz / l) * v.z;
    return Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI;
  }

  function hasLOS(toPos, fromPos) {
    const from = fromPos || ctx.camera.position;
    if (ctx.isBlockedLOS) {
      return !ctx.isBlockedLOS(from, toPos, null);
    }
    // Fallback local wall sample
    const W = ctx.world;
    const steps = Math.max(3, Math.ceil(Math.hypot(toPos.x - from.x, toPos.z - from.z) / 0.35));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const px = from.x + (toPos.x - from.x) * t, py = from.y + (toPos.y - from.y) * t, pz = from.z + (toPos.z - from.z) * t;
      for (const c of W.queryGrid(W.colGrid, px, pz, 0.05)) {
        if (c.enabled === false || c.tag !== 'wall') continue;
        if (px > c.minX + 0.02 && px < c.maxX - 0.02 && pz > c.minZ + 0.02 && pz < c.maxZ - 0.02 && py > c.minY + 0.02 && py < c.maxY - 0.02) return false;
      }
    }
    return true;
  }

  function isFlashOnTarget(pos, coneScale = 1.0) {
    const player = ctx.player;
    if (!player.flashOn || (ctx.game && ctx.game.batterySeconds <= 0)) return false;
    const fp = player.flashlight.position;
    const vx = pos.x - fp.x, vy = pos.y - fp.y, vz = pos.z - fp.z;
    const d = Math.hypot(vx, vy, vz);
    if (d > 19 || d < 0.2) return false;
    const fd = player.flashDir;
    const cosA = (vx / d) * fd.x + (vy / d) * fd.y + (vz / d) * fd.z;
    const halfAngle = player.flashlight.angle * 0.92 * coneScale;
    if (cosA < Math.cos(halfAngle)) return false;
    return hasLOS(pos, fp);
  }

  function isSoundLampLitNear(pos, maxDist = 7.0) {
    if (ctx.game && (ctx.game.fullDark || ctx.game.soundLampBrightness <= 0.001) && !ctx.atmosphere?.finaleRed) return false;
    for (const l of ctx.lamps) {
      if (l.kind !== 'sound' || l.level < 0.22) continue;
      if (l.pos.distanceTo(pos) < maxDist) return true;
    }
    return false;
  }

  function isLightningLit(pos, maxDist = 18) {
    if (!ctx.atmosphere || ctx.atmosphere.flash < 0.22) return false;
    return pos.distanceTo(ctx.camera.position) < maxDist;
  }

  function pickMount(opts = {}) {
    buildMountCatalog();
    const p = ctx.player.pos;
    const minD = opts.minDist ?? 3.0, maxD = opts.maxDist ?? 11.5;
    const minViewAngle = opts.minViewAngle ?? 30;
    const isMountLocked = (m) => {
      if (m.zone !== 'apt' || m.aptIndex < 0) return false;
      const ed = ctx.entryDoors3 && ctx.entryDoors3[m.aptIndex];
      return ed ? !!ed.locked : true;
    };
    const pool = [];
    for (const m of mountsCache) {
      if (isMountLocked(m)) continue;
      const dx = m.x - p.x, dy = m.y - (p.y + 1.4), dz = m.z - p.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < minD || d > maxD) continue;
      // Visual wall anomalies must always be on the player's current floor
      if (opts.sameFloorOnly !== false && Math.abs(m.floorY - p.y) > 1.5) continue;
      const va = angleFromViewDeg(m.pos);
      if (va < minViewAngle) continue;
      pool.push({ m, w: (opts.preferLitNearLamp ? (isNearSoundLampFixture(m.pos) ? 4 : 1) : 1) * (1 / (1 + Math.abs(d - (opts.idealDist || 6)) * 0.2)) });
    }
    if (!pool.length && opts.sameFloorOnly !== false) {
      // Relax view angle & distance, but stay on the same floor and prefer direct line of sight
      for (const m of mountsCache) {
        if (isMountLocked(m)) continue;
        if (Math.abs(m.floorY - p.y) > 1.5) continue;
        const d = m.pos.distanceTo(p);
        if (d >= 2.0 && d <= 14.0 && hasLOS(m.pos)) pool.push({ m, w: 1 });
      }
      if (!pool.length) {
        for (const m of mountsCache) {
          if (isMountLocked(m)) continue;
          if (Math.abs(m.floorY - p.y) > 1.5) continue;
          const d = m.pos.distanceTo(p);
          if (d >= 2.0 && d <= 13.0) pool.push({ m, w: 1 });
        }
      }
    }
    if (!pool.length) return null;
    let total = 0; for (const e of pool) total += e.w;
    let r = rng.range(0, total), chosen = pool[pool.length - 1].m;
    for (const e of pool) { r -= e.w; if (r <= 0) { chosen = e.m; break; } }
    return chosen;
  }

  function isNearSoundLampFixture(pos) {
    for (const l of ctx.lamps) {
      if (l.kind === 'sound' && Math.abs(l.pos.y - pos.y) < 3.4 && Math.hypot(l.pos.x - pos.x, l.pos.z - pos.z) < 7.0) return true;
    }
    return false;
  }

  function makeFramedPainting(w, h, mat, withFrame = true) {
    const group = new THREE.Group();
    const mMat = mat || new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mMat);
    mesh.receiveShadow = true; mesh.castShadow = false;
    mesh.position.z = 0.018;
    group.add(mesh);
    if (withFrame) {
      const fw = 0.045, fd = 0.035;
      const bars = [
        [w + fw * 2, fw, fd, 0, h / 2 + fw / 2, fd / 2 + 0.004],
        [w + fw * 2, fw, fd, 0, -h / 2 - fw / 2, fd / 2 + 0.004],
        [fw, h, fd, -w / 2 - fw / 2, 0, fd / 2 + 0.004],
        [fw, h, fd, w / 2 + fw / 2, 0, fd / 2 + 0.004]
      ].map(([bw, bh, bd, x, y, z]) => {
        const g = new THREE.BoxGeometry(bw, bh, bd);
        g.translate(x, y, z);
        const ng = g.toNonIndexed(); g.dispose();
        return ng;
      });
      const frameGeo = mergeGeometries(bars, false);
      bars.forEach(g => g.dispose());
      const frame = new THREE.Mesh(frameGeo, shared.frameMat);
      frame.castShadow = false; frame.receiveShadow = true;
      group.add(frame);
      group.userData.frame = frame;
    }
    return { group, mesh, mat: mMat };
  }

  function addRecord(rec) {
    rec.disposed = false;
    activeRecords.push(rec);
    state.activeObjects = activeRecords.length;
    return rec;
  }

  function disposeGroupGeometries(group) {
    const geos = new Set();
    group.traverse(o => {
      if (o.isMesh && o.geometry) geos.add(o.geometry);
    });
    for (const g of geos) g.dispose();
  }

  // ==================== 1. JUMPSCARE ====================
  function spawnJumpscare(variantIdx = null) {
    initShared();
    const idx = variantIdx !== null ? variantIdx : rng.int(0, JUMPSCARE_KEYS.length - 1);
    const key = JUMPSCARE_KEYS[idx];
    const credit = IMAGE_CREDITS[key];
    const aspect = credit ? credit.h / credit.w : 0.926;
    const mount = pickMount({ minDist: 3.4, maxDist: 11.5, minViewAngle: 34, sameFloorOnly: true }) || pickMount({ minDist: 2.8, maxDist: 13, minViewAngle: 12 });
    if (!mount) return null;

    const w = 1.0, h = w * aspect;
    const mat = new THREE.MeshStandardMaterial({ map: getTex(ctx, key), roughness: 0.9, metalness: 0 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(mount.x + mount.nx * 0.022, mount.y, mount.z + mount.nz * 0.022);
    mesh.rotation.y = Math.atan2(mount.nx, mount.nz);
    mesh.receiveShadow = true;
    mesh.visible = false;
    ctx.scene.add(mesh);

    const rec = {
      type: 'jumpscare', variantKey: key, variantIndex: idx, mesh, mount, mat,
      revealed: false, revealTimer: 0, age: 0, life: 0, moves: 0, removeAt: Infinity, revealCount: 0,
      cleanup() {
        if (mesh.parent) mesh.parent.remove(mesh);
        mesh.geometry.dispose(); mat.dispose();
      }
    };
    state.spawnCounts.jumpscare++;
    recordSpawn('jumpscare', { variantKey: key, pos: { x: mesh.position.x, y: mesh.position.y, z: mesh.position.z } });
    return addRecord(rec);
  }

  function updateJumpscare(rec, dt) {
    rec.life += dt;
    if (rec.revealed) {
      rec.revealTimer -= dt;
      if (rec.revealTimer <= 0) {
        rec.mesh.visible = false;
        rec.revealed = false;
        rec.removeAt = rec.life + 0.4;
      }
    } else if (Number.isFinite(rec.removeAt)) {
      rec._done = rec.life >= rec.removeAt;
    } else {
      rec.age += dt;
      const pos = rec.mesh.position;
      const dPlayer = pos.distanceTo(ctx.camera.position);
      const litByFlash = dPlayer < 9.0 && isFlashOnTarget(pos, 1.05);
      const litByLightning = dPlayer < 15 && isLightningLit(pos) && angleFromViewDeg(pos) < 58 && hasLOS(pos);
      if (litByFlash || litByLightning) {
        rec.revealed = true;
        rec.revealTimer = litByFlash ? 0.48 : 0.26;
        rec.revealCount++;
        rec.mesh.visible = true;
        state.jumpscareReveals++;
        // Let the thunder carry lightning reveals. Never stack a metal hit,
        // a breath and a forced camera shake on every glimpse.
        if (!litByLightning) ctx.audio.playClip('breath_agitated', {
          pos: { x: pos.x, y: pos.y, z: pos.z }, volume: 0.46, rate: 0.93,
          refDist: 1.8, tag: 'js_breath', priority: true
        });
        state.lastJumpscare = { variantKey: rec.variantKey, pos: { x: pos.x, y: pos.y, z: pos.z }, revealedAt: ctx.game ? ctx.game.playTime : 0, byFlash: litByFlash };
      } else if (rec.age > 24) {
        // Never illuminated -> creepily moves to a new hiding wall nearby (up to 2 times then expires quietly)
        if ((rec.moves || 0) >= 2) { rec.mesh.visible = false; rec._done = true; return; }
        rec.moves = (rec.moves || 0) + 1;
        const nm = pickMount({ minDist: 3.0, maxDist: 12, minViewAngle: 30 });
        if (nm) {
          rec.mount = nm;
          rec.mesh.position.set(nm.x + nm.nx * 0.022, nm.y, nm.z + nm.nz * 0.022);
          rec.mesh.rotation.y = Math.atan2(nm.nx, nm.nz);
          state.jumpscareRelocations++;
        }
        rec.age = 0;
      }
    }
  }

  // ==================== 2. DUAL IMAGE ====================
  function spawnDualImage(variantIdx = null) {
    initShared();
    const id = variantIdx !== null ? variantIdx + 1 : DUAL_IDS[rng.int(0, DUAL_IDS.length - 1)];
    const mount = pickMount({ minDist: 3.0, maxDist: 11, minViewAngle: 22, preferLitNearLamp: true });
    if (!mount) return null;
    const nKey = `dual_${id}_normal`, hKey = `dual_${id}_horror`;
    const mat = new THREE.MeshStandardMaterial({ map: getTex(ctx, nKey), roughness: 0.78, metalness: 0 });
    const { group, mesh } = makeFramedPainting(0.76, 0.95, mat, true);
    group.position.set(mount.x, mount.y, mount.z);
    group.rotation.y = Math.atan2(mount.nx, mount.nz);
    ctx.scene.add(group);

    const rec = {
      type: 'dualImage', variantId: id, group, mesh, mat, mount,
      normalTex: getTex(ctx, nKey), horrorTex: getTex(ctx, hKey),
      currentSkin: 'normal', darkSwitched: false, darkTimer: 0, horrorHoldTimer: 0,
      wasLit: false, litNow: false, switchedCount: 0, visible: true, age: 0,
      setSkin(which) {
        if (rec.currentSkin === which) return;
        rec.currentSkin = which;
        rec.mat.map = which === 'horror' ? rec.horrorTex : rec.normalTex;
      },
      cleanup() {
        if (group.parent) group.parent.remove(group);
        disposeGroupGeometries(group);
        mat.dispose();
      }
    };
    state.spawnCounts.dualImage++;
    recordSpawn('dualImage', { variantId: id, pos: { x: mount.x, y: mount.y, z: mount.z } });
    return addRecord(rec);
  }

  function updateDualImage(rec, dt) {
    rec.age += dt;
    const pos = new THREE.Vector3();
    rec.group.getWorldPosition(pos);
    const litNow = isFlashOnTarget(pos, 1.1) || isSoundLampLitNear(pos, 7.2) || isLightningLit(pos);
    rec.litNow = litNow;

    if (rec.horrorHoldTimer > 0) {
      rec.horrorHoldTimer -= dt;
      rec.setSkin('horror');
      if (rec.horrorHoldTimer <= 0) {
        rec.setSkin('normal');
        rec.darkSwitched = false; rec.darkTimer = 0;
      }
    } else if (litNow) {
      if (!rec.wasLit && rec.darkSwitched) {
        // Player relights the painting after it changed in the dark -> horror face revealed for a few seconds!
        rec.horrorHoldTimer = 2.6 + rng.next() * 1.4;
        rec.darkSwitched = false;
        rec.setSkin('horror');
        rec.switchedCount++;
        state.dualSwitches++;

        if (ctx.fireHook) ctx.fireHook('dualImageSwitch', { variantId: rec.variantId, skin: 'horror' });
      } else {
        rec.setSkin('normal');
      }
      rec.darkTimer = 0;
    } else {
      rec.darkTimer += dt;
      if (rec.darkTimer >= 0.7 && !rec.darkSwitched && angleFromViewDeg(pos) > 64) {
        rec.darkSwitched = true;
        rec.setSkin('horror');
        state.dualDarkSwaps++;
      }
    }
    rec.wasLit = litNow;
  }

  // ==================== 3. GAZE ====================
  function spawnGaze(variantIdx = null) {
    initShared();
    const idx = variantIdx !== null ? variantIdx : rng.int(0, GAZE_SPECS.length - 1);
    const spec = GAZE_SPECS[idx];
    const mount = pickMount({ minDist: 2.8, maxDist: 10, minViewAngle: 20, preferLitNearLamp: true }) || pickMount({ minDist: 2.5, maxDist: 12, minViewAngle: 0 });
    if (!mount) return null;
    const mat = new THREE.MeshStandardMaterial({ map: getTex(ctx, spec.key), roughness: 0.82, metalness: 0 });
    const w = 0.72, h = 0.90;
    const { group, mesh } = makeFramedPainting(w, h, mat, true);
    group.position.set(mount.x, mount.y, mount.z);
    group.rotation.y = Math.atan2(mount.nx, mount.nz);

    const pupils = [];
    for (const [u, v] of spec.eyes) {
      const bx = (u - 0.5) * w, by = (0.5 - v) * h;
      const pGeo = new THREE.CircleGeometry(0.0155, 16);
      const pm = new THREE.Mesh(pGeo, shared.pupilMat);
      pm.position.set(bx, by, 0.024); // just in front of painting plane (which is at z=0.018)
      group.add(pm);
      pupils.push({ mesh: pm, bx, by });
    }
    ctx.scene.add(group);

    const rec = {
      type: 'gaze', variantId: idx + 1, group, mesh, mat, mount, pupils,
      offsetX: 0, offsetY: 0, aimAngleDeg: 0, lastTrackAt: 0,
      cleanup() {
        if (group.parent) group.parent.remove(group);
        disposeGroupGeometries(group);
        mat.dispose();
      }
    };
    state.spawnCounts.gaze++;
    recordSpawn('gaze', { variantId: idx + 1, pos: { x: mount.x, y: mount.y, z: mount.z } });
    return addRecord(rec);
  }

  function updateGaze(rec, dt) {
    const gpos = new THREE.Vector3();
    rec.group.getWorldPosition(gpos);
    const cam = ctx.camera.position;
    // Vector from painting center to viewer in painting local frame (rotate by -rotY around Y)
    const rot = rec.group.rotation.y;
    const wx = cam.x - gpos.x, wz = cam.z - gpos.z, wy = cam.y - gpos.y;
    // Inverse of Three.js Y rotation: localX = wx*cos(rot) - wz*sin(rot); localZ = wx*sin(rot) + wz*cos(rot)
    const cosR = Math.cos(rot), sinR = Math.sin(rot);
    const lx = wx * cosR - wz * sinR;
    const lz = wx * sinR + wz * cosR;
    const relYaw = Math.atan2(lx, Math.max(0.05, lz)); // positive when viewer on painting's local +X side
    const relPitch = Math.atan2(wy, Math.hypot(lx, lz));
    const maxX = 0.0125, maxY = 0.0068;
    const offX = Math.max(-1, Math.min(1, relYaw / 0.95)) * maxX;
    const offY = Math.max(-1, Math.min(1, relPitch / 0.7)) * maxY;
    rec.offsetX = +offX.toFixed(5);
    rec.offsetY = +offY.toFixed(5);
    rec.aimAngleDeg = +(relYaw * 180 / Math.PI).toFixed(2);
    rec.lastTrackAt = ctx.game ? ctx.game.playTime : 0;
    for (const p of rec.pupils) p.mesh.position.set(p.bx + offX, p.by + offY, 0.024);
    state.gazeTrackTicks++;
    // Compute gaze direction vector in world space for audit: pupil look direction ~ forward + right*(offX/maxX)*0.45
    const nx = Math.sin(rot), nz = Math.cos(rot); // local +Z normal in world
    rec.gazeDirWorld = { x: nx + cosR * (offX / maxX) * 0.5, z: nz - sinR * (offX / maxX) * 0.5 };
    void dt;
  }

  // ==================== 4. BACKROOMS ENTITY APPARITION ====================
  const watcherPool = [];
  function getWatcherModel(variant) {
    let m = watcherPool.find(x => x._variant === variant);
    if (!m) {
      m = buildEntityModel(ctx, variant === 1 ? { tint: 0x808080, skinScale: 0.9 } : { tint: 0xffffff, skinScale: 1.1 });
      m._variant = variant;
      m.root.visible = false;
      ctx.scene.add(m.root);
      watcherPool.push(m);
    }
    return m;
  }

  function spawnBackroomsEntity(variantIdx = null) {
    const variant = variantIdx !== null ? variantIdx : rng.int(0, 1);
    const model = getWatcherModel(variant);
    const p = ctx.player.pos;
    let spot = null, spotRoom = null;

    if (ctx.backrooms3 && ctx.backrooms3.contains(p)) {
      // Inside backrooms: stand at far end of corridor / room doorway
      const br = ctx.backrooms3;
      const candidates = [];
      for (const r of br.rooms) {
        if (r.isSecretBr) continue;
        const cx = (r._worldBounds.minX + r._worldBounds.maxX) / 2, cz = (r._worldBounds.minZ + r._worldBounds.maxZ) / 2;
        const d = Math.hypot(cx - p.x, cz - p.z);
        if (d >= 6 && d <= 17) candidates.push({ x: cx, z: cz, y: r.floorY, name: r.name });
      }
      candidates.sort((a, b) => Math.abs(Math.hypot(a.x - p.x, a.z - p.z) - 10) - Math.abs(Math.hypot(b.x - p.x, b.z - p.z) - 10));
      spot = candidates.find(c => passablePoint(ctx, c.x, c.z, c.y, 0.24));
      if (spot) spotRoom = spot.name;
    }
    if (!spot) {
      // Stairwell landing or apartment room point 7-13m away on a nearby floor, off crosshair
      const fy = Math.max(0, Math.min(18, Math.round(p.y / 1.5) * 1.5));
      const cands = [
        { x: -0.95, z: 0.95, y: fy }, { x: 0.95, z: 0.95, y: fy },
        { x: 0, z: -4.35, y: Math.min(16.5, fy + 1.5) },
        { x: -1.15, z: 4.6, y: fy }, { x: 1.15, z: 4.6, y: fy }
      ];
      // Also include nearby unlocked room freePoints
      for (const apt of ctx.apartments3) {
        const ed = ctx.entryDoors3[apt.aptIndex];
        if (!ed || ed.locked || Math.abs(apt.y0 - fy) > 1.2) continue;
        for (const r of apt.rooms) {
          if (r.isSecret || r.isMezz || !r.freePoint) continue;
          const wx = apt.planToWorldX(r.freePoint.u), wz = r.freePoint.z;
          const d = Math.hypot(wx - p.x, wz - p.z);
          if (d >= 6.5 && d <= 13.5) cands.push({ x: wx, z: wz, y: r.floorY, name: apt.num + ' ' + r.name });
        }
      }
      const good = cands.filter(c => {
        if (!Number.isFinite(c.x) || !Number.isFinite(c.y) || !Number.isFinite(c.z)) return false;
        const d = Math.hypot(c.x - p.x, c.z - p.z);
        if (d < 5.5 || d > 14) return false;
        if (Math.abs(c.y - p.y) > 3.2) return false;
        const ang = angleFromViewDeg({ x: c.x, y: c.y + 1.4, z: c.z });
        return ang >= 18 && passablePoint(ctx, c.x, c.z, c.y, 0.24);
      });
      if (good.length) spot = rng.pick(good);
    }
    if (!spot) {
      // Last resort: stand on clear floor 7m to side
      const sideDir = rng.chance(0.5) ? 1 : -1;
      const sx = p.x + Math.cos(p.yaw) * sideDir * 7, sz = p.z - Math.sin(p.yaw) * sideDir * 7;
      const np = ctx.navGraph ? ctx.navGraph.nearestPassablePoint(sx, sz, p.y, 0.25) : null;
      spot = { x: np ? np.x : sx, z: np ? np.z : sz, y: p.y, name: '走廊远处' };
    }

    const sy = Number.isFinite(spot.y) ? spot.y : p.y;
    spot.y = sy;
    model.root.position.set(spot.x, sy, spot.z);
    model.root.rotation.y = Math.atan2(p.x - spot.x, p.z - spot.z);
    model.root.visible = true;
    model.animate(0, 0, 'idle');

    const rec = {
      type: 'backroomsEntity', variantId: variant, model, spot, age: 0, lifeMax: 9 + rng.next() * 4,
      flashExposure: 0, vanished: false, goneAt: Infinity, inBackroomsZone: !!(ctx.backrooms3 && ctx.backrooms3.contains(p)),
      cleanup() { model.root.visible = false; }
    };
    // Play eerie low wind/breath cue from its direction so player knows to look (without showing on HUD)
    ctx.audio.playClip('breath_heavy', { pos: { x: spot.x, y: sy + 1.7, z: spot.z }, volume: 0.6, refDist: 2.5, maxDist: 30, tag: 'br_entity_breath' });
    state.spawnCounts.backroomsEntity++;
    recordSpawn('backroomsEntity', { variantId: variant, pos: { x: spot.x, y: spot.y, z: spot.z }, spotRoom });
    return addRecord(rec);
  }

  function vanishBackroomsEntity(rec, reason) {
    if (rec.vanished) return;
    rec.vanished = true;
    rec.model.root.visible = false;
    rec.goneAt = rec.age + 0.6;
    state.backroomsEntityVanishCount++;
    // Receding footsteps burst moving away (unseen movement)
    const s = rec.spot, p = ctx.player.pos;
    const away = new THREE.Vector3(s.x - p.x, 0, s.z - p.z).normalize();
    if (reason !== 'age') {
      ctx.audio.playClip('step_concrete_walk', { pos: { x: s.x + away.x * 3, y: s.y + 0.2, z: s.z + away.z * 3 }, volume: 0.8, rate: 1.3, refDist: 2.0, tag: 'br_entity_flee' });
    }
    ctx.audio.playClip('metal_hit', { pos: { x: s.x, y: s.y + 1.2, z: s.z }, volume: 0.4, rate: 0.5, tag: 'br_entity_gone' });
  }

  function updateBackroomsEntity(rec, dt) {
    rec.age += dt;
    if (rec.vanished) { if (rec.age >= rec.goneAt) rec._done = true; return; }
    const p = ctx.player.pos, mp = rec.model.root.position;
    modelFacePlayer(rec.model, p);
    rec.model.animate(rec.age, 0, 'idle');
    const d = mp.distanceTo(p);
    // Only twitch visibly when within lighting (lightning/flash/lamp) — mesh is non-emissive so physics handles visibility
    if (d < 4.2) { vanishBackroomsEntity(rec, 'approach'); return; }
    if (isFlashOnTarget(new THREE.Vector3(mp.x, mp.y + 1.4, mp.z), 1.05) && d < 14) {
      rec.flashExposure += dt;
      // Shudder under flashlight beam
      rec.model.head.rotation.z += Math.sin(rec.age * 47) * 0.25;
      if (rec.flashExposure > 1.6) { vanishBackroomsEntity(rec, 'flashlight'); return; }
    } else {
      rec.flashExposure = Math.max(0, rec.flashExposure - dt * 0.5);
    }
    if (rec.age >= rec.lifeMax) vanishBackroomsEntity(rec, 'age');
  }

  function modelFacePlayer(model, p) {
    const dx = p.x - model.root.position.x, dz = p.z - model.root.position.z;
    model.root.rotation.y = Math.atan2(dx, dz);
  }

  // ==================== 5. IMPOSSIBLE ROOM / FLOOR (楼内墙面上突然出现的真实传送门) ====================
  // 在玩家楼内附近的实体墙面（楼道平台 -> 不存在的楼层门；住户房内 -> 不存在的房间门）突然刷出一扇本不该存在的门。
  // 门出现后自行吱呀开一半，门后连通异空间；找到电池/退出全黑且无遗留钥匙时，门从墙上消失、恢复原墙。
  function spawnImpossibleRoom(variantIdx = null) {
    const variant = variantIdx !== null ? variantIdx : rng.int(0, 1);
    const br = ctx.backrooms3;
    if (!br || !br.spawnPortalNearPlayer) return null;
    const prefer = variant === 0 ? 'floor' : 'room';
    const portal = br.spawnPortalNearPlayer('anomaly', prefer, { maxPortals: 3 });
    if (!portal) return null;

    state.impossibleDoorCount++;
    const meta = {
      type: 'impossibleRoomMeta', isMeta: true, variantId: variant,
      portalId: portal.id, portalKind: portal.kind, doorId: portal.door.id, plateText: portal.plateText,
      cleanup() { /* portal lifetime governed by backrooms.js guards (player inside / uncollected keys) */ }
    };
    state.spawnCounts.impossibleRoom++;
    recordSpawn('impossibleRoom', { variantId: variant, portalKind: portal.kind, doorId: portal.door.id, plateText: portal.plateText, pos: { x: portal.face.x, y: portal.floorY, z: portal.face.z } });
    addRecord(meta);
    return meta;
  }

  // ==================== 6. ROOM MUTATION (中式祭典 / 灵堂) ====================
  function findAltarSpot(room, apt) {
    const side = apt.side;
    const sizes = [{ w: 1.32, d: 0.54 }, { w: 1.05, d: 0.48 }];
    const keepsAll = (apt._roomKeep.get(room.id) || []);
    const placed = (apt._placedFurn.get(room.id) || []);
    const cab = room._hideCabinet;
    const cabZones = cab ? [cab.urPlan, cab.frontZonePlan].filter(Boolean) : [];
    const overlap = (a, b, pad = 0) => a.u0 < b.u1 + pad && a.u1 > b.u0 - pad && a.z0 < b.z1 + pad && a.z1 > b.z0 - pad;
    // Special keeps only (hatch/loft/balcony), plus narrow doorway center strips — altar just must not block walk paths (walkGrid verifies)
    const doorwayStrips = [];
    for (const po of (apt._plannedDoors || [])) {
      if (po.aId !== room.id && po.bId !== room.id) continue;
      if (po.axis === 'z') doorwayStrips.push({ u0: po.fixedPlan - 0.5, u1: po.fixedPlan + 0.5, z0: po.cZ - po.w / 2 - 0.05, z1: po.cZ + po.w / 2 + 0.05 });
      else doorwayStrips.push({ u0: po.cPlan - po.w / 2 - 0.05, u1: po.cPlan + po.w / 2 + 0.05, z0: po.fixedPlan - 0.5, z1: po.fixedPlan + 0.5 });
    }
    const specialKeeps = keepsAll.filter(k => {
      const w = k.u1 - k.u0, d = k.z1 - k.z0;
      return !(d < 2.2 && w < 3.0 && (w > 1.4 || d > 1.4)) && (w * d) < 1.0 ? false : !doorwayStrips.some(ds => Math.abs((ds.u0 + ds.u1) / 2 - (k.u0 + k.u1) / 2) < 0.2 && Math.abs((ds.z0 + ds.z1) / 2 - (k.z0 + k.z1) / 2) < 0.2);
    });

    for (const sz of sizes) {
      const { w, d } = sz;
      const cands = [];
      // Wall-hugging candidates first, then interior grid fallback
      for (const inward of [{ iu: 1, iz: 0 }, { iu: -1, iz: 0 }, { iu: 0, iz: 1 }, { iu: 0, iz: -1 }]) {
        for (let i = 0; i < 10; i++) {
          const t = 0.1 + 0.8 * i / 9;
          const fdu = Math.abs(inward.iu) ? d : w, fdz = Math.abs(inward.iz) ? d : w;
          let uc, zc;
          if (inward.iu !== 0) { uc = (inward.iu > 0 ? room.u0 + 0.12 : room.u1 - 0.12) + inward.iu * fdu / 2; zc = room.z0 + 0.25 + (room.z1 - room.z0 - 0.5) * t; }
          else { zc = (inward.iz > 0 ? room.z0 + 0.12 : room.z1 - 0.12) + inward.iz * fdz / 2; uc = room.u0 + 0.25 + (room.u1 - room.u0 - 0.5) * t; }
          cands.push({ uc, zc, inward });
        }
      }
      for (let zc = room.z0 + 0.5; zc <= room.z1 - 0.5; zc += 0.35) for (let uc = room.u0 + 0.5; uc <= room.u1 - 0.5; uc += 0.35) {
        cands.push({ uc, zc, inward: { iu: 0, iz: 1 } });
      }

      for (const c of cands) {
        const fdu = Math.abs(c.inward.iu) ? d : w, fdz = Math.abs(c.inward.iz) ? d : w;
        const ur = { u0: c.uc - fdu / 2, u1: c.uc + fdu / 2, z0: c.zc - fdz / 2, z1: c.zc + fdz / 2 };
        if (ur.u0 < room.u0 + 0.14 || ur.u1 > room.u1 - 0.14 || ur.z0 < room.z0 + 0.14 || ur.z1 > room.z1 - 0.14) continue;
        if (specialKeeps.some(k => overlap(ur, k, -0.02))) continue;
        if (doorwayStrips.some(k => overlap(ur, k, 0))) continue;
        if (placed.some(p => overlap(ur, p, 0.04))) continue;
        if (cabZones.some(z => overlap(ur, z, 0.2))) continue;
        const g = apt._computeRoomWalkGrid(room, [ur]);
        if (!g.ok) continue;
        const wx = apt.planToWorldX(c.uc), wz = c.zc;
        const rotY = Math.atan2(side * c.inward.iu, c.inward.iz);
        return { ur, wx, wz, rotY, w, d, inward: c.inward };
      }
    }
    return null;
  }

  function buildRitualAltar(room, spot, variant) {
    const isRed = variant === 1;
    const group = new THREE.Group();
    group.position.set(spot.wx, room.floorY, spot.wz);
    group.rotation.y = spot.rotY;
    ctx.scene.add(group);

    const box = (mat, w, h, d, x, yB, z, parent = group, rx = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, yB + h / 2, z);
      if (rx) m.rotation.x = rx;
      m.castShadow = false; m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    const cyl = (mat, rt, rb, h, x, yB, z, seg = 12) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
      m.position.set(x, yB + h / 2, z);
      m.receiveShadow = true;
      group.add(m);
      return m;
    };

    // Altar table (供桌) + red cloth
    box(shared.ritualWoodMat, spot.w, 0.05, spot.d, 0, 0.82, 0);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(shared.ritualWoodMat, 0.05, 0.82, 0.05, sx * (spot.w / 2 - 0.06), 0, sz * (spot.d / 2 - 0.06));
    box(shared.redClothMat, spot.w + 0.02, 0.012, spot.d + 0.02, 0, 0.87, 0);
    box(shared.redClothMat, spot.w - 0.06, 0.62, 0.014, 0, 0.24, spot.d / 2 + 0.006);

    // Freestanding ritual backdrop screen (灵屏) on back edge of altar -> never floats in mid-air, always attached to altar
    const bz = -spot.d / 2 + 0.035;
    const frameH = 1.98;
    box(shared.ritualWoodMat, 0.05, frameH, 0.05, -0.62, 0, bz);
    box(shared.ritualWoodMat, 0.05, frameH, 0.05, 0.62, 0, bz);
    box(shared.ritualWoodMat, 1.32, 0.055, 0.055, 0, frameH - 0.055, bz);
    // Dark backing board behind portrait & characters so it reads clearly in flashlight
    box(shared.impDoorDarkMat, 1.16, 1.12, 0.02, 0, 0.86, bz + 0.012);

    // Memorial portrait on backing board — per-altar material so each portrait can animate to horror independently
    box(shared.impDoorDarkMat, 0.34, 0.45, 0.03, 0, 0.89, bz + 0.03);
    const portraitMat = new THREE.MeshStandardMaterial({ map: getTex(ctx, 'gaze_2'), color: 0x9d9d9d, roughness: 0.85, emissive: 0x000000 });
    const pm = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.38), portraitMat);
    pm.position.set(0, 1.11, bz + 0.048);
    group.add(pm);
    // Traditional black mourning gauze ribbon (黑纱) draped across top corner of memorial portrait
    const gauze = box(shared.blackClothMat, 0.38, 0.055, 0.012, -0.015, 1.24, bz + 0.058);
    gauze.rotation.z = -0.38;

    // 奠/祭 plaque on upper part of backdrop + side banners hanging from crossbar
    box(isRed ? shared.dianRedMat : shared.dianWhiteMat, 0.3, 0.3, 0.01, 0, 1.56, bz + 0.035);
    box(isRed ? shared.bannerRedL : shared.bannerWhiteL, 0.22, 0.86, 0.01, -0.42, 0.98, bz + 0.03);
    box(isRed ? shared.bannerRedR : shared.bannerWhiteR, 0.22, 0.86, 0.01, 0.42, 0.98, bz + 0.03);
    // White paper flowers / red silk balls along crossbar
    for (const fx of [-0.52, -0.26, 0, 0.26, 0.52]) {
      const fl = new THREE.Mesh(new THREE.IcosahedronGeometry(0.042, 1), shared.whiteFlowerMat);
      fl.position.set(fx, frameH - 0.04, bz + 0.04);
      group.add(fl);
    }

    // White candles pair + small orange flames (non-emissive material, lit by flashlight; animated flicker)
    const flames = [];
    for (const cx of [-0.44, 0.44]) {
      cyl(shared.bronzeMat, 0.042, 0.05, 0.035, cx, 0.88, 0.04, 10);
      cyl(shared.whiteCandleMat, 0.022, 0.024, 0.2, cx, 0.915, 0.04, 10);
      const fl = new THREE.Mesh(new THREE.ConeGeometry(0.011, 0.035, 8), shared.flameMat);
      fl.position.set(cx, 1.135, 0.04);
      group.add(fl);
      flames.push(fl);
    }
    // Incense smoke wisps (non-emissive MeshStandardMaterial — only visible when flashlight/lamp/lightning shines on them)
    const smokePuffs = [];
    const smokeGeo = new THREE.IcosahedronGeometry(0.028, 1);
    for (let s = 0; s < 3; s++) {
      const sm = new THREE.Mesh(smokeGeo, shared.smokeMat);
      sm.position.set(0, 1.28 + s * 0.26, 0.14);
      group.add(sm);
      smokePuffs.push(sm);
    }

    // Incense burner + 3 incense sticks
    cyl(shared.bronzeMat, 0.075, 0.06, 0.075, 0, 0.88, 0.14, 14);
    for (let s = -1; s <= 1; s++) cyl(shared.incenseMat, 0.0035, 0.0035, 0.23, s * 0.018, 0.94, 0.14 + (s === 0 ? -0.01 : 0.01), 6);

    // Scattered spirit money on floor in front of altar (merged into 1 mesh)
    const moneyGeos = [];
    for (let i = 0; i < 20; i++) {
      const g = new THREE.BoxGeometry(0.095, 0.0015, 0.135);
      const rx = ((i * 0.37) % 1 - 0.5) * 1.6, rz = 0.36 + ((i * 0.53) % 1) * 0.8;
      g.rotateY(i * 1.3);
      g.translate(rx, 0.012, rz);
      moneyGeos.push(g.toNonIndexed());
      g.dispose();
    }
    const moneyMerged = mergeGeometries(moneyGeos, false);
    moneyGeos.forEach(g => g.dispose());
    group.add(new THREE.Mesh(moneyMerged, shared.moneyMat));

    // Static collider for altar table (exact AABB of rotated footprint, tag 'altar', disabled on cleanup)
    const halfW = Math.abs(spot.w * Math.cos(spot.rotY)) / 2 + Math.abs(spot.d * Math.sin(spot.rotY)) / 2;
    const halfD = Math.abs(spot.w * Math.sin(spot.rotY)) / 2 + Math.abs(spot.d * Math.cos(spot.rotY)) / 2;
    const col = ctx.world.addCollider(spot.wx - halfW, spot.wx + halfW, room.floorY, room.floorY + 1.96, spot.wz - halfD, spot.wz + halfD, 'altar');

    return { group, col, flames, smokePuffs, portraitMat, pm };
  }

  function mutateRoom(room, apt, variantIdx = null, source = 'scheduler') {
    if (!room || !apt || room.isSecret || room.isBackrooms) return null;
    const variant = variantIdx !== null ? variantIdx : rng.int(0, 1);
    const spot = findAltarSpot(room, apt);
    if (!spot) return null;
    const built = buildRitualAltar(room, spot, variant);
    const { group, col } = built;
    const g = ctx.game;

    const rec = {
      type: 'roomMutation', variantId: variant, group, colliders: [col], room, apt, spot,
      portraitMat: built.portraitMat, pm: built.pm, flames: built.flames, smokePuffs: built.smokePuffs,
      flutter: [], scatterCount: 0, awakened: false, portraitHorrorTimer: 0, lastClapAnswerAt: -99,
      bellDone: false, closeCryDone: false, lastScatterAt: -99, animTime: rng.next() * 20,
      normalPortraitTex: getTex(ctx, 'gaze_2'), horrorPortraitTex: getTex(ctx, 'dual_2_horror'),
      playerInRoomAtSpawn: false,
      cleanup() {
        for (const f of rec.flutter) { if (f.mesh.parent) f.mesh.parent.remove(f.mesh); f.mesh.geometry.dispose(); }
        rec.flutter.length = 0;
        if (group.parent) group.parent.remove(group);
        disposeGroupGeometries(group);
        rec.portraitMat.dispose();
        for (const c of rec.colliders) { if (c && c.enabled !== false) { c.enabled = false; state.disabledCollidersOnCleanup++; } }
      }
    };

    // Deep bell-like toll from real metallic recording pitch-shifted + interior wind swell
    if (ctx.game && ctx.game.playTime - lastRitualBellAt > 6) {
      lastRitualBellAt = ctx.game.playTime;
      ctx.audio.playClip('metal_hit', { pos: { x: spot.wx, y: room.floorY + 1.2, z: spot.wz }, volume: 0.85, rate: 0.42, refDist: 3.0, maxDist: 45, reverbSend: 0.8, tag: 'ritual_bell' });
      ctx.audio.playClip('wind_interior', { pos: { x: spot.wx, y: room.floorY + 2.2, z: spot.wz }, volume: 0.32, refDist: 4.0, tag: 'ritual_wind' });
    }

    state.roomMutationCount++;
    state.roomMutationThisSession++;
    state.cooldowns.roomMutation = ctx.game ? ctx.game.playTime + 60 : 0;
    recordSpawn('roomMutation', { variantId: variant, roomName: room.name, aptNum: apt.num, pos: { x: spot.wx, y: room.floorY, z: spot.wz }, source });
    return addRecord(rec);
  }

  function spawnRoomMutation(variantIdx = null, allowCurrentUnvisited = true) {
    const g = ctx.game;
    if (!g) return null;
    const visits = g.roomVisits || new Map();
    const p = ctx.player.pos;
    const cands = [];
    for (const apt of ctx.apartments3) {
      const ed = ctx.entryDoors3[apt.aptIndex];
      if (!ed || ed.locked) continue;
      for (const r of apt.rooms) {
        if (r.isSecret || r.isBackrooms || r.isMezz || r.role === 'foyer' || !r.freePoint) continue;
        const rk = apt.aptIndex + ':' + r.id;
        const info = visits.get(rk);
        const visited = info && info.count >= 1;
        if (!visited && !allowCurrentUnvisited) continue;
        if (activeRecords.some(rec => rec.type === 'roomMutation' && rec.room === r)) continue;
        const d = Math.hypot(apt.planToWorldX(r.freePoint.u) - p.x, r.z0 - p.z) + Math.abs(r.floorY - p.y) * 2.5;
        if (d > 45) continue;
        // Strongly prefer player's current or recently visited rooms so altars appear where the player actually goes
        const isCurrent = Math.abs(r.floorY - p.y) < 1.2 && apt.planToWorldX(r.u0) !== apt.planToWorldX(r.u1) && (r.u0 - 0.3 <= Math.abs(p.x) - 2.2 && Math.abs(p.x) - 2.2 <= r.u1 + 0.3 && r.z0 - 0.3 <= p.z && p.z <= r.z1 + 0.3);
        cands.push({ r, apt, d, prefer: isCurrent ? 2 : (info && info.count >= 2 ? 1 : 0) });
      }
    }
    cands.sort((a, b) => (b.prefer - a.prefer) || (a.d - b.d));
    const top = cands.slice(0, Math.min(8, cands.length));
    for (const c of top) {
      const rec = mutateRoom(c.r, c.apt, variantIdx, 'scheduler');
      if (rec) return rec;
    }
    return null;
  }

  // Make Chinese ritual altars ACTIVE during darkness punishment: black-gauze memorial portrait turning horror,
  // candle flicker, rising incense smoke, falling spirit money paper, temple bell / paper rustle / weeping audio stages.
  function updateRitual(rec, dt) {
    rec.animTime += dt;
    const t = rec.animTime;
    const g = ctx.game, pPos = ctx.player.pos;
    const ax = rec.spot.wx, ay = rec.room.floorY, az = rec.spot.wz;
    const d = Math.hypot(pPos.x - ax, pPos.z - az);
    const dy = Math.abs(pPos.y - ay);

    // Candle flames sway & flicker harder as player approaches
    for (let i = 0; i < rec.flames.length; i++) {
      const fl = rec.flames[i];
      const boost = d < 6 ? (1 + (6 - d) * 0.22) : 1;
      fl.scale.set(0.85 + Math.sin(t * 23 + i * 4) * 0.2, (0.8 + Math.sin(t * 17 + i * 7) * 0.32) * boost, 0.85);
      fl.rotation.z = Math.sin(t * 11 + i * 3) * (d < 5 ? 0.42 : 0.16);
    }
    // Incense smoke rises & expands gently (only visible under player light sources since non-emissive)
    for (let i = 0; i < rec.smokePuffs.length; i++) {
      const sm = rec.smokePuffs[i], f = ((t * 0.16 + i * 0.33) % 1);
      sm.position.set(Math.sin(t * 1.3 + i * 2.1) * 0.05 * f, 1.28 + f * 1.0, 0.14 + Math.cos(t * 1.1 + i) * 0.02 * f);
      sm.scale.setScalar(0.5 + f * 1.6);
      sm.visible = f < 0.92;
    }

    if (dy > 4.5) return; // player on another floor: animate visuals only, skip positional scares

    const portraitPos = { x: ax, y: ay + 1.11, z: az };
    const litNow = isFlashOnTarget(rec.pm.getWorldPosition(new THREE.Vector3())) || isLightningLit(rec.group.position) || (ctx.atmosphere && !ctx.game.fullDark);
    const viewAng = angleFromViewDeg(new THREE.Vector3(portraitPos.x, portraitPos.y, portraitPos.z));

    // Stage 1 (<9m): funeral temple bell + cold wind from the altar
    if (d < 9 && !rec.bellDone) {
      rec.bellDone = true;
      ctx.audio.playClip('temple_bell', { pos: { x: ax, y: ay + 1.2, z: az }, volume: 0.85, rate: 0.88, refDist: 3.0, maxDist: 50, rolloff: 1.1, reverbSend: 0.85, tag: 'ritual_bell_live', priority: true });
      ctx.audio.playClip('wind_interior', { pos: { x: ax, y: ay + 2.0, z: az }, volume: 0.36, refDist: 3.5, tag: 'ritual_cold_wind' });
    }
    // Stage 2 (<5m): paper money rustles and falls from above altar onto floor
    if (d < 5 && rec.scatterCount < 3 && t - rec.lastScatterAt > 22) {
      rec.lastScatterAt = t;
      spawnPaperFlutter(rec);
      ctx.audio.playClip('paper_rustle', { pos: { x: ax, y: ay + 1.2, z: az }, volume: 0.95, rate: 0.95, refDist: 2.0, tag: 'ritual_paper_rustle', priority: true });
    }
    // Stage 3 (<2.6m): portrait weeps / turns horror, eerie sobbing
    if (d < 2.6 && !rec.closeCryDone) {
      rec.closeCryDone = true;
      rec.awakened = true;
      rec.portraitHorrorTimer = 5.0;
      state.ritualAwakenings++;
      ctx.audio.playClip('sob_cry', { pos: { x: ax, y: ay + 1.1, z: az }, volume: 0.9, rate: 0.92, refDist: 1.6, maxDist: 30, tag: 'ritual_portrait_weep', priority: true });
    }
    if (d > 7) rec.closeCryDone = false;

    // Clap near an awakened altar -> it answers with three knocks from under/behind the altar table!
    if (g.clapCount !== rec._lastSeenClap) {
      const isFirstSeen = rec._lastSeenClap === undefined;
      rec._lastSeenClap = g.clapCount;
      if (!isFirstSeen && d < 7.5 && t - rec.lastClapAnswerAt > 12) {
        rec.lastClapAnswerAt = t;
        rec.awakened = true;
        rec.portraitHorrorTimer = Math.max(rec.portraitHorrorTimer, 2.6);
        scheduleLocal(0.65, () => {
          ctx.audio.playClip('knock_wood', { pos: { x: ax, y: ay + 0.6, z: az }, volume: 0.92, rate: 0.8, refDist: 1.8, tag: 'ritual_knock_reply', priority: true });
        });
      }
    }

    // Portrait skin state: horror while close / answering clap / unlit after awakened
    if (rec.portraitHorrorTimer > 0) rec.portraitHorrorTimer -= dt;
    let wantHorror = rec.portraitHorrorTimer > 0;
    if (!wantHorror && rec.awakened) {
      if (litNow) wantHorror = false;
      else if (viewAng > 48 || g.fullDark) wantHorror = true;
    }
    const targetMap = wantHorror ? rec.horrorPortraitTex : rec.normalPortraitTex;
    if (rec.portraitMat.map !== targetMap) {
      rec.portraitMat.map = targetMap;
      rec.portraitMat.color.setRGB(wantHorror ? 0xc8b8b0 : 0x9d9d9d, wantHorror ? 0xa89890 : 0x9d9d9d, wantHorror ? 0xa89890 : 0x9d9d9d);
    }

    // Animate falling spirit money papers
    for (let i = rec.flutter.length - 1; i >= 0; i--) {
      const fp = rec.flutter[i];
      if (fp.landed) continue;
      fp.t += dt;
      if (fp.t < 0) continue;
      fp.mesh.visible = true;
      const k = Math.max(0, Math.min(1, fp.t / fp.dur));
      fp.mesh.position.y = fp.startY + (0.016 - fp.startY) * (k * k) + Math.sin(fp.t * 6 + i) * 0.05 * (1 - k);
      fp.mesh.position.x = fp.baseX + Math.sin(fp.t * 3.5 + i) * 0.18 * (1 - k);
      fp.mesh.position.z = fp.baseZ + Math.cos(fp.t * 2.8 + i) * 0.14 * (1 - k);
      fp.mesh.rotation.z = fp.rot0 + Math.sin(fp.t * 7 + i) * 0.5 * (1 - k);
      fp.mesh.rotation.x = (1 - k) * Math.sin(fp.t * 5 + i) * 0.6 - Math.PI / 2 * k;
      if (k >= 1) { fp.landed = true; fp.mesh.rotation.set(-Math.PI / 2, 0, fp.rot0); fp.mesh.position.y = 0.014; }
    }
  }

  function scheduleLocal(delaySec, fn) {
    const at = ctx.game ? ctx.game.playTime + delaySec : 0;
    localTimers.push({ at, fn });
  }
  const localTimers = [];

  function spawnPaperFlutter(rec) {
    state.paperScatters++;
    rec.scatterCount++;
    const count = 12;
    for (let i = 0; i < count; i++) {
      const geo = new THREE.PlaneGeometry(0.095, 0.135);
      const mesh = new THREE.Mesh(geo, shared.moneyMat);
      const spreadA = (i / count) * Math.PI * 2 + rng.next() * 0.4;
      const baseX = Math.cos(spreadA) * (0.15 + rng.next() * 0.65), baseZ = Math.sin(spreadA) * (0.15 + rng.next() * 0.55) + 0.25;
      const startY = 1.5 + rng.next() * 0.45;
      mesh.position.set(baseX, startY, baseZ);
      mesh.rotation.x = -Math.PI / 2;
      mesh.castShadow = false; mesh.receiveShadow = true;
      rec.group.add(mesh); // local to altar group (y=0 is room floor)
      const fp = { mesh, t: -i * 0.09, dur: 1.7 + rng.next() * 0.8, startY, baseX, baseZ, rot0: rng.next() * Math.PI, landed: false };
      mesh.visible = false;
      rec.flutter.push(fp);
    }
  }

  // Continuous darkness-punishment oppressive directional audio layer (independent of clapping):
  // distant mourning cries, knocking inside walls, brass bell tolls, wood beams groaning, breathing right behind your neck.
  let darkPressureSoundTimer = 6.0;
  function updateDarkPressureSounds(dt) {
    const g = ctx.game;
    if (!g || !g.fullDark || g.phase === 'finale' || g.escaped) return;
    darkPressureSoundTimer -= dt * (1 + (g.darkDread || 0) * 0.65);
    if (darkPressureSoundTimer > 0) return;
    const dr = g.darkDread || 0;
    darkPressureSoundTimer = (7.5 - dr * 3.2) + rng.next() * (5.5 - dr * 2.0);
    const player = ctx.player, pos = player.pos;
    const phi = rng.pick([Math.PI + rng.range(-0.35, 0.35), rng.range(-Math.PI, Math.PI), rng.range(-0.4, 0.4)]);
    const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
    const dx = fx * Math.cos(phi) + rx * Math.sin(phi), dz = fz * Math.cos(phi) + rz * Math.sin(phi);
    const kind = rng.next();
    if (kind < 0.22) {
      // Very close breathing behind your shoulder
      const d = 1.15 + rng.next() * 0.4;
      ctx.audio.playClip('breath_heavy', { pos: { x: pos.x - fx * d, y: pos.y + 1.5, z: pos.z - fz * d }, volume: 0.7, rate: 0.92, refDist: 1.2, rolloff: 1.5, tag: 'dark_neck_breath' });
    } else if (kind < 0.42) {
      // Mourning crying from down a corridor / upstairs
      const d = 7 + rng.next() * 8;
      ctx.audio.playClip(rng.chance(0.5) ? 'sob_cry' : 'sob_soft', { pos: { x: pos.x + dx * d, y: pos.y + 1.2, z: pos.z + dz * d }, volume: 0.85, rate: 0.9, refDist: 3.0, maxDist: 55, rolloff: 1.1, reverbSend: 0.8, tag: 'dark_mourning_cry' });
    } else if (kind < 0.62) {
      const d = 4 + rng.next() * 6;
      ctx.audio.playClip('knock_wood', { pos: { x: pos.x + dx * d, y: pos.y + 1.1, z: pos.z + dz * d }, volume: 0.88, rate: 0.85, refDist: 2.2, maxDist: 45, tag: 'dark_wall_knock' });
    } else if (kind < 0.8) {
      const d = 3 + rng.next() * 5;
      ctx.audio.playClip('wood_stress_2', { pos: { x: pos.x + dx * d, y: pos.y + 2.6, z: pos.z + dz * d }, volume: 0.8, rate: 0.75, refDist: 2.0, tag: 'dark_beam_creak' });
    } else {
      ctx.audio.playClip('brass_bell', { pos: { x: pos.x + dx * 6, y: pos.y + 1.6, z: pos.z + dz * 6 }, volume: 0.8, rate: 0.72, refDist: 2.5, maxDist: 50, tag: 'dark_brass_bell' });
    }
  }

  // ---------------- Spawn & session scheduling ----------------
  function recordSpawn(type, detail) {
    state.typeCounts[type] = (state.typeCounts[type] || 0) + 1;
    state.spawnedTotal++;
    if (!state.everTriggeredTypes.includes(type)) state.everTriggeredTypes.push(type);
    if (!state.sessionSpawned.includes(type)) state.sessionSpawned.push(type);
    state.lastEvent = { type, at: ctx.game ? ctx.game.playTime : 0, ...detail };
    if (ctx.fireHook) ctx.fireHook('anomalySpawn', state.lastEvent);
  }

  const VARIANT_COUNTS = { jumpscare: 3, dualImage: 3, gaze: 3, backroomsEntity: 2, impossibleRoom: 2, roomMutation: 2 };

  function rollCombo(prevComboSignature, lastTypeForSoftAvoid = null) {
    // Roll type by weights; soft penalty for spatial right after a spatial session
    const types = Object.keys(WEIGHTS);
    const w = {};
    for (const t of types) {
      w[t] = WEIGHTS[t];
      if (lastTypeForSoftAvoid && ['backroomsEntity', 'impossibleRoom', 'roomMutation'].includes(t) && ['backroomsEntity', 'impossibleRoom', 'roomMutation'].includes(lastTypeForSoftAvoid)) w[t] *= 0.7;
    }
    let total = 0; for (const t of types) total += w[t];
    let r = rng.range(0, total), pickedType = types[0];
    for (const t of types) { r -= w[t]; if (r <= 0) { pickedType = t; break; } }

    const vCount = VARIANT_COUNTS[pickedType];
    const candidates = [];
    for (let v = 0; v < vCount; v++) {
      const sig = pickedType + ':v' + v;
      if (sig === prevComboSignature) continue; // never repeat previous combo signature
      candidates.push({ type: pickedType, variantIndex: v, signature: sig });
    }
    return rng.pick(candidates);
  }

  function sampleWeights(n = 600) {
    // Pure statistical check of combination non-repetition & type weights without touching scene
    let prev = null;
    const typeHits = { jumpscare: 0, dualImage: 0, gaze: 0, backroomsEntity: 0, impossibleRoom: 0, roomMutation: 0 };
    let repeats = 0;
    for (let i = 0; i < n; i++) {
      const c = rollCombo(prev, i > 0 ? prev.split(':')[0] : null);
      if (c.signature === prev) repeats++;
      prev = c.signature;
      typeHits[c.type]++;
    }
    const visual = typeHits.jumpscare + typeHits.dualImage + typeHits.gaze;
    const spatial = typeHits.backroomsEntity + typeHits.impossibleRoom + typeHits.roomMutation;
    return { n, typeHits, visual, spatial, repeats, visualToSpatialRatio: +(visual / Math.max(1, spatial)).toFixed(2) };
  }

  function enterSession(info) {
    const g = ctx.game;
    state.active = true;
    state.sessionId++;
    landingTrace.begin();
    state.sessionSpawned = [];
    state.roomMutationThisSession = 0;
    state.cooldowns = { jumpscare: 0, dualImage: 0, gaze: 0, backroomsEntity: 0, impossibleRoom: 0, roomMutation: 0 };

    const prevCombo = state.comboSignature; // combo of just-finished previous session
    const combo = rollCombo(prevCombo, state.lastType);
    state.previousCombo = prevCombo;
    state.lastCombo = prevCombo; // previous session's combo (explicitly distinct from current)
    state.comboSignature = combo.signature;
    state.sessionType = combo.type;
    state.sessionVariant = combo.variantIndex;
    state.lastType = combo.type;
    state.recentCombos.push(combo.signature);
    state.recentTypes.push(combo.type);
    if (state.recentCombos.length > 40) { state.recentCombos.shift(); state.recentTypes.shift(); }

    eventTimer = 4.5 + rng.next() * 3.0; // first spawn ~4.5-7.5s into full dark
    secondaryTimer = 15 + rng.next() * 8;
    state.guaranteeRitualTried = 0; // reset guaranteed Chinese ritual altar placement per dark session
    darkPressureSoundTimer = 4.5 + rng.next() * 3;
    if (g) g.anomaly = state;
    void info;
  }

  function cleanupAll(reason = 'exit') {
    landingTrace.clear();
    localTimers.length = 0;
    const countBefore = activeRecords.length;
    let extraCleaned = 0;
    for (const rec of activeRecords) {
      try { rec.cleanup(); } catch (e) { console.error('[anomaly cleanup]', rec.type, e); }
    }
    // Any watcher models still visible -> hide
    for (const m of watcherPool) m.root.visible = false;
    activeRecords = [];
    state.activeObjects = 0;
    state.active = false;
    state.cleanupCount++;
    state.lastSessionCleaned = countBefore + extraCleaned;
    state.lastCleanupReason = reason;
    state.lastCleanupTime = ctx.game ? ctx.game.playTime : 0;
    if (ctx.game) ctx.game.anomaly = state;
    if (ctx.backrooms3) {
      try {
        if (ctx.backrooms3.onDarkAnomalyCleanup) ctx.backrooms3.onDarkAnomalyCleanup();
      } catch (_) {}
    }
  }

  ctx.hooks.fullDarkEnter.push((info) => { enterSession(info); });
  ctx.hooks.fullDarkExit.push((info) => { cleanupAll('exit_' + (info && info.reason)); });

  function onReenterVisitedRoom(room, apt) {
    const g = ctx.game;
    if (!g || !g.fullDark || !state.active || g.phase === 'finale') return;
    const nowT = g.playTime;
    if (nowT < (state.cooldowns.roomMutation || 0)) return;
    if (state.roomMutationThisSession >= 2) return;
    const chance = state.sessionType === 'roomMutation' ? 1.0 : 0.8;
    if (!rng.chance(chance)) { state.cooldowns.roomMutation = nowT + 24; return; }
    // Exclude foyer & tiny rooms where altar wouldn't fit naturally; try target room then nearby visited room
    const rec = room.role !== 'foyer' ? mutateRoom(room, apt, null, 'reenter') : null;
    if (!rec) {
      // Try a nearby visited room on same floor instead so re-entry still finds mutated neighbor
      for (const r2 of apt.rooms) {
        if (r2 === room || r2.isSecret || r2.isMezz || r2.role === 'foyer') continue;
        const info = g.roomVisits.get(apt.aptIndex + ':' + r2.id);
        if (info && info.count >= 2) { if (mutateRoom(r2, apt, null, 'reenter')) break; }
      }
    }
  }

  function spawnByType(type, variantIndex = null, manual = false) {
    let rec = null;
    if (type === 'jumpscare') {
      rec = spawnJumpscare(variantIndex);
      if (rec) { state.cooldowns.jumpscare = (ctx.game ? ctx.game.playTime : 0) + 11; }
    } else if (type === 'dualImage') {
      rec = spawnDualImage(variantIndex);
      if (rec) state.cooldowns.dualImage = (ctx.game ? ctx.game.playTime : 0) + 15;
    } else if (type === 'gaze') {
      rec = spawnGaze(variantIndex);
      if (rec) state.cooldowns.gaze = (ctx.game ? ctx.game.playTime : 0) + 16;
    } else if (type === 'backroomsEntity') {
      rec = spawnBackroomsEntity(variantIndex);
      if (rec) state.cooldowns.backroomsEntity = (ctx.game ? ctx.game.playTime : 0) + 22;
    } else if (type === 'impossibleRoom') {
      rec = spawnImpossibleRoom(variantIndex);
      if (rec) state.cooldowns.impossibleRoom = (ctx.game ? ctx.game.playTime : 0) + 35;
    } else if (type === 'roomMutation') {
      rec = spawnRoomMutation(variantIndex);
      if (rec) state.cooldowns.roomMutation = (ctx.game ? ctx.game.playTime : 0) + 60;
    }
    if (!rec && !manual) {
      // Fallback to visual high-frequency types when spatial preconditions unmet (e.g. no visited room yet)
      const fb = type === 'roomMutation' || type === 'impossibleRoom' ? (rng.chance(0.5) ? spawnJumpscare() : spawnGaze()) : null;
      if (fb && type === 'roomMutation') { /* fallback counted under its own type */ }
      return fb;
    }
    return rec;
  }

  const api = {
    state,
    types: ['jumpscare', 'dualImage', 'gaze', 'backroomsEntity', 'impossibleRoom', 'roomMutation'],
    weights: WEIGHTS,
    mountCount() { return buildMountCatalog().length; },

    sampleWeights,
    force(type, variantIndex = null) {
      // Force spawn a specific type (works during full dark; for standalone tests can also call outside dark via forceAllow)
      return spawnByType(type, variantIndex, true);
    },

    forceSession(type, variantIndex = null) {
      // Simulate entering a dark session of a specific type (for deterministic full-pool verification)
      const combo = { type, variantIndex: variantIndex || 0, signature: type + ':v' + (variantIndex || 0) };
      state.active = true;
      state.sessionId++;
      landingTrace.begin();
      state.sessionSpawned = [];
      state.roomMutationThisSession = 0;
      state.previousCombo = state.comboSignature;
      state.lastCombo = state.comboSignature;
      state.comboSignature = combo.signature;
      state.sessionType = combo.type;
      state.sessionVariant = combo.variantIndex;
      state.recentCombos.push(combo.signature);
      state.recentTypes.push(combo.type);
      const rec = spawnByType(type, combo.variantIndex, true);
      return { combo: combo.signature, spawned: !!rec, recType: rec ? rec.type : null };
    },

    stateInfo() {
      const activeByType = {};
      for (const r of activeRecords) if (!r.isMeta) activeByType[r.type] = (activeByType[r.type] || 0) + 1;
      return {
        ...state,
        activeByType,
        impossibleDoorsVisible: ctx.backrooms3 && ctx.backrooms3.getActivePortals ? ctx.backrooms3.getActivePortals().length : 0,
        activeDetail: activeRecords.filter(r => !r.isMeta).map(r => ({
          type: r.type, visible: r.type === 'jumpscare' ? r.mesh.visible : (r.group ? r.group.visible : (r.model ? r.model.root.visible : false)),
          currentSkin: r.currentSkin, variantId: r.variantId || r.variantKey || null,
          offsetX: r.offsetX, offsetY: r.offsetY, roomName: r.room ? r.room.name : undefined,
          colliderEnabledCount: r.colliders ? r.colliders.filter(c => c.enabled !== false).length : undefined
        }))
      };
    },

    getActiveRecords() { return activeRecords.slice(); },
    cleanupAll,

    update(dt) {
      const g = ctx.game, player = ctx.player;
      if (!g || !player) return;

      // ---- Room visit tracking (runs always so pre-dark visits are recorded) ----
      if (ctx.navGraph) {
        const loc = ctx.navGraph.locateRoom(player.pos);
        const rk = (loc && loc.apt) ? (loc.apt.aptIndex + ':' + loc.room.id) : null;
        if (rk && rk !== lastRoomKeyGlobal) {
          const info = g.roomVisits.get(rk) || { count: 0, firstAt: g.playTime, lastAt: g.playTime };
          info.count++;
          info.lastAt = g.playTime;
          g.roomVisits.set(rk, info);
          g.lastRoomKey = rk;
          lastRoomKeyGlobal = rk;
          // If this is a RE-visit (count >= 2) during full dark -> chance to mutate THIS room on entry!
          if (g.fullDark && info.count >= 2 && state.active && g.phase !== 'finale' && !loc.room.isSecret && !loc.room.isBackrooms) {
            onReenterVisitedRoom(loc.room, loc.apt);
          }
        } else if (!rk) {
          lastRoomKeyGlobal = null;
        }
      }

      // Finale stops dark anomalies cleanly (red lights take over)
      if (g.phase === 'finale' || g.escaped) {
        if (state.active || activeRecords.length) cleanupAll('finale_or_escaped');
        return;
      }

      // During caught-punishment maze (separate underground maze), pause main-building anomaly spawning cleanly
      if (g.punishment && g.punishment.active) {
        if (state.active || activeRecords.length) cleanupAll('punishment_maze');
        return;
      }

      // Strict activation rule: ONLY in fullDark (flashlight unusable & sound-lamp lifetime exhausted)
      if (!g.fullDark) {
        if (state.active || activeRecords.length) cleanupAll('not_full_dark');
        return;
      }

      if (!state.active) enterSession({ fallbackTick: true });

      landingTrace.update(dt);
      updateDarkPressureSounds(dt);

      // Guaranteed Chinese ritual altar early in EVERY darkness-punishment session (中式恐怖元素真正起作用)
      if (state.guaranteeRitualTried < 5 && g.fullDarkHoldTime >= 5 + state.guaranteeRitualTried * 6) {
        state.guaranteeRitualTried++;
        if (!activeRecords.some(r => r.type === 'roomMutation')) spawnRoomMutation(null, true);
      }

      const nowT = g.playTime;
      for (let i = localTimers.length - 1; i >= 0; i--) {
        if (nowT >= localTimers[i].at) { const fn = localTimers[i].fn; localTimers.splice(i, 1); try { fn(); } catch (e) { console.error('[ritual timer]', e); } }
      }

      // ---- Per-type active update & lifecycle ----
      for (let i = activeRecords.length - 1; i >= 0; i--) {
        const rec = activeRecords[i];
        if (rec.isMeta) continue;
        if (rec.type === 'jumpscare') updateJumpscare(rec, dt);
        else if (rec.type === 'dualImage') updateDualImage(rec, dt);
        else if (rec.type === 'gaze') updateGaze(rec, dt);
        else if (rec.type === 'backroomsEntity') updateBackroomsEntity(rec, dt);
        else if (rec.type === 'roomMutation') updateRitual(rec, dt);
        if (rec._done) {
          rec.cleanup();
          activeRecords.splice(i, 1);
        }
      }
      state.activeObjects = activeRecords.length;

      // ---- Session event scheduler (frequencies: visual high, spatial low) ----
      eventTimer -= dt;
      secondaryTimer -= dt;
      const canSpawnMore = activeRecords.filter(r => !r.isMeta).length < 5;

      if (eventTimer <= 0) {
        // Primary slot: prefer session's rolled type (ensures rolled combo theme dominates session)
        const type = state.sessionType;
        const cdOk = nowT >= (state.cooldowns[type] || 0);
        let spawned = cdOk ? spawnByType(type, state.sessionVariant) : null;
        if (!spawned) {
          // Fallback pick a weighted visual type (high freq) off cooldown
          const fbTypes = ['jumpscare', 'dualImage', 'gaze'].filter(t => nowT >= (state.cooldowns[t] || 0));
          if (fbTypes.length) spawned = spawnByType(rng.pick(fbTypes));
        }
        // Spatial session types also get occasional low-prob secondary spatial roll? Keep interval spaced by type nature:
        const isSpatial = ['backroomsEntity', 'impossibleRoom', 'roomMutation'].includes(type);
        eventTimer = isSpatial ? (18 + rng.next() * 12) : (11 + rng.next() * 8);
      }

      if (secondaryTimer <= 0 && canSpawnMore) {
        // Secondary ambient slot mostly spawns image events (makes image types visibly more frequent overall)
        const pool = ['jumpscare', 'dualImage', 'gaze', 'jumpscare', 'dualImage', 'gaze', 'backroomsEntity', 'roomMutation'];
        const type = rng.pick(pool);
        if (nowT >= (state.cooldowns[type] || 0)) spawnByType(type);
        secondaryTimer = 14 + rng.next() * 10;
      }
    }
  };

  ctx.anomaly = api;
  return api;
}
