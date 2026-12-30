import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addWallPlate } from './props.js';
import { rr, ri, pick, rand } from './textures.js';

// Max swing angle: < 90deg (84.8deg) so a door leaf hinged on a jamb can NEVER sweep into the adjacent solid wall segment.
export const MAX_DOOR_OPEN_RAD = Math.PI / 2 - 0.09;

export function clampDoorAngle(d, a) {
  const lim = d.mag || MAX_DOOR_OPEN_RAD;
  return Math.max(-lim, Math.min(lim, a));
}

// Door leaf with hinge group, hardware, interaction & exact capsule-segment collision
export function createDoor(ctx, opts) {
  const {
    id, hx, hy, hz, width = 0.9, height = 2.05, thick = 0.055,
    closedRotY, initialAngle = 0,
    matKey = 'doorWood', locked = false, label = '房门',
    couplet = null, roomNumber = null, peephole = false,
    isGate = false, unitGate = false, noInteract = false
  } = opts;
  const rawDelta = opts.openDelta !== undefined ? opts.openDelta : 1.45;
  const openDelta = Math.sign(rawDelta || 1) * Math.min(Math.abs(rawDelta), MAX_DOOR_OPEN_RAD);

  const group = new THREE.Group();
  group.position.set(hx, hy, hz);
  group.rotation.y = closedRotY;

  // leaf geometry shifted so hinge is at local origin x=0
  const leafW = width - 0.016;
  const geo = new THREE.BoxGeometry(leafW, height - 0.01, thick);
  // UV for door front/back = 0..1 across panel
  const uv = geo.attributes.uv;
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z (4 verts each)
  for (let f = 0; f < 6; f++) {
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      if (f === 4 || f === 5) {
        uv.setXY(i, f === 4 ? uv.getX(i) : 1 - uv.getX(i), uv.getY(i));
      } else {
        uv.setXY(i, uv.getX(i) * 0.06, uv.getY(i) * 0.2);
      }
    }
  }
  geo.translate(leafW / 2 + 0.006, (height - 0.01) / 2, 0);
  const mat = ctx.materials[matKey] || matKey;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);

  // Merge all door hardware (handles, lock plates, peephole, kickplate, bars) into ONE mesh per door (2 draw calls per door total)
  const hwGeos = [];
  const mkBox = (w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g.toNonIndexed(); };
  const mkCylZ = (r, len, x, y, z, seg = 8) => { const g = new THREE.CylinderGeometry(r, r, len, seg); g.rotateX(Math.PI / 2); g.translate(x, y, z); return g.toNonIndexed(); };
  for (const side of [-1, 1]) {
    hwGeos.push(mkBox(0.055, 0.24, 0.012, leafW - 0.075, 1.0, side * (thick / 2 + 0.004)));
    hwGeos.push(mkCylZ(0.012, 0.06, leafW - 0.075, 1.02, side * (thick / 2 + 0.03)));
    hwGeos.push(mkBox(0.11, 0.022, 0.022, leafW - 0.03, 1.02, side * (thick / 2 + 0.055)));
  }
  if (peephole) hwGeos.push(mkCylZ(0.013, thick + 0.02, leafW * 0.5, 1.52, 0, 10));
  if (!isGate) hwGeos.push(mkBox(leafW - 0.08, 0.16, thick + 0.006, leafW / 2, 0.12, 0));
  if (unitGate) {
    // Grilles over two smoky panels on a single hinged steel leaf. All
    // decorative parts ride with the original door mesh and its hit volume.
    const panelW = leafW * .5 - .105;
    for (const x of [leafW * .25, leafW * .75]) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(panelW, .83, thick + .009), ctx.materials.ironDark);
      panel.position.set(x, 1.61, 0);
      panel.receiveShadow = true;
      group.add(panel);
      for (const y of [.17, 1.16, 1.72, 2.05]) hwGeos.push(mkBox(panelW + .05, .024, thick + .043, x, y, 0));
      for (let k = -3; k <= 3; k++) {
        hwGeos.push(mkBox(Math.abs(k) === 3 ? .034 : .015, .9, thick + .042, x + panelW * k / 6, 1.61, 0));
      }
    }
    hwGeos.push(mkBox(.032, height - .04, thick + .024, leafW * .5, height * .5, 0));
  }
  for (const g of hwGeos) {
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  }
  const mergedHw = mergeGeometries(hwGeos, false);
  for (const g of hwGeos) g.dispose();
  const metalMesh = new THREE.Mesh(mergedHw, unitGate ? ctx.materials.pipeGalv : ctx.materials.ironDark);
  metalMesh.castShadow = false;
  metalMesh.receiveShadow = true;
  group.add(metalMesh);

  ctx.scene.add(group);

  const door = {
    id, label, group, mesh,
    hx, hy, hz, width: leafW, height, thick,
    closedRotY, openDelta, mag: Math.min(Math.abs(openDelta), MAX_DOOR_OPEN_RAD),
    angle: Math.max(-Math.abs(openDelta), Math.min(Math.abs(openDelta), initialAngle * openDelta)),
    targetAngle: Math.max(-Math.abs(openDelta), Math.min(Math.abs(openDelta), initialAngle * openDelta)),
    open: initialAngle > 0.5,
    locked, isGate, unitGate,
    keyId: opts.keyId || null, roomNum: roomNumber || null, aptIndex: opts.aptIndex ?? null,
    everOpened: initialAngle > 0.5,
    autoClose: false, autoTimer: 0,
    rattleTime: 0, noInteract,
    lockText: opts.lockText || '',
    keepOpen: !!opts.keepOpen,
    isCourtyardGate: !!opts.isCourtyardGate,
    hingeWorld: new THREE.Vector3(hx, hy, hz)
  };

  group.rotation.y = closedRotY + door.angle;
  door.group.rotation.y = group.rotation.y;
  door.mesh.userData.interact = { type: 'door', door };
  ctx.interactables.push(door.mesh);

  // Invisible wider hitbox so clicking/E near frame is forgiving
  const hitGeo = new THREE.BoxGeometry(leafW, height, 0.24);
  hitGeo.translate(leafW / 2, height / 2, 0);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitBox = new THREE.Mesh(hitGeo, hitMat);
  group.add(hitBox);
  hitBox.userData.interact = { type: 'door', door };
  ctx.interactables.push(hitBox);
  door.hitBox = hitBox;

  // Exterior decoration: couplets, 福, room number on corridor/stairwell side
  if (couplet || roomNumber || opts.fu) {
    decorateDoorSurround(ctx, door, opts);
  }

  ctx.doors.push(door);
  return door;
}

function decorateDoorSurround(ctx, door, opts) {
  // Determine outward wall face from closed orientation & whether leaf is on hinge
  // Use explicit wall face passed via opts.face: { axis: 'x'|'z' (coord axis), fixed, sideDir } and wall center u
  const f = opts.face;
  if (!f) return;
  const { T } = ctx;
  if (opts.coupletPair) {
    const [up, down, horiz] = opts.coupletPair;
    const span = opts.coupletSpan || (door.width + 0.64);
    const ch = 1.55, cw = 0.19;
    const fadeQ = Math.round((opts.fade ?? 0.45) * 4) / 4; // quantize fade so textures/materials merge across doors
    const texU = ctx.T.getCouplet(up, { fade: fadeQ });
    const texD = ctx.T.getCouplet(down, { fade: fadeQ });
    const mU = getPaperMat(ctx, texU), mD = getPaperMat(ctx, texD);
    const seedT = (door.id.length % 7) * 0.005;
    addWallPlate(ctx, mU, f.axis, f.fixed, f.sideDir, opts.uc - span / 2, door.hy + 1.3, cw, ch, { offset: 0.022, tilt: 0.022 + seedT });
    addWallPlate(ctx, mD, f.axis, f.fixed, f.sideDir, opts.uc + span / 2, door.hy + 1.3, cw, ch, { offset: 0.022, tilt: -0.018 + seedT });
    if (!ctx._hengpiMatCache) ctx._hengpiMatCache = new Map();
    const hk = horiz + '_' + fadeQ;
    let mH = ctx._hengpiMatCache.get(hk);
    if (!mH) {
      mH = getPaperMat(ctx, ctx.T.makeHengpi(horiz, fadeQ));
      ctx._hengpiMatCache.set(hk, mH);
    }
    addWallPlate(ctx, mH, f.axis, f.fixed, f.sideDir, opts.uc, door.hy + 2.16, 0.68, 0.17, { offset: 0.022, tilt: 0.012 });
  }
  if (opts.fu && !opts.coupletPair) {
    // diamond fu on door leaf itself -> small plane attached to group
    const fm = new THREE.MeshStandardMaterial({ map: ctx.T.makeFu(), transparent: true, alphaTest: 0.1, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2 });
    const fq = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.36), fm);
    fq.position.set(door.width * 0.48, 1.38, door.thick / 2 + 0.004);
    fq.rotation.z = opts.fuTilt ?? 0.05;
    door.group.add(fq);
    const fq2 = fq.clone();
    fq2.position.z = -door.thick / 2 - 0.004;
    fq2.rotation.y = Math.PI;
    door.group.add(fq2);
  }
  if (opts.roomNumber) {
    const numList = ['101', '102', '201', '202', '301', '302', '401', '402', '501', '502', '601', '602'];
    const idx = Math.max(0, numList.indexOf(opts.roomNumber));
    if (!ctx.materials.roomPlateAtlas) {
      const ac = document.createElement('canvas'); ac.width = 1024; ac.height = 384;
      const ax = ac.getContext('2d');
      numList.forEach((num, i) => {
        const c0 = (i % 4) * 256, r0 = Math.floor(i / 4) * 128;
        ax.fillStyle = '#1d352b'; ax.fillRect(c0, r0, 256, 128);
        ax.strokeStyle = '#b7b09a'; ax.lineWidth = 6; ax.strokeRect(c0 + 8, r0 + 8, 240, 112);
        ax.fillStyle = '#ded8c4'; ax.font = 'bold 72px Arial, sans-serif';
        ax.textAlign = 'center'; ax.textBaseline = 'middle';
        ax.fillText(num, c0 + 128, r0 + 68);
        ax.fillStyle = 'rgba(40,28,16,0.25)';
        for (let s = 0; s < 10; s++) ax.fillRect(c0 + Math.random() * 240, r0 + Math.random() * 120, 5, 3);
      });
      const t = new THREE.CanvasTexture(ac); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
      ctx.materials.roomPlateAtlas = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, metalness: 0.05 });
      ctx.materials.roomPlateAtlas.userData.decal = true;
    }
    const col = idx % 4, row = Math.floor(idx / 4);
    const u0 = col / 4 + 0.002, u1 = (col + 1) / 4 - 0.002;
    const v0 = 1 - (row + 1) / 3 + 0.003, v1 = 1 - row / 3 - 0.003;
    addWallPlate(ctx, ctx.materials.roomPlateAtlas, f.axis, f.fixed, f.sideDir, (opts.uc ?? 0) + (door.width / 2 + 0.17), door.hy + 1.62, 0.19, 0.095, { offset: 0.024, uvRect: [u0, v0, u1, v1] });
  }
  // stacked old milk box / newspaper box beside some doors handled in world
}

function getPaperMat(ctx, tex) {
  if (!ctx._paperMats) ctx._paperMats = new Map();
  let m = ctx._paperMats.get(tex);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      map: tex, transparent: true, alphaTest: 0.25, roughness: 0.78, metalness: 0,
      side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3
    });
    ctx._paperMats.set(tex, m);
  }
  return m;
}

export function interactDoor(ctx, door, byPlayerPos) {
  if (door.locked) {
    const unlockedByHook = ctx.tryUnlockDoor ? ctx.tryUnlockDoor(door, byPlayerPos) : false;
    if (!unlockedByHook) {
      door.rattleTime = 0.55;
      ctx.audio && ctx.audio.chainRattle(new THREE.Vector3(door.hx, door.hy + 1, door.hz));
      ctx.notify && ctx.notify(door.lockText || optsLockText(door));
      return false;
    }
    if (door._handledByHook) {
      door._handledByHook = false;
      door.autoTimer = 0;
      return true;
    }
  }
  door.open = !door.open;
  if (door.open) door.everOpened = true;
  if (door.unitGate) {
    // Always swing away from person pushing/pulling it (playerPos may be Vector3 or undefined)
    const px = byPlayerPos ? (byPlayerPos.x ?? byPlayerPos[0]) : ctx.playerPos.x;
    const pz = byPlayerPos ? (byPlayerPos.z ?? byPlayerPos[1]) : ctx.playerPos.z;
    const vx = -Math.sin(door.closedRotY), vz = -Math.cos(door.closedRotY); // tip motion dir per +angle
    const dot = vx * (px - door.hx) + vz * (pz - door.hz);
    const sign = dot < 0 ? 1 : -1;
    door.targetAngle = door.open ? sign * door.mag : 0;
  } else {
    door.targetAngle = door.open ? door.openDelta : 0;
  }
  door.autoTimer = door.keepOpen ? 0 : (door.unitGate ? 40 : (door.isGate ? 14 : 0));
  if (ctx.audio) ctx.audio.doorSwing(new THREE.Vector3(door.hx, door.hy + 1, door.hz), door.open, door.isGate || door.unitGate);
  // door sound triggers nearby sound-activated lamps
  ctx.onSoundAt && ctx.onSoundAt(new THREE.Vector3(door.hx, door.hy, door.hz), door.isGate ? 1.0 : 0.75);
  return true;
}

function optsLockText(door) {
  return door.lockText || `［${door.label}挂着铁链，推不开］`;
}

export function updateDoors(ctx, dt) {
  for (const d of ctx.doors) {
    d.targetAngle = clampDoorAngle(d, d.targetAngle);
    d.angle = clampDoorAngle(d, d.angle);
    if (d.rattleTime > 0) {
      d.rattleTime = Math.max(0, d.rattleTime - dt);
      const r = Math.sin(d.rattleTime * 55) * 0.035 * (d.rattleTime / 0.55);
      d.group.rotation.y = d.closedRotY + d.angle + r;
    }
    const diff = d.targetAngle - d.angle;
    if (Math.abs(diff) > 0.001) {
      const speed = d.open ? (d.isGate ? 1.6 : 1.85) : (d.isGate ? 1.3 : 2.1);
      const step = Math.sign(diff) * Math.min(Math.abs(diff), speed * dt);
      d.angle += step;
    }
    if (d.rattleTime <= 0) {
      d.group.rotation.y = d.closedRotY + d.angle;
    }
    if (d.autoTimer > 0 && d.open && !d.keepOpen) {
      d.autoTimer -= dt;
      if (d.autoTimer <= 0) {
        // only auto-close if player isn't standing in doorway
        const tipX = d.hx + d.width * Math.cos(d.closedRotY + d.angle);
        const tipZ = d.hz - d.width * Math.sin(d.closedRotY + d.angle);
        const midX = (d.hx + tipX) / 2, midZ = (d.hz + tipZ) / 2;
        const px = ctx.playerPos.x, pz = ctx.playerPos.z;
        if (Math.hypot(px - midX, pz - midZ) > 1.15 && Math.abs(d.hy - ctx.playerPos.y) < 2.5) {
          d.open = false;
          d.targetAngle = 0;
          if (ctx.audio && d.hy - ctx.playerPos.y > -20) ctx.audio.doorSwing(new THREE.Vector3(d.hx, d.hy + 1, d.hz), false, d.isGate);
        } else {
          d.autoTimer = 3;
        }
      }
    }
  }
}

// Resolve player circle (x,z,r) at feetY..feetY+height against door leaf capsules
export function resolveDoorCollisions(doors, pos, r, playerH) {
  for (const d of doors) {
    // vertical overlap
    if (pos.y + playerH < d.hy + 0.02 || pos.y > d.hy + d.height - 0.02) continue;
    const rot = d.group.rotation.y;
    const ex = d.hx + d.width * Math.cos(rot);
    const ez = d.hz - d.width * Math.sin(rot);
    const sx = ex - d.hx, sz = ez - d.hz;
    const len2 = sx * sx + sz * sz || 1e-6;
    let t = ((pos.x - d.hx) * sx + (pos.z - d.hz) * sz) / len2;
    t = Math.max(0.02, Math.min(0.99, t));
    const cx = d.hx + sx * t, cz = d.hz + sz * t;
    const dx = pos.x - cx, dz = pos.z - cz;
    const minDist = r + d.thick * 0.5 + 0.02;
    const dist2 = dx * dx + dz * dz;
    if (dist2 < minDist * minDist) {
      const dist = Math.sqrt(dist2) || 0.0001;
      const push = (minDist - dist);
      pos.x += (dx / dist) * push;
      pos.z += (dz / dist) * push;
      // walking into a closed unlocked light door nudges it open slightly if not gate/locked? Keep manual for gates, auto push only light interior doors already ajar
      if (dist < 0.001) pos.x += minDist;
    }
  }
}

// Unified door placement helper guaranteeing open leaf does not block doorway
// axis: 'z' wall runs along Z at fixed x (c is Z center); axis: 'x' wall runs along X at fixed z (c is X center)
// hingeSide: 'start' (smaller coordinate jamb) or 'end'
// swingDir: world direction door swings INTO ('E'/'W' for z-walls, 'N'/'S' for x-walls, or +/-X for entry overrides)
export function placeDoorOnWall(ctx, o) {
  const { axis, fixed, c, w, y } = o;
  const hingeSide = o.hingeSide || 'start';
  const wDoor = w - 0.01;
  let hx, hz, closedRotY, openDelta;
  const openMag = Math.min(MAX_DOOR_OPEN_RAD, Math.max(0.3, o.openMag || 1.5));

  if (axis === 'z') {
    hx = fixed;
    if (hingeSide === 'start') {
      hz = c - w / 2 + 0.012;
      closedRotY = -Math.PI / 2; // leaf along +Z
      openDelta = o.swingDir === 'E' ? openMag : -openMag;
    } else {
      hz = c + w / 2 - 0.012;
      closedRotY = Math.PI / 2; // leaf along -Z
      openDelta = o.swingDir === 'E' ? -openMag : openMag;
    }
  } else {
    hz = fixed;
    if (hingeSide === 'start') {
      hx = c - w / 2 + 0.012;
      closedRotY = 0;
      openDelta = o.swingDir === 'S' ? -openMag : openMag;
    } else {
      hx = c + w / 2 - 0.012;
      closedRotY = Math.PI;
      openDelta = o.swingDir === 'S' ? openMag : -openMag;
    }
  }

  return createDoor(ctx, {
    id: o.id, hx, hy: y, hz, width: wDoor, height: o.h || (w < 0.82 ? 1.98 : 2.05),
    closedRotY, openDelta: o.openDelta !== undefined ? o.openDelta : openDelta,
    initialAngle: o.initialFrac || 0, keyId: o.keyId || null, aptIndex: o.aptIndex ?? null,
    matKey: o.matKey || 'doorWood', locked: !!o.locked, lockText: o.lockText,
    label: o.label || '房门', peephole: o.peephole,
    face: o.face, uc: o.uc, roomNumber: o.roomNumber,
    coupletPair: o.coupletPair, coupletSpan: o.coupletSpan, fade: o.fade,
    fu: o.fu, isGate: o.isGate, unitGate: o.unitGate, keepOpen: o.keepOpen,
    isCourtyardGate: o.isCourtyardGate
  });
}

// Check that rotating door from its current angle toward toAngle does not sweep through walls, furniture or the player.
// Used by self-opening scare doors and entity door opening so paranormal door motion never clips geometry.
export function doorSweepClear(ctx, d, toAngle, opts = {}) {
  if (!d || !ctx || !ctx.world) return false;
  const target = clampDoorAngle(d, toAngle !== undefined ? toAngle : (d.open ? 0 : d.openDelta));
  const a0 = clampDoorAngle(d, d.angle || 0);
  const W = ctx.world;
  const angles = 10;
  const fracs = [0.28, 0.52, 0.76, 0.95];
  const yLo = d.hy + 0.22, yHi = Math.min(d.hy + d.height - 0.06, d.hy + 1.92);

  for (let k = 0; k <= angles; k++) {
    const a = a0 + (target - a0) * (k / angles);
    const rot = d.closedRotY + a;
    const dx = Math.cos(rot), dz = -Math.sin(rot);
    for (const f of fracs) {
      const r = d.width * f;
      const px = d.hx + dx * r, pz = d.hz + dz * r;
      const cands = W.queryGrid(W.colGrid, px, pz, 0.12);
      for (const c of cands) {
        if (!c || c.enabled === false) continue;
        if (c.maxY <= yLo || c.minY >= yHi) continue;
        if (opts.wallsOnly && c.tag !== 'wall') continue;
        // Shrink box slightly for centerline test so hinge rebate margins never false-positive
        if (px > c.minX + 0.012 && px < c.maxX - 0.012 && pz > c.minZ + 0.012 && pz < c.maxZ - 0.012) return false;
      }
      if (!opts.wallsOnly) {
        for (const b of (ctx.dynAabbs || [])) {
          if (!b || b.enabled === false || b.maxY <= yLo || b.minY >= yHi) continue;
          if (px > b.minX - 0.02 && px < b.maxX + 0.02 && pz > b.minZ - 0.02 && pz < b.maxZ + 0.02) return false;
        }
      }
    }
  }

  if (opts.checkPlayer !== false && ctx.playerPos) {
    const p = ctx.playerPos;
    if (Math.abs(p.y - d.hy) < 1.8) {
      // Check swept sector coverage against player position (coarse angular + radial fan check)
      const px = p.x - d.hx, pz = p.z - d.hz;
      const pr = Math.hypot(px, pz);
      if (pr < d.width + 0.32 && pr > 0.1) {
        let pa = Math.atan2(-pz, px) - d.closedRotY;
        while (pa > Math.PI) pa -= Math.PI * 2;
        while (pa < -Math.PI) pa += Math.PI * 2;
        const lo = Math.min(a0, target) - 0.28, hi = Math.max(a0, target) + 0.28;
        if (pa >= lo && pa <= hi && Math.abs(p.x - d.hx) < d.width + 0.4) return false;
      }
    }
  }
  return true;
}

