import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function rectsOverlap(a, b, pad = 0) {
  return a.u0 < b.u1 + pad && a.u1 > b.u0 - pad && a.z0 < b.z1 + pad && a.z1 > b.z0 - pad;
}

function distPointRect(u, z, r) {
  const cu = Math.max(r.u0, Math.min(u, r.u1));
  const cz = Math.max(r.z0, Math.min(z, r.z1));
  return Math.hypot(u - cu, z - cz);
}

function localBoxWorldAABB(cx, y, cz, rotY, lx, lyBottom, lz, w, h, d) {
  const c = Math.cos(rotY), s = Math.sin(rotY);
  const xs = [], zs = [];
  for (const ox of [-w / 2, w / 2]) for (const oz of [-d / 2, d / 2]) {
    const px = lx + ox, pz = lz + oz;
    xs.push(cx + px * c + pz * s);
    zs.push(cz - px * s + pz * c);
  }
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: y + lyBottom, maxY: y + lyBottom + h, minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

function localToWorldXZ(cx, cz, rotY, lx, lz) {
  const c = Math.cos(rotY), s = Math.sin(rotY);
  return [cx + lx * c + lz * s, cz - lx * s + lz * c];
}

function louverDoorGeo(leafW, doorH) {
  const geos = [];
  const gapsY = [0.38, 0.68, 0.98, 1.26, 1.505, 1.76];
  const t = 0.028;
  let curY = 0;
  const sortedGaps = gapsY.filter(g => g > 0.08 && g < doorH - 0.08).sort((a, b) => a - b);
  for (const gy of sortedGaps) {
    const segH = gy - t / 2 - curY;
    if (segH > 0.02) {
      const b = new THREE.BoxGeometry(leafW, segH, 0.032);
      b.translate(leafW / 2 + 0.008, curY + segH / 2, 0);
      geos.push(b.toNonIndexed());
    }
    curY = gy + t / 2;
  }
  if (doorH - curY > 0.02) {
    const b = new THREE.BoxGeometry(leafW, doorH - curY, 0.032);
    b.translate(leafW / 2 + 0.008, curY + (doorH - curY) / 2, 0);
    geos.push(b.toNonIndexed());
  }
  // Top & bottom stiles + handle
  const hb = new THREE.BoxGeometry(0.022, 0.11, 0.032);
  hb.translate(leafW - 0.05, doorH * 0.48, 0.03);
  geos.push(hb.toNonIndexed());
  for (const g of geos) {
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  }
  const merged = mergeGeometries(geos, false);
  geos.forEach(g => g.dispose());
  return merged;
}

let HIT_MAT = null;
function makeHitBox(parent, w, h, d, x, yBottom, z, info, ctx) {
  if (!HIT_MAT) HIT_MAT = new THREE.MeshBasicMaterial({ visible: false });
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate(0, h / 2, 0);
  const m = new THREE.Mesh(geo, HIT_MAT);
  m.position.set(x, yBottom, z);
  m.userData.interact = info;
  m.userData.active = true;
  parent.add(m);
  ctx.interactables.push(m);
  return m;
}

export function createHideCabinet(ctx, o) {
  const { cx, y, cz, rotY, w, d, h } = o;
  const B = ctx.batch, W = ctx.world, mgr = ctx.interact;
  const t = 0.038;

  // Static carcass visuals via Batcher (merged into few draw calls) + exact per-panel static colliders (hollow interior!)
  const panels = [
    { lx: -w / 2 + t / 2, ly: 0, lz: 0, pw: t, ph: h, pd: d, mat: 'woodMid' },
    { lx: w / 2 - t / 2, ly: 0, lz: 0, pw: t, ph: h, pd: d, mat: 'woodMid' },
    { lx: 0, ly: 0.03, lz: -d / 2 + t / 2, pw: w - 2 * t, ph: h - 0.06, pd: t, mat: 'woodDark' },
    { lx: 0, ly: h - t, lz: 0, pw: w, ph: t, pd: d, mat: 'woodDark' },
    { lx: 0, ly: 0, lz: 0, pw: w, ph: 0.045, pd: d, mat: 'woodDark' }
  ];
  const colliders = [];
  for (const p of panels) {
    const a = localBoxWorldAABB(cx, y, cz, rotY, p.lx, p.ly, p.lz, p.pw, p.ph, p.pd);
    const wx = cx + p.lx * Math.cos(rotY) + p.lz * Math.sin(rotY);
    const wz = cz - p.lx * Math.sin(rotY) + p.lz * Math.cos(rotY);
    B.addBox(p.mat, wx, y + p.ly + p.ph / 2, wz, p.pw, p.ph, p.pd, { ry: rotY, worldUV: false });
    colliders.push(W.addCollider(a.minX, a.maxX, a.minY, a.maxY, a.minZ, a.maxZ, 'hidecab'));
  }
  // Top cornice (slightly proud trim, below eye level only at top)
  {
    const a = localBoxWorldAABB(cx, y, cz, rotY, 0, h - 0.02, 0.01, w + 0.03, 0.04, d + 0.03);
    B.addBox('woodDark', cx, y + h + 0.0, cz, w + 0.03, 0.04, d + 0.03, { ry: rotY, worldUV: false });
    void a;
  }

  const root = new THREE.Group();
  root.position.set(cx, y, cz);
  root.rotation.y = rotY;
  ctx.scene.add(root);

  const io = {
    id: o.id || `hidecab-${ctx.hideCabinets3 ? ctx.hideCabinets3.length : 0}`,
    kind: 'hideCabinet', label: o.label || '百叶门藏衣柜',
    aptIndex: o.aptIndex ?? -1, roomName: o.roomName || '', roomId: o.roomId || null,
    root, w, h, d, cx, y, cz, rotY, doors: [], slots: [], openFrac: 0,
    colliders
  };

  const hxLocal = -w / 2 + 0.015, dirX = 1, leafW = w - 0.03, doorH = h - 0.08, doorBottom = 0.04;
  const dg = new THREE.Group();
  dg.position.set(hxLocal, doorBottom, d / 2 - 0.012);
  root.add(dg);
  const doorMat = new THREE.MeshStandardMaterial({ map: ctx.T.woodMid, roughness: 0.56, metalness: 0.03, color: 0xcab08c });
  const leafMesh = new THREE.Mesh(louverDoorGeo(leafW, doorH), doorMat);
  leafMesh.castShadow = true; leafMesh.receiveShadow = true;
  dg.add(leafMesh);

  const part = { index: 0, isDoor: true, group: dg, frac: 0, target: 0, mesh: leafMesh, hxLocal, dirX, leafW, doorH, doorBottom };
  const hitMesh = makeHitBox(dg, leafW, doorH, 0.07, dirX * leafW * 0.5, 0, 0.016, { type: 'io', io, part }, ctx);
  part.hitMesh = hitMesh;
  const cap = { x1: 0, z1: 0, x2: 0, z2: 0, minY: y + doorBottom, maxY: y + doorBottom + doorH, r: 0.035, enabled: false };
  ctx.dynCapsules.push(cap);
  part.capsule = cap;
  io.doors.push(part);
  io.doorPart = part;

  // Interior hitbox inside the open doorway: E here enters cabinet (never triggers while door blocks it from front)
  const interiorPart = { isInterior: true, index: -1 };
  io.interiorPart = interiorPart;
  const interiorHit = makeHitBox(root, w - 0.14, h - 0.3, 0.3, 0, 0.14, d / 2 - 0.22, { type: 'io', io, part: interiorPart }, ctx);
  io.interiorHitMesh = interiorHit;

  // World anchor inside cabinet (feet) & facing outward
  const [ax, az] = localToWorldXZ(cx, cz, rotY, 0, -0.02);
  io.anchorIn = new THREE.Vector3(ax, y + 0.045, az);

  io.updateCabinet = (dt) => {
    const dp = part;
    const diff = dp.target - dp.frac;
    if (Math.abs(diff) > 0.001) dp.frac += Math.sign(diff) * Math.min(Math.abs(diff), dt * 3.4);
    dp.frac = Math.max(0, Math.min(1, dp.frac));
    const ry = -dp.dirX * dp.frac * 1.78;
    dp.group.rotation.y = ry;
    io.openFrac = dp.frac;
    const tipLocalX = dp.hxLocal + dp.dirX * dp.leafW * Math.cos(ry);
    const tipLocalZ = (d / 2 - 0.012) - dp.dirX * dp.leafW * Math.sin(ry);
    const [x1, z1] = localToWorldXZ(cx, cz, rotY, dp.hxLocal, d / 2 - 0.012);
    const [x2, z2] = localToWorldXZ(cx, cz, rotY, tipLocalX, tipLocalZ);
    cap.x1 = x1; cap.z1 = z1; cap.x2 = x2; cap.z2 = z2;
    const hiddenHere = ctx.game && ctx.game.hide && ctx.game.hide.inCabinet && ctx.game.hide.cabinetId === io.id;
    cap.enabled = dp.frac > 0.1 && !hiddenHere;
  };
  io.updateCabinet(0);

  io.onTrigger = (p) => {
    if (!ctx.hideMgr) return false;
    if (p && p.isInterior) return ctx.hideMgr.enter(io);
    part.target = part.target > 0.5 ? 0 : 1;
    if (ctx.audio) ctx.audio.woodCreak(new THREE.Vector3(cx, y + 1.0, cz), part.target > 0.5);
    return true;
  };
  io.promptFor = (p) => {
    if (p && p.isInterior) return '[E] 躲进' + io.label + '（进去后 E 出来，按住 C 憋气）';
    return part.target > 0.5 || part.frac > 0.5
      ? ('[E] 关上' + io.label + '柜门（对准柜内按 E 可躲进去）')
      : ('[E] 打开' + io.label + '柜门（可躲藏的柜子）');
  };

  void mgr;
  return io;
}

// Standalone passable + BFS for foyer (mirrors connectAudit passable with extra candidate box)
function foyerPassableWithExtra(W, ctx, x, z, yRef, urWorld, radius = 0.28) {
  const gr = W.groundAt(x, z, 0.12, yRef + 0.04, 0.36);
  if (Math.abs(gr.y - yRef) > 0.12) return false;
  for (const c of W.queryGrid(W.colGrid, x, z, radius + 0.25)) {
    if (c.enabled === false || c.maxY <= yRef + 0.44 || c.minY >= yRef + 1.66) continue;
    const cx = Math.max(c.minX, Math.min(x, c.maxX)), cz = Math.max(c.minZ, Math.min(z, c.maxZ));
    if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < radius * radius) return false;
  }
  for (const b of ctx.dynAabbs) {
    if (b.enabled === false || b.maxY <= yRef + 0.44 || b.minY >= yRef + 1.66) continue;
    const cx = Math.max(b.minX, Math.min(x, b.maxX)), cz = Math.max(b.minZ, Math.min(z, b.maxZ));
    if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < radius * radius) return false;
  }
  if (urWorld) {
    const cx = Math.max(urWorld.minX, Math.min(x, urWorld.maxX)), cz = Math.max(urWorld.minZ, Math.min(z, urWorld.maxZ));
    if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < radius * radius) return false;
  }
  for (const d of ctx.doors) {
    if (yRef + 1.7 < d.hy || yRef + 0.3 > d.hy + d.height) continue;
    const rot = d.group.rotation.y;
    const ex = d.hx + d.width * Math.cos(rot), ez = d.hz - d.width * Math.sin(rot);
    const sx = ex - d.hx, sz = ez - d.hz, l2 = sx * sx + sz * sz || 1e-6;
    let t = ((x - d.hx) * sx + (z - d.hz) * sz) / l2;
    t = Math.max(0.02, Math.min(0.99, t));
    if (Math.hypot(x - (d.hx + sx * t), z - (d.hz + sz * t)) < radius + d.thick * 0.5 + 0.02) return false;
  }
  return true;
}

function foyerReachable(W, ctx, room, side, planToWorldX, urWorld, startU, startZ, targets) {
  const yRef = room.floorY, CS = 0.2, radius = 0.27;
  const uMin = room.u0 + 0.06, uMax = room.u1 - 0.06, zMin = room.z0 + 0.06, zMax = room.z1 - 0.06;
  const ix0 = Math.floor(uMin / CS), iz0 = Math.floor(zMin / CS);
  const Wn = Math.ceil((uMax - uMin) / CS) + 3, Hn = Math.ceil((zMax - zMin) / CS) + 3;
  const seen = new Uint8Array(Wn * Hn);
  const passMemo = new Map();
  const passAt = (u, z) => {
    const k = Math.round(u / CS) * 100003 + Math.round(z / CS);
    const hit = passMemo.get(k);
    if (hit !== undefined) return hit;
    const v = foyerPassableWithExtra(W, ctx, planToWorldX(u), z, yRef, urWorld, radius);
    passMemo.set(k, v);
    return v;
  };
  let sx = Math.round(startU / CS), sz = Math.round(startZ / CS);
  if (!passAt(sx * CS, sz * CS)) {
    let found = false;
    outer: for (let r = 1; r <= 8; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (passAt((sx + dx) * CS, (sz + dz) * CS)) { sx += dx; sz += dz; found = true; break outer; }
    }
    if (!found) return false;
  }
  const q = [sz * Wn + sx];
  seen[q[0]] = 1;
  for (let qi = 0; qi < q.length; qi++) {
    const ci = q[qi], cx = ci % Wn, cz = (ci / Wn) | 0;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const nx = cx + dx, nz = cz + dz;
      if (nx < 0 || nx >= Wn || nz < 0 || nz >= Hn || seen[nz * Wn + nx]) continue;
      if (dx !== 0 && dz !== 0 && (!passAt((cx + dx) * CS, cz * CS) || !passAt(cx * CS, (cz + dz) * CS))) continue;
      if (passAt((nx + ix0) * CS, (nz + iz0) * CS)) { seen[nz * Wn + nx] = 1; q.push(nz * Wn + nx); }
    }
  }
  void side;
  for (const t of targets) {
    const aix = Math.round(t.u / CS) - ix0, aiz = Math.round(t.z / CS) - iz0;
    let ok = false;
    for (let oz = -2; oz <= 2 && !ok; oz++) for (let ox = -2; ox <= 2; ox++) {
      const nx = aix + ox, nz = aiz + oz;
      if (nx >= 0 && nx < Wn && nz >= 0 && nz < Hn && seen[nz * Wn + nx] && Math.hypot(ox, oz) * CS <= 0.4) { ok = true; break; }
    }
    if (!ok) return false;
  }
  return true;
}

export function buildHideCabinets(ctx) {
  const mgr = ctx.interact, W = ctx.world;
  ctx.hideCabinets3 = ctx.hideCabinets3 || [];
  const allList = ctx.hideCabinets3;

  for (const apt of ctx.apartments3) {
    apt.hideCabinets = [];
    apt.hideCabinetIds = [];
    const side = apt.side;
    const roomKeep = apt._roomKeep, approachKeeps = apt._approachKeeps, placedFurn = apt._placedFurn, roomDoorAnchors = apt._roomDoorAnchors;

    const addCabinet = (room, spec, ur, inward, tier) => {
      const relaxed = tier > 0;
      const footDU = ur.u1 - ur.u0, footDZ = ur.z1 - ur.z0;
      void footDU; void footDZ;
      const uc = (ur.u0 + ur.u1) / 2, zc = (ur.z0 + ur.z1) / 2;
      const wx = apt.planToWorldX(uc), wz = zc;
      const rotY = Math.atan2(side * inward.iu, inward.iz);
      const io = createHideCabinet(ctx, {
        cx: wx, y: room.floorY, cz: wz, rotY, w: spec.w, d: spec.d, h: spec.h,
        aptIndex: apt.aptIndex, roomName: room.name, roomId: room.id,
        label: room.isSecret ? '暗室小立柜' : (room.role === 'foyer' || room.isCorridor ? '玄关/过道窄衣柜' : '百叶门藏衣柜'),
        id: `hidecab-${apt.aptIndex}-${room.id}`
      });
      // Mark used slot id disambiguated when multiple per room (we place 1 per room)
      placedFurn.get(room.id).push(ur);
      const front = { ...ur };
      const frontClear = relaxed ? 0.4 : 0.7;
      if (inward.iu > 0) front.u1 = ur.u1 + frontClear; else if (inward.iu < 0) front.u0 = ur.u0 - frontClear;
      if (inward.iz > 0) front.z1 = ur.z1 + frontClear; else if (inward.iz < 0) front.z0 = ur.z0 - frontClear;
      approachKeeps.get(room.id).push(front);
      io.frontZonePlan = front;
      io.urPlan = ur;
      allList.push(io);
      apt.hideCabinets.push(io);
      apt.hideCabinetIds.push(io.id);
      return io;
    };

    for (const room of apt.rooms) {
      if (room._hideCabinet) continue;
      const area = (room.u1 - room.u0) * (room.z1 - room.z0);
      const hCab = Math.min(2.04, (room.h || 2.6) - 0.18);
      const sizes = area < 5.5
        ? [{ w: 0.68, d: 0.55, h: hCab }, { w: 0.62, d: 0.52, h: hCab }]
        : [{ w: 0.88, d: 0.64, h: hCab }, { w: 0.80, d: 0.60, h: hCab }, { w: 0.70, d: 0.56, h: hCab }, { w: 0.64, d: 0.52, h: hCab }];
      const anchors = roomDoorAnchors.get(room.id) || [];
      const keepsAll = roomKeep.get(room.id) || [];
      const isFoyer = room.role === 'foyer';
      // Identify doorway keep rects (generated from plannedDoors with 1.35m furniture depth) vs special keeps (hatch/secret/balcony/loft/full-foyer)
      const origDoorKeeps = [], tightDoorKeeps = [];
      for (const po of (apt._plannedDoors || [])) {
        if (po.aId !== room.id && po.bId !== room.id) continue;
        if (po.axis === 'z') {
          const uWall = po.fixedPlan;
          const rmOther = apt._roomById.get(po.aId === room.id ? po.bId : po.aId);
          const sideSign = rmOther ? ((rmOther.u0 + rmOther.u1) / 2 > uWall ? 1 : -1) : (room.u0 + room.u1) / 2 > uWall ? -1 : 1;
          // inward into THIS room sign: center of room relative to uWall
          const inSign = (room.u0 + room.u1) / 2 > uWall ? 1 : -1;
          void sideSign;
          const z0 = po.cZ - po.w / 2 - 0.28, z1 = po.cZ + po.w / 2 + 0.28;
          origDoorKeeps.push({ u0: inSign > 0 ? uWall - 0.2 : uWall - 1.35, u1: inSign > 0 ? uWall + 1.35 : uWall + 0.2, z0, z1 });
          tightDoorKeeps.push({ u0: inSign > 0 ? uWall - 0.2 : uWall - 0.86, u1: inSign > 0 ? uWall + 0.86 : uWall + 0.2, z0: po.cZ - po.w / 2 - 0.11, z1: po.cZ + po.w / 2 + 0.11 });
        } else {
          const zWall = po.fixedPlan, cu = po.cPlan;
          const inSign = (room.z0 + room.z1) / 2 > zWall ? 1 : -1;
          const u0 = cu - po.w / 2 - 0.28, u1 = cu + po.w / 2 + 0.28;
          origDoorKeeps.push({ u0, u1, z0: inSign > 0 ? zWall - 0.2 : zWall - 1.35, z1: inSign > 0 ? zWall + 1.35 : zWall + 0.2 });
          tightDoorKeeps.push({ u0: cu - po.w / 2 - 0.11, u1: cu + po.w / 2 + 0.11, z0: inSign > 0 ? zWall - 0.2 : zWall - 0.86, z1: inSign > 0 ? zWall + 0.86 : zWall + 0.2 });
        }
      }
      const isDoorKeep = (k) => origDoorKeeps.some(d => Math.abs(d.u0 - k.u0) < 0.01 && Math.abs(d.u1 - k.u1) < 0.01 && Math.abs(d.z0 - k.z0) < 0.01 && Math.abs(d.z1 - k.z1) < 0.01);
      const specialKeepsRaw = keepsAll.filter(k => !isDoorKeep(k) && !(isFoyer && k.u0 <= room.u0 + 0.05 && k.u1 >= room.u1 - 0.05 && k.z0 <= room.z0 + 0.05 && k.z1 >= room.z1 - 0.05));
      // Replace oversized 2.2x2.5 furniture hatch keep with exact physical hatch hole + lid clearance box (1.36x1.36m around hatch center)
      let specialKeeps = specialKeepsRaw;
      const hatchOp = apt.secretInfo && apt.secretInfo.type === 'floorHatch' ? apt.secretInfo.opener : null;
      if (hatchOp && Math.abs(hatchOp.y - room.floorY) < 0.3) {
        const hu = Math.abs(hatchOp.cx) - 2.2, hz = hatchOp.cz;
        specialKeeps = specialKeepsRaw.filter(k => !(Math.abs((k.u0 + k.u1) / 2 - hu) < 0.2 && Math.abs((k.z0 + k.z1) / 2 - hz) < 0.25 && (k.u1 - k.u0) > 2.0));
        specialKeeps.push({ u0: hu - 0.68, u1: hu + 0.68, z0: hz - 0.68, z1: hz + 0.68 });
      }
      const keeps = specialKeeps;
      const placed = placedFurn.get(room.id) || [];
      const appKeeps = approachKeeps.get(room.id) || [];
      const fp = room.freePoint || { u: (room.u0 + room.u1) / 2, z: (room.z0 + room.z1) / 2 };

      // Loft stair approach keep boxes in plan coords
      const extraStairKeeps = [];
      if (apt.loftStair) {
        const ls = apt.loftStair;
        const bu = Math.abs(ls.bottomX) - 2.2, tu = Math.abs(ls.topX) - 2.2;
        if (Math.abs(ls.floorY - room.floorY) < 0.5) extraStairKeeps.push({ u0: bu - 0.72, u1: bu + 0.72, z0: ls.bottomZ - 0.72, z1: ls.bottomZ + 0.72 });
        if (Math.abs(ls.mezzY - room.floorY) < 0.5) extraStairKeeps.push({ u0: tu - 0.72, u1: tu + 0.72, z0: ls.topZ - 0.72, z1: ls.topZ + 0.72 });
      }

      // Minimal doorway threshold rectangles (exact opening width, 0.62m clear on each side) so cabinet never sits in doorway opening
      const thresholdDoorRects = [], shallowDoorRects = [];
      for (const po of (apt._plannedDoors || [])) {
        if (po.aId !== room.id && po.bId !== room.id) continue;
        if (po.axis === 'z') {
          const uWall = po.fixedPlan;
          thresholdDoorRects.push({ u0: uWall - 0.62, u1: uWall + 0.62, z0: po.cZ - po.w / 2, z1: po.cZ + po.w / 2 });
          shallowDoorRects.push({ u0: uWall - 0.45, u1: uWall + 0.45, z0: po.cZ - po.w / 2, z1: po.cZ + po.w / 2 });
        } else {
          const zWall = po.fixedPlan;
          thresholdDoorRects.push({ u0: po.cPlan - po.w / 2, u1: po.cPlan + po.w / 2, z0: zWall - 0.62, z1: zWall + 0.62 });
          shallowDoorRects.push({ u0: po.cPlan - po.w / 2, u1: po.cPlan + po.w / 2, z0: zWall - 0.45, z1: zWall + 0.45 });
        }
      }

      // Snapshot static room walk obstacles once per room cabinet search (no static colliders change until a cabinet is placed and loop ends)
      const walkCheck = (!isFoyer && apt._createRoomWalkGridChecker) ? apt._createRoomWalkGridChecker(room) : null;
      let candidateFP = null;
      const checkCandidate = (ur, inward, spec, tier) => {
        candidateFP = null;
        // tier: 0 = strictest, 1 = relaxed, 2 = minimum doorway-opening preservation
        const pad = 0.07;
        if (ur.u0 < room.u0 + pad || ur.u1 > room.u1 - pad || ur.z0 < room.z0 + pad || ur.z1 > room.z1 - pad) return false;
        // Special keeps (floor hatch hole & lid swing, secret opener & slide zones, loft stair keeps, balcony door keep) strictly respected
        if (specialKeeps.some(k => rectsOverlap(ur, k, -0.02))) return false;
        if (tier < 2 && tightDoorKeeps.some(k => rectsOverlap(ur, k, tier === 0 ? -0.03 : -0.08))) return false;
        if (tier === 2 && thresholdDoorRects.some(k => rectsOverlap(ur, k, -0.02))) return false;
        if (tier >= 3 && shallowDoorRects.some(k => rectsOverlap(ur, k, -0.02))) return false;
        if (extraStairKeeps.some(k => rectsOverlap(ur, k, 0))) return false;
        for (const p of placed) if (rectsOverlap(ur, p, tier === 0 ? 0.05 : (tier === 1 ? 0.02 : -0.01))) return false;
        if (tier === 0) {
          for (const ak of appKeeps) if (rectsOverlap(ur, ak, -0.02)) return false;
        }
        const anchorMinD = tier === 0 ? 0.32 : (tier === 1 ? 0.26 : (tier === 2 ? 0.09 : 0.05));
        for (const a of anchors) if (distPointRect(a.u, a.z, ur) < anchorMinD) return false;
        if (tier < 2 && distPointRect(fp.u, fp.z, ur) < (tier === 0 ? 0.4 : 0.34)) return false;
        // freePoint itself must never be covered by cabinet footprint
        if (distPointRect(fp.u, fp.z, ur) < 0.16) return false;

        if (isFoyer) {
          if (ur.u0 < 0.24) return false; // keep pocket note on u=0 wall clear
          if (distPointRect(0.14, 0.66, ur) < (tier < 2 ? 0.95 : 0.84)) return false; // front door swing fan
          const urW = { minX: Math.min(apt.planToWorldX(ur.u0), apt.planToWorldX(ur.u1)), maxX: Math.max(apt.planToWorldX(ur.u0), apt.planToWorldX(ur.u1)), minZ: ur.z0, maxZ: ur.z1 };
          const fTargets = [{ u: 0.6, z: 1.1 }, ...anchors, { u: fp.u, z: fp.z }];
          if (!foyerReachable(W, ctx, room, side, u => apt.planToWorldX(u), urW, 0.62, 1.1, fTargets)) return false;
          return true;
        }

        // Non-foyer: pure physical connectivity check (all door anchors linked in ONE main component + a real standing freePoint)
        // Note: do NOT use g.ok's 1.6m^2 furniture-area aesthetic minimum; connectivity is anchor reachability, verified independently by connectAudit BFS.
        const g = walkCheck ? walkCheck([ur]) : apt._computeRoomWalkGrid(room, [ur]);
        const CS = g.CS, nx = g.nx, nz = g.nz;
        const ix0g = Math.ceil((room.u0 + 0.07) / CS - 1e-6), iz0g = Math.ceil((room.z0 + 0.07) / CS - 1e-6);
        if (g.count * CS * CS < 0.85) return false;

        // Every door anchor must have a main-component free cell within 0.78m (stricter than computeRoomWalkGrid's 0.9m)
        for (const a of anchors) {
          const aix = Math.round(a.u / CS) - ix0g, aiz = Math.round(a.z / CS) - iz0g;
          let bestD = 1e9;
          for (let oz = -4; oz <= 4; oz++) for (let ox = -4; ox <= 4; ox++) {
            const xx = aix + ox, zz = aiz + oz;
            if (xx < 0 || xx >= nx || zz < 0 || zz >= nz) continue;
            if (!g.seen[zz * nx + xx]) continue;
            const d = Math.hypot(ox, oz) * CS;
            if (d < bestD) bestD = d;
          }
          if (bestD > 0.78) return false;
        }

        // Find a standing freePoint in main component (seen) with >=0.34m clearance (cells around it free of ur & furniture & walls)
        const urWMinX = Math.min(apt.planToWorldX(ur.u0), apt.planToWorldX(ur.u1)), urWMaxX = Math.max(apt.planToWorldX(ur.u0), apt.planToWorldX(ur.u1));
        let bestPt = null, bestScore = -1;
        for (let iz = 2; iz < nz - 2; iz++) for (let ix = 2; ix < nx - 2; ix++) {
          if (!g.seen[iz * nx + ix]) continue;
          // check 5x5 (+-0.4m) neighborhood all passable (not blocked & in seen)
          let clearR = 0.4, allFree = true;
          for (let oz = -2; oz <= 2 && allFree; oz++) for (let ox = -2; ox <= 2; ox++) {
            if (g.blocked[(iz + oz) * nx + (ix + ox)] || !g.seen[(iz + oz) * nx + (ix + ox)]) { if (Math.hypot(ox, oz) * CS <= 0.28) { allFree = false; break; } else clearR = Math.min(clearR, Math.hypot(ox, oz) * CS - 0.05); }
          }
          if (!allFree) clearR = 0.28;
          if (clearR < 0.34) continue;
          const u = (ix0g + ix) * CS, z = (iz0g + iz) * CS;
          // Prefer points with good distance from cabinet & near room center-ish
          const dCab = distPointRect(u, z, ur);
          const score = clearR * 3 + Math.min(1.5, dCab);
          if (score > bestScore) { bestScore = score; bestPt = { u, z, clearance: clearR }; }
        }
        if (!bestPt) return false;
        void urWMinX; void urWMaxX; void fp;
        candidateFP = bestPt;
        void spec;
        return true;
      };

      let done = false;
      for (const tier of [0, 1, 2, 3]) {
        if (done) break;
        for (const spec of sizes) {
          if (done) break;
          const walls = [{ iu: 1, iz: 0 }, { iu: -1, iz: 0 }, { iu: 0, iz: 1 }, { iu: 0, iz: -1 }];
          for (const inward of walls) {
            if (done) break;
            for (let i = 0; i < 16 && !done; i++) {
              const t = 0.08 + (0.84 * i) / 15;
              const footDU = Math.abs(inward.iu) > 0 ? spec.d : spec.w;
              const footDZ = Math.abs(inward.iz) > 0 ? spec.d : spec.w;
              let uc, zc;
              if (inward.iu !== 0) {
                const uWall = inward.iu > 0 ? room.u0 + 0.08 : room.u1 - 0.08;
                uc = uWall + inward.iu * (footDU / 2);
                zc = (room.z0 + 0.11) + (room.z1 - room.z0 - 0.22) * t;
              } else {
                const zWall = inward.iz > 0 ? room.z0 + 0.08 : room.z1 - 0.08;
                zc = zWall + inward.iz * (footDZ / 2);
                uc = (room.u0 + 0.11) + (room.u1 - room.u0 - 0.22) * t;
              }
              const ur = { u0: uc - footDU / 2, u1: uc + footDU / 2, z0: zc - footDZ / 2, z1: zc + footDZ / 2 };
              if (!checkCandidate(ur, inward, spec, tier)) continue;
              const io = addCabinet(room, spec, ur, inward, tier);
              if (candidateFP && !isFoyer) room.freePoint = { u: candidateFP.u, z: candidateFP.z, x: apt.planToWorldX(candidateFP.u), clearance: candidateFP.clearance };
              room._hideCabinet = io;
              done = true;
            }
          }
          // Interior/freestanding fallback search on 0.15m grid for compact sizes
          if (!done && tier >= 1) {
            const spec2 = spec;
            for (let zc = room.z0 + 0.31; zc <= room.z1 - 0.3 && !done; zc += 0.15) {
              for (let uc = room.u0 + 0.31; uc <= room.u1 - 0.3 && !done; uc += 0.15) {
                const nearU = Math.min(uc - room.u0, room.u1 - uc), nearZ = Math.min(zc - room.z0, room.z1 - zc);
                const faceIn = nearU < nearZ ? { iu: uc < (room.u0 + room.u1) / 2 ? 1 : -1, iz: 0 } : { iu: 0, iz: zc < (room.z0 + room.z1) / 2 ? 1 : -1 };
                const fdu2 = Math.abs(faceIn.iu) > 0 ? spec2.d : spec2.w, fdz2 = Math.abs(faceIn.iz) > 0 ? spec2.d : spec2.w;
                const ur2 = { u0: uc - fdu2 / 2, u1: uc + fdu2 / 2, z0: zc - fdz2 / 2, z1: zc + fdz2 / 2 };
                if (!checkCandidate(ur2, faceIn, spec2, tier)) continue;
                const io = addCabinet(room, spec2, ur2, faceIn, tier);
                if (candidateFP && !isFoyer) room.freePoint = { u: candidateFP.u, z: candidateFP.z, x: apt.planToWorldX(candidateFP.u), clearance: candidateFP.clearance };
                room._hideCabinet = io;
                done = true;
              }
            }
          }
        }
      }
    }
  }

  // Hide manager: gameplay state machine for entering/leaving/breath/60s safety period
  const hideMgr = {
    findById(id) { return allList.find(c => c.id === id) || null; },

    ensureState() {
      const g = ctx.game;
      if (!g) return null;
      if (!g.hide) g.hide = {};
      const h = g.hide;
      if (h.inCabinet === undefined) {
        Object.assign(h, {
          inCabinet: false, cabinetId: null, holdBreath: false, breath: 1.0,
          hiddenSeconds: 0, completedCount: 0, safeUntil: 0, hideStartAt: 0,
          gaspLock: false, rewarded: false
        });
      }
      return h;
    },

    standablePoint(x, z, refY) {
      const g = W.groundAt(x, z, 0.27, refY + 0.2, 0.45);
      if (g.y < -500 || Math.abs(g.y - refY) > 0.2) return false;
      const r = 0.27;
      for (const c of W.queryGrid(W.colGrid, x, z, r + 0.3)) {
        if (c.enabled === false || c.maxY <= refY + 0.43 || c.minY >= refY + 1.7) continue;
        const cx = Math.max(c.minX, Math.min(x, c.maxX)), cz = Math.max(c.minZ, Math.min(z, c.maxZ));
        if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < r * r) return false;
      }
      for (const b of ctx.dynAabbs) {
        if (b.enabled === false || b.maxY <= refY + 0.43 || b.minY >= refY + 1.7) continue;
        const cx = Math.max(b.minX, Math.min(x, b.maxX)), cz = Math.max(b.minZ, Math.min(z, b.maxZ));
        if ((x - cx) * (x - cx) + (z - cz) * (z - cz) < r * r) return false;
      }
      return true;
    },

    enter(io) {
      const g = ctx.game, player = ctx.player;
      const h = this.ensureState();
      if (!g || !player || !io || h.inCabinet) return false;
      if (g.phase === 'finale' || g.escaped) { ctx.notify('［它在追你——别躲柜子了，直接跑去院门！］', 2.2); return false; }
      io.doorPart.frac = 1; io.doorPart.target = 0;
      io.updateCabinet(0);
      if (!player._origEyeHeight) player._origEyeHeight = player.eyeHeight;
      player.eyeHeight = 1.50;
      player.hidden = true;
      player.hideAnchor = io.anchorIn.clone();
      player.pos.copy(player.hideAnchor);
      player.vel.set(0, 0, 0); player.vy = 0;
      player.yaw = io.rotY + Math.PI;
      player.pitch = 0;
      player.eyeSmoothY = player.pos.y + player.eyeHeight;
      player.updateCamera(0);

      h.inCabinet = true; h.cabinetId = io.id;
      h.hiddenSeconds = 0; h.hideStartAt = g.playTime;
      h.breath = 1.0; h.holdBreath = false; h.gaspLock = false; h.rewarded = false;
      h.nextBreathSoundAt = g.playTime + 3.0;
      io.doorPart.target = 0;
      if (ctx.audio) {
        ctx.audio.woodCreak(new THREE.Vector3(io.cx, io.y + 1.1, io.cz), false);
        ctx.audio.playClip('door_creak', { pos: { x: io.cx, y: io.y + 1.2, z: io.cz }, volume: 0.65, rate: 0.85, tag: 'hide_door' });
      }
      if (ctx.fireHook) ctx.fireHook('hideStart', { cabinetId: io.id, roomKey: io.aptIndex + ':' + io.roomId });
      return true;
    },

    exit(reason = 'manual') {
      const g = ctx.game, player = ctx.player;
      const h = this.ensureState();
      if (!g || !player || !h.inCabinet) return false;
      const io = this.findById(h.cabinetId);
      h.inCabinet = false; h.cabinetId = null; h.holdBreath = false; h.gaspLock = false;
      player.hidden = false;
      player.hideAnchor = null;
      player.eyeHeight = player._origEyeHeight || 1.62;
      if (io) {
        io.doorPart.target = 1;
        const offsets = [[0, io.d / 2 + 0.72], [0, io.d / 2 + 0.92], [0.3, io.d / 2 + 0.78], [-0.3, io.d / 2 + 0.78]];
        let placed = false;
        for (const [lx, lz] of offsets) {
          const [wx, wz] = localToWorldXZ(io.cx, io.cz, io.rotY, lx, lz);
          if (this.standablePoint(wx, wz, io.y)) {
            player.pos.set(wx, W.groundAt(wx, wz, 0.27, io.y + 0.2, 0.45).y, wz);
            placed = true; break;
          }
        }
        if (!placed) {
          const [wx, wz] = localToWorldXZ(io.cx, io.cz, io.rotY, 0, io.d / 2 + 0.8);
          player.pos.set(wx, io.y, wz);
        }
        if (ctx.audio) ctx.audio.playClip('door_creak', { pos: { x: io.cx, y: io.y + 1.2, z: io.cz }, volume: 0.6, tag: 'hide_door' });
      }
      player.vel.set(0, 0, 0); player.vy = 0;
      player.eyeSmoothY = player.pos.y + player.eyeHeight;
      player.updateCamera(0);
      if (ctx.fireHook) ctx.fireHook('hideEnd', { cabinetId: io ? io.id : null, reason, hiddenSeconds: h.hiddenSeconds, safeUntil: h.safeUntil });
      return true;
    },

    update(dt) {
      for (const io of allList) {
        const p = ctx.playerPos;
        const d2 = p ? ((io.cx - p.x) ** 2 + (io.cz - p.z) ** 2 + (io.y - p.y) ** 2) : 0;
        if (d2 < 36 * 36) io.updateCabinet(dt);
      }
      const g = ctx.game, player = ctx.player;
      if (!g || !player) return;
      const h = this.ensureState();
      const hidePanel = document.getElementById('hidePanel');
      const breathFill = document.getElementById('breathFill');
      const hideStatus = document.getElementById('hideStatus');
      const safeBanner = document.getElementById('safeBanner');

      if (h.inCabinet) {
        if (player.mode === 'fly') player.mode = 'walk';
        player.pos.copy(player.hideAnchor);
        player.vel.set(0, 0, 0); player.vy = 0;
        h.hiddenSeconds += dt;
        const wantHold = player.keys.has('KeyC') || player.keys.has('KeyT');
        if (!wantHold) h.gaspLock = false;
        if (wantHold && !h.gaspLock) {
          h.holdBreath = true;
          h.breath = Math.max(0, h.breath - dt / 14);
          if (h.breath <= 0) {
            h.gaspLock = true; h.holdBreath = false;
            h.noisyUntil = g.playTime + 4.0;
            if (ctx.audio) ctx.audio.playClip('breath_agitated', { pos: { x: player.pos.x, y: player.pos.y + 1.5, z: player.pos.z }, volume: 0.85, tag: 'player_breath' });
          }
        } else {
          h.holdBreath = false;
          h.breath = Math.min(1, h.breath + dt / 9);
        }

        // Audible breathing when not holding breath near searching entity
        const ent = ctx.entity3;
        const entNear = ent && ent.isActiveNear && ent.isActiveNear(player.pos, 10);
        if (!h.holdBreath && entNear && g.playTime >= (h.nextBreathSoundAt || 0)) {
          h.nextBreathSoundAt = g.playTime + 3.4;
          if (ctx.audio) ctx.audio.playClip('breath_heavy', { pos: { x: player.pos.x, y: player.pos.y + 1.5, z: player.pos.z }, volume: 0.5, rate: 1.1, tag: 'player_breath' });
        }

        if (h.hiddenSeconds >= 60 && !h.rewarded) {
          h.rewarded = true;
          h.completedCount++;
          h.safeUntil = g.playTime + 300;
          g.safeUntil = h.safeUntil;
          if (ctx.entity3) ctx.entity3.giveUp('hide_60s');
          if (ctx.audio) ctx.audio.playClip('step_far_neighbour', { pos: { x: player.pos.x + 1.5, y: player.pos.y + 0.5, z: player.pos.z - 3 }, volume: 0.5, rate: 0.8, tag: 'hide_relief' });
          ctx.notify('脚步声远了。', 3.2, true);
          if (ctx.fireHook) ctx.fireHook('hideSafePeriod', { safeUntil: h.safeUntil, completedCount: h.completedCount });
        }

        if (hidePanel) hidePanel.style.display = 'block';
        if (breathFill) {
          breathFill.style.width = Math.round(h.breath * 100) + '%';
          breathFill.style.background = h.holdBreath ? '#d8a84c' : (h.breath < 0.3 ? '#d6493b' : '#6ea8b8');
        }
        if (hideStatus) {
          const sec = Math.floor(h.hiddenSeconds);
          hideStatus.textContent = !ctx.detailedHints
            ? (h.holdBreath ? '松开 C 换气' : '按住 C 屏息　·　E 离开')
            : sec < 60
            ? `已躲藏 ${sec} / 60 秒` + (h.holdBreath ? ' · 憋气中…' : ' · 按住 C 憋气 · E 出柜')
            : `已安全（它已放弃） · 按 E 离开柜子`;
        }
      } else {
        h.holdBreath = false;
        h.breath = Math.min(1, (h.breath ?? 1) + dt / 6);
        if (hidePanel) hidePanel.style.display = 'none';
      }

      if (safeBanner) {
        if (g.playTime < (h.safeUntil || 0)) {
          const rem = Math.max(0, h.safeUntil - g.playTime);
          const mm = String(Math.floor(rem / 60)).padStart(2, '0'), ss = String(Math.floor(rem % 60)).padStart(2, '0');
          safeBanner.textContent = `安全时间 ${mm}:${ss} · 它暂时不会来找你`;
          safeBanner.style.display = 'block';
        } else safeBanner.style.display = 'none';
      }
    },

    getState() {
      const h = this.ensureState();
      return h ? { ...h } : null;
    }
  };

  ctx.hideMgr = hideMgr;
  return hideMgr;
}
