/* ============================================================================
   BHP · Simulation core
   A render-agnostic port of the original single-file game. The 2D canvas view
   and the 3D Three.js view both read this state, so every mechanic — wandering,
   fear, hops, collisions, injury thresholds, blood pool, strands, speech
   bubbles, the slider and the speed modes — is guaranteed to be identical.

   Coordinates are "simulation pixels": X grows right, Y grows down.
   Renderers map them onto their own canvas / world.
   ========================================================================== */
(function () {
  'use strict';

  var BHP = (window.BHP = window.BHP || {});

  var PI2 = Math.PI * 2;

  var SPEEDS = { slow: 1 / 30, normal: 0.52, fast: 6.5 };
  var LIFT_SPEED = 1.35;

  var MAX_BALLS = 12;
  var MAX_PARTICLES = 520;
  var MAX_STRANDS = 95;
  var MAX_STAINS = 80;
  var MAX_PLATE_BLOOD = 40;

  var INJURY_PRIORITY = ['gutsOut', 'brokenArm', 'brainDamage', 'coughBlood', 'blindBoth', 'eyeBleed', 'mangled', 'fracture', 'incontinence'];

  var NULL_AUDIO = {
    init: function () {}, resume: function () {}, setMuted: function () {}, setHydraulic: function () {},
    contact: function () {}, squish: function () {}, fracture: function () {}, eyePop: function () {},
    coughBlood: function () {}, brainHit: function () {}, explode: function () {}, lift: function () {},
    pressStart: function () {}, drip: function () {}, tick: function () {}, strandSnap: function () {},
    injury: function () {}, dispose: function () {}
  };

  function clamp(v, a, b) {
    if (!isFinite(v)) return a;
    return v < a ? a : v > b ? b : v;
  }

  /* ========================================================================== */
  function Sim(opts) {
    opts = opts || {};
    this.W = Math.max(1, opts.W || 480);
    this.H = Math.max(1, opts.H || 800);
    this.audio = opts.audio || NULL_AUDIO;
    this.i18n = opts.i18n || null;
    this.ballScale = (isFinite(opts.ballScale) && opts.ballScale > 0) ? opts.ballScale : 1;
    this.onExplode = typeof opts.onExplode === 'function' ? opts.onExplode : null;

    this.G = {};

    this.progress = 0;
    this.pressY = 0;
    this.pressing = false;
    this.lifting = false;
    this.speedMode = 'normal';

    this.balls = [];
    this.particles = [];
    this.stains = [];
    this.strands = [];
    this.plateBlood = [];
    this.shake = 0;
    this.tAcc = 0;
    this.hydOn = false;
    this.envDread = 0;

    this.bloodPool = { level: 0, targetLevel: 0, maxLevel: 24 };

    this.maxBalls = MAX_BALLS;
    this.maxParticles = MAX_PARTICLES;
    this.maxStrands = MAX_STRANDS;
    this.maxStains = MAX_STAINS;
    this.maxPlateBlood = MAX_PLATE_BLOOD;

    this.nextBallId = 1;
    this.age = 0;

    this.layout();
    this.pressY = this.G.startPressY;
  }

  Sim.prototype = {
    /* ---------------------------------------------------------------------- */
    clamp: clamp,

    layout: function () {
      var W = this.W;
      var H = this.H;
      var G = this.G;
      var wide = W >= 760;

      G.baseY = Math.round(H * 0.86);
      G.baseH = Math.max(16, Math.round(H * 0.05));
      G.colW = Math.max(12, Math.round(W * 0.035));
      G.plateW = Math.min(W * 0.84, wide ? 820 : 480);
      G.plateH = Math.max(22, Math.round(H * 0.042));
      G.beamH = Math.max(18, Math.round(H * 0.055));
      G.startPressY = G.baseY - H * 0.58;
      G.minPressY = G.baseY - Math.max(4, H * 0.008);
      G.travel = Math.max(1, G.minPressY - G.startPressY);
      G.rodW = Math.min(W * 0.16, wide ? 120 : 90);
      G.r = Math.max(42, Math.min(Math.min(W, H) * 0.17, wide ? 160 : 115) * this.ballScale);
      G.wide = wide;

      for (var i = 0; i < this.balls.length; i++) {
        this.balls[i].r = G.r;
      }

      var oldMax = this.bloodPool.maxLevel || 0;
      this.bloodPool.maxLevel = Math.max(24, H * 0.08);
      if (oldMax > 0 && oldMax !== this.bloodPool.maxLevel) {
        var rl = this.bloodPool.level / oldMax;
        var rt = this.bloodPool.targetLevel / oldMax;
        this.bloodPool.level = rl * this.bloodPool.maxLevel;
        this.bloodPool.targetLevel = rt * this.bloodPool.maxLevel;
      }

      this.pressY = G.startPressY + this.progress * G.travel;
    },

    resize: function (W, H) {
      this.W = Math.max(1, W);
      this.H = Math.max(1, H);
      this.layout();
    },

    speed: function () {
      return SPEEDS[this.speedMode] || SPEEDS.normal;
    },

    setSpeed: function (mode) {
      if (!SPEEDS[mode]) return false;
      this.speedMode = mode;
      this.audio.tick();
      return true;
    },

    isMaxBalls: function () {
      return this.balls.length >= this.maxBalls;
    },

    /* ---------------------------------------------------------------------- */
    pickSay: function (pool) {
      var n = 8;
      if (this.i18n && typeof this.i18n.sayCount === 'function') {
        n = this.i18n.sayCount(pool) || 1;
      }
      return { pool: pool, idx: Math.floor(Math.random() * n) };
    },

    pickInjuryLine: function (b) {
      var pools = [];
      for (var i = 0; i < INJURY_PRIORITY.length; i++) {
        var k = INJURY_PRIORITY[i];
        if (b.injuries[k]) pools.push(k);
      }
      if (!pools.length) return null;
      if (Math.random() < 0.62) return this.pickSay(pools[0]);
      return this.pickSay(pools[Math.floor(Math.random() * pools.length)]);
    },

    /* ---------------------------------------------------------------------- */
    addBall: function () {
      if (this.balls.length >= this.maxBalls) {
        this.audio.tick();
        return null;
      }

      if (this.progress > 0.001 || this.pressing || this.lifting) {
        this.progress = 0;
        this.pressing = false;
        this.lifting = false;
        this.pressY = this.G.startPressY;
        this.audio.setHydraulic(false, 0);
        this.hydOn = false;
      }

      var r = this.G.r;
      var half = Math.max(2, this.G.plateW / 2 - r * 1.25);
      var bx = this.W / 2;
      for (var tries = 0; tries < 14; tries++) {
        var cand = this.W / 2 + (Math.random() * 2 - 1) * half;
        var ok = true;
        for (var i = 0; i < this.balls.length; i++) {
          var other = this.balls[i];
          if (Math.abs(cand - other.x) < other.r * other.hScale + r + 6) { ok = false; break; }
        }
        if (ok) { bx = cand; break; }
        bx = cand;
      }

      var b = {
        id: this.nextBallId++,
        x: bx, r: r, vScale: 1, hScale: 1,
        fear: 0, mood: 'idle', lastMood: '',
        blink: 0, nextBlink: 1 + Math.random() * 2,
        gaze: { x: 0, y: 0 }, gazeTarget: { x: 0, y: 0 }, gazeTimer: 0,
        tt: Math.random() * 10,
        bubble: null, bubbleTimer: 1.5 + Math.random() * 2.5,
        sweats: [], sweatTimer: 0.5,
        hop: 0, hopV: 0, hopTimer: 0.6,
        wanderDir: Math.random() < 0.5 ? -1 : 1, wanderTimer: 0,
        tilt: 0, tiltTarget: 0,
        wasPressed: false, squishSfxTimer: 0,
        injN: 0,
        injuries: {
          fracture: false, eyeBleed: false, blindBoth: false, coughBlood: false,
          brainDamage: false, mangled: false, brokenArm: false, gutsOut: false, incontinence: false
        },
        injuryBleedTimer: 0, spasm: 0, spasmTimer: 2 + Math.random() * 3,
        coughTimer: 1 + Math.random(), peeTimer: 0.4,
        bloodDripTimer: 0.2,
        seed: Math.random() * 100
      };

      this.balls.push(b);
      this.audio.tick();
      return b;
    },

    /* ---------------------------------------------------------------------- */
    press: function () {
      if (this.balls.length === 0) this.addBall();
      if (this.progress >= 0.999) this.progress = 0;
      this.pressing = true;
      this.lifting = false;
      this.audio.pressStart();
      return true;
    },

    lift: function () {
      this.pressing = false;
      this.lifting = true;
      this.audio.lift();
      return true;
    },

    /** Manual slider / direct depth control. */
    setProgress: function (p) {
      if (!isFinite(p)) return;
      this.progress = clamp(p, 0, 1);
      this.pressing = false;
      this.lifting = false;
    },

    stopMotion: function () {
      this.pressing = false;
      this.lifting = false;
      this.audio.setHydraulic(false, 0);
      this.hydOn = false;
    },

    /* ---------------------------------------------------------------------- */
    pushP: function (p) {
      if (this.particles.length < this.maxParticles) this.particles.push(p);
    },

    triggerInjury: function (b, type) {
      if (!b.injuries[type]) {
        b.injuries[type] = true;
        b.injN = b.injN + 1;
      }
      b.lastMood = '';
      b.bubble = { say: this.pickSay(type), life: 0, maxLife: 2.4 };

      var G = this.G;
      var H = this.H;
      var cy = G.baseY - b.r * b.vScale - b.hop;
      var cx = b.x;
      var self = this;

      function burst(count, colors, opts) {
        opts = opts || {};
        for (var i = 0; i < count; i++) {
          var a = Math.random() * PI2;
          var spd = (0.35 + Math.random() * (opts.spd || 1.15)) * H;
          self.pushP({
            x: cx + (Math.random() - 0.5) * b.r * b.hScale * 1.5,
            y: cy + (opts.yOff || 0) + (Math.random() - 0.5) * b.r * 0.9,
            vx: Math.cos(a) * spd * 0.9,
            vy: Math.sin(a) * spd * 0.7 - H * 0.42,
            r: (opts.rMin || 1.8) + Math.random() * (opts.rMax || 4.2),
            life: 0, maxLife: 1.0 + Math.random() * 1.1,
            col: colors[Math.floor(Math.random() * colors.length)],
            shape: opts.shape || 'circle'
          });
        }
      }

      function plateSplash(count) {
        for (var i = 0; i < count; i++) {
          if (self.plateBlood.length >= self.maxPlateBlood) break;
          self.plateBlood.push({
            x: (Math.random() - 0.5) * self.G.plateW * 0.85,
            y: Math.random() * self.G.plateH * 0.6,
            r: 3 + Math.random() * 9,
            a: 0.55 + Math.random() * 0.4,
            life: 0,
            maxLife: 18 + Math.random() * 14,
            col: Math.random() < 0.35 ? '#6b0518' : '#8f0a22',
            rot: (Math.random() - 0.5) * 1.2
          });
        }
      }

      switch (type) {
        case 'fracture':
          b.tiltTarget = (Math.random() < 0.5 ? -1 : 1) * (0.18 + Math.random() * 0.16);
          burst(14, ['#f0ead6', '#e0d8c0', '#c9b8a0'], { spd: 0.7, rMin: 1.5, rMax: 3.2 });
          burst(8, ['#8f0a22', '#a30b22'], { spd: 0.5, rMin: 1.2, rMax: 2.5 });
          this.shake = Math.max(this.shake, 0.42);
          break;
        case 'eyeBleed':
          burst(32, ['#a30b22', '#ff3355', '#c00c24', '#6b0518', '#ff1a3a'], { spd: 1.25, yOff: -b.r * 0.12, rMin: 2, rMax: 4.8 });
          plateSplash(4);
          this.shake = Math.max(this.shake, 0.65);
          break;
        case 'blindBoth':
          burst(42, ['#a30b22', '#ff3355', '#c00c24', '#6b0518', '#ff1a3a', '#4a020e'], { spd: 1.35, yOff: -b.r * 0.08, rMin: 2.2, rMax: 5.5 });
          plateSplash(7);
          this.shake = Math.max(this.shake, 0.85);
          break;
        case 'coughBlood':
          burst(22, ['#8f0a22', '#c00c24', '#6b0518', '#ff3355'], { spd: 0.9, yOff: b.r * 0.3, rMin: 2.2, rMax: 5.2 });
          plateSplash(3);
          break;
        case 'brainDamage':
          burst(28, ['#e8d5c0', '#c9a890', '#a88c74', '#8f0a22', '#c00c24'], { spd: 1.1, yOff: -b.r * 0.58, rMin: 2.2, rMax: 5.5 });
          plateSplash(5);
          this.shake = Math.max(this.shake, 0.75);
          break;
        case 'mangled':
          burst(36, ['#8f0a22', '#c00c24', '#5a0616', '#ff3355', '#4a020e'], { spd: 1.15, rMin: 2.5, rMax: 5.5 });
          plateSplash(8);
          this.shake = Math.max(this.shake, 0.9);
          break;
        case 'brokenArm':
          burst(26, ['#f0ead6', '#8f0a22', '#c00c24', '#ff3355'], { spd: 1.3, rMin: 1.8, rMax: 4.5 });
          plateSplash(4);
          this.shake = Math.max(this.shake, 0.75);
          break;
        case 'gutsOut':
          burst(40, ['#c96f8a', '#a84a68', '#e08aa2', '#8f0a22', '#ff3355', '#6b0518'], { spd: 1.2, rMin: 3, rMax: 6.5 });
          plateSplash(10);
          this.shake = Math.max(this.shake, 1.0);
          break;
        case 'incontinence':
          burst(14, ['#c9c93a', '#a8b820', '#dfe04a'], { spd: 0.5, yOff: b.r * 0.5, rMin: 1.8, rMax: 3.5, shape: 'drop' });
          break;
        default: break;
      }

      this.audio.injury(type);
    },

    /* ---------------------------------------------------------------------- */
    spawnStrands: function (b) {
      if (!b) return;
      var G = this.G;
      var H = this.H;
      var plateBottom = this.pressY;
      var spread = b.r * b.hScale * 1.7;
      var count = 11 + Math.floor(Math.random() * 9);
      var restLen = Math.max(10, G.travel * 0.28);

      for (var i = 0; i < count; i++) {
        var x = b.x + (Math.random() - 0.5) * spread;
        var col;
        var rnd = Math.random();
        if (rnd < 0.72) col = ['#8f0a22', '#a30b22', '#c00c24', '#6b0518', '#4a020e'][Math.floor(Math.random() * 5)];
        else if (rnd < 0.9) col = ['#c96f8a', '#a84a68', '#d67a96', '#e08aa2'][Math.floor(Math.random() * 4)];
        else col = ['#e8d5c0', '#d4c4a8', '#c9a890'][Math.floor(Math.random() * 3)];

        var beadN = Math.random() < 0.68 ? 1 + Math.floor(Math.random() * 3) : 0;
        var beads = [];
        for (var k = 0; k < beadN; k++) {
          beads.push({
            p: 0.22 + Math.random() * 0.55,
            r: 1.8 + Math.random() * 3.5,
            col: Math.random() < 0.65 ? '#8f0a22' : '#c00c24'
          });
        }

        var stubRatio, breakType;
        var rndSide = Math.random();
        if (rndSide < 0.4) {
          breakType = 'bottom';
          stubRatio = 0.02 + Math.random() * 0.13;
        } else if (rndSide < 0.75) {
          breakType = 'top';
          stubRatio = 0.78 + Math.random() * 0.18;
        } else {
          breakType = 'middle';
          stubRatio = 0.28 + Math.random() * 0.42;
        }

        this.strands.push({
          x: x,
          phase: Math.random() * PI2,
          width: 1.8 + Math.random() * 5.5,
          color: col,
          state: 'attached',
          topY: plateBottom,
          bottomY: G.baseY,
          restLen: restLen,
          breakRatio: 1.22 + Math.random() * 1.6,
          stubRatio: stubRatio,
          breakType: breakType,
          hangShrink: 2.8 + Math.random() * 2.4,
          stubSink: 1.9 + Math.random() * 1.7,
          hangTop: 0,
          stubBottom: 0,
          hangAnchorY: plateBottom,
          stubAnchorY: G.baseY,
          breakT: 0,
          wobble: 0.7 + Math.random() * 1.8,
          beads: beads,
          life: 0,
          maxLife: 18 + Math.random() * 12,
          hangFollowPlate: true,
          stubFollowBase: true,
          hangBounceV: 0,
          hangBounceY: 0,
          stubBounceV: 0,
          stubBounceY: 0,
          zSeed: Math.random() * 100
        });
      }

      while (this.strands.length > this.maxStrands) this.strands.shift();
    },

    updateStrands: function (dt) {
      var G = this.G;
      var H = this.H;
      var GRAV = H * 3.0;

      for (var i = this.strands.length - 1; i >= 0; i--) {
        var s = this.strands[i];
        s.life += dt;
        if (s.life > s.maxLife) { this.strands.splice(i, 1); continue; }

        if (s.state === 'attached') {
          s.topY = this.pressY;
          s.bottomY = G.baseY;
          var len = s.bottomY - s.topY;

          var stretched = len > s.restLen * s.breakRatio;
          var nearMax = len > G.travel * 0.91;
          var fullyUp = this.progress <= 0.02 && len > 10;
          var abnormal = len < -2;

          if (stretched || nearMax || fullyUp || abnormal) {
            s.state = 'broken';
            s.breakT = 0;
            s.hangAnchorY = this.pressY;
            s.stubAnchorY = G.baseY;

            var totalLen = Math.max(4, G.baseY - this.pressY);
            var stubLen = Math.max(3, totalLen * s.stubRatio);
            s.stubBottom = stubLen;
            s.hangTop = Math.max(4, totalLen - stubLen);

            if (s.breakType === 'bottom') {
              s.hangFollowPlate = true;
              s.stubFollowBase = false;
              s.stubBounceY = 0;
              s.stubBounceV = -(H * 0.3 + Math.random() * H * 0.28);
            } else if (s.breakType === 'top') {
              s.hangFollowPlate = false;
              s.stubFollowBase = true;
              s.hangBounceY = 0;
              s.hangBounceV = H * 0.3 + Math.random() * H * 0.28;
            } else {
              if (Math.random() < 0.5) {
                s.hangFollowPlate = true;
                s.stubFollowBase = false;
                s.stubBounceY = 0;
                s.stubBounceV = -(H * 0.16 + Math.random() * H * 0.2);
              } else {
                s.hangFollowPlate = false;
                s.stubFollowBase = true;
                s.hangBounceY = 0;
                s.hangBounceV = H * 0.16 + Math.random() * H * 0.2;
              }
            }

            this.audio.strandSnap();

            for (var k = 0; k < 4; k++) {
              this.pushP({
                x: s.x + (Math.random() - 0.5) * 8,
                y: s.hangAnchorY + Math.random() * 12,
                vx: (Math.random() - 0.5) * 40,
                vy: 15 + Math.random() * 40,
                r: 1.5 + Math.random() * 2.8,
                life: 0, maxLife: 0.8 + Math.random() * 0.6,
                col: Math.random() < 0.5 ? '#8f0a22' : '#c00c24'
              });
            }
          }
        } else {
          s.breakT += dt;

          if (!s.hangFollowPlate) {
            s.hangBounceV += GRAV * dt;
            s.hangBounceY += s.hangBounceV * dt;
            var maxDrop = Math.max(0, G.baseY - s.hangAnchorY - s.hangTop);
            if (s.hangBounceY > maxDrop) {
              s.hangBounceY = maxDrop;
              s.hangBounceV = 0;
            }
            if (s.hangBounceY < 0) {
              s.hangBounceY = 0;
              s.hangBounceV = Math.max(0, s.hangBounceV);
            }
          }
          s.hangTop = Math.max(0, s.hangTop * Math.exp(-dt * s.hangShrink));

          if (!s.stubFollowBase) {
            s.stubBounceV += GRAV * dt;
            s.stubBounceY += s.stubBounceV * dt;
            if (s.stubBounceY > 0) {
              s.stubBounceY = 0;
              s.stubBounceV = 0;
            }
          }
          s.stubBottom = Math.max(0, s.stubBottom * Math.exp(-dt * s.stubSink));

          if (s.hangTop < 0.5 && s.stubBottom < 0.5 && s.breakT > 0.4) {
            s.life = s.maxLife + 1;
          }
        }
      }
    },

    /* ---------------------------------------------------------------------- */
    explodeBall: function (b) {
      var idx = this.balls.indexOf(b);
      if (idx >= 0) this.balls.splice(idx, 1);

      var G = this.G;
      var H = this.H;
      var cx = b.x;
      var cy = G.baseY - b.r * b.vScale - b.hop;
      var hw = b.r * b.hScale;

      for (var i = 0; i < 72; i++) {
        var a = Math.random() * PI2;
        var spd = (0.4 + Math.random() * 1.55) * H;
        this.pushP({
          x: cx + (Math.random() - 0.5) * hw * 1.8,
          y: cy + (Math.random() - 0.5) * b.r * 1.15,
          vx: Math.cos(a) * spd * 0.95,
          vy: Math.sin(a) * spd * 0.8 - H * 0.55,
          r: 2.2 + Math.random() * Math.min(12, b.r * 0.26),
          life: 0, maxLife: 1.4 + Math.random() * 1.4,
          col: Math.random() < 0.3 ? '#ff3355' : (Math.random() < 0.5 ? '#c00c24' : (Math.random() < 0.7 ? '#ff1a3a' : '#6b0518'))
        });
      }
      for (var j = 0; j < 18; j++) {
        var a2 = Math.random() * PI2;
        var spd2 = (0.35 + Math.random() * 0.95) * H;
        this.pushP({
          x: cx + (Math.random() - 0.5) * hw,
          y: cy + (Math.random() - 0.5) * b.r,
          vx: Math.cos(a2) * spd2 * 0.75,
          vy: Math.sin(a2) * spd2 * 0.65 - H * 0.35,
          r: 3.5 + Math.random() * Math.min(9, b.r * 0.18),
          life: 0, maxLife: 1.6 + Math.random() * 1.3,
          col: Math.random() < 0.45 ? '#c96f8a' : (Math.random() < 0.7 ? '#a84a68' : '#e08aa2')
        });
      }
      for (var k = 0; k < 10; k++) {
        var a3 = Math.random() * PI2;
        var spd3 = (0.3 + Math.random() * 0.7) * H;
        this.pushP({
          x: cx + (Math.random() - 0.5) * hw * 0.8,
          y: cy + (Math.random() - 0.5) * b.r * 0.7,
          vx: Math.cos(a3) * spd3 * 0.6,
          vy: Math.sin(a3) * spd3 * 0.5 - H * 0.25,
          r: 1.8 + Math.random() * 3.5,
          life: 0, maxLife: 1.5 + Math.random() * 1.0,
          col: Math.random() < 0.6 ? '#f0ead6' : '#e0d8c0'
        });
      }

      for (var m = 0; m < 9; m++) {
        if (this.stains.length >= this.maxStains) break;
        this.stains.push({
          x: cx + (Math.random() - 0.5) * b.r * 4.5,
          y: G.baseY + 2 + Math.random() * Math.max(4, G.baseH * 0.6),
          rx: b.r * (0.35 + Math.random() * 0.95),
          ry: Math.max(4, b.r * 0.14 * (0.7 + Math.random())),
          a: 0.55 + Math.random() * 0.4,
          life: 0, maxLife: 12 + Math.random() * 8,
          col: Math.random() < 0.7 ? '#8f0a22' : '#6b0518',
          seed: Math.random() * 100
        });
      }

      for (var n = 0; n < 12; n++) {
        if (this.plateBlood.length >= this.maxPlateBlood) break;
        this.plateBlood.push({
          x: (Math.random() - 0.5) * G.plateW * 0.9,
          y: Math.random() * G.plateH * 0.7,
          r: 4 + Math.random() * 12,
          a: 0.6 + Math.random() * 0.35,
          life: 0,
          maxLife: 22 + Math.random() * 16,
          col: Math.random() < 0.35 ? '#6b0518' : '#8f0a22',
          rot: (Math.random() - 0.5) * 1.2
        });
      }

      var bloodAmt = H * (0.01 + (b.r / 115) * 0.008);
      this.bloodPool.targetLevel = Math.min(this.bloodPool.maxLevel, this.bloodPool.targetLevel + bloodAmt);

      this.shake = 1.25;
      this.audio.explode();
      this.spawnStrands(b);

      if (this.onExplode) {
        try {
          this.onExplode({
            x: cx, y: cy, r: b.r, vScale: b.vScale, hScale: b.hScale,
            id: b.id, seed: Math.random()
          });
        } catch (e) { console.warn(e); }
      }
    },

    /* ---------------------------------------------------------------------- */
    updateBloodPool: function (dt) {
      if (this.bloodPool.targetLevel > 0) {
        this.bloodPool.targetLevel = Math.max(0, this.bloodPool.targetLevel - dt * this.H * 0.0014);
      }
      var k = Math.min(1, dt * 2.2);
      this.bloodPool.level += (this.bloodPool.targetLevel - this.bloodPool.level) * k;
      if (this.bloodPool.level < 0.05) this.bloodPool.level = 0;
    },

    updateEnvDread: function () {
      var dread = 0;
      var worstInj = 0;
      for (var i = 0; i < this.balls.length; i++) {
        var n = this.balls[i].injN;
        if (n > worstInj) worstInj = n;
      }
      if (worstInj > 0) dread = Math.max(dread, 0.18 + worstInj * 0.075);

      if (this.bloodPool.maxLevel > 0) {
        var ratio = clamp(this.bloodPool.level / this.bloodPool.maxLevel, 0, 1);
        if (ratio > 0.03) dread = Math.max(dread, 0.14 + ratio * 0.52);
      }

      this.envDread = clamp(dread, 0, 0.78);
    },

    /* ---------------------------------------------------------------------- */
    updateBall: function (b, dt) {
      var G = this.G;
      var W = this.W;
      var H = this.H;
      var self = this;

      b.tt += dt;

      b.hopV -= H * 4.0 * dt;
      b.hop += b.hopV * dt;
      if (!isFinite(b.hop) || b.hop <= 0) { b.hop = 0; b.hopV = 0; }

      var ballTopY = G.baseY - 2 * b.r - b.hop;
      var clearance = (G.baseY - 2 * b.r) - this.pressY;
      var pressedNow = this.pressY > ballTopY;
      var injN = b.injN;
      var injured = injN > 0;

      if (pressedNow && !b.wasPressed) this.audio.contact();
      b.wasPressed = pressedNow;

      if (pressedNow) {
        b.squishSfxTimer -= dt;
        if (b.squishSfxTimer <= 0) {
          b.squishSfxTimer = 0.08 + Math.random() * 0.08;
          this.audio.squish(clamp(1 - b.vScale, 0, 1));
        }

        if (b.vScale < 0.85) {
          b.bloodDripTimer -= dt;
          if (b.bloodDripTimer <= 0) {
            b.bloodDripTimer = 0.06 + Math.random() * 0.08;
            var intensity = clamp((0.85 - b.vScale) / 0.7, 0, 1);
            var count = 1 + Math.floor(intensity * 3);
            for (var i = 0; i < count; i++) {
              this.pushP({
                x: b.x + (Math.random() - 0.5) * b.r * b.hScale * 1.6,
                y: G.baseY - b.r * b.vScale * 0.5 - b.hop,
                vx: (Math.random() - 0.5) * 55 * intensity,
                vy: -15 - Math.random() * 40 * intensity,
                r: 1.8 + Math.random() * 3.5 * intensity,
                life: 0, maxLife: 0.7 + Math.random() * 0.7,
                col: Math.random() < 0.4 ? '#ff3355' : (Math.random() < 0.6 ? '#c00c24' : '#8f0a22')
              });
            }
            if (Math.random() < 0.35 && this.plateBlood.length < this.maxPlateBlood) {
              this.plateBlood.push({
                x: (b.x - W / 2) + (Math.random() - 0.5) * b.r * 1.2,
                y: Math.random() * G.plateH * 0.5,
                r: 2.5 + Math.random() * 6,
                a: 0.5 + Math.random() * 0.4,
                life: 0,
                maxLife: 14 + Math.random() * 10,
                col: Math.random() < 0.35 ? '#6b0518' : '#8f0a22',
                rot: (Math.random() - 0.5) * 1.2
              });
            }
          }
        }
      }

      if (pressedNow) {
        b.hop = 0;
        b.hopV = 0;
      } else if (clearance > H * 0.24 && b.fear > 0.32) {
        var hopChance = injN >= 3 ? 0.15 : (injN > 0 ? 0.4 : 1);
        b.hopTimer -= dt;
        if (b.hopTimer <= 0 && b.hop === 0) {
          b.hopTimer = 0.45 + Math.random() * 1.0;
          if (Math.random() < hopChance) b.hopV = H * (0.28 + Math.random() * 0.34);
        }
      }

      var gap = ballTopY - this.pressY;
      var target;
      if (gap <= 0) {
        target = 1;
      } else {
        /* Keep resting balls calm on very large desktop layouts, where the
           ball radius is large relative to the ram travel, without changing
           the original phone-sized behaviour (where r*3 is the smaller term). */
        var range = Math.max(110, Math.min(b.r * 3.0, G.travel * 0.5));
        var k = 1 - clamp(gap / range, 0, 1);
        target = Math.pow(k, 1.5);
      }
      if (this.pressing) target = Math.min(1, target + 0.1);
      if (injured) target = Math.max(target, 0.26 + Math.min(0.35, injN * 0.06));
      if (this.envDread > 0) target = Math.max(target, this.envDread);

      var rate = target > b.fear ? 4.5 : 1.0;
      b.fear += (target - b.fear) * Math.min(1, dt * rate);
      b.fear = clamp(b.fear, 0, 1);

      var halfSpan = Math.max(2, G.plateW / 2 - b.r * b.hScale - 3);
      var minX = W / 2 - halfSpan;
      var maxX = W / 2 + halfSpan;

      if (!pressedNow) {
        b.wanderTimer -= dt;
        if (b.wanderTimer <= 0) {
          b.wanderTimer = 0.12 + Math.random() * Math.max(0.08, 0.55 - b.fear * 0.4);
          var dir = Math.random() < 0.5 ? -1 : 1;
          if (Math.random() < 0.4) dir = (b.x < W / 2 ? -1 : 1);
          b.wanderDir = dir;
        }
        var spd = H * (0.015 + b.fear * b.fear * 0.62);
        if (b.injuries.mangled || b.injuries.gutsOut) spd *= 0.26;
        else if (b.injuries.brokenArm || b.injuries.fracture) spd *= 0.42;
        else if (b.injuries.blindBoth) spd *= 0.28;
        else if (b.injuries.eyeBleed) spd *= 0.5;
        if (b.injuries.brainDamage) spd *= 0.6 + Math.random() * 0.6;
        b.x += b.wanderDir * spd * dt;
        if (!isFinite(b.x)) b.x = W / 2;
        if (b.x < minX) { b.x = minX; b.wanderDir = 1; }
        if (b.x > maxX) { b.x = maxX; b.wanderDir = -1; }
      } else {
        b.x = clamp(b.x, minX, maxX);
      }

      if (this.pressY > ballTopY) {
        var vh = Math.max(0.4, G.baseY - this.pressY);
        var rawV = vh / (2 * b.r);
        b.vScale = clamp(rawV, 0.001, 1);
        var inv = 1 / b.vScale;
        b.hScale = Math.min(2.6, Math.pow(isFinite(inv) ? inv : 1, 0.62));
      } else {
        var kk = Math.min(1, dt * 10);
        b.vScale += (1 - b.vScale) * kk;
        b.hScale += (1 - b.hScale) * kk;
      }

      var vs = b.vScale;
      if (vs < 0.8 && !b.injuries.fracture) this.triggerInjury(b, 'fracture');
      if (vs < 0.7 && !b.injuries.eyeBleed) this.triggerInjury(b, 'eyeBleed');
      if (vs < 0.62 && !b.injuries.coughBlood) this.triggerInjury(b, 'coughBlood');
      if (vs < 0.58 && !b.injuries.blindBoth) this.triggerInjury(b, 'blindBoth');
      if (vs < 0.54 && !b.injuries.brainDamage) this.triggerInjury(b, 'brainDamage');
      if (vs < 0.46 && !b.injuries.mangled) this.triggerInjury(b, 'mangled');
      if (vs < 0.38 && !b.injuries.brokenArm) this.triggerInjury(b, 'brokenArm');
      if (vs < 0.3 && !b.injuries.gutsOut) this.triggerInjury(b, 'gutsOut');
      if (vs < 0.24 && !b.injuries.incontinence) this.triggerInjury(b, 'incontinence');

      b.tilt += (b.tiltTarget - b.tilt) * Math.min(1, dt * 6);

      if (b.injuries.eyeBleed || b.injuries.blindBoth) {
        b.injuryBleedTimer -= dt;
        if (b.injuryBleedTimer <= 0) {
          b.injuryBleedTimer = 0.22 + Math.random() * 0.45;
          var side = b.injuries.blindBoth ? (Math.random() < 0.5 ? -1 : 1) : -1;
          var ex = b.r * 0.34 * b.hScale * side;
          for (var q = 0; q < 2; q++) {
            this.pushP({
              x: b.x + ex + (Math.random() - 0.5) * b.r * 0.25,
              y: G.baseY - b.r * b.vScale * 0.55 - b.hop,
              vx: (Math.random() - 0.5) * 28,
              vy: 25 + Math.random() * 45,
              r: 1.8 + Math.random() * 3.2,
              life: 0, maxLife: 1.0 + Math.random() * 0.8,
              col: Math.random() < 0.5 ? '#8f0a22' : '#c00c24'
            });
          }
        }
        b.spasmTimer -= dt;
        if (b.spasmTimer <= 0) {
          b.spasmTimer = 2.2 + Math.random() * 3.5;
          b.spasm = 1;
        }
        if (b.spasm > 0) b.spasm = Math.max(0, b.spasm - dt * 4);
      }

      if (b.injuries.coughBlood) {
        b.coughTimer -= dt;
        if (b.coughTimer <= 0) {
          b.coughTimer = 1.3 + Math.random() * 1.8;
          var cy2 = G.baseY - b.r * b.vScale - b.hop;
          for (var w = 0; w < 11; w++) {
            this.pushP({
              x: b.x + (Math.random() - 0.5) * b.r * 0.35,
              y: cy2 + b.r * 0.32,
              vx: (Math.random() - 0.5) * H * 0.42,
              vy: -H * (0.15 + Math.random() * 0.28),
              r: 2.2 + Math.random() * 4.5,
              life: 0, maxLife: 1.1 + Math.random() * 1.0,
              col: Math.random() < 0.5 ? '#8f0a22' : '#c00c24'
            });
          }
        }
      }

      if (b.injuries.incontinence) {
        b.peeTimer -= dt;
        if (b.peeTimer <= 0) {
          b.peeTimer = 0.25 + Math.random() * 0.5;
          this.pushP({
            x: b.x + (Math.random() - 0.5) * b.r * b.hScale * 0.65,
            y: G.baseY - b.r * b.vScale * 0.4 - b.hop,
            vx: (Math.random() - 0.5) * 12,
            vy: 45 + Math.random() * 45,
            r: 1.6 + Math.random() * 2.8,
            life: 0, maxLife: 1.3,
            col: Math.random() < 0.5 ? '#c9c93a' : '#a8b820',
            shape: 'drop'
          });
          if (Math.random() < 0.4) this.audio.drip();
          if (Math.random() < 0.28 && this.stains.length < this.maxStains) {
            this.stains.push({
              x: b.x + (Math.random() - 0.5) * b.r,
              y: G.baseY + 2,
              rx: 6 + Math.random() * 14,
              ry: 2.5 + Math.random() * 3.5,
              a: 0.4 + Math.random() * 0.25,
              life: 0, maxLife: 7 + Math.random() * 6,
              col: '#7d8a1a',
              seed: Math.random() * 100
            });
          }
        }
      }

      if (b.vScale < 0.55 && Math.random() < dt * 28) {
        this.pushP({
          x: b.x + (Math.random() - 0.5) * b.r * b.hScale * 1.6,
          y: G.baseY - b.r * b.vScale * 0.4 - b.hop,
          vx: (Math.random() - 0.5) * 60,
          vy: -25 - Math.random() * 45,
          r: 1.8 + Math.random() * 3.5,
          life: 0, maxLife: 0.8 + Math.random() * 0.7,
          col: Math.random() < 0.45 ? '#a30b22' : '#ff3355'
        });
      }

      if (b.blink > 0) b.blink -= dt;
      b.nextBlink -= dt;
      if (b.nextBlink <= 0) {
        if (b.fear < 0.8) b.blink = 0.11;
        b.nextBlink = b.fear > 0.5 ? 0.5 + Math.random() * 1.2 : 1.8 + Math.random() * 3.5;
      }

      var tgx, tgy;
      if (b.fear > 0.3) {
        tgx = 0; tgy = -1;
      } else {
        b.gazeTimer -= dt;
        if (b.gazeTimer <= 0) {
          b.gazeTimer = 0.7 + Math.random() * 2.4;
          if (Math.random() < 0.3) {
            b.gazeTarget.x = 0; b.gazeTarget.y = 0;
          } else {
            b.gazeTarget.x = (Math.random() * 2 - 1) * 0.95;
            b.gazeTarget.y = (Math.random() * 2 - 1) * 0.55;
          }
        }
        tgx = b.gazeTarget.x; tgy = b.gazeTarget.y;
      }
      var gk = Math.min(1, dt * 8);
      b.gaze.x += (tgx - b.gaze.x) * gk;
      b.gaze.y += (tgy - b.gaze.y) * gk;

      if (b.vScale < 0.9) b.mood = 'squish';
      else if (b.fear > 0.72) b.mood = 'panic';
      else if (b.fear > 0.38) b.mood = 'scared';
      else if (b.fear > 0.14) b.mood = 'uneasy';
      else if (injN >= 3) b.mood = 'dying';
      else if (injN >= 1) b.mood = 'wreck';
      else b.mood = 'idle';

      if (b.bubble) {
        b.bubble.life += dt;
        if (b.bubble.life > b.bubble.maxLife) b.bubble = null;
      }
      if (b.mood !== b.lastMood) {
        b.lastMood = b.mood;
        if (!b.bubble && Math.random() < 0.88) {
          var line = this.pickInjuryLine(b) || this.pickSay(b.mood === 'wreck' ? 'mangled' : b.mood);
          b.bubble = { say: line, life: 0, maxLife: 1.8 + Math.random() * 1.0 };
        }
      }
      if (!b.bubble) {
        b.bubbleTimer -= dt;
        if (b.bubbleTimer <= 0) {
          var inj = this.pickInjuryLine(b);
          b.bubbleTimer = (inj ? 1.6 : 2.8) + Math.random() * 4.0;
          b.bubble = {
            say: inj || this.pickSay(b.mood === 'wreck' ? 'mangled' : b.mood),
            life: 0,
            maxLife: 1.7 + Math.random() * 0.9
          };
        }
      }

      if (b.fear > 0.28) {
        b.sweatTimer -= dt;
        if (b.sweatTimer <= 0) {
          b.sweatTimer = (0.5 + Math.random() * 0.75) * (1.5 - b.fear);
          var ang = -Math.PI / 2 + (Math.random() - 0.5) * 2.1;
          b.sweats.push({
            x: b.x + Math.cos(ang) * b.r * b.hScale * 0.85,
            y: (G.baseY - b.r * b.vScale - b.hop) + Math.sin(ang) * b.r * 0.85,
            vx: (Math.random() - 0.5) * 14,
            vy: 12,
            r: Math.max(2, b.r * 0.085),
            life: 0, maxLife: 1.4
          });
        }
      }
      for (var si = b.sweats.length - 1; si >= 0; si--) {
        var s = b.sweats[si];
        s.life += dt;
        s.vy += 260 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        if (s.life > s.maxLife || s.y > G.baseY) b.sweats.splice(si, 1);
      }

      if (b.vScale < 0.15) {
        this.explodeBall(b);
      }
    },

    /* ---------------------------------------------------------------------- */
    resolveCollisions: function () {
      var G = this.G;
      var W = this.W;
      for (var i = 0; i < this.balls.length; i++) {
        for (var j = i + 1; j < this.balls.length; j++) {
          var a = this.balls[i];
          var b = this.balls[j];
          var ra = a.r * a.hScale;
          var rb = b.r * b.hScale;
          var dx = b.x - a.x;
          var dist = Math.abs(dx);
          var minDist = ra + rb;
          if (dist < minDist && dist > 0.01) {
            var overlap = (minDist - dist) * 0.5;
            var sign = dx >= 0 ? 1 : -1;
            a.x -= sign * overlap * 0.5;
            b.x += sign * overlap * 0.5;
          } else if (dist <= 0.01) {
            a.x -= 1;
            b.x += 1;
          }
        }
      }
      for (var k = 0; k < this.balls.length; k++) {
        var bb = this.balls[k];
        var half = Math.max(2, G.plateW / 2 - bb.r * bb.hScale - 3);
        bb.x = clamp(bb.x, W / 2 - half, W / 2 + half);
      }
    },

    updateParticles: function (dt) {
      var G = this.G;
      var H = this.H;
      var W = this.W;
      for (var i = this.particles.length - 1; i >= 0; i--) {
        var p = this.particles[i];
        p.life += dt;
        if (p.life > p.maxLife) { this.particles.splice(i, 1); continue; }
        p.vy += H * 2.4 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.y > G.baseY) {
          p.y = G.baseY;
          p.vy *= -0.26;
          p.vx *= 0.68;
          if (Math.abs(p.vy) < 22) p.vy = 0;
          if (Math.random() < 0.18 && this.stains.length < this.maxStains) {
            this.stains.push({
              x: p.x + (Math.random() - 0.5) * 6,
              y: G.baseY + 1 + Math.random() * 3,
              rx: 4 + Math.random() * 10,
              ry: 2 + Math.random() * 3.5,
              a: 0.35 + Math.random() * 0.3,
              life: 0, maxLife: 8 + Math.random() * 6,
              col: p.col,
              seed: Math.random() * 100
            });
          }
        }
        if (p.x < -80 || p.x > W + 80) this.particles.splice(i, 1);
      }
    },

    updateStains: function (dt) {
      for (var i = this.stains.length - 1; i >= 0; i--) {
        this.stains[i].life += dt;
        if (this.stains[i].life > this.stains[i].maxLife) this.stains.splice(i, 1);
      }
      for (var j = this.plateBlood.length - 1; j >= 0; j--) {
        this.plateBlood[j].life += dt;
        if (this.plateBlood[j].life > this.plateBlood[j].maxLife) this.plateBlood.splice(j, 1);
      }
    },

    /* ---------------------------------------------------------------------- */
    update: function (dt) {
      if (!isFinite(dt) || dt <= 0) return;
      if (dt > 0.05) dt = 0.05;

      this.age += dt;
      this.tAcc += dt;

      if (this.pressing) {
        this.progress += this.speed() * dt;
        if (this.progress >= 1) { this.progress = 1; this.pressing = false; }
      } else if (this.lifting) {
        this.progress -= LIFT_SPEED * dt;
        if (this.progress <= 0) { this.progress = 0; this.lifting = false; }
      }
      if (!isFinite(this.progress)) this.progress = 0;

      this.pressY = this.G.startPressY + this.progress * this.G.travel;
      if (!isFinite(this.pressY)) this.pressY = this.G.startPressY;

      var shouldHyd = this.pressing || this.lifting;
      if (shouldHyd !== this.hydOn) {
        this.hydOn = shouldHyd;
        this.audio.setHydraulic(shouldHyd, this.pressing ? this.speed() : 0.25);
      }

      this.updateBloodPool(dt);
      this.updateEnvDread();

      var snapshot = this.balls.slice();
      for (var i = 0; i < snapshot.length; i++) {
        var b = snapshot[i];
        if (this.balls.indexOf(b) === -1) continue;
        this.updateBall(b, dt);
      }
      this.resolveCollisions();

      this.updateParticles(dt);
      this.updateStains(dt);
      this.updateStrands(dt);

      this.shake = Math.max(0, this.shake - dt * 2.0);

      if (this.bloodPool.targetLevel > this.bloodPool.maxLevel) {
        this.bloodPool.targetLevel = this.bloodPool.maxLevel;
      }
      if (this.bloodPool.level > this.bloodPool.maxLevel) {
        this.bloodPool.level = this.bloodPool.maxLevel;
      }
    }
  };

  Sim.SPEEDS = SPEEDS;
  Sim.LIFT_SPEED = LIFT_SPEED;
  Sim.MAX_BALLS = MAX_BALLS;

  BHP.Sim = Sim;
})();
