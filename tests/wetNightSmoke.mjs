import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { CHROME_ARGS, CHROME_PATH, gameUrl } from './urlHelper.mjs';

// One stationary camera, no navigation or item collection. Exercise both
// composer buffers, direct rendering, and the return to HDR after resizing.
const browser = await chromium.launch({ executablePath: CHROME_PATH, args: CHROME_ARGS });
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
  page.on('request', r => { if (/^https?:/.test(r.url())) errors.push(r.url()); });
  await page.goto(gameUrl(20261225, '&q=high'));
  await page.waitForFunction(() => window.__rainReady, null, { timeout: 90000 });
  const initial = await page.evaluate(() => {
    window.__loopPaused = true;
    const r = window.__rain;
    r.start();
    r.teleport(-2, -.45, 11);
    r.lookAt(0, 1.65, 6);
    r.step(.016, true);
    return [r.ctx.porchLamp.level, r.player.flashOn, r.ctx.lamps.every(l => l.kind === 'sound'),
      r.scene.environment === null, r.game.batterySeconds];
  });
  assert.deepEqual(initial, [0, false, true, true, 900]);
  await page.evaluate(() => { window.__rain.clap(); window.__rain.simulate(.5); });
  for (const [quality, samples] of [['high', 12], ['low', 0], ['medium', 6], ['high', 12]]) {
    if (quality === 'medium') await page.setViewportSize({ width: 740, height: 416 });
    const result = await page.evaluate(q => {
      const r = window.__rain;
      document.querySelector('[data-q="' + q + '"]').click();
      const depths = new Set();
      const gl = r.renderer.getContext();
      const pixel = new Uint8Array(4);
      let peak = 0;
      for (let i = 0; i < 2; i++) {
        r.step(.016, true);
        const depth = r.scrubPass.uniforms.sceneDepth.value;
        if (r.bloomPass.enabled && depth.image.width === gl.drawingBufferWidth &&
            depth.image.height === gl.drawingBufferHeight) depths.add(depth);
        gl.readPixels(gl.drawingBufferWidth / 2, gl.drawingBufferHeight / 2,
          1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        peak = Math.max(peak, ...pixel.slice(0, 3));
      }
      return {
        samples: r.bloomPass.enabled ? r.scrubPass.uniforms.samplesAO.value : 0,
        buffers: depths.size, lit: r.atmosphere.rainMat.uniforms.uPorch.value.w > 0,
        visible: peak > 4, glError: gl.getError()
      };
    }, quality);
    assert.deepEqual(result, { samples, buffers: samples ? 2 : 0, lit: true, visible: true, glError: 0 }, quality);
  }
  assert.deepEqual(errors, []);
  console.log('Offline rain, clap, depth buffer swap, resize, high/low/medium/high passed');
} finally {
  await browser.close();
}
