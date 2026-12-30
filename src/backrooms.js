import { finishSurface } from './wetNight.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildWall } from './builder.js';
import { createDoor } from './doors.js';
import { getTex } from './entityModel.js';
import { createHideCabinet } from './hideCabinets.js';
import { passablePoint } from './entityNav.js';
import { makeRng } from './constants3.js';

// "不存在的楼层" 与 "不存在的房间" 位于楼内突然出现/消失的门后。
// 异空间本体永久建在不占楼内任何空间的地下深度 BASE_Y = -60（雨线 y < -0.46 不渲染，主楼地面 y=-0.45 远高于此处），
// 主楼墙面上平时没有门；全黑/灵异事件中墙面上突然长出一扇门（本不该存在的门牌/楼层号），找到电池退出全黑且无遗留钥匙时门消失恢复原墙。
export function buildBackrooms(ctx) {
  const B = ctx.batch, W = ctx.world, mgr = ctx.interact;
  const rng = makeRng((ctx.gameSeed || 20261225) ^ 0x55aa7711);
  ctx.hideCabinets3 = ctx.hideCabinets3 || [];
  ctx.backroomsRooms = [];

  const FLOOR_Y = -60, CEIL_H = 2.85, CEIL_Y = FLOOR_Y + CEIL_H; // -57.15
  const WALL_T = 0.2, HALF_WALL = WALL_T / 2;

  const brWallMat = new THREE.MeshStandardMaterial({ map: getTex(ctx, 'wallpaper_decrepit'), color: 0xc4a95c, roughness: 0.89, metalness: 0, emissive: 0x000000 });
  const brPanelMat = new THREE.MeshStandardMaterial({ map: getTex(ctx, 'wallpaper_decrepit', 0.58, 1.14), color: 0xa48c4a, roughness: 0.9, metalness: 0, emissive: 0x000000 });
  const brCarpetMat = new THREE.MeshStandardMaterial({ map: getTex(ctx, 'carpet_dirty'), color: 0xb5a26f, roughness: 0.96, metalness: 0, emissive: 0x000000 });
  const brCeilMat = new THREE.MeshStandardMaterial({ map: getTex(ctx, 'ceiling_interior'), color: 0xcabd92, roughness: 0.92, metalness: 0, emissive: 0x000000 });
  for (const mat of [brWallMat, brPanelMat, brCeilMat]) finishSurface(mat, 'wall');
  finishSurface(brCarpetMat, 'fibre');
  // Pure non-emissive unlit black void backing behind open portal doorway (never brightened into a visible wall by flashlight)
  const darkRecessMat = new THREE.MeshBasicMaterial({ color: 0x020202 });

  const stickyMat = new THREE.MeshStandardMaterial({
    map: (() => {
      const c = document.createElement('canvas'); c.width = 64; c.height = 64;
      const x = c.getContext('2d');
      x.fillStyle = '#e8cf54'; x.fillRect(0, 0, 64, 64);
      x.fillStyle = '#2c2618'; x.fillRect(10, 16, 44, 3); x.fillRect(10, 28, 38, 3); x.fillRect(10, 40, 42, 3);
      x.fillStyle = '#b52018'; x.fillRect(10, 50, 20, 5);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })(), roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, emissive: 0x000000
  });

  function makeTextPlate(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = Math.round(256 * (h / w));
    const x = c.getContext('2d');
    draw(x, c.width, c.height);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  function makePlateMesh(text, style = 'room', w = 0.32, h = 0.21) {
    let tex;
    if (style === 'floor') {
      tex = makeTextPlate(w, h, (x, cw, ch) => {
        x.fillStyle = '#1f3a2c'; x.fillRect(0, 0, cw, ch);
        x.strokeStyle = '#cfc6ae'; x.lineWidth = 8; x.strokeRect(7, 7, cw - 14, ch - 14);
        x.fillStyle = '#e6decb'; x.font = `bold ${Math.round(ch * 0.58)}px serif`;
        x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(text, cw / 2, ch * 0.53);
      });
    } else if (style === 'exit') {
      tex = makeTextPlate(w, h, (x, cw, ch) => {
        x.fillStyle = '#1b1d1c'; x.fillRect(0, 0, cw, ch);
        x.strokeStyle = '#d8d2c2'; x.lineWidth = 6; x.strokeRect(6, 6, cw - 12, ch - 12);
        x.fillStyle = '#e8e2d2'; x.font = `bold ${Math.round(ch * 0.44)}px sans-serif`;
        x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(text, cw / 2, ch * 0.52);
      });
    } else {
      tex = makeTextPlate(w, h, (x, cw, ch) => {
        x.fillStyle = '#ded8c6'; x.fillRect(0, 0, cw, ch);
        x.strokeStyle = '#263b53'; x.lineWidth = 8; x.strokeRect(7, 7, cw - 14, ch - 14);
        x.fillStyle = '#1b2a3d'; x.font = `bold ${Math.round(ch * 0.58)}px serif`;
        x.textAlign = 'center'; x.textBaseline = 'middle';
        x.fillText(text, cw / 2, ch * 0.53);
      });
    }
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62, metalness: 0.08, emissive: 0x000000 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.userData.plateMat = mat;
    return mesh;
  }

  function makeTable(cx, floorY, cz, w = 0.62, d = 0.5, h = 0.76, label = '旧木桌') {
    B.addBox('woodDark', cx, floorY + h - 0.02, cz, w, 0.04, d);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      B.addBox('woodDark', cx + sx * (w / 2 - 0.045), floorY + (h - 0.04) / 2, cz + sz * (d / 2 - 0.045), 0.045, h - 0.04, 0.045);
    }
    W.addCollider(cx - w / 2, cx + w / 2, floorY, floorY + h, cz - d / 2, cz + d / 2, 'brtable');

    const anchor = new THREE.Group();
    anchor.position.set(cx, floorY + h, cz);
    ctx.scene.add(anchor);
    const slotObj = {
      parent: anchor, localPos: new THREE.Vector3(0, 0.004, 0),
      isRevealed: () => true, containerDesc: label,
      attachSticky: () => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(0.11, 0.1), stickyMat);
        m.rotation.x = -Math.PI / 2; m.rotation.z = 0.15;
        m.position.set(0.15, 0.003, 0.06);
        m.userData.isStickyNote = true;
        anchor.add(m);
        return m;
      }
    };
    return { group: null, anchor, slotObj, cx, cz, y: floorY + h, label, w, d };
  }

  // ---------------- 1. Room definitions (13 non-overlapping rectangles sharing wall centerlines) ----------------
  const roomDefs = [
    { id: 'br_f_vest', name: '楼层门厅', wing: 'floor', x0: -21, x1: -15, z0: -2, z1: 2, hub: [-18.0, 0] },
    { id: 'br_f_corr', name: '多出来的主走廊', wing: 'floor', x0: -15, x1: 13, z0: -2, z1: 2, hub: [-1.0, 0] },
    { id: 'br_f_n1', name: '北一旧客厅', wing: 'floor', x0: -15, x1: -6, z0: -10, z1: -2, hub: [-10.5, -6.0] },
    { id: 'br_f_n2', name: '北二积灰屋', wing: 'floor', x0: -6, x1: 3, z0: -10, z1: -2, hub: [-1.5, -6.0] },
    { id: 'br_f_n3', name: '北三西晒屋', wing: 'floor', x0: 3, x1: 13, z0: -10, z1: -2, hub: [8.0, -6.0] },
    { id: 'br_f_s1', name: '南一白炽厅', wing: 'floor', x0: -15, x1: -6, z0: 2, z1: 10, hub: [-10.5, 6.0] },
    { id: 'br_f_s2', name: '南二空房', wing: 'floor', x0: -6, x1: 3, z0: 2, z1: 10, hub: [-1.5, 6.0] },
    { id: 'br_f_s3', name: '南三潮湿间', wing: 'floor', x0: 3, x1: 13, z0: 2, z1: 10, hub: [8.0, 6.0] },
    { id: 'br_r_corr', name: '异房前室走廊', wing: 'room', x0: 13, x1: 17, z0: -10, z1: 10, hub: [15.6, 0] },
    { id: 'br_r_e1', name: '多出来的红漆屋', wing: 'room', x0: 17, x1: 27, z0: -10, z1: -3.5, hub: [22.0, -6.75] },
    { id: 'br_r_e2', name: '相框走廊屋', wing: 'room', x0: 17, x1: 27, z0: -3.5, z1: 3.5, hub: [22.0, 0] },
    { id: 'br_r_e3', name: '纸箱与旧床间', wing: 'room', x0: 17, x1: 27, z0: 3.5, z1: 10, hub: [22.5, 6.75] },
    { id: 'br_r_secret', name: '夹墙密室', wing: 'room', x0: 13, x1: 21, z0: 10, z1: 16, hub: [18.2, 13.4], isSecretBr: true }
  ];
  const roomMap = new Map();
  for (const d of roomDefs) {
    const r = {
      ...d,
      floorY: FLOOR_Y, h: CEIL_H, isBackrooms: true, aptIndex: -1, isMezz: false, isSecret: false,
      zoneLabel: (d.wing === 'floor' ? '不存在的楼层 · ' : '不存在的房间 · ') + d.name,
      _worldBounds: {
        minX: d.x0 + HALF_WALL + 0.005, maxX: d.x1 - HALF_WALL - 0.005,
        minZ: d.z0 + HALF_WALL + 0.005, maxZ: d.z1 - HALF_WALL - 0.005
      },
      _navKey: 'brm:' + d.id + ':' + FLOOR_Y.toFixed(2),
      _doorApproachPts: []
    };
    roomMap.set(r.id, r);
    ctx.backroomsRooms.push(r);
  }

  // Doorways (open archways without locked leaves inside backrooms so player never gets trapped inside)
  const ARCH_OPTS = { frame: true, frameMat: 'woodFrame', b: 0 };
  const OPENING_LINES = {
    'z|-15': [{ c: 0, w: 3.0, h: 2.42, ...ARCH_OPTS }],
    'z|13': [
      { c: -6, w: 1.6, h: 2.32, ...ARCH_OPTS },
      { c: 0, w: 3.0, h: 2.42, ...ARCH_OPTS },
      { c: 6, w: 1.6, h: 2.32, ...ARCH_OPTS }
    ],
    'z|17': [
      { c: -6.75, w: 1.5, h: 2.32, ...ARCH_OPTS },
      { c: 0, w: 1.5, h: 2.32, ...ARCH_OPTS },
      { c: 6.75, w: 1.5, h: 2.32, ...ARCH_OPTS }
    ],
    'x|-2': [
      { c: -11, w: 1.6, h: 2.32, ...ARCH_OPTS },
      { c: -2, w: 1.6, h: 2.32, ...ARCH_OPTS },
      { c: 7, w: 1.6, h: 2.32, ...ARCH_OPTS }
    ],
    'x|2': [
      { c: -11, w: 1.6, h: 2.32, ...ARCH_OPTS },
      { c: -2, w: 1.6, h: 2.32, ...ARCH_OPTS },
      { c: 7, w: 1.6, h: 2.32, ...ARCH_OPTS }
    ],
    'x|-3.5': [{ c: 22, w: 1.6, h: 2.32, ...ARCH_OPTS }],
    'x|3.5': [{ c: 22, w: 1.6, h: 2.32, ...ARCH_OPTS }],
    'x|10': [{ c: 15, w: 1.15, h: 2.28, b: 0, frame: false }]
  };

  // Interval-union wall builder: each unique line built as contiguous runs -> zero duplicate/overlapping walls
  {
    const lineIntervals = new Map(); // key -> [{lo, hi}]
    const pushSide = (axis, fixed, lo, hi) => {
      const key = axis + '|' + fixed;
      if (!lineIntervals.has(key)) lineIntervals.set(key, []);
      lineIntervals.get(key).push([Math.min(lo, hi), Math.max(lo, hi)]);
    };
    for (const r of roomDefs) {
      pushSide('z', r.x0, r.z0, r.z1);
      pushSide('z', r.x1, r.z0, r.z1);
      pushSide('x', r.z0, r.x0, r.x1);
      pushSide('x', r.z1, r.x0, r.x1);
    }
    for (const [key, intervals] of lineIntervals) {
      const [axisStr, fixedStr] = key.split('|');
      const axis = axisStr, fixed = Number(fixedStr);
      intervals.sort((a, b) => a[0] - b[0]);
      const runs = [];
      for (const [lo, hi] of intervals) {
        const last = runs[runs.length - 1];
        if (last && lo <= last[1] + 1e-4) last[1] = Math.max(last[1], hi);
        else runs.push([lo, hi]);
      }
      const opsAll = OPENING_LINES[key] || [];
      for (const [lo, hi] of runs) {
        if (hi - lo < 0.25) continue;
        const ops = opsAll.filter(o => o.c - o.w / 2 >= lo + 0.02 && o.c + o.w / 2 <= hi - 0.02);
        buildWall(ctx, {
          axis, fixed, a: lo, b: hi, y0: FLOOR_Y, h: CEIL_H, thick: WALL_T,
          mat: brWallMat, dadoMat: null, skirtMat: null, openings: ops
        });
      }
    }

    // Continuous floor & ceiling slabs over full bounding envelope (also under wall footprint -> zero seams)
    const bx0 = -21.35, bx1 = 27.35, bz0 = -10.35, bz1 = 16.35;
    const bcx = (bx0 + bx1) / 2, bcz = (bz0 + bz1) / 2, bw = bx1 - bx0, bd = bz1 - bz0;
    B.addBox('concrete', bcx, FLOOR_Y - 0.1, bcz, bw, 0.2, bd, { uvScale: 0.4 });
    B.addBox(brCarpetMat, bcx, FLOOR_Y + 0.002, bcz, bw, 0.005, bd, { uvScale: 0.55 });
    W.addFloor(bx0, bx1, FLOOR_Y, bz0, bz1, 'carpet');
    B.addBox(brCeilMat, bcx, CEIL_Y + 0.08, bcz, bw, 0.16, bd, { uvScale: 0.6 });
    B.addBox('concrete', bcx, CEIL_Y + 0.34, bcz, bw, 0.36, bd, { uvScale: 0.4 });
    W.addCollider(bx0 - 0.2, bx1 + 0.2, CEIL_Y, CEIL_Y + 0.6, bz0 - 0.2, bz1 + 0.2, 'ceiling');

    // Bare-bulb sound lamps only (kind:'sound' -> default off, clap-activated, red in finale)
    const lampPos = [
      [-19.3, 0], [-16.4, 0],
      [-12.5, 0], [-6.5, 0], [-0.5, 0], [5.5, 0], [10.8, 0],
      [-10.5, -6], [-1.5, -6], [8.0, -6],
      [-10.5, 6], [-1.5, 6], [8.0, 6],
      [15, -6.5], [15, 0], [15, 6.5],
      [22, -6.75], [22, 0], [22, 6.75],
      [17.2, 13.2]
    ];
    for (const [lx, lz] of lampPos) {
      ctx.addLamp({ pos: [lx, CEIL_Y - 0.12, lz], color: 0xffc978, intensity: 1.12, distance: 8.8, kind: 'sound', zone: 'apt', noCeilingCord: true, shade: false, pullCord: false });
    }
  }

  // ---------------- 2. Doorways list for nav & room approach keep-points ----------------
  // Each entry: two room ids, threshold world (tx,tz) on shared wall line
  const doorwayDefs = [
    { a: 'br_f_vest', b: 'br_f_corr', tx: -15, tz: 0 },
    { a: 'br_f_corr', b: 'br_f_n1', tx: -11, tz: -2 },
    { a: 'br_f_corr', b: 'br_f_n2', tx: -2, tz: -2 },
    { a: 'br_f_corr', b: 'br_f_n3', tx: 7, tz: -2 },
    { a: 'br_f_corr', b: 'br_f_s1', tx: -11, tz: 2 },
    { a: 'br_f_corr', b: 'br_f_s2', tx: -2, tz: 2 },
    { a: 'br_f_corr', b: 'br_f_s3', tx: 7, tz: 2 },
    { a: 'br_f_corr', b: 'br_r_corr', tx: 13, tz: 0 },
    { a: 'br_f_n3', b: 'br_r_corr', tx: 13, tz: -6 },
    { a: 'br_f_s3', b: 'br_r_corr', tx: 13, tz: 6 },
    { a: 'br_r_corr', b: 'br_r_e1', tx: 17, tz: -6.75 },
    { a: 'br_r_corr', b: 'br_r_e2', tx: 17, tz: 0 },
    { a: 'br_r_corr', b: 'br_r_e3', tx: 17, tz: 6.75 },
    { a: 'br_r_e1', b: 'br_r_e2', tx: 22, tz: -3.5 },
    { a: 'br_r_e2', b: 'br_r_e3', tx: 22, tz: 3.5 },
    { a: 'br_r_corr', b: 'br_r_secret', tx: 15, tz: 10, secret: true }
  ];
  for (const d of doorwayDefs) {
    const ra = roomMap.get(d.a), rb = roomMap.get(d.b);
    let nxA = 0, nzA = 0;
    if (Math.abs(ra.x1 - rb.x0) < 0.01) nxA = 1;
    else if (Math.abs(rb.x1 - ra.x0) < 0.01) nxA = -1;
    else if (Math.abs(ra.z1 - rb.z0) < 0.01) nzA = 1;
    else if (Math.abs(rb.z1 - ra.z0) < 0.01) nzA = -1;
    d.nAB = { x: nxA, z: nzA };
    const ax = d.tx - nxA * 1.05, az = d.tz - nzA * 1.05;
    const bx = d.tx + nxA * 1.05, bz = d.tz + nzA * 1.05;
    ra._doorApproachPts.push({ x: ax, z: az });
    rb._doorApproachPts.push({ x: bx, z: bz });
  }

  // Connectivity BFS check with hypothetical additional obstacle rect (pure, no side effects)
  function canPlaceRectKeepingConnected(room, rect, extraKeepPts = []) {
    const wb = room._worldBounds, yRef = FLOOR_Y, CS = 0.3, rad = 0.25, pad = rad + 0.03;
    const nx = Math.max(2, Math.floor((wb.maxX - wb.minX) / CS));
    const nz = Math.max(2, Math.floor((wb.maxZ - wb.minZ) / CS));
    const pass = new Uint8Array(nx * nz);
    const wxAt = ix => wb.minX + (ix + 0.5) * CS, wzAt = iz => wb.minZ + (iz + 0.5) * CS;
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      const x = wxAt(ix), z = wzAt(iz);
      const inCand = x > rect.minX - pad && x < rect.maxX + pad && z > rect.minZ - pad && z < rect.maxZ + pad;
      pass[iz * nx + ix] = (!inCand && passablePoint(ctx, x, z, yRef, rad)) ? 1 : 0;
    }
    const idxOf = (x, z) => {
      let bestI = -1, bestD = Infinity;
      const cx0 = Math.max(0, Math.min(nx - 1, Math.round((x - wb.minX) / CS - 0.5)));
      const cz0 = Math.max(0, Math.min(nz - 1, Math.round((z - wb.minZ) / CS - 0.5)));
      for (let r = 0; r <= 4; r++) {
        for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
          const xx = cx0 + dx, zz = cz0 + dz;
          if (xx < 0 || xx >= nx || zz < 0 || zz >= nz) continue;
          const i = zz * nx + xx;
          if (pass[i]) {
            const d = Math.hypot(wxAt(xx) - x, wzAt(zz) - z);
            if (d < bestD) { bestD = d; bestI = i; }
          }
        }
        if (bestI >= 0 && bestD <= 0.7) return bestI;
      }
      return bestI;
    };
    const hubI = idxOf(room.hub[0], room.hub[1]);
    if (hubI < 0) return false;
    const seen = new Uint8Array(nx * nz);
    const q = new Int32Array(nx * nz);
    let qh = 0, qt = 0;
    q[qt++] = hubI; seen[hubI] = 1;
    while (qh < qt) {
      const ci = q[qh++], cx = ci % nx, cz = (ci / nx) | 0;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const xx = cx + dx, zz = cz + dz;
        if (xx < 0 || xx >= nx || zz < 0 || zz >= nz) continue;
        const ni = zz * nx + xx;
        if (!pass[ni] || seen[ni]) continue;
        if (dx !== 0 && dz !== 0 && (!pass[cz * nx + xx] || !pass[zz * nx + cx])) continue;
        seen[ni] = 1; q[qt++] = ni;
      }
    }
    const keeps = [...room._doorApproachPts.map(p => ({ x: p.x, z: p.z })), { x: room.hub[0], z: room.hub[1] }, ...extraKeepPts];
    for (const kp of keeps) {
      const ki = idxOf(kp.x, kp.z);
      if (ki < 0 || !seen[ki]) return false;
    }
    return true;
  }

  // ---------------- 3. Hide cabinets in EVERY backrooms room (placed with connectivity verification) ----------------
  const backroomsCabinets = [];
  const placedRectsByRoom = new Map();
  function rectsOverlap(a, b, pad = 0) {
    return a.minX < b.maxX + pad && a.maxX > b.minX - pad && a.minZ < b.maxZ + pad && a.maxZ > b.minZ - pad;
  }

  function placeCabinetInRoom(room) {
    const wb = room._worldBounds;
    const w = 0.84, d = 0.62, gap = d / 2 + 0.03;
    const tList = [0.15, 0.85, 0.3, 0.7, 0.5, 0.22, 0.78, 0.38, 0.62];
    const walls = [
      { z: wb.minZ + gap, axis: 'x', rotY: 0, fx: 0, fz: 1, lo: wb.minX, hi: wb.maxX },
      { z: wb.maxZ - gap, axis: 'x', rotY: Math.PI, fx: 0, fz: -1, lo: wb.minX, hi: wb.maxX },
      { x: wb.minX + gap, axis: 'z', rotY: Math.PI / 2, fx: 1, fz: 0, lo: wb.minZ, hi: wb.maxZ },
      { x: wb.maxX - gap, axis: 'z', rotY: -Math.PI / 2, fx: -1, fz: 0, lo: wb.minZ, hi: wb.maxZ }
    ];
    const placed = placedRectsByRoom.get(room.id) || [];
    for (const wl of walls) {
      for (const t of tList) {
        const along = wl.lo + (wl.hi - wl.lo) * t;
        const cx = wl.axis === 'x' ? along : wl.x, cz = wl.axis === 'x' ? wl.z : along;
        const hx = (Math.abs(wl.fx) > 0 ? d : w) / 2, hz = (Math.abs(wl.fz) > 0 ? d : w) / 2;
        const rect = { minX: cx - hx, maxX: cx + hx, minZ: cz - hz, maxZ: cz + hz };
        if (rect.minX < wb.minX - 0.02 || rect.maxX > wb.maxX + 0.02 || rect.minZ < wb.minZ - 0.02 || rect.maxZ > wb.maxZ + 0.02) continue;
        if (placed.some(r => rectsOverlap(r.rect, rect, 0.42))) continue;
        const keepPts = [
          { x: cx + wl.fx * 0.8, z: cz + wl.fz * 0.8 },
          { x: cx + wl.fx * 1.3, z: cz + wl.fz * 1.3 }
        ];
        if (!keepPts.every(p => passablePoint(ctx, p.x, p.z, FLOOR_Y, 0.28))) continue;
        if (!canPlaceRectKeepingConnected(room, rect, keepPts)) continue;
        const io = createHideCabinet(ctx, {
          cx, y: FLOOR_Y, cz, rotY: wl.rotY, w, d, h: 2.08,
          aptIndex: -1, roomName: room.name, roomId: room.id, label: '后室旧藏衣柜', id: `hidecab-${room.id}`
        });
        io.backrooms = true;
        room._hideCabinet = io;
        ctx.hideCabinets3.push(io);
        backroomsCabinets.push(io);
        placed.push({ rect });
        placedRectsByRoom.set(room.id, placed);
        return io;
      }
    }
    return null;
  }
  for (const r of ctx.backroomsRooms) placeCabinetInRoom(r);

  // Safe furniture placement wrapper (skips non-essential furniture if it would break any doorway/cabinet path)
  function tryFurnitureRect(room, cx, cz, hw, hd, fn) {
    const rect = { minX: cx - hw, maxX: cx + hw, minZ: cz - hd, maxZ: cz + hd };
    const placed = placedRectsByRoom.get(room.id) || [];
    if (placed.some(r => rectsOverlap(r.rect, rect, 0.25))) return null;
    if (!canPlaceRectKeepingConnected(room, rect, [])) return null;
    const res = fn();
    placed.push({ rect });
    placedRectsByRoom.set(room.id, placed);
    return res;
  }

  // ---------------- 4. Return doors inside backrooms (permanent, always openable back to building) ----------------
  function makeReturnDoor(opts) {
    const { id, wallFaceX, wallFaceZ, nx, nz, plateText } = opts;
    const width = 1.02, height = 2.06;
    const theta = Math.atan2(nx, nz);
    const tx = nz, tz = -nx; // local +X direction
    const leafOff = 0.055;
    const hx = wallFaceX - tx * (width / 2) + nx * leafOff;
    const hz = wallFaceZ - tz * (width / 2) + nz * leafOff;
    const door = createDoor(ctx, {
      id, hx, hy: FLOOR_Y, hz, width, height, closedRotY: theta, openDelta: -1.66,
      initialAngle: 1, matKey: 'doorGreen', label: '返回楼道的铁门', locked: false, aptIndex: -1
    });
    door.open = true; door.everOpened = true; door.keepOpen = true; door.autoClose = false; door.autoTimer = 0;
    door.targetAngle = door.openDelta; door.angle = door.openDelta; door.group.rotation.y = theta + door.angle;
    door.lockText = ''; door.portalBackRef = id; door.aptIndex = -1;

    const decor = new THREE.Group();
    decor.position.set(wallFaceX, FLOOR_Y, wallFaceZ);
    decor.rotation.y = theta;
    const frameGeo = (() => {
      const mk = (w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g.toNonIndexed(); };
      const gs = [mk(0.08, 2.14, 0.09, -0.55, 1.07, 0.045), mk(0.08, 2.14, 0.09, 0.55, 1.07, 0.045), mk(1.18, 0.08, 0.09, 0, 2.10, 0.045)];
      const m = mergeGeometries(gs, false); gs.forEach(g => g.dispose()); return m;
    })();
    decor.add(new THREE.Mesh(frameGeo, ctx.materials.ironGreen));
    const plate = makePlateMesh(plateText, 'exit', 0.56, 0.22);
    plate.position.set(0, 2.30, 0.018);
    decor.add(plate);
    ctx.scene.add(decor);

    return {
      id, door, decor, nx, nz, floorY: FLOOR_Y,
      face: { x: wallFaceX, z: wallFaceZ },
      tx, tz
    };
  }

  // Floor wing return door on inner face of west wall x = -21 (face at -20.9), facing +X into vestibule
  const backDoorFloor = makeReturnDoor({ id: 'backdoor-floor-wing', wallFaceX: -21 + HALF_WALL, wallFaceZ: 0, nx: 1, nz: 0, plateText: '回楼道' });
  // Room wing return door on inner face of north wall z = -10 (face at -9.9) at x = 15.2, facing +Z into room corridor
  const backDoorRoom = makeReturnDoor({ id: 'backdoor-room-wing', wallFaceX: 15.2, wallFaceZ: -10 + HALF_WALL, nx: 0, nz: 1, plateText: '回楼道' });
  const returnDoors = [backDoorFloor, backDoorRoom];

  // Verify return trigger zones do not overlap their spawn landing points (prevent bounce)
  const ENTRY_POINTS = {
    floor: { pos: new THREE.Vector3(-18.2, FLOOR_Y, -0.35), facing: new THREE.Vector3(1, 0, 0), door: backDoorFloor },
    room: { pos: new THREE.Vector3(15.9, FLOOR_Y, -7.5), facing: new THREE.Vector3(0, 0, 1), door: backDoorRoom }
  };

  // ---------------- 5. Secret opener for detector chamber + rich exploration loot ----------------
  const secretOpener = mgr.makeSecretOpener({
    axis: 'x', fixed: 10, c: 15, y: FLOOR_Y, width: 1.15, h: 2.28, thick: 0.15,
    slideDist: 1.24, slideSign: 1, wardrobe: false, wallMat: 'plaster', aptIndex: -1, roomName: '异房前室走廊'
  });
  // Re-skin sliding panel to darker yellow backrooms wallpaper so it blends into corridor wall
  if (secretOpener.root.children[0] && secretOpener.root.children[0].isMesh) secretOpener.root.children[0].material = brPanelMat;
  if (secretOpener.root.children[1] && secretOpener.root.children[1].isMesh) secretOpener.root.children[1].material = brPanelMat;
  secretOpener.label = '颜色略深的墙纸夹墙';
  secretOpener.promptFor = () => secretOpener.target > 0.5 ? '[E] 把这面墙纸夹墙推回原位' : '[E] 推开这面颜色略深的墙纸（后面有空间）';
  secretOpener.isBackroomsSecret = true;

  const allLoot = [];
  function spawnOnAnchor(anchor, type, label, ox = 0, oz = 0, extra = {}, revealFn = null) {
    const isRev = revealFn || (() => true);
    const it = mgr.spawnLoot({
      type, label, parent: anchor, localPos: new THREE.Vector3(ox, 0.005, oz),
      isRevealed: isRev, aptIndex: -1, ...extra
    });
    it.isRevealed = isRev;
    it._inBackroomsSpace = true;
    allLoot.push(it);
    return it;
  }

  const stashEntries = [];
  const tableMap = new Map();
  // Stash tables in 6 floor rooms + 3 room-wing rooms (verified placement -> never block doorways or cabinets)
  const stashTableSpec = [
    ['br_f_n1', -9.2, -8.6], ['br_f_n2', 0.2, -8.6], ['br_f_n3', 9.6, -8.6],
    ['br_f_s1', -9.2, 8.6], ['br_f_s2', 0.2, 8.6], ['br_f_s3', 9.6, 8.6],
    ['br_r_e1', 24.8, -8.7], ['br_r_e2', 25.0, -1.8], ['br_r_e3', 25.0, 8.6]
  ];
  for (const [rid, tx, tz] of stashTableSpec) {
    const r = roomMap.get(rid);
    const t = tryFurnitureRect(r, tx, tz, 0.34, 0.28, () => {
      const desc = (r.wing === 'floor' ? '「不存在的楼层」' : '「不存在的房间」') + r.name + '里的旧木桌上';
      return makeTable(tx, FLOOR_Y, tz, 0.64, 0.52, 0.76, desc);
    });
    if (!t) continue;
    tableMap.set(rid, t);
    t.slotObj.roomId = r.id; t.slotObj.roomName = r.name; t.slotObj.brKind = 'backrooms'; t.slotObj.wing = r.wing;
    stashEntries.push({
      io: null, slot: t.slotObj, roomId: r.id, roomName: r.name, roomObj: r, role: 'stash', wing: r.wing,
      containerLabel: '旧木桌', kind: 'stash', descText: t.slotObj.containerDesc, containerDesc: t.slotObj.containerDesc,
      isStashSlot: true, brKind: 'backrooms', alwaysReachable: true, floorY: FLOOR_Y
    });
  }

  // Open batteries & relics & lore notes on backrooms tables (exploration is the main reward of these rooms)
  const lootNotes = {
    floor1: '墙上有一行用指甲划出来的字：\n\n“这层不在验收图纸上。楼梯在 6 楼就到顶了，可这里的走廊一直往两边伸。别问门为什么开在楼道里——它昨天还不在这儿。\n\n电池随便拿，这里别的不多，就是电池多。真要出去的时候，找你进来的那扇门反方向墙上写着「回楼道」的那扇铁门。”',
    floor2: '一张夹在旧相框里的便签：\n\n“我在这层数过门，越数越多。后来我学乖了：不数门，只记灯。\n\n拍手能让这里的灯泡亮一会儿——虽然它们看着比楼下的更旧，可也是声控的。要是手电有电，省着点照，手电的光比灯泡稳。”',
    room1: '揉皱又摊开的烟盒纸：\n\n“这些房间也是多出来的，一间套着一间，门牌号跟楼下的都对不上。\n\n走廊最南边（贴着南墙走到底）有一面颜色深一点的墙纸，摸上去是松的，底下有滑轨。推开它，里面夹着一台老仪器和电池。”',
    room2: '写在旧挂历背面的字：\n\n“你若是被楼下那个东西追得没路走，碰巧钻进这种多出来的门——它进不来这边。它只在那栋楼里找。\n\n但也别高兴太早：门外面那栋楼不会自己消失。”'
  };

  // Batteries on tables (1 per table top on one side, plus second small item on 4 of them)
  const tableLootPlan = [
    ['br_f_n1', 'battery', '桌上的 1 号电池', -0.16, 0],
    ['br_f_n2', 'battery', '桌上的 1 号电池', 0.14, -0.08],
    ['br_f_n3', 'relic', '停在三点零七分的怀表', -0.14, 0, { style: 'tin', text: '表盖内侧贴着一张泛黄的小照片，照片里的人脸被指甲抠掉了。' }],
    ['br_f_s1', 'battery', '桌上的 1 号电池', -0.15, 0],
    ['br_f_s2', 'battery', '桌上的 1 号电池', 0.15, 0.04],
    ['br_f_s3', 'battery', '桌上的 1 号电池', -0.15, -0.04],
    ['br_r_e1', 'relic', '无脸全家福相框', 0.12, 0, { style: 'frame', text: '相框里一家五口站在老楼门口，每个人的脸都被黑色的墨水涂成了圆圈。' }],
    ['br_r_e2', 'battery', '桌角的 1 号电池', -0.15, 0.05],
    ['br_r_e3', 'relic', '半把生锈的剪刀', 0.14, -0.06, { style: 'tin', text: '手柄上缠着一圈褪色的红毛线，像是被人匆忙扯断过。' }]
  ];
  for (const [rid, type, label, ox, oz, extra] of tableLootPlan) {
    const t = tableMap.get(rid);
    if (t) spawnOnAnchor(t.anchor, type, label, ox, oz, extra || {});
  }

  // Lore notes on walls/tables (only picked up via normal E interaction)
  const note1Anchor = new THREE.Group(); note1Anchor.position.set(-14.5, FLOOR_Y + 1.0, -1.6); ctx.scene.add(note1Anchor);
  spawnOnAnchor(note1Anchor, 'note', '门槛边压着的纸条', 0, 0, { text: lootNotes.floor1 }).noteTitle = '不存在的楼层 · 墙上的指甲字';
  const note2Anchor = new THREE.Group(); note2Anchor.position.set(4.6, FLOOR_Y + 1.0, 1.5); ctx.scene.add(note2Anchor);
  spawnOnAnchor(note2Anchor, 'note', '相框里的便签', 0, 0, { text: lootNotes.floor2 }).noteTitle = '不存在的楼层 · 相框便签';
  const note3Anchor = new THREE.Group(); note3Anchor.position.set(16.4, FLOOR_Y + 1.0, -3.2); ctx.scene.add(note3Anchor);
  spawnOnAnchor(note3Anchor, 'note', '烟盒纸背面的字', 0, 0, { text: lootNotes.room1 }).noteTitle = '不存在的房间 · 密室提示';
  const note4Anchor = new THREE.Group(); note4Anchor.position.set(21.0, FLOOR_Y + 1.0, 0.4); ctx.scene.add(note4Anchor);
  spawnOnAnchor(note4Anchor, 'note', '旧挂历背面的字', 0, 0, { text: lootNotes.room2 }).noteTitle = '不存在的房间 · 挂历背面的字';

  // Lidded bonus boxes with batteries placed safely along room interiors
  const boxPlan = [
    { rid: 'br_f_n1', cx: -13.8, cz: -5.2, nBat: 2 },
    { rid: 'br_f_n2', cx: -4.6, cz: -8.8, nBat: 2 },
    { rid: 'br_f_n3', cx: 5.0, cz: -8.8, nBat: 2 },
    { rid: 'br_f_s1', cx: -13.8, cz: 5.0, nBat: 2 },
    { rid: 'br_f_s3', cx: 5.0, cz: 8.8, nBat: 2 },
    { rid: 'br_r_e1', cx: 19.0, cz: -8.8, nBat: 2 },
    { rid: 'br_r_e3', cx: 19.0, cz: 8.8, nBat: 2 }
  ];
  for (const bp of boxPlan) {
    const r = roomMap.get(bp.rid);
    const boxIo = tryFurnitureRect(r, bp.cx, bp.cz, 0.35, 0.26, () =>
      mgr.makeLiddedBox({ cx: bp.cx, y: FLOOR_Y, cz: bp.cz, w: 0.64, d: 0.46, h: 0.38, label: '后室旧带盖木箱', bodyTint: 0x8c7a4a, lidTint: 0x6c5c34 })
    );
    if (!boxIo) continue;
    for (let i = 0; i < bp.nBat; i++) {
      const s = boxIo.slots[i % boxIo.slots.length];
      const lp = s.localPos.clone();
      if (i >= boxIo.slots.length) lp.x += 0.12;
      const it = mgr.spawnLoot({
        type: 'battery', label: '箱里的 1 号电池', parent: s.parent, localPos: lp,
        isRevealed: s.isRevealed, aptIndex: -1
      });
      it._inBackroomsSpace = true;
      allLoot.push(it);
    }
  }

  // Detector on wooden stand inside secret chamber (isRevealed requires secret wall opener slid open)
  const detSecretRoom = roomMap.get('br_r_secret');
  const detStand = tryFurnitureRect(detSecretRoom, 18.5, 14.4, 0.38, 0.28, () =>
    makeTable(18.5, FLOOR_Y, 14.4, 0.72, 0.5, 0.78, '密室里的旧木台')
  ) || { anchor: (() => { const a = new THREE.Group(); a.position.set(18.5, FLOOR_Y + 0.78, 14.4); ctx.scene.add(a); return a; })() };

  const detectorItem = mgr.spawnLoot({
    type: 'detector', label: '盖革探测仪',
    parent: detStand.anchor, localPos: new THREE.Vector3(-0.16, 0.005, 0.04),
    isRevealed: () => secretOpener.frac > 0.45, aptIndex: -1, id: 'loot-detector'
  });
  detectorItem.isRevealed = () => secretOpener.frac > 0.45;
  detectorItem._inBackroomsSpace = true;
  allLoot.push(detectorItem);

  const detBat = spawnOnAnchor(detStand.anchor, 'battery', '仪器旁的 1 号电池', 0.18, 0.02, {}, () => secretOpener.frac > 0.45);
  void detBat;
  const loreNote = spawnOnAnchor(detStand.anchor, 'note', '仪器底下压着的说明书残页', 0, -0.15, {
    text: '残页上的手写字：\n\n“这玩意儿能测到楼里那些‘还没被拿走、而且你现在够得着的钥匙’——离得越近，它咔哒得越急。\n\n但有两点你要记住：\n1）锁死在门后面的钥匙，它测不到（别信它贴着防盗门瞎响）。\n2）它自己出声！你开着它找钥匙，黑暗里的东西也听得见。别在黑暗里一直开着它……\n\n——另外，楼里的门有时候多出来几扇，别信门牌号。只有推开后里面泛黄得不像话的那种，才是通到这边来的。”'
  }, () => secretOpener.frac > 0.45);
  loreNote.noteTitle = '探测仪残页说明';
  // Extra battery cache inside secret chamber (reward for finding it)
  const cacheTable = tryFurnitureRect(detSecretRoom, 14.6, 14.6, 0.32, 0.28, () =>
    makeTable(14.6, FLOOR_Y, 14.6, 0.56, 0.48, 0.74, '密室墙角的矮木桌')
  );
  if (cacheTable) {
    spawnOnAnchor(cacheTable.anchor, 'battery', '密室矮桌上的 1 号电池', -0.12, 0, {}, () => secretOpener.frac > 0.45);
    spawnOnAnchor(cacheTable.anchor, 'battery', '密室矮桌上的另一节 1 号电池', 0.13, 0.04, {}, () => secretOpener.frac > 0.45);
  }

  // ---------------- 6. Stairwell relocation stools (main building stairwell landings k=1..4, unchanged physical design) ----------------
  const stairStashSlots = [];
  for (let k = 1; k <= 4; k++) {
    const y0 = k * 3;
    const cands = [[1.62, 2.35], [-1.62, 2.35], [1.62, 4.85], [-1.62, 4.85]];
    const pick = cands.find(([x, z]) => passablePoint(ctx, x, z, y0, 0.34));
    if (!pick) continue;
    const [x, z] = pick;
    B.addBox('woodDark', x, y0 + 0.42, z, 0.34, 0.04, 0.34);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.addBox('woodDark', x + sx * 0.13, y0 + 0.2, z + sz * 0.13, 0.035, 0.4, 0.035);
    W.addCollider(x - 0.17, x + 0.17, y0, y0 + 0.44, z - 0.17, z + 0.17, 'stool');
    const anchor = new THREE.Group();
    anchor.position.set(x, y0 + 0.44, z);
    ctx.scene.add(anchor);
    const slotObj = {
      parent: anchor, localPos: new THREE.Vector3(0, 0.004, 0),
      isRevealed: () => true, containerDesc: `楼梯间 ${k + 1}F 平台角落的小木凳上`,
      attachSticky: () => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.09), stickyMat);
        m.rotation.x = -Math.PI / 2; m.position.set(0.08, 0.003, 0.05);
        m.userData.isStickyNote = true;
        anchor.add(m);
        return m;
      }
    };
    const desc = `楼梯间 ${k + 1}F 休息平台角落的「小木凳」面上`;
    stairStashSlots.push({
      io: null, slot: slotObj, roomId: `stair_${k}`, roomName: `楼梯间 ${k + 1}F 平台`, roomObj: null, role: 'stairStash',
      containerLabel: '小木凳', kind: 'stash', descText: desc, containerDesc: desc,
      isStashSlot: true, brKind: 'stairwell', alwaysReachable: true, floorY: y0, worldX: x, worldZ: z
    });
  }

  // ---------------- 7. Backrooms INTERNAL nav spec (room hubs + doorway thresholds; ZERO links to main building) ----------------
  const waypoints = [];
  const links = [];
  const wpMap = new Map();
  const addWp = (id, x, y, z, props) => {
    const w = { id, x, y, z, props };
    waypoints.push(w); wpMap.set(id, w);
    return id;
  };
  const linkIds = (a, b, opts) => { if (wpMap.has(a) && wpMap.has(b)) links.push([a, b, opts || {}]); };

  for (const r of ctx.backroomsRooms) {
    addWp('BH_' + r.id, r.hub[0], FLOOR_Y, r.hub[1], { kind: 'roomHub', room: r, rooms: [r] });
  }
  doorwayDefs.forEach((d, i) => {
    const ra = roomMap.get(d.a), rb = roomMap.get(d.b);
    const tid = 'BT_' + i;
    addWp(tid, d.tx, FLOOR_Y, d.tz, { kind: 'threshold', rooms: [ra, rb] });
    const oA = { localRoom: ra, roomA: ra }, oB = { localRoom: rb, roomA: rb };
    if (d.secret) { oA.secretOpener = secretOpener; oB.secretOpener = secretOpener; }
    linkIds('BH_' + d.a, tid, oA);
    linkIds('BH_' + d.b, tid, oB);
  });
  ctx.backroomsNavSpec = { waypoints, links }; // deliberately NO roofConnectIds -> graph disconnected from main building

  // ======================================================================
  // 8. Dynamic inside-building portal doors ("多出来的房间" / "不存在的楼层")
  // ======================================================================
  const FLOOR_PLATES = ['7F', 'B1', '6½', 'B2', '0F', '13F', '-1F', '8½', 'B3'];
  const ROOM_PLATES = ['103', '201', '204', '302', '305', '401', '404', '502', '601', '107', '506'];

  let mountsCache = null;
  function wallSolidAtPoint(px, pz, yq) {
    const list = W.queryGrid(W.colGrid, px, pz, 0.03);
    for (const c of list) {
      if (!c || c.enabled === false || c.tag !== 'wall') continue;
      if (px >= c.minX - 0.004 && px <= c.maxX + 0.004 && pz >= c.minZ - 0.004 && pz <= c.maxZ + 0.004 && yq >= c.minY + 0.01 && yq <= c.maxY - 0.01) return true;
    }
    return false;
  }

  function wallSolidBehind(cx, cz, nx, nz, floorY, halfSpan = 0.52) {
    const tx = nz, tz = -nx;
    for (const lat of [-halfSpan, -halfSpan * 0.5, 0, halfSpan * 0.5, halfSpan]) {
      const px = cx + tx * lat - nx * 0.035, pz = cz + tz * lat - nz * 0.035;
      if (!wallSolidAtPoint(px, pz, floorY + 0.35) || !wallSolidAtPoint(px, pz, floorY + 1.85)) return false;
    }
    return true;
  }

  function buildPortalMountCatalog() {
    if (mountsCache) return mountsCache;
    const list = [];
    for (const c of W.colliders) {
      if (!c || c.enabled === false || c.tag !== 'wall') continue;
      const dx = c.maxX - c.minX, dz = c.maxZ - c.minZ, dy = c.maxY - c.minY;
      if (dy < 2.25) continue;
      const alongX = dx >= dz;
      const horizLen = alongX ? dx : dz, thick = alongX ? dz : dx;
      if (thick > 0.42 || thick < 0.07 || horizLen < 1.85 || dy < 2.42) continue;
      const segLo = alongX ? c.minX : c.minZ, segHi = alongX ? c.maxX : c.maxZ;
      if (segHi - segLo < 1.85) continue;
      const nSigns = [-1, 1];
      for (const nSign of nSigns) {
        const nx = alongX ? 0 : nSign, nz = alongX ? nSign : 0;
        const faceCoord = alongX ? (nSign > 0 ? c.maxZ : c.minZ) : (nSign > 0 ? c.maxX : c.minX);
        const steps = Math.max(1, Math.floor((segHi - segLo - 1.36) / 0.45));
        for (let s = 0; s <= steps; s++) {
          const posAlong = segLo + 0.68 + (segHi - segLo - 1.36) * (steps === 0 ? 0.5 : s / steps);
          const fx = alongX ? posAlong : faceCoord;
          const fz = alongX ? faceCoord : posAlong;
          // In-front sample point (1.0m out along normal into room/landing)
          const inX = fx + nx * 1.0, inZ = fz + nz * 1.0;
          if (inZ < -10.0 || inZ > 5.7) continue;
          const gr = W.groundAt(inX, inZ, 0.22, c.minY + 0.5, 0.6);
          if (gr.y < -500 || Math.abs(gr.y - c.minY) > 0.08) continue;
          const yRef = gr.y;
          if (yRef < -0.05 || yRef > 18.05) continue;
          if (c.minY > yRef + 0.08 || c.maxY < yRef + 2.5) continue;

          let zone = null, aptIndex = -1, roomObj = null, aptObj = null, roomName = '', entryLocked = false;
          if (Math.abs(inX) < 2.02 && inZ > -5.8 && inZ < 5.8) {
            zone = 'stairwell';
            // Flat landings only (exclude flight ramp strip z in (-3.0, -0.35))
            if (inZ > -3.0 && inZ < -0.32) continue;
          } else if (Math.abs(inX) > 2.25 && inZ > -9.8 && inZ < 5.6 && yRef < 17.2) {
            const side = inX < 0 ? -1 : 1;
            for (const apt of ctx.apartments3) {
              if (apt.side !== side || Math.abs(yRef - apt.y0) > 0.25) continue;
              const u = Math.abs(inX) - 2.2;
              for (const r of apt.rooms) {
                if (r.isMezz || r.isSecret) continue;
                if (u >= r.u0 + 0.05 && u <= r.u1 - 0.05 && inZ >= r.z0 + 0.05 && inZ <= r.z1 - 0.05 && Math.abs(r.floorY - yRef) < 0.08) {
                  zone = 'apt'; aptIndex = apt.aptIndex; roomObj = r; aptObj = apt; roomName = r.name;
                  const ed = ctx.entryDoors3 && ctx.entryDoors3[apt.aptIndex];
                  entryLocked = ed ? !!ed.locked : true;
                  break;
                }
              }
              if (zone === 'apt') break;
            }
          }
          if (!zone) continue;
          if (!wallSolidBehind(fx, fz, nx, nz, yRef, 0.56)) continue;
          // Basic standing clearance in front (cheap prefilter; full swing checked at spawn)
          if (!passablePoint(ctx, fx + nx * 0.55, fz + nz * 0.55, yRef, 0.26)) continue;
          if (!passablePoint(ctx, fx + nx * 1.05, fz + nz * 1.05, yRef, 0.26)) continue;

          list.push({
            x: fx, z: fz, nx, nz, tx: nz, tz: -nx, floorY: yRef,
            zone, aptIndex, roomId: roomObj ? roomObj.id : null, roomName, roomObj, aptObj, entryLocked,
            segFixed: faceCoord
          });
        }
      }
    }
    mountsCache = list;
    return list;
  }

  function segDistXZ(px, pz, x1, z1, x2, z2) {
    const sx = x2 - x1, sz = z2 - z1, l2 = sx * sx + sz * sz || 1e-6;
    const t = Math.max(0, Math.min(1, ((px - x1) * sx + (pz - z1) * sz) / l2));
    return Math.hypot(px - (x1 + sx * t), pz - (z1 + sz * t));
  }

  function leafPointClearOfProps(px, pz, yRef) {
    const gr = W.groundAt(px, pz, 0.08, yRef + 0.06, 0.35);
    if (gr.y < -500 || Math.abs(gr.y - yRef) > 0.12) return false;
    const rad = 0.07;
    for (const c of W.queryGrid(W.colGrid, px, pz, rad + 0.25)) {
      if (!c || c.enabled === false || c.tag === 'wall') continue; // door swings away from its own wall face
      if (c.maxY <= yRef + 0.44 || c.minY >= yRef + 1.95) continue;
      const cx = Math.max(c.minX, Math.min(px, c.maxX)), cz = Math.max(c.minZ, Math.min(pz, c.maxZ));
      if ((px - cx) * (px - cx) + (pz - cz) * (pz - cz) < rad * rad) return false;
    }
    for (const b of ctx.dynAabbs) {
      if (!b || b.enabled === false || b.maxY <= yRef + 0.44 || b.minY >= yRef + 1.95) continue;
      const cx = Math.max(b.minX, Math.min(px, b.maxX)), cz = Math.max(b.minZ, Math.min(pz, b.maxZ));
      if ((px - cx) * (px - cx) + (pz - cz) * (pz - cz) < rad * rad) return false;
    }
    return true;
  }

  // Linecast against wall colliders along normal to find true outermost wall face (handles overlapping wall liners cleanly)
  function findTrueWallSurface(fx, fz, nx, nz, tx, tz, floorY) {
    const cands = W.queryGrid(W.colGrid, fx, fz, 1.5).filter(c => c && c.enabled !== false && c.tag === 'wall');
    let minS = Infinity, maxS = -Infinity;
    for (const lat of [-0.55, -0.28, 0, 0.28, 0.55]) {
      for (const dy of [0.35, 1.2, 1.85]) {
        let hitS = null;
        for (let s = 0.30; s >= -0.32; s -= 0.01) {
          const px = fx + tx * lat + nx * s, pz = fz + tz * lat + nz * s, py = floorY + dy;
          let inside = false;
          for (let i = 0; i < cands.length; i++) {
            const c = cands[i];
            if (px >= c.minX && px <= c.maxX && pz >= c.minZ && pz <= c.maxZ && py >= c.minY && py <= c.maxY) { inside = true; break; }
          }
          if (inside) { hitS = s; break; }
        }
        if (hitS === null) return null;
        if (hitS < minS) minS = hitS;
        if (hitS > maxS) maxS = hitS;
      }
    }
    if (maxS - minS > 0.015 || maxS > 0.24 || minS < -0.26) return null;
    // Base on outermost face so frame & dark backing sit in front of all local wall/liner faces
    return { x: fx + nx * maxS, z: fz + nz * maxS };
  }

  function fullMountCheck(m) {
    const { nx, nz, tx, tz, floorY: yRef } = m;
    const fTrue = findTrueWallSurface(m.x, m.z, nx, nz, tx, tz, yRef);
    if (!fTrue) return null;
    const fx = fTrue.x, fz = fTrue.z;
    // Closed-wall backing must still be intact right now at final face position
    if (!wallSolidBehind(fx, fz, nx, nz, yRef, 0.56)) return null;
    // Door leaf swing arc: must clear furniture & props (never clip into furniture while opening)
    const hingeX = fx - tx * 0.51 + nx * 0.06, hingeZ = fz - tz * 0.51 + nz * 0.06;
    for (const r of [0.35, 0.65, 0.95]) {
      for (const deg of [12, 32, 52, 72, 88]) {
        const a = deg * Math.PI / 180;
        const px = hingeX + (tx * Math.cos(a) + nx * Math.sin(a)) * r;
        const pz = hingeZ + (tz * Math.cos(a) + nz * Math.sin(a)) * r;
        if (!leafPointClearOfProps(px, pz, yRef)) return null;
      }
    }
    // Approach & exit standing points
    const dists = [1.1, 1.3, 1.5];
    let mainApproach = null;
    for (const d of dists) {
      const px = fx + nx * d, pz = fz + nz * d;
      if (passablePoint(ctx, px, pz, yRef, 0.28) && Math.abs(W.groundAt(px, pz, 0.2, yRef + 0.05, 0.35).y - yRef) < 0.1) {
        mainApproach = { x: px, y: yRef, z: pz }; break;
      }
    }
    if (!mainApproach) return null;
    if (!passablePoint(ctx, fx + nx * 0.35, fz + nz * 0.35, yRef, 0.22)) return null;
    for (const lat of [-0.42, 0.42]) {
      if (!passablePoint(ctx, fx + tx * lat + nx * 0.42, fz + tz * lat + nz * 0.42, yRef, 0.22)) return null;
    }

    // Not overlapping or crowding any existing door leaves/hinges or secret openers
    for (const d of ctx.doors) {
      if (d.hy === undefined || Math.abs(d.hy - yRef) > 1.8) continue;
      const ex = d.hx + d.width * Math.cos(d.closedRotY + d.angle), ez = d.hz - d.width * Math.sin(d.closedRotY + d.angle);
      if (segDistXZ(fx, fz, d.hx, d.hz, ex, ez) < 1.18) return null;
      if (Math.hypot(hingeX - d.hx, hingeZ - d.hz) < 0.85) return null;
      // Also don't overlap leaf's current open position near our doorway approach
      if (segDistXZ(mainApproach.x, mainApproach.z, d.hx, d.hz, ex, ez) < 0.55) return null;
    }
    for (const p of activePortals) {
      if (p.removed) continue;
      if (Math.abs(p.floorY - yRef) < 2.2 && Math.hypot(p.face.x - fx, p.face.z - fz) < 2.6) return null;
    }
    for (const s of (ctx.secrets3 || [])) {
      if (!s.opener) continue;
      if (Math.abs(s.opener.y - yRef) < 2.0 && Math.hypot(s.opener.cx - fx, s.opener.cz - fz) < 1.85) return null;
    }
    for (const hc of (ctx.hideCabinets3 || [])) {
      if (Math.abs((hc.y || 0) - yRef) < 2.0 && Math.hypot(hc.cx - fx, hc.cz - fz) < 1.75) return null;
    }
    // Room walk connectivity must remain OK with closed portal door strip on wall
    if (m.zone === 'apt' && m.aptObj && m.roomObj && m.aptObj._computeRoomWalkGrid) {
      const uA = Math.abs(fx - tx * 0.55) - 2.2, uB = Math.abs(fx + tx * 0.55) - 2.2;
      const ux = fx - nx * 0.05;
      const u0 = Math.min(uA, uB, Math.abs(ux) - 2.2) - 0.04, u1 = Math.max(uA, uB) + 0.04;
      const keepRect = {
        u0: Math.max(m.roomObj.u0, u0), u1: Math.min(m.roomObj.u1, u1),
        z0: Math.max(m.roomObj.z0, fz - Math.abs(nz) * 0.12 - Math.abs(nx) * 0.55),
        z1: Math.min(m.roomObj.z1, fz + Math.abs(nz) * 0.12 + Math.abs(nx) * 0.55)
      };
      const g = m.aptObj._computeRoomWalkGrid(m.roomObj, [keepRect]);
      if (!g || !g.ok) return null;
    }
    return { mainApproach, fTrue };
  }

  const activePortals = [];
  let portalSeq = 0;
  let portalCooldown = 0;
  const state = {
    discovered: false,
    secretEverOpened: false,
    extraWingEverOpened: true, // no hidden wing locking anymore; interior wings always interconnected
    visits: 0,
    windVoice: null,
    roomsWithCabinetCount: ctx.backroomsRooms.filter(r => r._hideCabinet).length,
    totalBackroomsRooms: ctx.backroomsRooms.length,
    failedLinkCount: 0,
    failedLinks: [],
    spawnedTotal: 0,
    removedTotal: 0,
    enterCount: 0,
    exitCount: 0,
    lastEnteredPortalId: null,
    lastTransition: null,
    guaranteeCount: 0,
    darkSessionCount: 0
  };

  function spawnPortal(kind = 'room', source = 'debug', opts = {}) {
    if (activePortals.filter(p => !p.removed).length >= (opts.maxPortals || 3)) return null;
    const pKind = kind === 'floor' ? 'floor' : 'room';
    const mounts = buildPortalMountCatalog();
    const player = ctx.player;
    const pPos = player ? player.pos : { x: 0, y: 0, z: 3.5 };
    const wantZone = pKind === 'floor' ? 'stairwell' : 'apt';

    const bands = [
      { minD: 2.6, maxD: 13.5, maxDY: pKind === 'floor' ? 4.5 : 1.3 },
      { minD: 1.8, maxD: 24, maxDY: pKind === 'floor' ? 9 : 3.2 },
      { minD: 1.6, maxD: 46, maxDY: 20 }
    ];
    let chosen = null, chosenCheck = null;
    if (opts.mount) {
      const m = opts.mount;
      const lockedNow = m.zone === 'apt' ? !!(ctx.entryDoors3[m.aptIndex] && ctx.entryDoors3[m.aptIndex].locked) : false;
      if (m.zone === wantZone && !(pKind === 'room' && lockedNow)) {
        const chk = fullMountCheck(m);
        if (chk) { chosen = m; chosenCheck = chk; }
      }
      if (!chosen) return null;
    } else {
      for (const band of bands) {
        const pool = [];
        for (const m of mounts) {
          if (m.zone !== wantZone) continue;
          if (pKind === 'room' && ctx.entryDoors3[m.aptIndex] && ctx.entryDoors3[m.aptIndex].locked) continue;
          const dXZ = Math.hypot(m.x - pPos.x, m.z - pPos.z);
          const dy = Math.abs(m.floorY - pPos.y);
          if (dXZ < band.minD || dXZ > band.maxD || dy > band.maxDY) continue;
          pool.push({ m, w: 1 / (1 + Math.abs(dXZ - (pKind === 'floor' ? 7.5 : 6.5)) * 0.28) });
        }
        // Shuffle-try top weighted candidates until one passes full clearance check
        for (let tries = 0; tries < 18 && pool.length; tries++) {
          let total = 0; for (const e of pool) total += e.w;
          let r = rng.range(0, total), pickIdx = pool.length - 1;
          for (let i = 0; i < pool.length; i++) { r -= pool[i].w; if (r <= 0) { pickIdx = i; break; } }
          const cand = pool[pickIdx].m;
          pool.splice(pickIdx, 1);
          const chk = fullMountCheck(cand);
          if (chk) { chosen = cand; chosenCheck = chk; break; }
        }
        if (chosen) break;
      }
    }
    if (!chosen) return null;

    const { nx, nz, tx, tz, floorY } = chosen;
    const fx = chosenCheck.fTrue.x, fz = chosenCheck.fTrue.z;
    const width = 1.02, height = 2.06, theta = Math.atan2(nx, nz);
    const leafOff = 0.06;
    const hx = fx - tx * (width / 2) + nx * leafOff, hz = fz - tz * (width / 2) + nz * leafOff;
    const plateText = pKind === 'floor' ? FLOOR_PLATES[Math.floor(rng.next() * FLOOR_PLATES.length)] : ROOM_PLATES[Math.floor(rng.next() * ROOM_PLATES.length)];
    const matKey = pKind === 'floor' ? 'doorGreen' : (rng.chance(0.28) ? 'doorBlue' : 'doorWood');
    const label = pKind === 'floor' ? `楼道里标着「${plateText}」的铁门` : `墙上多出来的「${plateText}」木门`;

    const door = createDoor(ctx, {
      id: 'portal-door-' + (++portalSeq),
      hx, hy: floorY, hz, width, height, thick: 0.055,
      closedRotY: theta, openDelta: -1.62, initialAngle: 0,
      matKey, locked: false, label,
      aptIndex: chosen.aptIndex >= 0 ? chosen.aptIndex : -1
    });
    door.open = false; door.everOpened = false; door.autoClose = false; door.keepOpen = true; door.autoTimer = 0;
    door.lockText = ''; door.isBackroomsPortal = true; door.portalKind = pKind;

    // Frame, dark recess plane & number plate (static relative to true wall face, separate from swinging door group)
    const decor = new THREE.Group();
    decor.position.set(fx, floorY, fz);
    decor.rotation.y = theta;
    decor.userData.isPortalDecor = true;
    const mk = (w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g.toNonIndexed(); };
    // Jambs/lintel span local z = 0..0.105 (flush on wall face, surrounding closed leaf at 0.0325..0.0875 with zero overlap)
    const jambGeos = [mk(0.08, 2.14, 0.105, -0.55, 1.07, 0.0525), mk(0.08, 2.14, 0.105, 0.55, 1.07, 0.0525), mk(1.18, 0.08, 0.105, 0, 2.10, 0.0525)];
    const frameMesh = new THREE.Mesh(mergeGeometries(jambGeos, false), pKind === 'floor' ? ctx.materials.ironGreen : ctx.materials.woodFrame);
    jambGeos.forEach(g => g.dispose());
    frameMesh.castShadow = false; frameMesh.receiveShadow = true;
    decor.add(frameMesh);

    // Dark doorway backing sits 2.4cm proud of outermost wall collider face (clears ~1cm visual wall liners, stays 8.5mm behind closed leaf),
    // and tucks 5mm behind jamb/lintel inner faces so no wall paint shows through an open doorway.
    const darkPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.03, 2.065), darkRecessMat);
    darkPlane.position.set(0, 1.0325, 0.024);
    decor.add(darkPlane);

    const plate = makePlateMesh(plateText, pKind === 'floor' ? 'floor' : 'room', pKind === 'floor' ? 0.26 : 0.32, pKind === 'floor' ? 0.26 : 0.21);
    plate.position.set(0, pKind === 'floor' ? 2.36 : 2.30, 0.016);
    plate.rotation.z = (rng.next() - 0.5) * 0.14;
    decor.add(plate);
    ctx.scene.add(decor);

    const entry = ENTRY_POINTS[pKind];
    const ep = pKind === 'floor' ? ENTRY_POINTS.floor : ENTRY_POINTS.room;
    const portal = {
      id: 'portal-' + portalSeq,
      kind: pKind,
      source,
      door,
      decorGroup: decor,
      plateText,
      darkBound: opts.darkBound !== undefined ? !!opts.darkBound : !(source === 'debug' || source === 'test'),
      face: { x: fx, z: fz },
      nx, nz, tx, tz,
      floorY,
      mainApproach: chosenCheck.mainApproach,
      backSpawn: ep.pos.clone(),
      backFacing: ep.facing.clone(),
      backReturnDoor: entry.door,
      aptIndex: chosen.aptIndex,
      roomId: chosen.roomId,
      roomName: chosen.roomName,
      zone: chosen.zone,
      createdAt: ctx.game ? ctx.game.playTime : 0,
      openDelay: opts.instantOpen ? -1 : rng.range(0.7, 1.7),
      pendingOpen: !opts.instantOpen,
      removed: false,
      pendingRemoval: false,
      keySoundTimer: 5 + rng.next() * 6,
      lastEnteredAt: -1
    };
    door.portalRef = portal;
    if (opts.instantOpen) {
      door.open = true; door.everOpened = true; door.angle = door.openDelta * 0.85; door.targetAngle = door.angle;
      door.group.rotation.y = theta + door.angle;
    }
    activePortals.push(portal);
    state.spawnedTotal++;
    if (!opts.silent) {
      if (ctx.audio && ctx.audio.playClip) {
        ctx.audio.playClip('door_creak', { pos: { x: fx + nx * 0.2, y: floorY + 1.15, z: fz + nz * 0.2 }, volume: 0.8, refDist: 3.2, maxDist: 55, rolloff: 0.9, tag: 'portal_materialize' });
      }
    }
    return portal;
  }

  function removePortal(p) {
    if (!p || p.removed) return false;
    // Central safety guard: never remove a portal needed by a player inside or by uncollected keys inside
    if (isPlayerInsideBackrooms() || hasUncollectedKeysInsideBackrooms()) return false;
    p.removed = true;
    let idx;
    while ((idx = ctx.doors.indexOf(p.door)) >= 0) ctx.doors.splice(idx, 1);
    for (const obj of [p.door.mesh, p.door.hitBox]) {
      while ((idx = ctx.interactables.indexOf(obj)) >= 0) ctx.interactables.splice(idx, 1);
      obj.userData.active = false; obj.userData.dead = true; obj.userData.interact = null;
    }
    const geos = new Set();
    for (const grp of [p.door.group, p.decorGroup]) {
      grp.traverse(o => { if (o.geometry) geos.add(o.geometry); });
      if (grp.parent) grp.parent.remove(grp);
    }
    geos.forEach(g => g.dispose());
    if (p.decorGroup) {
      p.decorGroup.traverse(o => {
        if (o.userData && o.userData.plateMat) {
          if (o.userData.plateMat.map) o.userData.plateMat.map.dispose();
          o.userData.plateMat.dispose();
        }
      });
    }
    const ai = activePortals.indexOf(p);
    if (ai >= 0) activePortals.splice(ai, 1);
    state.removedTotal++;
    return true;
  }

  function isPlayerInsideBackrooms() {
    return !!(ctx.player && api.contains(ctx.player.pos));
  }

  const tmpItemPos = new THREE.Vector3();
  function hasUncollectedKeysInsideBackrooms() {
    const g = ctx.game;
    if (!g || !g.keyItems) return false;
    for (const [kid, it] of g.keyItems) {
      if (!it || it.taken || g.keysHeld.has(kid)) continue;
      if (!it.group) continue;
      it.group.updateWorldMatrix(true, false);
      it.group.getWorldPosition(tmpItemPos);
      if (api.contains(tmpItemPos)) return true;
    }
    return false;
  }

  function pathLength(points, fromPos) {
    let len = 0, px = fromPos.x, py = fromPos.y, pz = fromPos.z;
    for (const p of (points || [])) {
      len += Math.hypot(p.x - px, (p.y - py) * 1.3, p.z - pz);
      px = p.x; py = p.y; pz = p.z;
    }
    return len;
  }

  const reachMemo = new Map();
  let reachMemoAt = -1e9;
  function evaluateBackroomsTarget(targetPos, fromPos) {
    if (!targetPos || !fromPos || !api.contains(targetPos) || !ctx.navGraph) return { reachable: false, distance: Infinity };
    const nowMs = performance.now();
    const key = `${targetPos.x.toFixed(1)},${targetPos.z.toFixed(1)}|${fromPos.x.toFixed(1)},${fromPos.z.toFixed(1)},${fromPos.y.toFixed(1)}|${activePortals.length}|${secretOpener.target > 0.5 ? 1 : 0}`;
    if (nowMs - reachMemoAt < 180 && reachMemo.has(key)) return reachMemo.get(key);
    if (nowMs - reachMemoAt >= 180) { reachMemo.clear(); reachMemoAt = nowMs; }

    const navOpts = { forPlayer: true, forDetector: true };
    let result = { reachable: false, distance: Infinity };
    if (api.contains(fromPos)) {
      const r = ctx.navGraph.findPath(fromPos, targetPos, navOpts);
      if (r && r.reachable) {
        const d = pathLength(r.points, fromPos) || Math.hypot(targetPos.x - fromPos.x, targetPos.z - fromPos.z);
        result = { reachable: true, distance: Math.max(0.4, d) };
      }
    } else {
      for (const p of activePortals) {
        if (p.removed || !ctx.doors.includes(p.door)) continue;
        const rm = ctx.navGraph.findPath(fromPos, p.mainApproach, navOpts);
        if (!rm || !rm.reachable) continue;
        const rl = ctx.navGraph.findPath(p.backSpawn, targetPos, navOpts);
        if (!rl || !rl.reachable) continue;
        const d = (pathLength(rm.points, fromPos) || 2) + 2.4 + (pathLength(rl.points, p.backSpawn) || Math.hypot(targetPos.x - p.backSpawn.x, targetPos.z - p.backSpawn.z));
        if (d < result.distance) result = { reachable: true, distance: d };
      }
    }
    reachMemo.set(key, result);
    return result;
  }

  function teleportPlayerFeet(x, y, z, fx, fz) {
    const player = ctx.player;
    if (!player) return;
    const len = Math.hypot(fx, fz) || 1;
    const dirX = fx / len, dirZ = fz / len;
    if (player.mode !== 'walk') player.mode = 'walk';
    player.pos.set(x, y, z);
    player.vel.set(dirX * 0.8, 0, dirZ * 0.8);
    player.vy = 0;
    player.yaw = Math.atan2(-dirX, -dirZ);
    player.pitch = 0;
    player.eyeSmoothY = y + player.eyeHeight;
    player.updateCamera(0);
    player.updateFlashlight(0);
    if (player.flashDir) player.flashDir.set(dirX, 0, dirZ);
  }

  function findStandableNear(x, z, floorY, nx, nz) {
    for (const d of [1.1, 1.3, 0.95, 1.55, 1.85]) {
      const px = x + nx * d, pz = z + nz * d;
      if (passablePoint(ctx, px, pz, floorY, 0.26)) return { x: px, z: pz };
    }
    const np = ctx.navGraph && ctx.navGraph.nearestPassablePoint ? ctx.navGraph.nearestPassablePoint(x + nx * 1.2, z + nz * 1.2, floorY, 0.25) : null;
    if (np) return { x: np.x, z: np.z };
    return { x: x + nx * 1.1, z: z + nz * 1.1 };
  }

  function returnToBuilding(backDoorId) {
    const g = ctx.game;
    if (!ctx.player || !g) return false;
    if (g.punishment && g.punishment.active) return false; // punishment maze only exits via its own exit door
    const insideBR = isPlayerInsideBackrooms() && !inMazeBounds(ctx.player.pos);
    if (!insideBR) return false;

    const wantWing = backDoorId === 'backdoor-room-wing' ? 'room' : 'floor';
    const live = activePortals.filter(p => !p.removed && ctx.doors.includes(p.door));
    let target = live.find(p => p.id === state.lastEnteredPortalId && p.kind === wantWing)
      || live.find(p => p.kind === wantWing)
      || live.find(p => p.id === state.lastEnteredPortalId)
      || live[0]
      || null;

    if (!target) {
      // Absolute safety fallback (should never happen because portals are never removed while player inside)
      teleportPlayerFeet(0, 0, 2.2, 0, -1);
      portalCooldown = 1.2;
      return true;
    }

    const stand = findStandableNear(target.face.x, target.face.z, target.floorY, target.nx, target.nz);
    teleportPlayerFeet(stand.x, target.floorY, stand.z, target.nx, target.nz);
    portalCooldown = 1.1;
    state.exitCount++;
    state.lastTransition = { dir: 'back_to_building', portalId: target.id, to: { x: stand.x, y: target.floorY, z: stand.z }, at: ctx.game.playTime };

    // Play the soft sound of the door closing behind player (spatialized just behind them)
    if (ctx.audio && ctx.audio.playClip) {
      ctx.audio.playClip('door_creak', {
        pos: { x: stand.x - target.nx * 1.3, y: target.floorY + 1.2, z: stand.z - target.nz * 1.3 },
        volume: 0.7, refDist: 2.0, maxDist: 25, tag: 'portal_return_creak'
      });
    }
    if (ctx.fireHook) ctx.fireHook('backroomsExit', { portalId: target.id, kind: target.kind });
    // Dark-bound doors vanish once player emerges into a lit building; unflagged test/debug doors stay put for repeat testing.
    if (!g.fullDark) markDarkBoundPortalsForCleanup();
    else cleanFlaggedPortals();
    return true;
  }

  // Spawn a real sudden door on an inside-building wall near the player; tries preferred kind then the other wing's door
  function spawnPortalNearPlayer(source = 'anomaly', preferredKind = null, opts = {}) {
    if (isPlayerInsideBackrooms()) return null;
    const first = preferredKind === 'floor' ? 'floor' : 'room';
    const second = first === 'floor' ? 'room' : 'floor';
    const kinds = preferredKind ? [first, second] : (rng.chance(0.5) ? ['room', 'floor'] : ['floor', 'room']);
    for (const k of kinds) {
      const p = spawnPortal(k, source, opts);
      if (p) {
        if (p.pendingOpen) {
          // Also trigger an early audible creak right at materialization so the player can orient toward it
          if (ctx.audio && ctx.audio.playClip) {
            ctx.audio.playClip('door_squeak', {
              pos: { x: p.face.x + p.nx * 0.25, y: p.floorY + 1.25, z: p.face.z + p.nz * 0.25 },
              volume: 0.92, rate: 0.88, refDist: 3.5, maxDist: 65, rolloff: 0.85, tag: 'portal_sudden_squeak'
            });
          }
        }
        return p;
      }
    }
    return null;
  }

  function cleanupPortalsOnDarkExit(darkBoundOnly = true) {
    // Explicit/manual cleanup: only removes portals when safe (player inside / uncollected keys inside -> keep).
    if (isPlayerInsideBackrooms() || hasUncollectedKeysInsideBackrooms()) return 0;
    let removed = 0;
    for (let i = activePortals.length - 1; i >= 0; i--) {
      const p = activePortals[i];
      if (darkBoundOnly && !p.darkBound) continue;
      if (removePortal(p)) removed++;
    }
    return removed;
  }

  // Event-driven dark-bound lifecycle: mark dark-bound portals to be removed as soon as safe; remove safe ones now.
  // (No periodic timer wipes unflagged doors, so a door never vanishes in front of a player still walking toward it.)
  function markDarkBoundPortalsForCleanup() {
    for (const p of activePortals.slice()) {
      if (p.removed || !p.darkBound) continue;
      p.pendingRemoval = true;
    }
    cleanFlaggedPortals();
  }
  function cleanFlaggedPortals() {
    for (let i = activePortals.length - 1; i >= 0; i--) {
      const p = activePortals[i];
      if (p.pendingRemoval && !p.removed) removePortal(p); // removePortal re-checks player/keys guards centrally
    }
  }

  // ======================================================================
  // 7.5 Caught-punishment maze ("不存在的房间" 惩罚迷宫) — separate underground wing at y = -66
  // Never overlaps the 13 classic backrooms rooms (y = -60) and NEVER linked into their nav graph.
  // Player keeps all keys & batteries; escapes by finding the green exit iron door at the far end of the maze.
  // ======================================================================
  const MZ_Y = -66, MZ_H = 2.65, MZ_T = 0.18;
  const MZ_N = 7, MZ_P = 2.6;
  const MZ_X0 = -((MZ_N * MZ_P) / 2), MZ_Z0 = -((MZ_N * MZ_P) / 2);
  const mzCellX = (c) => MZ_X0 + (c + 0.5) * MZ_P;
  const mzCellZ = (r) => MZ_Z0 + (r + 0.5) * MZ_P;
  const mzBounds = { minX: MZ_X0, maxX: MZ_X0 + MZ_N * MZ_P, minZ: MZ_Z0, maxZ: MZ_Z0 + MZ_N * MZ_P };
  const inMazeBounds = (pos) => !!(pos && pos.y >= MZ_Y - 1.4 && pos.y <= MZ_Y + MZ_H + 0.4 && pos.x >= mzBounds.minX - 0.3 && pos.x <= mzBounds.maxX + 0.3 && pos.z >= mzBounds.minZ - 0.3 && pos.z <= mzBounds.maxZ + 0.3);

  const mazeInfo = (() => {
    const mzRng = makeRng(((ctx.gameSeed || 20261225) ^ 0x6b3d19a5) >>> 0);
    const N = MZ_N;
    const openH = Array.from({ length: N }, () => Array(N - 1).fill(false)); // wall between (r,c) and (r,c+1): openH[r][c]
    const openV = Array.from({ length: N - 1 }, () => Array(N).fill(false)); // wall between (r,c) and (r+1,c): openV[r][c]
    const visited = Array.from({ length: N }, () => Array(N).fill(false));
    const stack = [[0, 0]];
    visited[0][0] = true;
    while (stack.length) {
      const [cr, cc] = stack[stack.length - 1];
      const nbs = [];
      if (cr > 0 && !visited[cr - 1][cc]) nbs.push([-1, 0]);
      if (cr < N - 1 && !visited[cr + 1][cc]) nbs.push([1, 0]);
      if (cc > 0 && !visited[cr][cc - 1]) nbs.push([0, -1]);
      if (cc < N - 1 && !visited[cr][cc + 1]) nbs.push([0, 1]);
      if (!nbs.length) { stack.pop(); continue; }
      const [dr, dc] = mzRng.pick(nbs);
      const nr = cr + dr, nc = cc + dc;
      if (dr === 1) openV[cr][cc] = true;
      else if (dr === -1) openV[nr][nc] = true;
      else if (dc === 1) openH[cr][cc] = true;
      else if (dc === -1) openH[nr][nc] = true;
      visited[nr][nc] = true;
      stack.push([nr, nc]);
    }
    // Carve 3 extra loops so paths breathe slightly while keeping strong maze dead-end structure
    for (let k = 0; k < 3; k++) {
      const r = mzRng.int(0, N - 2), c = mzRng.int(0, N - 2);
      if (mzRng.chance(0.5)) openH[r][c] = true; else openV[r][c] = true;
    }

    // BFS distances from start (0,0) to find farthest cell = exit cell
    const dist = Array.from({ length: N }, () => Array(N).fill(-1));
    dist[0][0] = 0;
    const q = [[0, 0]];
    for (let qi = 0; qi < q.length; qi++) {
      const [r, c] = q[qi];
      const nexts = [];
      if (c + 1 < N && openH[r][c]) nexts.push([r, c + 1]);
      if (c - 1 >= 0 && openH[r][c - 1]) nexts.push([r, c - 1]);
      if (r + 1 < N && openV[r][c]) nexts.push([r + 1, c]);
      if (r - 1 >= 0 && openV[r - 1][c]) nexts.push([r - 1, c]);
      for (const [nr, nc] of nexts) if (dist[nr][nc] < 0) { dist[nr][nc] = dist[r][c] + 1; q.push([nr, nc]); }
    }
    let exitCell = { r: N - 1, c: N - 1 }, bestD = -1;
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (dist[r][c] > bestD) { bestD = dist[r][c]; exitCell = { r, c }; }

    // Build maze interior walls via buildWall (visual = collision!) along grid lines, omitting carved passages
    const wallOpts = { y0: MZ_Y, h: MZ_H, thick: MZ_T, mat: brWallMat, dadoMat: null, skirtMat: null };
    // Horizontal lines z = const (separate cells in r): N+1 lines, each with N segments of length MZ_P
    for (let r = 0; r <= N; r++) {
      const zLine = MZ_Z0 + r * MZ_P;
      for (let c = 0; c < N; c++) {
        const hasOpening = r > 0 && r < N ? openV[r - 1][c] : false;
        const a = MZ_X0 + c * MZ_P, b = a + MZ_P;
        const ops = hasOpening ? [{ c: (a + b) / 2, w: 1.35, h: 2.25, frame: true, frameMat: 'woodFrame' }] : [];
        buildWall(ctx, { axis: 'x', fixed: zLine, a, b, openings: ops, ...wallOpts });
      }
    }
    // Vertical lines x = const (separate cells in c)
    for (let c = 0; c <= N; c++) {
      const xLine = MZ_X0 + c * MZ_P;
      for (let r = 0; r < N; r++) {
        const hasOpening = c > 0 && c < N ? openH[r][c - 1] : false;
        const a = MZ_Z0 + r * MZ_P, b = a + MZ_P;
        const ops = hasOpening ? [{ c: (a + b) / 2, w: 1.35, h: 2.25, frame: true, frameMat: 'woodFrame' }] : [];
        buildWall(ctx, { axis: 'z', fixed: xLine, a, b, openings: ops, ...wallOpts });
      }
    }

    // Continuous floor & ceiling slab + carpet + ceiling collider
    const pad = 0.35, bcx = (mzBounds.minX + mzBounds.maxX) / 2, bcz = (mzBounds.minZ + mzBounds.maxZ) / 2;
    const bw = mzBounds.maxX - mzBounds.minX + pad * 2, bd = mzBounds.maxZ - mzBounds.minZ + pad * 2;
    B.addBox('concrete', bcx, MZ_Y - 0.1, bcz, bw, 0.2, bd, { uvScale: 0.4 });
    B.addBox(brCarpetMat, bcx, MZ_Y + 0.002, bcz, bw, 0.005, bd, { uvScale: 0.55 });
    W.addFloor(mzBounds.minX - pad, mzBounds.maxX + pad, MZ_Y, mzBounds.minZ - pad, mzBounds.maxZ + pad, 'carpet');
    B.addBox(brCeilMat, bcx, MZ_Y + MZ_H + 0.08, bcz, bw, 0.16, bd, { uvScale: 0.6 });
    W.addCollider(mzBounds.minX - pad, mzBounds.maxX + pad, MZ_Y + MZ_H, MZ_Y + MZ_H + 0.5, mzBounds.minZ - pad, mzBounds.maxZ + pad, 'ceiling');

    // Exit placement: choose outer side of exitCell (prefer South or East outer perimeter)
    const er = exitCell.r, ec = exitCell.c;
    let exSide;
    if (er === N - 1) exSide = 'S'; else if (ec === N - 1) exSide = 'E'; else if (er === 0) exSide = 'N'; else exSide = 'W';
    return { openH, openV, startCell: { r: 0, c: 0 }, exitCell, exitDist: bestD, exSide };
  })();

  // Exit green iron door on the inner face of outer wall at exitCell. Swings inward into the room (away from wall, never clips).
  // Pressing E / walking open through it triggers completePunishment() to return player safely to main-building stairwell.
  const mzExitSetup = (() => {
    const { exitCell, exSide } = mazeInfo;
    const cx = mzCellX(exitCell.c), cz = mzCellZ(exitCell.r);
    let nx = 0, nz = 0, faceX = 0, faceZ = 0;
    if (exSide === 'S') { nx = 0; nz = -1; faceX = cx; faceZ = mzBounds.maxZ - MZ_T / 2; }
    else if (exSide === 'N') { nx = 0; nz = 1; faceX = cx; faceZ = mzBounds.minZ + MZ_T / 2; }
    else if (exSide === 'E') { nx = -1; nz = 0; faceX = mzBounds.maxX - MZ_T / 2; faceZ = cz; }
    else { nx = 1; nz = 0; faceX = mzBounds.minX + MZ_T / 2; faceZ = cz; }

    const theta = Math.atan2(nx, nz); // local +X of door -> (cos theta, -sin theta) = (nz, -nx) = (tx, tz) along wall; local +Z -> (nx, nz) into room
    const tx = nz, tz = -nx;
    const width = 1.06, leafW = width - 0.016;
    const leafOff = 0.07;
    const hx = faceX - tx * (leafW / 2) + nx * leafOff;
    const hz = faceZ - tz * (leafW / 2) + nz * leafOff;
    // Negative delta rotates local +X toward +Z(local) = +n (into cell, away from wall) — verified for all four sides.
    const door = createDoor(ctx, {
      id: 'maze-exit-door', hx, hy: MZ_Y, hz, width, height: 2.05, thick: 0.055,
      closedRotY: theta, openDelta: -1.45, initialAngle: 0, matKey: 'doorGreen', locked: false, label: '写着「出口」的绿色铁门'
    });
    door.aptIndex = -1; door.open = false; door.angle = 0; door.targetAngle = 0;
    door.portalBackRef = null; door.isMazeExitDoor = true;

    // Door frame surround + dark backdrop panel right behind door (covers solid wall face cleanly, reads as deep doorway when open)
    const decor = new THREE.Group();
    decor.position.set(faceX, MZ_Y, faceZ);
    decor.rotation.y = theta;
    const frameGeos = [
      [0.1, 2.16, 0.13, -0.56, 1.08, 0.065], [0.1, 2.16, 0.13, 0.56, 1.08, 0.065], [1.22, 0.09, 0.13, 0, 2.1, 0.065]
    ].map(([w, h, d, x, y, z]) => { const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed(); return g; });
    decor.add(new THREE.Mesh(mergeGeometries(frameGeos, false), ctx.materials.ironGreen));
    frameGeos.forEach(g => g.dispose());
    const backPlate = new THREE.Mesh(new THREE.PlaneGeometry(1.02, 2.05), darkRecessMat);
    backPlate.position.set(0, 1.025, 0.018); // behind closed leaf back face (0.07 - 0.0275 = 0.0425m)
    decor.add(backPlate);
    const plate = makePlateMesh('出口', 'exit', 0.42, 0.24);
    plate.position.set(0, 2.36, 0.08);
    decor.add(plate);
    ctx.scene.add(decor);

    // Creepy talismans / memorial plaques on random dead-end walls inside maze (non-emissive)
    const mzRng2 = makeRng(((ctx.gameSeed || 20261225) ^ 0x77c2) >>> 0);
    for (let i = 0; i < 14; i++) {
      const r = mzRng2.int(0, MZ_N - 1), c = mzRng2.int(0, MZ_N - 1);
      const side = mzRng2.int(0, 3);
      const ux = mzCellX(c), uz = mzCellZ(r);
      const pPlate = makePlateMesh(i % 3 === 0 ? '奠' : (i % 3 === 1 ? '静' : '回'), 'room', 0.3, 0.3);
      let px = ux, pz = uz, ry = 0;
      // Place on cell boundary wall faces cleanly
      if (side === 0) { px = ux; pz = mzCellZ(r) - MZ_P / 2 + MZ_T / 2 + 0.01; ry = 0; }
      else if (side === 1) { px = ux; pz = mzCellZ(r) + MZ_P / 2 - MZ_T / 2 - 0.01; ry = Math.PI; }
      else if (side === 2) { px = mzCellX(c) - MZ_P / 2 + MZ_T / 2 + 0.01; pz = uz; ry = Math.PI / 2; }
      else { px = mzCellX(c) + MZ_P / 2 - MZ_T / 2 - 0.01; pz = uz; ry = -Math.PI / 2; }
      // Only place if solid wall at that point (avoid carved doorway opening)
      const testP = { x: px, y: MZ_Y + 1.55, z: pz };
      if (wallSolidAtPoint(testP.x, testP.z, MZ_Y + 1.4)) {
        pPlate.position.set(px, MZ_Y + 1.58, pz);
        pPlate.rotation.y = ry;
        ctx.scene.add(pPlate);
      }
    }

    // Maze sound lamps (clap to light!) — ~12 bulbs distributed across corridors
    for (let r = 0; r < MZ_N; r++) for (let c = 0; c < MZ_N; c++) {
      if ((r * MZ_N + c) % 4 !== 0 && !(r === 0 && c === 0)) continue;
      ctx.addLamp({
        pos: [mzCellX(c), MZ_Y + MZ_H - 0.1, mzCellZ(r)], color: 0xffc678, intensity: 1.15, distance: 9.5,
        kind: 'sound', zone: 'apt', noCeilingCord: true, shade: false, pullCord: false
      });
    }

    // Two small battery stools tucked in cell corners (never block corridor centers) -> player never soft-locked without light
    const batCells = [{ r: Math.min(MZ_N - 1, 2), c: Math.max(0, Math.min(MZ_N - 1, 4)) }, { r: Math.max(0, exitCell.r - 1), c: Math.max(0, exitCell.c - 1) }];
    for (let bi = 0; bi < batCells.length; bi++) {
      const bc = batCells[bi];
      const sx = mzCellX(bc.c) + MZ_P * 0.28, sz = mzCellZ(bc.r) + MZ_P * 0.28;
      B.addBox('woodDark', sx, MZ_Y + 0.36, sz, 0.32, 0.04, 0.32);
      for (const ox of [-0.12, 0.12]) for (const oz of [-0.12, 0.12]) B.addBox('woodDark', sx + ox, MZ_Y + 0.17, sz + oz, 0.03, 0.34, 0.03);
      W.addCollider(sx - 0.17, sx + 0.17, MZ_Y, MZ_Y + 0.4, sz - 0.17, sz + 0.17, 'stool');
      const anchor = new THREE.Group();
      anchor.position.set(sx, MZ_Y + 0.38, sz);
      ctx.scene.add(anchor);
      mgr.spawnLoot({ type: 'battery', label: '回廊矮凳上的 1 号电池', parent: anchor, localPos: new THREE.Vector3(0, 0.005, 0), isRevealed: () => true, aptIndex: -1 });
    }

    // Register maze cell waypoints into backroomsNavSpec (pure maze-internal links; ZERO links to main building or classic backrooms)
    const mzWaypoints = [];
    for (let r = 0; r < MZ_N; r++) for (let c = 0; c < MZ_N; c++) {
      const id = `MZ_${r}_${c}`;
      mzWaypoints.push({ id, x: mzCellX(c), y: MZ_Y, z: mzCellZ(r), props: { kind: 'mazeCell', isMazeCell: true, gridR: r, gridC: c } });
      ctx.backroomsNavSpec.waypoints.push(mzWaypoints[mzWaypoints.length - 1]);
    }
    const linkM = (a, b) => ctx.backroomsNavSpec.links.push([a, b, { mazeLink: true }]);
    for (let r = 0; r < MZ_N; r++) for (let c = 0; c < MZ_N; c++) {
      if (c + 1 < MZ_N && mazeInfo.openH[r][c]) linkM(`MZ_${r}_${c}`, `MZ_${r}_${c + 1}`);
      if (r + 1 < MZ_N && mazeInfo.openV[r][c]) linkM(`MZ_${r}_${c}`, `MZ_${r + 1}_${c}`);
    }
    // Link exit cell hub to a point right in front of exit door
    const frontPt = { x: faceX + nx * 0.85, z: faceZ + nz * 0.85 };
    ctx.backroomsNavSpec.waypoints.push({ id: 'MZ_exit_front', x: frontPt.x, y: MZ_Y, z: frontPt.z, props: { kind: 'mazeExitFront', isMazeCell: true } });
    ctx.backroomsNavSpec.links.push(['MZ_' + exitCell.r + '_' + exitCell.c, 'MZ_exit_front', { mazeLink: true }]);

    return { door, decor, nx, nz, frontPt, startCell: mazeInfo.startCell, exitCell };
  })();

  // Punishment runtime state & functions (event-driven, independent of fullDark / darkBound cleanup)
  const punishRuntime = { beaconTimer: 4.5, ambientTimer: 8.0, startGuardTimer: 0 };

  function startPunishment(kind = 'dark_chase') {
    const g = ctx.game, player = ctx.player;
    if (!g || !player || g.escaped || g.phase === 'finale') return false;
    if (g.punishment && g.punishment.active) return false;
    if (g.hide && g.hide.inCabinet && ctx.hideMgr) ctx.hideMgr.exit('entity_found');

    // Compute safe return point on main-building stairwell landing of player's floor before capture
    const fromFloorY = Math.max(0, Math.min(15, Math.round(player.pos.y / 3) * 3));
    const cands = [[0, fromFloorY, 2.1], [0, fromFloorY, 1.05], [1.1, fromFloorY, 1.1], [-1.1, fromFloorY, 1.1], [0, 0, 2.1]];
    let ret = { x: 0, y: fromFloorY, z: 2.1 };
    for (const [cx, cy, cz] of cands) {
      if (passablePoint(ctx, cx, cz, cy, 0.3)) { ret = { x: cx, y: cy, z: cz }; break; }
    }

    g.punishment = {
      active: true, reason: kind, startedAt: g.playTime,
      returnPos: ret, fromPos: { x: player.pos.x, y: player.pos.y, z: player.pos.z },
      mazePos: { x: mzCellX(mazeInfo.startCell.c), y: MZ_Y, z: mzCellZ(mazeInfo.startCell.r) }
    };
    g.caughtPunishCount = (g.caughtPunishCount || 0) + 1;

    // Make sure exit door starts closed each punishment
    const d = mzExitSetup.door;
    d.locked = false; d.open = false; d.angle = 0; d.targetAngle = 0; d.autoTimer = 0; d.spoofUntil = (g.playTime || 0) + 8;
    d.group.rotation.y = d.closedRotY;

    // Face along the open passage leading out of start cell
    let fx = 0, fz = 1;
    if (mazeInfo.openH[0][0]) { fx = 1; fz = 0; }
    else if (mazeInfo.openV[0][0]) { fx = 0; fz = 1; }
    teleportPlayerFeet(g.punishment.mazePos.x, MZ_Y, g.punishment.mazePos.z, fx, fz);
    portalCooldown = 2.2;
    punishRuntime.beaconTimer = 3.2;
    punishRuntime.ambientTimer = 7.5;
    state.punishmentCount = (state.punishmentCount || 0) + 1;

    if (ctx.audio) {
      ctx.audio.playClip('door_slam_heavy', { pos: { x: player.pos.x, y: MZ_Y + 1.5, z: player.pos.z }, volume: 1.0, refDist: 2.5, tag: 'punish_slam', priority: true });
      ctx.audio.playClip('temple_bell', { pos: { x: player.pos.x - fx * 4, y: MZ_Y + 1.6, z: player.pos.z - fz * 4 }, volume: 0.85, rate: 0.62, refDist: 3, maxDist: 60, rolloff: 0.8, reverbSend: 1.1, tag: 'punish_bell', priority: true });
    }
    if (player) player.shakeTime = Math.max(player.shakeTime || 0, 0.85);
    ctx.notify('［不存在的房间……跟着远处的钟声与敲门声找出口］', 5.0, true);
    if (g.addNoteToLog) {
      g.addNoteToLog('不存在的房间 · 回廊惩罚', '被它抓住后，醒来时在一间不在图纸上的迷宫回廊里。钥匙和电池都还在身上。每隔几秒远处会传来一声铜磬或敲门声——那是出口的方向。循着声音走出迷宫，推开写着「出口」的绿色铁门就能回到楼道。', 'place');
    }
    if (g.updateHUD) g.updateHUD(true);
    if (ctx.fireHook) ctx.fireHook('punishmentStart', { kind, count: g.caughtPunishCount });
    return true;
  }

  function completePunishment(reason = 'exit_door') {
    const g = ctx.game, player = ctx.player;
    if (!g || !player || !g.punishment || !g.punishment.active) return false;
    const ret = g.punishment.returnPos;
    let rx = ret.x, ry = ret.y, rz = ret.z;
    if (!passablePoint(ctx, rx, rz, ry, 0.28)) { rx = 0; ry = 0; rz = 2.1; }
    g.punishment = null;
    teleportPlayerFeet(rx, ry, rz, 0, -1);
    portalCooldown = 1.8;
    // Brief 25s breather after escaping maze so player isn't chain-caught immediately on the landing
    g.safeUntil = Math.max(g.safeUntil || 0, g.playTime + 25);
    state.punishmentExitCount = (state.punishmentExitCount || 0) + 1;
    state.lastPunishmentExitReason = reason;

    if (ctx.audio) {
      ctx.audio.playClip('door_slam_interior', { pos: { x: rx, y: ry + 1.2, z: rz - 1.2 }, volume: 0.8, tag: 'punish_return_door', priority: true });
    }
    ctx.notify('［推开铁门，你回到了老楼的楼道。］', 3.8, true);
    if (!g.fullDark) markDarkBoundPortalsForCleanup(); else cleanFlaggedPortals();
    if (g.updateHUD) g.updateHUD(true);
    if (ctx.fireHook) ctx.fireHook('punishmentEnd', { reason });
    return true;
  }

  function updatePunishment(dt, pPos) {
    const g = ctx.game, player = ctx.player;
    if (!g || !player || !g.punishment || !g.punishment.active) return;
    // Keep walk mode inside punishment maze (cannot fly through maze walls via V)
    if (player.mode === 'fly') { player.mode = 'walk'; }

    // If player somehow left maze bounds via external teleport/fly, resolve cleanly
    if (!api.contains(pPos) && player.pos.y > MZ_Y + 6) { completePunishment('left_maze_bounds'); return; }

    // Exit condition: interact/open the maze exit door OR step right up to its open threshold
    const d = mzExitSetup.door;
    const fp = mzExitSetup.frontPt;
    const nearFront = Math.hypot(pPos.x - fp.x, pPos.z - fp.z) < 0.95 && Math.abs(pPos.y - MZ_Y) < 1.2;
    if ((d.open && Math.abs(d.angle) > 0.35) || (d.open && nearFront)) {
      completePunishment('found_exit_door');
      return;
    }

    const elapsed = g.playTime - g.punishment.startedAt;
    if (elapsed > 180) { completePunishment('maze_time_release'); return; } // anti-stuck hard cap (timer pauses in modals)

    // Exit-direction sound beacons (real temple bell & wood knocks from beyond exit door -> player navigates maze by ear)
    punishRuntime.beaconTimer -= dt;
    if (punishRuntime.beaconTimer <= 0) {
      punishRuntime.beaconTimer = 6.5 + rng.next() * 3.5;
      if (ctx.audio) {
        const bPos = { x: d.hx + mzExitSetup.nx * 1.4, y: MZ_Y + 1.5, z: d.hz + mzExitSetup.nz * 1.4 };
        if (rng.chance(0.6)) {
          ctx.audio.playClip('temple_bell', { pos: bPos, volume: 0.72, rate: 0.92, refDist: 3.8, maxDist: 80, rolloff: 0.72, reverbSend: 0.9, tag: 'maze_exit_beacon' });
        } else {
          ctx.audio.playClip('knock_wood', { pos: bPos, volume: 0.95, rate: 0.9, refDist: 4.2, maxDist: 85, rolloff: 0.68, reverbSend: 0.8, tag: 'maze_exit_beacon' });
        }
      }
    }

    // Dread ambience inside maze: distant sobs, whispers or footsteps from behind/side corridors (no lethal entity inside maze)
    punishRuntime.ambientTimer -= dt;
    if (punishRuntime.ambientTimer <= 0) {
      punishRuntime.ambientTimer = 8 + rng.next() * 7;
      if (ctx.audio) {
        const yaw = player.yaw + (rng.chance(0.5) ? 1 : -1) * rng.range(1.4, 2.6);
        const p = { x: pPos.x - Math.sin(yaw) * 3.5, y: MZ_Y + 1.4, z: pPos.z - Math.cos(yaw) * 3.5 };
        const pickC = rng.pick(['sob_soft', 'whisper_creepy', 'wood_stress_2', 'breath_heavy']);
        ctx.audio.playClip(pickC, { pos: p, volume: 0.6, refDist: 1.8, maxDist: 28, tag: 'maze_dread' });
      }
    }
  }

  // ---------------- Dark-session hooks & internal state ----------------
  const darkTrack = { wasFullDark: false, timer: 0, guaranteeDone: false, guaranteeDelay: 7, nextAmbientAt: 34, altKind: 'room' };

  ctx.hooks.fullDarkEnter = ctx.hooks.fullDarkEnter || [];
  ctx.hooks.fullDarkExit = ctx.hooks.fullDarkExit || [];
  ctx.hooks.fullDarkEnter.push(() => {
    darkTrack.wasFullDark = true;
    darkTrack.timer = 0;
    darkTrack.guaranteeDone = false;
    darkTrack.guaranteeDelay = 5.5 + rng.next() * 4.5;
    darkTrack.nextAmbientAt = 30 + rng.next() * 16;
    // Alternate wing kinds across dark sessions so both impossible rooms & impossible floors appear naturally
    darkTrack.altKind = darkTrack.altKind === 'room' ? 'floor' : 'room';
    state.darkSessionCount++;
  });
  ctx.hooks.fullDarkExit.push(() => {
    darkTrack.wasFullDark = false;
    markDarkBoundPortalsForCleanup();
  });

  function hasDetector() {
    return !!((ctx.game && ctx.game.inventory && ctx.game.inventory.detector) || (ctx.detector3 && ctx.detector3.state && ctx.detector3.state.has));
  }

  function insideTriggerRect(pos, face, nx, nz, tx, tz, minAlong, maxAlong, maxLat) {
    const dx = pos.x - face.x, dz = pos.z - face.z;
    const along = dx * nx + dz * nz;
    const lat = Math.abs(dx * tx + dz * tz);
    return along >= minAlong && along <= maxAlong && lat <= maxLat;
  }

  let secWatchTimer = 0, lastSecretTargetOpen = false, slowCheckTimer = 0;

  const api = {
    floorY: FLOOR_Y,
    baseY: FLOOR_Y,
    rooms: ctx.backroomsRooms,
    roomMap,
    backDoorFloor, backDoorRoom,
    entryDoor: null, // legacy field intentionally null: rooftop green door no longer exists
    secretOpener,
    extraOpener: null,
    secretRoom: roomMap.get('br_r_secret'),
    extraWingRoom: null,
    detectorItem,
    detectorStandPos: new THREE.Vector3(18.5, FLOOR_Y + 0.78, 14.4),
    stashSlots: stashEntries,
    stairStashSlots,
    bonusLoot: allLoot,
    tables: tableMap,
    cabinets: backroomsCabinets,
    state,

    contains(pos) {
      if (!pos) return false;
      if (inMazeBounds(pos)) return true; // punishment maze wing at y=-66 is also part of the other-space domain
      if (pos.y < FLOOR_Y - 1.4 || pos.y > CEIL_Y + 0.35) return false;
      for (const r of ctx.backroomsRooms) {
        const wb = r._worldBounds;
        if (pos.x >= wb.minX - 0.3 && pos.x <= wb.maxX + 0.3 && pos.z >= wb.minZ - 0.3 && pos.z <= wb.maxZ + 0.3) return true;
      }
      return false;
    },

    isPlayerInside(pos) { return (pos || (ctx.player && ctx.player.pos)) ? api.contains(pos || ctx.player.pos) : false; },

    labelFor(pos) {
      if (inMazeBounds(pos)) return '不存在的房间 · 回廊迷宫';
      for (const r of ctx.backroomsRooms) {
        const wb = r._worldBounds;
        if (pos.x >= wb.minX - 0.1 && pos.x <= wb.maxX + 0.1 && pos.z >= wb.minZ - 0.1 && pos.z <= wb.maxZ + 0.1) return r.zoneLabel;
      }
      return '不存在的楼层 · 异空间';
    },

    isExtraWingOpen() { return true; },
    isSecretOpen() { return secretOpener.frac > 0.5 || secretOpener.target > 0.5; },
    openExtraWing() { return true; },
    openSecretChamber() { secretOpener.target = 1; },

    spawnPortalNearPlayer,
    spawnPortal,
    cleanupPortalsOnDarkExit,
    onDarkAnomalyCleanup: markDarkBoundPortalsForCleanup,
    getActivePortals() { return activePortals.filter(p => !p.removed).map(p => ({ ...p, face: { ...p.face } })); },
    getActivePortalObjects() { return activePortals.filter(p => !p.removed); },
    removePortalIfSafe: (p) => removePortal(p),
    buildPortalMountCatalog,
    _debug: { fullMountCheck, wallSolidBehind },

    returnToBuilding,
    startPunishment,
    completePunishment,
    isPunishmentActive() { return !!(ctx.game && ctx.game.punishment && ctx.game.punishment.active); },
    mazeInfo() {
      const d = mzExitSetup.door;
      return {
        floorY: MZ_Y, startCell: { ...mazeInfo.startCell }, exitCell: { ...mazeInfo.exitCell },
        shortestSteps: mazeInfo.exitDist,
        startPos: { x: mzCellX(mazeInfo.startCell.c), y: MZ_Y, z: mzCellZ(mazeInfo.startCell.r) },
        exitDoorId: d.id, exitDoorPos: { x: (d.hx + d.width * Math.cos(d.closedRotY) / 2), y: MZ_Y, z: d.hz },
        exitFront: { x: mzExitSetup.frontPt.x, y: MZ_Y, z: mzExitSetup.frontPt.z },
        bounds: { ...mzBounds }
      };
    },
    evaluateBackroomsTarget,
    isPointReachableFromPlayer(targetPos, fromPos) { return evaluateBackroomsTarget(targetPos, fromPos).reachable; },
    detectorDistanceTo(targetPos, fromPos) { const r = evaluateBackroomsTarget(targetPos, fromPos); return r.reachable ? r.distance : Infinity; },
    hasUncollectedKeysInside: hasUncollectedKeysInsideBackrooms,
    isReachableSlot(slotEntry, fromPos) {
      if (!slotEntry || !slotEntry.slot) return false;
      slotEntry.slot.parent.updateMatrixWorld(true);
      const wp = slotEntry.slot.localPos.clone().applyMatrix4(slotEntry.slot.parent.matrixWorld);
      return api.isPointReachableFromPlayer(wp, fromPos || (ctx.player && ctx.player.pos));
    },

    findNodeForPoint(pos) {
      if (!api.contains(pos)) return null;
      let best = null, bd = Infinity;
      const pool = pos.y < (MZ_Y + 3.5) ? waypoints.filter(w => w.props && w.props.isMazeCell) : waypoints.filter(w => !(w.props && w.props.isMazeCell));
      for (const w of pool) {
        const d = Math.hypot(w.x - pos.x, w.z - pos.z) + Math.abs(w.y - pos.y) * 2;
        if (d < bd) { bd = d; best = w.id; }
      }
      return best;
    },

    // Direct trigger helper for E on a return door or a portal door (used by main.js doInteract if needed)
    interactPortalDoor(door) {
      if (!door) return false;
      if (door.portalBackRef) return returnToBuilding(door.portalBackRef);
      return false;
    },

    update(dt) {
      portalCooldown = Math.max(0, portalCooldown - dt);
      const g = ctx.game, player = ctx.player;
      if (!g || !player) return;
      const pPos = player.pos;
      const inside = api.contains(pPos);
      updatePunishment(dt, pPos);

      // Keep return doors permanently open & unlocked so they can never trap player
      for (const rd of returnDoors) {
        const d = rd.door;
        if (!d.open || Math.abs(d.angle - d.openDelta) > 0.02) {
          d.open = true; d.locked = false; d.targetAngle = d.openDelta; d.angle = d.openDelta;
          d.group.rotation.y = d.closedRotY + d.angle;
        }
      }

      // Nav grid cache refresh if secret opener moved
      secWatchTimer += dt;
      if (secWatchTimer > 0.5) {
        secWatchTimer = 0;
        if (secretOpener.frac > 0.5) state.secretEverOpened = true;
        const isOpen = secretOpener.target > 0.5 || secretOpener.frac > 0.5;
        if (isOpen !== lastSecretTargetOpen) {
          lastSecretTargetOpen = isOpen;
          if (ctx.navGraph && ctx.navGraph.clearCache) ctx.navGraph.clearCache();
        }
      }

      // Portal lifecycle: self-opening & materialization
      for (const p of activePortals) {
        if (p.removed) continue;
        if (p.pendingOpen) {
          p.openDelay -= dt;
          if (p.openDelay <= 0) {
            p.pendingOpen = false;
            const d = p.door;
            d.open = true; d.everOpened = true;
            d.targetAngle = d.openDelta * 0.86;
            if (ctx.audio && ctx.audio.playClip) {
              ctx.audio.playClip('door_squeak', {
                pos: { x: p.face.x + p.nx * 0.2, y: p.floorY + 1.2, z: p.face.z + p.nz * 0.2 },
                volume: 0.85, rate: 0.9, refDist: 3.2, maxDist: 60, rolloff: 0.85, tag: 'portal_self_open'
              });
            }
            if (ctx.onSoundAt) ctx.onSoundAt(new THREE.Vector3(p.face.x + p.nx * 0.4, p.floorY, p.face.z + p.nz * 0.4), 0.55);
          }
        }
        // Periodic faint positional creak from portals holding uncollected relocated keys so player can locate them by ear
        if (hasUncollectedKeysInsideBackrooms() && !inside && p.door.open === false && !p.pendingOpen) {
          p.keySoundTimer -= dt;
          if (p.keySoundTimer <= 0) {
            p.keySoundTimer = 13 + rng.next() * 7;
            const dP = Math.hypot(p.face.x - pPos.x, p.face.z - pPos.z);
            if (dP < 34 && ctx.audio && ctx.audio.playClip) {
              ctx.audio.playClip('key_jingle_short', {
                pos: { x: p.face.x + p.nx * 0.25, y: p.floorY + 1.0, z: p.face.z + p.nz * 0.25 },
                volume: 0.5, refDist: 3.0, maxDist: 38, rolloff: 1.0, tag: 'portal_key_beacon'
              });
            }
          }
        }
      }

      // Seamless threshold transitions (bidirectional, cooldown + disjoint zones prevent ping-pong)
      if (portalCooldown <= 0 && !gameSafeInCabinet(g) && !g.modalOpen) {
        if (!inside) {
          for (const p of activePortals) {
            if (p.removed || !ctx.doors.includes(p.door)) continue;
            if (Math.abs(pPos.y - p.floorY) > 1.25) continue;
            const d = p.door;
            const openEnough = d.open && Math.abs(d.angle) > 0.22;
            if (!openEnough) continue;
            if (insideTriggerRect(pPos, p.face, p.nx, p.nz, p.tx, p.tz, 0.04, 0.74, 0.54)) {
              player._lastMainFloorY = p.floorY;
              const bs = p.backSpawn;
              teleportPlayerFeet(bs.x, FLOOR_Y, bs.z, p.backFacing.x, p.backFacing.z);
              portalCooldown = 1.05;
              state.enterCount++;
              state.lastEnteredPortalId = p.id;
              p.lastEnteredAt = g.playTime;
              state.lastTransition = { dir: 'into_backrooms', portalId: p.id, kind: p.kind, from: { x: p.face.x, y: p.floorY, z: p.face.z }, to: { x: bs.x, y: FLOOR_Y, z: bs.z }, at: g.playTime };
              // Door closes softly behind you once you step into the impossible space
              d.open = false; d.targetAngle = 0;
              if (ctx.audio && ctx.audio.playClip) {
                ctx.audio.playClip('door_creak', {
                  pos: { x: bs.x - p.backFacing.x * 1.4, y: FLOOR_Y + 1.15, z: bs.z - p.backFacing.z * 1.4 },
                  volume: 0.62, refDist: 2.2, maxDist: 18, tag: 'portal_enter_close'
                });
              }
              if (!state.discovered) {
                state.discovered = true;
                state.visits++;
                if (g.addNoteToLog) g.addNoteToLog('门牌抄错了？', '两条走廊是通的。我兜了一圈，又走回了同一扇铁门。门上写着「回楼道」。', 'place');
              }
              if (ctx.fireHook) ctx.fireHook('backroomsEnter', { portalId: p.id, kind: p.kind });
              break;
            }
          }
        } else {
          for (const rd of returnDoors) {
            const tx = rd.tx, tz = rd.tz;
            if (Math.abs(pPos.y - rd.floorY) > 1.5) continue;
            if (insideTriggerRect(pPos, rd.face, rd.nx, rd.nz, tx, tz, 0.04, 0.88, 0.58)) {
              returnToBuilding(rd.id);
              break;
            }
          }
        }
      }

      // Periodic retry of flagged pending-removal portals (removes them only once player/keys guards allow)
      slowCheckTimer += dt;
      if (slowCheckTimer >= 0.6) {
        slowCheckTimer = 0;
        cleanFlaggedPortals();
        if ((g.phase === 'finale' || g.escaped) && !state._finalePortalsCleaned) {
          state._finalePortalsCleaned = true;
          markDarkBoundPortalsForCleanup();
        }
      }

      // Full-dark spontaneous portal spawning (guarantee while detector uncollected + restrained occasional extras)
      if (g.fullDark && g.phase !== 'finale' && !g.escaped && !(g.punishment && g.punishment.active)) {
        if (!darkTrack.wasFullDark) {
          darkTrack.wasFullDark = true; darkTrack.timer = 0; darkTrack.guaranteeDone = false;
          darkTrack.guaranteeDelay = 5.5 + rng.next() * 4.5; darkTrack.nextAmbientAt = 30 + rng.next() * 16;
        }
        darkTrack.timer += dt;
        if (!inside && !darkTrack.guaranteeDone && !hasDetector() && darkTrack.timer >= darkTrack.guaranteeDelay) {
          const liveCount = activePortals.length;
          if (liveCount < 1) {
            const sp = spawnPortalNearPlayer('guarantee', darkTrack.altKind, { maxPortals: 2 });
            if (sp) { state.guaranteeCount++; darkTrack.guaranteeDone = true; }
            else darkTrack.timer = darkTrack.guaranteeDelay - 3.0; // retry in 3s if walls around player were crowded
          } else {
            darkTrack.guaranteeDone = true;
          }
        }
        if (!inside && darkTrack.timer >= darkTrack.nextAmbientAt) {
          darkTrack.nextAmbientAt = darkTrack.timer + 32 + rng.next() * 20;
          if (activePortals.length < 2 && rng.chance(0.42)) spawnPortalNearPlayer('ambient', rng.chance(0.5) ? 'floor' : 'room', { maxPortals: 2 });
        }
      } else {
        darkTrack.wasFullDark = false;
      }

      // Ambient interior wind loop only while inside backrooms (positional & soft)
      if (ctx.audio && ctx.audio.ready) {
        if (inside && (!state.windVoice || state.windVoice.stopped)) {
          state.windVoice = ctx.audio.playClip('wind_interior', { pos: { x: pPos.x + 2, y: FLOOR_Y + 2.3, z: pPos.z }, volume: 0.24, loop: true, refDist: 6, maxDist: 28, rolloff: 1.0, tag: 'backrooms_wind' });
        } else if (inside && state.windVoice && !state.windVoice.stopped) {
          state.windVoice.setPos({ x: pPos.x + 1.5, y: FLOOR_Y + 2.3, z: pPos.z + 1 });
        } else if (!inside && state.windVoice && !state.windVoice.stopped) {
          state.windVoice.stop(0.8);
          state.windVoice = null;
        }
      }
    }
  };

  function gameSafeInCabinet(g) { return !!(g.hide && g.hide.inCabinet); }

  ctx.backrooms3 = api;
  return api;
}
