import { addSecurityCage, addACUnit, addCurtains } from './props.js';
import { addWallDecal } from './builder.js';
import { rr, rand } from './textures.js';

// Complete window assembly: glass, sashes, mullions, curtains inside, security cage & stains outside
export function buildWindowAssembly(ctx, opts) {
  const {
    axis, fixed, thick = 0.3, c, w, yBottom, h,
    insideDir, frosted = false, bars = true, curtains = true,
    curtainMat = 'curtain', openFrac = 0.5, cageStuff = false, tinRoof = false,
    acBeside = false, noGlass = false
  } = opts;
  const B = ctx.batch, W = ctx.world;
  const outsideDir = -insideDir;
  const glassMat = frosted ? 'glassFrost' : 'glass';
  const frameM = opts.frameMat || (rand() < 0.5 ? 'ironGreen' : 'aluBlue');

  const inset = 0.05; // sash plane inside wall reveal
  const sashCoord = fixed + insideDir * inset;

  if (!noGlass) {
    // glass quads on both faces for crisp visibility (use two single-sided quads to avoid sorting artifacts)
    const x0 = c - w / 2 + 0.04, x1 = c + w / 2 - 0.04;
    const y0 = yBottom + 0.04, y1 = yBottom + h - 0.04;
    if (axis === 'x') {
      const g = [[x0, y0, sashCoord], [x1, y0, sashCoord], [x1, y1, sashCoord], [x0, y1, sashCoord]];
      B.addQuad(glassMat, g[0], g[1], g[2], g[3]);
      B.addQuad(glassMat, g[1], g[0], g[3], g[2]);
    } else {
      const g = [[sashCoord, y0, x0], [sashCoord, y0, x1], [sashCoord, y1, x1], [sashCoord, y1, x0]];
      B.addQuad(glassMat, g[0], g[1], g[2], g[3]);
      B.addQuad(glassMat, g[1], g[0], g[3], g[2]);
    }
  }

  // inner sash perimeter & cross bars
  const barW = 0.042, barD = 0.045;
  const midH = yBottom + h * 0.56; // transom bar height (老式上亮子窗)
  function hbar(yy, thickV = barW) {
    if (axis === 'x') B.addBox(frameM, c, yy, sashCoord, w - 0.02, thickV, barD, { worldUV: false });
    else B.addBox(frameM, sashCoord, yy, c, barD, thickV, w - 0.02, { worldUV: false });
  }
  function vbar(u, yy0, yy1) {
    if (axis === 'x') B.addBox(frameM, u, (yy0 + yy1) / 2, sashCoord, barW, yy1 - yy0, barD, { worldUV: false });
    else B.addBox(frameM, sashCoord, (yy0 + yy1) / 2, u, barD, yy1 - yy0, barW, { worldUV: false });
  }
  hbar(yBottom + barW / 2 + 0.01);
  hbar(yBottom + h - barW / 2 - 0.01);
  hbar(midH, 0.036);
  vbar(c - w / 2 + barW / 2 + 0.01, yBottom, yBottom + h);
  vbar(c + w / 2 - barW / 2 - 0.01, yBottom, yBottom + h);
  // casement split mullion below transom (slightly offset for realistic 2-pane sash)
  vbar(c + 0.02, yBottom, midH);

  // window collider (glass + frame prevents falling through window)
  if (axis === 'x') W.addCollider(c - w / 2, c + w / 2, yBottom - 0.1, yBottom + h + 0.1, fixed - thick / 2, fixed + thick / 2, 'window');
  else W.addCollider(fixed - thick / 2, fixed + thick / 2, yBottom - 0.1, yBottom + h + 0.1, c - w / 2, c + w / 2, 'window');

  // interior curtains on inner wall face
  const innerFaceCoord = fixed + insideDir * (thick / 2);
  if (curtains) {
    addCurtains(ctx, axis, innerFaceCoord, insideDir, c, yBottom + h + 0.18, w + 0.1, h + 0.34, curtainMat, openFrac);
  }

  // exterior security cage & drip stains on outer wall face
  const outerFaceCoord = fixed + outsideDir * (thick / 2);
  const faceObj = axis === 'x' ? { axis: 'z', coord: outerFaceCoord, dir: outsideDir } : { axis: 'x', coord: outerFaceCoord, dir: outsideDir };
  if (bars) {
    addSecurityCage(ctx, axis, outerFaceCoord, outsideDir, c, yBottom, w, h, {
      tinRoof, stuff: cageStuff, mat: rand() < 0.65 ? 'rust' : 'ironGreen'
    });
  } else {
    // flat iron bars flush against outer wall
    addSecurityCage(ctx, axis, outerFaceCoord, outsideDir, c, yBottom, w, h, { proj: 0.07, mat: 'rust' });
  }

  // Towels clipped to selected south-facing security cages.
  if (opts.laundry && axis === 'x' && outsideDir === 1 && bars) {
    const rodY = yBottom + .94;
    const rodZ = outerFaceCoord + .50;
    B.addTube('pipeGalv', [c - .74, rodY, rodZ], [c + .74, rodY, rodZ], .012, 6);
    for (const dx of [-.7, .7]) B.addTube('rust', [c+dx, rodY, rodZ], [c+dx, rodY, rodZ-.07], .01, 6);
    for (const [dx, index, width, drop] of [[-.42, 1, .32, .61], [.06, 2, .42, .49], [.49, 3, .26, .68]]) {
      const mat = ctx.materials.cloths[(index + Math.round(yBottom)) % 4];
      B.addCloth(mat, c + dx, rodY + .008, rodZ + .023, width, drop, 0, { fold: .026, curl: -.03, phase: dx * 3 });
      for (const sign of [-1, 1]) B.addBox('woodLight', c+dx+sign*width*.38, rodY, rodZ+.014, .015,.057,.038);
    }
  }

  // water rust drip below window sill on exterior
  addWallDecal(B, ctx.decalMats.stain, faceObj, c + rr(-0.15, 0.15), yBottom - 0.02 - rr(0.7, 1.5), w * rr(0.5, 0.95), rr(0.7, 1.5));

  let dripInfo = null;
  if (acBeside) {
    // mount AC unit on wall beside/below window, outside on outer face
    const acOffset = c + (c < 0 ? -1 : 1) * (w / 2 + 0.58);
    const wx = axis === 'x' ? acOffset : outerFaceCoord;
    const wz = axis === 'x' ? outerFaceCoord : acOffset;
    dripInfo = addACUnit(ctx, wx, yBottom - 0.62, wz, axis === 'x' ? 'z' : 'x', outsideDir);
    ctx.dripSources.push({ pos: dripInfo.dripPos, rate: rr(0.6, 1.6), splashY: null, type: 'ac' });
  }
  return { dripInfo };
}
