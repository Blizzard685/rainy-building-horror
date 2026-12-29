import { FLOORS, GABLE_X, NORTH_FACADE_Z, SOUTH_FACADE_Z, CORE_WALL_X } from './constants3.js';

const ink = '#d5ebe4', faint = '#8bb1b8', gold = '#ffda91', rust = '#ff9475', mint = '#97e2bc';
const navy = '#102c39';

// Plan space uses world metres, +Z south. Keep lettering and line weights in
// output pixels so a saved sheet and the live canvas have identical legends.
export function drawPlan(canvas, ctx, view) {
  const { sheet, title, trail, index, visible, rooms, balconies, time, now } = view;
  const c = canvas.getContext('2d');
  const yard = sheet === 0, roof = sheet === FLOORS + 1;
  const scale = yard ? 11.4 : 23;
  const X = x => 720 + x * scale;
  const Y = z => 369 + (z - (yard ? 4 : -1.5)) * scale;
  const hits = [];
  const insets = new Map();

  function line(x, y, u, v, color = faint, width = 2) {
    c.beginPath(); c.moveTo(x, y); c.lineTo(u, v);
    c.strokeStyle = color; c.lineWidth = width; c.stroke();
  }
  function text(str, x, y, size = 21, color = ink, align = 'center', max = 1300) {
    c.fillStyle = color; c.textAlign = align; c.textBaseline = 'middle';
    c.font = 'bold ' + size + 'px "Microsoft YaHei", sans-serif';
    c.fillText(str, x, y, max);
  }
  function rect(x0, z0, x1, z1, fill, edge = faint, weight = 2) {
    const x = X(Math.min(x0, x1)), y = Y(z0), w = Math.abs(x1 - x0) * scale, h = (z1 - z0) * scale;
    if (fill) { c.fillStyle = fill; c.fillRect(x, y, w, h); }
    c.strokeStyle = edge; c.lineWidth = weight; c.strokeRect(x, y, w, h);
    return { x, y, w, h };
  }
  function hatch(box) {
    const { x, y, w, h } = box;
    c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
    for (let i = -h; i < w; i += 15) line(x + i, y + h, x + i + h, y, '#729baa40', 1.5);
    c.restore();
  }

  const wash = c.createLinearGradient(0, 0, 1440, 740);
  wash.addColorStop(0, '#153c4c'); wash.addColorStop(1, '#0a202d');
  c.fillStyle = wash; c.fillRect(0, 0, 1440, 740);
  for (let x = 0; x <= 1440; x += 23) line(x, 0, x, 740, '#9ad8e413', 1);
  for (let y = 0; y <= 740; y += 23) line(0, y, 1440, y, '#9ad8e413', 1);
  c.strokeStyle = '#8cb5bf88'; c.lineWidth = 2; c.strokeRect(16, 16, 1408, 708);
  line(16, 96, 1424, 96); line(16, 645, 1424, 645);
  text('安 居 里   /   夜 间 勘 查 图', 48, 56, 29, ink, 'left');
  text(title + '   ·   ' + (yard ? '总平面' : roof ? '屋面图' : '分层平面'), 720, 56, 29, gold);
  text((now ? '当前' : '足迹回看') + '  ' + time, 1270, 56, 23, ink, 'right');
  text('北', 1378, 56, 19);
  line(1332, 78, 1332, 34, ink, 3); line(1321, 54, 1332, 34, ink, 3); line(1343, 54, 1332, 34, ink, 3);

  if (yard) {
    rect(-29, -18, 29, 26, '#28607230', ink, 4);
    hatch(rect(-GABLE_X, NORTH_FACADE_Z, GABLE_X, SOUTH_FACADE_Z, navy, ink, 3));
    text('安 居 里   ·   单 元 楼', 720, Y(-3), 28);
    text('北 巷', 720, Y(-14), 19, faint);
    for (const z of [SOUTH_FACADE_Z, 26]) {
      line(X(-2), Y(z), X(2), Y(z), gold, 7);
      text(z === 26 ? '院门' : '单元门', 720, Y(z) - 21, 20, gold);
    }
    // All three landmarks are public. Never inspect the random loot slots.
    ctx.game.courtyardBoxes.forEach(({ x, z, name }, i) => {
      const left = x < 0, edge = left ? 355 : 1085;
      const ty = [388, 442, 555][i];
      line(X(x), Y(z), edge, ty, faint);
      line(edge, ty, left ? 62 : 1378, ty, faint);
      text(name, left ? 62 : 1378, ty - 23, 23, ink, left ? 'left' : 'right');
      c.fillStyle = gold; c.fillRect(X(x) - 6, Y(z) - 6, 12, 12);
    });
    text('01   /   院 内 索 引', 62, 171, 23, gold, 'left');
    text('三处可翻找的地方', 62, 217, 21, faint, 'left');
    text('出 口   /   南 墙', 1378, 171, 23, gold, 'right');
    text('最后用院门钥匙开锁', 1378, 217, 21, faint, 'right');
  } else if (roof) {
    rect(-GABLE_X, NORTH_FACADE_Z, GABLE_X, SOUTH_FACADE_Z, '#28536966', ink, 3);
    hatch(rect(-CORE_WALL_X, -6, CORE_WALL_X, 2, navy));
    text('楼梯间', X(0), Y(-2), 20);
    text('天 台', X(-14), Y(-2), 28);
  } else {
    const apts = ctx.apartments3.filter(a => a.k === sheet - 1);
    for (const a of apts) {
      const cx = X(a.side * 14.5);
      const state = !ctx.entryDoors3[a.aptIndex]?.locked ? '未上锁'
        : ctx.game.keysHeld.has('key-apt-' + a.aptIndex) ? '持有钥匙' : '上锁';
      const known = visible.filter(r => r.aptIndex === a.aptIndex);
      const outline = rect(a.side * CORE_WALL_X, NORTH_FACADE_Z, a.side * GABLE_X, SOUTH_FACADE_Z, navy);
      hatch(outline);
      text(a.num + '  /  ' + state + '    ·    已绘 ' + known.length + ' 间', cx, 132, 22, gold);
      if (!known.length) text('尚 未 勘 查', cx, Y(-2), 24, faint);
      // The mezzanine overlaps the loft hall in plan. Give it a separate inset.
      for (const r of known) {
        const mark = rooms.get(r), color = [ink, rust, mint][mark];
        const box = r.isMezz
          ? rect(a.side * 18, 6.6, a.side * 26.8, 10.1, navy, color)
          : rect(a.planToWorldX(r.u0), r.z0, a.planToWorldX(r.u1), r.z1,
            ['#204e5e', '#563d3b', '#20534e'][mark], color, 3);
        const { x, y, w, h } = box;
        hits.push({ ...box, room: r });
        if (r.isMezz) {
          const left = Math.min(a.planToWorldX(r.u0), a.planToWorldX(r.u1));
          const ratio = Math.min((w - 30) / (r.u1 - r.u0), (h - 30) / (r.z1 - r.z0));
          insets.set(r, {
            dx: x + (w - ratio * (r.u1 - r.u0)) / 2 - left * ratio,
            dy: y + (h - ratio * (r.z1 - r.z0)) / 2 - r.z0 * ratio, ratio
          });
          text(['', '? ', '✓ '][mark] + r.name + ' · 附图', x + w / 2, y + h - 14, 17, color);
        } else {
          text(['', '? ', '✓ '][mark] + r.name, x + w / 2, y + h / 2, 20, color, 'center', w - 10);
        }
      }
      for (const door of a._plannedDoors) {
        if (!rooms.has(a._roomById.get(door.aId)) || !rooms.has(a._roomById.get(door.bId))) continue;
        const vertical = door.axis === 'z';
        const x = X(a.planToWorldX(vertical ? door.fixedPlan : door.cPlan));
        const y = Y(vertical ? door.cZ : door.fixedPlan);
        const d = door.w * scale / 2, dx = vertical ? 0 : d, dy = vertical ? d : 0;
        line(x - dx, y - dy, x + dx, y + dy, gold, 6);
      }
      if (known.includes(a.foyer)) line(X(a.side * CORE_WALL_X), Y(0.64), X(a.side * CORE_WALL_X), Y(1.56), gold, 7);
    }
    for (const b of balconies) {
      if (b.k === sheet - 1) rect(b.minX, 6, b.maxX, b.maxZ, '#345b65');
    }
    rect(-CORE_WALL_X, -6, CORE_WALL_X, 6, '#173746', ink);
    for (let i = 0; i < 10; i++) line(X(-1.65), Y(-5.5 + i * 0.42), X(1.65), Y(-5.5 + i * 0.42), faint);
    text('楼梯', 720, Y(0.2), 20);
    text(sheet === 1 ? '门厅' : '楼道', 720, Y(4), 19, faint);
  }

  function project(p) {
    const inset = insets.get(p.loft);
    return inset ? [inset.dx + p.x * inset.ratio, inset.dy + p.z * inset.ratio - 7] : [X(p.x), Y(p.z)];
  }
  c.save();
  c.beginPath(); c.rect(18, 98, 1404, 545); c.clip();
  c.beginPath();
  for (let i = 0; i <= index; i++) {
    const p = trail[i];
    if (p.floor !== sheet) continue;
    if (i && p.join) c.lineTo(...project(p));
    else c.moveTo(...project(p));
  }
  c.strokeStyle = '#ffcf79b0'; c.lineWidth = 3; c.setLineDash([6, 5]); c.stroke();
  c.restore();
  const p = trail[index];
  if (p.floor === sheet) {
    c.save(); c.translate(...project(p)); c.rotate(-p.yaw);
    if (p.loft) c.scale(0.67, 0.67);
    c.beginPath(); c.moveTo(0, -20); c.lineTo(13, 13); c.lineTo(0, 7); c.lineTo(-13, 13); c.closePath();
    c.fillStyle = gold; c.fill(); c.lineWidth = 3; c.strokeStyle = '#482e1e'; c.stroke();
    c.restore();
  }
  text('▲ 朝向     ┄ 足迹     ━ 门口', 48, 684, 21, gold, 'left');
  if (!yard && !roof) {
    text('? 待查', 416, 684, 21, rust);
    text('✓ 已查', 528, 684, 21, mint);
  }
  text('楼图种子  /  ' + ctx.gameSeed, 904, 684, 19, faint);
  line(1190, 684, 1190 + 5 * scale, 684, ink, 3);
  for (let i = 0; i <= 5; i++) line(1190 + i * scale, 677, 1190 + i * scale, 691, ink);
  text('5 m', 1374, 684, 19, ink, 'right');
  return hits;
}
