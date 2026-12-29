import { chromium } from 'playwright-core';
import { gameUrl } from './urlHelper.mjs';
import fs from 'fs';

const seed = parseInt(process.argv[2] || '20261225', 10);
const botSrc = fs.readFileSync(new URL('./chainBot.mjs', import.meta.url), 'utf8');
const installCode = botSrc.match(/await page\.evaluate\(\(\) => \{([\s\S]*?)\n\}\);\n\nconst t0 = Date\.now\(\);/)[1];

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox', '--autoplay-policy=no-user-gesture-required']
});
const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
const pageErrors = [];
page.on('pageerror', e => pageErrors.push(String(e)));
await page.goto(gameUrl(seed), { waitUntil: 'commit', timeout: 20000 });
await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 180000 });
await page.evaluate(installCode);

const tStart = Date.now();
const res = await page.evaluate(() => {
  const R = window.__rain, B = window.__bot, THREE = window.__THREE, ctx = R.ctx, W = ctx.world, P = R.player, g = R.game, mgr = R.interactMgr;

  // Budget-bounded physical step (hard ceiling on ticks per action so bot never grinds forever)
  function simStep(n = 1) {
    for (let i = 0; i < n; i++) {
      R.physicsStep(1 / 60);
      g.step(1 / 60);
      mgr.update(1 / 60);
      R.atmosphere._updateLamps(1 / 60, R.atmosphere.time, 0.5);
    }
  }
  B.tick = simStep;
  g.modalOpen && g.closeModals();

  // Fast prefiltered passable on a Y level (identical physics geometry tests)
  function makePass(yRef, radius = 0.28) {
    const doorArr = [], dynArr = [];
    for (const d of ctx.doors) {
      if (yRef + 1.7 < d.hy || yRef + 0.3 > d.hy + d.height) continue;
      const rot = d.group.rotation.y;
      const ex = d.hx + d.width * Math.cos(rot), ez = d.hz - d.width * Math.sin(rot);
      doorArr.push(d.hx, d.hz, ex - d.hx, ez - d.hz, radius + d.thick * 0.5 + 0.02);
    }
    for (const b of ctx.dynAabbs) {
      if (b.enabled === false || b.maxY <= yRef + 0.44 || b.minY >= yRef + 1.66) continue;
      dynArr.push(b.minX, b.maxX, b.minZ, b.maxZ);
    }
    const r2 = radius * radius;
    return function (x, z) {
      const gr = W.groundAt(x, z, 0.12, yRef + 0.04, 0.36);
      if (Math.abs(gr.y - yRef) > 0.12) return false;
      const cands = W.queryGrid(W.colGrid, x, z, radius + 0.2);
      for (let i = 0; i < cands.length; i++) {
        const c = cands[i];
        if (c.enabled === false || c.maxY <= yRef + 0.44 || c.minY >= yRef + 1.66) continue;
        const cx = x < c.minX ? c.minX : (x > c.maxX ? c.maxX : x), cz = z < c.minZ ? c.minZ : (z > c.maxZ ? c.maxZ : z);
        const dx = x - cx, dz = z - cz;
        if (dx * dx + dz * dz < r2) return false;
      }
      for (let i = 0; i < dynArr.length; i += 4) {
        const minX = dynArr[i], maxX = dynArr[i + 1], minZ = dynArr[i + 2], maxZ = dynArr[i + 3];
        const cx = x < minX ? minX : (x > maxX ? maxX : x), cz = z < minZ ? minZ : (z > maxZ ? maxZ : z);
        const dx = x - cx, dz = z - cz;
        if (dx * dx + dz * dz < r2) return false;
      }
      for (let i = 0; i < doorArr.length; i += 5) {
        const x1 = doorArr[i], z1 = doorArr[i + 1], sx = doorArr[i + 2], sz = doorArr[i + 3], l2 = sx * sx + sz * sz || 1e-6;
        let tt = ((x - x1) * sx + (z - z1) * sz) / l2; tt = tt < 0.02 ? 0.02 : (tt > 0.99 ? 0.99 : tt);
        const dx = x - (x1 + sx * tt), dz = z - (z1 + sz * tt), md = doorArr[i + 4];
        if (dx * dx + dz * dz < md * md) return false;
      }
      return true;
    };
  }

  // Compact A* on 0.2m grid returning raw cell path (pad grows 2, 6, 14)
  function rawAstar(sx, sz, gx, gz, yRef, radius = 0.28, limitCells = 14000) {
    const pass = makePass(yRef, radius);
    const np = (x, z) => {
      if (pass(x, z)) return [x, z];
      for (let r = 0.2; r <= 1.8; r += 0.2) for (let a = 0; a < 16; a++) {
        const nx = x + Math.cos(a * Math.PI / 8) * r, nz = z + Math.sin(a * Math.PI / 8) * r;
        if (pass(nx, nz)) return [nx, nz];
      }
      return null;
    };
    const sN = np(sx, sz), gN = np(gx, gz);
    if (!sN || !gN) return null;
    for (const pad of [3, 8, 18]) {
      const minX = Math.min(sN[0], gN[0]) - pad, maxX = Math.max(sN[0], gN[0]) + pad;
      const minZ = Math.min(sN[1], gN[1]) - pad, maxZ = Math.max(sN[1], gN[1]) + pad;
      const CS = 0.2, ix0 = Math.floor(minX / CS), iz0 = Math.floor(minZ / CS);
      const Wn = Math.ceil((maxX - minX) / CS) + 2, Hn = Math.ceil((maxZ - minZ) / CS) + 2;
      const sIdx = (Math.round(sN[1] / CS) - iz0) * Wn + (Math.round(sN[0] / CS) - ix0);
      const gIdx = (Math.round(gN[1] / CS) - iz0) * Wn + (Math.round(gN[0] / CS) - ix0);
      const total = Wn * Hn;
      const gs = new Float32Array(total).fill(1e9), came = new Int32Array(total).fill(-1), closed = new Uint8Array(total);
      const open = [sIdx]; gs[sIdx] = 0; const fScore = new Float32Array(total).fill(1e9); fScore[sIdx] = Math.hypot(gIdx % Wn - sIdx % Wn, ((gIdx / Wn) | 0) - ((sIdx / Wn) | 0));
      const dirs = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
      let exp = 0, found = false;
      while (open.length && exp < limitCells) {
        // pop min f (linear scan on small open list with swap-remove)
        let bi = 0;
        for (let i = 1; i < open.length; i++) if (fScore[open[i]] < fScore[open[bi]]) bi = i;
        const ci = open[bi]; open[bi] = open[open.length - 1]; open.pop();
        if (closed[ci]) continue;
        closed[ci] = 1; exp++;
        if (ci === gIdx) { found = true; break; }
        const cx = ci % Wn, cz = (ci / Wn) | 0;
        for (const [dx, dz, cost] of dirs) {
          const nx = cx + dx, nz = cz + dz;
          if (nx < 0 || nx >= Wn || nz < 0 || nz >= Hn) continue;
          const ni = nz * Wn + nx;
          if (closed[ni]) continue;
          const wx = (nx + ix0) * CS, wz = (nz + iz0) * CS;
          if (!pass(wx, wz)) continue;
          if (dx !== 0 && dz !== 0 && (!pass((nx + ix0) * CS, (cz + iz0) * CS) || !pass((cx + ix0) * CS, (nz + iz0) * CS))) continue;
          const ng = gs[ci] + cost;
          if (ng < gs[ni]) {
            gs[ni] = ng; came[ni] = ci;
            fScore[ni] = ng + Math.hypot(gIdx % Wn - nx, ((gIdx / Wn) | 0) - nz);
            open.push(ni);
          }
        }
      }
      if (found) {
        const raw = [];
        let c = gIdx;
        while (c !== -1) { raw.push([(c % Wn + ix0) * CS, ((c / Wn | 0) + iz0) * CS]); c = came[c]; }
        raw.reverse();
        return raw;
      }
    }
    return null;
  }

  function walkDirect(tx, tz, maxTicks = 40) {
    for (let i = 0; i < maxTicks; i++) {
      const dx = tx - P.pos.x, dz = tz - P.pos.z, dh = Math.hypot(dx, dz);
      if (dh < 0.16) return true;
      P.yaw = Math.atan2(-dx, -dz); P.pitch = 0;
      P.virtualMove = { f: 1, r: 0, run: false, up: 0 };
      simStep(1);
    }
    P.virtualMove = null;
    return Math.hypot(tx - P.pos.x, tz - P.pos.z) < 0.24;
  }

  // Hard-budget walkTo: follows raw A* cells with per-cell tick cap and TOTAL tick budget <= maxTicksBudget
  function walkTo(tx, yRef, tz, opts = {}) {
    const acc = opts.acceptRadius || 0.45;
    const budget = opts.budgetTicks || 900; // max 15s simulated per call
    let spent = 0;
    for (let attempt = 0; attempt < 3 && spent < budget; attempt++) {
      if (Math.hypot(P.pos.x - tx, P.pos.z - tz) < acc && Math.abs(P.pos.y - yRef) < 0.8) { P.virtualMove = null; return { ok: true, pos: [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2)) }; }
      const raw = rawAstar(P.pos.x, P.pos.z, tx, tz, yRef, attempt === 2 ? 0.27 : 0.28, 14000);
      if (!raw || raw.length < 1) return { ok: false, pos: [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2)) };
      let aborted = false;
      for (let ri = 1; ri < raw.length; ri++) {
        const [wx, wz] = raw[ri];
        // Skip close consecutive cells within 0.32m if straight segment already near
        if (ri < raw.length - 1 && Math.hypot(P.pos.x - raw[ri + 1][0], P.pos.z - raw[ri + 1][1]) < Math.hypot(wx - raw[ri + 1][0], wz - raw[ri + 1][1]) - 0.05) continue;
        for (let s = 0; s < 22; s++) {
          const dx = wx - P.pos.x, dz = wz - P.pos.z, dh = Math.hypot(dx, dz);
          if (dh < 0.17) break;
          P.yaw = Math.atan2(-dx, -dz); P.pitch = 0;
          P.virtualMove = { f: 1, r: 0, run: false, up: 0 };
          simStep(1); spent++;
          if (spent >= budget) break;
        }
        if (Math.hypot(wx - P.pos.x, wz - P.pos.z) > 0.32) {
          // sidestep once & replan from here
          P.virtualMove = { f: 0, r: (attempt % 2 ? 1 : -1), run: false, up: 0 };
          simStep(16); spent += 16; P.virtualMove = null;
          aborted = true; break;
        }
        if (spent >= budget) break;
      }
      P.virtualMove = null;
      if (Math.hypot(P.pos.x - tx, P.pos.z - tz) < acc && Math.abs(P.pos.y - yRef) < 0.8) return { ok: true, pos: [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2)) };
      void aborted;
    }
    P.virtualMove = null;
    return { ok: Math.hypot(P.pos.x - tx, P.pos.z - tz) < acc && Math.abs(P.pos.y - yRef) < 0.8, pos: [P.pos.x, P.pos.y, P.pos.z].map(v => +v.toFixed(2)) };
  }

  function pressEOn(mesh) {
    mesh.updateMatrixWorld(true);
    const c = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());
    const eye = P.pos.clone(); eye.y += P.eyeHeight;
    const d = Math.hypot(c.x - eye.x, c.z - eye.z);
    // If target > 2.2m away, return false without moving
    if (Math.hypot(c.x - P.pos.x, c.z - P.pos.z) > 2.3 || Math.abs(c.y - eye.y) > 2.2) return false;
    void d;
    R.lookAt(c.x, c.y, c.z);
    P.update(0.016, false); P.updateCamera(0); R.camera.updateMatrixWorld(true); R.scene.updateMatrixWorld(true);
    R.interact();
    if (g.modalOpen === 'note' || g.modalOpen === 'journal') g.closeModals();
    return true;
  }

  // Open a part via real E, stepping toward it along budget-bounded walkTo with short micro steps
  function openPart(io, part) {
    const isOpen = () => {
      if (io.kind === 'drawers') return part.target > 0.5 && part.frac > 0.45;
      if (io.kind === 'mattress' || io.kind === 'sofa') return part.target > 0.5 && part.frac > 0.55;
      if (io.kind === 'liddedbox') return part.frac > 0.45;
      return part.target > 0.5;
    };
    if (isOpen()) return true;
    const hm = part ? part.hitMesh : io.hitMesh;
    if (!hm) return false;
    // If on different floor level in loft, climb/descend internal loft stairs first
    ensureLevelFor(io);

    // Walk to stand near hitbox center via raw A* on yFloor
    hm.updateMatrixWorld(true);
    const hc = new THREE.Box3().setFromObject(hm).getCenter(new THREE.Vector3());
    const yF = io.y !== undefined ? io.y : io.root.position.y;
    // Compute inward front direction of furniture (from furniture center to hitbox)
    let dx = hc.x - io.cx, dz = hc.z - io.cz; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    // Candidate stand points: current pos, then around hc along outward front
    const cands = [{ x: P.pos.x, z: P.pos.z }];
    for (const dist of [0.95, 1.2, 0.78]) {
      for (const ang of [0, 0.5, -0.5, 1.0, -1.0]) {
        const ca = Math.cos(ang), sa = Math.sin(ang);
        const ux = dx * ca - dz * sa, uz = dx * sa + dz * ca;
        cands.push({ x: hc.x + ux * dist, z: hc.z + uz * dist });
      }
    }
    for (const c of cands) {
      if (isOpen()) return true;
      // Try E from current position first
      for (let t = 0; t < 3 && !isOpen(); t++) { pressEOn(hm); simStep(10); }
      if (isOpen()) return true;
      const w = walkTo(c.x, yF, c.z, { acceptRadius: 0.32, budgetTicks: 420 });
      void w;
      for (let t = 0; t < 4 && !isOpen(); t++) { pressEOn(hm); simStep(14); }
      if (isOpen()) {
        // If drawer/door is mid-animation step a bit more
        simStep(30);
        return true;
      }
    }
    return isOpen();
  }

  function takeInScope(scopeRoot, onlyType = null) {
    let picked = 0;
    for (let pass = 0; pass < 6; pass++) {
      const items = ctx.lootItems.filter(it => {
        if (it.taken) return false;
        if (onlyType && it.type !== onlyType) return false;
        let p = it.group.parent;
        while (p) { if (p === scopeRoot) return true; p = p.parent; }
        return it.isRevealed();
      });
      if (!items.length) break;
      let progress = false;
      for (const it of items) {
        if (it.taken || !it.isRevealed()) continue;
        it.group.updateMatrixWorld(true);
        const wp = it.group.getWorldPosition(new THREE.Vector3());
        // Ensure player within reach of item
        if (Math.hypot(P.pos.x - wp.x, P.pos.z - wp.z) > 1.9 || Math.abs(P.pos.y - (P.pos.y)) > 1.8) {
          // Walk near item on current floor
          walkTo(wp.x, P.pos.y, wp.z, { acceptRadius: 1.15, budgetTicks: 300 });
        }
        for (let attempt = 0; attempt < 14 && !it.taken; attempt++) {
          const beforeLog = g.notesLog.length, beforeKeys = g.keysHeld.size, beforeSpare = g.spareBatteries, beforeRelics = g.relics.length;
          if (g.modalOpen === 'note') { g.closeModals(); simStep(2); }
          // Aim slightly toward item center
          const ip = it.group.getWorldPosition(new THREE.Vector3());
          R.lookAt(ip.x, ip.y + 0.05, ip.z); P.update(0.016, false); P.updateCamera(0); R.scene.updateMatrixWorld(true);
          R.interact();
          if (g.modalOpen === 'note') g.closeModals();
          simStep(3);
          if (it.taken || g.notesLog.length > beforeLog || g.keysHeld.size > beforeKeys || g.spareBatteries > beforeSpare || g.relics.length > beforeRelics) { progress = true; picked++; break; }
          // Micro-step to find angle
          const ang = (attempt % 7) * (Math.PI * 2 / 7), sideR = (attempt < 7 ? 0.32 : -0.32);
          const vx = Math.cos(ang) * sideR, vz = Math.sin(ang) * sideR;
          const yaw = Math.atan2(-vx, -vz); P.yaw = yaw; P.virtualMove = { f: 1, r: 0, run: false, up: 0 }; simStep(16); P.virtualMove = null;
          if (pass > 0) break;
        }
      }
      if (!progress) break;
    }
    return picked;
  }

  function openAndLoot(io, part = null) {
    if (io.kind === 'drawers') {
      for (const p of (part ? [part] : io.drawers)) {
        openPart(io, p); takeInScope(p.group, null);
      }
    } else if (io.kind === 'mattress' || io.kind === 'sofa') {
      for (const p of (part ? [part] : io.parts)) {
        openPart(io, p);
        // Stand beside foot/middle of bed to grab items from board
        takeInScope(io.root, null);
      }
    } else if (io.kind === 'fridge' || io.kind === 'wardrobe' || io.kind === 'wood' || io.kind === 'filing') {
      for (const p of io.doors) openPart(io, p);
      takeInScope(io.root, null);
    } else if (io.kind === 'liddedbox') {
      openPart(io, io); takeInScope(io.root, null);
    }
  }

  // Ensure player on furniture's level inside loft apartments using internal stairs physically
  function ensureLevelFor(io) {
    const yT = io.y !== undefined ? io.y : io.root.position.y;
    if (Math.abs(P.pos.y - yT) < 0.85) return true;
    const apt = R.apartments3[io.aptIndex];
    if (!apt || !apt.loftStair) return false;
    const ls = apt.loftStair;
    // Walk on current plane toward stair bottom/top using mezz or floor passable
    if (yT > P.pos.y + 1.0) {
      // Need to climb from ground: first walk on floorY plane to stair bottom
      walkTo(ls.bottomX, ls.floorY, ls.bottomZ, { acceptRadius: 0.35, budgetTicks: 700 });
      // Physical climb along stair centerline (stairs steps 0.24m deep, stepH 0.42 handles!)
      walkStairsLine(ls.bottomX, ls.bottomZ, ls.topX, ls.topZ, ls.floorY, 700);
      // Step slightly further onto mezz deck
      walkTo(ls.topX, ls.mezzY, ls.topZ - 0.3, { acceptRadius: 0.35, budgetTicks: 200 });
    } else {
      // Descend from mezz
      walkTo(ls.topX, ls.mezzY, ls.topZ, { acceptRadius: 0.35, budgetTicks: 600 });
      walkStairsLine(ls.topX, ls.topZ, ls.bottomX, ls.bottomZ, ls.floorY, 700);
    }
    return Math.abs(P.pos.y - yT) < 1.2;
  }

  function walkStairsLine(x0, z0, x1, z1, yFloor, budgetTicks) {
    let spent = 0;
    for (let i = 0; i < budgetTicks; i++) {
      const dx = x1 - P.pos.x, dz = z1 - P.pos.z, dh = Math.hypot(dx, dz);
      if (dh < 0.24) { P.virtualMove = null; return true; }
      P.yaw = Math.atan2(-dx, -dz); P.pitch = 0;
      P.virtualMove = { f: 1, r: 0, run: false, up: 0 };
      simStep(1); spent++;
    }
    P.virtualMove = null;
    return Math.hypot(x1 - P.pos.x, z1 - P.pos.z) < 0.4;
  }

  // Exit apartment interior to stairwell core (|x| < 1.85)
  function exitToStairs() {
    for (let attempt = 0; attempt < 3 && Math.abs(P.pos.x) >= 1.85; attempt++) {
      // If on loft mezz, descend internal stairs first
      for (const apt of R.apartments3) {
        if (apt.loftStair && Math.abs(P.pos.y - apt.loftStair.mezzY) < 0.9) {
          const ls = apt.loftStair;
          walkTo(ls.topX, ls.mezzY, ls.topZ, { acceptRadius: 0.4, budgetTicks: 400 });
          walkStairsLine(ls.topX, ls.topZ, ls.bottomX, ls.bottomZ, ls.floorY, 600);
        }
      }
      if (Math.abs(P.pos.x) < 1.85) break;
      const s = P.pos.x < 0 ? -1 : 1;
      const fy = Math.round(P.pos.y / 3) * 3;
      const apt = R.apartments3.find(a => a.side === s && a.y0 === fy) || R.apartments3.find(a => a.side === s);
      const ed = apt ? R.entryDoors3[apt.aptIndex] : null;
      // Walk to foyer inner doorway (foyer.freePoint guaranteed connected from every room)
      if (apt) {
        const fp = apt.foyer.freePoint;
        walkTo(apt.planToWorldX(fp.u), fy, fp.z, { acceptRadius: 0.5, budgetTicks: 900 });
      }
      walkTo(s * 2.62, fy, 1.1, { acceptRadius: 0.35, budgetTicks: 400 });
      if (ed && !ed.open) {
        pressEOn(ed.hitBox);
        simStep(80);
      }
      // Walk straight along doorway centerline through front door into stairwell
      walkDirect(s * 2.05, 1.1, 140); // ignore y in walkDirect? walkDirect uses dx,dz only & simStep
      walkDirect(s * 1.05, 1.1, 140);
    }
    P.virtualMove = null;
    return Math.abs(P.pos.x) < 1.85;
  }

  // Main stairwell go to target floor Y
  function goFloor(targetY) {
    if (Math.abs(P.pos.x) >= 1.85 || P.pos.z > 6.0) {
      // If outdoors go into unit gate first
      if (P.pos.z > 6.0 || Math.abs(P.pos.x) > 27) {
        walkTo(0, -0.45, 9.2, { acceptRadius: 0.5, budgetTicks: 900 });
        // Walk into lobby & stairwell core
        for (const wp of [[0, 7.4, -0.15], [0, 6.0, 0], [0, 4.0, 0], [0, 1.2, 0]]) walkDirect(wp[0], wp[1], 140);
      } else {
        exitToStairs();
      }
    }
    if (Math.abs(P.pos.x) >= 1.85) exitToStairs();
    for (let guard = 0; guard < 10 && Math.abs(P.pos.y - targetY) > 0.6; guard++) {
      const b = Math.round(P.pos.y / 3) * 3;
      if (targetY > P.pos.y + 0.5) {
        // Ascend: [-0.95] north flight -> landing -> [0.95] south flight up
        walkDirect(-0.95, -0.2, 120); P.pos.y;
        for (const [wx, wz] of [[-0.95, -0.2], [-0.95, -3.35], [0.95, -3.35], [0.95, -0.3], [0.2, 0.8]]) {
          let ok = false;
          for (let i = 0; i < 360; i++) {
            const dx = wx - P.pos.x, dz = wz - P.pos.z;
            if (Math.hypot(dx, dz) < 0.25) { ok = true; break; }
            P.yaw = Math.atan2(-dx, -dz); P.pitch = 0; P.virtualMove = { f: 1, r: 0, run: false, up: 0 }; simStep(1);
          }
          P.virtualMove = null;
          if (!ok) break;
        }
      } else {
        for (const [wx, wz] of [[0.95, -0.3], [0.95, -3.35], [-0.95, -3.35], [-0.95, -0.3], [-0.2, 0.8]]) {
          let ok = false;
          for (let i = 0; i < 360; i++) {
            const dx = wx - P.pos.x, dz = wz - P.pos.z;
            if (Math.hypot(dx, dz) < 0.25) { ok = true; break; }
            P.yaw = Math.atan2(-dx, -dz); P.pitch = 0; P.virtualMove = { f: 1, r: 0, run: false, up: 0 }; simStep(1);
          }
          P.virtualMove = null;
          if (!ok) break;
        }
      }
      manageBatteryAuto();
    }
    return Math.abs(P.pos.y - targetY) <= 0.65;
  }

  // Battery management using real mechanics (R loadBattery when low & spare available; clap in stairwells to save battery)
  function manageBatteryAuto() {
    if (g.batterySeconds < 90 && g.spareBatteries > 0) {
      g.loadBatteryNow();
      P.flashOn = true;
    }
    if (g.batterySeconds < 1 && g.spareBatteries > 0) { g.loadBatteryNow(); P.flashOn = true; }
  }

  function goToAptAndUnlock(aptIdx) {
    const apt = R.apartments3[aptIdx], ed = R.entryDoors3[aptIdx], s = apt.side;
    exitToStairs(); // no-op quickly if already in stairs
    if (P.pos.z > 6.0) { goFloor(apt.y0); }
    if (!goFloor(apt.y0)) {
      // Try one extra exitToStairs + goFloor
      exitToStairs(); goFloor(apt.y0);
    }
    // Approach front door on landing
    walkTo(s * 1.18, apt.y0, 1.1, { acceptRadius: 0.25, budgetTicks: 420 });
    for (let t = 0; t < 5 && ed.locked; t++) { pressEOn(ed.hitBox || ed.mesh); simStep(20); }
    const unlocked = !ed.locked;
    if (!ed.open && unlocked) { pressEOn(ed.hitBox || ed.mesh); simStep(70); }
    if (ed.open) {
      // Enter into foyer freePoint along centerline
      walkDirect(s * 2.05, 1.1, 140); walkDirect(s * 2.55, 1.1, 140);
      const fp = apt.foyer.freePoint;
      walkTo(apt.planToWorldX(fp.u), apt.y0, fp.z, { acceptRadius: 0.45, budgetTicks: 500 });
    }
    return { unlocked, everOpened: ed.everOpened, open: ed.open };
  }

  // Read pocket note item by E from foyer
  function readPocketNote(apt) {
    const note = apt.pocketNoteItem;
    if (!note || note.taken) return false;
    // Find note group world position
    const wp = note.group.getWorldPosition(new THREE.Vector3());
    // Stand ~1.1m inside foyer from pocket wall
    const s = apt.side;
    const standX = wp.x - s * 0.95, standZ = wp.z;
    walkTo(standX, apt.y0, standZ, { acceptRadius: 0.4, budgetTicks: 450 });
    for (let t = 0; t < 4; t++) {
      const before = g.notesLog.length;
      R.lookAt(wp.x, wp.y, wp.z); P.update(0.016, false); P.updateCamera(0); R.scene.updateMatrixWorld(true);
      R.interact();
      if (g.modalOpen === 'note') { g.closeModals(); simStep(2); }
      simStep(4);
      if (g.notesLog.length > before || t === 2) {
        if (g.lastClueText && g.lastClueText.includes(apt.num + ' 室的')) return true;
      }
      // micro-shift z
      walkDirect(P.pos.x, standZ + (t % 2 ? 0.35 : -0.35), 40);
    }
    return g.lastClueText.includes(apt.num + ' 室的');
  }

  function matchClueIos(apt, clue) {
    const all = mgr.objects.filter(o => o.aptIndex === apt.aptIndex && o.slots && o.slots.length && o.roomName && o.roomName !== '隐蔽夹层' && o.kind !== 'mover' && o.kind !== 'hatch');
    const m = all.filter(io => clue.includes(io.roomName) && clue.includes('「' + io.label + '」'));
    // Also sort by label exactness; return m (may have same-label pieces in room)
    return { matched: m, all };
  }

  const report = { courtyard: null, steps: [], won: false };
  g.spareBatteries = g.spareBatteries; // initial game state untouched
  P.flashOn = true;

  // ---------------- Stage 1: Courtyard find first key ----------------
  const courtBoxes = mgr.objects.filter(o => o.aptIndex === -1);
  // Order known by labels: flowerbed, mailbox, clothesline crate — try flowerbed then mailbox then crate (like curious player)
  const orderLabels = ['花坛', '信箱', '晾衣绳'];
  const boxOrder = [];
  for (const kw of orderLabels) { const b = courtBoxes.find(x => x.label.includes(kw)); if (b && !boxOrder.includes(b)) boxOrder.push(b); }
  for (const b of courtBoxes) if (!boxOrder.includes(b)) boxOrder.push(b);
  const courtLog = [];
  for (const box of boxOrder) {
    if (g.keysHeld.size > 0) break;
    // Walk from courtyard spawn to box on outdoor ground y = -0.45 via outdoor passable (groundAt around -0.45)
    const cx = box.cx, cz = box.cz;
    // Outdoor walk path via direct steps with simple obstacle avoidance (courtyard wide open)
    const standZ = cz + 1.45;
    for (let i = 0; i < 420; i++) {
      const dx = cx - P.pos.x, dz = standZ - P.pos.z;
      if (Math.hypot(dx, dz) < 0.35) break;
      P.yaw = Math.atan2(-dx, -dz); P.pitch = 0; P.virtualMove = { f: 1, r: 0, run: true, up: 0 }; simStep(1);
    }
    P.virtualMove = null;
    if (box.kind === 'liddedbox') { openPart(box, box); takeInScope(box.root, null); }
    else openAndLoot(box);
    simStep(10);
    if (g.modalOpen) g.closeModals();
    courtLog.push({ box: box.label, keysNow: [...g.keysHeld], spare: g.spareBatteries });
  }
  report.courtyard = { log: courtLog, keys: [...g.keysHeld], simMin: +(g.playTime / 60).toFixed(2) };
  if (!g.keysHeld.size) { report.fail = 'no first key in courtyard'; return report; }

  // ---------------- Stage 2: Follow key chain cleanly ----------------
  const unlockedSet = new Set();
  let outerGuard = 0;
  while (!g.won && outerGuard < 28) {
    outerGuard++;
    manageBatteryAuto();
    if (g.modalOpen) g.closeModals();
    // Pick next held key whose target front door is still locked (or unlocked but neverOpened)
    let targetApt = -1;
    for (const keyId of g.keysHeld) {
      const m = /^key-apt-(\d+)$/.exec(keyId);
      if (!m) continue;
      const ai = parseInt(m[1], 10);
      const ed = R.entryDoors3[ai];
      if (ed.locked || !ed.everOpened) { targetApt = ai; break; }
    }
    if (targetApt < 0) {
      // Check if all front doors already everOpened
      if (R.entryDoors3.every(d => !d.locked && d.everOpened)) { g.won || (g.won = false); break; }
      report.fail = 'keysHeld exhausted but not all doors opened'; break;
    }
    const targetNum = R.entryDoors3[targetApt] ? R.apartments3[targetApt].num : '?';
    const u = goToAptAndUnlock(targetApt);
    report.steps.push({ action: 'unlock', apt: targetNum, aptIdx: targetApt, ...u, simMin: +(g.playTime / 60).toFixed(2) });
    if (!u.unlocked) { report.fail = 'failed to unlock target ' + targetNum + ' pos=' + [P.pos.x.toFixed(2), P.pos.y.toFixed(2), P.pos.z.toFixed(2)]; break; }

    // Read this apartment's chain clue note and search matched furniture for next key (not needed if all 12 now opened!)
    if (!g.won) {
      const apt = R.apartments3[targetApt];
      const hasNextKeyForLockedDoor = () => {
        for (const keyId of g.keysHeld) {
          const m = /^key-apt-(\d+)$/.exec(keyId);
          if (!m) continue;
          const ai = parseInt(m[1], 10);
          if (R.entryDoors3[ai].locked || !R.entryDoors3[ai].everOpened) return true;
        }
        return R.entryDoors3.every(d => !d.locked && d.everOpened);
      };
      if (!hasNextKeyForLockedDoor()) {
        readPocketNote(apt);
        const clue = g.lastClueText || '';
        const { matched, all } = matchClueIos(apt, clue);
        report.steps.push({ action: 'clue', apt: apt.num, matchedCount: matched.length, clueSnippet: clue.slice(0, 95) });
        let found = false;
        // Search clue-matched containers first (prioritize exact matching label+room, deduplicate)
        const order = [...matched, ...all.filter(io => !matched.includes(io))];
        for (const io of order) {
          if (hasNextKeyForLockedDoor()) { found = true; break; }
          // Only visit fallback non-matched after matched exhausted; bound fallback to 14 containers to stay fast
          openAndLoot(io);
          simStep(20);
        }
        if (hasNextKeyForLockedDoor()) found = true;
        if (!found) {
          report.fail = 'key not found in ' + apt.num + ' after clue search (matched=' + matched.length + ') pos=' + [P.pos.x.toFixed(2), P.pos.y.toFixed(2), P.pos.z.toFixed(2)];
          break;
        }
      }
    }
  }
  // Give victory overlay one final update & DOM check
  simStep(30);
  report.won = g.won;
  report.modalOpen = g.modalOpen;
  report.winOverlayDisplay = document.getElementById('winOverlay')?.style.display;
  report.unlockedCount = R.entryDoors3.filter(d => !d.locked && d.everOpened).length;
  report.all12Opened = R.entryDoors3.every(d => !d.locked && d.everOpened);
  report.finalSimMin = +(g.playTime / 60).toFixed(2);
  report.batteryRemainingMin = +(g.batterySeconds / 60).toFixed(2);
  report.notesCount = g.notesLog.length;
  report.lampBrightness = +g.soundLampBrightness.toFixed(3);
  return report;
});

console.log('=== CHAIN CLEAN REPORT seed=' + seed + ' wallSec=' + ((Date.now() - tStart) / 1000).toFixed(1) + ' ===');
console.log(JSON.stringify({ won: res.won, modalOpen: res.modalOpen, winOverlayDisplay: res.winOverlayDisplay, unlockedCount: res.unlockedCount, all12Opened: res.all12Opened, finalSimMin: res.finalSimMin, batteryRemainingMin: res.batteryRemainingMin, notesCount: res.notesCount, fail: res.fail, courtyard: res.courtyard && { keys: res.courtyard.keys, simMin: res.courtyard.simMin } }, null, 1));
// Print clue distribution summary & failures
const clues = (res.steps || []).filter(s => s.action === 'clue').map(s => ({ apt: s.apt, m: s.matchedCount, clue: s.clueSnippet }));
console.log('Chain clues (' + clues.length + '):');
for (const c of clues) console.log('  ', c.apt, 'matches=' + c.m, c.clue.replace(/\n/g, ' '));
if (res.fail) console.log('Last steps:', JSON.stringify(res.steps.slice(-3), null, 1));
console.log('PAGE ERRORS:', pageErrors.slice(0, 5));
await browser.close();
