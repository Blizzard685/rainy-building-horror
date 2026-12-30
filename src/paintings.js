import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getTex } from './entityModel.js';
import { makeRng, PLAN_Z_MIN, PLAN_Z_MAX, GABLE_X } from './constants3.js';

// Resident room paintings ("恐怖画"):
// Hung from the very start of the game as ordinary framed wall decor in apartments.
// They ONLY turn into horror versions after lights go out (painting unlit by flashlight / room lamp / sound lamp / lightning),
// and revert to normal after a short delayed reveal when illuminated again. Always non-emissive (emissive = 0).
export function createRoomPaintings(ctx) {
  const rng = makeRng(((ctx.gameSeed || 20261225) ^ 0x2c9f11e7) >>> 0);
  const W = ctx.world;

  const frameMat = new THREE.MeshStandardMaterial({ color: 0x2b1e14, map: ctx.T.woodDark, roughness: 0.64, emissive: 0x000000 });
  // One shared frame geometry & plane geometry -> minimal draw overhead across all rooms
  const PW = 0.68, PH = 0.86, fw = 0.045, fd = 0.034;
  const planeGeo = new THREE.PlaneGeometry(PW, PH);
  const bars = [
    [PW + fw * 2, fw, fd, 0, PH / 2 + fw / 2, fd / 2 + 0.003],
    [PW + fw * 2, fw, fd, 0, -PH / 2 - fw / 2, fd / 2 + 0.003],
    [fw, PH, fd, -PW / 2 - fw / 2, 0, fd / 2 + 0.003],
    [fw, PH, fd, PW / 2 + fw / 2, 0, fd / 2 + 0.004]
  ].map(([bw, bh, bd, x, y, z]) => {
    const g = new THREE.BoxGeometry(bw, bh, bd);
    g.translate(x, y, z);
    const ng = g.toNonIndexed(); g.dispose();
    return ng;
  });
  const frameGeo = mergeGeometries(bars, false);
  bars.forEach(g => g.dispose());

  for (const i of [1, 2, 3]) { getTex(ctx, `dual_${i}_normal`); getTex(ctx, `dual_${i}_horror`); }

  const state = { count: 0, roomsCovered: 0, roomsTotal: 0, swapsToHorror: 0, restoresToNormal: 0, horrorCount: 0 };

  function angleFromViewDeg(pos) {
    const cam = ctx.camera.position;
    const p = ctx.player;
    const vx = pos.x - cam.x, vy = pos.y - cam.y, vz = pos.z - cam.z;
    const l = Math.hypot(vx, vy, vz) || 1e-6;
    const fx = -Math.sin(p.yaw) * Math.cos(p.pitch), fy = Math.sin(p.pitch), fz = -Math.cos(p.yaw) * Math.cos(p.pitch);
    const dot = (vx / l) * fx + (vy / l) * fy + (vz / l) * fz;
    return Math.acos(Math.max(-1, Math.min(1, dot))) * 180 / Math.PI;
  }

  function isFlashOnTarget(pos) {
    const player = ctx.player;
    if (!player.flashOn || (ctx.game && ctx.game.batterySeconds <= 0)) return false;
    const fp = player.flashlight.position;
    const vx = pos.x - fp.x, vy = pos.y - fp.y, vz = pos.z - fp.z;
    const d = Math.hypot(vx, vy, vz);
    if (d > 19 || d < 0.2) return false;
    const fdv = player.flashDir;
    const cosA = (vx / d) * fdv.x + (vy / d) * fdv.y + (vz / d) * fdv.z;
    if (cosA < Math.cos(player.flashlight.angle * 0.92)) return false;
    return !ctx.isBlockedLOS || !ctx.isBlockedLOS(fp, pos, null);
  }

  function isPaintLit(pos) {
    if (isFlashOnTarget(pos)) return true;
    for (const l of (ctx.roomLamps || [])) {
      if (l.level < 0.35) continue;
      const d = Math.hypot(l.pos.x - pos.x, l.pos.z - pos.z);
      if (d < 11.5 && Math.abs(l.pos.y - pos.y) < 4.2) {
        if (!ctx.isBlockedLOS || !ctx.isBlockedLOS(l.pos, pos, null)) return true;
      }
    }
    for (const l of ctx.lamps) {
      if (l.kind !== 'sound' || l.level < 0.28) continue;
      const lifeOk = ctx.game ? ctx.game.rawLampBrightness > 0.001 : true;
      if (!lifeOk) break;
      if (l.pos.distanceTo(pos) < 7.2) return true;
    }
    if (ctx.atmosphere && ctx.atmosphere.flash > 0.25 && pos.distanceTo(ctx.camera.position) < 20) {
      if (!ctx.isBlockedLOS || !ctx.isBlockedLOS(ctx.camera.position, pos, null)) return true;
    }
    return false;
  }

  function segDistXZ(px, pz, x1, z1, x2, z2) {
    const sx = x2 - x1, sz = z2 - z1, l2 = sx * sx + sz * sz || 1e-6;
    const t = Math.max(0, Math.min(1, ((px - x1) * sx + (pz - z1) * sz) / l2));
    return Math.hypot(px - (x1 + sx * t), pz - (z1 + sz * t));
  }

  function inWallAt(px, py, pz) {
    for (const c of W.queryGrid(W.colGrid, px, pz, 0.1)) {
      if (c && c.enabled !== false && c.tag === 'wall' && px >= c.minX && px <= c.maxX && pz >= c.minZ && pz <= c.maxZ && py >= c.minY && py <= c.maxY) return true;
    }
    return false;
  }

  const paintings = [];
  const usedSpots = [];

  for (const apt of ctx.apartments3) {
    for (const room of apt.rooms) {
      if (room.isSecret || room.isMezz) continue;
      state.roomsTotal++;
      const yRef = room.floorY;
      const cy = yRef + 1.48;
      const rcx = apt.planToWorldX((room.u0 + room.u1) / 2), rcz = (room.z0 + room.z1) / 2;
      const minWX = Math.min(apt.planToWorldX(room.u0), apt.planToWorldX(room.u1)), maxWX = Math.max(apt.planToWorldX(room.u0), apt.planToWorldX(room.u1));
      const candidates = [];

      for (const c of W.colliders) {
        if (!c || c.enabled === false || c.tag !== 'wall') continue;
        const dx = c.maxX - c.minX, dz = c.maxZ - c.minZ;
        if (c.maxY - c.minY < 2.3 || Math.min(dx, dz) > 0.4 || Math.max(dx, dz) < 1.8) continue;
        if (c.maxY < yRef + 2.3 || c.minY > yRef + 0.3) continue;
        const alongX = dx >= dz;
        const faceCoord = alongX
          ? (rcz > (c.minZ + c.maxZ) / 2 ? c.maxZ : c.minZ)
          : (rcx > (c.minX + c.maxX) / 2 ? c.maxX : c.minX);
        const nx = alongX ? 0 : Math.sign(rcx - faceCoord) || 1;
        const nz = alongX ? Math.sign(rcz - faceCoord) || 1 : 0;
        const segLo = alongX ? c.minX : c.minZ, segHi = alongX ? c.maxX : c.maxZ;
        for (let s = segLo + 0.55; s <= segHi - 0.55; s += 0.4) {
          const wx = alongX ? s : faceCoord, wz = alongX ? faceCoord : s;
          // Wall faces lie ON room plan boundaries (inner face ~0.07m inset from wall centerline) -> allow face tolerance around bounds
          if (wx < minWX - 0.2 || wx > maxWX + 0.2 || wz < room.z0 - 0.2 || wz > room.z1 + 0.2) continue;
          if (Math.abs(wx) < 2.22) continue; // skip stairwell-side walls
          candidates.push({ x: wx, y: cy, z: wz, nx, nz, axis: alongX ? 'x' : 'z', isOuter: alongX ? (Math.abs(faceCoord - PLAN_Z_MIN) < 0.05 || Math.abs(faceCoord - PLAN_Z_MAX) < 0.05) : (Math.abs(Math.abs(faceCoord) - (GABLE_X - 0.15)) < 0.08) });
        }
      }

      let chosen = null;
      // Sort deterministically by distance to room center so picture lands in a natural central viewing wall
      candidates.sort((a, b) => (Math.hypot(a.x - rcx, a.z - rcz) + (a.isOuter ? 1.8 : 0)) - (Math.hypot(b.x - rcx, b.z - rcz) + (b.isOuter ? 1.8 : 0)));
      for (const m of candidates) {
        const { x, y, z, nx, nz } = m;
        // 1. Nine-point solid wall check behind the whole canvas -> never crosses door or window openings
        let solid = true;
        for (const ox of [-0.3, 0, 0.3]) for (const oy of [-0.38, 0, 0.38]) {
          const px = x + (nz !== 0 ? ox : 0) - nx * 0.045;
          const pz = z + (nx !== 0 ? ox : 0) - nz * 0.045;
          if (!inWallAt(px, y + oy, pz)) { solid = false; break; }
        }
        if (!solid) continue;
        // 2. Not covered by tall furniture in front, not on top of switch boxes or other paintings
        const boxX = x + nx * 0.16, boxZ = z + nz * 0.16;
        let frontBlocked = false;
        for (const cc of W.queryGrid(W.colGrid, boxX, boxZ, 0.55)) {
          if (!cc || cc.enabled === false || cc.tag === 'wall') continue;
          if (cc.maxY <= y - 0.42 || cc.minY >= y + 0.42) continue;
          if (boxX > cc.minX - 0.08 && boxX < cc.maxX + 0.08 && boxZ > cc.minZ - 0.08 && boxZ < cc.maxZ + 0.08) { frontBlocked = true; break; }
        }
        if (frontBlocked) continue;
        for (const b of (ctx.dynAabbs || [])) {
          if (!b || b.enabled === false || b.maxY <= y - 0.42 || b.minY >= y + 0.42) continue;
          if (boxX > b.minX - 0.06 && boxX < b.maxX + 0.06 && boxZ > b.minZ - 0.06 && boxZ < b.maxZ + 0.06) { frontBlocked = true; break; }
        }
        if (frontBlocked) continue;
        if ((ctx.switches || []).some(sw => Math.hypot(sw.pos.x - x, sw.pos.z - z) < 0.62 && Math.abs(sw.pos.y - y) < 0.85)) continue;
        if (usedSpots.some(u => Math.hypot(u.x - x, u.z - z) < 1.35 && Math.abs(u.y - y) < 2)) continue;
        if (room._roomPosters && room._roomPosters.some(r => Math.hypot(r.wx - x, r.wz - z) < 0.72)) continue;
        // 3. Door leaves (both current and closed position) must not overlap painting plane
        let doorBlocked = false;
        for (const d of ctx.doors) {
          if (Math.abs(d.hy - yRef) > 2) continue;
          for (const ang of [d.angle, 0]) {
            const rot = d.closedRotY + ang;
            const ex = d.hx + d.width * Math.cos(rot), ez = d.hz - d.width * Math.sin(rot);
            if (segDistXZ(x + nx * 0.03, z + nz * 0.03, d.hx, d.hz, ex, ez) < 0.5) { doorBlocked = true; break; }
          }
          if (doorBlocked) break;
        }
        if (doorBlocked) continue;
        // 4. Should be visible from room freePoint (not hidden behind a wardrobe)
        if (room.freePoint) {
          const fx = apt.planToWorldX(room.freePoint.u), fz = room.freePoint.z;
          const fromV = new THREE.Vector3(fx, yRef + 1.5, fz), toV = new THREE.Vector3(x + nx * 0.05, y, z + nz * 0.05);
          const dist = fromV.distanceTo(toV);
          if (dist < 1.4 || dist > 14) continue;
          if (ctx.isBlockedLOS && ctx.isBlockedLOS(fromV, toV, null)) continue;
        }
        chosen = m;
        break;
      }
      if (!chosen) continue;
      usedSpots.push({ x: chosen.x, y: chosen.y, z: chosen.z });

      const variantId = 1 + (paintings.length % 3);
      const nKey = `dual_${variantId}_normal`, hKey = `dual_${variantId}_horror`;
      const mat = new THREE.MeshStandardMaterial({ map: getTex(ctx, nKey), roughness: 0.96, metalness: 0, emissive: 0x000000 });
      const group = new THREE.Group();
      const mesh = new THREE.Mesh(planeGeo, mat);
      mesh.position.z = 0.018; mesh.receiveShadow = true; mesh.castShadow = false;
      const frame = new THREE.Mesh(frameGeo, frameMat);
      frame.receiveShadow = true;
      group.add(mesh); group.add(frame);
      group.position.set(chosen.x, chosen.y, chosen.z);
      group.rotation.y = Math.atan2(chosen.nx, chosen.nz);
      ctx.scene.add(group);

      const rec = {
        id: 'paint-' + paintings.length,
        kind: 'dual', variantId, group, mesh, mat,
        pos: group.position.clone(),
        room, aptIndex: apt.aptIndex, roomName: room.name,
        normalTex: getTex(ctx, nKey), horrorTex: getTex(ctx, hKey),
        currentSkin: 'normal', darkTimer: 0, horrorHoldTimer: 0, wasLit: false, litNow: false,
        targetTilt: 0, horrorTilt: (rng.chance(0.5) ? -1 : 1) * (0.05 + rng.next() * 0.05),
        setSkin(which) {
          if (rec.currentSkin === which) return;
          rec.currentSkin = which;
          rec.mat.map = which === 'horror' ? rec.horrorTex : rec.normalTex;
          rec.mat.color.setRGB(1, 1, 1);
          rec.targetTilt = which === 'horror' ? rec.horrorTilt : 0;
        }
      };
      paintings.push(rec);
      state.count++;
    }
  }
  state.roomsCovered = new Set(paintings.map(p => p.aptIndex + ':' + p.room.id)).size;
  state.initialAllNormal = paintings.length > 0 && paintings.every(p => p.currentSkin === 'normal');

  function update(dt) {
    const g = ctx.game, p = ctx.player;
    if (!g || !p) return;
    let horrorCount = 0;
    const camP = ctx.camera.position;
    for (const rec of paintings) {
      const d2 = (rec.pos.x - camP.x) ** 2 + (rec.pos.z - camP.z) ** 2;
      if (d2 > 38 * 38) { if (rec.currentSkin === 'horror') horrorCount++; continue; }
      const litNow = g.phase === 'finale' ? true : isPaintLit(rec.pos);
      rec.litNow = litNow;

      if (rec.horrorHoldTimer > 0) {
        rec.horrorHoldTimer -= dt;
        rec.setSkin('horror');
        if (rec.horrorHoldTimer <= 0) { rec.setSkin('normal'); state.restoresToNormal++; rec.darkSwitched = false; rec.darkTimer = 0; }
      } else if (litNow) {
        if (!rec.wasLit && rec.currentSkin === 'horror' && rec.darkSwitched) {
          // Re-lit after it changed in the dark: horror face stays visible ~2.4-3.8s before reverting
          rec.horrorHoldTimer = 2.4 + rng.next() * 1.4;
          rec.setSkin('horror');
        } else {
          rec.setSkin('normal');
          if (rec.currentSkin === 'normal' && rec.darkSwitched) rec.darkSwitched = false;
        }
        rec.darkTimer = 0;
      } else {
        // Unlit ("熄灯"): turns into horror painting after a short darkness dwell
        rec.darkTimer += dt;
        const outOfView = angleFromViewDeg(rec.pos) > 62;
        const threshold = g.fullDark ? 0.55 : (outOfView ? 1.0 : 2.4);
        if (rec.darkTimer >= threshold && rec.currentSkin !== 'horror') {
          rec.setSkin('horror');
          rec.darkSwitched = true;
          state.swapsToHorror++;
          if (outOfView && Math.hypot(rec.pos.x - p.pos.x, rec.pos.z - p.pos.z) < 12 && rng.chance(0.32) && ctx.audio) {
            ctx.audio.playClip('wood_stress_3', { pos: { x: rec.pos.x, y: rec.pos.y, z: rec.pos.z }, volume: 0.22, rate: 1.25, refDist: 1.5, maxDist: 20, tag: 'painting_frame_creak' });
          }
        }
      }
      if (Math.abs(rec.group.rotation.z - rec.targetTilt) > 0.0005) {
        rec.group.rotation.z += (rec.targetTilt - rec.group.rotation.z) * Math.min(1, dt * 2.5);
      } else rec.group.rotation.z = rec.targetTilt;

      rec.wasLit = litNow;
      if (rec.currentSkin === 'horror') horrorCount++;
    }
    state.horrorCount = horrorCount;
  }

  const api = {
    state, paintings, update,
    getHorrorCount() { return state.horrorCount; },
    // Debug/test helper: force one room's lights & lamps dark for deterministic verification
    setRoomLightForTest(aptIndex, roomId, on) {
      for (const l of (ctx.roomLamps || [])) {
        if (l.aptIndex === aptIndex && l.roomId === roomId) l.roomOn = !!on;
      }
    }
  };
  ctx.roomPaintings3 = api;
  return api;
}
