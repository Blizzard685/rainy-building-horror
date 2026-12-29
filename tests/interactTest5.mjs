import { chromium } from 'playwright-core';
import { gameUrl } from './urlHelper.mjs';

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl', '--no-sandbox']
});
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errs = [];
page.on('pageerror', e => errs.push(String(e)));
await page.goto(gameUrl(20261225), { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 120000 });

const out = await page.evaluate(() => {
  window.__loopPaused = true;
  const R = window.__rain, THREE = window.__THREE;
  R.start();
  R.atmosphere.nextLightningIn = 1e9; R.clearLightning();
  const ctx = R.ctx, mgr = R.interactMgr, P = R.player, g = R.game;
  g.spareBatteries = 50; g.batterySeconds = 360; g.playTime = 1; P.flashOn = true;

  const results = [];

  function aimAndPressE(targetPos, standPos, standY) {
    R.teleport(standPos.x, standY, standPos.z, 0, 0, 'walk');
    P.flashOn = true;
    R.lookAt(targetPos.x, targetPos.y, targetPos.z);
    P.update(0.016, false); P.updateCamera(0);
    R.scene.updateMatrixWorld(true); R.camera.updateMatrixWorld(true);
    R.interactUpdate(1 / 60);
    R.interact();
    return document.getElementById('prompt').textContent;
  }

  function itemsInIoRoot(io) {
    return ctx.lootItems.filter(it => {
      if (it.taken) return false;
      let p = it.group;
      while (p) { if (p === io.root) return true; p = p.parent; }
      return false;
    });
  }

  // 1. DRAWER with loot item: open specific drawer & clear all loot inside via real E raycast, then close
  {
    let done = false;
    for (const io of mgr.objects.filter(o => o.kind === 'drawers')) {
      for (const part of io.drawers) {
        // Items directly inside this drawer group
        const its = ctx.lootItems.filter(it => {
          if (it.taken) return false;
          let p = it.group.parent;
          while (p) { if (p === part.group) return true; p = p.parent; }
          return false;
        });
        if (!its.length) continue;
        io.root.updateMatrixWorld(true);
        const frontDir = new THREE.Vector3(0, 0, 1).applyQuaternion(io.root.quaternion).normalize();
        // Aim at actual drawer front panel position inside part.group (z = (io.d - 0.12)/2)
        const ddHalf = (io.d - 0.12) / 2;
        const frontLocalY = part.frac >= 0 ? 0.15 : 0.15;
        const frontPt = part.group.localToWorld(new THREE.Vector3(0, frontLocalY, ddHalf));
        const standPt = frontPt.clone().addScaledVector(frontDir, 1.0); standPt.y = (io.y ?? io.root.position.y);
        const prompt = aimAndPressE(frontPt, standPt, (io.y ?? io.root.position.y));
        for (let i = 0; i < 60; i++) { R.interactUpdate(1 / 60); P.update(0.016, false); }
        const opened = part.frac > 0.85;

        // Pick items inside this drawer via E from a few angles (press up to 8 times clearing visible loot)
        let pickedCount = 0;
        for (let attempt = 0; attempt < 10; attempt++) {
          const remain = its.filter(x => !x.taken);
          if (!remain.length) break;
          const itPos = remain[0].group.getWorldPosition(new THREE.Vector3()); itPos.y += 0.03;
          let did = false;
          for (const hOff of [0, 0.3, -0.3]) {
            const sp = standPt.clone(); sp.y = (io.y ?? io.root.position.y);
            // small lateral offset
            sp.x += frontDir.z * hOff; sp.z += -frontDir.x * hOff;
            aimAndPressE(itPos, sp, (io.y ?? io.root.position.y));
            if (remain[0].taken) { did = true; break; }
          }
          if (!did) {
            // try looking steeper from closer stand (0.65m in front)
            const sp = itPos.clone().addScaledVector(frontDir, 0.65); sp.y = (io.y ?? io.root.position.y);
            aimAndPressE(itPos, sp, (io.y ?? io.root.position.y));
          }
          if (its.filter(x => x.taken).length > pickedCount) pickedCount = its.filter(x => x.taken).length;
        }
        // Close this drawer by aiming at its CURRENT front panel position
        const frontNow = part.group.localToWorld(new THREE.Vector3(0, 0.15, ddHalf + 0.02));
        aimAndPressE(frontNow, frontNow.clone().addScaledVector(frontDir, 1.1).setY((io.y ?? io.root.position.y)), (io.y ?? io.root.position.y));
        for (let i = 0; i < 70; i++) R.interactUpdate(1 / 60);
        results.push({ type: 'drawer', label: io.label, drawerIdx: part.index, prompt, opened, itemsTotalInDrawer: its.length, itemsPickedViaE: its.filter(x => x.taken).length, closedBack: part.frac < 0.15 });
        done = true; break;
      }
      if (done) break;
    }
  }

  // 2. FRIDGE and WARDROBE: open via E, take items inside via E until all taken or max tries, then aim current door leaf to close
  for (const kind of ['fridge', 'wardrobe']) {
    const io = mgr.objects.find(o => o.kind === kind && itemsInIoRoot(o).length > 0);
    if (!io) { results.push({ type: kind, error: 'none found' }); continue; }
    const its = itemsInIoRoot(io);
    io.root.updateMatrixWorld(true);
    const door = io.doors[0];
    const frontDir = new THREE.Vector3(0, 0, 1).applyQuaternion(io.root.quaternion).normalize();
    const doorPt = door.group.localToWorld(new THREE.Vector3(door.dirX * door.leafW * 0.5, door.doorH * 0.55, 0.05));
    const stand = doorPt.clone().addScaledVector(frontDir, 1.15); stand.y = (io.y ?? io.root.position.y);
    const openPrompt = aimAndPressE(doorPt, stand, (io.y ?? io.root.position.y));
    for (let i = 0; i < 80; i++) { R.interactUpdate(1 / 60); P.update(0.016, false); }
    const opened = door.frac > 0.8 && door.capsule.enabled;
    const itemVisibleWhenOpen = its.some(x => x.group.visible);

    for (let attempt = 0; attempt < 14; attempt++) {
      const rem = itemsInIoRoot(io);
      if (!rem.length) break;
      const ip = rem[0].group.getWorldPosition(new THREE.Vector3()); ip.y += 0.04;
      let got = false;
      for (const lat of [0, -0.3, 0.3, -0.55, 0.55]) {
        const sp = stand.clone(); sp.x += frontDir.z * lat; sp.z -= frontDir.x * lat;
        aimAndPressE(ip, sp, (io.y ?? io.root.position.y));
        if (rem[0].taken) { got = true; break; }
      }
      if (!got) break;
    }
    const takenCount = its.filter(x => x.taken).length;
    // Close door by aiming at CURRENT leaf panel position
    door.group.updateMatrixWorld(true);
    const leafNow = door.group.localToWorld(new THREE.Vector3(door.dirX * door.leafW * 0.5, door.doorH * 0.55, 0.03));
    const stand2 = leafNow.clone().addScaledVector(frontDir, 0.95).setY((io.y ?? io.root.position.y));
    // aim at leaf from point further along leaf's own normal
    aimAndPressE(leafNow, stand2, (io.y ?? io.root.position.y));
    if (door.target > 0.5) {
      // try aiming from directly in front of rotated leaf
      const leafNormal = new THREE.Vector3(0, 0, 1).applyQuaternion(door.group.getWorldQuaternion(new THREE.Quaternion()));
      const st3 = leafNow.clone().addScaledVector(leafNormal, 1.0).setY((io.y ?? io.root.position.y));
      aimAndPressE(leafNow, st3, (io.y ?? io.root.position.y));
    }
    for (let i = 0; i < 100; i++) R.interactUpdate(1 / 60);
    results.push({ type: kind, label: io.label, openPrompt, opened, itemVisibleWhenOpen, itemsTotal: its.length, itemsPicked: takenCount, closedAfterAimingLeaf: door.frac < 0.15, capDisabledWhenClosed: !door.capsule.enabled });
  }

  // 3. MATTRESS bed flip & pick under it
  {
    const io = mgr.objects.find(o => o.kind === 'mattress' && itemsInIoRoot(o).length > 0) || mgr.objects.find(o => o.kind === 'mattress');
    const its = itemsInIoRoot(io);
    const part = io.parts[0];
    const frontDir = new THREE.Vector3(0, 0, 1).applyQuaternion(io.root.quaternion).normalize();
    const bedPt = part.group.localToWorld(new THREE.Vector3(0, 0.08, part.plen * 0.55));
    const sp = bedPt.clone().addScaledVector(frontDir, 1.1).setY((io.y ?? io.root.position.y));
    let p = aimAndPressE(bedPt, sp, (io.y ?? io.root.position.y));
    if (part.target < 0.5) {
      // try side approach
      const sideDir = new THREE.Vector3(1, 0, 0).applyQuaternion(io.root.quaternion);
      const sp2 = part.group.localToWorld(new THREE.Vector3(0, 0.08, part.plen * 0.5)).addScaledVector(sideDir, 1.05).setY((io.y ?? io.root.position.y));
      p = aimAndPressE(part.group.localToWorld(new THREE.Vector3(0, 0.08, part.plen * 0.5)), sp2, (io.y ?? io.root.position.y));
    }
    for (let i = 0; i < 90; i++) { R.interactUpdate(1 / 60); P.update(0.016, false); }
    const lifted = part.frac > 0.8;
    // Pick revealed items under mattress
    for (let attempt = 0; attempt < 8; attempt++) {
      const rem = itemsInIoRoot(io);
      if (!rem.length) break;
      const ip = rem[0].group.getWorldPosition(new THREE.Vector3()); ip.y += 0.03;
      let got = false;
      for (let a = 0; a < 10; a++) {
        const ang = a * Math.PI * 2 / 10;
        const sp2 = new THREE.Vector3(ip.x + Math.cos(ang) * 1.2, (io.y ?? io.root.position.y), ip.z + Math.sin(ang) * 1.2);
        aimAndPressE(ip, sp2, (io.y ?? io.root.position.y));
        if (rem[0].taken) { got = true; break; }
      }
      if (!got) break;
    }
    results.push({ type: 'mattress', label: io.label, prompt: p, lifted, frac: +part.frac.toFixed(2), itemsTotal: its.length, itemsPicked: its.filter(x => x.taken).length });
  }

  // 4. SOFA cushion flip test (even empty sofa should flip on E)
  {
    const io = mgr.objects.find(o => o.kind === 'sofa');
    const part = io.parts[0];
    const partCenter = part.group.localToWorld(new THREE.Vector3(0, 0.06, part.plen * 0.5));
    const sideDir = new THREE.Vector3(1, 0, 0).applyQuaternion(io.root.quaternion);
    let flipped = false, prompt = '';
    for (const off of [0.9, 1.2, 1.5, -0.9, -1.2, 1.8, -1.8]) {
      const sp = partCenter.clone().addScaledVector(sideDir, off).setY((io.y ?? io.root.position.y));
      prompt = aimAndPressE(part.group.localToWorld(new THREE.Vector3(0, 0.06, part.plen * 0.5)), sp, (io.y ?? io.root.position.y));
      if (part.target > 0.5) break;
    }
    for (let i = 0; i < 90; i++) R.interactUpdate(1 / 60);
    results.push({ type: 'sofa', label: io.label, prompt, target: part.target, frac: +part.frac.toFixed(2), flipped: part.frac > 0.75 });
  }

  // 5. MOVER (test fresh unmoved mover after front-clear patch)
  {
    const io = mgr.objects.find(o => o.kind === 'mover' && o.frac === 0);
    const centerPt = io.root.localToWorld(new THREE.Vector3(0, io.h * 0.55, io.d * 0.3));
    let prompt = '', triggered = false;
    for (let a = 0; a < 8; a++) {
      const ang = a * Math.PI / 4;
      const sp = new THREE.Vector3(centerPt.x + Math.cos(ang) * 1.25, (io.y ?? io.root.position.y), centerPt.z + Math.sin(ang) * 1.25);
      prompt = aimAndPressE(centerPt, sp, (io.y ?? io.root.position.y));
      if (io.target > 0.5) { triggered = true; break; }
    }
    for (let i = 0; i < 100; i++) R.interactUpdate(1 / 60);
    results.push({ type: 'mover', label: io.label, prompt, triggered, frac: +io.frac.toFixed(2), nicheRevealed: io.slots[0].isRevealed(), movedDist: +Math.hypot(io.root.position.x - io.cx, io.root.position.z - io.cz).toFixed(2) });
  }

  return results;
});

console.log(JSON.stringify({ out, errs }, null, 2));
await browser.close();

