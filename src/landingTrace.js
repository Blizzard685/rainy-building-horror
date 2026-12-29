import * as THREE from 'three';
import { FLOOR_H, FLOORS, makeRng } from './constants3.js';

// A damp, broken impression. Both feet use the same mask, mirrored at the mesh.
function sole() {
  const canvas = document.createElement('canvas');
  canvas.width = 128; canvas.height = 256;
  const c = canvas.getContext('2d'), rng = makeRng(1247);
  function dab(x, y, w, h, angle = 0) {
    c.beginPath();
    c.ellipse(x, y, w, h, angle, 0, Math.PI * 2);
    c.fill();
  }
  // Pale lime tracked across the black terrazzo, visible only in incident light.
  c.fillStyle = '#988976';
  c.filter = 'blur(2px)';
  c.beginPath();
  c.moveTo(29, 59);
  c.bezierCurveTo(9, 71, 19, 101, 45, 108);
  c.bezierCurveTo(81, 117, 50, 165, 41, 183);
  c.bezierCurveTo(17, 234, 86, 257, 92, 214);
  c.bezierCurveTo(95, 191, 84, 149, 99, 117);
  c.bezierCurveTo(127, 58, 95, 76, 64, 55);
  c.closePath();
  c.fill();
  for (const [x, y, r] of [[34, 32, 13], [58, 30, 9], [76, 34, 8], [91, 40, 7], [103, 49, 6]]) dab(x, y, r, r * 1.22);
  c.filter = 'none';
  for (let i = 0; i < 1600; i++) {
    c.globalCompositeOperation = i < 90 ? 'source-over' : 'destination-out';
    c.globalAlpha = rng.range(0.1, 0.85);
    const size = i >= 90 && i < 160 ? 10 : 3;
    dab(rng.range(8, 120), rng.range(8, 248), rng.range(0.4, size), rng.range(0.5, size * 0.7));
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Dramatize a pause between scheduled events without adding another combo
// slot or consuming the anomaly/key RNG. The landing slab runs from z=-.4 to 6.
export function createLandingTrace(ctx) {
  let marks, geometry, material, floor, elapsed, wait, count, spent;
  const rng = makeRng(ctx.gameSeed ^ 0x543b);
  const target = new THREE.Vector3(), ndc = new THREE.Vector3();

  function clear() {
    if (marks) {
      marks.removeFromParent();
      geometry.dispose();
      material.map.dispose();
      material.dispose();
      marks = null;
    }
    spent = true;
  }
  function begin() {
    clear();
    spent = false;
    wait = rng.range(1.5, 3.5);
    count = elapsed = 0;
  }

  function update(dt) {
    if (spent) return;
    const { player, camera, game } = ctx;
    const p = player.pos;
    const k = Math.round(p.y / FLOOR_H);
    const onLanding = k >= 0 && k < FLOORS && Math.abs(p.y - k * FLOOR_H) < 0.25
      && Math.abs(p.x) < 1.96 && p.z > -0.35 && p.z < 5.85;
    if (marks) {
      elapsed += dt;
      if (elapsed > 30 || Math.abs(p.y - floor) > 2.8) return clear();
      material.opacity = 0.46 * Math.min(1, (30 - elapsed) / 5);
    }
    if (!onLanding || game.hide?.inCabinet || player.mode !== 'walk' || count >= 9) return;
    if (marks && k * FLOOR_H !== floor) return;
    wait -= dt;
    if (wait > 0) return;
    const side = count % 2 ? -1 : 1;
    target.set(0.095 * side + 0.16 * Math.sin(count * 0.72), k * FLOOR_H + 0.008,
      4.7 - count * 0.5 + 0.06 * Math.sin(count * 1.3));
    // Never materialize a print in the viewport. Looking down stops the gait.
    camera.updateMatrixWorld();
    ndc.copy(target).project(camera);
    if (ndc.z >= -1 && ndc.z <= 1 && Math.abs(ndc.x) < 1.14 && Math.abs(ndc.y) < 1.14) return;
    if (!marks) {
      floor = k * FLOOR_H;
      geometry = new THREE.PlaneGeometry(0.17, 0.31);
      material = new THREE.MeshStandardMaterial({
        map: sole(), roughness: 0.22, transparent: true, opacity: 0.46, depthWrite: false
      });
      marks = new THREE.Group();
      marks.name = 'landingTrace';
      ctx.scene.add(marks);
    }
    const mark = new THREE.Mesh(geometry, material);
    mark.position.copy(target);
    mark.rotation.x = -Math.PI / 2;
    mark.rotation.z = -side * rng.range(0.03, 0.17);
    mark.scale.x = side;
    marks.add(mark);
    ctx.audio.playClip('step_wood_single', {
      pos: { x: target.x, y: target.y, z: target.z }, volume: 0.38, rate: rng.range(0.84, 0.93),
      refDist: 1.5, maxDist: 9, reverbSend: 0.38, tag: 'landing_trace'
    });
    count++;
    wait = count === 5 ? 2.3 : rng.range(0.64, 0.97);
  }
  return { begin, update, clear };
}
