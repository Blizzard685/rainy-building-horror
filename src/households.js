import { rr, ri, pick, rand } from './textures.js';
// 12 distinct household interior designs with granular tabletop, wall & floor details.
// Authored in West-plan coordinates (u in [-10.35,-2.2]) and mirrored cleanly to East via MP.
import {
  addBed, addWardrobe, addSofa, addTeaTable, addCRT, addFridge, addKitchenCounter, addStool, addPuddlePatch, addLeakBucket
} from './props.js';
import { placeDoorOnWall } from './doors.js';
import * as THREE from 'three';
import {
  MP, poster, heightChart, wallGhostRect, wallSockets,
  bookshelfFull, mug, ashtrayButts, medicineBottles, glassesOnTable, photoFrameTable, radioVintage,
  instantNoodles, beerBottlesFloor, foamBoxes, booksStack, yarnBasket, computerDeskSet, mahjongTable,
  babyCrib, bunkBed, ironBed, woodArmchair, eightTable, tallFilingCabinet, workbenchVise, flowerRack,
  fishTankSquare, coalStovePipe, deliveryBoxes, tiffinCarrier, riceCooker, pressureCooker, circuitTable,
  stackedAppliances, bambooRecliner, waterBottleJug, suitcaseOnFloor, labeledBoxes, newspaperBundles,
  bicycleTires, toolTable, erhuOnWall, floorScatterSmall, birdCage
} from './details.js';

export function householdIdFor(k, side) {
  return k * 2 + (side < 0 ? 0 : 1); // 101,102,201,202,301,302,401,402,501,502,601,602
}

function soundLamp(ctx, x, y, z, intensity = 0.95, distance = 6.8, opts = {}) {
  ctx.addLamp({ pos: [x, y, z], color: opts.color || 0xffb35c, intensity, distance, kind: 'sound', zone: opts.zone || 'apt', shade: !!opts.shade, pullCord: opts.pullCord !== false, hangLen: 0.22 });
}

// Small safe-zone furniture helpers used across households
function smallKitchenTable(mp, u, y, z) {
  mp.box('woodMid', u, y + 0.73, z, 0.84, 0.04, 0.84);
  for (const ox of [-0.35, 0.35]) for (const oz of [-0.35, 0.35]) mp.box('woodDark', u + ox, y, z + oz, 0.04, 0.7, 0.04);
  mp.coll(u, y, z, 0.84, 0.77, 0.84, 'ktable');
  mp.cyl('enamel', u - 0.12, y + 0.75, z + 0.08, 0.1, 0.09, 0.055, 12);
  mug(mp, u + 0.2, y + 0.75, z - 0.16);
}
function kettleOnCounter(mp, u, y, z) {
  mp.cyl('alu', u, y, z, 0.095, 0.12, 0.16, 12);
  mp.tube('alu', u + 0.09, y + 0.08, z, u + 0.17, y + 0.17, z, 0.012, 6);
  mp.tube('plasticBlack', u - 0.08, y + 0.14, z, u + 0.08, y + 0.21, z, 0.01, 6);
}
function simpleDesk(mp, u, y, z, w = 1.0, d = 0.5) {
  mp.box('woodMid', u, y + 0.74, z, w, 0.04, d);
  for (const ox of [-w / 2 + 0.06, w / 2 - 0.06]) for (const oz of [-d / 2 + 0.05, d / 2 - 0.05]) mp.box('woodDark', u + ox, y, z + oz, 0.04, 0.74, 0.04);
  mp.coll(u, y, z, w, 0.78, d, 'desk');
}

export function furnishHousehold(ctx, { k, side, y0, X, spec, hId }) {
  const B = ctx.batch, W = ctx.world;
  const mp = new MP(ctx, side);
  const yr = (v) => y0 + v;

  const postZ = (planWallU, sideInPlan, zPos, cell, yOff, w, h, tilt = 0) => {
    poster(ctx, cell, 'z', mp.X(planWallU), side < 0 ? sideInPlan : -sideInPlan, zPos, yr(yOff), w, h, tilt);
  };
  const postX = (planZ, sideInZ, planU, cell, yOff, w, h, tilt = 0) => {
    poster(ctx, cell, 'x', planZ, sideInZ, mp.X(planU), yr(yOff), w, h, tilt);
  };
  const hcZ = (planWallU, sideInPlan, zPos) => heightChart(ctx, 'z', mp.X(planWallU), side < 0 ? sideInPlan : -sideInPlan, zPos, y0 + 0.55);
  const sockZ = (planWallU, sideInPlan, zPos, yOff) => wallSockets(ctx, 'z', mp.X(planWallU), side < 0 ? sideInPlan : -sideInPlan, zPos, yr(yOff));
  const sockX = (planZ, sideInZ, planU, yOff) => wallSockets(ctx, 'x', planZ, sideInZ, mp.X(planU), yr(yOff));
  const ghostZ = (planWallU, sideInPlan, zPos, yOff, w, h) => wallGhostRect(ctx, 'z', mp.X(planWallU), side < 0 ? sideInPlan : -sideInPlan, zPos, yr(yOff), w, h);

  // Room ceiling SOUND lamps (all default OFF; only lit briefly by player sound/passing)
  soundLamp(ctx, mp.X(-2.82), yr(2.54), -0.2, 0.85, 6.0, { shade: true });
  soundLamp(ctx, mp.X(-4.4), yr(2.2), -3.7, 0.95, 6.5, { pullCord: false, hangLen: 0.08 });
  soundLamp(ctx, mp.X(-8.4), yr(2.2), -4.15, 0.8, 5.5, { pullCord: false, hangLen: 0.08 });
  soundLamp(ctx, mp.X(-5.0), yr(2.54), -0.9, 0.85, 5.8);
  soundLamp(ctx, mp.X(-8.5), yr(2.54), -1.2, 0.85, 6.0);
  soundLamp(ctx, mp.X(-8.3), yr(2.54), 2.9, 1.0, 7.0, { shade: true });
  soundLamp(ctx, mp.X(-3.05), yr(2.5), 3.85, 1.1, 7.2, { shade: true });

  // Entry corridor baseline fixtures (positions verified clear by walk tests)
  B.addBox('curtain', mp.X(-2.75), y0 + 0.013, 1.18, 0.72, 0.012, 0.48);
  B.addBox('woodMid', mp.X(-2.85), y0 + 0.43, 2.16, 0.78, 0.86, 0.32);
  B.addBox('woodDark', mp.X(-2.85), y0 + 0.88, 2.16, 0.82, 0.04, 0.35);
  W.addCollider(Math.min(mp.X(-3.26), mp.X(-2.44)), Math.max(mp.X(-3.26), mp.X(-2.44)), y0, y0 + 0.9, 1.98, 2.34, 'shoecab');
  B.addCloth('rainPoncho', mp.X(-2.36), yr(1.75), 2.31, 0.5, 1.12, 0, { fold: 0.05, curl: 0.02 });
  const corFaceDir = side < 0 ? -1 : 1;
  const mx = X(-2.2) + corFaceDir * 0.09;
  B.addBox('ironGreen', mx, y0 + 1.42, -0.55, 0.17, 0.56, 0.68);
  for (let m = 0; m < 3; m++) B.addCyl('glassFrost', mx + corFaceDir * 0.088, y0 + 1.48, -0.76 + m * 0.21, 0.065, 0.065, 0.02, 12, { rz: Math.PI / 2 });
  B.addBox('ledRed', mx + corFaceDir * 0.09, y0 + 1.25, -0.4, 0.012, 0.015, 0.015);
  for (const oz of [-0.72, -0.55, -0.38]) B.addTube('pipeGalv', [mx, y0 + 1.7, oz], [mx, y0 + 2.84, oz], 0.012, 6);
  W.addCollider(Math.min(mx - 0.1, mx + 0.1), Math.max(mx - 0.1, mx + 0.1), y0 + 1.1, y0 + 1.72, -0.92, -0.18, 'meter');
  B.addBox('plasticWhite', mp.X(-2.2) + corFaceDir * 0.075, y0 + 1.32, 0.42, 0.03, 0.09, 0.09);
  B.addBox('porcelain', mp.X(-2.2) + corFaceDir * 0.092, y0 + 1.32, 0.42, 0.012, 0.04, 0.04);
  ctx.switches.push({ pos: new THREE.Vector3(mp.X(-2.2) + corFaceDir * 0.085, y0 + 1.32, 0.42), label: '室内声控灯开关' });

  // Kitchen counter + fridge shared plumbing/appliance shells
  const kc = addKitchenCounter(ctx, mp.X(-4.55), y0, -5.56, 0, { len: 2.8, gasBottle: true });
  ctx.dripSources.push({ pos: kc.dripPos, rate: 0.85, splashY: kc.basinY, type: 'faucet', basin: true });
  addFridge(ctx, mp.X(-2.56), y0, -4.85, mp.rot('W'), { ajar: spec.fridgeAjar });
  B.addBox('ironDark', mp.X(-5.65), yr(1.85), -5.81, 0.42, 0.42, 0.08);
  B.addCyl('rust', mp.X(-5.65), yr(1.85), -5.76, 0.16, 0.16, 0.03, 12, { rx: Math.PI / 2 });

  // Interior wooden room doors (fully open inside rooms so passage is never narrowed by leaves)
  placeInteriorDoors(ctx, k, side, y0, X);

  // Household furniture & detail curation
  const w = { postZ, postX, hcZ, sockX, sockZ, ghostZ };
  [decorate101, decorate102, decorate201, decorate202, decorate301, decorate302,
   decorate401, decorate402, decorate501, decorate502, decorate601, decorate602][hId](ctx, mp, y0, w);

  addBathroomFloorExtras(ctx, mp, y0, hId);
  // Wet tracked-in rain puddles near entry
  addWetPatch(ctx, mp.X(-2.72), y0 + 0.011, 1.15, 0.8, 1.1, hId * 1.7);
  addWetPatch(ctx, mp.X(-4.6), y0 + 0.011, -5.1, 0.95, 0.6, hId * 2.3 + 1);
}

function addWetPatch(ctx, x, y, z, w, d, seed) { addPuddlePatch(ctx, x, y, z, w, d, seed); }

function placeInteriorDoors(ctx, k, side, y0, X) {
  placeDoorOnWall(ctx, {
    id: `kd-${k}-${side}`, axis: 'x', fixed: -2.6, c: X(-2.85), w: 0.8, y: y0,
    hingeSide: side < 0 ? 'end' : 'start', swingDir: 'N', initialFrac: 1.0, matKey: 'doorWood', label: '厨房木门'
  });
  placeDoorOnWall(ctx, {
    id: `sd-${k}-${side}`, axis: 'z', fixed: X(-3.5), c: -1.1, w: 0.8, y: y0,
    hingeSide: 'end', swingDir: side < 0 ? 'W' : 'E', initialFrac: 1.0, matKey: 'doorWood', label: '书房木门'
  });
  placeDoorOnWall(ctx, {
    id: `bd-${k}-${side}`, axis: 'z', fixed: X(-6.8), c: -4.3, w: 0.78, y: y0,
    hingeSide: 'start', swingDir: side < 0 ? 'W' : 'E', initialFrac: 1.0, matKey: 'doorWood', label: '卫生间木门'
  });
  placeDoorOnWall(ctx, {
    id: `sbd-${k}-${side}`, axis: 'z', fixed: X(-6.8), c: -1.1, w: 0.78, y: y0,
    hingeSide: 'start', swingDir: side < 0 ? 'W' : 'E', initialFrac: 1.0, matKey: 'doorWood', label: '次卧木门'
  });
  placeDoorOnWall(ctx, {
    id: `md-${k}-${side}`, axis: 'z', fixed: X(-6.8), c: 3.2, w: 0.88, y: y0,
    hingeSide: 'end', swingDir: side < 0 ? 'W' : 'E', initialFrac: 1.0, matKey: 'doorWood', label: '主卧木门'
  });
}

function addBathroomFloorExtras(ctx, mp, y0, hId) {
  const u = -9.85, z = -3.35;
  if (hId === 1) {
    mp.box('plasticBlue', u + 0.45, y0, z, 0.95, 0.26, 0.56);
    mp.box('waterSurface', u + 0.45, y0 + 0.21, z, 0.85, 0.01, 0.48);
    mp.box('plasticYellow', u + 0.45, y0 + 0.22, z, 0.07, 0.05, 0.08);
    mp.box('plasticYellow', u + 0.45, y0 + 0.27, z + 0.02, 0.04, 0.04, 0.04);
    mp.coll(u + 0.45, y0, z, 0.95, 0.28, 0.56, 'bathtub');
  } else if (hId % 3 === 0) {
    mp.cyl('enamel', u, y0, z, 0.21, 0.15, 0.12, 14, { openEnded: true });
    mp.cyl('waterSurface', u, y0 + 0.08, z, 0.18, 0.18, 0.008, 14);
  } else if (hId % 3 === 1) {
    mp.cyl('plasticRed', u, y0, z, 0.2, 0.15, 0.1, 14, { openEnded: true });
    mp.cyl('plasticBlue', u, y0 + 0.07, z, 0.19, 0.14, 0.1, 14, { openEnded: true });
    mp.box('plasticYellow', u + 0.38, y0, z - 0.12, 0.17, 0.24, 0.14);
  } else {
    mp.cyl('plasticGreen', u, y0, z, 0.17, 0.13, 0.28, 12, { openEnded: true });
    mp.tube('woodLight', u + 0.06, y0 + 0.1, z, u + 0.1, y0 + 1.4, z - 0.22, 0.012, 5);
  }
  // Extra cleaning items by north-west wall
  mp.box('plasticWhite', -10.05, y0, -5.35, 0.26, 0.22, 0.24);
}

// Kitchen shared safe layout helper (table at u=-5.0, z=-4.0, leaving path z=-3.15 clear)
function kitchenBase(mp, y0, counterExtras = 'jars') {
  smallKitchenTable(mp, -5.0, y0, -4.0);
  if (counterExtras === 'jars') {
    kettleOnCounter(mp, -5.74, y0 + 0.84, -5.52);
    pressureCooker(mp, -3.32, y0 + 0.84, -5.48);
    mp.cyl('glass', -4.64, y0 + 0.84, -5.7, 0.038, 0.038, 0.11, 10);
    mp.cyl('plasticRed', -4.55, y0 + 0.84, -5.7, 0.034, 0.034, 0.1, 10);
  }
}

// ---------------- 101 老教师之家 ----------------
function decorate101(ctx, mp, y0, w) {
  const { postZ, postX, hcZ, sockX, sockZ, ghostZ } = w, yr = (v) => y0 + v;
  postZ(-3.43, 1, -0.32, 0, 1.62, 0.42, 1.1, 0.015); // 宁静致远 书法卷轴
  postZ(-3.43, 1, -2.06, 14, 1.55, 0.32, 0.44, -0.02);
  postX(2.33, -1, -3.05, 15, 1.56, 0.28, 0.38, -0.02);

  // Living: TV + bookshelves on north wall + tea table with books & glasses + sofa
  addCRT(ctx, mp.X(-2.88), y0, 2.77, mp.rot('S'), false);
  bookshelfFull(mp, -6.1, y0, 0.92, 'S', 0.95);
  bookshelfFull(mp, -4.95, y0, 0.92, 'S', 0.95);
  // Tea/reading table at u=-5.35,z=1.85 (clear of walk path X=-3.88)
  simpleDesk(mp, -5.4, y0, 1.85, 1.0, 0.6);
  booksStack(mp, -5.6, yr(0.76), 1.8, 4);
  glassesOnTable(mp, -5.25, yr(0.76), 1.92);
  mug(mp, -5.15, yr(0.76), 1.72);
  addSofa(ctx, mp.X(-3.22), y0, 5.35, mp.rot('N'), { w: 1.85 });
  addTeaTable(ctx, mp.X(-3.1), y0, 4.12, 0);
  photoFrameTable(mp, -3.46, yr(0.48), 4.0, 'N', 4);
  mp.cyl('woodDark', -3.06, yr(0.48), 4.06, 0.045, 0.055, 0.09, 12);
  mug(mp, -2.84, yr(0.48), 4.2);
  postX(5.85, -1, -3.25, 1, 1.72, 0.42, 1.05);
  postX(0.67, 1, -3.85, 2, 1.75, 0.62, 0.46, -0.02);
  floorScatterSmall(mp, -4.2, y0, 2.85, 0.3);

  // Study: calligraphy desk on south wall strip + bookshelf on north wall strip
  simpleDesk(mp, -4.85, y0, 0.16, 1.2, 0.56);
  mp.box('plasticWhite', -4.95, yr(0.76), 0.16, 0.36, 0.004, 0.26);
  mp.cyl('woodDark', -4.38, yr(0.76), 0.08, 0.045, 0.04, 0.12, 10);
  for (let b = 0; b < 5; b++) mp.tube('woodLight', -4.38, yr(0.82), 0.08, -4.41 + b * 0.014, yr(1.06), 0.06, 0.003, 4);
  glassesOnTable(mp, -4.7, yr(0.76), 0.2);
  bookshelfFull(mp, -5.4, y0, -2.3, 'S', 1.15);
  postX(-2.53, 1, -4.0, 0, 1.68, 0.36, 1.0);
  postX(-2.53, 1, -6.2, 14, 1.6, 0.3, 0.42);

  // Bed2: V1 bed + NE wardrobe + south desk
  addBed(ctx, mp.X(-9.05), y0, -1.48, mp.rot('S'), { w: 1.35, l: 1.96, messy: false });
  addWardrobe(ctx, mp.X(-7.48), y0, -2.2, mp.rot('S'), { w: 1.08, h: 1.9 });
  simpleDesk(mp, -9.15, y0, 0.2, 0.92, 0.44);
  booksStack(mp, -9.3, yr(0.76), 0.18, 3);
  postZ(-10.35, 1, 0.14, 3, 1.65, 0.48, 0.36);

  // Master: neat bed, camphor chest, wardrobe, family photo
  addBed(ctx, mp.X(-9.05), y0, 1.85, mp.rot('S'), { w: 1.5, l: 2.05, messy: false });
  addWardrobe(ctx, mp.X(-10.02), y0, 4.7, mp.rot('E'), { w: 1.5, h: 1.98 });
  mp.solidBox('woodDark', -7.35, y0, 4.85, 0.82, 0.56, 0.5, 'chest');
  mp.box('chrome', -7.35, yr(0.28), 5.11, 0.1, 0.08, 0.01);
  postX(0.67, 1, -9.05, 4, 1.85, 0.68, 0.54);
  postX(5.85, -1, -7.45, 2, 1.62, 0.56, 0.42);
  kitchenBase(mp, y0, 'jars');
  sockX(5.85, -1, -7.6, 0.35);
}

// ---------------- 102 麻将棋牌人家 ----------------
function decorate102(ctx, mp, y0, w) {
  const { postZ, postX, hcZ, sockX, sockZ, ghostZ } = w, yr = (v) => y0 + v;
  postZ(-3.43, 1, -0.32, 11, 1.66, 0.5, 0.5, 0.02);
  postZ(-3.43, 1, 0.16, 14, 1.55, 0.3, 0.42);

  mahjongTable(mp, -5.1, y0, 1.78);
  addCRT(ctx, mp.X(-2.88), y0, 2.77, mp.rot('S'), false);
  addSofa(ctx, mp.X(-3.22), y0, 5.35, mp.rot('N'), { w: 1.85 });
  addTeaTable(ctx, mp.X(-3.1), y0, 4.12, 0);
  foamBoxes(mp, -3.34, yr(0.48), 4.06, 3);
  ashtrayButts(mp, -2.82, yr(0.48), 4.18);
  mug(mp, -2.84, yr(0.48), 3.96);
  beerBottlesFloor(mp, -4.35, y0, 4.35, 7, 0.5);
  postX(5.85, -1, -3.25, 6, 1.7, 0.48, 0.72);
  postX(0.67, 1, -5.5, 11, 1.8, 0.62, 0.62); // 年画 above north wall (no bookshelf here)
  for (let s = 0; s < 5; s++) mp.box(s % 2 ? 'plasticRed' : 'plasticBlack', -3.3, y0, -2.32 + s * 0.14, 0.2, 0.09, 0.11, { ry: rr(-0.4, 0.4) });

  // Study: circuit/odd table? 麻将人家书房改储藏牌桌/象棋桌 + 零食柜 (compact south strip)
  simpleDesk(mp, -4.9, y0, 0.17, 1.1, 0.56);
  foamBoxes(mp, -5.2, yr(0.76), 0.16, 4);
  radioVintage(mp, -4.6, yr(0.76), 0.12, 'N');
  ashtrayButts(mp, -4.85, yr(0.76), 0.28);
  tallFilingCabinet(mp, -5.6, y0, -2.26, 'S'); // 铁皮柜放麻将与杂物 (north strip z -2.48..-2.04, clear of walk spine -1.2)

  // Bed2: V1 + NE wardrobe + toy/杂物箱
  addBed(ctx, mp.X(-9.05), y0, -1.48, mp.rot('S'), { w: 1.35, l: 1.96, messy: true });
  addWardrobe(ctx, mp.X(-7.48), y0, -2.2, mp.rot('S'), { w: 1.08, h: 1.9 });
  mp.solidBox('plasticBlue', -9.2, y0, 0.2, 0.62, 0.36, 0.4, 'toybox'); // 玩具收纳箱 on south wall strip
  mp.box('plasticYellow', -9.2, yr(0.36), 0.2, 0.64, 0.03, 0.42);
  floorScatterSmall(mp, -8.8, y0, -0.2, 1.1);

  // Master: double bed messy + child toy corner & suitcase
  addBed(ctx, mp.X(-9.05), y0, 1.85, mp.rot('S'), { w: 1.5, l: 2.05, messy: true });
  addWardrobe(ctx, mp.X(-10.02), y0, 4.7, mp.rot('E'), { w: 1.5, h: 1.98 });
  // Stack of building blocks on floor at master east wall south of door (u=-7.25, z=4.5)
  for (let b = 0; b < 10; b++) mp.box(pick(['plasticRed', 'plasticBlue', 'plasticYellow', 'plasticGreen']), -7.35 + rr(-0.2, 0.2), y0, 4.5 + rr(-0.2, 0.2), 0.045, 0.04, 0.045, { ry: rand() * 3 });
  suitcaseOnFloor(mp, -7.35, y0, 5.25, false);
  postX(0.67, 1, -9.05, 3, 1.85, 0.6, 0.44);
  postX(5.85, -1, -7.45, 11, 1.65, 0.6, 0.6);

  kitchenBase(mp, y0, 'bowls');
  foamBoxes(mp, -4.75, y0 + 0.77, -4.0, 3); // leftover takeout on kitchen table
  addPickleJarSafe(ctx, mp, -6.42, y0, -3.0);
}

// ---------------- 201 租客电脑海报屋 ----------------
function decorate201(ctx, mp, y0, w) {
  const { postZ, postX, hcZ, sockX, sockZ, ghostZ } = w, yr = (v) => y0 + v;
  postZ(-3.43, 1, -0.32, 6, 1.66, 0.46, 0.68, 0.03);
  postZ(-3.43, 1, 0.16, 7, 1.65, 0.44, 0.64, -0.025);

  // Living: angled/lounge sofa facing TV, tea table with instant noodles & beer, indoor clothes rack corner
  addCRT(ctx, mp.X(-2.88), y0, 2.77, mp.rot('S'), true); // screen has frozen late-night frame texture, non-emissive
  addSofa(ctx, mp.X(-3.22), y0, 5.35, mp.rot('N'), { w: 1.85 });
  addTeaTable(ctx, mp.X(-3.1), y0, 4.12, 0);
  instantNoodles(mp, -3.34, yr(0.48), 4.06);
  ashtrayButts(mp, -2.86, yr(0.48), 4.18);
  beerBottlesFloor(mp, -4.15, y0, 4.3, 8, 0.65);
  // North wall (no bookshelves): low console with cassettes & clothes pile
  mp.solidBox('woodDark', -5.35, y0, 0.98, 1.4, 0.52, 0.45, 'console');
  radioVintage(mp, -5.65, yr(0.52), 0.98, 'S');
  for (let c = 0; c < 8; c++) mp.box(pick(['plasticBlack', 'plasticBlue', 'plasticRed']), -5.1 + (c % 4) * 0.05, yr(0.52) + Math.floor(c / 4) * 0.03, 1.02, 0.04, 0.025, 0.11);
  postX(0.67, 1, -5.35, 7, 1.62, 0.6, 0.85);
  postX(5.85, -1, -3.25, 6, 1.72, 0.46, 0.68);
  postZ(-6.73, 1, 1.62, 6, 1.62, 0.44, 0.64, 0.02); // poster above west wall free segment

  // Study -> signature computer desk on NORTH wall facing S + posters above (preset tv201 looks here!)
  computerDeskSet(mp, -5.5, y0, -2.16, 'S');
  postX(-2.53, 1, -5.88, 6, 1.82, 0.5, 0.75, 0.03);
  postX(-2.53, 1, -5.2, 7, 1.82, 0.5, 0.75, -0.02);
  postX(-2.53, 1, -4.35, 6, 1.7, 0.44, 0.66, 0.04);
  postZ(-6.73, 1, 0.05, 7, 1.66, 0.44, 0.64); // west wall of study near north end (free of door at z=-1.1)
  // Camp bed / floor mattress along study south wall? Keep compact folded bedding pile (not long bed):
  mp.solidBox('mattress', -4.75, y0, 0.16, 1.2, 0.22, 0.56, 'mattresspile');
  mp.box('quilt', -4.7, yr(0.22), 0.16, 1.05, 0.1, 0.52, { ry: 0.06 });

  // Bed2: mattress directly on floor (地铺) at NW + open suitcase + clothes pile (no NE wardrobe, more space)
  mp.box('mattress', -9.05, y0, -1.5, 1.45, 0.16, 1.98);
  mp.box('quilt', -8.98, yr(0.16), -1.32, 1.42, 0.09, 1.38, { ry: 0.08 });
  mp.box('pillow', -9.05, yr(0.16), -2.2, 0.62, 0.12, 0.36);
  mp.coll(-9.05, y0, -1.5, 1.45, 0.24, 1.98, 'floorbed');
  suitcaseOnFloor(mp, -7.6, y0, 0.05, true); // open suitcase on SE-ish floor clear of door swing (door leaf along z~-1.37)
  mp.solidBox('woodMid', -10.02, y0, 0.12, 0.5, 1.55, 0.44, 'wardrobe2'); // narrow wardrobe at west wall south of window? Window on west wall z=-1.0 ends -0.3 -> z=0.12 free!
  // fix wardrobe orientation facing E
  postZ(-10.35, 1, 0.12, 6, 1.95, 0.36, 0.5); // poster above low wardrobe? height 1.95 -> above 1.55 wardrobe top! ok

  // Master: double bed with messy quilt, simple dresser, laundry pile & posters
  addBed(ctx, mp.X(-9.05), y0, 1.85, mp.rot('S'), { w: 1.5, l: 2.05, messy: true });
  mp.solidBox('woodMid', -7.3, y0, 4.85, 0.78, 0.82, 0.45, 'dresser2'); // moved away from door path z=3.2!
  photoFrameTable(mp, -7.3, yr(0.82), 4.85, 'N', 4);
  // Laundry pile on floor in corner (walk-over low or small collider): collider low 0.18m (<stepH, fine)
  for (let i = 0; i < 6; i++) mp.box(pick(['curtain', 'plasticBlue', 'plasticRed', 'plasticGreen']), -9.7 + rr(-0.25, 0.25), y0, 4.6 + rr(-0.25, 0.25), rr(0.22, 0.36), rr(0.06, 0.12), rr(0.2, 0.3), { ry: rand() * 3 });
  postX(0.67, 1, -7.35, 7, 1.85, 0.5, 0.72);
  postX(5.85, -1, -7.45, 6, 1.65, 0.46, 0.68);

  kitchenBase(mp, y0, 'noodles');
  instantNoodles(mp, -4.75, y0 + 0.77, -4.0);
  instantNoodles(mp, -5.2, y0 + 0.77, -3.85);
  beerBottlesFloor(mp, -3.85, y0, -3.65, 4, 0.35); // bottles near east side of table (path z=-3.15 stays south clear? z=-3.65 < -3.15 -> north of path, safe!)
}

// ---------------- 202 婚房与婴儿小床 ----------------
function decorate202(ctx, mp, y0, w) {
  const { postZ, postX, hcZ, sockX, sockZ, ghostZ } = w, yr = (v) => y0 + v;
  postZ(-3.43, 1, -0.32, 12, 1.68, 0.42, 0.42); // 红双喜剪纸
  postX(2.33, -1, -3.05, 14, 1.56, 0.28, 0.38);

  // Living: floral sofa, red pillows, tea table with candy plate & thermos pair, TV off
  addCRT(ctx, mp.X(-2.88), y0, 2.77, mp.rot('S'), false);
  addSofa(ctx, mp.X(-3.22), y0, 5.35, mp.rot('N'), { w: 1.85 });
  // red cushions on sofa
  mp.box('plasticRed', -3.7, yr(0.52), 5.55, 0.34, 0.3, 0.12, { rx: -0.2 });
  mp.box('plasticRed', -2.72, yr(0.52), 5.55, 0.34, 0.3, 0.12, { rx: -0.2, rz: -0.1 });
  addTeaTable(ctx, mp.X(-3.1), y0, 4.12, 0);
  // Candy dish with colorful candies & red envelopes
  mp.cyl('glass', -3.12, yr(0.48), 4.12, 0.1, 0.07, 0.04, 14);
  for (let c = 0; c < 8; c++) mp.box(pick(['plasticRed', 'plasticYellow']), -3.1 + rr(-0.05, 0.05), yr(0.52), 4.12 + rr(-0.05, 0.05), 0.025, 0.012, 0.018, { ry: rand() * 3 });
  photoFrameTable(mp, -3.46, yr(0.48), 4.12, 'N', 5); // 婚纱照相框 on tea table
  // Thermos pair on north console
  mp.solidBox('woodDark', -5.2, y0, 0.98, 1.3, 0.78, 0.44, 'console');
  mp.cyl('plasticRed', -5.5, yr(0.78), 0.98, 0.075, 0.08, 0.28, 12);
  mp.cyl('plasticRed', -5.28, yr(0.78), 0.98, 0.075, 0.08, 0.28, 12);
  mp.cyl('chrome', -5.5, yr(1.06), 0.98, 0.05, 0.06, 0.03, 10);
  mp.cyl('chrome', -5.28, yr(1.06), 0.98, 0.05, 0.06, 0.03, 10);
  radioVintage(mp, -4.95, yr(0.78), 0.98, 'S');
  postX(0.67, 1, -5.2, 12, 1.65, 0.5, 0.5); // 红双喜 above console
  postX(5.85, -1, -3.25, 12, 1.7, 0.5, 0.5); // 红双喜 above sofa
  postZ(-6.73, 1, 1.65, 5, 1.65, 0.5, 0.62); // 结婚照 on west wall

  // Study: baby crib on south wall + height/child wall art + sewing corner on north wall
  babyCrib(mp, -5.4, y0, 0.17); // crib spans u -5.925..-4.875, z -0.15..0.49 (south strip, clear of walk spine!)
  postX(0.53, -1, -5.4, 13, 1.72, 0.52, 0.48); // 小孩蜡笔画 above crib on south wall (wall inner face into study is z=0.53? Study south wall centerline 0.6, inner face 0.53 -> fixed 0.53, sideDir -1 normal -Z into study)
  simpleDesk(mp, -5.4, y0, -2.24, 1.05, 0.5); // small sewing/folding table on north strip (z -2.49..-1.99, clear of walk spine -1.2!)
  mp.box('curtain', -5.55, yr(0.76), -2.24, 0.42, 0.05, 0.32);
  mp.cyl('plasticRed', -5.1, yr(0.76), -2.25, 0.03, 0.03, 0.06, 8); // thread spool
  mp.cyl('plasticBlue', -5.0, yr(0.76), -2.22, 0.03, 0.03, 0.06, 8);

  // Bed2: V1 bed & NE wardrobe + tiny rocking horse / toy box on south strip
  addBed(ctx, mp.X(-9.05), y0, -1.48, mp.rot('S'), { w: 1.35, l: 1.96, messy: false });
  addWardrobe(ctx, mp.X(-7.48), y0, -2.2, mp.rot('S'), { w: 1.08, h: 1.9 });
  mp.solidBox('woodLight', -9.15, y0, 0.2, 0.48, 0.28, 0.36, 'toybox');
  mp.box('woodMid', -9.15, yr(0.28), 0.2, 0.32, 0.26, 0.1); // toy horse body simplified wooden horse
  mp.box('woodMid', -9.15, yr(0.52), 0.06, 0.12, 0.14, 0.12);
  postZ(-10.35, 1, 0.14, 9, 1.65, 0.46, 0.46); // 拼音表 in bed2

  // Master: red peony quilt bed + wardrobe + marriage portrait above headboard
  addBed(ctx, mp.X(-9.05), y0, 1.85, mp.rot('S'), { w: 1.5, l: 2.05, messy: false });
  addWardrobe(ctx, mp.X(-10.02), y0, 4.7, mp.rot('E'), { w: 1.5, h: 1.98 });
  mp.box('plasticRed', -9.05, yr(0.66), 2.4, 0.36, 0.14, 0.3); // red gift box on bed
  postX(0.67, 1, -9.05, 5, 1.88, 0.78, 0.62); // 婚纱照大框 above headboard
  postX(5.85, -1, -7.45, 12, 1.62, 0.42, 0.42);

  kitchenBase(mp, y0, 'rice');
  riceCooker(mp, -5.74, y0 + 0.84, -5.52);
  mug(mp, -4.62, y0 + 0.84, -5.7, 'plasticRed');
}

// ---------------- 301 囤物癖与修理台 ----------------
function decorate301(ctx, mp, y0, w) {
  const { postZ, postX, hcZ, sockX, sockZ, ghostZ } = w, yr = (v) => y0 + v;
  postZ(-3.43, 1, -0.32, 15, 1.55, 0.32, 0.44); // 催缴电费单
  postX(2.33, -1, -3.05, 14, 1.56, 0.28, 0.38);

  // Living half-storage: labeled cardboard stacks along north wall (in safe dining footprint, leave walkway u=-3.88 clear!)
  labeledBoxes(mp, -5.7, y0, 1.05, '杂物', 3, 0.6, 0.36, 0.44);
  labeledBoxes(mp, -4.85, y0, 1.05, '旧报纸', 2, 0.56, 0.38, 0.44);
  // Newspaper bundle rows along west wall north of master door (u ~ -6.45, z 1.7)
  newspaperBundles(mp, -6.42, y0, 1.75, 0.42, 0.28, 0.5);
  mp.box('woodLight', -6.42, yr(0.28), 1.75, 0.44, 0.006, 0.52);
  addCRT(ctx, mp.X(-2.88), y0, 2.77, mp.rot('S'), false);
  addSofa(ctx, mp.X(-3.22), y0, 5.35, mp.rot('N'), { w: 1.85 });
  addTeaTable(ctx, mp.X(-3.1), y0, 4.12, 0);
  ashtrayButts(mp, -2.86, yr(0.48), 4.18);
  booksStack(mp, -3.4, yr(0.48), 4.05, 3);
  medicineBottles(mp, -3.04, yr(0.48), 4.06);
  // Tall filing cabinet on west wall north of master door? North wall already boxes; put cabinet on east/south corner? Put in study north instead.
  postX(0.67, 1, -4.0, 15, 1.6, 0.32, 0.44); // 电费单 on north wall clear of box stacks at u -4.85? poster at -3.85 u to stay clear:
  postZ(-6.73, 1, 1.6, 14, 1.65, 0.3, 0.42);

  // Study: workbench with vise on south strip + filing cabinet north strip
  workbenchVise(mp, -4.95, y0, 0.16);
  tallFilingCabinet(mp, -5.4, y0, -2.26, 'S');
  // Spare stool & paint cans beside workbench (south strip far west)
  mp.cyl('plasticBlue', -6.3, y0, 0.2, 0.11, 0.1, 0.22, 12, { openEnded: true });
  addStool(ctx, mp.X(-3.95), y0, 0.22, 'woodMid');
  postX(-2.53, 1, -4.1, 10, 1.68, 0.46, 0.46); // 电路/图纸小海报 above free north wall right of cabinet

  // Bed2: V1 bed + NE wardrobe + box stack south strip
  addBed(ctx, mp.X(-9.05), y0, -1.48, mp.rot('S'), { w: 1.35, l: 1.96, messy: true });
  addWardrobe(ctx, mp.X(-7.48), y0, -2.2, mp.rot('S'), { w: 1.08, h: 1.9 });
  labeledBoxes(mp, -9.25, y0, 0.2, '零件', 1, 0.5, 0.32, 0.38);

  // Master: V1 bed shifted slightly? Keep base verified + extra stack of old books/boxes in SE corner u=-7.35,z=4.85
  addBed(ctx, mp.X(-9.05), y0, 1.85, mp.rot('S'), { w: 1.5, l: 2.05, messy: true });
  addWardrobe(ctx, mp.X(-10.02), y0, 4.7, mp.rot('E'), { w: 1.5, h: 1.98 });
  labeledBoxes(mp, -7.35, y0, 4.85, '书', 2, 0.55, 0.36, 0.44);
  suitcaseOnFloor(mp, -7.4, y0, 0.98, false); // suitcase near north-east wall (clear of walk path z=3.2)
  postX(0.67, 1, -9.05, 4, 1.85, 0.62, 0.5);

  kitchenBase(mp, y0, 'coal');
  coalStovePipe(mp, -6.3, y0, -2.25, yr(2.35)); // 铁皮煤炉 in SW kitchen corner west of table, clear of path z=-3.15
}

// ---------------- 302 三代同堂玩具与身高表 ----------------
function decorate302(ctx, mp, y0, w) {
  const { postZ, postX, hcZ, sockX, sockZ, ghostZ } = w, yr = (v) => y0 + v;
  hcZ(-3.43, 1, -2.05); // 身高记录条 in corridor west north segment
  postZ(-3.43, 1, -0.32, 13, 1.62, 0.5, 0.48, 0.03); // 小孩蜡笔画
  postZ(-3.43, 1, 0.16, 9, 1.62, 0.46, 0.46, -0.02); // 拼音表
  postX(2.33, -1, -3.05, 13, 1.62, 0.38, 0.34, 0.05);

  // Living: sofa + tea table with books/toys + fish tank on stand on north wall (viewable & glinty)
  addCRT(ctx, mp.X(-2.88), y0, 2.77, mp.rot('S'), false);
  addSofa(ctx, mp.X(-3.22), y0, 5.35, mp.rot('N'), { w: 1.85 });
  addTeaTable(ctx, mp.X(-3.1), y0, 4.12, 0);
  mug(mp, -3.36, yr(0.48), 4.02);
  mp.box('plasticRed', -2.88, yr(0.48), 4.18, 0.2, 0.02, 0.26, { ry: 0.3 }); // picture book on tea table
  fishTankSquare(mp, -5.4, y0, 0.95, true); // 金鱼缸 on stand against north wall (u -5.74..-5.06, z 0.77..1.13 — north wall clear of test walk paths!)
  // colorful building blocks scattered on floor between table & living doorway (flat <0.05m walkable)
  for (let b = 0; b < 16; b++) mp.box(pick(['plasticRed', 'plasticBlue', 'plasticYellow', 'plasticGreen']), -4.55 + rr(-0.3, 0.3), y0, 3.15 + rr(-0.25, 0.25), 0.04, 0.035, 0.04, { ry: rand() * 3 });
  // Open toy box on north wall east end (u=-3.95, z=0.95, clear of dining path? Tests pass u=-3.88,z=2.9 (z=2.9 south of toybox z max 1.15 -> 1.7m gap!), safe!)
  mp.solidBox('plasticBlue', -3.98, y0, 0.96, 0.52, 0.3, 0.38, 'toybox');
  for (let b = 0; b < 5; b++) mp.box(pick(['plasticRed', 'plasticYellow']), -4.05 + b * 0.04, yr(0.3), 0.96, 0.06, 0.08, 0.06);
  postX(0.67, 1, -5.4, 3, 1.85, 0.52, 0.38); // 三好学生奖状 above fish tank (shelf/fish tank top ~1.1 -> poster y 1.85 clear!)
  postX(0.67, 1, -4.0, 3, 1.75, 0.5, 0.38);
  postX(5.85, -1, -3.25, 4, 1.75, 0.66, 0.52); // 全家福 above sofa

  // Study -> 儿童房: child small bed along south wall? Put small iron bed oriented along X (use bed prop rotated PI/2 so length along X along south wall! depth 1.35 along Z at z ~ -0.3 would touch walk spine -1.2 -> avoid long bed in study; instead small single desk + toy shelf + 儿歌挂图 + compact bed? Keep child desk + toy shelves + 拼图地垫 (flat foam puzzle mats walkable on floor!))
  simpleDesk(mp, -4.85, y0, 0.16, 1.05, 0.52);
  mp.box('plasticYellow', -5.05, yr(0.76), 0.14, 0.18, 0.12, 0.08); // tin pencil box
  booksStack(mp, -4.7, yr(0.76), 0.18, 3);
  bookshelfFull(mp, -5.3, y0, -2.3, 'S', 1.05); // toy/book shelf north strip
  // Soft puzzle foam mats flat on floor (<0.03m walkable)
  for (let mx = 0; mx < 3; mx++) for (let mz = 0; mz < 2; mz++) {
    mp.box(pick(['plasticRed', 'plasticBlue', 'plasticYellow', 'plasticGreen']), -5.5 + mx * 0.36, y0 + 0.004, -0.75 + mz * 0.34, 0.35, 0.012, 0.33, { ry: 0 });
  }
  postX(-2.53, 1, -3.95, 8, 1.68, 0.56, 0.52); // 乘法口诀表 on north wall east slot

  // Bed2: V1 bed + NE wardrobe + small bookshelf on south strip
  addBed(ctx, mp.X(-9.05), y0, -1.48, mp.rot('S'), { w: 1.35, l: 1.96, messy: true });
  addWardrobe(ctx, mp.X(-7.48), y0, -2.2, mp.rot('S'), { w: 1.08, h: 1.9 });
  mp.solidBox('woodLight', -9.15, y0, 0.22, 0.72, 0.66, 0.36, 'lowshelf');
  postZ(-10.35, 1, 0.14, 9, 1.65, 0.46, 0.46);

  // Master: V1 bed + wardrobe + double-bell alarm clock on dresser & yarn/baby items
  addBed(ctx, mp.X(-9.05), y0, 1.85, mp.rot('S'), { w: 1.5, l: 2.05, messy: false });
  addWardrobe(ctx, mp.X(-10.02), y0, 4.7, mp.rot('E'), { w: 1.5, h: 1.98 });
  simpleDesk(mp, -7.35, y0, 4.88, 0.72, 0.42); // compact side table in SE corner (clear of master door path z=3.2)
  mp.cyl('plasticBlue', -7.35, yr(0.76), 4.88, 0.06, 0.06, 0.07, 10); // alarm clock body
  mp.cyl('chrome', -7.4, yr(0.83), 4.88, 0.03, 0.03, 0.025, 8); // bell domes
  mp.cyl('chrome', -7.3, yr(0.83), 4.88, 0.03, 0.03, 0.025, 8);
  postX(0.67, 1, -9.05, 4, 1.85, 0.64, 0.52);

  kitchenBase(mp, y0, 'jars');
}

// ---------------- 401 搬空的出租屋（留白但有强烈痕迹） ----------------
function decorate401(ctx, mp, y0, w) {
  const { postZ, postX, hcZ, sockX, sockZ, ghostZ } = w, yr = (v) => y0 + v;
  // 搬空后的墙皮色差方框（原衣柜/柜子靠墙留下的白框印）— 401 signature detail!
  ghostZ(-6.73, 1, 1.65, 0.94, 1.26, 1.76); // big cabinet ghost on west wall north of master door (sideboard omitted!)
  postZ(-3.43, 1, -2.05, 14, 1.5, 0.3, 0.42, -0.05);
  postX(2.33, -1, -3.05, 15, 1.56, 0.28, 0.38, 0.03);

  // Living sparse: folding table + two plastic buckets as stools, rolled bedding on floor, taped carton, bottle on windowsill
  simpleDesk(mp, -5.25, y0, 1.72, 1.0, 0.62); // folding table in dining spot
  // Newspaper & tape roll on folding table
  mp.box('plasticWhite', -5.32, yr(0.76), 1.7, 0.3, 0.004, 0.22, { ry: 0.2 });
  mp.B.addGeometry('plasticYellow', new THREE.TorusGeometry(0.035, 0.016, 6, 14).rotateX(Math.PI / 2).translate(mp.X(-5.05), yr(0.8), 1.8));
  // Two upside-down plastic buckets used as stools (colliders)
  mp.cyl('plasticRed', -4.35, y0, 1.72, 0.16, 0.13, 0.26, 14);
  mp.cyl('plasticBlue', -5.25, y0, 2.45, 0.16, 0.13, 0.26, 14);
  mp.coll(-4.35, y0, 1.72, 0.34, 0.27, 0.34, 'bucketstool');
  mp.coll(-5.25, y0, 2.45, 0.34, 0.27, 0.34, 'bucketstool');
  // Rolled bedding roll (铺盖卷) on floor along south wall west of balcony door? Keep away from balcony walk path (test path u=-4.75,z=5.2): put at u=-6.3,z=4.6 against west wall
  mp.B.addCyl('curtain', mp.X(-6.35), yr(0.14), 4.6, 0.14, 0.14, 1.1, 12, { rz: Math.PI / 2, ry: mp.rot('W') });
  mp.coll(-6.35, y0, 4.6, 0.32, 0.28, 1.15, 'bedroll');
  // Single bare bulb fixture cord already present; add minimal TV-less low cabinet? Leave bare wall stains & ghost marks on walls:
  postX(5.85, -1, -3.25, 14, 1.45, 0.3, 0.42, -0.06);
  postX(0.67, 1, -3.95, 15, 1.55, 0.32, 0.44);
  sockX(0.67, 1, -6.35, 0.32);
  sockZ(-6.73, 1, 4.5, 0.32);
  floorScatterSmall(mp, -4.4, y0, 3.25, 2.1);
  labeledBoxes(mp, -3.0, y0, 5.3, '杂物', 1, 0.48, 0.32, 0.4); // single abandoned box behind sofa spot (sofa omitted in 401! Note u=-3.0,z=5.3: keep clear of balcony door passage u in [-5.06,-4.25] -> -3.0 is well east of passage, fine!)

  // Study: rolled mattress against south wall + cardboard + handwritten water meter note
  mp.solidBox('mattress', -5.2, y0, 0.16, 1.3, 0.24, 0.52, 'mattress');
  booksStack(mp, -5.55, yr(0.24), 0.16, 2);
  labeledBoxes(mp, -5.5, y0, -2.28, '旧衣', 1, 0.56, 0.38, 0.42); // box on north strip
  postX(-2.53, 1, -4.35, 14, 1.62, 0.34, 0.46); // handwritten water/electric note

  // Bed2: bare iron pipe bed (铁架床) + thin mattress (V1 spot) & NO wardrobe -> wallGhostRect on north wall where wardrobe stood!
  ironBed(mp, -9.05, y0, -1.48, false);
  wallGhostRect(ctx, 'x', 0.53, -1, mp.X(-8.05), yr(0.94), 1.15, 1.76); // ghost mark on east wall? East wall has door z in [-1.49,-0.71], z=-0.02 free south of door! good
  // Small suitcase + thermos on floor at south wall
  suitcaseOnFloor(mp, -9.15, y0, 0.22, false);
  mp.cyl('plasticRed', -8.75, y0, 0.22, 0.07, 0.075, 0.27, 10);

  // Master: bare iron bed (V1) & folding stool & bottle, big leak stain already present
  ironBed(mp, -9.05, y0, 1.85, true);
  addStool(ctx, mp.X(-7.35), y0, 4.8, 'plasticRed');
  mp.cyl('glass', -8.3, y0, 5.45, 0.04, 0.04, 0.2, 10); // half bottle on floor near window
  postX(0.67, 1, -9.05, 14, 1.8, 0.34, 0.46, 0.04);

  kitchenBase(mp, y0, 'plain');
  waterBottleJug(mp, -5.0, y0 + 0.77, -4.0); // water jug ON kitchen table? Jug 0.48 tall on table top 0.77 -> height 1.25, nice! Collider in waterBottleJug adds collider at y=y0+0.77 (above table surface so doesn't block walk at body height? minY=0.77, maxY=1.25 > stepH 0.42 & < playerH 1.74 -> collider overlaps player body above table height -> blocks player within jug radius 0.3 on table (jug center at table center u=-5.0,z=-4.0 which is inside table collider footprint already!) -> harmless, inside table collider!
}

// ---------------- 402 八仙桌太师椅与蓝印花布 ----------------
function decorate402(ctx, mp, y0, w) {
  const { postZ, postX, hcZ, sockX, sockZ, ghostZ } = w, yr = (v) => y0 + v;
  postZ(-3.43, 1, -0.32, 0, 1.62, 0.4, 1.05);
  postZ(-3.43, 1, 0.16, 2, 1.6, 0.54, 0.4);
  postX(2.33, -1, -3.05, 14, 1.56, 0.28, 0.38);

  // Living: 八仙桌 + 太师椅 in dining zone, wooden sofa replaced by another wooden armchair pair? Keep south sofa for seating + tea table with 座钟 (mantel clock)
  eightTable(mp, -5.2, y0, 1.72);
  woodArmchair(mp, -5.2, y0, 0.96, 'S'); // 太师椅 on north side of 八仙桌 facing S
  woodArmchair(mp, -5.2, y0, 2.46, 'N'); // 太师椅 on south side facing N (keeps left/right passage open)
  addCRT(ctx, mp.X(-2.88), y0, 2.77, mp.rot('S'), false);
  addSofa(ctx, mp.X(-3.22), y0, 5.35, mp.rot('N'), { w: 1.85 });
  // Mantel clock (座钟) on tea table + teapot
  mp.box('woodDark', -3.1, yr(0.49), 4.12, 0.32, 0.34, 0.14);
  mp.cyl('porcelain', -3.1, yr(0.64), 4.2, 0.09, 0.09, 0.02, 16, { rx: Math.PI / 2 });
  ashtrayButts(mp, -2.85, yr(0.49), 4.2);
  postX(5.85, -1, -3.25, 11, 1.72, 0.66, 0.66); // 年画 above sofa
  postX(0.67, 1, -5.2, 0, 1.85, 0.38, 1.05); // 书法 above 八仙桌 on north wall
  postX(0.67, 1, -3.95, 2, 1.75, 0.56, 0.4);

  // Study: big bookshelf + erhu leaning + radio table (compact north & south strips)
  bookshelfFull(mp, -5.35, y0, -2.3, 'S', 1.2);
  simpleDesk(mp, -4.85, y0, 0.16, 1.15, 0.54);
  radioVintage(mp, -5.15, yr(0.76), 0.16, 'N');
  for (let i = 0; i < 4; i++) mp.box('plasticRed', -4.5 + i * 0.055, yr(0.76), 0.2, 0.05, 0.1, 0.11); // 磁带竖排
  booksStack(mp, -4.35, yr(0.76), 0.16, 3);
  erhuOnWall(mp, -6.2, y0, 0.25); // 二胡 leaning against south-west corner of study (clear of walk spine -1.2 & north of south wall 0.53)
  postX(-2.53, 1, -4.0, 1, 1.68, 0.36, 1.0);

  // Bed2: V1 wooden bed + NE wardrobe + five-drawer chest on south strip
  addBed(ctx, mp.X(-9.05), y0, -1.48, mp.rot('S'), { w: 1.35, l: 1.96, messy: false });
  addWardrobe(ctx, mp.X(-7.48), y0, -2.2, mp.rot('S'), { w: 1.08, h: 1.9 });
  mp.solidBox('woodDark', -9.15, y0, 0.22, 0.92, 0.98, 0.44, 'drawers'); // 五斗柜 on south wall strip (z 0.0..0.44 inside 0.53)
  for (let d = 0; d < 5; d++) mp.box('woodMid', -9.15, yr(0.08 + d * 0.18), 0.445, 0.8, 0.14, 0.01);

  // Master: 蓝印花布 four-poster bed (四根木柱 + 蓝印花布被) at V1 position + wardrobe
  addFourPosterBlueBed(mp, -9.05, y0, 1.85);
  addWardrobe(ctx, mp.X(-10.02), y0, 4.7, mp.rot('E'), { w: 1.5, h: 1.98 });
  // Bedside small table with medicine bottles & tea mug
  simpleDesk(mp, -7.85, y0, 1.35, 0.44, 0.4); // small bedside table between bed & east wall (u=-7.85 clear of door z 2.76..3.64!)
  medicineBottles(mp, -7.85, yr(0.76), 1.35);
  mug(mp, -7.82, yr(0.76), 1.52);
  postX(0.67, 1, -9.05, 11, 1.95, 0.62, 0.62);

  kitchenBase(mp, y0, 'jars');
}

// 蓝印花布 four poster bed helper
function addFourPosterBlueBed(mp, u, y, z) {
  if (!mp.ctx.materials.bluePrint) {
    const c = document.createElement('canvas'); c.width = 128; c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = '#26456e'; x.fillRect(0, 0, 128, 128);
    x.fillStyle = '#d8e2ec';
    for (let yy = 12; yy < 128; yy += 32) for (let xx = 12; xx < 128; xx += 32) {
      x.beginPath(); x.arc(xx, yy, 5, 0, Math.PI * 2); x.fill();
      x.fillRect(xx - 10, yy - 1.5, 20, 3); x.fillRect(xx - 1.5, yy - 10, 3, 20);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2);
    mp.ctx.materials.bluePrint = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 });
  }
  const w = 1.5, l = 2.05;
  addBed(mp.ctx, mp.X(u), y, z, 0, { w, l, messy: false });
  // 4 wooden posts & top frame rails (height 1.9m)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) mp.box('woodDark', u + sx * (w / 2), y, z + sz * (l / 2), 0.055, 1.92, 0.055);
  for (const sz of [-1, 1]) mp.box('woodDark', u, y + 1.88, z + sz * (l / 2), w + 0.08, 0.045, 0.05);
  for (const sx of [-1, 1]) mp.box('woodDark', u + sx * (w / 2), y + 1.88, z, 0.05, 0.045, l);
  // Blue-print quilt overlay on top of bed
  mp.box('bluePrint', u, y + 0.54, z + 0.16, w + 0.01, 0.095, l * 0.72);
  const pw = Math.min(0.62, w * 0.42);
  mp.box('bluePrint', u - w * 0.23, y + 0.6, z - l / 2 + 0.26, pw + 0.02, 0.085, 0.4);
  mp.box('bluePrint', u + w * 0.23, y + 0.6, z - l / 2 + 0.26, pw + 0.02, 0.085, 0.4);
  mp.box('bluePrint', u, y + 0.6, z - l / 2 + 0.48, w - 0.06, 0.035, 0.12);
  // Tied-back corner curtain drapes at two posts (thin cloth strips along posts)
  for (const sx of [-1, 1]) mp.box('curtain', u + sx * (w / 2), y + 0.5, z - l / 2, 0.07, 1.3, 0.09);
}

// ---------------- 501 养花养鱼与毛线编织 ----------------
function decorate501(ctx, mp, y0, w) {
  const { postZ, postX, hcZ, sockX, sockZ, ghostZ } = w, yr = (v) => y0 + v;
  postZ(-3.43, 1, -0.32, 0, 1.62, 0.4, 1.05);
  postX(2.33, -1, -3.05, 14, 1.56, 0.28, 0.38);

  // Living: flower rack on north wall + fish tank in study + yarn basket & tea set on tea table
  flowerRack(mp, -5.4, y0, 0.96, 1.15); // 多层花架 against north wall (u -5.97..-4.83, z ~0.7..1.2)
  addCRT(ctx, mp.X(-2.88), y0, 2.77, mp.rot('S'), false);
  addSofa(ctx, mp.X(-3.22), y0, 5.35, mp.rot('N'), { w: 1.85 });
  addTeaTable(ctx, mp.X(-3.1), y0, 4.12, 0);
  yarnBasket(mp, -3.34, yr(0.48), 4.06);
  mug(mp, -2.84, yr(0.48), 4.18);
  postX(0.67, 1, -4.0, 11, 1.72, 0.56, 0.56); // 年画小挂画 above free north wall
  postX(5.85, -1, -3.25, 13, 1.75, 0.52, 0.46);
  // Pots on living floor along west wall north of master door (u=-6.42, z 1.3..2.2 small pots with collider? Pots 0.18m tall -> walkable below stepH, place flush to wall inside wall radius margin!)
  for (let i = 0; i < 3; i++) {
    const zz = 1.25 + i * 0.42;
    mp.cyl('brick', -6.52, y0, zz, 0.12, 0.09, 0.22, 10);
    for (let l = 0; l < 6; l++) mp.box('leaf', -6.52 + rr(-0.07, 0.07), yr(0.28), zz + rr(-0.07, 0.07), 0.11, 0.015, 0.06, { ry: rand() * 3, rz: rr(-0.5, 0.5) });
  }

  // Study -> 养鱼角: square fish tank on stand against south strip + fish supplies & shelves north strip
  fishTankSquare(mp, -4.85, y0, 0.16, true); // tank+stand at south strip (z -0.05..0.37, clear of walk spine & door leaf!)
  simpleDesk(mp, -5.35, y0, -2.24, 1.05, 0.5);
  mp.cyl('plasticYellow', -5.6, yr(0.76), -2.24, 0.04, 0.04, 0.12, 10); // fish food jar
  mp.cyl('plasticYellow', -5.5, yr(0.76), -2.24, 0.04, 0.04, 0.12, 10);
  mp.cyl('plasticBlue', -5.15, yr(0.76), -2.22, 0.12, 0.1, 0.14, 12, { openEnded: true }); // small water change bucket on table
  postX(-2.53, 1, -4.05, 13, 1.68, 0.5, 0.46);

  // Bed2: V1 bed + NE wardrobe + flower pots on low stand south strip
  addBed(ctx, mp.X(-9.05), y0, -1.48, mp.rot('S'), { w: 1.35, l: 1.96, messy: false });
  addWardrobe(ctx, mp.X(-7.48), y0, -2.2, mp.rot('S'), { w: 1.08, h: 1.9 });
  flowerRack(mp, -9.15, y0, 0.2, 0.8); // 小阳台花架放进屋? Use smaller flower stand (0.8 wide) on south strip

  // Master: V1 bed + wardrobe + knitting basket & yarn balls on bedside table, 十字绣 above headboard
  addBed(ctx, mp.X(-9.05), y0, 1.85, mp.rot('S'), { w: 1.5, l: 2.05, messy: false });
  addWardrobe(ctx, mp.X(-10.02), y0, 4.7, mp.rot('E'), { w: 1.5, h: 1.98 });
  simpleDesk(mp, -7.88, y0, 1.35, 0.46, 0.4);
  yarnBasket(mp, -7.88, yr(0.76), 1.35);
  postX(0.67, 1, -9.05, 4, 1.85, 0.62, 0.5);
  postX(5.85, -1, -7.45, 11, 1.65, 0.54, 0.54);

  kitchenBase(mp, y0, 'jars');
  // Extra pickle & spice jars standing on kitchen countertop between stove and sink (counter top y0+0.84)
  for (let j = 0; j < 2; j++) {
    const uj = -4.43 + j * 0.12;
    mp.cyl('glass', uj, yr(0.84), -5.46, 0.045, 0.045, 0.13, 10);
    mp.cyl(j === 1 ? 'plasticRed' : 'plasticYellow', uj, yr(0.95), -5.46, 0.036, 0.036, 0.08, 10);
  }
}

// ---------------- 502 夜班外卖员与上下铺 ----------------
function decorate502(ctx, mp, y0, w) {
  const { postZ, postX, hcZ, sockX, sockZ, ghostZ } = w, yr = (v) => y0 + v;
  postZ(-3.43, 1, -0.32, 14, 1.55, 0.3, 0.42);
  postX(2.33, -1, -3.05, 15, 1.56, 0.28, 0.38);
  deliveryBoxes(mp, -6.15, y0, 4.9); // SW living corner clear of sofa & balcony passage // SW living corner (sofa omitted? Keep sofa & skip SW box overlap: sofa u max -4.15, box u=-6.15 well west of sofa; west wall u=-6.73, box half 0.22 -> u min -6.37 clear; balcony fixed glass u in [-5.95,-5.06] at z=6.0, box z=4.9 clear!)

  // Living: sofa bed (use addBed narrow messy as 沙发床 or sofa + mattress), tiffin & bottles on tea table
  addCRT(ctx, mp.X(-2.88), y0, 2.77, mp.rot('S'), false);
  addSofa(ctx, mp.X(-3.22), y0, 5.35, mp.rot('N'), { w: 1.85 });
  addTeaTable(ctx, mp.X(-3.1), y0, 4.12, 0);
  tiffinCarrier(mp, -3.34, yr(0.48), 4.06);
  instantNoodles(mp, -2.88, yr(0.48), 4.16);
  // Big water bottle on floor east of tea table against east wall (u=-2.42, z=3.4? Corridor wall at u=-3.5 east of living? Living SE area u in [-3.5,-2.2], z in [2.47,5.85] has TV cabinet at z=2.77 (z 2.49..3.05)! Put jug at u=-2.45,z=3.55 between TV cabinet (max z 3.05) & tea table (min u -3.7 max -2.5 -> jug u=-2.45 east of tea table!) & sofa (min z 4.92) -> clear!)
  waterBottleJug(mp, -2.45, y0, 3.58);
  postX(5.85, -1, -3.25, 6, 1.72, 0.46, 0.68);
  postX(0.67, 1, -5.3, 15, 1.62, 0.32, 0.44); // 电费单 above north wall

  // Study: tool work corner + spare tires (compact south strip & west-north corner)
  toolTable(mp, -4.9, y0, 0.17); // tool table south strip (u -5.3..-4.5, z -0.055..0.395)
  bicycleTires(mp, -5.9, y0, 0.2); // tires leaning on south wall far west (clear of walk spine z=-1.2)
  simpleDesk(mp, -5.35, y0, -2.24, 1.0, 0.5);
  mp.box('plasticRed', -5.5, yr(0.76), -2.24, 0.3, 0.14, 0.2); // spare parts box on desk
  for (let i = 0; i < 6; i++) mp.cyl('chrome', -5.15 + i * 0.05, yr(0.76), -2.24, 0.015, 0.015, 0.06, 8); // bolts
  postX(-2.53, 1, -4.05, 10, 1.68, 0.46, 0.46);

  // Bed2: iron bed variant (铁架床) + NE wardrobe + helmet/jacket on south strip
  ironBed(mp, -9.05, y0, -1.48, true);
  addWardrobe(ctx, mp.X(-7.48), y0, -2.2, mp.rot('S'), { w: 1.08, h: 1.9 });
  suitcaseOnFloor(mp, -9.15, y0, 0.2, true);
  postZ(-10.35, 1, 0.14, 7, 1.65, 0.42, 0.6);

  // Master: 上下铺 bunk bed along north wall (u=-9.05, z=1.85, l 2.0 along Z) + wardrobe at west wall + delivery helmet on shelf
  bunkBed(mp, -9.05, y0, 1.85); // spans u -9.65..-8.45, z 0.85..2.85 (north of master door z 2.76..3.64? z max 2.85 overlaps door jamb z=2.76 by 0.09! Master door on EAST wall u=-6.8 while bunk is on WEST u=-9.05 — door is on other side of room, NO conflict at all!)
  addWardrobe(ctx, mp.X(-10.02), y0, 4.7, mp.rot('E'), { w: 1.5, h: 1.98 });
  deliveryBoxes(mp, -7.38, y0, 4.88); // SE corner of master clear of door path z=3.2
  postX(0.67, 1, -7.5, 15, 1.65, 0.32, 0.44);

  kitchenBase(mp, y0, 'foam');
  foamBoxes(mp, -4.75, y0 + 0.77, -4.05, 4);
  mug(mp, -4.7, y0 + 0.75, -4.15, 'plasticRed');
}

// ---------------- 601 顶楼漏水与搬家纸箱 ----------------
function decorate601(ctx, mp, y0, w) {
  const { postZ, postX, hcZ, sockX, sockZ, ghostZ } = w, yr = (v) => y0 + v;
  postZ(-3.43, 1, -0.32, 14, 1.55, 0.32, 0.44); // 手写便签
  postX(2.33, -1, -3.05, 15, 1.56, 0.28, 0.38);

  // Multiple leak-catching basins on floor under ceiling stains — placed OFF main walkways & with colliders!
  const b1 = addLeakBucket(ctx, mp.X(-4.75), y0, 3.05, yr(2.84), { r: 0.19, mat: 'plasticBlue' }); // check main walk path from living doorway (-3.5,1.5) -> tea table (-3.1,4.12): walktest passes (-3.9,3.3)! Bucket at (-4.75,3.05) is west of -3.9 by 0.85m -> clear of walk path!
  ctx.dripSources.push({ pos: [b1.x, b1.topY, b1.z], rate: 2.2, splashY: b1.y, type: 'basin', basin: true });
  const b2 = addLeakBucket(ctx, mp.X(-5.55), y0, 2.55, yr(2.84), { r: 0.17, mat: 'plasticYellow' }); // yellow bucket nearby
  ctx.dripSources.push({ pos: [b2.x, b2.topY, b2.z], rate: 1.7, splashY: b2.y, type: 'basin', basin: true });
  addWetPatchPuddle(ctx, mp.X(-5.1), y0 + 0.012, 2.8, 1.2, 0.95);

  // Half-packed moving boxes ("书", "冬衣", "厨房") along north wall (keep dining path clear: north strip z=0.98)
  labeledBoxes(mp, -5.9, y0, 1.0, '书', 2, 0.56, 0.38, 0.44);
  labeledBoxes(mp, -5.2, y0, 1.0, '冬衣', 1, 0.56, 0.38, 0.44);
  labeledBoxes(mp, -4.55, y0, 1.0, '厨房', 2, 0.52, 0.34, 0.4);
  addCRT(ctx, mp.X(-2.88), y0, 2.77, mp.rot('S'), false);
  addSofa(ctx, mp.X(-3.22), y0, 5.35, mp.rot('N'), { w: 1.85 });
  addTeaTable(ctx, mp.X(-3.1), y0, 4.12, 0);
  // Tape roll & utility knife on tea table
  mp.B.addGeometry('plasticYellow', new THREE.TorusGeometry(0.045, 0.02, 6, 16).rotateX(Math.PI / 2).translate(mp.X(-3.4), yr(0.5), 4.02));
  mp.box('plasticRed', -2.95, yr(0.48), 4.22, 0.03, 0.02, 0.13, { ry: 0.5 });
  radioVintage(mp, -2.84, yr(0.48), 3.94, 'S');
  postX(5.85, -1, -3.25, 14, 1.7, 0.32, 0.44);
  postX(0.67, 1, -3.85, 15, 1.55, 0.3, 0.42);

  // Study: transparent storage boxes & umbrella bucket & folded quilt on south strip + labeled boxes north
  mp.solidBox('glassFrost', -4.9, y0, 0.16, 0.64, 0.38, 0.46, 'storagebox'); // translucent plastic storage box
  mp.box('plasticBlue', -4.9, yr(0.38), 0.16, 0.66, 0.03, 0.48); // lid
  mp.solidBox('glassFrost', -4.9, yr(0.41), 0.16, 0.6, 0.32, 0.42, 'storagebox2');
  mp.cyl('plasticBlue', -5.85, y0, 0.2, 0.14, 0.12, 0.36, 12, { openEnded: true }); // umbrella stand
  mp.tube('ironDark', -5.85, y0 + 0.1, 0.2, -5.8, y0 + 0.85, 0.16, 0.01, 5);
  labeledBoxes(mp, -5.35, y0, -2.26, '杂物', 2, 0.56, 0.36, 0.44);
  postX(-2.53, 1, -4.1, 14, 1.6, 0.32, 0.44);

  // Bed2: V1 bed moved slightly away from leak corner? Bed V1 still + dry plastic sheet on mattress + camphor chest south
  addBed(ctx, mp.X(-9.05), y0, -1.48, mp.rot('S'), { w: 1.35, l: 1.96, messy: false });
  mp.box('rainPoncho', -9.05, yr(0.54), -1.3, 1.3, 0.02, 1.2); // protective plastic sheet on bed
  addWardrobe(ctx, mp.X(-7.48), y0, -2.2, mp.rot('S'), { w: 1.08, h: 1.9 });
  mp.solidBox('woodDark', -9.15, y0, 0.2, 0.82, 0.52, 0.44, 'chest');

  // Master: bed (V1) + attic tarp leak + big blue bucket under tarp (existing atticLeak logic moved here cleanly)
  addBed(ctx, mp.X(-9.05), y0, 2.05, mp.rot('S'), { w: 1.5, l: 2.05, messy: true }); // bed slightly shifted south away from north leak corner
  addWardrobe(ctx, mp.X(-10.02), y0, 4.75, mp.rot('E'), { w: 1.5, h: 1.98 });
  // Leak deflector plastic tarp from ceiling into blue bucket at NE-ish dry corner (tarp bottom > 1.95m above floor so never walked through)
  mp.B.addCloth('rainPoncho', mp.X(-8.3), yr(2.8), 0.95, 1.4, 0.86, 0.15, { fold: 0.14, curl: -0.2 });
  const bk = addLeakBucket(ctx, mp.X(-8.3), y0, 1.05, yr(1.92), { r: 0.24, mat: 'plasticBlue' });
  ctx.dripSources.push({ pos: [bk.x, yr(1.86), bk.z], rate: 2.8, splashY: bk.y, type: 'basin', basin: true });
  addWetPatchPuddle(ctx, mp.X(-8.25), y0 + 0.012, 1.05, 1.1, 0.9);
  postX(5.85, -1, -7.45, 14, 1.65, 0.32, 0.44);

  kitchenBase(mp, y0, 'jars');
}

// ---------------- 602 无线电修理师傅 ----------------
function decorate602(ctx, mp, y0, w) {
  const { postZ, postX, hcZ, sockX, sockZ, ghostZ } = w, yr = (v) => y0 + v;
  postZ(-3.43, 1, -0.32, 10, 1.62, 0.52, 0.52); // 电路图 poster in corridor
  postX(2.33, -1, -3.05, 15, 1.56, 0.28, 0.38);

  // Living: stacked old TVs & radios + circuit repair table
  stackedAppliances(mp, -5.45, y0, 1.05); // stacked old appliances on north wall (u -6.07..-4.83, z 0.77..1.33 — clear of main walk path u=-3.88 & south path z=3.25!)
  circuitTable(mp, -5.15, y0, 2.25); // electronics work table below it (z 1.95..2.55 — gap to stacked appliances max z 1.33 is 0.62m, doesn't block main walk lines which pass u=-3.88 or z=3.25!)
  postX(0.67, 1, -5.4, 10, 1.85, 0.58, 0.58); // 电路图 above stacked appliances
  addCRT(ctx, mp.X(-2.88), y0, 2.77, mp.rot('S'), false);
  addSofa(ctx, mp.X(-3.22), y0, 5.35, mp.rot('N'), { w: 1.85 });
  addTeaTable(ctx, mp.X(-3.1), y0, 4.12, 0);
  radioVintage(mp, -3.36, yr(0.48), 4.06, 'S');
  booksStack(mp, -2.86, yr(0.48), 4.16, 2);
  postX(5.85, -1, -3.25, 7, 1.7, 0.44, 0.64);

  // Study: radio/bookshelf + work bench with components
  bookshelfFull(mp, -5.35, y0, -2.3, 'S', 1.15);
  circuitTable(mp, -4.9, y0, 0.16); // second electronics bench on south strip (z -0.14..0.46)
  postX(-2.53, 1, -3.95, 10, 1.68, 0.48, 0.48);

  // Bed2: iron bed + NE wardrobe + parts boxes on south strip
  ironBed(mp, -9.05, y0, -1.48, false);
  addWardrobe(ctx, mp.X(-7.48), y0, -2.2, mp.rot('S'), { w: 1.08, h: 1.9 });
  labeledBoxes(mp, -9.2, y0, 0.2, '配件', 1, 0.52, 0.34, 0.38);
  postZ(-10.35, 1, 0.14, 10, 1.65, 0.46, 0.46);

  // Master: iron bed with green blanket + dresser with mantel clock & radio
  ironBed(mp, -9.05, y0, 1.85, false);
  addWardrobe(ctx, mp.X(-10.02), y0, 4.7, mp.rot('E'), { w: 1.5, h: 1.98 });
  simpleDesk(mp, -7.35, y0, 4.85, 0.74, 0.44);
  radioVintage(mp, -7.48, yr(0.76), 4.85, 'N');
  mp.cyl('woodDark', -7.15, yr(0.76), 4.85, 0.06, 0.07, 0.14, 10);
  postX(0.67, 1, -7.4, 10, 1.75, 0.5, 0.5);

  kitchenBase(mp, y0, 'pressure');
  pressureCooker(mp, -5.74, y0 + 0.84, -5.52);
}

function addPickleJarSafe(ctx, mp, u, y, z) {
  // small safe pickle jar with collider via MP
  mp.cyl('woodDark', u, y, z, 0.14, 0.16, 0.36, 12);
  mp.cyl('curtain', u, y + 0.36, z, 0.12, 0.12, 0.03, 10);
  mp.coll(u, y, z, 0.32, 0.4, 0.32, 'jar');
}
function addWetPatchPuddle(ctx, x, y, z, w, d) {
  addPuddlePatch(ctx, x, y, z, w, d, 4.2);
}


// Balcony household extras (placed along outer parapet leaving center door passage u in [-5.06,-4.25] clear)
export function addBalconyExtras(ctx, k, side, X, hId) {
  const B = ctx.batch, W = ctx.world, y0 = k * 3.0;
  const mp = new MP(ctx, side);
  const yr = (v) => y0 + v;

  // Common balcony hanging birdcage on SOME floors (hung high so bottom > 1.92m -> never walk-through)
  if (hId === 5 || hId === 8 || hId === 2) {
    // Hang beside outer side near parapet at x offset from passage
    const bcx = mp.X(-5.15);
    const cxB = bcx + (side < 0 ? -1.05 : 1.05);
    birdCage(ctx, cxB, yr(2.56), 6.75); // bottom at 2.14m above floor -> well above player head!
  }

  // Balcony floor extras along outer parapet (z ~ 7.12, clear of walkway z in [5.95, 6.85]) at u=-6.2 / -5.65 away from passage u=-4.66
  const potRow = (u0, n, spacing = 0.36) => {
    for (let i = 0; i < n; i++) {
      const uu = u0 + i * spacing, zz = 7.12;
      mp.cyl('brick', uu, y0 - 0.02, zz, 0.12, 0.09, 0.2, 10);
      for (let l = 0; l < 5; l++) mp.box('leaf', uu + rr(-0.08, 0.08), yr(0.24), zz + rr(-0.07, 0.07), 0.12, 0.016, 0.06, { ry: rand() * 3, rz: rr(-0.6, 0.6) });
      mp.coll(uu, y0 - 0.02, zz, 0.24, 0.24, 0.24, 'pot');
    }
  };

  if (hId === 8) {
    // 501 balcony garden: bamboo tomato stakes & extra pots & watering can & blue water barrel
    potRow(-6.55, 5, 0.32);
    // Bamboo stake tripods over outer pots
    for (const uu of [-6.5, -5.8]) {
      mp.tube('woodLight', uu - 0.14, y0, 7.12, uu, y0 + 1.55, 7.1, 0.008, 5);
      mp.tube('woodLight', uu + 0.14, y0, 7.12, uu, y0 + 1.55, 7.1, 0.008, 5);
      mp.tube('woodLight', uu, y0, 6.98, uu, y0 + 1.55, 7.1, 0.008, 5);
    }
    // Blue water storage barrel at SW balcony corner (u=-6.4, z=6.55 -> outside walkway u=-4.66)
    mp.cyl('plasticBlue', -6.4, y0 - 0.02, 6.45, 0.21, 0.21, 0.56, 14, { openEnded: true });
    mp.cyl('waterSurface', -6.4, y0 + 0.42, 6.45, 0.19, 0.19, 0.008, 14);
    mp.coll(-6.4, y0 - 0.02, 6.45, 0.44, 0.58, 0.44, 'barrel');
    // watering can
    mp.cyl('ironGreen', -6.0, y0 - 0.02, 6.42, 0.09, 0.1, 0.18, 10);
    mp.tube('ironGreen', -6.09, y0 + 0.1, 6.42, -6.24, y0 + 0.22, 6.42, 0.012, 5);
  } else if (hId === 5 || hId === 0) {
    potRow(-6.5, 4, 0.34);
    mp.cyl('plasticRed', -6.2, y0 - 0.02, 6.55, 0.14, 0.12, 0.26, 12, { openEnded: true });
    mp.coll(-6.2, y0 - 0.02, 6.55, 0.28, 0.26, 0.28, 'potbucket');
  } else if (hId === 11) {
    // 602 balcony cable coils hung on inner side wall (protected by side parapet/wall collider) & paint bucket
    mp.cyl('plasticYellow', -6.35, y0 - 0.02, 7.05, 0.14, 0.14, 0.3, 12, { openEnded: true }); // paint bucket along parapet
    mp.coll(-6.35, y0 - 0.02, 7.05, 0.28, 0.3, 0.28, 'paintbucket');
  } else {
    potRow(-6.4, 3, 0.36);
  }
  void W; void B; void X;
}








