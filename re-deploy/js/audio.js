/* ============================================================
   RE-DEPLOY / audio.js
   Fully procedural Web Audio soundtrack + SFX
   ============================================================ */
(function () {
  'use strict';
  const RD = (window.RD = window.RD || {});
  const U = RD.u;
  const clamp = U.clamp;

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.ready = false;
      this.muted = false;
      this.master = null;
      this.sfxBus = null;
      this.ambBus = null;
      this.musicBus = null;
      this.reverb = null;
      this.noiseBuf = null;
      this.brownBuf = null;
      this.listenerPos = new THREE.Vector3();
      this.listenerRight = new THREE.Vector3(1, 0, 0);
      this.listenerForward = new THREE.Vector3(0, 0, -1);
      this.time = 0;
      this.radarActive = false;
      this.radarTimer = 0;
      this.radarSweepTimer = 0;
      this.ambientTimer = 3;
      this.musicTimer = 0;
      this.heartTimer = 0;
      this.lowHealth = false;
      this.alarmActive = false;
      this.alarmTimer = 0;
      this.charge = null;
      this.laser = null;
      this.chargePing = 0;
      this.intensity = 0;
      this._chord = 0;
      this._pad = [];
      this._lastStep = 0;
      this._dropRumble = null;
    }

    /* ---------------- setup ---------------- */
    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return true;
      }
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        this.ctx = new AC({ latencyHint: 'interactive' });
        const ctx = this.ctx;

        this.master = ctx.createGain();
        this.master.gain.value = 0.56;
        // Broadband low-end shaping, a little modern presence, then glue
        // compression + a limiter for weight without clipping.
        const lowShelf = ctx.createBiquadFilter();
        lowShelf.type = 'lowshelf';
        lowShelf.frequency.value = 115;
        lowShelf.gain.value = 4.2;
        const subPeak = ctx.createBiquadFilter();
        subPeak.type = 'peaking';
        subPeak.frequency.value = 58;
        subPeak.Q.value = 0.7;
        subPeak.gain.value = 2.8;
        const presence = ctx.createBiquadFilter();
        presence.type = 'highshelf';
        presence.frequency.value = 6800;
        presence.gain.value = 1.1;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -18;
        comp.knee.value = 12;
        comp.ratio.value = 3.4;
        comp.attack.value = 0.004;
        comp.release.value = 0.2;
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -2.5;
        limiter.knee.value = 0;
        limiter.ratio.value = 20;
        limiter.attack.value = 0.001;
        limiter.release.value = 0.07;
        // Gentle console-style saturation adds density and weight without
        // turning explosions into clipped digital noise.
        const sat = ctx.createWaveShaper();
        const curve = new Float32Array(2048);
        const drive = 1.35;
        for (let i = 0; i < curve.length; i++) {
          const x = (i / (curve.length - 1)) * 2 - 1;
          curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
        }
        sat.curve = curve;
        sat.oversample = '2x';
        this.master.connect(lowShelf);
        lowShelf.connect(subPeak);
        subPeak.connect(presence);
        presence.connect(comp);
        comp.connect(sat);
        sat.connect(limiter);
        limiter.connect(ctx.destination);

        this.sfxBus = ctx.createGain();
        this.sfxBus.gain.value = 1;
        this.sfxBus.connect(this.master);

        this.ambBus = ctx.createGain();
        this.ambBus.gain.value = 0.68;
        this.ambBus.connect(this.master);

        this.musicBus = ctx.createGain();
        this.musicBus.gain.value = 0.56;
        this.musicBus.connect(this.master);

        // procedural reverb
        this.reverb = ctx.createConvolver();
        this.reverb.buffer = this._makeIR(2.9);
        const revGain = ctx.createGain();
        revGain.gain.value = 0.28;
        this.reverb.connect(revGain);
        revGain.connect(this.master);

        this.noiseBuf = this._makeNoise(2.0, false);
        this.brownBuf = this._makeNoise(3.0, true);

        this.ready = true;
        this._startAmbience();
        this._startMusic();
        this.radarActive = true;
        this.radarTimer = 0.6;
        this.radarSweepTimer = 0.2;
        if (ctx.state === 'suspended') ctx.resume();
        return true;
      } catch (err) {
        console.warn('[audio] init failed', err);
        this.ready = false;
        return false;
      }
    }

    resume() {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    }

    setMuted(m) {
      this.muted = m;
      if (this.master) {
        this.master.gain.setTargetAtTime(m ? 0 : 0.56, this.ctx.currentTime, 0.05);
      }
    }

    setListener(camera) {
      this.listenerPos.setFromMatrixPosition(camera.matrixWorld);
      const e = camera.matrixWorld.elements;
      this.listenerRight.set(e[0], e[1], e[2]);
      this.listenerForward.set(-e[8], -e[9], -e[10]);
    }

    _makeNoise(seconds, brown) {
      const ctx = this.ctx;
      const len = Math.floor(ctx.sampleRate * seconds);
      const buf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        let last = 0;
        for (let i = 0; i < len; i++) {
          const white = Math.random() * 2 - 1;
          if (brown) {
            last = (last + 0.02 * white) / 1.02;
            d[i] = last * 3.2;
          } else {
            d[i] = white;
          }
        }
      }
      return buf;
    }

    _makeIR(seconds) {
      const ctx = this.ctx;
      const len = Math.floor(ctx.sampleRate * seconds);
      const buf = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = buf.getChannelData(ch);
        let lp = 0;
        for (let i = 0; i < len; i++) {
          const t = i / len;
          const decay = Math.pow(1 - t, 3.4);
          lp += (Math.random() * 2 - 1 - lp) * 0.22;
          d[i] = lp * decay * 0.8;
        }
      }
      return buf;
    }

    /* ---------------- routing ---------------- */
    _spatial(pos, vol) {
      if (!pos) return { vol, pan: 0, dist: 0 };
      const dx = pos.x - this.listenerPos.x;
      const dz = pos.z - this.listenerPos.z;
      const dy = (pos.y || 0) - this.listenerPos.y;
      const dist = Math.sqrt(dx * dx + dz * dz + dy * dy);
      const atten = 1 / (1 + dist * 0.055);
      const pan = clamp((dx * this.listenerRight.x + dz * this.listenerRight.z) / (dist + 1e-3), -1, 1);
      return { vol: vol * atten, pan: pan * 0.85, dist };
    }

    _out(pos, vol = 0.2, reverb = 0.12) {
      const ctx = this.ctx;
      const s = this._spatial(pos, vol);
      if (s.vol < 0.0008) return null;
      const input = ctx.createGain();
      input.gain.value = s.vol;
      const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (panner) {
        panner.pan.value = s.pan;
        input.connect(panner);
        panner.connect(this.sfxBus);
      } else {
        input.connect(this.sfxBus);
      }
      if (reverb > 0) {
        const send = ctx.createGain();
        send.gain.value = reverb * (1 + clamp(s.dist / 60, 0, 1));
        input.connect(send);
        send.connect(this.reverb);
      }
      return { input, dist: s.dist };
    }

    _sub(pos, f0 = 62, f1 = 25, dur = 0.28, vol = 0.16, reverb = 0.08) {
      if (!this.ready) return;
      this._tone({
        type: 'sine', f0: Math.max(20, f0), f1: Math.max(18, f1),
        dur, vol, pos, reverb, attack: 0.004,
      });
      this._tone({
        type: 'sine', f0: Math.max(30, f0 * 1.5), f1: Math.max(22, f1 * 1.35),
        dur: dur * 0.62, vol: vol * 0.28, pos, reverb: reverb * 0.6,
        attack: 0.003,
      });
    }

    _tone(opts) {
      if (!this.ready) return null;
      const ctx = this.ctx;
      const {
        type = 'sine', f0 = 440, f1 = null, dur = 0.2, vol = 0.1, attack = 0.004,
        pos = null, pan = 0, reverb = 0.08, filter = null, q = 0.8, detune = 0,
        delay = 0, curve = 'exp',
      } = opts;
      const out = this._out(pos, vol, reverb);
      if (!out) return null;
      const t = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, f0), t);
      if (f1 !== null) {
        if (curve === 'exp') osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
        else osc.frequency.linearRampToValueAtTime(Math.max(20, f1), t + dur);
      }
      osc.detune.value = detune;
      let node = osc;
      if (filter) {
        const fl = ctx.createBiquadFilter();
        fl.type = filter;
        fl.frequency.value = q > 1 ? q : 800;
        fl.Q.value = opts.q !== undefined ? opts.q : 0.8;
        // q overloaded above; use filterFreq if supplied
        fl.frequency.value = opts.filterFreq || 1200;
        node.connect(fl);
        node = fl;
      }
      const g = ctx.createGain();
      const peak = 1;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      node.connect(g);
      g.connect(out.input);
      osc.start(t);
      osc.stop(t + dur + 0.05);
      return { osc, gain: g };
    }

    _noise(opts) {
      if (!this.ready) return null;
      const ctx = this.ctx;
      const {
        dur = 0.15, vol = 0.2, pos = null, filter = 'bandpass', f0 = 1200, f1 = null,
        q = 0.8, reverb = 0.1, attack = 0.002, rate = 1, brown = false, delay = 0,
      } = opts;
      const out = this._out(pos, vol, reverb);
      if (!out) return null;
      const t = ctx.currentTime + delay;
      const src = ctx.createBufferSource();
      src.buffer = brown ? this.brownBuf : this.noiseBuf;
      src.loop = true;
      src.playbackRate.value = rate;
      const fl = ctx.createBiquadFilter();
      fl.type = filter || 'bandpass';
      fl.frequency.setValueAtTime(f0, t);
      if (f1 !== null) fl.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
      fl.Q.value = q;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(1, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      src.connect(fl);
      fl.connect(g);
      g.connect(out.input);
      src.start(t, Math.random() * 1.5);
      src.stop(t + dur + 0.08);
      return { src, gain: g };
    }

    /* ---------------- radar ---------------- */
    radarBeep() {
      if (!this.ready || !this.radarActive) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const out = this._out(null, 0.075, 0.5);
      if (!out) return;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1720, t);
      osc.frequency.exponentialRampToValueAtTime(1180, t + 0.07);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(1, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      osc.connect(g); g.connect(out.input);
      osc.start(t); osc.stop(t + 0.14);
      // echo
      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.value = 1720;
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.exponentialRampToValueAtTime(0.24, t + 0.24);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
      osc2.connect(g2); g2.connect(out.input);
      osc2.start(t + 0.24); osc2.stop(t + 0.36);
    }

    radarSweep() {
      if (!this.ready || !this.radarActive) return;
      this._noise({ dur: 2.4, vol: 0.015, filter: 'bandpass', f0: 300, f1: 2600, q: 1.4, reverb: 0.4, attack: 0.3 });
      const ctx = this.ctx;
      const t = ctx.currentTime;
      this._tone({ type: 'sine', f0: 220, f1: 440, dur: 2.2, vol: 0.012, attack: 0.6, reverb: 0.4 });
    }

    radarStop() {
      this.radarActive = false;
    }

    uiHover() {
      if (!this.ready) return;
      this._tone({ type: 'square', f0: 2200, dur: 0.02, vol: 0.012, reverb: 0, filter: 'highpass', filterFreq: 1200 });
    }

    uiClick() {
      if (!this.ready) return;
      this._tone({ type: 'sine', f0: 880, f1: 1320, dur: 0.07, vol: 0.05, reverb: 0.1 });
      this._noise({ dur: 0.05, vol: 0.02, filter: 'highpass', f0: 3000, q: 0.7, reverb: 0 });
    }

    uiDeny() {
      if (!this.ready) return;
      this._tone({ type: 'sawtooth', f0: 150, f1: 90, dur: 0.16, vol: 0.035, filter: 'lowpass', filterFreq: 600, reverb: 0 });
      this._tone({ type: 'square', f0: 220, f1: 180, dur: 0.12, vol: 0.018, reverb: 0, delay: 0.07 });
    }

    /* ---------------- ambience / music ---------------- */
    _startAmbience() {
      if (!this.ready) return;
      const ctx = this.ctx;
      // wind bed
      const src = ctx.createBufferSource();
      src.buffer = this.brownBuf;
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 330;
      lp.Q.value = 0.8;
      const g = ctx.createGain();
      g.gain.value = 0.13;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.055;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.045;
      lfo.connect(lfoGain);
      lfoGain.connect(g.gain);
      src.connect(lp); lp.connect(g); g.connect(this.ambBus);
      src.start();
      lfo.start();
      this._wind = { src, lp, g, lfo };
      // low drone
      this._ambDrone = [];
      [27.5, 41.2, 55, 73.4].forEach((f, i) => {
        const o = ctx.createOscillator();
        o.type = i === 2 ? 'triangle' : 'sine';
        o.frequency.value = f;
        const og = ctx.createGain();
        og.gain.value = (i < 2 ? 0.035 : 0.021) / (i < 2 ? 1 : i - 1);
        const lfo2 = ctx.createOscillator();
        lfo2.frequency.value = 0.024 + i * 0.008;
        const lg = ctx.createGain();
        lg.gain.value = 0.014;
        lfo2.connect(lg); lg.connect(og.gain);
        o.connect(og); og.connect(this.ambBus);
        o.start(); lfo2.start();
        this._ambDrone.push(o);
      });
    }

    _startMusic() {
      if (!this.ready) return;
      const ctx = this.ctx;
      // evolving space-opera pad
      const notes = [73.42, 110, 146.83, 174.61]; // D2 A2 D3 F3
      const freqs = [
        [73.42, 110, 146.83, 174.61],
        [65.41, 98, 130.81, 164.81],
        [82.41, 123.47, 164.81, 196.0],
        [61.74, 92.5, 123.47, 155.56],
      ];
      this._musicFreqs = freqs;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 400;
      filter.Q.value = 1.2;
      filter.connect(this.musicBus);
      this._musicFilter = filter;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.028;
      const lg = ctx.createGain();
      lg.gain.value = 160;
      lfo.connect(lg); lg.connect(filter.frequency);
      lfo.start();
      this._pad = freqs[0].map((f, i) => {
        const o = ctx.createOscillator();
        o.type = i === 0 ? 'sine' : 'sawtooth';
        o.frequency.value = f;
        o.detune.value = (i - 1.5) * 6;
        const g = ctx.createGain();
        g.gain.value = i === 0 ? 0.072 : 0.021;
        o.connect(g); g.connect(filter);
        o.start();
        return { o, g, base: f };
      });
      // sub pulse
      this._musicPulse = (t, vol) => {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(48, t);
        o.frequency.exponentialRampToValueAtTime(25, t + 0.62);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol * 1.6, t + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.82);
        o.connect(g); g.connect(this.musicBus);
        o.start(t); o.stop(t + 0.9);
        const o2 = ctx.createOscillator();
        o2.type = 'triangle';
        o2.frequency.setValueAtTime(96, t);
        o2.frequency.exponentialRampToValueAtTime(42, t + 0.22);
        const g2 = ctx.createGain();
        g2.gain.setValueAtTime(0.0001, t);
        g2.gain.exponentialRampToValueAtTime(vol * 0.35, t + 0.006);
        g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
        o2.connect(g2); g2.connect(this.musicBus);
        o2.start(t); o2.stop(t + 0.35);
      };
    }

    setIntensity(v) {
      this.intensity = clamp(v, 0, 1);
      if (!this.ready) return;
      const t = this.ctx.currentTime;
      if (this._musicFilter) this._musicFilter.frequency.setTargetAtTime(330 + this.intensity * 820, t, 1.2);
      if (this.musicBus) this.musicBus.gain.setTargetAtTime(0.52 + this.intensity * 0.28, t, 1.0);
    }

    /* ---------------- weapons ---------------- */
    shot(kind = 'rifle', pos = null) {
      if (!this.ready) return;
      const ctx = this.ctx;
      if (kind === 'rifle') {
        this._noise({ dur: 0.1, vol: pos ? 0.17 : 0.24, filter: 'bandpass', f0: 1650, f1: 780, q: 0.7, pos, reverb: pos ? 0.07 : 0.18 });
        this._noise({ dur: 0.28, vol: pos ? 0.1 : 0.15, filter: 'lowpass', f0: 1200, f1: 260, q: 0.8, pos, reverb: 0.16 });
        this._tone({ type: 'sine', f0: 150, f1: 48, dur: 0.12, vol: 0.19, pos, reverb: 0.03 });
        this._tone({ type: 'square', f0: 320, f1: 140, dur: 0.035, vol: 0.045, pos, reverb: 0 });
        this._sub(pos, 112, 38, 0.15, 0.15, 0.03);
        this._noise({ dur: 0.035, vol: 0.04, filter: 'highpass', f0: 3100, q: 0.8, pos, reverb: 0.02 });
      } else if (kind === 'shotgun') {
        this._noise({ dur: 0.4, vol: pos ? 0.24 : 0.37, filter: 'lowpass', f0: 1650, f1: 170, q: 0.9, pos, reverb: 0.3 });
        this._tone({ type: 'sine', f0: 90, f1: 30, dur: 0.36, vol: 0.3, pos, reverb: 0.1 });
        this._sub(pos, 86, 28, 0.34, 0.28, 0.06);
        this._noise({ dur: 0.06, vol: 0.12, filter: 'highpass', f0: 2600, q: 0.7, pos, reverb: 0.1 });
        this._noise({ dur: 0.1, vol: 0.07, filter: 'bandpass', f0: 720, f1: 260, q: 1.4, pos, reverb: 0.05, delay: 0.08 });
      } else if (kind === 'sniper') {
        this._noise({ dur: 0.15, vol: pos ? 0.3 : 0.42, filter: 'highpass', f0: 1300, q: 0.6, pos, reverb: 0.45 });
        this._noise({ dur: 1.25, vol: 0.12, filter: 'lowpass', f0: 800, f1: 100, q: 0.7, pos, reverb: 0.62, attack: 0.005 });
        this._tone({ type: 'sine', f0: 100, f1: 28, dur: 0.42, vol: 0.34, pos, reverb: 0.22 });
        this._tone({ type: 'triangle', f0: 1900, f1: 760, dur: 0.2, vol: 0.04, pos, reverb: 0.4 });
        this._sub(pos, 58, 17, 0.58, 0.24, 0.12);
      } else if (kind === 'rpg') {
        this._noise({ dur: 0.8, vol: 0.3, filter: 'bandpass', f0: 420, f1: 1750, q: 1.1, pos, reverb: 0.3, attack: 0.03 });
        this._tone({ type: 'sawtooth', f0: 72, f1: 190, dur: 0.55, vol: 0.15, pos, filter: 'lowpass', filterFreq: 650, reverb: 0.25 });
        this._noise({ dur: 0.08, vol: 0.2, filter: 'highpass', f0: 2000, q: 0.6, pos, reverb: 0.2 });
        this._sub(pos, 68, 24, 0.5, 0.18, 0.06);
      } else if (kind === 'mg') {
        this._noise({ dur: 0.07, vol: pos ? 0.15 : 0.22, filter: 'bandpass', f0: 2100, f1: 850, q: 0.7, pos, reverb: 0.09 });
        this._tone({ type: 'sine', f0: 115, f1: 48, dur: 0.09, vol: 0.16, pos, reverb: 0 });
        this._sub(pos, 82, 30, 0.1, 0.1, 0.01);
      } else if (kind === 'flak') {
        this._noise({ dur: 0.26, vol: 0.31, filter: 'lowpass', f0: 1250, f1: 240, q: 0.8, pos, reverb: 0.24 });
        this._tone({ type: 'sine', f0: 95, f1: 32, dur: 0.24, vol: 0.29, pos, reverb: 0 });
        this._sub(pos, 72, 22, 0.28, 0.18, 0.03);
      } else if (kind === 'mech') {
        this._tone({ type: 'sawtooth', f0: 680, f1: 95, dur: 0.18, vol: 0.13, pos, filter: 'lowpass', filterFreq: 1300, reverb: 0.22 });
        this._noise({ dur: 0.14, vol: 0.12, filter: 'highpass', f0: 1600, q: 0.8, pos, reverb: 0.12 });
        this._noise({ dur: 0.2, vol: 0.08, filter: 'lowpass', f0: 600, f1: 160, q: 0.8, pos, reverb: 0.12 });
        this._sub(pos, 92, 28, 0.16, 0.15, 0.03);
      }
    }

    dryFire() {
      if (!this.ready) return;
      this._noise({ dur: 0.035, vol: 0.05, filter: 'highpass', f0: 3000, q: 1, reverb: 0 });
      this._tone({ type: 'square', f0: 1800, dur: 0.02, vol: 0.02, reverb: 0 });
    }

    reload(stage = 0) {
      if (!this.ready) return;
      const d = stage === 0 ? 0 : stage * 0.1;
      this._noise({ dur: 0.04, vol: 0.04, filter: 'highpass', f0: 2600, q: 1.2, reverb: 0.02, delay: d });
      this._tone({ type: 'square', f0: 900, f1: 500, dur: 0.04, vol: 0.018, reverb: 0.02, delay: d });
    }

    weaponSwitch() {
      if (!this.ready) return;
      this._noise({ dur: 0.06, vol: 0.035, filter: 'bandpass', f0: 1800, q: 1.4, reverb: 0.04 });
      this._tone({ type: 'sine', f0: 520, f1: 780, dur: 0.09, vol: 0.03, reverb: 0.1 });
    }

    pickup() {
      if (!this.ready) return;
      [660, 880, 1320].forEach((f, i) => {
        this._tone({ type: 'sine', f0: f, dur: 0.12, vol: 0.055, reverb: 0.2, delay: i * 0.06 });
      });
      this._noise({ dur: 0.2, vol: 0.02, filter: 'highpass', f0: 3200, q: 1, reverb: 0.2 });
    }

    /* ---------------- impacts / explosions ---------------- */
    impact(kind = 'metal', pos = null) {
      if (!this.ready) return;
      if (kind === 'metal') {
        this._tone({ type: 'triangle', f0: 2200, f1: 1050, dur: 0.08, vol: 0.04, pos, reverb: 0.2 });
        this._noise({ dur: 0.055, vol: 0.055, filter: 'highpass', f0: 2800, q: 0.8, pos, reverb: 0.1 });
        this._sub(pos, 78, 26, 0.1, 0.09, 0.02);
      } else {
        this._noise({ dur: 0.13, vol: 0.08, filter: 'lowpass', f0: 620, f1: 150, q: 0.8, pos, reverb: 0.06 });
        this._tone({ type: 'sine', f0: 120, f1: 42, dur: 0.12, vol: 0.08, pos, reverb: 0 });
        this._sub(pos, 64, 22, 0.14, 0.08, 0.02);
      }
    }

    explosion(pos = null, size = 1, distant = false) {
      if (!this.ready) return;
      const vol = distant ? 0.11 * size : 0.36 * Math.min(1.6, size);
      const rev = distant ? 0.52 : 0.4;
      const dur = Math.min(1.8, 1.1 * size);
      this._noise({ dur, vol: vol * 1.3, filter: 'lowpass', f0: 1150, f1: 48, q: 0.9, pos, reverb: rev, attack: 0.006 });
      this._noise({ dur: dur * 0.55, vol: vol * 0.38, filter: 'bandpass', f0: 300, f1: 70, q: 1.1, pos, reverb: rev, attack: 0.008 });
      this._tone({ type: 'sine', f0: 66, f1: 18, dur: dur, vol: vol * 1.08, pos, reverb: rev });
      this._sub(pos, 42, 15, dur * 1.15, vol * 0.62, rev * 0.5);
      this._noise({ dur: 0.09, vol: vol * 0.4, filter: 'highpass', f0: 1700, q: 0.5, pos, reverb: 0.1 });
      if (size > 1.1) {
        this._tone({ type: 'sawtooth', f0: 48, f1: 14, dur: 1.35, vol: vol * 0.42, pos, filter: 'lowpass', filterFreq: 180, reverb: 0.55 });
      }
    }

    shellEject() {
      if (!this.ready) return;
      this._tone({ type: 'triangle', f0: 3200, f1: 2400, dur: 0.04, vol: 0.008, reverb: 0.1 });
    }

    hitmarker() {
      if (!this.ready) return;
      this._tone({ type: 'sine', f0: 2360, dur: 0.045, vol: 0.045, reverb: 0 });
      this._tone({ type: 'sine', f0: 3150, dur: 0.035, vol: 0.02, reverb: 0, delay: 0.012 });
    }

    /* ---------------- player ---------------- */
    footstep(speed = 1) {
      if (!this.ready) return;
      const t = this.ctx.currentTime;
      this._noise({ dur: 0.09, vol: 0.06 * clamp(speed, 0.5, 1.5), filter: 'lowpass', f0: 540, f1: 180, q: 0.9, reverb: 0.06 });
      this._tone({ type: 'sine', f0: 82 + Math.random() * 18, f1: 40, dur: 0.1, vol: 0.055, reverb: 0 });
      if (t) this._sub(null, 58, 24, 0.08, 0.045, 0.01);
    }

    jump() {
      if (!this.ready) return;
      this._noise({ dur: 0.2, vol: 0.045, filter: 'lowpass', f0: 850, f1: 260, q: 0.8, reverb: 0.06 });
    }

    land(hard = false) {
      if (!this.ready) return;
      this._noise({ dur: hard ? 0.32 : 0.14, vol: hard ? 0.2 : 0.085, filter: 'lowpass', f0: 640, f1: 130, q: 0.8, reverb: 0.1 });
      this._tone({ type: 'sine', f0: hard ? 62 : 86, f1: 30, dur: 0.2, vol: hard ? 0.24 : 0.1, reverb: 0 });
      this._sub(null, hard ? 52 : 72, 20, hard ? 0.3 : 0.14, hard ? 0.22 : 0.08, 0.02);
    }

    playerHurt(severity = 1) {
      if (!this.ready) return;
      this._noise({ dur: 0.3, vol: 0.13 * severity, filter: 'lowpass', f0: 460, f1: 95, q: 1, reverb: 0.1 });
      this._tone({ type: 'sine', f0: 64, f1: 30, dur: 0.34, vol: 0.17 * severity, reverb: 0.1 });
      this._sub(null, 48, 18, 0.28, 0.14 * severity, 0.05);
      this._tone({ type: 'triangle', f0: 1500, f1: 440, dur: 0.13, vol: 0.014, reverb: 0.1 });
    }

    heartbeat() {
      if (!this.ready) return;
      this._tone({ type: 'sine', f0: 50, f1: 30, dur: 0.19, vol: 0.15, reverb: 0 });
      this._tone({ type: 'sine', f0: 46, f1: 28, dur: 0.16, vol: 0.1, reverb: 0, delay: 0.22 });
      this._sub(null, 40, 20, 0.16, 0.06, 0);
    }

    death() {
      if (!this.ready) return;
      this._noise({ dur: 1.4, vol: 0.12, filter: 'lowpass', f0: 1400, f1: 60, q: 0.9, reverb: 0.6, attack: 0.01 });
      this._tone({ type: 'sawtooth', f0: 220, f1: 28, dur: 1.5, vol: 0.07, filter: 'lowpass', filterFreq: 500, reverb: 0.6 });
      this._tone({ type: 'sine', f0: 48, f1: 24, dur: 1.6, vol: 0.2, reverb: 0.3 });
      [880, 660, 440, 220].forEach((f, i) => {
        this._tone({ type: 'sine', f0: f, dur: 0.18, vol: 0.05, reverb: 0.5, delay: 0.15 + i * 0.18 });
      });
    }

    respawnChord() {
      if (!this.ready) return;
      [110, 164.81, 220, 329.63].forEach((f, i) => {
        this._tone({ type: 'sine', f0: f, dur: 2.2, vol: 0.04, attack: 0.35, reverb: 0.7, delay: i * 0.09 });
      });
      this._noise({ dur: 1.2, vol: 0.02, filter: 'highpass', f0: 2400, q: 0.6, reverb: 0.7, attack: 0.4 });
    }

    podRumble(duration = 3) {
      if (!this.ready) return;
      const ctx = this.ctx;
      const out = this._out(null, 0.4, 0.1);
      if (!out) return null;
      const src = ctx.createBufferSource();
      src.buffer = this.brownBuf;
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 260;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.9, ctx.currentTime + 0.35);
      g.gain.setValueAtTime(0.9, ctx.currentTime + duration - 0.4);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
      src.connect(lp); lp.connect(g); g.connect(out.input);
      src.start();
      src.stop(ctx.currentTime + duration + 0.1);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 41;
      const og = ctx.createGain();
      og.gain.value = 0.13;
      osc.connect(og); og.connect(out.input);
      osc.start(); osc.stop(ctx.currentTime + duration + 0.1);
      // warning alarm
      for (let i = 0; i < Math.floor(duration / 0.6); i++) {
        this._tone({ type: 'square', f0: 880, f1: 660, dur: 0.12, vol: 0.018, reverb: 0.2, delay: 0.3 + i * 0.6 });
      }
      return { src, osc };
    }

    podDoor() {
      if (!this.ready) return;
      this._noise({ dur: 0.4, vol: 0.35, filter: 'lowpass', f0: 1800, f1: 180, q: 0.8, reverb: 0.35 });
      this._tone({ type: 'sine', f0: 90, f1: 30, dur: 0.5, vol: 0.3, reverb: 0.2 });
      this._tone({ type: 'square', f0: 240, f1: 80, dur: 0.3, vol: 0.04, reverb: 0.3 });
      this._noise({ dur: 1.2, vol: 0.06, filter: 'highpass', f0: 1600, q: 0.5, reverb: 0.4 });
    }

    podLand() {
      if (!this.ready) return;
      this.explosion(null, 1.5);
      this._tone({ type: 'sine', f0: 48, f1: 16, dur: 1.3, vol: 0.42, reverb: 0.32 });
      this._sub(null, 34, 13, 1.1, 0.3, 0.15);
      this._noise({ dur: 1.5, vol: 0.24, filter: 'lowpass', f0: 460, f1: 65, q: 0.9, reverb: 0.42 });
    }

    /* ---------------- mech ---------------- */
    mechStep(pos, power = 1) {
      if (!this.ready) return;
      this._tone({ type: 'sine', f0: 56, f1: 27, dur: 0.32, vol: 0.24 * power, pos, reverb: 0.22 });
      this._sub(pos, 48, 20, 0.22, 0.2 * power, 0.04);
      this._noise({ dur: 0.14, vol: 0.085 * power, filter: 'bandpass', f0: 460, f1: 190, q: 1.2, pos, reverb: 0.14 });
      this._tone({ type: 'triangle', f0: 165, f1: 72, dur: 0.1, vol: 0.04 * power, pos, reverb: 0.12 });
    }

    servo(pos, pitch = 1) {
      if (!this.ready) return;
      this._tone({ type: 'sawtooth', f0: 120 * pitch, f1: 210 * pitch, dur: 0.22, vol: 0.025, pos, filter: 'bandpass', filterFreq: 800, reverb: 0.1 });
    }

    mechMelee(pos) {
      if (!this.ready) return;
      this._noise({ dur: 0.38, vol: 0.19, filter: 'bandpass', f0: 560, f1: 2200, q: 1.6, pos, reverb: 0.22, attack: 0.05 });
      this._tone({ type: 'sawtooth', f0: 86, f1: 380, dur: 0.32, vol: 0.07, pos, filter: 'lowpass', filterFreq: 850, reverb: 0.22 });
      this._tone({ type: 'triangle', f0: 2400, f1: 1200, dur: 0.2, vol: 0.03, pos, reverb: 0.35, delay: 0.16 });
      this._sub(pos, 58, 22, 0.24, 0.16, 0.05);
    }

    mechRanged(pos) {
      if (!this.ready) return;
      this._tone({ type: 'square', f0: 340, f1: 76, dur: 0.2, vol: 0.1, pos, filter: 'lowpass', filterFreq: 1100, reverb: 0.22 });
      this._noise({ dur: 0.22, vol: 0.09, filter: 'bandpass', f0: 1600, f1: 320, q: 1.2, pos, reverb: 0.22 });
      this._sub(pos, 74, 26, 0.2, 0.13, 0.04);
    }

    laserStart(pos) {
      if (!this.ready || this.laser) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const out = this._out(pos, 0.45, 0.25);
      if (!out) return;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(1650, t);
      o.frequency.exponentialRampToValueAtTime(280, t + 0.9);
      const o2 = ctx.createOscillator();
      o2.type = 'square';
      o2.frequency.setValueAtTime(240, t);
      o2.frequency.exponentialRampToValueAtTime(760, t + 0.4);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 1300; bp.Q.value = 1.4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.13, t + 0.08);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.exponentialRampToValueAtTime(0.035, t + 0.25);
      const o3 = ctx.createOscillator();
      o3.type = 'sine';
      o3.frequency.setValueAtTime(62, t);
      o3.frequency.exponentialRampToValueAtTime(38, t + 1.0);
      const g3 = ctx.createGain();
      g3.gain.setValueAtTime(0.0001, t);
      g3.gain.exponentialRampToValueAtTime(0.09, t + 0.12);
      o.connect(bp); bp.connect(g); g.connect(out.input);
      o2.connect(g2); g2.connect(out.input);
      o3.connect(g3); g3.connect(out.input);
      o.start(t); o2.start(t); o3.start(t);
      this.laser = { o, o2, o3, g, g2, g3, out, t0: t };
    }

    laserStop() {
      if (!this.laser || !this.ctx) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const L = this.laser;
      try {
        L.g.gain.cancelScheduledValues(t);
        L.g2.gain.cancelScheduledValues(t);
        L.g.gain.setTargetAtTime(0.0001, t, 0.06);
        L.g2.gain.setTargetAtTime(0.0001, t, 0.06);
        L.g3.gain.setTargetAtTime(0.0001, t, 0.06);
        L.o.stop(t + 0.35);
        L.o2.stop(t + 0.35);
        L.o3.stop(t + 0.35);
      } catch (e) { /* noop */ }
      this.laser = null;
    }

    laserImpact(pos) {
      if (!this.ready) return;
      this._noise({ dur: 0.12, vol: 0.075, filter: 'highpass', f0: 1700, f1: 4800, q: 0.9, pos, reverb: 0.32 });
      this._tone({ type: 'sawtooth', f0: 1400, f1: 380, dur: 0.14, vol: 0.04, pos, filter: 'bandpass', filterFreq: 1500, reverb: 0.22 });
      this._sub(pos, 55, 20, 0.12, 0.06, 0.04);
    }

    missileStorm(pos) {
      if (!this.ready) return;
      this._tone({ type: 'sine', f0: 62, f1: 26, dur: 2.4, vol: 0.34, pos, reverb: 0.52 });
      this._sub(pos, 38, 16, 2.0, 0.22, 0.2);
      this._noise({ dur: 2.6, vol: 0.22, filter: 'lowpass', f0: 1600, f1: 90, q: 0.8, pos, reverb: 0.52 });
      [880, 660, 440].forEach((f, i) => {
        this._tone({ type: 'square', f0: f, f1: f * 0.7, dur: 0.13, vol: 0.03, pos, reverb: 0.25, delay: i * 0.16 });
      });
    }

    missileLaunch(pos) {
      if (!this.ready) return;
      this._noise({ dur: 0.36, vol: 0.12, filter: 'bandpass', f0: 620, f1: 2200, q: 1.1, pos, reverb: 0.22 });
      this._tone({ type: 'sawtooth', f0: 96, f1: 360, dur: 0.32, vol: 0.07, pos, filter: 'lowpass', filterFreq: 1100, reverb: 0.22 });
      this._sub(pos, 62, 24, 0.24, 0.09, 0.03);
    }

    blink(pos) {
      if (!this.ready) return;
      this._noise({ dur: 0.44, vol: 0.22, filter: 'bandpass', f0: 2400, f1: 150, q: 1.4, pos, reverb: 0.32, attack: 0.004 });
      this._tone({ type: 'sine', f0: 400, f1: 32, dur: 0.48, vol: 0.13, pos, reverb: 0.22 });
      this._tone({ type: 'sawtooth', f0: 150, f1: 32, dur: 0.34, vol: 0.06, pos, filter: 'lowpass', filterFreq: 650, reverb: 0.32 });
      this._sub(pos, 54, 18, 0.42, 0.18, 0.08);
    }

    leap(pos) {
      if (!this.ready) return;
      this._noise({ dur: 0.58, vol: 0.14, filter: 'bandpass', f0: 280, f1: 1250, q: 0.9, pos, reverb: 0.22, attack: 0.08 });
      this._tone({ type: 'sawtooth', f0: 54, f1: 155, dur: 0.44, vol: 0.07, pos, filter: 'lowpass', filterFreq: 460, reverb: 0.22 });
      this._sub(pos, 44, 20, 0.34, 0.16, 0.04);
    }

    slam(pos, size = 1) {
      if (!this.ready) return;
      this._tone({ type: 'sine', f0: 56, f1: 16, dur: 1.35, vol: 0.42, pos, reverb: 0.38 });
      this._sub(pos, 36, 14, 1.0, 0.25 * Math.max(0.6, size), 0.12);
      this._noise({ dur: 1.1, vol: 0.3, filter: 'lowpass', f0: 900, f1: 60, q: 0.7, pos, reverb: 0.4 });
      this._tone({ type: 'sawtooth', f0: 38, f1: 16, dur: 1.4, vol: 0.12, pos, filter: 'lowpass', filterFreq: 160, reverb: 0.4 });
      this._noise({ dur: 0.15, vol: 0.18, filter: 'highpass', f0: 1200, q: 0.7, pos, reverb: 0.2 });
    }

    chargeStart() {
      if (!this.ready || this.charge) return;
      this._sub(null, 34, 16, 4.8, 0.08, 0.2);
      const ctx = this.ctx;
      const t = ctx.currentTime;
      const out = this._out(null, 0.3, 0.25);
      if (!out) return;
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(55, t);
      o.frequency.exponentialRampToValueAtTime(330, t + 5);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(220, t);
      lp.frequency.exponentialRampToValueAtTime(1600, t + 5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.55, t + 4.6);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 5.05);
      const o2 = ctx.createOscillator();
      o2.type = 'square';
      o2.frequency.setValueAtTime(110, t);
      o2.frequency.exponentialRampToValueAtTime(660, t + 5);
      const g2 = ctx.createGain();
      g2.gain.setValueAtTime(0.0001, t);
      g2.gain.exponentialRampToValueAtTime(0.08, t + 4.8);
      g2.gain.exponentialRampToValueAtTime(0.0001, t + 5.05);
      o.connect(lp); lp.connect(g); g.connect(out.input);
      o2.connect(g2); g2.connect(out.input);
      o.start(t); o.stop(t + 5.2);
      o2.start(t); o2.stop(t + 5.2);
      this.charge = { o, o2, g, g2, out, t0: t };
    }

    chargeStop() {
      if (!this.charge) return;
      const ctx = this.ctx;
      const t = ctx.currentTime;
      try {
        this.charge.g.gain.cancelScheduledValues(t);
        this.charge.g2.gain.cancelScheduledValues(t);
        this.charge.g.gain.setTargetAtTime(0.0001, t, 0.05);
        this.charge.g2.gain.setTargetAtTime(0.0001, t, 0.05);
        this.charge.o.stop(t + 0.25);
        this.charge.o2.stop(t + 0.25);
      } catch (e) { /* noop */ }
      this.charge = null;
    }

    shockwave(pos) {
      if (!this.ready) return;
      this._tone({ type: 'sine', f0: 44, f1: 14, dur: 2.0, vol: 0.5, pos, reverb: 0.55 });
      this._sub(pos, 32, 12, 1.7, 0.35, 0.2);
      this._noise({ dur: 1.7, vol: 0.38, filter: 'lowpass', f0: 1400, f1: 36, q: 0.7, pos, reverb: 0.55 });
      this._noise({ dur: 0.75, vol: 0.1, filter: 'bandpass', f0: 380, f1: 1900, q: 0.9, pos, reverb: 0.42 });
    }

    overload(pos) {
      if (!this.ready) return;
      this._tone({ type: 'sawtooth', f0: 320, f1: 24, dur: 1.7, vol: 0.15, pos, filter: 'lowpass', filterFreq: 850, reverb: 0.42 });
      this._noise({ dur: 1.5, vol: 0.16, filter: 'lowpass', f0: 1900, f1: 70, q: 0.8, pos, reverb: 0.42 });
      this._sub(pos, 38, 15, 1.4, 0.14, 0.25);
      for (let i = 0; i < 5; i++) {
        this._tone({ type: 'square', f0: 900 - i * 120, dur: 0.08, vol: 0.02, pos, reverb: 0.2, delay: i * 0.15 });
      }
    }

    artilleryIncoming(pos, duration = 1.2) {
      if (!this.ready) return;
      this._tone({
        type: 'sine', f0: 1680, f1: 240, dur: duration, vol: 0.045,
        pos, reverb: 0.35, attack: 0.04, curve: 'exp',
      });
      this._noise({
        dur: duration, vol: 0.028, filter: 'bandpass', f0: 1150, f1: 260,
        q: 1.5, pos, reverb: 0.4, attack: 0.15,
      });
    }

    /* ---------------- mission / UI ---------------- */
    alarmStart() {
      if (!this.ready) return;
      this.alarmActive = true;
      this.alarmTimer = 0;
    }

    alarmStop() {
      this.alarmActive = false;
    }

    missionStart() {
      if (!this.ready) return;
      this._tone({ type: 'sine', f0: 220, f1: 440, dur: 0.5, vol: 0.08, reverb: 0.4, attack: 0.02 });
      this._tone({ type: 'sine', f0: 330, f1: 660, dur: 0.6, vol: 0.05, reverb: 0.4, delay: 0.12 });
      this._tone({ type: 'square', f0: 880, dur: 0.07, vol: 0.02, reverb: 0.2, delay: 0.4 });
    }

    missionSuccess() {
      if (!this.ready) return;
      [220, 277.18, 329.63, 440].forEach((f, i) => {
        this._tone({ type: 'sine', f0: f, dur: 2.4, vol: 0.05, attack: 0.05, reverb: 0.6, delay: i * 0.12 });
      });
      this._noise({ dur: 1.5, vol: 0.02, filter: 'highpass', f0: 3000, q: 0.6, reverb: 0.6, attack: 0.3 });
    }

    missionFail() {
      if (!this.ready) return;
      [180, 160, 120].forEach((f, i) => {
        this._tone({ type: 'sawtooth', f0: f, f1: f * 0.72, dur: 0.6, vol: 0.05, filter: 'lowpass', filterFreq: 700, reverb: 0.5, delay: i * 0.22 });
      });
    }

    radio() {
      if (!this.ready) return;
      this._noise({ dur: 0.18, vol: 0.02, filter: 'bandpass', f0: 1800, q: 0.8, reverb: 0.05 });
      this._tone({ type: 'sine', f0: 1500, f1: 1300, dur: 0.05, vol: 0.015, reverb: 0.1, delay: 0.1 });
    }

    turretEnter() {
      if (!this.ready) return;
      this._noise({ dur: 0.25, vol: 0.06, filter: 'bandpass', f0: 500, f1: 200, q: 1.2, reverb: 0.1 });
      this._tone({ type: 'triangle', f0: 220, f1: 160, dur: 0.15, vol: 0.04, reverb: 0.1 });
      this._tone({ type: 'sine', f0: 660, dur: 0.08, vol: 0.02, reverb: 0.1, delay: 0.15 });
    }

    turretExit() {
      if (!this.ready) return;
      this._noise({ dur: 0.2, vol: 0.05, filter: 'bandpass', f0: 800, q: 1, reverb: 0.1 });
    }

    /* ---------------- per-frame ---------------- */
    update(dt, camera) {
      if (!this.ready) return;
      this.time += dt;
      if (camera) this.setListener(camera);

      if (this.radarActive) {
        this.radarTimer -= dt;
        if (this.radarTimer <= 0) {
          this.radarBeep();
          this.radarTimer = 2.4 + Math.random() * 0.35;
        }
        this.radarSweepTimer -= dt;
        if (this.radarSweepTimer <= 0) {
          this.radarSweep();
          this.radarSweepTimer = 5.2;
        }
      }

      // ambient battlefield
      this.ambientTimer -= dt;
      if (this.ambientTimer <= 0) {
        const near = Math.random() < 0.55;
        this.explosion({ x: this.listenerPos.x + (Math.random() - 0.5) * 180, y: 0, z: this.listenerPos.z + (Math.random() - 0.5) * 180 }, near ? 0.55 : 0.9, true);
        if (Math.random() < 0.5) {
          const panPos = { x: this.listenerPos.x + (Math.random() - 0.5) * 70, y: 1.3, z: this.listenerPos.z + (Math.random() - 0.5) * 70 };
          for (let i = 0; i < 4 + Math.random() * 7; i++) {
            setTimeout(() => { if (this.ready) this.shot('rifle', panPos); }, i * (70 + Math.random() * 60));
          }
        }
        this.ambientTimer = 4.5 + Math.random() * 7;
      }

      // music scheduling
      this.musicTimer -= dt;
      if (this.musicTimer <= 0) {
        const t = this.ctx.currentTime;
        if (this._musicPulse) this._musicPulse(t, 0.06 + this.intensity * 0.06);
        if (Math.random() < 0.35) {
          this._tone({ type: 'triangle', f0: 2400 + Math.random() * 800, dur: 0.08, vol: 0.006, reverb: 0.6, pan: Math.random() * 2 - 1 });
        }
        this.musicTimer = 2.6 + Math.random() * 1.4;

        // slow chord change
        if (Math.random() < 0.2 && this._pad) {
          this._chord = (this._chord + 1 + Math.floor(Math.random() * 2)) % this._musicFreqs.length;
          const fs = this._musicFreqs[this._chord];
          this._pad.forEach((p, i) => {
            p.o.frequency.setTargetAtTime(fs[i], t, 2.5);
          });
        }
      }

      // low health heartbeat
      if (this.lowHealth) {
        this.heartTimer -= dt;
        if (this.heartTimer <= 0) {
          this.heartbeat();
          this.heartTimer = 1.15;
        }
      }

      // charge pings
      if (this.charge) {
        this.chargePing -= dt;
        if (this.chargePing <= 0) {
          this._tone({ type: 'square', f0: 700 + Math.random() * 500, dur: 0.05, vol: 0.018, reverb: 0.2 });
          this.chargePing = 0.35;
        }
      }

      // mission alarm klaxon
      if (this.alarmActive) {
        this.alarmTimer -= dt;
        if (this.alarmTimer <= 0) {
          const t = this.ctx.currentTime;
          this._tone({ type: 'square', f0: 520, f1: 780, dur: 0.22, vol: 0.018, filter: 'lowpass', filterFreq: 1200, reverb: 0.2 });
          this._tone({ type: 'sawtooth', f0: 380, f1: 260, dur: 0.35, vol: 0.012, filter: 'lowpass', filterFreq: 800, reverb: 0.3, delay: 0.3 });
          this.alarmTimer = 1.9;
        }
      }
    }

    setLowHealth(v) {
      if (v !== this.lowHealth) {
        this.lowHealth = v;
        this.heartTimer = 0;
      }
    }
  }

  RD.AudioEngine = AudioEngine;
})();
