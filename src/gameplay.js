import * as THREE from 'three';
import { makeRng, aptInfo, APT_NUMS } from './constants3.js';
import { interactDoor } from './doors.js';
import { AUDIO_CREDITS } from './generated/audioClips.js';
import { IMAGE_CREDITS } from './noir.js';

function fmtTime(sec) {
  sec = Math.max(0, Math.ceil(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

function locLabel(aptIndex) {
  const info = aptInfo(aptIndex);
  return info.num + ' 室（' + (info.k + 1) + '楼' + (info.side < 0 ? '西户' : '东户') + '）';
}

export const BATTERY_SECONDS_INITIAL = 15 * 60;
export const BATTERY_SECONDS_PER_CELL = 6 * 60;
export const BATTERY_MAX_SECONDS = 1e9;
// Each lit room lamp near the player multiplies sound-lamp lifetime burn rate (encourages turning room lights off).
export const ROOM_LAMP_ACCEL_PER_LAMP = 0.45;

// Perceptible sound-lamp aging curve: piecewise-smooth mapping from remaining life fraction (1 -> 0) to brightness factor.
// Noticeably dimmer in the middle of life and very dim in the last quarter, while strictly hitting 0 at life end.
export function agedLampBrightness(lifeFrac) {
  const f = Math.max(0, Math.min(1, lifeFrac));
  if (f <= 0) return 0;
  const pts = [[0, 0], [0.1, 0.13], [0.25, 0.31], [0.5, 0.62], [0.75, 0.86], [1, 1]];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    if (f <= x1) {
      const t = (f - x0) / (x1 - x0);
      const s = t * t * (3 - 2 * t); // smoothstep per segment (no kinks)
      return y0 + (y1 - y0) * s;
    }
  }
  return 1;
}

export function initGameplay(ctx, player, deps = {}) {
  const M = ctx.materials, B = ctx.batch, W = ctx.world, mgr = ctx.interact;
  const apartments = ctx.apartments3 || [];
  const seed = deps.seed || 20261225;
  const rng = makeRng(seed ^ 0x7f4a7c15);

  const game = {
    seed,
    started: true,
    playTime: 0,
    batterySeconds: BATTERY_SECONDS_INITIAL,
    initialBatterySeconds: BATTERY_SECONDS_INITIAL,
    batterySecondsPerCell: BATTERY_SECONDS_PER_CELL,
    batteryMaxSeconds: BATTERY_MAX_SECONDS,
    spareBatteries: 0,
    batteriesCollected: 0,
    reloadTimer: 0,
    autoReloadsDone: 0,
    soundLampMaxLife: 30 * 60, // 30 minutes sound lamp life budget (consumed faster when room lamps are left on)
    soundLampBrightness: 1.0,  // effective sound-lamp brightness multiplier (equals rawLampBrightness; 0 when life exhausted)
    rawLampBrightness: 1.0,    // aged brightness factor mapped from remaining sound-lamp life
    lampLifeFrac: 1.0,         // remaining sound-lamp life fraction (1 -> 0)
    lampLifeRemaining: 30 * 60,// remaining life in effective life-seconds
    lampLifeUsed: 0,           // accumulated life-seconds consumed (can exceed real playTime via room-lamp acceleration)
    lampDrainMultiplier: 1.0,  // current sound-lamp life consumption rate multiplier (1.0 idle, >1 with lit room lamps nearby)
    litRoomLampsNear: 0,
    roomLampAccelPerLamp: ROOM_LAMP_ACCEL_PER_LAMP,
    lampStage: 0,
    lampDeadNotified: false,
    darkDread: 0,              // 0..1 sustained pressure value during fullDark (drives fog, audio bed, vignette)
    punishment: null,          // active maze punishment state (owned by backrooms3.startPunishment)
    fullDark: false,
    fullDarkCandidateTime: 0,
    fullDarkHoldTime: 0,
    fullDarkTotalTime: 0,
    fullDarkEnterCount: 0,
    fullDarkExitCount: 0,
    fullDarkSince: 0,
    clapCount: 0,
    clapsWithLight: 0,
    keysHeld: new Set(),
    usedKeys: new Set(),
    unlockedRooms: new Set(),
    openedRooms: new Set(),
    notesLog: [],   // { id, title, text, playTime, kind }
    relics: [],
    chainOrder: [],
    keyItems: new Map(),
    objectiveText: '',
    lastClueText: '',
    modalOpen: null,
    won: false,
    winTime: 0,
    secretsFound: 0,
    secretsTotal: (ctx.secrets3 || []).length,
    visitedApts: new Set(),
    phase: 'explore',
    escaped: false,
    safeUntil: 0,
    inventory: { detector: false },
    roomVisits: new Map(),
    lastRoomKey: null,
    stolenKeyCount: 0,
    hide: {
      inCabinet: false, cabinetId: null, holdBreath: false, breath: 1.0,
      hiddenSeconds: 0, completedCount: 0, safeUntil: 0, hideStartAt: 0,
      gaspLock: false, rewarded: false
    }
  };
  ctx.game = game;

  let _playTime = 0;
  let _lampLifeUsed = 0;
  function syncSoundLampLife() {
    const frac = Math.max(0, Math.min(1, 1 - _lampLifeUsed / game.soundLampMaxLife));
    game.lampLifeFrac = frac;
    game.lampLifeRemaining = Math.max(0, game.soundLampMaxLife - _lampLifeUsed);
    game.lampLifeUsed = _lampLifeUsed;
    game.rawLampBrightness = agedLampBrightness(frac);
    // Clap lights sound lamps whenever sound-lamp life remains (decoupled from flashlight toggle & fullDark latch).
    game.soundLampBrightness = game.rawLampBrightness > 0.001 ? game.rawLampBrightness : 0;
  }
  game.syncSoundLampLife = syncSoundLampLife;
  game.setLampLifeUsed = (sec) => { _lampLifeUsed = Math.max(0, Number(sec) || 0); syncSoundLampLife(); };

  Object.defineProperty(game, 'playTime', {
    get() { return _playTime; },
    set(v) {
      _playTime = Math.max(0, v);
      // External direct assignment (debug / tests) keeps legacy behavior: setting playTime also sets life consumed.
      _lampLifeUsed = _playTime;
      syncSoundLampLife();
    }
  });

  const occupiedSlots = new Set();
  const KIND_WEIGHT = { drawers: 0.8, wood: 1.1, filing: 1.1, wardrobe: 1.6, fridge: 3.4, mattress: 2.2, sofa: 3.4 };

  function addNoteToLog(title, text, kind = 'note') {
    // Avoid duplicate identical sticky hint entries
    const existing = game.notesLog.find(n => n.title === title && n.text === text);
    if (existing) return existing;
    const entry = { id: 'note-' + (game.notesLog.length + 1), title, text, playTime: game.playTime, kind };
    game.notesLog.push(entry);
    game.lastClueText = text;
    return entry;
  }

  // ---------------- Courtyard outdoor search containers (start key hidden in ONE of them) ----------------
  const courtyardBoxes = buildCourtyardContainers(ctx, mgr);

  // ---------------- Chain key placement ----------------
  game.chainOrder = rng.shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);

  // Courtyard starter wall note (beside unit entrance outside on wooden ledge)
  {
    const lx = 1.38, lz = 6.42, ly = 1.05;
    B.addBox('woodMid', lx, ly - 0.02, lz, 0.42, 0.04, 0.24);
    B.addTube('ironDark', [lx - 0.18, 0, lz], [lx - 0.18, ly - 0.04, lz], 0.012, 5);
    B.addTube('ironDark', [lx + 0.18, 0, lz], [lx + 0.18, ly - 0.04, lz], 0.012, 5);
    const noteItem = mgr.spawnLoot({
      type: 'note', label: '门边木架上的字条',
      text: '小陈，\n\n院门的锁又换了。你那把我夹在黄纸底下，屋号写在各家门口的信报袋里。\n\n第一户的钥匙在院里。信箱、砖花坛、晾衣绳下的箱子，你挨个摸摸。\n\n上楼记得拍一下手，灯还能亮。\n　　　　　　　　　　　　老周',
      isRevealed: () => true,
      pos: [lx, ly + 0.002, lz],
      roomTarget: null, aptIndex: -1
    });
    noteItem.noteTitle = '门边木架上的字条';
  }

  const keyTargetBySourceApt = new Map(); // sourceApt -> { targetApt, keyItem, clueText }

  // 12-step chain: keys 1..11 open chainOrder[0..10] apartments; key 12 is the courtyard gate key hidden in chainOrder[10].
  const DOOR_CHAIN_COUNT = 11;
  game.doorChainCount = DOOR_CHAIN_COUNT;

  for (let j = 0; j < game.chainOrder.length; j++) {
    const isGateStep = j === DOOR_CHAIN_COUNT;
    const targetApt = isGateStep ? null : game.chainOrder[j];
    const targetNum = isGateStep ? '院子大门' : APT_NUMS[targetApt];
    const keyId = isGateStep ? 'key-gate' : ('key-apt-' + targetApt);
    let item = null;
    if (j === 0) {
      // Start key randomly in one of 3 courtyard containers
      const pickIdx = rng.int(0, 2);
      const box = courtyardBoxes[pickIdx];
      const s0 = box.io.slots[0];
      item = mgr.spawnLoot({
        type: 'key', label: targetNum + ' 室钥匙（第一把）', keyId, roomTarget: targetNum,
        parent: s0.parent, localPos: s0.localPos,
        isRevealed: s0.isRevealed, aptIndex: -1, id: 'key-' + keyId
      });
      item._opensApt = targetApt;
      item._roomId = null; item._roomName = '院子'; item._io = box.io; item._slot = s0;
      item._containerDesc = '院子的「' + box.name + '」里';
      box.containerName = box.name;
      // Other two courtyard boxes get a battery + direction note pointing to the right box (never a dead search!)
      courtyardBoxes.forEach((b, bi) => {
        if (bi === pickIdx) return;
        mgr.spawnLoot({
          type: 'battery', label: '1 号电池（+6分钟）', parent: b.io.slots[0].parent, localPos: b.io.slots[0].localPos,
          isRevealed: b.io.slots[0].isRevealed, aptIndex: -1
        });
        const dirNote = mgr.spawnLoot({
          type: 'note', label: '塞进箱里的一张纸条',
          text: '小陈，换地方了。\n\n去翻' + box.name + '。电池你带上。\n\n　　　　　　　　　　　　周',
          parent: b.io.slots[1] ? b.io.slots[1].parent : b.io.slots[0].parent,
          localPos: b.io.slots[1] ? b.io.slots[1].localPos : b.io.slots[0].localPos,
          isRevealed: b.io.slots[0].isRevealed, aptIndex: -1
        });
        dirNote.noteTitle = '揉皱的纸条';
      });
    } else {
      const sourceApt = isGateStep ? game.chainOrder[DOOR_CHAIN_COUNT - 1] : game.chainOrder[j - 1];
      const apt = apartments[sourceApt];
      const chosen = apt ? pickContainerSlot(apt.chainSlots, occupiedSlots) : null;
      if (!chosen) throw new Error('No free hiding slots in apartment ' + sourceApt + ' for key chain!');
      occupiedSlots.add(chosen.slot);
      chosen.io.hasChainKey = true;
      chosen.io.chainKeyTargetApt = targetApt;
      const where = apt.num + ' 室，' + chosen.descText + '。';
      chosen.io.chainClueText = isGateStep
        ? '南墙大铁门的钥匙。\n' + where + '\n\n拿上就下楼。楼上再喊你也别回头。'
        : targetNum + ' 室的备用钥匙\n\n' + where + '\n贴了黄纸的那件。';
      item = mgr.spawnLoot({
        type: 'key', label: isGateStep ? '院子大门的钥匙' : (targetNum + ' 室钥匙'), keyId, roomTarget: isGateStep ? '院子大门' : targetNum,
        parent: chosen.slot.parent, localPos: chosen.slot.localPos,
        isRevealed: chosen.slot.isRevealed, aptIndex: sourceApt, id: 'key-' + keyId
      });
      item.isGateKey = isGateStep;
      item._opensApt = targetApt;
      item._roomId = chosen.roomId; item._roomName = chosen.roomName; item._io = chosen.io; item._slot = chosen.slot;
      item._slotEntry = chosen;
      item._containerDesc = chosen.descText;
      try { chosen.slot._stickyMesh = chosen.slot.attachSticky(); } catch (_) {}
      keyTargetBySourceApt.set(sourceApt, { targetApt, isGateKey: isGateStep, keyItem: item, clueText: chosen.io.chainClueText, containerDesc: chosen.descText });
    }
    game.keyItems.set(keyId, item);
  }

  // ---------------- Foyer wall pockets with next-key clue notes & apartment lore/batteries ----------------
  const pocketLoreTexts = [
    '借书登记　六月十四日\n\n《城南旧事》两册。小陈，住楼上。\n\n六月十六日　退还三册。',
    '老周：\n\n昨晚牌桌底下捡了把伞，黑布的，伞骨断了两根。你路过帮我问问对门。',
    '电费　已交。\n水费　已交。\n\n楼上那家的单子别往我这儿塞了。',
    '妈，奶瓶烫过了，搁在碗橱里。\n\n孩子已经送去你那边了。今晚你听见哭也别上来。',
    '收购单　旧报纸三斤半，台扇一台。\n\n另有挂钟一只。拆了电池还走，没敢收。',
    '小宝　去年一米零七，今年一米一。\n\n门框上最上面那道是谁画的？',
    '房租退到十六号。\n家具清点无误。\n\n交还钥匙两把，门内反锁，未能验房。',
    '二丫，年画收到了。\n\n你下回来把那张合影也带上。我这张受潮了，你爸那半边全黑了。',
    '君子兰移到南窗，鱼缸的水隔三天换一回。\n\n要是看见楼对面有人招手，把帘子拉上。',
    '六月十六日　夜班交接\n\n十二栋楼下，黑伞一把，坏了两根骨头。已经还了三次。',
    '雨又漏进来了。锅在床底，脸盆在门后。\n\n楼上拖凳子的那位，麻烦你轻一点。\n\n（背面铅笔字）楼上是天台。',
    '收音机修好了，试了三个台。\n\n十一点四十，三个台都在念我们这栋楼的名字。'
  ];
  const relicPool = [
    { label: '旧粮票铁盒', style: 'tin', text: '里面是几张发黄的地方粮票，边缘已经发脆。' },
    { label: '停摆的怀表', style: 'tin', text: '指针停在十一点四十分，玻璃蒙子裂了一道纹。' },
    { label: '红漆小印章盒', style: 'red', text: '印泥早就干透了，盒底刻着一个模糊的姓氏。' },
    { label: '一九八八年的贺卡', style: 'paper', text: '上面用钢笔写着“恭贺新禧”，字迹被潮气晕开了一半。' },
    { label: '牛皮纸底片袋', style: 'paper', text: '里面有几张底片，对着手电光看是一家四口的轮廓。' },
    { label: '生锈的铁皮哨子', style: 'tin', text: '吹不出声了，只在掌心留下一点铁锈味。' }
  ];

  // Container-first weighted hiding picker: picks a FURNITURE piece weighted by kind (so fridges, mattresses,
  // sofas, wardrobes, filing cabinets and drawers all appear), then a free slot inside it. Drawers have many
  // slots, so uniform slot-picking would bury everything in drawers; container-first keeps hiding varied.
  // Never touches mover/secret/hatch slots -> main chain cannot deadlock.
  function pickContainerSlot(chainSlots, occupiedSet) {
    const groups = new Map();
    for (const e of chainSlots) {
      if (occupiedSet.has(e.slot)) continue;
      if (!groups.has(e.io.id)) groups.set(e.io.id, { io: e.io, items: [], w: (KIND_WEIGHT[e.io.kind] || 1.2) * (e.io.hasChainKey ? 0.08 : 1) });
      groups.get(e.io.id).items.push(e);
    }
    const arr = [...groups.values()].filter(gr => gr.items.length);
    if (!arr.length) return null;
    let total = 0; for (const gr of arr) total += gr.w;
    let r = rng.range(0, total), picked = arr[arr.length - 1];
    for (const gr of arr) { r -= gr.w; if (r <= 0) { picked = gr; break; } }
    return picked.items[rng.int(0, picked.items.length - 1)];
  }

  for (const apt of apartments) {
    const foyer = apt.foyer;
    // Foyer interior stairwell wall face X = side*2.2
    const wallX = apt.side * 2.2;
    const zCandidates = [1.95, 0.2, foyer.z0 + 0.32, foyer.z1 - 0.32];
    let pz = zCandidates.find(z => z > foyer.z0 + 0.15 && z < foyer.z1 - 0.15 && (z < 0.58 || z > 1.62));
    if (pz === undefined) pz = (foyer.z0 + foyer.z1) / 2 + 0.5;
    const py = apt.y0 + 1.3;

    // Wooden pocket attached flush to foyer inner wall (W.addCollider tiny wall box high at 1.2m so never blocks path)
    B.addBox('woodDark', wallX + apt.side * 0.035, py, pz, 0.07, 0.22, 0.28);
    W.addCollider(Math.min(wallX, wallX + apt.side * 0.075), Math.max(wallX, wallX + apt.side * 0.075), py - 0.12, py + 0.12, pz - 0.15, pz + 0.15, 'pocket');
    // Paper sticking out visibly
    B.addBox('curtain', wallX + apt.side * 0.045, py + 0.11, pz, 0.02, 0.12, 0.2, { rz: apt.side * -0.12 });

    const nextEntry = keyTargetBySourceApt.get(apt.aptIndex);
    let noteText, noteTitle;
    if (nextEntry) {
      noteText = nextEntry.clueText;
      noteTitle = apt.num + ' 室　/　信报袋';
    } else {
      noteText = '这间门一直开着。没在这儿留钥匙。\n\n老周';
      noteTitle = apt.num + ' 室　/　信报袋';
    }
    const noteItem = mgr.spawnLoot({
      type: 'note', label: '信报袋里的纸条', text: noteText,
      localPos: { x: wallX + apt.side * 0.052, y: py + 0.115, z: pz },
      parent: ctx.scene, isRevealed: () => true, aptIndex: apt.aptIndex
    });
    noteItem.noteTitle = noteTitle;
    noteItem.clueForTargetApt = nextEntry ? nextEntry.targetApt : null;
    apt.pocketNoteItem = noteItem;

    // Battery pacing for 6-minute cells: ~38% of apartments hide 1 spare battery (not a battery sea)
    if (rng.chance(0.38)) {
      const s = pickContainerSlot(apt.chainSlots, occupiedSlots);
      if (s) {
        occupiedSlots.add(s.slot);
        mgr.spawnLoot({
          type: 'battery', label: '1 号电池', parent: s.slot.parent, localPos: s.slot.localPos,
          isRevealed: s.slot.isRevealed, aptIndex: apt.aptIndex
        });
      }
    }
    {
      const s = pickContainerSlot(apt.chainSlots, occupiedSlots);
      if (s) {
        occupiedSlots.add(s.slot);
        const loreItem = mgr.spawnLoot({
          type: 'note', label: '住户留下的纸条', text: pocketLoreTexts[apt.aptIndex],
          parent: s.slot.parent, localPos: s.slot.localPos, isRevealed: s.slot.isRevealed, aptIndex: apt.aptIndex
        });
        loreItem.noteTitle = apt.num + ' 室住户纸条';
      }
    }
    const nRelics = 1 + (apt.aptIndex % 2);
    for (let r = 0; r < nRelics; r++) {
      const s = pickContainerSlot(apt.chainSlots, occupiedSlots); if (!s) break;
      occupiedSlots.add(s.slot);
      const rel = relicPool[rng.int(0, relicPool.length - 1)];
      const relItem = mgr.spawnLoot({
        type: 'relic', label: rel.label, style: rel.style, text: rel.text,
        parent: s.slot.parent, localPos: s.slot.localPos, isRevealed: s.slot.isRevealed, aptIndex: apt.aptIndex
      });
      relItem.relicDesc = rel.text;
    }

    // Bonus loot inside secret spaces (batteries & special lore note — never required for main chain so zero deadlock!)
    for (const bs of (apt.bonusSlots || [])) {
      if (occupiedSlots.has(bs.slot)) continue;
      occupiedSlots.add(bs.slot);
      if (rng.chance(0.45)) {
        mgr.spawnLoot({
          type: 'battery', label: '暗格里的 1 号电池', parent: bs.slot.parent, localPos: bs.slot.localPos,
          isRevealed: bs.slot.isRevealed, aptIndex: apt.aptIndex
        });
      } else {
        const noteB = mgr.spawnLoot({
          type: 'note', label: '暗室纸条', text: '藏在隐蔽空间里的纸条：\n\n“没想到你真能找进这间暗室来。这栋楼里每户人家都有点不想让人看见的东西……电池省着点用，院子南墙的大铁门才是活路。”',
          parent: bs.slot.parent, localPos: bs.slot.localPos, isRevealed: bs.slot.isRevealed, aptIndex: apt.aptIndex
        });
        noteB.noteTitle = apt.num + ' 暗室纸条';
      }
      break; // one bonus per secret space slot set (first free slot)
    }

    // Bonus item hidden under movable clutter pile (reward for moving boxes around)
    for (const ms of (apt.moverSlots || [])) {
      if (occupiedSlots.has(ms)) continue;
      occupiedSlots.add(ms);
      if (rng.chance(0.15)) {
        mgr.spawnLoot({
          type: 'battery', label: '杂物堆后的 1 号电池', parent: ms.parent, localPos: ms.localPos,
          isRevealed: ms.isRevealed, aptIndex: apt.aptIndex
        });
      }
      break;
    }
  }

  // The 12th apartment outside the 11-door chain has no apartment key (its chain key was replaced by the gate key).
  // Leave its entry door unlocked so it is freely enterable for loot and never shows a permanently locked keyless door.
  game.freeApartmentIndex = game.chainOrder[DOOR_CHAIN_COUNT];
  const freeDoor = ctx.entryDoors3 && ctx.entryDoors3[game.freeApartmentIndex];
  if (freeDoor) {
    freeDoor.locked = false;
    freeDoor.lockText = '';
    freeDoor.isFreeChainApartment = true;
  }
  game.keyTargetBySourceApt = keyTargetBySourceApt;
  game._occupiedSlots = occupiedSlots;
  game.addNoteToLog = addNoteToLog;
  game.courtyardBoxes = courtyardBoxes;

  // ---------------- Door unlocking logic hooked into interactDoor ----------------
  ctx.tryUnlockDoor = (door) => {
    if (door.isCourtyardGate || door.keyId === 'key-gate') {
      if (game.keysHeld.has('key-gate')) {
        if (ctx.finale3) {
          ctx.finale3.unlockGate();
          door._handledByHook = true;
        } else {
          door.locked = false;
        }
        return true;
      }
      door.lockText = '［院子大门的铁锁锁死了——需要主线最后一把「院子大门的钥匙」。先顺着各户信报袋找到最后一把钥匙！］';
      return false;
    }
    if (!door.keyId || door.aptIndex === null || door.aptIndex === undefined) return false;
    if (game.keysHeld.has(door.keyId)) {
      door.locked = false;
      door.lockText = '';
      game.usedKeys.add(door.keyId);
      game.unlockedRooms.add(door.aptIndex);
      game.openedRooms.add(door.aptIndex);
      if (ctx.audio) ctx.audio.unlockClick();
      const num = APT_NUMS[door.aptIndex];
      ctx.notify('［咔哒，' + num + ' 室开了］', 2.2);
      if (ctx.fireHook) ctx.fireHook('unlockRoom', door.aptIndex, num);
      updateObjective();
      updateHUD(true);
      return true;
    }
    door.lockText = '［' + door.label + '锁着——需要 ' + (door.roomNum || '') + ' 室钥匙。先翻找线索或去别的已开启房间找找。］';
    return false;
  };

  // ---------------- Sound / Clap hooks for "disturbance" & full-dark triggers ----------------
  game.hooks = ctx.hooks; // shared hook registry
  game.onClap = (fn) => { ctx.hooks.clap.push(fn); return () => { const i = ctx.hooks.clap.indexOf(fn); if (i >= 0) ctx.hooks.clap.splice(i, 1); }; };
  game.onFullDarkEnter = (fn) => { ctx.hooks.fullDarkEnter.push(fn); return () => { const i = ctx.hooks.fullDarkEnter.indexOf(fn); if (i >= 0) ctx.hooks.fullDarkEnter.splice(i, 1); }; };
  game.onFullDarkExit = (fn) => { ctx.hooks.fullDarkExit.push(fn); return () => { const i = ctx.hooks.fullDarkExit.indexOf(fn); if (i >= 0) ctx.hooks.fullDarkExit.splice(i, 1); }; };
  game.onFullDarkTick = (fn) => { ctx.hooks.fullDarkTick.push(fn); return () => { const i = ctx.hooks.fullDarkTick.indexOf(fn); if (i >= 0) ctx.hooks.fullDarkTick.splice(i, 1); }; };

  // ---------------- Public actions ----------------
  game.canUseFlashlight = () => game.batterySeconds > 0;

  game.loadSpareBattery = () => {
    if (game.spareBatteries <= 0) return false;
    game.spareBatteries -= 1;
    game.batterySeconds += game.batterySecondsPerCell;
    if (ctx.audio) ctx.audio.batteryLoad();
    return true;
  };

  game.loadBatteryNow = () => {
    if (game.spareBatteries <= 0) {
      ctx.notify('［没有备用电池了］', 2.0);
      if (ctx.audio) ctx.audio.switchClick();
      return false;
    }
    game.loadSpareBattery();
    player.flashOn = true;
    ctx.notify('［换电 +6 分钟］', 2.0);
    updateHUD(true);
    return true;
  };

  game.clap = () => {
    if (ctx.audio) ctx.audio.clap();
    game.clapCount++;
    const lit = ctx.triggerClapLamps ? ctx.triggerClapLamps(player.pos, 1.35) : 0;
    if (lit > 0) game.clapsWithLight++;
    updateHUD(true);
    return lit;
  };

  game.collectLoot = (item) => {
    if (!item || item.taken) return false;
    if (item.type === 'detector') {
      if (!mgr.takeLoot(item)) return false;
      game.inventory.detector = true;
      if (ctx.detector3) ctx.detector3.onPickup(item);
      addNoteToLog('盖革探测仪', '越靠近钥匙，响得越密。隔着锁住的门没反应。声音传得很远，记得按 G 关掉。', 'item');
      updateObjective();
      updateHUD(true);
      return true;
    }
    if (!mgr.takeLoot(item)) return false;
    if (item.type === 'key') {
      game.keysHeld.add(item.keyId);
      const targetNum = item.roomTarget || item.label;
      if (item.isGateKey || item.keyId === 'key-gate') {
        ctx.notify('院门钥匙', 4.0, true);
        addNoteToLog('拾到钥匙：院子大门的钥匙', '最后一把钥匙到手了！立刻下楼穿过单元门到院子，去院子南端（南墙正中）的铁大门用这把钥匙开门逃出老楼！', 'key');
        if (ctx.fireHook) ctx.fireHook('pickupKey', item.keyId, item.roomTarget || targetNum);
        if (ctx.finale3) ctx.finale3.start();
      } else {
        ctx.notify(item.label, 2.4, true);
        addNoteToLog(item.label, '门牌　' + item.roomTarget, 'key');
        if (ctx.fireHook) ctx.fireHook('pickupKey', item.keyId, item.roomTarget);
      }
    } else if (item.type === 'battery') {
      game.spareBatteries += 1;
      game.batteriesCollected += 1;
    } else if (item.type === 'relic') {
      game.relics.push({ label: item.label, text: item.relicDesc || item.text || '' });
    }
    updateObjective();
    updateHUD(true);
    return true;
  };

  game.readNote = (item) => {
    if (!item || item.taken) return;
    // Note paper is picked up & kept in journal
    mgr.takeLoot(item);
    const title = item.noteTitle || item.label || '一张纸条';
    const body = item.text || '纸上字迹已经模糊得看不清了。';
    addNoteToLog(title, body, 'note');
    if (item.clueForTargetApt !== undefined && item.clueForTargetApt !== null) {
      game.revealedChainTargets = game.revealedChainTargets || new Set();
      game.revealedChainTargets.add(item.clueForTargetApt);
    }
    if (ctx.audio) ctx.audio.paper();
    updateObjective();
    updateHUD(true);
    game.showNote(title, body);
  };

  // Sticky-note clue discovered when player opens/searches container holding chain key
  game.onContainerInteracted = (io) => {
    if (!io) return;
    if (io.kind === 'secretWardrobe' || io.kind === 'pushWall' || io.kind === 'hatch') {
      // Secret discovery counting when opened
      if ((io.kind === 'hatch' && io.target > 0.5) || (io.kind !== 'hatch' && io.target > 0.5)) {
        const rec = (ctx.secrets3 || []).find(s => s.opener === io);
        if (rec && !rec.found) {
          rec.found = true;
          game.secretsFound = (ctx.secrets3 || []).filter(s => s.found).length;
          if (ctx.detailedHints) ctx.notify('隐蔽空间　' + game.secretsFound + ' / ' + game.secretsTotal, 2.8);
        }
      }
    }
    if (io.hasChainKey && io.chainClueText) {
      const existed = game.notesLog.some(n => n.kind === 'sticky' && n.text === io.chainClueText);
      addNoteToLog('家具上的黄色便签', io.chainClueText, 'sticky');
      if (!existed && ctx.audio) ctx.audio.paper();
    }
    updateObjective();
  };

  // ---------------- Full-dark enter/exit helpers ----------------
  function enterFullDark() {
    game.fullDark = true;
    game.fullDarkHoldTime = 0;
    game.fullDarkSince = game.playTime;
    game.fullDarkEnterCount++;
    game.fullDarkCandidateTime = 0;
    game.soundLampBrightness = 0;
    game.darkDread = 0;
    // Complete darkness punishment: room lamps trip/cut out as well (player must switch them back on after escaping).
    for (const l of (ctx.roomLamps || [])) l.roomOn = false;
    for (const l of ctx.lamps) { if (l.kind === 'sound') l.timer = 0; }
    if (ctx.audio) {
      ctx.audio.switchClick(false);
      ctx.audio.playClip('metal_hit', { pos: { x: player.pos.x, y: player.pos.y + 1.4, z: player.pos.z }, volume: 0.42, rate: 0.62, tag: 'dark_power_cut', priority: true });
    }
    const banner = document.getElementById('darkBanner');
    if (banner) { banner.textContent = '彻底黑暗 · 手电与声控灯皆不可用'; banner.style.display = 'block'; }
    ctx.notify('手电没电，声控灯也彻底老化熄灭了。', 3.6, true);
    const info = { playTime: game.playTime, pos: { x: player.pos.x, y: player.pos.y, z: player.pos.z }, enterCount: game.fullDarkEnterCount };
    if (ctx.fireHook) ctx.fireHook('fullDarkEnter', info);
    window.dispatchEvent(new CustomEvent('rain-fulldark', { detail: { phase: 'enter', ...info } }));
  }

  function exitFullDark(reason) {
    game.fullDark = false;
    game.fullDarkHoldTime = 0;
    game.fullDarkCandidateTime = 0;
    game.fullDarkExitCount++;
    game.darkDread = 0;
    syncSoundLampLife();
    const banner = document.getElementById('darkBanner');
    if (banner) banner.style.display = 'none';
    const info = { reason, playTime: game.playTime, pos: { x: player.pos.x, y: player.pos.y, z: player.pos.z } };
    if (ctx.fireHook) ctx.fireHook('fullDarkExit', info);
    window.dispatchEvent(new CustomEvent('rain-fulldark', { detail: { phase: 'exit', reason, ...info } }));
  }

  // ---------------- Modal overlays ----------------
  const noteModal = document.getElementById('noteModal');
  const noteTitle = document.getElementById('noteTitle');
  const noteBody = document.getElementById('noteBody');
  const journalModal = document.getElementById('journalModal');
  const winOverlay = document.getElementById('winOverlay');

  game.showNote = (title, body) => {
    if (game.phase === 'finale') { ctx.notify('来不及看了。', 2.2); return; }
    if (game.hide && game.hide.inCabinet) { ctx.notify('先出柜子。', 2.4); return; }
    if (!noteModal) return;
    noteTitle.textContent = title;
    noteBody.textContent = body;
    noteModal.style.display = 'flex';
    if (journalModal) journalModal.style.display = 'none';
    game.modalOpen = 'note';
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (_) {}
  };

  game.openJournal = () => {
    if (game.phase === 'finale') { ctx.notify('来不及看了。', 2.2); return; }
    if (game.hide && game.hide.inCabinet) { ctx.notify('先出柜子。', 2.4); return; }
    if (!journalModal) return;
    updateObjective();
    document.getElementById('journalGoal').textContent = game.objectiveText;
    renderJournalContent();
    journalModal.style.display = 'flex';
    journalModal.querySelector('.dark-panel').scrollTop = 0;
    journalModal.querySelector('.dark-panel').scrollTop = 0;
    if (noteModal) noteModal.style.display = 'none';
    game.modalOpen = 'journal';
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (_) {}
  };

  game.toggleJournal = () => {
    if (game.modalOpen === 'journal') game.closeModals();
    else game.openJournal();
  };

  game.closeModals = () => {
    if (noteModal) noteModal.style.display = 'none';
    if (journalModal) journalModal.style.display = 'none';
    if (winOverlay && game.winOverlayDismissed !== true && game.won && game.modalOpen === 'win') {
      game.winOverlayDismissed = true;
    }
    if (winOverlay) winOverlay.style.display = 'none';
    if (game.modalOpen === 'survey') deps.onCloseSurvey();
    game.modalOpen = null;
    if (deps.onResumeGame) deps.onResumeGame();
  };

  function renderClues(list) {
    const filters = document.getElementById('journalFilters');
    const labels = { note: '纸条', sticky: '便签', key: '钥匙', stolen: '失窃', place: '地点', item: '物品' };
    const groups = [
      ['全部', null], ['纸条与便签', ['note', 'sticky']], ['拾取', ['key', 'item']],
      ['失窃', ['stolen']], ['地点', ['place']]
    ];
    const entries = game.notesLog.slice().reverse();
    filters.replaceChildren();
    list.replaceChildren();
    for (const entry of entries) {
      const card = document.createElement('article');
      card.dataset.kind = entry.kind;
      const header = document.createElement('header');
      const time = document.createElement('span');
      time.textContent = (labels[entry.kind] || '记录') + ' · ' + fmtTime(Math.floor(entry.playTime));
      header.append(time, entry.title);
      const body = document.createElement('div');
      body.textContent = entry.text;
      card.append(header, body);
      list.append(card);
    }
    if (!entries.length) {
      list.textContent = '还没有收进来的纸条。';
      return;
    }
    for (const [name, kinds] of groups) {
      const count = kinds ? entries.filter(n => kinds.includes(n.kind)).length : entries.length;
      if (!count) continue;
      const button = document.createElement('button');
      button.textContent = name + ' ' + count;
      button.setAttribute('aria-pressed', String(!kinds));
      button.addEventListener('click', () => {
        for (const tab of filters.children) tab.setAttribute('aria-pressed', String(tab === button));
        for (const card of list.children) card.hidden = !!kinds && !kinds.includes(card.dataset.kind);
        list.scrollTop = 0;
      });
      filters.append(button);
    }
    list.scrollTop = 0;
  }

  function renderJournalContent() {
    const kBox = document.getElementById('journalKeys');
    const cBox = document.getElementById('journalClues');
    const sBox = document.getElementById('journalStats');
    if (kBox) {
      kBox.innerHTML = '';
      for (let i = 0; i < 12; i++) {
        const num = APT_NUMS[i], keyId = 'key-apt-' + i;
        const chip = document.createElement('div');
        const unlocked = game.unlockedRooms.has(i);
        const held = game.keysHeld.has(keyId);
        const isFreeApt = i === game.freeApartmentIndex;
        chip.className = unlocked || isFreeApt ? 'open' : held ? 'held' : '';
        chip.textContent = num + '　' + (unlocked ? '已开' : held ? '有钥匙' : isFreeApt ? '未上锁' : '锁着');
        kBox.appendChild(chip);
      }
      const gChip = document.createElement('div');
      const hasG = game.keysHeld.has('key-gate');
      const gUnlocked = !!(ctx.finale3 && ctx.finale3.getState().gateUnlocked);
      gChip.className = hasG ? 'held' : '';
      gChip.textContent = '南院门　' + (gUnlocked ? '已开' : hasG ? '有钥匙' : '锁着');
      kBox.appendChild(gChip);
    }
    if (cBox) renderClues(cBox);
    if (sBox) {
      const dc = game.doorChainCount || 11;
      const chainOpenCount = game.chainOrder.slice(0, dc).filter(a => game.unlockedRooms.has(a)).length;
      const escHtml = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const imgRows = Object.values(IMAGE_CREDITS).map(c =>
        '<li style="margin-bottom:4px">' + escHtml(c.role || '') + '：' + escHtml(c.source) + '（' + escHtml(c.author) + '，' + escHtml(c.license) + '）' +
        (c.pageUrl && c.pageUrl.startsWith('http') ? ' <span style="color:#8f9aa6;word-break:break-all">' + escHtml(c.pageUrl) + '</span>' : '') + '</li>'
      ).join('');
      const audRows = Object.values(AUDIO_CREDITS).map(c =>
        '<li style="margin-bottom:4px">' + escHtml(c.title || '') + ' — ' + escHtml(c.author) + '（Freesound #' + escHtml(c.freesound_id) + '，' + escHtml(c.license) + '） <span style="color:#8f9aa6;word-break:break-all">' + escHtml(c.source_page_url || '') + '</span></li>'
      ).join('');
      sBox.innerHTML =
        '<details><summary>随身记录　·　已开 ' + chainOpenCount + ' / ' + dc + ' 户</summary>' +
        '<div>已阅读线索：<b>' + game.notesLog.length + '</b> 条</div>' +
        '<div>已找到电池：<b>' + game.batteriesCollected + '</b> 节（当前备用 ×' + game.spareBatteries + '）</div>' +
        '<div>发现隐蔽空间：<b>' + game.secretsFound + ' / ' + game.secretsTotal + '</b></div>' +
        '<div>收集老物件：<b>' + game.relics.length + '</b> 件' + (game.relics.length ? '（' + game.relics.map(r => r.label).join('、') + '）' : '') + '</div>' +
        '<div>累计拍手：<b>' + game.clapCount + '</b> 次</div>' +
        '<div>躲藏柜成功避过：<b>' + (game.hide ? game.hide.completedCount : 0) + '</b> 次 · 钥匙被它拿走：<b>' + game.stolenKeyCount + '</b> 次</div>' +
        '<div>盖革探测仪：<b>' + (game.inventory.detector ? '已找到（G 开关）' : '未找到（可选道具）') + '</b></div>' +
        '<div>声控灯剩余寿命：<b>' + (game.rawLampBrightness <= 0 ? '已彻底熄灭' : Math.round(game.lampLifeFrac * 100) + '%（有效寿命剩余约 ' + fmtTime(game.lampLifeRemaining) + '，当前消耗倍率 ×' + game.lampDrainMultiplier.toFixed(2) + '）') + '</b></div>' +
        '<div>被抓惩罚次数：<b>' + (game.caughtPunishCount || 0) + '</b></div>' +
        '</details><details><summary>素材来源与许可（共 ' + (Object.keys(IMAGE_CREDITS).length + Object.keys(AUDIO_CREDITS).length) + ' 项）</summary>' +
          '<div style="margin:6px 0">六类灵异图像：跳杀图与实体贴图为本项目原创生成；光影双画面与挂画凝视来自 CMA 开放获取画作（CC0）；后室/异空间材质来自 Poly Haven（CC0）；全部音频为 Freesound CC0 真实录音（HRTF 空间声像 + 统一混响）。</div>' +
          '<ul style="margin:4px 0;padding-left:16px;max-height:150px;overflow-y:auto">' + imgRows + '</ul>' +
          '<ul style="margin:4px 0;padding-left:16px;max-height:150px;overflow-y:auto">' + audRows + '</ul>' +
        '</details>';
    }
  }

  function triggerVictory() {
    if (game.won) return;
    game.won = true;
    game.escaped = true;
    game.phase = 'escaped';
    game.winTime = game.playTime;
    const fin = ctx.finale3 ? ctx.finale3.getState() : {};
    const stats = {
      time: fmtTime(game.winTime),
      claps: game.clapCount,
      batteryRemaining: fmtTime(game.batterySeconds),
      batteriesCollected: game.batteriesCollected,
      notesRead: game.notesLog.length,
      secretsFound: game.secretsFound,
      secretsTotal: game.secretsTotal,
      lampBrightnessLeft: Math.round(game.rawLampBrightness * 100),
      hideCount: game.hide ? game.hide.completedCount : 0,
      stolenKeyCount: game.stolenKeyCount,
      detectorHas: !!game.inventory.detector,
      chaseDuration: fmtTime(fin.chaseDuration || 0)
    };
    const eyebrow = winOverlay ? winOverlay.querySelector('.eyebrow') : null;
    const h2 = winOverlay ? winOverlay.querySelector('h2') : null;
    const sub = h2 ? h2.nextElementSibling : null;
    if (eyebrow) eyebrow.textContent = 'ESCAPED THE BUILDING';
    if (h2) h2.textContent = '逃出生天 · 通关';
    if (sub && sub.id !== 'winStats') sub.textContent = '你推开院子大门，冲进了雷雨夜的街道。身后那栋老楼的红光，在雨里渐渐远了。';
    const el = document.getElementById('winStats');
    if (el) {
      el.innerHTML =
        '<div style="font-size:16px;color:#f4d994;margin-bottom:8px">你逃出了安居里老楼。</div>' +
        '<div>总用时：<b>' + stats.time + '</b> · 最后追逐持续：<b>' + stats.chaseDuration + '</b></div>' +
        '<div>累计拍手：<b>' + stats.claps + '</b> 次 · 躲藏成功：<b>' + stats.hideCount + '</b> 次 · 钥匙被拿走：<b>' + stats.stolenKeyCount + '</b> 次</div>' +
        '<div>手电剩余电量：<b>' + stats.batteryRemaining + '</b>（累计找到 ' + stats.batteriesCollected + ' 节电池）</div>' +
        '<div>线索记录：<b>' + stats.notesRead + '</b> 条 · 隐藏空间：<b>' + stats.secretsFound + ' / ' + stats.secretsTotal + '</b> · 探测仪：<b>' + (stats.detectorHas ? '已找到' : '未拿（无它照样通关）') + '</b></div>';
    }
    if (winOverlay) winOverlay.style.display = 'flex';
    game.modalOpen = 'win';
    game.winOverlayDismissed = false;
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (_) {}
    if (ctx.audio) { ctx.audio.pickup(); setTimeout(() => ctx.audio && ctx.audio.unlockClick(), 220); }
    if (ctx.fireHook) { ctx.fireHook('escape', stats); ctx.fireHook('win', stats); }
    window.dispatchEvent(new CustomEvent('rain-win', { detail: { ...stats, escaped: true } }));
  }

  game.triggerVictory = triggerVictory;
  game.triggerEscape = triggerVictory;

  // Button listeners
  const noteClose = document.getElementById('noteCloseBtn');
  if (noteClose) noteClose.addEventListener('click', () => game.closeModals());
  const journalClose = document.getElementById('journalCloseBtn');
  if (journalClose) journalClose.addEventListener('click', () => game.closeModals());
  const winCont = document.getElementById('winContinueBtn');
  if (winCont) winCont.addEventListener('click', () => { game.winOverlayDismissed = true; game.closeModals(); });
  const winRestart = document.getElementById('winRestartBtn');
  if (winRestart) winRestart.addEventListener('click', () => location.reload());

  // ---------------- Objective & HUD updates ----------------
  function updateObjective() {
    if (game.escaped) { game.objectiveText = '你已经逃出了老楼！'; return; }
    if (game.punishment && game.punishment.active) {
      game.objectiveText = '你被抓进了一间不存在的房子。跟着远处隐约传来的敲门声，走出这片迷宫，推开绿色铁门回到老楼。';
      return;
    }
    if (game.phase === 'finale' || game.keysHeld.has('key-gate')) {
      const fin = ctx.finale3 ? ctx.finale3.getState() : {};
      if (fin.countdown > 0 && !fin.chaseStarted) game.objectiveText = '全院冒红光！趁它还在楼上（' + Math.ceil(fin.countdown) + ' 秒），立刻往楼下跑：楼梯 → 1F 单元门 → 院子南墙铁大门！';
      else game.objectiveText = '快跑！它追来了——下到 1F 推开单元门，穿过院子到南墙正中的铁大门，用院门钥匙开门逃出去！';
      return;
    }
    // Optional detector reminder once player is deep into chain and doesn't have it yet
    const doorChain = game.chainOrder.slice(0, game.doorChainCount || 11);
    for (const aptIdx of doorChain) {
      const keyId = 'key-apt-' + aptIdx;
      if (game.keysHeld.has(keyId) && !game.unlockedRooms.has(aptIdx)) {
        game.objectiveText = '钥匙对得上 ' + locLabel(aptIdx) + '。';
        return;
      }
    }
    if (game.keysHeld.size === 0 && game.unlockedRooms.size === 0) {
      game.objectiveText = '先找院里的钥匙。绿铁信箱、砖花坛、晾衣绳下的杂物箱。';
      return;
    }
    const nextDoorApt = doorChain.find(a => !game.unlockedRooms.has(a));
    // If a not-yet-collected chain key has been stolen and moved, surface its new location hint
    for (const [kid, kItem] of game.keyItems) {
      if (!game.keysHeld.has(kid) && !kItem.taken && kItem._relocInfo) {
        game.objectiveText = '「' + kItem.label + '」被它拿走了！最新位置：' + kItem._relocInfo.shortDesc + '（详见 Tab 线索本）';
        return;
      }
    }
    if (nextDoorApt === undefined) {
      const gateItem = game.keyItems.get('key-gate');
      const srcAptIdx = gateItem ? gateItem.aptIndex : -1;
      const srcApt = apartments[srcAptIdx];
      game.objectiveText = '寻找最后一把「院子大门的钥匙」：' + (srcApt ? '在已开启的 ' + srcApt.num + ' 室读玄关信报袋、翻贴黄便签的家具。' : '回已开启房间读信报袋纸条、翻黄便签家具（Tab 看线索）。');
      return;
    }
    const nextIdx = doorChain.indexOf(nextDoorApt);
    const prevApt = doorChain[nextIdx - 1];
    const prevNum = prevApt !== undefined ? APT_NUMS[prevApt] : null;
    if (prevNum && game.unlockedRooms.has(prevApt)) {
      game.objectiveText = '寻找 ' + APT_NUMS[nextDoorApt] + ' 室钥匙：在已开启的 ' + prevNum + ' 室读玄关信报袋纸条、翻贴黄色便签的家具。';
    } else {
      game.objectiveText = '寻找下一把钥匙：回已开启房间读信报袋纸条、翻带黄色便签的家具（Tab 看线索本）。';
    }
  }

  function updateHUD(force = false) {
    game._hudTimer = (game._hudTimer || 0);
    if (!force && game._hudTimer > 0) return;
    game._hudTimer = 0.1;

    const batTimeEl = document.getElementById('batTime');
    const batFill = document.getElementById('batFill');
    const batState = document.getElementById('batState');
    const spareText = document.getElementById('spareText');
    const lampFill = document.getElementById('lampFill');
    const lampLifeText = document.getElementById('lampLifeText');
    const roomProg = document.getElementById('roomProgText');
    const heldBox = document.getElementById('heldKeysBox');
    const objEl = document.getElementById('objectiveText');

    const batPct = Math.max(0, Math.min(100, (game.batterySeconds / game.initialBatterySeconds) * 100));
    if (batTimeEl) batTimeEl.textContent = fmtTime(game.batterySeconds);
    if (batFill) {
      batFill.style.width = batPct + '%';
      batFill.style.background = batPct < 15 ? '#d6493b' : (batPct < 35 ? '#d89c3b' : '#c9a85c');
    }
    if (batState) batState.textContent = player.flashOn ? '手电照明中' : (game.batterySeconds <= 0 ? '电量耗尽！' : '手电已关（省电）');
    if (spareText) spareText.textContent = '备用 ×' + game.spareBatteries + ' · R 换电 +6分';

    const lifePct = Math.max(0, Math.min(100, game.lampLifeFrac * 100));
    if (lampFill) {
      lampFill.style.width = lifePct + '%';
      lampFill.style.background = game.lampDrainMultiplier > 1.01 ? '#d97738' : (lifePct < 20 ? '#b44336' : '#b98d4f');
    }
    if (lampLifeText) {
      const f = game.lampLifeFrac;
      const stage = game.rawLampBrightness <= 0 ? '' : (f > 0.75 ? '稳定' : (f > 0.5 ? '渐暗发黄' : (f > 0.2 ? '昏暗闪烁' : '濒临熄灭')));
      lampLifeText.textContent = game.rawLampBrightness <= 0
        ? '声控灯已彻底老化熄灭'
        : '声控灯寿命 ' + Math.round(lifePct) + '%（' + stage + '）· ' + fmtTime(game.lampLifeRemaining) +
          (game.lampDrainMultiplier > 1.01 ? ' · 房间灯加速 ×' + game.lampDrainMultiplier.toFixed(2) : '');
    }

    if (roomProg) {
      const dc = game.doorChainCount || 11;
      const chainOpen = game.chainOrder.slice(0, dc).filter(a => game.unlockedRooms.has(a)).length;
      roomProg.textContent = game.escaped ? '已逃出生天 · 通关' : ('主线户门 ' + chainOpen + ' / ' + dc + ' · 院门 ' + (game.keysHeld.has('key-gate') ? '有钥匙' : '未开'));
    }
    if (heldBox) {
      const ids = [...game.keysHeld];
      if (!ids.length) heldBox.innerHTML = '<span style="color:rgba(200,208,216,0.45);font-size:12px">钥匙串：暂无</span>';
      else {
        heldBox.innerHTML = ids.map(kid => {
          if (kid === 'key-gate') {
            return '<span style="display:inline-block;margin:2px 3px;padding:2px 7px;border-radius:3px;font-size:12px;border:1px solid rgba(235,85,65,0.85);color:#ffd2a8;background:rgba(150,28,20,0.32)">院门钥匙</span>';
          }
          const num = kid.replace('key-apt-', '');
          const label = APT_NUMS[+num] || num;
          const used = game.usedKeys.has(kid);
          return '<span style="display:inline-block;margin:2px 3px;padding:2px 7px;border-radius:3px;font-size:12px;border:1px solid ' + (used ? 'rgba(120,140,125,0.35)' : 'rgba(228,186,88,0.7)') + ';color:' + (used ? 'rgba(170,180,172,0.65)' : '#f2d48a') + ';background:' + (used ? 'rgba(60,80,65,0.2)' : 'rgba(160,115,30,0.2)') + '">' + label + (used ? ' ✓' : '') + '</span>';
        }).join('');
      }
    }
    if (objEl) objEl.textContent = game.objectiveText;
  }

  // ---------------- Per-frame gameplay logic ----------------
  function stepGameplay(dt) {
    if (game.modalOpen) { game._hudTimer = 0; return; } // pause timers while reading notes/journal/victory modal
    game._hudTimer = Math.max(0, (game._hudTimer || 0) - dt);
    _playTime += dt;

    // Sound-lamp lifetime consumption: base rate 1.0x (30 min budget), accelerated by nearby room lamps left ON.
    let litNear = 0;
    if (!game.fullDark) {
      for (const l of (ctx.roomLamps || [])) {
        if (!l.roomOn) continue;
        if (Math.abs(l.pos.y - player.pos.y) < 3.4 && Math.hypot(l.pos.x - player.pos.x, l.pos.z - player.pos.z) < 12.5) litNear++;
      }
    }
    game.litRoomLampsNear = litNear;
    game.lampDrainMultiplier = 1 + game.roomLampAccelPerLamp * Math.min(4, litNear);
    _lampLifeUsed += dt * game.lampDrainMultiplier;
    syncSoundLampLife();
    if (game.lampDrainMultiplier > 1.01) {
      if (!game._drainFastNotifiedAt || game.playTime - game._drainFastNotifiedAt > 90) {
        game._drainFastNotifiedAt = game.playTime;
        ctx.notify('［房间灯开着，声控灯老化在加快——记得随手关灯］', 3.0);
      }
    }
    if (game.rawLampBrightness <= 0.001 && !game.lampDeadNotified) {
      game.lampDeadNotified = true;
      ctx.notify('声控灯彻底老化了。', 3.0);
    } else if (game.rawLampBrightness > 0.001) {
      game.lampDeadNotified = false;
    }

    // Battery auto-reload timer after battery depletion
    if (game.reloadTimer > 0) {
      game.reloadTimer -= dt;
      if (game.reloadTimer <= 0 && game.spareBatteries > 0) {
        if (game.loadSpareBattery()) {
          player.flashOn = true;
          game.autoReloadsDone++;
          ctx.notify('［自动换电 +6 分钟］', 2.2);
        }
      }
    }

    // Battery drain while flashlight ON
    if (player.flashOn) {
      game.batterySeconds = Math.max(0, game.batterySeconds - dt);
      if (game.batterySeconds <= 0) {
        player.flashOn = false;
        if (game.spareBatteries > 0) {
          game.reloadTimer = 1.2;
          ctx.notify('［正在换备用电池…］', 1.8);
        } else {
          if (ctx.audio) ctx.audio.switchClick();
          ctx.notify('［手电没电了］', 2.2);
        }
      }
    }

    // Track opened rooms via door state
    for (let i = 0; i < 12; i++) {
      const d = ctx.entryDoors3 ? ctx.entryDoors3[i] : null;
      if (d) {
        if (d.everOpened && !d.locked) {
          game.unlockedRooms.add(i);
          game.openedRooms.add(i);
        }
      }
    }

    // Full-dark (darkness punishment) state machine:
    // Enter ONLY when BOTH flashlight has no usable power (off, 0 charge, 0 spare cells, not reloading) AND sound-lamp life limit is exhausted.
    if (!game.fullDark) {
      const flashDead = !player.flashOn && game.batterySeconds <= 0 && game.spareBatteries === 0 && game.reloadTimer <= 0;
      const lampLifeOut = game.rawLampBrightness <= 0.001;
      const candidate = flashDead && lampLifeOut;
      if (candidate) {
        game.fullDarkCandidateTime += dt;
        if (game.fullDarkCandidateTime >= 0.6) enterFullDark();
      } else {
        game.fullDarkCandidateTime = 0;
      }
    } else {
      game.fullDarkHoldTime += dt;
      game.fullDarkTotalTime += dt;
      game.soundLampBrightness = 0;
      // Sustained dread pressure grows with time spent in complete darkness and spikes while chased
      const chaseBoost = (ctx.entity3 && ctx.entity3.state && ctx.entity3.state.state === 'chasing') ? 0.35 : 0;
      const targetDread = Math.min(1, 0.25 + game.fullDarkHoldTime / 80 + chaseBoost);
      game.darkDread += (targetDread - game.darkDread) * Math.min(1, dt * 0.5);
      if (ctx.fireHook) ctx.fireHook('fullDarkTick', dt, game.fullDarkHoldTime, { x: player.pos.x, y: player.pos.y, z: player.pos.z });
      // Exit when player turns flashlight on OR finds a spare battery (no longer has zero batteries) after min hold 1.5s
      const canExit = (player.flashOn && game.batterySeconds > 0) || game.spareBatteries > 0;
      if (canExit && game.fullDarkHoldTime >= 1.5) exitFullDark(player.flashOn ? 'flashlight_on' : 'battery_found');
    }

    updateObjective();
    updateHUD(false);
  }

  game.step = stepGameplay;
  game.updateHUD = updateHUD;
  game.locationLabel = locLabel;

  updateObjective();
  updateHUD(true);

  return game;
}

// Non-emissive painted paper/metal label plane attached to container geometry (reads clearly in flashlight only)
function addPaperLabel(ctx, parent, text, w, h, lx, ly, lz, opts = {}) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = opts.bg || '#ded2b0'; x.fillRect(0, 0, 256, 128);
  x.strokeStyle = opts.border || '#8e2a20'; x.lineWidth = 8; x.strokeRect(8, 8, 240, 112);
  x.fillStyle = opts.fg || '#8e2018'; x.font = 'bold 68px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 128, 66);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.78, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.position.set(lx, ly, lz);
  if (opts.rx) m.rotation.x = opts.rx;
  if (opts.ry) m.rotation.y = opts.ry;
  m.castShadow = false; m.receiveShadow = true;
  parent.add(m);
  return m;
}

// Build the 3 outdoor starting containers in the rain courtyard (outside unit door, no locked doors needed)
function buildCourtyardContainers(ctx, mgr) {
  const B = ctx.batch, W = ctx.world;
  const out = [];
  const groundY = -0.45;

  // 1. Brick flowerbed planter with old asbestos-board lid (花坛松土盖板) at (-8.5, -0.45, 13.8)
  {
    const cx = -8.5, cz = 13.8;
    B.addBox('brick', cx, groundY + 0.22, cz - 0.62, 2.4, 0.44, 0.16);
    B.addBox('brick', cx, groundY + 0.22, cz + 0.62, 2.4, 0.44, 0.16);
    B.addBox('brick', cx - 1.12, groundY + 0.22, cz, 0.16, 0.44, 1.1);
    B.addBox('brick', cx + 1.12, groundY + 0.22, cz, 0.16, 0.44, 1.1);
    // Soil mound inside
    B.addBox('bark', cx, groundY + 0.14, cz, 2.1, 0.24, 1.05);
    for (let i = 0; i < 12; i++) {
      B.addBox('leaf', cx - 0.9 + (i % 6) * 0.36, groundY + 0.3, cz - 0.3 + Math.floor(i / 6) * 0.55, 0.16, 0.12, 0.12, { ry: i * 0.7 });
    }
    // Lidded soil box container sitting on soil (body noStaticColl since brick planter walls already have visual/collider around)
    const io = mgr.makeLiddedBox({
      cx, y: groundY + 0.28, cz, w: 2.05, d: 1.05, h: 0.16, lidT: 0.03,
      label: '花坛上的旧盖板与松土', bodyTint: 0x5c4632, lidTint: 0x8a8478, noStaticColl: true
    });
    W.addCollider(cx - 1.2, cx + 1.2, groundY, groundY + 0.46, cz - 0.7, cz + 0.7, 'flowerbed');
    // White weathered paper tag lying on top of lid (non-emissive)
    addPaperLabel(ctx, io.lidPivot, '花坛', 0.32, 0.16, -0.35, 0.048, 0.52, { rx: -Math.PI / 2, bg: '#d8ccb0', fg: '#5a2018' });
    out.push({ name: '砖花坛', io, x: cx, z: cz });
  }

  // 2. Green iron mailbox on a sturdy post in courtyard (绿铁信箱) at (3.4, ..., 10.2)
  {
    const mx = 3.4, mz = 10.2;
    B.addBox('ironGreen', mx, groundY + 0.35, mz, 0.09, 0.7, 0.09);
    W.addCollider(mx - 0.08, mx + 0.08, groundY, groundY + 0.75, mz - 0.08, mz + 0.08, 'mailboxpost');
    const io = mgr.makeCabinetUnit({
      cx: mx, y: groundY + 0.7, cz: mz, rotY: 0, w: 0.62, h: 0.72, d: 0.42,
      kind: 'filing', doors: 1, shelves: 2, label: '绿色铁信箱', matKey: 'ironGreen'
    });
    // Painted white plate on mailbox door front (moves with door!)
    if (io.doors && io.doors[0]) addPaperLabel(ctx, io.doors[0].group, '信 箱', 0.34, 0.17, io.doors[0].dirX * io.doors[0].leafW * 0.5, io.doors[0].doorH * 0.6, 0.056, { bg: '#e6dcc0', fg: '#a32219' });
    out.push({ name: '绿铁信箱', io, x: mx, z: mz });
  }

  // 3. Tarp-covered wooden crate stack under outdoor clothesline (晾衣绳下防雨布杂物堆) at (-2.2, -0.45, 15.8)
  {
    const cx = -2.2, cz = 15.8;
    // Clothesline poles & line above (poles at x = cx-1.7 and cx+1.7, outside crate footprint)
    for (const px of [cx - 1.7, cx + 1.7]) {
      B.addCyl('ironDark', px, groundY + 1.4, cz, 0.045, 0.055, 2.8, 8);
      W.addCollider(px - 0.09, px + 0.09, groundY, groundY + 2.8, cz - 0.09, cz + 0.09, 'clothespole');
    }
    B.addTube('ironDark', [cx - 1.7, groundY + 2.72, cz], [cx + 1.7, groundY + 2.72, cz], 0.01, 6);
    ctx.batch.addCloth(ctx.materials.cloths[2], cx + 0.95, groundY + 2.71, cz, 0.45, 0.5, 0, { fold: 0.04 }); // bottom >= ground+2.2m above head
    // Tarp-lidded crate box (fabric lid looks like tarp)
    const io = mgr.makeLiddedBox({
      cx, y: groundY, cz, w: 1.15, d: 0.88, h: 0.82, rotY: 0,
      label: '晾衣绳下盖防雨布的杂物箱', bodyTint: 0x7d8a78, lidTint: 0x58665b, useFabric: true
    });
    addPaperLabel(ctx, io.lidPivot, '杂物', 0.3, 0.15, 0, 0.048, 0.55, { rx: -Math.PI / 2, bg: '#ddd0ae', fg: '#222018' });
    out.push({ name: '晾衣绳下防雨布杂物箱', io, x: cx, z: cz });
  }

  return out;
}
