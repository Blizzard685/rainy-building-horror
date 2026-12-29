import { chromium } from 'playwright-core';
import { gameUrl } from './urlHelper.mjs';
const browser = await chromium.launch({ executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', headless: true, args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--enable-webgl','--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 480, height: 270 } });
await page.goto(gameUrl(20261225), { waitUntil: 'commit' });
await page.waitForFunction(() => window.__rainReady === true, null, { timeout: 180000 });
const r = await page.evaluate(() => {
  const R = window.__rain, mgr = R.interactMgr, ctx = R.ctx;
  const byKind = {};
  for (const o of mgr.objects) {
    byKind[o.kind] = byKind[o.kind] || { count: 0, slots: 0, roomsSample: [] };
    byKind[o.kind].count++; byKind[o.kind].slots += (o.slots || []).length;
    if (byKind[o.kind].roomsSample.length < 4) byKind[o.kind].roomsSample.push(o.label + '@' + o.roomName);
  }
  const lootByKind = {};
  for (const it of ctx.lootItems) {
    let p = it.group.parent;
    while (p && !p.userData.ioRootKind) p = p.parent;
    // map via objects list root check
    let found = null;
    for (const o of mgr.objects) {
      let q = it.group.parent, hit = false;
      while (q) { if (q === o.root) { hit = true; break; } q = q.parent; }
      if (hit) { found = o.kind; break; }
    }
    const k = found || 'unknown';
    lootByKind[k] = lootByKind[k] || { key: 0, battery: 0, note: 0, relic: 0 };
    lootByKind[k][it.type] = (lootByKind[k][it.type] || 0) + 1;
  }
  return { byKind, lootByKind, chainSlotsCount: R.apartments3.map(a => a.chainSlots.length), aptSampleKinds: R.apartments3.slice(0,3).map(a => ({ num: a.num, kinds: mgr.objects.filter(o => o.aptIndex === a.aptIndex).map(o => o.kind + ':' + o.label).slice(0, 30) })) };
});
console.log(JSON.stringify(r, null, 1));
await browser.close();
