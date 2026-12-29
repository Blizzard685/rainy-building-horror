import { chromium } from 'playwright-core';
import { gameUrl } from './urlHelper.mjs';

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox']
});

for (const seed of [20261225, 777777, 424242, 13579, 99991]) {
  const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(gameUrl(seed), { waitUntil: 'commit', timeout: 20000 });
  await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 180000 });

  const res = await page.evaluate(() => {
    window.__loopPaused = true;
    const R = window.__rain, W = R.ctx.world, ctx = R.ctx;
    const g = R.game;

    function distToSeg(px, pz, x1, z1, x2, z2) {
      const sx = x2 - x1, sz = z2 - z1, l2 = sx * sx + sz * sz || 1e-6;
      let t = ((px - x1) * sx + (pz - z1) * sz) / l2; t = Math.max(0, Math.min(1, t));
      return Math.hypot(px - (x1 + sx * t), pz - (z1 + sz * t));
    }
    function passable(x, z, yRef, radius = 0.28) {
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
    function nearestPassable(x, z, yRef, radius) {
      if (passable(x, z, yRef, radius)) return { x, z };
      for (let r = 0.2; r <= 1.6; r += 0.2) for (let a = 0; a < 16; a++) {
        const ang = a * Math.PI * 2 / 16, nx = x + Math.cos(ang) * r, nz = z + Math.sin(ang) * r;
        if (passable(nx, nz, yRef, radius)) return { x: nx, z: nz };
      }
      return null;
    }
    // Multi-source flood fill (BFS on grid 0.2m) from foyer freePoint over passable cells -> fast exact reachability set for whole apartment
    function reachableSet(sx, sz, yRef, minX, maxX, minZ, maxZ, radius = 0.28) {
      const CS = 0.2, ix0 = Math.floor(minX / CS), iz0 = Math.floor(minZ / CS);
      const Wn = Math.ceil((maxX - minX) / CS) + 2, Hn = Math.ceil((maxZ - minZ) / CS) + 2;
      const seen = new Uint8Array(Wn * Hn);
      const st = nearestPassable(sx, sz, yRef, radius);
      if (!st) return { has: () => false, count: 0 };
      const q = [];
      const push = (ix, iz) => { const idx = iz * Wn + ix; if (!seen[idx]) { seen[idx] = 1; q.push(idx); } };
      push(Math.round(st.x / CS) - ix0, Math.round(st.z / CS) - iz0);
      for (let qi = 0; qi < q.length; qi++) {
        const ci = q[qi], cx = ci % Wn, cz = (ci / Wn) | 0;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const nx = cx + dx, nz = cz + dz;
          if (nx < 0 || nx >= Wn || nz < 0 || nz >= Hn || seen[nz * Wn + nx]) continue;
          const rr = radius;
          if (dx !== 0 && dz !== 0) {
            if (!passable((nx + ix0) * CS, (cz + iz0) * CS, yRef, rr) || !passable((cx + ix0) * CS, (nz + iz0) * CS, yRef, rr)) continue;
          }
          if (passable((nx + ix0) * CS, (nz + iz0) * CS, yRef, rr)) push(nx, nz);
        }
      }
      return {
        count: q.length,
        has(x, z) {
          const ix = Math.round(x / CS) - ix0, iz = Math.round(z / CS) - iz0;
          // check 3x3 neighborhood around target point for any reachable cell within 0.35m
          for (let oz = -2; oz <= 2; oz++) for (let ox = -2; ox <= 2; ox++) {
            const nx = ix + ox, nz = iz + oz;
            if (nx >= 0 && nx < Wn && nz >= 0 && nz < Hn && seen[nz * Wn + nx] && Math.hypot(ox, oz) * CS <= 0.38) return true;
          }
          return false;
        }
      };
    }

    const aptsSummary = R.apartments3.map(apt => {
      const floorRooms = apt.rooms.filter(r => !r.isMezz && !r.isSecret);
      const mezzRooms = apt.rooms.filter(r => r.isMezz);
      // Layer reach set starting at foyer freePoint
      const fpx = apt.planToWorldX(apt.foyer.freePoint.u), fpz = apt.foyer.freePoint.z;
      const reachGround = reachableSet(fpx, fpz, apt.y0, apt.side * -0.2 < 0 ? -27 : 0, apt.side > 0 ? 27 : 0.5, -10.5, 6.0, 0.28);
      const minX = apt.side > 0 ? 0 : -27.2, maxX = apt.side > 0 ? 27.2 : 0;
      const rg = reachableSet(fpx, fpz, apt.y0, minX, maxX, -10.5, 6.0, 0.28);
      void reachGround;
      const unreachableRooms = [];
      let reachableRoomCount = 0;
      for (const r of floorRooms) {
        const tx = apt.planToWorldX(r.freePoint.u), tz = r.freePoint.z;
        if (rg.has(tx, tz)) reachableRoomCount++;
        else unreachableRooms.push({ name: r.name, id: r.id, u: [+r.u0.toFixed(1), +r.u1.toFixed(1)], z: [+r.z0.toFixed(1), +r.z1.toFixed(1)], freePt: [+r.freePoint.u.toFixed(2), +r.freePoint.z.toFixed(2)], clearance: +r.freePoint.clearance.toFixed(2) });
      }
      // Mezzanine reach via stairs: bottom of loftStair reachable on ground? and top reachable on mezz plane to mezz freePoint
      let mezzOk = true;
      if (mezzRooms.length && apt.loftStair) {
        const ls = apt.loftStair;
        const bottomReach = rg.has(ls.bottomX, ls.bottomZ);
        const rm = reachableSet(ls.topX, ls.topZ, ls.mezzY, minX, maxX, -10.5, 6.0, 0.26);
        for (const r of mezzRooms) {
          const tx = apt.planToWorldX(r.freePoint.u), tz = r.freePoint.z;
          if (!(bottomReach && rm.has(tx, tz))) mezzOk = false;
        }
      }

      // Also check chainSlots accessibility: is at least one free standing cell within 1.5m of slot's world position in reachable set (or mezz set)?
      return {
        num: apt.num, kind: apt.kind, ratio: +apt.volumeRatio.toFixed(2), area: Math.round(apt.clearArea), rooms: apt.roomCount,
        reachableRooms: reachableRoomCount, totalFloorRooms: floorRooms.length, unreachableRooms,
        mezzOk, hasSecret: apt.hasSecret, secretType: apt.secretInfo ? apt.secretInfo.type : null
      };
    });

    // Cross-apartment room overlap check (excluding mezz inside own loftHall)
    let overlaps = 0;
    for (let i = 0; i < R.apartments3.length; i++) for (let j = i + 1; j < R.apartments3.length; j++) {
      const A = R.apartments3[i], B = R.apartments3[j];
      if (A.side !== B.side) continue;
      for (const ra of A.rooms) for (const rb of B.rooms) {
        if (ra.isMezz || rb.isMezz) continue;
        const io = Math.min(ra.u1, rb.u1) - Math.max(ra.u0, rb.u0), iz = Math.min(ra.z1, rb.z1) - Math.max(ra.z0, rb.z0);
        const yEndA = ra.floorY + (ra.isLoftHall ? 5.86 : 2.86), yEndB = rb.floorY + (rb.isLoftHall ? 5.86 : 2.86);
        if (io > 0.01 && iz > 0.01 && Math.min(yEndA, yEndB) - Math.max(ra.floorY, rb.floorY) > 0.01) overlaps++;
      }
    }

    // Hide cabinet coverage per apartment room (Round 4 acceptance: every room has a hide cabinet)
    let roomsTotal = 0, roomsWithHideCab = 0;
    const missingHideCab = [];
    for (const apt of R.apartments3) {
      for (const r of apt.rooms) {
        roomsTotal++;
        const n = ctx.hideCabinets3.filter(c => c.aptIndex === apt.aptIndex && c.roomId === r.id).length;
        if (n >= 1) roomsWithHideCab++; else missingHideCab.push(apt.num + ':' + r.id);
      }
    }
    const brRoomsTotal = (ctx.backroomsRooms || []).length;
    const brRoomsWithCab = (ctx.backroomsRooms || []).filter(r => ctx.hideCabinets3.some(c => c.roomId === r.id)).length;

    return {
      seed: g.seed,
      allRatioIn3To8: aptsSummary.every(a => a.ratio >= 3 && a.ratio <= 8),
      minRatio: Math.min(...aptsSummary.map(a => a.ratio)), maxRatio: Math.max(...aptsSummary.map(a => a.ratio)),
      allFloorRoomsReachable: aptsSummary.every(a => a.unreachableRooms.length === 0),
      allMezzOk: aptsSummary.every(a => a.mezzOk),
      overlaps,
      secretsCount: R.secrets3.length,
      roomsTotal, roomsWithHideCab, missingHideCab,
      brRoomsTotal, brRoomsWithCab,
      aptsSummary
    };
  });

  const ok = res.allRatioIn3To8 && res.allFloorRoomsReachable && res.allMezzOk && res.overlaps === 0 && res.roomsWithHideCab === res.roomsTotal && res.brRoomsWithCab === res.brRoomsTotal && errs.length === 0;
  console.log('=== CONNECTIVITY AUDIT SEED ' + seed + (ok ? ' PASS ===' : ' FAIL ==='));
  console.log(JSON.stringify({ ok, allRatioIn3To8: res.allRatioIn3To8, allFloorRoomsReachable: res.allFloorRoomsReachable, allMezzOk: res.allMezzOk, overlaps: res.overlaps, ratioRange: [res.minRatio, res.maxRatio], hideCab: `${res.roomsWithHideCab}/${res.roomsTotal}`, missingHideCab: res.missingHideCab, brCab: `${res.brRoomsWithCab}/${res.brRoomsTotal}`, unreachableSample: res.aptsSummary.flatMap(a => a.unreachableRooms.map(u => a.num + ':' + u.name)) }, null, 2));
  console.log('errs:', errs);
  if (!ok) process.exitCode = 1;
  await page.close();
}
await browser.close();


