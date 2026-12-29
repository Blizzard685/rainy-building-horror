import * as THREE from 'three';

let seed = 20261224;
export function rand() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}
export function rr(a, b) { return a + (b - a) * rand(); }
export function ri(a, b) { return Math.floor(rr(a, b + 1)); }
export function pick(arr) { return arr[Math.floor(rand() * arr.length)]; }

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function toTex(canvas, repeatX = 1, repeatY = 1, srgb = true) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeatX, repeatY);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Fine value noise via layered random dots + soft blur passes
function addGrain(ctx, w, h, amount, count = 12000, dark = true) {
  for (let i = 0; i < count; i++) {
    const x = rand() * w, y = rand() * h;
    const s = rand() < 0.85 ? 1 : 2;
    const v = rand() < 0.5 ? 0 : 255;
    ctx.fillStyle = dark
      ? (v === 0 ? `rgba(10,12,10,${rr(0.02, amount)})` : `rgba(255,252,240,${rr(0.01, amount * 0.7)})`)
      : `rgba(${v},${v},${v},${amount})`;
    ctx.fillRect(x, y, s, s);
  }
}

function softBlob(ctx, x, y, r, color, alpha) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color.replace('A', alpha.toFixed(3)));
  g.addColorStop(0.55, color.replace('A', (alpha * 0.45).toFixed(3)));
  g.addColorStop(1, color.replace('A', '0'));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function moldCluster(ctx, x, y, radius, density = 1) {
  const n = Math.floor(radius * 1.4 * density);
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2;
    const d = Math.pow(rand(), 1.8) * radius;
    const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
    const r = rr(1.5, radius * 0.22) * (1 - d / (radius * 1.3));
    const cols = [
      `rgba(34,48,28,${rr(0.12, 0.38)})`,
      `rgba(52,62,36,${rr(0.1, 0.3)})`,
      `rgba(22,28,20,${rr(0.12, 0.34)})`,
      `rgba(70,74,52,${rr(0.08, 0.2)})`
    ];
    softBlob(ctx, px, py, Math.max(1.5, r), pick(cols), 1);
  }
}

function waterStainRing(ctx, x, y, rx, ry, alpha = 0.32) {
  ctx.save();
  ctx.translate(x, y);
  for (let k = 0; k < 5; k++) {
    ctx.beginPath();
    const pts = 64;
    for (let i = 0; i <= pts; i++) {
      const a = (i / pts) * Math.PI * 2;
      const wob = 1 + 0.12 * Math.sin(a * 3 + k * 1.7) + 0.07 * Math.sin(a * 7 + k * 3.1) + 0.04 * Math.cos(a * 11);
      const s = 1 - k * 0.055;
      const px = Math.cos(a) * rx * s * wob;
      const py = Math.sin(a) * ry * s * wob;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.strokeStyle = `rgba(112,84,42,${(alpha * (0.25 + k * 0.18)).toFixed(3)})`;
    ctx.lineWidth = k === 0 ? 3.5 : 2;
    ctx.stroke();
    ctx.fillStyle = `rgba(122,98,56,${(alpha * 0.06).toFixed(3)})`;
    ctx.fill();
  }
  ctx.restore();
}

function verticalStreaks(ctx, w, h, count, topOnly = false, color = [70, 62, 44], maxAlpha = 0.25) {
  for (let i = 0; i < count; i++) {
    const x = rand() * w;
    const y0 = topOnly ? rr(0, h * 0.15) : rand() * h;
    const len = topOnly ? rr(h * 0.2, h * 0.95) : rr(20, h * 0.5);
    const wd = rr(2, 22);
    const g = ctx.createLinearGradient(x, y0, x, y0 + len);
    const a = rr(maxAlpha * 0.3, maxAlpha);
    g.addColorStop(0, `rgba(${color[0]},${color[1]},${color[2]},${a})`);
    g.addColorStop(0.7, `rgba(${color[0]},${color[1]},${color[2]},${a * 0.45})`);
    g.addColorStop(1, `rgba(${color[0]},${color[1]},${color[2]},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - wd / 2, y0, wd, len);
  }
}

function cracks(ctx, w, h, count, color = 'rgba(35,32,26,0.55)') {
  ctx.strokeStyle = color;
  for (let i = 0; i < count; i++) {
    let x = rand() * w, y = rand() * h;
    ctx.lineWidth = rr(0.6, 1.6);
    ctx.beginPath();
    ctx.moveTo(x, y);
    let ang = rr(-Math.PI, Math.PI);
    const steps = ri(8, 30);
    for (let s = 0; s < steps; s++) {
      ang += rr(-0.7, 0.7);
      x += Math.cos(ang) * rr(4, 14);
      y += Math.sin(ang) * rr(4, 14) + 1.2;
      ctx.lineTo(x, y);
      if (rand() < 0.15) {
        ctx.moveTo(x, y);
        ctx.lineTo(x + rr(-18, 18), y + rr(-6, 18));
        ctx.moveTo(x, y);
      }
    }
    ctx.stroke();
  }
}

// Convert color canvas luminance into bump canvas (inverted or normal)
function bumpFromColor(c, contrast = 1, invert = false) {
  const b = makeCanvas(c.width, c.height);
  const bctx = b.getContext('2d');
  bctx.drawImage(c, 0, 0);
  const img = bctx.getImageData(0, 0, b.width, b.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    let v = (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11);
    v = 128 + (v - 128) * contrast;
    if (invert) v = 255 - v;
    v = Math.max(0, Math.min(255, v));
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  bctx.putImageData(img, 0, 0);
  return b;
}

export function buildTextures() {
  const T = {};

  // 1. Stairwell / interior dirty whitewash plaster (seamless vertical grime, subtle chips - specific mold placed via decals)
  {
    const c = makeCanvas(1024, 1024), ctx = c.getContext('2d');
    ctx.fillStyle = '#a09c8f';
    ctx.fillRect(0, 0, 1024, 1024);
    // soft mottled grime drawn wrapped on Y so repeat never bands
    for (let i = 0; i < 110; i++) {
      const x = rand() * 1024, y = rand() * 1024, r = rr(35, 150);
      const col = pick(['rgba(126,120,102,A)', 'rgba(176,172,158,A)', 'rgba(105,106,94,A)']);
      const a = rr(0.05, 0.14);
      softBlob(ctx, x, y, r, col, a);
      softBlob(ctx, x, y - 1024, r, col, a);
      softBlob(ctx, x, y + 1024, r, col, a);
    }
    verticalStreaks(ctx, 1024, 1024, 65, false, [70, 66, 50], 0.12);
    // subtle small plaster chips / blister flakes (no heavy cartoon outline)
    for (let i = 0; i < 26; i++) {
      const x = rand() * 1024, y = rand() * 1024, r = rr(5, 20);
      ctx.save();
      ctx.beginPath();
      for (let a = 0; a <= Math.PI * 2 + 0.1; a += 0.45) {
        const rad = r * (0.6 + rand() * 0.55);
        const px = x + Math.cos(a) * rad, py = y + Math.sin(a) * rad * 0.75;
        if (a === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = 'rgba(126,120,108,0.38)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(70,65,54,0.26)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
    // faint damp tide rings (subtle, wrapped)
    waterStainRing(ctx, 260, 300, 150, 110, 0.16);
    waterStainRing(ctx, 780, 720, 170, 120, 0.14);
    // fine hairline cracks
    cracks(ctx, 1024, 1024, 14, 'rgba(52,48,40,0.32)');
    addGrain(ctx, 1024, 1024, 0.11, 24000);
    T.plaster = toTex(c);
    T.plasterBump = toTex(bumpFromColor(c, 1.2), 1, 1, false);
  }

  // 2. Exterior weathered grey cement render, spalled patches showing real-scale muted brick, algae & rain streaks
  {
    const c = makeCanvas(1024, 1024), ctx = c.getContext('2d');
    ctx.fillStyle = '#7e8079';
    ctx.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 160; i++) softBlob(ctx, rand() * 1024, rand() * 1024, rr(35, 180), pick(['rgba(92,95,88,A)', 'rgba(136,137,128,A)', 'rgba(68,76,66,A)', 'rgba(112,106,92,A)']), rr(0.1, 0.26));
    // spalled render patches with jagged chipped edges (wrapped vertically for seamless repeat)
    function brickPatch(cx, cy, w, h) {
      for (const wrap of [0, -1024, 1024]) {
        const py0 = cy + wrap;
        ctx.save();
        ctx.beginPath();
        const n = 64;
        for (let i = 0; i <= n; i++) {
          const a = (i / n) * Math.PI * 2;
          const r = 0.72 + 0.16 * Math.sin(a * 3 + cx) + 0.09 * Math.sin(a * 9 + cy) + (rand() - 0.5) * 0.14;
          const px = cx + Math.cos(a) * w * 0.5 * r, py = py0 + Math.sin(a) * h * 0.5 * r;
          if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        // mortar bed
        ctx.save();
        ctx.clip();
        ctx.fillStyle = '#6c675e';
        ctx.fillRect(cx - w, py0 - h, w * 2, h * 2);
        const bw = 104, bh = 26;
        for (let row = Math.floor(-h / bh) - 2; row < Math.ceil(h / bh) + 2; row++) {
          for (let col = Math.floor(-w / bw) - 2; col < Math.ceil(w / bw) + 2; col++) {
            const bx = Math.round(cx / bw) * bw + col * bw + (row % 2 ? bw * 0.5 : 0);
            const by = py0 + row * bh;
            const shade = ri(-10, 10);
            ctx.fillStyle = `rgb(${104 + shade},${68 + shade},${54 + shade})`;
            ctx.fillRect(bx + 3, by + 3, bw - 6, bh - 6);
            ctx.fillStyle = 'rgba(24,20,16,0.22)';
            ctx.fillRect(bx + 3, by + bh - 7, bw - 6, 4);
          }
        }
        ctx.restore();
        // render edge shadow & highlight rim (plaster thickness)
        ctx.strokeStyle = 'rgba(40,40,36,0.55)';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      }
    }
    brickPatch(190, 260, 250, 170);
    brickPatch(780, 640, 310, 210);
    brickPatch(520, 900, 190, 130);
    brickPatch(880, 120, 170, 140);
    brickPatch(90, 800, 210, 150);
    brickPatch(480, 480, 150, 105);
    // weathered grey dust/cement veil over brick patches so bricks look aged & dusty rather than fresh orange
    for (const [vx, vy, vr] of [[190, 260, 170], [780, 640, 210], [520, 900, 130], [880, 120, 120], [90, 800, 140], [480, 480, 100]]) {
      for (const wrap of [0, -1024, 1024]) softBlob(ctx, vx, vy + wrap, vr, 'rgba(122,124,118,A)', 0.55);
    }
    // rain & algae vertical streaks
    verticalStreaks(ctx, 1024, 1024, 150, true, [38, 46, 38], 0.26);
    verticalStreaks(ctx, 1024, 1024, 70, false, [44, 52, 42], 0.16);
    verticalStreaks(ctx, 1024, 1024, 50, true, [86, 74, 52], 0.15);
    for (let i = 0; i < 16; i++) moldCluster(ctx, rand() * 1024, rand() * 1024, rr(20, 60), 0.8);
    waterStainRing(ctx, 600, 250, 180, 110, 0.2);
    cracks(ctx, 1024, 1024, 32, 'rgba(28,28,25,0.5)');
    addGrain(ctx, 1024, 1024, 0.16, 30000);
    T.exterior = toTex(c);
    T.exteriorBump = toTex(bumpFromColor(c, 1.7), 1, 1, false);
  }

  // 3. Red brick wall (for parapet / patches / courtyard walls)
  {
    const c = makeCanvas(512, 512), ctx = c.getContext('2d');
    ctx.fillStyle = '#5c564d';
    ctx.fillRect(0, 0, 512, 512);
    const bw = 64, bh = 26;
    for (let row = 0; row < 512 / bh + 1; row++) {
      for (let col = -1; col < 512 / bw + 1; col++) {
        const x = col * bw + (row % 2 ? bw / 2 : 0);
        const y = row * bh;
        const r = ri(105, 148), g = ri(52, 70), b = ri(40, 55);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(x + 3, y + 3, bw - 6, bh - 6);
        ctx.fillStyle = 'rgba(20,15,12,0.2)';
        ctx.fillRect(x + 3, y + bh - 7, bw - 6, 4);
      }
    }
    for (let i = 0; i < 30; i++) softBlob(ctx, rand() * 512, rand() * 512, rr(15, 70), 'rgba(30,40,26,A)', rr(0.12, 0.32));
    verticalStreaks(ctx, 512, 512, 40, true, [30, 36, 26], 0.35);
    addGrain(ctx, 512, 512, 0.2, 14000);
    T.brick = toTex(c);
    T.brickBump = toTex(bumpFromColor(c, 2), 1, 1, false);
  }

  // 4. Institutional green dado oil paint (绿墙裙) with scuffs & scratches
  {
    const c = makeCanvas(512, 512), ctx = c.getContext('2d');
    ctx.fillStyle = '#3e5c49';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 70; i++) softBlob(ctx, rand() * 512, rand() * 512, rr(20, 110), pick(['rgba(28,46,35,A)', 'rgba(76,102,82,A)', 'rgba(36,54,42,A)']), rr(0.12, 0.3));
    verticalStreaks(ctx, 512, 512, 50, true, [18, 30, 22], 0.28);
    // scratches and chipped paint (smaller, muted, vertically distributed)
    for (let i = 0; i < 130; i++) {
      const x = rand() * 512, y = rr(20, 492);
      ctx.fillStyle = pick(['rgba(118,118,106,0.5)', 'rgba(96,98,86,0.5)', 'rgba(78,64,48,0.45)']);
      ctx.beginPath();
      ctx.ellipse(x, y, rr(1.5, 7.5), rr(1, 3.2), rr(-0.5, 0.5), 0, Math.PI * 2);
      ctx.fill();
    }
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, 'rgba(15,25,18,0.3)');
    g.addColorStop(0.08, 'rgba(15,25,18,0.0)');
    g.addColorStop(0.85, 'rgba(12,20,14,0.0)');
    g.addColorStop(1, 'rgba(12,20,14,0.42)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 10; i++) moldCluster(ctx, rand() * 512, rr(430, 512), rr(15, 45), 0.9);
    addGrain(ctx, 512, 512, 0.12, 12000);
    T.dado = toTex(c);
    T.dadoBump = toTex(bumpFromColor(c, 1.5), 1, 1, false);
  }

  // 5. Concrete (stairs risers, lintels, sills, parapet coping)
  {
    const c = makeCanvas(512, 512), ctx = c.getContext('2d');
    ctx.fillStyle = '#85847c';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 80; i++) softBlob(ctx, rand() * 512, rand() * 512, rr(15, 90), pick(['rgba(90,88,80,A)', 'rgba(130,128,118,A)', 'rgba(70,74,64,A)']), rr(0.08, 0.22));
    cracks(ctx, 512, 512, 14, 'rgba(50,48,42,0.4)');
    verticalStreaks(ctx, 512, 512, 35, false, [50, 52, 42], 0.18);
    addGrain(ctx, 512, 512, 0.22, 22000);
    T.concrete = toTex(c);
    T.concreteBump = toTex(bumpFromColor(c, 1.6), 1, 1, false);
  }

  // 6. Stair tread top with worn path & anti-slip grooves (防滑槽)
  {
    const c = makeCanvas(256, 256), ctx = c.getContext('2d');
    ctx.fillStyle = '#666761';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 40; i++) softBlob(ctx, rand() * 256, rand() * 256, rr(15, 70), 'rgba(80,80,74,A)', rr(0.1, 0.25));
    // worn darker middle strip along Z
    const g = ctx.createLinearGradient(0, 0, 256, 0);
    g.addColorStop(0, 'rgba(40,40,36,0.0)');
    g.addColorStop(0.3, 'rgba(40,40,36,0.22)');
    g.addColorStop(0.5, 'rgba(35,35,32,0.32)');
    g.addColorStop(0.7, 'rgba(40,40,36,0.22)');
    g.addColorStop(1, 'rgba(40,40,36,0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    // two dark anti-slip grooves near nose (nose at y=256 edge -> map along V)
    ctx.fillStyle = 'rgba(34,33,30,0.85)';
    ctx.fillRect(0, 212, 256, 6);
    ctx.fillRect(0, 228, 256, 5);
    ctx.fillStyle = 'rgba(180,178,168,0.25)';
    ctx.fillRect(0, 218, 256, 2);
    ctx.fillRect(0, 233, 256, 2);
    addGrain(ctx, 256, 256, 0.2, 8000);
    T.stairTop = toTex(c);
    T.stairTopBump = toTex(bumpFromColor(c, 2), 1, 1, false);
  }

  // 7. Terrazzo floor (水磨石) with chips and damp stains
  {
    const c = makeCanvas(512, 512), ctx = c.getContext('2d');
    ctx.fillStyle = '#7f8279';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 5200; i++) {
      ctx.fillStyle = pick(['rgba(190,190,182,0.7)', 'rgba(70,76,72,0.65)', 'rgba(125,118,105,0.7)', 'rgba(150,152,144,0.7)', 'rgba(90,96,92,0.6)']);
      const x = rand() * 512, y = rand() * 512, r = rr(0.8, 3.2);
      ctx.beginPath();
      ctx.moveTo(x, y - r);
      ctx.lineTo(x + r, y);
      ctx.lineTo(x, y + r);
      ctx.lineTo(x - r * 0.7, y);
      ctx.fill();
    }
    for (let i = 0; i < 24; i++) softBlob(ctx, rand() * 512, rand() * 512, rr(20, 90), 'rgba(36,40,36,A)', rr(0.08, 0.24));
    // brass divider strips every 128px
    ctx.strokeStyle = 'rgba(88,76,44,0.65)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 512; i += 256) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 512); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(512, i); ctx.stroke();
    }
    addGrain(ctx, 512, 512, 0.1, 8000);
    T.terrazzo = toTex(c);
  }

  // 8. Small square wall tiles (white / greasy yellow) with moldy grout
  function tileCanvas(baseR, baseG, baseB, grease) {
    const c = makeCanvas(512, 512), ctx = c.getContext('2d');
    ctx.fillStyle = '#33352d';
    ctx.fillRect(0, 0, 512, 512);
    const n = 16, s = 512 / n;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const v = ri(-12, 10);
        ctx.fillStyle = `rgb(${baseR + v},${baseG + v},${baseB + v})`;
        ctx.fillRect(x * s + 2, y * s + 2, s - 4, s - 4);
        ctx.fillStyle = 'rgba(255,255,255,0.14)';
        ctx.fillRect(x * s + 3, y * s + 3, s - 6, 2);
        ctx.fillStyle = 'rgba(0,0,0,0.12)';
        ctx.fillRect(x * s + 3, y * s + s - 6, s - 6, 3);
      }
    }
    for (let i = 0; i < (grease ? 50 : 26); i++) {
      softBlob(ctx, rand() * 512, rand() * 512, rr(20, 90), grease ? 'rgba(96,76,34,A)' : 'rgba(34,44,28,A)', rr(0.1, 0.3));
    }
    verticalStreaks(ctx, 512, 512, 40, true, grease ? [80, 60, 25] : [40, 48, 36], 0.24);
    addGrain(ctx, 512, 512, 0.1, 9000);
    return c;
  }
  {
    const c1 = tileCanvas(188, 186, 170, false);
    T.tileWall = toTex(c1);
    T.tileWallBump = toTex(bumpFromColor(c1, 2.5), 1, 1, false);
    const c2 = tileCanvas(178, 162, 122, true);
    T.tileKitchen = toTex(c2);
    T.tileKitchenBump = toTex(bumpFromColor(c2, 2.5), 1, 1, false);
  }

  // 9. Bathroom / kitchen floor small tiles
  {
    const c = makeCanvas(512, 512), ctx = c.getContext('2d');
    ctx.fillStyle = '#2d332e';
    ctx.fillRect(0, 0, 512, 512);
    const n = 16, s = 512 / n;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const v = ri(-10, 10);
        ctx.fillStyle = `rgb(${112 + v},${124 + v},${118 + v})`;
        ctx.fillRect(x * s + 2, y * s + 2, s - 4, s - 4);
      }
    }
    for (let i = 0; i < 40; i++) softBlob(ctx, rand() * 512, rand() * 512, rr(15, 75), 'rgba(24,30,24,A)', rr(0.12, 0.34));
    addGrain(ctx, 512, 512, 0.14, 10000);
    T.bathFloor = toTex(c);
    T.bathFloorBump = toTex(bumpFromColor(c, 1.6), 1, 1, false);
  }

  // 10. Dark red-brown worn wooden planks
  {
    const c = makeCanvas(512, 512), ctx = c.getContext('2d');
    ctx.fillStyle = '#4b2e1e';
    ctx.fillRect(0, 0, 512, 512);
    const planks = 8, pw = 512 / planks;
    for (let p = 0; p < planks; p++) {
      const x0 = p * pw;
      const tone = ri(-16, 16);
      ctx.fillStyle = `rgb(${82 + tone},${48 + tone * 0.6},${30 + tone * 0.4})`;
      ctx.fillRect(x0 + 1, 0, pw - 2, 512);
      for (let i = 0; i < 60; i++) {
        ctx.strokeStyle = `rgba(${rand() < 0.5 ? '30,16,10' : '120,78,48'},${rr(0.08, 0.25)})`;
        ctx.lineWidth = rr(0.6, 1.8);
        ctx.beginPath();
        const gx = x0 + rr(3, pw - 3);
        ctx.moveTo(gx, 0);
        ctx.bezierCurveTo(gx + rr(-6, 6), 170, gx + rr(-6, 6), 340, gx + rr(-3, 3), 512);
        ctx.stroke();
      }
      // plank butt joints
      const jy = rr(0, 512);
      ctx.fillStyle = 'rgba(18,10,6,0.8)';
      ctx.fillRect(x0, jy, pw, 2);
      ctx.fillStyle = 'rgba(14,8,5,0.9)';
      ctx.fillRect(x0, 0, 2, 512);
    }
    for (let i = 0; i < 22; i++) softBlob(ctx, rand() * 512, rand() * 512, rr(15, 70), 'rgba(20,14,10,A)', rr(0.1, 0.28));
    addGrain(ctx, 512, 512, 0.12, 10000);
    T.woodFloor = toTex(c);
    T.woodFloorBump = toTex(bumpFromColor(c, 1.5), 1, 1, false);
  }

  // 11. Generic wood grain textures (dark furniture, medium wood, cheap plywood)
  function woodTex(r, g, b, plankLines) {
    const c = makeCanvas(256, 256), ctx = c.getContext('2d');
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) {
      ctx.strokeStyle = `rgba(${r * 0.45},${g * 0.4},${b * 0.35},${rr(0.08, 0.3)})`;
      ctx.lineWidth = rr(0.6, 2.4);
      ctx.beginPath();
      const y = rand() * 256;
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(85, y + rr(-8, 8), 170, y + rr(-8, 8), 256, y + rr(-5, 5));
      ctx.stroke();
    }
    if (plankLines) {
      ctx.fillStyle = 'rgba(20,12,6,0.45)';
      for (let i = 64; i < 256; i += 64) ctx.fillRect(0, i, 256, 2);
    }
    addGrain(ctx, 256, 256, 0.1, 4000);
    return toTex(c);
  }
  T.woodDark = woodTex(62, 40, 26, true);
  T.woodMid = woodTex(112, 76, 46, true);
  T.woodLight = woodTex(152, 122, 82, false);

  // 12. Rust (防盗网 / 铁栏杆) and painted rusty iron
  {
    const c = makeCanvas(256, 256), ctx = c.getContext('2d');
    ctx.fillStyle = '#4a2c1b';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 140; i++) softBlob(ctx, rand() * 256, rand() * 256, rr(5, 40), pick(['rgba(110,52,22,A)', 'rgba(140,70,28,A)', 'rgba(36,24,18,A)', 'rgba(78,42,24,A)']), rr(0.3, 0.85));
    addGrain(ctx, 256, 256, 0.3, 12000);
    T.rust = toTex(c);
    T.rustBump = toTex(bumpFromColor(c, 2), 1, 1, false);

    const g = makeCanvas(256, 256), gc = g.getContext('2d');
    gc.fillStyle = '#2d4a3d';
    gc.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) {
      const x = rand() * 256, y = rand() * 256, r = rr(3, 24);
      softBlob(gc, x, y, r, 'rgba(95,48,22,A)', rr(0.4, 0.95));
    }
    verticalStreaks(gc, 256, 256, 35, true, [60, 34, 18], 0.35);
    addGrain(gc, 256, 256, 0.2, 8000);
    T.ironGreen = toTex(g);
    T.ironGreenBump = toTex(bumpFromColor(g, 2), 1, 1, false);
  }

  // 13. Panelled steel security door textures (red-brown & blue-grey) + wood panel door
  function doorTex(kind) {
    const c = makeCanvas(512, 1024), ctx = c.getContext('2d');
    const b = makeCanvas(512, 1024), bc = b.getContext('2d');
    if (kind === 'wood') {
      ctx.fillStyle = '#5e3f28';
      ctx.fillRect(0, 0, 512, 1024);
      for (let i = 0; i < 120; i++) {
        ctx.strokeStyle = `rgba(${rand() < 0.5 ? '38,22,12' : '110,76,48'},${rr(0.12, 0.35)})`;
        ctx.lineWidth = rr(1, 3);
        ctx.beginPath();
        const x = rand() * 512;
        ctx.moveTo(x, 0); ctx.lineTo(x + rr(-6, 6), 1024); ctx.stroke();
      }
      bc.fillStyle = '#888'; bc.fillRect(0, 0, 512, 1024);
      const panels = [[56, 70, 400, 380], [56, 500, 400, 450]];
      for (const [x, y, w, h] of panels) {
        ctx.strokeStyle = '#2b1b10'; ctx.lineWidth = 8; ctx.strokeRect(x, y, w, h);
        ctx.strokeStyle = '#7d5839'; ctx.lineWidth = 3; ctx.strokeRect(x - 8, y - 8, w + 16, h + 16);
        ctx.fillStyle = 'rgba(30,18,10,0.18)'; ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
        bc.fillStyle = '#c8c8c8'; bc.fillRect(x, y, w, h);
        bc.strokeStyle = '#222'; bc.lineWidth = 8; bc.strokeRect(x, y, w, h);
      }
      // swollen water-damaged bottom edge
      const g = ctx.createLinearGradient(0, 850, 0, 1024);
      g.addColorStop(0, 'rgba(20,16,12,0)'); g.addColorStop(1, 'rgba(22,20,16,0.75)');
      ctx.fillStyle = g; ctx.fillRect(0, 850, 512, 174);
    } else {
      const base = kind === 'red' ? [92, 36, 28] : (kind === 'green' ? [38, 64, 52] : [48, 58, 68]);
      ctx.fillStyle = `rgb(${base[0]},${base[1]},${base[2]})`;
      ctx.fillRect(0, 0, 512, 1024);
      bc.fillStyle = '#b0b0b0'; bc.fillRect(0, 0, 512, 1024);
      // stamped recessed steel panels
      const panels = [[52, 64, 408, 390], [52, 500, 408, 440]];
      for (const [x, y, w, h] of panels) {
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = 'rgba(255,235,215,0.18)';
        ctx.lineWidth = 5;
        ctx.strokeRect(x - 3, y - 3, w + 6, h + 6);
        bc.fillStyle = '#707070'; bc.fillRect(x, y, w, h);
        bc.strokeStyle = '#303030'; bc.lineWidth = 10; bc.strokeRect(x, y, w, h);
      }
      verticalStreaks(ctx, 512, 1024, 60, true, [36, 22, 14], 0.35);
      for (let i = 0; i < 80; i++) {
        const x = rand() < 0.6 ? rr(0, 60) : (rand() < 0.5 ? rr(450, 512) : rand() * 512);
        const y = rand() < 0.4 ? rr(860, 1024) : rand() * 1024;
        softBlob(ctx, x, y, rr(4, 22), 'rgba(92,44,18,A)', rr(0.4, 0.9));
      }
      const g = ctx.createLinearGradient(0, 800, 0, 1024);
      g.addColorStop(0, 'rgba(30,18,10,0)'); g.addColorStop(1, 'rgba(32,20,12,0.7)');
      ctx.fillStyle = g; ctx.fillRect(0, 800, 512, 224);
    }
    addGrain(ctx, 512, 1024, 0.12, 10000);
    return { map: toTex(c), bump: toTex(b, 1, 1, false) };
  }
  T.doorRed = doorTex('red');
  T.doorGreen = doorTex('green');
  T.doorBlue = doorTex('blue');
  T.doorWood = doorTex('wood');

  // 14. Couplets (春联), 福 character, horizontal scroll (横批)
  T.coupletCache = new Map();
  T.getCouplet = (text, opts = {}) => {
    const key = text + JSON.stringify(opts);
    if (T.coupletCache.has(key)) return T.coupletCache.get(key);
    const c = makeCanvas(128, 768), ctx = c.getContext('2d');
    const fade = opts.fade ?? 0.5;
    // faded vermilion paper
    const r = Math.round(168 - fade * 52), g = Math.round(32 + fade * 26), b = Math.round(26 + fade * 20);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(0, 0, 128, 768);
    // mottled sun bleaching and damp spots
    for (let i = 0; i < 30; i++) softBlob(ctx, rand() * 128, rand() * 768, rr(15, 55), 'rgba(210,130,95,A)', rr(0.06, 0.2));
    for (let i = 0; i < 16; i++) softBlob(ctx, rand() * 128, rand() * 768, rr(10, 42), 'rgba(52,26,18,A)', rr(0.1, 0.3));
    // subtle gold border flecks
    ctx.strokeStyle = 'rgba(198,152,64,0.42)';
    ctx.lineWidth = 3;
    ctx.strokeRect(7, 7, 114, 754);
    // characters vertical
    const chars = Array.from(text);
    const n = chars.length;
    const step = 640 / Math.max(n, 1);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const ink = opts.goldInk ? `rgba(208,166,74,${1 - fade * 0.35})` : `rgba(24,20,18,${1 - fade * 0.28})`;
    ctx.fillStyle = ink;
    for (let i = 0; i < n; i++) {
      ctx.save();
      ctx.translate(64 + rr(-2, 2), 64 + step * (i + 0.5));
      ctx.rotate(rr(-0.04, 0.04));
      ctx.font = `bold ${Math.min(82, Math.floor(step * 0.86))}px "KaiTi", "STKaiti", "SimSun", serif`;
      ctx.fillText(chars[i], 0, 0);
      ctx.restore();
    }
    // torn bottom / edges: destination-out chips
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 22; i++) {
      const edge = ri(0, 2);
      const x = edge === 0 ? rr(0, 8) : edge === 1 ? rr(120, 128) : rr(0, 128);
      const y = edge === 2 ? rr(735, 768) : rand() * 768;
      ctx.beginPath();
      ctx.arc(x, y, rr(2, 11), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    addGrain(ctx, 128, 768, 0.14, 3000);
    const t = toTex(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    T.coupletCache.set(key, t);
    return t;
  };

  T.makeHengpi = (text, fade = 0.5) => {
    const c = makeCanvas(512, 128), ctx = c.getContext('2d');
    ctx.fillStyle = `rgb(${Math.round(168 - fade * 50)},${Math.round(34 + fade * 24)},${Math.round(26 + fade * 18)})`;
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = 'rgba(198,152,64,0.4)'; ctx.lineWidth = 4; ctx.strokeRect(6, 6, 500, 116);
    ctx.fillStyle = `rgba(24,20,18,${1 - fade * 0.3})`;
    ctx.font = 'bold 86px "KaiTi", "STKaiti", "SimSun", serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    Array.from(text).forEach((ch, i, arr) => {
      ctx.fillText(ch, 256 + (i - (arr.length - 1) / 2) * 108, 68);
    });
    for (let i = 0; i < 14; i++) softBlob(ctx, rand() * 512, rand() * 128, rr(12, 40), 'rgba(50,28,18,A)', rr(0.1, 0.28));
    const t = toTex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  };

  T.makeFu = () => {
    const c = makeCanvas(256, 256), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);
    ctx.save();
    ctx.translate(128, 128);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#9a2a20';
    ctx.fillRect(-86, -86, 172, 172);
    ctx.strokeStyle = 'rgba(206,162,66,0.75)'; ctx.lineWidth = 5; ctx.strokeRect(-78, -78, 156, 156);
    ctx.rotate(-Math.PI / 4);
    // upside down 福 (福到了) for some doors
    ctx.rotate(Math.PI);
    ctx.fillStyle = 'rgba(22,18,14,0.92)';
    ctx.font = 'bold 120px "KaiTi", "STKaiti", "SimSun", serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('福', 0, 6);
    ctx.restore();
    const t = toTex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    return t;
  };

  // 15. Small ads sticker atlas (8x8 = 64 flyers)
  {
    const c = makeCanvas(2048, 2048), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 2048, 2048);
    const papers = ['#d8d4c6', '#d9c46a', '#d38c92', '#8fc3c8', '#c9c9c9', '#b8d09a', '#e0d8be'];
    const adTemplates = [
      { title: '疏通下水道', lines: ['专业疏通各种管道', '地漏 马桶 菜池', '随叫随到 价格公道'], phone: '138 0571 4826', accent: '#b02018' },
      { title: '开锁换锁', lines: ['公安备案 快速上门', '防盗门锁 汽车锁', '24小时服务'], phone: '139 6802 3357', accent: '#1b3d8f' },
      { title: '水电维修', lines: ['电路跳闸 灯具安装', '水管漏水维修', '老房子线路改造'], phone: '137 3558 9012', accent: '#b02a1c' },
      { title: '专业防水补漏', lines: ['楼顶 阳台 卫生间', '免砸砖 质保十年', '免费上门勘察'], phone: '136 7580 2241', accent: '#175e3c' },
      { title: '高价回收', lines: ['旧冰箱 旧彩电', '空调 洗衣机 电脑', '废品纸箱也收'], phone: '151 6832 7745', accent: '#222' },
      { title: '宽带办理', lines: ['光纤入户 极速安装', '老小区也能装', '本月办理送礼'], phone: '10086 转 3', accent: '#1d4da1' },
      { title: '通下水道', lines: ['高压清洗 抽化粪池', '疏通主管道', '夜晚也上门'], phone: '158 6901 3348', accent: '#a32222' }
    ];
    const cell = 256;
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const x0 = col * cell, y0 = row * cell;
        ctx.save();
        ctx.beginPath();
        // slightly irregular cut paper shape
        const inset = rr(6, 18);
        ctx.moveTo(x0 + inset + rr(-5, 5), y0 + inset + rr(-5, 5));
        ctx.lineTo(x0 + cell - inset + rr(-5, 5), y0 + inset + rr(-6, 6));
        ctx.lineTo(x0 + cell - inset + rr(-6, 6), y0 + cell - inset + rr(-6, 6));
        ctx.lineTo(x0 + inset + rr(-5, 5), y0 + cell - inset + rr(-6, 6));
        ctx.closePath();
        ctx.fillStyle = pick(papers);
        ctx.fill();
        ctx.clip();
        // torn corner
        if (rand() < 0.55) {
          ctx.save();
          ctx.globalCompositeOperation = 'destination-out';
          ctx.beginPath();
          const cx = x0 + (rand() < 0.5 ? inset : cell - inset);
          const cy = y0 + (rand() < 0.5 ? inset : cell - inset);
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx + rr(-45, 45), cy);
          ctx.lineTo(cx, cy + rr(-45, 45));
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        const pad = 26;
        if (rand() < 0.28) {
          // handwritten marker ad
          ctx.fillStyle = 'rgba(20,20,24,0.88)';
          ctx.font = 'bold 54px "KaiTi", "SimSun", serif';
          ctx.textAlign = 'center';
          ctx.save();
          ctx.translate(x0 + 128, y0 + 74); ctx.rotate(rr(-0.08, 0.08));
          ctx.fillText(pick(['疏通管道', '开锁换锁', '办 证', '防水补漏', '收废品']), 0, 0);
          ctx.restore();
          ctx.font = 'bold 34px Arial, sans-serif';
          ctx.fillStyle = 'rgba(18,18,24,0.86)';
          ctx.fillText('135' + ri(1000, 9999) + '' + ri(100, 999), x0 + 128, y0 + 150);
          ctx.fillText(ri(130, 189) + ' ' + ri(1000, 9999), x0 + 128, y0 + 195);
        } else {
          const ad = pick(adTemplates);
          ctx.fillStyle = ad.accent;
          ctx.textAlign = 'center';
          ctx.font = `bold ${ad.title.length > 4 ? 34 : 42}px "SimHei", "Microsoft YaHei", sans-serif`;
          ctx.fillText(ad.title, x0 + 128, y0 + 66);
          ctx.fillStyle = '#1d1c1a';
          ctx.font = '20px "SimHei", "Microsoft YaHei", sans-serif';
          ad.lines.forEach((ln, i) => ctx.fillText(ln, x0 + 128, y0 + 102 + i * 26));
          ctx.fillStyle = ad.accent;
          ctx.fillRect(x0 + pad, y0 + 182, cell - pad * 2, 44);
          ctx.fillStyle = '#f4efe0';
          ctx.font = 'bold 27px Arial, sans-serif';
          ctx.fillText(ad.phone, x0 + 128, y0 + 213);
          // tear-off phone tabs at bottom
          ctx.fillStyle = 'rgba(0,0,0,0.2)';
          for (let tx = pad + 18; tx < cell - pad; tx += 18) ctx.fillRect(x0 + tx, y0 + 226, 1, 20);
        }
        // weathering: damp brown wicking edges & dirt
        ctx.globalCompositeOperation = 'source-over';
        for (let i = 0; i < 8; i++) {
          softBlob(ctx, x0 + rand() * 256, y0 + (rand() < 0.5 ? rr(0, 35) : rr(220, 256)), rr(18, 55), 'rgba(90,68,36,A)', rr(0.18, 0.42));
        }
        softBlob(ctx, x0 + rand() * 256, y0 + rand() * 256, rr(25, 70), 'rgba(50,42,30,A)', rr(0.12, 0.3));
        ctx.restore();
      }
    }
    const t = toTex(c);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    T.adsAtlas = t;
  }

  // 16. Transparent decals: wall water leak streak, mold bloom, ceiling damp stain
  {
    const c = makeCanvas(256, 512), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 512);
    // seepage source at top
    softBlob(ctx, 128, 30, 90, 'rgba(38,36,26,A)', 0.85);
    softBlob(ctx, 128, 40, 55, 'rgba(24,28,20,A)', 0.85);
    for (let i = 0; i < 34; i++) {
      const x = 128 + rr(-62, 62);
      const len = rr(140, 470);
      const wd = rr(3, 18);
      const g = ctx.createLinearGradient(0, 20, 0, len);
      g.addColorStop(0, `rgba(36,36,26,${rr(0.45, 0.8)})`);
      g.addColorStop(0.6, `rgba(64,56,36,${rr(0.2, 0.45)})`);
      g.addColorStop(1, 'rgba(64,56,36,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - wd / 2, 20, wd, len);
    }
    for (let i = 0; i < 18; i++) moldCluster(ctx, 128 + rr(-60, 60), rr(10, 90), rr(15, 45), 1.4);
    const t = toTex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    T.leakDecal = t;

    const mc = makeCanvas(256, 256), mc2 = mc.getContext('2d');
    mc2.clearRect(0, 0, 256, 256);
    waterStainRing(mc2, 128, 128, 112, 96, 0.55);
    waterStainRing(mc2, 132, 124, 80, 70, 0.45);
    softBlob(mc2, 128, 128, 90, 'rgba(90,70,38,A)', 0.3);
    for (let i = 0; i < 16; i++) moldCluster(mc2, 128 + rr(-70, 70), 128 + rr(-70, 70), rr(12, 36), 1.0);
    const mt = toTex(mc); mt.wrapS = mt.wrapT = THREE.ClampToEdgeWrapping;
    T.stainDecal = mt;

    const gc = makeCanvas(256, 256), gctx = gc.getContext('2d');
    gctx.clearRect(0, 0, 256, 256);
    for (let i = 0; i < 30; i++) {
      const a = rand() * Math.PI * 2, d = rr(0, 70);
      moldCluster(gctx, 128 + Math.cos(a) * d, 128 + Math.sin(a) * d, rr(18, 52), 1.5);
    }
    const gt = toTex(gc); gt.wrapS = gt.wrapT = THREE.ClampToEdgeWrapping;
    T.moldDecal = gt;
  }

  // 17. Wallpaper (faded 90s floral stripe)
  {
    const c = makeCanvas(512, 512), ctx = c.getContext('2d');
    ctx.fillStyle = '#a89878';
    ctx.fillRect(0, 0, 512, 512);
    for (let x = 0; x < 512; x += 32) {
      ctx.fillStyle = 'rgba(130,106,72,0.3)';
      ctx.fillRect(x, 0, 12, 512);
      ctx.fillStyle = 'rgba(170,152,116,0.35)';
      ctx.fillRect(x + 16, 0, 6, 512);
    }
    // tiny faded flower motifs
    for (let y = 0; y < 512; y += 48) {
      for (let x = 16; x < 512; x += 32) {
        const ox = ((y / 48) % 2) * 16;
        ctx.fillStyle = 'rgba(122,78,62,0.32)';
        for (let p = 0; p < 4; p++) {
          const a = p * Math.PI / 2;
          ctx.beginPath();
          ctx.arc(x + ox + Math.cos(a) * 4, y + Math.sin(a) * 4, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    verticalStreaks(ctx, 512, 512, 40, true, [76, 56, 30], 0.26);
    for (let i = 0; i < 12; i++) waterStainRing(ctx, rand() * 512, rand() * 512, rr(40, 100), rr(35, 80), 0.3);
    for (let i = 0; i < 10; i++) moldCluster(ctx, rand() * 512, rr(440, 512), rr(20, 50), 1);
    // seam lines with dirt in peel gaps
    for (let x = 0; x < 512; x += 128) {
      ctx.fillStyle = 'rgba(48,36,24,0.45)';
      ctx.fillRect(x, 0, 2, 512);
    }
    addGrain(ctx, 512, 512, 0.1, 9000);
    T.wallpaper = toTex(c);
    T.wallpaperBump = toTex(bumpFromColor(c, 1.4), 1, 1, false);
  }

  // 18. Window security iron / rusty lattice texture for distant building overlays & courtyard fences (alpha)
  {
    const c = makeCanvas(256, 256), ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);
    ctx.strokeStyle = '#3d2a1d';
    ctx.lineWidth = 7;
    ctx.strokeRect(6, 6, 244, 244);
    for (let i = 36; i < 256; i += 36) {
      ctx.beginPath(); ctx.moveTo(i, 6); ctx.lineTo(i, 250); ctx.stroke();
    }
    ctx.lineWidth = 6;
    for (let j = 64; j < 256; j += 64) {
      ctx.beginPath(); ctx.moveTo(6, j); ctx.lineTo(250, j); ctx.stroke();
    }
    // decorative scrolls
    ctx.lineWidth = 3.5;
    for (let j = 32; j < 256; j += 64) {
      for (let i = 54; i < 256; i += 72) {
        ctx.beginPath(); ctx.arc(i, j, 11, 0, Math.PI * 1.6); ctx.stroke();
      }
    }
    T.ironGrid = toTex(c);
  }

  // 19. Fabrics: sofa floral cover, quilt peony cotton, curtain print, woven red-white-blue bag, laundry
  function floralCanvas(bg, fg1, fg2, scale = 1) {
    const c = makeCanvas(256, 256), ctx = c.getContext('2d');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, 256, 256);
    for (let y = 16; y < 256; y += Math.round(48 * scale)) {
      for (let x = 16; x < 256; x += Math.round(48 * scale)) {
        const ox = ((Math.round(y / (48 * scale))) % 2) * Math.round(24 * scale);
        const cx = x + ox, cy = y;
        ctx.fillStyle = fg1;
        for (let p = 0; p < 6; p++) {
          const a = p * Math.PI / 3;
          ctx.beginPath();
          ctx.arc(cx + Math.cos(a) * 8 * scale, cy + Math.sin(a) * 8 * scale, 6 * scale, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = fg2;
        ctx.beginPath(); ctx.arc(cx, cy, 4.5 * scale, 0, Math.PI * 2); ctx.fill();
      }
    }
    addGrain(ctx, 256, 256, 0.12, 6000);
    return toTex(c);
  }
  T.sofaFabric = floralCanvas('#593b32', '#8d6e5c', '#c7ab7c', 0.9);
  T.quilt = floralCanvas('#8e2b28', '#d9828a', '#e3c86b', 1.3);
  T.curtain = floralCanvas('#7a6e52', '#5a5440', '#9a8d6b', 0.7);
  T.curtainBlue = floralCanvas('#4a6478', '#6f8ba0', '#2f4556', 0.8);

  {
    const c = makeCanvas(256, 256), ctx = c.getContext('2d');
    const cols = ['#b8332a', '#d8d5cc', '#2a4f9c', '#d8d5cc'];
    for (let i = 0; i < 16; i++) {
      ctx.fillStyle = cols[i % 4];
      ctx.fillRect(0, i * 16, 256, 16);
      ctx.fillRect(i * 16, 0, 16, 256);
    }
    ctx.fillStyle = 'rgba(40,30,30,0.12)';
    ctx.fillRect(0, 0, 256, 256);
    addGrain(ctx, 256, 256, 0.2, 10000);
    T.wovenBag = toTex(c);
  }

  {
    const c = makeCanvas(256, 256), ctx = c.getContext('2d');
    ctx.fillStyle = '#8b6a42'; ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 4) {
      ctx.fillStyle = 'rgba(60,40,20,0.12)'; ctx.fillRect(0, y, 256, 1);
    }
    ctx.fillStyle = 'rgba(168,152,112,0.65)'; ctx.fillRect(108, 0, 40, 256);
    ctx.fillStyle = 'rgba(50,36,20,0.55)';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText('易碎物品', 22, 180);
    ctx.strokeStyle = 'rgba(50,36,20,0.5)'; ctx.lineWidth = 3; ctx.strokeRect(20, 40, 52, 52);
    ctx.beginPath(); ctx.moveTo(32, 80); ctx.lineTo(46, 52); ctx.lineTo(60, 80); ctx.stroke();
    for (let i = 0; i < 10; i++) softBlob(ctx, rand() * 256, rand() * 256, rr(12, 45), 'rgba(40,30,18,A)', rr(0.12, 0.3));
    addGrain(ctx, 256, 256, 0.16, 6000);
    T.cardboard = toTex(c);
  }

  T.clothTexs = [
    (() => { // striped shirt fabric
      const c = makeCanvas(128, 128), x = c.getContext('2d');
      x.fillStyle = '#a8b4bc'; x.fillRect(0, 0, 128, 128);
      x.fillStyle = '#5a738c'; for (let i = 0; i < 128; i += 16) x.fillRect(i, 0, 5, 128);
      return toTex(c);
    })(),
    (() => { // faded towel
      const c = makeCanvas(128, 128), x = c.getContext('2d');
      x.fillStyle = '#b79c84'; x.fillRect(0, 0, 128, 128);
      x.fillStyle = '#8c5b4c'; x.fillRect(0, 12, 128, 8); x.fillRect(0, 108, 128, 8);
      addGrain(x, 128, 128, 0.15, 2000);
      return toTex(c);
    })(),
    toTex((() => { const c = makeCanvas(64, 64), x = c.getContext('2d'); x.fillStyle = '#394a3c'; x.fillRect(0, 0, 64, 64); return c; })()),
    toTex((() => { const c = makeCanvas(64, 64), x = c.getContext('2d'); x.fillStyle = '#7d8c99'; x.fillRect(0, 0, 64, 64); return c; })())
  ];

  // 20. Enamel basin (双喜搪瓷盆)
  {
    const c = makeCanvas(512, 128), ctx = c.getContext('2d');
    ctx.fillStyle = '#d8d4c4'; ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#1e3558'; ctx.fillRect(0, 0, 512, 10); ctx.fillRect(0, 118, 512, 10);
    ctx.fillStyle = '#b5241c';
    ctx.font = 'bold 54px "SimSun", serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('囍', 128, 68); ctx.fillText('囍', 384, 68);
    for (let i = 0; i < 20; i++) {
      ctx.fillStyle = 'rgba(70,40,22,0.5)';
      ctx.fillRect(rand() * 512, rand() * 128, rr(2, 7), rr(2, 5));
    }
    T.enamel = toTex(c);
  }

  // 21. Distant building facade with lit windows — 3 distinct variants so neighboring blocks don't repeat pattern
  T.cityVariants = [];
  for (let variant = 0; variant < 3; variant++) {
    const c = makeCanvas(512, 1024), ctx = c.getContext('2d');
    const e = makeCanvas(512, 1024), ec = e.getContext('2d');
    ctx.fillStyle = pick(['#1b2129', '#20242a', '#192028']); ctx.fillRect(0, 0, 512, 1024);
    ec.fillStyle = '#000000'; ec.fillRect(0, 0, 512, 1024);
    const cols = 12, rows = 26, cw = 512 / cols, rh = 1024 / rows;
    const hasCrossFrame = variant !== 1; // variant 1 mostly modern sliding glass windows without crossbars
    const paintBoth = (fn) => { fn(ctx, false); fn(ec, true); };
    paintBoth((g, isE) => { g.fillStyle = isE ? '#000000' : '#1c222a'; g.fillRect(0, 0, 512, 1024); });
    for (let r = 0; r < rows; r++) {
      paintBoth((g, isE) => {
        g.fillStyle = isE ? '#000000' : '#2a313a'; g.fillRect(0, r * rh, 512, 4);
        g.fillStyle = isE ? '#000000' : '#151a21'; g.fillRect(0, r * rh + 4, 512, 3);
      });
      for (let col = 0; col < cols; col++) {
        const x = col * cw + 9, y = r * rh + 8, w = cw - 18, h = rh - 14;
        paintBoth((g, isE) => { g.fillStyle = isE ? '#000000' : '#0f1319'; g.fillRect(x - 2, y - 2, w + 4, h + 4); });
        const isLit = rand() < 0.16;
        if (isLit) {
          const warm = rand() < 0.76;
          const colr = warm ? pick(['#b88342', '#c4924f', '#a67338', '#cc9c5a']) : pick(['#7fa3ad', '#93b4bc', '#6b909e']);
          const hasCurtain = rand() < 0.65, cwDraw = w * rr(0.25, 0.5);
          const hasBar = hasCrossFrame && rand() < 0.55;
          const balconyRow = (col + variant) % 3 === 1 && r % 2 === 0;
          paintBoth((g, isE) => {
            g.globalAlpha = isE ? 1.0 : 0.86;
            g.fillStyle = colr; g.fillRect(x, y, w, h);
            g.globalAlpha = 1.0;
            g.fillStyle = isE ? '#000000' : 'rgba(14,18,24,0.72)';
            if (hasCurtain) g.fillRect(x, y, cwDraw, h);
            if (hasBar) g.fillRect(x + w / 2 - 1, y, 2, h);
            if (balconyRow) {
              g.fillRect(x - 3, y + h * 0.6, w + 6, h * 0.4);
              g.fillRect(x - 3, y + h * 0.56, w + 6, 3);
            }
          });
        } else {
          paintBoth((g, isE) => {
            if (isE) return;
            g.fillStyle = `rgba(${ri(30, 48)},${ri(40, 58)},${ri(54, 72)},0.4)`;
            g.fillRect(x, y, w, h * 0.42);
            g.fillStyle = '#0a0d12'; g.fillRect(x + w / 2 - 1, y, 2, h);
          });
        }
      }
    }
    // Build emissive canvas cleanly from albedo brightness*color mask? Simpler: draw emissive explicitly in second pass matching lit windows by storing lit cells.
    T.cityVariants.push({ map: toTex(c), emissiveMap: toTex(e) });
  }
  T.cityMap = T.cityVariants[0].map;
  T.cityEmissive = T.cityVariants[0].emissiveMap;

  // 22. Sprites: halo, soft mist, droplet ring
  {
    const c = makeCanvas(128, 128), ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.15, 'rgba(255,255,255,0.7)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.18)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    T.halo = toTex(c);
  }

  // 23. Room number plate (101..602 style) & electric meter panel & calendar & clock face
  T.makeRoomPlate = (text) => {
    const c = makeCanvas(256, 128), ctx = c.getContext('2d');
    ctx.fillStyle = '#1d352b'; ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#b7b09a'; ctx.lineWidth = 6; ctx.strokeRect(8, 8, 240, 112);
    ctx.fillStyle = '#ded8c4'; ctx.font = 'bold 72px Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 68);
    for (let i = 0; i < 12; i++) softBlob(ctx, rand() * 256, rand() * 128, rr(5, 20), 'rgba(40,28,16,A)', rr(0.2, 0.5));
    return toTex(c);
  };

  {
    const c = makeCanvas(256, 256), ctx = c.getContext('2d');
    ctx.fillStyle = '#d9cfb4'; ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#b5241c';
    ctx.font = 'bold 150px "SimSun", serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('24', 128, 104);
    ctx.fillStyle = '#222';
    ctx.font = 'bold 26px "SimSun", serif';
    ctx.fillText('十二月 · 冬月', 128, 198);
    ctx.font = '20px "SimSun", serif';
    ctx.fillText('宜  馀事勿取', 128, 230);
    softBlob(ctx, 210, 220, 60, 'rgba(96,72,36,A)', 0.35);
    T.calendar = toTex(c);

    const k = makeCanvas(256, 256), kc = k.getContext('2d');
    kc.fillStyle = '#d6d0bc'; kc.fillRect(0, 0, 256, 256);
    kc.strokeStyle = '#222'; kc.lineWidth = 4; kc.beginPath(); kc.arc(128, 128, 118, 0, Math.PI * 2); kc.stroke();
    kc.fillStyle = '#222';
    for (let i = 0; i < 60; i++) {
      const a = i * Math.PI / 30;
      const r0 = i % 5 === 0 ? 98 : 108;
      kc.lineWidth = i % 5 === 0 ? 4 : 1.5;
      kc.beginPath();
      kc.moveTo(128 + Math.sin(a) * r0, 128 - Math.cos(a) * r0);
      kc.lineTo(128 + Math.sin(a) * 114, 128 - Math.cos(a) * 114);
      kc.stroke();
    }
    kc.font = 'bold 24px "SimSun", serif'; kc.textAlign = 'center';
    kc.fillText('北 极 星', 128, 82);
    kc.font = '14px sans-serif'; kc.fillText('石英钟', 128, 178);
    T.clockFace = toTex(k);

    // Cross-stitch / wall art (家和万事兴 or landscape in glass frame)
    const art = makeCanvas(512, 256), ac = art.getContext('2d');
    ac.fillStyle = '#cfc4a6'; ac.fillRect(0, 0, 512, 256);
    // ink-wash mountains
    for (let layer = 0; layer < 4; layer++) {
      ac.fillStyle = `rgba(${60 + layer * 25},${66 + layer * 24},${64 + layer * 24},${0.55 - layer * 0.1})`;
      ac.beginPath();
      ac.moveTo(0, 256);
      for (let x = 0; x <= 512; x += 16) {
        const y = 90 + layer * 32 + Math.sin(x * 0.015 + layer * 2) * 32 + Math.cos(x * 0.04 + layer) * 12;
        ac.lineTo(x, y);
      }
      ac.lineTo(512, 256); ac.closePath(); ac.fill();
    }
    ac.fillStyle = 'rgba(30,26,20,0.8)';
    ac.font = 'italic 28px "KaiTi", serif';
    ac.fillText('家和万事兴', 366, 52);
    ac.fillStyle = '#a3221c'; ac.fillRect(452, 62, 22, 22);
    T.wallArt = toTex(art);
  }

  // Materials dictionary used across world
  const M = {};
  const std = (opts) => new THREE.MeshStandardMaterial(opts);

  M.plaster = std({ map: T.plaster, bumpMap: T.plasterBump, bumpScale: 0.012, roughness: 0.86, metalness: 0.0 });
  M.plasterDamp = std({ map: T.plaster, bumpMap: T.plasterBump, bumpScale: 0.018, roughness: 0.46, metalness: 0.04, color: 0xb2aea2 });
  M.exterior = std({ map: T.exterior, bumpMap: T.exteriorBump, bumpScale: 0.035, roughness: 0.42, metalness: 0.05 });
  M.exteriorWet = std({ map: T.exterior, bumpMap: T.exteriorBump, bumpScale: 0.05, roughness: 0.3, metalness: 0.08, color: 0x9aa098 });
  M.brick = std({ map: T.brick, bumpMap: T.brickBump, bumpScale: 0.04, roughness: 0.72 });
  M.dado = std({ map: T.dado, bumpMap: T.dadoBump, bumpScale: 0.018, roughness: 0.46, metalness: 0.04 });
  M.dadoTrim = std({ color: 0x24382c, roughness: 0.42, map: T.ironGreen });
  M.skirting = std({ color: 0x263d31, roughness: 0.38, map: T.ironGreen });
  M.concrete = std({ map: T.concrete, bumpMap: T.concreteBump, bumpScale: 0.02, roughness: 0.78 });
  M.concreteWet = std({ map: T.concrete, bumpMap: T.concreteBump, bumpScale: 0.018, roughness: 0.26, metalness: 0.08, color: 0x9fa5a4 });
  M.stairTop = std({ map: T.stairTop, bumpMap: T.stairTopBump, bumpScale: 0.01, roughness: 0.38, metalness: 0.05 });
  M.stairGroove = std({ color: 0x373834, roughness: 0.72, metalness: 0.02 });
  M.terrazzo = std({ map: T.terrazzo, roughness: 0.72, metalness: 0.02 });
  M.terrazzoWet = std({ map: T.terrazzo, roughness: 0.16, metalness: 0.12, color: 0x9aa09e });
  M.tileWall = std({ map: T.tileWall, bumpMap: T.tileWallBump, bumpScale: 0.012, roughness: 0.52 });
  M.tileKitchen = std({ map: T.tileKitchen, bumpMap: T.tileKitchenBump, bumpScale: 0.012, roughness: 0.55 });
  M.bathFloor = std({ map: T.bathFloor, bumpMap: T.bathFloorBump, bumpScale: 0.01, roughness: 0.38, metalness: 0.05 });
  M.woodFloor = std({ map: T.woodFloor, bumpMap: T.woodFloorBump, bumpScale: 0.014, roughness: 0.72, metalness: 0.01 });
  M.livingFloor = std({ map: T.terrazzo, roughness: 0.72, metalness: 0.02, color: 0xb5a98e });
  M.bedroomFloor = std({ map: T.woodFloor, bumpMap: T.woodFloorBump, bumpScale: 0.012, roughness: 0.74 });
  M.woodDark = std({ map: T.woodDark, roughness: 0.42, metalness: 0.03 });
  M.woodMid = std({ map: T.woodMid, roughness: 0.5, metalness: 0.02 });
  M.woodLight = std({ map: T.woodLight, roughness: 0.65 });
  M.woodCeiling = std({ map: T.woodMid, color: 0xb0a592, roughness: 0.8 });
  M.wallpaper = std({ map: T.wallpaper, bumpMap: T.wallpaperBump, bumpScale: 0.015, roughness: 0.78 });
  M.wallpaperBlue = std({ map: T.wallpaper, color: 0x8ea2ad, bumpMap: T.wallpaperBump, bumpScale: 0.012, roughness: 0.8 });
  M.roomWhite = std({ map: T.plaster, color: 0xc8c4b4, roughness: 0.82 });
  M.roomPink = std({ map: T.plaster, color: 0xcab0a2, roughness: 0.84 });
  M.roomGreen = std({ map: T.plaster, color: 0xa6b39c, roughness: 0.84 });

  M.rust = std({ map: T.rust, bumpMap: T.rustBump, bumpScale: 0.02, roughness: 0.58, metalness: 0.45 });
  M.ironGreen = std({ map: T.ironGreen, bumpMap: T.ironGreenBump, bumpScale: 0.015, roughness: 0.48, metalness: 0.35 });
  M.ironDark = std({ color: 0x22262a, map: T.rust, roughness: 0.42, metalness: 0.65 });
  M.alu = std({ color: 0x6f7d7a, map: T.concrete, roughness: 0.34, metalness: 0.72 });
  M.aluBlue = std({ color: 0x4b686e, map: T.rust, roughness: 0.4, metalness: 0.55 });
  M.chrome = std({ color: 0xa8b2b6, roughness: 0.22, metalness: 0.85 });
  M.pipeYellow = std({ color: 0xa88d2e, map: T.rust, roughness: 0.5, metalness: 0.3 });
  M.pipeGalv = std({ color: 0x7b8280, map: T.rust, roughness: 0.42, metalness: 0.6 });
  M.acBody = std({ color: 0x9b9d94, map: T.concrete, roughness: 0.48, metalness: 0.35 });
  M.acRust = std({ color: 0x8a7c68, map: T.rust, roughness: 0.55, metalness: 0.35 });

  M.doorRed = std({ map: T.doorRed.map, bumpMap: T.doorRed.bump, bumpScale: 0.02, roughness: 0.44, metalness: 0.4 });
  M.doorGreen = std({ map: T.doorGreen.map, bumpMap: T.doorGreen.bump, bumpScale: 0.02, roughness: 0.46, metalness: 0.4 });
  M.doorBlue = std({ map: T.doorBlue.map, bumpMap: T.doorBlue.bump, bumpScale: 0.02, roughness: 0.42, metalness: 0.42 });
  M.doorWood = std({ map: T.doorWood.map, bumpMap: T.doorWood.bump, bumpScale: 0.025, roughness: 0.55 });
  M.doorFrame = std({ map: T.ironGreen, color: 0x8c8f86, roughness: 0.5 });
  M.woodFrame = std({ map: T.woodDark, roughness: 0.55 });

  M.glass = new THREE.MeshStandardMaterial({
    color: 0x283640, roughness: 0.08, metalness: 0.55, transparent: true, opacity: 0.36, depthWrite: false
  });
  M.glassFrost = new THREE.MeshStandardMaterial({
    color: 0x5e6d72, roughness: 0.75, metalness: 0.1, transparent: true, opacity: 0.68, depthWrite: false
  });
  M.mosquitoNet = new THREE.MeshStandardMaterial({
    color: 0xb8b4a4, roughness: 0.9, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false
  });

  M.mattress = std({ color: 0xb0a68c, map: T.curtain, roughness: 0.88 });
  M.quilt = std({ map: T.quilt, roughness: 0.9 });
  M.pillow = std({ color: 0xc9c2ae, map: T.wallpaper, roughness: 0.9 });
  M.sofa = std({ map: T.sofaFabric, roughness: 0.92 });
  M.curtain = std({ map: T.curtain, roughness: 0.88, side: THREE.DoubleSide });
  M.curtainBlue = std({ map: T.curtainBlue, roughness: 0.88, side: THREE.DoubleSide });
  M.cardboard = std({ map: T.cardboard, roughness: 0.86 });
  M.wovenBag = std({ map: T.wovenBag, roughness: 0.62 });
  M.enamel = std({ map: T.enamel, roughness: 0.48, metalness: 0.06 });
  M.ceramic = std({ color: 0x9c988b, roughness: 0.52, metalness: 0.02 });
  M.plasticRed = std({ color: 0x8c261e, roughness: 0.32, side: THREE.DoubleSide });
  M.plasticBlue = std({ color: 0x264c72, roughness: 0.34, side: THREE.DoubleSide });
  M.plasticGreen = std({ color: 0x2f5c3c, roughness: 0.35, side: THREE.DoubleSide });
  M.plasticYellow = std({ color: 0xb59a3c, roughness: 0.4 });
  M.plasticWhite = std({ color: 0x9e9c90, roughness: 0.48 });
  M.plasticBlack = std({ color: 0x1b1d1e, roughness: 0.28 });
  M.gasBottle = std({ color: 0x355a7c, map: T.rust, roughness: 0.42, metalness: 0.45 });
  M.tvShell = std({ color: 0x2c2622, roughness: 0.5 });
  M.fridgeBody = std({ color: 0xa8aaa0, map: T.plaster, roughness: 0.35, metalness: 0.25 });
  M.bark = std({ color: 0x2c2824, map: T.exterior, bumpMap: T.exteriorBump, bumpScale: 0.05, roughness: 0.5 });
  M.leaf = std({ color: 0x2b3a26, roughness: 0.55, side: THREE.DoubleSide });
  M.road = std({ color: 0x1c2024, map: T.concrete, roughness: 0.25, metalness: 0.12 });
  M.curb = std({ map: T.concrete, color: 0x8a8c86, roughness: 0.5 });
  M.waterSurface = std({ color: 0x1c2426, roughness: 0.04, metalness: 0.75 });
  M.puddleWet = std({ color: 0x121819, roughness: 0.035, metalness: 0.82, transparent: true, opacity: 0.82, depthWrite: false });
  M.fridgeGlow = std({ color: 0xb4c2cc, roughness: 0.5 });
  M.ledGreen = std({ color: 0x1b3a24, roughness: 0.45 });
  M.ledRed = std({ color: 0x3e1713, roughness: 0.45 });
  M.rainPoncho = std({ color: 0x4a3f78, roughness: 0.18, metalness: 0.15, side: THREE.DoubleSide });
  M.lampShadeGreen = std({ color: 0x2c523d, map: T.ironGreen, roughness: 0.35, metalness: 0.4, side: THREE.DoubleSide });
  M.porcelain = std({ color: 0xc8c4b6, roughness: 0.4 });
  M.wallArtMat = std({ map: T.wallArt, roughness: 0.4 });
  M.clockFaceMat = std({ map: T.clockFace, roughness: 0.35 });

  M.cloths = T.clothTexs.map(t => {
    const m = std({ map: t, roughness: 0.78, side: THREE.DoubleSide, color: 0x9aa0a2 });
    m.userData.isSway = true;
    return m;
  });
  // subtle wind sway for hanging clothes & curtains (pinned at top edge uv.y=1)
  for (const m of [...M.cloths, M.curtain, M.curtainBlue]) {
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      m.userData.shader = shader;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>\nuniform float uTime;`
      ).replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float pinW = clamp(1.0 - uv.y, 0.0, 1.0);
        float ph = position.x * 1.7 + position.z * 1.3;
        transformed.z += (sin(uTime * 1.4 + ph) * 0.045 + sin(uTime * 2.7 + ph * 2.0) * 0.018) * pinW * pinW;
        transformed.x += sin(uTime * 1.1 + ph * 1.5) * 0.025 * pinW * pinW;`
      );
    };
    m.customProgramCacheKey = () => 'sway-cloth-v1';
  }

  // Distant city blocks have NO emissive windows (only lit by lightning per strict light rule)
  M.cityBlock = new THREE.MeshStandardMaterial({ map: T.cityMap, emissive: 0x000000, roughness: 0.85, color: 0x8a98a8 });
  M.cityBlock1 = new THREE.MeshStandardMaterial({ map: T.cityVariants[1].map, emissive: 0x000000, roughness: 0.85, color: 0x8a98a8 });
  M.cityBlock2 = new THREE.MeshStandardMaterial({ map: T.cityVariants[2].map, emissive: 0x000000, roughness: 0.85, color: 0x8a98a8 });

  // Frozen late-night TV frame texture (non-emissive — only visible when lit by flashlight / sound lamp / lightning)
  {
    const c = makeCanvas(128, 96), x = c.getContext('2d');
    x.fillStyle = '#435a78'; x.fillRect(0, 0, 128, 96);
    x.fillStyle = '#a8bdd8'; x.fillRect(74, 12, 42, 56);
    x.fillStyle = '#182236';
    x.beginPath(); x.arc(34, 38, 10, 0, Math.PI * 2); x.fill(); x.fillRect(22, 48, 24, 42);
    x.beginPath(); x.arc(62, 42, 9, 0, Math.PI * 2); x.fill(); x.fillRect(51, 50, 22, 40);
    for (let i = 0; i < 120; i++) { x.fillStyle = `rgba(210,225,255,${rand() * 0.15})`; x.fillRect(rand() * 128, rand() * 96, rand() * 40, 1); }
    x.fillStyle = 'rgba(230,236,245,0.8)'; for (let b = 0; b < 9; b++) x.fillRect(24 + b * 9, 86, 6, 4);
    const t = toTex(c); t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    M.tvScreenMat = std({ map: t, color: 0xb4c0d0, roughness: 0.22, metalness: 0.08 });
  }

  // Non-emissive CRT word-processing screen (bold high-contrast UI so visible at room scale, lit ONLY by scene lights)
  {
    const c = makeCanvas(128, 108), x = c.getContext('2d');
    x.fillStyle = '#123828'; x.fillRect(0, 0, 128, 108);
    // main bright window dialog box
    x.fillStyle = '#d8f2dc'; x.fillRect(10, 10, 108, 80);
    x.fillStyle = '#245840'; x.fillRect(10, 10, 108, 14); // dark title bar
    x.fillStyle = '#e8fff0'; x.font = 'bold 11px sans-serif'; x.textAlign = 'left'; x.fillText('记事本 - 欠费备忘', 14, 21);
    x.fillStyle = '#163826';
    x.fillRect(18, 32, 78, 6); x.fillRect(18, 44, 88, 6); x.fillRect(18, 56, 64, 6); // bold text rows
    x.font = 'bold 12px sans-serif'; x.fillStyle = '#0f3020'; x.fillText('电费 187.50 元', 18, 80);
    x.fillStyle = '#123828'; x.fillRect(88, 72, 8, 11); // chunky cursor
    x.fillStyle = '#7cc996'; x.fillRect(0, 95, 128, 13); // taskbar
    x.fillStyle = '#0e2a1c'; x.fillRect(4, 98, 32, 7);
    for (let yy = 0; yy < 108; yy += 2) { x.fillStyle = 'rgba(0,0,0,0.14)'; x.fillRect(0, yy, 128, 1); }
    const ct = toTex(c); ct.wrapS = ct.wrapT = THREE.ClampToEdgeWrapping;
    M.computerScreenMat = std({ map: ct, color: 0xffffff, roughness: 0.78, metalness: 0 });
  }
  M.haloTex = T.halo;

  return { T, M };
}

