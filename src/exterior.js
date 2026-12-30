import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { addWallDecal, addWallLining } from './builder.js';
import { addWallPlate, addBicycle, addACUnit, addStool } from './props.js';
import { makeRng } from './constants3.js';
import { rr, ri, pick, rand } from './textures.js';

export function buildExteriorEnvironment(ctx) {
  buildGroundAndPuddles(ctx);
  buildEntranceCanopyAndSteps(ctx);
  buildCourtyardDetails(ctx);
  buildStreet(ctx);
  buildDistantCity(ctx);
}

// ---- Wet asphalt/concrete ground + true planar-reflection puddles with rain ripple distortion ----
function buildGroundAndPuddles(ctx) {
  const B = ctx.batch, W = ctx.world;

  // Procedural wet asphalt canvas (albedo + roughness + bump)
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024;
  const x = c.getContext('2d');
  x.fillStyle = '#41403b'; x.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 240; i++) {
    const gx = rand() * 1024, gy = rand() * 1024, r = rr(20, 130);
    const g = x.createRadialGradient(gx, gy, 0, gx, gy, r);
    const dark = rand() < 0.6;
    g.addColorStop(0, dark ? 'rgba(12,15,17,0.28)' : 'rgba(64,68,68,0.16)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.fillRect(gx - r, gy - r, r * 2, r * 2);
  }
  // cracks & patched seams
  x.strokeStyle = 'rgba(10,12,14,0.55)';
  for (let i = 0; i < 40; i++) {
    x.lineWidth = rr(1, 2.5); x.beginPath();
    let px = rand() * 1024, py = rand() * 1024;
    x.moveTo(px, py);
    for (let s = 0; s < 20; s++) { px += rr(-18, 18); py += rr(-18, 18); x.lineTo(px, py); }
    x.stroke();
  }
  // concrete slab grid lines partially worn
  x.strokeStyle = 'rgba(16,18,20,0.42)'; x.lineWidth = 3;
  for (let i = 0; i <= 1024; i += 256) {
    x.beginPath(); x.moveTo(i, 0); x.lineTo(i, 1024); x.stroke();
    x.beginPath(); x.moveTo(0, i); x.lineTo(1024, i); x.stroke();
  }
  for (let i = 0; i < 30000; i++) {
    x.fillStyle = rand() < 0.5 ? 'rgba(0,0,0,0.2)' : 'rgba(120,125,125,0.12)';
    x.fillRect(rand() * 1024, rand() * 1024, rr(1, 2.5), rr(1, 2.5));
  }
  const gt = new THREE.CanvasTexture(c);
  gt.wrapS = gt.wrapT = THREE.RepeatWrapping;
  gt.repeat.set(24, 24);
  gt.colorSpace = THREE.SRGBColorSpace;
  gt.anisotropy = 8;

  const groundMat = new THREE.MeshStandardMaterial({
    map: gt, bumpMap: gt, bumpScale: 0.015, roughness: 0.34, metalness: 0.14
  });
  const groundGeo = new THREE.PlaneGeometry(150, 150);
  groundGeo.rotateX(-Math.PI / 2);
  groundGeo.translate(0, -0.452, 0);
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  ctx.scene.add(ground);
  // Walkable outdoor ground everywhere outside building footprint (building floor slabs override higher y)
  W.addFloor(-75, 75, -0.45, -75, 75, 'wet');

  // Planar Reflector puddles layer with procedural puddle mask + animated rain ripples
  const puddleShader = {
    name: 'PuddleReflector',
    uniforms: {
      color: { value: new THREE.Color(0x7f8a92) },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      uTime: { value: 0 },
      uLightning: { value: 0 }
    },
    vertexShader: /* glsl */`
      uniform mat4 textureMatrix;
      varying vec4 vUv;
      varying vec3 vWorld;
      #include <common>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vUv = textureMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */`
      uniform vec3 color;
      uniform sampler2D tDiffuse;
      uniform float uTime;
      uniform float uLightning;
      varying vec4 vUv;
      varying vec3 vWorld;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(17.1, 9.2); a *= 0.5; }
        return v;
      }
      // expanding raindrop rings normal perturbation
      vec2 ripple(vec2 p, float t) {
        vec2 total = vec2(0.0);
        for (int layer = 0; layer < 3; layer++) {
          float sc = 1.6 + float(layer) * 1.1;
          vec2 q = p * sc + float(layer) * vec2(13.7, 7.3);
          vec2 cell = floor(q);
          vec2 f = fract(q) - 0.5;
          float h = hash(cell + float(layer) * 31.0);
          vec2 jitter = vec2(hash(cell + 1.7), hash(cell + 9.2)) * 0.5 - 0.25;
          vec2 d = f - jitter;
          float r = length(d);
          float phase = fract(t * (0.85 + h * 0.5) + h * 13.0);
          float radius = phase * 0.48;
          // pow(negative, 2.0) is undefined in GLSL. Fade before cell edges.
          float offset = (r - radius * .52) * 39.;
          float ring = exp(-offset * offset) * (1. - phase) * sin(offset * 2.8);
          total += (d / max(r, 0.001)) * ring * 0.55;
        }
        return total;
      }

      void main() {
        vec2 p = vWorld.xz;
        float n = fbm(p * 0.42);
        // Concentrate puddles along low drainage & courtyard front, general pools elsewhere
        float grit = noise(p * 32.) * .08 + noise(p * 7.2) * .09;
        float path = 1. - smoothstep(.8, 2.4, abs(p.x));
        float mask = smoothstep(.445, .645, n + grit + .095 * path);
        if (mask < 0.01) discard;

        vec2 rip = ripple(p, uTime);
        vec4 uvp = vUv;
        vec2 warp = vec2(grit - .085, (noise(p * 14.2) - .5) * .31);
        uvp.xy += (rip * .026 + warp * .048) * uvp.w;
        vec3 refl = texture2DProj(tDiffuse, uvp).rgb;

        vec3 viewDir = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - clamp(viewDir.y, 0.0, 1.0), 2.2);
        float strength = mix(.21, .89, fres);

        vec3 deepWater = vec3(.004,.005,.006) * (.52 + 5. * grit);
        vec3 col = mix(deepWater, refl * vec3(0.88, 0.94, 1.0), strength);
        // subtle ripple highlight glints
        col += (refl * .52 + vec3(.007,.009,.013) * (1. + uLightning * 5.)) * length(rip);

        gl_FragColor = vec4(col, mask * 0.95);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  };

  const reflector = new Reflector(new THREE.PlaneGeometry(120, 120), {
    clipBias: 0.003,
    textureWidth: 768,
    textureHeight: 768,
    color: 0x8899aa,
    shader: puddleShader
  });
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.set(0, -0.443, 6);
  reflector.material.transparent = true;
  reflector.material.depthWrite = false;
  reflector.renderOrder = 1;
  ctx.scene.add(reflector);
  ctx.puddleReflector = reflector;
}

function buildEntranceCanopyAndSteps(ctx) {
  const B = ctx.batch, W = ctx.world;

  // Threshold platform outside unit gate (Z 6.15..6.6, top y = 0)
  B.addBox('concrete', 0, -0.07, 6.38, 2.6, 0.15, 0.46);
  W.addFloor(-1.3, 1.3, 0.005, 6.1, 6.61, 'wet');
  // Two intermediate steps down to courtyard (-0.15, -0.30) then ground (-0.45)
  const steps = [[6.61, 7.11, -0.15], [7.11, 7.61, -0.30]];
  for (const [z0, z1, top] of steps) {
    B.addBox('concreteWet', 0, (top - 0.45) / 2, (z0 + z1) / 2, 2.6, top + 0.45, z1 - z0, { uvScale: 0.6 });
    W.addFloor(-1.3, 1.3, top, z0, z1, 'wet');
  }
  // Side cheek curbs & handrail on steps
  for (const sx of [-1.36, 1.36]) {
    B.addBox('concrete', sx, -0.12, 6.85, 0.14, 0.66, 1.55);
    W.addCollider(sx - 0.08, sx + 0.08, -0.45, 0.4, 6.05, 7.65, 'stepcurb');
  }
  // Iron handrail on right side of steps
  B.addTube('rust', [1.36, 0.85, 6.2], [1.36, 0.35, 7.55], 0.024, 8);
  B.addTube('rust', [1.36, -0.1, 6.25], [1.36, 0.85, 6.2], 0.02, 6);
  B.addTube('rust', [1.36, -0.35, 7.5], [1.36, 0.35, 7.55], 0.02, 6);

  // The structural canopy and collider are built together in apartments3.
  // Attach the trim and fixtures to that slab, not a second floating roof.
  B.addBox('concreteWet', 0, 2.91, 8.37, 5.21, .27, .12);
  B.addTube('ironDark', [0, 2.4, 7.15], [0, 2.9, 7.15], .009, 6);
  B.addCyl('porcelain', 0, 2.88, 7.15, .065, .052, .04, 10);
  // Diagonal rusty steel brackets holding canopy
  for (const bx of [-1.65, 1.65]) {
    B.addTube('rust', [bx, 1.85, 6.16], [bx, 2.88, 8.13], 0.026, 8);
    B.addBox('rust', bx, 2.88, 7.15, 0.05, 0.04, 1.9);
  }
  // Water stain & peeling paint under canopy on facade above door
  addWallDecal(B, ctx.decalMats.stain, { axis: 'z', coord: 6.15, dir: 1 }, -1.2, 2.65, 1.4, 0.5);

  // Caged sound-activated lamp under entrance canopy
  ctx.porchLamp = ctx.addLamp({
    pos: [0, 2.34, 7.15], color: 0xffbf84, intensity: 1.12, distance: 11,
    kind: 'sound', zone: 'exterior', bulb: true, cage: true, noCeilingCord: true
  });

  // Dripping line along canopy front lip (water curtain dripping off metal/concrete edge into puddle!)
  for (let i = 0; i < 9; i++) {
    const dx = -1.85 + i * 0.46;
    ctx.dripSources.push({ pos: [dx, 2.77, 8.42], rate: rr(2.5, 5.5), splashY: -0.44, type: 'canopy' });
  }
  ctx.puddlePatchFn && ctx.puddlePatchFn(0, -0.438, 8.3, 3.4, 1.5, 5.1);

  // Faded building name plate on canopy fascia ("安居里 12 栋")
  const sc = document.createElement('canvas'); sc.width = 512; sc.height = 96;
  const sx = sc.getContext('2d');
  sx.fillStyle = '#243c4a'; sx.fillRect(0, 0, 512, 96);
  sx.strokeStyle = '#b8b09a'; sx.lineWidth = 4; sx.strokeRect(5, 5, 502, 86);
  sx.fillStyle = '#d5cdb6'; sx.font = 'bold 52px "SimHei", "Microsoft YaHei", sans-serif';
  sx.textAlign = 'center'; sx.textBaseline = 'middle';
  sx.fillText('安 居 里  12  栋', 256, 50);
  for (let i = 0; i < 40; i++) {
    sx.fillStyle = 'rgba(30,24,18,0.35)';
    sx.fillRect(rand() * 512, rand() * 96, rr(2, 18), rr(1, 6));
  }
  const st = new THREE.CanvasTexture(sc); st.colorSpace = THREE.SRGBColorSpace;
  addWallPlate(ctx, st, 'x', 8.43, 1, 0, 2.91, 1.65, 0.31, { offset: 0.01 });
}

function buildCourtyardDetails(ctx) {
  const B = ctx.batch, W = ctx.world;

  // Storm drainage channel along front of building at Z = 8.0 — flooded below puddle mirror so water reflects seamlessly over it
  B.addBox('concrete', 0, -0.49, 8.05, 23.5, 0.06, 0.42);
  B.addBox('waterSurface', 0, -0.452, 8.05, 23.2, 0.01, 0.3);
  for (let x = -11.4; x <= 11.4; x += 0.32) {
    B.addBox('rust', x, -0.45, 8.05, 0.025, 0.012, 0.4);
  }
  B.addBox('rust', 0, -0.45, 7.86, 23.2, 0.012, 0.03);
  B.addBox('rust', 0, -0.45, 8.24, 23.2, 0.012, 0.03);

  // Concrete path from entrance steps to courtyard gate (top at -0.448, below puddle plane so puddles pool cleanly over slabs)
  for (let z = 8.3; z < 25.5; z += 1.5) {
    B.addBox('curb', 0, -0.452, z, 3.4, 0.008, 1.44, { uvScale: 0.5 });
  }

  // Street lamps (昏黄路灯): courtyard & north alley
  const lampPositions = [
    { x: -6.2, z: 13.5, armAngle: 0.4 },
    { x: 8.8, z: 17.2, armAngle: Math.PI - 0.5 },
    { x: -15.5, z: -13.0, armAngle: 0.8 }
  ];
  ctx.streetLightCones = [];
  for (let i = 0; i < lampPositions.length; i++) {
    addStreetLamp(ctx, lampPositions[i].x, lampPositions[i].z, lampPositions[i].armAngle, i === 1 ? 'flicker' : 'street');
  }

  // Rain-soaked courtyard trees (梧桐/老槐树) with tree pits
  const treeSpecs = [[-14.5, 10.5, 1.0], [14.2, 12.2, 1.15], [-18.5, 20.5, 0.9], [17.5, 21.5, 1.05], [-16.5, -14.5, 1.1], [16.0, -12.0, 0.95]];
  for (const [tx, tz, sc] of treeSpecs) addWetTree(ctx, tx, tz, sc);

  // Utility poles (水泥电线杆) & dense catenary spaghetti wires to building facades
  const poles = [[-16.5, 23.0], [16.5, 23.5], [-25.2, -12.8]];
  for (const [px, pz] of poles) {
    B.addCyl('concrete', px, -0.45 + 4.5, pz, 0.1, 0.16, 9.4, 12);
    // crossarms
    for (const cy of [7.8, 8.6]) {
      B.addBox('rust', px, cy, pz, 1.8, 0.08, 0.08);
      for (const ox of [-0.75, 0, 0.75]) B.addCyl('porcelain', px + ox, cy + 0.1, pz, 0.035, 0.045, 0.12, 8);
    }
    // junction box + bundled loops of black cable on pole
    B.addBox('ironDark', px + 0.16, 3.4, pz, 0.22, 0.38, 0.18);
    for (let l = 0; l < 4; l++) B.addCyl('plasticBlack', px, 5.2 + l * 0.09, pz, 0.2, 0.2, 0.025, 12, { openEnded: true });
    W.addCollider(px - 0.2, px + 0.2, -0.45, 9.0, pz - 0.2, pz + 0.2, 'pole');
  }
  // Catenary overhead wires between poles and building south/north facades
  const wireRuns = [
    [[-16.5, 8.6, 23.0], [-9.5, 12.5, 6.2]],
    [[-16.5, 8.5, 23.0], [-4.0, 10.8, 6.2]],
    [[-16.5, 7.8, 23.0], [0.8, 9.2, 6.2]],
    [[16.5, 8.6, 23.5], [9.2, 13.2, 6.2]],
    [[16.5, 8.6, 23.5], [3.5, 11.4, 6.2]],
    [[16.5, 7.8, 23.5], [-2.0, 8.4, 6.2]],
    [[-16.5, 8.6, 23.0], [16.5, 8.6, 23.5]],
    [[-16.5, 7.8, 23.0], [16.5, 7.8, 23.5]],
    [[-25.2, 8.6, -12.8], [-15.5, 10.5, -10.68]],
    [[-25.2, 7.8, -12.8], [-8.0, 8.2, -10.68]]
  ];
  for (const [a, b] of wireRuns) addSaggingWire(ctx, a, b, rr(0.5, 1.35), 0.014);
  // Messy wires tacked diagonally across facade between floors & AC units (杂乱外挂电线)
  for (let i = 0; i < 18; i++) {
    const north = i % 2 !== 0;
    const zFace = north ? -10.68 : 6.19;
    let x0 = rr(-24, 23);
    // Keep loose wiring off the unit entrance and the recessed stairwell.
    if (Math.abs(x0) < 6.5) x0 += x0 < 0 ? -6.5 : 6.5;
    const dirX = x0 < 0 ? 1 : -1; // stay on same wing away from core
    const x1 = x0 + dirX * rr(1.5, 4.0);
    const y0 = rr(1.5, 16.5), y1 = y0 + rr(-1.8, 1.8);
    addSaggingWire(ctx, [x0, y0, zFace], [x1, y1, zFace], rr(0.08, 0.35), 0.009);
  }

  // Trash bins (绿色铁皮垃圾桶) & glossy black garbage bags (黑色垃圾袋)
  for (const [gx, gz] of [[-4.4, 11.2], [-5.3, 11.5], [11.8, 10.8], [8.6, -9.5]]) {
    B.addCyl('plasticGreen', gx, -0.45 + 0.44, gz, 0.34, 0.3, 0.88, 14); // center at ground + h/2 so bin sits ON ground
    B.addCyl('ironDark', gx, -0.44, gz, 0.31, 0.31, 0.03, 14);
    B.addCyl('plasticGreen', gx + 0.4, -0.2, gz + 0.2, 0.35, 0.35, 0.04, 14, { rz: 0.9 });
    W.addCollider(gx - 0.36, gx + 0.36, -0.45, 0.46, gz - 0.36, gz + 0.36, 'bin');
    // overflowing bags next to bin
    for (let b = 0; b < 4; b++) addGarbageBag(ctx, gx + rr(-0.9, 0.9), -0.45, gz + rr(0.4, 1.2), rr(0.24, 0.36));
  }

  // Notice board (社区宣传栏) on courtyard lawn edge
  const nbX = 5.2, nbZ = 11.8;
  for (const ox of [-1.1, 1.1]) B.addTube('ironGreen', [nbX + ox, -0.45, nbZ], [nbX + ox, 2.35, nbZ], 0.045, 8);
  B.addBox('ironGreen', nbX, 1.55, nbZ, 2.5, 1.3, 0.08);
  B.addBox('glass', nbX, 1.55, nbZ + 0.048, 2.3, 1.1, 0.01);
  B.addBox('rust', nbX, 2.28, nbZ, 2.75, 0.08, 0.5); // little tin roof over board
  // notices inside board
  for (let n = 0; n < 6; n++) {
    B.addBox('curtain', nbX - 0.9 + n * 0.36, 1.55 + rr(-0.12, 0.12), nbZ + 0.042, 0.28, 0.4, 0.005, { rz: rr(-0.05, 0.05) });
  }
  addWallPlate(ctx, ctx.noticeMat, 'x', nbZ + 0.05, 1, nbX - 0.6, 1.55, 0.36, 0.5, { offset: 0.004 });
  W.addCollider(nbX - 1.3, nbX + 1.3, -0.45, 2.4, nbZ - 0.15, nbZ + 0.15, 'board');

  // Parked bicycles & rain-poncho covered electric bikes in courtyard
  addBicycle(ctx, -8.6, -0.45, 7.3, 1.4, false);
  addBicycle(ctx, -9.3, -0.45, 7.6, 1.62, false);
  addBicycle(ctx, 10.2, -0.45, 8.8, -1.3, true); // under rain cover (clear of walls & balconies)
  addBicycle(ctx, 3.2, -0.45, 6.95, 1.55, false);

  // Scattered fallen wet leaves & broken bricks submerged just below puddle mirror plane (no floating red blocks)
  for (let i = 0; i < 260; i++) {
    const lx = rr(-26, 26), lz = rr(-18, 25);
    B.addBox(pick(['cardboard', 'woodMid', 'curtain']), lx, -0.4485, lz, rr(0.05, 0.11), 0.003, rr(0.03, 0.06), { ry: rand() * 3, uvScale: 2 });
  }
  for (let i = 0; i < 18; i++) {
    // tuck broken bricks close to base wall or curb edges (outside main puddle pools)
    const bx = pick([rr(-10.5, -8.5), rr(8.5, 10.5)]);
    B.addBox('brick', bx, -0.455, rr(7.7, 9.2), 0.21, 0.05, 0.11, { ry: rand() * 3 });
  }

  // Courtyard perimeter brick wall with iron railings & open gate to street at Z = 26
  buildCourtyardWalls(ctx);
}

function addStreetLamp(ctx, x, z, armAngle, kind) {
  const B = ctx.batch, W = ctx.world;
  const h = 5.4;
  // cast iron pole & base
  B.addCyl('ironDark', x, -0.45 + 0.35, z, 0.11, 0.16, 0.7, 12);
  B.addCyl('ironDark', x, -0.45 + (h + 0.7) / 2, z, 0.065, 0.1, h - 0.7, 12);
  W.addCollider(x - 0.15, x + 0.15, -0.45, h, z - 0.15, z + 0.15, 'lampPole');

  // curved swan-neck arm reaching over path
  const dx = Math.cos(armAngle), dz = Math.sin(armAngle);
  const p0 = [x, h - 0.1, z], p1 = [x + dx * 0.7, h + 0.28, z + dz * 0.7], p2 = [x + dx * 1.35, h + 0.18, z + dz * 1.35];
  B.addTube('ironDark', p0, p1, 0.04, 8);
  B.addTube('ironDark', p1, p2, 0.035, 8);
  // conical shade (灯罩)
  const lx = p2[0], lz = p2[2], ly = p2[1] - 0.08;
  B.addCyl('ironDark', lx, ly, lz, 0.28, 0.08, 0.2, 16);
  // Unlit dark sodium lamp bulb (no light emission per strict 3-source rule)
  B.addGeometry('plasticBlack', new THREE.SphereGeometry(0.065, 8, 6).translate(lx, ly - 0.11, lz));
}

function addWetTree(ctx, x, z, s) {
  const B = ctx.batch, W = ctx.world;
  // square concrete tree pit curb (树池) with damp dark soil
  B.addBox('curb', x, -0.36, z - 1.05, 2.2, 0.18, 0.14);
  B.addBox('curb', x, -0.36, z + 1.05, 2.2, 0.18, 0.14);
  B.addBox('curb', x - 1.05, -0.36, z, 0.14, 0.18, 2.0);
  B.addBox('curb', x + 1.05, -0.36, z, 0.14, 0.18, 2.0);
  B.addBox('plasticBlack', x, -0.44, z, 1.96, 0.02, 1.96);

  const foliage = makeRng(Math.round(317 * x + z * 53));
  const blades = [];
  function branch(p0, dir, len, r0, depth) {
    const p1 = [p0[0] + dir[0] * len, p0[1] + dir[1] * len, p0[2] + dir[2] * len];
    const v1 = new THREE.Vector3(...p0), v2 = new THREE.Vector3(...p1);
    const mid = v1.clone().add(v2).multiplyScalar(0.5);
    const d = v2.clone().sub(v1);
    const l = d.length();
    const g = new THREE.CylinderGeometry(r0 * 0.72, r0, l, depth === 0 ? 9 : 6, 1, false);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    g.applyQuaternion(q);
    g.translate(mid.x, mid.y, mid.z);
    B.addGeometry('bark', g);

    if (depth >= 3) {
      // Tapered, drooping leaf sprays. Keep one shared geometry per tree and
      // use a private random stream so courtyard prop placement stays stable.
      for (let i = 0; i < 150; i++) {
        const a = foliage.range(0, Math.PI * 2);
        const u = Math.cos(a), v = Math.sin(a);
        const r = foliage.range(.08, 1.12) * s;
        const px = p1[0] + r * u, pz = p1[2] + r * v;
        const py = p1[1] + foliage.range(-.46,.6) - r * r * .33;
        const w = foliage.range(.045, .10), h = foliage.range(.04, .21);
        blades.push(px - u*w, py, pz - v*w, px - v*w, py + .02, pz + u*w,
          px + u*w*2., py - h, pz + v*w*2., px + v*w, py - .02, pz - u*w,
          px - u*w, py, pz - v*w, px + u*w*2., py - h, pz + v*w*2.);
      }
      // sparse wet leaves clinging to twigs
      for (let l = 0; l < 4; l++) {
        B.addBox('leaf', p1[0] + rr(-0.4, 0.4), p1[1] + rr(-0.3, 0.2), p1[2] + rr(-0.4, 0.4), rr(0.12, 0.24), 0.01, rr(0.06, 0.14), { ry: rand() * 3, rx: rr(-0.6, 0.6) });
      }
      return;
    }
    const kids = depth === 0 ? 4 : (depth === 1 ? 3 : 2);
    for (let k = 0; k < kids; k++) {
      const a = (k / kids) * Math.PI * 2 + rr(-0.5, 0.5) + depth;
      const spread = depth === 0 ? rr(0.55, 0.95) : rr(0.45, 0.85);
      const nd = [Math.cos(a) * spread, rr(0.65, 1.15), Math.sin(a) * spread];
      const nl = Math.hypot(...nd);
      branch(p1, [nd[0] / nl, nd[1] / nl, nd[2] / nl], len * rr(0.58, 0.76), r0 * 0.66, depth + 1);
    }
  }
  branch([x, -0.45, z], [rr(-0.06, 0.06), 1, rr(-0.06, 0.06)], 2.6 * s, 0.23 * s, 0);
  const crown = new THREE.BufferGeometry();
  crown.setAttribute('position', new THREE.Float32BufferAttribute(blades, 3));
  crown.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(blades.length / 3 * 2), 2));
  crown.computeVertexNormals();
  B.addGeometry('leaf', crown);
  W.addCollider(x - 0.24 * s, x + 0.24 * s, -0.45, 3.5, z - 0.24 * s, z + 0.24 * s, 'tree');
}

function addSaggingWire(ctx, a, b, sag, r) {
  const B = ctx.batch;
  const pts = [];
  const N = 10;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const y = a[1] + (b[1] - a[1]) * t - 4 * sag * t * (1 - t);
    pts.push([a[0] + (b[0] - a[0]) * t, y, a[2] + (b[2] - a[2]) * t]);
  }
  for (let i = 0; i < N; i++) B.addTube('plasticBlack', pts[i], pts[i + 1], r, 4);
}

function addGarbageBag(ctx, x, y, z, r) {
  const g = new THREE.IcosahedronGeometry(r, 1);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const s = rr(0.86, 1.14);
    pos.setXYZ(i, pos.getX(i) * s, pos.getY(i) * s * 0.78, pos.getZ(i) * s);
  }
  g.computeVertexNormals();
  g.translate(x, y + r * 0.72, z);
  ctx.batch.addGeometry('plasticBlack', g);
  // tied knot on top
  ctx.batch.addBox('plasticBlack', x, y + r * 1.45, z, 0.07, 0.05, 0.06, { ry: rand() });
  ctx.world.addCollider(x - r * 0.8, x + r * 0.8, y, y + r * 1.4, z - r * 0.8, z + r * 0.8, 'bag');
}

function buildCourtyardWalls(ctx) {
  const B = ctx.batch, W = ctx.world;
  // South boundary wall at Z = 26 separating courtyard from street, with gate opening X in [-2.2, 2.2]
  for (const [xa, xb] of [[-29, -2.2], [2.2, 29]]) {
    B.addBox('brick', (xa + xb) / 2, -0.45 + 0.45, 26, xb - xa, 0.9, 0.28);
    B.addBox('concrete', (xa + xb) / 2, 0.47, 26, xb - xa + 0.04, 0.06, 0.34);
    // iron fence bars above wall up to 2.1m
    B.addTube('rust', [xa, 2.1, 26], [xb, 2.1, 26], 0.022, 6);
    for (let x = xa + 0.15; x < xb; x += 0.15) B.addTube('rust', [x, 0.5, 26], [x, 2.1, 26], 0.009, 4);
    W.addCollider(xa, xb, -0.45, 2.4, 25.85, 26.15, 'fence');
  }
  // Brick gate pillars at X = +/-2.3 with small red lantern remnants / lamp
  for (const px of [-2.35, 2.35]) {
    B.addBox('brick', px, 0.85, 26, 0.55, 2.6, 0.55);
    B.addBox('concrete', px, 2.18, 26, 0.66, 0.08, 0.66);
    W.addCollider(px - 0.3, px + 0.3, -0.45, 2.3, 25.7, 26.3, 'pillar');
  }
  // Open iron gate leaves swung inward (welcoming walk-out to street)
  for (const s of [-1, 1]) {
    const hx = s * 2.08;
    // gate frame extending inward from hinge toward -Z (north into courtyard)
    const ex = hx - s * 0.6, ez = 26 - 1.95;
    B.addTube('rust', [hx, -0.35, 25.95], [hx, 1.95, 25.95], 0.022, 6);
    B.addTube('rust', [ex, -0.35, ez], [ex, 1.95, ez], 0.022, 6);
    B.addTube('rust', [hx, 1.95, 25.95], [ex, 1.95, ez], 0.022, 6);
    B.addTube('rust', [hx, -0.35, 25.95], [ex, -0.35, ez], 0.022, 6);
    for (let t = 0.15; t < 1; t += 0.14) {
      const gx = hx + (ex - hx) * t, gz = 25.95 + (ez - 25.95) * t;
      B.addTube('rust', [gx, -0.35, gz], [gx, 1.95, gz], 0.009, 4);
    }
    W.addCollider(Math.min(hx, ex) - 0.05, Math.max(hx, ex) + 0.05, -0.45, 2.0, Math.min(25.95, ez) - 0.05, 26.05, 'opengate');
  }

  // East, West & North outer boundary walls enclosing explorable courtyard + back alleys
  for (const wx of [-29, 29]) {
    B.addBox('brick', wx, 0.6, 4, 0.3, 2.1, 44);
    B.addBox('concrete', wx, 1.68, 4, 0.38, 0.06, 44.2);
    W.addCollider(wx - 0.2, wx + 0.2, -0.45, 2.2, -18, 26.2, 'outerwall');
  }
  B.addBox('brick', 0, 0.6, -18, 58.3, 2.1, 0.3);
  B.addBox('concrete', 0, 1.68, -18, 58.5, 0.06, 0.38);
  W.addCollider(-29.2, 29.2, -0.45, 2.2, -18.2, -17.8, 'backwall');

  // Street outer bounds (Z = 42 far sidewalk edge low hedge/fence, X = +/-29 ends)
  W.addCollider(-40, 40, -0.45, 2.5, 41.5, 42.2, 'streetbound');
  W.addCollider(-29.5, -28.8, -0.45, 2.5, 25.5, 42, 'streetend');
  W.addCollider(28.8, 29.5, -0.45, 2.5, 25.5, 42, 'streetend');
  // Visual hedge/fence along Z = 41.8 so boundary isn't invisible
  for (let x = -29; x <= 29; x += 2.2) {
    B.addBox('leaf', x, -0.05, 41.8, 2.1, 0.95, 0.65, { uvScale: 1 });
  }
  // Faint iron barrier at X=+/-29 on street
  for (const bx of [-29, 29]) {
    B.addBox('rust', bx, 0.3, 33.5, 0.12, 1.5, 16);
  }
}

function buildStreet(ctx) {
  const B = ctx.batch, W = ctx.world;

  // Roadway asphalt band (Z in [28.2, 38.2]) slightly darker than sidewalk & sidewalks raised 0.12m
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x16191d, map: ctx.materials.road.map, roughness: 0.22, metalness: 0.18 });
  const rg = new THREE.PlaneGeometry(90, 10);
  rg.rotateX(-Math.PI / 2);
  rg.translate(0, -0.442, 33.2);
  const road = new THREE.Mesh(rg, roadMat);
  road.receiveShadow = true;
  ctx.scene.add(road);

  // Curbs & sidewalks (raised 0.1m — gentle step)
  for (const z of [27.9, 38.5]) {
    B.addBox('curb', 0, -0.39, z, 90, 0.12, 0.24);
  }
  // Zebra crossing across street at X in [-4, 1]
  for (let i = 0; i < 7; i++) {
    B.addBox('plasticWhite', -3.8 + i * 0.72, -0.437, 33.2, 0.42, 0.004, 4.6, { uvScale: 0.2 });
  }
  // Double yellow center line (faded)
  for (let x = -45; x < 45; x += 0.5) {
    B.addBox('plasticYellow', x, -0.438, 33.2, 0.48, 0.003, 0.09);
    B.addBox('plasticYellow', x, -0.438, 33.38, 0.48, 0.003, 0.09);
  }
  W.addFloor(-45, 45, -0.33, 38.45, 41.5, 'wet');

  // Street lamps along road
  for (const lx of [-18, 0, 18]) {
    addStreetLamp(ctx, lx + 4, 27.4, Math.PI / 2, lx === 0 ? 'street' : 'street');
  }

  // Bus stop shelter (公交站棚) on opposite sidewalk (Z = 39.6) with cold glowing ad lightbox
  const bx = -8.5, bz = 39.8;
  for (const ox of [-2.4, 2.4]) {
    for (const oz of [-0.6, 0.6]) {
      B.addTube('alu', [bx + ox, -0.33, bz + oz], [bx + ox, 2.5, bz + oz], 0.045, 8);
    }
  }
  B.addBox('alu', bx, 2.55, bz, 5.6, 0.08, 1.8, { rx: 0.05 });
  // glass back panel (with real collider so player cannot walk through glass)
  B.addBox('glass', bx + 0.6, 1.15, bz + 0.6, 3.4, 1.8, 0.012);
  W.addCollider(bx - 1.12, bx + 2.32, -0.33, 2.1, bz + 0.54, bz + 0.67, 'busglass');
  // shelter support posts colliders
  for (const ox of [-2.4, 2.4]) for (const oz of [-0.6, 0.6]) {
    W.addCollider(bx + ox - 0.07, bx + ox + 0.07, -0.33, 2.5, bz + oz - 0.07, bz + oz + 0.07, 'buspost');
  }
  // bench inside bus shelter
  B.addBox('woodDark', bx, 0.12, bz + 0.3, 3.2, 0.05, 0.38);
  for (const ox of [-1.3, 1.3]) B.addBox('ironDark', bx + ox, -0.12, bz + 0.3, 0.05, 0.45, 0.36);
  W.addCollider(bx - 1.7, bx + 1.7, -0.33, 0.2, bz + 0.1, bz + 0.5, 'bench');

  // Ad lightbox on bus shelter end with pale blue-white fluorescent glow (flickers!)
  B.addBox('alu', bx + 2.2, 1.1, bz, 0.22, 1.5, 1.05);
  const adCanvas = document.createElement('canvas'); adCanvas.width = 128; adCanvas.height = 192;
  const ax = adCanvas.getContext('2d');
  ax.fillStyle = '#3b7ca8'; ax.fillRect(0, 0, 128, 192);
  ax.fillStyle = '#e8f4ff'; ax.fillRect(14, 20, 100, 90);
  ax.fillStyle = '#1d4d75'; ax.font = 'bold 24px sans-serif'; ax.textAlign = 'center';
  ax.fillText('城市公交', 64, 142); ax.font = '16px sans-serif'; ax.fillText('文明出行 平安回家', 64, 170);
  const adTex = new THREE.CanvasTexture(adCanvas); adTex.colorSpace = THREE.SRGBColorSpace;
  const adMat = new THREE.MeshStandardMaterial({ map: adTex, roughness: 0.45 }); // unlit print inside dark lightbox
  const adPlane = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.4), adMat);
  adPlane.position.set(bx + 2.08, 1.1, bz);
  adPlane.rotation.y = -Math.PI / 2;
  ctx.scene.add(adPlane);
  ctx.busAdMat = null;
  W.addCollider(bx + 2.05, bx + 2.35, -0.33, 1.9, bz - 0.56, bz + 0.56, 'lightbox');

  // Parked wet cars along street (dark glossy bodies catching sodium light)
  const carSpecs = [[-13.5, 29.8, 0, 0x1f2b3d], [13.2, 36.6, Math.PI, 0x3b1f1e], [24.5, 29.8, 0, 0x2a2e30]];
  for (const [cx, cz, rot, col] of carSpecs) addParkedCar(ctx, cx, -0.45, cz, rot, col);

  // Late-night convenience store kiosk across street — CLOSED with half-pulled rolling shutter & unlit sign (zero light emission)
  {
    const sx = 6.5, sz = 44.6;
    B.addBox('concrete', sx, 1.35, sz, 9.6, 3.6, 2.1, { uvScale: 0.5 });
    B.addBox('ironDark', sx, 3.22, sz, 10.0, 0.16, 2.5);
    B.addBox('alu', sx, 2.88, sz - 1.08, 9.4, 0.62, 0.12);
    const sc = document.createElement('canvas'); sc.width = 1024; sc.height = 80;
    const sxc = sc.getContext('2d');
    sxc.fillStyle = '#254c48'; sxc.fillRect(0, 0, 1024, 80);
    sxc.fillStyle = '#c8d8d4'; sxc.font = 'bold 50px "Microsoft YaHei", "SimHei", sans-serif';
    sxc.textAlign = 'center'; sxc.textBaseline = 'middle';
    sxc.fillText('24小时便利店', 512, 42);
    const st = new THREE.CanvasTexture(sc); st.colorSpace = THREE.SRGBColorSpace;
    const signMat = new THREE.MeshStandardMaterial({ map: st, roughness: 0.55 });
    const signPlane = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 0.6), signMat);
    signPlane.position.set(sx, 2.88, sz - 1.15);
    signPlane.rotation.y = Math.PI;
    ctx.scene.add(signPlane);

    // Dark closed storefront covered by corrugated rolling shutter down to 0.4m height
    B.addBox('ironDark', sx, 1.45, sz - 1.06, 8.8, 2.2, 0.03);
    for (let k = 0; k < 28; k++) {
      B.addBox('alu', sx, 0.45 + k * 0.076, sz - 1.085, 8.75, 0.03, 0.012);
    }
    // awning over shopfront & collider for store body
    B.addBox('plasticBlue', sx, 2.52, sz - 1.45, 9.6, 0.06, 0.85, { rx: -0.12 });
    W.addCollider(sx - 4.8, sx + 4.8, -0.45, 3.4, sz - 1.25, sz + 1.1, 'shop');
  }

  // Manhole cover with steam/mist puff in courtyard
  B.addCyl('ironDark', -2.8, -0.444, 15.5, 0.38, 0.38, 0.012, 20);
  ctx.steamVents = ctx.steamVents || [];
  ctx.steamVents.push({ x: -2.8, y: -0.4, z: 15.5 });
}

function addParkedCar(ctx, x, y, z, rotY, colorHex) {
  const paint = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.18, metalness: 0.65 });
  const group = new THREE.Group();
  group.position.set(x, y, z);
  group.rotation.y = rotY;
  const body = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.78, 1.72), paint);
  body.position.y = 0.68; body.castShadow = true; body.receiveShadow = true;
  group.add(body);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.62, 1.52), paint);
  cabin.position.set(-0.15, 1.35, 0); cabin.castShadow = true;
  group.add(cabin);
  const glass = ctx.materials.glass;
  const windF = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.56, 1.46), glass);
  windF.position.set(1.02, 1.35, 0); windF.rotation.z = 0.45;
  group.add(windF);
  const windR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.56, 1.46), glass);
  windR.position.set(-1.32, 1.35, 0); windR.rotation.z = -0.45;
  group.add(windR);
  for (const sx of [-1, 1]) {
    for (const wx of [-1.35, 1.35]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.22, 16), ctx.materials.plasticBlack);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(wx, 0.33, sx * 0.8);
      group.add(wheel);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.23, 12), ctx.materials.alu);
      hub.rotation.x = Math.PI / 2;
      hub.position.copy(wheel.position);
      group.add(hub);
    }
    // door handles & side windows
    const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.46, 1.56), glass);
    sideGlass.position.set(-0.15, 1.38, 0);
    group.add(sideGlass);
    break;
  }
  // tail/position small amber reflector glow
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.1, 0.28), ctx.materials.plasticRed);
  tail.position.set(-2.16, 0.8, 0.55); group.add(tail);
  const tail2 = tail.clone(); tail2.position.z = -0.55; group.add(tail2);

  ctx.scene.add(group);
  ctx.world.addCollider(x - 2.2, x + 2.2, y, y + 1.7, z - 0.92, z + 0.92, 'car');
}

function buildDistantCity(ctx) {
  const B = ctx.batch, W = ctx.world;

  // Neighboring mid-rise residential blocks surrounding ours (6-story to 18-story silhouettes)
  // Each has window emissive atlas + concrete roof cap + stair penthouse silhouette + occasional lit rooftop sign
  const blocks = [
    // North (behind our building across back lane)
    [-22, -38, 18, 20, 0], [0, -42, 20, 22, 0], [24, -40, 18, 19, 0], [-38, -58, 24, 34, 0], [-4, -68, 22, 40, 0], [30, -66, 22, 36, 0],
    // East & West flanks
    [-46, -8, 20, 22, 0], [-52, 20, 20, 19, 0], [-64, -36, 24, 45, 0], [-72, 8, 22, 54, 0],
    [46, -10, 20, 21, 0], [52, 22, 20, 24, 0], [66, -32, 24, 48, 0], [74, 14, 22, 58, 0],
    // Across the street (south, Z > 46) — front row low 6-7 story walk-ups so street stays visible from upper floors
    [-24, 56, 20, 19.5, 0], [0, 62, 22, 21, 0], [26, 58, 20, 20.5, 0], [-48, 72, 26, 34, 0], [48, 74, 24, 36, 0],
    [-14, 96, 24, 58, 0], [18, 102, 26, 66, 0], [-66, 108, 30, 78, 0], [62, 112, 28, 82, 0],
    // Distant high-rise skyline far south
    [-35, 145, 32, 96, 0], [5, 158, 36, 112, 0], [48, 152, 34, 104, 0]
  ];

  ctx.cityBeacons = [];
  for (let i = 0; i < blocks.length; i++) {
    const [bx, bz, w, h, d0] = blocks[i];
    const d = 16 + (i % 3) * 3;
    const geo = new THREE.BoxGeometry(w, h, d);
    // UVs scaled so windows match realistic ~3m floor height & ~3.2m bay width
    // cityMap has 8 columns x 20 rows; 1 tile height = 20 floors = 60m, 1 tile width = 8 bays * 3.1m = 25m
    const uv = geo.attributes.uv;
    for (let f = 0; f < 6; f++) {
      for (let v = 0; v < 4; v++) {
        const idx = f * 4 + v;
        let u = uv.getX(idx), vv = uv.getY(idx);
        if (f === 2 || f === 3) { uv.setXY(idx, u * 0.02, vv * 0.02); continue; } // top/bottom roof use tiny dark patch
        const horiz = (f === 0 || f === 1) ? w : d;
        uv.setXY(idx, u * (horiz / 38.4) + Math.floor(i * 2.7), vv * (h / 78) + Math.floor((i % 5) * 3));
      }
    }
    const matCity = i % 3 === 0 ? ctx.materials.cityBlock : (i % 3 === 1 ? ctx.materials.cityBlock1 : ctx.materials.cityBlock2);
    const mesh = new THREE.Mesh(geo, matCity);
    mesh.position.set(bx, -0.45 + h / 2, bz);
    ctx.scene.add(mesh);

    // rooftop parapet & stair penthouse silhouette
    B.addBox('ironDark', bx, -0.45 + h + 0.35, bz, w + 0.2, 0.7, d + 0.2);
    B.addBox('ironDark', bx + w * 0.18, -0.45 + h + 1.6, bz - d * 0.15, w * 0.22, 3.2, d * 0.28);

    // No aviation beacon lights (no self-emissive lights per strict 3-source rule)
  }

  // Neighboring back-alley utility clutter & fences outside our walls (visible from north windows & half-landings)
  for (let x = -26; x <= 26; x += 4) {
    B.addBox('ironDark', x, 0.2, -19.2, 3.8, 1.3, 0.12); W.addCollider(x - 1.9, x + 1.9, -0.45, 1.5, -19.28, -19.12, 'fencepanel');
  }
  // Puddles on back alley ground visible from stairwell north windows (reflector covers whole ground plane!)
}

// Sky dome with rolling storm clouds & directional lightning illumination
export function buildSky(ctx) {
  const geo = new THREE.SphereGeometry(430, 32, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uFlash: { value: 0 },
      uFlashDir: { value: new THREE.Vector3(0.4, 0.35, 0.8).normalize() }
    },
    vertexShader: /* glsl */`
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww; // force far plane
      }
    `,
    fragmentShader: /* glsl */`
      uniform float uTime;
      uniform float uFlash;
      uniform vec3 uFlashDir;
      varying vec3 vDir;

      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.05 + vec2(5.2, 1.3); a *= 0.5; }
        return v;
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        // Near-black starless storm sky between lightning flashes (sky does not illuminate scene: ambient/hemi removed)
        vec3 horizon = vec3(.024,.038,.056);
        vec3 zenith = vec3(.012,.023,.038);
        vec3 col = mix(horizon, zenith, pow(h, 0.55));

        // rolling low clouds projected onto plane
        vec2 uv = d.xz / max(d.y + 0.18, 0.08);
        uv = uv * 1.4 + vec2(uTime * 0.018, uTime * 0.011);
        float n = fbm(uv);
        float n2 = fbm(uv * 2.3 - vec2(uTime * 0.025, 0.0));
        float cloud = smoothstep(0.28, 0.78, n * 0.75 + n2 * 0.35);
        vec3 cloudDark = vec3(.009,.015,.022);
        vec3 cloudLit = vec3(.052,.077,.106);
        vec3 cCol = mix(cloudLit, cloudDark, cloud);
        col = mix(col, cCol, smoothstep(0.0, 0.25, h) * 0.9);

        // lightning illumination inside storm clouds: localized electric blue glow near bolt, rest stays deep night
        float align = max(dot(d, normalize(uFlashDir)), 0.0);
        float glow = pow(align, 20.0) * 1.8 + pow(align, 6.0) * 0.14;
        vec3 flashCol = vec3(0.36, 0.55, 1.0);
        col += flashCol * uFlash * glow * (0.35 + cloud * 0.7);
        col = min(col, vec3(0.34, 0.45, 0.66));

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  ctx.scene.add(sky);
  ctx.skyMesh = sky;
  ctx.skyMat = mat;
  return sky;
}


