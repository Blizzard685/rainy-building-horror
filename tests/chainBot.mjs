import { chromium } from 'playwright-core';
import { gameUrl } from './urlHelper.mjs';

const seed = parseInt(process.argv[2] || '20261225', 10);
const maxSecondsWall = parseInt(process.argv[3] || '420', 10) * 1000;

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox', '--autoplay-policy=no-user-gesture-required']
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const pageErrors = [];
page.on('pageerror', e => { pageErrors.push(String(e)); });
await page.goto(gameUrl(seed), { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 120000 });

// Install bot helpers inside page
await page.evaluate(() => {
  const R = window.__rain, THREE = window.__THREE;
  R.start(); // sets state = 'playing', hides overlay
  window.__loopPaused = true;
  const ctx = R.ctx, W = R.world, P = R.player, g = R.game, mgr = R.interactMgr, at = R.atmosphere;

  const B = {
    ticks: 0,
    simSec: 0,
    lampAcc: 0,
    log: []
  };

  function tick(dt = 1 / 60) {
    R.physicsStep(dt);
    g.step(dt);
    mgr.update(dt);
    B.lampAcc += dt;
    if (B.lampAcc >= 0.25) {
      at.update(B.lampAcc, 0.8, 'apt');
      B.lampAcc = 0;
    }
    B.ticks++;
    B.simSec += dt;
  }
  B.tick = tick;

  function clearModal() { if (g.modalOpen) { g.winOverlayDismissed = true; g.closeModals(); } }

  function manageBattery() {
    if (g.batterySeconds < 150 && g.spareBatteries > 0) g.loadBatteryNow();
    if (!P.flashOn && g.batterySeconds > 0 && g.spareBatteries === 0) {
      // Turn flashlight back on if charge remains
      P.toggleFlashlight();
    }
  }

  // Segment distance helper
  function distToSeg(px, pz, x1, z1, x2, z2) {
    const sx = x2 - x1, sz = z2 - z1, l2 = sx * sx + sz * sz || 1e-6;
    let t = ((px - x1) * sx + (pz - z1) * sz) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + sx * t), pz - (z1 + sz * t));
  }

  function makePassableFn(yRef, radius = 0.28) {
    // Prefilter door segments and dynamic AABBs near this Y level once
    const doorArr = [];
    for (const d of ctx.doors) {
      if (yRef + 1.7 < d.hy || yRef + 0.3 > d.hy + d.height) continue;
      const rot = d.group.rotation.y;
      const ex = d.hx + d.width * Math.cos(rot), ez = d.hz - d.width * Math.sin(rot);
      doorArr.push(d.hx, d.hz, ex, ez, radius + d.thick * 0.5 + 0.02);
    }
    const dynArr = [];
    for (const b of ctx.dynAabbs) {
      if (b.enabled === false || b.maxY <= yRef + 0.44 || b.minY >= yRef + 1.66) continue;
      dynArr.push(b.minX, b.maxX, b.minZ, b.maxZ);
    }
    const r2 = radius * radius;
    return function passFast(x, z) {
      const gr = W.groundAt(x, z, 0.12, yRef + 0.04, 0.36);
      if (Math.abs(gr.y - yRef) > 0.12) return false;
      const cands = W.queryGrid(W.colGrid, x, z, radius + 0.25);
      for (let i = 0; i < cands.length; i++) {
        const c = cands[i];
        if (c.enabled === false || c.maxY <= yRef + 0.44 || c.minY >= yRef + 1.66) continue;
        const cx = x < c.minX ? c.minX : (x > c.maxX ? c.maxX : x);
        const cz = z < c.minZ ? c.minZ : (z > c.maxZ ? c.maxZ : z);
        const dx = x - cx, dz = z - cz;
        if (dx * dx + dz * dz < r2) return false;
      }
      for (let i = 0; i < dynArr.length; i += 4) {
        const minX = dynArr[i], maxX = dynArr[i + 1], minZ = dynArr[i + 2], maxZ = dynArr[i + 3];
        const cx = x < minX ? minX : (x > maxX ? maxX : x);
        const cz = z < minZ ? minZ : (z > maxZ ? maxZ : z);
        const dx = x - cx, dz = z - cz;
        if (dx * dx + dz * dz < r2) return false;
      }
      for (let i = 0; i < doorArr.length; i += 5) {
        const x1 = doorArr[i], z1 = doorArr[i + 1], sx = doorArr[i + 2] - x1, sz = doorArr[i + 3] - z1;
        const l2 = sx * sx + sz * sz || 1e-6;
        let tt = ((x - x1) * sx + (z - z1) * sz) / l2;
        tt = tt < 0.02 ? 0.02 : (tt > 0.99 ? 0.99 : tt);
        const dx = x - (x1 + sx * tt), dz = z - (z1 + sz * tt);
        const md = doorArr[i + 4];
        if (dx * dx + dz * dz < md * md) return false;
      }
      return true;
    };
  }

  function passable(x, z, yRef, radius = 0.28) {
    return makePassableFn(yRef, radius)(x, z);
  }
  B.passable = passable;  B.passable = passable;

  function nearestPassablePF(x, z, yRef, radius, passFn) {
    if (passFn(x, z)) return { x, z };
    for (let r = 0.2; r <= 2.2; r += 0.2) {
      for (let a = 0; a < 16; a++) {
        const ang = a * Math.PI * 2 / 16;
        const nx = x + Math.cos(ang) * r, nz = z + Math.sin(ang) * r;
        if (passFn(nx, nz)) return { x: nx, z: nz };
      }
    }
    return { x, z };
  }

  function canWalkLine(ax, az, bx, bz, yRef, radius) {
    const d = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(d / 0.08));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      if (!passable(ax + (bx - ax) * t, az + (bz - az) * t, yRef, radius)) return false;
    }
    return true;
  }

  // Binary min heap for A*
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
        a[0] = last; let i = 0;
        while (true) {
          const l = i * 2 + 1, r = l + 1; let m = i;
          if (l < a.length && a[l].f < a[m].f) m = l;
          if (r < a.length && a[r].f < a[m].f) m = r;
          if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m;
        }
      }
      return top;
    }
    get size() { return this.a.length; }
  }

  function astar(sx, sz, gx, gz, yRef, radius = 0.28) {
    const passFn = makePassableFn(yRef, radius);
    const cwFast = (ax, az, bx, bz) => {
      const d = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.ceil(d / 0.1));
      for (let i = 1; i < n; i++) { const t = i / n; if (!passFn(ax + (bx - ax) * t, az + (bz - az) * t)) return false; }
      return true;
    };
    for (const pad of [4, 9, 18]) {
      const minX = Math.min(sx, gx) - pad, maxX = Math.max(sx, gx) + pad;
      const minZ = Math.min(sz, gz) - pad, maxZ = Math.max(sz, gz) + pad;
      const CS = 0.2;
      const ix0 = Math.floor(minX / CS), ix1 = Math.ceil(maxX / CS);
      const iz0 = Math.floor(minZ / CS), iz1 = Math.ceil(maxZ / CS);
      const Wn = ix1 - ix0 + 1, Hn = iz1 - iz0 + 1;
      const startN = nearestPassablePF(sx, sz, yRef, radius, passFn), goalN = nearestPassablePF(gx, gz, yRef, radius, passFn);
      const six = Math.round(startN.x / CS) - ix0, siz = Math.round(startN.z / CS) - iz0;
      const gix = Math.round(goalN.x / CS) - ix0, giz = Math.round(goalN.z / CS) - iz0;
      const total = Wn * Hn;
      const gScore = new Float32Array(total).fill(1e9);
      const came = new Int32Array(total).fill(-1);
      const closed = new Uint8Array(total);
      const heap = new MinHeap();
      const sIdx = siz * Wn + six, gIdx = giz * Wn + gix;
      gScore[sIdx] = 0;
      heap.push({ idx: sIdx, f: 0 });
      const dirs = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
      let expanded = 0, found = false;
      while (heap.size && expanded < 18000) {
        const cur = heap.pop();
        const ci = cur.idx;
        if (closed[ci]) continue;
        closed[ci] = 1;
        expanded++;
        if (ci === gIdx) { found = true; break; }
        const cx = ci % Wn, cz = (ci / Wn) | 0;
        for (let di = 0; di < 8; di++) {
          const dx = dirs[di][0], dz = dirs[di][1], cost = dirs[di][2];
          const nx = cx + dx, nz = cz + dz;
          if (nx < 0 || nx >= Wn || nz < 0 || nz >= Hn) continue;
          const ni = nz * Wn + nx;
          if (closed[ni]) continue;
          const wx = (nx + ix0) * CS, wz = (nz + iz0) * CS;
          if (!passFn(wx, wz)) continue;
          if (dx !== 0 && dz !== 0) {
            if (!passFn((cx + dx + ix0) * CS, (cz + iz0) * CS) || !passFn((cx + ix0) * CS, (cz + dz + iz0) * CS)) continue;
          }
          const ng = gScore[ci] + cost;
          if (ng < gScore[ni]) {
            gScore[ni] = ng; came[ni] = ci;
            heap.push({ idx: ni, f: ng + Math.hypot(gix - nx, giz - nz) });
          }
        }
      }
      if (found) {
        const raw = [];
        let cur = gIdx;
        astar._hasRaw = true;
        while (cur !== -1) {
          raw.push([(cur % Wn + ix0) * CS, ((cur / Wn | 0) + iz0) * CS]);
          cur = came[cur];
        }
        raw.reverse();
        astar.lastRaw = raw.slice();
        // Dense waypoints every ~0.4m along verified passable grid so bot never cuts corners
        const smooth = [];
        for (let i = 0; i < raw.length; i += 2) smooth.push(raw[i]);
        smooth.push(raw[raw.length - 1]);
        // Only append exact goal if short and clear segment from last point
        if (cwFast(smooth[smooth.length - 1][0], smooth[smooth.length - 1][1], gx, gz)) smooth.push([gx, gz]);
        return smooth;
      }
    }
    return null;
  }
  B.astar = astar;
  B.astar = astar;

  function walkPath(pts, yRef, opts = {}) {
    const tol = opts.tol || 0.24;
    const run = !!opts.run;
    const perWpSec = opts.maxSec || 8;
    for (let wi = 0; wi < pts.length; wi++) {
      const wp = pts[wi];
      const wx = wp[0], wz = wp[1], wy = wp.length > 2 ? wp[2] : yRef;
      let stuckTime = 0, lastX = P.pos.x, lastZ = P.pos.z, checkAcc = 0;
      const maxSteps = Math.round(perWpSec * 60);
      let done = false;
      for (let s = 0; s < maxSteps; s++) {
        const dx = wx - P.pos.x, dz = wz - P.pos.z, dh = Math.hypot(dx, dz);
        if (dh <= tol && (opts.stairs || Math.abs(P.pos.y - wy) < 0.6)) { done = true; break; }
        P.yaw = Math.atan2(-dx, -dz); P.pitch = -0.05;
        P.virtualMove = { f: 1, r: 0, run, up: 0 };
        tick(1 / 60);
        checkAcc += 1 / 60;
        if (checkAcc >= 0.5) {
          const moved = Math.hypot(P.pos.x - lastX, P.pos.z - lastZ);
          if (moved < 0.045) stuckTime += 0.5; else stuckTime = 0;
          lastX = P.pos.x; lastZ = P.pos.z; checkAcc = 0;
          manageBattery();
        }
        if (stuckTime >= 1.0 && stuckTime < 4.4) {
          if (stuckTime < 1.6) {
            // Back up slightly off jamb/corner first
            P.virtualMove = { f: -0.8, r: (wi % 2 === 0 ? 0.6 : -0.6), run: false, up: 0 };
            tick(1 / 60);
          } else {
            if (Math.round(stuckTime * 10) % 15 === 0) tryOpenNearbyDoor();
            P.virtualMove = { f: 0.25, r: (Math.floor(stuckTime) % 2 === 0 ? 1 : -1) * 0.9, run: false, up: 0 };
            tick(1 / 60);
          }
          checkAcc = 0; // reset 0.5s accounting cadence cleanly after manual tick
          lastX = P.pos.x; lastZ = P.pos.z;
        }
        if (stuckTime >= 4.4) break;
      }
      if (!done) {
        P.virtualMove = null;
        return { ok: false, wpIndex: wi, wp, pos: [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2)) };
      }
    }
    P.virtualMove = null;
    return { ok: true };
  }
  B.walkPath = walkPath;

  function tryOpenNearbyDoor() {
    // Find nearest unlocked closed door & aim & press E
    let best = null, bd = 1.8;
    for (const d of ctx.doors) {
      if (d.locked || d.open || Math.abs(d.angle) > 0.3) continue;
      if (Math.abs(d.hy - P.pos.y) > 2.2) continue;
      const cx = d.hx + d.width * 0.5 * Math.cos(d.closedRotY), cz = d.hz - d.width * 0.5 * Math.sin(d.closedRotY);
      const dd = Math.hypot(P.pos.x - cx, P.pos.z - cz);
      if (dd < bd) { bd = dd; best = d; }
    }
    if (best) {
      const savedYaw = P.yaw, savedPitch = P.pitch;
      R.lookAt(best.hx + best.width * 0.5 * Math.cos(best.closedRotY), best.hy + 1.15, best.hz - best.width * 0.5 * Math.sin(best.closedRotY));
      P.update(0.016, false); P.updateCamera(0); R.scene.updateMatrixWorld(true);
      R.interact();
      P.yaw = savedYaw; P.pitch = savedPitch;
    }
  }

  function walkTo(tx, yRef, tz, opts = {}) {
    if (Math.hypot(P.pos.x - tx, P.pos.z - tz) < (opts.tol || 0.35) && Math.abs(P.pos.y - yRef) < 0.6) return { ok: true };
    for (const radius of [0.28, 0.27]) {
      const path = astar(P.pos.x, P.pos.z, tx, tz, yRef, radius);
      if (!path) continue;
      const pts = path.map(p => [p[0], p[1], yRef]);
      const r = walkPath(pts, yRef, { tol: opts.tol || 0.24, run: opts.run !== false, maxSec: opts.maxSec || 12 });
      if (r.ok || Math.hypot(P.pos.x - tx, P.pos.z - tz) < (opts.acceptRadius || 0.55)) { P.virtualMove = null; return { ok: true }; }
    }
    P.virtualMove = null;
    return { ok: false, pos: [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2)), target: [tx, tz] };
  }
  B.walkTo = walkTo;

  // Precise follower of raw 0.2m A* grid cells (never cuts corners across furniture, sidesteps & replans on snag)
  function walkPrecise(tx, yRef, tz, opts = {}) {
    const tolEnd = opts.tol || 0.35, acc = opts.acceptRadius || 0.5;
    const maxPlans = opts.maxPlans || 4;
    for (let plan = 0; plan < maxPlans; plan++) {
      if (Math.hypot(P.pos.x - tx, P.pos.z - tz) < tolEnd && Math.abs(P.pos.y - yRef) < 0.7) { P.virtualMove = null; return { ok: true, pos: [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2)) }; }
      let foundRaw = null;
      for (const rad of [0.28, 0.27]) {
        const p = astar(P.pos.x, P.pos.z, tx, tz, yRef, rad);
        if (p && astar.lastRaw && astar.lastRaw.length) { foundRaw = astar.lastRaw.slice(); break; }
      }
      if (!foundRaw) continue;
      let abortPlan = false;
      for (let ri = 0; ri < foundRaw.length; ri++) {
        const [wx, wz] = foundRaw[ri];
        let bestD = 1e9, noProg = 0;
        for (let s = 0; s < 90; s++) {
          const dx = wx - P.pos.x, dz = wz - P.pos.z, dh = Math.hypot(dx, dz);
          if (dh < 0.11) break;
          P.yaw = Math.atan2(-dx, -dz); P.pitch = 0;
          P.virtualMove = { f: 1, r: 0, run: false, up: 0 };
          tick(1 / 60);
          if (dh > bestD - 0.01) noProg++; else { noProg = 0; bestD = dh; }
          if (noProg >= 15) {
            P.virtualMove = { f: 0.2, r: (plan % 2 === 0 ? 1 : -1), run: false, up: 0 };
            for (let k = 0; k < 20; k++) tick(1 / 60);
            abortPlan = true; break;
          }
        }
        if (abortPlan) break;
      }
      P.virtualMove = null;
      if (Math.hypot(P.pos.x - tx, P.pos.z - tz) < acc && Math.abs(P.pos.y - yRef) < 0.8) { P.virtualMove = null; return { ok: true, pos: [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2)) }; }
    }
    P.virtualMove = null;
    return { ok: Math.hypot(P.pos.x - tx, P.pos.z - tz) < acc && Math.abs(P.pos.y - yRef) < 0.8, pos: [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2)) };
  }
  const walkToOrig = walkTo;
  B.walkTo = function (tx, yRef, tz, opts = {}) {
    const r = walkPrecise(tx, yRef, tz, { ...opts, maxPlans: 3 });
    if (r.ok) return r;
    return walkToOrig(tx, yRef, tz, opts);
  };
  B.walkPrecise = walkPrecise;

  function findRoomAtPlayer() {
    const uP = Math.abs(P.pos.x) - 2.2, zP = P.pos.z;
    for (const apt of R.apartments3) {
      for (const r of apt.rooms) {
        if (uP >= r.u0 - 0.12 && uP <= r.u1 + 0.12 && zP >= r.z0 - 0.12 && zP <= r.z1 + 0.12 && Math.abs(P.pos.y - r.floorY) < 1.2) return { apt, room: r };
      }
    }
    return null;
  }

  function exitAptRobust() {
    for (let attempt = 0; attempt < 3 && Math.abs(P.pos.x) >= 1.85; attempt++) {
      descendInternalLoftIfOnMezz();
      if (Math.abs(P.pos.x) < 1.85) break;
      const hit = findRoomAtPlayer();
      const apt = hit ? hit.apt : R.apartments3.reduce((best, a) => Math.abs(a.side * 6 - P.pos.x) < Math.abs(best.side * 6 - P.pos.x) ? a : best, R.apartments3[0]);
      const s = apt.side, yF = apt.y0, ed = R.entryDoors3[apt.aptIndex];
      if (ed && !ed.open) {
        walkPrecise(s * 2.7, yF, 1.1, { tol: 0.4, acceptRadius: 0.6, maxPlans: 2 });
        pressEAtMesh(ed.hitBox);
        for (let i = 0; i < 90; i++) tick(1 / 60);
      }
      if (hit && hit.room.role !== 'foyer' && hit.room.freePoint) {
        walkPrecise(apt.planToWorldX(hit.room.freePoint.u), hit.room.floorY, hit.room.freePoint.z, { tol: 0.4, acceptRadius: 0.85, maxPlans: 3 });
      }
      if (apt.foyer.freePoint) walkPrecise(apt.planToWorldX(apt.foyer.freePoint.u), yF, apt.foyer.freePoint.z, { tol: 0.35, acceptRadius: 0.65, maxPlans: 3 });
      walkPrecise(s * 2.55, yF, 1.1, { tol: 0.3, acceptRadius: 0.45, maxPlans: 2 });
      walkPath([[s * 2.1, 1.1, yF], [s * 1.05, 1.1, yF]], yF, { tol: 0.26, maxSec: 8 });
      if (Math.abs(P.pos.x) >= 1.85 && ed && !ed.open) {
        walkPrecise(s * 2.6, yF, 1.1, { tol: 0.35, acceptRadius: 0.5, maxPlans: 2 });
        pressEAtMesh(ed.hitBox);
        for (let i = 0; i < 80; i++) tick(1 / 60);
        walkPath([[s * 2.1, 1.1, yF], [s * 1.05, 1.1, yF]], yF, { tol: 0.26, maxSec: 8 });
      }
    }
    P.virtualMove = null;
    return Math.abs(P.pos.x) < 1.85;
  }
  B.exitAptRobust = exitAptRobust;

  // Handle internal loft stairs (inside duplex apartments) and main stairwell alignment
  function aptLoftForPos(y, x) {
    for (const apt of R.apartments3) {
      if (!apt.loftStair) continue;
      const ls = apt.loftStair;
      // Check player inside loft column area or at matching level near it
      const u = Math.abs(x) - 2.2, P = apt.P;
      if (P && u >= P.u0 - 1.2 && u <= P.u1 + 1.2) {
        if (Math.abs(y - ls.mezzY) < 0.9 || Math.abs(y - ls.floorY) < 0.9) return apt;
      }
    }
    return null;
  }

  function descendInternalLoftIfOnMezz() {
    const a = aptLoftForPos(P.pos.y, P.pos.x);
    if (a && Math.abs(P.pos.y - a.loftStair.mezzY) < 1.0) {
      const ls = a.loftStair;
      // Walk from mezzanine to stair top landing (mezz plane) then down stairs to bottom
      B.walkTo(ls.topX, ls.mezzY, ls.topZ, { tol: 0.25, acceptRadius: 0.45 });
      B.walkPath([[ls.topX, ls.topZ, ls.mezzY], [ls.bottomX, ls.bottomZ, ls.floorY]], ls.floorY, { stairs: true, tol: 0.3, maxSec: 12 });
      return true;
    }
    return false;
  }

  function ensureOnLoftFloorOf(io) {
    const targetY = io.y !== undefined ? io.y : io.root.position.y;
    if (Math.abs(P.pos.y - targetY) <= 0.9) return true;
    const apt = R.apartments3[io.aptIndex];
    if (!apt || !apt.loftStair) return true;
    const ls = apt.loftStair;
    // Bring player to apartment ground floor foyer area first if coming from outside apartment
    const uCur = Math.abs(P.pos.x) - 2.2;
    if (uCur < ls.uCenter - 2 || uCur > ls.uCenter + 8) {
      // inside same apartment: walk on apartment floor to stair bottom
    }
    if (targetY > P.pos.y + 1.0) {
      // Ascend: walk on ground floor to stair bottom approach, then climb straight up stairs centerline
      B.walkTo(ls.bottomX, ls.floorY, ls.bottomZ, { tol: 0.28, acceptRadius: 0.5, maxSec: 10 });
      B.walkPath([[ls.bottomX, ls.bottomZ, ls.floorY], [ls.bottomX, (ls.bottomZ + ls.topZ) / 2, (ls.floorY + ls.mezzY) / 2], [ls.topX, ls.topZ, ls.mezzY]], ls.floorY, { stairs: true, tol: 0.28, maxSec: 12 });
      // Step slightly further onto mezzanine away from top edge
      B.walkTo(ls.topX, ls.mezzY, ls.topZ - 0.15, { tol: 0.3, acceptRadius: 0.45, maxSec: 5 });
      return Math.abs(P.pos.y - targetY) < 1.0;
    } else {
      // Descend internal stairs to ground floor
      B.walkTo(ls.topX, ls.mezzY, ls.topZ, { tol: 0.3, acceptRadius: 0.45, maxSec: 8 });
      B.walkPath([[ls.topX, ls.topZ, ls.mezzY], [ls.bottomX, ls.bottomZ, ls.floorY]], ls.floorY, { stairs: true, tol: 0.3, maxSec: 12 });
      return Math.abs(P.pos.y - targetY) < 1.0;
    }
  }

  // Climb/descend stairwell between floor levels yA -> yB using proven double-run flight paths
  function goStairsToFloor(targetY) {
    descendInternalLoftIfOnMezz();
    // Ensure inside stairwell core before running stair segments
    if (Math.abs(P.pos.x) >= 1.85) exitAptRobust();
    let guard = 0;
    while (Math.abs(P.pos.y - targetY) > 0.75 && guard < 14) {
      guard++;
      if (Math.abs(P.pos.x) >= 1.85) { exitAptRobust(); continue; }
      const baseNow = Math.round(P.pos.y / 3) * 3;
      if (targetY > P.pos.y + 0.5) {
        // Ascend one story from baseNow to baseNow + 3
        const b = Math.min(15, Math.max(0, Math.round(P.pos.y / 3) * 3));
        const seg = [[-0.95, b, -0.2, b], [-0.95, b + 1.5, -3.35, b + 1.5], [0.95, b + 1.5, -3.35, b + 1.5], [0.95, b + 3.0, -0.3, b + 3.0], [0.3, b + 3.0, 1.0, b + 3.0]];
        const r = walkPath(seg.map(([x, yy, z, wy]) => [x, z, wy]), b + 1.5, { stairs: true, tol: 0.28, maxSec: 11 });
        if (!r.ok) return { ok: false, fail: 'climb', detail: r };
      } else {
        const b = Math.max(3, Math.round(P.pos.y / 3) * 3);
        const seg = [[0.95, b, -0.3, b], [0.95, b - 1.5, -3.35, b - 1.5], [-0.95, b - 1.5, -3.35, b - 1.5], [-0.95, b - 3.0, -0.3, b - 3.0], [-0.3, b - 3.0, 1.0, b - 3.0]];
        const r = walkPath(seg.map(([x, yy, z, wy]) => [x, z, wy]), b - 1.5, { stairs: true, tol: 0.28, maxSec: 11 });
        if (!r.ok) return { ok: false, fail: 'descend', detail: r };
      }
      manageBattery();
    }
    void baseNowUnused();
    function baseNowUnused() {}
    return { ok: Math.abs(P.pos.y - targetY) <= 0.85, posY: P.pos.y };
  }
  B.goStairsToFloor = goStairsToFloor;

  function walkToRoomCenter(aptIdx, roomName, targetFloorY) {
    const apt = R.apartments3[aptIdx];
    if (!apt) return false;
    const room = apt.rooms.find(r => r.name === roomName && Math.abs(r.floorY - targetFloorY) < 0.4)
      || apt.rooms.find(r => Math.abs(r.floorY - targetFloorY) < 0.4) || apt.foyer;
    const tx = apt.planToWorldX(room.freePoint.u), tz = room.freePoint.z;
    return walkTo(tx, room.floorY, tz, { tol: 0.32, acceptRadius: 0.85, maxSec: 14 });
  }

  // Short physical sidesteps / micro-moves without A* to adjust angle in tight rooms
  function microStep(dxW, dzW, durSec = 0.35) {
    const len = Math.hypot(dxW, dzW) || 1;
    const yaw = Math.atan2(-(dxW / len), -(dzW / len));
    const savedYaw = P.yaw;
    P.yaw = yaw;
    P.virtualMove = { f: 1, r: 0, run: false, up: 0 };
    const steps = Math.round(durSec * 60);
    for (let i = 0; i < steps; i++) tick(1 / 60);
    P.virtualMove = null;
    P.yaw = savedYaw;
  }

  // Open a specific part or io via real E raycast from nearby clear standing spots
  function hitMeshOfPart(part, io) {
    if (part && part.hitMesh) return part.hitMesh;
    if (io.hitMesh) return io.hitMesh;
    let found = null;
    io.root.traverse(o => { if (!found && o.isMesh && o.userData.interact && o.userData.interact.type === 'io' && (!part || o.userData.interact.part === part)) found = o; });
    return found;
  }
  B.hitMeshOfPart = hitMeshOfPart;

  function standCandidatesAround(cx, cz, yFloor, rMin, rMax, n = 14) {
    const out = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const r = rMin + (rMax - rMin) * ((i % 3) / 2);
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (passable(x, z, yFloor, 0.28)) out.push({ x, z, yFloor });
    }
    out.sort((p, q) => Math.hypot(p.x - P.pos.x, p.z - P.pos.z) - Math.hypot(q.x - P.pos.x, q.z - P.pos.z));
    return out;
  }
  B.standCandidatesAround = standCandidatesAround;

  function aimAtPointWorld(v) {
    R.lookAt(v.x, v.y, v.z);
    P.update(0.016, false); P.updateCamera(0);
    R.scene.updateMatrixWorld(true); R.camera.updateMatrixWorld(true);
  }
  B.aimAtPointWorld = aimAtPointWorld;

  function pressEAtMesh(mesh) {
    if (!mesh) return false;
    mesh.updateMatrixWorld(true);
    const c = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());
    aimAtPointWorld(c);
    R.interact();
    clearModal();
    return true;
  }
  B.pressEAtMesh = pressEAtMesh;

  function targetOpenState(io, part) {
    if (part) return (part.target || 0) > 0.5 || (part.frac || 0) > 0.5;
    if (io.doors && io.doors.length) return io.doors.some(d => (d.target || 0) > 0.5 || (d.frac || 0) > 0.4);
    if (typeof io.target === 'number') return io.target > 0.5 || (io.frac || 0) > 0.4;
    if (io.parts && io.parts.length) return io.parts.some(p => (p.target || 0) > 0.5 || (p.frac || 0) > 0.5);
    return (io.frac || 0) > 0.5;
  }

  function tryPressOpenUntilOpen(hm, io, part, tries = 2) {
    for (let k = 0; k < tries; k++) {
      if (targetOpenState(io, part)) return true;
      pressEAtMesh(hm);
      for (let i = 0; i < 3; i++) tick(1 / 60);
      if (targetOpenState(io, part)) {
        for (let i = 0; i < 50; i++) tick(1 / 60);
        return true;
      }
    }
    return targetOpenState(io, part);
  }

  function ensurePartOpen(io, part) {
    ensureOnLoftFloorOf(io);
    if (targetOpenState(io, part)) return true;
    const hm = hitMeshOfPart(part, io);
    if (!hm) return false;

    // Make sure player is in the furniture's room (walk via A* to that room's verified freePoint if far)
    const yFloor = io.y !== undefined ? io.y : io.root.position.y;
    if (io.roomName && io.kind !== 'liddedbox' && io.aptIndex >= 0) {
      walkToRoomCenter(io.aptIndex, io.roomName, yFloor);
    }

    // Try from current position first
    if (tryPressOpenUntilOpen(hm, io, part, 2)) return true;

    // Try local micro-step offsets around current position / room freePoint (no fragile global A* per micro point)
    const originX = P.pos.x, originZ = P.pos.z;
    const dirs = [];
    for (let a = 0; a < 12; a++) {
      const ang = a * Math.PI * 2 / 12;
      dirs.push([Math.cos(ang), Math.sin(ang)]);
    }
    for (const dist of [0.45, 0.85, 1.2]) {
      for (const [ux, uz] of dirs) {
        if (targetOpenState(io, part)) return true;
        // Micro-walk toward offset point for short burst and only stay if passable
        const tx = originX + ux * dist, tz = originZ + uz * dist;
        if (!passable(tx, tz, yFloor, 0.25)) continue;
        microStep(tx - P.pos.x, tz - P.pos.z, Math.min(0.5, dist * 0.7));
        if (tryPressOpenUntilOpen(hm, io, part, 1)) return true;
      }
      // Try full A* walk to a few stand candidates near hitbox
      const cands = standCandidatesAround(wpCenterOf(hm).x, wpCenterOf(hm).z, yFloor, 0.75, 1.4, 10);
      for (const sc of cands.slice(0, 4)) {
        walkTo(sc.x, yFloor, sc.z, { tol: 0.3, acceptRadius: 0.7, maxSec: 7 });
        if (tryPressOpenUntilOpen(hm, io, part, 1)) return true;
      }
    }
    return targetOpenState(io, part);
  }

  function wpCenterOf(hm) {
    hm.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(hm).getCenter(new THREE.Vector3());
  }

  function descendantsOf(group, item) {
    let p = item.group.parent;
    while (p) { if (p === group) return true; p = p.parent; }
    return false;
  }

  // Pick up revealed items inside a scope group (io.root or part.group)
  function lootItemsInScope(group, filterFn) {
    for (let pass = 0; pass < 12; pass++) {
      const remain = ctx.lootItems.filter(it => !it.taken && descendantsOf(group, it) && (!filterFn || filterFn(it)));
      if (!remain.length) return;
      let anyPicked = false;
      for (const it of remain) {
        if (it.taken || !it.isRevealed()) continue;
        // Ensure player is in the room containing the item (if far from item)
        const itemWp0 = it.group.getWorldPosition(new THREE.Vector3());
        // Distance-based approach handled below
        // Walk directly to item approach via A* on current floor level if far
        if (Math.hypot(P.pos.x - itemWp0.x, P.pos.z - itemWp0.z) > 1.6) {
          walkTo(itemWp0.x, P.pos.y, itemWp0.z, { tol: 0.3, acceptRadius: 1.15, maxSec: 10 });
        }
        // 1. Try from current position immediately
        it.group.updateMatrixWorld(true);
        let wp = it.group.getWorldPosition(new THREE.Vector3()); wp.y += 0.04;
        aimAtPointWorld(wp); R.interact(); clearModal();
        if (it.taken || !itemsStillActive(it)) { anyPicked = true; continue; }
        // 2. Micro-step around current position and try E at item
        const ox = P.pos.x, oz = P.pos.z, yFloor = P.pos.y;
        for (let a = 0; a < 16 && !it.taken; a++) {
          const ang = a * Math.PI * 2 / 16;
          for (const d of [0.4, 0.8, 1.2]) {
            const tx = ox + Math.cos(ang) * d, tz = oz + Math.sin(ang) * d;
            if (passable(tx, tz, yFloor, 0.24)) microStep(tx - P.pos.x, tz - P.pos.z, 0.28);
            wp = it.group.getWorldPosition(new THREE.Vector3()); wp.y += 0.04;
            const beforeNotes = g.notesLog.length;
            aimAtPointWorld(wp); R.interact(); clearModal();
            if (it.taken || g.notesLog.length > beforeNotes) { gotIt: { anyPicked = true; } break; }
          }
          if (it.taken) break;
        }
        if (it.taken) anyPicked = true;
      }
      if (!anyPicked) return;
    }
  }
  function itemsStillActive(it) { return !it.taken; }

  B.ensurePartOpen = ensurePartOpen;
  B.lootItemsInScope = lootItemsInScope;
  window.__bot = B;
  window.__bot = B;
});

const t0 = Date.now();
async function runStep(label, fnBody) {
  const r = await page.evaluate(fnBody);
  console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${label}:`, JSON.stringify(r));
  if (Date.now() - t0 > maxSecondsWall) throw new Error('Wall time budget exceeded');
  return r;
}

// Phase 1: search courtyard outdoor containers in fixed human order until first key found
let startRes = await runStep('Init state', () => {
  const R = window.__rain, g = R.game, P = R.player;
  P.flashOn = true;
  return { spawn: P.pos.toArray().map(v => +v.toFixed(2)), battery: g.batterySeconds, keys: g.keysHeld.size, allLocked: R.entryDoors3.every(d => d.locked) };
});

// Courtyard containers centers & heights from interactMgr liddedbox/filing with aptIndex === -1
const cyRes = await runStep('Courtyard search for first key', () => {
  const B = window.__bot, R = window.__rain, g = R.game, P = R.player, mgr = R.interactMgr;
  const boxes = mgr.objects.filter(o => (o.kind === 'liddedbox' || o.kind === 'filing') && (o.aptIndex === -1 || (o.cx > 2.8 && o.cx < 4.0 && o.cz > 9.5 && o.cz < 11)));
  // Only outdoor boxes (y < 1.2): filter z between 8 and 20
  const outdoor = boxes.filter(o => o.root.position.z > 8 && o.root.position.z < 20 && Math.abs(o.root.position.x) < 12);
  const report = [];
  for (const io of outdoor) {
    if (g.keysHeld.size >= 1) break;
    const cx = io.root.position.x, cz = io.root.position.z, yFloor = -0.45;
    // Walk to a stand point ~1.3m south of box
    const wres = B.walkTo(cx, yFloor, cz + 1.3, { tol: 0.35, maxSec: 14 });
    // Open box via E (try several angles)
    const opened = B.ensurePartOpen(io, null);
    // Loot items in io.root (key, batteries, notes)
    B.lootItemsInScope(io.root, () => true);
    report.push({ box: io.label, walkOk: wres.ok, opened, posNow: [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2)), keysNow: [...g.keysHeld], notesRead: g.notesLog.length, spareBat: g.spareBatteries });
  }
  return { report, keysHeld: [...g.keysHeld], notesCount: g.notesLog.length, battery: Math.round(g.batterySeconds), simSec: Math.round(B.simSec) };
});

if (!cyRes.keysHeld.length) {
  console.log('FAILED to find courtyard start key!', JSON.stringify(cyRes));
  await browser.close();
  process.exit(1);
}

// Phase 2: follow the key chain physically until all 12 opened & game won
const maxChainSteps = 16;
for (let step = 0; step < maxChainSteps; step++) {
  const wonNow = await page.evaluate(() => window.__rain.game.won);
  if (wonNow) break;

  // Decide next target door from held unused keys; otherwise find next key inside an unlocked room
  const stepRes = await runStep(`Chain step ${step + 1}`, () => {
    const B = window.__bot, R = window.__rain, g = R.game, P = R.player, ctx = R.ctx;
    const out = { stepActions: [] };

    function currentUnusedKeyApt() {
      for (const [keyId, item] of g.keyItems) {
        if (g.keysHeld.has(keyId) && !g.usedKeys.has(keyId)) {
          const aptIdx = parseInt(keyId.replace('key-apt-', ''), 10);
          return aptIdx;
        }
      }
      return null;
    }

    function doorApproachWorld(aptIdx) {
      const apt = R.apartments3[aptIdx];
      return { x: apt.side * 1.18, y0: apt.y0, z: 1.1, side: apt.side };
    }

    function enterAptThroughFrontDoor(aptIdx) {
      const apt = R.apartments3[aptIdx];
      const ed = R.entryDoors3[aptIdx];
      const s = apt.side;
      // Walk to doorway inner point then foyer free point along doorway centerline z=1.1
      B.walkPath([[s * 1.05, 1.1, apt.y0], [s * 1.9, 1.1, apt.y0], [s * 2.55, 1.1, apt.y0]], apt.y0, { tol: 0.26, maxSec: 8 });
      const fp = apt.foyer.freePoint;
      const fx = apt.planToWorldX(fp.u), fz = fp.z;
      B.walkTo(fx, apt.y0, fz, { tol: 0.3, acceptRadius: 0.7 });
      return { edLocked: ed.locked, edOpen: ed.open, pos: [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2)) };
    }

    function exitToStairwellFromCurrentRoom() {
      B.exitAptRobust();
      return P.pos.x;
    }

    function travelToAptDoor(aptIdx) {
      const d = doorApproachWorld(aptIdx);
      if (Math.abs(P.pos.x) >= 1.85 && P.pos.z <= 5.95 && P.pos.z >= -10.35 && P.pos.y >= -0.1) exitToStairwellFromCurrentRoom();
      // If outdoors (z > 6.2 or x outside building or z < -6.2) go to unit gate
      const outdoors = P.pos.z > 6.2 || P.pos.z < -6.2 || Math.abs(P.pos.x) > 27.0;
      if (outdoors) {
        const fy = -0.45;
        B.walkTo(0, fy, 9.2, { tol: 0.35, maxSec: 12 });
        // Walk into unit gate & lobby along center X=0 (auto-push gate)
        B.walkPath([[0, 7.6, -0.15], [0, 6.2, 0.0], [0, 4.2, 0.0], [0, 1.3, 0.0]], 0.0, { tol: 0.3, maxSec: 10 });
      }
      // Stair climb/descend to apt.y0
      const sr = B.goStairsToFloor(d.y0);
      if (!sr.ok) return { ok: false, stage: 'stairs', sr };
      // Walk on landing to door front approach
      B.walkPath([[d.x, 1.1, d.y0]], d.y0, { tol: 0.32, maxSec: 8 });
      return { ok: true, pos: [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2)) };
    }

    function unlockOpenAndEnter(aptIdx) {
      const ed = R.entryDoors3[aptIdx];
      const tr = travelToAptDoor(aptIdx);
      if (!tr.ok) return { ok: false, stage: 'travel', tr };
      // Aim at front door hitbox and E to unlock/open (try couple approaches if locked prompt)
      for (let attempt = 0; attempt < 3 && ed.locked; attempt++) {
        B.pressEAtMesh(ed.hitBox || ed.mesh);
        for (let i = 0; i < 20; i++) B.tick(1 / 60);
      }
      const unlockedNow = !ed.locked;
      // Open door if unlocked but closed
      if (!ed.locked && (!ed.open || Math.abs(ed.angle) < 0.6)) {
        if (!ed.open) B.pressEAtMesh(ed.hitBox || ed.mesh);
        for (let i = 0; i < 110; i++) B.tick(1 / 60);
      }
      if (ed.locked) return { ok: false, stage: 'unlock', unlockedNow };
      const ent = enterAptThroughFrontDoor(aptIdx);
      return { ok: Math.abs(P.pos.x) > 2.3, unlockedNow, ent, pos: [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2)) };
    }

    // Repeat inner loop: unlock doors with held keys until no unused keys; then hunt key inside current unlocked room
    let guardInner = 0;
    while (!g.won && guardInner < 6) {
      guardInner++;
      const nextKeyApt = currentUnusedKeyApt();
      if (nextKeyApt !== null) {
        const r = unlockOpenAndEnter(nextKeyApt);
        out.stepActions.push({ action: 'unlockAndEnter', apt: R.apartments3[nextKeyApt].num, ok: r.ok, detail: r, unlockedCount: g.unlockedRooms.size });
        if (!r.ok) return out;
        if (g.won) return { won: g.won, out };
      } else {
        // Need to find a key inside one of our unlocked apartments — choose most recently entered unlocked apartment
        let candidateApts = [...g.unlockedRooms].filter(a => !(window.__botSearched && window.__botSearched.has(a)));
        if (!candidateApts.length) {
          // Second thorough pass allowed if we already searched all (e.g. missed an approach spot)
          window.__botSearched = new Set();
          candidateApts = [...g.unlockedRooms];
        }
        if (!candidateApts.length) return { ok: false, reason: 'no candidate source apartments with keys', out };

        let foundKey = false;
        for (const srcAptIdx of candidateApts) {
          const apt = R.apartments3[srcAptIdx];
          // Travel into srcApt
          const tr = travelToAptDoor(srcAptIdx);
          if (!tr.ok) { out.stepActions.push({ action: 'travelToSourceFail', apt: apt.num, tr }); continue; }
          // Ensure door open & enter foyer
          const ed = R.entryDoors3[srcAptIdx];
          if (!ed.open) { B.pressEAtMesh(ed.hitBox); for (let i = 0; i < 90; i++) B.tick(1 / 60); }
          enterAptThroughFrontDoor(srcAptIdx);

          // 1. Read foyer pocket note via real E (if not taken)
          if (apt.pocketNoteItem && !apt.pocketNoteItem.taken) {
            const it = apt.pocketNoteItem;
            const wp = it.group.getWorldPosition(new (it.group.position.constructor)()); wp.y += 0.05;
            const yFloor = apt.y0;
            const cands = B.standCandidatesAround(wp.x, wp.z, yFloor, 0.6, 1.3, 10);
            let readOk = false;
            for (const sc of cands.slice(0, 5)) {
              B.walkTo(sc.x, yFloor, sc.z, { tol: 0.3, maxSec: 6 });
              B.aimAtPointWorld(wp);
              R.interact();
              const hadModal = !!g.modalOpen;
              if (g.modalOpen) g.closeModals();
              if (it.taken || hadModal) { readOk = true; break; }
            }
            out.stepActions.push({ action: 'readPocketNote', apt: apt.num, readOk, lastClue: g.lastClueText.slice(0, 140) });
          }

          const keysBefore = g.keysHeld.size;
          const clue = g.lastClueText || '';

          // Collect all interactive containers in this apartment (normal rooms, excluding secrets for main chain)
          const roomIds = new Set(apt.rooms.filter(r => !r.isSecret).map(r => r.id));
          // Candidate containers matching clue text (room name + container label) first; then fallback other containers in this apartment
          const allIos = R.interactMgr.objects.filter(io => io.aptIndex === srcAptIdx && io.slots && io.slots.length && io.kind !== 'pushWall' && io.kind !== 'secretWardrobe' && io.kind !== 'mover' && io.kind !== 'hatch');
          const clueMatches = allIos.filter(io => {
            const rn = io.roomName || '';
            const roomMatch = clue.includes(rn + '（') || clue.includes(rn);
            const labelMatch = clue.includes('「' + io.label + '」') || clue.includes(io.label);
            return roomMatch && labelMatch;
          });
          const searchOrder = [...clueMatches, ...allIos.filter(io => !clueMatches.includes(io))];
          out.stepActions.push({ action: 'searchApartmentForKey', apt: apt.num, clueMatchesCount: clueMatches.length, totalContainers: allIos.length });

          for (const io of searchOrder) {
            if (g.keysHeld.size > keysBefore) { foundKey = true; break; }
            if (io.kind === 'drawers') {
              for (const part of io.drawers) {
                if (g.keysHeld.size > keysBefore) break;
                // Only open if not already open
                const opened = B.ensurePartOpen(io, part);
                if (opened) B.lootItemsInScope(part.group, null);
              }
            } else if (io.kind === 'wood' || io.kind === 'fridge' || io.kind === 'wardrobe' || io.kind === 'filing') {
              // Open all doors of cabinet (or one by one and loot revealed items)
              for (const part of io.doors) {
                if (g.keysHeld.size > keysBefore) break;
                const opened = B.ensurePartOpen(io, part);
                if (opened) B.lootItemsInScope(io.root, () => true);
              }
            } else if (io.kind === 'mattress' || io.kind === 'sofa') {
              for (const part of io.parts) {
                if (g.keysHeld.size > keysBefore) break;
                const opened = B.ensurePartOpen(io, part);
                if (opened) B.lootItemsInScope(io.root, null);
              }
            } else {
              B.ensurePartOpen(io, null);
              B.lootItemsInScope(io.root, null);
            }
          }
          if (g.keysHeld.size > keysBefore) {
            if (!window.__botSearched) window.__botSearched = new Set();
            window.__botSearched.add(srcAptIdx);
            foundKey = true;
            out.stepActions.push({ action: 'FOUND_NEXT_KEY', inApt: apt.num, newKeyCount: g.keysHeld.size });
            break;
          } else {
            // Mark this apartment searched in bot memory (bot internal tracking set, NOT game state)
            if (!window.__botSearched) window.__botSearched = new Set();
            window.__botSearched.add(srcAptIdx);
            out.stepActions.push({ action: 'searchedNoKeyInApt', apt: apt.num });
          }
          void candidateApts;
        }
        // Use bot search memory to skip already-searched apartments on next loop iteration
        // Filter via wrapper below:
        if (!foundKey) {
          // Retry excluding botSearched apartments once via inner filter
          return { ok: false, reason: 'key_not_found_this_pass', out, searched: [...(window.__botSearched || [])], keysNow: [...g.keysHeld] };
        }
      }
      manageBattery();
    }

    function manageBattery() { if (g.batterySeconds < 180 && g.spareBatteries > 0) g.loadBatteryNow(); }
    if (g.modalOpen) g.closeModals();
    return {
      won: g.won,
      unlocked: g.unlockedRooms.size,
      openedCount: R.entryDoors3.filter(d => !d.locked && d.everOpened).length,
      heldKeys: [...g.keysHeld],
      usedKeys: [...g.usedKeys].length,
      batteryMin: +(g.batterySeconds / 60).toFixed(1),
      spareBat: g.spareBatteries,
      notesCount: g.notesLog.length,
      simMin: +(B.simSec / 60).toFixed(1),
      stepActions: out.stepActions.slice(-8),
      failed: out.stepActions.length ? (out.stepActions[out.stepActions.length - 1].ok === false ? out.stepActions[out.stepActions.length - 1] : null) : null
    };
  });

  if (stepRes.won) {
    console.log('*** VICTORY ACHIEVED at chain loop step', step + 1, '***');
    break;
  }
  if (stepRes.failed || stepRes.reason === 'key_not_found_this_pass' || (stepRes.reason && stepRes.reason !== undefined)) {
    console.log('CHAIN BOT STOPPED EARLY AT STEP', step + 1, JSON.stringify(stepRes));
    break;
  }
}

const final = await page.evaluate(() => {
  const R = window.__rain, g = R.game;
  return {
    won: g.won, modalOpen: g.modalOpen, winOverlayVisible: document.getElementById('winOverlay').style.display,
    unlockedCount: g.unlockedRooms.size,
    frontDoors: R.entryDoors3.map(d => ({ id: d.id, locked: d.locked, everOpened: d.everOpened })),
    playTimeMin: +(g.playTime / 60).toFixed(2),
    batteryRemainingMin: +(g.batterySeconds / 60).toFixed(2),
    batteriesCollected: g.batteriesCollected,
    clapCount: g.clapCount,
    lampBrightnessNow: +g.rawLampBrightness.toFixed(3)
  };
});
console.log('=== FINAL CHAIN BOT REPORT (seed=' + seed + ') ===');
console.log(JSON.stringify(final, null, 2));
console.log('PAGE ERRORS:', pageErrors.slice(0, 10));
await browser.close();
