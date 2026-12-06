/* ============================================================================
   BHP · 2D renderer
   The original canvas presentation, split out of the single-file page and
   driven by the shared simulation. Desktop upgrade: larger stage, crisper
   scaling, fitted speech bubbles and a slightly richer machine.
   ========================================================================== */
(function () {
  'use strict';

  var BHP = (window.BHP = window.BHP || {});
  var Paint = BHP.Paint;
  var PI2 = Math.PI * 2;

  function clamp(v, a, b) {
    if (!isFinite(v)) return a;
    return v < a ? a : v > b ? b : v;
  }

  function roundRect(ctx, x, y, w, h, r) {
    if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h)) return;
    r = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function Game2D(opts) {
    this.canvas = opts.canvas;
    this.sim = opts.sim;
    this.i18n = opts.i18n;
    this.host = opts.host || this.canvas.parentElement;

    this.ctx = this.canvas.getContext('2d');
    this.W = 1;
    this.H = 1;
    this.DPR = 1;
    this.bgGrad = null;
    this.vignette = null;
    this._ro = null;
    this._boundResize = this.resize.bind(this);

    if (window.ResizeObserver) {
      this._ro = new ResizeObserver(this._boundResize);
      try { this._ro.observe(this.host || this.canvas); } catch (e) {}
    } else {
      window.addEventListener('resize', this._boundResize);
      this._fallbackResize = true;
    }

    this.resize();
  }

  Game2D.prototype = {
    resize: function () {
      var host = this.host || this.canvas;
      var rect = host.getBoundingClientRect();
      var w = Math.floor(rect.width);
      var h = Math.floor(rect.height);
      if (w < 2 || h < 2) return;

      this.W = w;
      this.H = h;
      this.DPR = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.round(w * this.DPR);
      this.canvas.height = Math.round(h * this.DPR);
      this.canvas.style.width = w + 'px';
      this.canvas.style.height = h + 'px';

      var ctx = this.ctx;
      ctx.setTransform(this.DPR, 0, 0, this.DPR, 0, 0);

      this.bgGrad = ctx.createLinearGradient(0, 0, 0, h);
      this.bgGrad.addColorStop(0, '#1c2431');
      this.bgGrad.addColorStop(0.6, '#131924');
      this.bgGrad.addColorStop(1, '#0a0d12');

      var v = ctx.createRadialGradient(w / 2, h * 0.52, Math.min(w, h) * 0.18, w / 2, h * 0.52, Math.max(w, h) * 0.78);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(1, 'rgba(0,0,0,0.55)');
      this.vignette = v;

      this.sim.resize(w, h);
    },

    render: function () {
      var ctx = this.ctx;
      var sim = this.sim;
      var G = sim.G;
      var W = this.W;
      var H = this.H;

      ctx.setTransform(this.DPR, 0, 0, this.DPR, 0, 0);
      ctx.save();

      if (sim.shake > 0.01) {
        var s = sim.shake * sim.shake * 16;
        ctx.translate((Math.random() - 0.5) * s, (Math.random() - 0.5) * s);
      }

      ctx.fillStyle = this.bgGrad;
      ctx.fillRect(-50, -50, W + 100, H + 100);

      this.drawFrame(ctx, sim, G);
      this.drawBase(ctx, sim, G);

      /* Floor gore stays inside the side-wall enclosure. */
      var chamberW = Math.min(W * 0.94, 540);
      if (W >= 760) chamberW = Math.min(W * 0.94, G.plateW + 20);
      var chamberX = (W - chamberW) / 2;
      ctx.save();
      ctx.beginPath();
      ctx.rect(chamberX, 0, chamberW, H);
      ctx.clip();
      this.drawStains(ctx, sim);
      this.drawBloodPool(ctx, sim, G);
      ctx.restore();

      this.drawSideWalls(ctx, sim, G);
      this.drawStrands(ctx, sim);
      for (var i = 0; i < sim.balls.length; i++) this.drawBall(ctx, sim.balls[i], G);
      this.drawPress(ctx, sim, G);
      this.drawParticles(ctx, sim);
      for (var j = 0; j < sim.balls.length; j++) this.drawBubbleFor(ctx, sim.balls[j], G);

      ctx.fillStyle = this.vignette;
      ctx.fillRect(-50, -50, W + 100, H + 100);

      ctx.restore();
    },

    /* ---------------------------------------------------------------------- */
    drawFrame: function (ctx, sim, G) {
      var W = this.W;
      var cw = G.colW;
      var bottom = G.baseY + G.baseH;

      ctx.fillStyle = '#1c2532';
      ctx.fillRect(-20, -20, cw + 20, bottom + 40);
      ctx.fillRect(W - cw, -20, cw + 20, bottom + 40);

      ctx.fillStyle = 'rgba(150,190,255,0.07)';
      ctx.fillRect(cw - 4, -20, 4, bottom + 40);
      ctx.fillRect(W - cw, -20, 4, bottom + 40);

      var bh = G.beamH;
      var beamGrad = ctx.createLinearGradient(0, -20, 0, bh);
      beamGrad.addColorStop(0, '#2c3849');
      beamGrad.addColorStop(0.7, '#232e3e');
      beamGrad.addColorStop(1, '#1a2330');
      ctx.fillStyle = beamGrad;
      ctx.fillRect(-20, -20, W + 40, bh + 20);
      ctx.fillStyle = 'rgba(150,190,255,0.14)';
      ctx.fillRect(-20, bh - 3, W + 40, 3);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.fillRect(-20, bh, W + 40, 4);

      /* status LED under the beam: brighter while the ram is moving */
      ctx.fillStyle = (sim.pressing || sim.lifting)
        ? 'rgba(110,180,255,0.55)'
        : 'rgba(96,165,250,0.16)';
      ctx.fillRect(-20, bh + 4, W + 40, 2);

      /* column bolt heads (subtle desktop detail) */
      var bh2 = Math.max(10, G.colW * 0.36);
      for (var y = G.beamH + 26; y < G.baseY; y += Math.max(54, G.baseY * 0.1)) {
        for (var side = 0; side < 2; side++) {
          var cx = side === 0 ? Math.max(7, cw * 0.45) : W - Math.max(7, cw * 0.45);
          var grd = ctx.createRadialGradient(cx - bh2 * 0.3, y - bh2 * 0.3, 1, cx, y, bh2);
          grd.addColorStop(0, 'rgba(130,155,190,0.45)');
          grd.addColorStop(1, 'rgba(8,12,18,0.0)');
          ctx.fillStyle = grd;
          ctx.beginPath();
          ctx.arc(cx, y, bh2, 0, PI2);
          ctx.fill();
        }
      }

      ctx.fillStyle = 'rgba(120,160,220,0.05)';
      ctx.fillRect(-20, -20, W + 40, 2);
    },

    drawBase: function (ctx, sim, G) {
      var W = this.W;
      var bw = Math.min(W * 0.94, 540);
      if (W >= 760) bw = Math.min(W * 0.94, G.plateW + 60);
      var bx = (W - bw) / 2;

      var g = ctx.createLinearGradient(0, G.baseY, 0, G.baseY + G.baseH);
      g.addColorStop(0, '#3a4759');
      g.addColorStop(0.14, '#2b3547');
      g.addColorStop(1, '#141a23');
      ctx.fillStyle = g;
      roundRect(ctx, bx, G.baseY, bw, G.baseH, 6);
      ctx.fill();

      ctx.fillStyle = 'rgba(160,205,255,0.20)';
      ctx.fillRect(bx + 5, G.baseY, bw - 10, 2.5);

      /* caution ticks on the front face */
      ctx.save();
      ctx.beginPath();
      roundRect(ctx, bx, G.baseY, bw, G.baseH, 6);
      ctx.clip();
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = '#e0b64a';
      var step = 30;
      for (var x = bx - G.baseH; x < bx + bw + G.baseH; x += step * 2) {
        ctx.beginPath();
        ctx.moveTo(x, G.baseY + G.baseH);
        ctx.lineTo(x + step, G.baseY + G.baseH);
        ctx.lineTo(x + step + G.baseH * 0.55, G.baseY + G.baseH * 0.66);
        ctx.lineTo(x + G.baseH * 0.55, G.baseY + G.baseH * 0.66);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();

      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(bx, G.baseY + G.baseH - 3, bw, 3);
    },

    drawStains: function (ctx, sim) {
      var stains = sim.stains;
      for (var s = 0; s < stains.length; s++) {
        var st = stains[s];
        var a = st.a * (1 - st.life / st.maxLife);
        if (a <= 0) continue;
        ctx.globalAlpha = a;
        ctx.fillStyle = st.col || '#8f0a22';

        var seed = st.seed || 0;
        var lobes = 3 + (seed % 3);
        for (var i = 0; i < lobes; i++) {
          var ang = seed * 1.7 + i * 2.1;
          var ox = Math.cos(ang) * st.rx * (0.25 + (seed * 0.13 + i * 0.07) % 0.35);
          var oy = Math.sin(ang) * st.ry * (0.2 + (seed * 0.11 + i * 0.09) % 0.3);
          var rx = st.rx * (0.55 + ((seed + i * 1.3) % 1) * 0.5);
          var ry = st.ry * (0.7 + ((seed * 0.7 + i) % 1) * 0.55);
          var rot = ((seed * 0.37 + i * 0.21) % 1) * 0.5 - 0.25;
          ctx.beginPath();
          ctx.ellipse(st.x + ox, st.y + oy, rx, ry, rot, 0, PI2);
          ctx.fill();
        }
        ctx.globalAlpha = a * 0.55;
        ctx.beginPath();
        ctx.ellipse(st.x, st.y, st.rx * 0.45, st.ry * 0.55, 0, 0, PI2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },

    drawBloodPool: function (ctx, sim, G) {
      var level = sim.bloodPool.level;
      if (level < 0.8) return;
      var W = this.W;
      var tAcc = sim.tAcc;

      var bw = Math.min(W * 0.94, 540);
      if (W >= 760) bw = Math.min(W * 0.94, G.plateW + 20);
      var bx = (W - bw) / 2;
      var by = G.baseY;
      var topY = by - level;

      ctx.save();

      function waveY(p) {
        var w1 = Math.sin(p * 6.0 + tAcc * 1.2) * level * 0.055;
        var w2 = Math.sin(p * 11.0 - tAcc * 0.85) * level * 0.032;
        var w3 = Math.sin(p * 17.0 + tAcc * 1.55) * level * 0.018;
        return topY + w1 + w2 + w3;
      }

      var segs = 36;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      for (var i = 0; i <= segs; i++) {
        var p = i / segs;
        ctx.lineTo(bx + bw * p, waveY(p));
      }
      ctx.lineTo(bx + bw, by);
      ctx.closePath();

      var g = ctx.createLinearGradient(0, topY, 0, by);
      g.addColorStop(0, 'rgba(88, 10, 26, 0.90)');
      g.addColorStop(0.3, 'rgba(72, 6, 18, 0.94)');
      g.addColorStop(1, 'rgba(38, 2, 8, 0.97)');
      ctx.fillStyle = g;
      ctx.fill();

      ctx.strokeStyle = 'rgba(28, 0, 6, 0.75)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      for (var i2 = 0; i2 <= segs; i2++) {
        var p2 = i2 / segs;
        var yy = waveY(p2);
        if (i2 === 0) ctx.moveTo(bx + bw * p2, yy);
        else ctx.lineTo(bx + bw * p2, yy);
      }
      ctx.stroke();

      /* wet highlight along the surface */
      ctx.strokeStyle = 'rgba(255,90,120,0.13)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (var i3 = 0; i3 <= segs; i3++) {
        var p3 = i3 / segs;
        var y3 = waveY(p3) + 2.2;
        if (i3 === 0) ctx.moveTo(bx + bw * p3, y3);
        else ctx.lineTo(bx + bw * p3, y3);
      }
      ctx.stroke();

      var maxChunks = 16;
      var chunkCount = Math.min(maxChunks, Math.floor(level / 4));
      for (var c = 0; c < chunkCount; c++) {
        var seed = c * 7.13 + 1.7;
        var cx = bx + bw * ((seed * 0.373) % 1);
        var depth = 0.1 + (seed * 0.217) % 0.7;
        var cy = topY + level * depth;
        var cr = 1.8 + (seed * 1.31) % 3.5;
        var rot = seed * 0.5;
        var wob = Math.sin(tAcc * 1.3 + c * 1.7) * 1.6;

        ctx.globalAlpha = 0.65;
        ctx.fillStyle = c % 4 === 0 ? '#3a0410' : (c % 4 === 1 ? '#4d0616' : (c % 4 === 2 ? '#2a0208' : '#420512'));
        ctx.beginPath();
        ctx.ellipse(cx + wob, cy, cr, cr * 0.62, rot, 0, PI2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.restore();
    },

    /* ---------------------------------------------------------------------- */
    /* Steel side walls close the crush bay around the blood pool. Without
       them the 2D pool reads as an open strip floating between the columns. */
    drawSideWalls: function (ctx, sim, G) {
      var W = this.W;
      var bw = Math.min(W * 0.94, 540);
      if (W >= 760) bw = Math.min(W * 0.94, G.plateW + 20);
      var bx = (W - bw) / 2;
      var wallW = Math.max(22, Math.min(58, W * 0.042));
      var top = G.beamH + 3;
      var bottom = G.baseY + 4;
      var h = bottom - top;
      if (h <= 0) return;

      for (var side = 0; side < 2; side++) {
        var x = side === 0 ? bx - wallW : bx + bw;
        var inner = side === 0 ? x + wallW : x;

        var g = ctx.createLinearGradient(x, 0, x + wallW, 0);
        if (side === 0) {
          g.addColorStop(0, '#0b1017');
          g.addColorStop(0.35, '#253143');
          g.addColorStop(0.8, '#35455b');
          g.addColorStop(1, '#4b5f79');
        } else {
          g.addColorStop(0, '#4b5f79');
          g.addColorStop(0.2, '#35455b');
          g.addColorStop(0.65, '#253143');
          g.addColorStop(1, '#0b1017');
        }
        ctx.fillStyle = g;
        ctx.fillRect(x, top, wallW, h);

        /* vertical seam and lighter inner lip */
        ctx.fillStyle = 'rgba(0,0,0,0.38)';
        ctx.fillRect(x + wallW * 0.48, top, 1.5, h);
        ctx.fillStyle = 'rgba(160,205,255,0.22)';
        ctx.fillRect(inner - (side === 0 ? 2 : 0), top, 2, h);

        /* top cap + foot */
        ctx.fillStyle = '#4f637c';
        ctx.fillRect(x - 3, top - 4, wallW + 6, 5);
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        ctx.fillRect(x - 3, top - 4, wallW + 6, 1.5);
        ctx.fillStyle = '#111821';
        ctx.fillRect(x - 4, bottom - 8, wallW + 8, 10);
        ctx.fillStyle = 'rgba(130,170,220,0.18)';
        ctx.fillRect(x - 4, bottom - 8, wallW + 8, 1.5);

        /* caution teeth at the foot, clipped to the wall */
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, bottom - 20, wallW, 12);
        ctx.clip();
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = '#e0b64a';
        for (var sx = x - 20; sx < x + wallW + 20; sx += 18) {
          ctx.beginPath();
          ctx.moveTo(sx, bottom - 8);
          ctx.lineTo(sx + 8, bottom - 8);
          ctx.lineTo(sx + 16, bottom - 20);
          ctx.lineTo(sx + 8, bottom - 20);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();

        /* rivets down the wall */
        for (var ry = top + 26; ry < bottom - 26; ry += 64) {
          var rx = x + wallW * 0.3;
          var rr = Math.max(2, wallW * 0.075);
          ctx.fillStyle = 'rgba(4,8,12,0.55)';
          ctx.beginPath();
          ctx.arc(rx, ry, rr, 0, PI2);
          ctx.fill();
          ctx.fillStyle = 'rgba(165,195,225,0.34)';
          ctx.beginPath();
          ctx.arc(rx - rr * 0.35, ry - rr * 0.35, rr * 0.45, 0, PI2);
          ctx.fill();
        }

        /* soft shadow the wall casts into the bay */
        var sh = ctx.createLinearGradient(inner, 0, inner + (side === 0 ? 12 : -12), 0);
        sh.addColorStop(0, 'rgba(0,0,0,0.32)');
        sh.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = sh;
        ctx.fillRect(side === 0 ? inner : inner - 12, top, 12, h);
      }
    },

    /* ---------------------------------------------------------------------- */
    strandAlpha: function (s) {
      var a = 1;
      if (s.state === 'broken' && s.breakT > 0.5) {
        a *= Math.max(0, 1 - (s.breakT - 0.5) / 1.0);
      }
      var fadeStart = s.maxLife - 2.5;
      if (s.life > fadeStart) a *= Math.max(0, (s.maxLife - s.life) / 2.5);
      return a;
    },

    drawStrandCurve: function (ctx, sim, x, y1, y2, w, color, phase, t, wobble, alpha, envelope, beads) {
      var len = y2 - y1;
      if (len <= 0 || w <= 0 || alpha <= 0.01) return;

      var segs = 10;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (var i = 0; i < segs; i++) {
        var p0 = i / segs;
        var p1 = (i + 1) / segs;
        var e0, e1;
        if (envelope === 'bottom') { e0 = p0; e1 = p1; }
        else if (envelope === 'top') { e0 = 1 - p0; e1 = 1 - p1; }
        else { e0 = p0 * (1 - p0) * 4; e1 = p1 * (1 - p1) * 4; }

        var o0 = Math.sin(t * 1.8 + phase + p0 * 3.6) * wobble * e0 * 3.5;
        var o1 = Math.sin(t * 1.8 + phase + p1 * 3.6) * wobble * e1 * 3.5;
        var yy0 = y1 + len * p0;
        var yy1 = y1 + len * p1;
        var bulge = 1 + Math.sin(p0 * Math.PI) * 0.9;
        ctx.lineWidth = Math.max(0.7, w * bulge);
        ctx.beginPath();
        ctx.moveTo(x + o0, yy0);
        ctx.lineTo(x + o1, yy1);
        ctx.stroke();
      }

      if (beads && beads.length) {
        for (var b = 0; b < beads.length; b++) {
          var bd = beads[b];
          var p = bd.p;
          var e;
          if (envelope === 'bottom') e = p;
          else if (envelope === 'top') e = 1 - p;
          else e = p * (1 - p) * 4;
          var o = Math.sin(t * 1.8 + phase + p * 3.6) * wobble * e * 3.5;
          var yy = y1 + len * p;
          ctx.fillStyle = bd.col;
          ctx.beginPath();
          ctx.ellipse(x + o, yy, bd.r * 0.9, bd.r * 1.2, 0, 0, PI2);
          ctx.fill();
        }
      }
      ctx.restore();
    },

    drawStrands: function (ctx, sim) {
      var G = sim.G;
      var tAcc = sim.tAcc;
      for (var i = 0; i < sim.strands.length; i++) {
        var s = sim.strands[i];
        var a = this.strandAlpha(s);
        if (a <= 0.01) continue;

        if (s.state === 'attached') {
          this.drawStrandCurve(ctx, sim, s.x, s.topY, s.bottomY, s.width, s.color,
            s.phase, tAcc, s.wobble, a, 'both', s.beads);
        } else {
          if (s.hangTop > 0.4) {
            var hangY;
            if (s.hangFollowPlate) hangY = sim.pressY;
            else hangY = s.hangAnchorY + s.hangBounceY;
            this.drawStrandCurve(ctx, sim, s.x, hangY, hangY + s.hangTop, s.width * 0.88, s.color,
              s.phase, tAcc, s.wobble * 0.65, a, 'bottom', s.beads);
          }
          if (s.stubBottom > 0.4) {
            var stubBaseY;
            if (s.stubFollowBase) stubBaseY = G.baseY;
            else stubBaseY = s.stubAnchorY + s.stubBounceY;
            this.drawStrandCurve(ctx, sim, s.x, stubBaseY, stubBaseY - s.stubBottom, s.width * 0.9, s.color,
              s.phase + 1.3, tAcc, s.wobble * 0.55, a, 'top', null);
          }
        }
      }
    },

    /* ---------------------------------------------------------------------- */
    drawBall: function (ctx, b, G) {
      var r = b.r;
      var cy = G.baseY - r * b.vScale - b.hop;

      var trem = Math.pow(b.fear, 1.7) * r * 0.14;
      var spasmK = b.spasm > 0 ? b.spasm : 0;
      var ox = (Math.random() - 0.5) * trem + (Math.random() - 0.5) * spasmK * r * 0.08;
      var oy = (Math.random() - 0.5) * trem * 0.6 + (Math.random() - 0.5) * spasmK * r * 0.06;

      var shK = clamp(1 - b.hop / (r * 2.5), 0.45, 1);
      ctx.globalAlpha = 0.32 * shK;
      ctx.fillStyle = '#000';
      ctx.beginPath();
      ctx.ellipse(b.x, G.baseY + 2, r * b.hScale * 0.94 * shK, Math.max(3, r * 0.17 * shK), 0, 0, PI2);
      ctx.fill();
      ctx.globalAlpha = 1;

      var breathe = Math.sin(b.tt * 2.3) * 0.013 * (1 - b.fear * 0.55);
      var sx = b.hScale * (1 - breathe * 0.5);
      var sy = b.vScale * (1 + breathe);

      var sq = clamp((0.95 - b.vScale) / 0.4, 0, 1);
      var tiltAngle = b.tilt * (1 - sq * 0.85);

      ctx.save();
      ctx.translate(b.x + ox, cy + oy);
      ctx.rotate(tiltAngle);
      ctx.scale(sx, sy);
      Paint.drawBody(ctx, r, b);
      ctx.restore();

      ctx.save();
      var fx = 1 + (b.hScale - 1) * 0.2;
      var fy = 0.62 + b.vScale * 0.38;
      ctx.translate(b.x + ox, cy + oy);
      ctx.rotate(tiltAngle);
      ctx.scale(fx, fy);
      Paint.drawFace(ctx, r, b);
      ctx.restore();

      for (var i = 0; i < b.sweats.length; i++) {
        var s = b.sweats[i];
        var a = 1 - s.life / s.maxLife;
        ctx.globalAlpha = clamp(a, 0, 1) * 0.85;
        ctx.fillStyle = '#a7e4ff';
        ctx.beginPath();
        ctx.ellipse(s.x, s.y, s.r * 0.72, s.r, 0, 0, PI2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.beginPath();
        ctx.arc(s.x - s.r * 0.22, s.y - s.r * 0.3, s.r * 0.26, 0, PI2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    },

    /* ---------------------------------------------------------------------- */
    drawPress: function (ctx, sim, G) {
      var ph = G.plateH;
      var pw = G.plateW;
      var W = this.W;
      var px = W / 2 - pw / 2;
      var py = sim.pressY - ph;

      var rodW = G.rodW;
      var rodTop = G.beamH - 6;
      var rodBottom = py + 3;
      if (rodBottom > rodTop && rodW > 0) {
        var rg = ctx.createLinearGradient(W / 2 - rodW / 2, 0, W / 2 + rodW / 2, 0);
        rg.addColorStop(0, '#333e4f');
        rg.addColorStop(0.33, '#93a3ba');
        rg.addColorStop(0.55, '#67758c');
        rg.addColorStop(1, '#2c3543');
        ctx.fillStyle = rg;
        roundRect(ctx, W / 2 - rodW / 2, rodTop, rodW, rodBottom - rodTop, 4);
        ctx.fill();

        /* piston grooves */
        ctx.fillStyle = 'rgba(0,0,0,0.22)';
        for (var gy = rodTop + 24; gy < rodBottom - 8; gy += 34) {
          ctx.fillRect(W / 2 - rodW / 2 + 2, gy, rodW - 4, 2);
        }
      }

      ctx.fillStyle = 'rgba(0,0,0,0.48)';
      roundRect(ctx, px + 3, py + 9, pw, ph, 8);
      ctx.fill();

      var pg = ctx.createLinearGradient(0, py, 0, py + ph);
      pg.addColorStop(0, '#97a6bc');
      pg.addColorStop(0.13, '#64738a');
      pg.addColorStop(0.85, '#3a455a');
      pg.addColorStop(1, '#212936');
      ctx.fillStyle = pg;
      roundRect(ctx, px, py, pw, ph, 8);
      ctx.fill();

      for (var i = 0; i < sim.plateBlood.length; i++) {
        var pb = sim.plateBlood[i];
        var a = pb.a * Math.max(0, 1 - pb.life / pb.maxLife);
        if (a <= 0.02) continue;
        ctx.globalAlpha = a;
        ctx.fillStyle = pb.col || '#8f0a22';
        var pxb = W / 2 + pb.x;
        var pyb = py + 4 + pb.y;
        ctx.beginPath();
        ctx.ellipse(pxb, pyb, pb.r * 0.95, pb.r * 0.5, pb.rot || 0, 0, PI2);
        ctx.fill();
        if (pb.r > 5) {
          ctx.globalAlpha = a * 0.55;
          ctx.beginPath();
          ctx.ellipse(pxb + pb.r * 0.4, pyb + pb.r * 0.15, pb.r * 0.45, pb.r * 0.28, (pb.rot || 0) + 0.6, 0, PI2);
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(pxb - pb.r * 0.35, pyb + pb.r * 0.1, pb.r * 0.35, pb.r * 0.22, (pb.rot || 0) - 0.4, 0, PI2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;

      var ch = Math.max(5, ph * 0.24);
      ctx.fillStyle = '#151b25';
      roundRect(ctx, px + 6, py + ph - ch, pw - 12, ch, 3);
      ctx.fill();

      if (sim.stains.length > 0 || sim.strands.length > 0 || sim.plateBlood.length > 0) {
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = '#8f0a22';
        roundRect(ctx, px + 8, py + ph - ch + 1, pw - 16, Math.max(2.5, ch * 0.5), 3);
        ctx.fill();
        ctx.globalAlpha = 1;
      }

      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.fillRect(px + 9, py + 3, pw - 18, 2);

      /* side bolts on the plate */
      ctx.fillStyle = 'rgba(8,12,18,0.55)';
      for (var side = 0; side < 2; side++) {
        var bx = side === 0 ? px + 10 : px + pw - 10;
        ctx.beginPath();
        ctx.arc(bx, py + ph * 0.45, Math.max(2, ph * 0.07), 0, PI2);
        ctx.fill();
      }
    },

    drawParticles: function (ctx, sim) {
      var particles = sim.particles;
      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        var a = 1 - Math.pow(p.life / p.maxLife, 2);
        if (a <= 0) continue;
        ctx.globalAlpha = a;
        ctx.fillStyle = p.col;

        var spd = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
        var angle = Math.atan2(p.vy, p.vx);
        var stretch = 1;
        if (spd > 40) stretch = 1 + Math.min(2.8, (spd - 40) / 90);

        if (p.shape === 'drop') {
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, p.r * 0.55, p.r * (1.2 + stretch * 0.4), 0, 0, PI2);
          ctx.fill();
        } else if (stretch > 1.15) {
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(angle);
          var len = p.r * stretch;
          var thick = p.r * (0.55 + 0.35 / stretch);
          ctx.beginPath();
          ctx.ellipse(0, 0, len, thick, 0, 0, PI2);
          ctx.fill();
          ctx.beginPath();
          ctx.arc(len * 0.55, 0, thick * 0.7, 0, PI2);
          ctx.fill();
          if (stretch > 1.8 && ((p.x * 13 + p.y * 7) % 10) < 4) {
            ctx.globalAlpha = a * 0.5;
            ctx.beginPath();
            ctx.ellipse(-len * 0.35, 0, len * 0.4, thick * 0.35, 0, 0, PI2);
            ctx.fill();
          }
          ctx.restore();
        } else {
          var rx = p.r * (0.85 + (p.x * 0.01 % 0.3));
          var ry = p.r * (0.75 + (p.y * 0.013 % 0.35));
          var rot = (p.x + p.y) * 0.02;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, rx, ry, rot, 0, PI2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    },

    /* ---------------------------------------------------------------------- */
    drawBubbleFor: function (ctx, b, G) {
      if (!b || !b.bubble || !b.bubble.say) return;
      var r = b.r;
      var cy = G.baseY - r * b.vScale - b.hop;
      var cx = b.x;
      var topY = cy - r * (b.vScale * 0.5 + 0.95);

      var bu = b.bubble;
      var p = bu.life / bu.maxLife;
      var alpha = p < 0.13 ? p / 0.13 : (p > 0.72 ? (1 - p) / 0.28 : 1);
      if (alpha <= 0.01) return;

      var text = '…';
      if (this.i18n) text = this.i18n.say(bu.say.pool, bu.say.idx);

      var fs = Math.max(12, Math.min(18, r * 0.32));
      var font = '600 ' + fs + 'px -apple-system,"PingFang SC","Microsoft YaHei","Segoe UI",sans-serif';
      ctx.font = font;
      var tw = ctx.measureText(text).width;
      var maxW = this.W - 20;
      if (tw + fs * 1.24 > maxW && tw > 0) {
        var scale = Math.max(0.55, (maxW - fs * 1.24) / tw);
        fs = Math.max(10, fs * scale);
        font = '600 ' + fs + 'px -apple-system,"PingFang SC","Microsoft YaHei","Segoe UI",sans-serif';
        ctx.font = font;
        tw = ctx.measureText(text).width;
      }

      var padX = fs * 0.62;
      var padY = fs * 0.42;
      var bw = Math.min(maxW, tw + padX * 2);
      var bh = fs + padY * 2;
      var bx = clamp(cx - bw / 2, 8, Math.max(8, this.W - bw - 8));
      var by = Math.max(8, topY - bh - 9);

      ctx.globalAlpha = alpha;
      ctx.fillStyle = 'rgba(0,0,0,0.30)';
      roundRect(ctx, bx + 2, by + 3, bw, bh, 10);
      ctx.fill();

      var injured = (b.injN || 0) > 0;
      ctx.fillStyle = injured ? 'rgba(245,220,220,0.97)' : 'rgba(255,255,255,0.96)';
      roundRect(ctx, bx, by, bw, bh, 10);
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(cx - 7, by + bh - 1);
      ctx.lineTo(cx + 7, by + bh - 1);
      ctx.lineTo(cx, by + bh + 9);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = injured ? '#4a0a18' : '#1b2432';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + bw / 2, by + bh / 2 + 0.5);
      ctx.globalAlpha = 1;
      ctx.textAlign = 'start';
      ctx.textBaseline = 'alphabetic';
    },

    dispose: function () {
      if (this._ro) {
        try { this._ro.disconnect(); } catch (e) {}
        this._ro = null;
      }
      if (this._fallbackResize) window.removeEventListener('resize', this._boundResize);
    }
  };

  BHP.Game2D = Game2D;
})();
