import { FLOOR_H, FLOORS, ROOF_Y } from './constants3.js';
import { drawPlan } from './surveyPlan.js';

const sheets = ['院落', ...Array.from({ length: FLOORS }, (_, k) => (k + 1) + 'F'), '天台'];
const marks = ['未标', '待查', '已查'];
const clock = seconds => [Math.floor(seconds / 60), Math.floor(seconds % 60)]
  .map(n => String(n).padStart(2, '0')).join(':');

// Reuse the HUD's resolved room. A mezzanine belongs to its apartment, even
// though its feet are a storey above the front door.
function locate(ctx, env) {
  const { player, entryDoors3 } = ctx;
  if (player.mode !== 'walk' || env.audioZone === 'backrooms' || player.pos.y < -2) return null;
  if (env.room) {
    const room = env.room;
    if (entryDoors3[room.aptIndex]?.locked) return null; // sightseeing preset
    return Math.floor(room.aptIndex / 2) + 1;
  }
  if (env.balcony) return env.balcony.k + 1;
  if (player.pos.y >= ROOF_Y - 0.25) return FLOORS + 1;
  if (env.stairwell) return Math.max(1, Math.min(FLOORS, Math.round(player.pos.y / FLOOR_H) + 1));
  return env.audioZone === 'exterior' ? 0 : null;
}

export function createSurvey(ctx) {
  const { game, player } = ctx;
  const byId = name => document.getElementById('survey' + name);
  const modal = byId('Modal'), plan = byId('Plan'), range = byId('Range');
  const rooms = new Map(), balconies = new Set();
  const trail = [];
  let last = null, sheet = 0, hits = [], envLabel = '';

  function record(env, force = false) {
    const floor = locate(ctx, env);
    if (floor === null || game.hide?.inCabinet || game.phase === 'finale') {
      last = null;
      return;
    }
    if (env.room && !rooms.has(env.room)) rooms.set(env.room, 0);
    if (env.balcony) balconies.add(env.balcony);
    const { x, z } = player.pos;
    const distance = last ? Math.hypot(last.x - x, last.z - z) : Infinity;
    const loft = env.room?.isMezz ? env.room : null;
    const join = last?.floor === floor && last.loft === loft && distance < 1.5;
    if (!force && join && distance < 0.6) return;
    if (join && distance < 0.01) {
      last.yaw = player.yaw;
      last.time = game.playTime;
      return;
    }
    // Cap the trail, never the discovered rooms. No per-frame array shifts.
    if (trail.length >= 4096) trail.splice(0, 512);
    last = { x, z, floor, loft, yaw: player.yaw, time: game.playTime, join };
    trail.push(last);
  }

  let timer = null;
  function stop() {
    clearInterval(timer);
    timer = null;
    byId('Replay').textContent = '回放足迹';
  }
  byId('Replay').onclick = () => {
    if (timer !== null) return stop();
    if (range.value === range.max) range.value = '0';
    follow();
    byId('Replay').textContent = '暂停回放';
    // Follow recorded samples, skipping stationary time. Bound a long replay
    // to roughly 30 seconds, independent of the WebGL frame rate.
    const stride = Math.ceil(trail.length / 360);
    timer = setInterval(() => {
      if (game.modalOpen !== 'survey') return stop();
      range.value = String(Math.min(Number(range.value) + stride, trail.length - 1));
      follow();
      if (range.value === range.max) stop();
    }, 83);
  };

  function cycle(room) {
    stop();
    rooms.set(room, (rooms.get(room) + 1) % marks.length);
    render();
  }

  function render(rebuild = true) {
    const index = Number(range.value), point = trail[index];
    const now = index === trail.length - 1;
    byId('Time').textContent = (now ? '现在 ' : '足迹 ') + clock(point.time);
    byId('Status').textContent = '所在位置 · ' + envLabel;
    for (const [i, btn] of Array.from(byId('Sheets').children).entries()) {
      btn.setAttribute('aria-pressed', String(i === sheet));
    }
    const visible = [...rooms.keys()].filter(r => Math.floor(r.aptIndex / 2) + 1 === sheet);
    if (rebuild) renderRoomList(visible);
    hits = drawPlan(plan, ctx, {
      sheet, title: sheets[sheet], trail, index, visible, rooms, balconies,
      time: clock(point.time), now
    });
  }

  function renderRoomList(visible) {
    const list = byId('Rooms');
    const focused = Array.from(list.children).indexOf(document.activeElement);
    list.replaceChildren();
    if (visible.length) {
      list.append('点击房间标记');
      for (const r of visible) {
        const btn = document.createElement('button');
        btn.dataset.mark = rooms.get(r);
        btn.textContent = r.num + ' ' + r.name + ' · ' + marks[rooms.get(r)];
        btn.onclick = () => cycle(r);
        list.append(btn);
      }
    } else if (sheet > 0 && sheet <= FLOORS) {
      list.append('走进房间后会自动绘入图纸。点击房间可标为待查、已查或清除标记。');
    }
    if (focused >= 0) list.children[focused]?.focus({ preventScroll: true });
  }

  function follow(force = false) {
    const previous = sheet;
    sheet = trail[Number(range.value)].floor;
    render(force || previous !== sheet);
  }

  function locateNow() {
    stop();
    byId('Replay').disabled = range.disabled = trail.length < 2;
    range.max = String(trail.length - 1);
    range.value = range.max;
    follow(true);
  }

  sheets.forEach((label, i) => {
    const button = document.createElement('button');
    button.textContent = label;
    button.onclick = () => { stop(); sheet = i; render(); };
    byId('Sheets').append(button);
  });
  range.oninput = () => { stop(); follow(); };
  byId('Locate').onclick = locateNow;
  byId('Close').onclick = () => game.closeModals();
  byId('Save').onclick = () => {
    stop();
    const link = document.createElement('a');
    link.download = '安居里-' + ctx.gameSeed + '-' + sheets[sheet] + '-' + Math.floor(trail[range.value].time) + 's.png';
    link.href = plan.toDataURL('image/png');
    link.click();
  };

  function hit(e) {
    const box = plan.getBoundingClientRect();
    const x = (e.clientX - box.left) * plan.width / box.width;
    const y = (e.clientY - box.top) * plan.height / box.height;
    return hits.find(h => x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h);
  }
  plan.onpointermove = e => { plan.style.cursor = hit(e) ? 'pointer' : 'default'; };
  plan.onclick = e => {
    const target = hit(e);
    if (target) cycle(target.room);
  };

  function open(env) {
    if (game.modalOpen) return;
    if (game.phase === 'finale' || (game.keysHeld.has('key-gate') && !game.won)) return ctx.notify('［别看图了，快往院门跑！］');
    if (game.hide?.inCabinet) return ctx.notify('［柜里太窄，摊不开图纸。］');
    if (locate(ctx, env) === null) return ctx.notify('［这里对不上图纸，回到楼道或院子再试。］');
    record(env, true);
    envLabel = env.label;
    game.modalOpen = 'survey';
    player.keys.clear();
    modal.style.display = 'flex';
    locateNow();
    modal.querySelector('.survey-desk').scrollTop = 0;
    (range.disabled ? byId('Close') : range).focus({ preventScroll: true });
    if (document.pointerLockElement) document.exitPointerLock();
  }

  function close() {
    stop();
    modal.style.display = 'none';
  }
  return { record, open, close };
}
