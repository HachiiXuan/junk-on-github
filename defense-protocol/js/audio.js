/* =====================================================================
 * 极简合成音效（WebAudio，无外部资源）
 * 首次点击后才创建 AudioContext，符合浏览器自动播放策略。
 * ===================================================================== */
(function () {
  'use strict';
  var DP = window.DP;

  function Audio() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
    this.noiseBuf = null;
    this.lastShot = 0;
    try {
      this.muted = localStorage.getItem('dp_muted') === '1';
    } catch (e) {}
  }

  Audio.prototype.ensure = function () {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);

      var len = Math.floor(this.ctx.sampleRate * 0.5);
      var buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      this.noiseBuf = buf;
      return true;
    } catch (e) {
      return false;
    }
  };

  Audio.prototype.setMuted = function (m) {
    this.muted = m;
    try { localStorage.setItem('dp_muted', m ? '1' : '0'); } catch (e) {}
    if (this.master) this.master.gain.value = m ? 0 : 0.5;
  };

  Audio.prototype.tone = function (freq, dur, type, vol, slideTo) {
    if (!this.ensure() || this.muted) return;
    var c = this.ctx, t = c.currentTime;
    var o = c.createOscillator();
    var g = c.createGain();
    o.type = type || 'square';
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol == null ? 0.14 : vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  };

  Audio.prototype.noise = function (dur, vol, filterFreq, type) {
    if (!this.ensure() || this.muted) return;
    var c = this.ctx, t = c.currentTime;
    var src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    var g = c.createGain();
    var f = c.createBiquadFilter();
    f.type = type || 'lowpass';
    f.frequency.value = filterFreq || 1200;
    g.gain.setValueAtTime(vol == null ? 0.2 : vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + dur + 0.02);
  };

  Audio.prototype.shoot = function () {
    var now = performance.now();
    if (now - this.lastShot < 45) return;
    this.lastShot = now;
    this.tone(760 + Math.random() * 120, 0.055, 'square', 0.045, 380);
  };
  Audio.prototype.hit = function () { this.tone(320, 0.04, 'triangle', 0.03, 200); };
  Audio.prototype.boom = function (big) {
    this.noise(big ? 0.5 : 0.26, big ? 0.32 : 0.16, big ? 700 : 1400);
    this.tone(big ? 90 : 150, big ? 0.32 : 0.16, 'sine', big ? 0.22 : 0.1, 40);
  };
  Audio.prototype.place = function () {
    this.tone(520, 0.08, 'sine', 0.12, 780);
    this.tone(880, 0.09, 'triangle', 0.06, 1100);
  };
  Audio.prototype.remove = function () { this.tone(420, 0.1, 'sawtooth', 0.07, 180); };
  Audio.prototype.error = function () { this.tone(160, 0.12, 'sawtooth', 0.08, 110); };
  Audio.prototype.ready = function () {
    this.tone(660, 0.1, 'sine', 0.1);
    setTimeout(function () { this.tone(990, 0.14, 'sine', 0.1); }.bind(this), 90);
  };
  Audio.prototype.wave = function () {
    this.tone(220, 0.24, 'sawtooth', 0.07, 330);
    setTimeout(function () { this.tone(330, 0.3, 'triangle', 0.06, 220); }.bind(this), 120);
  };
  Audio.prototype.alarm = function () {
    this.tone(880, 0.12, 'square', 0.08);
    setTimeout(function () { this.tone(660, 0.18, 'square', 0.08); }.bind(this), 130);
  };
  Audio.prototype.win = function () {
    var notes = [523, 659, 784, 1046];
    notes.forEach(function (f, i) {
      setTimeout(function () { this.tone(f, 0.28, 'triangle', 0.11); }.bind(this), i * 110);
    }, this);
  };
  Audio.prototype.lose = function () {
    var notes = [392, 330, 262, 196];
    notes.forEach(function (f, i) {
      setTimeout(function () { this.tone(f, 0.36, 'sawtooth', 0.1); }.bind(this), i * 150);
    }, this);
  };

  DP.Audio = new Audio();
})();
