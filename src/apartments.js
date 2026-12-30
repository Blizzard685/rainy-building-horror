import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildWall, addWallLining, addWallDecal, addAdSticker } from './builder.js';
import { placeDoorOnWall } from './doors.js';
import { buildWindowAssembly } from './openings.js';
import { addWallPlate, addFramedArt, addBed, addWardrobe, addSofa, addTeaTable, addCRT, addDiningSet, addFridge, addKitchenCounter, addBathroomProps, addPuddlePatch, addClutterPile, addPickleJar, addLeakBucket, addStool } from './props.js';
import { rr, ri, pick, rand } from './textures.js';
import { furnishHousehold, householdIdFor, addBalconyExtras } from './households.js';

export function dirRot(front) {
  switch (front) {
    case 'S': return 0;
    case 'N': return Math.PI;
    case 'E': return Math.PI / 2;
    case 'W': return -Math.PI / 2;
    default: return 0;
  }
}

const COUPLET_PAIRS = [
  ['天增岁月人增寿', '春满乾坤福满门', '万象更新'],
  ['一帆风顺年年好', '万事如意步步高', '吉星高照'],
  ['春回大地千山秀', '日照神州百业兴', '喜迎新春'],
  ['和顺一门有百福', '平安二字值千金', '家和万事兴'],
  ['年年顺景财源广', '岁岁平安福寿多', '五福临门'],
  ['丹凤呈祥龙献瑞', '红桃贺岁杏迎春', '福满人间']
];

// Per-apartment curated state (k = 0..5 floors, side -1 = West 01, +1 = East 02)
export function apartmentSpec(k, side) {
  const num = k === 0 ? (side < 0 ? '101' : '102') : `${k + 1}${side < 0 ? '01' : '02'}`;
  const key = `${k}-${side}`;
  const table = {
    '0--1': { state: 'open', openFrac: 1, locked: false, mat: 'doorRed', mood: 'warmDim', tv: false, bedLamp: true, fridgeAjar: false, kitchenOn: true },
    '0-1': { state: 'closed', openFrac: 0, locked: true, lockText: '［102室防盗门挂着铁链，里面电视声隐约可闻］', mat: 'doorBlue', mood: 'darkTV', tv: true, tvLoud: true, bedLamp: false, fridgeAjar: false, kitchenOn: false },
    '1--1': { state: 'open', openFrac: 0.48, locked: false, mat: 'doorGreen', mood: 'tvGlow', tv: true, tvLoud: true, bedLamp: false, fridgeAjar: false, kitchenOn: false },
    '1-1': { state: 'closed', openFrac: 0, locked: false, label: '202室防盗门（未上锁）', mat: 'doorBlue', mood: 'fridge', tv: false, bedLamp: false, fridgeAjar: true, kitchenOn: false },
    '2--1': { state: 'closed', openFrac: 0, locked: true, lockText: '［301室门内挂着防盗链，门上贴满了通下水道广告］', mat: 'doorRed', mood: 'dark', tv: false, bedLamp: false, fridgeAjar: false, kitchenOn: false },
    '2-1': { state: 'open', openFrac: 1, locked: false, mat: 'doorGreen', mood: 'warmMid', tv: false, bedLamp: true, fridgeAjar: false, kitchenOn: true },
    '3--1': { state: 'open', openFrac: 0.85, locked: false, mat: 'doorBlue', mood: 'stormOnly', tv: false, bedLamp: false, fridgeAjar: false, kitchenOn: false },
    '3-1': { state: 'closed', openFrac: 0, locked: true, lockText: '［402室门锁死了，门缝里渗出冷风］', mat: 'doorRed', mood: 'dark', tv: false, bedLamp: false, fridgeAjar: false, kitchenOn: false },
    '4--1': { state: 'closed', openFrac: 0, locked: false, label: '501室防盗门（可以推开）', mat: 'doorGreen', mood: 'warmMid', tv: false, bedLamp: true, fridgeAjar: false, kitchenOn: true },
    '4-1': { state: 'open', openFrac: 0.28, locked: false, label: '502室虚掩的房门', mat: 'doorRed', mood: 'dining', tv: false, bedLamp: true, fridgeAjar: false, kitchenOn: false },
    '5--1': { state: 'open', openFrac: 1, locked: false, mat: 'doorBlue', mood: 'atticLeak', tv: false, bedLamp: true, fridgeAjar: false, kitchenOn: false },
    '5-1': { state: 'closed', openFrac: 0, locked: true, lockText: '［602室铁门上贴着开锁小广告，推不开］', mat: 'doorGreen', mood: 'dark', tv: false, bedLamp: false, fridgeAjar: false, kitchenOn: false }
  };
  return { num, ...table[key], locked: false, lockText: '', label: `${num}室防盗门` };
}

// Build partition walls & doors & interiors for one apartment on floor k
export function buildApartment(ctx, k, side) {
  const spec = apartmentSpec(k, side);
  const y0 = k * 3.0;
  const B = ctx.batch, W = ctx.world, T = ctx.T;
  const M = (x) => side * x; // mirror west-plan X by side (-1 west gives negative X; for side=+1 pass negative? see below)

  // Use unified West-plan positive coordinates uX (negative values in [-10.35, -2.2]).
  // To make East exact mirror in world space: worldX = side < 0 ? x : -x.
  const X = (x) => (side < 0 ? x : -x);
  // Mirror front direction for prop placement when mirroring geometry in X:
  const F = (front) => {
    if (side < 0) return front;
    if (front === 'E') return 'W';
    if (front === 'W') return 'E';
    return front; // N and S unchanged in X-mirror? RotY mirror changes +Z facing? Only E/W flips; N/S symmetric props fine.
  };
  const FY = (rotY) => (side < 0 ? rotY : Math.PI - rotY); // exact rotation for mirrored placement when local Z kept

  // Interior room palette per apartment (varies by unit)
  const roomPlaster = pick(['plaster', 'plaster', 'plasterDamp']);
  const wallPaperMat = spec.mood === 'warmMid' || spec.mood === 'warmDim' ? (side < 0 ? 'wallpaper' : 'wallpaperBlue') : 'wallpaper';
  const innerWallMat = rand() < 0.5 ? wallPaperMat : roomPlaster;

  // ---- Interior partition walls (built in world X coordinates via X() endpoints) ----
  function wallZ(fixedX, zA, zB, openings = [], mat = innerWallMat, dado = false) {
    const a = X(fixedX);
    buildWall(ctx, {
      axis: 'z', fixed: a, a: zA, b: zB, y0, h: 2.86, thick: 0.14,
      mat, dadoMat: dado ? 'dado' : null, dadoH: 1.15, skirtMat: 'skirting',
      openings: openings.map(o => ({ ...o })), frameMat: 'woodFrame'
    });
  }
  function wallX(fixedZ, xA, xB, openings = [], mat = innerWallMat) {
    const a = Math.min(X(xA), X(xB)), b = Math.max(X(xA), X(xB));
    const mapped = openings.map(o => ({ ...o, c: side < 0 ? o.c : -o.c }));
    buildWall(ctx, {
      axis: 'x', fixed: fixedZ, a, b, y0, h: 2.86, thick: 0.14,
      mat, dadoMat: null, skirtMat: 'skirting',
      openings: mapped, frameMat: 'woodFrame'
    });
  }

  // Corridor west wall X = -3.5 (in plan), doors to study (-1.1) and living open doorway (1.5)
  wallZ(-3.5, -2.6, 2.4, [
    { c: -1.1, w: 0.8, b: 0, h: 2.02, frame: true },
    { c: 1.5, w: 0.9, b: 0, h: 2.1, frame: true, frameMat: 'woodFrame' }
  ], 'plaster', true);
  // Corridor south cap Z = 2.4
  wallX(2.4, -3.5, -2.1, [], 'plaster');
  // North horizontal partition Z = -2.6 (kitchen door to corridor at X=-2.85)
  wallX(-2.6, -10.35, -2.2, [
    { c: -2.85, w: 0.8, b: 0, h: 2.0, frame: true }
  ], 'plaster');
  // Middle horizontal partition Z = 0.6 (bed2/study vs master/living)
  wallX(0.6, -10.35, -3.5, [], innerWallMat);
  // West vertical rooms divider X = -6.8 (bath/kitchen, bed2/study, master/living doors)
  buildWall(ctx, {
    axis: 'z', fixed: X(-6.8), a: -5.85, b: -2.6, y0, h: 2.86, thick: 0.14,
    mat: 'plaster', skirtMat: 'skirting',
    openings: [{ c: -4.3, w: 0.78, b: 0, h: 1.98, frame: true }], frameMat: 'woodFrame'
  });
  buildWall(ctx, {
    axis: 'z', fixed: X(-6.8), a: -2.6, b: 0.6, y0, h: 2.86, thick: 0.14,
    mat: innerWallMat, skirtMat: 'skirting',
    openings: [{ c: -1.1, w: 0.78, b: 0, h: 2.0, frame: true }], frameMat: 'woodFrame'
  });
  buildWall(ctx, {
    axis: 'z', fixed: X(-6.8), a: 0.6, b: 5.85, y0, h: 2.86, thick: 0.14,
    mat: innerWallMat, skirtMat: 'skirting',
    openings: [{ c: 3.2, w: 0.88, b: 0, h: 2.05, frame: true }], frameMat: 'woodFrame'
  });

  // Tile linings inside kitchen (1.5m high greasy tile) and bathroom (1.7m high tiles)
  const xMinMax = (x0, x1) => [Math.min(X(x0), X(x1)), Math.max(X(x0), X(x1))];
  {
    const [ka0, ka1] = xMinMax(-6.73, -2.27);
    // kitchen south wall inner face Z = -2.67 (normal -Z)
    addWallLining(B, 'tileKitchen', 'x', -2.67, -1, ka0, ka1, y0, 1.5, [{ c: X(-2.85), w: 0.8, b: 0, h: 2.0 }], 0.012);
    // kitchen west partition face toward kitchen (normal toward X(-4.5))
    const kWestFaceX = X(-6.8) + (-side) * 0.07;
    addWallLining(B, 'tileKitchen', 'z', kWestFaceX, -side, -5.85, -2.67, y0, 1.5, [{ c: -4.3, w: 0.78, b: 0, h: 1.98 }], 0.012);
    // kitchen east stairwell wall above tile handled by unified stairwell-wall lining below
    // kitchen north exterior inner face with window cutout (tile up to 1.5m handled above, paint above)
    addWallLining(B, 'roomWhite', 'x', -5.85, 1, ...xMinMax(-6.73, -2.27), y0 + 1.5, 1.34, [
      { c: X(-4.5), w: 1.4, b: -0.55, h: 1.25 }
    ], 0.012);

    // Bathroom tile linings
    const bDoorOpen = [{ c: -4.3, w: 0.78, b: 0, h: 1.98 }];
    addWallLining(B, 'tileWall', 'z', X(-6.8) + side * 0.07, side, -5.85, -2.67, y0, 1.7, bDoorOpen, 0.012);
    addWallLining(B, 'tileWall', 'x', -2.67, -1, ...xMinMax(-10.35, -6.87), y0, 1.7, [], 0.012);
    addWallLining(B, 'tileWall', 'z', X(-10.35), -side, -5.85, -2.67, y0, 1.7, [{ c: -4.3, w: 1.0, b: 1.4, h: 0.8 }], 0.012);
    addWallLining(B, 'tileWall', 'x', -5.85, 1, ...xMinMax(-10.35, -6.87), y0, 2.34, [{ c: X(-8.6), w: 1.0, b: 1.35, h: 0.85 }], 0.012);
  }

  // Suspended PVC ceiling panels in kitchen & bath at y0 + 2.35 (with water stains & missing tile in bath)
  B.addBox('woodCeiling', X(-4.5), y0 + 2.36, -4.26, 4.4, 0.02, 3.12, { uvScale: 0.8 });
  B.addBox('woodCeiling', X(-8.6), y0 + 2.36, -4.26, 3.4, 0.02, 3.12, { uvScale: 0.8 });
  // grid strips of PVC ceiling
  for (let gx = -6.5; gx <= -2.4; gx += 0.6) B.addBox('plasticWhite', X(gx), y0 + 2.345, -4.26, 0.02, 0.015, 3.1);

  // Interior ceiling damp stains (top floor leaks much worse!)
  const stainMat = ctx.decalMats.stain;
  function ceilingStain(xPlan, z, w, d, yy = y0 + 2.83) {
    const x = X(xPlan);
    const pts = [[x - w / 2, yy, z - d / 2], [x - w / 2, yy, z + d / 2], [x + w / 2, yy, z + d / 2], [x + w / 2, yy, z - d / 2]];
    B.addQuad(stainMat, ...pts, [0, 0], [0, 1], [1, 1], [1, 0]);
  }
  ceilingStain(-2.8, -0.9, 1.3, 1.5);
  ceilingStain(-5.0, 2.2, 1.6, 1.3);
  ceilingStain(-8.5, 3.6, 1.4, 1.4);
  if (k >= 4 || spec.mood === 'atticLeak') {
    ceilingStain(-8.8, 4.5, 2.6, 2.2, y0 + 2.828);
    ceilingStain(-5.2, 3.6, 2.2, 1.8, y0 + 2.827);
  }
  // bathroom & kitchen leak decals on walls
  addWallDecal(B, ctx.decalMats.leak, { axis: 'z', coord: X(-10.35), dir: side < 0 ? 1 : -1 }, -4.0, y0 + 0.4, 0.7, 1.8);
  addWallDecal(B, ctx.decalMats.mold, { axis: 'z', coord: X(-10.35), dir: side < 0 ? 1 : -1 }, -5.2, y0 + 0.05, 0.9, 0.9);

  // ---- Interior floors & surface material overrides ----
  // Whole apartment base floor slab (add once per apartment)
  const slabMinX = Math.min(X(-10.5), X(-2.1)), slabMaxX = Math.max(X(-10.5), X(-2.1));
  B.addBox('concrete', (slabMinX + slabMaxX) / 2, y0 - 0.09, 0, slabMaxX - slabMinX, 0.16, 12.0, { uvScale: 0.5 });
  // finish floor layers with room-specific materials (thin overlays at y0 so each room has its own floor)
  function floorRect(mat, x0p, x1p, z0, z1, surf, yy = y0 + 0.004) {
    const xa = Math.min(X(x0p), X(x1p)), xb = Math.max(X(x0p), X(x1p));
    B.addBox(mat, (xa + xb) / 2, y0 - 0.003, (z0 + z1) / 2, xb - xa, 0.006, z1 - z0, { uvScale: 0.55, worldUV: false });
    W.addFloor(xa, xb, y0, z0, z1, surf);
  }
  floorRect('terrazzoWet', -3.43, -2.2, -2.53, 2.33, 'terrazzo'); // corridor terrazzo
  floorRect('tileKitchen', -6.73, -2.2, -5.85, -2.67, 'tile', y0 + 0.004);
  floorRect('bathFloor', -10.35, -6.87, -5.85, -2.67, 'tile', y0 + 0.005);
  floorRect('woodFloor', -6.73, -3.57, -2.53, 0.53, 'wood', y0 + 0.004); // study wood
  floorRect('bedroomFloor', -10.35, -6.87, -2.53, 0.53, 'wood', y0 + 0.004); // bed2 wood
  floorRect('bedroomFloor', -10.35, -6.87, 0.67, 5.85, 'wood', y0 + 0.004); // master wood
  floorRect('livingFloor', -6.73, -3.5, 0.67, 5.85, 'terrazzo', y0 + 0.005);
  floorRect('livingFloor', -3.5, -2.2, 2.47, 5.85, 'terrazzo', y0 + 0.005);
  W.addFloor(Math.min(X(-10.35), X(-2.2)), Math.max(X(-10.35), X(-2.2)), y0, -5.85, 5.85, 'terrazzo'); // base safety floor

  // Interior floor wet patches (tracked-in rain near door & windows)
  addPuddlePatch(ctx, X(-2.72), y0 + 0.012, 1.15, 0.85, 1.2, k * 1.7 + side);
  addPuddlePatch(ctx, X(-4.6), y0 + 0.012, -5.1, 1.1, 0.7, k * 2.3);
  if (k >= 4) addPuddlePatch(ctx, X(-8.8), y0 + 0.012, 4.5, 1.6, 1.3, k);

  // ---- Entry security door on stairwell wall X = -2.1 ----
  placeDoorOnWall(ctx, {
    id: `entry-${k}-${side}`,
    axis: 'z', fixed: X(-2.1), c: 1.1, w: 0.92, y: y0,
    hingeSide: 'start', swingDir: side < 0 ? 'W' : 'E', openMag: 1.5,
    initialFrac: spec.openFrac,
    matKey: spec.mat, locked: spec.locked, lockText: spec.lockText,
    label: spec.label || `${spec.num}室防盗门`, peephole: true,
    face: { axis: 'z', fixed: X(-2.0), sideDir: side < 0 ? 1 : -1 },
    uc: 1.1, roomNumber: spec.num,
    coupletPair: COUPLET_PAIRS[(k * 2 + (side > 0 ? 1 : 0)) % COUPLET_PAIRS.length],
    coupletSpan: 1.58, fade: rr(0.25, 0.75),
    fu: spec.locked || rand() < 0.5
  });

  // 12 distinct household interiors (walls/doors/ceilings kept intact; curated furniture & micro-details inside)
  const hId = householdIdFor(k, side);
  furnishHousehold(ctx, { k, side, y0, X, spec, hId });

  // Bathroom props (rewritten with colliders & doorway clearance)
  const bp = addBathroomProps(ctx, { minX: Math.min(X(-10.35), X(-6.87)), maxX: Math.max(X(-10.35), X(-6.87)), minZ: -5.85, maxZ: -2.67, y: y0 }, side);
  ctx.dripSources.push({ pos: bp.dripPos, rate: 0.65, splashY: bp.basinWaterY, type: 'basin', basin: true });

  // Balcony sliding door frame & glass + balcony geometry
  buildBalcony(ctx, k, side, X);
  addBalconyExtras(ctx, k, side, X, hId);

  // Balcony room point light very subtle moonlight bounce from city on balcony? handled globally
}

// Sliding aluminum balcony door (门联窗): opening width 1.7m centered X = -5.1 in plan, half-open
function buildBalcony(ctx, k, side, X) {
  const B = ctx.batch, W = ctx.world;
  const y0 = k * 3.0;
  // Balcony footprint in world X
  const bx0 = Math.min(X(-6.9), X(-3.4)), bx1 = Math.max(X(-6.9), X(-3.4));
  const bz0 = 6.0, bz1 = 7.55;
  const bcx = (bx0 + bx1) / 2, bcz = (bz0 + bz1) / 2;

  // Balcony slab
  B.addBox('concrete', bcx, y0 - 0.12, bcz, bx1 - bx0, 0.2, bz1 - bz0, { uvScale: 0.5 });
  B.addBox('concreteWet', bcx, y0 - 0.025, bcz, bx1 - bx0 - 0.16, 0.012, bz1 - bz0 - 0.16, { uvScale: 0.6 });
  W.addFloor(bx0 + 0.08, bx1 - 0.08, y0 - 0.02, bz0, bz1 - 0.06, 'tile');

  // Parapet lower wall (0.5m weathered cement render with moss base) + rusty upper bars to 1.08m
  const t = 0.12;
  B.addBox('concrete', bcx, y0 + 0.24, bz1 - t / 2, bx1 - bx0, 0.5, t);
  B.addBox('concrete', bcx, y0 + 0.08, bz1 - t / 2 - 0.002, bx1 - bx0, 0.14, t + 0.006);
  // side parapets
  for (const px of [bx0 + t / 2, bx1 - t / 2]) {
    B.addBox('concrete', px, y0 + 0.24, bcz, t, 0.5, bz1 - bz0);
  }
  // rust & damp streaks down balcony front concrete panel (exterior face)
  addWallDecal(B, ctx.decalMats.stain, { axis: 'z', coord: bz1 + 0.002, dir: 1 }, bcx + 0.5, y0 + 0.04, 2.2, 0.46);
  addWallDecal(B, ctx.decalMats.mold, { axis: 'z', coord: bz1 + 0.004, dir: 1 }, bcx - 0.6, y0 + 0.0, 1.6, 0.22);
  // top handrail pipe & vertical rusty bars
  const railTop = y0 + 1.08;
  B.addTube('rust', [bx0, railTop, bz1 - t / 2], [bx1, railTop, bz1 - t / 2], 0.022, 8);
  for (const px of [bx0 + t / 2, bx1 - t / 2]) {
    B.addTube('rust', [px, railTop, bz0], [px, railTop, bz1], 0.02, 8);
  }
  for (let x = bx0 + 0.08; x < bx1 - 0.04; x += 0.12) {
    B.addTube('rust', [x, y0 + 0.48, bz1 - t / 2], [x, railTop, bz1 - t / 2], 0.011, 5);
  }
  for (const px of [bx0 + t / 2, bx1 - t / 2]) {
    for (let z = bz0 + 0.08; z < bz1 - 0.05; z += 0.12) {
      B.addTube('rust', [px, y0 + 0.48, z], [px, railTop, z], 0.011, 5);
    }
  }

  const enclosed = (k % 3 === 1); // 2F & 5F balconies enclosed with old aluminum windows
  if (enclosed) {
    // aluminum glazing frame above parapet on all 3 sides up to y0 + 2.35, with one open sash
    const topG = y0 + 2.35;
    for (const zz of [bz1 - t / 2]) {
      B.addBox('aluBlue', bcx, topG, zz, bx1 - bx0, 0.05, 0.06);
      B.addBox('aluBlue', bcx, y0 + 0.52, zz, bx1 - bx0, 0.05, 0.06);
      for (let x = bx0; x <= bx1 + 0.01; x += (bx1 - bx0) / 4) {
        B.addBox('aluBlue', x, (y0 + 0.5 + topG) / 2, zz, 0.04, topG - y0 - 0.5, 0.05);
      }
      for (let seg = 0; seg < 4; seg++) {
        const sx0 = bx0 + seg * (bx1 - bx0) / 4 + 0.03, sx1 = sx0 + (bx1 - bx0) / 4 - 0.06;
        if (seg === 2 && side > 0) continue; // missing glass pane!
        B.addQuad('glass', [sx0, y0 + 0.54, zz], [sx1, y0 + 0.54, zz], [sx1, topG - 0.03, zz], [sx0, topG - 0.03, zz]);
        B.addQuad('glass', [sx1, y0 + 0.54, zz], [sx0, y0 + 0.54, zz], [sx0, topG - 0.03, zz], [sx1, topG - 0.03, zz]);
      }
    }
    for (const xx of [bx0 + t / 2, bx1 - t / 2]) {
      B.addBox('aluBlue', xx, topG, bcz, 0.06, 0.05, bz1 - bz0);
      B.addQuad('glass', [xx, y0 + 0.54, bz0], [xx, y0 + 0.54, bz1], [xx, topG, bz1], [xx, topG, bz0]);
      B.addQuad('glass', [xx, y0 + 0.54, bz1], [xx, y0 + 0.54, bz0], [xx, topG, bz0], [xx, topG, bz1]);
    }
  }

  // Colliders around balcony perimeter so player cannot fall off
  W.addCollider(bx0 - 0.05, bx0 + 0.14, y0 - 0.1, y0 + 1.35, bz0, bz1 + 0.05, 'balustrade');
  W.addCollider(bx1 - 0.14, bx1 + 0.05, y0 - 0.1, y0 + 1.35, bz0, bz1 + 0.05, 'balustrade');
  W.addCollider(bx0 - 0.05, bx1 + 0.05, y0 - 0.1, y0 + 1.35, bz1 - 0.16, bz1 + 0.08, 'balustrade');

  // Sliding balcony door opening: opening X span plan [-5.95, -4.25] (width 1.7m)
  // Two stacked aluminum sashes on left/outer side leaving 0.81m wide clear passage on plan X in [-5.06, -4.25]
  const fixedSpan = [X(-5.95), X(-5.15)];
  const slideSpan = [X(-5.86), X(-5.06)];
  for (const [s0, s1, trackZ] of [[fixedSpan[0], fixedSpan[1], 5.95], [slideSpan[0], slideSpan[1], 6.05]]) {
    const lo = Math.min(s0, s1), hi = Math.max(s0, s1);
    const wS = hi - lo, cxS = (lo + hi) / 2;
    B.addBox('aluBlue', cxS, y0 + 2.2, trackZ, wS, 0.045, 0.04);
    B.addBox('aluBlue', cxS, y0 + 0.025, trackZ, wS, 0.045, 0.04);
    for (const px of [lo + 0.022, hi - 0.022]) B.addBox('aluBlue', px, y0 + 1.11, trackZ, 0.045, 2.2, 0.04);
    B.addBox('glass', cxS, y0 + 1.11, trackZ, wS - 0.08, 2.12, 0.008, { uvScale: 0.4 });
    W.addCollider(lo, hi, y0, y0 + 2.2, trackZ - 0.035, trackZ + 0.035, 'glassdoor');
  }
  // Upper transom bar above balcony door (亮子)
  B.addBox('aluBlue', X(-5.1), y0 + 2.24, 6.0, 1.74, 0.05, 0.12);
  B.addBox('glass', X(-5.1), y0 + 2.25, 6.0, 1.62, 0.08, 0.01);

  // Drying poles (晾衣杆) jutting out over courtyard + hanging wet clothes
  const poleY = y0 + 2.25;
  for (const ox of [-0.95, 0.0, 0.95]) {
    const px = bcx + ox;
    B.addTube('ironGreen', [px, poleY - 0.2, bz0 + 0.1], [px, poleY, bz0 + 0.5], 0.01, 5);
    B.addTube(poleMat(k), [px, poleY, 6.25], [px, poleY, 8.5], 0.016, 8); // bamboo/metal pole sticking out!
  }
  // cross bamboo pole parallel to facade outside balcony railing
  B.addTube('woodLight', [bcx - 1.7, poleY + 0.01, 7.95], [bcx + 1.7, poleY + 0.01, 7.95], 0.018, 8);
  // clothes hangers + hanging wet garments
  const nClothes = enclosed ? 3 : ri(4, 7);
  for (let i = 0; i < nClothes; i++) {
    const hx = bcx - 1.3 + i * (2.6 / Math.max(nClothes - 1, 1)) + rr(-0.08, 0.08);
    const hz = 7.95;
    // wire hanger hook & triangle
    B.addTube('chrome', [hx, poleY, hz], [hx, poleY - 0.08, hz], 0.003, 4);
    B.addTube('chrome', [hx - 0.18, poleY - 0.2, hz], [hx, poleY - 0.08, hz], 0.003, 4);
    B.addTube('chrome', [hx + 0.18, poleY - 0.2, hz], [hx, poleY - 0.08, hz], 0.003, 4);
    const clothM = ctx.materials.cloths[i % ctx.materials.cloths.length];
    const cw = rr(0.38, 0.56), ch = rr(0.55, 0.95);
    ctx.batch.addCloth(clothM, hx, poleY - 0.2, hz, cw, ch, 0, { fold: 0.05, phase: i, curl: 0.04 });
    ctx.dripSources.push({ pos: [hx, poleY - 0.2 - ch, hz], rate: rr(0.25, 0.6), splashY: y0 - 0.02, type: 'cloth' });
  }
  // Indoor drying rack near balcony inside or on balcony on non-enclosed floors
  if (!enclosed) {
    // clothes line inside balcony ceiling
    B.addTube('ironDark', [bx0 + 0.2, y0 + 2.48, 6.85], [bx1 - 0.2, y0 + 2.48, 6.85], 0.004, 4);
    for (let i = 0; i < 2; i++) {
      const tx = bcx - 0.95 + i * 0.65; // shifted away from center door walkway
      ctx.batch.addCloth(ctx.materials.cloths[(i + k) % 4], tx, y0 + 2.47, 6.85, 0.42, 0.46, 0, { fold: 0.035 });
    }
  }

  // Balcony ceiling sound-activated lamp (dim warm bulb on damp ceiling — lights hanging wet clothes when triggered)
  ctx.addLamp({
    pos: [bcx + (side < 0 ? 0.8 : -0.8), y0 + 2.52, 6.65], color: 0xffb45e, intensity: 0.85, distance: 6.8,
    kind: 'sound', zone: 'stairwell', shade: false, pullCord: true, hangLen: 0.24, cord: true
  });

  // Balcony clutter: flower pots along parapet, basin catching rain, cardboard box, stool, mop
  for (let i = 0; i < 4; i++) {
    const px = bx0 + 0.35 + i * 0.82;
    B.addCyl('brick', px, y0 + 0.5, bz1 - 0.22, 0.11, 0.085, 0.18, 10);
    if (i % 2 === 0) {
      for (let l = 0; l < 5; l++) B.addBox('leaf', px + rr(-0.07, 0.07), y0 + 0.74, bz1 - 0.22 + rr(-0.06, 0.06), 0.12, 0.015, 0.05, { ry: rand() * 3, rz: rr(-0.7, 0.7) });
    }
  }
  // Blue plastic basin with rainwater on balcony floor
  B.addCyl('plasticBlue', bcx + 1.05, y0 - 0.02 + 0.07, 6.85, 0.22, 0.17, 0.14, 16, { openEnded: true });
  B.addCyl('plasticBlue', bcx + 1.05, y0 - 0.01, 6.85, 0.17, 0.17, 0.02, 14);
  B.addCyl('waterSurface', bcx + 1.05, y0 + 0.07, 6.85, 0.19, 0.19, 0.006, 16);
  W.addCollider(bcx + 0.8, bcx + 1.3, y0 - 0.02, y0 + 0.14, 6.6, 7.1, 'basin');
  addStool(ctx, bcx - 1.15, y0 - 0.02, 6.6, 'plasticRed');
  // wet cardboard box leaning in balcony corner
  B.addBox('cardboard', bcx - 1.3, y0 + 0.18, 7.15, 0.44, 0.4, 0.38, { ry: 0.2, rz: 0.06 });
  W.addCollider(bcx - 1.55, bcx - 1.05, y0 - 0.02, y0 + 0.4, 6.93, 7.37, 'balcbox');
  // broom leaning against wall
  B.addTube('woodLight', [bcx + 1.45, y0 + 0.15, 6.12], [bcx + 1.55, y0 + 1.25, 6.06], 0.014, 6);
  B.addBox('curtain', bcx + 1.45, y0 + 0.12, 6.12, 0.22, 0.22, 0.06, { rz: -0.1 });
}

function poleMat(k) { return k % 2 === 0 ? 'woodLight' : 'alu'; }

export function addStandingFan(ctx, x, y, z) {
  const B = ctx.batch;
  B.addCyl('plasticGreen', x, y, z, 0.24, 0.26, 0.05, 14);
  B.addTube('ironDark', [x, y + 0.05, z], [x, y + 1.12, z], 0.018, 8);
  B.addBox('plasticGreen', x, y + 1.12, z, 0.14, 0.16, 0.24);
  // proper wire fan cage: two torus rims + radial spokes + hub (visible from front & side)
  for (const zz of [z + 0.08, z + 0.17]) {
    const ringGeo = new THREE.TorusGeometry(0.205, 0.0055, 6, 28);
    ringGeo.translate(x, y + 1.15, zz);
    ctx.batch.addGeometry('chrome', ringGeo);
  }
  for (let s = 0; s < 12; s++) {
    const a = s * Math.PI / 6;
    B.addTube('chrome', [x + Math.cos(a) * 0.035, y + 1.15 + Math.sin(a) * 0.035, z + 0.18], [x + Math.cos(a) * 0.205, y + 1.15 + Math.sin(a) * 0.205, z + 0.17], 0.0025, 4);
  }
  B.addCyl('plasticGreen', x, y + 1.15, z + 0.19, 0.038, 0.045, 0.04, 12, { rx: Math.PI / 2 });
  ctx.world.addCollider(x - 0.24, x + 0.24, y, y + 1.3, z - 0.24, z + 0.24, 'fan');
  // rotating blades group (animated)
  const g = new THREE.Group();
  g.position.set(x, y + 1.15, z + 0.1);
  const bladeGeos = [];
  for (let i = 0; i < 3; i++) {
    const bg = new THREE.BoxGeometry(0.18, 0.075, 0.008);
    const a = i * (Math.PI * 2 / 3);
    bg.rotateZ(a + 0.3);
    bg.translate(Math.cos(a) * 0.09, Math.sin(a) * 0.09, 0);
    bladeGeos.push(bg);
  }
  const mergedBlades = mergeGeometries(bladeGeos, false);
  for (const bg of bladeGeos) bg.dispose();
  const bladeMesh = new THREE.Mesh(mergedBlades, ctx.materials.plasticGreen);
  bladeMesh.castShadow = false;
  g.add(bladeMesh);
  ctx.scene.add(g);
  (ctx.reflectSkip || (ctx.reflectSkip = [])).push(g);
  ctx.animFans.push({ group: g, axis: 'z', speed: 7.5, oscillate: true, baseRotY: 0 });
}

export function addCeilingFan(ctx, x, y, z, phase = 0) {
  const B = ctx.batch;
  B.addCyl('ironGreen', x, y - 0.06, z, 0.035, 0.035, 0.14, 8);
  B.addCyl('ironGreen', x, y - 0.22, z, 0.12, 0.08, 0.1, 12);
  const g = new THREE.Group();
  g.position.set(x, y - 0.22, z);
  const bGeos = [];
  for (let i = 0; i < 3; i++) {
    const bg = new THREE.BoxGeometry(0.62, 0.012, 0.13);
    const a = phase + i * (Math.PI * 2 / 3);
    bg.rotateY(-a);
    bg.translate(Math.cos(a) * 0.34, 0, Math.sin(a) * 0.34);
    bGeos.push(bg.toNonIndexed());
  }
  const mg = mergeGeometries(bGeos, false);
  for (const bg of bGeos) bg.dispose();
  const bm = new THREE.Mesh(mg, ctx.materials.ironGreen);
  bm.castShadow = true;
  g.add(bm);
  ctx.scene.add(g);
  (ctx.reflectSkip || (ctx.reflectSkip = [])).push(g);
  ctx.animFans.push({ group: g, axis: 'y', speed: 1.4 + (phase % 3) * 0.3 });
}

export function addWallClock(ctx, axis, fixed, sideDir, u, yCenter, phase = 0) {
  const B = ctx.batch;
  const x = axis === 'z' ? fixed + sideDir * 0.04 : u;
  const z = axis === 'z' ? u : fixed + sideDir * 0.04;
  // round clock body
  B.addCyl('plasticBlack', x, yCenter, z, 0.21, 0.21, 0.05, 24, { rx: axis === 'z' ? 0 : Math.PI / 2, rz: axis === 'z' ? Math.PI / 2 : 0 });
  const faceGeo = new THREE.CircleGeometry(0.19, 24);
  const face = new THREE.Mesh(faceGeo, ctx.materials.clockFaceMat);
  face.position.set(x, yCenter, z);
  if (axis === 'z') face.rotation.y = sideDir > 0 ? Math.PI / 2 : -Math.PI / 2;
  else face.rotation.y = sideDir > 0 ? 0 : Math.PI;
  face.position.x += axis === 'z' ? sideDir * 0.027 : 0;
  face.position.z += axis === 'x' ? sideDir * 0.027 : 0;
  ctx.scene.add(face);
  // hour/min hands static at ~2:47 AM, second hand ticking!
  const hands = new THREE.Group();
  hands.position.set(x + (axis === 'z' ? sideDir * 0.031 : 0), yCenter, z + (axis === 'x' ? sideDir * 0.031 : 0));
  hands.rotation.copy(face.rotation);
  const hr = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.095, 0.004), ctx.materials.plasticBlack);
  hr.position.y = 0.04; hr.rotation.z = -0.15;
  hr.geometry.translate(0, 0, 0);
  const hrPivot = new THREE.Group();
  hrPivot.add(hr); hrPivot.rotation.z = -((2.8 / 12) * Math.PI * 2);
  const minPivot = new THREE.Group();
  const mn = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.145, 0.004), ctx.materials.plasticBlack);
  mn.position.y = 0.065; minPivot.add(mn); minPivot.rotation.z = -((47 / 60) * Math.PI * 2);
  const secPivot = new THREE.Group();
  const sc = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.16, 0.004), ctx.materials.plasticRed);
  sc.position.y = 0.06; secPivot.add(sc);
  hands.add(hrPivot, minPivot, secPivot);
  ctx.scene.add(hands);
  ctx.clocks.push({ secPivot, phase, pos: new THREE.Vector3(x, yCenter, z) });
}
