import * as THREE from 'three';
import { rr, ri, pick, rand } from './textures.js';

// Lamp registry & sound-activated light logic
export function createLampFactory(ctx) {
  ctx.lamps = [];
  const darkBulbGeo = new THREE.SphereGeometry(0.036, 8, 6);

  // Lamp registry: 'sound' = public/stairwell sound-activated lamps (clap to light); 'room' = persistent indoor room lamps (wall switch, stays on).
  // Both live in ctx.lamps and share the fixed pooled Three.js lights (10 Point + 2 Spot) — NO new Three.js Light objects are created.
  ctx.roomLamps = [];
  ctx.addLamp = function (opts) {
    const pos = new THREE.Vector3(opts.pos[0], opts.pos[1], opts.pos[2]);
    const B = ctx.batch;
    const isTube = !!opts.tube;

    if (isTube) {
      // Unlit fluorescent housing & dark glass tube (non-emissive standard materials)
      B.addBox('ironGreen', pos.x, pos.y + 0.05, pos.z, 0.68, 0.04, 0.12, { worldUV: false });
      B.addBox('glassFrost', pos.x, pos.y + 0.022, pos.z, 0.62, 0.028, 0.035, { worldUV: false });
    } else if (opts.wallMount) {
      B.addTube('ironDark', [pos.x - opts.wallMount[0] * 0.15, pos.y + 0.06, pos.z], [pos.x, pos.y + 0.02, pos.z], 0.014, 6);
      B.addCyl('porcelain', pos.x, pos.y + 0.04, pos.z, 0.028, 0.024, 0.045, 10);
      B.addGeometry('plasticBlack', darkBulbGeo.clone().translate(pos.x, pos.y, pos.z));
    } else {
      const cordLen = opts.noCeilingCord ? 0.06 : ((opts.hangLen || 0.25) + 0.1);
      B.addTube('plasticBlack', [pos.x, pos.y + 0.03, pos.z], [pos.x, pos.y + cordLen, pos.z], 0.0045, 4);
      B.addCyl('porcelain', pos.x, pos.y + 0.055, pos.z, 0.026, 0.022, 0.055, 10);
      if (opts.shade) B.addCyl('lampShadeGreen', pos.x, pos.y + 0.04, pos.z, 0.045, 0.145, 0.095, 14, { openEnded: true });
      if (opts.pullCord) {
        B.addTube('plasticWhite', [pos.x + 0.055, pos.y + 0.04, pos.z + 0.02], [pos.x + 0.075, pos.y - 0.36, pos.z + 0.03], 0.0022, 4);
        B.addCyl('plasticRed', pos.x + 0.075, pos.y - 0.39, pos.z + 0.03, 0.012, 0.009, 0.035, 6);
      }
      if (opts.cage) {
        for (let b = 0; b < 4; b++) {
          const a = (b / 4) * Math.PI * 2;
          const dx = Math.cos(a) * 0.07, dz = Math.sin(a) * 0.07;
          B.addTube('rust', [pos.x + dx, pos.y + 0.06, pos.z + dz], [pos.x + dx * 0.5, pos.y - 0.08, pos.z + dz * 0.5], 0.004, 4);
        }
        B.addCyl('rust', pos.x, pos.y - 0.07, pos.z, 0.05, 0.05, 0.008, 10, { openEnded: true });
      }
    }

    const isRoomLamp = opts.kind === 'room';
    if (opts.kind !== 'sound' && !isRoomLamp) {
      // Draw a dark unlit glass bulb so fixture looks complete under flashlight, but register NO light
      if (!isTube && opts.bulb !== false) {
        B.addGeometry('plasticBlack', darkBulbGeo.clone().translate(pos.x, pos.y, pos.z));
      }
      return null;
    }

    const color = new THREE.Color(opts.color || (isRoomLamp ? 0xffc478 : 0xffb45e));
    const lamp = {
      pos, color, baseColor: color.clone(),
      bulb: true,
      baseIntensity: opts.intensity ?? (isRoomLamp ? 1.3 : 1.15),
      distance: opts.distance ?? (isRoomLamp ? 13.5 : 8.5),
      kind: isRoomLamp ? 'room' : 'sound', zone: opts.zone || 'stairwell',
      level: 0, timer: 0, litDur: 5.5, _startTimer: 5.5, seed: Math.random() * 100, // sound lamps DEFAULT OFF ALWAYS
      roomOn: !!opts.roomOn,
      groupKey: opts.groupKey || (isRoomLamp ? `room-${opts.aptIndex ?? 'x'}-${opts.roomId || ctx.lamps.length}` : ''),
      roomId: opts.roomId || null, aptIndex: opts.aptIndex ?? null,
      isTube: false, shade: !!opts.shade,
      spotEligible: !opts.wallMount && !opts.noCeilingCord && opts.bulb !== false,
      streetBulb: false,
      baseScale: 1.0
    };
    ctx.lamps.push(lamp);
    if (isRoomLamp) ctx.roomLamps.push(lamp);
    return lamp;
  };

  // Toggle persistent room lamp(s) belonging to the same room group (controlled by a wall switch)
  ctx.setRoomLampOn = function (lampOrGroupKey, on) {
    const key = typeof lampOrGroupKey === 'string' ? lampOrGroupKey : (lampOrGroupKey && lampOrGroupKey.groupKey);
    if (!key) return false;
    const g = ctx.game;
    if (on && g && g.fullDark) return false; // room lamps cut out during full dark punishment
    let changed = false;
    for (const l of ctx.roomLamps) {
      if (l.groupKey === key) { l.roomOn = !!on; changed = true; }
    }
    return changed;
  };

  ctx.toggleRoomLamp = function (lampOrGroupKey) {
    const key = typeof lampOrGroupKey === 'string' ? lampOrGroupKey : (lampOrGroupKey && lampOrGroupKey.groupKey);
    const peer = ctx.roomLamps.find(l => l.groupKey === key);
    if (!peer) return false;
    if (ctx.game && ctx.game.fullDark) {
      if (ctx.audio) ctx.audio.switchClick(false);
      ctx.notify('［没电，房间灯怎么按都不亮］', 2.0);
      return false;
    }
    const next = !peer.roomOn;
    ctx.setRoomLampOn(key, next);
    if (ctx.audio) ctx.audio.switchClick(false);
    if (ctx.audio && peer.pos) ctx.audio.relayClick(peer.pos, next);
    return next;
  };

  // Sound-activated lamp trigger: clap lights sound lamps whenever sound-lamp life remains (independent of flashlight on/off or fullDark).
  ctx.triggerSoundLamp = function (lamp, dur = 5.2) {
    const g = ctx.game;
    if (lamp.kind !== 'sound') return false;
    const lifeLeft = g ? (g.rawLampBrightness !== undefined ? g.rawLampBrightness : g.soundLampBrightness) : 1;
    if (lifeLeft <= 0.001) return false;
    const wasOff = lamp.timer <= 0.05;
    lamp.timer = Math.max(lamp.timer, dur);
    lamp.litDur = lamp.timer;
    lamp._startTimer = lamp.timer;
    if (wasOff && ctx.audio) {
      const p = ctx.playerPos;
      if (!p || lamp.pos.distanceTo(p) < 14) ctx.audio.relayClick(lamp.pos, true);
    }
    return true;
  };

  // Generic world noise — NEVER lights sound lamps in Round 3 (clap only!)
  ctx.onSoundAt = function (pos, strength = 0.5) {
    if (ctx.fireHook) ctx.fireHook('noise', pos, strength);
    return 0;
  };

  // Active player CLAP -> brief sound lamp light within hearing radius + reserved "disturbance" hook
  ctx.triggerClapLamps = function (pos, strength = 1.3) {
    const px = pos.x ?? pos[0], py = pos.y ?? pos[1], pz = pos.z ?? pos[2];
    const g = ctx.game;
    const radius = 3.0 + strength * 3.0; // ~7m hearing radius
    let litCount = 0;
    const canLight = !(g && g.rawLampBrightness <= 0.001);
    if (canLight) {
      for (const lamp of ctx.lamps) {
        if (lamp.kind !== 'sound') continue;
        const dx = lamp.pos.x - px, dz = lamp.pos.z - pz, dy = lamp.pos.y - py;
        const vertScale = Math.abs(lamp.pos.x) < 2.3 && Math.abs(px) < 2.3 ? 0.75 : 1.35;
        const dist = Math.hypot(dx, dz, dy * vertScale);
        if (dist > radius) continue;
        if (ctx.triggerSoundLamp(lamp, 4.3 + strength * 0.9)) litCount++;
      }
    }
    // Reserved hook for next round's "clap may disturb something"
    if (ctx.fireHook) ctx.fireHook('clap', { x: px, y: py, z: pz }, strength, litCount);
    if (typeof window !== 'undefined' && window.dispatchEvent && typeof CustomEvent !== 'undefined') {
      window.dispatchEvent(new CustomEvent('rain-clap', { detail: { x: px, y: py, z: pz, strength, litCount, canLight } }));
    }
    return litCount;
  };

  return ctx.lamps;
}

export class AtmosphereDirector {
  constructor(ctx, scene, camera) {
    this.ctx = ctx;
    this.scene = scene;
    this.camera = camera;
    this.time = 0;
    this.flash = 0;
    this.finaleRed = false;
    this.finaleRedColor = new THREE.Color(1.0, 0.09, 0.05);
    this.flashPower = 0;
    this.flashDir = new THREE.Vector3(0.45, 0.38, 0.78).normalize();
    this.nextLightningIn = 4.5; // first flash soon after entering to showcase atmosphere
    this.strokes = [];
    this.boltTimer = 0;
    this.audioOn = false;

    // Fog only affects transmittance, it does not add any scene lights.
    this.baseFogColor = new THREE.Color(0x192432);
    this.flashFogColor = new THREE.Color(0x233550);
    scene.fog = new THREE.FogExp2(this.baseFogColor.getHex(), 0.013);
    scene.background = this.baseFogColor;

    // Lightning directional light (active ONLY during lightning flashes)
    this.lightningLight = new THREE.DirectionalLight(0xbfd8ff, 0);
    this.lightningLight.castShadow = true;
    this.lightningLight.shadow.autoUpdate = false; // only render shadow map during flash frames
    this.lightningLight.shadow.mapSize.set(2048, 2048);
    const sc = this.lightningLight.shadow.camera;
    sc.left = -17; sc.right = 17; sc.top = 17; sc.bottom = -17;
    sc.near = 2; sc.far = 130;
    this.lightningLight.shadow.bias = -0.0005;
    this.lightningLight.shadow.normalBias = 0.03;
    scene.add(this.lightningLight);
    scene.add(this.lightningLight.target);

    // No moon fill / ambient fill — dark between flashes.

    this._buildLightPools();
    this._buildBulbMeshes();
    this._buildHaloField();
    this._buildRain();
    this._buildSplashes();
    this._buildMotes();
    this._buildDrips();
    this._buildBoltMesh();
    this._buildSteamMist();
  }

  _buildLightPools() {
    this.pointPool = [];
    for (let i = 0; i < 10; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 10, 1.85);
      l.castShadow = false;
      this.scene.add(l);
      this.pointPool.push({ light: l, lamp: null, fade: 0, spot: false });
    }
    this.spotPool = [];
    for (let i = 0; i < 2; i++) {
      const s = new THREE.SpotLight(0xffffff, 0, 12, 1.28, 0.68, 1.8);
      s.castShadow = true;
      s.shadow.autoUpdate = false;
      s.shadow.mapSize.set(1024, 1024);
      s.shadow.camera.near = 0.15;
      s.shadow.camera.far = 13;
      s.shadow.bias = -0.0012;
      s.shadow.normalBias = 0.015;
      this.scene.add(s);
      this.scene.add(s.target);
      this.spotPool.push({ light: s, lamp: null, fade: 0, spot: true });
    }
    this.assignTimer = 0;
    this.enableSpotShadows = true;
  }

  _buildBulbMeshes() {
    const all = this.ctx.lamps;
    this.bulbLamps = all.filter(l => !l.isTube && l.kind !== 'fluor' && l.bulb);
    this.tubeLamps = all.filter(l => l.isTube);
    const sphereGeo = new THREE.SphereGeometry(0.037, 10, 8);
    const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.bulbInst = new THREE.InstancedMesh(sphereGeo, bulbMat, Math.max(1, this.bulbLamps.length));
    this.bulbInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const dummy = new THREE.Object3D();
    this.bulbLamps.forEach((l, i) => {
      dummy.position.copy(l.pos);
      dummy.scale.setScalar(l.baseScale);
      dummy.updateMatrix();
      this.bulbInst.setMatrixAt(i, dummy.matrix);
      this.bulbInst.setColorAt(i, l.color);
    });
    this.bulbInst.frustumCulled = false;
    this.scene.add(this.bulbInst);

    if (this.tubeLamps.length) {
      const tGeo = new THREE.BoxGeometry(0.62, 0.028, 0.035);
      this.tubeInst = new THREE.InstancedMesh(tGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), this.tubeLamps.length);
      this.tubeLamps.forEach((l, i) => {
        dummy.position.copy(l.pos);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        this.tubeInst.setMatrixAt(i, dummy.matrix);
        this.tubeInst.setColorAt(i, l.color);
      });
      this.tubeInst.frustumCulled = false;
      this.scene.add(this.tubeInst);
    }
  }

  _buildHaloField() {
    const lamps = this.ctx.lamps;
    const n = lamps.length;
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.attributes.position = base.attributes.position;
    geo.attributes.uv = base.attributes.uv;
    this.haloPos = new Float32Array(n * 3);
    this.haloCol = new Float32Array(n * 3);
    this.haloSize = new Float32Array(n);
    lamps.forEach((l, i) => {
      this.haloPos[i * 3] = l.pos.x; this.haloPos[i * 3 + 1] = l.pos.y; this.haloPos[i * 3 + 2] = l.pos.z;
      this.haloSize[i] = l.streetBulb ? 3.4 : (!l.bulb ? 0.55 : (l.isTube ? 1.4 : 0.78));
    });
    this.haloPosAttr = new THREE.InstancedBufferAttribute(this.haloPos, 3);
    this.haloColAttr = new THREE.InstancedBufferAttribute(this.haloCol, 3);
    this.haloColAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.haloPosAttr);
    geo.setAttribute('iCol', this.haloColAttr);
    geo.setAttribute('iSize', new THREE.InstancedBufferAttribute(this.haloSize, 1));
    geo.instanceCount = n;

    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      uniforms: {},
      vertexShader: /* glsl */`
        attribute vec3 iPos;
        attribute vec3 iCol;
        attribute float iSize;
        varying vec2 vUv;
        varying vec3 vCol;
        varying float vDist;
        void main() {
          vUv = uv;
          vCol = iCol;
          vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
          vec3 camUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
          vec3 wp = iPos + (camRight * position.x + camUp * position.y) * iSize;
          vec4 mv = viewMatrix * vec4(wp, 1.0);
          vDist = -mv.z;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */`
        varying vec2 vUv;
        varying vec3 vCol;
        varying float vDist;
        void main() {
          float r = length(vUv - 0.5) * 2.0;
          if (r >= 1.0) discard;
          float a = pow(max(0.0, 1.0 - r), 3.2);
          float fogAtt = exp(-pow(vDist * 0.02, 2.0));
          float nearFade = smoothstep(0.2, 0.9, vDist);
          gl_FragColor = vec4(vCol * a * nearFade * fogAtt, 1.0);
        }
      `
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    this.scene.add(mesh);
    this.haloMesh = mesh;
  }

  _buildRain() {
    const count = 34000;
    const H = 30;
    const pos = new Float32Array(count * 2 * 3);
    const seedArr = new Float32Array(count * 2);
    const endArr = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const s = Math.random();
      const span = s < .78 ? 22 : 48;
      const x = Math.random() * span, y = Math.random() * H, z = Math.random() * span;
      for (let v = 0; v < 2; v++) {
        const idx = i * 2 + v;
        pos[idx * 3] = x; pos[idx * 3 + 1] = y; pos[idx * 3 + 2] = z;
        seedArr[idx] = s;
        endArr[idx] = v; // 0 head, 1 tail
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seedArr, 1));
    geo.setAttribute('aEnd', new THREE.BufferAttribute(endArr, 1));

    this.rainMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uCamPos: { value: new THREE.Vector3() },
        uLightning: { value: 0 },
        uWind: { value: new THREE.Vector2(1.4, 0.6) },
        uFlashPos: { value: new THREE.Vector3() },
        uFlashDir: { value: new THREE.Vector3(0, 0, -1) },
        uPorch: { value: new THREE.Vector4(0, 0, 0, 0) },
        uPorchColor: { value: new THREE.Color() },
        uFlashOn: { value: 0 }
      },
      vertexShader: /* glsl */`
        attribute float aSeed;
        attribute float aEnd;
        uniform float uTime;
        uniform vec3 uCamPos;
        uniform float uLightning;
        uniform vec2 uWind;
        uniform vec3 uFlashPos;
        uniform vec3 uFlashDir;
        uniform float uFlashOn;
        uniform vec4 uPorch;
        uniform vec3 uPorchColor;
        varying vec3 vCol;
        void main() {
          // Pack most of the streaks near the camera, retaining a distant layer.
          float W = aSeed < .78 ? 22. : 48.;
          float H = 30., D = W;
          float speed = 12.0 + aSeed * 4.5;
          vec3 base = position;
          // wrap volume around camera horizontally; vertical wraps around camera-ish world band
          float yWorld = mod(base.y - uTime * speed, H);
          // map yWorld into a band near camera height (extend below camera down to ground)
          float bandBottom = max(-0.45, uCamPos.y - 18.0);
          yWorld = bandBottom + mod(yWorld + uCamPos.y * 0.0, H);
          float xW = uCamPos.x + mod(base.x - uCamPos.x + W * 0.5, W) - W * 0.5;
          float zW = uCamPos.z + mod(base.z - uCamPos.z + D * 0.5, D) - D * 0.5;

          vec3 head = vec3(xW, yWorld, zW);
          // Both endpoints must pass the same shelter test. Clipping just one
          // endpoint used to send a long false streak across the frame.
          vec3 p = head;

          // shelter tests: main building interior & roof penthouse & canopy & stacked balconies
          bool hide = false;
          if (abs(p.x) < 27.12 && p.z > -10.62 && p.z < 6.16 && p.y < 18.05) hide = true; // expanded building envelope
          if (abs(p.x) < 2.55 && p.z > 6.05 && p.z < 8.45 && p.y < 2.9) hide = true; // covered entrance porch canopy
          if (abs(p.x) < 2.25 && p.z > -6.2 && p.z < 2.12 && p.y < 21.45) hide = true; // roof penthouse
          if (p.y < -0.46) hide = true;

          if (hide) {
            gl_Position = vec4(3.0, 3.0, 3.0, 1.0);
            vCol = vec3(0.0);
            return;
          }

          float streak = mix(.14, .46, aSeed);
          p += vec3(uWind.x * .063, 1., uWind.y * .063) * streak * aEnd;
          float dist = length(p - uCamPos);
          float distFade = exp(-dist * 0.065) * smoothstep(0.4, 1.4, dist);
          // Rain shares the existing night ambient, flash and torch.
          vec3 col = vec3(.52,.62,.74) * (uLightning * .57 + .079);
          // Only reflect the active sound lamp immediately under the canopy.
          float lampDist = distance(p, uPorch.xyz);
          col += uPorchColor * uPorch.w * (1. - smoothstep(1., 4.8, lampDist)) * .23;
          if (uFlashOn > 0.01) {
            vec3 toP = p - uFlashPos;
            float fd = length(toP);
            float align = dot(toP / max(fd, 0.001), normalize(uFlashDir));
            float cone = smoothstep(0.76, 0.9, align) * exp(-fd * 0.09);
            col += vec3(1.0, 0.95, 0.82) * cone * 0.46 * uFlashOn;
          }
          // indoors rain drops slightly dimmer except lightning
          vCol = col * distFade * 0.34 * (1.0 - aEnd * 0.75);
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        varying vec3 vCol;
        void main() {
          gl_FragColor = vec4(vCol, 1.0);
        }
      `
    });
    const rain = new THREE.LineSegments(geo, this.rainMat);
    rain.frustumCulled = false;
    rain.renderOrder = 7;
    this.scene.add(rain);
    this.rainMesh = rain;
  }

  _buildSplashes() {
    const N = 700;
    this.splashData = [];
    for (let i = 0; i < N; i++) this.splashData.push({ x: 0, y: -100, z: 0, age: 1, life: 0.25, vy: 0 });
    const pos = new Float32Array(N * 3);
    const alpha = new Float32Array(N);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) }, uVis: { value: 0 } },
      vertexShader: /* glsl */`
        attribute float aAlpha;
        varying float vAlpha;
        uniform float uPixelRatio;
        uniform float uVis;
        void main() {
          vAlpha = aAlpha * uVis;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(26.0 / -mv.z, 1.0, 7.0) * uPixelRatio;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */`
        varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d);
          if (r > 0.5) discard;
          float ring = smoothstep(0.5, 0.25, r) * (0.4 + 0.6 * smoothstep(0.2, 0.38, r));
          gl_FragColor = vec4(vec3(0.5, 0.6, 0.72) * vAlpha * ring, 1.0);
        }
      `
    });
    this.splashGeo = geo;
    this.splashMesh = new THREE.Points(geo, mat);
    this.splashMesh.frustumCulled = false;
    this.scene.add(this.splashMesh);
    this.splashIdx = 0;
  }

  _buildMotes() {
    // Indoor floating humidity / dust motes around player (visible in light beams)
    const N = 600;
    this.moteSeeds = new Float32Array(N * 3);
    const pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      this.moteSeeds[i * 3] = Math.random() * 100;
      this.moteSeeds[i * 3 + 1] = Math.random() * 100;
      this.moteSeeds[i * 3 + 2] = Math.random() * 100;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0x8ea2b2, size: 0.012, transparent: true, opacity: 0.0,
      blending: THREE.NormalBlending, depthWrite: false, sizeAttenuation: true
    });
    this.motes = new THREE.Points(geo, mat);
    this.motes.frustumCulled = false;
    this.scene.add(this.motes);
  }

  _buildDrips() {
    this.dripStates = this.ctx.dripSources.map(s => ({
      src: s, timer: Math.random() / Math.max(0.1, s.rate), drops: []
    }));
    // Instanced falling droplets
    const maxDrops = 140;
    const g = new THREE.SphereGeometry(0.011, 5, 4);
    const m = new THREE.MeshStandardMaterial({ color: 0x9eb6c8, roughness: 0.22, metalness: 0.2, transparent: true, opacity: 0.85 });
    this.dropInst = new THREE.InstancedMesh(g, m, maxDrops);
    this.dropInst.frustumCulled = false;
    this.dropInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.dropInst);
    this.dummy = new THREE.Object3D();

    // Instanced expanding water rings on puddles / basin water
    const rGeo = new THREE.RingGeometry(0.72, 1.0, 20);
    rGeo.rotateX(-Math.PI / 2);
    const rMat = new THREE.MeshStandardMaterial({ color: 0x9cb2c4, roughness: 0.25, metalness: 0.2, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
    this.rippleInst = new THREE.InstancedMesh(rGeo, rMat, 48);
    this.rippleInst.frustumCulled = false;
    this.rippleInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scene.add(this.rippleInst);
    this.ripples = [];
    for (let i = 0; i < 48; i++) this.ripples.push({ active: false, x: 0, y: -100, z: 0, age: 0, life: 0.5, maxR: 0.14 });
    this.rippleIdx = 0;
  }

  _buildBoltMesh() {
    // Ribbon-based branching lightning bolt with inner bright core & wide outer glow
    const maxSegs = 1400;
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(maxSegs * 6 * 3);
    const colors = new Float32Array(maxSegs * 6 * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide, fog: false
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    this.scene.add(mesh);
    this.boltMesh = mesh;
    this.boltGeo = geo;

    // soft blue mist glow around lightning strike region in sky
    const gm = new THREE.SpriteMaterial({ map: this.ctx.T.halo, color: 0x6fa2ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    this.skyGlow = new THREE.Sprite(gm);
    this.skyGlow.scale.set(170, 170, 1);
    this.scene.add(this.skyGlow);
  }

  _buildSteamMist() {
    this.steamSprites = [];
    const vents = this.ctx.steamVents || [];
    for (const v of vents) {
      for (let i = 0; i < 8; i++) {
        const sm = new THREE.SpriteMaterial({ map: this.ctx.T.halo, color: 0x6c7d8a, transparent: true, opacity: 0.06, depthWrite: false });
        const sp = new THREE.Sprite(sm);
        sp.position.set(v.x, v.y + i * 0.3, v.z);
        sp.scale.set(1.6, 1.6, 1);
        this.scene.add(sp);
        this.steamSprites.push({ sp, v, off: i / 8 });
      }
    }
  }

  // Trigger a lightning strike now (can be forced from debug/console)
  triggerLightning(forceClose = false) {
    const az = rr(0, Math.PI * 2);
    const dist = forceClose ? rr(85, 120) : rr(110, 260);
    this.flashDir.set(Math.sin(az) * 0.92, rr(0.32, 0.52), Math.cos(az) * 0.92).normalize();
    if (this.ctx.skyMat) this.ctx.skyMat.uniforms.uFlashDir.value.copy(this.flashDir);

    // Multi-stroke flash sequence: (offset sec, duration, strength)
    const t = this.time;
    const patterns = [
      [[0, 0.09, 1.0], [0.13, 0.07, 0.45], [0.25, 0.18, 1.2], [0.5, 0.12, 0.5]],
      [[0, 0.14, 1.25], [0.22, 0.22, 0.95]],
      [[0, 0.07, 0.9], [0.09, 0.06, 1.1], [0.2, 0.08, 0.8], [0.34, 0.22, 1.35]]
    ];
    const pat = pick(patterns);
    this.strokes = pat.map(([o, d, s]) => ({ start: t + o, end: t + o + d, power: s }));
    this.flashPower = forceClose ? 1.35 : rr(0.85, 1.25);

    // Thunder arrives after light-travel delay
    const delay = 0.32 + (dist - 80) * 0.011 + rr(0, 0.25);
    if (this.ctx.audio) this.ctx.audio.thunder(this.flashPower * (forceClose ? 1.15 : 0.9), delay);

    // Generate forked bolt in sky along flash direction
    this._generateBolt(dist);
    this.boltTimer = 0.28;
    this.boltEnd = this.time + 0.26;

    // Strong close flash briefly activates sound-activated lamps? No - thunder vibration shakes loose windows
    if (forceClose || dist < 120) {
      this.ctx.notify && this.ctx.notify('［一道闪电撕裂夜空，雷声震得窗户嗡嗡作响］');
      // loose window rattle sound after thunder
      if (this.ctx.audio) {
        setTimeout(() => {
          if (!this.ctx.audio || !this.ctx.audio.ready) return;
          this.ctx.audio.doorSwing(this.ctx.playerPos.clone ? this.ctx.playerPos.clone() : new THREE.Vector3(), true, false);
        }, Math.max(300, delay * 1000 + 80));
      }
    }
    this.nextLightningIn = rr(9, 21);
  }

  _generateBolt(dist) {
    // Anchor bolt in sky relative to CAMERA position along flashDir azimuth
    const cam = this.camera.position;
    const hl = Math.hypot(this.flashDir.x, this.flashDir.z) || 1;
    const bx = cam.x + (this.flashDir.x / hl) * dist;
    const bz = cam.z + (this.flashDir.z / hl) * dist;
    const topY = 245, botY = 56;
    const polylines = [];

    const makeChain = (x0, y0, z0, x1, y1, z1, w0, w1, bright, steps, jitter) => {
      const pts = [], ws = [];
      let px = x0, pz = z0;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        if (i > 0 && i < steps) {
          px = x0 + (x1 - x0) * t + rr(-jitter, jitter) * (1 - t * 0.35) + rr(-jitter * 0.35, jitter * 0.35);
          pz = z0 + (z1 - z0) * t + rr(-jitter, jitter) * (1 - t * 0.35);
        } else if (i === steps) {
          px = x1; pz = z1;
        } else { px = x0; pz = z0; }
        pts.push([px, y0 + (y1 - y0) * t, pz]);
        ws.push(w0 + (w1 - w0) * t);
      }
      polylines.push({ pts, ws, bright });
      return pts;
    };

    const mainPts = makeChain(bx, topY, bz, bx + rr(-14, 14), botY, bz + rr(-8, 8), 0.3, 0.11, 1.0, 62, 2.8);
    for (let b = 0; b < 8; b++) {
      const idx = Math.floor(rr(6, mainPts.length - 14));
      const sp = mainPts[idx];
      const dirS = b % 2 ? 1 : -1;
      makeChain(sp[0], sp[1], sp[2], sp[0] + dirS * rr(12, 38), sp[1] - rr(24, 60), sp[2] + rr(-14, 14), 0.13, 0.03, 0.75, 22, 2.2);
    }

    const camPos = cam;
    const posArr = this.boltGeo.attributes.position.array;
    const colArr = this.boltGeo.attributes.color.array;
    let vCount = 0;
    const maxV = posArr.length / 3;

    const emitPolyRibbon = (pl, widthMul, colR, colG, colB) => {
      const n = pl.pts.length;
      // precompute left/right offset points at joints
      const L = [], R = [];
      for (let i = 0; i < n; i++) {
        const p0 = pl.pts[Math.max(0, i - 1)], p1 = pl.pts[Math.min(n - 1, i + 1)];
        const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
        const p = pl.pts[i];
        const vx = camPos.x - p[0], vy = camPos.y - p[1], vz = camPos.z - p[2];
        let sx = dy * vz - dz * vy, sy = dz * vx - dx * vz, sz = dx * vy - dy * vx;
        const sl = Math.hypot(sx, sy, sz) || 1;
        const w = pl.ws[i] * widthMul;
        sx = (sx / sl) * w; sy = (sy / sl) * w; sz = (sz / sl) * w;
        L.push([p[0] - sx, p[1] - sy, p[2] - sz]);
        R.push([p[0] + sx, p[1] + sy, p[2] + sz]);
      }
      const pushV = (p) => {
        if (vCount >= maxV) return;
        posArr[vCount * 3] = p[0]; posArr[vCount * 3 + 1] = p[1]; posArr[vCount * 3 + 2] = p[2];
        colArr[vCount * 3] = colR * pl.bright; colArr[vCount * 3 + 1] = colG * pl.bright; colArr[vCount * 3 + 2] = colB * pl.bright;
        vCount++;
      };
      for (let i = 0; i < n - 1; i++) {
        pushV(L[i]); pushV(R[i]); pushV(R[i + 1]);
        pushV(L[i]); pushV(R[i + 1]); pushV(L[i + 1]);
      }
    };

    // outer soft electric-blue aura (bloom adds extra glow)
    for (const pl of polylines) emitPolyRibbon(pl, 6.0, 0.08, 0.14, 0.32);
    // bright plasma core
    for (const pl of polylines) emitPolyRibbon(pl, 1.0, 3.4, 3.8, 4.6);

    this.boltGeo.attributes.position.needsUpdate = true;
    this.boltGeo.attributes.color.needsUpdate = true;
    this.boltGeo.setDrawRange(0, vCount);
  }

  update(dt, indoorFactor, playerZone) {
    const ctx = this.ctx;
    this.time += dt;
    const t = this.time;

    // Lightning scheduling
    this.nextLightningIn -= dt;
    if (this.nextLightningIn <= 0) this.triggerLightning(Math.random() < 0.32);

    // Compute flash envelope from strokes
    let env = 0;
    for (const s of this.strokes) {
      if (t >= s.start && t <= s.end + 0.05) {
        const mid = (s.start + s.end) / 2;
        const half = Math.max(0.02, (s.end - s.start) / 2);
        const tri = Math.max(0, 1 - Math.abs(t - mid) / (half * 1.35));
        env = Math.max(env, s.power * tri);
      }
    }
    env *= this.flashPower;
    const inBackrooms = playerZone === 'backrooms';
    this.flash = inBackrooms ? 0 : env;

    // Lightning light direction from sky, shadow frustum centered on player (snapped to texels to prevent shimmer)
    const pPos = ctx.playerPos || this.camera.position;
    const texel = 34 / 2048;
    const tx = Math.round(pPos.x / texel) * texel, ty = Math.round(pPos.y / texel) * texel, tz = Math.round(pPos.z / texel) * texel;
    this.lightningLight.target.position.set(tx, ty, tz);
    this.lightningLight.position.set(tx + this.flashDir.x * 70, ty + this.flashDir.y * 70, tz + this.flashDir.z * 70);
    this.lightningLight.intensity = inBackrooms ? 0 : env * 5.2;
    this.lightningLight.shadow.needsUpdate = !inBackrooms && env > 0.05;

    // Sky & fog flash response (keep storm night dark & electric blue, never washed-out grey)
    if (ctx.skyMat) {
      ctx.skyMat.uniforms.uTime.value = t;
      ctx.skyMat.uniforms.uFlash.value = inBackrooms ? 0 : env * 0.8;
      ctx.skyMesh.position.copy(this.camera.position);
    }
    if (inBackrooms) {
      this.scene.fog.color.setHex(0x0d0b06);
      this.scene.fog.density = 0.045 + (this.ctx.game && this.ctx.game.punishment && this.ctx.game.punishment.active ? 0.012 : 0);
    } else {
      this.scene.fog.color.copy(this.baseFogColor).lerp(this.flashFogColor, Math.min(0.32, env * 0.28));
      const darkDread = (this.ctx.game && this.ctx.game.fullDark) ? (this.ctx.game.darkDread || 0) : 0;
      this.scene.fog.density = (0.018 - env * 0.003) + darkDread * 0.022;
    }
    if (this.skyGlow) {
      this.skyGlow.visible = env > 0.01;
      this.skyGlow.position.set(this.camera.position.x + this.flashDir.x * 170, this.camera.position.y + 55, this.camera.position.z + this.flashDir.z * 170);
      this.skyGlow.material.opacity = Math.min(0.5, env * 0.32);
    }
    if (ctx.puddleReflector) {
      ctx.puddleReflector.material.uniforms.uTime.value = t;
      ctx.puddleReflector.material.uniforms.uLightning.value = env;
    }

    // Bolt visibility & fade
    if (this.boltTimer > 0) {
      this.boltTimer -= dt;
      this.boltMesh.visible = this.boltTimer > 0;
      this.boltMesh.material.opacity = Math.min(1, this.boltTimer / 0.12);
    } else {
      this.boltMesh.visible = false;
    }

    this._updateLamps(dt, t, indoorFactor);
    this._assignLights(dt);

    // Rain shader update
    const porch = ctx.porchLamp;
    if (porch) {
      this.rainMat.uniforms.uPorch.value.set(porch.pos.x, porch.pos.y, porch.pos.z, porch.level);
      this.rainMat.uniforms.uPorchColor.value.set(porch.finaleRed ? 0xff4020 : porch.color);
    }
    this.rainMat.uniforms.uTime.value = t;
    this.rainMat.uniforms.uCamPos.value.copy(this.camera.position);
    this.rainMat.uniforms.uLightning.value = env;
    this.rainMat.uniforms.uWind.value.set(1.2 + Math.sin(t * 0.4) * 0.6, 0.5 + Math.cos(t * 0.3) * 0.4);
    const pl = ctx.player;
    this.rainMat.uniforms.uFlashOn.value = pl && pl.flashOn ? 1 : 0;
    if (pl) {
      this.rainMat.uniforms.uFlashPos.value.copy(pl.flashlight.position);
      this.rainMat.uniforms.uFlashDir.value.copy(pl.flashDir);
    }

    // Streetlight volumetric cone flicker sync (link to faulty courtyard lamp by proximity)
    for (const cone of ctx.streetLightCones || []) {
      // find nearest logical street lamp
      if (!cone.linkedLamp) {
        let best = null, bd = 99;
        for (const l of ctx.lamps) {
          if (l.zone !== 'exterior') continue;
          const d = Math.hypot(l.pos.x - cone.lampX, l.pos.z - cone.lampZ);
          if (d < bd) { bd = d; best = l; }
        }
        cone.linkedLamp = best;
      }
      const lv = cone.linkedLamp ? cone.linkedLamp.level : 1;
      cone.mat.uniforms.uIntensity.value = cone.base * lv * (1 + env * 1.5);
    }
    // Bus ad lightbox is unlit (no emissive lightbox light per strict 3-source rule)

    // Visibility factor for lit particles: only non-zero when flashlight, lightning or a nearby lit sound lamp provides light
    let nearLamp = 0;
    for (const l of ctx.lamps) {
      if (l.level < 0.05) continue;
      const d = l.pos.distanceTo(camPosSafe(this.camera));
      if (d < 8) nearLamp = Math.max(nearLamp, l.level * (1 - d / 8));
    }
    this._lightVis = Math.min(1.2, env * 1.1 + (pl && pl.flashOn ? 0.55 : 0) + nearLamp * 0.8);
    this.splashMesh.material.uniforms.uVis.value = Math.min(1.0, env * 1.4 + (pl && pl.flashOn ? 0.55 : 0) + nearLamp * 0.9);

    this._updateSplashes(dt, indoorFactor);
    this._updateMotes(dt, indoorFactor);
    this._updateDrips(dt);
    this._updateSteam(dt);
    this._updateTVScreens(dt);
  }

  setFinaleRed(on) {
    this.finaleRed = !!on;
    for (const l of this.ctx.lamps) {
      l.finaleRed = !!on;
      if (on) { if (l.kind === 'sound') l.timer = 999999; l.level = Math.max(l.level, 0.8); }
      else if (l.kind === 'sound') { l.timer = 0; l.level = 0; }
    }
  }

  _updateLamps(dt, t, indoorFactor) {
    const pPos = this.ctx.playerPos || this.camera.position;
    const g = this.ctx.game;
    // Sound lamps are governed purely by remaining sound-lamp life (not by fullDark latch or flashlight toggle).
    const decayB = g ? Math.max(0, Math.min(1, g.soundLampBrightness !== undefined ? g.soundLampBrightness : 1)) : 1;
    const drainMul = g && g.lampDrainMultiplier ? Math.max(1, g.lampDrainMultiplier) : 1;
    const warmShift = new THREE.Color(0xff8428);
    for (const l of this.ctx.lamps) {
      if (l.finaleRed) {
        const flick = 0.88 + 0.09 * Math.sin(t * 7.3 + l.seed) + 0.03 * Math.sin(t * 31 + l.seed * 3);
        l.level += (flick - l.level) * Math.min(1, dt * 10);
        l._clickPlayed = false;
        continue;
      }
      if (l.kind === 'room') {
        // Persistent indoor lamp: stays on until switched off (or forced off during fullDark). Smooth filament ramp.
        const want = (l.roomOn && !(g && g.fullDark)) ? 1 : 0;
        const rate = want > l.level ? 6.0 : 8.0;
        l.level += (want - l.level) * Math.min(1, dt * rate);
        if (want === 0 && l.level < 0.004) l.level = 0;
        if (want === 1 && l.level > 0.996) l.level = 1;
        continue;
      }

      // Sound lamps: NO proximity trigger; light ONLY from player clap (Q) while sound-lamp life remains.
      if (decayB <= 0.001) l.timer = 0;
      if (l.timer > 0) {
        l.timer = Math.max(0, l.timer - dt * drainMul); // room lamps left on also accelerate active sound-lamp burn-down
        const frac = Math.max(0, Math.min(1, l.timer / Math.max(0.5, l._startTimer || l.litDur || 5.5)));
        // Continuous, clearly visible dimming across the ENTIRE clap-lit duration (no flat plateau until last 0.7s)
        const baseLv = Math.pow(frac, 0.85);
        // Aging flicker grows progressively as lamp life decays (visible from early on, strong near end-of-life)
        const age = 1 - decayB;
        const s1 = Math.sin(t * 31 + l.seed * 13) * Math.cos(t * 9.3 + l.seed);
        const stutter = Math.max(0, s1 - (0.72 - age * 0.45)) * (0.9 + age * 3.5);
        const flick = Math.max(0.15, (1 - age * 0.12 * (1 + Math.sin(t * 17 + l.seed))) - stutter);
        const target = Math.max(0, baseLv * decayB * flick);
        l.level += (target - l.level) * Math.min(1, dt * 16);
        l._clickPlayed = false;
      } else {
        if (l.level > 0.06 && !l._clickPlayed) {
          l._clickPlayed = true;
          if (Math.hypot(l.pos.x - pPos.x, l.pos.y - pPos.y, l.pos.z - pPos.z) < 13) {
            this.ctx.audio && this.ctx.audio.relayClick(l.pos, false);
          }
        }
        l.level += (0 - l.level) * Math.min(1, dt * 22);
        if (l.level < 0.004) l.level = 0;
      }
    }

    // Update bulb instance colors & halo colors (l.level already incorporates life decay & fade -> never double-multiply decayB)
    const cTmp = new THREE.Color(), colTmp = new THREE.Color();
    this.bulbLamps.forEach((l, i) => {
      const glow = l.level;
      if (glow < 0.01) {
        cTmp.setRGB(0.012, 0.014, 0.017);
      } else if (l.finaleRed) {
        cTmp.setRGB(4.2 * glow, 0.24 * glow, 0.12 * glow);
      } else if (l.kind === 'sound') {
        // Aged sound lamps shift warmer/dingier (yellow-orange) so cross-clap decay is perceptible too
        const ageK = Math.min(0.8, (1 - decayB) * 0.95);
        colTmp.copy(l.baseColor).lerp(warmShift, ageK);
        const hdr = 2.6 * glow;
        cTmp.setRGB(colTmp.r * hdr + glow * 0.22, colTmp.g * hdr + glow * 0.16, colTmp.b * hdr + glow * 0.08);
      } else {
        const hdr = 2.6 * glow;
        cTmp.setRGB(l.baseColor.r * hdr + glow * 0.25, l.baseColor.g * hdr + glow * 0.18, l.baseColor.b * hdr + glow * 0.1);
      }
      this.bulbInst.setColorAt(i, cTmp);
      l._curColR = cTmp.r; l._curColG = cTmp.g; l._curColB = cTmp.b;
    });
    if (this.bulbInst.instanceColor) this.bulbInst.instanceColor.needsUpdate = true;

    for (let i = 0; i < this.ctx.lamps.length; i++) {
      const l = this.ctx.lamps[i];
      if (l.finaleRed) {
        const haloK = 0.28 * l.level;
        this.haloCol[i * 3] = 1.0 * haloK;
        this.haloCol[i * 3 + 1] = 0.07 * haloK;
        this.haloCol[i * 3 + 2] = 0.04 * haloK;
      } else {
        const haloK = 0.2 * l.level;
        // Use light source color (not bulb HDR basic color) for soft halo, tinted by aging for sound lamps
        if (l.kind === 'sound') colTmp.copy(l.baseColor).lerp(warmShift, Math.min(0.8, (1 - decayB) * 0.95));
        else colTmp.copy(l.baseColor);
        this.haloCol[i * 3] = colTmp.r * haloK;
        this.haloCol[i * 3 + 1] = colTmp.g * haloK;
        this.haloCol[i * 3 + 2] = colTmp.b * haloK;
      }
    }
    this.haloColAttr.needsUpdate = true;
  }

  _assignLights(dt) {
    const camP = this.camera.position;
    const cands = [];
    for (const l of this.ctx.lamps) {
      // Only lit sound-activated lamps and lit persistent room lamps share the fixed light pool
      if ((l.kind !== 'sound' && l.kind !== 'room') || l.level < 0.03) continue;
      const dx = l.pos.x - camP.x, dy = l.pos.y - camP.y, dz = l.pos.z - camP.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      const maxD = l.zone === 'exterior' ? 40 : 20;
      if (d2 > maxD * maxD) continue;
      // score approximates how strongly lamp illuminates camera surroundings (penalize lights behind walls via zone hint)
      let score = (l.baseIntensity * l.level) / Math.max(1.5, d2 * 0.35);
      if (l.finaleRed) score *= 3.0;
      cands.push({ l, score, d2 });
    }
    cands.sort((a, b) => b.score - a.score);

    // Spot pool takes top spotEligible ceiling lamps (only within 16m so shadows are crisp & relevant)
    const used = new Set();
    for (const slot of this.spotPool) {
      // keep current if still good candidate
      if (slot.lamp) {
        const found = cands.find(c => c.l === slot.lamp && c.l.spotEligible && c.d2 < 17 * 17);
        if (found) used.add(slot.lamp);
        else slot.lamp = null;
      }
    }
    for (const slot of this.spotPool) {
      if (!slot.lamp) {
        const next = cands.find(c => c.l.spotEligible && !used.has(c.l) && c.d2 < 16 * 16);
        if (next) { slot.lamp = next.l; slot.fade = 0; used.add(next.l); }
      }
    }
    for (const slot of this.spotPool) {
      const s = slot.light;
      if (slot.lamp) {
        slot.fade = Math.min(1, slot.fade + dt * 8);
        const l = slot.lamp;
        s.position.set(l.pos.x, l.pos.y - 0.04, l.pos.z);
        s.target.position.set(l.pos.x, l.pos.y - 3.2, l.pos.z);
        if (l.finaleRed) s.color.setRGB(1.0, 0.08, 0.05); else s.color.copy(l.color);
        s.intensity = l.baseIntensity * 9.0 * l.level * slot.fade;
        s.distance = Math.max(8, l.distance);
        s.shadow.needsUpdate = this.enableSpotShadows;
      } else {
        s.intensity = 0;
        s.shadow.needsUpdate = false;
      }
    }

    // Point light pool (hysteresis via keep existing in top 16)
    const spotSet = new Set(this.spotPool.map(s => s.lamp).filter(Boolean));
    const pointUsed = new Set();
    const keepTop = new Set(cands.slice(0, 16).map(c => c.l));
    for (const slot of this.pointPool) {
      if (slot.lamp && (!keepTop.has(slot.lamp) || slot.lamp.level < 0.02)) {
        slot.lamp = null;
      }
      if (slot.lamp) pointUsed.add(slot.lamp);
    }
    for (const slot of this.pointPool) {
      if (!slot.lamp) {
        const next = cands.find(c => !pointUsed.has(c.l) && c.l.level >= 0.03);
        if (next) { slot.lamp = next.l; slot.fade = 0; pointUsed.add(next.l); }
      }
    }
    for (const slot of this.pointPool) {
      const p = slot.light;
      if (slot.lamp) {
        slot.fade = Math.min(1, slot.fade + dt * 10);
        const l = slot.lamp;
        p.position.copy(l.pos);
        if (l.finaleRed) p.color.setRGB(1.0, 0.08, 0.05); else p.color.copy(l.color);
        // if same lamp also has downward shadow spot, point acts as soft omni bounce fill
        const fill = spotSet.has(l) ? 0.32 : 1.0;
        const scale = 8.5;
        p.intensity = l.baseIntensity * scale * l.level * slot.fade * fill;
        p.distance = l.distance;
      } else {
        p.intensity = 0;
      }
    }
  }

  _updateSplashes(dt, indoorFactor) {
    const camP = this.camera.position;
    const posA = this.splashGeo.attributes.position.array;
    const alA = this.splashGeo.attributes.aAlpha.array;
    // spawn new splashes on ground / roof / balcony around player
    const N = this.splashData.length;
    const spawnPerFrame = Math.min(40, Math.ceil(dt * 2100));
    for (let s = 0; s < spawnPerFrame; s++) {
      const sp = this.splashData[this.splashIdx];
      this.splashIdx = (this.splashIdx + 1) % N;
      const x = camP.x + rr(-13, 13), z = camP.z + rr(-13, 13);
      let y = -0.44;
      // roof splashes when near roof level or viewing roof
      if (camP.y > 17.2) y = 18.01;
      // skip inside expanded building interior (open-air balconies outside Z=6 and roof allowed)
      if (Math.abs(x) < 26.95 && z > -10.45 && z < 5.95 && y < 17.85) continue;
      if (y !== 18.01 && z > 5.95 && z < 7.5) {
        const bal = (this.ctx.balconies || []).find(b => x >= b.minX && x <= b.maxX && Math.abs(camP.y - b.y) < 3.2);
        if (bal) y = bal.y + 0.01; else y = -0.44;
      }
      if (Math.abs(x) < 2.5 && z > 6.05 && z < 8.4 && y < 2.85) continue;
      sp.x = x; sp.y = y + 0.012; sp.z = z;
      sp.age = 0; sp.life = rr(0.16, 0.3); sp.vy = rr(0.6, 1.5);
    }

    for (let i = 0; i < N; i++) {
      const sp = this.splashData[i];
      sp.age += dt;
      if (sp.age >= sp.life) {
        posA[i * 3 + 1] = -100;
        alA[i] = 0;
      } else {
        const t = sp.age / sp.life;
        sp.y += sp.vy * dt * (1 - t * 1.6);
        posA[i * 3] = sp.x; posA[i * 3 + 1] = sp.y; posA[i * 3 + 2] = sp.z;
        alA[i] = (1 - t) * 0.55;
      }
    }
    this.splashGeo.attributes.position.needsUpdate = true;
    this.splashGeo.attributes.aAlpha.needsUpdate = true;
  }

  _updateMotes(dt, indoorFactor) {
    this.motes.material.opacity = Math.min(0.32, this._lightVis * 0.25);
    const t = this.time;
    const cam = this.camera.position;
    const arr = this.motes.geometry.attributes.position.array;
    const s = this.moteSeeds;
    const B = 11; // wrap box size 11m
    for (let i = 0; i < s.length / 3; i++) {
      const bx = (s[i * 3] * 0.13 + Math.sin(t * 0.11 + s[i * 3 + 1]) * 0.6) % B;
      const by = (s[i * 3 + 1] * 0.07 - t * 0.018) % 6;
      const bz = (s[i * 3 + 2] * 0.11 + Math.cos(t * 0.09 + s[i * 3]) * 0.6) % B;
      arr[i * 3] = cam.x + bx - B * 0.5 + (bx < -B * 0.5 ? B : (bx > B * 0.5 ? -B : 0));
      arr[i * 3 + 1] = cam.y + ((by % 6 + 6) % 6) - 3;
      arr[i * 3 + 2] = cam.z + bz - B * 0.5 + (bz < -B * 0.5 ? B : (bz > B * 0.5 ? -B : 0));
    }
    this.motes.geometry.attributes.position.needsUpdate = true;
  }

  _updateDrips(dt) {
    const camP = this.camera.position;
    const dummy = this.dummy;
    const active = [];
    const pPos = this.ctx.playerPos || camP;

    for (const st of this.dripStates) {
      const s = st.src;
      const dx = s.pos[0] - camP.x, dy = s.pos[1] - camP.y, dz = s.pos[2] - camP.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 28 * 28) continue; // only simulate drips near player/camera

      st.timer -= dt;
      if (st.timer <= 0) {
        st.timer = (1 / Math.max(0.05, s.rate)) * rr(0.65, 1.35);
        if (st.drops.length < 6 && active.length < 130) {
          st.drops.push({ x: s.pos[0] + rr(-0.008, 0.008), y: s.pos[1], z: s.pos[2] + rr(-0.008, 0.008), vy: 0, targetY: s.splashY !== null && s.splashY !== undefined ? s.splashY : -0.44 });
        }
      }
      for (let i = st.drops.length - 1; i >= 0; i--) {
        const d = st.drops[i];
        d.vy += 9.8 * dt;
        d.y -= d.vy * dt;
        if (d.y <= d.targetY) {
          // impact -> sound (if near player) & ripple ring
          const distP = Math.hypot(d.x - pPos.x, d.targetY - pPos.y, d.z - pPos.z);
          if (this.ctx.audio && distP < 23 && Math.random() < 0.85) {
            const vol = Math.max(0.15, 1 - distP / 24);
            this.ctx.audio.drip([d.x, d.targetY, d.z], s.basin ? 'basin' : (s.type === 'downspout' || s.type === 'canopy' ? 'canopy' : s.type), vol);
          }
          this._spawnRipple(d.x, d.targetY + 0.004, d.z, s.basin ? 0.11 : 0.16);
          st.drops.splice(i, 1);
        } else {
          active.push(d);
        }
      }
    }

    for (let i = 0; i < this.dropInst.count; i++) {
      if (i < active.length) {
        const d = active[i];
        dummy.position.set(d.x, d.y, d.z);
        dummy.scale.set(1, Math.min(4.5, 1.8 + d.vy * 0.4), 1);
      } else {
        dummy.position.set(0, -100, 0);
        dummy.scale.setScalar(0.001);
      }
      dummy.updateMatrix();
      this.dropInst.setMatrixAt(i, dummy.matrix);
    }
    this.dropInst.instanceMatrix.needsUpdate = true;

    // update ripple rings
    const cTmp = new THREE.Color();
    for (let i = 0; i < this.ripples.length; i++) {
      const r = this.ripples[i];
      if (r.active) {
        r.age += dt;
        const t = r.age / r.life;
        if (t >= 1) { r.active = false; }
      }
      if (!r.active) {
        dummy.position.set(0, -100, 0); dummy.scale.setScalar(0.001);
        this.rippleInst.setColorAt(i, cTmp.setRGB(0, 0, 0));
      } else {
        const t = r.age / r.life;
        const rad = 0.015 + r.maxR * Math.sqrt(t);
        dummy.position.set(r.x, r.y, r.z);
        dummy.scale.set(rad, 1, rad);
        const k = (1 - t) * 0.42;
        this.rippleInst.setColorAt(i, cTmp.setRGB(k, k * 1.1, k * 1.2));
      }
      dummy.updateMatrix();
      this.rippleInst.setMatrixAt(i, dummy.matrix);
    }
    this.rippleInst.instanceMatrix.needsUpdate = true;
    if (this.rippleInst.instanceColor) this.rippleInst.instanceColor.needsUpdate = true;
  }

  _spawnRipple(x, y, z, maxR) {
    const r = this.ripples[this.rippleIdx];
    this.rippleIdx = (this.rippleIdx + 1) % this.ripples.length;
    r.active = true; r.x = x; r.y = y; r.z = z; r.age = 0; r.life = 0.48; r.maxR = maxR;
  }

  _updateSteam(dt) {
    const t = this.time;
    for (const s of this.steamSprites) {
      s.off = (s.off + dt * 0.12) % 1;
      const f = s.off;
      s.sp.position.set(s.v.x + Math.sin(t * 0.4 + f * 9) * 0.25, s.v.y + f * 2.4, s.v.z + Math.cos(t * 0.3 + f * 7) * 0.2);
      const sc = 0.8 + f * 2.4;
      s.sp.scale.set(sc, sc, 1);
      s.sp.material.opacity = Math.sin(f * Math.PI) * 0.05 * Math.min(1, this._lightVis || 0);
    }
  }

  _updateTVScreens(dt) {
    this.tvAcc = (this.tvAcc || 0) + dt;
    if (this.tvAcc < 0.085) return;
    this.tvAcc = 0;
    const ctx = this.ctx;
    if (!this.tvCanvases) {
      this.tvCanvases = ctx.tvScreens.map((tvs, idx) => {
        const c = document.createElement('canvas'); c.width = 96; c.height = 72;
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tvs.screen.material.map = tex;
        tvs.screen.material.needsUpdate = true;
        return { c, ctx: c.getContext('2d'), tex, tvs };
      });
    }
    for (const tc of this.tvCanvases) {
      const x = tc.ctx, w = tc.c.width, h = tc.c.height;
      const t = this.time;
      // Late-night TV: deep blue drama glow with two silhouettes, rolling static noise, bottom subtitle bar
      const bright = 0.5 + 0.3 * Math.sin(t * 1.7 + tc.tvs.seed);
      x.fillStyle = `rgb(${Math.round(40 + bright * 60)},${Math.round(68 + bright * 75)},${Math.round(110 + bright * 90)})`;
      x.fillRect(0, 0, w, h);
      // bright window/lamp rectangle in scene
      x.fillStyle = `rgba(210,228,255,${0.35 + bright * 0.3})`;
      x.fillRect(52, 8, 34, 44);
      // two human silhouette figures
      x.fillStyle = 'rgba(16,22,38,0.85)';
      x.beginPath(); x.arc(26 + Math.sin(t * 0.8) * 3, 28, 7, 0, Math.PI * 2); x.fill();
      x.fillRect(17 + Math.sin(t * 0.8) * 3, 34, 18, 30);
      x.beginPath(); x.arc(46 + Math.cos(t * 0.6) * 2, 31, 6.5, 0, Math.PI * 2); x.fill();
      x.fillRect(38 + Math.cos(t * 0.6) * 2, 37, 16, 28);
      // horizontal static scanline noise
      for (let i = 0; i < 38; i++) {
        const v = Math.random() * 255;
        x.fillStyle = `rgba(${v},${v + 10},255,${Math.random() * 0.16})`;
        x.fillRect(0, Math.random() * h, w, 1 + Math.random() * 2);
      }
      // subtitle bar flicker
      if (Math.sin(t * 2.3 + tc.tvs.seed) > -0.3) {
        x.fillStyle = 'rgba(235,242,255,0.85)';
        for (let b = 0; b < 8; b++) x.fillRect(20 + b * 7, h - 10, 5, 4);
      }
      // Non-emissive screen: use static texture set at build (no dynamic glow)
      tc.tvs.screen.material.color.setRGB(0.8, 0.86, 0.95);
    }
  }
}

function camPosSafe(c) { return c.position; }

