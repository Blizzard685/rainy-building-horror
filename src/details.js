// High-granularity household detail props & shared poster atlas (16 distinct posters/notices/photos in ONE draw call)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addWallPlate } from './props.js';
import { rr, ri, pick, rand } from './textures.js';

export function buildPosterAtlas(ctx) {
  if (ctx.materials.posterAtlas) return ctx.materials.posterAtlas;
  const S = 1024, cell = 256;
  const c = document.createElement('canvas'); c.width = S; c.height = S;
  const x = c.getContext('2d');
  x.clearRect(0, 0, S, S);

  const fontKai = (px) => `bold ${px}px "KaiTi", "STKaiti", "SimSun", serif`;
  const fontHei = (px) => `bold ${px}px "SimHei", "Microsoft YaHei", sans-serif`;

  function agedPaper(x0, y0, w, h, col = '#d6cfb6') {
    x.save();
    x.fillStyle = col; x.fillRect(x0, y0, w, h);
    for (let i = 0; i < 10; i++) {
      const g = x.createRadialGradient(x0 + rand() * w, y0 + rand() * h, 2, x0 + w / 2, y0 + h / 2, w * 0.7);
      g.addColorStop(0, 'rgba(110,85,45,0.10)'); g.addColorStop(1, 'rgba(110,85,45,0)');
      x.fillStyle = g; x.fillRect(x0, y0, w, h);
    }
    // edge darkening
    x.strokeStyle = 'rgba(72,54,30,0.4)'; x.lineWidth = 3; x.strokeRect(x0 + 1, y0 + 1, w - 2, h - 2);
    x.restore();
  }

  function withCell(colIdx, fn) {
    const cx = (colIdx % 4) * cell, cy = Math.floor(colIdx / 4) * cell;
    x.save(); x.translate(cx, cy); fn(); x.restore();
  }

  // 0: 书法卷轴 "宁静致远" (vertical hanging scroll with wood rollers)
  withCell(0, () => {
    x.strokeStyle = 'rgba(40,30,20,0.8)'; x.lineWidth = 2;
    x.beginPath(); x.moveTo(128, 4); x.lineTo(92, 26); x.moveTo(128, 4); x.lineTo(164, 26); x.stroke();
    x.fillStyle = '#6b5836'; x.fillRect(52, 22, 152, 14); // brocade top
    agedPaper(64, 36, 128, 186, '#d9d0b4');
    x.fillStyle = '#201b16'; x.font = fontKai(44); x.textAlign = 'center'; x.textBaseline = 'middle';
    ['宁', '静', '致', '远'].forEach((ch, i) => x.fillText(ch, 128, 60 + i * 43));
    x.fillStyle = '#a3201a'; x.fillRect(158, 198, 18, 18);
    x.fillStyle = '#4b2e1a'; x.fillRect(54, 222, 148, 12); // wooden roller
    x.fillStyle = '#2d1c10'; x.fillRect(48, 224, 8, 8); x.fillRect(200, 224, 8, 8);
  });

  // 1: 毛笔书法条幅 "天道酬勤"
  withCell(1, () => {
    x.fillStyle = '#5c4829'; x.fillRect(58, 12, 140, 12);
    agedPaper(68, 24, 120, 208, '#cfc5a6');
    x.fillStyle = '#1d1914'; x.font = fontKai(42); x.textAlign = 'center'; x.textBaseline = 'middle';
    ['天', '道', '酬', '勤'].forEach((ch, i) => x.fillText(ch, 128, 50 + i * 48));
    x.fillStyle = '#9e211b'; x.fillRect(156, 206, 16, 16);
    x.fillStyle = '#4b2e1a'; x.fillRect(58, 232, 140, 10);
  });

  // 2: 优秀教师奖状 (red ornate border)
  withCell(2, () => {
    agedPaper(12, 40, 232, 176, '#d8c9a2');
    x.strokeStyle = '#b52b20'; x.lineWidth = 7; x.strokeRect(20, 48, 216, 160);
    x.strokeStyle = '#c89a3c'; x.lineWidth = 2; x.strokeRect(27, 55, 202, 146);
    x.fillStyle = '#b52b20'; x.font = fontKai(48); x.textAlign = 'center'; x.fillText('奖  状', 128, 108);
    x.fillStyle = '#2a221a'; x.font = 'bold 17px "SimSun", serif';
    x.fillText('王建国 同志：', 128, 138);
    x.font = '15px "SimSun", serif';
    x.fillText('被评为区级优秀教师，特发此状', 128, 162);
    x.fillText('以资鼓励。', 128, 184);
    x.strokeStyle = '#b52b20'; x.lineWidth = 3; x.beginPath(); x.arc(190, 186, 22, 0, Math.PI * 2); x.stroke();
  });

  // 3: 三好学生奖状
  withCell(3, () => {
    agedPaper(16, 48, 224, 164, '#e0d3b2');
    x.strokeStyle = '#c23a2b'; x.lineWidth = 5; x.strokeRect(22, 54, 212, 152);
    x.fillStyle = '#c23a2b'; x.font = fontKai(44); x.textAlign = 'center'; x.fillText('三好学生', 128, 106);
    x.fillStyle = '#28221c'; x.font = '16px "SimSun", serif';
    x.fillText('李小明 同学 在二年级评选中', 128, 138);
    x.fillText('表现优异 特发此证 以资鼓励', 128, 164);
    x.fillText('和平里小学 一九九六年', 128, 190);
  });

  // 4: 全家福老照片 (sepia 4 figures)
  withCell(4, () => {
    x.fillStyle = '#e4decb'; x.fillRect(34, 28, 188, 204); // white photo border
    x.fillStyle = '#8b7552'; x.fillRect(46, 40, 164, 168);
    // backdrop curtain
    x.fillStyle = '#766240'; x.fillRect(46, 40, 164, 120);
    // figures
    const fig = (fx, fy, s, dark) => {
      x.fillStyle = dark ? '#3b2f22' : '#5c4934';
      x.beginPath(); x.arc(fx, fy, 11 * s, 0, Math.PI * 2); x.fill();
      x.fillRect(fx - 13 * s, fy + 12 * s, 26 * s, 42 * s);
    };
    fig(86, 88, 1.2, true); fig(170, 88, 1.15, true);
    fig(108, 132, 0.85, false); fig(148, 134, 0.8, false);
    x.fillStyle = '#6d593b'; x.fillRect(46, 178, 164, 30);
    x.fillStyle = '#3b2f22'; x.font = '14px "KaiTi", serif'; x.textAlign = 'center'; x.fillText('一九八八 · 春', 128, 221);
  });

  // 5: 结婚照 (two formal figures portrait in oval vignette)
  withCell(5, () => {
    x.fillStyle = '#ded8c8'; x.fillRect(28, 24, 200, 212);
    x.fillStyle = '#b8ad96';
    x.beginPath(); x.ellipse(128, 122, 78, 92, 0, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#2c2926';
    x.beginPath(); x.arc(104, 100, 19, 0, Math.PI * 2); x.fill(); x.fillRect(80, 122, 48, 74);
    x.fillStyle = '#575049';
    x.beginPath(); x.arc(154, 104, 17, 0, Math.PI * 2); x.fill(); x.fillRect(133, 124, 44, 72);
    x.fillStyle = '#f0ece2'; x.fillRect(148, 120, 12, 20); // collar
    x.fillStyle = '#c4b9a2'; x.fillRect(80, 212, 96, 14);
  });

  // 6: 复古明星海报 (warm red vintage pin-up movie star poster)
  withCell(6, () => {
    agedPaper(18, 8, 220, 240, '#b93a2b');
    x.fillStyle = '#f0cf83'; x.fillRect(26, 14, 204, 46);
    x.fillStyle = '#8e1c14'; x.font = fontHei(32); x.textAlign = 'center'; x.fillText('银幕新星', 128, 49);
    // warm studio backdrop circle
    x.fillStyle = '#d99662'; x.beginPath(); x.arc(128, 136, 82, 0, Math.PI * 2); x.fill();
    // dark wavy hair mass & shoulders
    x.fillStyle = '#261a19';
    x.beginPath(); x.ellipse(128, 120, 52, 58, 0, 0, Math.PI * 2); x.fill();
    x.beginPath(); x.moveTo(56, 232); x.bezierCurveTo(62, 180, 98, 176, 128, 176); x.bezierCurveTo(158, 176, 194, 180, 200, 232); x.closePath(); x.fill();
    // face with soft side-light
    const fg = x.createLinearGradient(96, 120, 160, 120); fg.addColorStop(0, '#f0c9a2'); fg.addColorStop(1, '#d59d77');
    x.fillStyle = fg; x.beginPath(); x.ellipse(128, 130, 33, 42, 0, 0, Math.PI * 2); x.fill();
    // neck & collar highlight
    x.fillStyle = '#e0b089'; x.fillRect(115, 166, 26, 18);
    x.fillStyle = '#f4e4c8'; x.beginPath(); x.moveTo(110, 178); x.lineTo(128, 202); x.lineTo(146, 178); x.closePath(); x.fill();
    // bangs, eyebrows, eyes, red lips
    x.fillStyle = '#261a19'; x.beginPath(); x.ellipse(122, 98, 34, 15, -0.15, 0, Math.PI * 2); x.fill();
    x.strokeStyle = '#3b2620'; x.lineWidth = 3;
    x.beginPath(); x.moveTo(108, 126); x.quadraticCurveTo(115, 122, 121, 126); x.moveTo(135, 126); x.quadraticCurveTo(141, 122, 148, 126); x.stroke();
    x.fillStyle = '#241816'; x.beginPath(); x.arc(115, 133, 2.6, 0, Math.PI * 2); x.arc(141, 133, 2.6, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#b52520'; x.beginPath(); x.ellipse(128, 155, 9, 4.5, 0, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#241920'; x.fillRect(28, 214, 200, 30);
    x.fillStyle = '#f2dfb2'; x.font = fontKai(21); x.fillText('今夜星光灿烂 · 主演', 128, 236);
  });

  // 7: 老电影海报 (midnight blue "夜归人" noir poster with moon, skyline, figures & lamp beam)
  withCell(7, () => {
    const bg = x.createLinearGradient(0, 8, 0, 248); bg.addColorStop(0, '#162033'); bg.addColorStop(1, '#2c3a56');
    x.fillStyle = bg; x.fillRect(20, 8, 216, 240);
    x.strokeStyle = '#d8b46c'; x.lineWidth = 2; x.strokeRect(26, 14, 204, 228);
    x.fillStyle = '#f0dfb4'; x.beginPath(); x.arc(172, 62, 26, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#203049'; x.beginPath(); x.arc(182, 54, 22, 0, Math.PI * 2); x.fill(); // crescent shadow
    // distant city skyline
    x.fillStyle = '#101828';
    for (const [bx, bw, bh] of [[26, 24, 70], [50, 18, 96], [68, 30, 58], [98, 22, 110], [120, 34, 82], [154, 26, 100], [180, 24, 64], [204, 26, 88]]) x.fillRect(bx, 230 - bh, bw, bh);
    // streetlamp cone & two silhouettes
    x.fillStyle = 'rgba(236,196,120,0.22)'; x.beginPath(); x.moveTo(64, 110); x.lineTo(32, 230); x.lineTo(116, 230); x.closePath(); x.fill();
    x.strokeStyle = '#0b101c'; x.lineWidth = 4; x.beginPath(); x.moveTo(64, 230); x.lineTo(64, 104); x.quadraticCurveTo(64, 98, 74, 102); x.stroke();
    x.fillStyle = '#090d18'; x.beginPath(); x.arc(82, 186, 6, 0, Math.PI * 2); x.fill(); x.fillRect(77, 192, 10, 30);
    x.beginPath(); x.arc(94, 190, 5, 0, Math.PI * 2); x.fill(); x.fillRect(90, 195, 8, 27);
    x.fillStyle = '#e84b2e'; x.font = fontKai(46); x.textAlign = 'center'; x.fillText('夜归人', 128, 66);
    x.fillStyle = '#f0dfb4'; x.font = fontHei(15); x.fillText('一九九四 · 经典故事片', 128, 222);
  });

  // 8: 九九乘法口诀表
  withCell(8, () => {
    agedPaper(8, 14, 240, 228, '#e2d9bc');
    x.fillStyle = '#224b8c'; x.fillRect(8, 14, 240, 30);
    x.fillStyle = '#fff'; x.font = fontHei(20); x.textAlign = 'center'; x.fillText('九九乘法口诀表', 128, 37);
    const nums = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
    x.font = 'bold 11px "SimSun", serif';
    for (let r = 0; r < 9; r++) {
      for (let c = 0; c <= r; c++) {
        const txt = `${nums[c]}${nums[r]}${r === c && r === 0 ? '得一' : (c === r ? `得${nums[r]}` : (r * (c + 1) >= 10 ? `${r * (c + 1)}` : '得' + nums[r * (c + 1) - 1]))}`;
        const label = (c + 1) * (r + 1) < 10 && c !== r ? `${nums[c]}${nums[r]}得${nums[(c + 1) * (r + 1) - 1]}` : `${nums[c]}${nums[r]}${nums[(c + 1) * (r + 1) - 1]}`;
        x.fillStyle = '#1e2430';
        x.fillText(label, 20 + c * 26 + 12, 62 + r * 19 + 6);
      }
    }
  });

  // 9: 汉语拼音字母表
  withCell(9, () => {
    agedPaper(10, 10, 236, 236, '#e6dec4');
    x.fillStyle = '#c93a2c'; x.font = fontHei(26); x.textAlign = 'center'; x.fillText('汉语拼音', 128, 42);
    const rows = ['a o e   i u ü', 'b p m f   d t n l', 'g k h   j q x', 'zh ch sh r  z c s', 'y w   ai ei ui', 'ao ou iu  ie üe'];
    const cols = ['#2b62b0', '#c22e26', '#2a7d43'];
    rows.forEach((r, i) => {
      x.fillStyle = cols[i % 3]; x.font = fontHei(22); x.fillText(r, 128, 76 + i * 28);
    });
  });

  // 10: 无线电电路原理图
  withCell(10, () => {
    x.fillStyle = '#d8dfd8'; x.fillRect(12, 20, 232, 216);
    x.strokeStyle = 'rgba(80,110,140,0.22)'; x.lineWidth = 1;
    for (let i = 12; i < 244; i += 12) { x.beginPath(); x.moveTo(i, 20); x.lineTo(i, 236); x.stroke(); }
    x.fillStyle = '#1d3b6e'; x.font = fontHei(19); x.textAlign = 'center'; x.fillText('晶体管收音机电路图', 128, 44);
    x.strokeStyle = '#1c3558'; x.lineWidth = 2.5;
    // schematic lines & resistors/caps
    for (const yy of [86, 132, 178]) {
      x.beginPath(); x.moveTo(30, yy); x.lineTo(74, yy); x.stroke();
      x.strokeRect(74, yy - 7, 32, 14);
      x.beginPath(); x.moveTo(106, yy); x.lineTo(156, yy); x.lineTo(156, yy + 24); x.moveTo(156, yy - 22); x.lineTo(156, yy); x.lineTo(222, yy); x.stroke();
      x.beginPath(); x.arc(184, yy - 6, 12, 0, Math.PI * 2); x.stroke();
      x.beginPath(); x.moveTo(146, yy + 8); x.lineTo(166, yy + 8); x.moveTo(146, yy + 14); x.lineTo(166, yy + 14); x.stroke();
    }
  });

  // 11: 年画 胖娃娃抱鲤鱼 (bold red/gold folk style)
  withCell(11, () => {
    x.fillStyle = '#c83324'; x.fillRect(14, 14, 228, 228);
    x.strokeStyle = '#e8b948'; x.lineWidth = 6; x.strokeRect(22, 22, 212, 212);
    x.fillStyle = '#f2cf68'; x.beginPath(); x.arc(128, 120, 84, 0, Math.PI * 2); x.fill();
    // fish
    x.fillStyle = '#d33a24'; x.beginPath(); x.ellipse(132, 148, 56, 28, -0.25, 0, Math.PI * 2); x.fill();
    x.beginPath(); x.moveTo(180, 138); x.lineTo(212, 118); x.lineTo(208, 168); x.closePath(); x.fill();
    // baby face
    x.fillStyle = '#f6dfbd'; x.beginPath(); x.arc(108, 96, 32, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#2a1c14'; x.beginPath(); x.arc(98, 94, 4, 0, Math.PI * 2); x.arc(118, 94, 4, 0, Math.PI * 2); x.fill();
    x.strokeStyle = '#b52b20'; x.lineWidth = 3; x.beginPath(); x.arc(108, 104, 9, 0.2, Math.PI - 0.2); x.stroke();
    x.fillStyle = '#d33a24'; x.fillRect(100, 62, 16, 10);
    x.fillStyle = '#f6dfbd'; x.font = fontKai(30); x.textAlign = 'center'; x.fillText('年年有余', 128, 224);
  });

  // 12: 红双喜剪纸 (clean red round paper-cut with cream 囍 character)
  withCell(12, () => {
    x.fillStyle = '#c22019'; x.beginPath(); x.arc(128, 128, 112, 0, Math.PI * 2); x.fill();
    x.strokeStyle = '#f0b8a8'; x.lineWidth = 4; x.beginPath(); x.arc(128, 128, 99, 0, Math.PI * 2); x.stroke();
    x.strokeStyle = '#f6d6c8'; x.lineWidth = 2; x.beginPath(); x.arc(128, 128, 91, 0, Math.PI * 2); x.stroke();
    x.fillStyle = '#f6d6c8'; x.font = fontKai(112); x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('囍', 128, 126);
    x.font = fontKai(15); x.fillText('百年好合', 128, 206);
  });

  // 13: 小孩蜡笔画
  withCell(13, () => {
    x.fillStyle = '#e8e4d6'; x.fillRect(22, 24, 212, 204);
    // tape strips
    x.fillStyle = 'rgba(210,196,140,0.8)'; x.fillRect(14, 20, 42, 14); x.fillRect(200, 20, 42, 14);
    // crayon sun
    x.strokeStyle = '#e5b52a'; x.lineWidth = 6; x.beginPath(); x.arc(192, 62, 22, 0, Math.PI * 2); x.stroke();
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; x.beginPath(); x.moveTo(192 + Math.cos(a) * 28, 62 + Math.sin(a) * 28); x.lineTo(192 + Math.cos(a) * 40, 62 + Math.sin(a) * 40); x.stroke(); }
    // house
    x.strokeStyle = '#a8532c'; x.lineWidth = 7;
    x.strokeRect(74, 122, 72, 56); x.beginPath(); x.moveTo(66, 122); x.lineTo(110, 84); x.lineTo(154, 122); x.stroke();
    x.strokeStyle = '#3f73b8'; x.strokeRect(100, 148, 20, 30);
    // stick figures
    x.strokeStyle = '#333'; x.lineWidth = 4;
    for (const fx of [52, 182]) { x.beginPath(); x.arc(fx, 150, 8, 0, Math.PI * 2); x.moveTo(fx, 158); x.lineTo(fx, 186); x.moveTo(fx - 12, 170); x.lineTo(fx + 12, 170); x.moveTo(fx, 186); x.lineTo(fx - 9, 202); x.moveTo(fx, 186); x.lineTo(fx + 9, 202); x.stroke(); }
    // grass
    x.strokeStyle = '#47963d'; x.lineWidth = 4;
    for (let gx = 30; gx < 226; gx += 9) { x.beginPath(); x.moveTo(gx, 210); x.lineTo(gx + 3, 196); x.stroke(); }
    x.fillStyle = '#c92e24'; x.font = fontKai(20); x.textAlign = 'center'; x.fillText('我爱我家', 128, 222);
  });

  // 14: 手写便签 (出差水电已关 / 快递放门口)
  withCell(14, () => {
    agedPaper(40, 48, 176, 152, '#ebe5cf');
    x.strokeStyle = 'rgba(90,130,180,0.35)'; x.lineWidth = 1;
    for (let ly = 86; ly < 190; ly += 24) { x.beginPath(); x.moveTo(44, ly); x.lineTo(212, ly); x.stroke(); }
    x.fillStyle = 'rgba(220,200,120,0.85)'; x.fillRect(92, 40, 72, 18);
    x.fillStyle = '#222630'; x.font = fontKai(28); x.textAlign = 'center';
    x.fillText('出差几天', 128, 92);
    x.fillText('水电煤气已关', 128, 124);
    x.fillText('快递放门口', 128, 156);
    x.font = fontKai(20); x.fillText('—— 对门 老李', 152, 186);
  });

  // 15: 电费催缴单
  withCell(15, () => {
    agedPaper(32, 30, 192, 196, '#e6b8b4');
    x.fillStyle = '#a31f18'; x.font = fontHei(26); x.textAlign = 'center'; x.fillText('电费催缴通知', 128, 66);
    x.fillStyle = '#221c1a'; x.font = '16px "SimSun", serif';
    x.fillText('安居里12栋 2单元 3楼', 128, 102);
    x.font = fontHei(20); x.fillText('欠费金额：187.50 元', 128, 136);
    x.font = '15px "SimSun", serif'; x.fillText('请于本月25日前到供电所缴纳', 128, 164);
    x.fillText('逾期将按规定停止供电', 128, 188);
    x.strokeStyle = '#a31f18'; x.lineWidth = 3; x.strokeRect(58, 200, 140, 20);
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({
    map: tex, alphaTest: 0.5, transparent: false, roughness: 0.82, metalness: 0,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3
  });
  mat.userData.decal = true; mat.color.setHex(0xb8ae98);
  ctx.materials.posterAtlas = mat;
  return mat;
}

// Place poster cell on a wall (uses verified wall convention; u = along-wall coordinate, UV rect into 4x4 cell)
export function poster(ctx, cellIdx, axis, fixed, sideDir, u, yCenter, w, h, tilt = 0) {
  buildPosterAtlas(ctx);
  const col = cellIdx % 4, row = Math.floor(cellIdx / 4);
  const u0 = col / 4 + 0.002, u1 = (col + 1) / 4 - 0.002;
  const v0 = 1 - (row + 1) / 4 + 0.002, v1 = 1 - row / 4 - 0.002;
  addWallPlate(ctx, ctx.materials.posterAtlas, axis, fixed, sideDir, u, yCenter, w, h, { offset: 0.016, uvRect: [u0, v0, u1, v1], tilt });
}

// Height measurement paper strip (unique texture)
export function heightChart(ctx, axis, fixed, sideDir, u, yBottom) {
  if (!ctx.materials.heightChartMat) {
    const c = document.createElement('canvas'); c.width = 64; c.height = 512;
    const x = c.getContext('2d');
    x.fillStyle = '#ddd6be'; x.fillRect(0, 0, 64, 512);
    x.strokeStyle = '#332c24'; x.lineWidth = 2;
    x.font = '14px "SimSun", serif';
    for (let i = 0; i <= 12; i++) {
      const yy = 500 - i * 40;
      x.beginPath(); x.moveTo(4, yy); x.lineTo(i % 2 === 0 ? 34 : 22, yy); x.stroke();
      if (i % 2 === 0) { x.fillStyle = '#332c24'; x.fillText(String(60 + i * 10), 36, yy + 5); }
    }
    x.fillStyle = '#b5241c'; x.font = 'bold 12px sans-serif'; x.fillText('身高记录', 8, 14);
    x.font = '11px "SimSun", serif';
    x.fillText('2012.5', 10, 236); x.fillText('2014.5', 10, 156); x.fillText('2016.5', 10, 76);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    ctx.materials.heightChartMat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 });
    ctx.materials.heightChartMat.userData.decal = true;
  }
  addWallPlate(ctx, ctx.materials.heightChartMat, axis, fixed, sideDir, u, yBottom + 0.75, 0.14, 1.5, { offset: 0.017 });
}

// Wall stain rectangle left by removed cabinet/picture (色差方框: lighter center, darker aged border shadow)
export function wallGhostRect(ctx, axis, fixed, sideDir, u, yCenter, w, h) {
  if (!ctx.materials.ghostFrameMat) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const x = c.getContext('2d');
    x.clearRect(0, 0, 256, 256);
    // Soft lighter patch where furniture shielded wall from smoke/sun (feathered edge, no crisp frame line)
    if ('filter' in x) x.filter = 'blur(7px)';
    x.fillStyle = 'rgba(214,204,178,0.10)';
    x.fillRect(20, 20, 216, 220);
    // Irregular dust shadow trace along top & side edges where back panel pressed to wall
    if ('filter' in x) x.filter = 'blur(2.5px)';
    x.strokeStyle = 'rgba(74,58,36,0.26)'; x.lineWidth = 4;
    x.beginPath(); x.moveTo(20, 20); x.lineTo(236, 20); x.moveTo(20, 20); x.lineTo(20, 238); x.moveTo(236, 20); x.lineTo(236, 238); x.stroke();
    if ('filter' in x) x.filter = 'none';
    // Mottled aged blotches inside & peel specks
    for (let i = 0; i < 26; i++) {
      x.fillStyle = i % 2 ? 'rgba(140,120,88,0.07)' : 'rgba(230,222,200,0.08)';
      x.beginPath(); x.arc(30 + ((i * 53) % 196), 30 + ((i * 89) % 200), 5 + (i % 5) * 3, 0, Math.PI * 2); x.fill();
    }
    // Small nail hole near top center
    x.fillStyle = 'rgba(42,32,24,0.75)'; x.beginPath(); x.arc(128, 26, 3, 0, Math.PI * 2); x.fill();
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    ctx.materials.ghostFrameMat = new THREE.MeshStandardMaterial({ map: t, color: 0x8a806e, transparent: true, depthWrite: false, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -3 });
    ctx.materials.ghostFrameMat.userData.decal = true;
  }
  addWallPlate(ctx, ctx.materials.ghostFrameMat, axis, fixed, sideDir, u, yCenter, w, h, { offset: 0.012 });
}

// Marker-labeled moving box ("书", "冬衣", "杂物") — shared materials per label text
function boxLabelMat(ctx, text) {
  if (!ctx._boxLabelMats) ctx._boxLabelMats = {};
  if (ctx._boxLabelMats[text]) return ctx._boxLabelMats[text];
  const c = document.createElement('canvas'); c.width = 128; c.height = 96;
  const x = c.getContext('2d');
  x.fillStyle = '#8d6c44'; x.fillRect(0, 0, 128, 96);
  x.fillStyle = '#d8d0bc'; x.fillRect(14, 18, 100, 60); // white sticker
  x.fillStyle = '#1f1d1b'; x.font = 'bold 36px "KaiTi", "SimHei", sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 64, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.85 });
  m.userData.decal = true;
  ctx._boxLabelMats[text] = m;
  return m;
}

// MirrorPlacer: author props in West-plan coordinates (u negative in [-10.35,-2.2], z in [-5.85,5.85]).
// Maps to world X via side (-1 = West uses u directly; +1 = East mirrors X -> -u). Local rotations mirrored via ry*side.
export class MP {
  constructor(ctx, side) {
    this.ctx = ctx; this.B = ctx.batch; this.W = ctx.world; this.side = side;
  }
  X(u) { return this.side < 0 ? u : -u; }
  // front direction on West plan ('S'/'N'/'E'/'W') -> world rotation around Y so local +z points that way (mirrored for East)
  rot(front) {
    const dir = this.side < 0 ? front : (front === 'E' ? 'W' : front === 'W' ? 'E' : front);
    switch (dir) {
      case 'S': return 0; case 'N': return Math.PI; case 'E': return Math.PI / 2; case 'W': return -Math.PI / 2;
      default: return 0;
    }
  }
  pt(u, y, z) { return [this.X(u), y, z]; }
  // Box at West-plan u center, bottom y (world absolute), z center
  box(mat, u, yBottom, z, w, h, d, opts = {}) {
    // opts.ry is already a WORLD-space Y rotation (use mp.rot(front) for front-facing props)
    this.B.addBox(mat, this.X(u), yBottom + h / 2, z, w, h, d, { ...opts, ry: opts.ry || 0 });
  }
  cyl(mat, u, yBottom, z, rTop, rBot, h, seg = 10, opts = {}) {
    this.B.addCyl(mat, this.X(u), yBottom + h / 2, z, rTop, rBot, h, seg, opts);
  }
  tube(mat, u1, y1, z1, u2, y2, z2, r, seg = 6) {
    this.B.addTube(mat, [this.X(u1), y1, z1], [this.X(u2), y2, z2], r, seg);
  }
  coll(u, yBottom, z, w, h, d, tag = 'detail', ry = 0) {
    const r = ry || 0;
    const hw = Math.abs(w * Math.cos(r)) / 2 + Math.abs(d * Math.sin(r)) / 2;
    const hd = Math.abs(w * Math.sin(r)) / 2 + Math.abs(d * Math.cos(r)) / 2;
    const x = this.X(u);
    this.W.addCollider(x - hw, x + hw, yBottom, yBottom + h, z - hd, z + hd, tag);
  }
  // Axis-aligned furniture box WITH collider (u along West X, z along world Z)
  solidBox(mat, u, yBottom, z, w, h, d, tag = 'furniture', opts = {}) {
    this.box(mat, u, yBottom, z, w, h, d, opts);
    this.coll(u, yBottom, z, w, h, d, tag, opts.ry || 0);
  }
}

// ---------------- Detailed prop builders (all solid furniture automatically collided) ----------------

export function bookshelfFull(mp, u, y, z, front = 'S', width = 1.1) {
  const B = mp.B;
  mp.box('woodMid', u, y, z, width, 1.85, 0.34);
  // Carve visual shelves by adding dark shelf cavities on front face & books rows (book rows proud of body front)
  const rot = mp.rot(front);
  // compute front offset vector in world (sin rot, cos rot)
  const fx = Math.sin(rot), fz = Math.cos(rot);
  const cx = mp.X(u), cz = z;
  for (let s = 0; s < 4; s++) {
    const sy = y + 0.14 + s * 0.42;
    // dark back recess strip
    mp.box('woodDark', u + fx * 0.16, sy - 0.01, z + fz * 0.16, width - 0.08, 0.025, 0.04);
    let off = -(width - 0.14) / 2;
    while (off < (width - 0.14) / 2 - 0.03) {
      const bw = rr(0.024, 0.052);
      const bh = rr(0.22, 0.33);
      const alongX = fx === 0 ? 1 : 0; // local X direction (perpendicular to front vector in horizontal plane)
      // local X vector = (cos rot, -sin rot)
      const lx = Math.cos(rot), lz = -Math.sin(rot);
      const bu = u + (lx * (off + bw / 2)) * (mp.side < 0 ? 1 : -1); // careful: u is West-plan, convert via MP coordinates below instead
      // Use direct world position for books to avoid double mirror:
      const wx = cx + lx * (off + bw / 2) + fx * 0.16;
      const wz = cz + lz * (off + bw / 2) + fz * 0.16;
      B.addBox(pick(['plasticRed', 'woodDark', 'plasticBlue', 'plasticGreen', 'curtain', 'woodMid']), wx, sy + bh / 2, wz, alongX ? bw : 0.14, bh, alongX ? 0.14 : bw, { ry: rot });
      off += bw + 0.003;
    }
  }
  mp.coll(u, y, z, width, 1.85, 0.34, 'bookshelf');
}

export function mug(mp, u, y, z, mat = 'enamel') {
  mp.cyl(mat, u, y, z, 0.04, 0.037, 0.09, 10);
  mp.cyl('waterSurface', u, y + 0.082, z, 0.034, 0.034, 0.004, 10);
  mp.tube(mat, u + 0.04, y + 0.075, z, u + 0.062, y + 0.055, z, 0.006, 4);
  mp.tube(mat, u + 0.04, y + 0.025, z, u + 0.062, y + 0.055, z, 0.006, 4);
}

export function ashtrayButts(mp, u, y, z) {
  mp.cyl('glass', u, y, z, 0.05, 0.055, 0.028, 12);
  mp.cyl('concrete', u, y + 0.018, z, 0.04, 0.04, 0.006, 10);
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05, r = rr(0.01, 0.035);
    mp.box('plasticWhite', u + Math.cos(a) * r, y + 0.024, z + Math.sin(a) * r, 0.036, 0.006, 0.007, { ry: a });
    mp.box('plasticYellow', u + Math.cos(a) * r + 0.012, y + 0.025, z + Math.sin(a) * r, 0.009, 0.006, 0.007, { ry: a });
  }
}

export function medicineBottles(mp, u, y, z) {
  mp.cyl('plasticYellow', u - 0.05, y, z, 0.022, 0.022, 0.075, 10); // amber-ish bottle body
  mp.cyl('plasticWhite', u - 0.05, y + 0.075, z, 0.02, 0.02, 0.018, 10);
  mp.cyl('ceramic', u + 0.02, y, z + 0.02, 0.024, 0.024, 0.065, 10);
  mp.cyl('plasticBlue', u + 0.02, y + 0.065, z + 0.02, 0.022, 0.022, 0.016, 10);
  mp.box('cardboard', u + 0.09, y, z - 0.02, 0.09, 0.05, 0.06, { ry: 0.2 }); // medicine box
}

export function glassesOnTable(mp, u, y, z) {
  // 老花镜: two thin torus rims + bridge + folded temples lying flat on desk
  for (const dx of [-0.032, 0.032]) {
    const g = new THREE.TorusGeometry(0.026, 0.0028, 5, 16);
    g.rotateX(Math.PI / 2);
    g.translate(mp.X(u + dx), y + 0.004, z);
    mp.B.addGeometry('ironDark', g);
  }
  mp.tube('ironDark', u - 0.01, y + 0.006, z, u + 0.01, y + 0.006, z, 0.002, 4);
  mp.tube('ironDark', u - 0.05, y + 0.006, z, u - 0.05, y + 0.006, z + 0.09, 0.002, 4);
  mp.tube('ironDark', u + 0.05, y + 0.006, z, u + 0.05, y + 0.006, z + 0.09, 0.002, 4);
}

export function photoFrameTable(mp, u, y, z, front = 'S', posterCell = 4) {
  const rot = mp.rot(front);
  const cx = mp.X(u), cz = z;
  const fx = Math.sin(rot), fz = Math.cos(rot);
  mp.box('woodDark', u, y, z, 0.16, 0.2, 0.025, { ry: rot });
  // Use wallPlate on a small rotated quad? Simpler: poster atlas on vertical plane via world quad:
  const B = mp.B;
  buildPosterAtlas(mp.ctx);
  const col = posterCell % 4, row = Math.floor(posterCell / 4);
  const u0 = col / 4 + 0.003, u1 = (col + 1) / 4 - 0.003, v0 = 1 - (row + 1) / 4 + 0.003, v1 = 1 - row / 4 - 0.003;
  // Quad on front face at distance 0.014 along front normal
  const w = 0.14, h = 0.18, off = 0.014;
  const cX = cx + fx * off, cZ = cz + fz * off, cY = y + 0.1;
  const rx = Math.cos(rot), rz = -Math.sin(rot); // local X (right) direction
  const p0 = [cX - rx * w / 2, cY - h / 2, cZ - rz * w / 2];
  const p1 = [cX + rx * w / 2, cY - h / 2, cZ + rz * w / 2];
  const p2 = [cX + rx * w / 2, cY + h / 2, cZ + rz * w / 2];
  const p3 = [cX - rx * w / 2, cY + h / 2, cZ - rz * w / 2];
  // check orientation outward: (p1-p0)x(p3-p0) should align front (fx,0,fz)
  const ux = p1[0] - p0[0], uz = p1[2] - p0[2];
  const ny = ux * 0 - uz * 0; // compute full cross
  const nx = (p1[1] - p0[1]) * (p3[2] - p0[2]) - (p1[2] - p0[2]) * (p3[1] - p0[1]);
  const ny2 = (p1[2] - p0[2]) * (p3[0] - p0[0]) - (p1[0] - p0[0]) * (p3[2] - p0[2]);
  const nz = ux * (p3[1] - p0[1]) - (p1[1] - p0[1]) * 0; // skip manual; use emit orientation check below
  void nx; void ny; void ny2; void nz;
  const ux3 = new THREE.Vector3(ux, p1[1] - p0[1], uz), vx3 = new THREE.Vector3(p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]);
  const cr = ux3.cross(vx3);
  if (cr.x * fx + cr.z * fz >= 0) B.addQuad(mp.ctx.materials.posterAtlas, p0, p1, p2, p3, [u0, v0], [u1, v0], [u1, v1], [u0, v1]);
  else B.addQuad(mp.ctx.materials.posterAtlas, p0, p3, p2, p1, [u0, v0], [u0, v1], [u1, v1], [u1, v0]);
}

export function radioVintage(mp, u, y, z, front = 'S') {
  mp.box('woodMid', u, y, z, 0.32, 0.18, 0.12, { ry: mp.side < 0 ? 0 : 0 });
  // speaker grille & dial on +z front (for N-facing rotate via ry)
  const r = mp.rot(front);
  mp.box('woodDark', u + Math.sin(r) * 0.062, y + 0.03, z + Math.cos(r) * 0.062, 0.14, 0.11, 0.012, { ry: r });
  mp.box('plasticYellow', u + Math.sin(r) * 0.064 - Math.cos(r) * 0.07, y + 0.12, z + Math.cos(r) * 0.064 + Math.sin(r) * 0.07, 0.07, 0.03, 0.012, { ry: r });
  mp.tube('chrome', u, y + 0.18, z, u + 0.1, y + 0.42, z + 0.04, 0.003, 4);
}

export function instantNoodles(mp, u, y, z) {
  mp.cyl('plasticRed', u, y, z, 0.048, 0.04, 0.105, 12);
  mp.cyl('plasticWhite', u, y + 0.105, z, 0.049, 0.049, 0.008, 12);
  mp.box('woodLight', u + 0.01, y + 0.105, z, 0.006, 0.13, 0.006, { rz: 0.25 });
  mp.box('woodLight', u - 0.005, y + 0.105, z, 0.006, 0.12, 0.006, { rz: -0.15 });
}

export function beerBottlesFloor(mp, u, y, z, n = 6, spread = 0.4) {
  for (let i = 0; i < n; i++) {
    const uu = u + rr(-spread / 2, spread / 2), zz = z + rr(-spread / 2, spread / 2);
    if (i % 3 === 2) {
      // lying on side (height 0.06 -> walkable below step height)
      mp.B.addCyl('plasticGreen', mp.X(uu), y + 0.032, zz, 0.03, 0.03, 0.24, 8, { rz: Math.PI / 2 });
    } else {
      mp.cyl('plasticGreen', uu, y, zz, 0.03, 0.03, 0.19, 8);
      mp.cyl('plasticGreen', uu, y + 0.19, zz, 0.012, 0.028, 0.09, 8);
    }
  }
}

export function foamBoxes(mp, u, y, z, n = 3) {
  for (let i = 0; i < n; i++) mp.box('plasticWhite', u + rr(-0.015, 0.015), y + i * 0.045, z + rr(-0.015, 0.015), 0.17, 0.042, 0.14, { ry: rr(-0.2, 0.2) });
}

export function booksStack(mp, u, y, z, n = 4) {
  let cy = y;
  for (let i = 0; i < n; i++) {
    const h = rr(0.025, 0.05);
    mp.box(pick(['woodDark', 'plasticRed', 'plasticBlue', 'curtain', 'plasticGreen']), u, cy, z, rr(0.2, 0.26), h, rr(0.14, 0.19), { ry: rr(-0.18, 0.18) });
    cy += h + 0.002;
  }
}

export function yarnBasket(mp, u, y, z) {
  mp.cyl('cardboard', u, y, z, 0.11, 0.09, 0.1, 12, { openEnded: true });
  mp.cyl('cardboard', u, y + 0.005, z, 0.09, 0.09, 0.01, 12);
  for (const [ox, oz, m] of [[-0.04, 0, 'plasticRed'], [0.04, 0.02, 'plasticBlue'], [0, -0.03, 'curtain']]) {
    mp.B.addGeometry(m, new THREE.SphereGeometry(0.036, 8, 6).translate(mp.X(u + ox), y + 0.09, z + oz));
  }
  mp.tube('woodLight', u - 0.05, y + 0.05, z, u + 0.1, y + 0.28, z + 0.04, 0.0025, 4);
  mp.tube('woodLight', u - 0.02, y + 0.05, z, u + 0.14, y + 0.25, z - 0.03, 0.0025, 4);
}

export function computerDeskSet(mp, u, y, z, front = 'S') {
  const r = mp.rot(front);
  const cx = mp.X(u), cz = z;
  const fx = Math.sin(r), fz = Math.cos(r); // local +z (front) world dir
  const lx = Math.cos(r), lz = -Math.sin(r); // local +x world dir
  const P = (dx, dy, dz) => [cx + lx * dx + fx * dz, y + dy, cz + lz * dx + fz * dz];

  // Desk 1.2 x 0.58 top at y+0.74
  mp.box('woodMid', u, y + 0.74, z, 1.2, 0.04, 0.58, { ry: r });
  for (const dx of [-0.54, 0.54]) for (const dz of [-0.24, 0.24]) {
    const p = P(dx, 0, dz);
    mp.B.addBox('woodDark', p[0], y + 0.37, p[2], 0.04, 0.74, 0.04, { ry: r });
  }
  // CRT beige monitor on desk
  const mPos = P(-0.12, 0.76, -0.05);
  mp.B.addBox('fridgeBody', mPos[0], y + 0.94, mPos[2], 0.38, 0.36, 0.36, { ry: r });
  const scr = P(-0.12, 0.94, 0.135);
  mp.B.addBox('plasticBlack', scr[0], y + 0.94, scr[2], 0.31, 0.27, 0.01, { ry: r });
  const scrGeo = new THREE.PlaneGeometry(0.26, 0.22); scrGeo.rotateY(r); scrGeo.translate(scr[0] + fx * 0.0075, y + 0.94, scr[2] + fz * 0.0075); mp.B.addGeometry('computerScreenMat', scrGeo);
  // Keyboard (key rows) & mouse on pad
  const kb = P(-0.12, 0.76, 0.2);
  mp.B.addBox('fridgeBody', kb[0], kb[1] + 0.012, kb[2], 0.42, 0.024, 0.15, { ry: r });
  for (let kr = 0; kr < 3; kr++) {
    const kp = P(-0.12, 0.785, 0.16 + kr * 0.04);
    mp.B.addBox('plasticWhite', kp[0], y + 0.785, kp[2], 0.38, 0.006, 0.022, { ry: r });
  }
  const ms = P(0.2, 0.76, 0.2);
  mp.B.addBox('woodDark', ms[0], y + 0.762, ms[2], 0.2, 0.004, 0.2, { ry: r });
  mp.B.addBox('plasticWhite', ms[0], y + 0.778, ms[2], 0.06, 0.028, 0.09, { ry: r });
  // Computer tower on floor beside desk
  const tw = P(0.78, 0, -0.05);
  mp.B.addBox('fridgeBody', tw[0], y + 0.24, tw[2], 0.22, 0.48, 0.46, { ry: r });
  mp.B.addBox('plasticBlack', tw[0] + fx * 0.112, y + 0.34, tw[2] + fz * 0.112, 0.14, 0.03, 0.008, { ry: r });
  mp.coll(u, y, z, Math.abs(lx) > 0.5 ? 1.2 : 0.58, 0.78, Math.abs(lx) > 0.5 ? 0.58 : 1.2, 'desk');
  mp.W.addCollider(tw[0] - 0.13, tw[0] + 0.13, y, y + 0.5, tw[2] - 0.25, tw[2] + 0.25, 'tower');
  // stack of CD cases on desk corner
  const cd = P(0.36, 0.78, -0.12);
  for (let k = 0; k < 6; k++) mp.B.addBox(pick(['plasticBlue', 'plasticRed', 'plasticBlack']), cd[0], y + 0.765 + k * 0.012, cd[2], 0.12, 0.01, 0.13, { ry: r + rr(-0.15, 0.15) });
}

export function mahjongTable(mp, u, y, z) {
  // Square folding table with dark green baize cloth & scattered mahjong tiles
  mp.box('woodDark', u, y + 0.74, z, 0.96, 0.04, 0.96);
  mp.box('plasticGreen', u, y + 0.766, z, 0.96, 0.012, 0.96, { uvScale: 2 });
  for (const ox of [-0.4, 0.4]) for (const oz of [-0.4, 0.4]) mp.box('ironDark', u + ox, y, z + oz, 0.04, 0.74, 0.04);
  // Mahjong wall stacks along 4 edges & scattered discard pool in middle
  for (let side = 0; side < 4; side++) {
    const r = side * Math.PI / 2;
    const lx = Math.cos(r), lz = -Math.sin(r), fx = Math.sin(r), fz = Math.cos(r);
    for (let t = 0; t < 13; t++) {
      const d = -0.36 + t * 0.055;
      const uu = u + (lx * d + fx * 0.36) * (mp.side < 0 ? 1 : 1); // compute directly in world to avoid mirror confusion
      const wx = mp.X(u) + lx * d + fx * 0.36, wz = z + lz * d + fz * 0.36;
      mp.B.addBox('ceramic', wx, y + 0.8, wz, 0.04, 0.055, 0.055, { ry: r });
      void uu;
    }
  }
  // discard pool random tiles face-up/down in center
  for (let i = 0; i < 28; i++) {
    const wx = mp.X(u) + rr(-0.2, 0.2), wz = z + rr(-0.2, 0.2);
    mp.B.addBox(i % 3 === 0 ? 'plasticGreen' : 'ceramic', wx, y + 0.783, wz, 0.026, 0.022, 0.036, { ry: rand() * 3 });
  }
  mp.coll(u, y, z, 0.96, 0.8, 0.96, 'table');
  // 4 mismatched stools around table
  for (const [du, dz] of [[0, -0.74], [0, 0.74], [-0.74, 0], [0.74, 0]]) {
    mp.box('woodMid', u + du, y + 0.4, z + dz, 0.34, 0.035, 0.34);
    for (const ox of [-0.13, 0.13]) for (const oz of [-0.13, 0.13]) mp.box('woodDark', u + du + ox, y, z + dz + oz, 0.03, 0.4, 0.03);
    mp.coll(u + du, y, z + dz, 0.36, 0.44, 0.36, 'stool');
  }
  ashtrayButts(mp, u - 0.28, y + 0.792, z + 0.26);
  mug(mp, u + 0.3, y + 0.792, z - 0.24);
  mug(mp, u + 0.26, y + 0.792, z + 0.3, 'plasticWhite');
}

export function babyCrib(mp, u, y, z) {
  // Wooden crib 1.05m long (along X) x 0.64m deep (along Z)
  const w = 1.05, d = 0.64;
  mp.box('woodLight', u, y + 0.26, z, w - 0.04, 0.03, d - 0.04); // base board
  mp.box('mattress', u, y + 0.29, z, w - 0.1, 0.08, d - 0.1); // tiny mattress
  mp.box('quilt', u + 0.05, y + 0.37, z + 0.04, w * 0.68, 0.06, d - 0.14); // little quilt
  mp.box('pillow', u - 0.36, y + 0.37, z, 0.2, 0.07, 0.32); // tiny pillow
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) mp.box('woodMid', u + sx * (w / 2 - 0.025), y, z + sz * (d / 2 - 0.025), 0.05, 0.92, 0.05);
  // top & bottom rails on all 4 sides + vertical spindles
  for (const zz of [z - d / 2 + 0.025, z + d / 2 - 0.025]) {
    mp.box('woodMid', u, y + 0.86, zz, w, 0.04, 0.045);
    mp.box('woodMid', u, y + 0.3, zz, w, 0.035, 0.04);
    for (let i = 1; i < 13; i++) {
      const xu = u - w / 2 + i * (w / 13);
      mp.box('woodMid', xu, y + 0.32, zz, 0.018, 0.54, 0.018);
    }
  }
  for (const uu of [u - w / 2 + 0.025, u + w / 2 - 0.025]) {
    mp.box('woodMid', uu, y + 0.86, z, 0.045, 0.04, d);
    for (let i = 1; i < 8; i++) mp.box('woodMid', uu, y + 0.32, z - d / 2 + i * (d / 8), 0.018, 0.54, 0.018);
  }
  mp.coll(u, y, z, w, 0.92, d, 'crib');
}

export function bunkBed(mp, u, y, z) {
  // Metal bunk bed 1.2m wide (X) x 2.0m long (Z), two bunks at 0.38 and 1.35m
  const w = 1.2, l = 2.0;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) mp.tube('ironDark', u + sx * (w / 2), y, z + sz * (l / 2), u + sx * (w / 2), y + 1.85, z + sz * (l / 2), 0.025, 8);
  for (const levelY of [y + 0.38, y + 1.35]) {
    mp.box('ironDark', u, levelY, z, w, 0.05, l);
    mp.box('mattress', u, levelY + 0.05, z, w - 0.06, 0.13, l - 0.06);
    mp.box('quilt', u, levelY + 0.18, z + 0.15, w - 0.04, 0.06, l * 0.68);
    mp.box('pillow', u, levelY + 0.18, z - l / 2 + 0.25, w * 0.6, 0.1, 0.32);
    // end rails
    for (const zz of [z - l / 2, z + l / 2]) mp.tube('ironDark', u - w / 2, levelY + 0.28, zz, u + w / 2, levelY + 0.28, zz, 0.016, 6);
  }
  // Ladder on front side (+X or -X) & safety rail on upper bunk
  const lx = u + w / 2 + 0.08;
  mp.tube('ironDark', lx, y, z - 0.25, lx, y + 1.5, z - 0.25, 0.016, 6);
  mp.tube('ironDark', lx, y, z + 0.25, lx, y + 1.5, z + 0.25, 0.016, 6);
  for (let r = 0; r < 5; r++) mp.tube('ironDark', lx, y + 0.25 + r * 0.28, z - 0.25, lx, y + 0.25 + r * 0.28, z + 0.25, 0.013, 6);
  mp.tube('ironDark', u - w / 2, y + 1.78, z - l / 2, u - w / 2, y + 1.78, z + l * 0.3, 0.016, 6);
  mp.coll(u + 0.04, y, z, w + 0.2, 1.9, l, 'bunkbed');
}

export function ironBed(mp, u, y, z, messy = true) {
  const w = 1.35, l = 2.0;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) mp.tube('ironDark', u + sx * (w / 2), y, z + sz * (l / 2), u + sx * (w / 2), y + (sz < 0 ? 1.05 : 0.78), z + sz * (l / 2), 0.022, 8);
  mp.box('ironDark', u, y + 0.32, z, w, 0.05, l);
  // headboard bars
  for (let i = 1; i < 6; i++) mp.tube('ironDark', u - w / 2 + i * (w / 6), y + 0.35, z - l / 2, u - w / 2 + i * (w / 6), y + 1.02, z - l / 2, 0.012, 5);
  mp.box('mattress', u, y + 0.37, z, w - 0.06, 0.14, l - 0.08);
  mp.box('quilt', u + 0.06, y + 0.5, z + 0.18, w - 0.02, 0.07, l * 0.65, { ry: messy ? 0.06 : 0 });
  mp.box('pillow', u, y + 0.5, z - l / 2 + 0.26, 0.56, 0.1, 0.34);
  mp.coll(u, y, z, w, 0.56, l, 'ironbed');
}

export function woodArmchair(mp, u, y, z, front = 'S') {
  const r = mp.rot(front);
  mp.box('woodDark', u, y + 0.42, z, 0.58, 0.04, 0.54, { ry: r });
  for (const dx of [-0.25, 0.25]) for (const dz of [-0.23, 0.23]) {
    const lx = Math.cos(r) * dx + Math.sin(r) * dz, lz = -Math.sin(r) * dx + Math.cos(r) * dz;
    mp.box('woodDark', u + lx * (mp.side < 0 ? 1 : -1), y, z + lz, 0.045, 0.42, 0.045);
  }
  // backrest & spindles
  const fx = Math.sin(r), fz = Math.cos(r), bx = Math.cos(r), bz = -Math.sin(r);
  const backU = (offX, offZ) => u + (bx * offX + fx * offZ) * (mp.side < 0 ? 1 : -1); // local offsets along u:
  void backU;
  // Direct via world placement for back & arms to avoid mirror offset mistakes:
  const P = (dx, dz) => [mp.X(u) + bx * dx + fx * dz, z + bz * dx + fz * dz];
  const pB = P(0, -0.25);
  mp.B.addBox('woodDark', pB[0], y + 0.92, pB[1], 0.56, 0.06, 0.04, { ry: r });
  for (let i = -3; i <= 3; i++) {
    const pS = P(i * 0.075, -0.25);
    mp.B.addBox('woodMid', pS[0], y + 0.68, pS[1], 0.025, 0.48, 0.025, { ry: r });
  }
  for (const sx of [-0.27, 0.27]) {
    const pA = P(sx, 0);
    mp.B.addBox('woodDark', pA[0], y + 0.66, pA[1], 0.05, 0.035, 0.5, { ry: r });
    const pF = P(sx, 0.2);
    mp.B.addBox('woodDark', pF[0], y + 0.54, pF[1], 0.04, 0.24, 0.04, { ry: r });
  }
  mp.coll(u, y, z, Math.abs(fx) < 0.5 ? 0.6 : 0.56, 0.95, Math.abs(fx) < 0.5 ? 0.56 : 0.6, 'armchair');
}

export function eightTable(mp, u, y, z) {
  // 八仙桌 square dark-wood table 1.0 x 1.0 with apron carving & thick legs
  mp.box('woodDark', u, y + 0.8, z, 1.02, 0.055, 1.02);
  mp.box('woodMid', u, y + 0.69, z, 0.86, 0.11, 0.86);
  for (const ox of [-0.4, 0.4]) for (const oz of [-0.4, 0.4]) mp.box('woodDark', u + ox, y, z + oz, 0.075, 0.8, 0.075);
  mp.coll(u, y, z, 1.02, 0.86, 1.02, 'table');
  // 紫砂壶 & tea cups & 点心碟
  mp.cyl('woodDark', u, y + 0.828, z, 0.06, 0.07, 0.1, 12);
  for (const [ox, oz] of [[-0.2, -0.12], [0.2, -0.1], [-0.18, 0.18]]) mug(mp, u + ox, y + 0.828, z + oz, 'ceramic');
  mp.cyl('ceramic', u + 0.22, y + 0.828, z + 0.2, 0.09, 0.07, 0.025, 12);
}

export function tallFilingCabinet(mp, u, y, z, front = 'S') {
  const r = mp.rot(front);
  mp.box('ironGreen', u, y, z, 0.88, 1.82, 0.44, { ry: r });
  // 4 drawer fronts & handles on local front (+z local)
  const fx = Math.sin(r), fz = Math.cos(r);
  for (let d = 0; d < 4; d++) {
    const wy = y + 0.16 + d * 0.42;
    const dx = mp.X(u) + fx * 0.225, dz = z + fz * 0.225;
    mp.B.addBox('dado', dx, wy + 0.18, dz, Math.abs(fx) < 0.5 ? 0.8 : 0.015, 0.38, Math.abs(fx) < 0.5 ? 0.015 : 0.8, { ry: r });
    mp.B.addBox('chrome', dx + fx * 0.012, wy + 0.18, dz + fz * 0.012, Math.abs(fx) < 0.5 ? 0.14 : 0.012, 0.03, Math.abs(fx) < 0.5 ? 0.012 : 0.14, { ry: r });
    mp.B.addBox('plasticWhite', dx + fx * 0.01, wy + 0.3, dz + fz * 0.01, Math.abs(fx) < 0.5 ? 0.12 : 0.01, 0.05, Math.abs(fx) < 0.5 ? 0.01 : 0.12, { ry: r });
  }
  mp.coll(u, y, z, Math.abs(fx) > 0.5 ? 0.44 : 0.88, 1.82, Math.abs(fx) > 0.5 ? 0.88 : 0.44, 'cabinet');
}

export function workbenchVise(mp, u, y, z) {
  mp.box('woodDark', u, y + 0.82, z, 1.4, 0.07, 0.65);
  mp.box('woodMid', u, y + 0.78, z, 1.38, 0.04, 0.62);
  for (const ox of [-0.6, 0.6]) for (const oz of [-0.24, 0.24]) mp.box('woodDark', u + ox, y, z + oz, 0.07, 0.78, 0.07);
  mp.coll(u, y, z, 1.4, 0.9, 0.65, 'workbench');
  // Blue iron bench vise on right corner
  mp.box('plasticBlue', u + 0.5, y + 0.85, z + 0.22, 0.18, 0.12, 0.2);
  mp.box('ironDark', u + 0.5, y + 0.97, z + 0.24, 0.2, 0.05, 0.12);
  mp.tube('chrome', u + 0.38, y + 0.99, z + 0.34, u + 0.62, y + 0.99, z + 0.34, 0.008, 6);
  // hammer & wrench & oil can & bolts tin
  mp.box('woodLight', u - 0.25, y + 0.85, z + 0.08, 0.28, 0.02, 0.025, { ry: 0.35 });
  mp.box('ironDark', u - 0.37, y + 0.85, z + 0.13, 0.05, 0.045, 0.09, { ry: 0.35 });
  mp.box('chrome', u - 0.02, y + 0.85, z - 0.12, 0.22, 0.012, 0.035, { ry: -0.3 });
  mp.cyl('plasticYellow', u - 0.5, y + 0.85, z - 0.15, 0.055, 0.055, 0.12, 10);
  mp.cyl('ironDark', u + 0.15, y + 0.85, z - 0.18, 0.07, 0.07, 0.06, 12);
}

export function flowerRack(mp, u, y, z, width = 1.1) {
  // 3-tier stepped wooden flower shelf along X with terracotta pots & green foliage
  for (let tier = 0; tier < 3; tier++) {
    const tz = z - 0.14 + tier * 0.14, ty = y + tier * 0.32;
    mp.box('woodMid', u, ty + 0.3, tz, width, 0.03, 0.2);
    const pots = tier === 0 ? 4 : 3;
    for (let p = 0; p < pots; p++) {
      const uu = u - (width / 2 - 0.14) + p * ((width - 0.28) / (pots - 1));
      mp.cyl('brick', uu, ty + 0.33, tz, 0.085, 0.06, 0.13, 10);
      // leaf cluster boxes (green foliage catching flashlight)
      for (let l = 0; l < 7; l++) {
        mp.box('leaf', uu + rr(-0.07, 0.07), ty + 0.46 + rr(0, 0.12), tz + rr(-0.07, 0.07), rr(0.07, 0.12), 0.015, rr(0.04, 0.08), { ry: rand() * 3, rz: rr(-0.6, 0.6) });
      }
    }
  }
  for (const ox of [-width / 2 + 0.03, width / 2 - 0.03]) mp.box('woodDark', u + ox, y, z, 0.05, 0.95, 0.42);
  mp.coll(u, y, z, width, 0.95, 0.46, 'flowerrack');
}

export function fishTankSquare(mp, u, y, z, onStand = true) {
  const w = 0.68, d = 0.34, h = 0.38;
  if (onStand) {
    mp.box('woodDark', u, y, z, w + 0.08, 0.68, d + 0.08);
    mp.coll(u, y, z, w + 0.1, 0.7, d + 0.1, 'stand');
    y += 0.68;
  }
  mp.box('glass', u, y, z, w, h, d);
  // water body inside glass
  mp.box('glassFrost', u, y + 0.02, z, w - 0.04, h * 0.72, d - 0.04);
  // gravel bed & 3 orange fish silhouettes inside
  mp.box('concrete', u, y + 0.01, z, w - 0.04, 0.035, d - 0.04);
  for (let i = 0; i < 3; i++) {
    const fx = u - 0.2 + i * 0.2;
    mp.box('plasticRed', fx, y + 0.14 + (i % 2) * 0.06, z + (i - 1) * 0.05, 0.06, 0.028, 0.016, { ry: i * 0.7 });
  }
  mp.coll(u, y - (onStand ? 0.68 : 0), z, w + 0.06, (onStand ? 0.68 : 0) + h, d + 0.06, 'fishtank');
}

export function coalStovePipe(mp, u, y, z, ceilingY) {
  // Iron coal stove drum + cooking ring + kettle on top + vertical chimney pipe going up into wall/ceiling
  mp.cyl('ironDark', u, y, z, 0.2, 0.22, 0.52, 14);
  mp.cyl('rust', u, y + 0.5, z, 0.23, 0.23, 0.05, 14);
  // aluminum kettle on stove
  mp.cyl('alu', u, y + 0.55, z, 0.1, 0.13, 0.18, 12);
  mp.tube('alu', u + 0.1, y + 0.64, z, u + 0.18, y + 0.72, z, 0.014, 6);
  // chimney pipe up to ceiling (offset behind stove)
  mp.tube('rust', u, y + 0.52, z - 0.18, u, y + 1.6, z - 0.24, 0.05, 10);
  mp.tube('rust', u, y + 1.6, z - 0.24, u, ceilingY - 0.05, z - 0.28, 0.05, 10);
  mp.coll(u, y, z, 0.46, 0.6, 0.46, 'stove');
}

export function deliveryBoxes(mp, u, y, z) {
  // Two stacked takeaway delivery boxes + helmet on top
  mp.solidBox('plasticBlue', u, y, z, 0.44, 0.38, 0.42, 'deliverybox');
  mp.solidBox('plasticYellow', u + 0.02, y + 0.38, z, 0.42, 0.36, 0.4, 'deliverybox');
  // silver reflective strips on boxes
  mp.box('chrome', u + 0.02, y + 0.52, z + 0.205, 0.34, 0.04, 0.005);
  mp.box('chrome', u, y + 0.16, z + 0.215, 0.36, 0.04, 0.005);
  // Helmet half sphere on top
  const g = new THREE.SphereGeometry(0.13, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.52);
  g.translate(mp.X(u + 0.02), y + 0.75, z);
  mp.B.addGeometry('plasticWhite', g);
  mp.box('glass', u + 0.02, y + 0.79, z + 0.12, 0.16, 0.07, 0.01);
}

export function tiffinCarrier(mp, u, y, z) {
  for (let i = 0; i < 3; i++) mp.cyl('chrome', u, y + i * 0.075, z, 0.085, 0.085, 0.072, 14);
  mp.tube('ironDark', u - 0.09, y, z, u - 0.09, y + 0.27, z, 0.005, 4);
  mp.tube('ironDark', u + 0.09, y, z, u + 0.09, y + 0.27, z, 0.005, 4);
  mp.tube('ironDark', u - 0.09, y + 0.27, z, u + 0.09, y + 0.27, z, 0.006, 4);
}

export function riceCooker(mp, u, y, z) {
  mp.cyl('plasticWhite', u, y, z, 0.12, 0.12, 0.21, 14);
  mp.cyl('plasticBlack', u, y + 0.21, z, 0.11, 0.12, 0.025, 14);
  mp.box('plasticBlack', u, y + 0.235, z, 0.09, 0.018, 0.025);
}

export function pressureCooker(mp, u, y, z) {
  mp.cyl('chrome', u, y, z, 0.11, 0.1, 0.19, 14);
  mp.cyl('plasticBlack', u, y + 0.19, z, 0.115, 0.115, 0.025, 14);
  mp.box('plasticBlack', u, y + 0.215, z, 0.05, 0.03, 0.13);
  mp.cyl('chrome', u, y + 0.235, z + 0.02, 0.012, 0.012, 0.025, 8);
}

export function circuitTable(mp, u, y, z) {
  // Small table with electronics repair set
  mp.box('woodMid', u, y + 0.74, z, 1.15, 0.04, 0.6);
  for (const ox of [-0.52, 0.52]) for (const oz of [-0.25, 0.25]) mp.box('woodDark', u + ox, y, z + oz, 0.04, 0.74, 0.04);
  mp.coll(u, y, z, 1.15, 0.8, 0.6, 'table');
  const ty = y + 0.76;
  // Green PCB board with tiny components
  mp.box('plasticGreen', u - 0.25, ty, z + 0.04, 0.26, 0.008, 0.19);
  for (let i = 0; i < 10; i++) {
    mp.cyl(pick(['plasticBlue', 'plasticRed', 'chrome']), u - 0.35 + (i % 5) * 0.048, ty + 0.008, z + (i < 5 ? 0 : 0.08), 0.007, 0.007, rr(0.014, 0.03), 6);
  }
  // Multimeter with dial & red/black probes
  mp.box('plasticBlack', u + 0.05, ty, z - 0.06, 0.1, 0.04, 0.16);
  mp.cyl('porcelain', u + 0.05, ty + 0.04, z - 0.08, 0.028, 0.028, 0.008, 12);
  mp.tube('plasticRed', u + 0.03, ty + 0.01, z + 0.02, u - 0.12, ty + 0.01, z + 0.2, 0.003, 4);
  mp.tube('ironDark', u + 0.07, ty + 0.01, z + 0.02, u - 0.05, ty + 0.01, z + 0.24, 0.003, 4);
  // Soldering iron on stand & coil of solder wire
  mp.cyl('woodLight', u + 0.32, ty + 0.015, z + 0.08, 0.012, 0.014, 0.12, 8, { rz: Math.PI / 2 });
  mp.cyl('chrome', u + 0.38, ty + 0.015, z + 0.08, 0.004, 0.01, 0.09, 8, { rz: Math.PI / 2 });
  mp.cyl('chrome', u + 0.38, ty, z - 0.12, 0.035, 0.035, 0.04, 12);
}

export function stackedAppliances(mp, u, y, z) {
  // Old CRT TVs & cassette decks stacked on sturdy low cabinet
  mp.solidBox('woodDark', u, y, z, 1.25, 0.6, 0.56, 'cabinet');
  mp.box('tvShell', u - 0.28, y + 0.6, z, 0.58, 0.45, 0.44);
  mp.box('glass', u - 0.28, y + 0.64, z + 0.223, 0.44, 0.33, 0.01);
  mp.box('tvShell', u + 0.34, y + 0.6, z + 0.04, 0.48, 0.3, 0.36, { ry: 0.12 });
  mp.box('plasticBlack', u + 0.34, y + 0.68, z + 0.225, 0.38, 0.08, 0.01);
  // One more small radio on top
  radioVintage(mp, u - 0.26, y + 1.05, z - 0.02, 'S');
}

export function bambooRecliner(mp, u, y, z) {
  // Bamboo slatted recliner chair
  mp.box('woodLight', u, y + 0.36, z, 0.56, 0.04, 1.3);
  for (let i = 0; i < 14; i++) mp.box('woodMid', u, y + 0.4, z - 0.6 + i * 0.085, 0.54, 0.012, 0.05);
  // inclined back slats
  for (let i = 0; i < 7; i++) mp.box('woodMid', u, y + 0.42 + i * 0.085, z - 0.62 - i * 0.045, 0.54, 0.03, 0.06, { rx: -0.4 });
  for (const ox of [-0.26, 0.26]) for (const oz of [-0.5, 0.5]) mp.box('woodDark', u + ox, y, z + oz, 0.04, 0.36, 0.04);
  mp.coll(u, y, z, 0.58, 0.7, 1.45, 'chair');
}

export function waterBottleJug(mp, u, y, z) {
  // Large blue water cooler bottle on floor
  mp.cyl('plasticBlue', u, y, z, 0.14, 0.14, 0.36, 14);
  mp.cyl('plasticBlue', u, y + 0.36, z, 0.06, 0.13, 0.08, 14);
  mp.cyl('plasticBlue', u, y + 0.44, z, 0.055, 0.055, 0.04, 12);
  mp.coll(u, y, z, 0.3, 0.5, 0.3, 'jug');
}

export function suitcaseOnFloor(mp, u, y, z, open = false) {
  if (!open) {
    mp.box('woodMid', u, y, z, 0.6, 0.38, 0.22, { ry: 0.12 });
    for (const ox of [-0.16, 0.16]) mp.box('woodDark', u + ox, y + 0.005, z + 0.115, 0.025, 0.36, 0.008, { ry: 0.12 });
    mp.box('chrome', u, y + 0.38, z, 0.14, 0.025, 0.03);
    mp.coll(u, y, z, 0.64, 0.42, 0.28, 'suitcase');
  } else {
    mp.box('woodMid', u, y, z, 0.64, 0.16, 0.46);
    mp.box('quilt', u, y + 0.15, z, 0.52, 0.08, 0.36, { ry: 0.1 });
    mp.box('curtain', u + 0.05, y + 0.2, z + 0.04, 0.4, 0.05, 0.3, { ry: -0.15 });
    // open lid behind
    mp.box('woodMid', u, y + 0.16, z - 0.28, 0.64, 0.42, 0.05, { rx: -0.35 });
    mp.coll(u, y, z, 0.68, 0.55, 0.72, 'suitcase');
  }
}

export function labeledBoxes(mp, u, y, z, labelText = '书', tiers = 2, w = 0.56, h = 0.4, d = 0.44) {
  const lm = boxLabelMat(mp.ctx, labelText);
  for (let t = 0; t < tiers; t++) {
    const bx = mp.X(u) + rr(-0.03, 0.03), bz = z + rr(-0.03, 0.03);
    const by = y + t * h;
    mp.B.addBox('cardboard', bx, by + h / 2, bz, w, h - 0.01, d, { ry: rr(-0.08, 0.08) });
    // white tape strip down top center
    mp.B.addBox('plasticYellow', bx, by + h - 0.004, bz, 0.06, 0.004, d, { uvScale: 2 });
    // label quad on south (+Z) face of box
    const qz = bz + d / 2 + 0.004;
    mp.B.addQuad(lm, [bx - 0.11, by + h * 0.3, qz], [bx + 0.11, by + h * 0.3, qz], [bx + 0.11, by + h * 0.3 + 0.16, qz], [bx - 0.11, by + h * 0.3 + 0.16, qz]);
  }
  mp.coll(u, y, z, w + 0.06, tiers * h, d + 0.06, 'boxes');
}

export function newspaperBundles(mp, u, y, z, w = 0.5, h = 0.24, d = 0.38) {
  mp.box('plasticWhite', u, y, z, w, h, d); // compact paper block (paper grey)
  mp.box('curtain', u, y + h * 0.5, z, w + 0.01, h * 0.85, d + 0.01); // slightly darker outer layer strips
  // twine straps cross
  mp.box('woodLight', u - w * 0.25, y + h, z, 0.01, 0.006, d + 0.02);
  mp.box('woodLight', u + w * 0.25, y + h, z, 0.01, 0.006, d + 0.02);
}

export function bicycleTires(mp, u, y, z) {
  for (let i = 0; i < 2; i++) {
    const g = new THREE.TorusGeometry(0.28, 0.045, 8, 20);
    g.translate(mp.X(u + i * 0.16), y + 0.3, z + i * 0.06);
    mp.B.addGeometry('plasticBlack', g);
  }
  mp.coll(u + 0.08, y, z, 0.62, 0.62, 0.3, 'tires');
}

export function toolTable(mp, u, y, z) {
  mp.solidBox('ironDark', u, y, z, 0.8, 0.5, 0.45, 'tooltable');
  mp.solidBox('plasticRed', u - 0.1, y + 0.5, z, 0.5, 0.22, 0.24, 'toolbox'); // metal toolbox
  mp.box('ironDark', u - 0.1, y + 0.72, z, 0.14, 0.025, 0.03); // toolbox handle
  mp.cyl('plasticYellow', u + 0.26, y + 0.5, z + 0.08, 0.05, 0.05, 0.12, 10); // oil can
  mp.box('woodLight', u + 0.22, y + 0.5, z - 0.12, 0.26, 0.022, 0.03, { ry: 0.2 }); // wrench
}

export function erhuOnWall(mp, u, y, z) {
  // Erhu leaning against wall (bamboo neck, hexagonal resonator, two strings, bow)
  mp.cyl('woodDark', u, y, z, 0.045, 0.045, 0.12, 6);
  mp.tube('woodDark', u, y + 0.1, z, u + 0.05, y + 1.15, z - 0.02, 0.012, 6);
  mp.tube('chrome', u + 0.02, y + 0.14, z + 0.02, u + 0.065, y + 1.05, z + 0.01, 0.002, 4);
  mp.tube('woodLight', u - 0.14, y + 0.12, z + 0.06, u + 0.14, y + 0.92, z + 0.05, 0.006, 5); // bow
}

export function floorScatterSmall(mp, u, y, z, seed = 0) {
  // Walk-over flat floor traces (heights <= 0.05m -> below step height so never snags player, and not walls!)
  // crumpled newspaper sheets & cigarette butts & bottle caps & keys ring
  mp.box('plasticWhite', u, y + 0.002, z, 0.28, 0.004, 0.22, { ry: 0.3 + seed });
  mp.box('curtain', u + 0.18, y + 0.004, z + 0.12, 0.22, 0.004, 0.16, { ry: -0.4 + seed });
  // slippers pair
  mp.box('plasticBlue', u - 0.2, y, z + 0.28, 0.1, 0.035, 0.25, { ry: 0.2 });
  mp.box('plasticBlue', u - 0.06, y, z + 0.3, 0.1, 0.035, 0.25, { ry: -0.12 });
}

export function wallSockets(ctx, axis, fixed, sideDir, u, yCenter) {
  // Small wall socket plate flush on wall (protected by wall collider)
  const off = sideDir * 0.016;
  const x = axis === 'x' ? u : fixed + off, z = axis === 'x' ? fixed + off : u;
  ctx.batch.addBox('plasticWhite', x, yCenter, z, axis === 'x' ? 0.086 : 0.012, 0.086, axis === 'x' ? 0.012 : 0.086, { worldUV: false });
  const x2 = axis === 'x' ? u : fixed + off * 1.6, z2 = axis === 'x' ? fixed + off * 1.6 : u;
  ctx.batch.addBox('plasticBlack', x2, yCenter, z2, axis === 'x' ? 0.036 : 0.004, 0.03, axis === 'x' ? 0.004 : 0.036, { worldUV: false });
}

export function birdCage(ctx, x, topY, z) {
  // Hanging wire birdcage from balcony ceiling — hung high enough or beside railing; bottom > 1.9m if over walkway
  const B = ctx.batch;
  const h = 0.42, r = 0.15;
  const botY = topY - h;
  B.addTube('ironDark', [x, topY + 0.25, z], [x, topY, z], 0.004, 4);
  // cage bottom & top rings
  B.addCyl('woodDark', x, botY, z, r, r, 0.025, 14);
  B.addCyl('ironGreen', x, topY - 0.02, z, 0.04, r, 0.06, 14, { openEnded: true });
  for (let i = 0; i < 14; i++) {
    const a = i * Math.PI * 2 / 14;
    B.addTube('ironGreen', [x + Math.cos(a) * r, botY + 0.01, z + Math.sin(a) * r], [x + Math.cos(a) * r * 0.9, topY - 0.04, z + Math.sin(a) * r * 0.9], 0.003, 4);
  }
  // perch bar inside
  B.addTube('woodLight', [x - r * 0.85, botY + 0.14, z], [x + r * 0.85, botY + 0.14, z], 0.005, 4);
}


