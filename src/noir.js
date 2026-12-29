import * as THREE from 'three';
import courtyard from './art/courtyard.webp';
import lime from './art/lime.webp';
import { IMAGE_CREDITS as existing } from './generated/imageAssets.js';

const original = {
  source: '本项目原创生成', author: 'OpenAI ImageGen', license: '项目自有原创素材',
  pageUrl: 'local:generated-by-project'
};
export const IMAGE_CREDITS = {
  ...existing,
  courtyard: { ...original, role: '雨夜院落主菜单底图' },
  lime: { ...original, role: '旧楼灰泥表面细节' }
};

// Shared detail layer in material UV space, independent of the light setup.
// Keep the procedural maps and their original bump and roughness response.
export function weatherSurfaces(materials) {
  const texture = new THREE.TextureLoader().load(lime);
  texture.wrapS = texture.wrapT = THREE.MirroredRepeatWrapping;
  texture.anisotropy = 4;
  const surfaces = ['plaster', 'plasterDamp', 'dado', 'concrete', 'concreteWet',
    'stairTop', 'exterior', 'exteriorWet', 'roomWhite', 'roomGreen', 'roomPink'];
  for (const key of surfaces) {
    materials[key].onBeforeCompile = shader => {
      shader.uniforms.limeDetail = { value: texture };
      shader.fragmentShader = 'uniform sampler2D limeDetail;\n' + shader.fragmentShader.replace(
        '#include <map_fragment>', `#include <map_fragment>
        vec3 wear = texture2D(limeDetail, vMapUv * 0.83).rgb;
        float damp = texture2D(limeDetail, vMapUv * 0.31 + 0.37).g;
        diffuseColor.rgb *= clamp((wear - 0.5) * 1.85 + damp * 0.72 + 0.41, 0.32, 1.16);`);
    };
  }
}

export function setupFront(overlay, startBtn) {
  overlay.style.backgroundImage = 'url("' + courtyard + '")';
  const rain = overlay.querySelector('.rain');
  for (let i = 0; i < 96; i++) {
    const streak = document.createElement('i');
    streak.style.left = (i * 37.51 % 100) + '%';
    streak.style.animationDelay = -(i * 0.173 % 1) + 's';
    streak.style.animationDuration = (0.52 + (i % 8) * 0.08) + 's';
    rain.append(streak);
  }
  const front = document.getElementById('front');
  const drawer = document.getElementById('drawer');
  const details = document.getElementById('detailsToggle');
  const cell = document.getElementById('cell');
  const gauge = cell.querySelector('i'), spare = cell.querySelector('span');
  let opener = startBtn;
  function reset() {
    drawer.hidden = true;
    front.hidden = false;
    if (overlay.style.display !== 'none') opener.focus({ preventScroll: true });
  }
  document.getElementById('goBack').onclick = reset;
  for (const btn of front.querySelectorAll('[data-page]')) {
    btn.onclick = () => {
      opener = btn;
      front.hidden = true;
      drawer.hidden = false;
      for (const section of drawer.querySelectorAll('section')) section.hidden = section.id !== btn.dataset.page;
      drawer.scrollTop = 0;
      drawer.querySelector('section:not([hidden]) button')?.focus({ preventScroll: true });
      if (!drawer.contains(document.activeElement)) document.getElementById('goBack').focus({ preventScroll: true });
    };
  }
  details.onchange = () => document.getElementById('hud').classList.toggle('detailed', details.checked);
  let last = '';
  return {
    reset,
    get detailed() { return details.checked; },
    toggle() { details.checked = !details.checked; details.onchange(); },
    prompt(info, game) {
      if (details.checked) return info.text;
      if (info.type === 'door') {
        const d = info.door;
        const action = d.locked ? (game.keysHeld.has(d.keyId) ? '开锁' : '锁着') : d.open ? '关门' : '开门';
        return 'E　' + action;
      }
      if (info.type === 'switch') return 'E　开关';
      return info.text.split('（')[0].replace(/^\[E\]\s*/, 'E　');
    },
    update(game, player) {
      const pct = Math.max(0, Math.min(100, Math.ceil(game.batterySeconds / game.initialBatterySeconds * 100)));
      const state = [pct, player.flashOn, game.spareBatteries].join('/');
      if (last === state) return;
      last = state;
      gauge.style.setProperty('--charge', pct + '%');
      cell.classList.toggle('off', !player.flashOn);
      cell.classList.toggle('low', pct <= 15);
      spare.textContent = game.spareBatteries ? '× ' + game.spareBatteries : '';
    }
  };
}
