/* ============================================================
   RE-DEPLOY / util.js
   Math, RNG, noise, procedural textures, geometry & DOM helpers
   ============================================================ */
(function () {
  'use strict';
  const RD = (window.RD = window.RD || {});
  const T = THREE;

  /* ---------------- math ---------------- */
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const invLerp = (a, b, v) => (b === a ? 0 : (v - a) / (b - a));
  const smoothstep = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const smootherstep = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * t * (t * (t * 6 - 15) + 10);
  };
  // frame-rate independent exponential approach
  const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));
  const dampVec = (v, target, lambda, dt) => {
    v.x = damp(v.x, target.x, lambda, dt);
    v.y = damp(v.y, target.y, lambda, dt);
    v.z = damp(v.z, target.z, lambda, dt);
    return v;
  };
  const angleDiff = (a, b) => {
    let d = (b - a) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
  };
  const dampAngle = (a, b, lambda, dt) => a + angleDiff(a, b) * (1 - Math.exp(-lambda * dt));
  const easeInCubic = (t) => t * t * t;
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const easeOutQuart = (t) => 1 - Math.pow(1 - t, 4);
  const easeInOutQuart = (t) => (t < 0.5 ? 8 * t * t * t * t : 1 - Math.pow(-2 * t + 2, 4) / 2);
  const easeOutBack = (t) => {
    const c1 = 1.70158, c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };
  const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
  const randInt = (a, b) => Math.floor(a + Math.random() * (b - a + 1));
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  const chance = (p) => Math.random() < p;
  const shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };
  const weightedPick = (items, weightFn) => {
    let total = 0;
    const ws = items.map((it) => {
      const w = Math.max(0, weightFn(it));
      total += w;
      return w;
    });
    let r = Math.random() * total;
    for (let i = 0; i < items.length; i++) {
      r -= ws[i];
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  };
  const randInCircle = (radius) => {
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * radius;
    return { x: Math.cos(a) * r, z: Math.sin(a) * r };
  };
  const dist2D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const pointSegDist2D = (px, pz, ax, az, bx, bz) => {
    const dx = bx - ax, dz = bz - az;
    const len2 = dx * dx + dz * dz || 1e-6;
    let t = ((px - ax) * dx + (pz - az) * dz) / len2;
    t = clamp(t, 0, 1);
    return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
  };
  const formatTime = (sec) => {
    sec = Math.max(0, sec);
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };
  const pad = (n, width = 2) => String(n).padStart(width, '0');
  const clock = (seconds) => {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    return `${h > 0 ? pad(h) + ':' : ''}${pad(m)}:${pad(s)}`;
  };

  /* ---------------- seeded RNG ---------------- */
  function RNG(seed) {
    let s = (seed >>> 0) || 0x9e3779b9;
    const next = () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return {
      next,
      range: (a, b) => a + next() * (b - a),
      int: (a, b) => a + Math.floor(next() * (b - a + 1)),
      pick: (arr) => arr[Math.floor(next() * arr.length)],
      chance: (p) => next() < p,
    };
  }

  /* ---------------- simplex noise 2d ---------------- */
  function makeNoise2D(seed) {
    const rng = RNG(seed || 1);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      const t = p[i]; p[i] = p[j]; p[j] = t;
    }
    const perm = new Uint8Array(512);
    for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
    const grad = [[1, 1], [-1, 1], [1, -1], [-1, -1], [1, 0], [-1, 0], [0, 1], [0, -1]];
    const F2 = 0.5 * (Math.sqrt(3) - 1);
    const G2 = (3 - Math.sqrt(3)) / 6;
    return function (xin, yin) {
      let n0 = 0, n1 = 0, n2 = 0;
      const s = (xin + yin) * F2;
      const i = Math.floor(xin + s), j = Math.floor(yin + s);
      const t = (i + j) * G2;
      const x0 = xin - (i - t), y0 = yin - (j - t);
      let i1, j1;
      if (x0 > y0) { i1 = 1; j1 = 0; } else { i1 = 0; j1 = 1; }
      const x1 = x0 - i1 + G2, y1 = y0 - j1 + G2;
      const x2 = x0 - 1 + 2 * G2, y2 = y0 - 1 + 2 * G2;
      const ii = i & 255, jj = j & 255;
      const gi0 = perm[ii + perm[jj]] & 7;
      const gi1 = perm[ii + i1 + perm[jj + j1]] & 7;
      const gi2 = perm[ii + 1 + perm[jj + 1]] & 7;
      let t0 = 0.5 - x0 * x0 - y0 * y0;
      if (t0 > 0) { t0 *= t0; n0 = t0 * t0 * (grad[gi0][0] * x0 + grad[gi0][1] * y0); }
      let t1 = 0.5 - x1 * x1 - y1 * y1;
      if (t1 > 0) { t1 *= t1; n1 = t1 * t1 * (grad[gi1][0] * x1 + grad[gi1][1] * y1); }
      let t2 = 0.5 - x2 * x2 - y2 * y2;
      if (t2 > 0) { t2 *= t2; n2 = t2 * t2 * (grad[gi2][0] * x2 + grad[gi2][1] * y2); }
      return 70 * (n0 + n1 + n2);
    };
  }

  function makeFBM(seed, octaves = 4, lacunarity = 2, gain = 0.5) {
    const noise = makeNoise2D(seed);
    return function (x, y) {
      let amp = 1, freq = 1, sum = 0, norm = 0;
      for (let i = 0; i < octaves; i++) {
        sum += amp * noise(x * freq, y * freq);
        norm += amp;
        amp *= gain;
        freq *= lacunarity;
      }
      return sum / norm;
    };
  }

  /* ---------------- DOM ---------------- */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const setText = (el, text) => { if (el && el.textContent !== text) el.textContent = text; };
  const toggle = (el, on, cls = 'is-hidden') => { if (el) el.classList.toggle(cls, on); };

  /* ---------------- canvas / textures ---------------- */
  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }
  function canvasTexture(canvas, { srgb = true, repeat = null, aniso = 4 } = {}) {
    const tex = new T.CanvasTexture(canvas);
    if (srgb) tex.colorSpace = T.SRGBColorSpace;
    if (repeat) {
      tex.wrapS = tex.wrapT = T.RepeatWrapping;
      tex.repeat.set(repeat[0], repeat[1]);
    }
    tex.anisotropy = aniso;
    tex.needsUpdate = true;
    return tex;
  }

  function terrainTexture(seed = 7) {
    const size = 512;
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const rng = RNG(seed);
    ctx.fillStyle = '#6b5946';
    ctx.fillRect(0, 0, size, size);
    // large tonal patches
    for (let i = 0; i < 90; i++) {
      const x = rng.range(0, size), y = rng.range(0, size), r = rng.range(20, 110);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const light = rng.chance(0.45);
      g.addColorStop(0, light ? `rgba(120,102,80,${rng.range(0.08, 0.2)})` : `rgba(40,31,25,${rng.range(0.1, 0.25)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // fine grain
    const img = ctx.getImageData(0, 0, size, size);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (rng.next() - 0.5) * 16;
      img.data[i] += n; img.data[i + 1] += n * 0.92; img.data[i + 2] += n * 0.8;
    }
    ctx.putImageData(img, 0, 0);
    // pebbles
    for (let i = 0; i < 460; i++) {
      const x = rng.range(0, size), y = rng.range(0, size), r = rng.range(0.4, 2.2);
      ctx.fillStyle = `rgba(${rng.chance(0.5) ? '30,27,24' : '150,133,108'},${rng.range(0.25, 0.65)})`;
      ctx.beginPath(); ctx.ellipse(x, y, r, r * rng.range(0.5, 1), rng.range(0, 3), 0, 7); ctx.fill();
    }
    // cracks
    ctx.strokeStyle = 'rgba(24,19,16,.5)';
    for (let i = 0; i < 26; i++) {
      let x = rng.range(0, size), y = rng.range(0, size);
      ctx.lineWidth = rng.range(0.5, 1.4);
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let s = 0; s < 8; s++) { x += rng.range(-14, 14); y += rng.range(-14, 14); ctx.lineTo(x, y); }
      ctx.stroke();
    }
    // ash streaks
    for (let i = 0; i < 60; i++) {
      const y = rng.range(0, size);
      ctx.strokeStyle = `rgba(180,175,168,${rng.range(0.02, 0.08)})`;
      ctx.lineWidth = rng.range(2, 12);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.bezierCurveTo(size * 0.3, y + rng.range(-20, 20), size * 0.7, y + rng.range(-20, 20), size, y + rng.range(-30, 30)); ctx.stroke();
    }
    return canvasTexture(c, { repeat: [1, 1], aniso: 8 });
  }

  function metalTexture(seed = 11, base = '#2c3037', repeat = 2) {
    const size = 512;
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const rng = RNG(seed);
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, size, size);
    // panels
    for (let i = 0; i < 26; i++) {
      const x = rng.range(0, size), y = rng.range(0, size);
      const w = rng.range(40, 160), h = rng.range(30, 120);
      ctx.fillStyle = `rgba(${rng.chance(0.5) ? '255,255,255' : '0,0,0'},${rng.range(0.015, 0.06)})`;
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = 'rgba(0,0,0,.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, w, h);
      // rivets
      ctx.fillStyle = 'rgba(180,185,195,.18)';
      for (let rx = 6; rx < w - 4; rx += 18) {
        ctx.fillRect(x + rx, y + 4, 1.5, 1.5);
        ctx.fillRect(x + rx, y + h - 5, 1.5, 1.5);
      }
    }
    // grime
    for (let i = 0; i < 120; i++) {
      const x = rng.range(0, size), y = rng.range(0, size), r = rng.range(2, 30);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(10,10,12,${rng.range(0.04, 0.18)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // scratches
    for (let i = 0; i < 80; i++) {
      ctx.strokeStyle = `rgba(${rng.chance(0.6) ? '190,190,200' : '5,5,8'},${rng.range(0.03, 0.14)})`;
      ctx.lineWidth = rng.range(0.5, 1.6);
      const x = rng.range(0, size), y = rng.range(0, size);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + rng.range(-70, 70), y + rng.range(-12, 12)); ctx.stroke();
    }
    return canvasTexture(c, { repeat: [repeat, repeat], aniso: 8 });
  }

  function hazardTexture(seed = 5) {
    const c = makeCanvas(256, 128);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#c9a13e';
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = '#141517';
    for (let i = -128; i < 384; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0); ctx.lineTo(i + 32, 0); ctx.lineTo(i + 32 + 128, 128); ctx.lineTo(i + 128, 128);
      ctx.closePath(); ctx.fill();
    }
    const rng = RNG(seed);
    ctx.fillStyle = 'rgba(20,18,14,.25)';
    for (let i = 0; i < 70; i++) {
      ctx.fillRect(rng.range(0, 256), rng.range(0, 128), rng.range(2, 30), rng.range(1, 4));
    }
    return canvasTexture(c, { repeat: [1, 1] });
  }

  function sandbagTexture(seed = 31) {
    const size = 256;
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const rng = RNG(seed);
    ctx.fillStyle = '#b6a582';
    ctx.fillRect(0, 0, size, size);
    // burlap weave
    for (let y = 0; y < size; y += 3) {
      ctx.fillStyle = `rgba(${rng.chance(0.5) ? '70,58,38' : '235,220,190'},${rng.range(0.02, 0.09)})`;
      ctx.fillRect(0, y, size, 1);
    }
    for (let x = 0; x < size; x += 4) {
      ctx.fillStyle = `rgba(${rng.chance(0.5) ? '60,50,34' : '240,225,195'},${rng.range(0.02, 0.07)})`;
      ctx.fillRect(x, 0, 1, size);
    }
    // dirt and stains
    for (let i = 0; i < 60; i++) {
      const x = rng.range(0, size), y = rng.range(0, size), r = rng.range(3, 22);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(48,38,24,${rng.range(0.04, 0.16)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // seams
    ctx.strokeStyle = 'rgba(45,36,22,.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, size / 2); ctx.lineTo(size, size / 2); ctx.stroke();
    return canvasTexture(c, { aniso: 4 });
  }

  function concreteTexture(seed = 21) {
    const size = 512;
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const rng = RNG(seed);
    ctx.fillStyle = '#66635c';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 160; i++) {
      const x = rng.range(0, size), y = rng.range(0, size), r = rng.range(10, 90);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${rng.chance(0.5) ? '110,108,100' : '40,40,38'},${rng.range(0.05, 0.2)})`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    const img = ctx.getImageData(0, 0, size, size);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (rng.next() - 0.5) * 24;
      img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
    // formwork lines
    ctx.strokeStyle = 'rgba(25,25,24,.28)';
    ctx.lineWidth = 2;
    for (let y = 0; y < size; y += 128) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(size, y); ctx.stroke(); }
    for (let x = 0; x < size; x += 170) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, size); ctx.stroke(); }
    // bullet pocks
    for (let i = 0; i < 60; i++) {
      const x = rng.range(0, size), y = rng.range(0, size), r = rng.range(1, 5);
      ctx.fillStyle = 'rgba(15,15,14,.55)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(150,148,140,.25)';
      ctx.beginPath(); ctx.arc(x - r * 0.4, y - r * 0.4, r * 0.6, 0, 7); ctx.fill();
    }
    return canvasTexture(c, { repeat: [2, 2], aniso: 8 });
  }

  function glowTexture(size = 128, inner = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,.32)') {
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, inner);
    g.addColorStop(0.18, mid);
    g.addColorStop(0.5, 'rgba(255,255,255,.08)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
    return canvasTexture(c, { srgb: false });
  }

  function smokeTexture(seed = 3) {
    const size = 128;
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const rng = RNG(seed);
    for (let i = 0; i < 26; i++) {
      const x = rng.range(24, 104), y = rng.range(24, 104), r = rng.range(10, 34);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(255,255,255,${rng.range(0.04, 0.12)})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
    }
    // mask circular falloff
    const g2 = ctx.createRadialGradient(64, 64, 10, 64, 64, 62);
    g2.addColorStop(0, 'rgba(255,255,255,0)');
    g2.addColorStop(1, 'rgba(255,255,255,1)');
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = g2; ctx.fillRect(0, 0, size, size);
    ctx.globalCompositeOperation = 'source-over';
    return canvasTexture(c, { srgb: false });
  }

  function sparkTexture(size = 64) {
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,240,190,.9)');
    g.addColorStop(0.55, 'rgba(255,150,60,.25)');
    g.addColorStop(1, 'rgba(255,100,30,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
    return canvasTexture(c, { srgb: false });
  }

  function streakTexture(size = 128) {
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,.95)');
    g.addColorStop(0.12, 'rgba(255,255,255,.5)');
    g.addColorStop(0.4, 'rgba(255,255,255,.08)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.scale(1, 0.14);
    ctx.beginPath(); ctx.arc(0, 0, size / 2, 0, 7); ctx.fill();
    ctx.restore();
    return canvasTexture(c, { srgb: false });
  }

  function gasGiantTexture(seed = 19) {
    const w = 1024, h = 512;
    const c = makeCanvas(w, h);
    const ctx = c.getContext('2d');
    const rng = RNG(seed);
    const bands = 26;
    for (let i = 0; i < bands; i++) {
      const y = (i / bands) * h;
      const hh = h / bands + 2;
      const l = 10 + Math.sin(i * 0.9) * 5 + rng.range(-3, 3);
      ctx.fillStyle = `hsl(${rng.range(195, 250)},${rng.range(24, 46)}%,${clamp(18 + l, 8, 45)}%)`;
      ctx.fillRect(0, y, w, hh);
    }
    // turbulence strokes
    for (let i = 0; i < 700; i++) {
      const y = rng.range(0, h);
      const x = rng.range(0, w);
      const len = rng.range(20, 240);
      ctx.strokeStyle = `hsla(${rng.range(185, 265)},${rng.range(30, 70)}%,${rng.range(20, 70)}%,${rng.range(0.03, 0.14)})`;
      ctx.lineWidth = rng.range(0.6, 3);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + len * 0.3, y + rng.range(-5, 5), x + len * 0.7, y + rng.range(-6, 6), x + len, y + rng.range(-3, 3));
      ctx.stroke();
    }
    // great storm
    const sx = w * 0.66, sy = h * 0.62;
    for (let i = 10; i > 0; i--) {
      ctx.strokeStyle = `rgba(10,20,40,${0.04 + i * 0.015})`;
      ctx.lineWidth = i * 3;
      ctx.beginPath(); ctx.ellipse(sx, sy, 30 + i * 16, 8 + i * 5, -0.25, 0, 7); ctx.stroke();
    }
    // shadow terminator
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, 'rgba(0,0,0,.45)');
    g.addColorStop(0.35, 'rgba(0,0,0,0)');
    g.addColorStop(0.8, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,.55)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    return canvasTexture(c, { aniso: 8 });
  }

  function planetRingTexture() {
    const w = 1024, h = 64;
    const c = makeCanvas(w, h);
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    const rng = RNG(42);
    for (let x = 0; x < w; x++) {
      const t = x / w;
      const a = (0.18 + 0.5 * Math.pow(Math.sin(t * 19), 2)) * (0.35 + 0.65 * Math.sin(t * Math.PI));
      ctx.fillStyle = `rgba(${180 + rng.range(-25, 25)},${185 + rng.range(-25, 25)},${200 + rng.range(-20, 30)},${clamp(a, 0, 0.6)})`;
      ctx.fillRect(x, 0, 1, h);
    }
    // gaps
    for (let i = 0; i < 8; i++) {
      const x = rng.range(0, w), wd = rng.range(3, 25);
      ctx.clearRect(x, 0, wd, h);
    }
    return canvasTexture(c, { srgb: true });
  }

  function screenTexture(lines = ['GRID DEFENSE', 'CELL 87%', 'SHIELD ON']) {
    const w = 256, h = 256;
    const c = makeCanvas(w, h);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#031018'; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(126,240,255,.35)'; ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 16) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 0; y < h; y += 16) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(255,180,92,.5)';
    ctx.strokeRect(12.5, 12.5, w - 25, h - 25);
    ctx.fillStyle = 'rgba(126,240,255,.85)';
    ctx.font = '600 20px Consolas, monospace';
    lines.forEach((l, i) => ctx.fillText(l, 26, 52 + i * 34));
    ctx.fillStyle = 'rgba(126,240,255,.35)';
    ctx.font = '11px Consolas, monospace';
    ctx.fillText('SECTOR A-9 // 2200 K', 26, h - 28);
    // waveform
    ctx.strokeStyle = 'rgba(125,255,176,.6)';
    ctx.beginPath();
    for (let x = 0; x < 120; x++) {
      const y = h - 62 + Math.sin(x * 0.25) * 6 + Math.sin(x * 0.71) * 3;
      x === 0 ? ctx.moveTo(130 + x, y) : ctx.lineTo(130 + x, y);
    }
    ctx.stroke();
    return canvasTexture(c, { aniso: 4 });
  }

  function decalTexture(seed = 2) {
    const size = 64;
    const c = makeCanvas(size, size);
    const ctx = c.getContext('2d');
    const rng = RNG(seed);
    ctx.clearRect(0, 0, size, size);
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
    g.addColorStop(0, 'rgba(6,5,4,.92)');
    g.addColorStop(0.35, 'rgba(10,8,6,.65)');
    g.addColorStop(0.7, 'rgba(15,12,9,.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 14; i++) {
      const a = rng.range(0, 7), r = rng.range(8, 28);
      ctx.strokeStyle = `rgba(3,3,3,${rng.range(0.1, 0.4)})`;
      ctx.lineWidth = rng.range(0.5, 1.4);
      ctx.beginPath();
      ctx.moveTo(32 + Math.cos(a) * 4, 32 + Math.sin(a) * 4);
      ctx.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
      ctx.stroke();
    }
    return canvasTexture(c, { srgb: true });
  }

  /* ---------------- geometry ---------------- */
  function roundedRectShape(w, h, r) {
    const s = new T.Shape();
    const hw = w / 2, hh = h / 2;
    r = Math.min(r, hw, hh);
    s.moveTo(-hw + r, -hh);
    s.lineTo(hw - r, -hh);
    s.quadraticCurveTo(hw, -hh, hw, -hh + r);
    s.lineTo(hw, hh - r);
    s.quadraticCurveTo(hw, hh, hw - r, hh);
    s.lineTo(-hw + r, hh);
    s.quadraticCurveTo(-hw, hh, -hw, hh - r);
    s.lineTo(-hw, -hh + r);
    s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
    return s;
  }

  function bevelBoxGeometry(w, h, d, r = 0.02, segs = 1) {
    r = Math.max(0.001, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001));
    const shape = roundedRectShape(Math.max(0.002, w - 2 * r), Math.max(0.002, h - 2 * r), Math.max(0.002, r * 0.9));
    const geo = new T.ExtrudeGeometry(shape, {
      depth: Math.max(0.002, d - 2 * r),
      bevelEnabled: true,
      bevelThickness: r,
      bevelSize: r,
      bevelSegments: segs,
      curveSegments: 2,
      steps: 1,
    });
    geo.center();
    return geo;
  }

  function cylinderBetween(a, b, radius, material, radialSegments = 6) {
    const dir = new T.Vector3().subVectors(b, a);
    const len = dir.length();
    const geo = new T.CylinderGeometry(radius, radius, len, radialSegments, 1, false);
    const mesh = new T.Mesh(geo, material);
    mesh.position.copy(a).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir.normalize());
    return mesh;
  }

  function makeSprite(map, color = 0xffffff, opacity = 1, blending = T.AdditiveBlending) {
    const mat = new T.SpriteMaterial({
      map,
      color,
      transparent: true,
      opacity,
      blending,
      depthWrite: false,
      depthTest: true,
      toneMapped: false,
    });
    const s = new T.Sprite(mat);
    return s;
  }

  function setShadows(obj, cast = true, receive = true) {
    obj.traverse((o) => {
      if (o.isMesh) { o.castShadow = cast; o.receiveShadow = receive; }
    });
  }

  function disposeObject(obj) {
    obj.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach((m) => m.dispose && m.dispose());
      }
    });
  }

  /* ---------------- camera / projection ---------------- */
  const _v = new T.Vector3();
  function projectPoint(worldPos, camera) {
    _v.copy(worldPos).project(camera);
    return {
      x: (_v.x * 0.5 + 0.5) * window.innerWidth,
      y: (-_v.y * 0.5 + 0.5) * window.innerHeight,
      z: _v.z,
      inFront: _v.z < 1,
    };
  }

  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  /* ---------------- exports ---------------- */
  RD.u = {
    clamp, lerp, invLerp, smoothstep, smootherstep, damp, dampVec, angleDiff, dampAngle,
    easeInCubic, easeOutCubic, easeInOutCubic, easeOutQuart, easeInOutQuart, easeOutBack,
    rand, randInt, pick, chance, shuffle, weightedPick, randInCircle, dist2D, pointSegDist2D,
    formatTime, pad, clock, RNG, makeNoise2D, makeFBM,
    $, $$, setText, toggle, makeCanvas, canvasTexture,
    terrainTexture, metalTexture, hazardTexture, concreteTexture, sandbagTexture, glowTexture, smokeTexture,
    sparkTexture, streakTexture, gasGiantTexture, planetRingTexture, screenTexture, decalTexture,
    roundedRectShape, bevelBoxGeometry, cylinderBetween, makeSprite, setShadows, disposeObject,
    projectPoint, hashStr,
  };
})();
