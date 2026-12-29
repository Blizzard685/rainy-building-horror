import * as THREE from 'three';
import { resolveDoorCollisions, interactDoor } from './doors.js';

export function pushOutAABB(pos, radius, height, stepH, c) {
  if (c.maxY <= pos.y + stepH + 0.001 || c.minY >= pos.y + height) return false;
  const cx = Math.max(c.minX, Math.min(pos.x, c.maxX));
  const cz = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
  const dx = pos.x - cx, dz = pos.z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= radius * radius) return false;
  if (d2 > 1e-10) {
    const d = Math.sqrt(d2), push = radius - d + 0.0005;
    pos.x += (dx / d) * push; pos.z += (dz / d) * push;
  } else {
    const pl = pos.x - c.minX, pr = c.maxX - pos.x, pt = pos.z - c.minZ, pb = c.maxZ - pos.z;
    const m = Math.min(pl, pr, pt, pb);
    if (m === pl) pos.x = c.minX - radius - 0.001;
    else if (m === pr) pos.x = c.maxX + radius + 0.001;
    else if (m === pt) pos.z = c.minZ - radius - 0.001;
    else pos.z = c.maxZ + radius + 0.001;
  }
  return true;
}

export function resolveDynCapsules(list, pos, r, playerH) {
  if (!list) return;
  for (const s of list) {
    if (s.enabled === false) continue;
    if (pos.y + playerH < s.minY || pos.y > s.maxY) continue;
    const sx = s.x2 - s.x1, sz = s.z2 - s.z1;
    const l2 = sx * sx + sz * sz || 1e-6;
    let t = ((pos.x - s.x1) * sx + (pos.z - s.z1) * sz) / l2;
    t = Math.max(0, Math.min(1, t));
    const cx = s.x1 + sx * t, cz = s.z1 + sz * t;
    const dx = pos.x - cx, dz = pos.z - cz, minD = r + (s.r || 0.04);
    const d2 = dx * dx + dz * dz;
    if (d2 < minD * minD) {
      const d = Math.sqrt(d2) || 0.0001;
      pos.x += (dx / d) * (minD - d + 0.0005);
      pos.z += (dz / d) * (minD - d + 0.0005);
    }
  }
}

export class PlayerController {
  constructor(ctx, camera) {
    this.ctx = ctx;
    this.camera = camera;
    this.mode = 'walk'; // 'walk' | 'fly'
    this.pos = new THREE.Vector3(0, -0.45, 15.5); // feet position (start in courtyard facing building)
    this.vel = new THREE.Vector3();
    this.vy = 0;
    this.yaw = 0; // 0 looks toward -Z (north, toward building)
    this.pitch = 0.12;
    this.radius = 0.27;
    this.height = 1.74;
    this.eyeHeight = 1.62;
    this.stepH = 0.42;
    this.eyeSmoothY = this.pos.y + this.eyeHeight;
    this.keys = new Set();
    this.virtualMove = null; // { f, r, run } for automated tests / scripted movement
    this.bobPhase = 0;
    this.strideAcc = 0;
    this.headBob = 0;
    this.grounded = true;
    this.surface = 'wet';
    this.hidden = false;
    this.hideAnchor = null;
    this.shakeTime = 0;

    // Flashlight (with real shadows so railings & clutter throw shadows)
    this.flashOn = false;
    const fl = new THREE.SpotLight(0xfff1d4, 0, 22, 0.36, 0.62, 1.5);
    fl.castShadow = true;
    fl.shadow.autoUpdate = false; // manual shadow update only when flashlight is ON (no shader recompiles)
    fl.shadow.mapSize.set(1024, 1024);
    fl.shadow.camera.near = 0.12;
    fl.shadow.camera.far = 24;
    fl.shadow.bias = -0.0004;
    fl.shadow.normalBias = 0.025;
    this.flashlight = fl;
    this.flashTarget = new THREE.Object3D();
    ctx.scene.add(fl);
    ctx.scene.add(fl.target);
    this.flashDir = new THREE.Vector3(0, 0, -1);
  }

  spawn(x, y, z, yaw = 0, pitch = 0) {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.vy = 0;
    this.yaw = yaw; this.pitch = pitch;
    this.eyeSmoothY = y + this.eyeHeight;
    this.updateCamera(0);
  }

  setMode(mode) {
    if (this.mode === mode) return;
    this.mode = mode;
    if (mode === 'walk') {
      // convert camera pos to feet pos and snap to ground if nearby
      const g = this.ctx.world.groundAt(this.pos.x, this.pos.z, this.radius, this.pos.y - this.eyeHeight + 1, 1.5);
      this.pos.y = Math.max(g.y, this.pos.y - this.eyeHeight);
      this.vy = 0;
      this.eyeSmoothY = this.pos.y + this.eyeHeight;
      this.ctx.notify && this.ctx.notify('［已切回步行模式：WASD 行走，E 推门，F 手电，Q 拍手］');
    } else {
      this.vel.set(0, 0, 0);
      this.ctx.notify && this.ctx.notify('［自由观景模式：WASD 平移，空格上升，C 下降，Shift 加速，再按 V 返回步行］');
    }
  }

  toggleFlashlight() {
    if (!this.flashOn && this.ctx.game && !this.ctx.game.canUseFlashlight()) {
      if (this.ctx.audio) this.ctx.audio.switchClick();
      this.flashlight.intensity = 0;
      if (this.ctx.game.spareBatteries > 0) {
        this.ctx.game.loadSpareBattery(true);
        this.flashOn = true;
        this.flashlight.intensity = 26;
        this.ctx.notify && this.ctx.notify('［换电 +' + (this.ctx.game ? Math.round(this.ctx.game.batterySecondsPerCell / 60) : 6) + ' 分钟］', 2.0);
        return;
      }
      this.ctx.notify && this.ctx.notify('［手电没电了，按 F 也打不开——需要找电池］', 2.4);
      return;
    }
    this.flashOn = !this.flashOn;
    if (this.ctx.audio) this.ctx.audio.switchClick();
    this.flashlight.intensity = this.flashOn ? 26 : 0;
  }

  look(dx, dy, sens = 0.0022) {
    this.yaw -= dx * sens;
    this.pitch -= dy * sens;
    this.pitch = Math.max(-1.52, Math.min(1.52, this.pitch));
  }

  getMoveInput() {
    if (this.virtualMove) return this.virtualMove;
    const k = this.keys;
    let f = 0, r = 0, up = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) f += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) f -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) r += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) r -= 1;
    if (k.has('Space')) up += 1;
    if (k.has('KeyC') || k.has('ControlLeft') || k.has('ControlRight')) up -= 1;
    return { f, r, up, run: k.has('ShiftLeft') || k.has('ShiftRight') };
  }

  jump() {
    if (this.hidden) return;
    if (this.mode === 'walk' && this.grounded) {
      this.vy = 3.4;
      this.grounded = false;
    }
  }

  update(dt, active = true) {
    if (this.hidden) {
      if (this.hideAnchor) this.pos.copy(this.hideAnchor);
      this.vel.set(0, 0, 0);
      this.vy = 0;
      this.headBob = 0;
      this.updateDoors(dt);
      this.updateCamera(dt);
      this.updateFlashlight(dt);
      return;
    }
    const maxStep = 0.016;
    let remaining = Math.min(dt, 0.1);
    const input = active ? this.getMoveInput() : { f: 0, r: 0, up: 0, run: false };

    while (remaining > 1e-6) {
      const h = Math.min(maxStep, remaining);
      remaining -= h;
      if (this.mode === 'fly') this.stepFly(h, input);
      else this.stepWalk(h, input);
    }
    this.updateDoors(dt);
    this.updateCamera(dt);
    this.updateFlashlight(dt);
  }

  stepFly(dt, input) {
    const speed = input.run ? 16 : 5.5;
    const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);
    // forward direction in XZ = (-sinY, -cosY) matching camera rotation YXZ
    const fx = -sinY, fz = -cosY, rx = cosY, rz = -sinY;
    const vx = (fx * input.f + rx * (input.r || 0)) * speed;
    const vz = (fz * input.f + rz * (input.r || 0)) * speed;
    const vy = (input.up || 0) * speed;
    this.pos.x += vx * dt; this.pos.z += vz * dt; this.pos.y += vy * dt;
    this.eyeSmoothY = this.pos.y;
  }

  stepWalk(dt, input) {
    const W = this.ctx.world;
    const run = !!input.run;
    const speed = run ? 4.6 : 2.55;
    const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);
    // camera forward on XZ: (-sinY, -cosY); right: (cosY, -sinY)
    const fx = -sinY, fz = -cosY, rx = cosY, rz = -sinY;
    let tx = (fx * input.f + rx * (input.r || 0));
    let tz = (fz * input.f + rz * (input.r || 0));
    const tl = Math.hypot(tx, tz);
    if (tl > 1) { tx /= tl; tz /= tl; }
    const targetVx = tx * speed, targetVz = tz * speed;
    const blend = Math.min(1, dt * (this.grounded ? 14 : 4));
    this.vel.x += (targetVx - this.vel.x) * blend;
    this.vel.z += (targetVz - this.vel.z) * blend;

    const prevX = this.pos.x, prevZ = this.pos.z;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    // AABB pushout (static walls/furniture + live dynamic movable boxes/drawers/panels)
    const dynAabbs = this.ctx.dynAabbs || [];
    for (let pass = 0; pass < 3; pass++) {
      const cands = W.queryGrid(W.colGrid, this.pos.x, this.pos.z, this.radius + 0.6);
      let any = false;
      for (const c of cands) { if (pushOutAABB(this.pos, this.radius, this.height, this.stepH, c)) any = true; }
      for (const b of dynAabbs) { if (b.enabled !== false && pushOutAABB(this.pos, this.radius, this.height, this.stepH, b)) any = true; }
      if (!any) break;
    }

    // Door capsule pushout + push-to-open interaction by walking into doors
    const preDoorX = this.pos.x, preDoorZ = this.pos.z;
    resolveDoorCollisions(this.ctx.doors, this.pos, this.radius, this.height);
    resolveDynCapsules(this.ctx.dynCapsules, this.pos, this.radius, this.height);
    for (const b of dynAabbs) { if (b.enabled !== false) pushOutAABB(this.pos, this.radius, this.height, this.stepH, b); }
    const blockedByDoor = Math.hypot(this.pos.x - preDoorX, this.pos.z - preDoorZ);
    const movedIntent = Math.hypot(tx, tz);
    if (blockedByDoor > 0.0006 && movedIntent > 0.2) {
      for (const d of this.ctx.doors) {
        if (d.pushCooldown === undefined) d.pushCooldown = 0;
        if (d.hy - this.pos.y > 1.5 || d.hy - this.pos.y < -2.2) continue;
        // check proximity to leaf segment
        const rot = d.group.rotation.y;
        const ex = d.hx + d.width * Math.cos(rot), ez = d.hz - d.width * Math.sin(rot);
        const sdx = ex - d.hx, sdz = ez - d.hz;
        const l2 = sdx * sdx + sdz * sdz || 1;
        const t = Math.max(0, Math.min(1, ((this.pos.x - d.hx) * sdx + (this.pos.z - d.hz) * sdz) / l2));
        const cx = d.hx + sdx * t, cz = d.hz + sdz * t;
        if (Math.hypot(this.pos.x - cx, this.pos.z - cz) < this.radius + 0.14) {
          if (d.pushCooldown <= 0 && !d.open) {
            d.pushCooldown = 2.2;
            const gateKeyOk = d.isCourtyardGate && this.ctx.game && this.ctx.game.keysHeld.has('key-gate');
            if (!d.locked || gateKeyOk) {
              interactDoor(this.ctx, d, this.pos);
            } else {
              d.rattleTime = 0.45;
              this.ctx.audio && this.ctx.audio.chainRattle(new THREE.Vector3(d.hx, d.hy + 1, d.hz));
              this.ctx.notify && this.ctx.notify(d.lockText || '［门锁着，推不开］');
            }
          }
        }
      }
    }

    // Vertical motion & ground support
    const prevFeetY = this.pos.y;
    const g = W.groundAt(this.pos.x, this.pos.z, this.radius, prevFeetY, this.stepH);
    this.surface = g.surface;
    this.vy -= 15.5 * dt;
    if (this.vy < -14) this.vy = -14;
    this.pos.y += this.vy * dt;

    if (this.pos.y <= g.y || (this.vy <= 0 && prevFeetY - g.y <= this.stepH && this.pos.y - g.y < 0.08)) {
      this.pos.y = g.y;
      this.vy = 0;
      this.grounded = true;
    } else {
      this.grounded = false;
    }

    // Footsteps & sound emission
    const realSpeed = Math.hypot(this.pos.x - prevX, this.pos.z - prevZ) / dt;
    if (this.grounded && realSpeed > 0.4) {
      this.strideAcc += realSpeed * dt;
      const stride = run ? 1.05 : 0.74;
      if (this.strideAcc >= stride) {
        this.strideAcc = 0;
        this.ctx.audio && this.ctx.audio.footstep(this.surface, run ? 1 : 0);
        // Round 3: footsteps only make footstep audio; sound lamps ONLY react to active clap (Q)
      }
      this.bobPhase += realSpeed * dt * 4.2;
      this.headBob = Math.sin(this.bobPhase) * (run ? 0.034 : 0.02);
    } else {
      this.headBob *= 0.85;
      this.strideAcc = Math.min(this.strideAcc, 0.5);
    }
  }

  updateDoors(dt) {
    for (const d of this.ctx.doors) if (d.pushCooldown > 0) d.pushCooldown -= dt;
  }

  updateCamera(dt) {
    if (this.mode === 'walk') {
      const targetEye = this.pos.y + this.eyeHeight;
      const k = dt > 0 ? Math.min(1, dt * 20) : 1;
      this.eyeSmoothY += (targetEye - this.eyeSmoothY) * k;
      if (Math.abs(targetEye - this.eyeSmoothY) < 0.001) this.eyeSmoothY = targetEye;
      let sx = 0, sy = 0, sr = 0;
      if (this.shakeTime > 0) {
        this.shakeTime = Math.max(0, this.shakeTime - dt);
        const k = Math.min(1, this.shakeTime / 0.5);
        sx = Math.sin(this.shakeTime * 91) * 0.028 * k;
        sy = Math.cos(this.shakeTime * 77) * 0.028 * k;
        sr = Math.sin(this.shakeTime * 63) * 0.022 * k;
      }
      this.camera.position.set(this.pos.x + sx, this.eyeSmoothY + (this.hidden ? 0 : this.headBob) + sy, this.pos.z);
      this.camera.rotation.set(this.pitch, this.yaw, (this.hidden ? 0 : Math.sin(this.bobPhase * 0.5) * 0.0025) + sr, 'YXZ');
    } else {
      this.camera.position.copy(this.pos);
      this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    }
  }

  updateFlashlight(dt) {
    const cam = this.camera;
    const fx = -Math.sin(this.yaw) * Math.cos(this.pitch);
    const fy = Math.sin(this.pitch);
    const fz = -Math.cos(this.yaw) * Math.cos(this.pitch);
    // smooth lag so flashlight feels hand-held
    const k = dt > 0 ? Math.min(1, dt * 22) : 1;
    this.flashDir.lerp(new THREE.Vector3(fx, fy, fz), k).normalize();
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    this.flashlight.position.set(
      cam.position.x + rx * 0.18,
      cam.position.y - 0.16,
      cam.position.z + rz * 0.18
    );
    this.flashlight.target.position.set(
      this.flashlight.position.x + this.flashDir.x * 8,
      this.flashlight.position.y + this.flashDir.y * 8,
      this.flashlight.position.z + this.flashDir.z * 8
    );
    // intensity & shadow update driven purely by flashOn (constant light count -> zero shader recompiles)
    this.flashlight.intensity = this.flashOn ? 26 : 0;
    this.flashlight.shadow.needsUpdate = this.flashOn;
  }
}
