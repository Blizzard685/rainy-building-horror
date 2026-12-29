import * as THREE from 'three';
import { IMAGE_ASSETS, IMAGE_CREDITS } from './generated/imageAssets.js';

export function getTex(ctx, key, repeatX = 1, repeatY = 1) {
  ctx._imgTexCache = ctx._imgTexCache || new Map();
  const ck = key + '|' + repeatX + '|' + repeatY;
  if (ctx._imgTexCache.has(ck)) return ctx._imgTexCache.get(ck);
  const url = IMAGE_ASSETS[key];
  if (!url) throw new Error('Unknown image asset key: ' + key);
  const t = new THREE.TextureLoader().load(url);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (repeatX !== 1 || repeatY !== 1) t.repeat.set(repeatX, repeatY);
  ctx._imgTexCache.set(ck, t);
  return t;
}

export function imageCredit(key) { return IMAGE_CREDITS[key] || null; }

// Tall, gaunt humanoid apparition (~2.1m tall) with pale face in black hair & tattered dark cloth.
// All materials are non-emissive MeshStandardMaterial -> visible ONLY under flashlight, sound lamps or lightning.
export function buildEntityModel(ctx, opts = {}) {
  const tint = opts.tint || 0xffffff;
  const bodyTex = getTex(ctx, 'entity_body');
  const faceTex = getTex(ctx, 'entity_face');

  const clothMat = new THREE.MeshStandardMaterial({ map: bodyTex, color: tint, roughness: 0.93, metalness: 0.0, side: THREE.DoubleSide });
  const darkHairMat = new THREE.MeshStandardMaterial({ color: 0x101113, roughness: 0.96, metalness: 0.0 });
  const skinMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0x5a5e57).multiplyScalar(opts.skinScale || 1), roughness: 0.86, metalness: 0.0 });
  const faceMat = new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.88, metalness: 0.0 });

  const root = new THREE.Group();
  const bodyPivot = new THREE.Group(); // leans forward when chasing
  root.add(bodyPivot);

  const mkMesh = (geo, mat, x, y, z, parent = bodyPivot) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true; m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  // Torso: narrow emaciated chest, sloped shoulders
  const torso = mkMesh(new THREE.CylinderGeometry(0.21, 0.135, 0.72, 12), clothMat, 0, 1.29, 0);
  torso.scale.set(1.0, 1.0, 0.62);
  mkMesh(new THREE.SphereGeometry(0.21, 12, 8), clothMat, 0, 1.62, 0).scale.set(1.15, 0.36, 0.62);
  // Tattered skirt/lower cloth hem
  const hem = mkMesh(new THREE.CylinderGeometry(0.145, 0.19, 0.34, 10, 1, true), clothMat, 0, 0.86, 0);
  hem.material = clothMat;
  // Long thin neck
  mkMesh(new THREE.CylinderGeometry(0.04, 0.048, 0.2, 8), skinMat, 0, 1.76, 0.01);

  // Head group (tilts uncannily)
  const head = new THREE.Group();
  head.position.set(0, 1.89, 0.02);
  bodyPivot.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 12), darkHairMat);
  skull.scale.set(0.92, 1.24, 0.98);
  skull.castShadow = true; skull.receiveShadow = true;
  head.add(skull);
  // Hair fall down shoulders (back & sides dark volume)
  const hairBack = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.42, 0.12), darkHairMat);
  hairBack.position.set(0, -0.13, -0.075);
  head.add(hairBack);
  // Curved face patch on +Z front of head (UV maps full entity_face texture once across patch)
  const faceGeo = new THREE.CylinderGeometry(0.119, 0.114, 0.255, 18, 1, true, -0.98, 1.96);
  faceGeo.scale(1, 1, 1.05);
  const face = new THREE.Mesh(faceGeo, faceMat);
  face.position.set(0, -0.015, 0.028);
  face.castShadow = false; face.receiveShadow = true;
  head.add(face);

  const limb = (side) => {
    const s = side; // -1 left (-X), +1 right (+X)
    const shoulder = new THREE.Group();
    shoulder.position.set(s * 0.215, 1.62, 0);
    bodyPivot.add(shoulder);
    const upperGeo = new THREE.CylinderGeometry(0.038, 0.03, 0.46, 8);
    upperGeo.translate(0, -0.23, 0);
    const upper = new THREE.Mesh(upperGeo, clothMat);
    upper.castShadow = true; shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.46, 0);
    shoulder.add(elbow);
    const foreGeo = new THREE.CylinderGeometry(0.029, 0.021, 0.5, 8);
    foreGeo.translate(0, -0.25, 0);
    const fore = new THREE.Mesh(foreGeo, skinMat);
    fore.castShadow = true; elbow.add(fore);
    // Clawed fingers
    for (let f = 0; f < 3; f++) {
      const fg = new THREE.CylinderGeometry(0.005, 0.003, 0.09, 5);
      fg.translate(0, -0.045, 0);
      const fm = new THREE.Mesh(fg, skinMat);
      fm.position.set((f - 1) * 0.016, -0.5, 0.008);
      fm.rotation.x = -0.25;
      elbow.add(fm);
    }

    const hip = new THREE.Group();
    hip.position.set(s * 0.095, 0.9, 0);
    bodyPivot.add(hip);
    const thighGeo = new THREE.CylinderGeometry(0.055, 0.038, 0.46, 8);
    thighGeo.translate(0, -0.23, 0);
    const thigh = new THREE.Mesh(thighGeo, clothMat);
    thigh.castShadow = true; hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.46, 0);
    hip.add(knee);
    const shinGeo = new THREE.CylinderGeometry(0.034, 0.024, 0.44, 8);
    shinGeo.translate(0, -0.22, 0);
    const shin = new THREE.Mesh(shinGeo, clothMat);
    shin.castShadow = true; knee.add(shin);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.04, 0.2), darkHairMat);
    foot.position.set(0, -0.43, 0.05);
    foot.castShadow = true; knee.add(foot);

    return { shoulder, elbow, hip, knee };
  };

  const L = limb(-1), R = limb(1);

  const api = {
    root, head, torso, bodyPivot, limbs: { L, R }, height: 2.04,
    animate(t, moveSpeed = 0, mode = 'search') {
      const chasing = mode === 'chase' || mode === 'finaleChase';
      const sp = Math.min(1, moveSpeed / 3.0);
      const freq = chasing ? 13.5 : 7.2;
      const ph = t * freq;
      const swing = (0.35 + sp * 0.55) * sp;
      L.hip.rotation.x = Math.sin(ph) * swing;
      R.hip.rotation.x = -Math.sin(ph) * swing;
      L.knee.rotation.x = Math.max(0, -Math.sin(ph)) * 0.55 * sp;
      R.knee.rotation.x = Math.max(0, Math.sin(ph)) * 0.55 * sp;

      const armLift = chasing ? -1.18 + Math.sin(ph * 1.3) * 0.22 : (-0.12 + Math.sin(ph) * 0.26 * sp);
      L.shoulder.rotation.x = armLift;
      R.shoulder.rotation.x = chasing ? (-1.24 - Math.sin(ph * 1.3) * 0.22) : (-0.12 - Math.sin(ph) * 0.26 * sp);
      L.shoulder.rotation.z = -0.1 - (chasing ? 0.18 : 0.03);
      R.shoulder.rotation.z = 0.1 + (chasing ? 0.18 : 0.03);
      L.elbow.rotation.x = chasing ? -0.45 : -0.18 - Math.max(0, Math.sin(t * 1.7)) * 0.12;
      R.elbow.rotation.x = chasing ? -0.45 : -0.18;

      bodyPivot.rotation.x = chasing ? 0.32 : (moveSpeed > 0.3 ? 0.08 : 0.0);
      bodyPivot.position.y = Math.abs(Math.sin(ph)) * 0.03 * sp;
      head.rotation.z = 0.18 + Math.sin(t * 0.9) * 0.1 + (chasing ? Math.sin(t * 23) * 0.06 : 0);
      head.rotation.x = chasing ? -0.18 : 0.06;
      head.rotation.y = Math.sin(t * 0.63) * 0.18;
    }
  };
  api.animate(0, 0, 'idle');
  return api;
}
