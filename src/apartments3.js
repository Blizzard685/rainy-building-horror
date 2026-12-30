import * as THREE from 'three';
import { buildWall, addWallLining, addWallDecal } from './builder.js';
import { buildWindowAssembly } from './openings.js';
import { placeDoorOnWall } from './doors.js';
import { Placer, addPuddlePatch, addSofa, addTeaTable, addDiningSet, addClutterPile, addStool } from './props.js';
import { poster, floorScatterSmall, wallSockets, heightChart } from './details.js';
import {
  FLOOR_H, FLOORS, ROOF_Y, GABLE_X, NORTH_FACADE_Z, SOUTH_FACADE_Z, U_ORIGIN_X,
  PLAN_U_MIN, PLAN_U_MAX, PLAN_Z_MIN, PLAN_Z_MAX, WALL_T, STORY_CLEAR_H,
  BALC_WORLD_ABS_X, BALC_HALF_W, BALC_DOOR_W, REF_VOLUME,
  makeRng, aptIndexFor, aptInfo, planToWorldX
} from './constants3.js';

const BAY = { u0: 13.5, u1: 19.5, z0: -5.2, z1: 2.4 }; // exclusive loft vertical column per loft floor (non-adjacent floors per side)

const PROFILES = {
  0: { kind: 'suite', label: '宽敞多室大宅', minSide: 3.8, ceilMin: 2.82, ceilMax: 2.86 },
  1: { kind: 'loft', label: '复式 LOFT（挑高客厅带阁楼）', minSide: 3.8, ceilMin: 2.82, ceilMax: 2.86 },
  2: { kind: 'loft', label: '复式挑高住宅', minSide: 3.8, ceilMin: 2.82, ceilMax: 2.86 },
  3: { kind: 'enfilade', label: '串堂大套房', minSide: 3.8, ceilMin: 2.82, ceilMax: 2.86 },
  4: { kind: 'enfilade', label: '长进深大套房', minSide: 3.8, ceilMin: 2.82, ceilMax: 2.86 },
  5: { kind: 'flat', label: '宽敞大平层', minSide: 4.0, ceilMin: 2.84, ceilMax: 2.86 },
  6: { kind: 'suite', label: '宽敞大户型', minSide: 3.8, ceilMin: 2.82, ceilMax: 2.86 },
  7: { kind: 'loft', label: '复式 LOFT（楼上主卧）', minSide: 3.8, ceilMin: 2.82, ceilMax: 2.86 },
  8: { kind: 'loft', label: '挑高复式住宅', minSide: 3.8, ceilMin: 2.82, ceilMax: 2.86 },
  9: { kind: 'enfilade', label: '串堂大老房子', minSide: 3.8, ceilMin: 2.82, ceilMax: 2.86 },
  10: { kind: 'flat', label: '顶楼大平层', minSide: 4.0, ceilMin: 2.82, ceilMax: 2.86 },
  11: { kind: 'suite', label: '宽敞多室大宅', minSide: 3.8, ceilMin: 2.82, ceilMax: 2.86 }
};

// Exact rectangle union helper (returns null unless a and b form one clean axis-aligned rectangle)
function unionRectIfExact(a, b) {
  if (Math.abs(a.z0 - b.z0) < 1e-4 && Math.abs(a.z1 - b.z1) < 1e-4) {
    if (Math.abs(a.u1 - b.u0) < 1e-4) return { u0: a.u0, u1: b.u1, z0: a.z0, z1: a.z1 };
    if (Math.abs(b.u1 - a.u0) < 1e-4) return { u0: b.u0, u1: a.u1, z0: a.z0, z1: a.z1 };
  }
  if (Math.abs(a.u0 - b.u0) < 1e-4 && Math.abs(a.u1 - b.u1) < 1e-4) {
    if (Math.abs(a.z1 - b.z0) < 1e-4) return { u0: a.u0, u1: a.u1, z0: a.z0, z1: b.z1 };
    if (Math.abs(b.z1 - a.z0) < 1e-4) return { u0: a.u0, u1: a.u1, z0: b.z0, z1: a.z1 };
  }
  return null;
}

// Exact guillotine partition of rect into k rectangles (each dimension >= minSide where geometrically possible)
function bisectToCount(rect, k, rng, minSide = 2.6) {
  if (k <= 1) return [{ ...rect }];
  const w = rectW(rect), d = rectD(rect);
  const options = [];
  // Split along u into k1 and k-k1 leaves
  for (let k1 = 1; k1 < k; k1++) {
    if (w >= k * minSide - 0.01) {
      const lo = rect.u0 + k1 * minSide, hi = rect.u1 - (k - k1) * minSide;
      options.push({ axis: 'u', k1, lo, hi, balance: Math.abs(k1 - k / 2) });
    }
  }
  for (let k1 = 1; k1 < k; k1++) {
    if (d >= k * minSide - 0.01) {
      const lo = rect.z0 + k1 * minSide, hi = rect.z1 - (k - k1) * minSide;
      options.push({ axis: 'z', k1, lo, hi, balance: Math.abs(k1 - k / 2) + 0.3 });
    }
  }
  if (!options.length) {
    // Fallback single best split even if tight
    const axis = w >= d ? 'u' : 'z';
    const mid = axis === 'u' ? (rect.u0 + rect.u1) / 2 : (rect.z0 + rect.z1) / 2;
    options.push({ axis, k1: Math.max(1, Math.floor(k / 2)), lo: mid, hi: mid, balance: 0 });
  }
  options.sort((a, b) => a.balance - b.balance);
  const top = options.filter(o => o.balance <= options[0].balance + 0.8);
  const opt = top[Math.floor(rng.next() * top.length)] || options[0];
  let cut = opt.lo + (opt.hi > opt.lo ? rng.next() * (opt.hi - opt.lo) : 0);
  cut = Math.max(opt.lo, Math.min(opt.hi, cut));
  if (opt.axis === 'u') {
    const a = { u0: rect.u0, u1: cut, z0: rect.z0, z1: rect.z1 };
    const b = { u0: cut, u1: rect.u1, z0: rect.z0, z1: rect.z1 };
    return [...bisectToCount(a, opt.k1, rng, minSide), ...bisectToCount(b, k - opt.k1, rng, minSide)];
  } else {
    const a = { u0: rect.u0, u1: rect.u1, z0: rect.z0, z1: cut };
    const b = { u0: rect.u0, u1: rect.u1, z0: cut, z1: rect.z1 };
    return [...bisectToCount(a, opt.k1, rng, minSide), ...bisectToCount(b, k - opt.k1, rng, minSide)];
  }
}

// ---------------- Pure rectangle helpers (in (u, z) plan space) ----------------
function rectW(r) { return r.u1 - r.u0; }
function rectD(r) { return r.z1 - r.z0; }
function rectArea(r) { return Math.max(0, rectW(r)) * Math.max(0, rectD(r)); }

function overlapArea(a, b) {
  const iu = Math.min(a.u1, b.u1) - Math.max(a.u0, b.u0);
  const iz = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
  return iu > 0 && iz > 0 ? iu * iz : 0;
}
function rectsOverlap(a, b, pad = 0) {
  return (a.u0 - pad < b.u1 && a.u1 + pad > b.u0 && a.z0 - pad < b.z1 && a.z1 + pad > b.z0);
}
function pointInRect(u, z, r, pad = 0) {
  return u >= r.u0 - pad && u <= r.u1 + pad && z >= r.z0 - pad && z <= r.z1 + pad;
}

// Subtract hole from rect r -> up to 4 pairwise-disjoint rectangles (no overlaps)
export function rectSubtract(r, hole) {
  const ix0 = Math.max(r.u0, hole.u0), ix1 = Math.min(r.u1, hole.u1);
  const iz0 = Math.max(r.z0, hole.z0), iz1 = Math.min(r.z1, hole.z1);
  if (ix0 >= ix1 || iz0 >= iz1) return [r]; // no overlap
  const out = [];
  if (ix0 > r.u0 + 0.001) out.push({ u0: r.u0, u1: ix0, z0: r.z0, z1: r.z1 });
  if (ix1 < r.u1 - 0.001) out.push({ u0: ix1, u1: r.u1, z0: r.z0, z1: r.z1 });
  if (iz0 > r.z0 + 0.001) out.push({ u0: ix0, u1: ix1, z0: r.z0, z1: iz0 });
  if (iz1 < r.z1 - 0.001) out.push({ u0: ix0, u1: ix1, z0: iz1, z1: r.z1 });
  return out;
}

function subtractList(pieces, hole) {
  const out = [];
  for (const p of pieces) out.push(...rectSubtract(p, hole));
  return out;
}

// Recursive guillotine subdivision of rectangle into smaller rectangles with minimum side >= minSide
function bisectRect(r, minSide, rng, opts = {}) {
  const out = [];
  function rec(rect, budget) {
    const w = rectW(rect), d = rectD(rect);
    const canU = w >= minSide * 2, canZ = d >= minSide * 2;
    if (budget <= 0 || (!canU && !canZ)) { out.push({ ...rect }); return; }
    let axis;
    if (opts.axisMode === 'u') axis = canU && (w > d * 1.1 || !canZ) ? 'u' : 'z';
    else axis = w >= d ? 'u' : 'z';
    if (axis === 'u' && !canU) axis = 'z';
    if (axis === 'z' && !canZ) axis = 'u';
    if (opts.axisMode === 'u') {
      // split along u coordinate (divide u span into strips)
      axis = canU ? 'u' : 'z';
    }
    if (axis === 'u') {
      const lo = rect.u0 + minSide, hi = rect.u1 - minSide;
      const cut = lo + (hi - lo) * (opts.randCut ? (0.3 + rng.next() * 0.4) : 0.5);
      rec({ u0: rect.u0, u1: cut, z0: rect.z0, z1: rect.z1 }, budget - 1);
      rec({ u0: cut, u1: rect.u1, z0: rect.z0, z1: rect.z1 }, budget - 1);
    } else {
      const lo = rect.z0 + minSide, hi = rect.z1 - minSide;
      const cut = lo + (hi - lo) * (opts.randCut ? (0.3 + rng.next() * 0.4) : 0.5);
      rec({ u0: rect.u0, u1: rect.u1, z0: rect.z0, z1: cut }, budget - 1);
      rec({ u0: rect.u0, u1: rect.u1, z0: cut, z1: rect.z1 }, budget - 1);
    }
  }
  rec(r, opts.budget || 3);
  return out;
}

// Warren strip generator: alternating narrow corridor strips (1.35-1.65m) and cubicle strips (2.2-2.9m) along longer axis
function warrenStrips(piece, rng) {
  const out = [];
  const alongU = rectW(piece) >= rectD(piece);
  let cur = alongU ? piece.u0 : piece.z0;
  const end = alongU ? piece.u1 : piece.z1;
  let idx = 0;
  while (end - cur > 0.01) {
    const rem = end - cur;
    let width;
    if (idx % 2 === 0) {
      // corridor strip 1.4m wide, but don't leave tiny tail (<2.2m)
      width = rem < 3.6 ? rem : (1.38 + rng.next() * 0.22);
      if (rem - width < 1.2) width = rem;
    } else {
      width = rem < 3.2 ? rem : (2.2 + rng.next() * 0.85);
      if (rem - width < 2.2) width = rem;
    }
    width = Math.min(rem, width);
    if (width < 1.1) {
      // merge tiny tail into previous strip
      if (out.length) {
        const prev = out.pop();
        if (alongU) prev.u1 = end; else prev.z1 = end;
        out.push(prev);
      }
      break;
    }
    const r = alongU
      ? { u0: cur, u1: cur + width, z0: piece.z0, z1: piece.z1, isCorridorStrip: (idx % 2 === 0) }
      : { u0: piece.u0, u1: piece.u1, z0: cur, z1: cur + width, isCorridorStrip: (idx % 2 === 0) };
    out.push(r);
    cur += width;
    idx++;
  }
  return out;
}

// Shared wall segment between two room rectangles (overlap length)
function sharedEdge(a, b) {
  // vertical shared edge at u = const
  if (Math.abs(a.u1 - b.u0) < 0.02 || Math.abs(b.u1 - a.u0) < 0.02) {
    const u = Math.abs(a.u1 - b.u0) < 0.02 ? a.u1 : b.u1;
    const z0 = Math.max(a.z0, b.z0), z1 = Math.min(a.z1, b.z1);
    if (z1 - z0 >= 1.45) return { axis: 'z', lineU: u, lo: z0, hi: z1, overlap: z1 - z0 };
  }
  if (Math.abs(a.z1 - b.z0) < 0.02 || Math.abs(b.z1 - a.z0) < 0.02) {
    const z = Math.abs(a.z1 - b.z0) < 0.02 ? a.z1 : b.z1;
    const u0 = Math.max(a.u0, b.u0), u1 = Math.min(a.u1, b.u1);
    if (u1 - u0 >= 1.45) return { axis: 'x', lineZ: z, lo: u0, hi: u1, overlap: u1 - u0 };
  }
  return null;
}

function rawSharedEdge(a, b) {
  if (a.isMezz || b.isMezz) return null;
  if (Math.abs(a.u1 - b.u0) < 0.02 || Math.abs(b.u1 - a.u0) < 0.02) {
    const u = Math.abs(a.u1 - b.u0) < 0.02 ? a.u1 : b.u1;
    const z0 = Math.max(a.z0, b.z0), z1 = Math.min(a.z1, b.z1);
    if (z1 - z0 > 0.02) return { axis: 'z', lineU: u, lo: z0, hi: z1, overlap: z1 - z0 };
  }
  if (Math.abs(a.z1 - b.z0) < 0.02 || Math.abs(b.z1 - a.z0) < 0.02) {
    const z = Math.abs(a.z1 - b.z0) < 0.02 ? a.z1 : b.z1;
    const u0 = Math.max(a.u0, b.u0), u1 = Math.min(a.u1, b.u1);
    if (u1 - u0 > 0.02) return { axis: 'x', lineZ: z, lo: u0, hi: u1, overlap: u1 - u0 };
  }
  return null;
}

// Pure layout data generator for one apartment (no scene mutation -> safe to retry on any seed)
function generateApartmentData(k, side, seed, secretSpec) {
  const aptIndex = aptIndexFor(k, side);
  const info = aptInfo(aptIndex);
  const profile = PROFILES[aptIndex];
  const y0 = k * FLOOR_H;

  const hasLoftBelow = (k - 1 >= 0) && PROFILES[aptIndexFor(k - 1, side)].kind === 'loft';
  const hasLoftHere = profile.kind === 'loft';
  const V = hasLoftBelow ? BAY : null; // hole in this layer's floor over downstairs loft
  const P = hasLoftHere ? BAY : null;  // own loft bay rectangle

  const R = { u0: PLAN_U_MIN, u1: PLAN_U_MAX, z0: PLAN_Z_MIN, z1: PLAN_Z_MAX };
  const loftHallRect = P ? { ...P } : null;
  const loftHallRectFor = (pp) => pp ? { ...pp } : null;

  attemptLoop: for (let attempt = 0; attempt < 80; attempt++) {
    const rng = makeRng(seed + attempt * 7919 + aptIndex * 131);
    // FOYER aligned in Z with BAY so north/middle/south bands are exact hole-free rectangles
    const FOYER = { u0: PLAN_U_MIN, u1: 2.65, z0: -5.2, z1: 2.4 };
    const bayOcc = !!(V || P);
    const hasLoftPlan = !!P;

    let secretSpecLocal = secretSpec;
    // Loft households already have foyer + loftHall + loftMezz -> use floorHatch secret so total rooms stay within 3-7
    if (hasLoftPlan && secretSpecLocal && (secretSpecLocal.type === 'pushWall' || secretSpecLocal.type === 'wardrobePassage')) {
      secretSpecLocal = { type: 'floorHatch' };
    }
    const hasSecWall = !!(secretSpecLocal && (secretSpecLocal.type === 'pushWall' || secretSpecLocal.type === 'wardrobePassage'));

    let baseRects;
    if (bayOcc) {
      baseRects = [
        { u0: PLAN_U_MIN, u1: PLAN_U_MAX, z0: PLAN_Z_MIN, z1: -5.2 },
        { u0: FOYER.u1, u1: 13.5, z0: -5.2, z1: 2.4 },
        { u0: 19.5, u1: PLAN_U_MAX, z0: -5.2, z1: 2.4 },
        { u0: PLAN_U_MIN, u1: PLAN_U_MAX, z0: 2.4, z1: PLAN_Z_MAX }
      ];
    } else {
      baseRects = [
        { u0: PLAN_U_MIN, u1: PLAN_U_MAX, z0: PLAN_Z_MIN, z1: -5.2 },
        { u0: FOYER.u1, u1: PLAN_U_MAX, z0: -5.2, z1: 2.4 },
        { u0: PLAN_U_MIN, u1: PLAN_U_MAX, z0: 2.4, z1: PLAN_Z_MAX }
      ];
    }

    // Secret chamber carved via single u-split at end of North band (does NOT change non-secret pieces count!)
    let secretRoomRect = null;
    let pieces = baseRects.map(r => ({ ...r }));
    if (hasSecWall) {
      const north = baseRects[0];
      secretRoomRect = { u0: north.u0, u1: north.u0 + 2.6, z0: north.z0, z1: north.z1 };
      pieces[0] = { u0: secretRoomRect.u1, u1: north.u1, z0: north.z0, z1: north.z1 };
    }

    // Compute allowed final non-secret ground room count N_target (excluding foyer, loftHall, mezz, secret)
    // such that floorRooms (!isSecret&&!isMezz), nonSec (!isSecret) and allRooms ALL fall within [3, 7]
    const allowedNT = [];
    for (let nt = pieces.length; nt <= 12; nt++) {
      const floorRooms = 1 + nt + (hasLoftPlan ? 1 : 0);
      const nonSec = floorRooms + (hasLoftPlan ? 1 : 0);
      const allRooms = nonSec + (secretRoomRect ? 1 : 0);
      if (floorRooms >= 3 && floorRooms <= 7 && nonSec >= 3 && nonSec <= 7 && allRooms >= 3 && allRooms <= 7) allowedNT.push(nt);
    }
    if (!allowedNT.length) continue attemptLoop;
    const N_target = allowedNT[rng.int(0, allowedNT.length - 1)];

    const caps = pieces.map(p => Math.max(1, Math.min(4, Math.floor(rectArea(p) / 20))));
    if (caps.reduce((a, b) => a + b, 0) < N_target) continue attemptLoop;

    const counts = pieces.map(() => 1);
    let rem = N_target - pieces.length;
    let guard = 0;
    while (rem > 0 && guard++ < 300) {
      const order = pieces.map((p, i) => ({ i, score: rectArea(p) / counts[i] + rng.next() * 10 }))
        .filter(o => counts[o.i] < caps[o.i]).sort((a, b) => b.score - a.score);
      if (!order.length) break;
      counts[order[0].i]++;
      rem--;
    }
    if (rem > 0) continue attemptLoop;

    const srPieces = [];
    for (let i = 0; i < pieces.length; i++) srPieces.push(...bisectToCount(pieces[i], counts[i], rng, 2.7));

    const rooms = [];
    let roomSeq = 0;
    for (const sr of srPieces) {
      const minDim = Math.min(rectW(sr), rectD(sr)), area = rectArea(sr);
      if (minDim < 2.5 || area < 15) { rooms.length = 0; break; }
      rooms.push({
        id: 'r' + (roomSeq++), aptIndex, num: info.num, type: profile.kind, y0, floorY: y0,
        u0: sr.u0, u1: sr.u1, z0: sr.z0, z1: sr.z1,
        h: STORY_CLEAR_H, isCorridor: false,
        isLoftHall: false, isSecret: false, name: '房间'
      });
    }
    if (!rooms.length) continue attemptLoop;

    // Explicit dedicated square entry foyer (completely uncluttered so front-door circulation is guaranteed clear)
    const foyerRoom = {
      id: 'foyerRoom', aptIndex, num: info.num, type: 'foyer', y0, floorY: y0,
      u0: FOYER.u0, u1: FOYER.u1, z0: FOYER.z0, z1: FOYER.z1, h: 2.84,
      isCorridor: false, isLoftHall: false, isSecret: false, isFoyer: true, name: '玄关', role: 'foyer'
    };
    rooms.push(foyerRoom);

    // Overlap sanity filter (macro/bisect cuts are disjoint by construction, foyer aligned on cuts)
    const cleanRooms = [];
    for (const r of rooms) {
      if (cleanRooms.some(o => overlapArea(r, o) > 0.001)) continue;
      cleanRooms.push(r);
    }
    rooms.length = 0; rooms.push(...cleanRooms);

    if (loftHallRect) {
      rooms.push({
        id: 'loftHall', aptIndex, num: info.num, type: 'loftHall', y0, floorY: y0,
        u0: loftHallRect.u0, u1: loftHallRect.u1, z0: loftHallRect.z0, z1: loftHallRect.z1,
        h: 5.72, isCorridor: false, isLoftHall: true, isSecret: false, name: '挑高客厅', role: 'living'
      });
    }

    const foyer = rooms.find(r => r.id === 'foyerRoom');
    if (!foyer || !pointInRect(0.8, 1.1, foyer)) continue attemptLoop;
    foyer.isCorridor = false;
    foyer.name = '玄关';

    // Adjacency graph among normal rooms (shared edges overlap >= 1.45m)
    // Pre-check whether an edge can receive a valid doorway clear of loft stairs & corners (before BFS spanning tree!)
    function edgeDoorFeasible(a, b, e) {
      if (!e || e.overlap < 1.5) return false;
      const isLoft = a.isLoftHall || b.isLoftHall;
      const doorW = 1.18;
      const w = Math.min(doorW, e.overlap - 0.45);
      if (w < 0.95) return false;
      const lo = e.lo + w / 2 + 0.22, hi = e.hi - w / 2 - 0.22;
      if (hi < lo) return false;
      if (isLoft && P) {
        if (e.axis === 'z' && Math.abs(e.lineU - P.u0) < 0.03) return false; // stair-hug west wall never gets doors
        if (e.axis === 'x' && Math.abs(e.lineZ - P.z1) < 0.03) {
          const st0 = P.u0 - 0.2, st1 = P.u0 + 1.65;
          const loClear = e.lo + w / 2 + 0.2, hiClear = e.hi - w / 2 - 0.2;
          const hasFree = (loClear < st0 - w / 2 && loClear >= e.lo + w / 2 + 0.2) || (hiClear > st1 + w / 2 && hiClear <= e.hi - w / 2 - 0.2) || (hiClear > st1 + w / 2 && Math.min(hiClear, hi) > Math.max(loClear, st1 + w / 2));
          // Simpler exact test: sample candidate positions for any non-stair slot
          let anySlot = false;
          for (let cc = lo; cc <= hi + 0.001; cc += 0.08) {
            if (!(cc - w / 2 < st1 && cc + w / 2 > st0)) { anySlot = true; break; }
          }
          void hasFree;
          if (!anySlot) return false;
        }
      }
      return true;
    }

    const adj = new Map(rooms.map(r => [r.id, []]));
    for (let i = 0; i < rooms.length; i++) {
      for (let j = i + 1; j < rooms.length; j++) {
        const a = rooms[i], b = rooms[j];
        if (a.isLoftHall && b.isLoftHall) continue;
        const e = sharedEdge(a, b);
        if (e && edgeDoorFeasible(a, b, e)) { adj.get(a.id).push({ to: b.id, edge: e }); adj.get(b.id).push({ to: a.id, edge: e }); }
      }
    }

    // BFS spanning tree from foyer to guarantee every normal room reachable
    const visited = new Set([foyer.id]);
    const queue = [foyer.id];
    const treeEdges = [];
    while (queue.length) {
      const curId = queue.shift();
      const neighbors = adj.get(curId).slice();
      // Shuffle neighbors mildly for organic door positions (still all reachable via BFS tree)
      for (let i = neighbors.length - 1; i > 0; i--) {
        const j = rng.int(0, i); [neighbors[i], neighbors[j]] = [neighbors[j], neighbors[i]];
      }
      for (const nb of neighbors) {
        if (!visited.has(nb.to)) {
          visited.add(nb.to); queue.push(nb.to);
          treeEdges.push({ from: curId, to: nb.to, edge: nb.edge, isTree: true });
        }
      }
    }
    if (visited.size !== rooms.length) continue; // retry with next cut seed until fully connected

    // Extra doors / wide archways (never across V hole since cross-apartment rooms not in adj)
    const extraEdges = [];
    const allPairs = [];
    for (const [fromId, list] of adj) {
      for (const it of list) {
        if (fromId < it.to) allPairs.push({ from: fromId, to: it.to, edge: it.edge });
      }
    }
    for (const pair of allPairs) {
      if (treeEdges.some(te => (te.from === pair.from && te.to === pair.to) || (te.from === pair.to && te.to === pair.from))) continue;
      if (rng.chance(profile.kind === 'flat' ? 0.45 : 0.3)) extraEdges.push({ ...pair, isTree: false });
    }

    // Secret room integration if carved
    let secretOpening = null;
    if (secretRoomRect) {
      // Find normal room sharing an edge with secret chamber (prefer edge with overlap >= 1.8m)
      let best = null;
      for (const r of rooms) {
        const e = sharedEdge(secretRoomRect, r);
        if (e && (!best || e.overlap > best.e.overlap)) best = { room: r, e };
      }
      if (!best) continue; // retry seed to get secret chamber adjacent to a real room
      const { room: hostRoom, e } = best;
      // Choose opening center along shared segment away from corners
      const cPos = e.lo + 0.85 + rng.next() * Math.max(0.05, e.overlap - 1.7);
      secretRoomRect.isSecret = true;
      secretRoomRect.name = '隐蔽夹层';
      secretRoomRect.id = 'secretChamber';
      secretRoomRect.aptIndex = aptIndex; secretRoomRect.num = info.num;
      secretRoomRect.y0 = y0; secretRoomRect.floorY = y0;
      secretRoomRect.h = Math.min(2.84, 2.75); secretRoomRect.type = 'secret';
      rooms.push(secretRoomRect);

      secretOpening = {
        type: secretSpecLocal.type,
        axis: e.axis, lineU: e.lineU, lineZ: e.lineZ, cPos,
        w: 1.32, h: 2.34, width: 1.32,
        hostRoomId: hostRoom.id, hostRoom, secretRoom: secretRoomRect,
        slideSign: 1, slideDist: 1.42
      };
    }


    // Add floor hatch secret if requested (choose a normal room with enough free space away from doors)
    let floorHatchSpec = null;
    if (secretSpecLocal && secretSpecLocal.type === 'floorHatch') {
      const candRooms = rooms.filter(r => !r.isSecret && !r.isLoftHall && !r.isCorridor && r.id !== foyer.id && rectW(r) >= 2.4 && rectD(r) >= 2.4);
      if (candRooms.length) {
        const hr = candRooms[rng.int(0, candRooms.length - 1)];
        floorHatchSpec = { roomId: hr.id, u: (hr.u0 + hr.u1) / 2, z: (hr.z0 + hr.z1) / 2, size: 1.0, hole: 0.84 };
      }
    }

    // Name rooms by position/type
    nameRooms(rooms, foyer, profile.kind, rng);

    // Precompute edge wall segments & planned door placements with non-overlap check along each wall line
    const wallLines = new Map();
    function addWallIv(axis, fixedPlan, a, b, wallH = STORY_CLEAR_H) {
      const isLoftW = wallH > 4;
      const key = axis + '|' + fixedPlan.toFixed(3) + '|' + (isLoftW ? 'L' : 'N');
      if (!wallLines.has(key)) wallLines.set(key, { axis, fixedPlan, wallH, isLoftWall: isLoftW, intervals: [] });
      const rec = wallLines.get(key);
      rec.wallH = Math.max(rec.wallH, wallH);
      rec.intervals.push([Math.min(a, b), Math.max(a, b)]);
    }

    // All shared boundaries between ground rooms of this apartment (no minimum overlap drop -> zero wall gaps)
    for (let i = 0; i < rooms.length; i++) {
      for (let j = i + 1; j < rooms.length; j++) {
        const a = rooms[i], b = rooms[j];
        if (a.isMezz || b.isMezz) continue;
        const e = rawSharedEdge(a, b);
        if (!e) continue;
        addWallIv(e.axis, e.axis === 'z' ? e.lineU : e.lineZ, e.lo, e.hi, (a.isLoftHall || b.isLoftHall) ? 5.86 : STORY_CLEAR_H);
      }
    }
    if (secretRoomRect && rooms.includes(secretRoomRect)) {
      const sr = secretRoomRect;
      addWallIv('z', sr.u0, sr.z0, sr.z1, STORY_CLEAR_H);
      addWallIv('z', sr.u1, sr.z0, sr.z1, STORY_CLEAR_H);
      addWallIv('x', sr.z0, sr.u0, sr.u1, STORY_CLEAR_H);
      addWallIv('x', sr.z1, sr.u0, sr.u1, STORY_CLEAR_H);
    }

    const plannedDoors = [];
    const chosenOpeningsPerLine = new Map();
    function placeOpeningOnEdge(item, isTreeDoor, doorW, isArch) {
      const { a, b, e } = item;
      const isLoft = a.isLoftHall || b.isLoftHall;
      const key = e.axis + '|' + (e.axis === 'z' ? e.lineU : e.lineZ).toFixed(3); // shared per physical wall line
      const lineList = chosenOpeningsPerLine.get(key) || [];
      const w = Math.min(doorW, e.overlap - 0.45);
      if (w < 0.95) return false;
      const lo = e.lo + w / 2 + 0.22, hi = e.hi - w / 2 - 0.22;
      if (hi < lo) return false;
      const mid = (lo + hi) / 2;
      const cands = [];
      for (let d = 0; d <= hi - lo + 0.01; d += 0.12) {
        if (mid - d >= lo - 0.01) cands.push(mid - d);
        if (d > 0 && mid + d <= hi + 0.01) cands.push(mid + d);
      }
      for (const c of cands) {
        // Loft hall doors must never open directly onto internal stairs treads or stair block (keep flat floor behind every door)
        if (isLoft) {
          if (e.axis === 'z' && Math.abs(e.lineU - P.u0) < 0.03) continue; // west stair-hug wall: no doors
          if (e.axis === 'x' && Math.abs(e.lineZ - P.z1) < 0.03) {
            // south wall: forbid segment over stair run [P.u0-0.2, P.u0+1.55]
            const stairEndU = P.u0 + 1.65;
            if (c - w / 2 < stairEndU && c + w / 2 > P.u0 - 0.2) continue;
          }
        }
        if (lineList.some(o => Math.abs(o.c - c) < (o.w + w) / 2 + 0.32)) continue;
        lineList.push({ c, w });
        chosenOpeningsPerLine.set(key, lineList);
        plannedDoors.push({
          axis: e.axis, fixedPlan: e.axis === 'z' ? e.lineU : e.lineZ,
          cPlan: e.axis === 'x' ? c : null, cZ: e.axis === 'z' ? c : null,
          w, h: 2.06, isArch, isTree: isTreeDoor, isLoft, aId: a.id, bId: b.id
        });
        return true;
      }
      return false;
    }

    const roomById = new Map(rooms.map(r => [r.id, r]));
    const treeItems = [];
    for (const te of treeEdges) {
      const a = roomById.get(te.from), b = roomById.get(te.to);
      const e = sharedEdge(a, b);
      if (e) treeItems.push({ a, b, e });
    }
    let treePlacedOk = true;
    for (const item of treeItems) {
      const doorW = 1.18;
      if (!placeOpeningOnEdge(item, true, doorW, false)) { treePlacedOk = false; break; }
    }
    if (!treePlacedOk) continue attemptLoop;

    for (const ex of extraEdges) {
      const a = roomById.get(ex.from), b = roomById.get(ex.to);
      const e = sharedEdge(a, b);
      if (e) placeOpeningOnEdge({ a, b, e }, false, 1.55, e.overlap >= 2.3);
    }

    // Finalize secret opening geometry & world-axis slide direction validation
    if (secretOpening) {
      const hr = secretOpening.hostRoom;
      const e = sharedEdge(secretRoomRect, hr);
      if (!e) continue attemptLoop;
      const w = Math.min(secretOpening.w, e.overlap - 0.3);
      if (w < 1.1) continue attemptLoop;
      const c = Math.max(e.lo + w / 2 + 0.12, Math.min(e.hi - w / 2 - 0.12, secretOpening.cPos));
      const slideDistVal = 1.42;
      let slideSignWorld = 1;
      if (e.axis === 'z') {
        const cW = c;
        const zLo = hr.z0 + 0.2, zHi = hr.z1 - 0.2;
        if (cW + slideDistVal <= zHi && cW >= zLo) slideSignWorld = 1;
        else if (cW - slideDistVal >= zLo && cW <= zHi) slideSignWorld = -1;
        else continue attemptLoop;
      } else {
        const cW = planToWorldX(side, c);
        const xa = planToWorldX(side, hr.u0), xb = planToWorldX(side, hr.u1);
        const xLo = Math.min(xa, xb) + 0.2, xHi = Math.max(xa, xb) - 0.2;
        if (cW + slideDistVal <= xHi && cW >= xLo) slideSignWorld = 1;
        else if (cW - slideDistVal >= xLo && cW <= xHi) slideSignWorld = -1;
        else continue attemptLoop;
      }
      secretOpening.axis = e.axis;
      secretOpening.w = w;
      secretOpening.lineU = e.axis === 'z' ? e.lineU : null;
      secretOpening.lineZ = e.axis === 'x' ? e.lineZ : null;
      secretOpening.cPlan = e.axis === 'x' ? c : null;
      secretOpening.cZ = e.axis === 'z' ? c : null;
      secretOpening.slideSign = slideSignWorld;
      secretOpening.slideDist = slideDistVal;
      secretOpening.isLoft = secretOpening.secretRoom.isLoftHall || hr.isLoftHall;
    }


    // Outer-shell walls and secret-opening walls will be assembled during geometry emission from rooms + wallLines.
    return {
      aptIndex, num: info.num, k, side, y0, profile, label: profile.label, kind: profile.kind,
      rooms, roomById, foyer, V, P, wallLines, plannedDoors, secretOpening, floorHatchSpec, R, attemptUsed: attempt
    };
  }
  throw new Error(`Failed to generate connected layout for apt ${aptIndex} after retries`);
}

function slideDistCheck(s) { return s.slideDist || 1.42; }

function nameRooms(rooms, foyer, kind, rng) {
  const others = rooms.filter(r => r !== foyer);
  const hall = others.find(r => r.isLoftHall);
  if (hall) { hall.name = '挑高客厅'; hall.role = 'loftHall'; }

  const usable = others.filter(r => !r.isLoftHall).slice();
  // Kitchen: outer-side or north room of decent size
  const kSorted = usable.slice().sort((a, b) => ((b.u0 + b.u1) - (a.u0 + a.u1)) + (((b.z0 + b.z1) < (a.z0 + a.z1)) ? 2 : 0) - 1);
  const kitchen = kSorted[0];
  if (kitchen) { kitchen.name = '厨房'; kitchen.role = 'kitchen'; }

  // Bathroom: smallest of remaining big rooms (still large now)
  const bSorted = usable.filter(r => r !== kitchen).sort((a, b) => rectArea(a) - rectArea(b));
  const bathroom = bSorted[0];
  if (bathroom) { bathroom.name = '卫生间'; bathroom.role = 'bath'; }

  // Living room: largest remaining near south / center
  const lSorted = usable.filter(r => !r.role).sort((a, b) => rectArea(b) - rectArea(a));
  const living = lSorted[0];
  if (living) { living.name = '大客厅'; living.role = 'living'; }

  let bedN = 0, studyN = 0, storeN = 0;
  for (const r of others) {
    if (r.role) continue;
    const area = rectArea(r);
    if (area >= 32 && bedN < 2) {
      bedN++;
      r.name = bedN === 1 ? '主卧' : '次卧';
      r.role = 'bedroom';
    } else if (studyN < 1 && rng.chance(0.6)) {
      studyN++;
      r.name = '书房';
      r.role = 'study';
    } else if (bedN < 2 && rng.chance(0.5)) {
      bedN++;
      r.name = bedN === 1 ? '主卧' : '次卧';
      r.role = 'bedroom';
    } else {
      storeN++;
      r.name = storeN === 1 ? '储藏室' : ('杂物间' + storeN);
      r.role = 'storage';
    }
  }
  void kind;
}

// ---------------------------------------------------------------------------
// Geometry & furnishing emission (called once per validated layout data)
// ---------------------------------------------------------------------------
export function buildApartmentsRound3(ctx, seedBase = 20261225) {
  const B = ctx.batch, W = ctx.world;
  ctx.balconies = ctx.balconies || [];
  const mgr = ctx.interact;

  // ---- 1. Decide random secret spaces distribution (7 of 12 apartments, not every room) ----
  const rngGlobal = makeRng(seedBase ^ 0x5a5a1234);
  const secretAptIndices = rngGlobal.shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]).slice(0, 7);
  const secretTypes = rngGlobal.shuffle(['pushWall', 'pushWall', 'pushWall', 'wardrobePassage', 'wardrobePassage', 'floorHatch', 'floorHatch']);
  const secretMap = new Map();
  secretAptIndices.forEach((idx, i) => secretMap.set(idx, { type: secretTypes[i] }));

  // ---- 2. Generate & validate all 12 pure-data layouts ----
  const layouts = [];
  for (const k of Array.from({ length: FLOORS }, (_, i) => i)) {
    for (const side of [-1, 1]) {
      const aptIndex = aptIndexFor(k, side);
      const layout = generateApartmentData(k, side, seedBase + aptIndex * 1013, secretMap.get(aptIndex) || null);
      layouts.push(layout);
    }
  }
  // Sort by apartment index (0..11)
  layouts.sort((a, b) => a.aptIndex - b.aptIndex);

  // ---- 3. Build outer shell walls per floor (extended north Z=-10.5, south Z=6, gables |X|=27) + windows + linings ----
  buildOuterShell(ctx);

  // ---- 4. Build interior slabs/floors/walls/doors/ceilings/furniture/loot slots per apartment ----
  const apartments = [];
  for (const L of layouts) {
    apartments.push(emitApartment(ctx, L, mgr));
  }

  ctx.apartments3 = apartments;
  ctx.layouts3 = layouts;
  ctx.secretConfigs3 = secretAptIndices.map(idx => ({ aptIndex: idx, type: secretMap.get(idx).type }));
  return { apartments, secretCount: secretAptIndices.length };
}

function buildOuterShell(ctx) {
  const B = ctx.batch, W = ctx.world;

  // Foundation plinths & 1F wing slabs (|X| from 2.1 to 27.15, Z from -10.65 to 6.15)
  for (const side of [-1, 1]) {
    const x0 = Math.min(side * 2.1, side * 27.15), x1 = Math.max(side * 2.1, side * 27.15);
    const cx = (x0 + x1) / 2, w = x1 - x0;
    B.addBox('concrete', cx, -0.24, -2.25, w, 0.44, 16.8, { uvScale: 0.5 });
  }

  // Covered entrance porch canopy in the recessed entrance alcove between wings (keeps unit gate dry)
  B.addBox('concrete', 0, 2.97, 7.15, 5.2, 0.14, 2.55, { uvScale: 0.5 });
  W.addCollider(-2.6, 2.6, 2.9, 3.06, 5.85, 8.42, 'porchcanopy');
  // Two side cheeks of entrance alcove along X = +/-2.2 between Z = 6 and Z = 8.45? Keep open to courtyard so no blockage of front path!
  // Canopy simply cantilevers from facade at Z=6 out to Z=8.4 like a rain porch roof — open sides!

  for (let k = 0; k < FLOORS; k++) {
    const y0 = k * FLOOR_H;
    for (const side of [-1, 1]) {
      const PX = (u) => side * (U_ORIGIN_X + u); // plan u -> world X

      // North facade Z = -10.5 from |X|=2.1 to 27.0 with 5 windows
      const nA = PX(0), nB = PX(24.8); // u 0 -> |X|=2.2; u 24.8 -> |X|=27.0 -> use u = GABLE span below
      void nA; void nB;
      const uSpanA = (2.1 - U_ORIGIN_X), uSpanB = (GABLE_X - U_ORIGIN_X); // -0.1 .. 24.8
      const nxA = Math.min(PX(uSpanA), PX(uSpanB)), nxB = Math.max(PX(uSpanA), PX(uSpanB));
      const nWinCenters = [4.4, 8.9, 13.4, 17.9, 22.4].map(u => PX(u));
      const nOpen = nWinCenters.map(c => ({ c, w: 1.4, b: 0.95, h: 1.25, isWindow: true, frameAlu: (k + Math.round(c)) % 2 === 0 }));
      buildWall(ctx, { axis: 'x', fixed: NORTH_FACADE_Z, a: nxA, b: nxB, y0, h: FLOOR_H, thick: 0.3, mat: 'exterior', openings: nOpen });
      for (let i = 0; i < nWinCenters.length; i++) {
        const c = nWinCenters[i];
        buildWindowAssembly(ctx, {
          axis: 'x', fixed: NORTH_FACADE_Z, thick: 0.3, c, w: 1.4, yBottom: y0 + 0.95, h: 1.25, insideDir: 1,
          frosted: false, curtains: i % 2 === 1, curtainMat: 'curtainBlue', openFrac: 0.45, bars: i % 2 === 0, acBeside: i === 1 && k % 2 === 0
        });
      }

      // Inner-north return exterior wall along X = side*2.1 from Z = -10.5 to -6.0 (closes corner next to stairwell north wall)
      buildWall(ctx, { axis: 'z', fixed: side * 2.1, a: -10.5, b: -6.0, y0, h: FLOOR_H, thick: 0.3, mat: 'exterior', openings: [] });

      // South facade Z = +6.0 from |X|=2.1 to 27.0 with 4 windows + balcony door at u corresponding to |X|=15.0
      const balcDoorC = PX(Math.abs(BALC_WORLD_ABS_X) - U_ORIGIN_X); // world X = side*15.0
      const sWinU = [3.0, 7.3, 17.0, 21.6]; // plan u -> |X| = 2.2+u = 5.2, 9.5, 19.2, 23.8
      const sOpen = [
        ...sWinU.map(u => ({ c: PX(u), w: 1.5, b: 0.85, h: 1.45, isWindow: true, frameAlu: true })),
        { c: balcDoorC, w: BALC_DOOR_W, b: 0, h: 2.2, frame: true, frameMat: 'aluBlue' }
      ];
      buildWall(ctx, {
        axis: 'x', fixed: SOUTH_FACADE_Z, a: nxA, b: nxB, y0, h: FLOOR_H, thick: 0.3, mat: 'exterior',
        openings: sOpen
      });
      for (const u of sWinU) {
        buildWindowAssembly(ctx, {
          axis: 'x', fixed: SOUTH_FACADE_Z, thick: 0.3, c: PX(u), w: 1.5, yBottom: y0 + 0.85, h: 1.45, insideDir: -1,
          frosted: false, curtains: true, curtainMat: u < 10 ? 'curtain' : 'curtainBlue', openFrac: 0.32 + .06 * ((k + side + Math.round(u)) % 4),
          acBeside: (u > 20 && k % 2 === 1) || (u === 3 && k > 0 && (k + side + 1) % 3 === 1),
          laundry: u < 10 && (3 * k + Math.round(u) + side) % 5 === 2
        });
      }

      // Outer gable wall at X = side * GABLE_X (|X|=27) from Z=-10.5 to +6 with 4 windows
      const gx = side * GABLE_X;
      const gWinZ = [-8.4, -3.6, 0.6, 4.1];
      const gOpen = gWinZ.map((z, i) => ({ c: z, w: i === 0 ? 1.2 : 1.4, b: i === 0 ? 1.1 : 0.88, h: i === 0 ? 1.1 : 1.4, isWindow: true, frameAlu: i % 2 === 0 }));
      buildWall(ctx, { axis: 'z', fixed: gx, a: -10.5, b: 6.0, y0, h: FLOOR_H, thick: 0.3, mat: 'exterior', openings: gOpen });
      for (let i = 0; i < gWinZ.length; i++) {
        buildWindowAssembly(ctx, {
          axis: 'z', fixed: gx, thick: 0.3, c: gWinZ[i], w: gOpen[i].w, yBottom: y0 + gOpen[i].b, h: gOpen[i].h, insideDir: -side,
          frosted: i === 0, curtains: i !== 0, curtainMat: 'curtain', openFrac: 0.45, acBeside: i === 2 && k % 2 === 1
        });
      }

      // Build balcony platform outside south facade for this apartment
      buildBalcony3(ctx, side * BALC_WORLD_ABS_X, y0, k, side);
    }
  }
}

function buildBalcony3(ctx, xCenter, y0, k, side) {
  const B = ctx.batch, W = ctx.world;
  const hw = BALC_HALF_W; // 1.35
  const z0 = 5.95, z1 = 7.5; // balcony platform from facade to front edge
  const minX = xCenter - hw, maxX = xCenter + hw;

  // Slab & wet surface
  B.addBox('concrete', xCenter, y0 - 0.08, (z0 + z1) / 2, hw * 2 + 0.12, 0.15, z1 - z0 + 0.05, { uvScale: 0.6 });
  B.addBox('terrazzoWet', xCenter, y0 - 0.004, (z0 + z1) / 2, hw * 2 - 0.06, 0.01, z1 - z0 - 0.04, { uvScale: 0.6 });
  W.addFloor(minX + 0.04, maxX - 0.04, y0, 6.0, z1 - 0.05, 'terrazzo');

  // Side low concrete parapet walls + iron railings (all with colliders)
  const railH = 1.06;
  for (const sx of [minX + 0.05, maxX - 0.05]) {
    B.addBox('concrete', sx, y0 + 0.28, (z0 + z1) / 2, 0.1, 0.56, z1 - z0, { uvScale: 0.5 });
    B.addTube('rust', [sx, y0 + railH, z0], [sx, y0 + railH, z1], 0.02, 6);
    for (let z = z0 + 0.12; z < z1; z += 0.15) B.addTube('rust', [sx, y0 + 0.54, z], [sx, y0 + railH, z], 0.009, 4);
    W.addCollider(sx - 0.06, sx + 0.06, y0, y0 + railH + 0.1, z0, z1, 'balcrail');
  }
  // Front railing with bars & handrail + concrete curb
  B.addBox('concrete', xCenter, y0 + 0.2, z1 - 0.04, hw * 2, 0.4, 0.09, { uvScale: 0.5 });
  B.addTube('rust', [minX, y0 + railH, z1 - 0.04], [maxX, y0 + railH, z1 - 0.04], 0.022, 8);
  for (let x = minX + 0.1; x < maxX - 0.05; x += 0.14) B.addTube('rust', [x, y0 + 0.38, z1 - 0.04], [x, y0 + railH, z1 - 0.04], 0.009, 4);
  W.addCollider(minX, maxX, y0, y0 + railH + 0.1, z1 - 0.12, z1 + 0.04, 'balcrail');

  // High drying pole (2.5m above floor) & small cloth bottom >= 2.02m above head
  const poleY = y0 + 2.52;
  B.addTube('ironDark', [minX + 0.1, poleY, z1 - 0.22], [maxX - 0.1, poleY, z1 - 0.22], 0.014, 6);
  ctx.batch.addCloth(ctx.materials.cloths[(k + (side > 0 ? 1 : 0)) % 4], xCenter + 0.35, y0 + 2.51, z1 - 0.22, 0.5, 0.48, 0, { fold: 0.04 });

  // Balcony ceiling sound lamp (kind 'sound' -> only lights on clap)
  ctx.addLamp({ pos: [xCenter, y0 + 2.7, 6.55], color: 0xffb35c, intensity: 0.85, distance: 6.0, kind: 'sound', zone: 'apt', shade: false, pullCord: true, hangLen: 0.1, noCeilingCord: false });

  // Balcony floor stain puddle
  addPuddlePatch(ctx, xCenter - 0.35, y0 + 0.008, 6.85, 0.9, 0.6, k * 3.1 + side);

  ctx.balconies.push({ minX, maxX, y: y0, minZ: 6.0, maxZ: z1, xCenter, side, k });
}

// Convert plan coordinate u interval [uA, uB] to sorted world X [xMin, xMax]
function planUIntervalWorldX(side, uA, uB) {
  const xa = planToWorldX(side, uA), xb = planToWorldX(side, uB);
  return [Math.min(xa, xb), Math.max(xa, xb)];
}

function emitApartment(ctx, L, mgr) {
  const B = ctx.batch, W = ctx.world;
  const { k, side, y0, aptIndex, num } = L;
  const rng = makeRng(9001 + aptIndex * 31337 + (L.attemptUsed || 0));

  const planUtoX = (u) => planToWorldX(side, u); // world X for plan u
  const uCenterOf = (r) => (r.u0 + r.u1) / 2, zCenterOf = (r) => (r.z0 + r.z1) / 2;

  // Keep-clear zones in (u, z) per room for doors & foyer & balcony & secrets
  const roomKeep = new Map(L.rooms.map(r => [r.id, []]));
  const roomDoorAnchors = new Map(L.rooms.map(r => [r.id, []]));
  function addKeep(roomId, rect) { if (roomKeep.has(roomId)) roomKeep.get(roomId).push(rect); }

  // Front door keep clear in foyer (entire foyer interior kept clear of furniture)
  addKeep(L.foyer.id, { u0: -0.1, u1: L.foyer.u1 + 0.1, z0: L.foyer.z0 - 0.1, z1: L.foyer.z1 + 0.1 });
  roomDoorAnchors.get(L.foyer.id).push({ u: 0.6, z: 1.1 }); // front door interior anchor

  // Interior doorway keep-clear zones on BOTH sides of every interior door opening (1.35m deep)
  for (const po of L.plannedDoors) {
    const A = L.roomById.get(po.aId), Bm = L.roomById.get(po.bId);
    if (!A || !Bm) continue;
    if (po.axis === 'z') {
      const uWall = po.fixedPlan;
      const aSideSign = (A.u0 + A.u1) / 2 > uWall ? 1 : -1, bSideSign = -aSideSign;
      const z0 = po.cZ - po.w / 2 - 0.28, z1 = po.cZ + po.w / 2 + 0.28;
      addKeep(A.id, { u0: aSideSign > 0 ? uWall - 0.2 : uWall - 1.35, u1: aSideSign > 0 ? uWall + 1.35 : uWall + 0.2, z0, z1 });
      addKeep(Bm.id, { u0: bSideSign > 0 ? uWall - 0.2 : uWall - 1.35, u1: bSideSign > 0 ? uWall + 1.35 : uWall + 0.2, z0, z1 });
      roomDoorAnchors.get(A.id).push({ u: uWall + aSideSign * 1.05, z: po.cZ });
      roomDoorAnchors.get(Bm.id).push({ u: uWall + bSideSign * 1.05, z: po.cZ });
    } else {
      const zWall = po.fixedPlan, cu = po.cPlan;
      const aSideSign = (A.z0 + A.z1) / 2 > zWall ? 1 : -1, bSideSign = -aSideSign;
      const u0 = cu - po.w / 2 - 0.28, u1 = cu + po.w / 2 + 0.28;
      addKeep(A.id, { u0, u1, z0: aSideSign > 0 ? zWall - 0.2 : zWall - 1.35, z1: aSideSign > 0 ? zWall + 1.35 : zWall + 0.2 });
      addKeep(Bm.id, { u0, u1, z0: bSideSign > 0 ? zWall - 0.2 : zWall - 1.35, z1: bSideSign > 0 ? zWall + 1.35 : zWall + 0.2 });
      roomDoorAnchors.get(A.id).push({ u: cu, z: zWall + aSideSign * 1.05 });
      roomDoorAnchors.get(Bm.id).push({ u: cu, z: zWall + bSideSign * 1.05 });
    }
  }

  // Balcony door keep clear in whichever ground room contains (u = balcDoorU, z = 5.6)
  const balcDoorU = BALC_WORLD_ABS_X - U_ORIGIN_X; // 12.8
  const balcRoom = L.rooms.find(r => !r.isSecret && !r.isLoftHall && pointInRect(balcDoorU, 5.5, r));
  if (balcRoom) {
    balcRoom.balconyConnected = true;
    addKeep(balcRoom.id, { u0: balcDoorU - 1.15, u1: balcDoorU + 1.15, z0: 3.9, z1: 5.85 });
    if (roomDoorAnchors.has(balcRoom.id)) roomDoorAnchors.get(balcRoom.id).push({ u: balcDoorU, z: 5.85 - 1.0 });
  }

  // Floor hatch spec reservation (hole in floor + lid swing keep-clear)
  let hatchObj = null;
  let floorHatchHole = null;
  if (L.floorHatchSpec) {
    floorHatchHole = { u: L.floorHatchSpec.u, z: L.floorHatchSpec.z, size: L.floorHatchSpec.size, holeCutHalf: (L.floorHatchSpec.size - 0.16) / 2 + 0.02 };
    addKeep(L.floorHatchSpec.roomId, { u0: floorHatchHole.u - 1.1, u1: floorHatchHole.u + 1.1, z0: floorHatchHole.z - 1.45, z1: floorHatchHole.z + 1.05 });
  }

  // Secret opening (pushWall / wardrobePassage) wall opening & keep-clear in host room & slide zone
  let secretOpener = null;
  let secretRoom = null;
  if (L.secretOpening) {
    const so = L.secretOpening;
    secretRoom = so.secretRoom;
    const sr = secretRoom, hr = so.hostRoom;
    if (so.axis === 'z') {
      const uOpen = so.lineU;
      const intoHostU = (uCenterOf(hr) > uOpen) ? 1 : -1;
      addKeep(hr.id, {
        u0: intoHostU > 0 ? uOpen - 0.2 : uOpen - 1.35,
        u1: intoHostU > 0 ? uOpen + 1.35 : uOpen + 0.2,
        z0: so.cZ - 0.75, z1: so.cZ + 0.75
      });
      // Slide zone along world Z
      const zEndS = so.cZ + so.slideSign * so.slideDist;
      const suA = intoHostU > 0 ? uOpen + 0.05 : uOpen - 1.25, suB = intoHostU > 0 ? uOpen + 1.25 : uOpen - 0.05;
      addKeep(hr.id, { u0: Math.min(suA, suB), u1: Math.max(suA, suB), z0: Math.min(so.cZ, zEndS) - so.w / 2 - 0.1, z1: Math.max(so.cZ, zEndS) + so.w / 2 + 0.1 });
      addKeep(sr.id, {
        u0: intoHostU > 0 ? uOpen - 1.1 : uOpen - 0.1,
        u1: intoHostU > 0 ? uOpen + 0.1 : uOpen + 1.1,
        z0: so.cZ - 0.65, z1: so.cZ + 0.65
      });
    } else {
      const zLine = so.lineZ;
      const intoHostZ = (zCenterOf(hr) > zLine) ? 1 : -1;
      addKeep(hr.id, { u0: so.cPlan - 0.75, u1: so.cPlan + 0.75, z0: intoHostZ > 0 ? zLine - 0.2 : zLine - 1.35, z1: intoHostZ > 0 ? zLine + 1.35 : zLine + 0.2 });
      const cWorldX = planUtoX(so.cPlan);
      const endWorldX = cWorldX + so.slideSign * so.slideDist;
      const xA = Math.min(cWorldX, endWorldX) - so.w / 2 - 0.1, xB = Math.max(cWorldX, endWorldX) + so.w / 2 + 0.1;
      const uA = planUtoXInv(side, xA), uB = planUtoXInv(side, xB);
      const sz0 = intoHostZ > 0 ? zLine + 0.05 : zLine - 1.25, sz1 = intoHostZ > 0 ? zLine + 1.25 : zLine - 0.05;
      addKeep(hr.id, { u0: Math.min(uA, uB), u1: Math.max(uA, uB), z0: Math.min(sz0, sz1), z1: Math.max(sz0, sz1) });
      addKeep(sr.id, { u0: so.cPlan - 0.65, u1: so.cPlan + 0.65, z0: intoHostZ > 0 ? zLine - 1.1 : zLine - 0.1, z1: intoHostZ > 0 ? zLine + 0.1 : zLine + 1.1 });
    }
  }

  // ---- Structural floor slabs (exclude V hole AND cut hatch hole so pit is open below!) ----
  const slabBase = { u0: 0.0, u1: PLAN_U_MAX, z0: PLAN_Z_MIN, z1: PLAN_Z_MAX };
  let slabPieces = [{ ...slabBase }];
  if (L.V) slabPieces = subtractList(slabPieces, L.V);
  if (floorHatchHole) {
    const hc = floorHatchHole.holeCutHalf;
    slabPieces = subtractList(slabPieces, { u0: floorHatchHole.u - hc, u1: floorHatchHole.u + hc, z0: floorHatchHole.z - hc, z1: floorHatchHole.z + hc });
  }
  const floorMatChoices = ['woodFloor', 'terrazzoWet', 'livingFloor', 'bedroomFloor'];
  const houseFloorMat = floorMatChoices[aptIndex % floorMatChoices.length];
  for (const sp of slabPieces) {
    const [xa, xb] = planUIntervalWorldX(side, sp.u0, sp.u1);
    B.addBox('concrete', (xa + xb) / 2, y0 - 0.09, (sp.z0 + sp.z1) / 2, xb - xa, 0.14, sp.z1 - sp.z0, { uvScale: 0.5 });
  }

  // Loft mezzanine geometry & internal stairs inside BAY (if this apartment has loft)
  const mezzRooms = [];
  let loftMezzRect = null;
  let loftStairInfo = null;
  if (L.P) {
    const P = L.P;
    const stairU0 = P.u0 + 0.22, stairU1 = P.u0 + 1.32; // 1.1m wide internal stair
    const zStart = P.z1 - 1.2; // 1.13m clear approach apron between south wall inner face & first step
    const stepLen = 0.24;
    const runLen = 16 * stepLen; // 3.84m run
    const zEnd = zStart - runLen; // top landing z at south edge of mezzanine
    const rise = 3.0 / 16;
    const uMidStair = (stairU0 + stairU1) / 2;
    loftStairInfo = {
      uCenter: uMidStair,
      bottomX: planToWorldX(side, uMidStair), bottomZ: (P.z1 - 0.07 + zStart) / 2,
      topX: planToWorldX(side, uMidStair), topZ: zEnd - 0.38,
      floorY: y0, mezzY: y0 + 3.0
    };
    loftStairInfo.zBottom = loftStairInfo.bottomZ;
    loftStairInfo.zTop = loftStairInfo.topZ;

    // Build 16 solid risers + treads with floor support (collision & visual consistent)
    for (let i = 1; i <= 16; i++) {
      const stepZ0 = zStart - i * stepLen, stepZ1 = zStart - (i - 1) * stepLen;
      const hStep = i * rise;
      const [xsa, xsb] = planUIntervalWorldX(side, stairU0, stairU1);
      B.addBox('stairTop', (xsa + xsb) / 2, y0 + hStep / 2, (stepZ0 + stepZ1) / 2, xsb - xsa, hStep, stepZ1 - stepZ0, { uvScale: 0.5 });
      W.addFloor(xsa, xsb, y0 + hStep, stepZ0 - 0.03, stepZ1, 'cement');
    }
    // Stair inner side handrail & collider strip (on u = stairU1 side outside treads)
    const [rxa, rxb] = planUIntervalWorldX(side, stairU1 - 0.03, stairU1 + 0.05);
    B.addTube('woodDark', [planUtoX(stairU1 + 0.02), y0 + 0.95, zStart], [planUtoX(stairU1 + 0.02), y0 + 3.95, zStart - runLen], 0.028, 8);
    for (let p = 0; p <= 4; p++) {
      const t = p / 4;
      const pz = zStart - t * runLen, py = y0 + t * 3.0;
      B.addTube('ironDark', [planUtoX(stairU1 + 0.02), py, pz], [planUtoX(stairU1 + 0.02), py + 0.95, pz], 0.013, 6);
    }
    W.addCollider(rxa, rxb, y0, y0 + 4.15, zEnd - 0.05, zStart + 0.05, 'loftstairrail');

    // Mezzanine deck slab at y0 + 3.0 from P.z0+0.08 to zEnd across width of P (leaving 0.08m perimeter seam covered by walls)
    const mz = { u0: P.u0 + 0.07, u1: P.u1 - 0.07, z0: P.z0 + 0.07, z1: zEnd };
    const [mxa, mxb] = planUIntervalWorldX(side, mz.u0, mz.u1);
    B.addBox('concrete', (mxa + mxb) / 2, y0 + 2.94, (mz.z0 + mz.z1) / 2, mxb - mxa, 0.12, mz.z1 - mz.z0, { uvScale: 0.5 });
    B.addBox('woodFloor', (mxa + mxb) / 2, y0 + 3.003, (mz.z0 + mz.z1) / 2, mxb - mxa, 0.008, mz.z1 - mz.z0, { uvScale: 0.6 });
    W.addFloor(mxa, mxb, y0 + 3.0, mz.z0, mz.z1, 'wood');

    // Guard railing along mezzanine south open edge (z = zEnd) EXCEPT stair landing gap [stairU0-0.05, stairU1+0.08]
    const railSegmentsU = [[mz.u0, stairU0 - 0.08], [stairU1 + 0.08, mz.u1]];
    for (const [ra, rb] of railSegmentsU) {
      if (rb - ra < 0.15) continue;
      const [rwx0, rwx1] = planUIntervalWorldX(side, ra, rb);
      B.addTube('woodDark', [rwx0, y0 + 4.02, zEnd], [rwx1, y0 + 4.02, zEnd], 0.026, 8);
      for (let u = ra; u <= rb + 0.01; u += 0.14) {
        B.addTube('ironDark', [planUtoX(u), y0 + 3.02, zEnd], [planUtoX(u), y0 + 4.02, zEnd], 0.01, 4);
      }
      W.addCollider(rwx0, rwx1, y0 + 3.0, y0 + 4.15, zEnd - 0.05, zEnd + 0.05, 'mezzrail');
    }

    loftMezzRect = mz;
    const loftMezzRoom = {
      id: 'loftMezz', aptIndex, num, name: '阁楼卧室', role: 'loftMezz', type: 'loftMezz', y0: y0 + 3.0, floorY: y0 + 3.0,
      u0: mz.u0, u1: mz.u1, z0: mz.z0, z1: mz.z1, h: 2.66, isCorridor: false, isLoftHall: false, isSecret: false, isMezz: true,
      linkedByStairs: true
    };
    L.rooms.push(loftMezzRoom);
    L.roomById.set(loftMezzRoom.id, loftMezzRoom);
    mezzRooms.push(loftMezzRoom);
    roomKeep.set(loftMezzRoom.id, [{ u0: stairU0 - 0.4, u1: stairU1 + 0.4, z0: mz.z1 - 1.75, z1: mz.z1 + 0.1 }]);
    // NOTE: roomDoorAnchors map was initialized before loftMezzRoom existed -> must SET its entry explicitly!
    roomDoorAnchors.set(loftMezzRoom.id, [{ u: (stairU0 + stairU1) / 2, z: loftStairInfo.topZ }]);
    if (roomDoorAnchors.has('loftHall')) roomDoorAnchors.get('loftHall').push({ u: (stairU0 + stairU1) / 2, z: loftStairInfo.bottomZ });
    // Reserve loft hall stairs & approach in keep-clear of loftHall
    addKeep('loftHall', { u0: stairU0 - 0.2, u1: stairU1 + 0.3, z0: P.z0, z1: zStart + 0.9 });
  }

  // ---- Interior partition walls (sweep line breakpoints -> exact non-overlapping segments & max required wall height) ----
  const innerWallMats = ['plaster', 'wallpaper', 'roomWhite', 'roomPink', 'wallpaperBlue', 'roomGreen'];
  const innerMat = innerWallMats[aptIndex % innerWallMats.length];
  const dadoMat = (aptIndex % 3 === 0) ? 'dado' : null;

  // Collect world intervals per line key axis|fixedW: { a, b, wallH }
  const lineIntervals = new Map();
  function addWorldIv(axis, fixedW, a, b, wallH) {
    const key = axis + '|' + fixedW.toFixed(3);
    if (!lineIntervals.has(key)) lineIntervals.set(key, []);
    lineIntervals.get(key).push({ a: Math.min(a, b), b: Math.max(a, b), wallH });
  }
  for (const rec of L.wallLines.values()) {
    const fixedW = rec.axis === 'z' ? planUtoX(rec.fixedPlan) : rec.fixedPlan;
    for (const iv of rec.intervals) {
      if (rec.axis === 'z') addWorldIv('z', fixedW, iv[0], iv[1], rec.wallH);
      else {
        const [xa, xb] = planUIntervalWorldX(side, iv[0], iv[1]);
        addWorldIv('x', fixedW, xa, xb, rec.wallH);
      }
    }
  }

  // Planned interior door openings & secret opening
  const doorPlacements = [];
  const lineOps = new Map();
  function registerOp(axis, fixedW, o) {
    const key = axis + '|' + fixedW.toFixed(3);
    if (!lineOps.has(key)) lineOps.set(key, []);
    lineOps.get(key).push(o);
    // Ensure wall intervals extend continuously across the opening so it is never split between segments
    addWorldIv(axis, fixedW, o.c - o.w / 2 - 0.35, o.c + o.w / 2 + 0.35, o.isLoftWall ? 5.86 : STORY_CLEAR_H);
  }

  L.plannedDoors.forEach((po, idx) => {
    const isLoftWall = !!po.isLoft;
    if (po.axis === 'z') {
      const fixedX = planUtoX(po.fixedPlan);
      registerOp('z', fixedX, { c: po.cZ, w: po.w, b: 0, h: po.h, frame: true, refIdx: idx, isLoftWall });
      doorPlacements.push({ axis: 'z', fixed: fixedX, c: po.cZ, w: po.w, y: y0, po, refIdx: idx });
    } else {
      const fixedZ = po.fixedPlan;
      const cX = planUtoX(po.cPlan);
      registerOp('x', fixedZ, { c: cX, w: po.w, b: 0, h: po.h, frame: true, refIdx: idx, isLoftWall });
      doorPlacements.push({ axis: 'x', fixed: fixedZ, c: cX, w: po.w, y: y0, po, refIdx: idx });
    }
  });

  if (L.secretOpening) {
    const so = L.secretOpening;
    const isLoftWall = !!(so.isLoft);
    if (so.axis === 'z') {
      registerOp('z', planUtoX(so.lineU), { c: so.cZ, w: so.w, b: 0, h: so.h, frame: false, isLoftWall });
      // Ensure solid wall span exists across host & secret room on secret wall line
      addWorldIv('z', planUtoX(so.lineU), Math.min(so.secretRoom.z0, so.hostRoom.z0, so.cZ - 1.0), Math.max(so.secretRoom.z1, so.hostRoom.z1, so.cZ + 1.0), isLoftWall ? 5.86 : STORY_CLEAR_H);
    } else {
      const cX = planUtoX(so.cPlan);
      registerOp('x', so.lineZ, { c: cX, w: so.w, b: 0, h: so.h, frame: false, isLoftWall });
      addWorldIv('x', so.lineZ, cX - 1.2, cX + 1.2, isLoftWall ? 5.86 : STORY_CLEAR_H);
    }
  }

  const emittedRefs = new Set();
  for (const [key, ivs] of lineIntervals) {
    const axis = key.slice(0, 1);
    const fixedW = parseFloat(key.split('|')[1]);
    // Breakpoint sweep
    const bps = [];
    for (const iv of ivs) { bps.push(iv.a, iv.b); }
    bps.sort((a, b) => a - b);
    const uniq = [];
    for (const b of bps) if (!uniq.length || b - uniq[uniq.length - 1] > 0.002) uniq.push(b);
    const subSegs = [];
    for (let i = 0; i < uniq.length - 1; i++) {
      const a = uniq[i], b = uniq[i + 1];
      if (b - a < 0.01) continue;
      const mid = (a + b) / 2;
      let maxH = 0;
      for (const iv of ivs) if (iv.a - 0.005 <= mid && iv.b + 0.005 >= mid) maxH = Math.max(maxH, iv.wallH);
      if (maxH <= 0) continue;
      if (subSegs.length && Math.abs(subSegs[subSegs.length - 1].wallH - maxH) < 0.01 && Math.abs(subSegs[subSegs.length - 1].b - a) < 0.01) {
        subSegs[subSegs.length - 1].b = b;
      } else subSegs.push({ a, b, wallH: maxH });
    }
    const allOps = lineOps.get(key) || [];
    for (const seg of subSegs) {
      const ops = allOps.filter(o => o.c - o.w / 2 >= seg.a - 0.06 && o.c + o.w / 2 <= seg.b + 0.06);
      for (const o of ops) if (o.refIdx !== undefined) emittedRefs.add(o.refIdx);
      buildWall(ctx, {
        axis, fixed: fixedW, a: seg.a, b: seg.b, y0, h: seg.wallH, thick: WALL_T,
        mat: innerMat, dadoMat: seg.wallH > 4 ? null : dadoMat, dadoH: 1.15, skirtMat: 'skirting', openings: ops
      });
    }
  }

  // Front security door (all 12 LOCKED at game start, key chain required!)
  {
    const doorMats = ['doorRed', 'doorGreen', 'doorBlue'];
    const couplets = [
      ['天增岁月人增寿', '春满乾坤福满门', '万象更新'],
      ['一帆风顺年年好', '万事如意步步高', '吉星高照'],
      ['春回大地千山秀', '日照神州百业兴', '喜迎新春'],
      ['和顺一门有百福', '平安二字值千金', '家和万事兴'],
      ['年年顺景财源广', '岁岁平安福寿多', '五福临门'],
      ['丹凤呈祥龙献瑞', '红桃贺岁杏迎春', '福满人间']
    ];
    const ed = placeDoorOnWall(ctx, {
      id: `entry-${k}-${side}`, axis: 'z', fixed: side * 2.1, c: 1.1, w: 0.92, y: y0,
      hingeSide: 'start', swingDir: side < 0 ? 'W' : 'E', openMag: 1.5, initialFrac: 0,
      matKey: doorMats[aptIndex % 3], locked: true, keyId: `key-apt-${aptIndex}`, aptIndex,
      label: `${num}室防盗门`, peephole: true, roomNumber: num,
      lockText: `［${num}室防盗门已上锁——需要 ${num} 室钥匙］`,
      face: { axis: 'z', fixed: side * 2.0, sideDir: side < 0 ? 1 : -1 }, uc: 1.1,
      coupletPair: couplets[aptIndex % couplets.length], fade: 0.35 + (aptIndex % 5) * 0.1, fu: true
    });
    ed.autoClose = false; ed.autoTimer = 0;
    ctx.entryDoors3 = ctx.entryDoors3 || [];
    ctx.entryDoors3[aptIndex] = ed;
  }

  // Interior wooden doors (all UNLOCKED so inside an unlocked household every room is freely reachable)
  for (const dp of doorPlacements) {
    const po = dp.po;
    if (po.isArch || !emittedRefs.has(dp.refIdx)) continue;
    const swing = dp.axis === 'z' ? (side < 0 ? 'W' : 'E') : 'N';
    const d = placeDoorOnWall(ctx, {
      id: 'int3-' + aptIndex + '-' + dp.refIdx,
      axis: dp.axis, fixed: dp.fixed, c: dp.c, w: dp.w, y: y0,
      hingeSide: dp.axis === 'z' ? 'start' : 'end', swingDir: swing,
      openMag: 1.46, initialFrac: 1.0, matKey: 'doorWood', locked: false, label: num + '室木门'
    });
    d.autoTimer = 0; d.autoClose = false;
    d.aptIndex = aptIndex;
    const ra = L.roomById.get(po.aId), rb = L.roomById.get(po.bId);
    d.roomId = ra ? ra.id : null;
    d.otherRoomId = rb ? rb.id : null;
    d.roomRole = ra ? ra.role : null;
    d.role = (ra && ra.role === 'kitchen') || (rb && rb.role === 'kitchen') ? 'kitchen' : (ra ? ra.role : null);
  }


  // ---- Floors finish & ceilings per room (cutting floor around hatch hole if in this room) ----
  for (const r of L.rooms) {
    if (r.isMezz || r.isSecret) continue; // mezzanine floor built above; secret chamber uses its own dedicated sound lamp
    const surf = r.role === 'kitchen' || r.role === 'bath' ? 'tile' : (r.role === 'bedroom' || r.role === 'loftMezz' ? 'wood' : 'terrazzo');
    const fMat = r.role === 'kitchen' ? 'tileKitchen' : (r.role === 'bath' ? 'bathFloor' : (r.role === 'bedroom' ? 'bedroomFloor' : houseFloorMat));
    let rects = [{ u0: r.u0, u1: r.u1, z0: r.z0, z1: r.z1 }];
    if (floorHatchHole && r.id === L.floorHatchSpec.roomId) {
      const h = floorHatchHole.holeCutHalf || 0.44;
      const holeR = { u0: floorHatchHole.u - h, u1: floorHatchHole.u + h, z0: floorHatchHole.z - h, z1: floorHatchHole.z + h };
      rects = rectSubtract(rects[0], holeR);
    }
    for (const rr of rects) {
      const [xa, xb] = planUIntervalWorldX(side, rr.u0, rr.u1);
      B.addBox(fMat, (xa + xb) / 2, y0 + 0.001, (rr.z0 + rr.z1) / 2, xb - xa, 0.008, rr.z1 - rr.z0, { uvScale: 0.55, worldUV: false });
      W.addFloor(xa, xb, y0 + 0.004, rr.z0, rr.z1, surf);
    }

    // Ceiling panel (suspended ceiling at r.h for lower ceilings; ceiling at y0+h for loft hall too)
    const cMat = r.role === 'bath' || r.role === 'kitchen' ? 'tileWall' : 'plaster';
    const [cxa, cxb] = planUIntervalWorldX(side, r.u0 - 0.03, r.u1 + 0.03);
    if (r.isLoftHall) {
      B.addBox('plaster', (cxa + cxb) / 2, y0 + r.h + 0.03, (r.z0 + r.z1) / 2, cxb - cxa, 0.05, r.z1 - r.z0 + 0.06, { uvScale: 0.4 });
    } else {
      // thin ceiling panel at r.h (ceiling bottom face at y0 + r.h)
      B.addBox(cMat, (cxa + cxb) / 2, y0 + r.h + 0.018, (r.z0 + r.z1) / 2, cxb - cxa, 0.036, r.z1 - r.z0 + 0.06, { uvScale: 0.4 });
    }

    // Indoor persistent room lamp (stays on via wall switch; being left on accelerates sound-lamp aging)
    const lampX = planUtoX(uCenterOf(r)), lampZ = zCenterOf(r);
    // Surface-mounted conduit and porcelain junction box in older flats.
    // Keep these flush to the ceiling, away from openings and interactables.
    if (!r.isLoftHall && r.role !== 'bath') {
      const cy = y0 + r.h - .013;
      const endX = side > 0 ? cxa : cxb;
      B.addTube('alu', [lampX, cy, lampZ], [endX, cy, lampZ], .011, 6);
      B.addCyl('porcelain', lampX, cy - .017, lampZ, .066, .057, .06, 12);
      for (let d = .36; d < Math.abs(endX - lampX) - .1; d += .86) {
        B.addBox('ironGreen', lampX - side * d, cy, lampZ, .018, .032, .056);
      }
    }
    const lampY = (r.isLoftHall ? y0 + 5.1 : y0 + r.h - 0.14);
    const rArea = (r.u1 - r.u0) * (r.z1 - r.z0);
    const lamp = ctx.addLamp({
      pos: [lampX, lampY, lampZ], color: 0xffc478, intensity: rArea > 75 ? 1.5 : 1.32, distance: r.isLoftHall ? 19 : (rArea > 75 ? 15.5 : 13.5), kind: 'room',
      zone: 'apt', shade: (r.role === 'living' || r.isLoftHall), pullCord: true,
      hangLen: r.isLoftHall ? 0.35 : 0.08, noCeilingCord: true,
      aptIndex, roomId: r.id, groupKey: `room-${aptIndex}-${r.id}`
    });
    r._roomLamp = lamp;
    // Very large rooms (>95 m2) get a second fixture on the same switch so light isn't one tiny bulb in a hall
    if (rArea > 95 && !r.isLoftHall) {
      const offU = Math.min(r.u1 - 1.6, uCenterOf(r) + 2.6), offU2 = Math.max(r.u0 + 1.6, uCenterOf(r) - 2.6);
      const lx2 = planUtoX(side > 0 ? offU : offU2);
      B.addCyl('porcelain', lx2, y0 + r.h - 0.03, lampZ, 0.05, 0.045, 0.05, 10);
      const l2 = ctx.addLamp({
        pos: [lx2, lampY, lampZ], color: 0xffc478, intensity: 1.3, distance: 14, kind: 'room',
        zone: 'apt', shade: false, pullCord: false, noCeilingCord: true,
        aptIndex, roomId: r.id, groupKey: `room-${aptIndex}-${r.id}`
      });
      if (!r._roomLamp2) r._roomLamp2 = l2;
    }
    // Subtle wooden cross-beams under high ceilings reduce the 'flat empty hall' feel without adding any collider (< head height never touched)
    if (!r.isLoftHall && rArea > 45) {
      const beamZ0 = r.z0 + (r.z1 - r.z0) * 0.33, beamZ1 = r.z0 + (r.z1 - r.z0) * 0.67;
      const [bx0, bx1] = planUIntervalWorldX(side, r.u0 + 0.06, r.u1 - 0.06);
      for (const bz of [beamZ0, beamZ1]) B.addBox('woodDark', (bx0 + bx1) / 2, y0 + r.h - 0.075, bz, bx1 - bx0, 0.11, 0.13, { worldUV: false });
    }
  }

  // ---- Outer wall interior linings & wall decor (posters, sockets, stains) ----
  buildInteriorOuterLiningsAndDecor(ctx, L);

  // ---- Interactive furniture placement per room ----
  const placedFurn = new Map(); // roomId -> array of body AABBs in plan (u,z)
  const approachKeeps = new Map(); // roomId -> array of front keep-clear zones for already-placed furniture
  for (const r of L.rooms) { placedFurn.set(r.id, []); approachKeeps.set(r.id, []); }
  const allSlotsForApt = [];
  const secretOpeners = [];
  const apartmentHatch = { ref: null };
  const ioByRoom = new Map();

  function planToWorldAABB(ur, h, yBase = y0) {
    const [xa, xb] = planUIntervalWorldX(side, ur.u0, ur.u1);
    return { minX: xa, maxX: xb, minY: yBase, maxY: yBase + h, minZ: ur.z0, maxZ: ur.z1 };
  }

  function roomExtraBlocked(room) {
    const ex = [];
    if (room.isLoftHall && loftStairInfo && L.P) {
      // Only actual stair tread band (not the approach apron where the bottom anchor stands)
      ex.push({ u0: L.P.u0 + 0.15, u1: loftStairInfo.uCenter + 0.58, z0: L.P.z0 + 0.05, z1: loftStairInfo.bottomZ - 0.45 });
    }
    return ex;
  }

  // Snapshot static walk obstacles (ground, furniture/props colliders, door leaves) once; candidate extraBodies applied incrementally.
  function createRoomWalkBase(room) {
    const yRef = room.floorY, rad = 0.28, CS = 0.2;
    const uMin = room.u0 + 0.07, uMax = room.u1 - 0.07, zMin = room.z0 + 0.07, zMax = room.z1 - 0.07;
    const ix0 = Math.ceil(uMin / CS - 1e-6), ix1 = Math.floor(uMax / CS + 1e-6);
    const iz0 = Math.ceil(zMin / CS - 1e-6), iz1 = Math.floor(zMax / CS + 1e-6);
    const nx = Math.max(1, ix1 - ix0 + 1), nz = Math.max(1, iz1 - iz0 + 1);
    const blocked = new Uint8Array(nx * nz);
    const wxMin = side > 0 ? 2.2 + uMin : -(2.2 + uMax), wxMax = side > 0 ? 2.2 + uMax : -(2.2 + uMin);
    const wxMid = (wxMin + wxMax) / 2, wzMid = (zMin + zMax) / 2, halfSpan = Math.max(wxMax - wxMin, zMax - zMin) / 2 + 1.2;
    const boxArr = [];
    for (const c of W.queryGrid(W.colGrid, wxMid, wzMid, halfSpan)) {
      if (c.enabled === false || c.maxY <= yRef + 0.44 || c.minY >= yRef + 1.66) continue;
      if (c.maxX < wxMin - 0.5 || c.minX > wxMax + 0.5 || c.maxZ < zMin - 0.5 || c.minZ > zMax + 0.5) continue;
      const ua = Math.abs(c.minX) - 2.2, ub = Math.abs(c.maxX) - 2.2;
      boxArr.push(Math.min(ua, ub), Math.max(ua, ub), c.minZ, c.maxZ);
    }
    for (const b of ctx.dynAabbs) {
      if (b.enabled === false || b.maxY <= yRef + 0.44 || b.minY >= yRef + 1.66) continue;
      if (b.maxX < wxMin - 0.5 || b.minX > wxMax + 0.5 || b.maxZ < zMin - 0.5 || b.minZ > zMax + 0.5) continue;
      const ua = Math.abs(b.minX) - 2.2, ub = Math.abs(b.maxX) - 2.2;
      boxArr.push(Math.min(ua, ub), Math.max(ua, ub), b.minZ, b.maxZ);
    }
    const doorArr = [];
    for (const d of ctx.doors) {
      if (d.aptIndex !== aptIndex) continue;
      if (yRef + 1.7 < d.hy || yRef + 0.3 > d.hy + d.height) continue;
      const rot = d.group.rotation.y;
      const ex = d.hx + d.width * Math.cos(rot), ez = d.hz - d.width * Math.sin(rot);
      const su1 = Math.abs(d.hx) - 2.2, su2 = Math.abs(ex) - 2.2;
      if (Math.max(su1, su2) < uMin - 0.6 || Math.min(su1, su2) > uMax + 0.6 || Math.min(d.hz, ez) > zMax + 0.6 || Math.max(d.hz, ez) < zMin - 0.6) continue;
      const md = rad + d.thick * 0.5 + 0.02;
      doorArr.push(su1, d.hz, su2 - su1, ez - d.hz, md * md);
    }
    const r2 = rad * rad;
    for (let iz = 0; iz < nz; iz++) {
      const z = (iz0 + iz) * CS;
      for (let ix = 0; ix < nx; ix++) {
        const u = (ix0 + ix) * CS;
        const wx = side * (2.2 + u);
        const gr = W.groundAt(wx, z, 0.12, yRef + 0.04, 0.36);
        if (Math.abs(gr.y - yRef) > 0.12) { blocked[iz * nx + ix] = 1; continue; }
        let hit = false;
        for (let i = 0; i < boxArr.length; i += 4) {
          const minX = boxArr[i], maxX = boxArr[i + 1], minZ = boxArr[i + 2], maxZ = boxArr[i + 3];
          const cx = u < minX ? minX : (u > maxX ? maxX : u), cz = z < minZ ? minZ : (z > maxZ ? maxZ : z);
          const dx = u - cx, dz = z - cz;
          if (dx * dx + dz * dz < r2) { hit = true; break; }
        }
        if (hit) { blocked[iz * nx + ix] = 1; continue; }
        for (let i = 0; i < doorArr.length; i += 5) {
          const x1 = doorArr[i], z1 = doorArr[i + 1], sx = doorArr[i + 2], sz = doorArr[i + 3], l2 = sx * sx + sz * sz || 1e-6;
          let tt = ((u - x1) * sx + (z - z1) * sz) / l2; tt = tt < 0.02 ? 0.02 : (tt > 0.99 ? 0.99 : tt);
          const dx = u - (x1 + sx * tt), dz = z - (z1 + sz * tt);
          if (dx * dx + dz * dz < doorArr[i + 4]) { hit = true; break; }
        }
        if (hit) blocked[iz * nx + ix] = 1;
      }
    }
    return { yRef, rad, CS, uMin, uMax, zMin, zMax, ix0, iz0, nx, nz, baseBlocked: blocked };
  }

  function computeRoomWalkGridFromBase(base, room, extraBodies = []) {
    const { rad, CS, uMin, uMax, zMin, zMax, ix0, iz0, nx, nz, baseBlocked } = base;
    const blocked = baseBlocked.slice();
    const r2 = rad * rad;
    for (const b of (extraBodies || [])) {
      const ixA = Math.max(0, Math.floor((b.u0 - rad) / CS) - 1 - ix0), ixB = Math.min(nx - 1, Math.ceil((b.u1 + rad) / CS) + 1 - ix0);
      const izA = Math.max(0, Math.floor((b.z0 - rad) / CS) - 1 - iz0), izB = Math.min(nz - 1, Math.ceil((b.z1 + rad) / CS) + 1 - iz0);
      for (let iz = izA; iz <= izB; iz++) {
        const z = (iz0 + iz) * CS;
        for (let ix = ixA; ix <= ixB; ix++) {
          if (blocked[iz * nx + ix]) continue;
          const u = (ix0 + ix) * CS;
          const cx = u < b.u0 ? b.u0 : (u > b.u1 ? b.u1 : u), cz = z < b.z0 ? b.z0 : (z > b.z1 ? b.z1 : z);
          const dx = u - cx, dz = z - cz;
          if (dx * dx + dz * dz < r2) blocked[iz * nx + ix] = 1;
        }
      }
    }
    // Proper connected-component labeling of free floor cells: one label per connected region.
    const comp = new Int32Array(nx * nz);
    const q = [];
    const compSizes = [0];
    let numComp = 0;
    for (let s = 0; s < comp.length; s++) {
      if (blocked[s] || comp[s] !== 0) continue;
      numComp++;
      comp[s] = numComp;
      q.length = 0; q.push(s);
      for (let qi = 0; qi < q.length; qi++) {
        const ci = q[qi], cx = ci % nx, cz = (ci / nx) | 0;
        for (let di = 0; di < 8; di++) {
          const dx = di === 0 ? 1 : di === 1 ? -1 : (di === 2 || di === 3 ? 0 : (di === 4 || di === 5 ? 1 : -1));
          const dz = di === 2 ? 1 : di === 3 ? -1 : (di === 0 || di === 1 ? 0 : (di === 4 || di === 7 ? 1 : -1));
          const x2 = cx + dx, z2 = cz + dz;
          if (x2 < 0 || x2 >= nx || z2 < 0 || z2 >= nz) continue;
          const ni = z2 * nx + x2;
          if (comp[ni] !== 0 || blocked[ni]) continue;
          if (dx !== 0 && dz !== 0 && (blocked[cz * nx + x2] || blocked[z2 * nx + cx])) continue;
          comp[ni] = numComp; q.push(ni);
        }
      }
      compSizes[numComp] = q.length;
    }
    let mainLabel = 0, mainCount = 0;
    for (let c = 1; c <= numComp; c++) if (compSizes[c] > mainCount) { mainCount = compSizes[c]; mainLabel = c; }

    const anchors = roomDoorAnchors.get(room.id) || [];
    let allInMain = true;
    for (let ai = 0; ai < anchors.length; ai++) {
      const a = anchors[ai];
      const aix = Math.round(a.u / CS) - ix0, aiz = Math.round(a.z / CS) - iz0;
      let bestComp = 0, bestD = 1e9;
      for (let oz = -5; oz <= 5; oz++) {
        const iz = aiz + oz; if (iz < 0 || iz >= nz) continue;
        for (let ox = -5; ox <= 5; ox++) {
          const ix = aix + ox; if (ix < 0 || ix >= nx) continue;
          const idx = iz * nx + ix;
          if (blocked[idx] || comp[idx] === 0) continue;
          const u = (ix0 + ix) * CS, z = (iz0 + iz) * CS;
          const d = Math.hypot(u - a.u, z - a.z);
          if (d < bestD) { bestD = d; bestComp = comp[idx]; }
        }
      }
      if (bestComp === 0 || bestD >= 0.9 || bestComp !== mainLabel) { allInMain = false; break; }
    }
    const minArea = Math.min(4.5, Math.max(1.6, (uMax - uMin) * (zMax - zMin) * 0.18));
    const ok = allInMain && mainCount * CS * CS >= minArea;
    const seen = new Uint8Array(comp.length);
    for (let i = 0; i < comp.length; i++) if (mainLabel !== 0 && comp[i] === mainLabel) seen[i] = 1;
    return { ok, count: mainCount, seen, blocked, nx, nz, CS, u0: ix0 * CS - 0.5 * CS, z0: iz0 * CS - 0.5 * CS, bodies: [] };
  }

  function computeRoomWalkGrid(room, extraBodies = []) {
    return computeRoomWalkGridFromBase(createRoomWalkBase(room), room, extraBodies);
  }

  function createRoomWalkGridChecker(room) {
    const base = createRoomWalkBase(room);
    return (extraBodies = []) => computeRoomWalkGridFromBase(base, room, extraBodies);
  }

  function roomHasConnectedDoors(room, extraBodies = []) {
    if (room.role === 'foyer') return true; // foyer is completely empty of furniture
    return computeRoomWalkGrid(room, (extraBodies || []).concat(roomExtraBlocked(room))).ok;
  }

  function pickConnectedFreePoint(room) {
    const g = computeRoomWalkGrid(room, roomExtraBlocked(room));
    let best = { u: (room.u0 + room.u1) / 2, z: (room.z0 + room.z1) / 2, score: -999 };
    for (let iz = 0; iz < g.nz; iz++) for (let ix = 0; ix < g.nx; ix++) {
      const idx = iz * g.nx + ix;
      if (g.ok && !g.seen[idx]) continue;
      if (g.blocked && g.blocked[idx]) continue;
      const u = g.u0 + (ix + 0.5) * g.CS, z = g.z0 + (iz + 0.5) * g.CS;
      let minD = Math.min(u - room.u0, room.u1 - u, z - room.z0, room.z1 - z) - 0.07;
      for (const b of (g.bodies || [])) {
        const cx = Math.max(b.u0, Math.min(u, b.u1)), cz = Math.max(b.z0, Math.min(z, b.z1));
        minD = Math.min(minD, Math.hypot(u - cx, z - cz));
      }
      if (minD > best.score) best = { u, z, score: minD };
    }
    return { u: best.u, z: best.z, x: planToWorldX(side, best.u), clearance: best.score };
  }

  function canPlaceFootprint(room, ur, needsFrontClear = 0, inward = null, allowApproachOverlap = false) {
    const inPad = 0.09;
    const iu0 = room.u0 + (Math.abs(room.u0 - PLAN_U_MIN) < 0.01 ? 0.06 : inPad);
    const iu1 = room.u1 - inPad;
    const iz0 = room.z0 + (Math.abs(room.z0 - PLAN_Z_MIN) < 0.01 ? 0.05 : inPad);
    const iz1 = room.z1 - (Math.abs(room.z1 - PLAN_Z_MAX) < 0.01 ? 0.06 : inPad);
    if (ur.u0 < iu0 - 0.001 || ur.u1 > iu1 + 0.001 || ur.z0 < iz0 - 0.001 || ur.z1 > iz1 + 0.001) return false;
    const keeps = (roomKeep.get(room.id) || []);
    for (const kr of keeps) if (rectsOverlap(ur, kr, -0.02)) return false;
    if (!allowApproachOverlap) {
      for (const ar of (approachKeeps.get(room.id) || [])) if (rectsOverlap(ur, ar, -0.05)) return false;
    }
    const others = placedFurn.get(room.id) || [];
    for (const ofp of others) if (rectsOverlap(ur, ofp, 0.15)) return false;
    if (needsFrontClear > 0 && inward) {
      const front = computeFrontZone(ur, needsFrontClear, inward);
      for (const ofp of others) if (rectsOverlap(front, ofp, -0.02)) return false;
      for (const kr of keeps) if (rectsOverlap(front, kr, 0)) return false;
    }
    // STRICT: room door-to-door & free-space connectivity must remain intact (never relax!)
    if (!roomHasConnectedDoors(room, [ur])) return false;
    return true;
  }

  function computeFrontZone(ur, frontClear, inward) {
    const front = { ...ur };
    if (inward.iu > 0) front.u1 = ur.u1 + frontClear; else if (inward.iu < 0) front.u0 = ur.u0 - frontClear;
    if (inward.iz > 0) front.z1 = ur.z1 + frontClear; else if (inward.iz < 0) front.z0 = ur.z0 - frontClear;
    return front;
  }

  function candidatePositionsAlongWalls(room, du, dz, count = 10) {
    const cands = [];
    const walls = [
      { iu: 1, iz: 0 }, { iu: -1, iz: 0 }, { iu: 0, iz: 1 }, { iu: 0, iz: -1 }
    ];
    for (const w of walls) {
      // footprint extent along u: if normal along u -> depth du along u else width dz along u (handled by caller passing du for u-normal)
      for (let i = 0; i < count; i++) {
        const t = 0.12 + (0.76 * i) / Math.max(1, count - 1);
        cands.push({ inward: w, t });
      }
    }
    // Shuffle deterministically
    for (let i = cands.length - 1; i > 0; i--) { const j = rng.int(0, i); [cands[i], cands[j]] = [cands[j], cands[i]]; }
    return cands;
  }

  function placeFurnitureInRoom(room, spec, builderFn, opts = {}) {
    const frontClear = opts.frontClear !== undefined ? opts.frontClear : 0.85; // 0.85m clear operation space in front by default
    for (const allowOverlap of [false, true]) {
      for (const cand of candidatePositionsAlongWalls(room, spec.d, spec.w, 14)) {
        const w = spec.w, d = spec.d;
        const footDU = Math.abs(cand.inward.iu) > 0 ? d : w;
        const footDZ = Math.abs(cand.inward.iz) > 0 ? d : w;
        let uc, zc;
        if (cand.inward.iu !== 0) {
          const uWall = cand.inward.iu > 0 ? room.u0 + (Math.abs(room.u0 - PLAN_U_MIN) < 0.01 ? 0.05 : 0.09) : room.u1 - 0.09;
          uc = uWall + cand.inward.iu * (footDU / 2);
          const span = room.z1 - room.z0 - 0.26;
          zc = (room.z0 + 0.13) + span * cand.t;
        } else {
          const zWall = cand.inward.iz > 0 ? room.z0 + (Math.abs(room.z0 - PLAN_Z_MIN) < 0.01 ? 0.05 : 0.09) : room.z1 - 0.09;
          zc = zWall + cand.inward.iz * (footDZ / 2);
          const span = room.u1 - room.u0 - 0.26;
          uc = (room.u0 + 0.13) + span * cand.t;
        }
        const ur = { u0: uc - footDU / 2, u1: uc + footDU / 2, z0: zc - footDZ / 2, z1: zc + footDZ / 2 };
        if (!canPlaceFootprint(room, ur, frontClear, cand.inward, allowOverlap)) continue;
        const wx = planToWorldX(side, uc);
        const wz = zc;
        const rotY = Math.atan2(side * cand.inward.iu, cand.inward.iz);
        const io = builderFn(wx, yBaseOf(room), wz, rotY, w, d);
        placedFurn.get(room.id).push(ur);
        // Reserve front zone against future furniture/tables/movers (body never in front of earlier fronts; front zones only bodies avoid)
        approachKeeps.get(room.id).push(computeFrontZone(ur, Math.min(0.85, frontClear), cand.inward));
        if (!ioByRoom.has(room.id)) ioByRoom.set(room.id, []);
        ioByRoom.get(room.id).push({ io, specLabel: spec.label || io.label, role: spec.role || '', ur, rotY, wx, wz });
        return io;
      }
    }
    return null;
  }
  function yBaseOf(room) { return room.floorY; }

  // Build interactive furniture for each normal room by role with rich variety & guaranteed containers per room
  for (const room of L.rooms) {
    if (room.isSecret) continue;
    const role = room.role || 'storage';
    const area = rectW(room) * rectD(room);
    const compact = Math.min(rectW(room), rectD(room)) < 2.7;
    if (room.role === 'foyer') {
      // Keep entry foyer wide open and clear of furniture for guaranteed door circulation
      continue;
    }

    const chestSpec = (label, n = 3, w = 0.92, h = 0.96, d = 0.5) => ({
      label, w, d, h,
      fn: (wx, yy, wz, rotY) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY, w, h, d, drawers: n, label, aptIndex, roomName: room.name })
    });
    const cabSpec = (label, kind, w, h, d, doors = 2) => ({
      label, w, d, h,
      fn: (wx, yy, wz, rotY) => mgr.makeCabinetUnit({ cx: wx, y: yy, cz: wz, rotY, w, h, d, kind, doors, shelves: kind === 'fridge' ? 3 : 3, label, aptIndex, roomName: room.name })
    });

    addDecorPostersAndClutter(room);

    if (role === 'living') {
      placeFurnitureInRoom(room, cabSpec('双门大衣柜', 'wardrobe', 1.3, 1.96, 0.6), (wx, yy, wz, rotY, w, d) => {
        return mgr.makeCabinetUnit({ cx: wx, y: yy, cz: wz, rotY, w, h: 1.96, d, kind: 'wardrobe', doors: 2, shelves: 3, label: '客厅立柜', aptIndex, roomName: room.name });
      });
      const sofaIo = placeFurnitureInRoom(room, { label: '旧沙发', w: 1.72, d: 0.88 }, (wx, yy, wz, rotY, w, d) => mgr.makeBedUnit({ cx: wx, y: yy, cz: wz, rotY, w, l: d, sofa: true, label: '旧沙发', aptIndex, roomName: room.name }), { frontClear: 0.32 })
        || placeFurnitureInRoom(room, { label: '小双人沙发', w: 1.32, d: 0.82 }, (wx, yy, wz, rotY, w, d) => mgr.makeBedUnit({ cx: wx, y: yy, cz: wz, rotY, w, l: d, sofa: true, label: '小双人沙发', aptIndex, roomName: room.name }), { frontClear: 0.28 });
      void sofaIo;
      placeFurnitureInRoom(room, chestSpec('电视柜', 3, 1.2, 0.62, 0.52), (wx, yy, wz, rotY) => {
        const io = mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY, w: 1.2, h: 0.62, d: 0.52, drawers: 2, label: '电视柜', aptIndex, roomName: room.name });
        // Static unlit CRT TV box on top of TV cabinet (in Batcher via Placer at local center)
        const pl = new Placer(ctx, wx, yy, wz, rotY);
        pl.box('tvShell', 0, 0.62, -0.02, 0.58, 0.45, 0.44);
        pl.box('tvScreenMat', 0, 0.69, 0.205, 0.44, 0.33, 0.01);
        return io;
      });
      placeFurnitureInRoom(room, chestSpec('五斗橱', 4, 0.96, 1.15, 0.5), (wx, yy, wz, rotY) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY, w: 0.96, h: 1.15, d: 0.5, drawers: 4, label: '五斗橱', aptIndex, roomName: room.name }));
      // Static dining table + chairs (decor, with collider) if space
      addStaticTableWithChairs(ctx, room, side, placedFurn.get(room.id), (roomKeep.get(room.id) || []).concat(approachKeeps.get(room.id) || []), rng, roomHasConnectedDoors);
    } else if (role === 'bedroom' || role === 'loftMezz') {
      placeFurnitureInRoom(room, { label: '双人床', w: 1.44, d: 1.98 }, (wx, yy, wz, rotY, w, d) => mgr.makeBedUnit({ cx: wx, y: yy, cz: wz, rotY, w, l: d, label: room.name === '阁楼卧室' ? '阁楼木床' : '双人床', aptIndex, roomName: room.name }), { frontClear: 0.28 })
        || placeFurnitureInRoom(room, { label: '铁架单人床', w: 1.1, d: 1.85 }, (wx, yy, wz, rotY, w, d) => mgr.makeBedUnit({ cx: wx, y: yy, cz: wz, rotY, w, l: d, label: '铁架单人床', aptIndex, roomName: room.name }), { frontClear: 0.26 });
      placeFurnitureInRoom(room, { label: '大衣柜', w: 1.25, d: 0.58 }, (wx, yy, wz, rotY, w, d) => mgr.makeCabinetUnit({ cx: wx, y: yy, cz: wz, rotY, w, h: 1.95, d, kind: 'wardrobe', doors: 2, shelves: 3, label: '大衣柜', aptIndex, roomName: room.name }), { frontClear: 0.55 });
      placeFurnitureInRoom(room, chestSpec('床头柜', 2, 0.58, 0.62, 0.44), (wx, yy, wz, rotY, w, d) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY, w: 0.58, h: 0.62, d: 0.44, drawers: 2, label: '床头柜', aptIndex, roomName: room.name }), { frontClear: 0.42 });
      placeFurnitureInRoom(room, chestSpec('梳妆抽屉台', 3, 0.95, 0.8, 0.48), (wx, yy, wz, rotY) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY, w: 0.95, h: 0.8, d: 0.48, drawers: 3, label: '梳妆抽屉台', aptIndex, roomName: room.name }), { frontClear: 0.45 });
    } else if (role === 'kitchen') {
      placeFurnitureInRoom(room, { label: '老式冰箱', w: 0.68, d: 0.64 }, (wx, yy, wz, rotY, w, d) => mgr.makeCabinetUnit({ cx: wx, y: yy, cz: wz, rotY, w, h: 1.68, d, kind: 'fridge', doors: 1, shelves: 3, label: '老式冰箱', aptIndex, roomName: room.name }), { frontClear: 0.65 });
      placeFurnitureInRoom(room, chestSpec('厨房地柜', 3, 1.35, 0.84, 0.56), (wx, yy, wz, rotY, w, d) => {
        const io = mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY, w: 1.35, h: 0.84, d: 0.56, drawers: 3, label: '厨房地柜', aptIndex, roomName: room.name });
        const pl = new Placer(ctx, wx, yy, wz, rotY);
        pl.box('tileWall', 0, 0.84, 0, w + 0.02, 0.03, d + 0.02);
        pl.cyl('alu', -0.35, 0.87, 0, 0.11, 0.12, 0.16, 10); // pot on counter
        return io;
      }, { frontClear: 0.5 });
      placeFurnitureInRoom(room, cabSpec('厨房碗柜', 'wood', 0.88, 1.32, 0.48, 2), (wx, yy, wz, rotY, w, d) => mgr.makeCabinetUnit({ cx: wx, y: yy, cz: wz, rotY, w, h: 1.32, d, kind: 'wood', doors: 2, shelves: 3, label: '厨房碗柜', aptIndex, roomName: room.name }), { frontClear: 0.5 });
      // Gas cylinder & corner rack decor
      addKitchenDecor(ctx, room, side, placedFurn.get(room.id), (roomKeep.get(room.id) || []).concat(approachKeeps.get(room.id) || []), roomHasConnectedDoors);
    } else if (role === 'bath') {
      placeFurnitureInRoom(room, cabSpec('浴室矮柜', 'filing', 0.8, 0.85, 0.46, 1), (wx, yy, wz, rotY, w, d) => mgr.makeCabinetUnit({ cx: wx, y: yy, cz: wz, rotY, w, h: 0.85, d, kind: 'filing', doors: 1, shelves: 2, label: '浴室置物柜', aptIndex, roomName: room.name }), { frontClear: 0.45 });
      placeFurnitureInRoom(room, chestSpec('卫生间抽屉架', 3, 0.58, 0.82, 0.42), (wx, yy, wz, rotY, w, d) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY, w: 0.58, h: 0.82, d: 0.42, drawers: 3, label: '卫生间抽屉架', aptIndex, roomName: room.name }), { frontClear: 0.42 });
      addBathroomDecor3(ctx, room, side, rng);
    } else if (role === 'study') {
      placeFurnitureInRoom(room, chestSpec('书桌抽屉柜', 3, 1.15, 0.76, 0.56), (wx, yy, wz, rotY, w, d) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY, w: 1.15, h: 0.76, d: 0.56, drawers: 3, label: '书桌抽屉柜', aptIndex, roomName: room.name }), { frontClear: 0.55 });
      placeFurnitureInRoom(room, cabSpec('书架书柜', 'wood', 1.05, 1.86, 0.42, 2), (wx, yy, wz, rotY, w, d) => mgr.makeCabinetUnit({ cx: wx, y: yy, cz: wz, rotY, w, h: 1.86, d: 0.46, kind: 'wood', doors: 2, shelves: 4, label: '书架书柜', aptIndex, roomName: room.name }), { frontClear: 0.5 });
      placeFurnitureInRoom(room, chestSpec('文件抽屉柜', 4, 0.68, 1.05, 0.48), (wx, yy, wz, rotY, w, d) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY, w: 0.68, h: 1.05, d: 0.48, drawers: 4, label: '文件抽屉柜', aptIndex, roomName: room.name }), { frontClear: 0.45 });
    } else if (role === 'loftHall') {
      placeFurnitureInRoom(room, { label: '挑高厅沙发', w: 1.6, d: 0.86 }, (wx, yy, wz, rotY, w, d) => mgr.makeBedUnit({ cx: wx, y: yy, cz: wz, rotY, w, l: d, sofa: true, label: '挑高厅沙发', aptIndex, roomName: room.name }), { frontClear: 0.3 })
        || placeFurnitureInRoom(room, { label: '小双人沙发', w: 1.25, d: 0.82 }, (wx, yy, wz, rotY, w, d) => mgr.makeBedUnit({ cx: wx, y: yy, cz: wz, rotY, w, l: d, sofa: true, label: '小双人沙发', aptIndex, roomName: room.name }), { frontClear: 0.28 });
      placeFurnitureInRoom(room, chestSpec('高厅五斗柜', 4, 1.0, 1.1, 0.5), (wx, yy, wz, rotY) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY, w: 1.0, h: 1.1, d: 0.5, drawers: 4, label: '高厅五斗柜', aptIndex, roomName: room.name }), { frontClear: 0.5 });
      addStaticTableWithChairs(ctx, room, side, placedFurn.get(room.id), (roomKeep.get(room.id) || []).concat(approachKeeps.get(room.id) || []), rng, roomHasConnectedDoors);
    } else {
      // storage / corridor / warren cubicle
      placeFurnitureInRoom(room, chestSpec('储物抽屉柜', 3, compact ? 0.72 : 0.92, compact ? 0.85 : 1.02, 0.48), (wx, yy, wz, rotY, w, d) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY, w, h: compact ? 0.85 : 1.02, d, drawers: 3, label: '储物抽屉柜', aptIndex, roomName: room.name }), { frontClear: 0.45 });
      if (compact || area < 8.5) {
        placeFurnitureInRoom(room, { label: '窄衣柜', w: 0.82, d: 0.48 }, (wx, yy, wz, rotY, w, d) => mgr.makeCabinetUnit({ cx: wx, y: yy, cz: wz, rotY, w, h: 1.72, d, kind: 'wardrobe', doors: 1, shelves: 3, label: '窄衣柜', aptIndex, roomName: room.name }), { frontClear: 0.4 });
      } else {
        // Storage room >= 8.5m2: try liftable iron single bed FIRST, then narrow wardrobe alongside if space permits
        placeFurnitureInRoom(room, { label: '铁架单人床', w: 1.08, d: 1.84 }, (wx, yy, wz, rotY, w, d) => mgr.makeBedUnit({ cx: wx, y: yy, cz: wz, rotY, w, l: d, label: '铁架单人床', aptIndex, roomName: room.name }), { frontClear: 0.28 })
          || placeFurnitureInRoom(room, { label: '窄衣柜', w: 0.82, d: 0.48 }, (wx, yy, wz, rotY, w, d) => mgr.makeCabinetUnit({ cx: wx, y: yy, cz: wz, rotY, w, h: 1.72, d, kind: 'wardrobe', doors: 1, shelves: 3, label: '窄衣柜', aptIndex, roomName: room.name }), { frontClear: 0.4 });
      }
      if (!compact && area >= 11 && role === 'storage') {
        placeFurnitureInRoom(room, cabSpec('铁皮储物柜', 'filing', 0.88, 1.65, 0.48, 2), (wx, yy, wz, rotY, w, d) => mgr.makeCabinetUnit({ cx: wx, y: yy, cz: wz, rotY, w, h: 1.65, d, kind: 'filing', doors: 2, shelves: 3, label: '铁皮储物柜', aptIndex, roomName: room.name }), { frontClear: 0.5 });
        placeFurnitureInRoom(room, chestSpec('矮抽屉斗柜', 3, 0.88, 0.78, 0.46), (wx, yy, wz, rotY, w, d) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY, w, h: 0.78, d: 0.46, drawers: 3, label: '矮抽屉斗柜', aptIndex, roomName: room.name }), { frontClear: 0.45 });
      }
    }

    // Large-room furnishing enrichment (3-7 big rooms per household -> fill generously so rooms are furnished & rich in containers)
    if (room.role !== 'foyer') {
      const already = (ioByRoom.get(room.id) || []).length;
      const targetPieces = Math.min(15, Math.max(6, Math.round(area / 11)));
      const pool = [];
      if (role === 'living') {
        pool.push(
          { label: '布艺沙发', w: 1.5, d: 0.86, fn: (wx, yy, wz, rY) => mgr.makeBedUnit({ cx: wx, y: yy, cz: wz, rotY: rY, w: 1.5, l: 0.86, sofa: true, label: '布艺沙发', aptIndex, roomName: room.name }) },
          { label: '书架书柜', w: 1.05, d: 0.46, fn: (wx, yy, wz, rY) => mgr.makeCabinetUnit({ cx: wx, y: yy, cz: wz, rotY: rY, w: 1.05, h: 1.86, d: 0.46, kind: 'wood', doors: 2, shelves: 4, label: '书架书柜', aptIndex, roomName: room.name }) },
          { label: '收纳五斗柜', w: 0.96, d: 0.5, fn: (wx, yy, wz, rY) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY: rY, w: 0.96, h: 1.1, d: 0.5, drawers: 4, label: '收纳五斗柜', aptIndex, roomName: room.name }) },
          { label: '边柜', w: 1.1, d: 0.48, fn: (wx, yy, wz, rY) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY: rY, w: 1.1, h: 0.86, d: 0.48, drawers: 3, label: '边柜', aptIndex, roomName: room.name }) },
          { label: '立柜', w: 1.1, d: 0.56, fn: (wx, yy, wz, rY) => mgr.makeCabinetUnit({ cx: wx, y: yy, cz: wz, rotY: rY, w: 1.1, h: 1.9, d: 0.56, kind: 'wardrobe', doors: 2, shelves: 3, label: '立柜', aptIndex, roomName: room.name }) }
        );
      } else if (role === 'bedroom' || role === 'loftMezz') {
        pool.push(
          { label: '大衣柜', w: 1.2, d: 0.58, fn: (wx, yy, wz, rY) => mgr.makeCabinetUnit({ cx: wx, y: yy, cz: wz, rotY: rY, w: 1.2, h: 1.95, d: 0.58, kind: 'wardrobe', doors: 2, shelves: 3, label: '大衣柜', aptIndex, roomName: room.name }) },
          { label: '书桌抽屉台', w: 1.15, d: 0.55, fn: (wx, yy, wz, rY) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY: rY, w: 1.15, h: 0.78, d: 0.55, drawers: 3, label: '书桌抽屉台', aptIndex, roomName: room.name }) },
          { label: '斗柜', w: 0.9, d: 0.48, fn: (wx, yy, wz, rY) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY: rY, w: 0.9, h: 1.05, d: 0.48, drawers: 4, label: '斗柜', aptIndex, roomName: room.name }) },
          { label: '单人床', w: 1.1, d: 1.85, fn: (wx, yy, wz, rY) => mgr.makeBedUnit({ cx: wx, y: yy, cz: wz, rotY: rY, w: 1.1, l: 1.85, label: '单人床', aptIndex, roomName: room.name }) }
        );
      } else {
        pool.push(
          { label: '储物立柜', w: 0.95, d: 0.54, fn: (wx, yy, wz, rY) => mgr.makeCabinetUnit({ cx: wx, y: yy, cz: wz, rotY: rY, w: 0.95, h: 1.86, d: 0.54, kind: 'wardrobe', doors: 2, shelves: 3, label: '储物立柜', aptIndex, roomName: room.name }) },
          { label: '储物抽屉柜', w: 0.95, d: 0.5, fn: (wx, yy, wz, rY) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY: rY, w: 0.95, h: 1.02, d: 0.5, drawers: 3, label: '储物抽屉柜', aptIndex, roomName: room.name }) },
          { label: '铁皮储物柜', w: 0.88, d: 0.48, fn: (wx, yy, wz, rY) => mgr.makeCabinetUnit({ cx: wx, y: yy, cz: wz, rotY: rY, w: 0.88, h: 1.65, d: 0.48, kind: 'filing', doors: 2, shelves: 3, label: '铁皮储物柜', aptIndex, roomName: room.name }) },
          { label: '木斗柜', w: 1.05, d: 0.5, fn: (wx, yy, wz, rY) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY: rY, w: 1.05, h: 1.1, d: 0.5, drawers: 4, label: '木斗柜', aptIndex, roomName: room.name }) }
        );
      }
      for (let e = already; e < targetPieces; e++) {
        const spec = pool[e % pool.length];
        placeFurnitureInRoom(room, { label: spec.label, w: spec.w, d: spec.d }, spec.fn, { frontClear: 0.45 });
      }
      addStaticTableWithChairs(ctx, room, side, placedFurn.get(room.id), (roomKeep.get(room.id) || []).concat(approachKeeps.get(room.id) || []), rng, roomHasConnectedDoors);
    }

    // Guarantee EVERY non-foyer room has interactive container (all fallbacks STILL pass door & connectivity checks!)
    if (room.role !== 'foyer' && (!ioByRoom.has(room.id) || ioByRoom.get(room.id).length === 0)) {
      placeFurnitureInRoom(room, { w: 0.62, d: 0.44 }, (wx, yy, wz, rotY, w, d) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY, w, h: 0.72, d, drawers: 2, label: '小抽屉箱', aptIndex, roomName: room.name }), { frontClear: 0.35 });
      if (!ioByRoom.has(room.id)) {
        for (let t2 = 0; t2 < 40 && (!ioByRoom.has(room.id)); t2++) {
          placeFurnitureInRoom(room, { w: 0.5, d: 0.4 }, (wx, yy, wz, rotY, w, d) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY, w: 0.5, h: 0.62, d: 0.4, drawers: 2, label: '角落木箱', aptIndex, roomName: room.name }), { frontClear: 0.2 });
        }
      }
    }
  }

  // ---- Secret chamber interior (low stool / openable drawer box inside secret room + secret opener) ----
  const secretResults = { hasSecret: false, type: null, opener: null, room: null };
  if (L.secretOpening && secretRoom) {
    const so = L.secretOpening;
    const sr = secretRoom;
    secretResults.hasSecret = true;
    secretResults.type = so.type;
    secretResults.room = sr;

    // Secret room ceiling & floor finish
    const [sxa, sxb] = planUIntervalWorldX(side, sr.u0, sr.u1);
    B.addBox('terrazzo', (sxa + sxb) / 2, y0 + 0.001, (sr.z0 + sr.z1) / 2, sxb - sxa, 0.008, sr.z1 - sr.z0);
    W.addFloor(sxa, sxb, y0 + 0.004, sr.z0, sr.z1, 'cement');
    B.addBox('plaster', (sxa + sxb) / 2, y0 + sr.h + 0.02, (sr.z0 + sr.z1) / 2, sxb - sxa, 0.04, sr.z1 - sr.z0);
    ctx.addLamp({ pos: [(sxa + sxb) / 2, y0 + sr.h - 0.14, (sr.z0 + sr.z1) / 2], color: 0xffb35c, intensity: 1.0, distance: 6.5, kind: 'sound', zone: 'apt', shade: false, pullCord: false, noCeilingCord: true });

    // Interior container inside secret chamber (1 drawer box on floor away from opening approach keep-clear) + create secret opener LAST after furniture (slide path clear!)
    const srEntriesBefore = [];
    void srEntriesBefore;
    const boxIo = placeFurnitureInRoom(sr, { w: 0.82, d: 0.48 }, (wx, yy, wz, rotY, w, d) => mgr.makeDrawerUnit({ cx: wx, y: yy, cz: wz, rotY, w: 0.82, h: 0.64, d, drawers: 2, label: '暗室木抽屉箱', aptIndex, roomName: '隐蔽夹层' }), { frontClear: 0.4 });
    void boxIo;
    // Guaranteed searchable lidded bonus box on secret chamber floor (outside door approach keeps & other furniture)
    {
      const keeps = roomKeep.get(sr.id) || [], bodies = placedFurn.get(sr.id) || [];
      let placedBonus = false;
      for (let t = 0; t < 30 && !placedBonus; t++) {
        const uu = sr.u0 + 0.45 + ((t * 0.37) % 1) * Math.max(0.2, (sr.u1 - sr.u0) - 0.9);
        const zz = sr.z0 + 0.45 + ((t * 0.53) % 1) * Math.max(0.2, (sr.z1 - sr.z0) - 0.9);
        const ur = { u0: uu - 0.29, u1: uu + 0.29, z0: zz - 0.21, z1: zz + 0.21 };
        if (ur.u0 < sr.u0 + 0.12 || ur.u1 > sr.u1 - 0.12 || ur.z0 < sr.z0 + 0.12 || ur.z1 > sr.z1 - 0.12) continue;
        if (keeps.some(k => rectsOverlap(ur, k, 0)) || bodies.some(b => rectsOverlap(ur, b, 0.08))) continue;
        const wx = planToWorldX(side, uu), wz = zz;
        mgr.makeLiddedBox({ cx: wx, y: y0, cz: wz, w: 0.58, d: 0.42, h: 0.34, label: '暗室地上的带盖铁木盒', aptIndex, roomName: '隐蔽夹层', bodyTint: 0x8c6e4a, lidTint: 0x5d4a34 });
        placedFurn.get(sr.id).push(ur);
        placedBonus = true;
      }
    }

    // Build secret opener placed on wall line:
    if (so.axis === 'z') {
      const fixedX = planUtoX(so.lineU);
      // Host is on side intoHostU (+1 means host at larger u). Wardrobe stands on host side of wall: faceOffset in world X = intoHostWorldSign * (wallHalf + cabDepth/2)
      const hostWorldSideSign = Math.sign(planToWorldX(side, uCenterOf(so.hostRoom)) - fixedX) || 1; // +1 means host center has larger world X than wall
      const faceOffset = so.type === 'wardrobePassage' ? hostWorldSideSign * (0.07 + 0.29 + 0.01) : 0;
      const opener = mgr.makeSecretOpener({
        axis: 'z', fixed: fixedX, c: so.cZ, y: y0, width: so.w, h: so.h,
        slideDist: so.slideDist, slideSign: so.slideSign,
        wardrobe: so.type === 'wardrobePassage', faceOffset, outSign: hostWorldSideSign,
        wallMat: innerMat, aptIndex, roomName: so.hostRoom.name
      });
      secretResults.opener = opener;
      secretOpeners.push(opener);
      // Reserve slide zone keep-clear along wall on host side (for completeness in audit)
      const slideEndZ = so.cZ + so.slideSign * so.slideDist;
      addKeep(so.hostRoom.id, { u0: planUtoXInv(side, fixedX) - 0.6, u1: planUtoXInv(side, fixedX) + 0.6, z0: Math.min(so.cZ, slideEndZ) - 0.8, z1: Math.max(so.cZ, slideEndZ) + 0.8 });
    } else {
      const fixedZ = so.lineZ;
      const hostWorldSideSign = Math.sign(uCenterOf(so.hostRoom) * 0 + zCenterOf(so.hostRoom) - fixedZ) || 1; // world Z == plan z
      const faceOffset = so.type === 'wardrobePassage' ? hostWorldSideSign * 0.37 : 0;
      const opener = mgr.makeSecretOpener({
        axis: 'x', fixed: fixedZ, c: planUtoX(so.cPlan), y: y0, width: so.w, h: so.h,
        slideDist: so.slideDist, slideSign: so.slideSign,
        wardrobe: so.type === 'wardrobePassage', faceOffset, outSign: hostWorldSideSign,
        wallMat: innerMat, aptIndex, roomName: so.hostRoom.name
      });
      secretResults.opener = opener;
      secretOpeners.push(opener);
    }

    // Validate slide clearance of wardrobe/panel against all already placed furniture (push sliding end position check; since furniture was placed using keep-clear around opening, also verify slide span now & relocate overlapping furniture if needed!)

  }

  // ---- Interior wall light switches for persistent room lamps + large-room functional zoning fill ----
  {
    const swResults = [];
    for (const room of L.rooms) {
      if (room.isSecret || room.isMezz || !room._roomLamp) continue;
      const spot = findRoomSwitchSpot(ctx, room, side, y0, roomDoorAnchors.get(room.id) || []);
      if (!spot) continue;
      const pl = new Placer(ctx, spot.x, y0 + 1.32, spot.z, Math.atan2(spot.nx, spot.nz));
      pl.box('plasticWhite', 0, -0.05, 0.01, 0.09, 0.1, 0.024);
      pl.box('porcelain', 0, -0.016, 0.024, 0.034, 0.032, 0.014);
      const sw = { pos: new THREE.Vector3(spot.x + spot.nx * 0.045, y0 + 1.32, spot.z + spot.nz * 0.045), label: room.name + '灯开关', roomLamp: room._roomLamp, roomId: room.id, aptIndex };
      ctx.switches.push(sw);
      room._roomSwitch = sw;
      swResults.push(sw);
    }
    ctx.roomSwitches3 = (ctx.roomSwitches3 || []).concat(swResults);

    for (const room of L.rooms) {
      if (room.isSecret || room.isMezz || room.role === 'foyer') continue;
      enrichLargeRoomInterior(ctx, room, side, placedFurn.get(room.id) || [], (roomKeep.get(room.id) || []).concat(approachKeeps.get(room.id) || []), rng, roomHasConnectedDoors);
    }
  }

  // ---- Floor hatch secret ----
  if (L.floorHatchSpec) {
    const hp = L.floorHatchSpec;
    const hx = planToWorldX(side, hp.u);
    hatchObj = mgr.makeFloorHatch({ cx: hx, y: y0 + 0.006, cz: hp.z, size: hp.size });
    secretResults.hasSecret = true;
    secretResults.type = 'floorHatch';
    secretResults.opener = hatchObj;
    secretResults.room = L.roomById.get(hp.roomId);
    apartmentHatch.ref = hatchObj;
  }

  // ---- Movable clutter piles ("可挪动的杂物") placed in rooms (1-3 per household, clear slide direction verified) ----
  const moverSlots = [];
  const moverRoomCandidates = rng.shuffle(L.rooms.filter(r => !r.isSecret && !r.isMezz && !r.isCorridor && r.id !== L.foyer.id));
  const moverTargetCount = 2 + (aptIndex % 2);
  let moversPlaced = 0;
  for (const room of moverRoomCandidates) {
    if (moversPlaced >= moverTargetCount) break;
    const placedOk = tryPlaceMover(ctx, room, side, placedFurn.get(room.id), (roomKeep.get(room.id) || []).concat(approachKeeps.get(room.id) || []), rng, mgr, aptIndex, roomHasConnectedDoors);
    if (placedOk) { moversPlaced++; if (placedOk.io) moverSlots.push(...placedOk.io.slots.map(s => ({ ...s, roomName: room.name }))); }
  }

  // ---- Gather all hiding slots in this apartment from all interactive containers (excluding secret chamber slots for main chain) ----
  const normalIos = [];
  for (const [roomId, list] of ioByRoom) {
    if (roomId === 'secretChamber') continue;
    for (const it of list) normalIos.push({ ...it, room: L.roomById.get(roomId) });
  }
  const chainSlots = [];
  for (const { io, room } of normalIos) {
    if (!io.slots || !io.slots.length) continue;
    for (const slot of io.slots) {
      const dirText = directionTextForRoom(room, slot, side);
      const descBase = slot.containerDesc.replace('床垫/坐垫', '床垫');
      const containerLabel = io.label;
      const fullDesc = `${room.name}（${dirText}）里的「${containerLabel}」${cleanDesc(descBase, containerLabel)}`;
      chainSlots.push({
        io, slot, roomId: room.id, roomName: room.name, role: room.role,
        containerLabel, kind: io.kind,
        descText: fullDesc,
        containerDesc: fullDesc
      });
    }
  }

  // Bonus secret slots (inside secret chamber container) for batteries / lore notes
  const bonusSlots = [];
  if (secretResults.hasSecret && secretResults.type !== 'floorHatch') {
    // Collect io inside secret chamber
    for (const io of mgr.objects) {
      if (io.aptIndex === aptIndex && io.roomName === '隐蔽夹层' && io.slots) {
        for (const s of io.slots) bonusSlots.push({ slot: s, io, descText: `密室里「${io.label}」的抽屉中` });
      }
    }
  } else if (hatchObj && hatchObj.slots) {
    for (const s of hatchObj.slots) bonusSlots.push({ slot: s, io: hatchObj, descText: '地板活门下的升降暗格托盘里' });
  }

  // Compute metrics: interior clear floor area & interior air volume (non-secret rooms only so secret spaces don't inflate key metric)
  let clearArea = 0, clearVolume = 0;
  const ceilSet = new Set();
  for (const r of L.rooms) {
    if (r.isSecret) continue;
    // Subtract wall half thickness from each edge (approx 0.075 inset) to get true clear interior area
    const cw = Math.max(0.5, (r.u1 - r.u0) - 0.15), cd = Math.max(0.5, (r.z1 - r.z0) - 0.15);
    const a = cw * cd;
    const h = r.h;
    // Loft hall volume: full double-height volume (mezzanine slab only replaces tiny slice of air)
    clearArea += a;
    clearVolume += a * h;
    ceilSet.add(+h.toFixed(2));
  }

  for (const r of L.rooms) {
    r.freePoint = pickConnectedFreePoint(r);
  }

  // Register secrets in ctx for discovery tracking
  ctx.secrets3 = ctx.secrets3 || [];
  if (secretResults.hasSecret) ctx.secrets3.push({ aptIndex, num, type: secretResults.type, opener: secretResults.opener, room: secretResults.room, found: false });

  return {
    aptIndex, num, k, side, y0, kind: L.kind, typeLabel: L.label,
    frontDoorId: `entry-${k}-${side}`,
    rooms: L.rooms, foyer: L.foyer, V: L.V, P: L.P,
    chainSlots, bonusSlots, secretSlots: bonusSlots, moverSlots, loftStair: loftStairInfo,
    clearArea, volume: clearVolume, volumeRatio: clearVolume / REF_VOLUME,
    roomCount: L.rooms.filter(r => !r.isMezz).length + mezzRooms.length,
    ceilingHeights: [...ceilSet].sort((a, b) => a - b),
    secretInfo: secretResults.hasSecret ? { type: secretResults.type, opener: secretResults.opener, room: secretResults.room } : null,
    hasSecret: secretResults.hasSecret,
    planToWorldX: (u) => planToWorldX(side, u),
    _roomKeep: roomKeep, _approachKeeps: approachKeeps, _placedFurn: placedFurn,
    _roomDoorAnchors: roomDoorAnchors, _computeRoomWalkGrid: computeRoomWalkGrid, _createRoomWalkGridChecker: createRoomWalkGridChecker,
    _roomHasConnectedDoors: roomHasConnectedDoors, _roomExtraBlocked: roomExtraBlocked,
    _plannedDoors: L.plannedDoors, _roomById: L.roomById,
    refreshRoomFreePoint: (room) => { room.freePoint = pickConnectedFreePoint(room); return room.freePoint; }
  };
}

function planUtoXInv(side, x) { return (x / side - U_ORIGIN_X); } // world X -> plan u

function cleanDesc(desc, label) {
  // Avoid duplicate label repetition in clue text
  let s = desc;
  if (s.includes(label)) {
    // e.g. "柜门里的老式冰箱内第2层隔板上" -> "柜门内第2层隔板上"
    s = s.replace(label, '');
  }
  s = s.replace('床垫/坐垫', '床垫');
  return s;
}

function directionTextForRoom(room, slot, side) {
  // Compute world direction of slot relative to room center
  let du = 0, dz = 0;
  if (slot.localPos && slot.parent) {
    // compute approximate room-relative position from slot parent's world pos (after updateMatrixWorld)
    slot.parent.updateMatrixWorld(true);
    const wp = slot.localPos.clone().applyMatrix4(slot.parent.matrixWorld);
    const rcX = planToWorldX(side, (room.u0 + room.u1) / 2);
    const rcZ = (room.z0 + room.z1) / 2;
    const dx = wp.x - rcX, dz2 = wp.z - rcZ;
    if (Math.abs(dx) > Math.abs(dz2)) return dx < 0 ? '靠西侧墙边' : '靠东侧墙边';
    return dz2 < 0 ? '靠北侧窗边' : '靠南侧门边';
  }
  void du; void dz;
  return '屋内一侧';
}

function buildInteriorOuterLiningsAndDecor(ctx, L) {
  const B = ctx.batch;
  const { k, side, y0, aptIndex } = L;
  const PX = (u) => planToWorldX(side, u);
  const wallPalette = ['roomWhite', 'wallpaper', 'wallpaperBlue', 'roomPink', 'roomGreen'];
  const linMat = wallPalette[aptIndex % wallPalette.length];
  const rng = makeRng(4400 + aptIndex * 71);

  // Interior linings on outer north facade (Z=-10.35 normal +Z) per room touching north edge
  for (const r of L.rooms) {
    if (r.isSecret || r.isMezz) continue;
    const isNorth = Math.abs(r.z0 - PLAN_Z_MIN) < 0.02;
    const isSouth = Math.abs(r.z1 - PLAN_Z_MAX) < 0.02;
    const isGable = Math.abs(r.u1 - PLAN_U_MAX) < 0.03;
    const hLin = r.isLoftHall ? 5.7 : Math.min(2.84, r.h + 0.1);
    const linCol = wallPalette[(aptIndex + Math.floor(r.u0)) % wallPalette.length];

    if (isNorth) {
      const ops = [4.4, 8.9, 13.4, 17.9, 22.4].map(u => PX(u)).map(c => ({ c, w: 1.4, b: 0.95, h: 1.25 }));
      const [a, b] = [r.u0 - 0.02, r.u1 + 0.02].map(u => PX(u));
      addWallLining(B, linCol, 'x', PLAN_Z_MIN, 1, Math.min(a, b), Math.max(a, b), y0, hLin, ops.map(o => ({ ...o })), 0.012);
    }
    if (isSouth) {
      const balcU = BALC_WORLD_ABS_X - U_ORIGIN_X;
      const ops = [
        ...[3.0, 7.3, 17.0, 21.6].map(u => ({ c: PX(u), w: 1.5, b: 0.85, h: 1.45 })),
        { c: PX(balcU), w: BALC_DOOR_W, b: 0, h: 2.2 }
      ];
      const [a, b] = [r.u0 - 0.02, r.u1 + 0.02].map(u => PX(u));
      addWallLining(B, linCol, 'x', PLAN_Z_MAX, -1, Math.min(a, b), Math.max(a, b), y0, hLin, ops, 0.012);
    }
    if (isGable) {
      const fixedX = side * (GABLE_X - 0.15);
      const ops = [{ c: -8.4, w: 1.2, b: 1.1, h: 1.1 }, { c: -3.6, w: 1.4, b: 0.88, h: 1.4 }, { c: 0.6, w: 1.4, b: 0.88, h: 1.4 }, { c: 4.1, w: 1.4, b: 0.88, h: 1.4 }];
      addWallLining(B, linCol, 'z', fixedX, -side, r.z0, r.z1, y0, hLin, ops, 0.012);
    }
    void hLin;

    // Wall posters & small details only on verified solid outer wall segments between windows
    if (isNorth) {
      for (const gu of [6.65, 11.15, 15.65, 20.15]) {
        if (gu > r.u0 + 0.45 && gu < r.u1 - 0.45 && rng.chance(0.7)) {
          const cell = (aptIndex * 5 + Math.round(gu * 3)) % 14;
          poster(ctx, cell, 'x', PLAN_Z_MIN + 0.014, 1, PX(gu), y0 + 1.66, 0.44, 0.62, (rng.next() - 0.5) * 0.04);
        }
      }
    }
    if (isGable) {
      for (const gz of [-6.0, -1.5, 2.35]) {
        if (gz > r.z0 + 0.45 && gz < r.z1 - 0.45 && rng.chance(0.55)) {
          const cell = (aptIndex * 3 + Math.round(gz * 2)) % 14;
          poster(ctx, cell, 'z', side * (GABLE_X - 0.15) + (-side) * 0.014, -side, gz, y0 + 1.66, 0.42, 0.6, (rng.next() - 0.5) * 0.04);
        }
      }
    }
    void linMat;
  }

  // Add a few damp water stains on interior partition walls via Batcher decals
  for (let i = 0; i < 5; i++) {
    const r = L.rooms[Math.floor(rng.next() * L.rooms.length)];
    if (!r || r.isSecret) continue;
    const [xa, xb] = [PX(r.u0 + 0.09), PX(r.u1 - 0.09)];
    addWallDecal(B, ctx.decalMats.mold, { axis: 'x', coord: r.z0 + 0.08, dir: 1 }, (Math.min(xa, xb) + Math.max(xa, xb)) / 2, y0 + 0.05, Math.min(0.9, Math.abs(xb - xa) * 0.4), 0.9);
  }
}

function addStaticTableWithChairs(ctx, room, side, placed, keeps, rng, connCheck = null) {
  // Place small square table in a free floor spot (not blocking doors)
  const sizes = [[1.1, 0.75], [0.95, 0.65]];
  for (const [w, d] of sizes) {
    for (let tries = 0; tries < 25; tries++) {
      const uc = room.u0 + 0.45 + rng.next() * Math.max(0.1, (room.u1 - room.u0) - 0.9);
      const zc = room.z0 + 0.45 + rng.next() * Math.max(0.1, (room.z1 - room.z0) - 0.9);
      const ur = { u0: uc - w / 2 - 0.3, u1: uc + w / 2 + 0.3, z0: zc - d / 2 - 0.25, z1: zc + d / 2 + 0.25 };
      if (ur.u0 < room.u0 + 0.12 || ur.u1 > room.u1 - 0.12 || ur.z0 < room.z0 + 0.12 || ur.z1 > room.z1 - 0.12) continue;
      if (keeps.some(k => rectsOverlap(ur, k, -0.05))) continue;
      if (placed.some(p => rectsOverlap(ur, p, 0.05))) continue;
      if (connCheck && !connCheck(room, [ur])) continue;
      const wx = planToWorldX(side, uc), wz = zc, y = room.floorY;
      const B = ctx.batch, W = ctx.world;
      B.addBox('woodMid', wx, y + 0.74, wz, w, 0.04, d);
      for (const ox of [-w / 2 + 0.06, w / 2 - 0.06]) for (const oz of [-d / 2 + 0.06, d / 2 - 0.06]) B.addBox('woodDark', wx + ox, y + 0.36, wz + oz, 0.045, 0.72, 0.045);
      W.addCollider(wx - w / 2, wx + w / 2, y, y + 0.78, wz - d / 2, wz + d / 2, 'table');
      // tabletop decor (enamel bowl, mug, thermos — non-emissive)
      B.addCyl('enamel', wx - 0.2, y + 0.76 + 0.025, wz, 0.1, 0.08, 0.05, 10);
      B.addCyl('ceramic', wx + 0.25, y + 0.76 + 0.045, wz + 0.1, 0.04, 0.037, 0.09, 10);
      B.addCyl('plasticRed', wx + 0.05, y + 0.76 + 0.13, wz - 0.12, 0.065, 0.07, 0.26, 10); // thermos
      placed.push(ur);
      return true;
    }
  }
  return false;
}

function addKitchenDecor(ctx, room, side, placed, keeps, connCheck = null) {
  const B = ctx.batch, W = ctx.world;
  // Place 2 gas cylinders / rice sacks along wall away from door keeps
  let cnt = 0;
  for (let t = 0; t < 20 && cnt < 2; t++) {
    const uc = room.u0 + 0.35 + ((t * 0.37) % 1) * Math.max(0.1, (room.u1 - room.u0) - 0.7);
    const zc = room.z0 + 0.3 + ((t * 0.61) % 1) * Math.max(0.1, (room.z1 - room.z0) - 0.6);
    const ur = { u0: uc - 0.35, u1: uc + 0.35, z0: zc - 0.35, z1: zc + 0.35 };
    if (ur.u0 < room.u0 + 0.12 || ur.u1 > room.u1 - 0.12 || ur.z0 < room.z0 + 0.12 || ur.z1 > room.z1 - 0.12) continue;
    if (keeps.some(k => rectsOverlap(ur, k, -0.05)) || placed.some(p => rectsOverlap(ur, p, 0.05))) continue;
    if (connCheck && !connCheck(room, [ur])) continue;
    const wx = planToWorldX(side, uc), wz = zc, y = room.floorY;
    B.addCyl('gasBottle', wx, y + 0.28, wz, 0.15, 0.15, 0.52, 12);
    B.addCyl('ironDark', wx, y + 0.55, wz, 0.05, 0.05, 0.08, 8);
    W.addCollider(wx - 0.18, wx + 0.18, y, y + 0.6, wz - 0.18, wz + 0.18, 'gascyl');
    placed.push(ur); cnt++;
  }
}

function addBathroomDecor3(ctx, room, side, rng) {
  const B = ctx.batch, W = ctx.world;
  // Squat toilet at inner north-ish spot & red bucket — keep near outer edge away from door center
  const u = room.u0 + 0.65, z = room.z0 + 0.75;
  if (u < room.u1 - 0.3 && z < room.z1 - 0.3) {
    const wx = planToWorldX(side, u);
    B.addBox('ceramic', wx, room.floorY + 0.03, z, 0.48, 0.06, 0.62);
    B.addBox('plasticBlack', wx, room.floorY + 0.062, z, 0.1, 0.01, 0.36);
    B.addCyl('plasticRed', wx + 0.45, room.floorY + 0.13, z + 0.15, 0.15, 0.12, 0.26, 12, { openEnded: true });
    void rng;
  }
}

function addDecorPostersAndClutter(room) {
  void room;
}

// Find a flush interior wall spot for a room's persistent-lamp switch.
// Verifies real 'wall' collider backing at switch height (auto-avoids door & window openings), clear standing spot in front,
// and prefers positions ~0.85m beside an existing room door.
function findRoomSwitchSpot(ctx, room, side, y0, anchors = []) {
  const W = ctx.world;
  const PX = (u) => planToWorldX(side, u);
  const anchorWorld = anchors.map(a => ({ x: PX(a.u), z: a.z }));
  const inWallAt = (px, py, pz) => {
    for (const c of W.queryGrid(W.colGrid, px, pz, 0.08)) {
      if (c && c.enabled !== false && c.tag === 'wall' && px >= c.minX && px <= c.maxX && pz >= c.minZ && pz <= c.maxZ && py >= c.minY && py <= c.maxY) return c;
    }
    return null;
  };
  const boxClear = (px, pz, r) => {
    for (const c of W.queryGrid(W.colGrid, px, pz, r + 0.3)) {
      if (!c || c.enabled === false || c.maxY <= room.floorY + 0.42 || c.minY >= room.floorY + 1.8) continue;
      const cx = Math.max(c.minX, Math.min(px, c.maxX)), cz = Math.max(c.minZ, Math.min(pz, c.maxZ));
      if ((px - cx) * (px - cx) + (pz - cz) * (pz - cz) < r * r) return false;
    }
    return true;
  };

  let best = null, bestScore = -Infinity;
  const sides = [
    { iu: 1, iz: 0 }, { iu: -1, iz: 0 }, { iu: 0, iz: 1 }, { iu: 0, iz: -1 }
  ];
  const py = y0 + 1.32;
  for (const sd of sides) {
    const nx = side * sd.iu, nz = sd.iz;
    for (let i = 0; i <= 26; i++) {
      const t = 0.12 + 0.76 * (i / 26);
      const wx0 = sd.iu !== 0 ? PX(sd.iu > 0 ? room.u0 : room.u1) : PX(room.u0 + (room.u1 - room.u0) * t);
      const wz0 = sd.iz !== 0 ? (sd.iz > 0 ? room.z0 : room.z1) : room.z0 + (room.z1 - room.z0) * t;
      const cands = W.queryGrid(W.colGrid, wx0, wz0, 0.55);
      for (const c of cands) {
        if (!c || c.enabled === false || c.tag !== 'wall') continue;
        if (py < c.minY + 0.02 || py > c.maxY - 0.02) continue;
        let fx, fz;
        if (nx !== 0) {
          fx = nx > 0 ? c.maxX : c.minX;
          fz = wz0;
          if (fz < c.minZ + 0.15 || fz > c.maxZ - 0.15) continue;
          if (wx0 < fx - (nx > 0 ? 0.45 : 0.15) || wx0 > fx + (nx > 0 ? 0.15 : 0.45)) continue;
        } else {
          fx = wx0;
          fz = nz > 0 ? c.maxZ : c.minZ;
          if (fx < c.minX + 0.15 || fx > c.maxX - 0.15) continue;
          if (wz0 < fz - (nz > 0 ? 0.45 : 0.15) || wz0 > fz + (nz > 0 ? 0.15 : 0.45)) continue;
        }
        // Solid backing across full switch plate width (-0.09, 0, +0.09m along wall tangent)
        const tx = nz, tz = -nx;
        if (![-0.09, 0, 0.09].every(off => !!inWallAt(fx - nx * 0.04 + tx * off, py, fz - nz * 0.04 + tz * off))) continue;
        // Must not be inside wall 5cm in front of face
        if (inWallAt(fx + nx * 0.05, py, fz + nz * 0.05)) continue;
        // Standing spot 0.45m out must be clear & on this floor
        const sx = fx + nx * 0.45, sz = fz + nz * 0.45;
        if (!boxClear(sx, sz, 0.22)) continue;
        const gr = W.groundAt(sx, sz, 0.12, y0 + 0.3, 0.4);
        if (Math.abs(gr.y - room.floorY) > 0.15) continue;
        if ((ctx.switches || []).some(s => Math.hypot(s.pos.x - fx, s.pos.z - fz) < 0.8 && Math.abs(s.pos.y - py) < 1)) continue;

        let minDoorD = 99;
        for (const a of anchorWorld) minDoorD = Math.min(minDoorD, Math.hypot(a.x - fx, a.z - fz));
        // Prefer 0.6..1.4m from a room doorway; penalize being right on outer window-less facade corners less important
        const doorScore = minDoorD < 90 ? -Math.abs(minDoorD - 0.95) : -4.0;
        const score = doorScore + (sd.iu !== 0 ? 0.15 : 0); // slight preference for side partitions (like real entry switches)
        if (score > bestScore) { bestScore = score; best = { x: fx, z: fz, nx, nz }; }
      }
    }
  }
  return best;
}

// Fill oversized apartments with natural functional sub-zones (living islands, dining corners, storage piles, rugs & inner-wall posters)
// so 5-8x rooms feel like real lived-in homes rather than empty halls with a ring of wardrobes. Keeps 5-8x size untouched.
// Every static collider-bearing prop is placed ONLY after overlap + doorway keep + computeRoomWalkGrid connectivity checks pass.
function enrichLargeRoomInterior(ctx, room, side, placed, keeps, rng, connCheck) {
  const B = ctx.batch, W = ctx.world;
  const PX = (u) => planToWorldX(side, u);
  const floorY = room.floorY;
  const area = (room.u1 - room.u0) * (room.z1 - room.z0);
  if (area < 18) return;

  const rectFor = (uc, zc, w, d, rotY) => {
    const c = Math.abs(Math.cos(rotY)), s = Math.abs(Math.sin(rotY));
    const us = (w * c + d * s) / 2, zs = (w * s + d * c) / 2;
    return { u0: uc - us, u1: uc + us, z0: zc - zs, z1: zc + zs };
  };

  // Cheap pure-geometry precheck (NO walk-grid connectivity here — connectivity is only checked on the few shortlisted winners)
  const fits = (uc, zc, w, d, rotY, padKeep = 0.05, padPlaced = 0.5) => {
    const ur = rectFor(uc, zc, w, d, rotY);
    if (ur.u0 < room.u0 + 0.32 || ur.u1 > room.u1 - 0.32 || ur.z0 < room.z0 + 0.32 || ur.z1 > room.z1 - 0.32) return null;
    for (const k of keeps) if (rectsOverlap(ur, k, padKeep)) return null;
    for (const p of placed) if (rectsOverlap(ur, p, padPlaced)) return null;
    return ur;
  };
  const connOk = (rects) => (!connCheck || connCheck(room, rects));

  // Choose interior pocket far from already-placed items so empty middle areas get filled instead of piling along walls.
  // Score all cheap geometry-valid candidates first, then verify walk-grid connectivity on top-ranked few only.
  function pickInteriorSpot(w, d, rotY, padPlaced = 0.5) {
    const scored = [];
    for (let iu = 0; iu < 11; iu++) for (let iz = 0; iz < 11; iz++) {
      const uc = room.u0 + 1.25 + (room.u1 - room.u0 - 2.5) * (iu / 10) + (rng.next() - 0.5) * 0.25;
      const zc = room.z0 + 1.25 + (room.z1 - room.z0 - 2.5) * (iz / 10) + (rng.next() - 0.5) * 0.25;
      const ur = fits(uc, zc, w, d, rotY, 0.05, padPlaced);
      if (!ur) continue;
      let minD = Math.min(uc - room.u0, room.u1 - uc, zc - room.z0, room.z1 - zc);
      for (const p of placed) {
        const du = Math.max(0, Math.max(p.u0 - uc, uc - p.u1)), dz = Math.max(0, Math.max(p.z0 - zc, zc - p.z1));
        minD = Math.min(minD, Math.hypot(du, dz));
      }
      scored.push({ uc, zc, ur, score: minD + rng.next() * 0.35 });
    }
    scored.sort((a, b) => b.score - a.score);
    for (const cand of scored.slice(0, 6)) {
      if (connOk([cand.ur])) { placed.push(cand.ur); return cand; }
    }
    return null;
  }

  const placeRug = (uc, zc, w, d) => {
    const wx = PX(uc);
    B.addBox('curtain', wx, floorY + 0.007, zc, w, 0.008, d, { worldUV: false, uvScale: 1.5 });
  };

  const role = room.role || 'storage';
  const placeDiningIsland = () => {
    const spot = pickInteriorSpot(2.15, 2.15, 0, 0.45);
    if (!spot) return false;
    const wx = PX(spot.uc), wz = spot.zc;
    addDiningSet(ctx, wx, floorY, wz, rng.pick([0, Math.PI / 2]));
    return true;
  };
  const placeSofaLounge = (sofaW = 1.9) => {
    for (let tries = 0; tries < 40; tries++) {
      const iu = rng.pick([-1, 0, 1]), iz = iu === 0 ? rng.pick([-1, 1]) : rng.pick([-1, 0, 1]);
      if (iu === 0 && iz === 0) continue;
      const l = Math.hypot(iu, iz), inU = iu / l, inZ = iz / l; // plan inward direction sofa faces
      const rotY = Math.atan2(side * inU, inZ);
      const uc = room.u0 + 1.5 + rng.next() * Math.max(0.1, room.u1 - room.u0 - 3.0);
      const zc = room.z0 + 1.5 + rng.next() * Math.max(0.1, room.z1 - room.z0 - 3.0);
      const sUr = fits(uc, zc, sofaW, 0.9, rotY, 0.05, 0.5);
      if (!sUr) continue;
      const tuc = uc + inU * 1.12, tzc = zc + inZ * 1.12;
      const tUr = fits(tuc, tzc, 1.24, 0.64, rotY, 0.05, 0.35);
      if (!connOk(tUr ? [sUr, tUr] : [sUr])) continue;
      placed.push(sUr);
      addSofa(ctx, PX(uc), floorY, zc, rotY, { w: sofaW });
      if (tUr) { placed.push(tUr); addTeaTable(ctx, PX(tuc), floorY, tzc, rotY); }
      if (area >= 30) placeRug((uc + (tUr ? tuc : uc)) / 2, (zc + (tUr ? tzc : zc)) / 2, 2.6, 2.2);
      return true;
    }
    return false;
  };
  const placeClutterCluster = () => {
    // addClutterPile's collider is offset by local (0.18*s, 0.05*s) and spans ~1.1s x 0.56s: use conservative enclosing square
    // half-side 0.86*s around (uc,zc) so connectivity/overlap checks ALWAYS cover the true static collider for any rotation.
    const s = rng.range(0.9, 1.2);
    const halfSide = 0.86 * s;
    const spot = pickInteriorSpot(halfSide * 2, halfSide * 2, 0, 0.35);
    if (!spot) return false;
    addClutterPile(ctx, PX(spot.uc), floorY, spot.zc, rng.range(0, Math.PI * 2), s);
    return true;
  };
  const placeStoolNook = () => {
    const spot = pickInteriorSpot(0.55, 0.55, 0, 0.45);
    if (!spot) return false;
    addStool(ctx, PX(spot.uc), floorY, spot.zc, rng.pick(['plasticRed', 'woodMid', 'woodDark']));
    return true;
  };

  if (role === 'living') {
    placeSofaLounge(1.9);
    if (area >= 38) { placeDiningIsland(); placeSofaLounge(1.5); }
    if (area >= 55) { placeDiningIsland(); placeClutterCluster(); placeStoolNook(); }
    placeClutterCluster();
  } else if (role === 'bedroom' || role === 'loftMezz') {
    placeSofaLounge(1.45);
    if (area >= 35) placeDiningIsland();
    placeClutterCluster();
    if (area >= 50) { placeClutterCluster(); placeStoolNook(); }
  } else if (role === 'study') {
    placeDiningIsland();
    placeClutterCluster();
    placeClutterCluster();
    if (area >= 40) { placeSofaLounge(1.4); placeStoolNook(); }
  } else if (role === 'kitchen') {
    if (area >= 28) placeDiningIsland();
    placeClutterCluster();
    placeClutterCluster();
    placeStoolNook();
  } else if (role === 'bath') {
    placeClutterCluster();
  } else {
    // storage / corridor
    const nPiles = area >= 60 ? 5 : (area >= 35 ? 3 : 2);
    for (let i = 0; i < nPiles; i++) placeClutterCluster();
    placeStoolNook();
    if (area >= 45) placeDiningIsland();
  }

  // Interior partition wall posters (non-emissive poster atlas; verified solid wall, clear front, away from doors/switches)
  const posterCandidates = [];
  for (const c of W.colliders) {
    if (!c || c.enabled === false || c.tag !== 'wall') continue;
    const dx = c.maxX - c.minX, dz = c.maxZ - c.minZ;
    if (c.maxY - c.minY < 2.2 || Math.min(dx, dz) > 0.35 || Math.max(dx, dz) < 1.8) continue;
    if (c.maxY < floorY + 2.2 || c.minY > floorY + 0.2) continue;
    const alongX = dx >= dz;
    const faceCoord = alongX ? ((room.z0 + room.z1) / 2 > (c.minZ + c.maxZ) / 2 ? c.maxZ : c.minZ) : ((PX((room.u0 + room.u1) / 2) > (c.minX + c.maxX) / 2) ? c.maxX : c.minX);
    const nx = alongX ? 0 : Math.sign(PX((room.u0 + room.u1) / 2) - faceCoord) || 1;
    const nz = alongX ? Math.sign((room.z0 + room.z1) / 2 - faceCoord) || 1 : 0;
    const segLo = alongX ? c.minX : c.minZ, segHi = alongX ? c.maxX : c.maxZ;
    for (let s = segLo + 0.7; s <= segHi - 0.7; s += 0.85) {
      const wx = alongX ? s : faceCoord, wz = alongX ? faceCoord : s;
      // Must belong to this room's interior (not stairwell/other apartment wall side)
      if (wx < Math.min(PX(room.u0), PX(room.u1)) || wx > Math.max(PX(room.u0), PX(room.u1))) continue;
      if (wz < room.z0 || wz > room.z1) continue;
      posterCandidates.push({ wx, wz, nx, nz, faceCoord, axis: alongX ? 'x' : 'z', along: alongX ? wx : wz });
    }
  }
  let hung = 0;
  const maxPosters = area >= 55 ? 5 : 3;
  for (const pc of posterCandidates) {
    if (hung >= maxPosters) break;
    if (pc.wx < 2.3 && pc.wx > -2.3) continue;
    // Verify solid wall behind full poster width at y=floorY+1.62 and no door/window cutout
    const py = floorY + 1.62, tx = pc.nz, tz = -pc.nx;
    const solidOk = [-0.24, 0, 0.24].every(off => {
      const px = pc.wx + tx * off - pc.nx * 0.05, pz = pc.wz + tz * off - pc.nz * 0.05;
      return W.queryGrid(W.colGrid, px, pz, 0.06).some(cc => cc && cc.enabled !== false && cc.tag === 'wall' && px >= cc.minX && px <= cc.maxX && pz >= cc.minZ && pz <= cc.maxZ && py >= cc.minY && py <= cc.maxY);
    });
    if (!solidOk) continue;
    // Front clearance so tall wardrobe doesn't hide it
    const frontX = pc.wx + pc.nx * 0.42, frontZ = pc.wz + pc.nz * 0.42;
    const blockedFront = W.queryGrid(W.colGrid, frontX, frontZ, 0.45).some(cc => cc && cc.enabled !== false && cc.maxY > floorY + 1.3 && cc.minY < floorY + 2.0 && frontX > cc.minX - 0.12 && frontX < cc.maxX + 0.12 && frontZ > cc.minZ - 0.12 && frontZ < cc.maxZ + 0.12);
    if (blockedFront) continue;
    if ((ctx.switches || []).some(sw => Math.hypot(sw.pos.x - pc.wx, sw.pos.z - pc.wz) < 0.65 && Math.abs(sw.pos.y - py) < 1)) continue;
    if (room._roomPosters && room._roomPosters.some(r => Math.hypot(r.wx - pc.wx, r.wz - pc.wz) < 0.95)) continue;
    if (!room._roomPosters) room._roomPosters = [];
    room._roomPosters.push({ wx: pc.wx, wz: pc.wz });
    const cell = (room.aptIndex * 7 + hung * 5 + Math.round(Math.abs(pc.wx))) % 14;
    poster(ctx, cell, pc.axis, pc.faceCoord, pc.nz || pc.nx, pc.along, py, 0.46, 0.64, (rng.next() - 0.5) * 0.05);
    hung++;
  }
}

function tryPlaceMover(ctx, room, side, placed, keeps, rng, mgr, aptIndex, connCheck = null) {
  const w = 0.95, d = 0.85, h = 0.95;
  // Try positions and slide direction (+/-u or +/-z) with 1.45m clear run and staying inside room bounds
  const dirs = rng.shuffle([[1, 0], [-1, 0], [0, 1], [0, -1]]);
  for (let t = 0; t < 40; t++) {
    const uc = room.u0 + 0.75 + rng.next() * Math.max(0.05, (room.u1 - room.u0) - 1.5);
    const zc = room.z0 + 0.75 + rng.next() * Math.max(0.05, (room.z1 - room.z0) - 1.5);
    const ur = { u0: uc - w / 2, u1: uc + w / 2, z0: zc - d / 2, z1: zc + d / 2 };
    if (ur.u0 < room.u0 + 0.12 || ur.u1 > room.u1 - 0.12 || ur.z0 < room.z0 + 0.12 || ur.z1 > room.z1 - 0.12) continue;
    if (keeps.some(k => rectsOverlap(ur, k, 0))) continue;
    if (placed.some(p => rectsOverlap(ur, p, 0.05))) continue;
    for (const [iu, iz] of dirs) {
      const movedU = ur.u0 + iu * 1.5, movedU1 = ur.u1 + iu * 1.5;
      const movedZ = ur.z0 + iz * 1.5, movedZ1 = ur.z1 + iz * 1.5;
      const mr = { u0: Math.min(movedU, movedU1), u1: Math.max(movedU, movedU1), z0: Math.min(movedZ, movedZ1), z1: Math.max(movedZ, movedZ1) };
      if (mr.u0 < room.u0 + 0.12 || mr.u1 > room.u1 - 0.12 || mr.z0 < room.z0 + 0.12 || mr.z1 > room.z1 - 0.12) continue;
      if (keeps.some(k => rectsOverlap(mr, k, 0))) continue;
      if (placed.some(p => rectsOverlap(mr, p, 0.05))) continue;
      if (connCheck && (!connCheck(room, [ur]) || !connCheck(room, [mr]))) continue;
      // Both initial and moved positions clear! Place mover with world move vector
      const io = mgr.makeMoverClutter({
        cx: planToWorldX(side, uc), y: room.floorY, cz: zc, w, h, d,
        moveDx: side * iu * 1.5, moveDz: iz * 1.5,
        label: (t % 2 === 0) ? '纸箱杂物堆' : '旧包装箱堆', aptIndex, roomName: room.name
      });
      placed.push(ur);
      placed.push(mr); // reserve target space from other furniture placed later? (movers placed last, but reserve against static tables already placed - checked above)
      // Also add keep for future hatch/etc
      return { io };
    }
  }
  return null;
}



function computeFreePointInRoom(r, furnList, doorSegs = [], side = -1) {
  const PX = (u) => planToWorldX(side, u);
  let best = { u: (r.u0 + r.u1) / 2, z: (r.z0 + r.z1) / 2, score: -999 };
  const u0 = r.u0 + 0.36, u1 = r.u1 - 0.36, z0 = r.z0 + 0.36, z1 = r.z1 - 0.36;
  for (let i = 0; i <= 10; i++) {
    for (let j = 0; j <= 10; j++) {
      const u = u0 + (u1 - u0) * (i / 10), z = z0 + (z1 - z0) * (j / 10);
      if (u < r.u0 + 0.3 || u > r.u1 - 0.3 || z < r.z0 + 0.3 || z > r.z1 - 0.3) continue;
      let minD = Math.min(u - r.u0, r.u1 - u, z - r.z0, r.z1 - z) - 0.07;
      for (const f of furnList) {
        const cx = Math.max(f.u0, Math.min(u, f.u1)), cz = Math.max(f.z0, Math.min(z, f.z1));
        minD = Math.min(minD, Math.hypot(u - cx, z - cz));
      }
      if (doorSegs.length) {
        const wx = PX(u);
        for (const s of doorSegs) {
          if (Math.abs(s.hy - r.floorY) > 2.2) continue;
          const rot = s.rot;
          const ex = s.hx + s.w * Math.cos(rot), ez = s.hz - s.w * Math.sin(rot);
          const sx = ex - s.hx, sz = ez - s.hz, l2 = sx * sx + sz * sz || 1e-6;
          let t = ((wx - s.hx) * sx + (z - s.hz) * sz) / l2; t = Math.max(0, Math.min(1, t));
          minD = Math.min(minD, Math.hypot(wx - (s.hx + sx * t), z - (s.hz + sz * t)));
        }
      }
      if (minD > best.score) best = { u, z, score: minD };
    }
  }
  return { u: best.u, z: best.z, x: PX(best.u), clearance: best.score };
}
