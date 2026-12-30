import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

import { buildTextures } from './textures.js';
import { Batcher, makeDecalMats, SpatialWorld } from './builder.js';
import { addPuddlePatch } from './props.js';
import { buildMainBuilding } from './world.js';
import { buildExteriorEnvironment, buildSky } from './exterior.js';
import { createLampFactory, AtmosphereDirector } from './atmosphere.js';
import { AudioEngine } from './audio.js';
import { PlayerController } from './player.js';
import { updateDoors, interactDoor } from './doors.js';
import { createInteractManager } from './interact3.js';
import { buildApartmentsRound3 } from './apartments3.js';
import { initGameplay } from './gameplay.js';
import { buildHideCabinets } from './hideCabinets.js';
import { buildBackrooms } from './backrooms.js';
import { createSurvey } from './survey.js';
import { createNavGraph } from './entityNav.js';
import { createWhispers } from './whispers.js';
import { createAnomalySystem } from './anomaly.js';
import { createRoomPaintings } from './paintings.js';
import { createEntitySystem } from './entity.js';
import { createKeyRelocation } from './keyRelocation.js';
import { createDetector } from './detector.js';
import { createFinale } from './finale.js';
import { AUDIO_CREDITS } from './generated/audioClips.js';
import { IMAGE_CREDITS, setupFront } from './noir.js';
import { weatherSurfaces, contactShade } from './wetNight.js';

// Error collection for diagnostics
const errors = [];
window.addEventListener('error', (e) => errors.push(String(e.message || e)));
window.addEventListener('unhandledrejection', (e) => errors.push('rejection: ' + String(e.reason)));

const params = new URLSearchParams(location.search);

// ---------------- DOM ----------------
const canvas = document.getElementById('scene');
const overlay = document.getElementById('overlay');
const startBtn = document.getElementById('startBtn');
const promptEl = document.getElementById('prompt');
const subtitleEl = document.getElementById('subtitle');
const zoneEl = document.getElementById('zoneLabel');
const front = setupFront(overlay, startBtn);
const vignetteFallback = document.getElementById('cssVignette');
const darkDreadEl = document.getElementById('darkDreadVignette');
const modeBadge = document.getElementById('modeBadge');

// ---------------- Renderer & Scene ----------------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
// Very dim baseline night ambient (user-approved rule: flashlight off / outside cone still has faint visibility, never pitch-black unplayable).
// Sound lamps remain strictly sound-activated via ctx.lamps (this single dim ambient does not register in lamp pools).
const dimNightAmbient = new THREE.AmbientLight(0x8fa8cc, 0.65);
scene.add(dimNightAmbient);
const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.06, 520);
scene.add(camera);

// PMREM environment for glossy wet reflections (subtle moody rain-city reflections)
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x111923);
  const top = new THREE.Mesh(new THREE.SphereGeometry(20, 16, 12), new THREE.MeshBasicMaterial({ color: 0x18232f, side: THREE.BackSide }));
  envScene.add(top);
  const addGlowPanel = (x, y, z, w, h, col, intensity) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); envScene.add(m);
  };
  addGlowPanel(6, 5, 8, 5, 4, 0xffa648, 2.2);
  addGlowPanel(-8, 4, 6, 4, 3, 0xff9d3b, 1.8);
  addGlowPanel(4, 8, -9, 8, 6, 0x4f729e, 1.2);
  addGlowPanel(-6, -5, -8, 6, 4, 0x25384f, 0.9);
  // STRICT: no environment map (environment reflections act as ambient light fill — forbidden by 3-source rule)
  scene.environment = null;
  scene.environmentIntensity = 0;
  pmrem.dispose();
}

// ---------------- Shared Context ----------------
const { T, M } = buildTextures();
weatherSurfaces(M);
const batch = new Batcher(M, scene);
const world = new SpatialWorld(4);

const ctx = {
  scene, camera, renderer, T, materials: M, batch, world,
  decalMats: makeDecalMats(T),
  doors: [], interactables: [], lamps: [], switches: [], dripSources: [],
  soundEmitters: [], tvScreens: [], animFans: [], clocks: [],
  materialCache: new Map(),
  audio: new AudioEngine(),
  notify: null, onSoundAt: null,
  get detailedHints() { return front.detailed; },
  playerPos: null, player: null,
  hooks: { clap: [], noise: [], fullDarkEnter: [], fullDarkExit: [], fullDarkTick: [], unlockRoom: [], pickupKey: [], win: [] },
  dynAabbs: [], dynCapsules: []
};
ctx.fireHook = (name, ...args) => {
  const list = ctx.hooks[name];
  if (list) for (const fn of list.slice()) { try { fn(...args); } catch (err) { console.error('[hook error]', name, err); } }
};
window.__rainHooks = ctx.hooks;
const gameSeed = params.has('seed') ? (parseInt(params.get('seed'), 10) || 12345) : ((Math.random() * 1e9) >>> 0);
ctx.gameSeed = gameSeed;

createLampFactory(ctx);
ctx.puddlePatchFn = (x, y, z, w, d, seed) => addPuddlePatch(ctx, x, y, z, w, d, seed);

// Subtitles / notifications
let subtitleTimer = 0;
let lastSubtitle = '';
let lastNotifyTime = -100;
ctx.notify = (text, dur = 3.2, priority = false) => {
  const tNow = ctx.game ? ctx.game.playTime : performance.now() / 1000;
  if (!priority) {
    if (text === lastSubtitle && subtitleTimer > 0.6) return;
    // Throttle routine captions: never stack over a visible subtitle, minimum 2.5s gap between non-critical captions
    if (subtitleTimer > 1.1 || tNow - lastNotifyTime < 2.5) return;
  }
  lastNotifyTime = tNow;
  lastSubtitle = text;
  subtitleEl.textContent = text.replace(/^［|］$/g, '');
  subtitleEl.style.opacity = '1';
  subtitleTimer = dur;
};

// ---------------- Build World ----------------
const tBuild0 = performance.now();
ctx.round3 = true;
buildMainBuilding(ctx);
ctx.interact = createInteractManager(ctx);
buildApartmentsRound3(ctx, gameSeed);
buildExteriorEnvironment(ctx);
buildSky(ctx);

// Register switches as interactable hitboxes
for (const sw of ctx.switches) {
  const g = new THREE.BoxGeometry(0.16, 0.16, 0.16);
  const m = new THREE.MeshBasicMaterial({ visible: false });
  const hit = new THREE.Mesh(g, m);
  hit.position.copy(sw.pos);
  hit.userData.interact = { type: 'switch', sw };
  scene.add(hit);
  ctx.interactables.push(hit);
}

// Build Round 4 permanent spaces & hiding cabinets BEFORE AtmosphereDirector and batch.flush()
buildBackrooms(ctx);
buildHideCabinets(ctx);

// Flush batched static geometry into merged draw calls
const mergedMeshes = batch.flush();

// Speed up planar puddle reflection pass: skip tiny interior props & upper-floor door hardware in mirror render
if (ctx.puddleReflector) {
  const ref = ctx.puddleReflector;
  const origBefore = ref.onBeforeRender;
  const skip = (ctx.reflectSkip || []).slice();
  ref.onBeforeRender = function (renderer, scene, cam, geometry, material, group) {
    const saved = [];
    for (const d of ctx.doors) {
      if (d.hy > 1.0 && d.group.visible) { d.group.visible = false; saved.push(d.group); }
    }
    for (const o of skip) {
      if (o.visible) { o.visible = false; saved.push(o); }
    }
    try {
      origBefore.call(this, renderer, scene, cam, geometry, material, group);
    } finally {
      for (const o of saved) o.visible = true;
    }
  };
}
const buildMs = performance.now() - tBuild0;
console.info(`[RainBuilding] World built in ${buildMs.toFixed(0)}ms, merged meshes: ${mergedMeshes.length}, doors: ${ctx.doors.length}, lamps: ${ctx.lamps.length}`);

// ---------------- Player & Atmosphere ----------------
const player = new PlayerController(ctx, camera);
ctx.player = player;
ctx.playerPos = player.pos;
player.spawn(1.8, -0.45, 16.2, 0.12, 0.16);

const atmosphere = new AtmosphereDirector(ctx, scene, camera);
ctx.atmosphere = atmosphere;
ctx.isBlockedLOS = isBlockedLOS;
const game = initGameplay(ctx, player, {
  seed: gameSeed,
  onCloseSurvey: () => survey.close(),
  onResumeGame: () => { if (!params.has('test') && state === 'playing') requestLock(); }
});

// Second flush: merges static boxes added after first flush (e.g. courtyard containers from gameplay init)
const lateMergedMeshes = batch.flush();
mergedMeshes.push(...lateMergedMeshes);

// Round 4 systems wiring (order: nav -> finale/courtyard gate -> key relocation -> entity -> detector -> whispers -> anomaly)
ctx.navGraph = createNavGraph(ctx);
createFinale(ctx);
createKeyRelocation(ctx);
createEntitySystem(ctx);
createDetector(ctx);
createWhispers(ctx);
createAnomalySystem(ctx);
createRoomPaintings(ctx);
const survey = createSurvey(ctx);

window.__game = game;
window.__gameHooks = ctx.hooks;

// ---------------- Postprocessing (Bloom + Filmic grain/vignette) ----------------
const composer = new EffectComposer(renderer);
// RenderPass writes into the current read buffer, which swaps every frame.
for (const target of [composer.renderTarget1, composer.renderTarget2]) {
  target.depthTexture = new THREE.DepthTexture(target.width, target.height);
}
const renderPass = new RenderPass(scene, camera);
composer.addPass(renderPass);

// NaN/Inf/negative scrub barrier IMMEDIATELY BEFORE UnrealBloomPass.
// A single NaN or Inf pixel in HDR buffer otherwise gets spread by bloom blur into huge pure-black rectangles.
const ScrubShader = {
  uniforms: {
    tDiffuse: { value: null }, sceneDepth: { value: null },
    inverseProjection: { value: null }, samplesAO: { value: 12 }
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    ${contactShade}
    float cleanC(float v) {
      if (!(v >= 0.0)) return 0.0; // catches NaN and negative values
      return min(v, 60.0);          // catches Infinity and extreme HDR spikes
    }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 hdr = vec3(cleanC(c.r), cleanC(c.g), cleanC(c.b));
      float luma = dot(hdr, vec3(.2126,.7152,.0722));
      // Gently open the toe of ACES without lifting zero or clipping the torch.
      float shadow = 1. - smoothstep(.012, .19, luma);
      hdr *= 1. + shadow * .62;
      gl_FragColor = vec4(hdr * visibility(vUv), 1.);
    }
  `
};
const scrubPass = new ShaderPass(ScrubShader);
composer.addPass(scrubPass);

const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.36, 0.62, 0.86);
composer.addPass(bloomPass);
const outputPass = new OutputPass();
composer.addPass(outputPass);

const FilmShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uRes: { value: new THREE.Vector2(window.innerWidth, window.innerHeight) },
    uVig: { value: 0.55 }
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2 uRes;
    uniform float uVig;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // Reduce single-pixel stair steps on window bars and overhead cables.
      // Leave low-contrast wall texture and the separate HTML HUD untouched.
      vec2 px = 1. / uRes;
      vec3 avg = .25 * (texture2D(tDiffuse, vUv + vec2(px.x,0.)).rgb
                      + texture2D(tDiffuse, vUv - vec2(px.x,0.)).rgb
                      + texture2D(tDiffuse, vUv + vec2(0.,px.y)).rgb
                      + texture2D(tDiffuse, vUv - vec2(0.,px.y)).rgb);
      c = mix(c, avg, .40 * smoothstep(.022,.11,length(avg - c)));
      vec2 uv = vUv - 0.5;
      float vig = 1.0 - dot(uv, uv) * uVig;
      c *= clamp(vig, 0.42, 1.0);
      float lum = dot(c, vec3(0.299, 0.587, 0.114));
      // Cool overcast shadows, retain amber bulbs and red emergency light.
      float warm = smoothstep(.035,.32,c.r - c.b);
      c = mix(c, vec3(lum), mix(.32, .11, warm));
      c *= mix(vec3(.975,1.01,1.012),vec3(1.,.995,.962),warm);
      c = mix(c, sqrt(max(c,vec3(0.))) * .56, .19 * (1. - smoothstep(.08,.34,lum)));
      float g = (hash(vUv * uRes + fract(uTime * 13.37) * 100.0) - 0.5) * 0.019;
      c += g * (0.35 + 0.65 * (1.0 - lum));
      if (!(c.r >= 0.0)) c.r = 0.0;
      if (!(c.g >= 0.0)) c.g = 0.0;
      if (!(c.b >= 0.0)) c.b = 0.0;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }
  `
};
const filmPass = new ShaderPass(FilmShader);
composer.addPass(filmPass);

// ---------------- Quality Settings ----------------
let quality = params.get('q') || 'high';
function applyQuality(q) {
  quality = q;
  if (q === 'high') {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.toneMappingExposure = 1.1;
    bloomPass.enabled = true;
    bloomPass.strength = 0.36;
    atmosphere.enableSpotShadows = true;
  } else if (q === 'medium') {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.1));
    renderer.toneMappingExposure = 1.1;
    bloomPass.enabled = true;
    bloomPass.strength = 0.3;
    atmosphere.enableSpotShadows = true;
  } else {
    renderer.setPixelRatio(0.9);
    renderer.toneMappingExposure = 1.45;
    bloomPass.enabled = false;
    atmosphere.enableSpotShadows = false;
  }
  vignetteFallback.style.display = bloomPass.enabled ? 'none' : 'block';
  onResize();
  document.querySelectorAll('[data-q]').forEach(b => b.classList.toggle('active', b.dataset.q === q));
}
function onResize() {
  const w = window.innerWidth, h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(w, h);
  filmPass.uniforms.uRes.value.set(w * renderer.getPixelRatio(), h * renderer.getPixelRatio());
}
window.addEventListener('resize', onResize);
applyQuality(quality);

// ---------------- Game State & Input ----------------
let state = 'menu'; // 'menu' | 'playing'
let sensitivity = 0.0022;
let pointerLocked = false;
let dragging = false;

function requestLock() {
  try {
    if (canvas.requestPointerLock) {
      const p = canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    }
  } catch (_) {}
}

let firstGameStart = true;
function startGame(fromPreset = false) {
  ctx.audio.init();
  state = 'playing';
  overlay.style.display = 'none';
  front.reset();
  if (firstGameStart) {
    firstGameStart = false;
    player.flashOn = true;
    if (!fromPreset) ctx.notify('院门锁了。单元门旁有张纸条。', 4);
  }
  requestLock();
}

startBtn.addEventListener('click', () => startGame());
document.querySelectorAll('[data-preset]').forEach(btn => {
  btn.addEventListener('click', () => {
    applyPreset(btn.dataset.preset);
    startGame(true);
  });
});
document.querySelectorAll('[data-q]').forEach(btn => {
  btn.addEventListener('click', () => applyQuality(btn.dataset.q));
});

const volSlider = document.getElementById('volSlider');
volSlider.addEventListener('input', () => {
  ctx.audio.init();
  ctx.audio.setVolume(parseFloat(volSlider.value));
});
const sensSlider = document.getElementById('sensSlider');
sensSlider.addEventListener('input', () => { sensitivity = parseFloat(sensSlider.value); });

document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === canvas;
  // Reading releases the cursor deliberately. closeModals requests it back.
  if (game.modalOpen === 'journal' || game.modalOpen === 'note' || game.modalOpen === 'survey') return;
  if (!pointerLocked && state === 'playing' && !params.has('test')) {
    state = 'menu';
    overlay.style.display = 'flex';
    startBtn.textContent = '继续探索';
  }
});

document.addEventListener('mousemove', (e) => {
  if (state !== 'playing') return;
  if (pointerLocked) player.look(e.movementX, e.movementY, sensitivity);
  else if (dragging) player.look(e.movementX * 1.4, e.movementY * 1.4, sensitivity);
});
canvas.addEventListener('mousedown', (e) => {
  if (state !== 'playing') return;
  if (!pointerLocked) {
    requestLock();
    dragging = true;
  } else if (e.button === 0) {
    doInteract();
  }
});
window.addEventListener('mouseup', () => { dragging = false; });

window.addEventListener('keydown', (e) => {
  if (game.modalOpen === 'survey') {
    if (e.code === 'Tab') {
      const controls = document.querySelectorAll('#surveyModal button, #surveyModal input');
      const first = controls[0], last = controls[controls.length - 1];
      if (document.activeElement === (e.shiftKey ? first : last)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    }
    if (['Escape', 'KeyB'].includes(e.code)) {
      e.preventDefault();
      if (!e.repeat) game.closeModals();
    }
    return;
  }
  if (state === 'menu' && !game.modalOpen) {
    if (e.code === 'Escape') front.reset();
    return;
  }
  if (game.modalOpen) {
    if (!e.repeat && ['Escape', 'Tab', 'KeyE', 'Space', 'Enter'].includes(e.code)) {
      e.preventDefault();
      if (game.modalOpen !== 'win' || e.code === 'Escape') { game.winOverlayDismissed = true; game.closeModals(); }
    }
    return;
  }
  if (game.hide && game.hide.inCabinet && !game.modalOpen) {
    if (!e.repeat && (e.code === 'KeyE' || e.code === 'Escape')) {
      e.preventDefault();
      ctx.hideMgr && ctx.hideMgr.exit(e.code === 'Escape' ? 'escape_key' : 'key_e');
      return;
    }
  }
  if (e.code === 'Tab' && state === 'playing') {
    e.preventDefault();
    if (!e.repeat) game.toggleJournal();
    return;
  }
  if (e.code === 'KeyB' && state === 'playing') {
    if (!e.repeat) survey.open(resolveEnvironment(player.pos));
    return;
  }
  if (e.code === 'KeyM') {
    ctx.audio.setMuted(!ctx.audio.muted);
    ctx.notify(ctx.audio.muted ? '［已静音］' : '［声音已恢复］');
    return;
  }
  if (state !== 'playing') return;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (!e.repeat) {
    if (e.code === 'KeyF') player.toggleFlashlight();
    else if (e.code === 'KeyV') {
      if (game.hide && game.hide.inCabinet && ctx.hideMgr) ctx.hideMgr.exit('mode_switch');
      player.setMode(player.mode === 'walk' ? 'fly' : 'walk');
    }
    else if (e.code === 'KeyQ') game.clap();
    else if (e.code === 'KeyE') doInteract();
    else if (e.code === 'KeyR') game.loadBatteryNow();
    else if (e.code === 'KeyG') { if (ctx.detector3) ctx.detector3.toggle(); }
    else if (e.code === 'Space') player.jump();
    else if (e.code === 'KeyH') {
      front.toggle();
    }
  }
  player.keys.add(e.code);
});
window.addEventListener('keyup', (e) => player.keys.delete(e.code));
window.addEventListener('blur', () => player.keys.clear());

// ---------------- Interactions ----------------
const raycaster = new THREE.Raycaster();
raycaster.far = 2.5;
let currentInteract = null;

function isVisibleChain(obj) {
  let p = obj;
  while (p) { if (p.visible === false) return false; p = p.parent; }
  return true;
}

function isBlockedLOS(fromV, toV, ignoreDoor) {
  // Check static wall colliders ('wall' tag) & closed front doors at intermediate sample points
  const W = ctx.world;
  for (const f of [0.2, 0.36, 0.52, 0.68, 0.82]) {
    const px = fromV.x + (toV.x - fromV.x) * f, py = fromV.y + (toV.y - fromV.y) * f, pz = fromV.z + (toV.z - fromV.z) * f;
    const cands = W.queryGrid(W.colGrid, px, pz, 0.05);
    for (const c of cands) {
      if (c.enabled === false || c.tag !== 'wall') continue;
      if (px > c.minX + 0.015 && px < c.maxX - 0.015 && pz > c.minZ + 0.015 && pz < c.maxZ - 0.015 && py > c.minY + 0.015 && py < c.maxY - 0.015) return true;
    }
    for (const d of ctx.doors) {
      if (d === ignoreDoor || !d.locked) continue;
      if (py < d.hy || py > d.hy + d.height) continue;
      const rot = d.group.rotation.y;
      const ex = d.hx + d.width * Math.cos(rot), ez = d.hz - d.width * Math.sin(rot);
      const sx = ex - d.hx, sz = ez - d.hz, l2 = sx * sx + sz * sz || 1;
      const tt = Math.max(0, Math.min(1, ((px - d.hx) * sx + (pz - d.hz) * sz) / l2));
      if (Math.hypot(px - (d.hx + sx * tt), pz - (d.hz + sz * tt)) < 0.1) return true;
    }
  }
  return false;
}

function updateInteractPrompt() {
  if (state !== 'playing' || game.modalOpen) { promptEl.style.opacity = '0'; currentInteract = null; return; }
  if (game.hide && game.hide.inCabinet) {
    promptEl.style.opacity = '0';
    currentInteract = null;
    return;
  }
  camera.updateMatrixWorld();
  scene.updateMatrixWorld(true);
  raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
  const camEye = camera.position;
  const hits = raycaster.intersectObjects(ctx.interactables, false).filter(h => {
    if (h.object.userData.dead || h.object.userData.active === false) return false;
    if (!isVisibleChain(h.object)) return false;
    const info = h.object.userData.interact;
    if (!info) return false;
    if (info.type === 'loot') {
      if (!info.item || info.item.taken || !info.item.isRevealed()) return false;
      if (isBlockedLOS(camEye, h.point, null)) return false;
    } else if (info.type === 'io') {
      if (isBlockedLOS(camEye, h.point, null)) return false;
    }
    return true;
  });
  let info = null;
  for (const h of hits) {
    if (h.distance > 2.55) break;
    const it = h.object.userData.interact;
    if (!it) continue;
    if (it.type === 'door') {
      const d = it.door;
      let txt;
      if (d.isCourtyardGate) {
        txt = d.locked
          ? (game.keysHeld.has('key-gate') ? '[E] 用「院子大门的钥匙」打开院子大门逃出去！' : '[E] 院子大门（铁锁锁死：需要最后一把「院子大门的钥匙」）')
          : (d.open ? '[E] 掩上院子大门' : '[E] 推开院子大门');
      } else if (d.locked) {
        if (d.keyId && game.keysHeld.has(d.keyId)) txt = '[E] 用 ' + (d.roomNum || '') + '室钥匙 打开' + d.label;
        else txt = '[E] ' + d.label + '（锁着：需要 ' + (d.roomNum || '') + ' 室钥匙）';
      } else if (d.unitGate) txt = d.open ? '[E] 掩上' + d.label : '[E] 推开单元铁门';
      else txt = d.open ? '[E] 关上' + d.label : '[E] 推开' + d.label;
      info = { type: 'door', door: d, text: txt };
      break;
    } else if (it.type === 'switch') {
      if (isBlockedLOS(camEye, h.point, null)) continue;
      const sw = it.sw;
      let txt;
      if (sw.roomLamp) {
        txt = (game.fullDark ? '[E] 房间灯开关（没电按不亮）' : (sw.roomLamp.roomOn ? '[E] 关掉房间灯（开着会加速声控灯熄灭）' : '[E] 打开房间灯（持久常亮）'));
      } else {
        txt = '[E] 按一下声控灯开关（只认拍手声）';
      }
      info = { type: 'switch', sw, text: txt };
      break;
    } else if (it.type === 'io') {
      const io = it.io;
      let txt = io.promptFor ? io.promptFor(it.part) : ('[E] 互动 ' + io.label);
      if (io.hasChainKey) txt += '（贴有黄色便签）';
      info = { type: 'io', io, part: it.part, text: txt };
      break;
    } else if (it.type === 'loot') {
      const item = it.item;
      const txt = item.type === 'note' ? ('[E] 阅读 ' + (item.label || '纸条')) : ('[E] 拾取 ' + item.label);
      info = { type: 'loot', item, text: txt };
      break;
    }
  }
  currentInteract = info;
  if (info) {
    promptEl.textContent = front.prompt(info, game);
    promptEl.style.opacity = '1';
  } else {
    promptEl.style.opacity = '0';
  }
}

function doInteract() {
  if (game.modalOpen) { game.closeModals(); return; }
  if (game.hide && game.hide.inCabinet) { if (ctx.hideMgr) ctx.hideMgr.exit('interact'); return; }
  updateInteractPrompt();
  if (!currentInteract) return;
  if (currentInteract.type === 'door') {
    const d = currentInteract.door;
    if (d.portalBackRef && ctx.backrooms3) {
      ctx.backrooms3.returnToBuilding(d.portalBackRef);
      return;
    }
    interactDoor(ctx, d, player.pos);
  } else if (currentInteract.type === 'switch') {
    const sw = currentInteract.sw;
    if (sw && sw.roomLamp) {
      ctx.toggleRoomLamp(sw.roomLamp);
    } else {
      ctx.audio.switchClick();
      ctx.notify('［开关没反应，得拍手］', 1.8);
    }
  } else if (currentInteract.type === 'io') {
    ctx.interact.trigger(currentInteract.io, currentInteract.part);
    game.onContainerInteracted(currentInteract.io, currentInteract.part);
  } else if (currentInteract.type === 'loot') {
    if (currentInteract.item.type === 'note') game.readNote(currentInteract.item);
    else game.collectLoot(currentInteract.item);
  }
}

function doClap() {
  if (ctx.game) return ctx.game.clap();
  ctx.audio.clap();
}

// ---------------- Presets ----------------
const PRESETS = {
  courtyard: { mode: 'walk', pos: [3.4, -0.45, 19.5], target: [-0.8, 6.4, 5.5] },
  gate: { mode: 'walk', pos: [-0.5, -0.45, 9.8], target: [0.15, 1.45, 5.9] },
  stair: { mode: 'walk', pos: [-0.75, 6.0, 1.75], target: [-1.05, 7.75, -3.4] },
  halfLanding: { mode: 'walk', pos: [0.75, 7.5, -3.35], target: [-0.6, 8.25, -6.3] },
  roof: { mode: 'walk', pos: [1.2, 18.0, 5.25], target: [3.5, 7.0, 40.0] },
  far: { mode: 'fly', pos: [38.0, 17.0, 50.0], target: [0, 9.0, -2.0] },
  northView: { mode: 'walk', pos: [0.0, 16.5, -3.5], target: [0.0, 17.9, -15] }
};

function applyPreset(name) {
  let p = PRESETS[name];
  // Dynamic apartment interior presets placed at room free floor points (never inside furniture, never unlock doors)
  const dynMap = { room101: [0, 'living'], tv201: [2, 'loftHall'], kitchen202: [3, 'living'] };
  if (dynMap[name] && ctx.apartments3) {
    const [aptIdx, prefRole] = dynMap[name];
    const apt = ctx.apartments3[aptIdx];
    const room = apt.rooms.find(r => (prefRole === 'loftHall' && r.isLoftHall) || r.role === prefRole || (prefRole === 'living' && r.role === 'living' && !r.isMezz)) || apt.foyer;
    const px = apt.planToWorldX(room.freePoint.u), pz = room.freePoint.z;
    p = { mode: 'walk', pos: [px, room.floorY, pz], target: [apt.planToWorldX((apt.P ? apt.P.u0 : (room.u0 + room.u1) / 2)), room.floorY + 1.4, (apt.P ? (apt.P.z0 + apt.P.z1) / 2 : (room.z0 + room.z1) / 2)] };
  } else if (name === 'balcony') {
    const b = (ctx.balconies || [])[0];
    if (b) p = { mode: 'walk', pos: [b.xCenter, b.y, 6.75], target: [b.xCenter * 0.4, b.y + 1.2, 30] };
  }
  if (!p) return;
  if (p.mode === 'walk') player.flashOn = player.batteryOk ? true : (ctx.game.batterySeconds > 0);
  if (ctx.game.batterySeconds <= 0) player.flashOn = false;
  player.setMode(p.mode);
  player.pos.set(p.pos[0], p.pos[1], p.pos[2]);
  player.vel.set(0, 0, 0); player.vy = 0;
  player.eyeSmoothY = player.pos.y + player.eyeHeight;
  lookAtPoint(p.target[0], p.target[1], p.target[2]);
  player.update(0.016, false);
  if (p.mode === 'walk') player.eyeSmoothY = player.pos.y + player.eyeHeight;
  player.updateCamera(0);
}

function lookAtPoint(tx, ty, tz) {
  const camPos = player.mode === 'fly' ? player.pos : new THREE.Vector3(player.pos.x, player.eyeSmoothY, player.pos.z);
  const dx = tx - camPos.x, dy = ty - camPos.y, dz = tz - camPos.z;
  const horiz = Math.hypot(dx, dz) || 1e-5;
  player.yaw = Math.atan2(-dx, -dz);
  player.pitch = Math.max(-1.52, Math.min(1.52, Math.atan2(dy, horiz)));
}

// ---------------- Location label & indoor acoustics ----------------
function resolveEnvironment(pos) {
  const x = pos.x, y = pos.y, z = pos.z;
  if (ctx.backrooms3 && ctx.backrooms3.contains(pos)) {
    return { label: ctx.backrooms3.labelFor(pos), indoor: 0.97, audioZone: 'backrooms', stairwell: false };
  }
  const uPlan = Math.abs(x) - 2.2;

  // Balcony lookup
  for (const b of (ctx.balconies || [])) {
    if (x >= b.minX && x <= b.maxX && z >= 5.85 && z <= b.maxZ + 0.05 && Math.abs(y - b.y) < 2.2) {
      return { label: (b.k + 1) + 'F 阳台（露天雨台）', indoor: 0.12, audioZone: 'exterior', stairwell: false, balcony: b };
    }
  }

  const inExpandedFootprint = Math.abs(x) < 26.85 && z > -10.35 && z < 5.88 && y < 17.85;
  const inCore = Math.abs(x) < 2.08 && z > -5.85 && z < 6.0 && y < 18.0;
  if (!inExpandedFootprint && !inCore) {
    if (y >= 17.75) {
      const inPent = Math.abs(x) < 2.05 && z < 2.0;
      return { label: inPent ? '天台 · 楼梯间出屋面' : '天台（楼顶平台）', indoor: inPent ? 0.86 : 0, audioZone: inPent ? 'stairwell' : 'exterior', stairwell: inPent };
    }
    let label = '楼下庭院 · 雨中';
    if (z > 26.25) label = '街道 · 雨夜';
    else if (z < -10.6) label = '楼后小巷 · 雨中';
    else if (Math.abs(x) > 27.0 && Math.abs(x) < 29) label = '楼侧窄巷 · 雨中';
    else if (z < 8.4 && Math.abs(x) < 2.3) label = '单元门口';
    return { label, indoor: 0, audioZone: 'exterior', stairwell: false };
  }

  if (inCore) {
    if (z > 2.0) {
      const fl = Math.max(1, Math.min(6, Math.round(y / 3) + 1));
      return { label: fl === 1 ? '1F 单元门厅' : fl + 'F 过道（南侧窗）', indoor: 0.84, audioZone: 'foyer', stairwell: true };
    }
    if (z < -0.4) {
      const halfLevel = Math.round(y / 1.5) * 1.5;
      if (z < -2.9 && Math.abs(y - halfLevel) < 0.45 && halfLevel % 3 !== 0) {
        return { label: '楼梯转角平台', indoor: 0.94, audioZone: 'stairwell', stairwell: true };
      }
      return { label: '楼梯间 · 攀爬中', indoor: 0.95, audioZone: 'stairwell', stairwell: true };
    }
    const fl = Math.max(1, Math.min(6, Math.round(y / 3) + 1));
    return { label: fl + 'F 楼道平台', indoor: 0.93, audioZone: 'stairwell', stairwell: true };
  }

  // Apartment room lookup (highest floorY match first so mezzanine resolves above loftHall)
  if (ctx.apartments3) {
    let best = null;
    for (const apt of ctx.apartments3) {
      // check x sign matches side (u measured by |x| so explicit side check)
      if ((apt.side < 0 && x >= -2.2) || (apt.side > 0 && x <= 2.2)) continue;
      for (const r of apt.rooms) {
        if (uPlan >= r.u0 - 0.05 && uPlan <= r.u1 + 0.05 && z >= r.z0 - 0.05 && z <= r.z1 + 0.05 && y >= r.floorY - 0.35 && y <= r.floorY + r.h + 0.05) {
          if (!best || r.floorY > best.floorY) best = r;
        }
      }
    }
    if (best) {
      if (!game.visitedApts.has(best.aptIndex)) game.visitedApts.add(best.aptIndex);
      return { label: best.num + ' 室 · ' + best.name, indoor: 0.9, audioZone: 'apt', stairwell: false, room: best };
    }
    const aptIdx = Math.max(0, Math.min(5, Math.round(y / 3))) * 2 + (x < 0 ? 0 : 1);
    return { label: APT_LABELS[aptIdx] + ' 室 · 室内', indoor: 0.88, audioZone: 'apt', stairwell: false };
  }
  return { label: '室内', indoor: 0.88, audioZone: 'apt', stairwell: false };
}
const APT_LABELS = ['101', '102', '201', '202', '301', '302', '401', '402', '501', '502', '601', '602'];

// ---------------- Ambient random one-off events ----------------
let nextPipeKnock = 26;
let nextDogBark = 38;
let nextWinRattle = 19;
function updateAmbientEvents(dt, envInfo) {
  nextPipeKnock -= dt;
  if (nextPipeKnock <= 0) {
    nextPipeKnock = 32 + Math.random() * 48;
    const p = new THREE.Vector3(player.pos.x + (Math.random() - 0.5) * 3, player.pos.y + 5 + Math.random() * 7, player.pos.z - 3);
    ctx.audio.pipeKnock(p);
  }
  nextDogBark -= dt;
  if (nextDogBark <= 0) {
    nextDogBark = 55 + Math.random() * 70;
    if (envInfo.indoor < 0.5 || envInfo.stairwell) {
      ctx.audio.distantDogBark();
    }
  }
  nextWinRattle -= dt;
  if (nextWinRattle <= 0) {
    nextWinRattle = 22 + Math.random() * 30;
    if (envInfo.indoor > 0.6) {
      const wp = player.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 5, 1.2, -3.5));
      ctx.audio.chainRattle(wp);
    }
  }
}

// ---------------- Frame Update ----------------
let simTime = 0;
let clockAcc = 0;
let tvFilterTimer = 0;
let fpsAvg = 60;
let autoQualityChecked = false;
let elapsedPlaying = 0;

function stepLogic(dt, countRealInput = true, skipPrompt = false) {
  if (game.modalOpen) return resolveEnvironment(player.pos);
  simTime += dt;
  elapsedPlaying += countRealInput && state === 'playing' ? dt : 0;

  // smooth swaying uniforms on cloth & curtain materials
  for (const m of [...M.cloths, M.curtain, M.curtainBlue]) {
    if (m.userData.shader) m.userData.shader.uniforms.uTime.value = simTime;
  }

  updateDoors(ctx, dt);
  player.update(dt, countRealInput && state === 'playing' && !game.modalOpen);
  ctx.interact.update(dt);
  game.step(dt);

  // Round 4 module updates (hide before entity so hold-breath state is fresh; finale after entity movement)
  if (ctx.hideMgr) ctx.hideMgr.update(dt);
  if (ctx.entity3) ctx.entity3.update(dt);
  if (ctx.anomaly) ctx.anomaly.update(dt);
  if (ctx.whispers3) ctx.whispers3.update(dt);
  if (ctx.roomPaintings3) ctx.roomPaintings3.update(dt);
  if (ctx.detector3) ctx.detector3.update(dt);
  if (ctx.keyRelocation3) ctx.keyRelocation3.update(dt);
  if (ctx.backrooms3) ctx.backrooms3.update(dt);
  if (ctx.finale3) ctx.finale3.update(dt);

  // Cull distant interior door detail beyond 38m (invisible through walls/windows at that range)
  const cxCam = camera.position.x, cyCam = camera.position.y, czCam = camera.position.z;
  for (const d of ctx.doors) {
    if (d.hy < 0.5) continue; // always keep ground floor doors active for puddle reflections & gates
    const dx = d.hx - cxCam, dy = d.hy - cyCam, dz = d.hz - czCam;
    d.group.visible = (dx * dx + dy * dy + dz * dz) < 38 * 38;
  }

  // fans & clocks
  for (const f of ctx.animFans) {
    if (f.axis === 'y') f.group.rotation.y += f.speed * dt;
    else if (f.axis === 'z') f.group.rotation.z += f.speed * dt;
  }
  clockAcc += dt;
  let tickNow = false;
  if (clockAcc >= 1) { clockAcc %= 1; tickNow = true; }
  for (const c of ctx.clocks) {
    const sec = Math.floor(simTime + c.phase) % 60;
    c.secPivot.rotation.z = -(sec / 60) * Math.PI * 2;
    if (tickNow && ctx.audio.ready && c.pos.distanceTo(player.pos) < 5.5) ctx.audio.clockTick(c.pos);
  }

  const envInfo = resolveEnvironment(player.pos);
  if (state === 'playing') survey.record(envInfo);
  atmosphere.update(dt, envInfo.indoor, envInfo.audioZone);
  ctx.audio.update(dt, camera, envInfo.indoor, envInfo.audioZone, player.pos);
  ctx.audio.updateDarkPressure(game.darkDread || 0, game.fullDark && !game.modalOpen);
  if (darkDreadEl) {
    const dr = game.fullDark ? (game.darkDread || 0) : 0;
    const pulse = dr > 0 ? Math.sin(simTime * (2.4 + dr * 2.6)) * 0.09 * dr : 0;
    darkDreadEl.style.opacity = game.fullDark ? Math.max(0, Math.min(0.95, 0.32 + dr * 0.62 + pulse)).toFixed(3) : '0';
  }
  if (filmPass) filmPass.uniforms.uVig.value = 0.55 + (game.fullDark ? (game.darkDread || 0) * 0.42 : 0);

  // TV muffled filter depends on apartment door open state
  tvFilterTimer += dt;
  if (tvFilterTimer > 0.4) {
    tvFilterTimer = 0;
    ctx.audio.updateTVFilters((item) => {
      // find door near emitter
      for (const d of ctx.doors) {
        if (!d.id.startsWith('entry-')) continue;
        const dd = Math.hypot(d.hx - item.pos[0], d.hy - item.pos[1], d.hz - item.pos[2]);
        if (dd < 5.5) return !d.open || Math.abs(d.angle) < 0.25;
      }
      return true;
    });
  }

  updateAmbientEvents(dt, envInfo);

  // Subtitle fade
  if (subtitleTimer > 0) {
    subtitleTimer -= dt;
    if (subtitleTimer <= 0) subtitleEl.style.opacity = '0';
  }

  front.update(game, player);
  zoneEl.textContent = envInfo.label;
  modeBadge.textContent = player.mode === 'fly' ? '自由观景 (V 返回步行)' : (player.hidden ? '躲在柜子里' : (player.flashOn ? '步行 · 手电开' : '步行探索'));
  if (!skipPrompt) updateInteractPrompt();
  return envInfo;
}

function renderFrame(dt) {
  filmPass.uniforms.uTime.value = simTime;
  renderer.info.autoReset = false;
  renderer.info.reset();
  if (bloomPass.enabled) {
    scrubPass.uniforms.sceneDepth.value = composer.readBuffer.depthTexture;
    scrubPass.uniforms.inverseProjection.value = camera.projectionMatrixInverse;
    scrubPass.uniforms.samplesAO.value = quality === 'high' ? 12 : 6;
    composer.render(dt);
  }
  else renderer.render(scene, camera);
}

let lastNow = performance.now();
let startedOnce = false;
function loop(now) {
  requestAnimationFrame(loop);
  if (window.__loopPaused) { lastNow = now; return; }
  const rawDt = (now - lastNow) / 1000;
  lastNow = now;
  const dt = Math.min(0.05, Math.max(0.001, rawDt));
  fpsAvg += ((1 / Math.max(rawDt, 0.001)) - fpsAvg) * 0.05;

  if (startedOnce && state === 'menu') return;
  stepLogic(dt, true);
  renderFrame(dt);

  if (!startedOnce) {
    startedOnce = true;
    window.__rainReady = true;
  }

  // Auto quality adaptation (once after 8s of play, if struggling on integrated GPU)
  if (!autoQualityChecked && elapsedPlaying > 8) {
    autoQualityChecked = true;
    if (fpsAvg < 26 && quality === 'high') {
      applyQuality('medium');
    }
  }
}
requestAnimationFrame(loop);

// Expose debug & automation interface for verification
window.__THREE = THREE;
window.__rain = {
  get ready() { return !!window.__rainReady; },
  ctx, player, atmosphere, world, camera, renderer, scene,
  composer, renderPass, scrubPass, bloomPass, filmPass,
  errors,
  start() {
    state = 'playing';
    overlay.style.display = 'none';
    ctx.audio.init();
  },
  pause() { state = 'menu'; overlay.style.display = 'flex'; },
  setState(s) { state = s; },
  getState() { return state; },
  teleport(x, y, z, yaw = 0, pitch = 0, mode = 'walk') {
    player.setMode(mode);
    player.pos.set(x, y, z);
    player.vel.set(0, 0, 0); player.vy = 0;
    player.yaw = yaw; player.pitch = pitch;
    player.eyeSmoothY = y + player.eyeHeight;
    player.update(0.016, false);
    if (mode === 'walk') { player.eyeSmoothY = player.pos.y + player.eyeHeight; player.updateCamera(0); }
    else player.updateCamera(0);
    player.updateFlashlight(0);
  },
  preset(name) { applyPreset(name); },
  lookAt(tx, ty, tz) { lookAtPoint(tx, ty, tz); player.updateCamera(0); player.updateFlashlight(0); },
  press(code, down) { if (down) player.keys.add(code); else player.keys.delete(code); },
  clearKeys() { player.keys.clear(); player.virtualMove = null; },
  setMove(f, r, run = false) { player.virtualMove = { f, r, run, up: 0 }; },
  clearMove() { player.virtualMove = null; },
  simulate(seconds, dt = 1 / 60, skipRender = true) {
    const steps = Math.round(seconds / dt);
    for (let i = 0; i < steps; i++) stepLogic(dt, false);
    if (!skipRender) renderFrame(dt);
  },
  step(dt = 0.016, doRender = true) { stepLogic(dt, false); if (doRender) renderFrame(dt); },
  simStep(dt = 1 / 60, skipPrompt = false) { if (state !== 'playing') state = 'playing'; stepLogic(dt, true, skipPrompt); },
  physicsStep(dt = 1 / 60) {
    updateDoors(ctx, dt);
    player.update(dt, true);
  },
  interact: doInteract,
  clap: doClap,
  game,
  interactMgr: ctx.interact,
  anomaly: ctx.anomaly,
  whispers: ctx.whispers3,
  roomPaintings: ctx.roomPaintings3,
  hide: ctx.hideMgr,
  entity: ctx.entity3,
  relocation: ctx.keyRelocation3,
  detector: ctx.detector3,
  backrooms: ctx.backrooms3,
  finale: ctx.finale3,
  nav: ctx.navGraph,
  assetCredits: { audio: AUDIO_CREDITS, image: IMAGE_CREDITS },
  apartments3: ctx.apartments3,
  entryDoors3: ctx.entryDoors3,
  secrets3: ctx.secrets3,
  gameStep(dt) { game.step(dt); },
  interactUpdate(dt) { ctx.interact.update(dt); },
  openJournal() { game.openJournal(); },
  closeModals() { game.closeModals(); },
  forceLightning(close = true) {
    atmosphere.triggerLightning(close);
  },
  // Capture exact flash peak & bolt visibility for deterministic screenshots
  lightningShowcase(peakEnv = 0.95, dirVec = [0.5, 0.45, -0.75]) {
    const v = new THREE.Vector3(dirVec[0], dirVec[1], dirVec[2]).normalize();
    atmosphere.flashDir.copy(v);
    if (ctx.skyMat) ctx.skyMat.uniforms.uFlashDir.value.copy(atmosphere.flashDir);
    atmosphere.strokes = [{ start: atmosphere.time - 0.5, end: atmosphere.time + 0.5, power: peakEnv }];
    atmosphere.flashPower = 1;
    atmosphere._generateBolt(135);
    atmosphere.boltTimer = 10;
  },
  clearLightning() {
    atmosphere.strokes = [];
    atmosphere.flash = 0;
    atmosphere.boltTimer = 0;
    atmosphere.nextLightningIn = 12;
  },
  lightsOnStairwell(on = true) {
    for (const l of ctx.lamps) {
      if (l.kind === 'sound') l.timer = on ? 9999 : 0;
    }
  },
  openDoorById(id, open = true) {
    const d = ctx.doors.find(d => d.id === id);
    if (!d) return false;
    d.locked = false; d.open = open; d.angle = open ? d.openDelta : 0; d.targetAngle = d.angle;
    d.group.rotation.y = d.closedRotY + d.angle;
    return true;
  },
  info() {
    return {
      pos: [player.pos.x, player.pos.y, player.pos.z],
      cam: [camera.position.x, camera.position.y, camera.position.z],
      yaw: player.yaw, pitch: player.pitch, mode: player.mode,
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      fps: Math.round(fpsAvg),
      quality,
      buildMs: Math.round(buildMs),
      lamps: ctx.lamps.length,
      doors: ctx.doors.length,
      mergedMeshes: mergedMeshes.length,
      errors: errors.slice()
    };
  }
};

