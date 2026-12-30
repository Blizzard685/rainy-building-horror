import * as THREE from 'three';
import { buildWall, addWallLining, addWallDecal, addAdSticker } from './builder.js';
import { buildWindowAssembly } from './openings.js';
import { placeDoorOnWall, createDoor } from './doors.js';
import { buildApartment } from './apartments.js';
import { addWallPlate, addPickleJar, addClutterPile, addLeakBucket, addStool, addBicycle, addACUnit, addDownspout } from './props.js';
import { rr, ri, pick, rand } from './textures.js';

// Official notice texture (楼道通知 - ironic warning against clutter)
export function makeNoticeTexture(T) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 360;
  const x = c.getContext('2d');
  x.fillStyle = '#d9d4c2'; x.fillRect(0, 0, 256, 360);
  x.fillStyle = '#a8241c'; x.font = 'bold 54px "SimSun", serif'; x.textAlign = 'center';
  x.fillText('通  知', 128, 74);
  x.fillRect(18, 92, 220, 4);
  x.fillStyle = '#22201c'; x.font = '20px "SimSun", serif'; x.textAlign = 'left';
  x.fillText('各住户：', 24, 132);
  x.font = '18px "SimSun", serif';
  x.fillText('请勿在楼道内堆放杂物，', 24, 168);
  x.fillText('堵塞消防安全通道。楼道', 24, 198);
  x.fillText('内声控灯损坏请及时报修。', 24, 228);
  x.fillText('特此通知。', 24, 266);
  x.textAlign = 'right'; x.fillText('社区物业办公室', 232, 306);
  x.fillText('2025年12月', 232, 334);
  // red round stamp
  x.strokeStyle = 'rgba(185,30,24,0.72)'; x.lineWidth = 4;
  x.beginPath(); x.arc(176, 306, 38, 0, Math.PI * 2); x.stroke();
  x.fillStyle = 'rgba(185,30,24,0.7)';
  for (let i = 0; i < 14; i++) x.fillRect(rand() * 256, rand() * 360, rr(2, 9), rr(1, 4));
  for (let i = 0; i < 8; i++) {
    const g = x.createRadialGradient(rand() * 256, 340, 2, 128, 340, 80);
    g.addColorStop(0, 'rgba(100,76,38,0.25)'); g.addColorStop(1, 'rgba(100,76,38,0)');
    x.fillStyle = g; x.fillRect(0, 260, 256, 100);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildMainBuilding(ctx) {
  const B = ctx.batch, W = ctx.world, T = ctx.T;
  const FLOOR_H = 3.0, FLOORS = 6, ROOF_Y = 18.0;
  ctx.noticeMat = new THREE.MeshStandardMaterial({ map: makeNoticeTexture(T), roughness: 0.75, transparent: true, alphaTest: 0.1, polygonOffset: true, polygonOffsetFactor: -3, side: THREE.DoubleSide });
  ctx.noticeMat.userData.decal = true;

  // ---- Foundation plinth around perimeter (from courtyard y=-0.45 up to y=0) ----
  // Solid base blocks under whole building so no void visible anywhere
  // Round 3: stairwell core foundation & slab (expanded apartment wings built in apartments3.js)
  B.addBox('concrete', 0, -0.24, 0, 4.6, 0.44, 12.3, { uvScale: 0.5 });
  B.addBox('terrazzoWet', 0, -0.02, 0, 4.2, 0.05, 11.9, { uvScale: 0.5 });
  W.addFloor(-2.1, 2.1, 0, -6.0, 6.0, 'terrazzo');

  // Moss & water stains along exterior base (墙根青苔与渗水)
  for (let i = 0; i < 26; i++) {
    const sideFace = rand() < 0.5;
    if (sideFace) {
      const x = rr(-10, 10);
      if (Math.abs(x) < 1.4) continue;
      addWallDecal(B, ctx.decalMats.mold, { axis: 'z', coord: 6.15, dir: 1 }, x, -0.45, rr(0.8, 1.8), rr(0.35, 0.7));
    } else {
      const x = rr(-10, 10);
      addWallDecal(B, ctx.decalMats.mold, { axis: 'z', coord: -6.15, dir: -1 }, x, -0.45, rr(0.8, 1.8), rr(0.35, 0.7));
    }
  }

  // ---- Exterior walls per floor ----
  // Ground plinth below first half-landing window (built once)
  buildWall(ctx, { axis: 'x', fixed: -6.0, a: -2.1, b: 2.1, y0: -0.45, h: 1.95, thick: 0.3, mat: 'exterior' });
  for (let k = 0; k < FLOORS; k++) {
    const y0 = k * FLOOR_H;
    for (const side of [-1, 1]) {
      if (!ctx.round3) {
      const X = (x) => (side < 0 ? x : -x); // plan coordinate (negative = west plan)

      // North wall segment for this apartment bay: X in [X(-10.5), X(-2.1)]
      const na0 = Math.min(X(-10.5), X(-2.1)), na1 = Math.max(X(-10.5), X(-2.1));
      const bathWinN = { c: X(-8.6), w: 1.0, b: 1.35, h: 0.85, isWindow: true, frameAlu: false };
      const kitWinN = { c: X(-4.5), w: 1.4, b: 0.95, h: 1.25, isWindow: true, frameAlu: true };
      buildWall(ctx, {
        axis: 'x', fixed: -6.0, a: na0, b: na1, y0, h: 3.0, thick: 0.3, mat: 'exterior',
        openings: [bathWinN, kitWinN]
      });
      buildWindowAssembly(ctx, { axis: 'x', fixed: -6.0, thick: 0.3, c: X(-8.6), w: 1.0, yBottom: y0 + 1.35, h: 0.85, insideDir: 1, frosted: true, curtains: false, acBeside: false });
      buildWindowAssembly(ctx, {
        axis: 'x', fixed: -6.0, thick: 0.3, c: X(-4.5), w: 1.4, yBottom: y0 + 0.95, h: 1.25, insideDir: 1,
        frosted: false, curtains: false, openFrac: 0.65, acBeside: k % 2 === 0, cageStuff: k === 2
      });

      // South wall segment for apartment bay: master window + balcony door opening
      const sa0 = Math.min(X(-10.5), X(-2.1)), sa1 = Math.max(X(-10.5), X(-2.1));
      const mastWinS = { c: X(-8.7), w: 1.5, b: 0.85, h: 1.5, isWindow: true, frameAlu: k % 2 === 0 };
      const balcDoorS = { c: X(-5.1), w: 1.7, b: 0, h: 2.24, frame: true, frameMat: 'aluBlue' };
      buildWall(ctx, {
        axis: 'x', fixed: 6.0, a: sa0, b: sa1, y0, h: 3.0, thick: 0.3, mat: 'exterior',
        openings: [mastWinS, balcDoorS]
      });
      buildWindowAssembly(ctx, {
        axis: 'x', fixed: 6.0, thick: 0.3, c: X(-8.7), w: 1.5, yBottom: y0 + 0.85, h: 1.5, insideDir: -1,
        frosted: false, curtains: true, curtainMat: k % 2 ? 'curtain' : 'curtainBlue', openFrac: 0.42, cageStuff: k === 1 || k === 4, tinRoof: k === 3, acBeside: k % 2 === 1
      });
      // stain streaks below balcony slab on facade
      addWallDecal(B, ctx.decalMats.stain, { axis: 'z', coord: 6.15, dir: 1 }, X(-5.1), y0 - 1.8, 2.6, 1.65);

      // Gable wall X = side * 10.5 (runs along Z)
      const gx = side * 10.5;
      const gOpen = [
        { c: -4.3, w: 1.0, b: 1.4, h: 0.8, isWindow: true, frameAlu: false },
        { c: -1.0, w: 1.4, b: 0.88, h: 1.48, isWindow: true, frameAlu: true },
        { c: 3.0, w: 1.4, b: 0.88, h: 1.48, isWindow: true, frameAlu: false }
      ];
      buildWall(ctx, {
        axis: 'z', fixed: gx, a: -6.0, b: 6.0, y0, h: 3.0, thick: 0.3, mat: 'exterior',
        openings: gOpen
      });
      buildWindowAssembly(ctx, { axis: 'z', fixed: gx, thick: 0.3, c: -4.3, w: 1.0, yBottom: y0 + 1.4, h: 0.8, insideDir: -side, frosted: true, curtains: false });
      buildWindowAssembly(ctx, { axis: 'z', fixed: gx, thick: 0.3, c: -1.0, w: 1.4, yBottom: y0 + 0.88, h: 1.48, insideDir: -side, curtains: true, curtainMat: 'curtain', openFrac: 0.5, acBeside: k % 2 === 0, cageStuff: k === 4 });
      buildWindowAssembly(ctx, { axis: 'z', fixed: gx, thick: 0.3, c: 3.0, w: 1.4, yBottom: y0 + 0.88, h: 1.48, insideDir: -side, curtains: true, curtainMat: 'curtainBlue', openFrac: 0.55, acBeside: k % 2 === 1 });

      // ---- Interior finish linings on inner faces of exterior & stairwell walls (so inside never shows exterior brick texture) ----
      const roomWall = (k + (side > 0 ? 1 : 0)) % 3 === 0 ? 'wallpaper' : ((k + (side > 0 ? 1 : 0)) % 3 === 1 ? 'roomWhite' : 'roomPink');
      // South inner face (Z = 5.85, normal -Z into apartment)
      addWallLining(B, roomWall, 'x', 5.85, -1, ...sort2(X(-10.35), X(-2.2)), y0, 2.84, [
        { c: X(-8.7), w: 1.5, b: 0.85, h: 1.5 }, { c: X(-5.1), w: 1.7, b: 0, h: 2.24 }
      ], 0.012);
      // Gable inner face outside bathroom (Z in [-2.67, 5.85], face at X = side*10.35 normal into apartment = -side)
      addWallLining(B, roomWall, 'z', X(-10.35), -side, -2.67, 5.85, y0, 2.84, [
        { c: -1.0, w: 1.4, b: 0.88, h: 1.48 }, { c: 3.0, w: 1.4, b: 0.88, h: 1.48 }
      ], 0.012);
      // Bath gable above tile (y0+1.7..y0+2.84)
      addWallLining(B, 'plaster', 'z', X(-10.35), -side, -5.85, -2.67, y0 + 1.7, 1.14, [
        { c: -4.3, w: 1.0, b: -0.3, h: 0.8 }
      ], 0.012);
      // North wall inside living? North wall only borders bath & kitchen (both lined) -> done.
      // Stairwell wall inner face inside apartment (plane X = X(-2.2), normal into apartment = side? For west X=-2.2 interior is X<-2.2 => side=-1 -> normal = side!)
      const swFace = X(-2.2), swDir = side;
      // dado band on living/hallway portion Z in [-2.6, 5.85]
      addWallLining(B, 'dado', 'z', swFace, swDir, -2.6, 5.85, y0, 1.15, [{ c: 1.1, w: 0.92, b: 0, h: 2.08 }], 0.012);
      addWallLining(B, 'plaster', 'z', swFace, swDir, -2.6, 5.85, y0 + 1.15, 1.69, [{ c: 1.1, w: 0.92, b: -1.15, h: 2.08 }], 0.012);
      // kitchen part Z in [-5.85, -2.6] tile up to 1.5, paint above
      addWallLining(B, 'tileKitchen', 'z', swFace, swDir, -5.85, -2.6, y0, 1.5, [], 0.012);
      addWallLining(B, 'roomWhite', 'z', swFace, swDir, -5.85, -2.6, y0 + 1.5, 1.34, [], 0.012);

      // ---- Build Apartment interior & Balcony ----
      buildApartment(ctx, k, side);

      } // end if (!ctx.round3)
    } // end side loop

    // ---- Stairwell side walls X = +/-2.1 ----
    for (const sx of [-2.1, 2.1]) {
      // Landing + south foyer portion Z in [-0.4, 6.0] with apartment entry door at Z=1.1
      buildWall(ctx, {
        axis: 'z', fixed: sx, a: -0.4, b: 6.0, y0, h: 3.0, thick: 0.2,
        mat: 'plaster', dadoMat: 'dado', dadoH: 1.15, skirtMat: 'skirting',
        openings: [{ c: 1.1, w: 0.92, b: 0, h: 2.08, frame: true, frameMat: 'ironGreen' }]
      });
      // Flight zone Z in [-2.9, -0.4] solid upper plaster; sloped dado quad added separately
      buildWall(ctx, {
        axis: 'z', fixed: sx, a: -2.9, b: -0.4, y0, h: (k < FLOORS - 1 ? 4.55 : 6.3), thick: 0.2,
        mat: 'plaster', dadoMat: null
      });
      // Sloped green dado following stairs on inner face of stairwell wall
      const innerX = sx > 0 ? sx - 0.104 : sx + 0.104;
      const dirIn = sx > 0 ? -1 : 1;
      if (sx < 0) {
        // West side = Flight A rising north from Z=-0.4 (baseY) to Z=-2.9 (baseY+1.5)
        addSlopedDado(B, innerX, dirIn, -0.4, y0 + 0.03, -2.9, y0 + 1.53, 1.1);
      } else {
        // East side = Flight B rising south from Z=-2.9 (baseY+1.5) to Z=-0.4 (baseY+3.0)
        addSlopedDado(B, innerX, dirIn, -2.9, y0 + 1.53, -0.4, y0 + 3.03, 1.1);
      }
      // Half-landing portion Z in [-5.85, -2.9]
      const topHalfY = (k < FLOORS - 1) ? (k * FLOOR_H + 1.5) : 16.5;
      const segH = k < FLOORS - 1 ? 3.0 : 4.8;
      buildWall(ctx, {
        axis: 'z', fixed: sx, a: -5.85, b: -2.9, y0: topHalfY, h: segH, thick: 0.2,
        mat: 'plaster', dadoMat: 'dado', dadoH: 1.15, skirtMat: 'skirting'
      });
    }

    // ---- Stairwell north wall bay X in [-2.1, 2.1] ----
    if (k < FLOORS - 1) {
      const wy0 = k * FLOOR_H + 1.5;
      buildWall(ctx, {
        axis: 'x', fixed: -6.0, a: -2.1, b: 2.1, y0: wy0, h: 3.0, thick: 0.3, mat: 'exterior',
        openings: [{ c: 0, w: 1.5, b: 0.85, h: 1.3, isWindow: true, frameAlu: false }]
      });
      buildWindowAssembly(ctx, { axis: 'x', fixed: -6.0, thick: 0.3, c: 0, w: 1.5, yBottom: wy0 + 0.85, h: 1.3, insideDir: 1, curtains: false, frosted: false, bars: true });
      // Inner plaster & dado lining on north wall face Z=-5.85 around window
      addWallLining(B, 'dado', 'x', -5.85, 1, -2.0, 2.0, wy0, 1.15, [{ c: 0, w: 1.5, b: 0.85, h: 1.3 }], 0.012);
      addWallLining(B, 'plaster', 'x', -5.85, 1, -2.0, 2.0, wy0 + 1.15, 1.85, [{ c: 0, w: 1.5, b: -0.3, h: 1.3 }], 0.012);
    } else {
      // Top flight (6F -> roof) north wall lower segment (half-landing 16.5 window) + penthouse upper window segment
      buildWall(ctx, {
        axis: 'x', fixed: -6.0, a: -2.1, b: 2.1, y0: 16.5, h: 2.5, thick: 0.3, mat: 'exterior',
        openings: [{ c: 0, w: 1.5, b: 0.85, h: 1.3, isWindow: true, frameAlu: false }]
      });
      buildWindowAssembly(ctx, { axis: 'x', fixed: -6.0, thick: 0.3, c: 0, w: 1.5, yBottom: 17.35, h: 1.3, insideDir: 1, curtains: false, frosted: false, bars: true });
      addWallLining(B, 'dado', 'x', -5.85, 1, -2.0, 2.0, 16.5, 1.15, [{ c: 0, w: 1.5, b: 0.85, h: 1.3 }], 0.012);
      addWallLining(B, 'plaster', 'x', -5.85, 1, -2.0, 2.0, 17.65, 1.35, [{ c: 0, w: 1.5, b: -0.3, h: 1.3 }], 0.012);
      buildWall(ctx, {
        axis: 'x', fixed: -6.0, a: -2.1, b: 2.1, y0: 19.0, h: 2.3, thick: 0.3, mat: 'exterior',
        openings: [{ c: 0, w: 1.1, b: 0.25, h: 1.0, isWindow: true, frameAlu: true }]
      });
      buildWindowAssembly(ctx, { axis: 'x', fixed: -6.0, thick: 0.3, c: 0, w: 1.1, yBottom: 19.25, h: 1.0, insideDir: 1, curtains: false, frosted: false, bars: true });
      addWallLining(B, 'plaster', 'x', -5.85, 1, -2.0, 2.0, 19.0, 2.14, [{ c: 0, w: 1.1, b: 0.25, h: 1.0 }], 0.012);
    }

    // ---- Stairwell south foyer outer wall Z = 6.0, X in [-2.1, 2.1] ----
    if (k === 0) {
      buildWall(ctx, {
        axis: 'x', fixed: 6.0, a: -2.1, b: 2.1, y0: 0, h: 3.0, thick: 0.3,
        mat: 'exterior', dadoMat: null,
        openings: [{ c: 0, w: 1.56, b: 0, h: 2.2, frame: true, frameMat: 'ironGreen' }]
      });
      addWallLining(B, 'dado', 'x', 5.85, -1, -2.0, 2.0, 0, 1.15, [{ c: 0, w: 1.56, b: 0, h: 2.2 }], 0.012);
      addWallLining(B, 'plaster', 'x', 5.85, -1, -2.0, 2.0, 1.15, 1.69, [{ c: 0, w: 1.56, b: -1.15, h: 2.2 }], 0.012);
      // Unit iron security gate (push inward into 1F foyer — 推开单元门走进去)
      const gate = placeDoorOnWall(ctx, {
        id: 'unit-gate', axis: 'x', fixed: 6.0, c: 0, w: 1.56, y: 0,
        hingeSide: 'start', swingDir: 'N', openMag: 1.46, initialFrac: 0,
        matKey: 'doorGreen', label: '单元防盗铁门（推开进入）', isGate: true, unitGate: true
      });
      gate.noAutoClose = false;
      // Couplets & 福 on courtyard face around entrance door
      const pair = ['一帆风顺年年好', '万事如意步步高', '吉星高照'];
      const mU = paperMat(ctx, T.getCouplet(pair[0], { fade: 0.35 }));
      const mD = paperMat(ctx, T.getCouplet(pair[1], { fade: 0.35 }));
      addWallPlate(ctx, mU, 'x', 6.15, 1, -1.08, 1.38, 0.21, 1.6, { offset: 0.016, tilt: 0.02 });
      addWallPlate(ctx, mD, 'x', 6.15, 1, 1.08, 1.38, 0.21, 1.6, { offset: 0.016, tilt: -0.025 });
      addWallPlate(ctx, paperMat(ctx, T.makeHengpi(pair[2], 0.35)), 'x', 6.15, 1, 0, 2.36, 0.74, 0.19, { offset: 0.016 });
      // Unit number plate "一单元" above/beside
      const unitCanvas = document.createElement('canvas'); unitCanvas.width = 256; unitCanvas.height = 128;
      const ux = unitCanvas.getContext('2d');
      ux.fillStyle = '#1b3329'; ux.fillRect(0, 0, 256, 128);
      ux.strokeStyle = '#cfc8b0'; ux.lineWidth = 5; ux.strokeRect(6, 6, 244, 116);
      ux.fillStyle = '#e0dac4'; ux.font = 'bold 58px "SimHei", sans-serif'; ux.textAlign = 'center'; ux.textBaseline = 'middle';
      ux.fillText('一单元', 128, 66);
      const unitTex = new THREE.CanvasTexture(unitCanvas); unitTex.colorSpace = THREE.SRGBColorSpace;
      addWallPlate(ctx, unitTex, 'x', 6.15, 1, 1.55, 1.85, 0.36, 0.18, { offset: 0.016 });

      // Intercom / 门禁 box beside gate with tiny green button
      B.addBox('ironGreen', 1.22, 1.38, 5.82, 0.16, 0.26, 0.06);
      B.addBox('plasticBlack', 1.22, 1.42, 5.785, 0.1, 0.08, 0.01);
      B.addBox('ledGreen', 1.22, 1.3, 5.785, 0.025, 0.025, 0.012);

      // Green iron mailboxes bank on south foyer wall west of gate (inside foyer)
      B.addBox('ironGreen', -1.38, 1.42, 5.72, 0.92, 0.62, 0.22);
      for (let r = 0; r < 3; r++) for (let c2 = 0; c2 < 4; c2++) {
        const mx = -1.71 + c2 * 0.22, my = 1.22 + r * 0.19;
        B.addBox('ironGreen', mx, my, 5.605, 0.2, 0.17, 0.01);
        B.addBox('ironDark', mx, my + 0.05, 5.598, 0.13, 0.015, 0.01);
      }
      W.addCollider(-1.86, -0.9, 1.1, 1.74, 5.6, 5.85, 'mailboxes');
    } else {
      buildWall(ctx, {
        axis: 'x', fixed: 6.0, a: -2.1, b: 2.1, y0, h: 3.0, thick: 0.3,
        mat: 'exterior', dadoMat: null,
        openings: [{ c: 0, w: 1.5, b: 0.85, h: 1.5, isWindow: true, frameAlu: k % 2 === 0 }]
      });
      buildWindowAssembly(ctx, { axis: 'x', fixed: 6.0, thick: 0.3, c: 0, w: 1.5, yBottom: y0 + 0.85, h: 1.5, insideDir: -1, curtains: false, frosted: false, bars: true });
      // inner dado & plaster linings on foyer south wall around window
      addWallLining(B, 'dado', 'x', 5.85, -1, -2.0, 2.0, y0, 1.15, [{ c: 0, w: 1.5, b: 0.85, h: 1.5 }], 0.012);
      addWallLining(B, 'plaster', 'x', 5.85, -1, -2.0, 2.0, y0 + 1.15, 1.69, [{ c: 0, w: 1.5, b: -0.3, h: 1.5 }], 0.012);
      // windowsill clutter (old bottles / ashtray / transistor radio on 3F)
      if (k === 2) {
        B.addBox('woodMid', -0.25, y0 + 0.93, 5.88, 0.34, 0.16, 0.12);
        B.addBox('chrome', -0.2, y0 + 0.95, 5.81, 0.12, 0.06, 0.01);
      }
      for (let b = 0; b < 2; b++) B.addCyl('glassFrost', 0.45 + b * 0.14, y0 + 0.85, 5.88, 0.035, 0.035, 0.21, 10);
    }

    // ---- Floor landing & half-landing slabs, stairs, details ----
    buildStairStory(ctx, k, y0);
  }

  // ---- Exterior downspouts on corners & mid-facade ----
  const dsPositions = [
    [-26.75, 6.36, 'z', 1], [26.75, 6.36, 'z', 1], [-26.75, -10.78, 'z', -1], [26.75, -10.78, 'z', -1],
    [-14.5, -10.78, 'z', -1], [14.5, -10.78, 'z', -1],
    [-2.35, 6.36, 'z', 1], [2.35, 6.36, 'z', 1]
  ];
  for (const [x, z, fa, fd] of dsPositions) {
    const info = addDownspout(ctx, x, z, fa, fd, 18.3);
    ctx.dripSources.push({ pos: [info.pos[0], 0.2, info.pos[2]], rate: 9.0, splashY: -0.44, type: 'downspout' });
  }

  // ---- Roof & rooftop terrace ----
  buildRoof(ctx);
}

function sort2(a, b) { return a < b ? [a, b] : [b, a]; }

function paperMat(ctx, tex) {
  if (!ctx._pm) ctx._pm = new Map();
  if (ctx._pm.has(tex)) return ctx._pm.get(tex);
  const m = new THREE.MeshStandardMaterial({
    map: tex, transparent: true, alphaTest: 0.25, roughness: 0.78,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3
  });
  ctx._pm.set(tex, m);
  return m;
}

// Sloped dado band quad along a stair flight on wall face x = innerX (normal dirIn along X)
function addSlopedDado(B, innerX, dirIn, z0, y0, z1, y1, height) {
  // bottom & top sloped quads: dado band from (z0,y0) to (z1,y1) and +height
  const pts = [
    [innerX + dirIn * 0.003, y0, z0],
    [innerX + dirIn * 0.003, y1, z1],
    [innerX + dirIn * 0.003, y1 + height, z1],
    [innerX + dirIn * 0.003, y0 + height, z0]
  ];
  emitWallQuadX(B, 'dado', innerX, dirIn, pts, [[0, 0], [2, 0], [2, 0.7], [0, 0.7]], 0.5);
  // trim line at top of sloped dado
  const t = 0.022;
  const tpts = [
    [innerX + dirIn * 0.007, y0 + height - t / 2, z0],
    [innerX + dirIn * 0.007, y1 + height - t / 2, z1],
    [innerX + dirIn * 0.007, y1 + height + t / 2, z1],
    [innerX + dirIn * 0.007, y0 + height + t / 2, z0]
  ];
  emitWallQuadX(B, 'dadoTrim', innerX, dirIn, tpts, [[0, 0], [2, 0], [2, 0.05], [0, 0.05]], 1);
}

function emitWallQuadX(B, mat, planeX, dirX, pts, uvs) {
  const v0 = new THREE.Vector3(...pts[0]), v1 = new THREE.Vector3(...pts[1]), v2 = new THREE.Vector3(...pts[2]);
  const n = v1.sub(v0).cross(v2.sub(v0));
  if (n.x * dirX < 0) B.addQuad(mat, pts[0], pts[3], pts[2], pts[1], uvs[0], uvs[3], uvs[2], uvs[1]);
  else B.addQuad(mat, pts[0], pts[1], pts[2], pts[3], uvs[0], uvs[1], uvs[2], uvs[3]);
}

function buildStairStory(ctx, k, baseY) {
  const B = ctx.batch, W = ctx.world;
  const FLOOR_H = 3.0, halfY = baseY + 1.5;
  const N = 9, h = 1.5 / N, dRun = 2.5 / N;

  // Half-landing slab (Z in [-5.85, -2.9]) — ONLY the 0.16m slab itself, no masonry block hanging into air below
  B.addBox('concrete', 0, halfY - 0.09, -4.375, 4.2, 0.16, 2.95);
  B.addBox('terrazzoWet', 0, halfY - 0.004, -4.375, 4.02, 0.01, 2.95, { uvScale: 0.5 });
  W.addFloor(-2.05, 2.05, halfY, -5.85, -2.9, 'terrazzo');

  // Floor landing + foyer slab (Z in [-0.4, 6.0], top y = baseY) — skip building duplicate on k=0? fine thin finish layer
  B.addBox('concrete', 0, baseY - 0.08, 2.8, 4.2, 0.14, 6.4);
  B.addBox('terrazzoWet', 0, baseY - 0.004, 2.8, 4.02, 0.01, 6.4, { uvScale: 0.5 });
  W.addFloor(-2.05, 2.05, baseY, -0.4, 6.0, 'terrazzo');

  // Ceiling beam (过梁) between landing & south foyer at Z = 2.0
  B.addBox('concrete', 0, baseY + 2.67, 2.0, 4.1, 0.32, 0.28, { uvScale: 0.5 });

  // Flights: A (west, Z -0.4 -> -2.9 rising) & B (east, Z -2.9 -> -0.4 rising)
  buildFlight(ctx, -1, baseY, h, dRun, N, -0.4, -2.9, 0, 1.5); // Flight A
  buildFlight(ctx, 1, baseY, h, dRun, N, -2.9, -0.4, 1.5, 3.0); // Flight B

  // ---- Stairwell lighting ----
  // Landing ceiling lamp (sound-activated on most floors, bare bulb or enamel shade)
  const landKind = 'sound';
  ctx.addLamp({
    pos: [0, baseY + 2.55, 0.95], color: 0xffb454, intensity: 1.25, distance: 9.5,
    kind: landKind, zone: 'stairwell', shade: k % 2 === 0, pullCord: true, hangLen: 0.25
  });
  // Half-landing lamp (sound-activated or faulty; slightly cooler dim tint on a couple floors)
  const halfKind = 'sound';
  ctx.addLamp({
    pos: [0.2, halfY + 2.56, -4.35], color: 0xffc06a, intensity: 1.1, distance: 9,
    kind: halfKind, zone: 'stairwell', shade: false, pullCord: true, hangLen: 0.2
  });
  // Foyer south end small wall lamp on floors (dim)
  if (k > 0 && k % 2 === 0) {
    ctx.addLamp({
      pos: [-1.75, baseY + 2.2, 4.3], color: 0xffc477, intensity: 0.65, distance: 6,
      kind: 'sound', zone: 'stairwell', wallMount: [1, 0, 0], bulb: true
    });
  }

  // ---- Stairwell clutter & life traces on floor landing & south foyer ----
  // Pattern varies per floor; central walking lanes kept clear:
  // Safe zones: Z in [2.6, 5.4] near X = +/-1.55, and corners of landing Z in [2.6, 5.4]
  if (k === 0) {
    // 1F entrance: bicycle, honeycomb coal stack (蜂窝煤), mop/brooms, wet puddle & footprints
    addBicycle(ctx, -1.5, 0, 3.85, 0.08, false);
    // stack of honeycomb briquettes in SE foyer corner
    for (let row = 0; row < 4; row++) {
      for (let i = 0; i < 4 - (row % 2); i++) {
        B.addCyl('ironDark', 1.25 + i * 0.13 + (row % 2) * 0.06, 0.06 + row * 0.12, 5.35, 0.06, 0.06, 0.12, 10);
      }
    }
    B.addBox('plasticBlue', 1.45, 0.56, 5.35, 0.62, 0.02, 0.35, { rz: 0.05 }); // plastic sheet over coal
    W.addCollider(1.18, 1.78, 0, 0.6, 5.12, 5.58, 'coal');
    // mops & brooms leaning by east pipe
    B.addTube('woodLight', [1.82, 0.1, 2.65], [1.92, 1.45, 2.45], 0.015, 6);
    B.addBox('curtain', 1.82, 0.12, 2.65, 0.14, 0.24, 0.14);
    B.addTube('bamboo' in ctx.materials ? 'bamboo' : 'woodLight', [1.7, 0.05, 2.55], [1.88, 1.35, 2.4], 0.012, 6);
    // wet tracked-in rain water near gate
    ctx.puddlePatchFn && ctx.puddlePatchFn(0, 0.012, 5.0, 1.5, 1.6, 2.2);
    ctx.puddlePatchFn && ctx.puddlePatchFn(0.3, 0.013, 3.6, 1.1, 1.8, 3.7);

    // Sound switch by gate inside foyer
    B.addBox('plasticWhite', 0.98, 1.32, 5.82, 0.09, 0.09, 0.03);
    ctx.switches.push({ pos: new THREE.Vector3(0.98, 1.32, 5.85), meshBox: null, label: '声控灯开关' });

    // Leaking pipe corner in 1F foyer with red basin
    const bk = addLeakBucket(ctx, -1.65, 0, 2.55, baseY + 2.84, { r: 0.2 });
    ctx.dripSources.push({ pos: [bk.x, bk.topY, bk.z], rate: 1.35, splashY: bk.y, type: 'basin', basin: true });
  } else {
    // Alternate clutter piles on left or right side of south foyer
    const sideCl = k % 2 === 1 ? -1 : 1;
    addClutterPile(ctx, sideCl * 1.5, baseY, 3.5, sideCl * -0.15, 0.92, {});
    // pickle jars near landing corner
    addPickleJar(ctx, -sideCl * 1.72, baseY, 2.6);
    if (k % 2 === 0) addPickleJar(ctx, -sideCl * 1.68, baseY, 3.08);
    // cardboard stack near south window corner
    B.addBox('cardboard', -sideCl * 1.48, baseY + 0.22, 5.25, 0.58, 0.44, 0.46, { ry: 0.15 });
    B.addBox('cardboard', -sideCl * 1.5, baseY + 0.6, 5.24, 0.5, 0.32, 0.4, { ry: -0.1 });
    W.addCollider(-sideCl * 1.48 - 0.32, -sideCl * 1.48 + 0.32, baseY, baseY + 0.78, 4.98, 5.52, 'boxes');
    // broken wooden stool / old chair
    addStool(ctx, sideCl * 1.55, baseY, 4.85, k % 2 ? 'plasticBlue' : 'plasticRed');
    // umbrella dripping by neighbor door (outside door path slightly south)
    B.addCyl('plasticBlue', sideCl * 1.72, baseY, 1.95, 0.11, 0.1, 0.36, 10, { openEnded: true });
    B.addTube('ironDark', [sideCl * 1.72, baseY + 0.05, 1.95], [sideCl * 1.7, baseY + 0.78, 1.93], 0.01, 5);
    ctx.dripSources.push({ pos: [sideCl * 1.7, baseY + 0.36, 1.95], rate: 0.9, splashY: baseY, type: 'umbrella' });

    // Special storytelling items on specific floors
    if (k === 2) {
      // 3F: child tricycle + fish tank on wooden crate
      B.addBox('woodMid', 1.5, baseY + 0.2, 4.2, 0.5, 0.4, 0.4);
      B.addBox('glass', 1.5, baseY + 0.56, 4.2, 0.44, 0.32, 0.3);
      B.addBox('waterSurface', 1.5, baseY + 0.58, 4.2, 0.4, 0.12, 0.26);
      W.addCollider(1.22, 1.78, baseY, baseY + 0.75, 3.98, 4.42, 'fishtank');
    }
    if (k === 4) {
      // 5F: old CRT TV abandoned in foyer (dead screen) + bundled newspapers
      B.addBox('tvShell', -1.5, baseY + 0.58, 4.35, 0.56, 0.44, 0.44);
      B.addBox('glass', -1.5, baseY + 0.58, 4.57, 0.42, 0.32, 0.01);
      B.addBox('curtain', -1.2, baseY + 0.15, 4.9, 0.45, 0.3, 0.34);
    }

    // Milk boxes mounted beside doors on stairwell wall (between door jamb and wall edge)
    for (const dx of [-2.0, 2.0]) {
      if ((k + (dx > 0 ? 1 : 0)) % 2 === 0) {
        const faceDir = dx < 0 ? 1 : -1;
        B.addBox('plasticWhite', dx + faceDir * 0.08, baseY + 1.25, 0.22, 0.15, 0.24, 0.18);
        B.addBox('plasticRed', dx + faceDir * 0.158, baseY + 1.28, 0.22, 0.005, 0.04, 0.14);
      }
    }

    // Active water seepage & bucket on selected landings (3F, 5F corner under pipe)
    if (k === 2 || k === 4) {
      const bx = k === 2 ? 1.78 : -1.78;
      const bk = addLeakBucket(ctx, bx, baseY, -0.08, baseY + 2.84, { r: 0.19, mat: k === 2 ? 'plasticBlue' : 'plasticRed' });
      ctx.dripSources.push({ pos: [bk.x, bk.topY, bk.z], rate: 1.6, splashY: bk.y, type: 'basin', basin: true });
      ctx.puddlePatchFn && ctx.puddlePatchFn(bx, baseY + 0.011, -0.05, 0.9, 0.8, k);
      // leak streak decal down stairwell wall above bucket
      addWallDecal(B, ctx.decalMats.leak, { axis: 'x', coord: bx > 0 ? 2.0 : -2.0, dir: bx > 0 ? -1 : 1 }, -0.08, baseY + 0.9, 0.6, 1.94);
    }
  }

  // Heavy clusters of small ads & official notices on stairwell walls (1.1..1.9m height)
  // West & east walls of floor landing north of doors (Z in [-0.35, 0.55])
  const adFaceW = { axis: 'x', coord: -2.0, dir: 1 };
  const adFaceE = { axis: 'x', coord: 2.0, dir: -1 };
  for (let i = 0; i < 14; i++) {
    const u = rr(-0.32, 0.5);
    addAdSticker(B, ctx.decalMats, (i % 2 === 0) ? adFaceW : adFaceE, u, baseY + rr(1.1, 1.85), rr(0.14, 0.23), rr(0.18, 0.28), 0.28);
  }
  // ads on foyer walls near unit gate on 1F and around landings
  if (k === 0) {
    const fInW = { axis: 'z', coord: 5.85, dir: -1 };
    for (let i = 0; i < 12; i++) addAdSticker(B, ctx.decalMats, fInW, rr(-1.9, -0.9), rr(1.2, 1.9), rr(0.15, 0.23), rr(0.2, 0.3), 0.3);
  }
  // Wall sound-activated light switches (白色胶木开关盒 + “声控”标签) beside entry doors on stairwell walls
  for (const sxp of [-2.0, 2.0]) {
    const dOut = sxp < 0 ? 1 : -1; // normal into stairwell
    B.addBox('plasticWhite', sxp + dOut * 0.014, baseY + 1.32, 0.48, 0.024, 0.09, 0.09);
    B.addBox('porcelain', sxp + dOut * 0.03, baseY + 1.32, 0.48, 0.014, 0.042, 0.042);
    ctx.switches.push({ pos: new THREE.Vector3(sxp + dOut * 0.03, baseY + 1.32, 0.48), label: '楼道声控开关' });
  }

  // Official notice pasted on landing wall (ironic 禁止堆放杂物 notice) — axis 'z' plane X = fixed, u = Z
  addWallPlate(ctx, ctx.noticeMat, 'z', k % 2 === 0 ? -2.0 : 2.0, k % 2 === 0 ? 1 : -1, 3.0, baseY + 1.52, 0.34, 0.48, { offset: 0.014, tilt: 0.02 });

  // Mold & damp stains in stairwell corners & ceiling corners
  for (const mx of [-2.0, 2.0]) {
    const dir = mx < 0 ? 1 : -1;
    addWallDecal(B, ctx.decalMats.mold, { axis: 'x', coord: mx, dir }, rr(-5.4, -3.2), baseY + 1.5, rr(0.7, 1.2), rr(0.4, 0.7));
    if (k % 2 === 1) addWallDecal(B, ctx.decalMats.leak, { axis: 'x', coord: mx, dir }, rr(2.8, 5.2), baseY + 0.9, rr(0.5, 0.8), 1.9);
  }

  // Half-landing specific details: window, bucket under drip, gas/water riser pipes, poster remnants
  buildHalfLandingDetails(ctx, k, halfY);
}

function buildFlight(ctx, sideX, baseY, h, dRun, N, zStart, zEnd, yStartRel, yEndRel) {
  const B = ctx.batch, W = ctx.world;
  const x0 = sideX < 0 ? -1.96 : 0.12, x1 = sideX < 0 ? -0.12 : 1.96;
  const zDir = Math.sign(zEnd - zStart); // +1 south or -1 north

  for (let i = 0; i < N; i++) {
    const za = zStart + zDir * i * dRun;       // back edge of this step (south for A, north for B)
    const zb = zStart + zDir * (i + 1) * dRun; // front edge / riser at far side
    const zMin = Math.min(za, zb), zMax = Math.max(za, zb);
    const top = baseY + yStartRel + (i + 1) * h;
    const bottom = top - 0.20; // buried above sloped soffit plane (slab thickness 0.24)
    // Riser + body (concrete), using worldUV false for consistent riser texture
    B.addBox('concrete', (x0 + x1) / 2, (bottom + top) / 2, (zMin + zMax) / 2, x1 - x0, top - bottom, zMax - zMin, { uvScale: 0.7 });
    // glossy worn cement tread surface overlay (slight sheen from tracked-in rain)
    B.addBox('stairTop', (x0 + x1) / 2, top - 0.002, (zMin + zMax) / 2, x1 - x0 - 0.01, 0.005, zMax - zMin - 0.01, { uvScale: 0.55, worldUV: false });
    // 2 dark anti-slip grooves near nosing (nosing is edge closest to approach: za side!)
    const noseZ = za - zDir * 0.045;
    for (const off of [0, -zDir * 0.036]) {
      B.addBox('stairGroove', (x0 + x1) / 2, top + 0.0008, noseZ + off, x1 - x0 - 0.2, 0.002, 0.009, { uvScale: 1 });
    }
    W.addFloor(x0, x1, top, zMin, zMax, 'cement');
  }

  // Sloped underside soffit plane (concrete slab underside, offset -0.24 perpendicular-ish below tread line)
  const yA = baseY + yStartRel - 0.22, yB = baseY + yEndRel - 0.22;
  const xLo = x0 + 0.01, xHi = x1 - 0.01;
  // quad corners: (zStart, yA), (zEnd, yB)
  const q = sideX < 0
    ? [[xLo, yA, zStart], [xHi, yA, zStart], [xHi, yB, zEnd], [xLo, yB, zEnd]]
    : [[xHi, yA, zStart], [xLo, yA, zStart], [xLo, yB, zEnd], [xHi, yB, zEnd]];
  // orient downward normal (-Y)
  B.addQuad('concrete', q[0], q[1], q[2], q[3], [0, 0], [1, 0], [1, 1], [0, 1]);
  B.addQuad('concrete', q[1], q[0], q[3], q[2], [1, 0], [0, 0], [0, 1], [1, 1]); // double-sided safety for underside

  // Side stringer fascia triangles/strips closing flight sides along slope
  for (const sx of [x0, x1]) {
    const p0 = [sx, baseY + yStartRel + 0.02, zStart], p1 = [sx, baseY + yEndRel + 0.02, zEnd];
    const p2 = [sx, yB, zEnd], p3 = [sx, yA, zStart];
    B.addQuad('concrete', p0, p1, p2, p3);
    B.addQuad('concrete', p3, p2, p1, p0);
  }

  // Inner handrail & balusters on well side
  const xr = sideX < 0 ? -0.11 : 0.11;
  const yr0 = baseY + yStartRel + 0.92, yr1 = baseY + yEndRel + 0.92;
  B.addTube('ironGreen', [xr, yr0, zStart], [xr, yr1, zEnd], 0.026, 8);
  B.addTube('rust', [xr, yr0 - 0.62, zStart], [xr, yr1 - 0.62, zEnd], 0.016, 6);
  // vertical bars every ~0.13m in Z
  const spanZ = Math.abs(zEnd - zStart);
  const nb = Math.floor(spanZ / 0.125);
  for (let b = 0; b <= nb; b++) {
    const t = b / nb;
    const z = zStart + (zEnd - zStart) * t;
    const stepIdx = Math.min(N - 1, Math.max(0, Math.floor(t * N)));
    const treadTop = baseY + yStartRel + (stepIdx + 1) * h;
    const railY = yr0 + (yr1 - yr0) * t;
    B.addTube('rust', [xr, treadTop, z], [xr, railY, z], 0.011, 5);
  }
  // sloped green skirting board on wall side of steps (靠墙踢脚)
  const wx = sideX < 0 ? -1.97 : 1.97;
  const sPts = [
    [wx, baseY + yStartRel, zStart], [wx, baseY + yEndRel, zEnd],
    [wx, baseY + yEndRel + 0.13, zEnd], [wx, baseY + yStartRel + 0.13, zStart]
  ];
  B.addQuad('dado', ...sPts);
  B.addQuad('dado', sPts[3], sPts[2], sPts[1], sPts[0]);

  // Colliders preventing entering central stairwell shaft from either side
  const colMinX = sideX < 0 ? -0.15 : 0.08, colMaxX = sideX < 0 ? -0.08 : 0.15;
  W.addCollider(colMinX, colMaxX, baseY, baseY + 5.4, -2.92, -0.38, 'wellrail');

  // Wall-mounted handrail on outer wall side (靠墙铁扶手 with brackets)
  const hx = sideX < 0 ? -1.88 : 1.88;
  B.addTube('ironDark', [hx, yr0 - 0.05, zStart], [hx, yr1 - 0.05, zEnd], 0.021, 8);
  for (let b = 0; b <= 4; b++) {
    const t = b / 4;
    const z = zStart + (zEnd - zStart) * t, y = yr0 + (yr1 - yr0) * t - 0.05;
    const wallX = sideX < 0 ? -2.0 : 2.0;
    B.addTube('ironDark', [hx, y, z], [wallX, y - 0.04, z], 0.01, 5);
  }
}

function buildHalfLandingDetails(ctx, k, halfY) {
  const B = ctx.batch, W = ctx.world;

  // Vertical heating/water riser pipes in NE & SW stairwell corners running continuously (added once for k==0 full height)
  if (k === 0) {
    for (const [px, pz, m] of [[-1.78, -5.58, 'pipeGalv'], [-1.64, -5.58, 'rust'], [1.76, -5.6, 'pipeYellow'], [1.88, 5.62, 'pipeGalv']]) {
      B.addTube(m, [px, -0.3, pz], [px, 18.6, pz], m === 'pipeYellow' ? 0.032 : 0.045, 10);
      for (let y = 0.4; y < 18.2; y += 2.95) B.addCyl('ironDark', px, y, pz, (m === 'pipeYellow' ? 0.04 : 0.055), (m === 'pipeYellow' ? 0.04 : 0.055), 0.05, 10);
      W.addCollider(px - 0.08, px + 0.08, -0.3, 18.6, pz - 0.08, pz + 0.08, 'riser');
    }
    // Yellow gas pipe running along 1F half-landing wall with valve & red handle
    B.addTube('pipeYellow', [-1.98, 0.95, -5.2], [1.98, 0.95, -5.2], 0.02, 8);
    B.addCyl('ironDark', -1.1, 0.95, -5.2, 0.04, 0.04, 0.1, 8, { rz: Math.PI / 2 });
    B.addBox('plasticRed', -1.1, 1.04, -5.2, 0.09, 0.015, 0.025);
  }

  // Corner leak & red basin under half-landing window on floors k=1, 3, 5 (dripping with echoing tink sound!)
  if (k === 1 || k === 3 || k === 5) {
    const bx = k === 3 ? -1.45 : 1.38;
    const bk = addLeakBucket(ctx, bx, halfY, -5.25, halfY + 2.84, { r: 0.21 });
    ctx.dripSources.push({ pos: [bk.x, bk.topY, bk.z], rate: 1.8, splashY: bk.y, type: 'basin', basin: true });
    ctx.puddlePatchFn && ctx.puddlePatchFn(bx, halfY + 0.011, -5.2, 1.1, 0.85, k * 3.1);
    addWallDecal(B, ctx.decalMats.leak, { axis: 'z', coord: -5.85, dir: 1 }, bx, halfY + 1.15, 0.85, 1.65);
  }

  // Bulging peeling paint 3D chips near damp corners (涂料鼓包起皮: tiny curled paint flakes proud of wall)
  for (let i = 0; i < 26; i++) {
    const sideW = rand() < 0.5;
    const wx = sideW ? -1.994 : 1.994;
    const wz = rr(-5.7, -3.0);
    const wy = halfY + rr(0.2, 1.9);
    B.addBox('plaster', wx, wy, wz, 0.006, rr(0.03, 0.09), rr(0.03, 0.08), { rx: rr(-0.4, 0.4), rz: sideW ? rr(0.2, 0.65) : rr(-0.65, -0.2) });
  }

  // Small ads plastered beside half-landing window on north wall inner face (Z=-5.85, normal +Z)
  const nf = { axis: 'z', coord: -5.85, dir: 1 };
  for (let i = 0; i < 18; i++) {
    const sideU = i % 2 === 0 ? rr(-1.9, -0.86) : rr(0.86, 1.9);
    addAdSticker(B, ctx.decalMats, nf, sideU, halfY + rr(1.0, 2.05), rr(0.15, 0.24), rr(0.2, 0.3), 0.3);
  }
  // Peeling 福 / old notice on side wall
  if (k % 2 === 0) addWallPlate(ctx, ctx.noticeMat, 'z', -2.0, 1, -4.4, halfY + 1.5, 0.34, 0.48, { offset: 0.014, tilt: -0.03 });

  // Moss & damp baseboards on half-landing
  addWallDecal(B, ctx.decalMats.mold, { axis: 'z', coord: -5.85, dir: 1 }, rr(-1.4, 1.4), halfY + 0.02, 1.3, 0.35);

  // Well shaft top cross guard at half-landing front Z=-2.9 (X in [-0.15, 0.15]) + landing back guard Z=-0.4
  for (const gx of [-0.06, 0.06]) B.addTube('rust', [gx, halfY, -2.9], [gx, halfY + 0.95, -2.9], 0.011, 5);
  B.addTube('ironGreen', [-0.14, halfY + 0.95, -2.9], [0.14, halfY + 0.95, -2.9], 0.024, 8);
  W.addCollider(-0.15, 0.15, halfY, halfY + 1.2, -2.95, -2.85, 'wellend');

  const baseY = halfY - 1.5;
  B.addTube('ironGreen', [-0.14, baseY + 0.92, -0.4], [0.14, baseY + 0.92, -0.4], 0.024, 8);
  for (const gx of [-0.06, 0.06]) B.addTube('rust', [gx, baseY, -0.4], [gx, baseY + 0.92, -0.4], 0.011, 5);
  W.addCollider(-0.15, 0.15, baseY, baseY + 1.2, -0.45, -0.35, 'wellend');
}

function buildRoof(ctx) {
  const B = ctx.batch, W = ctx.world;
  const roofY = 18.0;

  // Roof slab in pieces leaving stairwell shaft Z in [-5.85, -0.4], X in [-2.1, 2.1] open
  // West & East wings full depth
  for (const [xa, xb] of [[-27.15, -2.1], [2.1, 27.15]]) {
    B.addBox('concrete', (xa + xb) / 2, roofY - 0.08, -2.25, xb - xa, 0.16, 16.8, { uvScale: 0.4 });
    B.addBox('concreteWet', (xa + xb) / 2, roofY - 0.004, -2.25, xb - xa, 0.01, 16.4, { uvScale: 0.4 });
    W.addFloor(xa, xb, roofY, -10.5, 5.85, 'cement');
  }
  // Central landing Z in [-0.4, 6.0]
  B.addBox('concrete', 0, roofY - 0.08, 2.8, 4.2, 0.16, 6.4);
  B.addBox('concreteWet', 0, roofY - 0.004, 2.8, 4.02, 0.01, 6.4, { uvScale: 0.4 });
  W.addFloor(-2.05, 2.05, roofY, -0.4, 5.85, 'cement');

  // Parapet (女儿墙) around perimeter from y=18 to 19.15 with concrete coping (压顶)
  // North parapet split around penthouse (|X| > 2.1) so it does not cut through penthouse windows
  const pH = 1.15, pT = 0.22;
  for (const [xa, xb] of [[-27.1, -2.1], [2.1, 27.1]]) {
    B.addBox('exterior', (xa + xb) / 2, roofY + pH / 2, -10.45, xb - xa, pH, pT, { uvScale: 0.5 });
    B.addBox('concrete', (xa + xb) / 2, roofY + pH + 0.03, -10.45, xb - xa + 0.04, 0.06, pT + 0.08);
    W.addCollider(xa, xb, roofY, roofY + pH + 0.3, -10.45 - pT / 2 - 0.05, -10.45 + pT / 2 + 0.05, 'parapet');
  }
  // Short parapet returns along X = +/-2.15 from Z=-10.45 to Z=-5.95 (edges of wing north projection beside penthouse)
  for (const px of [-2.15, 2.15]) {
    B.addBox('exterior', px, roofY + pH / 2, -8.2, pT, pH, 4.5, { uvScale: 0.5 });
    B.addBox('concrete', px, roofY + pH + 0.03, -8.2, pT + 0.08, 0.06, 4.55);
    W.addCollider(px - pT / 2 - 0.05, px + pT / 2 + 0.05, roofY, roofY + pH + 0.3, -10.45, -5.95, 'parapet');
  }
  // South parapet: low 0.78m concrete base + rusty iron railing above so street below is visible through bars from rooftop
  const spH = 0.78;
  B.addBox('exterior', 0, roofY + spH / 2, 5.95, 54.2, spH, pT, { uvScale: 0.5 });
  B.addBox('concrete', 0, roofY + spH + 0.03, 5.95, 54.3, 0.06, pT + 0.08);
  B.addTube('rust', [-27.05, roofY + 1.14, 5.95], [27.05, roofY + 1.14, 5.95], 0.022, 8);
  for (let x = -27.0; x <= 27.0; x += 0.15) {
    B.addTube('rust', [x, roofY + spH + 0.05, 5.95], [x, roofY + 1.14, 5.95], 0.009, 4);
  }
  W.addCollider(-27.1, 27.1, roofY, roofY + 1.4, 5.95 - pT / 2 - 0.05, 5.95 + pT / 2 + 0.05, 'parapet');
  // East & West parapets
  for (const px of [-27.0, 27.0]) {
    B.addBox('exterior', px, roofY + pH / 2, -2.25, pT, pH, 16.5, { uvScale: 0.5 });
    B.addBox('concrete', px, roofY + pH + 0.03, -2.25, pT + 0.08, 0.06, 16.6);
    W.addCollider(px - pT / 2 - 0.05, px + pT / 2 + 0.05, roofY, roofY + pH + 0.3, -10.5, 6.0, 'parapet');
  }
  // Inner face plaster lining on parapet (so inner face isn't exterior brick, actually exterior weathered is realistic on parapet too - keep mottled exterior!)

  // Penthouse (楼梯间出屋面小屋): walls enclosing X in [-2.1, 2.1], Z in [-6.0, 2.0] from y=18 to y=21.3
  // Note: north wall & side walls Z in [-6, -0.4] were already extended by stairwell loop for k=5 partially; build upper enclosure cleanly:
  // South wall of penthouse at Z = 2.0 with wide doorway centered X=0 (w=1.5, h=2.2)
  buildWall(ctx, {
    axis: 'x', fixed: 2.0, a: -2.1, b: 2.1, y0: roofY, h: 3.3, thick: 0.2,
    mat: 'exterior', dadoMat: 'dado', dadoH: 1.15,
    openings: [{ c: 0, w: 1.5, b: 0, h: 2.2, frame: true, frameMat: 'ironGreen' }]
  });
  // Inner plaster on penthouse south wall around door
  addWallLining(B, 'plaster', 'x', 1.9, -1, -2.0, 2.0, roofY, 3.0, [{ c: 0, w: 1.5, b: 0, h: 2.2 }], 0.012);
  // Open rusty iron penthouse door leaf swung inward (< 90deg so it never clips adjacent penthouse wall)
  placeDoorOnWall(ctx, {
    id: 'roof-door', axis: 'x', fixed: 2.0, c: 0, w: 1.5, y: roofY,
    hingeSide: 'start', swingDir: 'N', openMag: 1.44, initialFrac: 1,
    matKey: 'doorGreen', label: '天台铁门'
  });
  // Side walls of penthouse for Z in [-0.4, 2.0] above roofY (Z in [-5.85,-0.4] already covered to 21.3 in k=5 loop)
  for (const sx of [-2.1, 2.1]) {
    buildWall(ctx, {
      axis: 'z', fixed: sx, a: -0.4, b: 2.0, y0: roofY, h: 3.3, thick: 0.2,
      mat: 'exterior', dadoMat: 'dado', dadoH: 1.15
    });
    // inner lining
    addWallLining(B, 'plaster', 'z', sx > 0 ? sx - 0.1 : sx + 0.1, sx > 0 ? -1 : 1, -0.4, 1.9, roofY, 3.0, [], 0.012);
  }
  // Penthouse flat roof slab at y=21.3 with coping overhang & small rain canopy lip
  B.addBox('concrete', 0, 21.35, -2.0, 4.8, 0.2, 8.8, { uvScale: 0.4 });
  B.addBox('concrete', 0, 21.5, -2.0, 4.6, 0.1, 8.6);

  // Penthouse interior lamp (flickering dim)
  ctx.addLamp({
    pos: [0, roofY + 2.82, 0.8], color: 0xffb35c, intensity: 1.2, distance: 9,
    kind: 'sound', zone: 'roof', shade: true, bulb: true
  });

  // Penthouse small side window on east wall? Side wall solid -> add skylight vent or high window illusion: add louver vent box on east outer face
  B.addBox('ironDark', 2.22, 19.7, 0.8, 0.05, 0.5, 0.6);

  // ---- Rooftop structures: water tank on legs, solar water heater, TV antennas, pipes, puddles, junk ----
  // Elevated iron water tank (铁皮水箱 on 角钢架) on west roof
  const tx = -5.5, tz = -2.5;
  for (const ox of [-1.0, 1.0]) for (const oz of [-1.0, 1.0]) {
    B.addBox('rust', tx + ox, roofY + 0.75, tz + oz, 0.1, 1.5, 0.1);
  }
  B.addBox('rust', tx, roofY + 1.48, tz, 2.3, 0.08, 2.3);
  B.addBox('rust', tx, roofY + 2.35, tz, 2.2, 1.65, 2.2, { uvScale: 0.7 });
  // tank ribs & overflow pipe dripping
  for (let i = -2; i <= 2; i++) B.addBox('ironDark', tx + i * 0.45, roofY + 2.35, tz, 0.03, 1.68, 2.23);
  B.addTube('pipeGalv', [tx + 1.1, roofY + 2.9, tz], [tx + 1.5, roofY + 2.9, tz], 0.03, 8);
  B.addTube('pipeGalv', [tx + 1.5, roofY + 2.9, tz], [tx + 1.5, roofY + 0.05, tz], 0.03, 8);
  W.addCollider(tx - 1.2, tx + 1.6, roofY, roofY + 3.2, tz - 1.2, tz + 1.2, 'watertank');
  ctx.dripSources.push({ pos: [tx + 1.5, roofY + 0.4, tz], rate: 4.5, splashY: roofY, type: 'downspout' });

  // Solar water heaters (太阳能热水器: cylinder tank + array of dark glass vacuum tubes glinting in lightning) - 2 units
  for (const [sx, sz, rot] of [[4.5, -2.8, 0.2], [6.8, 1.2, -0.3]]) {
    const base = new THREE.Vector3(sx, roofY, sz);
    // tilted vacuum tube bank (frame of 12 dark glossy tubes at 35 deg tilt)
    for (let t = 0; t < 12; t++) {
      const ox = (t - 5.5) * 0.075;
      const p1 = [sx + ox, roofY + 0.15, sz - 0.6], p2 = [sx + ox, roofY + 1.0, sz + 0.85];
      B.addTube('chrome', [p1[0], p1[1] - 0.012, p1[2]], [p2[0], p2[1] - 0.012, p2[2]], 0.018, 6);
      B.addTube('glass', p1, p2, 0.024, 8);
    }
    // horizontal insulated tank cylinder on top (axis along X)
    B.addTube('plasticWhite', [sx - 0.65, roofY + 1.12, sz + 0.95], [sx + 0.65, roofY + 1.12, sz + 0.95], 0.2, 16);
    // support legs
    for (const ox of [-0.55, 0.55]) {
      B.addTube('alu', [sx + ox, roofY, sz - 0.6], [sx + ox, roofY + 0.95, sz + 0.85], 0.02, 6);
      B.addTube('alu', [sx + ox, roofY, sz + 0.9], [sx + ox, roofY + 1.0, sz + 0.9], 0.02, 6);
    }
    W.addCollider(sx - 0.75, sx + 0.75, roofY, roofY + 1.3, sz - 0.7, sz + 1.2, 'solar');
  }

  // Fishbone TV antennas (鱼骨电视天线) on bamboo/metal masts - iconic skyline silhouette!
  const antennas = [[-8.5, -4.2, 4.2], [8.8, -4.6, 5.0], [-1.8, -5.3, 3.4], [7.8, 4.8, 3.6], [-8.2, 4.6, 3.0]];
  for (const [ax, az, mh] of antennas) {
    const topY = roofY + mh;
    B.addTube('rust', [ax, roofY, az], [ax, topY, az], 0.024, 6);
    // mast cross arms & coax cable drooping
    const boomDir = rand() < 0.5 ? 1 : -1;
    const yB = topY - 0.25;
    B.addTube('alu', [ax - 0.9, yB, az], [ax + 0.9, yB, az], 0.012, 6);
    // elements perpendicular (along Z) decreasing length toward front
    for (let e = 0; e < 7; e++) {
      const ex = ax - 0.8 + e * 0.26;
      const len = 1.35 - e * 0.11;
      B.addTube('alu', [ex, yB, az - len / 2], [ex, yB, az + len / 2], 0.007, 5);
    }
    // reflector grid back
    for (let g = -2; g <= 2; g++) B.addTube('alu', [ax - 0.95, yB - 0.3, az + g * 0.22], [ax - 0.95, yB + 0.3, az + g * 0.22], 0.006, 4);
    // coax down mast & along parapet
    B.addTube('plasticBlack', [ax + 0.03, yB, az], [ax + 0.05, roofY + 0.05, az + 0.2], 0.006, 4);
    W.addCollider(ax - 0.15, ax + 0.15, roofY, roofY + 2.2, az - 0.15, az + 0.15, 'antenna');
  }

  // Lightning rod (避雷针) at SE corner + grounding wire down building
  B.addTube('ironDark', [9.6, roofY, -5.2], [9.6, roofY + 3.8, -5.2], 0.02, 6);

  // Rooftop vents (通风道风帽: concrete square chimneys with mushroom cap)
  for (const [vx, vz] of [[-4.2, -4.4], [3.5, -4.5], [-7.5, 2.2]]) {
    B.addBox('brick', vx, roofY + 0.45, vz, 0.56, 0.9, 0.56);
    B.addBox('concrete', vx, roofY + 0.95, vz, 0.82, 0.08, 0.82);
    W.addCollider(vx - 0.3, vx + 0.3, roofY, roofY + 1.0, vz - 0.3, vz + 0.3, 'vent');
  }

  // Abandoned flower pots, broken tiles stack, old plastic chair left in rain, coils of wire
  for (let i = 0; i < 8; i++) {
    const px = rr(-8.5, 8.5), pz = rr(2.8, 5.2);
    if (Math.abs(px) < 1.4) continue;
    B.addCyl('brick', px, roofY, pz, 0.14, 0.1, 0.24, 10);
    W.addCollider(px - 0.14, px + 0.14, roofY, roofY + 0.25, pz - 0.14, pz + 0.14, 'pot');
  }
  // Coiled black cable on roof
  for (let r = 0; r < 5; r++) B.addCyl('plasticBlack', -3.2, roofY + 0.01 + r * 0.015, 4.5, 0.32 - r * 0.02, 0.32 - r * 0.02, 0.015, 16, { openEnded: true });

  // Rainwater puddles across rooftop terrace (glossy specular reflections of lightning & city)
  if (ctx.puddlePatchFn) {
    ctx.puddlePatchFn(0.4, roofY + 0.006, 4.3, 2.4, 1.6, 1.2);
    ctx.puddlePatchFn(-2.6, roofY + 0.006, 3.4, 2.8, 1.9, 4.4);
    ctx.puddlePatchFn(3.2, roofY + 0.006, 3.8, 3.1, 2.2, 2.7);
    ctx.puddlePatchFn(-4.5, roofY + 0.006, -0.5, 3.4, 2.6, 6.1);
    ctx.puddlePatchFn(4.8, roofY + 0.006, -0.8, 2.7, 2.2, 8.3);
  }

  // Rooftop clothesline frame on west terrace (clear of penthouse exit walkway X in [-1.2, 1.2])
  B.addTube('ironGreen', [-7.6, roofY, 4.4], [-7.6, roofY + 2.2, 4.4], 0.024, 8);
  B.addTube('ironGreen', [-4.2, roofY, 4.4], [-4.2, roofY + 2.2, 4.4], 0.024, 8);
  B.addTube('ironDark', [-7.6, roofY + 2.15, 4.4], [-4.2, roofY + 2.15, 4.4], 0.006, 4);
  ctx.batch.addCloth(ctx.materials.cloths[1], -6.5, roofY + 2.14, 4.4, 0.85, 1.1, 0, { fold: 0.06 });
  ctx.batch.addCloth(ctx.materials.cloths[3], -5.1, roofY + 2.14, 4.4, 0.65, 0.85, 0, { fold: 0.05 });
  // Hanging wet sheets on rooftop clothesline are physical obstacles — add thin colliders matching cloth bounds
  W.addCollider(-6.5 - 0.44, -6.5 + 0.44, roofY + 0.95, roofY + 2.2, 4.28, 4.52, 'clothes');
  W.addCollider(-5.1 - 0.34, -5.1 + 0.34, roofY + 1.2, roofY + 2.2, 4.28, 4.52, 'clothes');
  W.addCollider(-7.72, -7.48, roofY, roofY + 2.2, 4.28, 4.52, 'pole');
  W.addCollider(-4.32, -4.08, roofY, roofY + 2.2, 4.28, 4.52, 'pole');
}

