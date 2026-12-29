// Global waypoint graph + local 0.2m collision-grid BFS for cross-room, cross-floor & stair navigation.
// Used by: entity searching/chasing, key relocation reachability audit, detector key filter, escape routing.

export function passablePoint(ctx, x, z, yRef, radius = 0.27) {
  const W = ctx.world;
  const gr = W.groundAt(x, z, Math.min(0.14, radius * 0.5), yRef + 0.04, 0.38);
  if (gr.y < -500 || Math.abs(gr.y - yRef) > 0.13) return false;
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
  for (const d of ctx.doors) {
    if (!d.locked) continue; // unlocked doors can be pushed/opened by player & entity -> passable for reachability graph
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

function nearestPassablePoint(ctx, x, z, yRef, radius = 0.27, maxR = 1.2) {
  if (passablePoint(ctx, x, z, yRef, radius)) return { x, z };
  for (let r = 0.2; r <= maxR + 1e-6; r += 0.2) {
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const nx = x + Math.cos(ang) * r, nz = z + Math.sin(ang) * r;
      if (passablePoint(ctx, nx, nz, yRef, radius)) return { x: nx, z: nz };
    }
  }
  return null;
}

class MinHeap {
  constructor() { this.a = []; }
  push(item) {
    const a = this.a; a.push(item);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p].f <= a[i].f) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop() {
    const a = this.a; if (!a.length) return null;
    const top = a[0], last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      while (true) {
        const l = i * 2 + 1, r = l + 1; let m = i;
        if (l < a.length && a[l].f < a[m].f) m = l;
        if (r < a.length && a[r].f < a[m].f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
  get size() { return this.a.length; }
}

function planRectWorld(side, u0, u1, z0, z1) {
  const xa = side * (2.2 + u0), xb = side * (2.2 + u1);
  return { minX: Math.min(xa, xb), maxX: Math.max(xa, xb), minZ: z0, maxZ: z1 };
}

export function createNavGraph(ctx) {
  const W = ctx.world;
  const nodes = new Map();
  const roomHubByRoom = new WeakMap();
  const roomGridCache = new Map(); // roomKey -> local grid descriptor
  const distFieldCache = new Map(); // cacheKey|goalIdx -> { at, dist }

  function addNode(id, x, y, z, props = {}) {
    if (nodes.has(id)) return nodes.get(id);
    const n = { id, x, y, z, links: [], ...props };
    nodes.set(id, n);
    if (n.room && n.kind === 'roomHub') roomHubByRoom.set(n.room, n);
    return n;
  }

  function addLink(aId, bId, opts = {}) {
    const A = nodes.get(aId), B = nodes.get(bId);
    if (!A || !B) return;
    const cost = Math.hypot(A.x - B.x, A.z - B.z) + Math.abs(A.y - B.y) * 1.4 + (opts.extraCost || 0);
    A.links.push({ to: bId, cost, ...opts });
    if (!opts.oneWay) B.links.push({ to: aId, cost, ...opts });
  }

  function localGrid(room) {
    const key = (room._navKey || (room._navKey = (room.aptIndex ?? -1) + ':' + room.id + ':' + (room.floorY || 0).toFixed(2)));
    if (roomGridCache.has(key)) return roomGridCache.get(key);
    const wb = room._worldBounds || planRectWorld(room.side ?? 1, room.u0, room.u1, room.z0, room.z1);
    room._worldBounds = wb;
    const CS = 0.2, yRef = room.floorY, rad = 0.25;
    const minX = wb.minX + 0.06, maxX = wb.maxX - 0.06, minZ = wb.minZ + 0.06, maxZ = wb.maxZ - 0.06;
    const ix0 = Math.floor(minX / CS), iz0 = Math.floor(minZ / CS);
    const nx = Math.max(1, Math.floor((maxX - minX) / CS)), nz = Math.max(1, Math.floor((maxZ - minZ) / CS));
    const pass = new Uint8Array(nx * nz);
    for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
      const x = (ix0 + ix) * CS, z = (iz0 + iz) * CS;
      if (passablePoint(ctx, x, z, yRef, rad)) pass[iz * nx + ix] = 1;
    }
    const g = { CS, ix0, iz0, nx, nz, yRef, pass, wb, key };
    roomGridCache.set(key, g);
    return g;
  }

  function cellIdx(g, x, z) {
    const ix = Math.round(x / g.CS) - g.ix0, iz = Math.round(z / g.CS) - g.iz0;
    return { ix, iz, in: ix >= 0 && ix < g.nx && iz >= 0 && iz < g.nz };
  }

  function nearestFreeCell(g, x, z) {
    const c = cellIdx(g, x, z);
    if (c.in && g.pass[c.iz * g.nx + c.ix]) return c.iz * g.nx + c.ix;
    for (let r = 1; r <= 8; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const nx = c.ix + dx, nz = c.iz + dz;
        if (nx < 0 || nx >= g.nx || nz < 0 || nz >= g.nz) continue;
        if (g.pass[nz * g.nx + nx]) return nz * g.nx + nx;
      }
    }
    return -1;
  }

  // BFS distance field from a goal position over room walk grid (8-way with corner check)
  function distField(g, goalX, goalZ, useTTL = true) {
    const gi = nearestFreeCell(g, goalX, goalZ);
    if (gi < 0) return null;
    const ck = g.key + '|' + gi;
    if (useTTL && distFieldCache.has(ck)) {
      const e = distFieldCache.get(ck);
      if (performance.now() - e.at < 5000) return e;
      distFieldCache.delete(ck);
    }
    const { nx, nz, pass } = g;
    const dist = new Int32Array(nx * nz).fill(-1);
    const q = new Int32Array(nx * nz);
    let qh = 0, qt = 0;
    q[qt++] = gi; dist[gi] = 0;
    const dirs = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1], [1, -1, 1], [-1, 1, 1], [-1, -1, 1]];
    while (qh < qt) {
      const ci = q[qh++], cx = ci % nx, cz = (ci / nx) | 0;
      const nd = dist[ci] + 10;
      for (let d = 0; d < 8; d++) {
        const [dx, dz] = dirs[d];
        const xx = cx + dx, zz = cz + dz;
        if (xx < 0 || xx >= nx || zz < 0 || zz >= nz) continue;
        const ni = zz * nx + xx;
        if (!pass[ni] || dist[ni] !== -1) continue;
        if (dx !== 0 && dz !== 0 && (!pass[cz * nx + xx] || !pass[zz * nx + cx])) continue;
        dist[ni] = nd;
        q[qt++] = ni;
      }
    }
    const entry = { at: performance.now(), dist, gi };
    if (distFieldCache.size > 80) distFieldCache.clear();
    distFieldCache.set(ck, entry);
    return entry;
  }

  // Local polyline path inside room between two world positions (avoids furniture colliders)
  function localRoomPath(room, fromPos, toPos, opts = {}) {
    const yRef = room.floorY;
    const g = localGrid(room);
    const field = distField(g, toPos.x, toPos.z, opts.useCache !== false);
    if (!field) return null;
    const startIdx = nearestFreeCell(g, fromPos.x, fromPos.z);
    if (startIdx < 0 || field.dist[startIdx] < 0) return null;

    const { nx, nz, CS } = g;
    const cellCenter = (idx) => {
      const ix = idx % nx, iz = (idx / nx) | 0;
      return { x: (g.ix0 + ix) * CS, y: yRef, z: (g.iz0 + iz) * CS };
    };
    const pts = [];
    let cur = startIdx, guard = 0;
    const startP = { x: fromPos.x, y: yRef, z: fromPos.z };
    pts.push(startP);
    while (cur !== field.gi && guard++ < 2000) {
      const cx = cur % nx, cz = (cur / nx) | 0;
      let best = -1, bestVal = field.dist[cur], bestScore = 1e9;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const xx = cx + dx, zz = cz + dz;
        if (xx < 0 || xx >= nx || zz < 0 || zz >= nz) continue;
        const ni = zz * nx + xx;
        if (field.dist[ni] < 0 || field.dist[ni] >= field.dist[cur]) continue;
        if (dx !== 0 && dz !== 0 && (!g.pass[cz * nx + xx] || !g.pass[zz * nx + cx])) continue;
        // tie-break towards target
        const cc = cellCenter(ni);
        const score = field.dist[ni] * 10 + Math.hypot(cc.x - toPos.x, cc.z - toPos.z);
        if (score < bestScore) { bestScore = score; best = ni; bestVal = field.dist[ni]; }
      }
      void bestVal;
      if (best < 0) break;
      const p = cellCenter(best);
      pts.push(p);
      cur = best;
      if (cur === field.gi) break;
    }
    const endPt = passablePoint(ctx, toPos.x, toPos.z, yRef, 0.22) ? { x: toPos.x, y: yRef, z: toPos.z } : cellCenter(field.gi);
    pts.push(endPt);
    // Simplify: drop intermediate points lying close to straight line segments
    const out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const prev = out[out.length - 1], next = pts[i + 1], curP = pts[i];
      // perpendicular distance of curP from prev->next
      const sx = next.x - prev.x, sz = next.z - prev.z, l2 = sx * sx + sz * sz;
      if (l2 < 0.04) continue;
      let t = ((curP.x - prev.x) * sx + (curP.z - prev.z) * sz) / l2;
      t = Math.max(0, Math.min(1, t));
      const perp = Math.hypot(curP.x - (prev.x + sx * t), curP.z - (prev.z + sz * t));
      // Only merge if segment prev->next stays passable (sample every 0.15m)
      if (perp < 0.16 && l2 < 2.2 * 2.2) {
        let ok = true;
        const steps = Math.ceil(Math.sqrt(l2) / 0.15);
        for (let s = 1; s < steps; s++) {
          const tt = s / steps;
          if (!passablePoint(ctx, prev.x + sx * tt, prev.z + sz * tt, yRef, 0.22)) { ok = false; break; }
        }
        if (ok) continue;
      }
      out.push(curP);
    }
    out.push(pts[pts.length - 1]);
    return out;
  }

  // Build graph ------------------------------------------------------------
  // 1. Stairwell core waypoints for levels k=0..5 and roof k=6
  const stairNodes = {};
  const snapY = (x, z, approxY) => {
    const g = W.groundAt(x, z, 0.12, approxY + 0.5, 0.65);
    return g.y > -500 ? g.y : approxY;
  };
  const S = (id, x, z, approxY) => addNode(id, x, snapY(x, z, approxY), z, { kind: 'stair' });

  for (let k = 0; k <= 6; k++) {
    const b = k * 3;
    stairNodes['c' + k] = S('S_c_' + k, 0, 1.05, b);
    if (k < 6) {
      stairNodes['w' + k] = S('S_w_' + k, -1.2, 1.1, b);
      stairNodes['e' + k] = S('S_e_' + k, 1.2, 1.1, b);
      stairNodes['s' + k] = S('S_s_' + k, 0, 4.7, b);
      addLink('S_c_' + k, 'S_w_' + k);
      addLink('S_c_' + k, 'S_e_' + k);
      addLink('S_c_' + k, 'S_s_' + k);
      addLink('S_w_' + k, 'S_s_' + k);
      addLink('S_e_' + k, 'S_s_' + k);

      const halfY = b + 1.5;
      const pA0 = S('S_A0_' + k, -1.05, -0.2, b);
      const pA1 = S('S_A1_' + k, -1.05, -1.1, b + 0.5);
      const pA2 = S('S_A2_' + k, -1.05, -1.95, b + 1.0);
      const pH1 = S('S_Hw_' + k, -1.05, -3.35, halfY);
      const pHm = S('S_Hm_' + k, 0, -4.3, halfY);
      const pH2 = S('S_He_' + k, 1.05, -3.35, halfY);
      const pB1 = S('S_B1_' + k, 1.05, -2.05, halfY + 0.5);
      const pB2 = S('S_B2_' + k, 1.05, -1.25, halfY + 1.0);
      void pA0; void pA1; void pA2; void pH1; void pHm; void pH2; void pB1; void pB2;
      addLink(pA0.id, pA1.id); addLink(pA1.id, pA2.id); addLink(pA2.id, pH1.id);
      addLink(pH1.id, pHm.id); addLink(pHm.id, pH2.id); addLink(pH1.id, pH2.id);
      addLink(pH2.id, pB1.id); addLink(pB1.id, pB2.id);
      // Flight B top lands at y = b+3 at z = -0.2 on landing of level k+1
      const topNode = S('S_Btop_' + k, 1.05, -0.2, b + 3.0);
      addLink(pB2.id, topNode.id);
      if (k < 5) {
        addLink(topNode.id, 'S_c_' + (k + 1));
        addLink(topNode.id, 'S_e_' + (k + 1));
        addLink('S_w_' + (k + 1), 'S_c_' + (k + 1));
      } else {
        // Top landing onto roof y=18 inside penthouse
        const roofIn = S('S_roofIn', 0, 0.95, 18.0);
        const roofDoorOut = S('S_roofDoorOut', 0, 2.9, 18.0);
        const roofTerr = S('S_roofTerr', 0, 3.6, 18.0);
        const roofDoor = ctx.doors.find(d => d.id === 'roof-door') || null;
        addLink(topNode.id, roofIn.id);
        addLink(topNode.id, 'S_roofIn', { oneWay: false });
        addLink(roofIn.id, roofDoorOut.id, { door: roofDoor, localRoom: null });
        addLink(roofDoorOut.id, roofTerr.id);
        stairNodes.roofIn = roofIn; stairNodes.roofTerr = roofTerr;
      }
      addLink('S_w_' + k, pA0.id);
      addLink('S_c_' + k, pA0.id);
      // East landing north point on level k connects to previous flight B top via (1.05, b, 1.1)
      const eNorth = S('S_eN_' + k, 1.05, -0.2, b);
      addLink(eNorth.id, 'S_e_' + k);
      addLink(eNorth.id, 'S_c_' + k);
      // Connect previous level's Flight B top node (same physical point as eNorth!) if exists
      if (k > 0) {
        const prevTop = nodes.get('S_Btop_' + (k - 1));
        if (prevTop) addLink(prevTop.id, eNorth.id);
      }
      void eNorth;
    }
  }
  // Link S_Btop_0..4 to floor landing nodes of level k+1 explicitly
  for (let k = 0; k < 5; k++) {
    addLink('S_Btop_' + k, 'S_c_' + (k + 1));
    addLink('S_Btop_' + k, 'S_e_' + (k + 1));
    addLink('S_Btop_' + k, 'S_w_' + (k + 1));
  }

  // Courtyard path nodes from 1F unit gate to courtyard gate & street
  const unitGate = ctx.doors.find(d => d.id === 'unit-gate') || null;
  const cPts = [
    ['C_unitIn', 0, 5.25, 0],
    ['C_thresh', 0, 6.35, 0.01],
    ['C_step1', 0, 6.85, -0.15],
    ['C_step2', 0, 7.35, -0.3],
    ['C_yard1', 0, 8.7, -0.45],
    ['C_yard2', 0, 13.5, -0.45],
    ['C_yard3', 0, 19.5, -0.45],
    ['C_yard4', 0, 24.3, -0.45],
    ['C_gateIn', 0, 25.5, -0.45]
  ];
  for (const [id, x, z, ay] of cPts) S(id, x, z, ay);
  addLink('S_s_0', 'C_unitIn');
  addLink('C_unitIn', 'C_thresh', { door: unitGate });
  for (let i = 1; i < cPts.length - 1; i++) addLink(cPts[i][0], cPts[i + 1][0]);
  // Courtyard open area side points for anomaly/whisper waypoints
  S('C_yardW', -5, 13, -0.45); S('C_yardE', 5, 13, -0.45);
  addLink('C_yard2', 'C_yardW'); addLink('C_yard2', 'C_yardE');

  // 2. Apartments: entry door nodes + room hubs + doorway threshold nodes
  const roomNodeMap = new Map(); // aptIndex:roomId -> hubNode
  const thresholdNodes = [];
  for (const apt of (ctx.apartments3 || [])) {
    const k = apt.k, side = apt.side;
    const ed = ctx.entryDoors3[apt.aptIndex];
    const y0 = apt.y0;
    const outN = addNode(`E_out_${apt.aptIndex}`, side * 1.35, y0, 1.1, { kind: 'doorway', aptIndex: apt.aptIndex });
    const inN = addNode(`E_in_${apt.aptIndex}`, apt.planToWorldX(0.62), y0, 1.1, { kind: 'foyerIn', rooms: [apt.foyer], aptIndex: apt.aptIndex });
    const stApproach = side < 0 ? 'S_w_' + k : 'S_e_' + k;
    addLink(stApproach, outN.id);
    addLink(outN.id, inN.id, { door: ed, entryDoor: true });

    for (const r of apt.rooms) {
      if (r.isSecret) continue;
      if (!r.freePoint) continue;
      const wx = apt.planToWorldX(r.freePoint.u), wz = r.freePoint.z;
      const hub = addNode(`H_${apt.aptIndex}_${r.id}`, wx, r.floorY, wz, { kind: 'roomHub', room: r, rooms: [r], aptIndex: apt.aptIndex, roomId: r.id });
      roomNodeMap.set(apt.aptIndex + ':' + r.id, hub);
      if (r.role === 'foyer') {
        addLink(inN.id, hub.id, { localRoom: r });
      }
    }
    // Connect foyer hub to entryIn if separate
    const fHub = roomNodeMap.get(apt.aptIndex + ':' + apt.foyer.id);
    if (fHub) addLink(inN.id, fHub.id, { localRoom: apt.foyer });

    // Doorway thresholds between rooms from plannedDoors
    (apt._plannedDoors || []).forEach((po, pi) => {
      const ra = apt._roomById.get(po.aId), rb = apt._roomById.get(po.bId);
      if (!ra || !rb || ra.isSecret || rb.isSecret || ra.isMezz || rb.isMezz) return;
      const thU = po.axis === 'z' ? po.fixedPlan : po.cPlan;
      const thZ = po.axis === 'z' ? po.cZ : po.fixedPlan;
      const tx = apt.planToWorldX(thU), tz = thZ;
      const ty = y0;
      const th = addNode(`T_${apt.aptIndex}_${pi}`, tx, ty, tz, { kind: 'threshold', rooms: [ra, rb], aptIndex: apt.aptIndex });
      thresholdNodes.push(th);
      // Find door object near threshold if a leaf door exists there
      let dObj = null;
      for (const d of ctx.doors) {
        if (d.aptIndex !== apt.aptIndex || !d.id.startsWith('int3-')) continue;
        if (Math.hypot(d.hx - tx, d.hz - tz) < 1.2) {
          const ex = d.hx + d.width * Math.cos(d.closedRotY), ez = d.hz - d.width * Math.sin(d.closedRotY);
          const mx = (d.hx + ex) / 2, mz = (d.hz + ez) / 2;
          if (Math.hypot(mx - tx, mz - tz) < 0.75) { dObj = d; break; }
        }
      }
      const hA = roomNodeMap.get(apt.aptIndex + ':' + ra.id), hB = roomNodeMap.get(apt.aptIndex + ':' + rb.id);
      if (hA) addLink(hA.id, th.id, { localRoom: ra, door: dObj, roomA: ra });
      if (hB) addLink(hB.id, th.id, { localRoom: rb, door: dObj, roomA: rb });
    });

    // Loft stairs link loftHall <-> loftMezz
    if (apt.loftStair) {
      const ls = apt.loftStair;
      const bN = addNode(`LS_b_${apt.aptIndex}`, ls.bottomX, ls.floorY, ls.bottomZ, { kind: 'loftStair', aptIndex: apt.aptIndex });
      const tN = addNode(`LS_t_${apt.aptIndex}`, ls.topX, ls.mezzY, ls.topZ, { kind: 'loftStair', aptIndex: apt.aptIndex });
      addLink(bN.id, tN.id, { loftStair: true });
      const mezzRoom = apt.rooms.find(r => r.isMezz);
      const hallRoom = apt.rooms.find(r => r.isLoftHall) || apt.rooms.find(r => r.id === ls.roomId) || apt.foyer;
      const hallHub = roomNodeMap.get(apt.aptIndex + ':' + hallRoom.id);
      if (hallHub) addLink(hallHub.id, bN.id, { localRoom: hallRoom });
      const mezzHub = mezzRoom ? roomNodeMap.get(apt.aptIndex + ':' + mezzRoom.id) : null;
      if (mezzHub) addLink(mezzHub.id, tN.id, { localRoom: mezzRoom });
      // Also link hallHub directly to nearest ground room hubs if loftHall lacks plannedDoors link? plannedDoors already links loftHall.
    }
  }

  // 3. Backrooms extra waypoints registered by backrooms.js (ctx.backroomsNavSpec)
  if (ctx.backroomsNavSpec) {
    for (const w of ctx.backroomsNavSpec.waypoints) {
      const kind = (w.props && w.props.kind) || 'backrooms';
      addNode(w.id, w.x, w.y, w.z, { ...w.props, kind });
    }
    for (const l of ctx.backroomsNavSpec.links) addLink(l[0], l[1], l[2] || {});
  }

  // Connect stair roof terrace to backrooms approach waypoints via explicit nav link ids from backrooms
  if (ctx.backroomsNavSpec && ctx.backroomsNavSpec.roofConnectIds) {
    for (const rid of ctx.backroomsNavSpec.roofConnectIds) {
      addLink('S_roofTerr', rid, {});
    }
  }
  // Courtyard gate links appended by finale once gate doors created
  function attachCourtyardGate(gateDoors) {
    S('C_gateMid', 0, 26.02, -0.45);
    S('C_gateOut', 0, 27.6, -0.45);
    addLink('C_gateIn', 'C_gateMid', { door: gateDoors[0], courtyardGate: true });
    addLink('C_gateMid', 'C_gateOut', { door: gateDoors[1] || gateDoors[0], courtyardGate: true });
  }

  function edgeOpen(link, opts = {}) {
    if (link.door) {
      const d = link.door;
      if (d.locked) return false; // locked door is NEVER passable for player reachability or entity
    }
    if (link.courtyardGate) {
      if (opts.forEscape && ctx.game && ctx.game.keysHeld.has('key-gate')) return true;
      if (opts.forPlayer || opts.forDetector) {
        const gd = ctx.finale3 ? ctx.finale3.gateDoors : null;
        if (gd && !gd[0].locked) return true;
        if (ctx.game && ctx.game.keysHeld.has('key-gate')) return true;
        return false;
      }
    }
    if (link.secretOpener) {
      const s = link.secretOpener;
      if (!(s.frac > 0.6 || s.target > 0.5)) return false;
    }
    if (link.extraWingOnly) {
      const br = ctx.backrooms3;
      if (!br || !br.isExtraWingOpen()) return false;
    }
    return true;
  }

  // A* over global graph nodes
  function astar(startNode, goalNode, opts = {}) {
    if (!startNode || !goalNode) return null;
    const open = new MinHeap();
    const gScore = new Map([[startNode.id, 0]]);
    const came = new Map(); // id -> { fromId, link }
    const closed = new Set();
    open.push({ id: startNode.id, f: 0 });
    let guard = 0;
    while (open.size && guard++ < 8000) {
      const cur = open.pop();
      if (!cur || closed.has(cur.id)) continue;
      if (cur.id === goalNode.id) {
        const path = [];
        let cid = cur.id;
        while (cid) {
          const n = nodes.get(cid);
          const entry = came.get(cid);
          path.push({ node: n, linkFromPrev: entry ? entry.link : null });
          cid = entry ? entry.fromId : null;
        }
        path.reverse();
        return path;
      }
      closed.add(cur.id);
      const cn = nodes.get(cur.id);
      for (const link of cn.links) {
        if (closed.has(link.to)) continue;
        if (!edgeOpen(link, opts)) continue;
        const tn = nodes.get(link.to);
        if (!tn) continue;
        const tentative = (gScore.get(cn.id) ?? 1e12) + link.cost;
        if (tentative < (gScore.get(link.to) ?? 1e12)) {
          gScore.set(link.to, tentative);
          came.set(link.to, { fromId: cn.id, link });
          const h = Math.hypot(tn.x - goalNode.x, tn.z - goalNode.z);
          open.push({ id: link.to, f: tentative + h });
        }
      }
    }
    return null;
  }

  // Locate room containing a point (highest floorY wins for mezzanine)
  function locateRoom(pos) {
    if (ctx.backroomsRooms && ctx.backrooms3 && ctx.backrooms3.contains(pos)) {
      for (const r of ctx.backroomsRooms) {
        const wb = r._worldBounds;
        if (wb && pos.x >= wb.minX - 0.05 && pos.x <= wb.maxX + 0.05 && pos.z >= wb.minZ - 0.05 && pos.z <= wb.maxZ + 0.05 && pos.y >= r.floorY - 0.4 && pos.y <= r.floorY + (r.h || 2.8) + 0.1) {
          return { room: r, apt: null };
        }
      }
    }
    const uPlan = Math.abs(pos.x) - 2.2;
    let best = null, bestApt = null;
    for (const apt of (ctx.apartments3 || [])) {
      if ((apt.side < 0 && pos.x >= -2.18) || (apt.side > 0 && pos.x <= 2.18)) continue;
      if (pos.y < apt.y0 - 0.6 || pos.y > apt.y0 + 4.8) continue;
      for (const r of apt.rooms) {
        if (uPlan >= r.u0 - 0.05 && uPlan <= r.u1 + 0.05 && pos.z >= r.z0 - 0.05 && pos.z <= r.z1 + 0.05 && pos.y >= r.floorY - 0.4 && pos.y <= r.floorY + 2.3) {
          if (!best || r.floorY > best.floorY) { best = r; bestApt = apt; }
        }
      }
    }
    return best ? { room: best, apt: bestApt } : null;
  }

  function nearestGraphNode(pos, opts = {}) {
    let best = null, bestD = Infinity;
    for (const n of nodes.values()) {
      const dy = Math.abs(n.y - pos.y);
      if (dy > 2.6) continue;
      const d = Math.hypot(n.x - pos.x, n.z - pos.z) + dy * 2.2 + (opts.avoidDoors && n.kind === 'doorway' ? 2 : 0);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  // Full path from world position A to world position B -> { reachable, points: [{x,y,z,door?,room?}], nodes }
  function findPath(fromPos, toPos, opts = {}) {
    // Special case: short direct straight line both on same flat ground & no room boundary crossing
    const locA = locateRoom(fromPos), locB = locateRoom(toPos);
    if (locA && locB && locA.room === locB.room && Math.hypot(fromPos.x - toPos.x, fromPos.z - toPos.z) < 3.5 && !opts.forceGraph) {
      const lp = localRoomPath(locA.room, fromPos, toPos, { useCache: true });
      if (lp) return { reachable: true, points: lp.map(p => ({ x: p.x, y: p.y, z: p.z, room: locA.room })), directRoom: locA.room };
    }

    // Courtyard-gate special handling: append gate crossing chain when target is outside gate
    const outA = ctx.backrooms3 && ctx.backrooms3.findNodeForPoint ? ctx.backrooms3.findNodeForPoint(fromPos) : null;
    const outB = ctx.backrooms3 && ctx.backrooms3.findNodeForPoint ? ctx.backrooms3.findNodeForPoint(toPos) : null;

    // Pick start/goal graph nodes belonging to the same room (if inside a room) so we never cross walls to latch
    function pickEndpointNode(pos, locRoom, isStart) {
      if (!locRoom) {
        if (isStart && ctx.backrooms3 && ctx.backrooms3.findNodeForPoint) {
          const bid = ctx.backrooms3.findNodeForPoint(pos);
          if (bid && nodes.has(bid)) return nodes.get(bid);
        }
        if (!isStart && ctx.backrooms3 && ctx.backrooms3.findNodeForPoint) {
          const bid = ctx.backrooms3.findNodeForPoint(pos);
          if (bid && nodes.has(bid)) return nodes.get(bid);
        }
        const n = nearestGraphNode(pos, opts);
        return n || null;
      }
      const room = locRoom.room;
      const cands = [];
      for (const n of nodes.values()) {
        const inRoom = (n.rooms && n.rooms.includes(room)) || (n.room === room);
        if (!inRoom) continue;
        if (Math.abs(n.y - pos.y) > 1.4) continue;
        const d = Math.hypot(n.x - pos.x, n.z - pos.z);
        cands.push({ n, d });
      }
      cands.sort((a, b) => a.d - b.d);
      for (const c of cands.slice(0, 6)) {
        const lp = localRoomPath(room, pos, c.n);
        if (lp) return c.n;
      }
      const hub = roomHubByRoom.get(room) || roomNodeMap.get((locRoom.apt ? locRoom.apt.aptIndex : room.aptIndex) + ':' + room.id);
      return hub || (cands[0] ? cands[0].n : null);
    }

    const startN = pickEndpointNode(fromPos, locA, true);
    const goalN = pickEndpointNode(toPos, locB, false);
    if (!startN || !goalN) return { reachable: false, points: [] };
    const startId = startN.id, goalId = goalN.id;
    if (!startN || !goalN) return { reachable: false, points: [] };
    if (startId === goalId) {
      return { reachable: true, points: [{ x: toPos.x, y: toPos.y, z: toPos.z, door: null }], nodes: [startId] };
    }

    const gpath = astar(startN, goalN, opts);
    if (!gpath) return { reachable: false, points: [], nodes: [] };

    // Build initial anchor sequence: fromPos -> [gpath nodes] -> toPos
    const anchors = [];
    for (const step of gpath) {
      anchors.push({ x: step.node.x, y: step.node.y, z: step.node.z, door: step.linkFromPrev ? step.linkFromPrev.door || null : null, link: step.linkFromPrev, node: step.node });
    }
    // Prepend fromPos and append toPos
    anchors.unshift({ x: fromPos.x, y: fromPos.y, z: fromPos.z, door: null, link: null, node: null });
    anchors.push({ x: toPos.x, y: toPos.y, z: toPos.z, door: null, link: null, node: null });

    // Convert anchor segments into walkable local polylines where inside a specific room
    const points = [];
    const locCache = new Map();
    const roomAtPoint = (p) => {
      if (p.room) return p.room;
      if (p.node && p.node.room) return p.node.room;
      if (p && p.rooms && p.rooms.length === 1) return p.rooms[0];
      const loc = locateRoom(p);
      return loc ? loc.room : null;
    };
    const pushSeg = (a, b, link, forcedRoom) => {
      const roomA = roomAtPoint(a), roomB = roomAtPoint(b);
      const effectiveRoom = forcedRoom || (link && link.localRoom) || (roomA && roomB && roomA === roomB ? roomA : null);
      let seg = null;
      if (effectiveRoom) {
        seg = localRoomPath(effectiveRoom, a, b);
      }
      if (seg && seg.length) {
        for (let i = 1; i < seg.length; i++) {
          points.push({ x: seg[i].x, y: seg[i].y, z: seg[i].z, door: (i === seg.length - 1) ? (b.door || null) : null, room: effectiveRoom || roomA || null });
        }
        return true;
      } else if (!effectiveRoom) {
        points.push({ x: b.x, y: b.y, z: b.z, door: b.door || null, room: roomB || null });
        return true;
      }
      return false;
    };

    for (let i = 1; i < anchors.length; i++) {
      const isFirst = i === 1 && locA;
      const isLast = i === anchors.length - 1 && locB;
      const ok = pushSeg(anchors[i - 1], anchors[i], anchors[i].link, isFirst ? locA.room : (isLast ? locB.room : null));
      if (!ok) return { reachable: false, points: [], nodes: gpath.map(s => s.node.id) };
    }

    // Filter tiny consecutive duplicates
    const clean = [];
    for (const p of points) {
      const last = clean[clean.length - 1];
      if (last && Math.hypot(last.x - p.x, last.z - p.z) < 0.08 && Math.abs(last.y - p.y) < 0.1) {
        if (p.door) last.door = p.door;
        continue;
      }
      clean.push(p);
    }
    void locCache;
    return { reachable: true, points: clean, nodes: gpath.map(s => s.node.id) };
  }

  // Reachability check from player to target (honoring currently locked doors)
  function isReachableForPlayer(fromPos, toPos, opts = {}) {
    if (!fromPos || !toPos) return false;
    const r = findPath(fromPos, toPos, { forPlayer: true, ...opts });
    return r.reachable;
  }

  return {
    nodes, roomNodeMap, localRoomPath, localGrid, distField,
    findPath, astar, isReachableForPlayer, locateRoom, nearestGraphNode,
    attachCourtyardGate, edgeOpen, passablePoint: (x, z, y, r) => passablePoint(ctx, x, z, y, r),
    nearestPassablePoint: (x, z, y, r) => nearestPassablePoint(ctx, x, z, y, r),
    clearCache() { distFieldCache.clear(); roomGridCache.clear(); }
  };
}
