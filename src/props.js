import * as THREE from 'three';
import { rr, ri, pick, rand } from './textures.js';

// Local-to-world helper for rotated prop assembly
export class Placer {
  constructor(ctx, cx, y, cz, rotY = 0) {
    this.ctx = ctx;
    this.cx = cx; this.y = y; this.cz = cz; this.rotY = rotY;
    this.c = Math.cos(rotY); this.s = Math.sin(rotY);
  }
  pt(lx, ly, lz) {
    // Three.js rotation around Y: x' = x cos + z sin, z' = -x sin + z cos
    return [
      this.cx + lx * this.c + lz * this.s,
      this.y + ly,
      this.cz - lx * this.s + lz * this.c
    ];
  }
  box(mat, lx, lyBottom, lz, w, h, d, opts = {}) {
    const p = this.pt(lx, lyBottom + h / 2, lz);
    this.ctx.batch.addBox(mat, p[0], p[1], p[2], w, h, d, { ...opts, ry: this.rotY + (opts.ry || 0) });
  }
  cyl(mat, lx, lyBottom, lz, rTop, rBot, h, seg = 10, opts = {}) {
    const p = this.pt(lx, lyBottom + h / 2, lz);
    this.ctx.batch.addCyl(mat, p[0], p[1], p[2], rTop, rBot, h, seg, { ...opts, ry: this.rotY });
  }
  tube(mat, p1, p2, r, seg = 6) {
    this.ctx.batch.addTube(mat, this.pt(...p1), this.pt(...p2), r, seg);
  }
  coll(lx, lz, w, h, d, tag = 'prop', yBottom = 0) {
    // conservative world AABB of rotated rectangle
    const hw = Math.abs(w * this.c) / 2 + Math.abs(d * this.s) / 2;
    const hd = Math.abs(w * this.s) / 2 + Math.abs(d * this.c) / 2;
    const p = this.pt(lx, 0, lz);
    return this.ctx.world.addCollider(p[0] - hw, p[0] + hw, this.y + yBottom, this.y + yBottom + h, p[2] - hd, p[2] + hd, tag);
  }
}

// Unified wall convention across project:
// axis 'x' -> wall plane Z = fixed, u runs along world X, sideDir is normal Z sign
// axis 'z' -> wall plane X = fixed, u runs along world Z, sideDir is normal X sign
// right vector (viewer's right when facing wall from sideDir side):
//   axis 'x': (sideDir, 0, 0); axis 'z': (0, 0, -sideDir)  ->  right x up = outward normal (CCW, non-mirrored UV!)

function wallRightUp(axis, sideDir) {
  const right = axis === 'x' ? new THREE.Vector3(sideDir, 0, 0) : new THREE.Vector3(0, 0, -sideDir);
  const up = new THREE.Vector3(0, 1, 0);
  return { right, up };
}

export function addFramedArt(ctx, mat, axis, fixed, sideDir, u, yCenter, w, h) {
  const B = ctx.batch;
  const { right, up } = wallRightUp(axis, sideDir);
  const c = axis === 'x' ? new THREE.Vector3(u, yCenter, fixed + sideDir * 0.014) : new THREE.Vector3(fixed + sideDir * 0.014, yCenter, u);
  // wooden frame backing box oriented along right vector
  const ry = axis === 'x' ? (sideDir > 0 ? 0 : Math.PI) : (-sideDir * Math.PI / 2);
  B.addBox('woodDark', c.x, c.y, c.z, w + 0.06, h + 0.06, 0.024, { ry, worldUV: false });
  const faceC = c.clone().add(new THREE.Vector3(0, 0, sideDir * 0.013).multiplyScalar(axis === 'x' ? 1 : 0).add(new THREE.Vector3(sideDir * 0.013, 0, 0).multiplyScalar(axis === 'z' ? 1 : 0)));
  const hw = w / 2, hh = h / 2;
  const p0 = faceC.clone().addScaledVector(right, -hw).addScaledVector(up, -hh);
  const p1 = faceC.clone().addScaledVector(right, hw).addScaledVector(up, -hh);
  const p2 = faceC.clone().addScaledVector(right, hw).addScaledVector(up, hh);
  const p3 = faceC.clone().addScaledVector(right, -hw).addScaledVector(up, hh);
  B.addQuad(mat, [p0.x, p0.y, p0.z], [p1.x, p1.y, p1.z], [p2.x, p2.y, p2.z], [p3.x, p3.y, p3.z]);
}

export function addWallPlate(ctx, matOrTex, axis, fixed, sideDir, u, yCenter, w, h, opts = {}) {
  const B = ctx.batch;
  let mat = matOrTex;
  if (matOrTex && matOrTex.isTexture) {
    mat = ctx.materialCache.get(matOrTex);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        map: matOrTex, transparent: !!opts.transparent, alphaTest: opts.alphaTest || 0,
        roughness: opts.roughness ?? 0.6, metalness: 0.05,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
        emissive: opts.emissive || 0x000000, emissiveMap: opts.emissive ? matOrTex : null, emissiveIntensity: opts.emissiveIntensity || 0
      });
      if (opts.transparent || opts.alphaTest) mat.userData.decal = true;
      ctx.materialCache.set(matOrTex, mat);
    }
  }
  const { right, up } = wallRightUp(axis, sideDir);
  const tilt = opts.tilt || 0;
  if (tilt) {
    right.applyAxisAngle(new THREE.Vector3(axis === 'x' ? 0 : sideDir, 0, axis === 'x' ? sideDir : 0), -tilt);
    up.set(0, 1, 0).applyAxisAngle(new THREE.Vector3(axis === 'x' ? 0 : sideDir, 0, axis === 'x' ? sideDir : 0), -tilt);
  }
  const off = opts.offset ?? 0.018;
  const center = axis === 'x' ? new THREE.Vector3(u, yCenter, fixed + sideDir * off) : new THREE.Vector3(fixed + sideDir * off, yCenter, u);
  const hw = w / 2, hh = h / 2;
  const p0 = center.clone().addScaledVector(right, -hw).addScaledVector(up, -hh);
  const p1 = center.clone().addScaledVector(right, hw).addScaledVector(up, -hh);
  const p2 = center.clone().addScaledVector(right, hw).addScaledVector(up, hh);
  const p3 = center.clone().addScaledVector(right, -hw).addScaledVector(up, hh);
  if (opts.uvRect) {
    const [u0, v0, u1, v1] = opts.uvRect;
    B.addQuad(mat, [p0.x, p0.y, p0.z], [p1.x, p1.y, p1.z], [p2.x, p2.y, p2.z], [p3.x, p3.y, p3.z], [u0, v0], [u1, v0], [u1, v1], [u0, v1]);
  } else {
    B.addQuad(mat, [p0.x, p0.y, p0.z], [p1.x, p1.y, p1.z], [p2.x, p2.y, p2.z], [p3.x, p3.y, p3.z]);
  }
}

// Bed with frame, headboard, mattress, rumpled quilt, pillows, optional mosquito net
export function addBed(ctx, cx, y, cz, rotY = 0, opts = {}) {
  const p = new Placer(ctx, cx, y, cz, rotY);
  const w = opts.w || 1.5, l = opts.l || 2.0;
  const fm = opts.frameMat || 'woodDark';
  // legs
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    p.box(fm, sx * (w / 2 - 0.06), 0, sz * (l / 2 - 0.06), 0.08, 0.28, 0.08);
  }
  // side rails & base board
  p.box(fm, 0, 0.22, 0, w - 0.06, 0.12, l - 0.1);
  p.box('woodMid', 0, 0.3, 0, w - 0.08, 0.05, l - 0.12);
  // headboard (north end = -z local)
  p.box(fm, 0, 0.2, -l / 2 + 0.04, w, 0.95, 0.06);
  for (let i = -3; i <= 3; i++) {
    p.box('woodMid', i * (w - 0.2) / 7, 0.62, -l / 2 + 0.08, 0.055, 0.42, 0.025);
  }
  p.box(fm, 0, 1.12, -l / 2 + 0.06, w + 0.04, 0.06, 0.09);
  // footboard
  p.box(fm, 0, 0.22, l / 2 - 0.03, w, 0.48, 0.05);
  // mattress
  p.box('mattress', 0, 0.35, 0.01, w - 0.06, 0.19, l - 0.12, { uvScale: 1.5 });
  // quilt with rumpled geometry
  if (opts.messy !== false) {
    const B = ctx.batch;
    const segX = 8, segZ = 10;
    const g = new THREE.PlaneGeometry(w - 0.02, l * 0.72, segX, segZ);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i), lz = pos.getZ(i);
      const edgeDrop = Math.max(0, Math.abs(lx) - (w / 2 - 0.14)) * 3.2;
      const hump = 0.06 * Math.sin(lx * 4 + 1) * Math.cos(lz * 3) + 0.04 * Math.sin(lz * 7 + lx * 5);
      pos.setY(i, 0.56 + hump - edgeDrop);
    }
    g.computeVertexNormals();
    // transform local -> world with rotY
    g.rotateY(rotY);
    const centerLocalZ = 0.16;
    const cxW = cx + centerLocalZ * Math.sin(rotY);
    const czW = cz + centerLocalZ * Math.cos(rotY);
    g.translate(cxW, y, czW);
    ctx.batch.addGeometry('quilt', g);
    // folded blanket strip
    p.box('quilt', 0, 0.53, -l * 0.26, w - 0.06, 0.07, 0.28, { rx: 0.08 });
  } else {
    p.box('quilt', 0, 0.54, 0.12, w - 0.03, 0.08, l * 0.7);
  }
  // pillows
  const pw = Math.min(0.62, w * 0.42);
  p.box('pillow', -w * 0.23, 0.54, -l / 2 + 0.26, pw, 0.13, 0.38, { ry: 0.05, rx: 0.06 });
  if (w > 1.25) p.box('pillow', w * 0.23, 0.54, -l / 2 + 0.26, pw, 0.13, 0.38, { ry: -0.07, rx: 0.05 });

  p.coll(0, 0, w, 0.62, l, 'bed');

  if (opts.mosquitoNet) {
    // bamboo/iron frame poles + gauze canopy
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      p.tube('ironDark', [sx * (w / 2 + 0.05), 0.5, sz * (l / 2)], [sx * (w / 2 + 0.05), 1.95, sz * (l / 2)], 0.012, 6);
    }
    for (const sz of [-1, 1]) p.tube('ironDark', [-w / 2 - 0.05, 1.95, sz * l / 2], [w / 2 + 0.05, 1.95, sz * l / 2], 0.012, 6);
    for (const sx of [-1, 1]) p.tube('ironDark', [sx * (w / 2 + 0.05), 1.95, -l / 2], [sx * (w / 2 + 0.05), 1.95, l / 2], 0.012, 6);
    // gauze panels on sides & front
    const corners = [
      [[-w / 2 - 0.04, 0.3, -l / 2], [w / 2 + 0.04, 0.3, -l / 2], [w / 2 + 0.04, 1.95, -l / 2], [-w / 2 - 0.04, 1.95, -l / 2]],
      [[w / 2 + 0.04, 0.3, l / 2], [-w / 2 - 0.04, 0.3, l / 2], [-w / 2 - 0.04, 1.95, l / 2], [w / 2 + 0.04, 1.95, l / 2]]
    ];
    for (const q of corners) {
      const wq = q.map(v => p.pt(...v));
      ctx.batch.addQuad('mosquitoNet', ...wq);
    }
    for (const sx of [-1, 1]) {
      const wq = sx > 0
        ? [p.pt(sx * (w / 2 + 0.04), 0.3, l / 2), p.pt(sx * (w / 2 + 0.04), 0.3, -l / 2), p.pt(sx * (w / 2 + 0.04), 1.95, -l / 2), p.pt(sx * (w / 2 + 0.04), 1.95, l / 2)]
        : [p.pt(sx * (w / 2 + 0.04), 0.3, -l / 2), p.pt(sx * (w / 2 + 0.04), 0.3, l / 2), p.pt(sx * (w / 2 + 0.04), 1.95, l / 2), p.pt(sx * (w / 2 + 0.04), 1.95, -l / 2)];
      ctx.batch.addQuad('mosquitoNet', ...wq);
    }
  }
}

export function addWardrobe(ctx, cx, y, cz, rotY = 0, opts = {}) {
  const p = new Placer(ctx, cx, y, cz, rotY);
  const w = opts.w || 1.6, h = opts.h || 1.95, d = 0.58;
  const fm = opts.mat || 'woodDark';
  p.box(fm, 0, 0.05, 0, w, h, d, { uvScale: 0.7 });
  p.box(fm, 0, 0, 0, w + 0.03, 0.06, d + 0.03);
  p.box(fm, 0, h + 0.05, -0.01, w + 0.06, 0.05, d + 0.06);
  // double door lines & recessed panels
  const dw = w / 2 - 0.06;
  for (const sx of [-1, 1]) {
    p.box(fm, sx * (w / 4), 0.12, d / 2 + 0.012, dw, h - 0.12, 0.024, { uvScale: 0.8 });
    p.box('woodMid', sx * (w / 4), 0.28, d / 2 + 0.024, dw - 0.16, h * 0.42, 0.008);
    p.box('woodMid', sx * (w / 4), h * 0.58, d / 2 + 0.024, dw - 0.16, h * 0.32, 0.008);
    // handle
    p.cyl('chrome', sx * 0.07, 0.95, d / 2 + 0.05, 0.01, 0.01, 0.14, 8);
  }
  if (opts.mirror !== false) {
    p.box('chrome', -w / 4, 0.48, d / 2 + 0.032, dw - 0.24, h * 0.5, 0.006, { uvScale: 1 });
  }
  // stuff on top of wardrobe (suitcase, boxes, bedding bundle)
  if (opts.topClutter !== false) {
    p.box('cardboard', -w * 0.22, h + 0.1, 0.02, 0.55, 0.34, 0.42, { ry: 0.08 });
    p.box('plasticBlue', w * 0.24, h + 0.1, 0, 0.62, 0.26, 0.44, { ry: -0.05 });
  }
  p.coll(0, 0, w, h + 0.4, d, 'wardrobe');
}

export function addSofa(ctx, cx, y, cz, rotY = 0, opts = {}) {
  const p = new Placer(ctx, cx, y, cz, rotY);
  const w = opts.w || 1.9;
  // wooden feet
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box('woodDark', sx * (w / 2 - 0.08), 0, sz * 0.36, 0.07, 0.1, 0.07);
  p.box('sofa', 0, 0.1, 0, w, 0.26, 0.86);
  // seat cushions
  const seats = w > 1.5 ? 3 : 2;
  const cw = (w - 0.36) / seats;
  for (let i = 0; i < seats; i++) {
    const lx = -(w - 0.36) / 2 + cw * (i + 0.5);
    p.box('sofa', lx, 0.36, 0.03, cw - 0.03, 0.15, 0.72);
  }
  // backrest (slightly tilted)
  p.box('sofa', 0, 0.36, -0.36, w - 0.04, 0.56, 0.18, { rx: -0.14 });
  // armrests
  for (const sx of [-1, 1]) p.box('sofa', sx * (w / 2 - 0.09), 0.1, 0, 0.18, 0.5, 0.86);
  // draped cover sheet over back & one cushion (花沙发巾)
  p.box('curtain', 0, 0.88, -0.4, w - 0.1, 0.04, 0.26, { rx: -0.14 });
  // throw pillow
  p.box('pillow', -w / 2 + 0.36, 0.5, -0.22, 0.36, 0.32, 0.12, { rx: -0.3, rz: 0.15 });
  p.coll(0, 0, w, 0.9, 0.88, 'sofa');
}

export function addTeaTable(ctx, cx, y, cz, rotY = 0) {
  const p = new Placer(ctx, cx, y, cz, rotY);
  p.box('woodDark', 0, 0.42, 0, 1.2, 0.05, 0.6);
  p.box('glass', 0, 0.472, 0, 1.14, 0.008, 0.54);
  p.box('woodDark', 0, 0.14, 0, 1.06, 0.03, 0.48);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box('woodDark', sx * 0.52, 0, sz * 0.24, 0.05, 0.42, 0.05);
  p.coll(0, 0, 1.2, 0.52, 0.6, 'table');
}

export function addCRT(ctx, cx, y, cz, rotY = 0, on = false) {
  const p = new Placer(ctx, cx, y, cz, rotY);
  // TV cabinet
  p.box('woodDark', 0, 0.06, 0, 1.35, 0.52, 0.56);
  p.box('woodDark', 0, 0, 0, 1.37, 0.06, 0.58);
  for (const sx of [-1, 1]) {
    p.box('woodMid', sx * 0.32, 0.12, 0.285, 0.58, 0.4, 0.02);
    p.cyl('chrome', sx * 0.12, 0.3, 0.31, 0.01, 0.01, 0.1, 6, { rx: Math.PI / 2 });
  }
  // lace cover / doily on cabinet
  p.box('curtain', 0, 0.585, 0, 1.3, 0.008, 0.52);
  // CRT body
  const tvY = 0.59;
  p.box('tvShell', 0, tvY, -0.04, 0.62, 0.48, 0.46);
  p.box('plasticBlack', 0, tvY + 0.02, 0.18, 0.58, 0.44, 0.06);
  // screen mesh (individual if on so we can animate)
  const sg = new THREE.PlaneGeometry(0.46, 0.35, 8, 6);
  const pos = sg.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i) / 0.23, ny = pos.getY(i) / 0.175;
    pos.setZ(i, 0.015 * Math.max(0, 1 - (nx * nx + ny * ny) * 0.5));
  }
  sg.computeVertexNormals();
  const screenMat = on
    ? ctx.materials.tvScreenMat
    : new THREE.MeshStandardMaterial({ color: 0x121a20, roughness: 0.18, metalness: 0.3 });
  const screen = new THREE.Mesh(sg, screenMat);
  const sp = p.pt(0, tvY + 0.24, 0.213);
  screen.position.set(sp[0], sp[1], sp[2]);
  screen.rotation.y = rotY;
  ctx.scene.add(screen);
  // rabbit-ear antenna + flower on TV top
  p.tube('chrome', [-0.06, tvY + 0.48, -0.05], [-0.28, tvY + 0.95, -0.02], 0.004, 5);
  p.tube('chrome', [-0.06, tvY + 0.48, -0.05], [0.2, tvY + 0.88, -0.06], 0.004, 5);
  p.cyl('plasticRed', 0.2, tvY + 0.48, 0.06, 0.045, 0.035, 0.08, 8);
  // VCD player with green LED
  p.box('plasticBlack', 0.36, 0.595, 0.02, 0.38, 0.065, 0.34);
  p.box('ledGreen', 0.36, 0.62, 0.192, 0.07, 0.018, 0.006);
  // landline telephone on cabinet corner
  p.box('plasticRed', -0.5, 0.595, 0.05, 0.18, 0.07, 0.2);
  p.box('plasticRed', -0.5, 0.665, 0.05, 0.06, 0.05, 0.22);
  p.coll(0, 0, 1.35, 1.1, 0.56, 'tv');
  return { screen, screenMat, lightPos: p.pt(0, tvY + 0.35, 0.55) };
}

export function addDiningSet(ctx, cx, y, cz, rotY = 0) {
  const p = new Placer(ctx, cx, y, cz, rotY);
  // table with oilcloth
  p.box('woodMid', 0, 0.74, 0, 1.05, 0.04, 1.05);
  p.box('quilt', 0, 0.78, 0, 1.12, 0.01, 1.12, { uvScale: 2 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.box('woodDark', sx * 0.45, 0, sz * 0.45, 0.045, 0.74, 0.045);
  // bowls, plates, chopsticks
  p.cyl('ceramic', -0.18, 0.79, 0.12, 0.075, 0.045, 0.06, 12);
  p.cyl('ceramic', 0.2, 0.79, -0.16, 0.08, 0.05, 0.06, 12);
  p.cyl('enamel', 0.05, 0.79, 0.2, 0.12, 0.11, 0.03, 14);
  p.box('woodLight', 0.28, 0.795, 0.14, 0.006, 0.006, 0.24, { ry: 0.3 });
  p.box('woodLight', 0.29, 0.795, 0.14, 0.006, 0.006, 0.24, { ry: 0.36 });
  // thermos flask (暖水瓶)
  p.cyl('plasticRed', -0.28, 0.79, -0.25, 0.075, 0.08, 0.28, 12);
  p.cyl('chrome', -0.28, 1.07, -0.25, 0.05, 0.06, 0.03, 10);
  // 4 chairs around table (mismatched angles)
  const chairs = [[0, -0.82, 0], [0, 0.82, Math.PI], [-0.82, 0.05, Math.PI / 2], [0.84, -0.08, -Math.PI / 2 + 0.15]];
  for (const [lx, lz, r] of chairs) {
    const p2 = new Placer(ctx, ...p.pt(lx, 0, lz).filter((_, i) => i !== 1), rotY + r);
    const py = p.pt(lx, 0, lz)[1];
    const pp = new Placer(ctx, p.pt(lx, 0, lz)[0], py, p.pt(lx, 0, lz)[2], rotY + r);
    pp.box('woodMid', 0, 0.42, 0, 0.4, 0.035, 0.4);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) pp.box('woodMid', sx * 0.17, 0, sz * 0.17, 0.035, 0.42, 0.035);
    pp.box('woodMid', 0, 0.45, -0.18, 0.4, 0.45, 0.03);
    pp.coll(0, 0, 0.42, 0.9, 0.42, 'chair');
  }
  p.coll(0, 0, 1.05, 0.8, 1.05, 'table');
}

export function addFridge(ctx, cx, y, cz, rotY = 0, opts = {}) {
  const p = new Placer(ctx, cx, y, cz, rotY);
  void rotY;
  const w = 0.56, h = 1.48, d = 0.56;
  p.box('fridgeBody', 0, 0.06, -0.04, w, h, d - 0.06);
  p.box('plasticBlack', 0, 0, 0, w - 0.04, 0.06, d - 0.08);
  // top freezer door closed, lower main door ajar or closed
  p.box('fridgeBody', 0, h - 0.38, d / 2 - 0.02, w, 0.36, 0.06);
  p.box('plasticWhite', -w / 2 + 0.06, h - 0.3, d / 2 + 0.03, 0.025, 0.2, 0.03);
  if (opts.ajar) {
    // Door swung OUTWARD (toward local +z front) around right hinge (+w/2, d/2) by angle ang
    const ang = opts.ajarAngle ?? 1.05;
    const hxL = w / 2 - 0.012, hzL = d / 2 - 0.015;
    const cxl = hxL - (w / 2 - 0.01) * Math.cos(ang);
    const czl = hzL + (w / 2 - 0.01) * Math.sin(ang);
    const ryL = ang - Math.PI;
    p.box('fridgeBody', cxl, 0.08, czl, w - 0.02, h - 0.46, 0.055, { ry: ryL });
    // handle on swinging door (near outer edge)
    const exL = hxL - (w - 0.08) * Math.cos(ang), ezL = hzL + (w - 0.08) * Math.sin(ang);
    p.box('plasticWhite', exL, 1.0, ezL + 0.02, 0.025, 0.24, 0.03, { ry: ryL });

    // Lit interior opening revealed behind door: cold glowing cavity back panel + shelf strips & bottles
    p.box('plasticBlack', 0, 0.12, d / 2 - 0.068, w - 0.1, h - 0.52, 0.012);
    p.box('fridgeGlow', 0, 0.2, d / 2 - 0.062, w - 0.14, h - 0.62, 0.01);
    for (const sy of [0.48, 0.78]) {
      p.box('plasticWhite', 0, sy, d / 2 - 0.055, w - 0.12, 0.015, 0.02);
      p.cyl('plasticBlue', -0.1, sy + 0.015, d / 2 - 0.05, 0.03, 0.03, 0.11, 8);
      p.cyl('plasticYellow', 0.09, sy + 0.015, d / 2 - 0.05, 0.028, 0.028, 0.09, 8);
    }
  } else {
    p.box('fridgeBody', 0, 0.08, d / 2 - 0.02, w, h - 0.46, 0.06);
    p.box('plasticWhite', -w / 2 + 0.06, 0.95, d / 2 + 0.03, 0.025, 0.28, 0.03);
    // stickers & magnets on closed door
    p.box('plasticRed', 0.12, 1.18, d / 2 + 0.012, 0.07, 0.09, 0.005);
    p.box('plasticYellow', -0.1, 0.86, d / 2 + 0.012, 0.08, 0.06, 0.005);
  }
  p.coll(0, 0, w + 0.1, h, d + 0.1, 'fridge');
  return { lightPos: p.pt(0.05, 0.95, d / 2 + 0.24) };
}

export function addKitchenCounter(ctx, cx, y, cz, rotY = 0, opts = {}) {
  const p = new Placer(ctx, cx, y, cz, rotY);
  const len = opts.len || 2.4, d = 0.58, h = 0.8;
  // tiled masonry counter
  p.box('tileWall', 0, 0, 0, len, h, d, { uvScale: 1.6 });
  p.box('concrete', 0, h, 0, len + 0.03, 0.04, d + 0.03);
  // backsplash tile on wall
  p.box('tileKitchen', 0, h, -d / 2 - 0.01, len, 0.85, 0.02, { uvScale: 1.6 });
  // gas stove (双眼燃气灶)
  p.box('plasticBlack', -len * 0.24, h + 0.04, 0.02, 0.68, 0.06, 0.4);
  for (const ox of [-0.17, 0.17]) {
    p.cyl('ironDark', -len * 0.24 + ox, h + 0.1, 0.02, 0.085, 0.085, 0.025, 12);
    p.box('ironDark', -len * 0.24 + ox, h + 0.125, 0.02, 0.22, 0.012, 0.02);
    p.box('ironDark', -len * 0.24 + ox, h + 0.125, 0.02, 0.02, 0.012, 0.22);
  }
  for (let k = 0; k < 4; k++) p.cyl('plasticBlack', -len * 0.24 - 0.21 + k * 0.14, h + 0.1, 0.2, 0.018, 0.018, 0.03, 8);
  // wok on left burner
  p.cyl('ironDark', -len * 0.24 - 0.17, h + 0.135, 0.02, 0.17, 0.1, 0.11, 16);
  p.tube('woodDark', [-len * 0.24 - 0.32, h + 0.23, 0.02], [-len * 0.24 - 0.52, h + 0.25, 0.02], 0.018, 6);
  // sink basin on right side
  p.box('chrome', len * 0.24, h + 0.042, 0, 0.52, 0.01, 0.4);
  p.box('plasticBlack', len * 0.24, h + 0.052, 0, 0.44, 0.005, 0.32);
  p.box('waterSurface', len * 0.24, h + 0.056, 0, 0.42, 0.004, 0.3);
  // faucet
  p.tube('chrome', [len * 0.24, h + 0.04, -0.19], [len * 0.24, h + 0.26, -0.19], 0.016, 8);
  p.tube('chrome', [len * 0.24, h + 0.26, -0.19], [len * 0.24, h + 0.26, -0.03], 0.014, 8);
  p.tube('chrome', [len * 0.24, h + 0.26, -0.03], [len * 0.24, h + 0.22, -0.03], 0.011, 8);
  // cutting board & cleaver
  p.box('woodLight', 0.06, h + 0.04, 0.08, 0.36, 0.03, 0.26, { ry: 0.1 });
  p.box('chrome', 0.06, h + 0.07, 0.08, 0.03, 0.09, 0.16, { rx: 1.2 });
  // soy sauce & oil bottles
  p.cyl('woodDark', len * 0.4, h + 0.04, -0.18, 0.035, 0.035, 0.2, 10);
  p.cyl('plasticYellow', len * 0.34, h + 0.04, -0.19, 0.045, 0.045, 0.25, 10);
  // hanging dishcloth on counter front edge
  ctx.batch.addCloth('cloths2' in ctx.batch.materials ? 'cloths2' : ctx.batch.materials.cloths[1], ...clothPos(p, -0.02, h + 0.01, d / 2 + 0.012), 0.2, 0.28, rotY, { fold: 0.02 });
  p.coll(0, 0, len, h + 0.05, d, 'counter');

  // LPG blue gas cylinder beside counter
  if (opts.gasBottle !== false) {
    const gp = p.pt(len / 2 + 0.25, 0, -0.05);
    const g = new Placer(ctx, gp[0], y, gp[2], rotY);
    g.cyl('gasBottle', 0, 0.02, 0, 0.15, 0.15, 0.56, 16);
    g.cyl('gasBottle', 0, 0.58, 0, 0.09, 0.15, 0.09, 16);
    g.cyl('gasBottle', 0, 0, 0, 0.15, 0.15, 0.03, 16);
    g.cyl('ironDark', 0, 0.67, 0, 0.025, 0.025, 0.05, 8);
    // shroud ring
    g.cyl('gasBottle', 0, 0.63, 0, 0.085, 0.085, 0.08, 12, { openEnded: true });
    // rubber hose from bottle valve up to stove
    ctx.batch.addTube('plasticYellow', g.pt(0.03, 0.7, 0), g.pt(0.12, 0.74, 0.08), 0.008, 6);
    ctx.batch.addTube('plasticYellow', g.pt(0.12, 0.74, 0.08), p.pt(len / 2 - 0.35, h + 0.06, -0.12), 0.008, 6);
    ctx.world.addCollider(gp[0] - 0.17, gp[0] + 0.17, y, y + 0.72, gp[2] - 0.17, gp[2] + 0.17, 'gas');
  }
  return {
    dripPos: p.pt(len * 0.24, h + 0.215, -0.03),
    basinY: y + h + 0.062
  };
}

function clothPos(p, lx, ly, lz) { const v = p.pt(lx, ly, lz); return [v[0], v[1], v[2]]; }

export function addBathroomProps(ctx, room, side = -1) {
  // room: { minX, maxX, minZ, maxZ, y } — door is on maxX wall when side < 0 (West), on minX wall when side > 0 (East)
  const B = ctx.batch, W = ctx.world;
  const { minX, maxX, minZ, maxZ, y } = room;
  const cx = (minX + maxX) / 2;
  const doorOnMaxX = side < 0;
  const doorWallX = doorOnMaxX ? maxX : minX;
  const farWallX = doorOnMaxX ? minX : maxX;
  const inward = doorOnMaxX ? -1 : 1; // direction from door wall INTO bathroom

  // 1. Squat toilet (NW area away from door) + flush tank flush with north wall (protrudes < 0.2m < player radius)
  const tx = (doorOnMaxX ? minX : maxX) + (doorOnMaxX ? 0.62 : -0.62); // toilet on opposite far corner north
  const tz = minZ + 0.95;
  B.addBox('ceramic', tx, y + 0.03, tz, 0.6, 0.06, 0.8);
  B.addBox('plasticBlack', tx, y + 0.062, tz, 0.22, 0.005, 0.46);
  B.addBox('ceramic', tx, y + 0.86, minZ + 0.1, 0.4, 0.36, 0.18); // center y+0.86 -> spans 0.68..1.04
  B.addTube('pipeGalv', [tx, y + 0.68, minZ + 0.1], [tx, y + 0.06, minZ + 0.26], 0.022, 8);
  W.addCollider(tx - 0.3, tx + 0.3, y, y + 0.12, tz - 0.4, tz + 0.4, 'toilet');

  // 2. Twin-tub washing machine on door-wall NORTH of door opening (door opening is around Z = -4.3, so place at Z ~ minZ + 0.5 = -5.35)
  const wz = minZ + 0.51;
  const wx = doorWallX + inward * 0.27; // depth 0.48 along X: spans doorWallX + inward*0.03 .. doorWallX + inward*0.51
  const wMinX = Math.min(wx - 0.24, wx + 0.24), wMaxX = Math.max(wx - 0.24, wx + 0.24);
  B.addBox('plasticBlack', wx, y + 0.025, wz, 0.46, 0.05, 0.74); // plinth on floor (center y+0.025)
  B.addBox('plasticWhite', wx, y + 0.05 + 0.43, wz, 0.48, 0.86, 0.78); // body spans y+0.05..y+0.91 (center y+0.48)
  // control panel strip on front (+inward X face)
  B.addBox('plasticBlue', wx + inward * 0.245, y + 0.8, wz, 0.02, 0.14, 0.74);
  for (const oz of [-0.18, 0.18]) {
    B.addCyl('plasticBlue', wx, y + 0.925, wz + oz, 0.14, 0.14, 0.03, 16); // lid center y+0.925 -> sits on top y+0.91
    B.addCyl('plasticWhite', wx, y + 0.944, wz + oz, 0.1, 0.1, 0.016, 16);
  }
  W.addCollider(wMinX, wMaxX, y, y + 0.96, wz - 0.39, wz + 0.39, 'washer');

  // 3. Water heater mounted HIGH on south wall (bottom > 1.9m so it never clips player's head)
  const hx = cx - inward * 0.35, hz = maxZ - 0.2;
  B.addCyl('plasticWhite', hx, y + 2.12, hz, 0.19, 0.19, 0.64, 18, { rz: Math.PI / 2 }); // horizontal along X, center y+2.12, bottom ~y+1.93
  B.addTube('pipeGalv', [hx - 0.2, y + 1.93, hz], [hx - 0.2, y + 1.78, hz], 0.011, 6);
  B.addBox('plasticRed', hx + 0.05, y + 1.98, hz - 0.19, 0.02, 0.016, 0.01); // non-glowing indicator plastic

  // 4. Shower pipe & red bucket on far-side floor, bucket water surface INSIDE bucket below rim
  const sx = farWallX + (doorOnMaxX ? 1 : -1) * 1.15, sz = minZ + 0.95;
  const bx = farWallX + (doorOnMaxX ? 1 : -1) * 0.95, bz = minZ + 1.35;
  B.addTube('chrome', [sx, y + 0.85, sz - 0.35], [sx, y + 2.05, sz - 0.35], 0.012, 6);
  B.addTube('chrome', [sx, y + 2.05, sz - 0.35], [sx, y + 2.02, sz - 0.1], 0.012, 6);
  B.addCyl('chrome', sx, y + 1.99, sz - 0.1, 0.05, 0.028, 0.035, 12);
  // bucket (center y + 0.14 for h=0.28 -> spans y..y+0.28; water surface at y+0.20 below rim)
  B.addCyl('plasticRed', bx, y + 0.14, bz, 0.16, 0.12, 0.28, 16, { openEnded: true });
  B.addCyl('plasticRed', bx, y + 0.015, bz, 0.12, 0.12, 0.03, 14);
  B.addCyl('waterSurface', bx, y + 0.2, bz, 0.14, 0.14, 0.008, 14);
  W.addCollider(bx - 0.17, bx + 0.17, y, y + 0.29, bz - 0.17, bz + 0.17, 'bucket');

  // 5. Mirror cabinet & shelf mounted on SOUTH wall (Z = maxZ inner face) well clear of doorway Z = -4.3
  const mx = doorOnMaxX ? maxX - 0.95 : minX + 0.95, mz = maxZ - 0.08;
  B.addBox('woodMid', mx, y + 1.42, mz, 0.52, 0.6, 0.15); // center y+1.42 -> spans 1.12..1.72
  B.addBox('chrome', mx, y + 1.43, mz - 0.078, 0.42, 0.5, 0.008);
  B.addBox('woodLight', mx, y + 1.02, maxZ - 0.11, 0.56, 0.022, 0.21); // shelf center y+1.02
  // bottles standing ON shelf top (shelf top = y + 1.031)
  B.addCyl('plasticBlue', mx - 0.15, y + 1.031 + 0.08, maxZ - 0.12, 0.032, 0.032, 0.16, 10);
  B.addCyl('plasticGreen', mx + 0.02, y + 1.031 + 0.065, maxZ - 0.12, 0.028, 0.028, 0.13, 10);
  B.addCyl('plasticWhite', mx + 0.16, y + 1.031 + 0.055, maxZ - 0.12, 0.03, 0.03, 0.11, 10);
  W.addCollider(mx - 0.28, mx + 0.28, y + 0.95, y + 1.75, maxZ - 0.23, maxZ, 'mirrorcab');

  // 6. Hanging wet towel close to south wall (protected by south wall collider)
  B.addTube('ironDark', [minX + 0.4, y + 1.88, maxZ - 0.08], [minX + 1.3, y + 1.88, maxZ - 0.08], 0.004, 5);
  ctx.batch.addCloth(ctx.batch.materials.cloths[1], minX + 0.85, y + 1.88, maxZ - 0.08, 0.32, 0.5, 0, { fold: 0.022 });

  // wet floor puddle on bathroom tiles (kept clear of main door path slightly)
  addPuddlePatch(ctx, cx, y + 0.004, maxZ - 0.85, 1.0, 0.65, 0.22);

  return { dripPos: [bx, y + 1.82, bz], basinWaterY: y + 0.206, dripFloorY: y + 0.206 };
}

// Irregular glossy wet floor patch (low roughness catches specular highlights of bulbs & flashlight)
export function addPuddlePatch(ctx, cx, y, cz, w, d, seedPhase = 0) {
  const m = ctx.materials.puddleWet;
  const seg = 18;
  const shape = new THREE.Shape();
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const r = 0.72 + 0.2 * Math.sin(a * 3 + seedPhase) + 0.12 * Math.cos(a * 5 + seedPhase * 2);
    const x = Math.cos(a) * w * 0.5 * r, z = Math.sin(a) * d * 0.5 * r;
    if (i === 0) shape.moveTo(x, z); else shape.lineTo(x, z);
  }
  const g = new THREE.ShapeGeometry(shape, 12);
  g.rotateX(-Math.PI / 2);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.3, uv.getY(i) * 0.3);
  g.translate(cx, y, cz);
  // Merge all wet floor puddle patches into one batched draw call (instead of ~50 individual meshes)
  ctx.batch.addGeometry(m, g);
}

// Cardboard stack / clutter pile for corridors & rooms
export function addClutterPile(ctx, cx, y, cz, rotY = 0, scale = 1, opts = {}) {
  const p = new Placer(ctx, cx, y, cz, rotY);
  const s = scale;
  // flattened cardboard bundles tied with twine
  p.box('cardboard', 0, 0, 0, 0.62 * s, 0.32 * s, 0.48 * s, { ry: 0.06 });
  p.box('cardboard', 0.03, 0.32 * s, -0.02, 0.56 * s, 0.22 * s, 0.44 * s, { ry: -0.12 });
  // twine straps
  for (const ox of [-0.16, 0.16]) p.box('plasticWhite', ox * s, 0.001, 0, 0.012, 0.545 * s, 0.49 * s, { ry: 0.06 });
  // woven red-white-blue bag next to it
  p.box('wovenBag', 0.5 * s, 0, 0.12 * s, 0.42 * s, 0.46 * s, 0.34 * s, { ry: 0.25 });
  p.box('wovenBag', 0.5 * s, 0.46 * s, 0.12 * s, 0.36 * s, 0.12 * s, 0.3 * s, { ry: 0.35, rz: 0.1 });
  // enamel basin upside down or on top
  if (opts.basin !== false) {
    p.cyl('enamel', -0.02, 0.54 * s, 0, 0.19, 0.14, 0.1 * s, 16);
  }
  p.coll(0.18 * s, 0.05 * s, 1.1 * s, 0.72 * s, 0.56 * s, 'clutter');
}

// Pickle jar (酸菜坛子) with cloth cover
export function addPickleJar(ctx, x, y, z) {
  const B = ctx.batch;
  B.addCyl('woodDark', x, y + 0.22, z, 0.17, 0.2, 0.42, 14);
  B.addCyl('woodDark', x, y + 0.45, z, 0.12, 0.17, 0.08, 14);
  B.addCyl('curtain', x, y + 0.53, z, 0.14, 0.11, 0.035, 12);
  B.addCyl('plasticRed', x, y + 0.5, z, 0.165, 0.165, 0.015, 12, { openEnded: true });
  ctx.world.addCollider(x - 0.2, x + 0.2, y, y + 0.55, z - 0.2, z + 0.2, 'jar');
}

// Red plastic basin under active ceiling leak
export function addLeakBucket(ctx, x, y, z, ceilingY, opts = {}) {
  const B = ctx.batch, W = ctx.world;
  const r = opts.r || 0.2;
  const h = 0.26;
  const m = opts.mat || 'plasticRed';
  // Open cylinder wall centered at y + h/2 so it sits ON floor y (spans y..y+h)
  B.addCyl(m, x, y + h / 2, z, r, r * 0.76, h, 16, { openEnded: true });
  // bottom disc inside bottom of bucket
  B.addCyl(m, x, y + 0.012, z, r * 0.77, r * 0.77, 0.024, 16);
  // rim ring
  B.addCyl(m, x, y + h - 0.01, z, r + 0.006, r + 0.006, 0.016, 16, { openEnded: true });
  // water surface inside bucket below rim
  const waterY = y + h * 0.68;
  B.addCyl('waterSurface', x, waterY, z, r * 0.9, r * 0.9, 0.006, 16);
  W.addCollider(x - r, x + r, y, y + h, z - r, z + r, 'basin');
  return { x, y: waterY + 0.004, z, topY: ceilingY - 0.04, r: r * 0.8 };
}

// Plastic stool (塑料小板凳)
export function addStool(ctx, x, y, z, mat = 'plasticRed') {
  const B = ctx.batch;
  B.addBox(mat, x, y + 0.22, z, 0.3, 0.025, 0.26);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.addBox(mat, x + sx * 0.12, y + 0.105, z + sz * 0.1, 0.03, 0.21, 0.03, { rx: sz * -0.1, rz: sx * 0.1 });
  ctx.world.addCollider(x - 0.16, x + 0.16, y, y + 0.24, z - 0.14, z + 0.14, 'stool');
}

// Old bicycle (28寸自行车)
export function addBicycle(ctx, x, y, z, rotY = 0, withCover = false) {
  const p = new Placer(ctx, x, y, z, rotY);
  const r = 0.34;
  const wheelZ = [-0.55, 0.55];
  for (const wz of wheelZ) {
    // tire torus approximated by 16 segments tubes around wheel
    const pts = [];
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      pts.push([0, r + Math.sin(a) * r, wz + Math.cos(a) * r]);
    }
    for (let i = 0; i < 20; i++) p.tube('plasticBlack', pts[i], pts[i + 1], 0.022, 5);
    // rim & spokes
    p.cyl('chrome', 0, r - 0.03, wz, 0.025, 0.025, 0.1, 8, { rz: Math.PI / 2 });
    for (let k = 0; k < 6; k++) {
      const a = k * Math.PI / 6;
      p.tube('chrome', [0, r - Math.sin(a) * (r - 0.03), wz - Math.cos(a) * (r - 0.03)], [0, r + Math.sin(a) * (r - 0.03), wz + Math.cos(a) * (r - 0.03)], 0.003, 4);
    }
  }
  // frame diamond
  const bb = [0, 0.32, -0.05], seat = [0, 0.78, -0.22], head = [0, 0.82, 0.38];
  p.tube('ironDark', bb, seat, 0.016, 6);
  p.tube('ironDark', bb, head, 0.018, 6);
  p.tube('ironDark', seat, head, 0.016, 6);
  p.tube('ironDark', seat, [0, r, -0.55], 0.012, 6);
  p.tube('ironDark', bb, [0, r, -0.55], 0.012, 6);
  p.tube('ironDark', head, [0, r, 0.55], 0.014, 6);
  // saddle, handlebar, basket
  p.box('plasticBlack', 0, 0.82, -0.24, 0.16, 0.06, 0.26);
  p.tube('chrome', [-0.28, 1.0, 0.34], [0.28, 1.0, 0.34], 0.012, 6);
  p.tube('chrome', [0, 0.82, 0.38], [0, 1.0, 0.34], 0.012, 6);
  // wire front basket
  p.box('rust', 0, 0.82, 0.52, 0.34, 0.22, 0.26, { openEnded: true });
  // rear rack
  p.box('ironDark', 0, 0.72, -0.58, 0.16, 0.02, 0.4);
  p.coll(0, 0, withCover ? 0.98 : 0.42, 1.05, 1.55, 'bike');

  if (withCover) {
    // shiny plastic rain poncho draped over bike
    const m = ctx.materials.rainPoncho;
    for (let i = 0; i < 4; i++) {
      const p2 = new Placer(ctx, x, y, z, rotY + i * Math.PI / 2);
      const v = p2.pt(0, 0.95, 0.1);
      ctx.batch.addCloth(m, v[0], v[1], v[2], 1.1, 0.75, rotY + i * Math.PI / 2, { fold: 0.06, curl: 0.02 });
    }
  }
}

// Air conditioner outdoor unit with brackets, fan grille, copper pipe wrap, drain hose
export function addACUnit(ctx, x, y, z, faceAxis, faceDir) {
  // faceAxis: 'z' means mounted on wall perpendicular to Z at z (x is horizontal along wall); unit extends outward by faceDir
  const B = ctx.batch, W = ctx.world;
  const rotY = faceAxis === 'z' ? (faceDir > 0 ? 0 : Math.PI) : (faceDir > 0 ? Math.PI / 2 : -Math.PI / 2);
  const p = new Placer(ctx, x, y, z, rotY);
  // unit center protrudes 0.19m from wall
  const bodyMat = rand() < 0.5 ? 'acBody' : 'acRust';
  p.box(bodyMat, 0, 0, 0.2, 0.78, 0.56, 0.3, { uvScale: 1.2 });
  // fan shroud dark circle + ring + blades on front (+z local)
  p.cyl('plasticBlack', -0.14, 0.08, 0.35, 0.2, 0.2, 0.02, 18, { rx: Math.PI / 2 });
  // fan grille bars
  for (let k = -3; k <= 3; k++) {
    p.box('rust', -0.14 + k * 0.05, 0.08, 0.365, 0.006, 0.4, 0.006);
    p.box('rust', -0.14, 0.28 + k * 0.05, 0.365, 0.4, 0.006, 0.006);
  }
  p.cyl('ironDark', -0.14, 0.25, 0.37, 0.05, 0.05, 0.02, 10, { rx: Math.PI / 2 });
  // louver vents on right side
  for (let k = 0; k < 6; k++) p.box('ironDark', 0.26, 0.12 + k * 0.06, 0.353, 0.2, 0.012, 0.004);
  // angle-iron mounting brackets below
  for (const ox of [-0.3, 0.3]) {
    p.box('rust', ox, -0.035, 0.2, 0.04, 0.04, 0.42);
    p.box('rust', ox, -0.28, 0.02, 0.035, 0.26, 0.035, { rx: 0.75 });
  }
  // wrapped copper pipe bundle going into wall
  p.tube('plasticWhite', [0.36, 0.16, 0.12], [0.48, 0.14, 0.06], 0.028, 8);
  p.tube('plasticWhite', [0.48, 0.14, 0.06], [0.48, 0.02, -0.02], 0.026, 8);
  // drain hose dripping down from bottom-left
  p.tube('plasticWhite', [-0.32, 0.02, 0.18], [-0.35, -0.35, 0.22], 0.008, 6);
  const dp = p.pt(-0.35, -0.37, 0.22);
  const cp = p.pt(0, 0, 0);
  W.addCollider(cp[0] - 0.42, cp[0] + 0.42, y - 0.05, y + 0.58, cp[2] - 0.42, cp[2] + 0.42, 'ac');
  return { dripPos: [dp[0], dp[1], dp[2]], floorBelowY: null };
}

// External security cage (凸式防盗网) outside a window
// Window opening along wall: axis 'x' wall runs along X (window on Z=wallZ), axis 'z' wall runs along Z
export function addSecurityCage(ctx, axis, wallCoord, faceDir, c, yBottom, w, h, opts = {}) {
  const B = ctx.batch, W = ctx.world;
  const proj = opts.proj || 0.46; // how far cage juts out
  const m = opts.mat || 'rust';
  const barR = 0.013;
  // outer rectangle plane at distance proj from wall
  const outCoord = wallCoord + faceDir * proj;
  // corners (c-w/2 .. c+w/2) x (yBottom .. yBottom+h)
  // bottom frame & top frame perimeter
  for (const yy of [yBottom - 0.02, yBottom + h + 0.02]) {
    if (axis === 'x') {
      B.addTube(m, [c - w / 2 - 0.04, yy, wallCoord], [c - w / 2 - 0.04, yy, outCoord], barR * 1.4, 6);
      B.addTube(m, [c + w / 2 + 0.04, yy, wallCoord], [c + w / 2 + 0.04, yy, outCoord], barR * 1.4, 6);
      B.addTube(m, [c - w / 2 - 0.04, yy, outCoord], [c + w / 2 + 0.04, yy, outCoord], barR * 1.4, 6);
    } else {
      B.addTube(m, [wallCoord, yy, c - w / 2 - 0.04], [outCoord, yy, c - w / 2 - 0.04], barR * 1.4, 6);
      B.addTube(m, [wallCoord, yy, c + w / 2 + 0.04], [outCoord, yy, c + w / 2 + 0.04], barR * 1.4, 6);
      B.addTube(m, [outCoord, yy, c - w / 2 - 0.04], [outCoord, yy, c + w / 2 + 0.04], barR * 1.4, 6);
    }
  }
  // vertical bars around outer face & sides
  const nBars = Math.floor(w / 0.12);
  for (let i = 0; i <= nBars; i++) {
    const u = c - w / 2 + (w * i) / nBars;
    if (axis === 'x') B.addTube(m, [u, yBottom - 0.02, outCoord], [u, yBottom + h + 0.02, outCoord], barR, 5);
    else B.addTube(m, [outCoord, yBottom - 0.02, u], [outCoord, yBottom + h + 0.02, u], barR, 5);
  }
  // side bars depth
  for (const sideU of [c - w / 2 - 0.04, c + w / 2 + 0.04]) {
    for (let k = 1; k <= 3; k++) {
      const yy = yBottom + (h * k) / 4;
      if (axis === 'x') B.addTube(m, [sideU, yy, wallCoord], [sideU, yy, outCoord], barR, 5);
      else B.addTube(m, [wallCoord, yy, sideU], [outCoord, yy, sideU], barR, 5);
    }
    // side vertical end bars
    for (let d = 1; d <= 3; d++) {
      const dd = wallCoord + faceDir * (proj * d / 4);
      if (axis === 'x') B.addTube(m, [sideU, yBottom, dd], [sideU, yBottom + h, dd], barR, 5);
      else B.addTube(m, [dd, yBottom, sideU], [dd, yBottom + h, sideU], barR, 5);
    }
  }
  // horizontal cross bars on outer face
  for (const frac of [0.33, 0.67]) {
    const yy = yBottom + h * frac;
    if (axis === 'x') B.addTube(m, [c - w / 2 - 0.04, yy, outCoord], [c + w / 2 + 0.04, yy, outCoord], barR * 1.2, 5);
    else B.addTube(m, [outCoord, yy, c - w / 2 - 0.04], [outCoord, yy, c + w / 2 + 0.04], barR * 1.2, 5);
  }
  // bottom cage floor grid bars
  for (let i = 0; i <= nBars; i += 2) {
    const u = c - w / 2 + (w * i) / nBars;
    if (axis === 'x') B.addTube(m, [u, yBottom - 0.02, wallCoord], [u, yBottom - 0.02, outCoord], barR, 4);
    else B.addTube(m, [wallCoord, yBottom - 0.02, u], [outCoord, yBottom - 0.02, u], barR, 4);
  }

  // rusty iron rain cover / corrugated tin roof on some cages
  if (opts.tinRoof) {
    if (axis === 'x') B.addBox('rust', c, yBottom + h + 0.06, wallCoord + faceDir * (proj / 2 + 0.02), w + 0.2, 0.02, proj + 0.1, { rx: faceDir * -0.1 });
    else B.addBox('rust', wallCoord + faceDir * (proj / 2 + 0.02), yBottom + h + 0.06, c, proj + 0.1, 0.02, w + 0.2, { rz: faceDir * 0.1 });
  }

  // stuff stored inside cage (flower pots, foam boxes, buckets)
  if (opts.stuff) {
    const items = ri(1, 3);
    for (let i = 0; i < items; i++) {
      const u = c + (i - (items - 1) / 2) * (w / (items + 0.5));
      const midD = wallCoord + faceDir * (proj * 0.5);
      const x = axis === 'x' ? u : midD, z = axis === 'x' ? midD : u;
      const kind = ri(0, 2);
      if (kind === 0) {
        // terracotta pot + plant
        B.addCyl('brick', x, yBottom, z, 0.11, 0.08, 0.18, 10);
        for (let l = 0; l < 5; l++) {
          B.addBox('leaf', x + rr(-0.08, 0.08), yBottom + 0.26, z + rr(-0.08, 0.08), 0.12, 0.02, 0.06, { ry: rand() * 3, rz: rr(-0.6, 0.6) });
        }
      } else if (kind === 1) {
        B.addBox('plasticWhite', x, yBottom + 0.1, z, 0.32, 0.2, 0.24, { ry: rr(-0.3, 0.3) });
      } else {
        addPickleJar(ctx, x, yBottom, z);
        // remove tiny collider overlap irrelevant (outside building in cage)
      }
    }
  }
}

// Window interior curtains (rod + 2 panels) on inner face of wall
export function addCurtains(ctx, axis, wallInnerCoord, sideDir, c, yTop, w, h, mat = 'curtain', openFrac = 0.45) {
  const B = ctx.batch;
  const rodCoord = wallInnerCoord + sideDir * 0.12;
  if (axis === 'x') {
    B.addTube('woodMid', [c - w / 2 - 0.22, yTop, rodCoord], [c + w / 2 + 0.22, yTop, rodCoord], 0.012, 6);
  } else {
    B.addTube('woodMid', [rodCoord, yTop, c - w / 2 - 0.22], [rodCoord, yTop, c + w / 2 + 0.22], 0.012, 6);
  }
  const panelW = (w * (1 - openFrac)) / 2;
  if (panelW < 0.06) return;
  for (const s of [-1, 1]) {
    const u = c + s * (w / 2 - panelW / 2 + 0.06);
    const x = axis === 'x' ? u : rodCoord;
    const z = axis === 'x' ? rodCoord : u;
    B.addCloth(mat, x, yTop - 0.02, z, panelW, h, axis === 'x' ? 0 : Math.PI / 2, { fold: 0.045, phase: s, curl: 0.02 });
  }
}

// Exterior downspout pipe running full building height with brackets & elbow at bottom
export function addDownspout(ctx, x, z, faceAxis, faceDir, yTop = 18.3) {
  const B = ctx.batch;
  B.addTube('rust', [x, -0.25, z], [x, yTop, z], 0.055, 8);
  for (let y = 0.6; y < yTop; y += 2.9) {
    B.addCyl('ironDark', x, y, z, 0.062, 0.062, 0.04, 8);
    // bracket back to wall
    const bx = faceAxis === 'x' ? x - faceDir * 0.09 : x;
    const bz = faceAxis === 'z' ? z - faceDir * 0.09 : z;
    B.addTube('ironDark', [x, y, z], [bx, y, bz], 0.01, 4);
  }
  // bottom elbow kicking water outward
  if (faceAxis === 'z') {
    B.addTube('rust', [x, -0.25, z], [x, -0.4, z + faceDir * 0.22], 0.055, 8);
  }
  const outX = faceAxis === 'x' ? x + faceDir * 0.22 : x;
  const outZ = faceAxis === 'z' ? z + faceDir * 0.22 : z;
  return { pos: [outX, -0.2, outZ], splashY: -0.44 };
}
