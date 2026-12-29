import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3(1, 1, 1);

// Bakes static geometry per material into merged meshes to keep draw calls tiny.
export class Batcher {
  constructor(materials, scene) {
    this.materials = materials;
    this.scene = scene;
    this.buckets = new Map(); // material -> geometries[]
    this.uvSeed = 1;
  }

  getMat(m) {
    if (typeof m === 'string') {
      if (!this.materials[m]) throw new Error('Unknown material key: ' + m);
      return this.materials[m];
    }
    return m;
  }

  bucket(matObj) {
    let arr = this.buckets.get(matObj);
    if (!arr) { arr = []; this.buckets.set(matObj, arr); }
    return arr;
  }

  addGeometry(mat, geometry) {
    this.bucket(this.getMat(mat)).push(geometry);
  }

  nextRand() {
    this.uvSeed = (this.uvSeed * 1664525 + 1013904223) >>> 0;
    return this.uvSeed / 4294967296;
  }

  // World-space UV box: seamless textures across adjacent segments
  addBox(mat, cx, cy, cz, w, h, d, opts = {}) {
    if (w <= 0.0005 || h <= 0.0005 || d <= 0.0005) return;
    if (typeof window !== 'undefined' && window.__recordGeoAudit) {
      const key = typeof mat === 'string' ? mat : (Object.keys(this.materials).find(k => this.materials[k] === mat) || 'customMat');
      (window.__auditBoxes || (window.__auditBoxes = [])).push({ cx, cy, cz, w, h, d, ry: opts.ry || 0, rx: opts.rx || 0, rz: opts.rz || 0, mat: key });
    }
    const m = this.getMat(mat);
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    const posA = g.attributes.position;
    const normA = g.attributes.normal;
    const s = opts.uvScale ?? 0.5;
    const ou = opts.uvOffset ? opts.uvOffset[0] : (opts.worldUV !== false ? 0 : Math.floor(this.nextRand() * 7) * 0.137);
    const ov = opts.uvOffset ? opts.uvOffset[1] : (opts.worldUV !== false ? 0 : Math.floor(this.nextRand() * 7) * 0.173);

    for (let i = 0; i < posA.count; i++) {
      const lx = posA.getX(i), ly = posA.getY(i), lz = posA.getZ(i);
      const nx = Math.abs(normA.getX(i)), ny = Math.abs(normA.getY(i));
      let u, v;
      if (opts.worldUV !== false) {
        // use local axis projection offset by world center so adjacent pieces align continuously
        if (ny > 0.5) { u = (cx + lx) * s + ou; v = (cz + lz) * s + ov; }
        else if (nx > 0.5) { u = (cz + lz) * s + ou; v = (cy + ly) * s + ov; }
        else { u = (cx + lx) * s + ou; v = (cy + ly) * s + ov; }
      } else {
        // face-proportional local UV
        if (ny > 0.5) { u = lx * s + ou; v = lz * s + ov; }
        else if (nx > 0.5) { u = lz * s + ou; v = ly * s + ov; }
        else { u = lx * s + ou; v = ly * s + ov; }
      }
      uv.setXY(i, u, v);
    }

    if (opts.rx || opts.ry || opts.rz) {
      _e.set(opts.rx || 0, opts.ry || 0, opts.rz || 0, 'YXZ');
      _q.setFromEuler(_e);
    } else {
      _q.identity();
    }
    _pos.set(cx, cy, cz);
    _m4.compose(_pos, _q, _scl);
    g.applyMatrix4(_m4);
    this.bucket(m).push(g);
  }

  // Box defined by bottom Y center of base and bounds (minX..maxX etc)
  addBoxBounds(mat, minX, maxX, minY, maxY, minZ, maxZ, opts = {}) {
    this.addBox(mat, (minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2, maxX - minX, maxY - minY, maxZ - minZ, opts);
  }

  // Colored vertex-tinted box? Not needed; use addCyl & addQuad for extras
  addCyl(mat, cx, cy, cz, rTop, rBot, h, seg = 10, opts = {}) {
    const m = this.getMat(mat);
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, opts.openEnded || false);
    const uv = g.attributes.uv;
    const s = opts.uvScale ?? 0.5;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * (Math.PI * (rTop + rBot)) * s * 2, uv.getY(i) * h * s);
    }
    if (opts.rx || opts.ry || opts.rz) {
      _e.set(opts.rx || 0, opts.ry || 0, opts.rz || 0, 'YXZ');
      _q.setFromEuler(_e);
    } else _q.identity();
    _pos.set(cx, cy, cz);
    _m4.compose(_pos, _q, _scl);
    g.applyMatrix4(_m4);
    this.bucket(m).push(g);
  }

  // Cylinder between two 3D points (pipes, rails, wires, branches, poles)
  addTube(mat, p1, p2, r, seg = 8, opts = {}) {
    const v1 = new THREE.Vector3(p1[0], p1[1], p1[2]);
    const v2 = new THREE.Vector3(p2[0], p2[1], p2[2]);
    const dir = v2.clone().sub(v1);
    const len = dir.length();
    if (len < 0.0005) return;
    const m = this.getMat(mat);
    const g = new THREE.CylinderGeometry(r, r, len, seg, 1, false);
    const uv = g.attributes.uv;
    const s = opts.uvScale ?? 1;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * 2 * Math.PI * r * s, uv.getY(i) * len * s);
    }
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    _m4.compose(v1.add(v2).multiplyScalar(0.5), q, _scl);
    g.applyMatrix4(_m4);
    this.bucket(m).push(g);
  }

  // Quad specified by 4 corners in CCW order viewed from normal side; uv corners optional
  addQuad(mat, p0, p1, p2, p3, uv0 = [0, 0], uv1 = [1, 0], uv2 = [1, 1], uv3 = [0, 1]) {
    const m = this.getMat(mat);
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array([
      ...p0, ...p1, ...p2,
      ...p0, ...p2, ...p3
    ]);
    const uvs = new Float32Array([
      ...uv0, ...uv1, ...uv2,
      ...uv0, ...uv2, ...uv3
    ]);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.computeVertexNormals();
    this.bucket(m).push(g);
  }

  // Curved cloth quad (for hanging laundry, curtains) with vertex displacement
  addCloth(mat, cx, topY, cz, w, h, rotY, opts = {}) {
    const m = this.getMat(mat);
    const g = new THREE.PlaneGeometry(w, h, 6, 8);
    const pos = g.attributes.position;
    const fold = opts.fold ?? 0.035;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      const down = (h / 2 - y) / h; // 0 at top, 1 at bottom
      const z = Math.sin((x / w) * Math.PI * 4 + (opts.phase || 0)) * fold * (0.25 + down) - down * down * (opts.curl ?? 0.05);
      pos.setZ(i, z);
    }
    g.computeVertexNormals();
    _e.set(opts.tilt || 0, rotY || 0, 0, 'YXZ');
    _q.setFromEuler(_e);
    _pos.set(cx, topY - h / 2, cz);
    _m4.compose(_pos, _q, _scl);
    g.applyMatrix4(_m4);
    this.bucket(m).push(g);
  }

  flush(opts = {}) {
    const meshes = [];
    for (const [mat, rawGeos] of this.buckets.entries()) {
      if (!rawGeos.length) continue;
      const geos = [];
      for (const g0 of rawGeos) {
        const g = sanitizeGeometry(g0.index ? g0.toNonIndexed() : g0);
        geos.push(g);
      }
      const merged = mergeGeometries(geos, false);
      if (!merged) throw new Error('mergeGeometries failed for material');
      for (const g of geos) g.dispose();
      for (const g of rawGeos) g.dispose();
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mat);
      const isTransparent = !!mat.transparent;
      const isDecal = mat.userData && mat.userData.decal;
      mesh.castShadow = !isTransparent && !isDecal && (opts.castShadow !== false);
      mesh.receiveShadow = !isDecal && (opts.receiveShadow !== false);
      if (isDecal) mesh.renderOrder = 2;
      this.scene.add(mesh);
      meshes.push(mesh);
    }
    this.buckets.clear();
    return meshes;
  }
}

// Decal materials factory
export function makeDecalMats(T) {
  const mk = (map, opacity = 1) => {
    const m = new THREE.MeshStandardMaterial({
      map, transparent: true, opacity, depthWrite: false,
      roughness: 0.32, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    });
    m.userData.decal = true;
    return m;
  };
  return {
    leak: mk(T.leakDecal, 0.95),
    stain: mk(T.stainDecal, 0.88),
    mold: mk(T.moldDecal, 0.92),
    ads: (() => {
      const m = new THREE.MeshStandardMaterial({
        map: T.adsAtlas, transparent: true, alphaTest: 0.35, roughness: 0.62, metalness: 0.0,
        polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3
      });
      m.userData.decal = true;
      return m;
    })()
  };
}

// Helper to place an ad flyer quad on a wall face
// face: { axis: 'x'|'z', coord: number (wall face plane), dir: +1|-1 (outward normal), u: position along wall }
export function addAdSticker(batcher, decalMats, face, u, y, w = 0.18, h = 0.24, rotJitter = 0) {
  const col = Math.floor(Math.random() * 8);
  const row = Math.floor(Math.random() * 8);
  const eps = 0.0008;
  const u0 = col / 8 + eps, u1 = (col + 1) / 8 - eps;
  const v0 = 1 - (row + 1) / 8 + eps, v1 = 1 - row / 8 - eps;
  // slightly random rotate by swapping/skewing corners a bit
  const skew = (Math.random() - 0.5) * rotJitter;
  const hw = w / 2, hh = h / 2;
  const c = Math.cos(skew), s = Math.sin(skew);
  const corners = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y2]) => [x * c - y2 * s, x * s + y2 * c]);
  const off = 0.004 + Math.random() * 0.004;
  let pts;
  if (face.axis === 'z') {
    const z = face.coord + face.dir * off;
    pts = corners.map(([dx, dy]) => [u + dx, y + dy, z]);
  } else {
    const x = face.coord + face.dir * off;
    pts = corners.map(([dx, dy]) => [x, y + dy, u + dx]);
  }
  emitOrientedQuad(batcher, decalMats.ads, pts, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], faceNormal(face));
}

function faceNormal(face) {
  return face.axis === 'z' ? [0, 0, face.dir] : [face.dir, 0, 0];
}

function emitOrientedQuad(batcher, mat, pts, uvs, nExpected) {
  const ux = pts[1][0] - pts[0][0], uy = pts[1][1] - pts[0][1], uz = pts[1][2] - pts[0][2];
  const vx = pts[2][0] - pts[0][0], vy = pts[2][1] - pts[0][1], vz = pts[2][2] - pts[0][2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  if (nx * nExpected[0] + ny * nExpected[1] + nz * nExpected[2] < 0) {
    batcher.addQuad(mat, pts[0], pts[3], pts[2], pts[1], uvs[0], uvs[3], uvs[2], uvs[1]);
  } else {
    batcher.addQuad(mat, pts[0], pts[1], pts[2], pts[3], uvs[0], uvs[1], uvs[2], uvs[3]);
  }
}

// Wall decal (leak streak / stain / mold) on wall face, u center along wall, y bottom of decal
export function addWallDecal(batcher, mat, face, u, yBottom, w, h, flip = false) {
  const off = 0.006;
  let pts;
  if (face.axis === 'z') {
    const z = face.coord + face.dir * off;
    pts = [[u - w / 2, yBottom, z], [u + w / 2, yBottom, z], [u + w / 2, yBottom + h, z], [u - w / 2, yBottom + h, z]];
  } else {
    const x = face.coord + face.dir * off;
    pts = [[x, yBottom, u - w / 2], [x, yBottom, u + w / 2], [x, yBottom + h, u + w / 2], [x, yBottom + h, u - w / 2]];
  }
  emitOrientedQuad(batcher, mat, pts, flip ? [[1, 0], [0, 0], [0, 1], [1, 1]] : [[0, 0], [1, 0], [1, 1], [0, 1]], faceNormal(face));
}

// Spatial hash for AABB colliders & walkable floor rectangles (XZ grid)
export class SpatialWorld {
  constructor(cellSize = 4) {
    this.cell = cellSize;
    this.colGrid = new Map();
    this.flrGrid = new Map();
    this.colliders = [];
    this.floors = [];
  }

  key(ix, iz) { return ix + ',' + iz; }

  insertIntoGrid(grid, item, minX, maxX, minZ, maxZ) {
    const c = this.cell;
    const ix0 = Math.floor(minX / c), ix1 = Math.floor(maxX / c);
    const iz0 = Math.floor(minZ / c), iz1 = Math.floor(maxZ / c);
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iz = iz0; iz <= iz1; iz++) {
        const k = this.key(ix, iz);
        let arr = grid.get(k);
        if (!arr) { arr = []; grid.set(k, arr); }
        arr.push(item);
      }
    }
  }

  addCollider(minX, maxX, minY, maxY, minZ, maxZ, tag = '') {
    const c = { minX, maxX, minY, maxY, minZ, maxZ, tag, enabled: true };
    this.colliders.push(c);
    this.insertIntoGrid(this.colGrid, c, minX, maxX, minZ, maxZ);
    return c;
  }

  addFloor(minX, maxX, y, minZ, maxZ, surface = 'cement') {
    const f = { minX, maxX, minZ, maxZ, y, surface, enabled: true };
    this.floors.push(f);
    this.insertIntoGrid(this.flrGrid, f, minX, maxX, minZ, maxZ);
    return f;
  }

  queryGrid(grid, x, z, radius) {
    const c = this.cell;
    const ix0 = Math.floor((x - radius) / c), ix1 = Math.floor((x + radius) / c);
    const iz0 = Math.floor((z - radius) / c), iz1 = Math.floor((z + radius) / c);
    const out = [];
    const seen = new Set();
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iz = iz0; iz <= iz1; iz++) {
        const arr = grid.get(this.key(ix, iz));
        if (!arr) continue;
        for (const item of arr) {
          if (!seen.has(item)) { seen.add(item); out.push(item); }
        }
      }
    }
    return out;
  }

  // Ground height under circle (x,z,r) given feetY and max step height
  groundAt(x, z, r, feetY, stepH) {
    const cands = this.queryGrid(this.flrGrid, x, z, r);
    let best = -1000, surf = 'cement';
    for (const f of cands) {
      if (f.enabled === false) continue;
      // circle vs AABB overlap (use inner radius so narrow edges work predictably)
      const rr = r * 0.78;
      const cx = Math.max(f.minX, Math.min(x, f.maxX));
      const cz = Math.max(f.minZ, Math.min(z, f.maxZ));
      const dx = x - cx, dz = z - cz;
      if (dx * dx + dz * dz <= rr * rr && f.y <= feetY + stepH) {
        if (f.y > best) { best = f.y; surf = f.surface; }
      }
    }
    return { y: best, surface: surf };
  }
}

// Wall with rectangular openings along axis ('x' = runs along X at z=fixed; 'z' = runs along Z at x=fixed)
// openings: { c: center along wall (world coord), w, b: bottom rel to y0, h, sillMat, frameMat, frame: bool, glass: bool, bars: bool, curtain: bool }
export function buildWall(ctx, opts) {
  const {
    axis, fixed, a, b, y0, h, thick = 0.2,
    mat = 'plaster', dadoMat = null, dadoH = 1.15, trimMat = 'dadoTrim', skirtMat = null,
    openings = [], collider = true, wallFaces = null
  } = opts;

  const B = ctx.batch;
  const W = ctx.world;
  const lo = Math.min(a, b), hi = Math.max(a, b);
  const dH = dadoMat ? Math.min(dadoH, h) : 0;

  function placeBox(m, s0, s1, yy0, yy1, extraThick = 0, shiftOut = 0) {
    if (s1 - s0 < 0.001 || yy1 - yy0 < 0.001) return;
    const t = thick + extraThick;
    if (axis === 'x') B.addBoxBounds(m, s0, s1, yy0, yy1, fixed - t / 2, fixed + t / 2);
    else B.addBoxBounds(m, fixed - t / 2, fixed + t / 2, yy0, yy1, s0, s1);
  }

  function placeSegment(s0, s1, yy0, yy1, mUpper, mDado) {
    if (s1 - s0 < 0.001 || yy1 - yy0 < 0.001) return;
    const dadoTopAbs = y0 + dH;
    // The exact boundary between dado band and upper paint inside [yy0, yy1]:
    // never extend upper band below yy0 (this previously created phantom wall panels hanging inside doorways!)
    let splitY = yy0;
    if (mDado && dH > 0) {
      splitY = Math.min(yy1, Math.max(yy0, dadoTopAbs));
    }
    if (mDado && dH > 0 && splitY > yy0 + 0.0005) {
      placeBox(mDado, s0, s1, yy0, splitY);
    }
    if (yy1 > splitY + 0.0005) {
      placeBox(mUpper, s0, s1, splitY, yy1);
    }
    // Only draw dado top trim line where the dado height falls strictly inside this segment
    if (mDado && dH > 0 && dadoTopAbs > yy0 + 0.005 && dadoTopAbs < yy1 - 0.005) {
      placeBox(trimMat, s0, s1, dadoTopAbs - 0.012, dadoTopAbs + 0.012, 0.012);
    }
    if (skirtMat && yy0 <= y0 + 0.01) {
      placeBox(skirtMat, s0, s1, y0, Math.min(yy1, y0 + 0.12), 0.018);
    }
  }

  const sorted = openings.slice().sort((p, q) => p.c - q.c);
  let cur = lo;
  const addColl = (s0, s1, yy0, yy1) => {
    if (!collider || s1 - s0 < 0.005 || yy1 - yy0 < 0.005) return;
    if (axis === 'x') W.addCollider(s0, s1, yy0, yy1, fixed - thick / 2, fixed + thick / 2, 'wall');
    else W.addCollider(fixed - thick / 2, fixed + thick / 2, yy0, yy1, s0, s1, 'wall');
  };

  const solidRanges = [];
  for (const o of sorted) {
    const os = Math.max(lo, o.c - o.w / 2), oe = Math.min(hi, o.c + o.w / 2);
    if (os > cur + 0.002) {
      placeSegment(cur, os, y0, y0 + h, mat, dadoMat);
      solidRanges.push([cur, os]);
      addColl(cur, os, y0, y0 + h);
    }
    const ob = y0 + (o.b || 0), ot = ob + o.h;
    if (ob > y0 + 0.002) {
      placeSegment(os, oe, y0, ob, mat, dadoMat);
      addColl(os, oe, y0, ob);
    }
    if (ot < y0 + h - 0.002) {
      placeSegment(os, oe, ot, y0 + h, mat, dadoMat);
      addColl(os, oe, ot, y0 + h);
    }
    if (o.frame !== false) {
      const fm = o.frameMat || (o.isWindow ? (o.frameAlu ? 'aluBlue' : 'ironGreen') : 'woodFrame');
      const fw = o.frameW || (o.isWindow ? 0.055 : 0.075);
      const fd = thick + 0.035;
      // left/right jamb frames
      for (const edge of [os, oe]) {
        const fc = edge === os ? os + fw / 2 : oe - fw / 2;
        if (axis === 'x') B.addBox(fm, fc, (ob + ot) / 2, fixed, fw, ot - ob, fd, { worldUV: false });
        else B.addBox(fm, fixed, (ob + ot) / 2, fc, fd, ot - ob, fw, { worldUV: false });
      }
      // top frame bar
      if (axis === 'x') B.addBox(fm, (os + oe) / 2, ot - fw / 2, fixed, oe - os, fw, fd, { worldUV: false });
      else B.addBox(fm, fixed, ot - fw / 2, (os + oe) / 2, fd, fw, oe - os, { worldUV: false });
      // window sill boards (concrete inside, sloped drip outside)
      if (o.isWindow) {
        if (axis === 'x') {
          B.addBox('concrete', (os + oe) / 2, ob - 0.015, fixed, oe - os + 0.14, 0.045, thick + 0.14, { worldUV: false });
        } else {
          B.addBox('concrete', fixed, ob - 0.015, (os + oe) / 2, thick + 0.14, 0.045, oe - os + 0.14, { worldUV: false });
        }
      } else if ((o.b || 0) <= 0.03) {
        // door threshold stone / metal strip
        if (axis === 'x') B.addBox('concrete', (os + oe) / 2, y0 + 0.012, fixed, oe - os, 0.024, thick + 0.04, { worldUV: false });
        else B.addBox('concrete', fixed, y0 + 0.012, (os + oe) / 2, thick + 0.04, 0.024, oe - os, { worldUV: false });
        if (axis === 'x') W.addFloor(os, oe, y0 + 0.024, fixed - thick / 2, fixed + thick / 2, 'tile');
        else W.addFloor(fixed - thick / 2, fixed + thick / 2, y0 + 0.024, os, oe, 'tile');
      }
    }
    cur = Math.max(cur, oe);
  }
  if (hi > cur + 0.002) {
    placeSegment(cur, hi, y0, y0 + h, mat, dadoMat);
    solidRanges.push([cur, hi]);
    addColl(cur, hi, y0, y0 + h);
  }

  if (wallFaces) {
    // wallFaces: function(faceA, faceB) callback to decorate faces (ads, leaks, couplets)
    // faceA/faceB correspond to axis faces: for axis='x', face at fixed+thick/2 (dir +1) and fixed-thick/2 (dir -1)
    // For axis='z', face at fixed+thick/2 (dir +1) and fixed-thick/2 (dir -1)
    // solidRanges only contains full-height segments; window sills handled separately by caller
    const faces = [
      { axis: axis === 'x' ? 'z' : 'x', coord: fixed + (axis === 'x' ? thick / 2 : thick / 2), dir: 1 },
      { axis: axis === 'x' ? 'z' : 'x', coord: fixed - thick / 2, dir: -1 }
    ];
    if (axis === 'x') {
      faces[0] = { axis: 'z', coord: fixed + thick / 2, dir: 1 };
      faces[1] = { axis: 'z', coord: fixed - thick / 2, dir: -1 };
    } else {
      faces[0] = { axis: 'x', coord: fixed + thick / 2, dir: 1 };
      faces[1] = { axis: 'x', coord: fixed - thick / 2, dir: -1 };
    }
    wallFaces(faces, solidRanges, openings);
  }

  return { faces: [
    axis === 'x' ? { axis: 'z', coord: fixed + thick / 2, dir: 1 } : { axis: 'x', coord: fixed + thick / 2, dir: 1 },
    axis === 'x' ? { axis: 'z', coord: fixed - thick / 2, dir: -1 } : { axis: 'x', coord: fixed - thick / 2, dir: -1 }
  ] };
}

// Thin interior wall cladding (tile / paint liner) on one side of a wall, offset to avoid z-fighting
export function addWallLining(batcher, mat, axis, fixed, sideDir, a, b, y0, h, openings = [], thick = 0.014) {
  const lo = Math.min(a, b), hi = Math.max(a, b);
  const center = fixed + sideDir * thick * 0.7;
  const t = thick;
  const box = (s0, s1, yy0, yy1) => {
    if (s1 - s0 < 0.003 || yy1 - yy0 < 0.003) return;
    if (axis === 'x') batcher.addBoxBounds(mat, s0, s1, yy0, yy1, center - t / 2, center + t / 2);
    else batcher.addBoxBounds(mat, center - t / 2, center + t / 2, yy0, yy1, s0, s1);
  };
  const sorted = openings.slice().sort((p, q) => p.c - q.c);
  let cur = lo;
  for (const o of sorted) {
    const os = Math.max(lo, o.c - o.w / 2), oe = Math.min(hi, o.c + o.w / 2);
    if (os > cur) box(cur, os, y0, y0 + h);
    const ob = y0 + (o.b || 0), ot = ob + o.h;
    if (ob > y0) box(os, oe, y0, ob);
    if (ot < y0 + h) box(os, oe, ot, y0 + h);
    cur = Math.max(cur, oe);
  }
  if (hi > cur) box(cur, hi, y0, y0 + h);
}

// Remove degenerate/zero-area triangles and guarantee finite, unit-length non-zero normals.
// Eliminates normalize(vec3(0)) NaN pixels in fragment shaders (a root cause of bloom NaN black rectangles).
export function sanitizeGeometry(g) {
  const pos = g.attributes.position;
  if (!g.attributes.normal) g.computeVertexNormals();
  let nrm = g.attributes.normal;
  const uv = g.attributes.uv;

  const positions = [];
  const normals = [];
  const uvs = [];
  const ax = new THREE.Vector3(), bx = new THREE.Vector3(), cx = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3(), fn = new THREE.Vector3();
  const nv = new THREE.Vector3();

  for (let i = 0; i + 2 < pos.count; i += 3) {
    const ix0 = i, ix1 = i + 1, ix2 = i + 2;
    ax.fromBufferAttribute(pos, ix0); bx.fromBufferAttribute(pos, ix1); cx.fromBufferAttribute(pos, ix2);
    ab.subVectors(bx, ax); ac.subVectors(cx, ax); fn.crossVectors(ab, ac);
    const len2 = fn.lengthSq();
    if (!Number.isFinite(len2) || len2 < 1e-12) continue; // drop zero-area / NaN triangles entirely
    fn.multiplyScalar(1 / Math.sqrt(len2));

    const triIdx = [ix0, ix1, ix2];
    for (const vi of triIdx) {
      positions.push(pos.getX(vi), pos.getY(vi), pos.getZ(vi));
      nv.fromBufferAttribute(nrm, vi);
      let nl2 = nv.lengthSq();
      if (!Number.isFinite(nl2) || nl2 < 0.25 || nv.dot(fn) < 0.05) {
        nv.copy(fn);
      } else {
        nv.multiplyScalar(1 / Math.sqrt(nl2));
      }
      normals.push(nv.x, nv.y, nv.z);
      if (uv) uvs.push(uv.getX(vi), uv.getY(vi)); else uvs.push(0, 0);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return out;
}
