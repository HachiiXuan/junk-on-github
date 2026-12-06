/* ============================================================================
   BHP · Ball artwork
   All of the original 2D ball painting lives here so the canvas renderer and
   the 3D renderer (which bakes the same artwork into a transparent face/skin
   decal) draw exactly the same character.
   ========================================================================== */
(function () {
  'use strict';

  var BHP = (window.BHP = window.BHP || {});
  var PI2 = Math.PI * 2;

  function clamp(v, a, b) {
    if (!isFinite(v)) return a;
    return v < a ? a : v > b ? b : v;
  }

  /* The radial palette used by the flat body; also informs the 3D sphere tint. */
  function palette(b) {
    var injN = b.injN || 0;
    var dead = b.injuries.mangled || b.injuries.gutsOut;
    if (dead) return { light: '#a3b5a7', mid: '#7a9482', deep: '#526e5c', dark: '#31473a' };
    if (injN >= 2) return { light: '#b6cfc0', mid: '#88ad95', deep: '#5f8a71', dark: '#3a5c48' };
    if (injN >= 1) return { light: '#b8e0c4', mid: '#6fc28e', deep: '#3f9a68', dark: '#205c3c' };
    return { light: '#c6ffd9', mid: '#51e38d', deep: '#22b968', dark: '#0d6b3c' };
  }

  function strokeCracks(ctx, r, color, widthScale, alpha) {
    if (alpha <= 0.01 || r <= 0) return;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.1, r * widthScale);
    ctx.lineCap = 'round';
    var seeds = [0.55, 2.15, 3.85, 5.35, 1.35, 4.65, 0.95, 3.2];
    for (var s = 0; s < seeds.length; s++) {
      var c = seeds[s];
      ctx.beginPath();
      ctx.moveTo(Math.cos(c) * r * 0.97, Math.sin(c) * r * 0.97);
      for (var i = 1; i <= 5; i++) {
        var rad = r * (0.97 - i * 0.15);
        var aa = c + Math.sin(i * 2.7 + c) * 0.25;
        ctx.lineTo(Math.cos(aa) * rad, Math.sin(aa) * rad);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  function drawVeins(ctx, cx, cy, er, alpha, seed) {
    if (alpha <= 0.02 || er <= 0) return;
    ctx.strokeStyle = 'rgba(185,12,40,' + alpha + ')';
    ctx.lineWidth = Math.max(0.9, er * 0.1);
    for (var i = 0; i < 6; i++) {
      var a = -Math.PI / 2 + (i - 2.5) * 0.5 + Math.sin(seed + i) * 0.25;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * er * 0.97, cy + Math.sin(a) * er * 0.97);
      ctx.quadraticCurveTo(
        cx + Math.cos(a) * er * 0.58 + Math.sin(seed * 1.7 + i) * er * 0.18,
        cy + Math.sin(a) * er * 0.58 + Math.cos(seed * 1.3 + i) * er * 0.18,
        cx + Math.cos(a) * er * 0.22,
        cy + Math.sin(a) * er * 0.22
      );
      ctx.stroke();
    }
  }

  function drawBloodHole(ctx, cx0, ey, r, t, side) {
    ctx.fillStyle = 'rgba(130,8,30,0.35)';
    ctx.beginPath();
    ctx.arc(cx0, ey, r * 0.32, 0, PI2);
    ctx.fill();

    ctx.fillStyle = '#120003';
    ctx.beginPath();
    ctx.ellipse(cx0, ey, r * 0.19, r * 0.22, 0, 0, PI2);
    ctx.fill();

    ctx.strokeStyle = '#5a0616';
    ctx.lineWidth = Math.max(1.6, r * 0.035);
    ctx.beginPath();
    ctx.ellipse(cx0, ey, r * 0.19, r * 0.22, 0, 0, PI2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(160,10,32,0.92)';
    ctx.beginPath();
    ctx.ellipse(cx0 + Math.sin(t * 1.3 + side * 2) * r * 0.025, ey + r * 0.32, r * 0.065, r * 0.22, 0.05, 0, PI2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx0 + Math.sin(t * 1.7 + side) * r * 0.02, ey + r * 0.48, r * 0.04, r * 0.14, 0.1, 0, PI2);
    ctx.fill();

    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.ellipse(cx0 + side * r * 0.05, ey - r * 0.09, r * 0.04, r * 0.028, side * 0.5, 0, PI2);
    ctx.fill();
  }

  /* Wounds & surface damage, without the green base circle. */
  function drawWounds(ctx, r, b) {
    if (b.vScale < 0.85) {
      var k = clamp((0.85 - b.vScale) / 0.55, 0, 1);
      var blots = [
        [-0.5, -0.2, 0.38], [0.36, 0.3, 0.34], [0.06, -0.56, 0.26], [-0.26, 0.5, 0.3],
        [0.56, -0.1, 0.24], [-0.62, 0.18, 0.2], [0.22, 0.48, 0.22], [-0.38, -0.42, 0.18]
      ];
      ctx.globalAlpha = k * 0.65;
      ctx.fillStyle = '#4f0c2a';
      for (var i = 0; i < blots.length; i++) {
        var bl = blots[i];
        ctx.beginPath();
        ctx.ellipse(bl[0] * r, bl[1] * r, bl[2] * r, bl[2] * r * 0.82, bl[2] * 3, 0, PI2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    if (b.vScale < 0.7) {
      var a = clamp((0.7 - b.vScale) / 0.45, 0, 1);
      strokeCracks(ctx, r, '#8a0c22', 0.068, a * 0.95);
      strokeCracks(ctx, r, '#1c0206', 0.028, a * 0.9);
    }

    if (b.injuries.mangled) {
      ctx.globalAlpha = 0.68;
      ctx.strokeStyle = '#2a0410';
      ctx.lineWidth = Math.max(1.4, r * 0.028);
      ctx.lineCap = 'round';
      var scars = [
        [-0.72, -0.3, -0.3, -0.08], [-0.3, -0.08, -0.1, -0.4],
        [0.38, -0.58, 0.6, -0.2], [0.6, -0.2, 0.3, 0.05],
        [-0.55, 0.36, -0.2, 0.62], [0.12, 0.62, 0.42, 0.44],
        [-0.15, -0.65, 0.25, -0.35]
      ];
      for (var s = 0; s < scars.length; s++) {
        var sc = scars[s];
        ctx.beginPath();
        ctx.moveTo(sc[0] * r, sc[1] * r);
        ctx.lineTo((sc[0] + sc[2]) / 2 * r + Math.sin(sc[0] * 10) * r * 0.05, (sc[1] + sc[3]) / 2 * r + Math.cos(sc[1] * 10) * r * 0.05);
        ctx.lineTo(sc[2] * r, sc[3] * r);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.42;
      ctx.fillStyle = '#6b0a1e';
      ctx.beginPath();
      ctx.ellipse(-0.22 * r, -0.15 * r, r * 0.18, r * 0.12, 0.6, 0, PI2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    if (b.injuries.gutsOut) {
      var ox = r * 0.42;
      var oy = r * 0.3;
      ctx.fillStyle = '#2a0008';
      ctx.beginPath();
      ctx.ellipse(ox, oy, r * 0.34, r * 0.3, 0.5, 0, PI2);
      ctx.fill();
      var guts = [
        [0.4, 0.26, 0.13, 0.09, '#c96f8a'], [0.52, 0.34, 0.11, 0.13, '#a84a68'],
        [0.34, 0.4, 0.12, 0.08, '#e08aa2'], [0.46, 0.18, 0.09, 0.07, '#b25876'],
        [0.56, 0.24, 0.07, 0.06, '#d67a96'], [0.28, 0.22, 0.08, 0.07, '#c96f8a']
      ];
      for (var g = 0; g < guts.length; g++) {
        var gt = guts[g];
        ctx.fillStyle = gt[4];
        ctx.beginPath();
        ctx.ellipse(gt[0] * r, gt[1] * r, gt[2] * r, gt[3] * r, 0.3, 0, PI2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(160,10,35,0.7)';
      ctx.beginPath();
      ctx.ellipse(ox + r * 0.05, oy + r * 0.36, r * 0.09, r * 0.26, 0.08, 0, PI2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(ox - r * 0.12, oy + r * 0.28, r * 0.06, r * 0.18, -0.2, 0, PI2);
      ctx.fill();
    }

    if (b.injuries.brokenArm) {
      var ax = r * 0.9;
      var ay = r * 0.06;
      ctx.fillStyle = '#6b9478';
      ctx.beginPath();
      ctx.ellipse(ax, ay, r * 0.16, r * 0.11, 0.4, 0, PI2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(30,20,25,0.65)';
      ctx.lineWidth = Math.max(1, r * 0.022);
      ctx.stroke();
      ctx.fillStyle = '#f0ead6';
      ctx.beginPath();
      ctx.arc(ax + r * 0.05, ay - r * 0.04, r * 0.055, 0, PI2);
      ctx.arc(ax + r * 0.05, ay + r * 0.05, r * 0.05, 0, PI2);
      ctx.fill();
      ctx.fillStyle = 'rgba(170,10,35,0.9)';
      ctx.beginPath();
      ctx.ellipse(ax + r * 0.02, ay + r * 0.18, r * 0.06, r * 0.15, 0.1, 0, PI2);
      ctx.fill();
    }

    if (b.injuries.brainDamage) {
      ctx.fillStyle = 'rgba(30,50,35,0.82)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.05, -r * 0.76, r * 0.38, r * 0.19, 0, 0, PI2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(10,25,15,0.9)';
      ctx.lineWidth = Math.max(1.1, r * 0.022);
      ctx.beginPath();
      ctx.ellipse(-r * 0.05, -r * 0.76, r * 0.38, r * 0.19, 0, 0, PI2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(160,10,30,0.75)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.12, -r * 0.55, r * 0.06, r * 0.14, 0.3, 0, PI2);
      ctx.fill();
    }
  }

  /* Full flat body (green base + wounds + rim + gloss). */
  function drawBody(ctx, r, b) {
    var injN = b.injN || 0;
    var pal = palette(b);

    var g = ctx.createRadialGradient(-r * 0.35, -r * 0.42, r * 0.05, 0, 0, r * 1.25);
    g.addColorStop(0, pal.light);
    g.addColorStop(0.32, pal.mid);
    g.addColorStop(0.72, pal.deep);
    g.addColorStop(1, pal.dark);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, PI2);
    ctx.fill();

    if (b.fear > 0.05) {
      ctx.globalAlpha = b.fear * (injN > 0 ? 0.22 : 0.45);
      ctx.fillStyle = injN > 0 ? '#d6c8c8' : '#8fa7b5';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, PI2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    drawWounds(ctx, r, b);

    ctx.strokeStyle = injN > 0 ? 'rgba(20,45,30,0.65)' : 'rgba(6,58,32,0.5)';
    ctx.lineWidth = Math.max(1.5, r * 0.045);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, PI2);
    ctx.stroke();

    ctx.globalAlpha = 1 - b.fear * 0.6;
    ctx.fillStyle = 'rgba(255,255,255,0.50)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.38, -r * 0.46, r * 0.2, r * 0.11, -0.6, 0, PI2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  /* Face — expression + eyes + mouth. */
  function drawFace(ctx, r, b) {
    var fear = b.fear;
    var sq = clamp((0.95 - b.vScale) / 0.4, 0, 1);
    var ex = r * 0.34;
    var ey = -r * 0.06;
    var gx = b.gaze.x;
    var gy = b.gaze.y;
    var t = b.tt;
    var injN = b.injN || 0;

    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (b.injuries.blindBoth) {
      drawBloodHole(ctx, -ex, ey, r, t, -1);
      drawBloodHole(ctx, ex, ey, r, t, 1);
      ctx.strokeStyle = 'rgba(150,10,32,0.6)';
      ctx.lineWidth = Math.max(1.1, r * 0.022);
      ctx.beginPath();
      ctx.moveTo(-r * 0.1, ey + r * 0.05);
      ctx.lineTo(r * 0.1, ey + r * 0.05);
      ctx.stroke();
    } else if (b.injuries.eyeBleed) {
      drawBloodHole(ctx, -ex, ey, r, t, -1);
      var rx = ex;
      var er0 = r * 0.28;
      ctx.fillStyle = '#e6e6da';
      ctx.beginPath();
      ctx.arc(rx, ey, er0, 0, PI2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(60,10,20,0.55)';
      ctx.lineWidth = Math.max(1, r * 0.022);
      ctx.stroke();
      drawVeins(ctx, rx, ey, er0, 0.98, t * 2 + 5);
      var px, py;
      if (b.injuries.brainDamage) {
        px = rx + Math.sin(t * 1.9) * er0 * 0.35;
        py = ey + Math.cos(t * 1.4) * er0 * 0.3;
      } else {
        px = rx + gx * er0 * 0.26 + Math.sin(t * 22) * r * 0.014;
        py = ey + gy * er0 * 0.26 - r * 0.012;
      }
      var pr = Math.max(2.2, r * 0.07);
      ctx.fillStyle = '#14030a';
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, PI2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.arc(px - pr * 0.32, py - pr * 0.4, pr * 0.34, 0, PI2);
      ctx.fill();
    } else if (sq > 0.66) {
      var sides = [-1, 1];
      for (var s = 0; s < 2; s++) {
        var side = sides[s];
        var cx0 = side * ex;
        var hr = r * 0.22;
        var grd = ctx.createRadialGradient(cx0, ey, hr * 0.1, cx0, ey, hr);
        grd.addColorStop(0, '#4d0010');
        grd.addColorStop(0.6, '#a30d26');
        grd.addColorStop(1, 'rgba(140,10,30,0)');
        ctx.fillStyle = grd;
        ctx.beginPath();
        ctx.arc(cx0, ey, hr, 0, PI2);
        ctx.fill();
        ctx.fillStyle = 'rgba(170,10,35,0.9)';
        ctx.beginPath();
        ctx.ellipse(cx0, ey + hr * 1.05, hr * 0.38, hr * 0.95, 0, 0, PI2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.beginPath();
        ctx.ellipse(cx0 + side * hr * 0.28, ey - hr * 0.32, hr * 0.22, hr * 0.15, side * 0.5, 0, PI2);
        ctx.fill();
      }
    } else if (sq > 0.3) {
      var er1 = r * 0.32;
      for (var s2 = -1; s2 <= 1; s2 += 2) {
        var cx1 = s2 * ex;
        ctx.fillStyle = '#f2f4ea';
        ctx.beginPath();
        ctx.arc(cx1, ey, er1, 0, PI2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(40,10,20,0.5)';
        ctx.lineWidth = Math.max(1, r * 0.024);
        ctx.stroke();
        drawVeins(ctx, cx1, ey, er1, 0.85, t * 2 + s2 * 3);
        var pu = Math.max(2.2, r * 0.06);
        var pxx = cx1 + gx * er1 * 0.24 + Math.sin(t * 34 + s2) * r * 0.014;
        var pyy = ey + gy * er1 * 0.24 - r * 0.022;
        ctx.fillStyle = '#14030a';
        ctx.beginPath();
        ctx.arc(pxx, pyy, pu, 0, PI2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.92)';
        ctx.beginPath();
        ctx.arc(pxx - pu * 0.4, pyy - pu * 0.5, pu * 0.42, 0, PI2);
        ctx.fill();
      }
    } else {
      var blink = b.blink > 0;
      var er2 = r * (0.235 + fear * 0.075);
      var pupil = Math.max(2.5, r * (0.115 - fear * 0.062));
      var brain = b.injuries.brainDamage;

      for (var s3 = -1; s3 <= 1; s3 += 2) {
        var cx2 = s3 * ex;
        if (blink && fear < 0.2 && !brain) {
          ctx.strokeStyle = '#0a3b22';
          ctx.lineWidth = Math.max(2, r * 0.072);
          ctx.beginPath();
          ctx.moveTo(cx2 - er2 * 0.82, ey);
          ctx.quadraticCurveTo(cx2, ey + r * 0.035, cx2 + er2 * 0.82, ey);
          ctx.stroke();
        } else {
          ctx.fillStyle = '#f3f5ee';
          ctx.beginPath();
          ctx.arc(cx2, ey, er2, 0, PI2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(0,50,25,0.15)';
          ctx.lineWidth = Math.max(1, r * 0.018);
          ctx.stroke();
          if (fear > 0.16) {
            drawVeins(ctx, cx2, ey, er2, clamp((fear - 0.16) * 1.5, 0, 0.95), t * 2.5 + s3 * 3);
          }
          var px2, py2;
          if (brain) {
            px2 = cx2 + Math.sin(t * 1.7 + s3 * 2.3) * er2 * 0.38;
            py2 = ey + Math.cos(t * 1.3 + s3 * 1.7) * er2 * 0.32;
          } else {
            px2 = cx2 + gx * er2 * 0.42 + Math.sin(t * 30 + s3) * fear * r * 0.014;
            py2 = ey + gy * er2 * 0.42 - fear * r * 0.022;
          }
          var pu2 = brain ? pupil * 1.3 : pupil;
          ctx.fillStyle = fear > 0.5 ? '#2a0308' : '#10261a';
          ctx.beginPath();
          ctx.arc(px2, py2, pu2, 0, PI2);
          ctx.fill();
          ctx.fillStyle = 'rgba(255,255,255,0.9)';
          ctx.beginPath();
          ctx.arc(px2 - pu2 * 0.35, py2 - pu2 * 0.4, Math.max(1, pu2 * 0.36), 0, PI2);
          ctx.fill();
        }
      }
    }

    if ((fear > 0.2 || injN > 0) && sq < 0.6) {
      var kf = injN > 0 ? Math.max(0.6, clamp((fear - 0.2) / 0.45, 0, 1)) : clamp((fear - 0.2) / 0.45, 0, 1);
      var by = ey - r * (0.42 + kf * 0.1);
      var tilt = r * (0.09 + kf * 0.19);
      ctx.strokeStyle = 'rgba(8,48,28,0.9)';
      ctx.lineWidth = Math.max(2, r * 0.056);
      ctx.beginPath();
      ctx.moveTo(-ex - r * 0.2, by + tilt * 0.18);
      ctx.lineTo(-ex + r * 0.17, by - tilt);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(ex + r * 0.2, by + tilt * 0.18);
      ctx.lineTo(ex - r * 0.17, by - tilt);
      ctx.stroke();
    }

    var my = r * 0.38;

    if (sq > 0.58) {
      var w = r * 0.58;
      var h = Math.max(r * 0.06, r * (0.11 + 0.16 * (1 - b.vScale)));
      ctx.fillStyle = '#2b0207';
      ctx.beginPath();
      ctx.ellipse(0, my, w, h, 0, 0, PI2);
      ctx.fill();
      ctx.fillStyle = '#e8e2cf';
      var teeth = 6;
      for (var i = 0; i < teeth; i++) {
        var tx = -w * 0.82 + (i / (teeth - 1)) * w * 1.64;
        var jitter = Math.sin(i * 2.1 + t * 6) * r * 0.022;
        ctx.beginPath();
        ctx.moveTo(tx - r * 0.05, my - h * 0.92);
        ctx.lineTo(tx + r * 0.05, my - h * 0.92);
        ctx.lineTo(tx + jitter, my - h * 0.92 + r * 0.14);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(tx - r * 0.05, my + h * 0.92);
        ctx.lineTo(tx + r * 0.05, my + h * 0.92);
        ctx.lineTo(tx + jitter, my + h * 0.92 - r * 0.14);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(180,10,36,0.95)';
      ctx.beginPath();
      ctx.ellipse(-w * 0.88, my + h * 0.4, r * 0.055, r * 0.13, 0, 0, PI2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(w * 0.88, my + h * 0.4, r * 0.055, r * 0.13, 0, 0, PI2);
      ctx.fill();
    } else if (b.injuries.gutsOut || b.injuries.mangled) {
      ctx.fillStyle = '#2b0207';
      ctx.beginPath();
      ctx.ellipse(-r * 0.06, my, r * 0.19, r * 0.12, 0.2, 0, PI2);
      ctx.fill();
      ctx.fillStyle = 'rgba(160,10,32,0.9)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.16, my + r * 0.18, r * 0.04, r * 0.1, 0.1, 0, PI2);
      ctx.fill();
      ctx.fillStyle = '#d8d2bf';
      ctx.fillRect(-r * 0.17, my - r * 0.06, r * 0.055, r * 0.055);
      ctx.fillRect(r * 0.03, my - r * 0.05, r * 0.055, r * 0.055);
    } else if (b.injuries.brainDamage) {
      ctx.fillStyle = '#2b0207';
      ctx.beginPath();
      ctx.ellipse(r * 0.05, my + r * 0.02, r * 0.15, r * 0.08, -0.3, 0, PI2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(190,220,255,0.7)';
      ctx.lineWidth = Math.max(1.1, r * 0.024);
      ctx.beginPath();
      ctx.moveTo(r * 0.17, my + r * 0.1);
      ctx.quadraticCurveTo(r * 0.24, my + r * 0.26, r * 0.15, my + r * 0.4);
      ctx.stroke();
      ctx.fillStyle = 'rgba(190,220,255,0.65)';
      ctx.beginPath();
      ctx.ellipse(r * 0.15, my + r * 0.42, r * 0.03, r * 0.055, 0, 0, PI2);
      ctx.fill();
    } else if (b.injuries.eyeBleed || b.injuries.fracture) {
      ctx.fillStyle = '#2b0207';
      ctx.beginPath();
      ctx.ellipse(0, my + r * 0.02, r * 0.16, r * 0.12, 0.12, 0, PI2);
      ctx.fill();
      ctx.fillStyle = 'rgba(160,10,32,0.9)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.11, my + r * 0.19, r * 0.04, r * 0.1, 0, 0, PI2);
      ctx.fill();
    } else if (fear > 0.55) {
      var open = r * (0.18 + fear * 0.16);
      var cyM = my + r * 0.06;
      ctx.fillStyle = '#2b0207';
      ctx.beginPath();
      ctx.ellipse(0, cyM, open, open * 1.3, 0, 0, PI2);
      ctx.fill();
      ctx.fillStyle = '#ece5d2';
      for (var ti = -2; ti <= 2; ti++) {
        var tx2 = ti * open * 0.42;
        ctx.beginPath();
        ctx.moveTo(tx2 - open * 0.17, cyM - open * 1.14);
        ctx.lineTo(tx2 + open * 0.17, cyM - open * 1.14);
        ctx.lineTo(tx2, cyM - open * 0.6);
        ctx.closePath();
        ctx.fill();
      }
      ctx.fillStyle = '#c22b46';
      ctx.beginPath();
      ctx.ellipse(0, cyM + open * 0.75, open * 0.6, open * 0.48, 0, 0, PI2);
      ctx.fill();
    } else if (fear > 0.26) {
      ctx.fillStyle = '#2b0207';
      ctx.beginPath();
      ctx.ellipse(0, my, r * 0.14, r * 0.11, 0, 0, PI2);
      ctx.fill();
      ctx.fillStyle = '#e8e2cf';
      ctx.fillRect(-r * 0.12, my - r * 0.055, r * 0.24, r * 0.05);
      ctx.fillStyle = '#2b0207';
      ctx.fillRect(-r * 0.12, my - r * 0.012, r * 0.24, r * 0.022);
    } else {
      ctx.strokeStyle = '#08301c';
      ctx.lineWidth = Math.max(2, r * 0.072);
      ctx.beginPath();
      ctx.arc(0, my - r * 0.2, r * 0.3, 0.2 * Math.PI, 0.8 * Math.PI);
      ctx.stroke();
      ctx.globalAlpha = 0.32;
      ctx.fillStyle = '#ff8fa3';
      ctx.beginPath();
      ctx.ellipse(-r * 0.55, r * 0.1, r * 0.14, r * 0.09, 0, 0, PI2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(r * 0.55, r * 0.1, r * 0.14, r * 0.09, 0, 0, PI2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  /* Transparent overlay used by the 3D decal: wounds + face, clipped to the
     front face of the sphere. */
  function drawOverlay(ctx, r, b) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, PI2);
    ctx.clip();
    drawWounds(ctx, r, b);
    ctx.restore();

    ctx.save();
    drawFace(ctx, r, b);
    ctx.restore();
  }

  BHP.Paint = {
    clamp: clamp,
    palette: palette,
    drawBody: drawBody,
    drawFace: drawFace,
    drawWounds: drawWounds,
    drawOverlay: drawOverlay,
    drawVeins: drawVeins,
    strokeCracks: strokeCracks,
    drawBloodHole: drawBloodHole,
    PI2: PI2
  };
})();
