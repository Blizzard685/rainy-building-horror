import * as THREE from 'three';
import { makeRng, APT_NUMS } from './constants3.js';

// When entity enters a room containing an unfound chain key, it takes the key to a VERIFIED REACHABLE spot:
// (a) a room whose door has been opened by player, (b) the non-existent room (backrooms floor), or (c) the stairwell.
export function createKeyRelocation(ctx) {
  const rng = makeRng(((ctx.gameSeed || 20261225) ^ 0x7733aa55) >>> 0);
  const state = {
    stealCount: 0, lastAt: 0, lastKeyId: null, lastFromDesc: '', lastToDesc: '', lastToKind: '',
    lastNoticeText: '', history: [],
    reachableVerifiedCount: 0, unreachableRejectedCount: 0,
    destinationKindsUsed: { openedRoom: 0, backrooms: 0, stairwell: 0 },
    lastMoveVerified: false,
    lastFromApt: -1
  };

  function slotOccupiedByKey(slot) {
    if (!slot) return true;
    for (const [kid, it] of ctx.game.keyItems) {
      if (!it || it.taken || ctx.game.keysHeld.has(kid)) continue;
      if (it._slot === slot) return true;
    }
    return false;
  }

  function ioStillHasKey(io, exceptItem) {
    if (!io) return false;
    for (const [kid, it] of ctx.game.keyItems) {
      if (!it || it === exceptItem || it.taken || ctx.game.keysHeld.has(kid)) continue;
      if (it._io === io) return true;
    }
    return false;
  }

  function expectedPosOf(parent, localPos) {
    parent.updateMatrixWorld(true);
    return localPos.clone().applyMatrix4(parent.matrixWorld);
  }

  function isCandidateReachable(cand, fromPos) {
    // Category-level invariants first (no closed secret room, no still-locked door, no closed extra wing)
    if (cand.destKind === 'openedRoom') {
      const ed = ctx.entryDoors3[cand.aptIndex];
      if (!ed || ed.locked || !ed.everOpened) return false;
      if (!cand.roomObj) return false;
      if (cand.roomObj.isSecret) return false;
      const g = ctx.apartments3[cand.aptIndex]._computeRoomWalkGrid(cand.roomObj);
      if (!g.ok) return false;
    } else if (cand.destKind === 'backrooms') {
      // Reachable only through a live portal door reachable from player + interior path inside the space
      const wpBr = expectedPosOf(cand.parent, cand.localPos);
      if (!ctx.backrooms3 || !ctx.backrooms3.isPointReachableFromPlayer(wpBr, fromPos)) return false;
      return true;
    } else if (cand.destKind === 'stairwell') {
      // Stairwell stool top must have standable floor adjacent
      const wp = expectedPosOf(cand.parent, cand.localPos);
      const gr = ctx.world.groundAt(wp.x, wp.z, 0.25, wp.y + 0.5, 1.2);
      if (Math.abs(gr.y - cand.entry.floorY) > 0.25) return false;
    }
    const wp = expectedPosOf(cand.parent, cand.localPos);
    const nav = ctx.navGraph;
    if (nav) {
      const r = nav.findPath(fromPos, wp, { forPlayer: true, forDetector: true });
      if (!r || !r.reachable || !r.points.length) return false;
    }
    return true;
  }

  function buildCandidates(fromRoom, item) {
    const g = ctx.game, nav = ctx.navGraph;
    const list = [];
    // (a) Rooms already unlocked & opened by player
    for (const apt of ctx.apartments3) {
      const ed = ctx.entryDoors3[apt.aptIndex];
      if (!ed || ed.locked || !ed.everOpened) continue;
      if (g.unlockedRooms && !g.unlockedRooms.has(apt.aptIndex) && !apt.everOpened) {
        // unlockedRooms tracks everOpened+unlocked doors in gameplay step; allow if openedRooms too
        if (!g.openedRooms || !g.openedRooms.has(apt.aptIndex)) continue;
      }
      for (const cs of (apt.chainSlots || [])) {
        if (cs.roomId === fromRoom.id && apt.aptIndex === item.aptIndex) continue; // move somewhere else than the room it was taken from
        if (g._occupiedSlots && g._occupiedSlots.has(cs.slot)) continue;
        if (slotOccupiedByKey(cs.slot)) continue;
        if (cs.io && (cs.io.kind === 'mover' || cs.io.kind === 'hatch' || cs.roomId === 'secretChamber')) continue;
        const roomObj = apt.rooms.find(r => r.id === cs.roomId);
        if (!roomObj || roomObj.isSecret) continue;
        list.push({
          destKind: 'openedRoom', parent: cs.slot.parent, localPos: cs.slot.localPos, isRevealed: cs.slot.isRevealed,
          attachSticky: cs.slot.attachSticky, io: cs.io, slot: cs.slot, entry: cs, descText: cs.descText,
          shortDesc: cs.roomName + '的「' + cs.containerLabel + '」',
          aptIndex: apt.aptIndex, roomId: cs.roomId, roomName: cs.roomName, roomObj,
          categoryLabel: '已开过门的 ' + apt.num + ' 室'
        });
      }
    }
    // (b) Non-existent floor / non-existent rooms behind sudden portal doors (only kept when reachable via live portal)
    if (ctx.backrooms3) {
      for (const s of (ctx.backrooms3.stashSlots || [])) {
        if (slotOccupiedByKey(s.slot)) continue;
        const wingName = s.wing === 'floor' ? '不存在的楼层' : '不存在的房间';
        list.push({
          destKind: 'backrooms', parent: s.slot.parent, localPos: s.slot.localPos, isRevealed: s.slot.isRevealed,
          attachSticky: s.slot.attachSticky, io: null, slot: s.slot, entry: s, descText: s.descText,
          shortDesc: '楼中多出的「' + wingName + '」·' + s.roomName + '的木桌上',
          aptIndex: -1, roomId: s.roomId, roomName: s.roomName, roomObj: s.roomObj || null,
          categoryLabel: '楼中突然多出来的「' + wingName + '」门后'
        });
      }
      // (c) Stairwell landing stools
      for (const s of (ctx.backrooms3.stairStashSlots || [])) {
        if (slotOccupiedByKey(s.slot)) continue;
        list.push({
          destKind: 'stairwell', parent: s.slot.parent, localPos: s.slot.localPos, isRevealed: s.slot.isRevealed,
          attachSticky: s.slot.attachSticky, io: null, slot: s.slot, entry: s, descText: s.descText,
          shortDesc: s.roomName + '的小木凳上',
          aptIndex: -1, roomId: s.roomId, roomName: s.roomName, roomObj: null,
          categoryLabel: '楼梯间（' + s.roomName + '）'
        });
      }
    }
    void nav;
    return list;
  }

  function updateSourceClues(item, oldClueText, oldSourceApt, newClueText, newDesc, cand) {
    const g = ctx.game, mgr = ctx.interact;

    // Remove old yellow sticky note(s) on previous container (only if no other key remains there)
    const oldIo = item._io;
    if (oldIo && !ioStillHasKey(oldIo, item)) {
      try { mgr.removeStickyNotes(oldIo); } catch (_) {}
      oldIo.hasChainKey = false; oldIo.chainKeyTargetApt = null; oldIo.chainClueText = '';
    }
    if (item._slot && item._slot._stickyMesh) {
      const sm = item._slot._stickyMesh;
      if (sm.parent) sm.parent.remove(sm);
      if (sm.geometry) sm.geometry.dispose();
      item._slot._stickyMesh = null;
    }
    if (g._occupiedSlots && item._slot) g._occupiedSlots.delete(item._slot);

    // Update notesLog stale sticky entries so journal never points to old spot
    for (const n of g.notesLog) {
      if (n.kind === 'sticky' && oldClueText && n.text === oldClueText) {
        n.title = '黄色便签（钥匙已被它挪走！）';
        n.text = '原来的黄色便签后面有人添了一行潦草的字：\n\n“别去刚才那个地方找了——它把钥匙挪走了！现在钥匙在：' + newDesc + '。”';
      }
    }

    // Update keyTargetBySourceApt entry if this key was indexed under an apartment
    if (g.keyTargetBySourceApt) {
      for (const [, entry] of g.keyTargetBySourceApt) {
        if (entry.keyItem === item) {
          entry.containerDesc = newDesc;
          entry.clueText = newClueText;
          entry.relocatedTo = { kind: cand.destKind, desc: newDesc };
        }
      }
    }

    // Update original source apartment pocket note if present
    if (oldSourceApt !== undefined && oldSourceApt !== null && ctx.apartments3[oldSourceApt]) {
      const apt = ctx.apartments3[oldSourceApt];
      const pn = apt.pocketNoteItem;
      if (pn) {
        const appendMsg = '\n\n【后来被人补写的一行字】“它进过这间屋，把「' + item.label + '」拿走了。现在的位置：' + cand.categoryLabel + '——' + newDesc + '。别按旧地方找了！”';
        if (!pn.text.includes('【后来被人补写的一行字】')) pn.text += appendMsg;
        else pn.text = pn.text.replace(/【后来被人补写的一行字】[\s\S]*$/, appendMsg.trim());
        for (const n of g.notesLog) {
          if (n.title === pn.noteTitle) n.text = pn.text;
        }
      }
    }
  }

  function performSteal(item, fromRoom, fromDesc, entityPos) {
    const g = ctx.game, mgr = ctx.interact;
    const oldSlot = item._slot, oldIo = item._io;
    const oldClueText = oldIo && oldIo.chainClueText ? oldIo.chainClueText : '';
    const oldSourceApt = item.aptIndex >= 0 ? item.aptIndex : null;
    void oldSlot;

    const playerPos = ctx.player.pos;
    const allCands = buildCandidates(fromRoom, item);

    // Filter by verified reachability from player's CURRENT position (not entity's position)
    const verified = [];
    for (const c of allCands) {
      const ok = isCandidateReachable(c, playerPos);
      if (ok) verified.push(c); else state.unreachableRejectedCount++;
    }
    if (!verified.length) return false; // never move a key unless we have a verified reachable target

    // Prefer categories different from previous relocation so all 3 categories are explored naturally
    const otherKindCands = verified.filter(c => c.destKind !== state.lastToKind && !(entityPos && Math.hypot(expectedPosOf(c.parent, c.localPos).x - entityPos.x, expectedPosOf(c.parent, c.localPos).z - entityPos.z) < 3.5));
    const pool = otherKindCands.length ? otherKindCands : verified;

    // Weighted pick: openedRoom 0.42, backrooms 0.32, stairwell 0.26 (re-normalized on available pool)
    const weights = { openedRoom: 0.42, backrooms: 0.32, stairwell: 0.26 };
    let total = 0; for (const c of pool) total += weights[c.destKind] || 0.2;
    let r = rng.range(0, total), chosen = pool[pool.length - 1];
    for (const c of pool) { r -= (weights[c.destKind] || 0.2); if (r <= 0) { chosen = c; break; } }

    // Final reachability re-check on chosen (defense in depth)
    if (!isCandidateReachable(chosen, playerPos)) {
      if (!verified.length) return false;
      chosen = verified[0];
    }

    const newDesc = chosen.descText;
    const newClue = chosen.destKind === 'openedRoom'
      ? '“（潦草的新字迹）别找了，我已经把 ' + item.label + ' 挪到了' + newDesc + '。你过来找吧……”'
      : (chosen.destKind === 'backrooms'
        ? '“（潦草的新字迹）' + item.label + ' 被我藏进了楼里突然多出来的那扇门后面——' + newDesc + '。门还替你留着，听到门后钥匙响就过来拿……”'
        : '“（潦草的新字迹）' + item.label + ' 就在楼梯间里——' + newDesc + '。下楼的时候小心脚下。”');

    updateSourceClues(item, oldClueText, oldSourceApt, newClue, newDesc, chosen);

    // Move the actual item (preserve identity, keyId, hitMesh)
    const okMove = mgr.relocateLoot(item, {
      parent: chosen.parent, localPos: chosen.localPos, isRevealed: chosen.isRevealed,
      aptIndex: chosen.aptIndex, roomId: chosen.roomId, roomName: chosen.roomName
    });
    if (!okMove) return false;

    item._io = chosen.io; item._slot = chosen.slot; item._slotEntry = chosen.entry;
    item._roomObj = chosen.roomObj || null;
    item._roomId = chosen.roomId; item._roomName = chosen.roomName;
    item._containerDesc = newDesc;
    item._stashKind = chosen.destKind;
    item._lastStealAt = g.playTime;
    item._stealCount = (item._stealCount || 0) + 1;
    item._relocInfo = { kind: chosen.destKind, desc: newDesc, shortDesc: chosen.shortDesc, categoryLabel: chosen.categoryLabel, at: g.playTime };
    if (g._occupiedSlots && chosen.slot) g._occupiedSlots.add(chosen.slot);

    // Sticky note on new container/stash table
    if (chosen.attachSticky) {
      try { chosen.slot._stickyMesh = chosen.attachSticky(); } catch (_) {}
    }
    if (chosen.io) {
      chosen.io.hasChainKey = true;
      chosen.io.chainKeyTargetApt = item._opensApt ?? null;
      chosen.io.chainClueText = newClue;
    }

    // Post-move physical verification
    item.group.updateMatrixWorld(true);
    item.group.getWorldPosition(item.worldPos);
    const expPos = expectedPosOf(chosen.parent, chosen.localPos);
    const verifiedMoved = item.group.parent === chosen.parent && item.worldPos.distanceTo(expPos) < 0.05 && !item.taken;
    state.lastMoveVerified = verifiedMoved;
    state.reachableVerifiedCount++;

    // Clear loud notice (subtitle + persistent HUD banner + Tab journal + spatial sound)
    const noticeText = '它把「' + item.label + '」拿走了！新位置：' + chosen.categoryLabel + '（' + chosen.shortDesc + '）。按 Tab 看线索本。';
    state.stealCount++;
    state.lastAt = g.playTime;
    state.lastKeyId = item.keyId;
    state.lastFromDesc = fromDesc;
    state.lastToDesc = newDesc;
    state.lastToKind = chosen.destKind;
    state.lastNoticeText = noticeText;
    state.lastFromApt = oldSourceApt !== null ? oldSourceApt : -1;
    state.destinationKindsUsed[chosen.destKind] = (state.destinationKindsUsed[chosen.destKind] || 0) + 1;

    const histEntry = {
      at: g.playTime, keyId: item.keyId, label: item.label, fromDesc,
      toKind: chosen.destKind, toDesc: newDesc, categoryLabel: chosen.categoryLabel,
      reachableVerified: true, verifiedMoved
    };
    state.history.push(histEntry);
    if (state.history.length > 60) state.history.shift();
    g.keyRelocation = state;

    g.addNoteToLog('⚠ 钥匙被它拿走了：' + item.label,
      '你听见钥匙串哗啦一声响，接着是拖着脚走路的声音——它进了' + fromDesc + '，把「' + item.label + '」带走了。\n\n新位置在：【' + chosen.categoryLabel + '】' + newDesc + '。' +
      (chosen.destKind === 'backrooms'
        ? '\n\n那把多出来的门目前还在楼里墙上（楼里没有这把钥匙被拿走前它不会消失）。循着门轴吱呀声或靠近门缝听到的钥匙叮当声找，门牌号不对的门就是它；进去后走廊互通，进去找到木桌即可拿回。'
        : '\n（这把钥匙仍然拿得到：位置已经过可达性检查，没有放进任何锁死的门后。）'),
      'stolen');

    ctx.notify('［钥匙被它拿走了！看上方红字位置］', 3.5, true);
    state.bannerUntil = g.playTime + 120;

    // Spatial key jingle at old spot + receding footsteps in direction of destination
    if (ctx.audio) {
      ctx.audio.playClip('keys_jingle', { pos: { x: fromPosSafe(item).x, y: fromPosSafe(item).y + 1.0, z: fromPosSafe(item).z }, volume: 0.95, refDist: 2.2, tag: 'steal_keys' });
      ctx.audio.playClip('door_slam_interior', { pos: { x: entityPos ? entityPos.x : playerPos.x, y: (entityPos ? entityPos.y : playerPos.y) + 1.1, z: entityPos ? entityPos.z : playerPos.z }, volume: 0.75, tag: 'steal_door' });
      ctx.audio.playClip('step_concrete_walk', { pos: { x: expPos.x, y: expPos.y + 0.4, z: expPos.z }, volume: 0.7, refDist: 3.0, maxDist: 50, tag: 'steal_walk' });
    }

    ctx.fireHook('entityStealKey', { keyId: item.keyId, from: fromDesc, to: newDesc, toKind: chosen.destKind });
    ctx.fireHook('keyRelocated', { keyId: item.keyId, from: fromDesc, to: newDesc });
    if (g.updateObjective) g.updateObjective();
    if (g.updateHUD) g.updateHUD(true);
    return histEntry;
  }

  function fromPosSafe(item) {
    return item.worldPos && Number.isFinite(item.worldPos.x) ? item.worldPos : (ctx.player ? ctx.player.pos : { x: 0, y: 0, z: 0 });
  }

  const api = {
    state,
    // Called by entity when it enters a room. Returns relocation record if a key was stolen.
    onEntityEnterRoom(room, apt, entityPos) {
      const g = ctx.game;
      if (!g || !room || g.phase === 'finale' || g.escaped) return null;
      if (room.isSecret) return null;
      const aptIndex = apt ? apt.aptIndex : (room.aptIndex >= 0 ? room.aptIndex : null);
      if (aptIndex === null) return null;

      const candidates = [];
      for (const [, item] of g.keyItems) {
        if (!item || item.taken || g.keysHeld.has(item.keyId)) continue;
        // Room membership: exact roomId within this apartment (loftMezz distinguished by roomId)
        const inThisRoom = (item._roomObj && item._roomObj === room) || (item.aptIndex === aptIndex && item._roomId && item._roomId === room.id);
        if (!inThisRoom) continue;
        if ((item._stealCount || 0) >= 3) continue;
        if (g.playTime - (item._lastStealAt ?? -999) < 75) continue;
        // Never steal a key the player can literally already see/touch in front of them? Spec: any unfound key in room it enters -> steal it.
        candidates.push(item);
      }
      if (!candidates.length) return null;
      // Prioritize the chain-relevant keys first (door keys before gate key unless gate key is next objective)
      candidates.sort((a, b) => (a.isGateKey ? 1 : 0) - (b.isGateKey ? 1 : 0));
      const target = candidates[0];
      const fromDesc = apt.num + ' 室的' + (room.name || fromRoomName(room));
      return performSteal(target, room, fromDesc, entityPos || ctx.player.pos);
    },

    // Explicit relocation trigger for deterministic tests (simulates entity taking a specific key)
    stealSpecificKey(keyId, fromRoomObj, fromAptObj) {
      const item = ctx.game && ctx.game.keyItems.get(keyId);
      if (!item || item.taken || ctx.game.keysHeld.has(keyId)) return null;
      const room = fromRoomObj || (ctx.apartments3[item.aptIndex] && ctx.apartments3[item.aptIndex].rooms.find(r => r.id === item._roomId));
      const apt = fromAptObj || ctx.apartments3[item.aptIndex];
      if (!room || !apt) return null;
      const fromDesc = apt.num + ' 室的' + (room.name || '房间');
      item._lastStealAt = -999;
      return performSteal(item, room, fromDesc, ctx.player.pos);
    },

    isCandidateReachable(cand, fromPos) { return isCandidateReachable(cand, fromPos); },

    update() {
      const g = ctx.game;
      if (!g) return;
      const el = document.getElementById('stolenBanner');
      if (!el) return;
      if (g.phase === 'finale' || g.escaped || g.playTime > (state.bannerUntil || 0)) { el.style.display = 'none'; return; }
      // Show active stolen keys that player still doesn't hold
      const missing = [];
      for (const [kid, it] of g.keyItems) {
        if (it && it._relocInfo && !it.taken && !g.keysHeld.has(kid)) {
          missing.push('「' + it.label + '」→ ' + it._relocInfo.shortDesc);
        }
      }
      if (!missing.length) { el.style.display = 'none'; return; }
      el.innerHTML = '<b style="color:#ffb08a">⚠ 钥匙被它拿走了，得重新去找：</b><br>' + missing.slice(0, 2).map(s => s.replace(/</g, '&lt;')).join('<br>') + (missing.length > 2 ? ' …' : '') + '<div style="font-size:11px;color:#d8b8a8;margin-top:2px">位置均可在已开启区域到达（按 Tab 看详细线索）</div>';
      el.style.display = 'block';
    },

    _debug: { buildCandidates }
  };
  void APT_NUMS;
  function fromRoomName(r) { return r.name || '房间'; }
  ctx.keyRelocation3 = api;
  return api;
}
