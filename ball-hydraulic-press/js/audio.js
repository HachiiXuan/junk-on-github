/* ============================================================================
   BHP · Audio engine
   Ported from the original single-file game, wrapped in a small class:
   - one lazily-created AudioContext (browsers require a user gesture)
   - master compressor + short procedural convolution reverb
   - a continuous hydraulic hum driven by press speed
   - one-shot contact / squish / fracture / gore cues
   ========================================================================== */
(function () {
  'use strict';

  var BHP = (window.BHP = window.BHP || {});

  function AudioEngine() {
    this.ctx = null;
    this.master = null;
    this.comp = null;
    this.conv = null;
    this.wet = null;
    this.noiseBuf = null;
    this.hyd = null;
    this.lastPlay = {};
    this.activeNodes = 0;
    this.maxNodes = 32;
    this.initFailed = false;
    this.muted = false;
  }

  AudioEngine.prototype = {
    init: function () {
      if (this.initFailed) return false;
      if (this.ctx) {
        if (this.ctx.state === 'suspended') {
          try { this.ctx.resume(); } catch (e) {}
        }
        return true;
      }

      var Ctor;
      try {
        Ctor = window.AudioContext || window.webkitAudioContext;
      } catch (e) {
        this.initFailed = true;
        return false;
      }
      if (!Ctor) {
        this.initFailed = true;
        return false;
      }

      var ctx;
      try {
        ctx = new Ctor();
      } catch (e) {
        this.initFailed = true;
        return false;
      }
      if (!ctx) {
        this.initFailed = true;
        return false;
      }
      this.ctx = ctx;

      try {
        var c = this.ctx;
        this.comp = c.createDynamicsCompressor();
        this.comp.threshold.value = -18;
        this.comp.knee.value = 12;
        this.comp.ratio.value = 6;
        this.comp.attack.value = 0.003;
        this.comp.release.value = 0.2;
        this.comp.connect(c.destination);

        this.master = c.createGain();
        this.master.gain.value = this.muted ? 0 : 0.88;
        this.master.connect(this.comp);

        this.conv = c.createConvolver();
        this.wet = c.createGain();
        this.wet.gain.value = 0.18;
        this.conv.connect(this.wet);
        this.wet.connect(this.master);
        this.conv.buffer = this.makeIR(0.48, 2.6);
        this.noiseBuf = this.makeNoise(2.2);
        this.buildHydraulic();
        if (ctx.state === 'suspended') {
          try { ctx.resume(); } catch (e) {}
        }
      } catch (e) {
        console.warn('Audio init error:', e);
        this.initFailed = true;
      }
      return !!this.ctx;
    },

    resume: function () {
      if (!this.ctx) return;
      try {
        if (this.ctx.state === 'suspended') this.ctx.resume();
      } catch (e) {}
    },

    setMuted: function (muted) {
      this.muted = !!muted;
      if (!this.ctx || !this.master) return;
      try {
        var now = this.ctx.currentTime;
        this.master.gain.cancelScheduledValues(now);
        this.master.gain.setTargetAtTime(this.muted ? 0 : 0.88, now, 0.03);
      } catch (e) {}
    },

    makeNoise: function (sec) {
      var c = this.ctx;
      var len = Math.max(1, Math.floor(c.sampleRate * sec));
      var buf = c.createBuffer(1, len, c.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      return buf;
    },

    makeIR: function (sec, decay) {
      var c = this.ctx;
      var len = Math.max(1, Math.floor(c.sampleRate * sec));
      var buf = c.createBuffer(2, len, c.sampleRate);
      for (var ch = 0; ch < 2; ch++) {
        var d = buf.getChannelData(ch);
        for (var i = 0; i < len; i++) {
          var t = i / len;
          d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
        }
      }
      return buf;
    },

    buildHydraulic: function () {
      try {
        var c = this.ctx;
        var g = c.createGain();
        g.gain.value = 0;
        g.connect(this.master);

        var lp = c.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 320;
        lp.Q.value = 0.9;
        lp.connect(g);

        var o1 = c.createOscillator();
        o1.type = 'sawtooth';
        o1.frequency.value = 52;
        var o2 = c.createOscillator();
        o2.type = 'sawtooth';
        o2.frequency.value = 52.9;
        var og = c.createGain();
        og.gain.value = 0.5;
        o1.connect(og);
        o2.connect(og);
        og.connect(lp);
        o1.start();
        o2.start();

        var ns = c.createBufferSource();
        ns.buffer = this.noiseBuf;
        ns.loop = true;
        var hp = c.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.value = 2400;
        var ng = c.createGain();
        ng.gain.value = 0;
        ns.connect(hp);
        hp.connect(ng);
        ng.connect(g);
        ns.start();

        var lfo = c.createOscillator();
        lfo.type = 'sine';
        lfo.frequency.value = 6.4;
        var lg = c.createGain();
        lg.gain.value = 1.6;
        lfo.connect(lg);
        lg.connect(o1.frequency);
        lg.connect(o2.frequency);
        lfo.start();

        this.hyd = { gain: g, hi: ng, o1: o1, o2: o2, lfo: lfo };
      } catch (e) {
        this.hyd = null;
      }
    },

    setHydraulic: function (on, speed) {
      if (!this.hyd || !this.ctx) return;
      try {
        var c = this.ctx;
        var now = c.currentTime;
        this.hyd.gain.gain.cancelScheduledValues(now);
        this.hyd.gain.gain.setTargetAtTime(on ? 0.062 : 0, now, on ? 0.08 : 0.2);
        this.hyd.hi.gain.gain.cancelScheduledValues(now);
        this.hyd.hi.gain.gain.setTargetAtTime(on ? 0.014 : 0, now, on ? 0.06 : 0.22);
        if (on && typeof speed === 'number' && isFinite(speed) && speed >= 0) {
          var base = 44 + Math.abs(speed) * 22;
          this.hyd.o1.frequency.setTargetAtTime(base, now, 0.12);
          this.hyd.o2.frequency.setTargetAtTime(base * 1.018, now, 0.12);
        }
      } catch (e) {}
    },

    can: function (name, ms) {
      var now = performance.now();
      if (this.lastPlay[name] && now - this.lastPlay[name] < ms) return false;
      this.lastPlay[name] = now;
      return true;
    },

    noise: function (o) {
      if (!this.ctx || !this.noiseBuf) return;
      if (!o || !isFinite(o.f0) || !isFinite(o.dur) || o.dur <= 0) return;
      if (this.activeNodes >= this.maxNodes) return;
      var self = this;
      try {
        var c = this.ctx;
        var t0 = c.currentTime + (isFinite(o.delay) ? Math.max(0, o.delay) : 0);
        var src = c.createBufferSource();
        src.buffer = this.noiseBuf;
        src.playbackRate.value = isFinite(o.rate) && o.rate > 0 ? o.rate : 1;
        var f = c.createBiquadFilter();
        f.type = o.ftype || 'lowpass';
        f.frequency.setValueAtTime(Math.max(20, isFinite(o.f0) ? o.f0 : 400), t0);
        if (isFinite(o.f1)) {
          f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t0 + o.dur);
        }
        f.Q.value = isFinite(o.q) && o.q > 0 ? o.q : 1;
        var g = c.createGain();
        var peak = isFinite(o.gain) && o.gain > 0 ? o.gain : 0.1;
        var atk = isFinite(o.attack) && o.attack > 0 ? Math.min(o.attack, o.dur * 0.5) : 0.005;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(peak, t0 + atk);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
        src.connect(f);
        f.connect(g);
        g.connect(this.master);
        if (o.reverb) g.connect(this.conv);
        this.activeNodes++;
        src.onended = function () {
          try { src.disconnect(); f.disconnect(); g.disconnect(); } catch (e) {}
          self.activeNodes = Math.max(0, self.activeNodes - 1);
        };
        src.start(t0);
        src.stop(t0 + o.dur + 0.06);
      } catch (e) {}
    },

    tone: function (o) {
      if (!this.ctx) return;
      if (!o || !isFinite(o.f0) || !isFinite(o.dur) || o.dur <= 0) return;
      if (this.activeNodes >= this.maxNodes) return;
      var self = this;
      try {
        var c = this.ctx;
        var t0 = c.currentTime + (isFinite(o.delay) ? Math.max(0, o.delay) : 0);
        var osc = c.createOscillator();
        osc.type = o.type || 'sine';
        osc.frequency.setValueAtTime(Math.max(10, o.f0), t0);
        if (isFinite(o.f1)) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(10, o.f1), t0 + o.dur);
        }
        var g = c.createGain();
        var peak = isFinite(o.gain) && o.gain > 0 ? o.gain : 0.1;
        var atk = isFinite(o.attack) && o.attack > 0 ? Math.min(o.attack, o.dur * 0.5) : 0.005;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(peak, t0 + atk);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + o.dur);
        osc.connect(g);
        g.connect(this.master);
        if (o.reverb) g.connect(this.conv);
        this.activeNodes++;
        osc.onended = function () {
          try { osc.disconnect(); g.disconnect(); } catch (e) {}
          self.activeNodes = Math.max(0, self.activeNodes - 1);
        };
        osc.start(t0);
        osc.stop(t0 + o.dur + 0.06);
      } catch (e) {}
    },

    /* ---- named cues ------------------------------------------------------- */
    contact: function () {
      if (!this.can('contact', 50)) return;
      this.noise({ ftype: 'lowpass', f0: 540, f1: 160, q: 1.5, dur: 0.18, gain: 0.18, attack: 0.004, reverb: true });
      this.tone({ type: 'sine', f0: 125, f1: 42, dur: 0.18, gain: 0.11, attack: 0.004 });
    },

    squish: function (intensity) {
      if (!this.can('squish', 95)) return;
      if (!isFinite(intensity)) intensity = 0;
      intensity = Math.max(0, Math.min(1, intensity));
      var p = 0.8 + Math.random() * 0.4;
      this.noise({
        ftype: 'bandpass',
        f0: (500 + intensity * 420) * p,
        f1: (200 + intensity * 140) * p,
        q: 2.4,
        dur: 0.12 + Math.random() * 0.06,
        gain: 0.08 + intensity * 0.07,
        attack: 0.005,
        reverb: true
      });
      this.tone({ type: 'sine', f0: 160 * p, f1: 65 * p, dur: 0.11, gain: 0.05 + intensity * 0.03, attack: 0.004 });
    },

    fracture: function () {
      if (!this.can('frac', 60)) return;
      this.noise({ ftype: 'highpass', f0: 2800, f1: 1100, q: 0.95, dur: 0.04, gain: 0.26, attack: 0.001 });
      this.noise({ ftype: 'bandpass', f0: 1500, f1: 520, q: 2.1, dur: 0.09, gain: 0.16, attack: 0.002, delay: 0.018, reverb: true });
      this.tone({ type: 'triangle', f0: 105, f1: 35, dur: 0.11, gain: 0.14, attack: 0.003 });
    },

    eyePop: function (delay) {
      delay = isFinite(delay) ? Math.max(0, delay) : 0;
      if (!this.can('eyepop', 55)) return;
      this.noise({ ftype: 'bandpass', f0: 980, f1: 180, q: 1.7, dur: 0.15, gain: 0.22, attack: 0.003, delay: delay, reverb: true });
      this.tone({ type: 'sine', f0: 440, f1: 55, dur: 0.14, gain: 0.12, attack: 0.002, delay: delay });
      this.noise({ ftype: 'highpass', f0: 3400, q: 0.75, dur: 0.04, gain: 0.09, attack: 0.001, delay: delay + 0.012 });
    },

    coughBlood: function () {
      if (!this.can('cough', 75)) return;
      this.noise({ ftype: 'bandpass', f0: 720, f1: 340, q: 2.5, dur: 0.11, gain: 0.15, attack: 0.004 });
      this.noise({ ftype: 'bandpass', f0: 950, f1: 260, q: 2.1, dur: 0.14, gain: 0.12, attack: 0.005, delay: 0.1, reverb: true });
      this.tone({ type: 'sawtooth', f0: 115, f1: 50, dur: 0.2, gain: 0.04, attack: 0.012 });
    },

    brainHit: function () {
      if (!this.can('brain', 75)) return;
      this.noise({ ftype: 'lowpass', f0: 240, f1: 75, q: 1.3, dur: 0.26, gain: 0.18, attack: 0.004, reverb: true });
      this.tone({ type: 'sine', f0: 88, f1: 28, dur: 0.28, gain: 0.15, attack: 0.004 });
    },

    explode: function () {
      if (!this.can('explode', 45)) return;
      this.tone({ type: 'sine', f0: 78, f1: 22, dur: 0.36, gain: 0.32, attack: 0.002 });
      this.tone({ type: 'triangle', f0: 145, f1: 32, dur: 0.2, gain: 0.14, attack: 0.002 });
      this.noise({ ftype: 'bandpass', f0: 1900, f1: 380, q: 0.85, dur: 0.5, gain: 0.3, attack: 0.003, reverb: true });
      this.noise({ ftype: 'lowpass', f0: 680, f1: 140, q: 1.15, dur: 0.65, gain: 0.17, attack: 0.012, delay: 0.04, reverb: true });
      this.noise({ ftype: 'highpass', f0: 4200, q: 0.65, dur: 0.1, gain: 0.12, attack: 0.001 });
    },

    lift: function () {
      this.noise({ ftype: 'highpass', f0: 2300, f1: 850, q: 0.8, dur: 0.38, gain: 0.09, attack: 0.03 });
      this.tone({ type: 'sine', f0: 55, f1: 105, dur: 0.32, gain: 0.06, attack: 0.02 });
    },

    pressStart: function () {
      this.tone({ type: 'sine', f0: 42, f1: 58, dur: 0.3, gain: 0.09, attack: 0.02 });
      this.noise({ ftype: 'highpass', f0: 1700, f1: 3100, q: 0.8, dur: 0.24, gain: 0.05, attack: 0.03 });
    },

    drip: function () {
      if (!this.can('drip', 70)) return;
      var f = 680 + Math.random() * 450;
      this.tone({ type: 'sine', f0: f, f1: f * 0.32, dur: 0.1, gain: 0.055, attack: 0.002 });
    },

    tick: function () {
      if (!this.can('tick', 35)) return;
      this.noise({ ftype: 'bandpass', f0: 2300, q: 3.6, dur: 0.028, gain: 0.1, attack: 0.001 });
    },

    strandSnap: function () {
      if (!this.can('strandsnap', 55)) return;
      this.noise({ ftype: 'bandpass', f0: 1400, f1: 380, q: 2.0, dur: 0.11, gain: 0.14, attack: 0.002, reverb: true });
      this.tone({ type: 'sine', f0: 250, f1: 70, dur: 0.12, gain: 0.06, attack: 0.002 });
      this.noise({ ftype: 'highpass', f0: 3600, q: 0.7, dur: 0.03, gain: 0.07, attack: 0.001 });
    },

    injury: function (type) {
      if (!this.ctx) return;
      try {
        switch (type) {
          case 'fracture': this.fracture(); break;
          case 'eyeBleed': this.eyePop(0); break;
          case 'blindBoth': this.eyePop(0); this.eyePop(0.06); break;
          case 'coughBlood': this.coughBlood(); break;
          case 'brainDamage': this.brainHit(); break;
          case 'mangled': this.fracture(); break;
          case 'brokenArm': this.fracture(); break;
          case 'gutsOut': this.squish(1); break;
          case 'incontinence': this.drip(); break;
          default: break;
        }
      } catch (e) {}
    },

    dispose: function () {
      this.setHydraulic(false, 0);
      if (this.hyd) {
        try {
          this.hyd.o1.stop();
          this.hyd.o2.stop();
          this.hyd.lfo.stop();
        } catch (e) {}
        this.hyd = null;
      }
    }
  };

  BHP.AudioEngine = AudioEngine;
})();
