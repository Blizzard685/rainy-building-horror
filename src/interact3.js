import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Placer } from './props.js';

// Shared geometry pack: one mesh per moving part (vertex-colored on shared texture material => low draw calls & state switches)
class GeoPack {
  constructor() { this.geos = []; }
  _push(g, tint) {
    const ng = g.index ? g.toNonIndexed() : g;
    if (ng !== g) g.dispose();
    for (const k of Object.keys(ng.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'uv') ng.deleteAttribute(k);
    }
    if (!ng.attributes.normal) ng.computeVertexNormals();
    if (!ng.attributes.uv) ng.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(ng.attributes.position.count * 2), 2));
    const col = new THREE.Color(tint ?? 0xffffff);
    const n = ng.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
    ng.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    this.geos.push(ng);
  }
  box(tint, w, h, d, x, yBottom, z, opts = {}) {
    const g = new THREE.BoxGeometry(w, h, d);
    if (opts.rx) g.rotateX(opts.rx);
    if (opts.ry) g.rotateY(opts.ry);
    if (opts.rz) g.rotateZ(opts.rz);
    g.translate(x, yBottom + h / 2, z);
    this._push(g, tint);
    return this;
  }
  cyl(tint, rTop, rBot, h, x, yBottom, z, seg = 10, opts = {}) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
    if (opts.rx) g.rotateX(opts.rx);
    if (opts.ry) g.rotateY(opts.ry);
    if (opts.rz) g.rotateZ(opts.rz);
    g.translate(x, yBottom + h / 2, z);
    this._push(g, tint);
    return this;
  }
  build(material, castShadow = true) {
    if (!this.geos.length) return null;
    const merged = mergeGeometries(this.geos, false);
    for (const g of this.geos) g.dispose();
    this.geos.length = 0;
    const m = new THREE.Mesh(merged, material);
    m.castShadow = castShadow;
    m.receiveShadow = true;
    return m;
  }
}

function drawerOrdinal(n, i) {
  if (n <= 1) return '唯一一层';
  if (i === 0) return '最底层';
  if (i === n - 1) return '最上层';
  return '从上往下第' + (n - i) + '层';
}

// Exact world AABB for an axis-aligned box in rotated local frame (rotY multiples of PI/2 or arbitrary)
function localBoxWorldAABB(cx, y, cz, rotY, lx, lyBottom, lz, w, h, d) {
  const c = Math.cos(rotY), s = Math.sin(rotY);
  const xs = [], zs = [];
  for (const ox of [-w / 2, w / 2]) for (const oz of [-d / 2, d / 2]) {
    const px = lx + ox, pz = lz + oz;
    xs.push(cx + px * c + pz * s);
    zs.push(cz - px * s + pz * c);
  }
  return {
    minX: Math.min(...xs), maxX: Math.max(...xs),
    minY: y + lyBottom, maxY: y + lyBottom + h,
    minZ: Math.min(...zs), maxZ: Math.max(...zs)
  };
}

function localToWorldXZ(cx, cz, rotY, lx, lz) {
  const c = Math.cos(rotY), s = Math.sin(rotY);
  return [cx + lx * c + lz * s, cz - lx * s + lz * c];
}

// Invisible forgiving hitbox with shared invisible material (auto-registered into ctx.interactables for E-raycast)
let HIT_MAT = null;
let CURRENT_CTX = null;
function makeHitBox(parent, w, h, d, x, yBottom, z, info) {
  if (!HIT_MAT) { HIT_MAT = new THREE.MeshBasicMaterial({ visible: false }); }
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate(0, h / 2, 0);
  const m = new THREE.Mesh(geo, HIT_MAT);
  m.position.set(x, yBottom, z);
  m.userData.interact = info;
  m.userData.active = true;
  parent.add(m);
  if (CURRENT_CTX) CURRENT_CTX.interactables.push(m);
  return m;
}

function makeCanvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createInteractManager(ctx) {
  CURRENT_CTX = ctx;
  const M = ctx.materials, W = ctx.world, B = ctx.batch;
  ctx.dynAabbs = ctx.dynAabbs || [];
  ctx.dynCapsules = ctx.dynCapsules || [];
  ctx.lootItems = ctx.lootItems || [];

  const woodMat = new THREE.MeshStandardMaterial({ map: ctx.T.woodMid, roughness: 0.58, metalness: 0.04, vertexColors: true });
  // Procedural clean woven textures (NO floral/polka-dot curtain pattern on beds, tarps or boxes; non-emissive)
  function makeWeaveTex(baseHex, stripeHex, stripeStep) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = baseHex; x.fillRect(0, 0, 128, 128);
    // Fine warp & weft threads
    for (let i = 0; i < 128; i += 2) {
      x.fillStyle = 'rgba(0,0,0,0.045)'; x.fillRect(i, 0, 1, 128);
      x.fillStyle = 'rgba(255,255,255,0.035)'; x.fillRect(0, i, 128, 1);
    }
    if (stripeHex && stripeStep) {
      x.fillStyle = stripeHex;
      for (let i = 4; i < 128; i += stripeStep) { x.fillRect(i, 0, 2, 128); x.fillRect(i + 4, 0, 1, 128); }
    }
    // Tiny subtle cloth fuzz specks
    let s = 17;
    for (let k = 0; k < 900; k++) { s = (s * 16807) % 2147483647; const px = s % 128; s = (s * 16807) % 2147483647; const py = s % 128; x.fillStyle = 'rgba(0,0,0,0.05)'; x.fillRect(px, py, 1, 1); }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2.2, 2.2);
    return tex;
  }
  const fabricMat = new THREE.MeshStandardMaterial({ map: makeWeaveTex('#e4dfd2', null, 0), roughness: 0.9, vertexColors: true });
  const tickingMat = new THREE.MeshStandardMaterial({ map: makeWeaveTex('#ece6d4', 'rgba(88,114,148,0.55)', 26), roughness: 0.88, vertexColors: true });
  const tarpMat = new THREE.MeshStandardMaterial({ map: makeWeaveTex('#d6dad2', null, 0), roughness: 0.72, metalness: 0.04, vertexColors: true });
  // Painted enamel metal texture (fine speckle, NOT wood grain) for iron filing cabinets & fridge door leaves
  const enamelMat = new THREE.MeshStandardMaterial({ map: makeWeaveTex('#f1f1ee', null, 0), roughness: 0.46, metalness: 0.22, vertexColors: true });
  const keyMat = new THREE.MeshStandardMaterial({ color: 0xdcb85e, roughness: 0.2, metalness: 0.92 }); // glints in flashlight, NO emission
  const keyTagMats = new Map();
  const batteryBodyMat = new THREE.MeshStandardMaterial({ color: 0x27333e, roughness: 0.42, metalness: 0.25 });
  const batteryCapMat = new THREE.MeshStandardMaterial({ color: 0xc9a35a, roughness: 0.28, metalness: 0.85 });
  const batteryLabelMat = new THREE.MeshStandardMaterial({
    map: makeCanvasTex(128, 64, (x, w, h) => {
      x.fillStyle = '#d9cfa8'; x.fillRect(0, 0, w, h);
      x.fillStyle = '#b3261e'; x.fillRect(0, 6, w, 14);
      x.fillStyle = '#1b1b1b'; x.font = 'bold 20px sans-serif'; x.textAlign = 'center'; x.fillText('1号电池', 64, 48);
    }), roughness: 0.55
  });
  const noteMat = new THREE.MeshStandardMaterial({
    map: makeCanvasTex(128, 96, (x, w, h) => {
      x.fillStyle = '#ddd3b2'; x.fillRect(0, 0, w, h);
      x.strokeStyle = 'rgba(60,50,35,0.45)'; x.lineWidth = 1.5;
      for (let y = 18; y < h; y += 14) { x.beginPath(); x.moveTo(10, y); x.lineTo(w - 12 - (y % 3) * 6, y); x.stroke(); }
      x.fillStyle = '#8e241c'; x.fillRect(8, 6, 22, 6);
    }), roughness: 0.8
  });
  const stickyMat = new THREE.MeshStandardMaterial({
    map: makeCanvasTex(64, 64, (x, w, h) => {
      x.fillStyle = '#e8cf54'; x.fillRect(0, 0, w, h);
      x.fillStyle = '#2c2618'; x.fillRect(10, 16, 44, 3); x.fillRect(10, 28, 38, 3); x.fillRect(10, 40, 42, 3);
      x.fillStyle = '#b52018'; x.fillRect(10, 50, 20, 5);
    }), roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2
  });
  const relicMats = {
    tin: new THREE.MeshStandardMaterial({ color: 0x5d6d62, roughness: 0.45, metalness: 0.55 }),
    red: new THREE.MeshStandardMaterial({ color: 0x8e2a22, roughness: 0.55 }),
    paper: new THREE.MeshStandardMaterial({ color: 0xc8bc96, roughness: 0.85 })
  };

  // Shared item geometries
  const keyShaftGeo = new THREE.BoxGeometry(0.018, 0.012, 0.11);
  const keyBowGeo = new THREE.TorusGeometry(0.024, 0.007, 6, 14);
  keyBowGeo.rotateX(Math.PI / 2);
  const keyToothGeo = new THREE.BoxGeometry(0.026, 0.012, 0.016);

  function keyTagMat(roomNum) {
    if (keyTagMats.has(roomNum)) return keyTagMats.get(roomNum);
    const m = new THREE.MeshStandardMaterial({
      map: makeCanvasTex(128, 64, (x, w, h) => {
        x.fillStyle = '#e5d9b8'; x.fillRect(0, 0, w, h);
        x.strokeStyle = '#8e2b20'; x.lineWidth = 4; x.strokeRect(3, 3, w - 6, h - 6);
        x.fillStyle = '#1d1916'; x.font = 'bold 38px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(String(roomNum), w / 2, h / 2 + 2);
      }), roughness: 0.6
    });
    keyTagMats.set(roomNum, m);
    return m;
  }

  const manager = {
    objects: [],
    loot: [],
    byId: new Map(),

    trigger(io, part) {
      if (!io || typeof io.onTrigger !== 'function') return false;
      return io.onTrigger(part);
    },

    takeLoot(item) {
      if (!item || item.taken) return false;
      item.taken = true;
      item.group.visible = false;
      item.hitMesh.userData.active = false;
      item.hitMesh.userData.dead = true;
      if (ctx.audio) ctx.audio.pickup();
      return true;
    },

    attachStickyNote(rootGroup, lx, ly, lz, ryLocal = 0) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.1), stickyMat);
      m.position.set(lx, ly, lz);
      m.rotation.y = ryLocal;
      m.castShadow = false; m.receiveShadow = true;
      m.userData.isStickyNote = true;
      rootGroup.add(m);
      return m;
    },

    removeStickyNotes(io) {
      if (!io || !io.root) return 0;
      const found = [];
      io.root.traverse(o => { if (o.userData && o.userData.isStickyNote) found.push(o); });
      for (const m of found) { if (m.parent) m.parent.remove(m); if (m.geometry) m.geometry.dispose(); }
      return found.length;
    },

    relocateLoot(item, target) {
      if (!item || item.taken || !target || !target.parent) return false;
      target.parent.add(item.group);
      if (target.localPos) item.group.position.set(target.localPos.x, target.localPos.y, target.localPos.z);
      item.aptIndex = target.aptIndex !== undefined ? target.aptIndex : (item.aptIndex ?? -1);
      item.roomId = target.roomId || null;
      item.roomName = target.roomName || '';
      item.isRevealed = target.isRevealed || (() => true);
      item.hitMesh.userData.dead = false;
      item.hitMesh.userData.item = item;
      const rev = !!item.isRevealed();
      item.group.visible = rev;
      item.hitMesh.userData.active = rev;
      item.group.updateMatrixWorld(true);
      item.group.getWorldPosition(item.worldPos);
      return true;
    },

    // ---------------- Spawn loot item with base at local y=0 of its holder group ----------------
    spawnLoot(opts) {
      const type = opts.type || 'relic';
      const group = new THREE.Group();
      const parent = opts.parent || ctx.scene;
      if (opts.localPos) group.position.set(opts.localPos.x, opts.localPos.y, opts.localPos.z);
      else if (opts.pos) group.position.set(opts.pos[0], opts.pos[1], opts.pos[2]);

      if (type === 'key') {
        // Flat brass key lying on surface (base y=0) + tied room number paper tag
        const shaft = new THREE.Mesh(keyShaftGeo, keyMat); shaft.position.set(0, 0.008, 0); group.add(shaft);
        const bow = new THREE.Mesh(keyBowGeo, keyMat); bow.position.set(0, 0.009, 0.065); group.add(bow);
        const t1 = new THREE.Mesh(keyToothGeo, keyMat); t1.position.set(0.018, 0.008, -0.035); group.add(t1);
        const t2 = new THREE.Mesh(keyToothGeo, keyMat); t2.position.set(0.018, 0.008, -0.052); group.add(t2);
        const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.045), keyTagMat(opts.roomTarget || '???'));
        tag.rotation.x = -Math.PI / 2; tag.position.set(0.07, 0.004, 0.065); tag.rotation.z = 0.18; group.add(tag);
      } else if (type === 'battery') {
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.11, 12), batteryLabelMat); body.position.y = 0.055; group.add(body);
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.016, 12), batteryBodyMat); rim.position.y = 0.11; group.add(rim);
        const nub = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 0.012, 8), batteryCapMat); nub.position.y = 0.123; group.add(nub);
        const bot = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.008, 12), batteryCapMat); bot.position.y = 0.004; group.add(bot);
      } else if (type === 'note') {
        const paper = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.012, 0.13), noteMat);
        paper.position.y = 0.006; paper.rotation.y = opts.ry || 0.12; group.add(paper);
      } else if (type === 'detector') {
        // Civil-defense Geiger counter: yellow-grey enamel box, speaker grille, analog dial & Geiger-Muller probe
        const g = new GeoPack();
        g.box(0xc7b04e, 0.17, 0.09, 0.22, 0, 0, 0); // main yellow-grey body
        g.box(0x2b2d2b, 0.172, 0.018, 0.222, 0, 0.004, 0); // rubber bumper band
        g.box(0x8d7c36, 0.15, 0.012, 0.2, 0, 0.088, 0); // top panel
        for (let s = 0; s < 6; s++) g.box(0x1e1f1e, 0.005, 0.004, 0.065, -0.045 + s * 0.012, 0.1, -0.045); // speaker slots
        g.cyl(0xd9d2b4, 0.034, 0.034, 0.008, 0.035, 0.098, 0.045, 16); // dial bezel
        g.box(0x22201c, 0.004, 0.004, 0.026, 0.041, 0.106, 0.045, { ry: 0.6 }); // needle on flat dial
        g.box(0xb59a3c, 0.032, 0.028, 0.13, 0.052, 0.099, -0.02); // GM probe resting on top
        g.box(0x1b1d1e, 0.036, 0.02, 0.02, 0.052, 0.099, 0.048); // probe handle cap
        for (let c = 0; c < 7; c++) g.box(0x17181a, 0.012, 0.012, 0.014, 0.03 - c * 0.011, 0.094, -0.065 - Math.sin(c * 0.9) * 0.018); // cord
        const dm = g.build(enamelMat, false);
        group.add(dm);
      } else {
        const kind = opts.style || 'tin';
        const mat = relicMats[kind] || relicMats.tin;
        if (kind === 'red') {
          const m = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 0.08), mat); m.position.y = 0.035; group.add(m);
        } else {
          const m = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.1), mat); m.position.y = 0.045; group.add(m);
          const lid = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.012, 0.11), relicMats.paper); lid.position.y = 0.094; group.add(lid);
        }
      }

      group.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; } });
      const hitMesh = makeHitBox(group, 0.26, 0.24, 0.26, 0, 0, 0, { type: 'loot', item: null });
      group.visible = false;
      parent.add(group);

      const item = {
        id: opts.id || `loot-${ctx.lootItems.length}`,
        type, label: opts.label || '物品', text: opts.text || '',
        keyId: opts.keyId || null, roomTarget: opts.roomTarget || null,
        relicStyle: opts.style || 'tin',
        group, hitMesh, taken: false,
        isRevealed: opts.isRevealed || (() => true),
        aptIndex: opts.aptIndex ?? -1,
        worldPos: new THREE.Vector3()
      };
      hitMesh.userData.interact = { type: 'loot', item };
      ctx.interactables.push(hitMesh);
      ctx.lootItems.push(item);
      manager.loot.push(item);
      return item;
    },

    // ---------------- Pull-out drawer cabinet (each drawer independently openable) ----------------
    makeDrawerUnit(o) {
      const { cx, y, cz, rotY = 0 } = o;
      const w = o.w || 0.92, h = o.h || 0.96, d = o.d || 0.52;
      const n = o.drawers || 3;
      const label = o.label || '抽屉柜';
      const wood = o.matKey || 'woodMid';
      const darkWood = 'woodDark';

      const root = new THREE.Group();
      root.position.set(cx, y, cz); root.rotation.y = rotY;
      ctx.scene.add(root);

      // Static carcass via Placer (merged into static batcher, exact collider)
      const pl = new Placer(ctx, cx, y, cz, rotY);
      const tSide = 0.035;
      pl.box(wood, -w / 2 + tSide / 2, 0, 0, tSide, h, d);
      pl.box(wood, w / 2 - tSide / 2, 0, 0, tSide, h, d);
      pl.box(darkWood, 0, h - 0.035, 0, w + 0.03, 0.035, d + 0.02);
      pl.box(darkWood, 0, 0, 0, w, 0.045, d);
      pl.box(darkWood, 0, 0.04, -d / 2 + 0.012, w - 0.06, h - 0.08, 0.024); // back panel
      const innerH = h - 0.1;
      const slotH = innerH / n;
      for (let i = 1; i < n; i++) pl.box(darkWood, 0, 0.05 + i * slotH - 0.01, 0, w - 0.06, 0.02, d - 0.04); // dividers
      const bodyAABB = localBoxWorldAABB(cx, y, cz, rotY, 0, 0, 0, w, h, d);
      W.addCollider(bodyAABB.minX, bodyAABB.maxX, bodyAABB.minY, bodyAABB.maxY, bodyAABB.minZ, bodyAABB.maxZ, 'drawercab');

      const io = {
        id: o.id || `drawers-${manager.objects.length}`, kind: 'drawers', label, aptIndex: o.aptIndex ?? -1, roomName: o.roomName || '',
        root, w, h, d, cx, y, cz, rotY, openFrac: 0, drawers: [], slots: [], loot: []
      };

      for (let i = 0; i < n; i++) {
        const yBottom = 0.06 + i * slotH;
        const fh = slotH - 0.028;
        const dd = d - 0.12; // drawer box depth
        const fw = w - 0.08;
        const g = new GeoPack();
        // Drawer box: bottom + 4 walls (open top so contents visible from above!) + front panel + handle
        g.box(0x8c6f4d, fw - 0.03, 0.018, dd - 0.02, 0, 0, 0); // bottom board top at 0.018
        g.box(0x7a5f40, 0.016, fh * 0.72, dd, -fw / 2 + 0.022, 0.018, 0);
        g.box(0x7a5f40, 0.016, fh * 0.72, dd, fw / 2 - 0.022, 0.018, 0);
        g.box(0x7a5f40, fw - 0.04, fh * 0.72, 0.016, 0, 0.018, -dd / 2 + 0.008);
        g.box(0xffffff, fw, fh, 0.034, 0, 0, dd / 2); // front panel
        g.box(0x222426, fw * 0.28, 0.022, 0.03, 0, fh * 0.48, dd / 2 + 0.028); // dark metal handle
        const mesh = g.build(woodMat);
        const dg = new THREE.Group();
        const closedZ = d / 2 - 0.032 - dd / 2; // front panel outer face sits at z = d/2 - 0.03
        dg.position.set(0, yBottom, closedZ);
        dg.add(mesh);
        root.add(dg);

        const part = { index: i, group: dg, closedZ, frac: 0, target: 0, mesh, label: `第${i + 1}层抽屉` };
        const hitMesh = makeHitBox(dg, fw, fh, 0.06, 0, 0, dd / 2 + 0.016, { type: 'io', io, part });
        part.hitMesh = hitMesh;
        io.drawers.push(part);

        // Dynamic AABB follows pulled drawer when out so players never walk through open drawers
        const dynBox = { enabled: false, minX: 0, maxX: 0, minY: 0, maxY: 0, minZ: 0, maxZ: 0 };
        ctx.dynAabbs.push(dynBox);
        part.dynBox = dynBox;

        // Hiding slots inside this drawer (bottom board top at local y = 0.018)
        const slotPositions = [[-fw * 0.22, 0.018, 0.01], [fw * 0.22, 0.018, -0.02], [0, 0.018, -dd * 0.24]];
        for (const [sx, sy, sz] of slotPositions) {
          io.slots.push({
            parent: dg, localPos: new THREE.Vector3(sx, sy, sz),
            isRevealed: () => part.frac > 0.42,
            containerDesc: `${label}的${drawerOrdinal(n, i)}抽屉里`,
            attachSticky: () => manager.attachStickyNote(dg, 0.0, fh * 0.72, dd / 2 + 0.019),
            io, part
          });
        }
      }

      io.openFrac = 0;
      io.onTrigger = (part) => {
        const p = part && part.index !== undefined ? io.drawers[part.index] : io.drawers[0];
        if (!p) return false;
        p.target = p.target > 0.5 ? 0 : 1;
        if (ctx.audio) ctx.audio.drawerSlide(new THREE.Vector3(cx, y + 0.5, cz), p.target > 0.5);
        return true;
      };
      io.promptFor = (part) => {
        const p = part && part.index !== undefined ? io.drawers[part.index] : io.drawers[0];
        if (!p) return `[E] 拉开${label}`;
        const ord = drawerOrdinal(n, p.index);
        return p.target > 0.5 ? `[E] 推上${label}的${ord}抽屉` : `[E] 拉开${label}的${ord}抽屉`;
      };
      manager.objects.push(io); manager.byId.set(io.id, io);
      return io;
    },

    // ---------------- Hinged-door cabinet / wardrobe / fridge / filing cabinet ----------------
    makeCabinetUnit(o) {
      const { cx, y, cz, rotY = 0 } = o;
      const kind = o.kind || 'wood';
      const isFridge = kind === 'fridge';
      const isWardrobe = kind === 'wardrobe';
      const isMetal = kind === 'filing' || isFridge;
      const w = o.w || (isFridge ? 0.68 : isWardrobe ? 1.3 : 0.95);
      const h = o.h || (isFridge ? 1.68 : isWardrobe ? 1.96 : 1.25);
      const d = o.d || (isFridge ? 0.64 : 0.56);
      const nDoors = isFridge ? 1 : (o.doors || (isWardrobe ? 2 : 1));
      const nShelves = o.shelves || (isFridge ? 3 : isWardrobe ? 3 : 3);
      const label = o.label || (isFridge ? '老式冰箱' : isWardrobe ? '大衣柜' : '储物柜');
      const carcassMat = isFridge ? 'fridgeBody' : (isMetal ? 'ironGreen' : (o.matKey || 'woodMid'));
      const innerMat = isFridge ? 'plasticWhite' : 'woodDark';

      const root = new THREE.Group();
      root.position.set(cx, y, cz); root.rotation.y = rotY;
      ctx.scene.add(root);

      const pl = new Placer(ctx, cx, y, cz, rotY);
      const t = isFridge ? 0.04 : 0.03;
      pl.box(carcassMat, -w / 2 + t / 2, 0, 0, t, h, d);
      pl.box(carcassMat, w / 2 - t / 2, 0, 0, t, h, d);
      pl.box(carcassMat, 0, h - t, 0, w, t, d);
      pl.box(isFridge ? 'plasticBlack' : 'woodDark', 0, 0, 0, w, isFridge ? 0.09 : 0.06, d);
      pl.box(innerMat, 0, 0.06, -d / 2 + 0.012, w - 2 * t, h - 0.1, 0.022); // inner back

      const bottomY = isFridge ? 0.09 : 0.06;
      const usableH = h - bottomY - t - 0.04;
      const shelfGap = usableH / nShelves;
      const shelfTops = [bottomY + 0.018]; // bottom floor surface
      pl.box(isFridge ? 'chrome' : innerMat, 0, bottomY, 0, w - 2 * t, 0.018, d - 0.08);
      for (let s = 1; s < nShelves; s++) {
        const sy = bottomY + s * shelfGap;
        pl.box(isFridge ? 'glassFrost' : innerMat, 0, sy, -0.01, w - 2 * t - 0.01, 0.022, d - 0.09);
        shelfTops.push(sy + 0.022);
      }
      if (isWardrobe) {
        // Clothes hanging rail near top + a few hangers on far left side away from center loot shelf
        pl.box('ironDark', 0, h - 0.24, 0, w - 0.08, 0.025, 0.025);
        for (let c = 0; c < 3; c++) {
          pl.box(c % 2 ? 'curtain' : 'curtainBlue', -w / 2 + 0.14 + c * 0.09, h - 1.12, -0.05, 0.07, 0.86, 0.34);
        }
      }

      // Static collider for carcass body
      const bodyAABB = localBoxWorldAABB(cx, y, cz, rotY, 0, 0, 0, w, h, d);
      W.addCollider(bodyAABB.minX, bodyAABB.maxX, bodyAABB.minY, bodyAABB.maxY, bodyAABB.minZ, bodyAABB.maxZ, isFridge ? 'fridge' : 'wardrobe');

      // Static interior shelf scenery placed on shelves AWAY from designated central loot slots (slots kept clear)
      const slotLocalXZ = [];
      for (let s = 0; s < nShelves; s++) {
        const sx = (s % 2 === 0) ? -w * 0.16 : w * 0.16;
        slotLocalXZ.push([sx, shelfTops[s], 0.02]);
      }
      const usedXZ = slotLocalXZ;
      for (let s = 0; s < nShelves; s++) {
        // decorative bottles/cartons folded linens placed at edges avoiding usedXZ points by >=0.13m
        for (let k = 0; k < 3; k++) {
          const candX = -w * 0.34 + k * (w * 0.34);
          if (usedXZ.some(([ux, uy]) => Math.abs(uy - shelfTops[s]) < 0.05 && Math.abs(ux - candX) < 0.14)) continue;
          if (isFridge) {
            pl.cyl(k % 2 ? 'glass' : 'plasticGreen', candX, shelfTops[s], -0.12, 0.028, 0.028, 0.15, 8);
            pl.cyl('chrome', candX, shelfTops[s] + 0.15, -0.12, 0.022, 0.022, 0.02, 8);
          } else {
            pl.box(k % 2 ? 'curtain' : 'cardboard', candX, shelfTops[s], -0.13, 0.12, 0.09, 0.12);
          }
        }
      }

      const io = {
        id: o.id || `cab-${manager.objects.length}`, kind, label, aptIndex: o.aptIndex ?? -1, roomName: o.roomName || '',
        root, w, h, d, cx, y, cz, rotY, doors: [], slots: [], loot: [], openFrac: 0
      };

      const openAngle = isFridge ? 1.82 : 1.82;
      for (let i = 0; i < nDoors; i++) {
        let hxLocal, dirX, leafW;
        if (nDoors === 1) {
          hxLocal = -w / 2 + 0.015; dirX = 1; leafW = w - 0.03;
        } else {
          if (i === 0) { hxLocal = -w / 2 + 0.015; dirX = 1; }
          else { hxLocal = w / 2 - 0.015; dirX = -1; }
          leafW = w / nDoors - 0.018;
        }
        const doorH = h - 0.08, doorBottom = 0.04;
        const dg = new THREE.Group();
        dg.position.set(hxLocal, doorBottom, d / 2 - 0.012);
        root.add(dg);

        const g = new GeoPack();
        const cxOff = dirX * leafW / 2;
        const panelTint = isFridge ? 0xdfe3da : (isMetal ? 0x5e8168 : 0xd8c4a4);
        g.box(panelTint, leafW, doorH, isFridge ? 0.055 : 0.032, cxOff, 0, isFridge ? 0.025 : 0.016);
        // inset panel detail & handle
        if (!isFridge) g.box(isMetal ? 0x4e6b57 : 0x9e7e56, leafW - 0.09, doorH - 0.18, 0.006, cxOff, 0.09, 0.033);
        const handleX = dirX * (leafW - 0.05);
        g.box(0xc0c6c8, 0.022, isFridge ? 0.28 : 0.11, 0.03, handleX, doorH * 0.45, isFridge ? 0.075 : 0.048);
        if (isFridge) {
          g.box(0x303832, leafW - 0.06, doorH - 0.06, 0.008, cxOff, 0.03, -0.004); // dark door gasket inner face
        }
        const leafMesh = g.build((isFridge || isMetal) ? enamelMat : woodMat);
        dg.add(leafMesh);

        const hitMesh = makeHitBox(dg, leafW, doorH, 0.075, cxOff, 0, 0.024, { type: 'io', io, part: null });
        const part = { index: i, group: dg, frac: 0, target: 0, mesh: leafMesh, hxLocal, dirX, leafW, doorH, doorBottom };
        hitMesh.userData.interact = { type: 'io', io, part };
        part.hitMesh = hitMesh;

        const cap = { x1: 0, z1: 0, x2: 0, z2: 0, minY: y + doorBottom, maxY: y + doorBottom + doorH, r: 0.04, enabled: false };
        ctx.dynCapsules.push(cap);
        part.capsule = cap;
        io.doors.push(part);
      }

      // Slots on interior shelves (revealed when relevant door open)
      slotLocalXZ.forEach(([sx, sy, sz], s) => {
        const desc = isFridge ? `${label}${s === 0 ? '最底层隔板' : `内第${s + 1}层隔板`}上` : (isWardrobe ? `${label}${s === 0 ? '底层' : `第${s + 1}层`}隔板上` : `${label}第${s + 1}层隔板上`);
        io.slots.push({
          parent: root, localPos: new THREE.Vector3(sx, sy, sz),
          isRevealed: () => io.doors.some(d => d.frac > 0.42),
          containerDesc: desc,
          attachSticky: () => {
            const targetDoor = io.doors[0];
            // Stick yellow clue note onto front face of first door (in door local coords facing +z)
            manager.attachStickyNote(targetDoor.group, targetDoor.dirX * targetDoor.leafW * 0.5, targetDoor.doorH * 0.72, (isFridge ? 0.053 : 0.033));
          },
          io
        });
      });

      io.onTrigger = (part) => {
        const dp = part && part.index !== undefined ? io.doors[part.index] : io.doors[0];
        if (!dp) return false;
        dp.target = dp.target > 0.5 ? 0 : 1;
        if (ctx.audio) ctx.audio.woodCreak(new THREE.Vector3(cx, y + 1.0, cz), dp.target > 0.5);
        return true;
      };
      io.promptFor = (part) => {
        const dp = part && part.index !== undefined ? io.doors[part.index] : io.doors[0];
        const verb = isFridge ? '冰箱门' : '柜门';
        return dp.target > 0.5 ? `[E] 关上${label}的${verb}` : `[E] 打开${label}的${verb}`;
      };
      manager.objects.push(io); manager.byId.set(io.id, io);
      return io;
    },

    // ---------------- Bed with liftable mattress / Sofa with liftable cushions ----------------
    makeBedUnit(o) {
      const { cx, y, cz, rotY = 0 } = o;
      const isSofa = !!o.sofa;
      const w = o.w || (isSofa ? 1.85 : 1.5), l = o.l || (isSofa ? 0.9 : 2.05);
      const label = o.label || (isSofa ? '旧沙发' : '木床');
      const frameMat = isSofa ? 'sofa' : 'woodDark';
      const root = new THREE.Group();
      root.position.set(cx, y, cz); root.rotation.y = rotY;
      ctx.scene.add(root);

      const pl = new Placer(ctx, cx, y, cz, rotY);
      const boardY = isSofa ? 0.3 : 0.54;
      if (isSofa) {
        pl.box('woodDark', 0, 0, 0, w - 0.06, 0.14, l - 0.06);
        pl.box('sofa', 0, 0.14, 0, w, boardY - 0.14, l - 0.04);
        pl.box('sofa', -w / 2 + 0.1, boardY, 0, 0.2, 0.28, l);
        pl.box('sofa', w / 2 - 0.1, boardY, 0, 0.2, 0.28, l);
        pl.box('sofa', 0, boardY, -l / 2 + 0.11, w - 0.4, 0.58, 0.22); // backrest
      } else {
        for (const ox of [-w / 2 + 0.07, w / 2 - 0.07]) for (const oz of [-l / 2 + 0.07, l / 2 - 0.07]) pl.box('woodDark', ox, 0, oz, 0.08, boardY, 0.08);
        pl.box('woodMid', 0, boardY - 0.06, 0, w - 0.04, 0.06, l - 0.04);
        pl.box('woodDark', 0, 0.2, -l / 2 + 0.04, w, 0.92, 0.06); // headboard
        pl.box('woodMid', 0, boardY - 0.1, 0.05, w - 0.05, 0.05, l - 0.1);
        pl.box('woodDark', 0, 0.2, l / 2 - 0.03, w, 0.42, 0.05); // footboard
      }
      const baseAABB = localBoxWorldAABB(cx, y, cz, rotY, 0, 0, 0, w, boardY + (isSofa ? 0.05 : 0.05), l);
      W.addCollider(baseAABB.minX, baseAABB.maxX, baseAABB.minY, baseAABB.maxY, baseAABB.minZ, baseAABB.maxZ, isSofa ? 'sofa' : 'bed');

      const io = {
        id: o.id || `bed-${manager.objects.length}`, kind: isSofa ? 'sofa' : 'mattress', label, aptIndex: o.aptIndex ?? -1, roomName: o.roomName || '',
        root, cx, y, cz, floorY: y, rotY, w, l, boardY, parts: [], slots: [], loot: [], openFrac: 0
      };

      const partCount = isSofa ? 2 : 1;
      for (let i = 0; i < partCount; i++) {
        const pw = isSofa ? (w - 0.46) / 2 : w - 0.08;
        const plen = isSofa ? l - 0.32 : l - 0.22;
        const ph = isSofa ? 0.13 : 0.19;
        const hingeZ = -l / 2 + (isSofa ? 0.23 : 0.12);
        const pxLocal = isSofa ? ((i === 0 ? -1 : 1) * (pw / 2 + 0.015)) : 0;

        const hg = new THREE.Group();
        hg.position.set(pxLocal, boardY + 0.02, hingeZ);
        root.add(hg);

        const g = new GeoPack();
        const tint = isSofa ? 0x8b7a62 : 0xffffff;
        g.box(tint, pw, ph, plen, 0, 0, plen / 2); // mattress/cushion base at local y=0 relative to hinge (thickness ph)
        g.box(isSofa ? 0x6f614c : 0xf2efe6, pw * 0.96, 0.014, plen * 0.96, 0, ph, plen / 2); // quilt/ticking seam piping on top
        const mesh = g.build(isSofa ? fabricMat : tickingMat);
        hg.add(mesh);
        if (!isSofa) {
          // pillows in plain woven fabric (moves with mattress!)
          const pg = new GeoPack();
          pg.box(0xece7d8, pw * 0.56, 0.085, 0.34, -pw * 0.16, ph + 0.014, 0.22);
          pg.box(0xe2dccb, pw * 0.5, 0.065, 0.32, pw * 0.2, ph + 0.014, 0.25, { ry: 0.06 });
          hg.add(pg.build(fabricMat));
        }
        const hitMesh = makeHitBox(hg, pw, ph + 0.12, plen, 0, 0, plen / 2, { type: 'io', io, part: null });
        const part = { index: i, group: hg, frac: 0, target: 0, mesh, plen, ph, pw };
        hitMesh.userData.interact = { type: 'io', io, part };
        part.hitMesh = hitMesh;
        io.parts.push(part);

        // Items sit on the board/cavity UNDER this cushion at local z relative to root (cushion hinge local -> board local)
        const slotZ = hingeZ + plen * 0.52;
        io.slots.push({
          parent: root, localPos: new THREE.Vector3(pxLocal, boardY + 0.022, slotZ),
          isRevealed: () => part.frac > 0.52,
          containerDesc: isSofa ? `${label}${partCount > 1 ? (i === 0 ? '左边' : '右边') : ''}坐垫下面的夹层里` : `${label}掀开床垫后的床板暗格里`,
          attachSticky: () => {
            // Small yellow note tucked visibly on mattress corner edge
            manager.attachStickyNote(hg, pw * 0.32, ph + 0.045, plen * 0.86, 0);
          },
          io
        });
      }

      // Add physical capsule for raised mattress/cushion so lifted slab never ignored by physics
      for (const part of io.parts) {
        const cap = { x1: 0, z1: 0, x2: 0, z2: 0, minY: y + boardY, maxY: y + boardY + 1.5, r: 0.08, enabled: false };
        ctx.dynCapsules.push(cap);
        part.capsule = cap;
      }

      io.onTrigger = (part) => {
        const p = part && part.index !== undefined ? io.parts[part.index] : io.parts[0];
        if (!p) return false;
        p.target = p.target > 0.5 ? 0 : 1;
        if (ctx.audio) ctx.audio.drawerSlide(new THREE.Vector3(cx, y + 0.6, cz), p.target > 0.5);
        return true;
      };
      io.promptFor = (part) => {
        const p = part && part.index !== undefined ? io.parts[part.index] : io.parts[0];
        const name = isSofa ? '沙发垫' : '床垫';
        return p.target > 0.5 ? `[E] 放下${label}的${name}` : `[E] 翻开${label}的${name}看看下面`;
      };
      manager.objects.push(io); manager.byId.set(io.id, io);
      return io;
    },

    // ---------------- Movable clutter pile (slides aside on E, collision follows, may hide niche or passage) ----------------
    makeMoverClutter(o) {
      const { cx, y, cz } = o;
      const w = o.w || 0.95, h = o.h || 0.92, d = o.d || 0.8;
      const dx = o.moveDx ?? 1.45, dz = o.moveDz ?? 0;
      const label = o.label || '纸箱杂物堆';
      const root = new THREE.Group();
      root.position.set(cx, y, cz);
      ctx.scene.add(root);

      const g = new GeoPack();
      // Stacked cardboard cartons / wooden crate boxes with tape & label patches (all in GeoPack vertex colors on cardboard texture)
      g.box(0xd8c09a, w * 0.94, h * 0.52, d * 0.92, 0, 0, 0);
      g.box(0xb89662, w * 0.94, 0.03, d * 0.93, 0, h * 0.26 - 0.01, 0); // tape band
      g.box(0xc9ae82, w * 0.72, h * 0.46, d * 0.74, -w * 0.06, h * 0.52, -d * 0.04, { ry: 0.08 });
      g.box(0xb89662, 0.06, h * 0.45, d * 0.75, -w * 0.06, h * 0.53, -d * 0.04, { ry: 0.08 });
      g.box(0xe8dfc8, w * 0.26, h * 0.16, 0.006, w * 0.18, h * 0.3, d * 0.463); // paper label sticker
      const mesh = g.build(woodMat); // woodMid map gives fibrous carton look when tinted warm brown
      root.add(mesh);
      const hitMesh = makeHitBox(root, w, h, d, 0, 0, 0, { type: 'io', io: null, part: null });

      const dynBox = { enabled: true, minX: cx - w / 2, maxX: cx + w / 2, minY: y, maxY: y + h, minZ: cz - d / 2, maxZ: cz + d / 2 };
      ctx.dynAabbs.push(dynBox);

      const io = {
        id: o.id || `mover-${manager.objects.length}`, kind: 'mover', label, aptIndex: o.aptIndex ?? -1, roomName: o.roomName || '',
        root, cx, y, cz, w, h, d, dx, dz, frac: 0, target: 0, dynBox, loot: [], hitMesh
      };
      hitMesh.userData.interact = { type: 'io', io, part: null };

      // Niche on floor on the TRAILING side of the pile: uncovered when pile slides forward by dx,dz
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len, uz = dz / len;
      const trailOffset = (w / 2 + d / 2) * 0.25;
      const nicheX = cx - ux * Math.min(w, d) * 0.24;
      const nicheZ = cz - uz * Math.min(w, d) * 0.24;
      io.nichePos = new THREE.Vector3(nicheX, y + 0.005, nicheZ);
      void trailOffset;

      io.slots = [{
        parent: ctx.scene, localPos: io.nichePos.clone(),
        isRevealed: () => io.frac > 0.68,
        containerDesc: `挪开${label}后露出的地板角落里`,
        attachSticky: () => {
          // Yellow arrow note stuck on floor-front of mover pointing "下面有东西"
          manager.attachStickyNote(root, 0, h * 0.62, d * 0.465);
        },
        io
      }];

      io.onTrigger = () => {
        io.target = io.target > 0.5 ? 0 : 1;
        if (ctx.audio) ctx.audio.scrape(new THREE.Vector3(cx, y + 0.2, cz));
        return true;
      };
      io.promptFor = () => io.target > 0.5 ? `[E] 把${label}推回去` : `[E] 推开/挪开这堆${label}`;
      manager.objects.push(io); manager.byId.set(io.id, io);
      return io;
    },

    // ---------------- Floor hatch with hinged lid + lift-up inner tray (no fall-trap; items rise to floor level) ----------------
    makeFloorHatch(o) {
      const { cx, y, cz } = o;
      const size = o.size || 1.0;
      const hole = size - 0.16; // inner opening square
      const label = '地板活门';

      // Surround wooden curb frame on floor (static, walkable low)
      const curbW = (size - hole) / 2;
      const pl = new Placer(ctx, cx, y, cz, 0);
      pl.box('woodDark', 0, 0, -size / 2 + curbW / 2, size, 0.035, curbW);
      pl.box('woodDark', 0, 0, size / 2 - curbW / 2, size, 0.035, curbW);
      pl.box('woodDark', -size / 2 + curbW / 2, 0, 0, curbW, 0.035, hole);
      pl.box('woodDark', size / 2 - curbW / 2, 0, 0, curbW, 0.035, hole);

      // Pit interior walls & bottom at depth 0.36m (< stepH 0.42 so stepping in/out is physically safe)
      const depth = 0.36;
      const pitT = 0.04;
      pl.box('woodMid', 0, -depth - 0.04, 0, hole + pitT * 2, 0.04, hole + pitT * 2);
      W.addFloor(cx - hole / 2, cx + hole / 2, y - depth, cz - hole / 2, cz + hole / 2, 'wood');
      // inner lining walls + solid static colliders for pit sides
      pl.box('woodDark', -hole / 2 - pitT / 2, -depth, 0, pitT, depth, hole + pitT * 2);
      pl.box('woodDark', hole / 2 + pitT / 2, -depth, 0, pitT, depth, hole + pitT * 2);
      pl.box('woodDark', 0, -depth, -hole / 2 - pitT / 2, hole, depth, pitT);
      pl.box('woodDark', 0, -depth, hole / 2 + pitT / 2, hole, depth, pitT);
      W.addCollider(cx - hole / 2 - pitT, cx - hole / 2, y - depth, y, cz - hole / 2 - pitT, cz + hole / 2 + pitT, 'pitwall');
      W.addCollider(cx + hole / 2, cx + hole / 2 + pitT, y - depth, y, cz - hole / 2 - pitT, cz + hole / 2 + pitT, 'pitwall');
      W.addCollider(cx - hole / 2, cx + hole / 2, y - depth, y, cz - hole / 2 - pitT, cz - hole / 2, 'pitwall');
      W.addCollider(cx - hole / 2, cx + hole / 2, y - depth, y, cz + hole / 2, cz + hole / 2 + pitT, 'pitwall');

      const root = new THREE.Group();
      root.position.set(cx, y, cz);
      ctx.scene.add(root);

      // Hinged lid (hinge along north edge z = -size/2, extends +z)
      const lidHinge = new THREE.Group();
      lidHinge.position.set(0, 0.02, -size / 2 + 0.02);
      root.add(lidHinge);
      const lg = new GeoPack();
      lg.box(0xc8a878, size - 0.03, 0.028, size - 0.03, 0, 0, (size - 0.03) / 2);
      lg.box(0x333538, 0.1, 0.012, 0.022, 0, 0.028, size - 0.14); // iron pull handle bar
      const lidMesh = lg.build(woodMat);
      lidHinge.add(lidMesh);

      // Lift-up inner wooden tray carrying items from pit bottom up flush to floor level!
      const trayG = new THREE.Group();
      trayG.position.set(0, -depth + 0.02, 0);
      root.add(trayG);
      const tg = new GeoPack();
      tg.box(0xa8865a, hole - 0.03, 0.022, hole - 0.03, 0, 0, 0);
      tg.box(0x8c6c44, hole - 0.03, 0.035, 0.018, 0, 0.022, -(hole - 0.03) / 2);
      tg.box(0x8c6c44, hole - 0.03, 0.035, 0.018, 0, 0.022, (hole - 0.03) / 2);
      const trayMesh = tg.build(woodMat);
      trayG.add(trayMesh);

      const hitClosed = makeHitBox(lidHinge, size, 0.12, size, 0, 0, size / 2, { type: 'io', io: null, part: null });
      const hitTray = makeHitBox(trayG, hole - 0.1, 0.08, hole - 0.1, 0, 0.02, 0, { type: 'io', io: null, part: null });
      const lidCap = { x1: cx - size / 2, z1: cz - size / 2, x2: cx + size / 2, z2: cz - size / 2, minY: y, maxY: y + size * 0.9, r: 0.06, enabled: false };
      ctx.dynCapsules.push(lidCap);

      const io = {
        id: o.id || `hatch-${manager.objects.length}`, kind: 'hatch', label, aptIndex: o.aptIndex ?? -1, roomName: o.roomName || '',
        root, cx, y, cz, size, hole, frac: 0, target: 0, lidHinge, trayG, dynBox: null, trayTopY: -depth + 0.042
      };
      // Lid top surface support while closed (disabled once lid opens) + lifted tray top support when fully open
      const lidFloor = W.addFloor(cx - hole / 2, cx + hole / 2, y + 0.048, cz - hole / 2, cz + hole / 2, 'wood');
      const trayFloor = W.addFloor(cx - hole / 2, cx + hole / 2, y - depth + 0.042, cz - hole / 2, cz + hole / 2, 'wood');
      trayFloor.enabled = false;
      io.lidFloor = lidFloor;
      io.trayFloor = trayFloor;
      io.hitMesh = hitClosed;
      hitClosed.userData.interact = { type: 'io', io, part: null };
      hitTray.userData.interact = { type: 'io', io, part: null };
      hitTray.userData.active = false;
      io.hitTray = hitTray;
      io.lidCap = lidCap;

      io.slots = [{
        parent: trayG, localPos: new THREE.Vector3(-hole * 0.16, 0.022, 0.02),
        isRevealed: () => io.frac > 0.75,
        containerDesc: `地板活门下面的升降暗格托盘里`,
        attachSticky: () => {
          // Put sticky marker next to hatch on floor curb (on root at floor level, flat)
          const st = manager.attachStickyNote(root, size / 2 - 0.07, 0.04, -size / 2 + 0.07, 0);
          st.rotation.x = -Math.PI / 2;
        },
        io
      }];

      io.onTrigger = () => {
        io.target = io.target > 0.5 ? 0 : 1;
        if (ctx.audio) ctx.audio.woodCreak(new THREE.Vector3(cx, y + 0.1, cz), io.target > 0.5);
        return true;
      };
      io.promptFor = () => io.target > 0.5 ? `[E] 推回暗格托盘并盖上地板活门` : `[E] 掀开地板活门（地板上有拉环）`;
      manager.objects.push(io); manager.byId.set(io.id, io);
      return io;
    },

    // ---------------- Secret sliding wall panel OR sliding wardrobe blocking a hidden doorway ----------------
    makeSecretOpener(o) {
      const { axis, fixed, c, y } = o;
      const width = o.width || 1.32, h = o.h || 2.32, thick = o.thick || 0.14;
      const slideDist = o.slideDist || 1.42;
      // Slide direction along wall axis (+1 or -1) — choose direction with clear pocket wall space
      const slideSign = o.slideSign || 1;
      const isWardrobe = !!o.wardrobe;
      const label = isWardrobe ? '挡在墙洞前的旧衣柜' : '颜色略深的松动夹墙';

      // Wall center & tangent direction in world
      // axis 'x' = wall runs along X (fixed is Z); axis 'z' = wall runs along Z (fixed is X)
      const cx = axis === 'x' ? c : fixed;
      const cz = axis === 'x' ? fixed : c;
      const root = new THREE.Group();
      root.position.set(cx, y, cz);
      ctx.scene.add(root);

      const wDim = axis === 'x' ? width : thick;
      const dDim = axis === 'x' ? thick : width;

      if (isWardrobe) {
        // Build wardrobe body visual via GeoPack (carcass + 2 doors + handles + top cornice) — single mesh in root local frame
        const g = new GeoPack();
        const ww = axis === 'x' ? width - 0.04 : 0.58, dd = axis === 'x' ? 0.58 : width - 0.04;
        const faceOff = (o.faceOffset || 0); // shift away from opening plane so cabinet stands in front of wall
        // Stand wardrobe body just offset to room side so it doesn't intersect wall jambs when sliding parallel
        g.box(0x9c7c58, axis === 'x' ? ww : dd, h, axis === 'x' ? dd : ww, axis === 'x' ? 0 : faceOff, 0, axis === 'x' ? faceOff : 0);
        // decorative darker door seams & handles on outward-facing side (offset toward faceOffset direction away from wall)
        const outSign = (o.outSign || 1);
        for (const s of [-1, 1]) {
          const lx = axis === 'x' ? s * (ww * 0.24) : outSign * (dd / 2 + 0.016);
          const lz = axis === 'x' ? outSign * (dd / 2 + 0.016) : s * (ww * 0.24);
          const dw = axis === 'x' ? ww * 0.44 : 0.02, ddepth = axis === 'x' ? 0.02 : ww * 0.44;
          g.box(0xcdb08a, dw, h - 0.16, ddepth, lx, 0.08, lz);
          const hx = axis === 'x' ? lx + s * -0.05 : outSign * (dd / 2 + 0.035);
          const hz = axis === 'x' ? outSign * (dd / 2 + 0.035) : lz + s * -0.05;
          g.box(0x26282a, 0.02, 0.14, 0.02, hx, h * 0.48, hz);
        }
        const mesh = g.build(woodMat);
        root.add(mesh);
        // Adjust dyn AABB half extents to match shifted wardrobe body (so collision matches shifted visual!)
        const halfW = axis === 'x' ? ww / 2 : dd / 2;
        const halfD = axis === 'x' ? dd / 2 : ww / 2;
        const offX = axis === 'x' ? 0 : faceOff;
        const offZ = axis === 'x' ? faceOff : 0;
        var offW = offX, offD = offZ, hwBox = halfW, hdBox = halfD, bodyH = h;
      } else {
        // Matching wall-finish sliding panel (plaster + green dado band + skirting + top sliding rail)
        const plasterMat = ctx.materials[o.wallMat || 'plaster'];
        const dadoMat = ctx.materials.dado;
        const skirtMat = ctx.materials.skirting;
        const dH = Math.min(1.15, h);
        const geoP = new THREE.BoxGeometry(axis === 'x' ? width : thick, h - dH, axis === 'x' ? thick : width);
        geoP.translate(0, dH + (h - dH) / 2, 0);
        const mP = new THREE.Mesh(geoP, plasterMat); mP.castShadow = true; mP.receiveShadow = true; root.add(mP);
        const geoD = new THREE.BoxGeometry(axis === 'x' ? width : thick + 0.006, dH, axis === 'x' ? thick + 0.006 : width);
        geoD.translate(0, dH / 2, 0);
        const mD = new THREE.Mesh(geoD, dadoMat); mD.castShadow = false; mD.receiveShadow = true; root.add(mD);
        // Skirting & top rail (ironDark)
        const g = new GeoPack();
        g.box(0x2a3b30, axis === 'x' ? width : thick + 0.016, 0.08, axis === 'x' ? thick + 0.016 : width, 0, 0, 0);
        g.box(0x24282c, axis === 'x' ? width + 0.1 : 0.03, 0.025, axis === 'x' ? 0.03 : width + 0.1, 0, h - 0.012, 0);
        root.add(g.build(woodMat, false));
        var offW = 0, offD = 0, hwBox = wDim / 2, hdBox = dDim / 2, bodyH = h;
      }

      // Static visible metal slide track on floor along slide range (low 2cm bar — walkable)
      const trackLen = width + slideDist;
      const trackMid = c + slideSign * (slideDist / 2);
      if (axis === 'x') ctx.batch.addBox('ironDark', trackMid, y + 0.008, fixed + (isWardrobe ? (o.faceOffset || 0) : 0), trackLen, 0.016, 0.03);
      else ctx.batch.addBox('ironDark', fixed + (isWardrobe ? (o.faceOffset || 0) : 0), y + 0.008, trackMid, 0.03, 0.016, trackLen);

      const hitMesh = makeHitBox(root, wDim + (isWardrobe ? 0.05 : 0), h - 0.04, dDim + (isWardrobe ? 0.12 : 0), isWardrobe ? offW : 0, 0.02, isWardrobe ? offD : 0, { type: 'io', io: null, part: null });

      const dynBox = { enabled: true, minX: 0, maxX: 0, minY: y, maxY: y + bodyH, minZ: 0, maxZ: 0 };
      ctx.dynAabbs.push(dynBox);

      const slideX = axis === 'x' ? slideSign * slideDist : 0;
      const slideZ = axis === 'x' ? 0 : slideSign * slideDist;

      const io = {
        id: o.id || `secret-${manager.objects.length}`, kind: isWardrobe ? 'secretWardrobe' : 'pushWall',
        label, root, axis, fixed, c, cx, y, cz, width, h, thick, slideX, slideZ, frac: 0, target: 0,
        aptIndex: o.aptIndex ?? -1, roomName: o.roomName || '', dynBox, slideDist, slideSign, hitMesh
      };
      hitMesh.userData.interact = { type: 'io', io, part: null };

      // Compute dynamic AABB every frame via helper stored on io (manager.update calls updateSecretBox(io))
      io.updateBox = () => {
        const ox = slideX * io.frac + offW, oz = slideZ * io.frac + offD;
        dynBox.minX = cx + ox - hwBox; dynBox.maxX = cx + ox + hwBox;
        dynBox.minZ = cz + oz - hdBox; dynBox.maxZ = cz + oz + hdBox;
        dynBox.minY = y; dynBox.maxY = y + bodyH;
        root.position.set(cx + slideX * io.frac, y, cz + slideZ * io.frac);
      };
      io.updateBox();

      io.slots = [];
      io.onTrigger = () => {
        io.target = io.target > 0.5 ? 0 : 1;
        if (ctx.audio) ctx.audio.scrape(new THREE.Vector3(root.position.x, y + 0.2, root.position.z));
        return true;
      };
      io.promptFor = () => {
        if (io.kind === 'pushWall') return io.target > 0.5 ? '[E] 把这面暗墙推回原位' : '[E] 推动这面松动的夹墙（墙顶有滑轨）';
        return io.target > 0.5 ? '[E] 把旧衣柜推回原处挡住墙洞' : '[E] 推开挡路的旧衣柜（后面有风灌出来）';
      };
      manager.objects.push(io); manager.byId.set(io.id, io);
      return io;
    },

    // ---------------- Generic lidded box / planter lid container (hinged lid, interior slot on box floor) ----------------
    makeLiddedBox(o) {
      const { cx, y, cz } = o;
      const w = o.w || 1.6, d = o.d || 0.9, h = o.h || 0.5;
      const lidT = 0.045;
      const rotY = o.rotY || 0;
      const label = o.label || '带盖木箱';
      const root = new THREE.Group();
      root.position.set(cx, y, cz); root.rotation.y = rotY;
      ctx.scene.add(root);

      // Body via GeoPack (sides, back, floor, lid rim) — 1 mesh; static collider exact world AABB
      const bg = new GeoPack();
      const tint = o.bodyTint ?? 0xc8a878;
      bg.box(tint, w, 0.035, d, 0, 0, 0); // floor (top at 0.035)
      bg.box(tint, 0.035, h, d, -w / 2 + 0.0175, 0, 0);
      bg.box(tint, 0.035, h, d, w / 2 - 0.0175, 0, 0);
      bg.box(tint, w - 0.06, h, 0.035, 0, 0, -d / 2 + 0.0175);
      bg.box(tint, w - 0.06, h, 0.035, 0, 0, d / 2 - 0.0175);
      const bodyMesh = bg.build(o.useFabric ? tarpMat : woodMat);
      root.add(bodyMesh);

      const aabb = localBoxWorldAABB(cx, y, cz, rotY, 0, 0, 0, w, h, d);
      if (o.noStaticColl !== true) W.addCollider(aabb.minX, aabb.maxX, aabb.minY, aabb.maxY, aabb.minZ, aabb.maxZ, 'lidbox');

      // Lid hinged at back edge (local z = -d/2) rotating around X negative to open upward
      const lidPivot = new THREE.Group();
      lidPivot.position.set(0, h + 0.004, -d / 2 + 0.01);
      root.add(lidPivot);
      const lg = new GeoPack();
      lg.box(o.lidTint ?? 0xb8966a, w + 0.03, lidT, d + 0.02, 0, 0, d / 2);
      lg.box(0x2b2d30, 0.18, 0.02, 0.035, 0, lidT, d - 0.03); // handle bar on lid front
      const lidMesh = lg.build(o.useFabric ? tarpMat : woodMat);
      lidPivot.add(lidMesh);

      const hitBox = makeHitBox(lidPivot, w, 0.14, d, 0, 0, d / 2, { type: 'io', io: null, part: null });
      const io = {
        id: o.id || `lidbox-${manager.objects.length}`, kind: 'liddedbox', label, aptIndex: o.aptIndex ?? -1, roomName: o.roomName || '',
        root, cx, y, cz, w, h, d, lidPivot, frac: 0, target: 0, openFrac: 0, slots: [], loot: [], hitMesh: hitBox
      };
      hitBox.userData.interact = { type: 'io', io, part: null };

      const slotY = 0.036;
      for (const [sx, sz] of [[-w * 0.18, 0], [w * 0.18, 0.04], [0, -d * 0.2]]) {
        io.slots.push({
          parent: root, localPos: new THREE.Vector3(sx, slotY, sz),
          isRevealed: () => io.frac > 0.45,
          containerDesc: `${label}盖子下面的内格里`,
          attachSticky: () => {
            const st = manager.attachStickyNote(lidPivot, 0.24, lidT + 0.004, d * 0.55, 0);
            st.rotation.x = -Math.PI / 2;
          },
          io
        });
      }

      io.onTrigger = () => {
        io.target = io.target > 0.5 ? 0 : 1;
        if (ctx.audio) ctx.audio.woodCreak(new THREE.Vector3(cx, y + h, cz), io.target > 0.5);
        return true;
      };
      io.promptFor = () => io.target > 0.5 ? `[E] 盖上${label}` : `[E] 掀开${label}`;
      manager.objects.push(io); manager.byId.set(io.id, io);
      return io;
    },

    // ---------------- Per-frame animation, dynamic colliders, visibility & culling ----------------
    update(dt) {
      const pPos = ctx.playerPos || ctx.camera.position;
      const lerpRate = 5.5;
      for (const io of manager.objects) {
        const dx = (io.cx ?? io.root.position.x) - pPos.x, dz = (io.cz ?? io.root.position.z) - pPos.z;
        const d2 = dx * dx + dz * dz + ((io.y ?? 0) - pPos.y) * ((io.y ?? 0) - pPos.y);
        const visibleNear = d2 < 24 * 24;
        if (io.kind !== 'pushWall' && io.kind !== 'secretWardrobe' && io.kind !== 'hatch') io.root.visible = visibleNear;

        if (io.kind === 'drawers') {
          let sumF = 0;
          for (const p of io.drawers) {
            const diff = p.target - p.frac;
            if (Math.abs(diff) > 0.001) p.frac += Math.sign(diff) * Math.min(Math.abs(diff), dt * lerpRate);
            p.group.position.z = p.closedZ + p.frac * 0.42;
            sumF += p.frac;
            // Dynamic AABB of pulled drawer box (only active when pulled out)
            p.dynBox.enabled = p.frac > 0.16;
            if (p.dynBox.enabled) {
              const halfW = (io.w - 0.1) / 2, halfD = (io.d - 0.12) / 2;
              const a = localBoxWorldAABB(io.cx, io.y, io.cz, io.rotY, 0, 0.06 + p.index * ((io.h - 0.1) / io.drawers.length), p.group.position.z, io.w - 0.1, 0.2, io.d - 0.12);
              void halfW; void halfD;
              Object.assign(p.dynBox, a);
            }
          }
          io.openFrac = sumF / io.drawers.length;
        } else if (io.kind === 'wood' || io.kind === 'fridge' || io.kind === 'wardrobe' || io.kind === 'filing') {
          let sumF = 0;
          for (const d of io.doors) {
            const diff = d.target - d.frac;
            if (Math.abs(diff) > 0.001) d.frac += Math.sign(diff) * Math.min(Math.abs(diff), dt * 3.4);
            d.frac = Math.max(0, Math.min(1, d.frac));
            const ry = -d.dirX * d.frac * 1.82;
            d.group.rotation.y = ry;
            sumF += d.frac;

            // Capsule collision for open leaf (computed from hinge & rotation mathematically -> exact match with mesh!)
            const tipLocalX = d.hxLocal + d.dirX * d.leafW * Math.cos(ry);
            const tipLocalZ = (io.d / 2 - 0.012) - d.dirX * d.leafW * Math.sin(ry);
            const [x1, z1] = localToWorldXZ(io.cx, io.cz, io.rotY, d.hxLocal, io.d / 2 - 0.012);
            const [x2, z2] = localToWorldXZ(io.cx, io.cz, io.rotY, tipLocalX, tipLocalZ);
            const cap = d.capsule;
            cap.x1 = x1; cap.z1 = z1; cap.x2 = x2; cap.z2 = z2;
            cap.minY = io.y + d.doorBottom; cap.maxY = io.y + d.doorBottom + d.doorH;
            cap.enabled = d.frac > 0.12;
          }
          io.openFrac = sumF / io.doors.length;
        } else if (io.kind === 'mattress' || io.kind === 'sofa') {
          let sumF = 0;
          for (const p of io.parts) {
            const diff = p.target - p.frac;
            if (Math.abs(diff) > 0.001) p.frac += Math.sign(diff) * Math.min(Math.abs(diff), dt * 2.8);
            p.frac = Math.max(0, Math.min(1, p.frac));
            p.group.rotation.x = -p.frac * 1.36; // lift mattress/cushion up on hinge
            sumF += p.frac;

            // Capsule along mattress width (local X) at hinge line so standing mattress slab is solid
            const [x1, z1] = localToWorldXZ(io.cx, io.cz, io.rotY, p.group.position.x - p.pw / 2, p.group.position.z);
            const [x2, z2] = localToWorldXZ(io.cx, io.cz, io.rotY, p.group.position.x + p.pw / 2, p.group.position.z);
            const cap = p.capsule;
            cap.x1 = x1; cap.z1 = z1; cap.x2 = x2; cap.z2 = z2;
            cap.minY = io.y + io.boardY; cap.maxY = io.y + io.boardY + Math.max(0.2, Math.sin(p.frac * 1.36) * p.plen);
            cap.enabled = p.frac > 0.25;
          }
          io.openFrac = sumF / io.parts.length;
        } else if (io.kind === 'liddedbox') {
          const diff = io.target - io.frac;
          if (Math.abs(diff) > 0.001) io.frac += Math.sign(diff) * Math.min(Math.abs(diff), dt * 3.0);
          io.frac = Math.max(0, Math.min(1, io.frac));
          io.lidPivot.rotation.x = -io.frac * 1.75;
          io.openFrac = io.frac;
        } else if (io.kind === 'mover') {
          const diff = io.target - io.frac;
          if (Math.abs(diff) > 0.001) io.frac += Math.sign(diff) * Math.min(Math.abs(diff), dt * 1.6);
          io.frac = Math.max(0, Math.min(1, io.frac));
          const ox = io.dx * io.frac, oz = io.dz * io.frac;
          io.root.position.set(io.cx + ox, io.y, io.cz + oz);
          io.dynBox.minX = io.cx + ox - io.w / 2; io.dynBox.maxX = io.cx + ox + io.w / 2;
          io.dynBox.minY = io.y; io.dynBox.maxY = io.y + io.h;
          io.dynBox.minZ = io.cz + oz - io.d / 2; io.dynBox.maxZ = io.cz + oz + io.d / 2;
          io.dynBox.enabled = true;
        } else if (io.kind === 'hatch') {
          const diff = io.target - io.frac;
          if (Math.abs(diff) > 0.001) io.frac += Math.sign(diff) * Math.min(Math.abs(diff), dt * 2.2);
          io.frac = Math.max(0, Math.min(1, io.frac));
          io.lidHinge.rotation.x = -io.frac * 1.72; // flip lid up
          // Tray lifts from pit bottom up to floor level inside hatch opening
          const liftStart = 0.18;
          const liftT = Math.max(0, Math.min(1, (io.frac - liftStart) / (1 - liftStart)));
          io.trayG.position.y = (-0.36 + 0.02) * (1 - liftT) + (0.006) * liftT;
          io.trayTopY = io.trayG.position.y + 0.022;
          io.lidFloor.enabled = io.frac < 0.28;
          io.trayFloor.enabled = liftT > 0.85;
          io.trayFloor.y = io.trayG.position.y + 0.022;
          io.hitTray.userData.active = liftT > 0.6;
          io.root.visible = true;
          // Lid capsule when open
          const hzW = io.cz - io.size / 2 + 0.02;
          const zEndW = hzW + Math.cos(io.lidHinge.rotation.x) * io.size * 0.85;
          const lc = io.lidCap;
          lc.x1 = io.cx - io.size / 2 + 0.04; lc.z1 = (hzW + zEndW) / 2;
          lc.x2 = io.cx + io.size / 2 - 0.04; lc.z2 = (hzW + zEndW) / 2;
          lc.minY = io.y; lc.maxY = io.y + Math.max(0.2, Math.abs(Math.sin(io.lidHinge.rotation.x)) * io.size);
          lc.enabled = io.frac > 0.15;
        } else if (io.kind === 'pushWall' || io.kind === 'secretWardrobe') {
          const diff = io.target - io.frac;
          if (Math.abs(diff) > 0.001) io.frac += Math.sign(diff) * Math.min(Math.abs(diff), dt * 1.9);
          io.frac = Math.max(0, Math.min(1, io.frac));
          io.updateBox();
        }
      }

      // Loot visibility & reveal state
      for (const item of manager.loot) {
        if (item.taken) { item.group.visible = false; item.hitMesh.userData.active = false; continue; }
        const rev = item.isRevealed();
        // Only show items when their container/niche is revealed (physically hidden while closed, never poke through)
        item.group.visible = rev;
        item.hitMesh.userData.active = rev;
        item.group.getWorldPosition(item.worldPos);
      }
    }
  };

  return manager;
}

