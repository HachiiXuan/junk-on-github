import * as THREE from 'three';

/**
 * Procedural war audio. Everything is synthesised with the Web Audio API:
 * layered rifle cracks, saturated sub-heavy explosions, laser zaps, portal
 * sweeps, continuous drone / manta beam machinery and a low battle bed.
 */
export class WarAudio {
  constructor() {
    this.ctx = null;
    this.started = false;
    this.enabled = true;
    this.intensity = 0.2;
    this._right = new THREE.Vector3();
    this._last = {};
    this.mgUntil = 0;
    this.volleyUntil = 0;
    this.mgTimer = 0;
    this.volleyTimer = 0;
    this.distantTimer = 2;
    this.droneGain = null;
    this.mantaGain = null;
    this.warGain = null;
    this.master = null;
    this.volume = 0.85;
  }

  start() {
    if (this.started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch (e) {
      console.warn('audio unavailable', e);
      return;
    }
    const ctx = this.ctx;
    this.started = true;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 20;
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.3;
    comp.connect(ctx.destination);

    this.master = ctx.createGain();
    this.master.gain.value = this.enabled ? this.volume : 0;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyserData = new Float32Array(this.analyser.fftSize);
    this.master.connect(this.analyser);
    this.analyser.connect(comp);

    this.dry = ctx.createGain();
    this.dry.gain.value = 0.92;
    this.dry.connect(this.master);

    // reverb
    const convolver = ctx.createConvolver();
    convolver.buffer = this._impulse(2.8, 2.6);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    this.verbSend = ctx.createGain();
    this.verbSend.gain.value = 1;
    this.verbSend.connect(convolver);
    convolver.connect(wet);
    wet.connect(this.master);

    this.noise = this._noiseBuffer(2.5, false);
    this.brown = this._noiseBuffer(6, true);

    // low battle bed ---------------------------------------------------------
    const bed = ctx.createBufferSource();
    bed.buffer = this.brown;
    bed.loop = true;
    const bedLP = ctx.createBiquadFilter();
    bedLP.type = 'lowpass';
    bedLP.frequency.value = 120;
    const bedGain = ctx.createGain();
    bedGain.gain.value = 0.30;
    bed.connect(bedLP).connect(bedGain).connect(this.dry);
    bed.start();

    this.warGain = ctx.createGain();
    this.warGain.gain.value = 0.08;
    const war = ctx.createBufferSource();
    war.buffer = this.brown;
    war.loop = true;
    war.playbackRate.value = 0.75;
    const warLP = ctx.createBiquadFilter();
    warLP.type = 'lowpass';
    warLP.frequency.value = 85;
    war.connect(warLP).connect(this.warGain).connect(this.dry);
    war.start();

    // continuous sub pressure
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = 34;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.035;
    const subLfo = ctx.createOscillator();
    subLfo.frequency.value = 0.06;
    const subLfoGain = ctx.createGain();
    subLfoGain.gain.value = 0.018;
    subLfo.connect(subLfoGain).connect(subGain.gain);
    sub.connect(subGain).connect(this.dry);
    sub.start();
    subLfo.start();

    // wind -------------------------------------------------------------------
    const wind = ctx.createBufferSource();
    wind.buffer = this.noise;
    wind.loop = true;
    const windBP = ctx.createBiquadFilter();
    windBP.type = 'bandpass';
    windBP.frequency.value = 480;
    windBP.Q.value = 0.6;
    const windGain = ctx.createGain();
    windGain.gain.value = 0.018;
    const windLfo = ctx.createOscillator();
    windLfo.frequency.value = 0.07;
    const windLfoGain = ctx.createGain();
    windLfoGain.gain.value = 0.012;
    windLfo.connect(windLfoGain).connect(windGain.gain);
    wind.connect(windBP).connect(windGain).connect(this.dry);
    wind.start();
    windLfo.start();

    this._buildDroneLoop();
    this._buildMantaLoop();

    if (ctx.state === 'suspended') ctx.resume();
  }

  _impulse(seconds, decay) {
    const ctx = this.ctx;
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, decay);
        data[i] = (Math.random() * 2 - 1) * env * (1 + Math.sin(t * 40 + ch) * 0.1);
      }
    }
    return buf;
  }

  _noiseBuffer(seconds, brown) {
    const ctx = this.ctx;
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = ctx.createBuffer(1, len, rate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * white) / 1.02;
        data[i] = last * 3.2;
      } else {
        data[i] = white;
      }
    }
    return buf;
  }

  _curve(k) {
    const n = 1024;
    const c = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / n) * 2 - 1;
      c[i] = Math.tanh(x * k);
    }
    return c;
  }

  setEnabled(v) {
    this.enabled = !!v;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.enabled ? this.volume : 0, this.ctx.currentTime, 0.05);
    }
  }

  _spatial(x, y, z, camera) {
    if (!camera) return { gain: 0.5, pan: 0, dist: 0 };
    const dx = x - camera.position.x;
    const dy = y - camera.position.y;
    const dz = z - camera.position.z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
    this._right.set(1, 0, 0).applyQuaternion(camera.quaternion);
    const pan = Math.max(-1, Math.min(1, (dx * this._right.x + dz * this._right.z) / Math.max(1, dist))) * 0.85;
    const gain = 1 / (1 + dist / 300);
    return { gain, pan, dist };
  }

  _voice(volume, pan, send = 0.15) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.value = 0;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    g.connect(p);
    p.connect(this.dry);
    if (send > 0) {
      const s = ctx.createGain();
      s.gain.value = send;
      p.connect(s);
      s.connect(this.verbSend);
    }
    return { node: g, pan: p, volume };
  }

  _throttle(key, interval) {
    const now = this.ctx.currentTime;
    if ((this._last[key] || 0) + interval > now) return false;
    this._last[key] = now;
    return true;
  }

  // ---- event entry point ---------------------------------------------------
  event(name, x, y, z, opts = {}, camera) {
    if (!this.started || !this.enabled || !this.ctx) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();
    const sp = this._spatial(x || 0, y || 0, z || 0, camera);
    try {
      switch (name) {
        case 'shot': this._shot(sp, opts); break;
        case 'laser': this._laser(sp); break;
        case 'melee': this._melee(sp); break;
        case 'jump': this._whoosh(sp); break;
        case 'explosion': this._explosion(sp, opts); break;
        case 'mg': this._mg(sp); break;
        case 'support': this._support(sp, opts); break;
        case 'level': this._levelUp(); break;
        case 'playerDeath': this._death(); break;
        default: break;
      }
    } catch (e) {
      // never let audio break the battle
    }
  }

  // ---- individual sounds ---------------------------------------------------
  _shot(sp, opts) {
    if (sp.dist > 3200) return;
    if (!this._throttle('shot', 0.03)) return;
    const rocket = opts.type === 1;
    if (rocket) {
      if (!this._throttle('rocket', 0.09)) return;
      this._rocketLaunch(sp);
      return;
    }
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const v = this._voice(1, sp.pan, 0.10);
    const vol = 0.34 * sp.gain * (0.7 + Math.random() * 0.5);
    v.node.gain.setValueAtTime(0, t);
    v.node.gain.linearRampToValueAtTime(vol, t + 0.002);
    v.node.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    const noise = ctx.createBufferSource();
    noise.buffer = this.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 380;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1500 + Math.random() * 1100 - (opts.faction === 1 ? 300 : 0);
    bp.Q.value = 1.1;
    noise.connect(hp).connect(bp).connect(v.node);
    noise.start(t, Math.random() * 1.5, 0.15);
    // low body
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(120, t);
    osc.frequency.exponentialRampToValueAtTime(52, t + 0.09);
    const og = ctx.createGain();
    og.gain.setValueAtTime(vol * 0.9, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    osc.connect(og).connect(v.node);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  _rocketLaunch(sp) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const v = this._voice(1, sp.pan, 0.2);
    const vol = 0.3 * sp.gain;
    v.node.gain.setValueAtTime(0.0001, t);
    v.node.gain.linearRampToValueAtTime(vol, t + 0.02);
    v.node.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    const noise = ctx.createBufferSource();
    noise.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(500, t);
    bp.frequency.exponentialRampToValueAtTime(2400, t + 0.35);
    bp.Q.value = 0.9;
    noise.connect(bp).connect(v.node);
    noise.start(t, Math.random(), 0.5);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(90, t);
    osc.frequency.exponentialRampToValueAtTime(45, t + 0.4);
    const og = ctx.createGain();
    og.gain.value = vol * 0.6;
    osc.connect(og).connect(v.node);
    osc.start(t);
    osc.stop(t + 0.5);
  }

  _laser(sp) {
    if (sp.dist > 2600 || !this._throttle('laser', 0.045)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const v = this._voice(1, sp.pan, 0.25);
    const vol = 0.16 * sp.gain;
    v.node.gain.setValueAtTime(0, t);
    v.node.gain.linearRampToValueAtTime(vol, t + 0.004);
    v.node.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1400, t);
    osc.frequency.exponentialRampToValueAtTime(240, t + 0.18);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 900;
    bp.Q.value = 2.5;
    osc.connect(bp).connect(v.node);
    osc.start(t);
    osc.stop(t + 0.22);
    const zap = ctx.createBufferSource();
    zap.buffer = this.noise;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2200;
    const zg = ctx.createGain();
    zg.gain.setValueAtTime(vol * 0.8, t);
    zg.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    zap.connect(hp).connect(zg).connect(v.node);
    zap.start(t, Math.random(), 0.09);
  }

  _melee(sp) {
    if (sp.dist > 1200 || !this._throttle('melee', 0.07)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const v = this._voice(1, sp.pan, 0.12);
    const vol = 0.2 * sp.gain;
    v.node.gain.setValueAtTime(0, t);
    v.node.gain.linearRampToValueAtTime(vol, t + 0.01);
    v.node.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    const noise = ctx.createBufferSource();
    noise.buffer = this.noise;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(600, t);
    lp.frequency.exponentialRampToValueAtTime(140, t + 0.2);
    noise.connect(lp).connect(v.node);
    noise.start(t, Math.random(), 0.24);
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(75, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.16);
    const og = ctx.createGain();
    og.gain.value = vol * 0.8;
    osc.connect(og).connect(v.node);
    osc.start(t);
    osc.stop(t + 0.2);
  }

  _whoosh(sp) {
    if (sp.dist > 1800 || !this._throttle('whoosh', 0.2)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const v = this._voice(1, sp.pan, 0.3);
    v.node.gain.setValueAtTime(0.0001, t);
    v.node.gain.linearRampToValueAtTime(0.14 * sp.gain, t + 0.08);
    v.node.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    const noise = ctx.createBufferSource();
    noise.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(300, t);
    bp.frequency.exponentialRampToValueAtTime(1800, t + 0.45);
    bp.Q.value = 1.4;
    noise.connect(bp).connect(v.node);
    noise.start(t, Math.random(), 0.55);
  }

  _explosion(sp, opts) {
    if (sp.dist > 9000) return;
    if (!this._throttle('explosion', 0.055)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const artillery = opts.kind === 3;
    const size = artillery ? 2.4 : Math.max(0.6, Math.min(1.8, (opts.radius || 8) / 14));
    this.intensity = Math.min(1, this.intensity + 0.08);

    const v = this._voice(1, sp.pan, artillery ? 0.6 : 0.4);
    const vol = (artillery ? 0.65 : 0.4) * sp.gain * size;
    v.node.gain.setValueAtTime(0, t);
    v.node.gain.linearRampToValueAtTime(vol, t + 0.006);
    v.node.gain.exponentialRampToValueAtTime(0.0001, t + (artillery ? 2.6 : 1.15));

    // distance muffle
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = Math.max(420, 6000 - sp.dist * 1.4);
    lp.connect(v.node);

    // sub boom
    const sub = ctx.createOscillator();
    sub.type = 'sine';
    const f0 = artillery ? 70 : 95;
    sub.frequency.setValueAtTime(f0, t);
    sub.frequency.exponentialRampToValueAtTime(26, t + (artillery ? 1.4 : 0.7));
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(vol * 1.5, t);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + (artillery ? 1.8 : 0.9));
    const shaper = ctx.createWaveShaper();
    shaper.curve = this._curve(2.6);
    sub.connect(sg).connect(shaper).connect(lp);
    sub.start(t);
    sub.stop(t + 2.0);

    // main noise body
    const noise = ctx.createBufferSource();
    noise.buffer = this.noise;
    noise.playbackRate.value = artillery ? 0.7 : 0.95;
    const nlp = ctx.createBiquadFilter();
    nlp.type = 'lowpass';
    nlp.frequency.setValueAtTime(artillery ? 1200 : 1800, t);
    nlp.frequency.exponentialRampToValueAtTime(90, t + (artillery ? 2.2 : 0.9));
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(vol * 0.9, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + (artillery ? 2.2 : 1.0));
    noise.connect(nlp).connect(ng).connect(lp);
    noise.start(t, Math.random() * 0.15, artillery ? 2.3 : 1.2);

    // debris crackle
    const crack = ctx.createBufferSource();
    crack.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600;
    bp.Q.value = 0.8;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(vol * 0.35, t + 0.05);
    cg.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      crack.connect(bp).connect(cg).connect(v.node);
    crack.start(t + 0.03, Math.random() * 0.15, 0.5);
  }

  _mg(sp) {
    if (sp.dist > 2600 || !this._throttle('mg', 0.05)) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const v = this._voice(1, sp.pan, 0.15);
    const vol = 0.24 * sp.gain;
    v.node.gain.setValueAtTime(0, t);
    v.node.gain.linearRampToValueAtTime(vol, t + 0.002);
    v.node.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    const noise = ctx.createBufferSource();
    noise.buffer = this.noise;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    noise.connect(lp).connect(v.node);
    noise.start(t, Math.random(), 0.1);
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(90, t);
    osc.frequency.exponentialRampToValueAtTime(40, t + 0.08);
    const og = ctx.createGain();
    og.gain.setValueAtTime(vol * 1.2, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    osc.connect(og).connect(v.node);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  _support(sp, opts) {
    const name = opts.name;
    if (name === 'cannon_fire') {
      if (!this._throttle('cannonFire', 0.15)) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const v = this._voice(1, sp.pan, 0.7);
      const vol = 0.8 * sp.gain;
      v.node.gain.setValueAtTime(0, t);
      v.node.gain.linearRampToValueAtTime(vol, t + 0.01);
      v.node.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(58, t);
      sub.frequency.exponentialRampToValueAtTime(24, t + 1.8);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(vol * 1.4, t);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
      const shaper = ctx.createWaveShaper();
      shaper.curve = this._curve(3.2);
      sub.connect(sg).connect(shaper).connect(v.node);
      sub.start(t);
      sub.stop(t + 2.4);
      const noise = ctx.createBufferSource();
      noise.buffer = this.noise;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1600, t);
      lp.frequency.exponentialRampToValueAtTime(120, t + 2.0);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(vol * 0.8, t);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
      noise.connect(lp).connect(ng).connect(v.node);
      noise.start(t, Math.random() * 0.1, 2.2);
      this.intensity = Math.min(1, this.intensity + 0.15);
    } else if (name === 'manta_in' || name === 'manta_out') {
      if (!this._throttle('portal', 0.4)) return;
      this._portal(sp);
    } else if (name === 'drone_deploy') {
      this._supportWhine(sp);
    } else if (name === 'drone_volley') {
      this.volleyUntil = this.ctx.currentTime + 5;
      this.volleyTimer = 0;
    } else if (name === 'drone_mg') {
      this.mgUntil = this.ctx.currentTime + 4;
      this.mgTimer = 0;
    }
  }

  _portal(sp) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const v = this._voice(1, sp.pan, 0.7);
    const vol = 0.32 * sp.gain;
    v.node.gain.setValueAtTime(0.0001, t);
    v.node.gain.linearRampToValueAtTime(vol, t + 0.35);
    v.node.gain.exponentialRampToValueAtTime(0.0001, t + 1.8);
    const noise = ctx.createBufferSource();
    noise.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(180, t);
    bp.frequency.exponentialRampToValueAtTime(2800, t + 1.1);
    bp.Q.value = 3.5;
    noise.connect(bp).connect(v.node);
    noise.start(t, Math.random() * 0.2, 1.9);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(55, t);
    osc.frequency.linearRampToValueAtTime(220, t + 1.4);
    const og = ctx.createGain();
    og.gain.value = vol * 0.35;
    osc.connect(og).connect(v.node);
    osc.start(t);
    osc.stop(t + 1.9);
  }

  _supportWhine(sp) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const v = this._voice(1, sp.pan, 0.35);
    v.node.gain.setValueAtTime(0.0001, t);
    v.node.gain.linearRampToValueAtTime(0.18 * sp.gain, t + 0.4);
    v.node.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(70, t);
    osc.frequency.linearRampToValueAtTime(240, t + 1.2);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    osc.connect(lp).connect(v.node);
    osc.start(t);
    osc.stop(t + 1.7);
  }

  _levelUp() {
    if (!this.started || !this.enabled) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const v = this._voice(1, 0, 0.8);
    v.node.gain.setValueAtTime(0.0001, t);
    v.node.gain.linearRampToValueAtTime(0.2, t + 0.3);
    v.node.gain.linearRampToValueAtTime(0.12, t + 1.4);
    v.node.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
    for (const [freq, when] of [[110, 0], [146.8, 0.32], [82.4, 0.75]]) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + when);
      g.gain.linearRampToValueAtTime(0.5, t + when + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, t + when + 1.6);
      osc.connect(g).connect(v.node);
      osc.start(t + when);
      osc.stop(t + when + 1.7);
    }
  }

  _death() {
    if (!this.started) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const v = this._voice(1, 0, 0.35);
    v.node.gain.setValueAtTime(0.18, t);
    v.node.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
    const osc = ctx.createOscillator();
    osc.frequency.setValueAtTime(120, t);
    osc.frequency.exponentialRampToValueAtTime(32, t + 1.8);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2000, t);
    lp.frequency.exponentialRampToValueAtTime(200, t + 2);
    osc.connect(lp).connect(v.node);
    osc.start(t);
    osc.stop(t + 2.2);
  }

  // ---- continuous support layers -----------------------------------------
  _buildDroneLoop() {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.dry);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 380;
    filter.Q.value = 3;
    filter.connect(gain);
    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 47;
    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 94;
    const rot = ctx.createOscillator();
    rot.frequency.value = 11;
    const rotGain = ctx.createGain();
    rotGain.gain.value = 0.35;
    const rotor = ctx.createGain();
    rotor.gain.value = 0.5;
    rot.connect(rotGain).connect(rotor.gain);
    osc1.connect(rotor);
    osc2.connect(rotor);
    rotor.connect(filter);
    const noise = ctx.createBufferSource();
    noise.buffer = this.noise;
    noise.loop = true;
    const nbp = ctx.createBiquadFilter();
    nbp.type = 'bandpass';
    nbp.frequency.value = 460;
    nbp.Q.value = 0.7;
    const ng = ctx.createGain();
    ng.gain.value = 0.12;
    noise.connect(nbp).connect(ng).connect(filter);
    osc1.start();
    osc2.start();
    rot.start();
    noise.start();
    this.droneGain = gain;
    this.droneFilter = filter;
  }

  _buildMantaLoop() {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.dry);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 700;
    filter.connect(gain);
    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 62;
    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.value = 124;
    const og = ctx.createGain();
    og.gain.value = 0.28;
    osc1.connect(og);
    osc2.connect(og);
    og.connect(filter);
    const noise = ctx.createBufferSource();
    noise.buffer = this.noise;
    noise.loop = true;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1600;
    const ng = ctx.createGain();
    ng.gain.value = 0.18;
    noise.connect(hp).connect(ng).connect(filter);
    osc1.start();
    osc2.start();
    noise.start();
    this.mantaGain = gain;
    this.mantaFilter = filter;
    this.mantaPanner = null;
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  }

  level() {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.analyserData);
    let sum = 0;
    for (let i = 0; i < this.analyserData.length; i++) sum += this.analyserData[i] * this.analyserData[i];
    return Math.sqrt(sum / this.analyserData.length);
  }

  update(dt, game) {
    if (!this.started) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    this.intensity = Math.max(0.1, this.intensity * Math.exp(-dt * 0.25));

    const sim = game?.sim;
    const level = sim?.level || 1;
    if (this.warGain) {
      const target = 0.055 + this.intensity * 0.13 + (level - 1) * 0.024;
      this.warGain.gain.setTargetAtTime(target, now, 0.6);
    }

    // distant battle rumbles
    this.distantTimer -= dt;
    if (this.distantTimer <= 0 && this.enabled) {
      this.distantTimer = 1.2 + Math.random() * 3.4 / Math.max(0.3, this.intensity + level * 0.12);
      const pan = Math.random() * 1.6 - 0.8;
      const dist = 1200 + Math.random() * 2200;
      this._explosion({ gain: 0.4 / (1 + dist / 2500), pan, dist }, { kind: 1, radius: 8 });
    }

    // drone loop
    if (this.droneGain && sim) {
      const st = sim.supports.drone;
      const active = st && st.active && st.state !== 'hidden';
      let g = 0;
      let pan = 0;
      if (active && game.camera) {
        const dx = st.x - game.camera.position.x;
        const dz = st.z - game.camera.position.z;
        const dist = Math.hypot(dx, dz);
        g = 0.085 / (1 + dist / 900);
        this._right.set(1, 0, 0).applyQuaternion(game.camera.quaternion);
        pan = Math.max(-1, Math.min(1, (dx * this._right.x + dz * this._right.z) / Math.max(1, dist)));
      }
      this.droneGain.gain.setTargetAtTime(g, now, 0.4);
      if (this.droneFilter) this.droneFilter.frequency.setTargetAtTime(300 + g * 2500, now, 0.5);
      void pan;
    }

    // manta beam loop
    if (this.mantaGain && sim) {
      const m = sim.supports.manta;
      const active = m && (m.state === 'flying');
      let g = 0;
      if (active && game.camera) {
        const dx = m.x - game.camera.position.x;
        const dz = m.z - game.camera.position.z;
        const dist = Math.hypot(dx, dz);
        g = 0.16 / (1 + dist / 800);
        this._right.set(1, 0, 0).applyQuaternion(game.camera.quaternion);
        const pan = Math.max(-1, Math.min(1, (dx * this._right.x + dz * this._right.z) / Math.max(1, dist)));
        if (!this.mantaPanner) {
          this.mantaPanner = ctx.createStereoPanner();
          this.mantaGain.disconnect();
          this.mantaGain.connect(this.mantaPanner);
          this.mantaPanner.connect(this.dry);
        }
        this.mantaPanner.pan.setTargetAtTime(pan, now, 0.3);
      }
      this.mantaGain.gain.setTargetAtTime(g, now, 0.3);
    }

    // drone MG burst
    if (now < this.mgUntil) {
      this.mgTimer -= dt;
      if (this.mgTimer <= 0) {
        this.mgTimer = 0.055;
        const st = sim?.supports.drone;
        if (st) {
          const sp = this._spatial(st.x, st.y, st.z, game.camera);
          this._mg(sp);
        }
      }
    }

    // missile volley launch chatter
    if (now < this.volleyUntil) {
      this.volleyTimer -= dt;
      if (this.volleyTimer <= 0) {
        this.volleyTimer = 0.12;
        const st = sim?.supports.drone;
        if (st) {
          const sp = this._spatial(st.x, st.y, st.z, game.camera);
          this._whoosh(sp);
        }
      }
    }
  }
}
