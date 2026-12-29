import { chromium } from 'playwright-core';
import { gameUrl } from './urlHelper.mjs';
import fs from 'fs';

const botSrc = fs.readFileSync(new URL('./chainBot.mjs', import.meta.url), 'utf8');
const installCode = botSrc.match(/await page\.evaluate\(\(\) => \{([\s\S]*?)\n\}\);\n\nconst t0 = Date\.now\(\);/)[1];

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox', '--autoplay-policy=no-user-gesture-required']
});
const page = await browser.newPage({ viewport: { width: 320, height: 180 } });
const pageErrors = [];
page.on('pageerror', e => pageErrors.push(String(e)));
await page.addInitScript(() => { window.__recordGeoAudit = true; });
await page.goto(gameUrl(424242), { waitUntil: 'commit' });
await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 180000 });

await page.evaluate(installCode);

// Wall panel collision & light purity audit
const audits = await page.evaluate(() => {
  const R = window.__rain, ctx = R.ctx, W = ctx.world;
  const boxes = window.__auditBoxes || [];
  function covered(b) {
    const hw = (Math.abs(b.w * Math.cos(b.ry)) + Math.abs(b.d * Math.sin(b.ry))) / 2;
    const hd = (Math.abs(b.w * Math.sin(b.ry)) + Math.abs(b.d * Math.cos(b.ry))) / 2;
    const minX = b.cx - hw, maxX = b.cx + hw, minZ = b.cz - hd, maxZ = b.cz + hd;
    const minY = b.cy - b.h / 2;
    const cands = W.queryGrid(W.colGrid, b.cx, b.cz, Math.max(hw, hd) + 0.5);
    let hits = 0;
    for (const fx of [0.2, 0.5, 0.8]) for (const fz of [0.2, 0.5, 0.8]) {
      const px = minX + (maxX - minX) * fx, pz = minZ + (maxZ - minZ) * fz;
      let ok = false;
      for (const c of cands) {
        if (c.enabled === false) continue;
        if (px >= c.minX - 0.02 && px <= c.maxX + 0.02 && pz >= c.minZ - 0.02 && pz <= c.maxZ + 0.02 && c.minY <= minY + 0.35 && c.maxY >= Math.min(b.cy + b.h / 2, minY + 0.75)) { ok = true; break; }
      }
      if (!ok) {
        // dynamic AABBs (sliding secret panels)
        for (const d of ctx.dynAabbs) {
          if (d.enabled !== false && px >= d.minX - 0.03 && px <= d.maxX + 0.03 && pz >= d.minZ - 0.03 && pz <= d.maxZ + 0.03 && d.minY <= minY + 0.35 && d.maxY >= minY + 0.7) { ok = true; break; }
        }
      }
      if (ok) hits++;
    }
    return hits >= 7;
  }
  const uncollided = [];
  for (const b of boxes) {
    const mn = Math.min(b.w, b.d), mx = Math.max(b.w, b.d);
    if (b.h >= 1.3 && mx >= 0.65 && mn >= 0.03 && mn <= 0.38 && !covered(b)) uncollided.push({ cx: +b.cx.toFixed(2), cy: +b.cy.toFixed(2), cz: +b.cz.toFixed(2), w: +b.w.toFixed(2), h: +b.h.toFixed(2), d: +b.d.toFixed(2), mat: b.mat });
  }
  let hemiAmb = 0;
  R.scene.traverse(o => { if (o.isHemisphereLight || o.isAmbientLight) hemiAmb++; });
  return {
    auditBoxesCount: boxes.length,
    uncollidedWallCount: uncollided.length, uncollidedSample: uncollided.slice(0, 10),
    nonSoundLamps: ctx.lamps.filter(l => l.kind !== 'sound').length,
    lampsLitAtInit: ctx.lamps.filter(l => l.level > 0.01 || l.timer > 0).length,
    hemiAmbCount: hemiAmb, environmentNull: R.scene.environment === null
  };
});
console.log('WALL & LIGHT STATIC AUDITS:', JSON.stringify(audits, null, 2));

// Setup NaN + Bloom black rectangle detectors and unlock all doors for exploration soak (key chain tested separately)
await page.evaluate(() => {
  const R = window.__rain, THREE = window.__THREE, renderer = R.renderer;
  for (const ed of R.entryDoors3) {
    ed.locked = false; ed.open = true; ed.everOpened = true;
    ed.angle = ed.openDelta; ed.targetAngle = ed.openDelta;
    ed.group.rotation.y = ed.closedRotY + ed.angle;
  }
  for (let i = 0; i < 120; i++) { R.interactUpdate(1/60); R.physicsStep(1/60); }

  const S = window.__soakR3 = {};
  S.rtScene = new THREE.WebGLRenderTarget(128, 72, { type: THREE.HalfFloatType });
  S.rtByte = new THREE.WebGLRenderTarget(128, 72);
  S.quadScene = new THREE.Scene(); S.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  S.quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms: { tDiffuse: { value: S.rtScene.texture } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
    fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; bool bad(float x){return !(x>=0.0 && x<1e20);} void main(){vec4 c=texture2D(tDiffuse,vUv); if(bad(c.r)||bad(c.g)||bad(c.b)||bad(c.a)) gl_FragColor=vec4(1.,0.,0.,1.); else gl_FragColor=vec4(0.,0.3,0.,1.);}'
  })));
  S.buf = new Uint8Array(128 * 72 * 4);
  S.c2 = document.createElement('canvas'); S.c2.width = 128; S.c2.height = 72;
  S.c2d = S.c2.getContext('2d');
  S.stats = { nanChecks: 0, nanFails: 0, composerChecks: 0, blackFails: 0, maxBlackRatio: 0, stuckLegs: 0, distanceM: 0, circuitsDone: 0, failedPoints: [], darkNaNFails: 0 };
  S.sample = (doComposer, tag, requireLitForRect = false) => {
    const r = R.renderer, prevPR = r.getPixelRatio(), prevSize = r.getSize(new THREE.Vector2());
    R.camera.updateMatrixWorld(true); R.scene.updateMatrixWorld(true);
    r.setPixelRatio(1); r.setSize(128, 72, false);
    r.setRenderTarget(S.rtScene); r.clear(); r.render(R.scene, R.camera); r.setRenderTarget(null);
    r.setRenderTarget(S.rtByte); r.render(S.quadScene, S.quadCam);
    r.readRenderTargetPixels(S.rtByte, 0, 0, 128, 72, S.buf); r.setRenderTarget(null);
    let bad = 0;
    for (let p = 0; p < S.buf.length; p += 4) if (S.buf[p] > 200) bad++;
    S.stats.nanChecks++;
    if (bad > 0) { S.stats.nanFails++; if (S.stats.failedPoints.length < 8) S.stats.failedPoints.push({ tag, bad }); }

    if (doComposer) {
      r.setPixelRatio(1); r.setSize(256, 144, false);
      R.composer.setSize(256, 144);
      R.composer.render();
      S.c2d.drawImage(r.domElement, 0, 0, 128, 72);
      const d = S.c2d.getImageData(0, 0, 128, 72).data;
      const grid = new Uint8Array(128 * 72);
      let nonZero = 0;
      for (let p = 0; p < 128 * 72; p++) { grid[p] = (d[p*4] + d[p*4+1] + d[p*4+2] <= 2) ? 1 : 0; if (!grid[p]) nonZero++; }
      // Only assert black-rectangle size on frames that have substantial lit area (avoid pure pitch-black legitimate frames)
      if (!requireLitForRect || nonZero > (128 * 72 * 0.08)) {
        const heights = new Int32Array(128); let maxRect = 0;
        for (let row = 0; row < 72; row++) {
          for (let col = 0; col < 128; col++) heights[col] = grid[row * 128 + col] ? heights[col] + 1 : 0;
          const stk = [];
          for (let col = 0; col <= 128; col++) {
            const h = col < 128 ? heights[col] : 0; let st = col;
            while (stk.length && stk[stk.length - 1][1] > h) { const [idx, hh] = stk.pop(); maxRect = Math.max(maxRect, hh * (col - idx)); st = idx; }
            stk.push([st, h]);
          }
        }
        const ratio = maxRect / (128 * 72);
        S.stats.composerChecks++;
        S.stats.maxBlackRatio = Math.max(S.stats.maxBlackRatio, ratio);
        if (ratio > 0.04) { S.stats.blackFails++; if (S.stats.failedPoints.length < 8) S.stats.failedPoints.push({ tag, ratio }); }
      }
    }
    r.setPixelRatio(prevPR); r.setSize(prevSize.x, prevSize.y, false);
    R.composer.setSize(prevSize.x, prevSize.y);
  };
});

// Run 5 physical continuous circuits (no teleport between circuit points; initial teleport to start only)
for (let round = 0; round < 5; round++) {
  const rRes = await page.evaluate((round) => {
    const R = window.__rain, B = window.__bot, P = R.player, g = R.game, S = window.__soakR3, THREE = window.__THREE;
    g.spareBatteries = 50; // avoid battery-death interruptions in exploration soak (battery/fullDark separately tested)
    if (round === 0) R.teleport(0, -0.45, 20, 0, 0, 'walk');
    P.flashOn = true;

    const aptsPick = [R.apartments3[(round * 2 + 1) % 12], R.apartments3[(round * 3 + 4) % 12], R.apartments3[(round + 6) % 12]];
    let roundLegFails = 0;

    function samplePose(tag, forceComposer = false) {
      R.player.updateCamera(0); R.camera.updateMatrixWorld(true); R.scene.updateMatrixWorld(true);
      S.sample(forceComposer, tag, true);
    }

    function walkSampledTo(tx, yRef, tz, tag) {
      const x0 = P.pos.x, z0 = P.pos.z;
      const r = B.walkTo(tx, yRef, tz, { tol: 0.35, acceptRadius: 0.9, maxSec: 14 });
      if (!r.ok) roundLegFails++;
      S.stats.distanceM += Math.hypot(P.pos.x - x0, P.pos.z - z0);
      // Random look direction & flashlight/clap state for NaN stress at arrival
      const savedYaw = P.yaw, savedPitch = P.pitch, savedFlash = P.flashOn;
      if (Math.random() < 0.35) { P.flashOn = false; if (Math.random() < 0.5) g.clap(); }
      P.yaw += (Math.random() - 0.5) * 2.4; P.pitch = (Math.random() - 0.5) * 1.0;
      for (let i = 0; i < 4; i++) B.tick(1/60);
      samplePose(tag, (S.stats.nanChecks % 3 === 0));
      P.yaw = savedYaw; P.pitch = savedPitch; P.flashOn = savedFlash || g.batterySeconds > 0;
      return r.ok;
    }

    // Leg A: outdoor courtyard & street if not near courtyard
    if (Math.abs(P.pos.x) > 3 || P.pos.z < 5 || P.pos.z > 24) {
      // Navigate back to courtyard from wherever ended (if indoors exit via foyer & stairwell handled by legs below)
    }

    // Circuit plan: go to a set of varied floor levels and visit apartments on those floors, roof, and down to street/courtyard
    const floorsSeq = [[0, -0.45], [2, 6.0], [5, 15.0], [0, 0.0]]; // relative offsets described below via goStairsToFloor

    // Start leg: ensure in stairwell core on ground
    if (P.pos.z > 6.2 || Math.abs(P.pos.x) > 2.0) {
      walkSampledTo(0, -0.45, 8.4, 'r' + round + '_courtyard');
      B.walkPath([[0, 6.2, 0], [0, 4.2, 0], [0, 1.3, 0]], 0, { tol: 0.3, maxSec: 10 });
      samplePose('r' + round + '_foyer', true);
    } else {
      B.walkPath([[0, P.pos.z, P.pos.y], [0, 1.2, P.pos.y]], P.pos.y, { tol: 0.35, maxSec: 8 });
    }

    // Visit apartments on floors 2F(3), 5F(15), 1F(0) varied per round
    const targetFloors = [3, 15, 0];
    for (let fi = 0; fi < targetFloors.length; fi++) {
      const fy = targetFloors[(fi + round) % targetFloors.length];
      B.goStairsToFloor(fy);
      samplePose('r' + round + '_stair' + fy, true);
      // Choose 1 apartment on this floor (West or East alternating)
      const k = Math.round(fy / 3);
      const side = ((round + fi) % 2 === 0) ? 1 : -1;
      const apt = R.apartments3.find(a => a.k === k && a.side === side) || aptsPick[fi];
      const ed = R.entryDoors3[apt.aptIndex];
      // Door approach in stairwell & enter via doorway centerline
      B.walkPath([[side * 1.05, 1.1, apt.y0]], apt.y0, { tol: 0.3, maxSec: 8 });
      B.walkPath([[side * 2.5, 1.1, apt.y0]], apt.y0, { tol: 0.3, maxSec: 8 });
      samplePose('r' + round + '_' + apt.num + '_doorway', true);

      // Visit 4 rooms of this apartment (spread rooms by index)
      const candRooms = apt.rooms.filter(r => !r.isSecret && !r.isMezz).slice(0, 18);
      for (let ri = 0; ri < 4 && candRooms.length; ri++) {
        const rm = candRooms[(ri * Math.max(1, Math.floor(candRooms.length / 4)) + round) % candRooms.length];
        walkSampledTo(apt.planToWorldX(rm.freePoint.u), rm.floorY, rm.freePoint.z, 'r' + round + '_' + apt.num + '_' + rm.name);
        // Open a drawer/cabinet or flip bed nearby via E for dynamic furniture mesh testing
        const nearIo = R.interactMgr.objects.find(o => o.aptIndex === apt.aptIndex && o.kind === 'drawers');
        void nearIo;
      }
      // If apartment has loft & mezzanine -> physically climb internal stairs to loft bedroom!
      if (apt.loftStair) {
        const ls = apt.loftStair;
        walkSampledTo(ls.bottomX, ls.floorY, ls.bottomZ, 'r' + round + '_' + apt.num + '_stairbot');
        B.walkPath([[ls.bottomX, ls.bottomZ, ls.floorY], [ls.topX, ls.topZ, ls.mezzY]], ls.floorY, { stairs: true, tol: 0.3, maxSec: 12 });
        const mezzRoom = apt.rooms.find(r => r.isMezz);
        if (mezzRoom) {
          const mx = apt.planToWorldX(mezzRoom.freePoint.u), mz = mezzRoom.freePoint.z;
          B.walkTo(mx, ls.mezzY, mz, { tol: 0.32, acceptRadius: 0.8 });
        }
        samplePose('r' + round + '_' + apt.num + '_mezz', true);
        // Descend internal stairs back to loft floor
        B.walkTo(ls.topX, ls.mezzY, ls.topZ, { tol: 0.3, acceptRadius: 0.5 });
        B.walkPath([[ls.topX, ls.topZ, ls.mezzY], [ls.bottomX, ls.bottomZ, ls.floorY]], ls.floorY, { stairs: true, tol: 0.3, maxSec: 12 });
      }
      // Exit to stairwell through front door centerline
      B.walkTo(side * 2.55, apt.y0, 1.1, { tol: 0.3, acceptRadius: 0.6, maxSec: 12 });
      B.walkPath([[side * 2.0, 1.1, apt.y0], [side * 1.0, 1.1, apt.y0]], apt.y0, { tol: 0.3, maxSec: 8 });
    }

    // Climb to roof and step outside onto rooftop in rain
    B.goStairsToFloor(18);
    B.walkPath([[0, 2.4, 18], [0, 5.2, 18]], 18, { stairs: true, tol: 0.32, maxSec: 12 });
    samplePose('r' + round + '_roof_rain', true);
    // Full-dark test on roof (flashlight off -> fullDark latches, sample NaN & ensure only lightning light): just sample NaN here with battery cut & lamp off, then restore battery
    P.flashOn = false; const spSave = g.spareBatteries, bSave = g.batterySeconds;
    g.spareBatteries = 0; g.batterySeconds = 0;
    for (let i = 0; i < 90; i++) g.step(1/60);
    for (let i = 0; i < 10; i++) { R.atmosphere._updateLamps(0.1, R.atmosphere.time + i*0.1, 0.2); }
    S.sample(true, 'r' + round + '_roof_fullDark', false); // full dark -> NaN must be 0 (rect skipped via requireLitForRect false? fullDark frame is dark so requireLit checks nonZero)
    g.spareBatteries = spSave; g.batterySeconds = bSave; P.flashOn = true;

    // Descend to street
    B.goStairsToFloor(0);
    B.walkPath([[0, 4.2, 0], [0, 6.2, 0]], 0, { tol: 0.3, maxSec: 10 });
    walkSampledTo(0, -0.45, 12.5, 'r' + round + '_rain_court');
    walkSampledTo(0, -0.45, 27.5, 'r' + round + '_street');
    // Return into courtyard for next round continuity
    walkSampledTo(1.5, -0.45, 18.5, 'r' + round + '_backyard');

    S.stats.circuitsDone = round + 1;
    return { round: round + 1, nanChecks: S.stats.nanChecks, nanFails: S.stats.nanFails, composerChecks: S.stats.composerChecks, blackFails: S.stats.blackFails, maxBlackRatio: +S.stats.maxBlackRatio.toFixed(4), roundLegFails, distM: Math.round(S.stats.distanceM) };
  }, round);
  console.log('Soak round result:', JSON.stringify(rRes));
}

const finalStats = await page.evaluate(() => window.__soakR3.stats);
console.log('=== ROUND 3 EXPANDED SOAK FINAL STATS ===');
console.log(JSON.stringify(finalStats, null, 2));
console.log('PAGE ERRORS:', pageErrors.slice(0, 10));
await browser.close();
