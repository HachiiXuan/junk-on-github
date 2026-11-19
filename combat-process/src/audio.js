// ---------------------------------------------------------------------------
// COMBAT PROCESS — procedural WebAudio sound engine (no external assets)
// ---------------------------------------------------------------------------

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.ambientGain = null;
    this.noiseBuf = null;
    this.volume = 0.65;
    this.muted = false;
    this.started = false;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch (e) {
      return;
    }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;

    // A little low-end weight, then a punchy compressor and a final limiter.
    const bass = ctx.createBiquadFilter();
    bass.type = 'lowshelf';
    bass.frequency.value = 105;
    bass.gain.value = 5;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -13;
    comp.knee.value = 10;
    comp.ratio.value = 9;
    comp.attack.value = 0.002;
    comp.release.value = 0.18;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1.5;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.06;
    this.master.connect(bass);
    bass.connect(comp);
    comp.connect(limiter);
    limiter.connect(ctx.destination);

    // noise buffer
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    this._startAmbient();
    this.started = true;
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
  }

  setMuted(m) {
    this.muted = !!m;
    if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
  }

  _now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  _tone(freq, dur, o = {}) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + (o.delay || 0);
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.type || 'square';
    osc.frequency.setValueAtTime(Math.max(1, freq), t0);
    if (o.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.slideTo), t0 + dur);
    if (o.detune) osc.detune.value = o.detune;
    let node = osc;
    if (o.filter) {
      const f = ctx.createBiquadFilter();
      f.type = o.filter;
      f.frequency.value = o.filterFreq || 1200;
      f.Q.value = o.q || 1;
      node.connect(f);
      node = f;
    }
    node.connect(g);
    g.connect(this.master);
    const peak = Math.max(0.0001, o.gain === undefined ? 0.05 : o.gain);
    const atk = o.attack === undefined ? 0.004 : o.attack;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  _noise(dur, o = {}) {
    if (!this.ctx || this.muted || !this.noiseBuf) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + (o.delay || 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.playbackRate.value = o.rate || 1;
    const f = ctx.createBiquadFilter();
    f.type = o.filter || 'lowpass';
    f.frequency.setValueAtTime(o.freq || 1200, t0);
    if (o.slideTo) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.slideTo), t0 + dur);
    f.Q.value = o.q || 0.8;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0001, o.gain === undefined ? 0.08 : o.gain), t0 + (o.attack || 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t0, Math.random() * 1.5);
    src.stop(t0 + dur + 0.02);
  }

  _punch(freq = 110, gain = 0.16, dur = 0.16) {
    // sub body + hard mid knock + tiny transient
    this._tone(freq, dur, { type: 'sine', gain, slideTo: Math.max(24, freq * 0.32) });
    this._tone(freq * 2.4, dur * 0.45, { type: 'triangle', gain: gain * 0.45, slideTo: freq * 0.6 });
    this._noise(0.035, { gain: gain * 0.75, freq: 3800, slideTo: 900, filter: 'highpass' });
  }

  _snap(gain = 0.07) {
    this._tone(2300, 0.018, { type: 'square', gain, slideTo: 900 });
    this._noise(0.025, { gain: gain * 0.8, freq: 5200, filter: 'highpass' });
  }

  _startAmbient() {
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    g.gain.setTargetAtTime(0.11, ctx.currentTime, 3.0);
    g.connect(this.master);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 180;
    lp.Q.value = 2;
    lp.connect(g);

    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o1.frequency.value = 41.2;
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = 55;
    o2.detune.value = -7;
    const o3 = ctx.createOscillator();
    o3.type = 'sine';
    o3.frequency.value = 82.4;
    const g3 = ctx.createGain();
    g3.gain.value = 0.15;
    o1.connect(lp);
    o2.connect(lp);
    o3.connect(g3);
    g3.connect(lp);

    // slow breathing LFO
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.06;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 55;
    lfo.connect(lfoGain);
    lfoGain.connect(lp.frequency);

    // distant air hiss
    const nsrc = ctx.createBufferSource();
    nsrc.buffer = this.noiseBuf;
    nsrc.loop = true;
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = 420;
    nf.Q.value = 0.7;
    const ng = ctx.createGain();
    ng.gain.value = 0.045;
    nsrc.connect(nf);
    nf.connect(ng);
    ng.connect(g);

    const t = ctx.currentTime;
    o1.start(t); o2.start(t); o3.start(t); lfo.start(t); nsrc.start(t);
    this.ambientGain = g;
  }

  // --- named sounds -------------------------------------------------------
  play(name, opt = {}) {
    if (!this.ctx || this.muted) return;
    const v = opt.volume === undefined ? 1 : opt.volume;
    switch (name) {
      case 'ui':
        this._tone(1100, 0.03, { type: 'square', gain: 0.022 * v });
        break;
      case 'boot':
        this._tone(760, 0.02, { type: 'square', gain: 0.012 * v });
        break;
      case 'bootok':
        this._tone(980, 0.03, { type: 'sine', gain: 0.02 * v });
        break;
      case 'error':
        this._tone(150, 0.28, { type: 'sawtooth', gain: 0.07 * v, slideTo: 90, filter: 'lowpass', filterFreq: 600 });
        this._noise(0.22, { gain: 0.04 * v, freq: 900 });
        break;
      case 'alarm':
        for (let i = 0; i < 3; i++) {
          this._tone(520, 0.24, { type: 'square', gain: 0.075 * v, slideTo: 920, delay: i * 0.26 });
        }
        this._noise(0.7, { gain: 0.035 * v, freq: 1600, filter: 'bandpass', q: 1.2 });
        break;
      case 'glitch':
        this._noise(0.5, { gain: 0.12 * v, freq: 3200, filter: 'bandpass', q: 1.2 });
        this._tone(45, 0.45, { type: 'square', gain: 0.07 * v });
        break;
      case 'shot_pistol':
        this._snap(0.06 * v);
        this._noise(0.12, { gain: 0.15 * v, freq: 2800, slideTo: 220 });
        this._punch(105, 0.19 * v, 0.2);
        break;
      case 'shot_rifle':
        this._snap(0.05 * v);
        this._noise(0.08, { gain: 0.12 * v, freq: 3200, slideTo: 480 });
        this._punch(125, 0.145 * v, 0.14);
        break;
      case 'shot_shotgun':
        this._noise(0.32, { gain: 0.27 * v, freq: 1700, slideTo: 85 });
        this._punch(78, 0.27 * v, 0.32);
        this._snap(0.08 * v);
        break;
      case 'blade_swing':
        this._noise(0.2, { gain: 0.1 * v, freq: 900, slideTo: 3600, filter: 'bandpass', q: 0.8 });
        this._tone(180, 0.2, { type: 'sawtooth', gain: 0.055 * v, slideTo: 520, filter: 'lowpass', filterFreq: 2000 });
        break;
      case 'blade_hit':
        this._punch(72, 0.24 * v, 0.3);
        this._noise(0.2, { gain: 0.15 * v, freq: 2600, slideTo: 180, filter: 'bandpass', q: 0.7 });
        this._tone(540, 0.1, { type: 'square', gain: 0.07 * v, slideTo: 120 });
        break;
      case 'grenade_fire':
        this._punch(72, 0.24 * v, 0.28);
        this._noise(0.12, { gain: 0.09 * v, freq: 700 });
        break;
      case 'explosion':
        this._noise(1.1, { gain: 0.32 * v, freq: 1100, slideTo: 42, filter: 'lowpass' });
        this._tone(54, 0.95, { type: 'sine', gain: 0.32 * v, slideTo: 24 });
        this._tone(110, 0.32, { type: 'triangle', gain: 0.12 * v, slideTo: 40 });
        this._noise(0.12, { gain: 0.1 * v, freq: 3800, filter: 'highpass' });
        break;
      case 'hit':
        this._snap(0.05 * v);
        this._punch(190, 0.075 * v, 0.08);
        break;
      case 'hitmark':
        this._snap(0.055 * v);
        this._tone(2450, 0.035, { type: 'sine', gain: 0.035 * v, slideTo: 1800 });
        break;
      case 'kill':
        this._punch(82, 0.2 * v, 0.28);
        this._noise(0.2, { gain: 0.095 * v, freq: 2600, filter: 'bandpass', q: 0.7 });
        this._snap(0.07 * v);
        break;
      case 'enemy_shot':
        this._tone(400, 0.12, { type: 'sawtooth', gain: 0.055 * v, slideTo: 150 });
        this._noise(0.08, { gain: 0.035 * v, freq: 1400, filter: 'bandpass' });
        break;
      case 'hurt':
        this._punch(88, 0.22 * v, 0.3);
        this._noise(0.2, { gain: 0.13 * v, freq: 600, slideTo: 90 });
        this._tone(58, 0.28, { type: 'sawtooth', gain: 0.1 * v, slideTo: 34 });
        break;
      case 'jump':
        this._tone(260, 0.1, { type: 'sine', gain: 0.055 * v, slideTo: 640 });
        break;
      case 'jumppad':
        this._punch(58, 0.25 * v, 0.34);
        this._tone(170, 0.3, { type: 'triangle', gain: 0.12 * v, slideTo: 840 });
        this._noise(0.28, { gain: 0.16 * v, freq: 480, slideTo: 2600, filter: 'bandpass', q: 0.8 });
        break;
      case 'dash':
        this._noise(0.26, { gain: 0.12 * v, freq: 2400, slideTo: 240, filter: 'bandpass', q: 0.9 });
        this._punch(150, 0.09 * v, 0.2);
        this._tone(900, 0.12, { type: 'sine', gain: 0.035 * v, slideTo: 300 });
        break;
      case 'doublejump':
        this._tone(420, 0.1, { type: 'triangle', gain: 0.06 * v, slideTo: 980 });
        break;
      case 'land':
        this._punch(76, 0.14 * v, 0.16);
        break;
      case 'reload':
        this._tone(700, 0.02, { type: 'square', gain: 0.025 * v });
        this._tone(500, 0.03, { type: 'square', gain: 0.022 * v, delay: 0.9 });
        break;
      case 'empty':
        this._tone(1200, 0.02, { type: 'square', gain: 0.02 * v });
        break;
      case 'pickup':
        this._tone(660, 0.1, { type: 'sine', gain: 0.04 * v });
        this._tone(990, 0.16, { type: 'sine', gain: 0.035 * v, delay: 0.07 });
        break;
      case 'unlock':
        [523, 659, 784, 1046].forEach((f, i) => this._tone(f, 0.22, { type: 'sine', gain: 0.05 * v, delay: i * 0.08 }));
        break;
      case 'skill':
        this._tone(180, 0.35, { type: 'sawtooth', gain: 0.08 * v, slideTo: 1400, filter: 'lowpass', filterFreq: 2600 });
        break;
      case 'overclock':
        this._tone(90, 0.8, { type: 'sawtooth', gain: 0.1 * v, slideTo: 38, filter: 'lowpass', filterFreq: 720 });
        this._noise(0.7, { gain: 0.08 * v, freq: 3200, slideTo: 280, filter: 'bandpass', q: 1.1 });
        this._tone(1200, 0.5, { type: 'sine', gain: 0.045 * v, slideTo: 180 });
        break;
      case 'summon':
        for (let i = 0; i < 3; i++) {
          this._tone(640, 0.16, { type: 'square', gain: 0.055 * v, slideTo: 180, delay: i * 0.12 });
        }
        this._noise(0.5, { gain: 0.08 * v, freq: 2400, slideTo: 300, filter: 'bandpass', q: 0.8 });
        this._tone(55, 0.5, { type: 'sawtooth', gain: 0.09 * v, slideTo: 34 });
        break;
      case 'skill_end':
        this._tone(900, 0.25, { type: 'sine', gain: 0.06 * v, slideTo: 220 });
        break;
      case 'laser':
        this._tone(62, 4.6, { type: 'sawtooth', gain: 0.11 * v, filter: 'lowpass', filterFreq: 460, slideTo: 44 });
        this._tone(1300, 0.6, { type: 'sawtooth', gain: 0.045 * v, slideTo: 190, filter: 'bandpass', filterFreq: 1800 });
        this._noise(0.7, { gain: 0.06 * v, freq: 2600, slideTo: 420, filter: 'bandpass', q: 0.9 });
        break;
      case 'bossDown':
        this._tone(44, 3.0, { type: 'sawtooth', gain: 0.22 * v, slideTo: 20, filter: 'lowpass', filterFreq: 380 });
        this._noise(2.4, { gain: 0.18 * v, freq: 1000, slideTo: 35 });
        this._tone(300, 1.6, { type: 'square', gain: 0.06 * v, slideTo: 38 });
        break;
      case 'scan':
        this._tone(880, 0.9, { type: 'sine', gain: 0.04 * v, slideTo: 1760, attack: 0.02 });
        this._tone(440, 0.9, { type: 'sine', gain: 0.03 * v, slideTo: 880 });
        break;
      case 'elevator':
        this._noise(2.8, { gain: 0.05, freq: 180, filter: 'lowpass', attack: 0.4 });
        this._tone(55, 2.8, { type: 'sawtooth', gain: 0.04, filter: 'lowpass', filterFreq: 200 });
        break;
      case 'ding':
        this._tone(1046, 0.5, { type: 'sine', gain: 0.06, attack: 0.005 });
        this._tone(1568, 0.35, { type: 'sine', gain: 0.03, delay: 0.02 });
        break;
      case 'door':
        this._noise(0.8, { gain: 0.05, freq: 400, filter: 'bandpass', q: 0.8 });
        this._tone(70, 0.7, { type: 'sawtooth', gain: 0.035, filter: 'lowpass', filterFreq: 300 });
        break;
      case 'death':
        this._tone(300, 1.4, { type: 'sawtooth', gain: 0.08, slideTo: 30, filter: 'lowpass', filterFreq: 900 });
        this._noise(1.2, { gain: 0.06, freq: 1200, slideTo: 60 });
        break;
      case 'wave':
        this._tone(140, 0.5, { type: 'sawtooth', gain: 0.05, slideTo: 280 });
        break;
      case 'clear':
        [392, 523, 659, 784].forEach((f, i) => this._tone(f, 0.4, { type: 'triangle', gain: 0.05, delay: i * 0.09 }));
        break;
      default:
        break;
    }
  }
}

export const audio = new AudioEngine();
