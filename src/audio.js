// Procedural Web Audio soundscape: rain, wind, thunder, spatial 3D drips, footsteps, doors, hums & TV murmur
import { AUDIO_CLIPS } from './generated/audioClips.js';

export class AudioEngine {
  constructor() {
    this.ac = null;
    this.ready = false;
    this.muted = false;
    this.volume = 0.85;
    this.indoorFactor = 0;
    this.zone = 'exterior';
    this.emitters = [];
    this.lastDripTimes = new Map();
    this.buffers = new Map();
    this.clipLoadPromise = null;
    this.activeVoices = new Set();
    this.maxClipVoices = 16;
    this.playedClipLog = [];
  }

  init() {
    if (this.ac) {
      if (this.ac.state === 'suspended') this.ac.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      const ac = new AC();
      this.ac = ac;
      this.master = ac.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      this.master.connect(ac.destination);

      // Noise buffers
      this.whiteBuf = this._noiseBuffer(ac, 2.0, 'white');
      this.pinkBuf = this._noiseBuffer(ac, 4.0, 'pink');
      this.brownBuf = this._noiseBuffer(ac, 4.0, 'brown');

      // Reverb buses
      this.reverbSend = ac.createGain();
      this.reverbSend.gain.value = 1.0;
      this.reverbSend.connect(this.master);

      this.convStair = ac.createConvolver();
      this.convStair.buffer = this._impulseResponse(ac, 2.3, 2.8, 0.018);
      this.gStair = ac.createGain(); this.gStair.gain.value = 0.05;
      this.convStair.connect(this.gStair); this.gStair.connect(this.master);
      this.reverbSend.connect(this.convStair);

      this.convRoom = ac.createConvolver();
      this.convRoom.buffer = this._impulseResponse(ac, 0.65, 3.5, 0.006);
      this.gRoom = ac.createGain(); this.gRoom.gain.value = 0.15;
      this.convRoom.connect(this.gRoom); this.gRoom.connect(this.master);
      this.reverbSend.connect(this.convRoom);

      // Dedicated huge rolling thunder reverb
      this.convThunder = ac.createConvolver();
      this.convThunder.buffer = this._impulseResponse(ac, 4.8, 1.6, 0.04);
      this.gThunder = ac.createGain(); this.gThunder.gain.value = 0.85;
      this.convThunder.connect(this.gThunder); this.gThunder.connect(this.master);

      // Continuous rain beds
      this.rainGain = ac.createGain(); this.rainGain.gain.value = 0.0;
      this.rainLP = ac.createBiquadFilter(); this.rainLP.type = 'lowpass'; this.rainLP.frequency.value = 5000;
      this.rainLP.Q.value = 0.5;
      const rainSrc = this._loopSource(this.pinkBuf);
      rainSrc.connect(this.rainLP); this.rainLP.connect(this.rainGain); this.rainGain.connect(this.master);
      const rainReverb = ac.createGain(); rainReverb.gain.value = 0.15;
      this.rainGain.connect(rainReverb); rainReverb.connect(this.reverbSend);

      // High patter layer (raindrops on leaves/ground/metal)
      this.patterGain = ac.createGain(); this.patterGain.gain.value = 0.0;
      this.patterBP = ac.createBiquadFilter(); this.patterBP.type = 'bandpass'; this.patterBP.frequency.value = 2600; this.patterBP.Q.value = 0.6;
      const pSrc = this._loopSource(this.whiteBuf);
      pSrc.connect(this.patterBP); this.patterBP.connect(this.patterGain); this.patterGain.connect(this.master);

      // Wind howl
      this.windGain = ac.createGain(); this.windGain.gain.value = 0.0;
      this.windBP = ac.createBiquadFilter(); this.windBP.type = 'bandpass'; this.windBP.frequency.value = 320; this.windBP.Q.value = 2.2;
      const wSrc = this._loopSource(this.brownBuf);
      wSrc.connect(this.windBP); this.windBP.connect(this.windGain); this.windGain.connect(this.master);

      // Wind whistle through window cracks
      this.whistleGain = ac.createGain(); this.whistleGain.gain.value = 0.0;
      this.whistleBP = ac.createBiquadFilter(); this.whistleBP.type = 'bandpass'; this.whistleBP.frequency.value = 880; this.whistleBP.Q.value = 9;
      const whSrc = this._loopSource(this.pinkBuf);
      whSrc.connect(this.whistleBP); this.whistleBP.connect(this.whistleGain); this.whistleGain.connect(this.master);

      this.gustPhase = 0;
      this.time = 0;
      this.ready = true;
      this.loadClips();
    } catch (e) {
      console.warn('Audio init failed:', e);
      this.ac = null;
    }
  }

  _noiseBuffer(ac, seconds, type) {
    const len = Math.floor(ac.sampleRate * seconds);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, lastOut = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      if (type === 'white') d[i] = white;
      else if (type === 'pink') {
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
        b6 = white * 0.115926;
      } else {
        lastOut = (lastOut + 0.02 * white) / 1.02;
        d[i] = lastOut * 3.5;
      }
    }
    return buf;
  }

  _impulseResponse(ac, duration, decay, predelay) {
    const sr = ac.sampleRate;
    const len = Math.floor(sr * duration);
    const pre = Math.floor(sr * predelay);
    const buf = ac.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        if (i < pre) { d[i] = 0; continue; }
        const t = (i - pre) / sr;
        const env = Math.exp(-t * decay * 2.2);
        const w = (Math.random() * 2 - 1) * env;
        lp += (w - lp) * Math.max(0.12, 0.7 - t * 0.16);
        // early discrete slap-back echoes (concrete stairwell flutter)
        let early = 0;
        if (t < 0.14 && Math.random() < 0.02) early = (Math.random() * 2 - 1) * 0.7;
        d[i] = lp * 0.85 + early;
      }
    }
    return buf;
  }

  _loopSource(buf) {
    const s = this.ac.createBufferSource();
    s.buffer = buf; s.loop = true;
    s.loopStart = Math.random() * 1.5;
    s.start(0);
    return s;
  }

  setMuted(m) {
    this.muted = m;
    if (this.master && this.ac) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ac.currentTime, 0.05);
  }

  setVolume(v) {
    this.volume = v;
    if (this.master && !this.muted && this.ac) this.master.gain.setTargetAtTime(v, this.ac.currentTime, 0.05);
  }

  makePanner(pos, refDist = 1.5, maxDist = 45, rolloff = 1.5) {
    const ac = this.ac;
    const p = ac.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = refDist;
    p.maxDistance = maxDist;
    p.rolloffFactor = rolloff;
    this._setPos(p, pos);
    p.connect(this.master);
    const send = ac.createGain(); send.gain.value = 0.5;
    p.connect(send); send.connect(this.reverbSend);
    return { panner: p, out: p };
  }

  _setPos(node, pos) {
    if (!pos) return;
    const px = Number(pos.x ?? pos[0]), py = Number(pos.y ?? pos[1]), pz = Number(pos.z ?? pos[2]);
    if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) return;
    if (node.positionX) {
      node.positionX.value = px;
      node.positionY.value = py;
      node.positionZ.value = pz;
    } else if (node.setPosition) {
      node.setPosition(px, py, pz);
    }
  }

  // Build continuous 3D emitters from world list (fridges, TVs, buzz near faulty lamps)
  buildEmitters(list) {
    if (!this.ready) return;
    for (const e of this.emitters) {
      try { e.stop && e.stop(); } catch (_) {}
    }
    this.emitters = [];
    const ac = this.ac;

    for (const item of list) {
      const { panner } = this.makePanner(item.pos, item.type === 'tv' ? 2.2 : 0.8, item.radius || 16, item.type === 'tv' ? 1.7 : 1.9);
      if (item.type === 'fridge') {
        const g = ac.createGain(); g.gain.value = 0.06;
        const o1 = ac.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 50;
        const o2 = ac.createOscillator(); o2.type = 'sine'; o2.frequency.value = 100;
        const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 210;
        o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(panner);
        o1.start(); o2.start();
        // fridge compressor cycles on/off every ~25s
        const timer = setInterval(() => {
          const on = Math.random() < 0.6;
          g.gain.setTargetAtTime(on ? 0.065 : 0.004, ac.currentTime, 0.8);
        }, 9000 + Math.random() * 9000);
        this.emitters.push({ stop: () => { clearInterval(timer); try { o1.stop(); o2.stop(); } catch (_) {} } });
      } else if (item.type === 'tv') {
        const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = item.behindDoor ? 420 : 2400;
        lp.connect(panner);
        const g = ac.createGain(); g.gain.value = 0.16;
        g.connect(lp);
        // speech cadence modulator on band-limited noise
        const src = this._loopSource(this.pinkBuf);
        const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 720; bp.Q.value = 2.2;
        const vg = ac.createGain(); vg.gain.value = 0.5;
        src.connect(bp); bp.connect(vg); vg.connect(g);
        // faint static hiss layer
        const sSrc = this._loopSource(this.whiteBuf);
        const shp = ac.createBiquadFilter(); shp.type = 'highpass'; shp.frequency.value = 3200;
        const sg = ac.createGain(); sg.gain.value = 0.025;
        sSrc.connect(shp); shp.connect(sg); sg.connect(g);
        const timer = setInterval(() => {
          const t = ac.currentTime;
          // syllable bursts with phrase pauses
          const phraseOn = Math.random() < 0.72;
          const dur = phraseOn ? 0.08 + Math.random() * 0.16 : 0.22 + Math.random() * 0.35;
          vg.gain.cancelScheduledValues(t);
          vg.gain.setTargetAtTime(phraseOn ? (0.35 + Math.random() * 0.5) : 0.03, t, 0.025);
          bp.frequency.setTargetAtTime(450 + Math.random() * 1100, t, 0.03);
          // occasional light laugh-track swell
          if (Math.random() < 0.04) {
            vg.gain.setTargetAtTime(0.75, t + 0.05, 0.12);
            bp.frequency.setTargetAtTime(620, t + 0.05, 0.1);
          }
        }, 140);
        const obj = { item, lp, stop: () => { clearInterval(timer); try { src.stop(); sSrc.stop(); } catch (_) {} } };
        this.emitters.push(obj);
      }
    }
  }

  updateListener(camera) {
    if (!this.ready || !this.ac || !camera) return;
    const ac = this.ac, l = ac.listener, p = camera.position;
    const e = camera.matrixWorld.elements;
    const fx = -e[8], fy = -e[9], fz = -e[10];
    const ux = e[4], uy = e[5], uz = e[6];
    if (![p.x, p.y, p.z, fx, fy, fz, ux, uy, uz].every(Number.isFinite)) return;
    if (l.positionX) {
      l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
      l.forwardX.value = fx; l.forwardY.value = fy; l.forwardZ.value = fz;
      l.upX.value = ux; l.upY.value = uy; l.upZ.value = uz;
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(fx, fy, fz, ux, uy, uz);
    }
  }

  loadClips() {
    if (this.clipLoadPromise || !this.ac) return this.clipLoadPromise || Promise.resolve();
    const entries = Object.entries(AUDIO_CLIPS);
    this.clipLoadPromise = Promise.all(entries.map(async ([id, def]) => {
      try {
        const b64 = def.src.slice(def.src.indexOf(',') + 1);
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const buf = await this.ac.decodeAudioData(bytes.buffer);
        this.buffers.set(id, buf);
      } catch (err) {
        console.warn('[audio] clip decode failed', id, err);
      }
    }));
    return this.clipLoadPromise;
  }

  // Real recorded clip playback in 3D (HRTF) or 2D, routed into master + shared zone reverb bus
  playClip(id, opts = {}) {
    if (!this.ready || !this.ac) return null;
    const buf = this.buffers.get(id);
    if (!buf) return null;
    if (this.ac.state === 'suspended') this.ac.resume().catch(() => {});
    const priority = !!opts.priority;
    if (this.activeVoices.size >= this.maxClipVoices) {
      if (!priority) return null;
      let oldest = null;
      for (const v of this.activeVoices) if (!v.loop && (!oldest || v.startedAt < oldest.startedAt)) oldest = v;
      if (oldest) oldest.stop(0.02);
    }

    const ac = this.ac, t = ac.currentTime;
    const camera = opts.camera || (typeof window !== 'undefined' && window.__rain && window.__rain.camera);
    if (camera) { camera.updateMatrixWorld(); this.updateListener(camera); }

    const src = ac.createBufferSource();
    src.buffer = buf;
    src.loop = !!opts.loop;
    src.playbackRate.value = opts.rate ?? 1;

    const gain = ac.createGain();
    const vol = opts.volume ?? 1;
    const fadeIn = opts.fadeIn ?? 0.01;
    gain.gain.setValueAtTime(fadeIn > 0 ? 0.0001 : vol, t);
    if (fadeIn > 0) gain.gain.linearRampToValueAtTime(vol, t + fadeIn);

    src.connect(gain);
    let panner = null, send = null;
    if (opts.pos) {
      panner = ac.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = opts.refDist ?? 2.0;
      panner.maxDistance = opts.maxDist ?? 42;
      panner.rolloffFactor = opts.rolloff ?? 1.4;
      const pos = opts.pos;
      this._setPos(panner, { x: pos.x ?? pos[0], y: pos.y ?? pos[1], z: pos.z ?? pos[2] });
      gain.connect(panner);
      panner.connect(this.master);
      send = ac.createGain();
      send.gain.value = opts.reverbSend ?? 0.45;
      panner.connect(send);
      send.connect(this.reverbSend);
    } else {
      gain.connect(this.master);
      if ((opts.reverbSend ?? 0) > 0) {
        send = ac.createGain();
        send.gain.value = opts.reverbSend;
        gain.connect(send);
        send.connect(this.reverbSend);
      }
    }

    const voice = {
      id, src, gain, panner, send, loop: !!opts.loop,
      startedAt: t, duration: buf.duration / (opts.rate ?? 1),
      pos: opts.pos ? { x: opts.pos.x ?? opts.pos[0], y: opts.pos.y ?? opts.pos[1], z: opts.pos.z ?? opts.pos[2] } : null,
      tag: opts.tag || '',
      stopped: false,
      setPos: (p) => {
        const x = p.x ?? p[0], y = p.y ?? p[1], z = p.z ?? p[2];
        if (!Number.isFinite(x + y + z)) return;
        voice.pos = { x, y, z };
        if (panner) {
          if (panner.positionX.setTargetAtTime) {
            panner.positionX.setTargetAtTime(x, ac.currentTime, 0.03);
            panner.positionY.setTargetAtTime(y, ac.currentTime, 0.03);
            panner.positionZ.setTargetAtTime(z, ac.currentTime, 0.03);
          } else this._setPos(panner, voice.pos);
        }
      },
      setRate: (r) => { if (Number.isFinite(r) && r > 0.1) src.playbackRate.setTargetAtTime(r, ac.currentTime, 0.08); },
      setVolume: (v) => { gain.gain.setTargetAtTime(Math.max(0.0001, v), ac.currentTime, 0.05); },
      stop: (fade = 0.08) => {
        if (voice.stopped) return;
        voice.stopped = true;
        const now = ac.currentTime;
        try {
          gain.gain.cancelScheduledValues(now);
          gain.gain.setValueAtTime(gain.gain.value, now);
          gain.gain.linearRampToValueAtTime(0.0001, now + Math.max(0.01, fade));
          src.stop(now + Math.max(0.02, fade) + 0.02);
        } catch (_) {}
      }
    };

    const cleanup = () => {
      this.activeVoices.delete(voice);
      try { src.disconnect(); gain.disconnect(); if (panner) panner.disconnect(); if (send) send.disconnect(); } catch (_) {}
    };
    src.onended = cleanup;
    this.activeVoices.add(voice);
    try {
      if (opts.offset !== undefined && buf.duration > opts.offset + 0.02) src.start(t, opts.offset);
      else src.start(t);
    } catch (_) { cleanup(); return null; }
    if (!opts.loop && opts.maxLife) {
      setTimeout(() => { if (!voice.stopped) voice.stop(0.08); }, opts.maxLife * 1000);
    }
    this.playedClipLog.push({ id, pos: voice.pos ? { ...voice.pos } : null, t: this.time, tag: voice.tag });
    if (this.playedClipLog.length > 120) this.playedClipLog.shift();
    return voice;
  }

  stopAllClips(tagPrefix) {
    for (const v of Array.from(this.activeVoices)) {
      if (!tagPrefix || (v.tag || '').startsWith(tagPrefix)) v.stop(0.1);
    }
  }

  // Update listener, indoor filtering, wind gusts, zone reverb
  update(dt, camera, indoorFactor, zone, playerPos) {
    if (!this.ready || !this.ac) return;
    const ac = this.ac, t = ac.currentTime;
    this.indoorFactor = indoorFactor;
    this.zone = zone;

    this.updateListener(camera);

    // rain loudness & muffling indoors
    const out = 1 - indoorFactor;
    const gust = 0.5 + 0.5 * Math.sin(this.time * 0.23) * Math.sin(this.time * 0.71 + 1.3);
    this.time += dt;

    this.rainLP.frequency.setTargetAtTime(650 + out * 4800, t, 0.18);
    this.rainGain.gain.setTargetAtTime(0.09 + out * 0.22 + gust * 0.04, t, 0.2);
    this.patterGain.gain.setTargetAtTime(0.012 + out * 0.048 * (0.7 + 0.5 * gust), t, 0.2);
    this.patterBP.frequency.setTargetAtTime(indoorFactor > 0.7 ? 1600 : 3000, t, 0.2);

    // wind stronger on balconies/rooftop (high altitude + open sky)
    const altBoost = Math.min(1, Math.max(0, (playerPos.y - 4) / 16));
    const windAmp = (0.03 + out * 0.085) * (1 + altBoost * 0.9) * (0.55 + gust * 0.9);
    this.windGain.gain.setTargetAtTime(windAmp, t, 0.4);
    this.windBP.frequency.setTargetAtTime(210 + gust * 240 + altBoost * 80, t, 0.5);
    // crack window whistle indoors occasionally
    const whistle = indoorFactor > 0.4 ? Math.max(0, Math.sin(this.time * 0.37) - 0.78) * 0.12 * gust : 0.015 * gust;
    this.whistleGain.gain.setTargetAtTime(whistle, t, 0.35);

    // Reverb zone crossfade
    if (zone === 'stairwell' || zone === 'foyer') {
      this.gStair.gain.setTargetAtTime(0.55, t, 0.25);
      this.gRoom.gain.setTargetAtTime(0.04, t, 0.25);
    } else if (zone === 'apt') {
      this.gStair.gain.setTargetAtTime(0.06, t, 0.25);
      this.gRoom.gain.setTargetAtTime(0.22, t, 0.25);
    } else if (zone === 'backrooms') {
      this.gStair.gain.setTargetAtTime(0.34, t, 0.25);
      this.gRoom.gain.setTargetAtTime(0.14, t, 0.25);
    } else {
      this.gStair.gain.setTargetAtTime(0.03, t, 0.3);
      this.gRoom.gain.setTargetAtTime(0.02, t, 0.3);
    }

    // TV filter open/close check done externally via updateTVFilter
  }

  updateTVFilters(openMap) {
    if (!this.ac) return;
    const t = this.ac.currentTime;
    for (const e of this.emitters) {
      if (!e.lp) continue;
      const isClosed = openMap ? openMap(e.item) : e.item.behindDoor;
      e.lp.frequency.setTargetAtTime(isClosed ? 420 : 2500, t, 0.2);
    }
  }

  // Water drop impact sound (spatialized)
  drip(pos, type = 'concrete', volumeScale = 1) {
    if (!this.ready) return;
    const ac = this.ac, t = ac.currentTime;
    // throttle excessive simultaneous drips
    if (this._dripBudget === undefined) this._dripBudget = 0;
    if (t - (this._lastDripT || 0) < 0.018) return;
    this._lastDripT = t;

    const { panner } = this.makePanner(pos, 1.3, 26, 1.6);
    const g = ac.createGain();
    const o = ac.createOscillator();
    o.type = 'sine';
    if (type === 'basin' || type === 'canopy' || type === 'ac') {
      // classic resonant water drop: upward pitch chirp (Minnaert bubble resonance)
      const f0 = type === 'basin' ? 720 + Math.random() * 260 : 980 + Math.random() * 300;
      o.frequency.setValueAtTime(f0 * 0.62, t);
      o.frequency.exponentialRampToValueAtTime(f0 * 1.55, t + 0.042);
      const peak = (type === 'basin' ? 0.42 : 0.26) * volumeScale;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(peak, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.11);
      o.connect(g); g.connect(panner);
      // metallic/plastic rim tink partial
      if (type === 'basin' && Math.random() < 0.6) {
        const o2 = ac.createOscillator(); o2.type = 'sine';
        o2.frequency.setValueAtTime(2150 + Math.random() * 500, t);
        const g2 = ac.createGain(); g2.gain.setValueAtTime(0.06 * volumeScale, t);
        g2.gain.exponentialRampToValueAtTime(0.0005, t + 0.08);
        o2.connect(g2); g2.connect(panner);
        o2.start(t); o2.stop(t + 0.1);
      }
      o.start(t); o.stop(t + 0.14);
    } else {
      // concrete / puddle splash pat
      const s = ac.createBufferSource(); s.buffer = this.whiteBuf;
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1700 + Math.random() * 1200; bp.Q.value = 1.6;
      g.gain.setValueAtTime(0.22 * volumeScale, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      s.connect(bp); bp.connect(g); g.connect(panner);
      s.start(t, Math.random() * 1.5, 0.06);
    }
    setTimeout(() => { try { panner.disconnect(); } catch (_) {} }, 900);
  }

  thunder(intensity = 1.0, distanceSec = 1.5) {
    if (!this.ready) return;
    const ac = this.ac, t0 = ac.currentTime + Math.max(0.05, distanceSec);
    const close = distanceSec < 1.4;

    // Sharp crack for close strikes
    if (close) {
      const s = ac.createBufferSource(); s.buffer = this.whiteBuf;
      const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 380;
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(6500, t0);
      lp.frequency.exponentialRampToValueAtTime(600, t0 + 0.8);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(Math.min(1.2, 0.85 * intensity), t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.02, t0 + 0.65);
      g.gain.exponentialRampToValueAtTime(0.0005, t0 + 1.4);
      s.connect(hp); hp.connect(lp); lp.connect(g); g.connect(this.master); g.connect(this.convThunder);
      s.start(t0, 0.2, 1.5);
    }

    // Rolling brown/pink noise rumble with 4 overlapping swells
    for (let k = 0; k < 4; k++) {
      const start = t0 + k * (0.55 + Math.random() * 0.45);
      const dur = 3.4 + k * 0.7 + Math.random();
      const s = ac.createBufferSource(); s.buffer = this.brownBuf;
      s.loop = true;
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass';
      lp.frequency.setValueAtTime(360 - k * 55, start);
      lp.frequency.exponentialRampToValueAtTime(70, start + dur);
      const g = ac.createGain();
      const amp = (0.95 * intensity) * (1 - k * 0.18);
      g.gain.setValueAtTime(0.0005, start);
      g.gain.linearRampToValueAtTime(amp, start + 0.18 + k * 0.15);
      g.gain.exponentialRampToValueAtTime(amp * 0.38, start + dur * 0.45);
      g.gain.exponentialRampToValueAtTime(0.0004, start + dur);
      s.connect(lp); lp.connect(g); g.connect(this.master); g.connect(this.convThunder);
      s.start(start, Math.random() * 2);
      s.stop(start + dur + 0.1);
      setTimeout(() => { try { lp.disconnect(); g.disconnect(); } catch (_) {} }, (distanceSec + (start - t0) + dur) * 1000 + 500);
    }

    // Sub-bass pressure wave for close thunder
    const sub = ac.createOscillator(); sub.type = 'sine';
    sub.frequency.setValueAtTime(48, t0);
    sub.frequency.exponentialRampToValueAtTime(30, t0 + 2.2);
    const sg = ac.createGain();
    sg.gain.setValueAtTime(0.0001, t0);
    sg.gain.linearRampToValueAtTime(0.45 * intensity, t0 + 0.06);
    sg.gain.exponentialRampToValueAtTime(0.001, t0 + 2.4);
    sub.connect(sg); sg.connect(this.master);
    sub.start(t0); sub.stop(t0 + 2.5);
  }

  footstep(surface = 'cement', run = 0) {
    if (!this.ready) return;
    const ac = this.ac, t = ac.currentTime;
    const g = ac.createGain();
    const rev = ac.createGain(); rev.gain.value = (this.zone === 'stairwell' || this.zone === 'foyer') ? 0.85 : 0.3;
    g.connect(this.master); g.connect(rev); rev.connect(this.reverbSend);

    const vol = (0.22 + run * 0.16);
    if (surface === 'wood') {
      // hollow thud + occasional floorboard creak
      const o = ac.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(58, t + 0.08);
      g.gain.setValueAtTime(vol * 0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      o.connect(g); o.start(t); o.stop(t + 0.13);
      if (Math.random() < 0.34) {
        const c = ac.createOscillator(); c.type = 'sawtooth';
        const f0 = 290 + Math.random() * 130;
        c.frequency.setValueAtTime(f0, t + 0.02);
        c.frequency.linearRampToValueAtTime(f0 * 0.78, t + 0.19);
        const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 950; bp.Q.value = 9;
        const cg = ac.createGain();
        cg.gain.setValueAtTime(0.0001, t + 0.02); cg.gain.linearRampToValueAtTime(0.038 + run * 0.02, t + 0.05);
        cg.gain.exponentialRampToValueAtTime(0.0005, t + 0.23);
        c.connect(bp); bp.connect(cg); cg.connect(this.master); cg.connect(rev);
        c.start(t + 0.02); c.stop(t + 0.26);
      }
    } else if (surface === 'wet') {
      // wet shoe slap + water splash
      const s = ac.createBufferSource(); s.buffer = this.whiteBuf;
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1450 + Math.random() * 500; bp.Q.value = 1.1;
      g.gain.setValueAtTime(vol * 1.1, t);
      g.gain.exponentialRampToValueAtTime(vol * 0.25, t + 0.035);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      s.connect(bp); bp.connect(g); s.start(t, Math.random(), 0.16);
    } else if (surface === 'tile' || surface === 'terrazzo') {
      const s = ac.createBufferSource(); s.buffer = this.whiteBuf;
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2100 + Math.random() * 600; bp.Q.value = 2.2;
      g.gain.setValueAtTime(vol * 0.85, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      s.connect(bp); bp.connect(g); s.start(t, Math.random(), 0.06);
      const o = ac.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(115, t);
      const og = ac.createGain(); og.gain.setValueAtTime(vol * 0.7, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      o.connect(og); og.connect(this.master); o.start(t); o.stop(t + 0.09);
    } else {
      // concrete stairwell thud (echoes up stairwell!)
      const s = ac.createBufferSource(); s.buffer = this.brownBuf;
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520 + Math.random() * 150;
      g.gain.setValueAtTime(vol * 1.15, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
      s.connect(lp); lp.connect(g); s.start(t, Math.random(), 0.14);
      const o = ac.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(92, t); o.frequency.exponentialRampToValueAtTime(50, t + 0.09);
      const og = ac.createGain(); og.gain.setValueAtTime(vol * 0.75, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      o.connect(og); og.connect(this.master); o.start(t); o.stop(t + 0.12);
    }
    setTimeout(() => { try { rev.disconnect(); } catch (_) {} }, 3500);
  }

  doorSwing(pos, opening, metal) {
    if (!this.ready) return;
    const ac = this.ac, t = ac.currentTime;
    const { panner } = this.makePanner(pos, 1.8, 30, 1.4);

    // latch clunk
    const latch = ac.createBufferSource(); latch.buffer = this.whiteBuf;
    const llp = ac.createBiquadFilter(); llp.type = 'lowpass'; llp.frequency.value = metal ? 1800 : 900;
    const lg = ac.createGain(); lg.gain.setValueAtTime(metal ? 0.5 : 0.28, t); lg.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
    latch.connect(llp); llp.connect(lg); lg.connect(panner);
    latch.start(t, Math.random(), 0.09);

    // hinge creak (FM modulated sawtooth through resonant bandpass)
    const dur = metal ? 0.95 : 0.65 + Math.random() * 0.35;
    const o = ac.createOscillator(); o.type = 'sawtooth';
    const f0 = metal ? 165 + Math.random() * 40 : 210 + Math.random() * 90;
    o.frequency.setValueAtTime(f0, t + 0.04);
    o.frequency.linearRampToValueAtTime(f0 * (opening ? 1.35 : 0.82), t + dur * 0.5);
    o.frequency.linearRampToValueAtTime(f0 * (opening ? 1.05 : 0.68), t + dur);
    const lfo = ac.createOscillator(); lfo.frequency.value = 22 + Math.random() * 14;
    const lgMod = ac.createGain(); lgMod.gain.value = 22;
    lfo.connect(lgMod); lgMod.connect(o.frequency);
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = metal ? 780 : 1050; bp.Q.value = 7;
    const cg = ac.createGain();
    cg.gain.setValueAtTime(0.0005, t + 0.04);
    cg.gain.linearRampToValueAtTime(metal ? 0.24 : 0.11, t + 0.15);
    cg.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(bp); bp.connect(cg); cg.connect(panner);
    o.start(t + 0.04); o.stop(t + dur + 0.05);
    lfo.start(t + 0.04); lfo.stop(t + dur + 0.05);

    if (metal && !opening) {
      // iron gate clang on close
      for (const fr of [310, 493, 860]) {
        const mo = ac.createOscillator(); mo.type = 'sine'; mo.frequency.value = fr;
        const mg = ac.createGain(); mg.gain.setValueAtTime(0.12, t + dur * 0.85); mg.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.85 + 0.45);
        mo.connect(mg); mg.connect(panner);
        mo.start(t + dur * 0.85); mo.stop(t + dur * 0.85 + 0.5);
      }
    }
    setTimeout(() => { try { panner.disconnect(); } catch (_) {} }, (dur + 1.5) * 1000);
  }

  chainRattle(pos) {
    if (!this.ready) return;
    const ac = this.ac, t0 = ac.currentTime;
    const { panner } = this.makePanner(pos, 1.6, 24, 1.5);
    for (let i = 0; i < 9; i++) {
      const t = t0 + i * (0.035 + Math.random() * 0.025);
      const s = ac.createBufferSource(); s.buffer = this.whiteBuf;
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2800 + Math.random() * 2800; bp.Q.value = 9;
      const g = ac.createGain(); g.gain.setValueAtTime(0.32, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.035);
      s.connect(bp); bp.connect(g); g.connect(panner);
      s.start(t, Math.random(), 0.05);
    }
    // heavy door rattle thud
    const o = ac.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(85, t0);
    const g = ac.createGain(); g.gain.setValueAtTime(0.45, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.16);
    o.connect(g); g.connect(panner); o.start(t0); o.stop(t0 + 0.2);
    setTimeout(() => { try { panner.disconnect(); } catch (_) {} }, 2000);
  }

  clap() {
    if (!this.ready) return;
    const ac = this.ac, t = ac.currentTime;
    for (const off of [0, 0.014]) {
      const s = ac.createBufferSource(); s.buffer = this.whiteBuf;
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1350 + off * 50000; bp.Q.value = 1.3;
      const g = ac.createGain(); g.gain.setValueAtTime(off === 0 ? 0.55 : 0.42, t + off); g.gain.exponentialRampToValueAtTime(0.001, t + off + 0.032);
      s.connect(bp); bp.connect(g); g.connect(this.master);
      const rev = ac.createGain(); rev.gain.value = 1.4; g.connect(rev); rev.connect(this.reverbSend);
      s.start(t + off, Math.random(), 0.05);
    }
  }

  // Soft wooden drawer slide / scrape sound
  drawerSlide(pos, opening = true) {
    if (!this.ready) return;
    const ac = this.ac, t = ac.currentTime;
    const { panner } = this.makePanner(pos, 1.2, 14, 1.5);
    const s = ac.createBufferSource(); s.buffer = this.whiteBuf; s.loop = true;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(opening ? 420 : 520, t); bp.frequency.linearRampToValueAtTime(opening ? 780 : 340, t + 0.34); bp.Q.value = 2.2;
    const g = ac.createGain(); g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(0.22, t + 0.06); g.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
    s.connect(bp); bp.connect(g); g.connect(panner); s.start(t, Math.random() * 2); s.stop(t + 0.42);
    this.switchClick(false);
  }

  woodCreak(pos, opening = true) {
    if (!this.ready) return;
    const ac = this.ac, t = ac.currentTime;
    const { panner } = this.makePanner(pos, 1.2, 16, 1.5);
    const o = ac.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(opening ? 155 : 190, t);
    o.frequency.linearRampToValueAtTime(opening ? 235 : 130, t + 0.28);
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 620; lp.Q.value = 3;
    const g = ac.createGain(); g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(0.055, t + 0.05); g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    o.connect(lp); lp.connect(g); g.connect(panner); o.start(t); o.stop(t + 0.4);
  }

  scrape(pos) {
    if (!this.ready) return;
    const ac = this.ac, t = ac.currentTime;
    const { panner } = this.makePanner(pos, 1.5, 18, 1.4);
    const s = ac.createBufferSource(); s.buffer = this.whiteBuf; s.loop = true;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 260; bp.Q.value = 1.1;
    const g = ac.createGain(); g.gain.setValueAtTime(0.001, t); g.gain.linearRampToValueAtTime(0.32, t + 0.1); g.gain.exponentialRampToValueAtTime(0.001, t + 0.75);
    s.connect(bp); bp.connect(g); g.connect(panner); s.start(t, Math.random()); s.stop(t + 0.8);
  }

  paper() {
    if (!this.ready) return;
    const ac = this.ac, t = ac.currentTime;
    for (const off of [0, 0.06, 0.13]) {
      const s = ac.createBufferSource(); s.buffer = this.whiteBuf;
      const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2400;
      const g = ac.createGain(); g.gain.setValueAtTime(0.14, t + off); g.gain.exponentialRampToValueAtTime(0.001, t + off + 0.045);
      s.connect(hp); hp.connect(g); g.connect(this.master);
      s.start(t + off, Math.random(), 0.06);
    }
  }

  pickup() {
    if (!this.ready) return;
    const ac = this.ac, t = ac.currentTime;
    for (const [f, off] of [[880, 0], [1320, 0.055]]) {
      const o = ac.createOscillator(); o.type = 'triangle'; o.frequency.value = f;
      const g = ac.createGain(); g.gain.setValueAtTime(0.12, t + off); g.gain.exponentialRampToValueAtTime(0.001, t + off + 0.12);
      o.connect(g); g.connect(this.master); o.start(t + off); o.stop(t + off + 0.13);
    }
  }

  batteryLoad() {
    if (!this.ready) return;
    this.switchClick();
    const ac = this.ac, t = ac.currentTime;
    const o = ac.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(660, t + 0.12);
    const g = ac.createGain(); g.gain.setValueAtTime(0.14, t + 0.02); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(g); g.connect(this.master); o.start(t + 0.02); o.stop(t + 0.22);
  }

  unlockClick() {
    if (!this.ready) return;
    const ac = this.ac, t = ac.currentTime;
    for (const [f, off] of [[1800, 0], [1200, 0.09], [2400, 0.16]]) {
      const o = ac.createOscillator(); o.type = 'square'; o.frequency.value = f;
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
      const g = ac.createGain(); g.gain.setValueAtTime(0.09, t + off); g.gain.exponentialRampToValueAtTime(0.001, t + off + 0.035);
      o.connect(lp); lp.connect(g); g.connect(this.master); o.start(t + off); o.stop(t + off + 0.04);
    }
  }

  relayClick(pos, turningOn = true) {
    if (!this.ready) return;
    const ac = this.ac, t = ac.currentTime;
    const { panner } = this.makePanner(pos, 1.2, 22, 1.7);
    const s = ac.createBufferSource(); s.buffer = this.whiteBuf;
    const hp = ac.createBiquadFilter(); hp.type = 'bandpass'; hp.frequency.value = turningOn ? 2600 : 2100; hp.Q.value = 4;
    const g = ac.createGain(); g.gain.setValueAtTime(0.55, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.022);
    s.connect(hp); hp.connect(g); g.connect(panner);
    s.start(t, Math.random(), 0.03);
    const o = ac.createOscillator(); o.frequency.value = turningOn ? 1600 : 1150;
    const og = ac.createGain(); og.gain.setValueAtTime(0.12, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.02);
    o.connect(og); og.connect(panner); o.start(t); o.stop(t + 0.025);
    setTimeout(() => { try { panner.disconnect(); } catch (_) {} }, 1200);
  }

  switchClick(local = true) {
    if (!this.ready) return;
    const ac = this.ac, t = ac.currentTime;
    const s = ac.createBufferSource(); s.buffer = this.whiteBuf;
    const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3000; bp.Q.value = 3;
    const g = ac.createGain(); g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.018);
    s.connect(bp); bp.connect(g); g.connect(this.master);
    s.start(t, Math.random(), 0.025);
  }

  // Mysterious water pipe knock echoing through riser pipes
  pipeKnock(pos) {
    if (!this.ready) return;
    const ac = this.ac, t0 = ac.currentTime;
    const { panner } = this.makePanner(pos, 3.5, 50, 1.1);
    const hits = [0, 0.32, 0.47 + Math.random() * 0.06];
    for (const h of hits) {
      const t = t0 + h;
      for (const fr of [430, 690, 1120]) {
        const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = fr * (0.97 + Math.random() * 0.06);
        const g = ac.createGain();
        g.gain.setValueAtTime(fr === 430 ? 0.4 : 0.14, t);
        g.gain.exponentialRampToValueAtTime(0.0008, t + 0.42);
        o.connect(g); g.connect(panner);
        o.start(t); o.stop(t + 0.46);
      }
    }
    setTimeout(() => { try { panner.disconnect(); } catch (_) {} }, 4500);
  }

  distantDogBark() {
    if (!this.ready) return;
    const ac = this.ac, t0 = ac.currentTime;
    const pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
    const out = pan || ac.createGain();
    if (pan) { pan.pan.value = Math.random() * 1.6 - 0.8; pan.connect(this.master); }
    else out.connect(this.master);
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 950;
    lp.connect(out);
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      const t = t0 + i * 0.34;
      const o = ac.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(360, t); o.frequency.exponentialRampToValueAtTime(520, t + 0.04); o.frequency.exponentialRampToValueAtTime(300, t + 0.13);
      const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 760; bp.Q.value = 4;
      const g = ac.createGain(); g.gain.setValueAtTime(0.0005, t); g.gain.linearRampToValueAtTime(0.06, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0005, t + 0.15);
      o.connect(bp); bp.connect(g); g.connect(lp);
      o.start(t); o.stop(t + 0.18);
    }
    setTimeout(() => { try { out.disconnect(); } catch (_) {} }, 3500);
  }
}

// Soft wall clock tick (spatialized)
AudioEngine.prototype.clockTick = function(pos) {
  if (!this.ready) return;
  const ac = this.ac, t = ac.currentTime;
  const { panner } = this.makePanner(pos, 0.8, 9, 1.8);
  const s = ac.createBufferSource(); s.buffer = this.whiteBuf;
  const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3400; bp.Q.value = 5;
  const g = ac.createGain(); g.gain.setValueAtTime(0.22, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.012);
  s.connect(bp); bp.connect(g); g.connect(panner);
  s.start(t, Math.random(), 0.02);
  setTimeout(() => { try { panner.disconnect(); } catch (_) {} }, 600);
};
