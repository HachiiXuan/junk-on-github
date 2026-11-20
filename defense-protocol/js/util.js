/* =====================================================================
 * 通用工具：数学、随机、DOM、程序化贴图
 * ===================================================================== */
(function () {
  'use strict';
  var DP = (window.DP = window.DP || {});

  var U = (DP.U = {});

  /* ------------------------------ 数学 ------------------------------ */
  U.clamp = function (v, a, b) { return v < a ? a : v > b ? b : v; };
  U.lerp = function (a, b, t) { return a + (b - a) * t; };
  U.dist = function (ax, az, bx, bz) { var dx = ax - bx, dz = az - bz; return Math.sqrt(dx * dx + dz * dz); };
  U.dist2 = function (ax, az, bx, bz) { var dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; };
  U.len = function (x, z) { return Math.sqrt(x * x + z * z); };
  U.sign = function (v) { return v < 0 ? -1 : 1; };

  /** 把 (x,z) 归一化，返回 {x,z}; 长度为 0 时返回 0 向量 */
  U.norm = function (x, z) {
    var l = Math.sqrt(x * x + z * z);
    if (l < 1e-6) return { x: 0, z: 0, len: 0 };
    return { x: x / l, z: z / l, len: l };
  };

  /** 角度插值（处理 -PI~PI 环绕） */
  U.angleLerp = function (a, b, t) {
    var d = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    return a + d * t;
  };

  /** 点到线段距离的平方 */
  U.segDistSq = function (px, pz, ax, az, bx, bz) {
    var abx = bx - ax, abz = bz - az;
    var apx = px - ax, apz = pz - az;
    var ab2 = abx * abx + abz * abz;
    var t = ab2 > 1e-8 ? (apx * abx + apz * abz) / ab2 : 0;
    t = U.clamp(t, 0, 1);
    var cx = ax + abx * t, cz = az + abz * t;
    var dx = px - cx, dz = pz - cz;
    return dx * dx + dz * dz;
  };

  /** 射线(起点+方向,长度)与圆相交；返回最近命中距离或 -1 */
  U.rayCircle = function (ox, oz, dx, dz, cx, cz, radius, maxLen) {
    var mx = ox - cx, mz = oz - cz;
    var b = mx * dx + mz * dz;
    var c = mx * mx + mz * mz - radius * radius;
    if (c > 0 && b > 0) return -1;
    var disc = b * b - c;
    if (disc < 0) return -1;
    var t = -b - Math.sqrt(disc);
    if (t < 0) t = 0;
    if (t > maxLen) return -1;
    return t;
  };

  /* ------------------------------ 随机 ------------------------------ */
  var _rng = Math.random;
  U.useSeed = function (seed) {
    var s = seed >>> 0;
    _rng = function () {
      s |= 0; s = (s + 0x6d2b79f5) | 0;
      var t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  U.rand = function () { return _rng(); };
  U.range = function (a, b) { return a + (b - a) * _rng(); };
  U.randInt = function (a, b) { return Math.floor(a + (b - a + 1) * _rng()); };
  U.pick = function (arr) { return arr[Math.floor(_rng() * arr.length)]; };
  U.chance = function (p) { return _rng() < p; };
  U.shuffle = function (arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(_rng() * (i + 1));
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  };

  /* ------------------------------ 格式化 ---------------------------- */
  U.fmtTime = function (sec) {
    sec = Math.max(0, Math.ceil(sec));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  };
  U.pad = function (n, w) { var s = '' + n; while (s.length < w) s = '0' + s; return s; };

  /* ------------------------------ DOM ------------------------------- */
  U.$ = function (sel, root) { return (root || document).querySelector(sel); };
  U.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  U.el = function (tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };
  U.on = function (el, ev, fn, opt) { el.addEventListener(ev, fn, opt || false); };

  /* --------------------------- 程序化贴图 --------------------------- */
  var _texCache = {};

  /** 场地网格地板贴图 */
  U.gridTexture = function (THREE, size, cells) {
    var key = 'grid_' + size + '_' + cells;
    if (_texCache[key]) return _texCache[key];
    var c = document.createElement('canvas');
    c.width = c.height = size;
    var g = c.getContext('2d');
    g.fillStyle = '#111f31';
    g.fillRect(0, 0, size, size);

    // 每格中心一点更亮的底色，让地面不那么死
    var step = size / cells;
    for (var a = 0; a < cells; a++) {
      for (var b = 0; b < cells; b++) {
        g.fillStyle = 'rgba(30,60,95,0.30)';
        g.fillRect(a * step + 1, b * step + 1, step - 2, step - 2);
      }
    }

    var step2 = size / cells;
    g.strokeStyle = 'rgba(96,180,255,0.26)';
    g.lineWidth = Math.max(1, size / 512);
    for (var i = 0; i <= cells; i++) {
      var p = Math.round(i * step2) + 0.5;
      g.beginPath(); g.moveTo(p, 0); g.lineTo(p, size); g.stroke();
      g.beginPath(); g.moveTo(0, p); g.lineTo(size, p); g.stroke();
    }
    // 更亮的粗网格
    g.strokeStyle = 'rgba(110,215,255,0.34)';
    g.lineWidth = Math.max(1.5, size / 256);
    for (var j = 0; j <= cells; j += 4) {
      var q = Math.round(j * step2) + 0.5;
      g.beginPath(); g.moveTo(q, 0); g.lineTo(q, size); g.stroke();
      g.beginPath(); g.moveTo(0, q); g.lineTo(size, q); g.stroke();
    }
    var tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;
    tex.colorSpace = THREE.SRGBColorSpace;
    _texCache[key] = tex;
    return tex;
  };

  /** 圆形柔和阴影贴图 */
  U.blobShadowTexture = function (THREE) {
    if (_texCache.blob) return _texCache.blob;
    var s = 128;
    var c = document.createElement('canvas');
    c.width = c.height = s;
    var g = c.getContext('2d');
    var grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grd.addColorStop(0, 'rgba(0,0,0,0.55)');
    grd.addColorStop(0.55, 'rgba(0,0,0,0.28)');
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
    var tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    _texCache.blob = tex;
    return tex;
  };

  /** 径向光晕贴图（用于光斑、火花） */
  U.glowTexture = function (THREE) {
    if (_texCache.glow) return _texCache.glow;
    var s = 128;
    var c = document.createElement('canvas');
    c.width = c.height = s;
    var g = c.getContext('2d');
    var grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grd.addColorStop(0, 'rgba(255,255,255,1)');
    grd.addColorStop(0.25, 'rgba(255,255,255,0.55)');
    grd.addColorStop(0.6, 'rgba(255,255,255,0.12)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, s, s);
    var tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    _texCache.glow = tex;
    return tex;
  };

  /* ---------------------------- 颜色 ------------------------------- */
  U.hexToCss = function (hex) { return '#' + ('000000' + hex.toString(16)).slice(-6); };

  /* ---------------------------- 杂项 ------------------------------- */
  U.now = function () { return (window.performance && performance.now) ? performance.now() : Date.now(); };

  U.uid = (function () {
    var n = 0;
    return function (prefix) { return (prefix || 'e') + (++n); };
  })();

  /** 简易对象池 */
  U.Pool = function (factory, reset) {
    this.factory = factory;
    this.reset = reset;
    this.free = [];
  };
  U.Pool.prototype.get = function () {
    return this.free.length ? this.free.pop() : this.factory();
  };
  U.Pool.prototype.put = function (obj) {
    if (this.reset) this.reset(obj);
    if (this.free.length < 512) this.free.push(obj);
  };

  /** 稳定的字符串 hash（用于按名字分配颜色） */
  U.hashStr = function (s) {
    var h = 2166136261;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  };
})();
