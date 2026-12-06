/* ============================================================================
   BHP · 3D renderer (Three.js)
   The same shared simulation, presented inside a transparent glass
   containment tank. Everything the flat version shows is re-created here:
   the gantry, hydraulic ram, press plate, faces and expressions, speech
   bubbles, sweat, hops, fear, all injuries, blood pool, stains, plate
   splatter, tissue strands, beads and bursting particles.

   Requires the classic build in ../lib/three.js (window.THREE).
   ========================================================================== */
(function () {
  'use strict';

  var BHP = (window.BHP = window.BHP || {});
  var S = 0.01; // simulation pixels -> world units
  var PI2 = Math.PI * 2;

  function clamp(v, a, b) {
    if (!isFinite(v)) return a;
    return v < a ? a : v > b ? b : v;
  }

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return { canvas: c, ctx: c.getContext('2d') };
  }

  function roundRectCanvas(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  /* Rounded box by rounding the corners of a segmented BoxGeometry. */
  function roundedBoxGeometry(THREE, w, h, d, r, seg) {
    seg = Math.max(1, seg || 2);
    var geo = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
    var pos = geo.attributes.position;
    var ix = Math.max(0, w / 2 - r);
    var iy = Math.max(0, h / 2 - r);
    var iz = Math.max(0, d / 2 - r);
    var v = new THREE.Vector3();
    for (var i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      var cx = clamp(v.x, -ix, ix);
      var cy = clamp(v.y, -iy, iy);
      var cz = clamp(v.z, -iz, iz);
      var dx = v.x - cx;
      var dy = v.y - cy;
      var dz = v.z - cz;
      var len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len > 1e-6) {
        var k = r / len;
        pos.setXYZ(i, cx + dx * k, cy + dy * k, cz + dz * k);
      }
    }
    geo.computeVertexNormals();
    return geo;
  }

  function makeShadowTexture() {
    var o = makeCanvas(256, 256);
    var ctx = o.ctx;
    var g = ctx.createRadialGradient(128, 128, 4, 128, 128, 126);
    g.addColorStop(0, 'rgba(0,0,0,0.85)');
    g.addColorStop(0.45, 'rgba(0,0,0,0.42)');
    g.addColorStop(0.78, 'rgba(0,0,0,0.1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    return o.canvas;
  }

  function makeFloorTexture() {
    var o = makeCanvas(1024, 1024);
    var ctx = o.ctx;
    ctx.fillStyle = '#0a111c';
    ctx.fillRect(0, 0, 1024, 1024);

    var g = ctx.createRadialGradient(512, 512, 40, 512, 512, 520);
    g.addColorStop(0, 'rgba(70,118,190,0.55)');
    g.addColorStop(0.42, 'rgba(38,66,112,0.26)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 1024);

    ctx.strokeStyle = 'rgba(130,180,255,0.11)';
    ctx.lineWidth = 1;
    for (var i = 0; i <= 1024; i += 64) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 1024); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(1024, i); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(130,180,255,0.18)';
    ctx.beginPath(); ctx.arc(512, 512, 320, 0, PI2); ctx.stroke();
    ctx.beginPath(); ctx.arc(512, 512, 470, 0, PI2); ctx.stroke();

    return o.canvas;
  }

  function makeBackdropTexture() {
    var o = makeCanvas(1024, 512);
    var ctx = o.ctx;
    var g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, '#102a4a');
    g.addColorStop(0.34, '#0a1930');
    g.addColorStop(0.7, '#060d19');
    g.addColorStop(1, '#02050a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 1024, 512);

    var rg = ctx.createRadialGradient(512, 286, 20, 512, 286, 480);
    rg.addColorStop(0, 'rgba(74,142,235,0.42)');
    rg.addColorStop(0.5, 'rgba(34,70,130,0.16)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, 1024, 512);

    ctx.strokeStyle = 'rgba(120,170,255,0.07)';
    ctx.lineWidth = 1;
    for (var x = 0; x <= 1024; x += 72) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke();
    }
    return o.canvas;
  }

  function makeGlassStreakTexture() {
    var o = makeCanvas(1024, 512);
    var ctx = o.ctx;
    ctx.clearRect(0, 0, 1024, 512);
    ctx.globalCompositeOperation = 'lighter';

    function streak(x, y, w, h, rot, alpha) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(rot);
      var g = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
      g.addColorStop(0, 'rgba(205,238,255,0)');
      g.addColorStop(0.45, 'rgba(205,238,255,' + alpha + ')');
      g.addColorStop(0.55, 'rgba(235,250,255,' + (alpha * 1.2) + ')');
      g.addColorStop(1, 'rgba(205,238,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.restore();
    }

    streak(250, 210, 500, 32, -0.72, 0.28);
    streak(690, 300, 420, 18, -0.72, 0.18);
    streak(470, 120, 320, 11, -0.72, 0.16);
    return o.canvas;
  }

  function makeHazardTexture() {
    var o = makeCanvas(512, 64);
    var ctx = o.ctx;
    ctx.fillStyle = '#0b0e13';
    ctx.fillRect(0, 0, 512, 64);
    ctx.fillStyle = '#d8a838';
    for (var x = -64; x < 576; x += 44) {
      ctx.beginPath();
      ctx.moveTo(x, 64);
      ctx.lineTo(x + 22, 64);
      ctx.lineTo(x + 62, 0);
      ctx.lineTo(x + 40, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(0, 0, 512, 3);
    ctx.fillRect(0, 61, 512, 3);
    return o.canvas;
  }

  function makeBumpTexture() {
    var size = 256;
    var o = makeCanvas(size, size);
    var ctx = o.ctx;
    var img = ctx.createImageData(size, size);
    for (var i = 0; i < size * size; i++) {
      var v = 128 + (Math.random() - 0.5) * 46;
      img.data[i * 4] = v;
      img.data[i * 4 + 1] = v;
      img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return o.canvas;
  }

  function makeSplatTexture(seed) {
    var o = makeCanvas(256, 256);
    var ctx = o.ctx;
    var rand = (function () {
      var s = seed * 9301 + 49297;
      return function () {
        s = (s * 9301 + 49297) % 233280;
        return s / 233280;
      };
    })();

    var base = 128;
    for (var i = 0; i < 30; i++) {
      var ang = rand() * PI2;
      var dist = rand() * 86;
      var x = base + Math.cos(ang) * dist;
      var y = base + Math.sin(ang) * dist;
      var r = 4 + rand() * (i < 7 ? 38 : 16);
      ctx.fillStyle = 'rgba(' + (95 + Math.floor(rand() * 50)) + ',' + (4 + Math.floor(rand() * 14)) + ',' + (18 + Math.floor(rand() * 16)) + ',' + (0.55 + rand() * 0.4) + ')';
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * (0.55 + rand() * 0.7), rand() * PI2, 0, PI2);
      ctx.fill();
    }
    for (var d = 0; d < 26; d++) {
      var aa = rand() * PI2;
      var dd = 60 + rand() * 56;
      var dx = base + Math.cos(aa) * dd;
      var dy = base + Math.sin(aa) * dd;
      var rr = 1.4 + rand() * 4.6;
      ctx.fillStyle = 'rgba(120,6,26,' + (0.55 + rand() * 0.4) + ')';
      ctx.beginPath();
      ctx.arc(dx, dy, rr, 0, PI2);
      ctx.fill();
    }
    return o.canvas;
  }

  /* A front-facing spherical cap. Its planar UVs let the existing 2D wound
     artwork sit on the ball as real surface detail instead of a billboard. */
  function makeWoundCapGeometry(THREE) {
    var rings = 18;
    var segs = 48;
    var maxPhi = Math.PI * 0.48;
    var positions = [0, 0, 1];
    var uvs = [0.5, 0.5];
    var indices = [];
    var ringStart = [];
    var i, j;

    for (i = 1; i <= rings; i++) {
      var phi = maxPhi * (i / rings);
      var sp = Math.sin(phi);
      var cp = Math.cos(phi);
      ringStart[i] = positions.length / 3;
      for (j = 0; j < segs; j++) {
        var theta = (j / segs) * PI2;
        var x = sp * Math.cos(theta);
        var y = sp * Math.sin(theta);
        positions.push(x, y, cp);
        uvs.push(x * 0.5 + 0.5, y * 0.5 + 0.5);
      }
    }

    for (j = 0; j < segs; j++) {
      var a = ringStart[1] + j;
      var b = ringStart[1] + ((j + 1) % segs);
      indices.push(0, a, b);
    }
    for (i = 1; i < rings; i++) {
      var r0 = ringStart[i];
      var r1 = ringStart[i + 1];
      for (j = 0; j < segs; j++) {
        var jn = (j + 1) % segs;
        var a0 = r0 + j;
        var b0 = r0 + jn;
        var c0 = r1 + j;
        var d0 = r1 + jn;
        indices.push(a0, c0, d0);
        indices.push(a0, d0, b0);
      }
    }

    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function makeBrandTexture(THREE, renderer) {
    var o = makeCanvas(1024, 256);
    var ctx = o.ctx;
    ctx.clearRect(0, 0, 1024, 256);

    var g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#1b2432');
    g.addColorStop(1, '#0c1119');
    ctx.fillStyle = g;
    roundRectCanvas(ctx, 6, 6, 1012, 244, 20);
    ctx.fill();
    ctx.strokeStyle = 'rgba(120,170,255,0.28)';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.fillStyle = '#eef4ff';
    ctx.font = '700 68px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('BALL HYDRAULIC PRESS', 512, 106);

    ctx.fillStyle = 'rgba(147,197,253,0.85)';
    ctx.font = '600 31px "Segoe UI", Arial, sans-serif';
    ctx.fillText('HYDRAULIC TEST UNIT  ·  BHP-3D', 512, 178);

    var tex = new THREE.CanvasTexture(o.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    return tex;
  }

  /* ========================================================================== */
  function Game3D(opts) {
    opts = opts || {};
    var THREE = window.THREE;
    if (!THREE) throw new Error('Three.js failed to load.');

    this.THREE = THREE;
    this.host = opts.host;
    this.sim = opts.sim;
    this.i18n = opts.i18n;
    this.onContextLost = opts.onContextLost || null;
    this.low = opts.quality === 'low';
    this.isMobile = (function () {
      try { return window.matchMedia('(pointer: coarse)').matches && window.innerWidth < 940; }
      catch (e) { return false; }
    })();
    this.S = S;

    this.sim.resize(1000, 1300);

    this.time = 0;
    this.ballViews = new Map();
    this.ballViews = new Map();
    this.woundBudget = this.low ? 1 : (this.isMobile ? 1 : 2);
    this.yaw = 0;
    this.pitch = 0.1;
    this.zoom = 1;
    this.baseDist = 24;
    /* Replaced with the glass-chamber centre after initGlass(). */
    this.target = new THREE.Vector3(0, 2.16, 0);
    this.lastInteract = -999;
    this.dragging = false;
    this.lastX = 0;
    this.lastY = 0;
    this.wheelAcc = 0;

    this._dummy = new THREE.Object3D();
    this._up = new THREE.Vector3(0, 1, 0);
    this._v1 = new THREE.Vector3();
    this._v2 = new THREE.Vector3();
    this._q1 = new THREE.Quaternion();
    this._color = new THREE.Color();
    this._grey = new THREE.Color(0x8fa7b5);
    this._white = new THREE.Color(0xffffff);
    this._eventCleanup = [];

    this.initRenderer();
    this.initScene();
    this.initEnvironment();
    this.initMachine();
    this.initGlass();
    /* Orbit around the glass chamber itself, not the machine's mid-height. */
    this.target.set(0, this.glass.h / 2, 0);
    this.initEffects();
    this.bindInput();

    this.resize();
    this.setLanguage();

    var self = this;
    this._ro = null;
    if (window.ResizeObserver) {
      this._ro = new ResizeObserver(function () { self.resize(); });
      try { this._ro.observe(this.host); } catch (e) {}
    } else {
      var onResize = function () { self.resize(); };
      window.addEventListener('resize', onResize);
      this._eventCleanup.push(function () { window.removeEventListener('resize', onResize); });
    }
  }

  Game3D.prototype = {
    /* ==================================================================== */
    initRenderer: function () {
      var THREE = this.THREE;
      try {
        this.renderer = new THREE.WebGLRenderer({
          antialias: !this.low,
          alpha: false,
          stencil: false,
          powerPreference: 'high-performance'
        });
      } catch (e) {
        throw new Error('WebGL is not available: ' + (e && e.message ? e.message : e));
      }
      if (!this.renderer || !this.renderer.getContext()) {
        throw new Error('WebGL context creation failed.');
      }

      var r = this.renderer;
      r.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.low ? 1 : (this.isMobile ? 1.5 : 1.75)));
      r.setClearColor(0x04070c, 1);
      r.outputColorSpace = THREE.SRGBColorSpace;
      r.toneMapping = THREE.ACESFilmicToneMapping;
      r.toneMappingExposure = this.low ? 0.98 : 1.0;
      if (!this.low) {
        r.shadowMap.enabled = true;
        r.shadowMap.type = THREE.PCFShadowMap;
      }

      r.domElement.className = 'glcanvas';
      r.domElement.setAttribute('aria-hidden', 'true');
      this.host.appendChild(r.domElement);

      var self = this;
      var onLost = function (e) {
        if (e && e.preventDefault) e.preventDefault();
        if (self.onContextLost) {
          try { self.onContextLost('lost'); } catch (err) {}
        }
      };
      r.domElement.addEventListener('webglcontextlost', onLost, false);
      this._eventCleanup.push(function () {
        r.domElement.removeEventListener('webglcontextlost', onLost, false);
      });
    },

    /* ==================================================================== */
    initScene: function () {
      var THREE = this.THREE;
      var T = this;

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0x04070c);
      this.scene.fog = new THREE.Fog(0x04070c, 34, 78);

      this.camera = new THREE.PerspectiveCamera(38, 1.6, 0.1, 140);
      this.camera.position.set(0, 6.4, 24);
      this.camera.lookAt(this.target);

      var hemi = new THREE.HemisphereLight(0xa8c8ff, 0x070b12, 0.62);
      this.scene.add(hemi);

      var key = new THREE.DirectionalLight(0xfff1dc, 2.9);
      key.position.set(7.5, 14, 9);
      key.target.position.set(0, 4, 0);
      this.scene.add(key.target);
      if (!this.low) {
        key.castShadow = true;
        key.shadow.mapSize.set(this.isMobile ? 1024 : 2048, this.isMobile ? 1024 : 2048);
        key.shadow.camera.left = -9.5;
        key.shadow.camera.right = 9.5;
        key.shadow.camera.top = 9.5;
        key.shadow.camera.bottom = -9.5;
        key.shadow.camera.near = 1;
        key.shadow.camera.far = 40;
        key.shadow.bias = -0.0006;
        key.shadow.normalBias = 0.025;
      }
      this.scene.add(key);
      this.keyLight = key;

      var rim = new THREE.DirectionalLight(0x5c9dff, 2.0);
      rim.position.set(-8, 7, -7);
      this.scene.add(rim);

      var fill = new THREE.PointLight(0xffb98a, 55, 32, 2);
      fill.position.set(2.8, 5.4, 7.2);
      this.scene.add(fill);

      var under = new THREE.PointLight(0x4a86ff, 35, 22, 2);
      under.position.set(-2.6, 1.6, 4.2);
      this.scene.add(under);

      /* backdrop */
      var backTex = new THREE.CanvasTexture(makeBackdropTexture());
      backTex.colorSpace = THREE.SRGBColorSpace;
      this.backdropTex = backTex;
      var back = new THREE.Mesh(
        new THREE.PlaneGeometry(90, 46),
        new THREE.MeshBasicMaterial({ map: backTex, depthWrite: false })
      );
      back.position.set(0, 16, -19);
      this.scene.add(back);

      /* floor */
      var floorTex = new THREE.CanvasTexture(makeFloorTexture());
      floorTex.colorSpace = THREE.SRGBColorSpace;
      this.floorTex = floorTex;
      var floor = new THREE.Mesh(
        new THREE.PlaneGeometry(110, 110),
        new THREE.MeshStandardMaterial({
          map: floorTex,
          color: 0x7d92ae,
          roughness: 0.44,
          metalness: 0.45,
          envMapIntensity: 0.55
        })
      );
      floor.rotation.x = -PI2 / 4;
      floor.position.y = -1.02;
      floor.receiveShadow = !this.low;
      this.scene.add(floor);
      this.floor = floor;

      /* vertical studio light strips on the backdrop */
      var stripMat = new THREE.MeshBasicMaterial({
        color: 0x2f6cff,
        transparent: true,
        opacity: 0.18,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false
      });
      this.stripMat = stripMat;
      for (var st = -1; st <= 1; st += 2) {
        var strip = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 9.2), stripMat);
        strip.position.set(st * 7.1, 5.4, -16.6);
        this.scene.add(strip);
      }

      /* floor accent ring */
      var ring = new THREE.Mesh(
        new THREE.TorusGeometry(6.6, 0.025, 8, 128),
        new THREE.MeshBasicMaterial({
          color: 0x2f6cff,
          transparent: true,
          opacity: 0.22,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false
        })
      );
      ring.rotation.x = -PI2 / 4;
      ring.position.y = -0.985;
      this.scene.add(ring);
      this.floorRing = ring;

      /* soft glow disc under the machine */
      var glowCanvas = makeCanvas(512, 512);
      var gctx = glowCanvas.ctx;
      var gg = gctx.createRadialGradient(256, 256, 8, 256, 256, 252);
      gg.addColorStop(0, 'rgba(74,140,255,0.30)');
      gg.addColorStop(0.45, 'rgba(40,90,190,0.10)');
      gg.addColorStop(1, 'rgba(0,0,0,0)');
      gctx.fillStyle = gg;
      gctx.fillRect(0, 0, 512, 512);
      var glowTex = new THREE.CanvasTexture(glowCanvas.canvas);
      glowTex.colorSpace = THREE.SRGBColorSpace;
      this.glowTex = glowTex;
      var glow = new THREE.Mesh(
        new THREE.PlaneGeometry(22, 22),
        new THREE.MeshBasicMaterial({
          map: glowTex,
          transparent: true,
          opacity: 0.22,
          depthWrite: false,
          blending: THREE.AdditiveBlending
        })
      );
      glow.rotation.x = -PI2 / 4;
      glow.position.y = -1.0;
      glow.renderOrder = 1;
      this.scene.add(glow);

      /* dust */
      var count = this.low ? 80 : 190;
      var pos = new Float32Array(count * 3);
      for (var i = 0; i < count; i++) {
        pos[i * 3] = (Math.random() - 0.5) * 17;
        pos[i * 3 + 1] = Math.random() * 13 - 0.8;
        pos[i * 3 + 2] = (Math.random() - 0.5) * 12;
      }
      var dustGeo = new THREE.BufferGeometry();
      dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      var dustMat = new THREE.PointsMaterial({
        color: 0x9dc6ff,
        size: 0.035,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        sizeAttenuation: true
      });
      this.dust = new THREE.Points(dustGeo, dustMat);
      this.scene.add(this.dust);
    },

    /* ==================================================================== */
    initEnvironment: function () {
      var THREE = this.THREE;
      try {
        var envScene = new THREE.Scene();
        envScene.background = new THREE.Color(0x081222);

        var room = new THREE.Mesh(
          new THREE.BoxGeometry(44, 32, 44),
          new THREE.MeshBasicMaterial({ color: 0x0d1a2e, side: THREE.BackSide })
        );
        room.position.y = 8;
        envScene.add(room);

        function panel(w, h, rgb, pos, look) {
          var m = new THREE.Mesh(
            new THREE.PlaneGeometry(w, h),
            new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2]) })
          );
          m.position.set(pos[0], pos[1], pos[2]);
          if (look) m.lookAt(0, 8, 0);
          envScene.add(m);
        }

        panel(12, 8, [3.4, 3.8, 4.6], [-10, 18, 9], true);
        panel(9, 5.5, [3.2, 1.9, 1.15], [12, 12, 7], true);
        panel(17, 10, [0.55, 1.45, 3.2], [0, 10, -16], true);
        panel(11, 7, [1.6, 2.0, 2.8], [0, 23, 2], true);
        panel(10, 10, [0.22, 0.48, 0.95], [0, -2, 0], true);
        panel(7, 4, [2.4, 2.6, 3.0], [-12, 9, -4], true);

        var pmrem = new THREE.PMREMGenerator(this.renderer);
        pmrem.compileEquirectangularShader();
        var rt = pmrem.fromScene(envScene, 0.04);
        this.envRT = rt;
        this.envTex = rt.texture;
        this.scene.environment = rt.texture;

        pmrem.dispose();
        envScene.traverse(function (o) {
          if (o.geometry) o.geometry.dispose();
          if (o.material) o.material.dispose();
        });
      } catch (e) {
        console.warn('Environment map unavailable:', e);
        this.envTex = null;
      }
    },

    /* ==================================================================== */
    initMachine: function () {
      var THREE = this.THREE;
      var G = this.sim.G;
      var plateW = G.plateW * S;
      var plateH = Math.max(0.3, G.plateH * S);
      var plateD = 3.34;
      var beamBottom = (G.baseY - G.beamH) * S;
      var colHalf = (this.sim.W / 2 - G.colW / 2) * S;
      var baseH = 0.5;

      this.plateW = plateW;
      this.plateH = plateH;
      this.plateD = plateD;
      this.beamBottom = beamBottom;
      this.colHalf = colHalf;

      var darkMetal = new THREE.MeshStandardMaterial({
        color: 0x3a475c, metalness: 0.78, roughness: 0.38, envMapIntensity: 1.1
      });
      var plateMetal = new THREE.MeshPhysicalMaterial({
        color: 0x6f8099, metalness: 0.66, roughness: 0.34,
        clearcoat: 0.35, clearcoatRoughness: 0.32, envMapIntensity: 1.0
      });
      var chrome = new THREE.MeshStandardMaterial({
        color: 0xd2dce9, metalness: 0.95, roughness: 0.13, envMapIntensity: 1.7
      });
      var rubber = new THREE.MeshStandardMaterial({
        color: 0x10151d, metalness: 0.12, roughness: 0.86
      });
      var trim = new THREE.MeshStandardMaterial({
        color: 0xa3b7d4, metalness: 0.9, roughness: 0.26, envMapIntensity: 1.55
      });
      this.mats = { darkMetal: darkMetal, plateMetal: plateMetal, chrome: chrome, rubber: rubber, trim: trim };

      /* ---- base ---- */
      var base = new THREE.Mesh(roundedBoxGeometry(THREE, 10.2, baseH, 4.7, 0.07, 3), darkMetal);
      base.position.y = -baseH / 2 - 0.08;
      base.castShadow = !this.low;
      base.receiveShadow = !this.low;
      this.scene.add(base);

      var plinth = new THREE.Mesh(roundedBoxGeometry(THREE, 9.1, 0.42, 4.15, 0.06, 2), darkMetal);
      plinth.position.y = -0.73;
      plinth.castShadow = !this.low;
      this.scene.add(plinth);

      var footGeo = new THREE.CylinderGeometry(0.3, 0.36, 0.18, 18);
      for (var fs = 0; fs < 4; fs++) {
        var foot = new THREE.Mesh(footGeo, rubber);
        foot.position.set((fs < 2 ? -1 : 1) * 3.75, -0.99, (fs % 2 === 0 ? -1 : 1) * 1.55);
        foot.castShadow = !this.low;
        this.scene.add(foot);
      }

      /* top work surface */
      var topPlate = new THREE.Mesh(
        roundedBoxGeometry(THREE, 8.75, 0.08, 4.0, 0.04, 2),
        new THREE.MeshPhysicalMaterial({
          color: 0x3d4b61, metalness: 0.88, roughness: 0.28,
          clearcoat: 0.3, clearcoatRoughness: 0.4
        })
      );
      topPlate.position.y = -0.04;
      topPlate.receiveShadow = !this.low;
      this.scene.add(topPlate);
      this.baseTop = topPlate;

      /* hazard band on base front */
      var hazardTex = new THREE.CanvasTexture(makeHazardTexture());
      hazardTex.colorSpace = THREE.SRGBColorSpace;
      this.hazardTex = hazardTex;
      var hazard = new THREE.Mesh(
        new THREE.PlaneGeometry(9.9, 0.22),
        new THREE.MeshBasicMaterial({ map: hazardTex, transparent: true, opacity: 0.58, color: 0xbfc6d4 })
      );
      hazard.position.set(0, -0.26, 2.356);
      this.scene.add(hazard);

      /* ---- columns ---- */
      var columnH = beamBottom + 0.55;
      for (var side = -1; side <= 1; side += 2) {
        var col = new THREE.Mesh(roundedBoxGeometry(THREE, 0.46, columnH, 0.92, 0.05, 2), darkMetal);
        col.position.set(side * colHalf, (-0.55 + beamBottom) / 2, 0);
        col.castShadow = !this.low;
        col.receiveShadow = !this.low;
        this.scene.add(col);

        var strip = new THREE.Mesh(
          new THREE.BoxGeometry(0.11, columnH - 0.5, 0.03),
          trim
        );
        strip.position.set(side * colHalf, (-0.55 + beamBottom) / 2, 0.47);
        this.scene.add(strip);

        for (var b = 0; b < 5; b++) {
          var bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 10), chrome);
          bolt.rotation.x = PI2 / 4;
          bolt.position.set(side * colHalf, 1.2 + b * 2.15, 0.475);
          this.scene.add(bolt);
        }
      }

      /* ---- top beam ---- */
      var beamH = 0.86;
      var beamW = 10.42;
      var beamD = 1.12;
      var beamY = beamBottom + beamH / 2;
      var beam = new THREE.Mesh(roundedBoxGeometry(THREE, beamW, beamH, beamD, 0.06, 3), plateMetal);
      beam.position.y = beamY;
      beam.castShadow = !this.low;
      beam.receiveShadow = !this.low;
      this.scene.add(beam);

      var beamTrim = new THREE.Mesh(new THREE.BoxGeometry(beamW - 0.2, 0.05, 0.02), trim);
      beamTrim.position.set(0, beamY + beamH / 2 - 0.06, beamD / 2 + 0.01);
      this.scene.add(beamTrim);

      var brandTex = makeBrandTexture(THREE, this.renderer);
      this.brandTex = brandTex;
      var brand = new THREE.Mesh(
        new THREE.PlaneGeometry(4.7, 1.175),
        new THREE.MeshBasicMaterial({ map: brandTex, transparent: true })
      );
      brand.position.set(0, beamY, beamD / 2 + 0.015);
      this.scene.add(brand);

      /* hydraulic reservoir on top */
      var tank = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 5.6, 28), plateMetal);
      tank.rotation.z = PI2 / 4;
      tank.position.set(0, beamY + beamH / 2 + 0.58, -0.08);
      tank.castShadow = !this.low;
      this.scene.add(tank);

      var capGeo = new THREE.CylinderGeometry(0.56, 0.56, 0.16, 24);
      for (var cs = -1; cs <= 1; cs += 2) {
        var cap = new THREE.Mesh(capGeo, darkMetal);
        cap.rotation.z = PI2 / 4;
        cap.position.set(cs * 2.82, beamY + beamH / 2 + 0.58, -0.08);
        this.scene.add(cap);
      }

      var pistonTop = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.28, 24), chrome);
      pistonTop.position.set(0, beamY + beamH / 2 + 0.12, 0);
      this.scene.add(pistonTop);

      /* warning LED under the beam */
      var ledMat = new THREE.MeshStandardMaterial({
        color: 0x0b1626, emissive: 0x2f6fff, emissiveIntensity: 0.6,
        metalness: 0.2, roughness: 0.4
      });
      this.ledMat = ledMat;
      var led = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.05, 0.05), ledMat);
      led.position.set(0, beamBottom - 0.03, beamD / 2);
      this.scene.add(led);

      /* ---- fixed sleeve + moving chrome rod ---- */
      var sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.49, 0.49, 1.15, 24), darkMetal);
      sleeve.position.set(0, beamBottom - 0.55, 0);
      sleeve.castShadow = !this.low;
      this.scene.add(sleeve);
      this.sleeve = sleeve;

      var rodGeo = new THREE.CylinderGeometry(0.295, 0.295, 1, 24);
      var rod = new THREE.Mesh(rodGeo, chrome);
      rod.castShadow = !this.low;
      this.scene.add(rod);
      this.rod = rod;
      this.rodGeo = rodGeo;

      /* ---- press plate ---- */
      var plateGroup = new THREE.Group();
      plateGroup.position.y = 0;
      this.scene.add(plateGroup);
      this.plateGroup = plateGroup;

      var padH = 0.1;
      var pad = new THREE.Mesh(roundedBoxGeometry(THREE, plateW * 0.965, padH, plateD * 0.93, 0.03, 2), rubber);
      pad.position.y = padH / 2;
      pad.castShadow = !this.low;
      plateGroup.add(pad);

      var plateBody = new THREE.Mesh(
        roundedBoxGeometry(THREE, plateW, plateH, plateD, 0.055, 2),
        plateMetal
      );
      plateBody.position.y = padH + plateH / 2;
      plateBody.castShadow = !this.low;
      plateBody.receiveShadow = !this.low;
      plateGroup.add(plateBody);

      var plateTopH = 0.36;
      var plateTop = new THREE.Mesh(
        roundedBoxGeometry(THREE, 1.6, plateTopH, 1.4, 0.04, 2),
        darkMetal
      );
      plateTop.position.y = padH + plateH + plateTopH / 2;
      plateTop.castShadow = !this.low;
      plateGroup.add(plateTop);

      var rodCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.18, 20), chrome);
      rodCollar.position.y = padH + plateH + plateTopH + 0.09;
      plateGroup.add(rodCollar);

      var plateTrimMat = new THREE.MeshStandardMaterial({
        color: 0x9fb4d6, metalness: 0.9, roughness: 0.3, emissive: 0x0a1526, emissiveIntensity: 0.4
      });
      var plateStrip = new THREE.Mesh(new THREE.BoxGeometry(plateW - 0.16, 0.035, 0.02), plateTrimMat);
      plateStrip.position.set(0, padH + plateH - 0.07, plateD / 2 + 0.005);
      plateGroup.add(plateStrip);

      this.plateBody = plateBody;
      this.platePad = pad;
      this.plateTopBlock = plateTop;
      this.plateVisualH = padH + plateH + plateTopH;
    },

    /* ==================================================================== */
    initGlass: function () {
      var THREE = this.THREE;
      var gx = 4.25;
      var gz = 1.9;
      var gh = 4.32;

      this.glass = { x: gx, z: gz, h: gh };

      var glassMat = new THREE.MeshPhysicalMaterial({
        color: 0xdff3ff,
        metalness: 0.0,
        roughness: 0.03,
        transparent: true,
        opacity: 0.09,
        ior: 1.45,
        clearcoat: 1.0,
        clearcoatRoughness: 0.02,
        envMapIntensity: 2.8,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      this.glassMat = glassMat;

      var edgeMat = new THREE.LineBasicMaterial({
        color: 0xbfe4ff, transparent: true, opacity: 0.5
      });
      this.glassEdgeMat = edgeMat;

      var group = new THREE.Group();
      this.scene.add(group);
      this.glassGroup = group;

      var frameMat = new THREE.MeshStandardMaterial({
        color: 0x6f86a6, metalness: 0.95, roughness: 0.22, envMapIntensity: 1.2
      });
      var gasketMat = new THREE.MeshStandardMaterial({
        color: 0x0b0f16, metalness: 0.2, roughness: 0.8
      });

      /* addPanel returns the mesh so callers can layer extra details. */
      function addPanel(w, h, pos, rotY, order) {
        var geo = new THREE.PlaneGeometry(w, h);
        var mesh = new THREE.Mesh(geo, glassMat);
        mesh.position.set(pos[0], pos[1], pos[2]);
        mesh.rotation.y = rotY;
        mesh.renderOrder = order;
        group.add(mesh);

        var edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), edgeMat);
        edges.position.copy(mesh.position);
        edges.rotation.copy(mesh.rotation);
        edges.renderOrder = order;
        group.add(edges);
        return mesh;
      }

      /* front + back */
      addPanel(gx * 2, gh, [0, gh / 2, gz], 0, 6);
      addPanel(gx * 2, gh, [0, gh / 2, -gz], Math.PI, 3);
      /* sides */
      addPanel(gz * 2, gh, [-gx, gh / 2, 0], Math.PI / 2, 5);
      addPanel(gz * 2, gh, [gx, gh / 2, 0], -Math.PI / 2, 5);

      /* soft diagonal reflections on the front glass */
      var streakTex = new THREE.CanvasTexture(makeGlassStreakTexture());
      streakTex.colorSpace = THREE.SRGBColorSpace;
      this.glassStreakTex = streakTex;
      var streak = new THREE.Mesh(
        new THREE.PlaneGeometry(gx * 2 - 0.06, gh - 0.06),
        new THREE.MeshBasicMaterial({
          map: streakTex,
          transparent: true,
          opacity: 0.26,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          toneMapped: false
        })
      );
      streak.position.set(0, gh / 2, gz + 0.003);
      streak.renderOrder = 5;
      group.add(streak);

      /* corner posts */
      var postGeo = new THREE.BoxGeometry(0.09, gh, 0.09);
      for (var sx = -1; sx <= 1; sx += 2) {
        for (var sz = -1; sz <= 1; sz += 2) {
          var post = new THREE.Mesh(postGeo, frameMat);
          post.position.set(sx * gx, gh / 2, sz * gz);
          post.castShadow = !this.low;
          group.add(post);
        }
      }

      /* top rim frame */
      var rimGap = 0.13;
      var topY = gh + rimGap / 2;
      var rimLong = new THREE.BoxGeometry(gx * 2 + 0.18, rimGap, 0.13);
      var rimShort = new THREE.BoxGeometry(0.13, rimGap, gz * 2);
      var rf1 = new THREE.Mesh(rimLong, frameMat);
      rf1.position.set(0, topY, gz);
      group.add(rf1);
      var rf2 = new THREE.Mesh(rimLong, frameMat);
      rf2.position.set(0, topY, -gz);
      group.add(rf2);
      var rf3 = new THREE.Mesh(rimShort, frameMat);
      rf3.position.set(-gx, topY, 0);
      group.add(rf3);
      var rf4 = new THREE.Mesh(rimShort, frameMat);
      rf4.position.set(gx, topY, 0);
      group.add(rf4);

      /* bottom gasket */
      var gasketH = 0.09;
      var gLong = new THREE.BoxGeometry(gx * 2 + 0.1, gasketH, 0.1);
      var gShort = new THREE.BoxGeometry(0.1, gasketH, gz * 2);
      var gs1 = new THREE.Mesh(gLong, gasketMat);
      gs1.position.set(0, gasketH / 2, gz);
      group.add(gs1);
      var gs2 = new THREE.Mesh(gLong, gasketMat);
      gs2.position.set(0, gasketH / 2, -gz);
      group.add(gs2);
      var gs3 = new THREE.Mesh(gShort, gasketMat);
      gs3.position.set(-gx, gasketH / 2, 0);
      group.add(gs3);
      var gs4 = new THREE.Mesh(gShort, gasketMat);
      gs4.position.set(gx, gasketH / 2, 0);
      group.add(gs4);

      /* plaque on the front glass */
      var p = makeCanvas(768, 192);
      this.plaqueCanvas = p.canvas;
      this.plaqueCtx = p.ctx;
      var plaqueTex = new THREE.CanvasTexture(p.canvas);
      plaqueTex.colorSpace = THREE.SRGBColorSpace;
      this.plaqueTex = plaqueTex;
      var plaque = new THREE.Mesh(
        new THREE.PlaneGeometry(2.2, 0.55),
        new THREE.MeshBasicMaterial({
          map: plaqueTex, transparent: true, depthWrite: false,
          toneMapped: false, opacity: 0.96
        })
      );
      plaque.position.set(-2.55, gh - 0.72, gz + 0.008);
      plaque.renderOrder = 8;
      group.add(plaque);
      this.plaque = plaque;

      var led = new THREE.Mesh(
        new THREE.SphereGeometry(0.035, 12, 8),
        new THREE.MeshBasicMaterial({ color: 0x6fe8ff })
      );
      led.position.set(-1.38, gh - 0.6, gz + 0.012);
      led.renderOrder = 8;
      group.add(led);

      /* static caution sticker, lower left of the front glass */
      var c = makeCanvas(512, 192);
      var cctx = c.ctx;
      cctx.clearRect(0, 0, 512, 192);
      cctx.fillStyle = 'rgba(10,15,22,0.86)';
      roundRectCanvas(cctx, 4, 4, 504, 184, 16);
      cctx.fill();
      cctx.strokeStyle = 'rgba(224,182,74,0.75)';
      cctx.lineWidth = 4;
      cctx.stroke();
      cctx.fillStyle = '#e0b64a';
      cctx.beginPath();
      cctx.moveTo(56, 58);
      cctx.lineTo(104, 146);
      cctx.lineTo(8, 146);
      cctx.closePath();
      cctx.fill();
      cctx.fillStyle = '#0a0f16';
      cctx.font = '700 58px "Segoe UI", Arial, sans-serif';
      cctx.textAlign = 'center';
      cctx.fillText('!', 56, 130);
      cctx.fillStyle = '#f0f5ff';
      cctx.textAlign = 'left';
      cctx.font = '700 40px "Segoe UI", Arial, sans-serif';
      cctx.fillText('CAUTION', 132, 76);
      cctx.fillStyle = 'rgba(200,220,245,0.78)';
      cctx.font = '600 28px "Segoe UI", "Microsoft YaHei", sans-serif';
      cctx.fillText('PINCH HAZARD · 挤压危险', 132, 124);
      var warnTex = new THREE.CanvasTexture(c.canvas);
      warnTex.colorSpace = THREE.SRGBColorSpace;
      this.warnTex = warnTex;
      var warn = new THREE.Mesh(
        new THREE.PlaneGeometry(1.35, 0.5),
        new THREE.MeshBasicMaterial({ map: warnTex, transparent: true, depthWrite: false, toneMapped: false })
      );
      warn.position.set(-2.85, 0.95, gz + 0.007);
      warn.renderOrder = 8;
      group.add(warn);
    },

    /* ==================================================================== */
    initEffects: function () {
      this.initPool();
      this.initStains();
      this.initPlateBlood();
      this.initStrands();
      this.initParticles();
      this.initSweats();
      this.initSplatters();
      this.initBallResources();
    },

    initPool: function () {
      var THREE = this.THREE;
      /* A rectangular pool that sits flush against the inside of the glass
         chamber walls, not a circular disc. */
      var poolW = this.glass.x * 2 - 0.06;
      var poolD = this.glass.z * 2 - 0.06;

      var poolTopMat = new THREE.MeshBasicMaterial({
        color: 0x3b0410,
        toneMapped: false
      });
      var topGeo = new THREE.PlaneGeometry(poolW, poolD, 44, 20);
      topGeo.rotateX(-PI2 / 4);
      topGeo.attributes.position.setUsage(THREE.DynamicDrawUsage);
      this.poolTopGeo = topGeo;
      var top = new THREE.Mesh(topGeo, poolTopMat);
      top.position.y = 0.03;
      top.renderOrder = 2;
      this.poolTop = top;

      var sideGeo = new THREE.BoxGeometry(poolW, 1, poolD);
      var poolBodyMat = new THREE.MeshStandardMaterial({
        color: 0x230209,
        roughness: 0.58,
        metalness: 0.03,
        envMapIntensity: 0.12
      });
      var body = new THREE.Mesh(sideGeo, poolBodyMat);
      body.position.y = 0.1;
      body.renderOrder = 1;
      this.poolSide = body;

      var group = new THREE.Group();
      group.add(top);
      group.add(body);
      group.visible = false;
      this.scene.add(group);
      this.poolGroup = group;
      this.poolW = poolW;
      this.poolD = poolD;

      /* floating clots */
      var chunkGeo = new THREE.SphereGeometry(1, 10, 7);
      var chunkMat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.95, toneMapped: false
      });
      var chunks = new THREE.InstancedMesh(chunkGeo, chunkMat, 16);
      chunks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (var i = 0; i < 16; i++) chunks.setColorAt(i, this._white);
      chunks.instanceColor.needsUpdate = true;
      chunks.frustumCulled = false;
      chunks.visible = false;
      this.scene.add(chunks);
      this.poolChunks = chunks;
      this._chunkColor = new THREE.Color();
    },

    initStains: function () {
      var THREE = this.THREE;
      var geo = new THREE.SphereGeometry(1, 12, 8);
      var mat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.7, toneMapped: false
      });
      var mesh = new THREE.InstancedMesh(geo, mat, 80);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      for (var i = 0; i < 80; i++) mesh.setColorAt(i, this._white);
      mesh.instanceColor.needsUpdate = true;
      mesh.receiveShadow = false;
      mesh.renderOrder = 2;
      this.scene.add(mesh);
      this.stainMesh = mesh;
      this._stainDummy = new THREE.Object3D();
    },

    initPlateBlood: function () {
      var THREE = this.THREE;
      var geo = new THREE.SphereGeometry(1, 10, 7);
      var mat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.95, toneMapped: false
      });
      var mesh = new THREE.InstancedMesh(geo, mat, 40);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      for (var i = 0; i < 40; i++) mesh.setColorAt(i, this._white);
      mesh.instanceColor.needsUpdate = true;
      this.plateGroup.add(mesh);
      this.plateBloodMesh = mesh;
      this._plateDummy = new THREE.Object3D();
    },

    initStrands: function () {
      var THREE = this.THREE;
      var segGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, false);
      var segMat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.95, toneMapped: false
      });
      var segs = new THREE.InstancedMesh(segGeo, segMat, 950);
      segs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      segs.frustumCulled = false;
      for (var i = 0; i < 950; i++) segs.setColorAt(i, this._white);
      segs.instanceColor.needsUpdate = true;
      this.scene.add(segs);
      this.strandMesh = segs;

      var beadGeo = new THREE.SphereGeometry(1, 8, 6);
      var beadMat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0.95, toneMapped: false
      });
      var beads = new THREE.InstancedMesh(beadGeo, beadMat, 285);
      beads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      beads.frustumCulled = false;
      for (var j = 0; j < 285; j++) beads.setColorAt(j, this._white);
      beads.instanceColor.needsUpdate = true;
      this.scene.add(beads);
      this.beadMesh = beads;

      this._strandDummy = new THREE.Object3D();
      this._strandColor = new THREE.Color();
    },

    initParticles: function () {
      var THREE = this.THREE;
      var geo = new THREE.SphereGeometry(1, 8, 6);
      var mat = new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 1, toneMapped: false
      });
      var mesh = new THREE.InstancedMesh(geo, mat, 520);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      for (var i = 0; i < 520; i++) mesh.setColorAt(i, this._white);
      mesh.instanceColor.needsUpdate = true;
      this.scene.add(mesh);
      this.particleMesh = mesh;
      this._particleDummy = new THREE.Object3D();
      this._particleColor = new THREE.Color();
    },

    initSweats: function () {
      var THREE = this.THREE;
      var geo = new THREE.SphereGeometry(1, 8, 6);
      var mat = new THREE.MeshPhysicalMaterial({
        color: 0xa7e4ff, roughness: 0.12, metalness: 0.0,
        clearcoat: 1, clearcoatRoughness: 0.02,
        transparent: true, opacity: 0.82
      });
      var mesh = new THREE.InstancedMesh(geo, mat, 240);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.sweatMesh = mesh;
      this._sweatDummy = new THREE.Object3D();
    },

    initSplatters: function () {
      var THREE = this.THREE;
      this.splatTextures = [];
      for (var i = 0; i < 3; i++) {
        var tex = new THREE.CanvasTexture(makeSplatTexture(i * 7 + 3));
        tex.colorSpace = THREE.SRGBColorSpace;
        this.splatTextures.push(tex);
      }
      this.splats = [];
      for (var s = 0; s < 14; s++) {
        var mat = new THREE.MeshBasicMaterial({
          map: this.splatTextures[s % 3],
          transparent: true,
          opacity: 0,
          depthWrite: false,
          toneMapped: false
        });
        var mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
        mesh.visible = false;
        mesh.renderOrder = 7;
        mesh.position.z = this.glass.z - 0.012;
        this.scene.add(mesh);
        this.splats.push({ mesh: mesh, mat: mat, life: 0, maxLife: 1 });
      }
      this._splatCursor = 0;
    },

    initBallResources: function () {
      var THREE = this.THREE;

      this.ballGeo = new THREE.SphereGeometry(1, 40, 28);
      this.shadowGeo = new THREE.PlaneGeometry(1, 1);
      this.woundCapGeo = makeWoundCapGeometry(THREE);
      this.eyeGeo = new THREE.SphereGeometry(1, 24, 18);
      this.smallSphereGeo = new THREE.SphereGeometry(1, 12, 8);
      this.boxGeo = new THREE.BoxGeometry(1, 1, 1);
      this.torusGeo = new THREE.TorusGeometry(1, 0.22, 6, 18);
      this.veinGeo = new THREE.CylinderGeometry(1, 1, 1, 5);
      this.browGeo = new THREE.CapsuleGeometry(0.022, 0.24, 3, 6);

      this.faceGeos = [
        this.ballGeo, this.shadowGeo, this.woundCapGeo, this.eyeGeo,
        this.smallSphereGeo, this.boxGeo, this.torusGeo, this.veinGeo, this.browGeo
      ];

      var M = this.faceMats = {
        white: new THREE.MeshPhysicalMaterial({
          color: 0xf3f5ee, roughness: 0.28, metalness: 0,
          clearcoat: 0.6, clearcoatRoughness: 0.2, envMapIntensity: 0.6
        }),
        redEye: new THREE.MeshPhysicalMaterial({
          color: 0x9b0d22, roughness: 0.32, metalness: 0,
          clearcoat: 0.45, clearcoatRoughness: 0.2, envMapIntensity: 0.5
        }),
        pupil: new THREE.MeshStandardMaterial({
          color: 0x10261a, roughness: 0.4, metalness: 0
        }),
        highlight: new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
        socket: new THREE.MeshStandardMaterial({ color: 0x120003, roughness: 0.65, metalness: 0 }),
        socketRim: new THREE.MeshBasicMaterial({ color: 0x4a0714, toneMapped: false }),
        blood: new THREE.MeshStandardMaterial({ color: 0x8f0a22, roughness: 0.48, metalness: 0 }),
        brow: new THREE.MeshStandardMaterial({ color: 0x08301c, roughness: 0.52, metalness: 0 }),
        cheek: new THREE.MeshBasicMaterial({
          color: 0xff8fa3, transparent: true, opacity: 0.28, depthWrite: false, toneMapped: false
        }),
        cavity: new THREE.MeshStandardMaterial({ color: 0x2b0207, roughness: 0.62, metalness: 0 }),
        tongue: new THREE.MeshStandardMaterial({ color: 0xc22b46, roughness: 0.5, metalness: 0 }),
        tooth: new THREE.MeshStandardMaterial({ color: 0xe8e2cf, roughness: 0.4, metalness: 0 }),
        gum: new THREE.MeshStandardMaterial({ color: 0x6d0a1c, roughness: 0.55, metalness: 0 }),
        drool: new THREE.MeshStandardMaterial({
          color: 0x9fd8ff, roughness: 0.25, metalness: 0,
          transparent: true, opacity: 0.85
        }),
        vein: new THREE.MeshBasicMaterial({ color: 0xb00c24, toneMapped: false }),
        lid: new THREE.MeshStandardMaterial({ color: 0x0a3b22, roughness: 0.55, metalness: 0 })
      };

      var shadowTex = new THREE.CanvasTexture(makeShadowTexture());
      shadowTex.colorSpace = THREE.SRGBColorSpace;
      this.shadowTex = shadowTex;

      var bumpTex = new THREE.CanvasTexture(makeBumpTexture());
      bumpTex.wrapS = bumpTex.wrapT = THREE.RepeatWrapping;
      bumpTex.repeat.set(2, 2);
      this.bumpTex = bumpTex;

      this.buildMouthTemplates();
    },

    buildMouthTemplates: function () {
      var THREE = this.THREE;
      var M = this.faceMats;
      var self = this;

      function add(group, geo, mat, sx, sy, sz, px, py, pz, rx, ry, rz) {
        var mesh = new THREE.Mesh(geo, mat);
        mesh.scale.set(sx, sy, sz);
        mesh.position.set(px || 0, py || 0, pz || 0);
        if (rx || ry || rz) mesh.rotation.set(rx || 0, ry || 0, rz || 0);
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        group.add(mesh);
        return mesh;
      }

      var templates = {};

      /* smile */
      var curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(-0.34, 0.055, 0.015),
        new THREE.Vector3(0, -0.115, 0.02),
        new THREE.Vector3(0.34, 0.055, 0.015)
      );
      var smileGeo = new THREE.TubeGeometry(curve, 20, 0.031, 6, false);
      this.faceGeos.push(smileGeo);
      var smile = new THREE.Group();
      add(smile, smileGeo, M.brow, 1, 1, 1, 0, 0, 0);
      templates.smile = smile;

      /* small scared mouth with a cream tooth bar */
      var scared = new THREE.Group();
      add(scared, this.eyeGeo, M.cavity, 0.15, 0.11, 0.05, 0, 0, 0);
      add(scared, this.boxGeo, M.tooth, 0.17, 0.03, 0.025, 0, 0.018, 0.055);
      templates.scared = scared;

      /* open panic mouth */
      var panic = new THREE.Group();
      add(panic, this.eyeGeo, M.cavity, 0.20, 0.26, 0.06, 0, 0, 0);
      for (var i = -2; i <= 2; i++) {
        add(panic, this.boxGeo, M.tooth, 0.045, 0.07, 0.03, i * 0.075, 0.17, 0.05);
      }
      for (var j = -1; j <= 1; j++) {
        add(panic, this.boxGeo, M.tooth, 0.042, 0.06, 0.03, j * 0.08, -0.17, 0.05);
      }
      add(panic, this.smallSphereGeo, M.tongue, 0.10, 0.055, 0.035, 0, -0.12, 0.045);
      templates.panic = panic;

      /* wide crushed mouth, lots of teeth */
      var squish = new THREE.Group();
      add(squish, this.eyeGeo, M.cavity, 0.50, 0.15, 0.06, 0, 0, 0);
      for (var k = -3; k <= 3; k++) {
        add(squish, this.boxGeo, M.tooth, 0.058, 0.06, 0.03, k * 0.135, 0.095, 0.05);
      }
      for (var l = -3; l <= 3; l++) {
        add(squish, this.boxGeo, M.tooth, 0.058, 0.06, 0.03, l * 0.135, -0.095, 0.05);
      }
      add(squish, this.smallSphereGeo, M.gum, 0.055, 0.11, 0.04, -0.45, -0.02, 0.02);
      add(squish, this.smallSphereGeo, M.gum, 0.055, 0.11, 0.04, 0.45, -0.02, 0.02);
      add(squish, this.smallSphereGeo, M.tongue, 0.24, 0.045, 0.03, 0, -0.05, 0.04);
      templates.squish = squish;

      /* injured / cracked mouth with blood drips */
      var injured = new THREE.Group();
      add(injured, this.eyeGeo, M.cavity, 0.22, 0.14, 0.05, 0, 0, 0);
      add(injured, this.boxGeo, M.tooth, 0.05, 0.06, 0.025, -0.08, 0.09, 0.045);
      add(injured, this.boxGeo, M.tooth, 0.05, 0.06, 0.025, 0.08, 0.09, 0.045);
      add(injured, this.smallSphereGeo, M.blood, 0.025, 0.10, 0.025, -0.05, -0.20, 0.03);
      add(injured, this.smallSphereGeo, M.blood, 0.02, 0.075, 0.02, 0.06, -0.18, 0.03);
      templates.injured = injured;

      /* brain-damage loose mouth with a blue drool thread */
      var brain = new THREE.Group();
      add(brain, this.eyeGeo, M.cavity, 0.16, 0.09, 0.04, 0, 0, 0);
      add(brain, this.boxGeo, M.drool, 0.022, 0.17, 0.022, 0.07, -0.10, 0.03, 0, 0, -0.28);
      add(brain, this.smallSphereGeo, M.drool, 0.028, 0.045, 0.02, 0.045, -0.20, 0.03);
      templates.brain = brain;

      this.mouthTemplates = templates;
    },

    createEyeRig: function (view, side) {
      var THREE = this.THREE;
      var M = this.faceMats;
      var group = new THREE.Group();

      var white = new THREE.Mesh(this.eyeGeo, M.white);
      white.scale.set(0.245, 0.265, 0.13);
      white.position.z = 0.02;
      group.add(white);

      var pupil = new THREE.Mesh(this.smallSphereGeo, M.pupil);
      pupil.scale.set(0.078, 0.088, 0.038);
      pupil.position.set(0, 0, 0.138);
      group.add(pupil);

      var highlight = new THREE.Mesh(this.smallSphereGeo, M.highlight);
      highlight.scale.set(0.030, 0.026, 0.016);
      highlight.position.set(-0.022, 0.028, 0.158);
      group.add(highlight);

      var lid = new THREE.Mesh(this.boxGeo, M.lid);
      lid.scale.set(0.255, 0.018, 0.05);
      lid.position.set(0, 0.012, 0.14);
      lid.visible = false;
      group.add(lid);

      var socket = new THREE.Group();
      var black = new THREE.Mesh(this.eyeGeo, M.socket);
      black.scale.set(0.235, 0.255, 0.12);
      black.position.z = 0.02;
      socket.add(black);
      var ring = new THREE.Mesh(this.torusGeo, M.socketRim);
      ring.scale.set(0.185, 0.205, 0.05);
      ring.position.z = 0.112;
      socket.add(ring);
      var drip1 = new THREE.Mesh(this.smallSphereGeo, M.socketRim);
      drip1.scale.set(0.026, 0.085, 0.022);
      drip1.position.set(-0.04, -0.19, 0.08);
      socket.add(drip1);
      var drip2 = new THREE.Mesh(this.smallSphereGeo, M.socketRim);
      drip2.scale.set(0.018, 0.06, 0.018);
      drip2.position.set(0.05, -0.15, 0.08);
      socket.add(drip2);
      socket.visible = false;
      group.add(socket);

      var veins = new THREE.Group();
      var angles = [-0.95, 0.06, 1.02];
      for (var i = 0; i < angles.length; i++) {
        var v = new THREE.Mesh(this.veinGeo, M.vein);
        v.scale.set(0.0065, 0.17, 0.0065);
        v.position.set(0, 0, 0.151);
        v.rotation.z = angles[i];
        veins.add(v);
      }
      veins.visible = false;
      group.add(veins);

      view.group.add(group);
      return {
        group: group,
        white: white,
        pupil: pupil,
        highlight: highlight,
        lid: lid,
        socket: socket,
        veins: veins,
        side: side
      };
    },

    woundKeyFor: function (b) {
      var flags = '';
      for (var key in b.injuries) flags += b.injuries[key] ? '1' : '0';
      return Math.round(b.vScale * 30) + ':' + flags;
    },

    drawWoundsTexture: function (view, b) {
      var ctx = view.woundCtx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, 512, 512);
      ctx.save();
      ctx.translate(256, 256);
      BHP.Paint.drawWounds(ctx, 250, b);
      ctx.restore();
      view.woundTex.needsUpdate = true;
      view.woundKey = this.woundKeyFor(b);
    },

    /* ==================================================================== */
    setLanguage: function () {
      if (!this.plaqueCtx) return;
      var ctx = this.plaqueCtx;
      var cw = 768;
      var ch = 192;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);

      var g = ctx.createLinearGradient(0, 0, 0, ch);
      g.addColorStop(0, 'rgba(8,13,21,0.95)');
      g.addColorStop(1, 'rgba(5,9,15,0.92)');
      ctx.fillStyle = g;
      roundRectCanvas(ctx, 4, 4, cw - 8, ch - 8, 18);
      ctx.fill();
      ctx.strokeStyle = 'rgba(130,185,255,0.4)';
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      var label = this.i18n ? this.i18n.t('game.glassTag') : 'TRANSPARENT GLASS CONTAINMENT';
      var fs = 36;
      ctx.font = '700 ' + fs + 'px "Segoe UI", "Microsoft YaHei", sans-serif';
      while (ctx.measureText(label).width > cw - 80 && fs > 20) {
        fs -= 2;
        ctx.font = '700 ' + fs + 'px "Segoe UI", "Microsoft YaHei", sans-serif';
      }
      ctx.fillStyle = '#e8f3ff';
      ctx.fillText(label, cw / 2, 76);

      ctx.fillStyle = 'rgba(147,197,253,0.82)';
      ctx.font = '600 22px "Segoe UI", "Microsoft YaHei", sans-serif';
      ctx.fillText('BHP-3D · UNIT 01 · SEALED', cw / 2, 138);

      if (this.plaqueTex) this.plaqueTex.needsUpdate = true;
      if (this.plaque) this.plaque.material.map = this.plaqueTex;
    },

    /* ==================================================================== */
    bindInput: function () {
      var self = this;
      var host = this.host;

      this._onPointerDown = function (e) {
        if (e.button !== undefined && e.button !== 0) return;
        self.dragging = true;
        self.lastX = e.clientX;
        self.lastY = e.clientY;
        self.lastInteract = self.time;
        try { host.setPointerCapture(e.pointerId); } catch (err) {}
        host.classList.add('is-dragging');
      };

      this._onPointerMove = function (e) {
        if (!self.dragging) return;
        var dx = e.clientX - self.lastX;
        var dy = e.clientY - self.lastY;
        self.lastX = e.clientX;
        self.lastY = e.clientY;
        self.lastInteract = self.time;
        self.yaw = clamp(self.yaw - dx * 0.0042, -1.15, 1.15);
        self.pitch = clamp(self.pitch + dy * 0.0028, -0.15, 0.85);
      };

      this._onPointerUp = function (e) {
        if (!self.dragging) return;
        self.dragging = false;
        self.lastInteract = self.time;
        try { host.releasePointerCapture(e.pointerId); } catch (err) {}
        host.classList.remove('is-dragging');
      };

      this._onWheel = function (e) {
        e.preventDefault();
        self.lastInteract = self.time;
        var d = e.deltaY;
        if (Math.abs(d) > 120) d = d > 0 ? 120 : -120;
        self.wheelAcc += d;
        self.zoom = clamp(self.zoom * Math.exp(self.wheelAcc * 0.0011), 0.3, 1.7);
        self.wheelAcc *= 0.35;
      };

      this._onDblClick = function () {
        self.yaw = 0;
        self.pitch = 0.1;
        self.zoom = 1;
        self.lastInteract = self.time;
      };

      host.addEventListener('pointerdown', this._onPointerDown);
      window.addEventListener('pointermove', this._onPointerMove);
      window.addEventListener('pointerup', this._onPointerUp);
      window.addEventListener('pointercancel', this._onPointerUp);
      host.addEventListener('wheel', this._onWheel, { passive: false });
      host.addEventListener('dblclick', this._onDblClick);

      this._eventCleanup.push(function () {
        host.removeEventListener('pointerdown', self._onPointerDown);
        window.removeEventListener('pointermove', self._onPointerMove);
        window.removeEventListener('pointerup', self._onPointerUp);
        window.removeEventListener('pointercancel', self._onPointerUp);
        host.removeEventListener('wheel', self._onWheel);
        host.removeEventListener('dblclick', self._onDblClick);
      });
    },

    /* ==================================================================== */
    resize: function () {
      if (!this.host || !this.renderer) return;
      var rect = this.host.getBoundingClientRect();
      var w = Math.floor(rect.width);
      var h = Math.floor(rect.height);
      if (w < 2 || h < 2) return;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.low ? 1 : (this.isMobile ? 1.5 : 1.75)));
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.fitCamera();
    },

    fitCamera: function () {
      var fov = (this.camera.fov * Math.PI) / 180;
      var halfH = 7.0;
      var halfW = 5.7;
      var distH = halfH / Math.tan(fov / 2);
      var halfFovX = Math.atan(Math.tan(fov / 2) * this.camera.aspect);
      var distW = halfW / Math.tan(halfFovX);
      this.baseDist = Math.max(distH, distW) * 1.12 + 1.6;
    },

    /* ==================================================================== */
    /* Ball views                                                             */
    /* ==================================================================== */
    createBallView: function (b) {
      var THREE = this.THREE;
      var material = new THREE.MeshPhysicalMaterial({
        color: 0x22b968,
        roughness: 0.46,
        metalness: 0.0,
        clearcoat: 0.42,
        clearcoatRoughness: 0.32,
        sheen: 0.12,
        sheenColor: new THREE.Color(0x8fffc0),
        sheenRoughness: 0.8,
        emissive: new THREE.Color(0x06170f),
        emissiveIntensity: 0.16,
        envMapIntensity: 0.4
      });
      var sphere = new THREE.Mesh(this.ballGeo, material);
      sphere.castShadow = !this.low;
      sphere.receiveShadow = !this.low;

      var group = new THREE.Group();
      group.add(sphere);
      this.scene.add(group);

      /* Wounds and cracks are baked onto a front spherical cap. They are
         real surface texture on the sphere, so they rotate with the ball. */
      var woundCanvas = makeCanvas(512, 512);
      var woundTex = new THREE.CanvasTexture(woundCanvas.canvas);
      woundTex.colorSpace = THREE.SRGBColorSpace;
      woundTex.anisotropy = Math.min(4, this.renderer.capabilities.getMaxAnisotropy());
      var woundMat = new THREE.MeshBasicMaterial({
        map: woundTex,
        transparent: true,
        depthWrite: false,
        alphaTest: 0.012,
        side: THREE.DoubleSide,
        toneMapped: false
      });
      var woundCap = new THREE.Mesh(this.woundCapGeo, woundMat);
      woundCap.renderOrder = 4;
      group.add(woundCap);

      /* Real geometry face: eyes, pupils, brows, cheeks and replaceable
         mouth assemblies. None of it is billboarded to the camera. */
      var rig = new THREE.Group();
      group.add(rig);

      var eyeProxy = { group: rig };
      var eyeLeft = this.createEyeRig(eyeProxy, -1);
      var eyeRight = this.createEyeRig(eyeProxy, 1);

      var browLeft = new THREE.Mesh(this.browGeo, this.faceMats.brow);
      var browRight = new THREE.Mesh(this.browGeo, this.faceMats.brow);
      browLeft.visible = false;
      browRight.visible = false;
      rig.add(browLeft);
      rig.add(browRight);

      var cheekLeft = new THREE.Mesh(this.smallSphereGeo, this.faceMats.cheek);
      var cheekRight = new THREE.Mesh(this.smallSphereGeo, this.faceMats.cheek);
      cheekLeft.visible = false;
      cheekRight.visible = false;
      rig.add(cheekLeft);
      rig.add(cheekRight);

      var mouths = {};
      for (var key in this.mouthTemplates) {
        if (!Object.prototype.hasOwnProperty.call(this.mouthTemplates, key)) continue;
        var mouth = this.mouthTemplates[key].clone(true);
        mouth.visible = false;
        rig.add(mouth);
        mouths[key] = mouth;
      }

      var shadowMat = new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
        toneMapped: false
      });
      var shadow = new THREE.Mesh(this.shadowGeo, shadowMat);
      shadow.rotation.x = -PI2 / 4;
      shadow.position.y = 0.006;
      shadow.renderOrder = 2;
      this.scene.add(shadow);

      var bubbleCanvas = makeCanvas(1024, 256);
      var bubbleTex = new THREE.CanvasTexture(bubbleCanvas.canvas);
      bubbleTex.colorSpace = THREE.SRGBColorSpace;
      var bubbleMat = new THREE.SpriteMaterial({
        map: bubbleTex,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        opacity: 1
      });
      var bubble = new THREE.Sprite(bubbleMat);
      bubble.scale.set(6.0, 1.5, 1);
      bubble.renderOrder = 30;
      bubble.visible = false;
      this.scene.add(bubble);

      var view = {
        ball: b,
        group: group,
        sphere: sphere,
        material: material,
        rig: rig,
        eyes: { left: eyeLeft, right: eyeRight },
        brows: { left: browLeft, right: browRight },
        cheeks: { left: cheekLeft, right: cheekRight },
        mouths: mouths,
        woundCanvas: woundCanvas,
        woundCtx: woundCanvas.ctx,
        woundTex: woundTex,
        woundMat: woundMat,
        woundCap: woundCap,
        woundKey: '',
        shadow: shadow,
        shadowMat: shadowMat,
        bubble: bubble,
        bubbleMat: bubbleMat,
        bubbleTex: bubbleTex,
        bubbleCanvas: bubbleCanvas,
        bubbleCtx: bubbleCanvas.ctx,
        bubbleKey: '',
        lastText: ''
      };

      this.drawWoundsTexture(view, b);
      return view;
    },

    disposeBallView: function (view) {
      this.scene.remove(view.group);
      this.scene.remove(view.shadow);
      this.scene.remove(view.bubble);

      view.material.dispose();
      view.woundMat.dispose();
      view.woundTex.dispose();
      view.shadowMat.dispose();
      view.bubbleMat.dispose();
      view.bubbleTex.dispose();
    },

    updateFace: function (view, b, geom) {
      var M = this.faceMats;
      var R = geom.r;
      var RX = geom.RX;
      var RY = geom.RY;
      var RZ = geom.RZ;
      var sq = clamp((0.95 - b.vScale) / 0.4, 0, 1);
      var fear = b.fear;
      var injN = b.injN || 0;
      var brain = !!b.injuries.brainDamage;
      var faceX = 0.82 + 0.18 * Math.min(2.2, b.hScale);
      var faceY = 0.55 + 0.45 * Math.min(1, b.vScale);
      var fs = R * (0.62 + 0.38 * Math.min(1, b.vScale));

      function place(obj, fx, fy, lift) {
        var x = fx * R * faceX;
        /* simulation/canvas Y grows down; 3D Y grows up */
        var y = -fy * R * faceY;
        x = clamp(x, -RX * 0.94, RX * 0.94);
        y = clamp(y, -RY * 0.94, RY * 0.94);
        var nx = x / RX;
        var ny = y / RY;
        var z = RZ * Math.sqrt(Math.max(0.02, 1 - nx * nx - ny * ny));
        obj.position.set(x, y, z + (lift || 0));
      }

      var socketLeft = b.injuries.blindBoth || b.injuries.eyeBleed;
      var socketRight = b.injuries.blindBoth;
      var redEyes = sq > 0.66;
      var blink = b.blink > 0 && fear < 0.2 && !brain && !socketLeft && !socketRight;
      var eyes = [view.eyes.left, view.eyes.right];

      for (var i = 0; i < eyes.length; i++) {
        var e = eyes[i];
        var socket = e.side < 0 ? socketLeft : socketRight;
        place(e.group, e.side * 0.34, -0.06, R * 0.014);
        e.group.scale.setScalar(fs);

        e.white.visible = !socket && !blink;
        e.pupil.visible = !socket && !blink && !redEyes;
        e.highlight.visible = !socket && !blink && !redEyes;
        e.lid.visible = !socket && blink;
        e.socket.visible = socket;
        e.veins.visible = !socket && !blink && !redEyes && (fear > 0.3 || injN > 0 || sq > 0.3);
        e.white.material = redEyes ? M.redEye : M.white;

        var grow = 1 + fear * 0.05;
        e.white.scale.set(0.245 * grow, 0.265 * grow, 0.13);

        var gx = b.gaze.x;
        var gy = b.gaze.y;
        if (brain) {
          gx = Math.sin(b.tt * 1.7 + e.side * 2.3);
          gy = Math.cos(b.tt * 1.3 + e.side * 1.7);
        }
        e.pupil.position.set(
          clamp(gx * 0.05, -0.06, 0.06),
          clamp(-gy * 0.045, -0.05, 0.05) + fear * 0.008,
          0.138
        );
        e.pupil.scale.set(0.078 * (1 - fear * 0.25), 0.088 * (1 - fear * 0.25), 0.038);
        e.highlight.position.set(e.pupil.position.x - 0.022, e.pupil.position.y + 0.028, 0.158);
        e.veins.rotation.z = Math.sin(b.tt * 0.8) * 0.12;
      }

      var browVis = (fear > 0.2 || injN > 0) && sq < 0.6;
      var browK = clamp((fear - 0.2) / 0.6, 0, 1);
      var browAngle = 0.16 + browK * 0.26;
      var brows = [view.brows.left, view.brows.right];
      for (var bi = 0; bi < brows.length; bi++) {
        var brow = brows[bi];
        var side = bi === 0 ? -1 : 1;
        brow.visible = browVis;
        if (!browVis) continue;
        place(brow, side * 0.34, -0.44 - browK * 0.06, R * 0.016);
        brow.scale.setScalar(fs);
        brow.rotation.z = Math.PI / 2 + (side > 0 ? browAngle : -browAngle);
      }

      var cheekVis = !injN && fear < 0.2 && sq < 0.25;
      var cheeks = [view.cheeks.left, view.cheeks.right];
      for (var ci = 0; ci < cheeks.length; ci++) {
        var cheek = cheeks[ci];
        var cside = ci === 0 ? -1 : 1;
        cheek.visible = cheekVis;
        if (!cheekVis) continue;
        place(cheek, cside * 0.62, 0.1, R * 0.012);
        cheek.scale.set(fs * 0.16, fs * 0.10, fs * 0.06);
      }

      var mouthKey;
      if (sq > 0.58) mouthKey = 'squish';
      else if (b.injuries.gutsOut || b.injuries.mangled) mouthKey = 'injured';
      else if (brain) mouthKey = 'brain';
      else if (b.injuries.eyeBleed || b.injuries.fracture) mouthKey = 'injured';
      else if (fear > 0.55) mouthKey = 'panic';
      else if (fear > 0.26) mouthKey = 'scared';
      else mouthKey = 'smile';

      for (var mk in view.mouths) {
        if (Object.prototype.hasOwnProperty.call(view.mouths, mk)) {
          view.mouths[mk].visible = false;
        }
      }
      var mouth = view.mouths[mouthKey] || view.mouths.smile;
      mouth.visible = true;
      place(mouth, 0, 0.38, R * 0.016);
      mouth.scale.setScalar(fs);
      mouth.rotation.z = mouthKey === 'brain' ? -0.28 : 0;
    },

    drawBubbleTexture: function (view, text, injured) {
      var ctx = view.bubbleCtx;
      var W = 1024;
      var H = 256;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, W, H);

      var fs = 72;
      var font = '700 ' + fs + 'px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
      ctx.font = font;
      var tw = ctx.measureText(text).width;
      if (tw > 900) {
        fs = Math.max(44, fs * (900 / tw));
        font = '700 ' + fs + 'px "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
        ctx.font = font;
        tw = ctx.measureText(text).width;
      }

      var padX = 40;
      var bh = Math.round(fs * 1.55);
      var tail = 18;
      var bw = Math.min(W - 16, tw + padX * 2);
      var bx = (W - bw) / 2;
      var by = 24;

      ctx.fillStyle = 'rgba(0,0,0,0.32)';
      roundRectCanvas(ctx, bx + 4, by + 8, bw, bh, 28);
      ctx.fill();

      ctx.fillStyle = injured ? 'rgba(247,230,230,0.97)' : 'rgba(255,255,255,0.97)';
      roundRectCanvas(ctx, bx, by, bw, bh, 26);
      ctx.fill();
      ctx.strokeStyle = injured ? 'rgba(90,6,22,0.25)' : 'rgba(20,35,55,0.16)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(W / 2 - 11, by + bh - 2);
      ctx.lineTo(W / 2 + 11, by + bh - 2);
      ctx.lineTo(W / 2, by + bh + tail);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = injured ? '#4a0a18' : '#1b2432';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, W / 2, by + bh / 2 + 1);

      view.bubbleTex.needsUpdate = true;
      view.bubble.center.set(0.5, 1 - (by + bh + tail) / H);
    },

    updateBubble: function (view, b, activeCount) {
      if (!b.bubble || !b.bubble.say) {
        view.bubble.visible = false;
        return;
      }
      var bu = b.bubble;
      var text = this.i18n ? this.i18n.say(bu.say.pool, bu.say.idx) : '…';
      var injured = (b.injN || 0) > 0;
      var key = text + '|' + (injured ? 1 : 0);
      if (view.bubbleKey !== key) {
        this.drawBubbleTexture(view, text, injured);
        view.bubbleKey = key;
      }

      var p = bu.life / bu.maxLife;
      var alpha = p < 0.13 ? p / 0.13 : (p > 0.72 ? (1 - p) / 0.28 : 1);
      alpha = clamp(alpha, 0, 1);
      view.bubbleMat.opacity = alpha;
      /* At inspection zoom the sprite would fill most of the screen. */
      view.bubble.visible = alpha > 0.02 && this.zoom > 0.55;

      var r = b.r * S;
      var cx = (b.x - this.sim.W / 2) * S;
      var cy = r * b.vScale + b.hop * S;
      var topY = cy + r * b.vScale;

      var lift = 0;
      var shift = 0;
      if (activeCount > 1) {
        lift = (b.id % 3) * 0.5;
        shift = ((b.id % 2) * 2 - 1) * 0.34;
      }
      view.bubble.position.set(cx + shift, topY + 0.34 + lift, 0.85);
    },

    /* ==================================================================== */
    syncBalls: function (now) {
      var THREE = this.THREE;
      var sim = this.sim;
      var live = new Set();
      var i;

      var activeBubbles = 0;
      for (i = 0; i < sim.balls.length; i++) {
        if (sim.balls[i].bubble) activeBubbles++;
      }

      for (i = 0; i < sim.balls.length; i++) {
        var b = sim.balls[i];
        live.add(b);
        var view = this.ballViews.get(b);
        if (!view) {
          view = this.createBallView(b);
          this.ballViews.set(b, view);
        }

        var r = b.r * S;
        var sq = clamp((0.95 - b.vScale) / 0.4, 0, 1);
        var tilt = b.tilt * (1 - sq * 0.85);
        var breathe = Math.sin(b.tt * 2.3) * 0.013 * (1 - b.fear * 0.55);
        var sx = b.hScale * (1 - breathe * 0.5);
        var sy = b.vScale * (1 + breathe);
        var zs = clamp(Math.sqrt(Math.max(0.04, b.hScale * b.vScale)), 0.18, 1.45);

        var trem = Math.pow(b.fear, 1.7) * r * 0.14;
        var spasmK = b.spasm > 0 ? b.spasm : 0;
        var ox = (Math.random() - 0.5) * trem + (Math.random() - 0.5) * spasmK * r * 0.08;
        var oy = (Math.random() - 0.5) * trem * 0.6 + (Math.random() - 0.5) * spasmK * r * 0.06;

        var cx = (b.x - sim.W / 2) * S;
        var cy = r * b.vScale + b.hop * S;

        view.group.position.set(cx + ox, cy + oy, 0);
        view.group.rotation.z = -tilt;
        view.sphere.scale.set(r * sx, r * sy, r * zs);
        view.sphere.rotation.z = 0;

        var geom = { r: r, RX: r * sx, RY: r * sy, RZ: r * zs };
        this.updateFace(view, b, geom);

        view.woundCap.scale.set(geom.RX * 1.008, geom.RY * 1.008, geom.RZ * 1.008);
        var woundsNow = this.woundKeyFor(b);
        if (view.woundKey !== woundsNow && this.woundBudget > 0) {
          this.woundBudget--;
          this.drawWoundsTexture(view, b);
        }

        var pal = BHP.Paint.palette(b);
        this._color.set(pal.deep);
        if (b.fear > 0.05) this._color.lerp(this._grey, b.fear * 0.22);
        view.material.color.copy(this._color);
        view.material.roughness = (b.injuries.mangled || b.injuries.gutsOut) ? 0.62 : 0.46 + b.fear * 0.1;
        view.material.clearcoat = (b.injuries.mangled || b.injuries.gutsOut) ? 0.25 : 0.42;

        var shK = clamp(1 - b.hop / (b.r * 2.5), 0.45, 1);
        view.shadow.position.set(cx + ox * 0.4, 0.006, 0);
        view.shadow.scale.set(r * b.hScale * 1.9 * shK, r * 0.42 * 2, 1);
        view.shadowMat.opacity = 0.34 * shK;

        this.updateBubble(view, b, activeBubbles);
      }

      var toRemove = [];
      this.ballViews.forEach(function (v, ball) {
        if (!live.has(ball)) toRemove.push({ view: v, ball: ball });
      });
      for (i = 0; i < toRemove.length; i++) {
        this.disposeBallView(toRemove[i].view);
        this.ballViews.delete(toRemove[i].ball);
      }
      this.woundBudget = this.low ? 1 : (this.isMobile ? 1 : 2);
    },

    /* ==================================================================== */
    syncMachine: function () {
      var sim = this.sim;
      var G = sim.G;
      var plateBottom = (G.baseY - sim.pressY) * S;
      var plateTopY = plateBottom + this.plateVisualH;

      this.plateGroup.position.y = plateBottom;

      var rodTop = this.beamBottom;
      var rodBottom = plateTopY + 0.02;
      var len = Math.max(0.01, rodTop - rodBottom);
      this.rod.visible = len > 0.02;
      this.rod.position.set(0, rodBottom + len / 2, 0);
      this.rod.scale.set(1, len, 1);

      var hyd = sim.pressing || sim.lifting;
      var target = hyd ? 2.2 : 0.55;
      this.ledMat.emissiveIntensity += (target - this.ledMat.emissiveIntensity) * 0.15;
      this.ledMat.emissive.setHex(sim.pressing ? 0xff5a5a : (sim.lifting ? 0x6fe8ff : 0x2f6fff));

      /* plate blood decals */
      var pbList = sim.plateBlood;
      var dummy = this._plateDummy;
      var count = 0;
      for (var i = 0; i < pbList.length && count < 40; i++) {
        var pb = pbList[i];
        var a = 1 - pb.life / pb.maxLife;
        if (a <= 0.02) continue;
        var fade = a < 0.2 ? a / 0.2 : 1;
        dummy.position.set(
          pb.x * S,
          this.plateH + 0.02 - pb.y * S,
          this.plateD / 2 + 0.015
        );
        dummy.rotation.set(0, 0, pb.rot || 0);
        dummy.scale.set(
          Math.max(0.02, pb.r * S * fade),
          Math.max(0.02, pb.r * S * 0.5 * fade),
          0.02
        );
        dummy.updateMatrix();
        this.plateBloodMesh.setMatrixAt(count, dummy.matrix);
        this._color.set(pb.col || '#8f0a22').multiplyScalar(0.58);
        this.plateBloodMesh.setColorAt(count, this._color);
        count++;
      }
      this.plateBloodMesh.count = count;
      this.plateBloodMesh.instanceMatrix.needsUpdate = true;
      if (this.plateBloodMesh.instanceColor) this.plateBloodMesh.instanceColor.needsUpdate = true;
    },

    /* ==================================================================== */
    syncPool: function () {
      var sim = this.sim;
      var level = sim.bloodPool.level * S;
      var show = sim.bloodPool.level > 0.9;
      this.poolGroup.visible = show;
      this.poolChunks.visible = show;
      if (!show) return;

      /* Rectangular block, filling the chamber footprint and touching the
         glass sides. The top plane rides just above the block. */
      var h = Math.max(0.004, level);
      this.poolSide.scale.set(1, h, 1);
      this.poolSide.position.y = h / 2 + 0.002;
      this.poolTop.position.y = h + 0.006;

      var pos = this.poolTopGeo.attributes.position;
      var t = sim.tAcc;
      for (var i = 0; i < pos.count; i++) {
        var x = pos.getX(i);
        var z = pos.getZ(i);
        var u = x / (this.poolW * 0.5);
        var v = z / (this.poolD * 0.5);
        var wave =
          Math.sin(x * 1.1 + t * 1.4) * 0.0035 +
          Math.sin(z * 2.1 - t * 0.9) * 0.0025 +
          Math.sin((x + z) * 1.7 + t * 1.8) * 0.0015;
        pos.setY(i, wave * (0.7 + Math.min(1, Math.hypot(u, v)) * 0.3));
      }
      pos.needsUpdate = true;

      var chunkCount = Math.min(16, Math.floor(sim.bloodPool.level / 4));
      var dummy = this._chunkDummy || (this._chunkDummy = new this.THREE.Object3D());
      var tmpColor = this._chunkColor;
      var n = 0;
      for (var c = 0; c < chunkCount; c++) {
        var seed = c * 7.13 + 1.7;
        var px = this.poolW * 0.5 * (((seed * 0.373) % 1) * 2 - 1) * 0.86;
        var pz = this.poolD * 0.5 * (((seed * 0.217) % 1) * 2 - 1) * 0.8;
        var yy = h + 0.014 + Math.sin(sim.tAcc * 1.3 + c * 1.7) * 0.004;
        var cr = (1.8 + (seed * 1.31) % 3.5) * S;
        dummy.position.set(px, yy, pz);
        dummy.rotation.set(0, seed, 0);
        dummy.scale.set(cr, cr * 0.32, cr);
        dummy.updateMatrix();
        this.poolChunks.setMatrixAt(n, dummy.matrix);
        tmpColor.set(c % 4 === 0 ? '#3a0410' : (c % 4 === 1 ? '#4d0616' : (c % 4 === 2 ? '#2a0208' : '#420512'))).multiplyScalar(0.82);
        this.poolChunks.setColorAt(n, tmpColor);
        n++;
      }
      this.poolChunks.count = n;
      this.poolChunks.instanceMatrix.needsUpdate = true;
      if (this.poolChunks.instanceColor) this.poolChunks.instanceColor.needsUpdate = true;
    },

    syncStains: function () {
      var sim = this.sim;
      var dummy = this._stainDummy;
      var n = 0;
      for (var i = 0; i < sim.stains.length && n < 80; i++) {
        var st = sim.stains[i];
        var a = 1 - st.life / st.maxLife;
        if (a <= 0.03) continue;
        var fade = a < 0.18 ? a / 0.18 : 1;
        var x = clamp((st.x - sim.W / 2) * S, -3.05, 3.05);
        var z = clamp((((st.seed || 0) * 0.0173) % 1 - 0.5) * 6.4, -1.15, 1.15);
        dummy.position.set(x, 0.018, z);
        dummy.rotation.set(0, (st.seed || 0) * 0.7, 0);
        dummy.scale.set(
          Math.max(0.01, Math.min(st.rx * S, 1.15) * fade),
          0.012,
          Math.max(0.01, Math.min(st.ry * S * 1.9, 0.7) * fade)
        );
        dummy.updateMatrix();
        this.stainMesh.setMatrixAt(n, dummy.matrix);
        this._color.set(st.col || '#8f0a22').multiplyScalar(0.5);
        this.stainMesh.setColorAt(n, this._color);
        n++;
      }
      this.stainMesh.count = n;
      this.stainMesh.instanceMatrix.needsUpdate = true;
      if (this.stainMesh.instanceColor) this.stainMesh.instanceColor.needsUpdate = true;
    },

    /* ==================================================================== */
    syncStrands: function () {
      var sim = this.sim;
      var G = sim.G;
      var t = sim.tAcc;
      var dummy = this._strandDummy;
      var color = this._strandColor;
      var nSeg = 0;
      var nBead = 0;
      var maxSeg = 950;
      var maxBead = 285;

      function strandAlpha(s) {
        var a = 1;
        if (s.state === 'broken' && s.breakT > 0.5) {
          a *= Math.max(0, 1 - (s.breakT - 0.5) / 1.0);
        }
        var fadeStart = s.maxLife - 2.5;
        if (s.life > fadeStart) a *= Math.max(0, (s.maxLife - s.life) / 2.5);
        return a;
      }

      function addCurve(s, y1, y2, w, phase, wobble, alpha, envelope, beads) {
        var len = y2 - y1;
        if (len <= 0 || w <= 0 || alpha <= 0.02) return;
        var segs = 10;
        var baseZ = ((s.zSeed || 0) / 100 - 0.5) * 2.0;
        var zWob = Math.sin((s.zSeed || 0) + t * 0.7) * 0.08;

        for (var i = 0; i < segs && nSeg < maxSeg; i++) {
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

          var x0 = (s.x + o0 - sim.W / 2) * S;
          var x1 = (s.x + o1 - sim.W / 2) * S;
          var y0w = (G.baseY - yy0) * S;
          var y1w = (G.baseY - yy1) * S;
          var z0 = baseZ + zWob + Math.sin(t * 1.3 + p0 * 4 + phase) * 0.05;
          var z1 = baseZ + zWob + Math.sin(t * 1.3 + p1 * 4 + phase) * 0.05;

          this._v1.set(x0, y0w, z0);
          this._v2.set(x1, y1w, z1);
          var dx = this._v2.x - this._v1.x;
          var dy = this._v2.y - this._v1.y;
          var dz = this._v2.z - this._v1.z;
          var segLen = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (segLen < 1e-4) continue;

          this._v1.set(dx / segLen, dy / segLen, dz / segLen);
          this._q1.setFromUnitVectors(this._up, this._v1);
          dummy.position.set((x0 + x1) / 2, (y0w + y1w) / 2, (z0 + z1) / 2);
          dummy.quaternion.copy(this._q1);
          var radius = Math.max(0.004, (w * bulge * 0.5 * S) * (0.35 + alpha * 0.65));
          dummy.scale.set(radius, segLen, radius);
          dummy.updateMatrix();
          this.strandMesh.setMatrixAt(nSeg, dummy.matrix);
          color.set(s.color).multiplyScalar(0.68);
          this.strandMesh.setColorAt(nSeg, color);
          nSeg++;
        }

        if (beads && beads.length) {
          for (var bd = 0; bd < beads.length && nBead < maxBead; bd++) {
            var bead = beads[bd];
            var p = bead.p;
            var e;
            if (envelope === 'bottom') e = p;
            else if (envelope === 'top') e = 1 - p;
            else e = p * (1 - p) * 4;
            var o = Math.sin(t * 1.8 + phase + p * 3.6) * wobble * e * 3.5;
            var yy = y1 + len * p;
            dummy.position.set(
              (s.x + o - sim.W / 2) * S,
              (G.baseY - yy) * S,
              baseZ + Math.sin(t * 1.2 + p * 3 + phase) * 0.06
            );
            dummy.quaternion.identity();
            var br = Math.max(0.008, bead.r * S * (0.35 + alpha * 0.65));
            dummy.scale.set(br * 0.9, br * 1.2, br * 0.9);
            dummy.updateMatrix();
            this.beadMesh.setMatrixAt(nBead, dummy.matrix);
            color.set(bead.col).multiplyScalar(0.68);
            this.beadMesh.setColorAt(nBead, color);
            nBead++;
          }
        }
      }

      for (var i = 0; i < sim.strands.length; i++) {
        var s = sim.strands[i];
        var a = strandAlpha(s);
        if (a <= 0.02) continue;

        if (s.state === 'attached') {
          addCurve.call(this, s, s.topY, s.bottomY, s.width, s.phase, s.wobble, a, 'both', s.beads);
        } else {
          if (s.hangTop > 0.4) {
            var hangY = s.hangFollowPlate ? sim.pressY : (s.hangAnchorY + s.hangBounceY);
            addCurve.call(this, s, hangY, hangY + s.hangTop, s.width * 0.88, s.phase, s.wobble * 0.65, a, 'bottom', s.beads);
          }
          if (s.stubBottom > 0.4) {
            var stubBaseY = s.stubFollowBase ? G.baseY : (s.stubAnchorY + s.stubBounceY);
            addCurve.call(this, s, stubBaseY, stubBaseY - s.stubBottom, s.width * 0.9, s.phase + 1.3, s.wobble * 0.55, a, 'top', null);
          }
        }
      }

      this.strandMesh.count = nSeg;
      this.strandMesh.instanceMatrix.needsUpdate = true;
      if (this.strandMesh.instanceColor) this.strandMesh.instanceColor.needsUpdate = true;
      this.beadMesh.count = nBead;
      this.beadMesh.instanceMatrix.needsUpdate = true;
      if (this.beadMesh.instanceColor) this.beadMesh.instanceColor.needsUpdate = true;
    },

    /* ==================================================================== */
    syncParticles: function () {
      var sim = this.sim;
      var dummy = this._particleDummy;
      var color = this._particleColor;
      var n = 0;
      for (var i = 0; i < sim.particles.length && n < 520; i++) {
        var p = sim.particles[i];
        var ratio = p.life / p.maxLife;
        if (ratio >= 1) continue;
        var fade = ratio > 0.62 ? 1 - (ratio - 0.62) / 0.38 * 0.85 : 1;
        var rad = Math.max(0.004, p.r * S * fade);

        var x = clamp((p.x - sim.W / 2) * S, -4.14, 4.14);
        var y = clamp((sim.G.baseY - p.y) * S, 0.02, 5.6);
        var z = clamp(Math.sin(p.x * 0.03 + p.y * 0.02) * 0.9, -1.7, 1.7);

        var spd = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
        var stretch = 1;
        if (spd > 40) stretch = 1 + Math.min(2.8, (spd - 40) / 90);

        dummy.position.set(x, y, z);
        if (stretch > 1.1) {
          this._v1.set(p.vx, -p.vy, 0);
          if (this._v1.lengthSq() < 1e-6) this._v1.set(0, 1, 0);
          this._v1.normalize();
          this._q1.setFromUnitVectors(this._up, this._v1);
          dummy.quaternion.copy(this._q1);
          dummy.scale.set(rad * 0.72, rad * stretch, rad * 0.72);
        } else {
          dummy.quaternion.identity();
          dummy.scale.set(rad, rad * (p.shape === 'drop' ? 1.3 : 0.95), rad * 0.95);
        }
        dummy.updateMatrix();
        this.particleMesh.setMatrixAt(n, dummy.matrix);
        color.set(p.col).multiplyScalar(0.82);
        this.particleMesh.setColorAt(n, color);
        n++;
      }
      this.particleMesh.count = n;
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    },

    syncSweats: function () {
      var sim = this.sim;
      var dummy = this._sweatDummy;
      var n = 0;
      for (var i = 0; i < sim.balls.length; i++) {
        var b = sim.balls[i];
        for (var j = 0; j < b.sweats.length && n < 240; j++) {
          var s = b.sweats[j];
          var a = clamp(1 - s.life / s.maxLife, 0, 1);
          if (a <= 0.02) continue;
          var sr = Math.max(0.006, s.r * S * (0.8 + a * 0.4));
          dummy.position.set(
            (s.x - sim.W / 2) * S,
            (sim.G.baseY - s.y) * S,
            0.55
          );
          dummy.quaternion.identity();
          dummy.scale.set(sr * 0.72, sr, sr * 0.72);
          dummy.updateMatrix();
          this.sweatMesh.setMatrixAt(n, dummy.matrix);
          n++;
        }
      }
      this.sweatMesh.count = n;
      this.sweatMesh.instanceMatrix.needsUpdate = true;
    },

    addSplatter: function (snap) {
      if (!snap || !this.splats) return;
      var slot = null;
      var oldest = null;
      for (var i = 0; i < this.splats.length; i++) {
        var s = this.splats[i];
        if (!s.mesh.visible) { slot = s; break; }
        if (!oldest || s.life > oldest.life) oldest = s;
      }
      if (!slot) slot = oldest;
      if (!slot) return;

      var x = clamp((snap.x - this.sim.W / 2) * S + (Math.random() - 0.5) * 1.6, -3.6, 3.6);
      var y = clamp((this.sim.G.baseY - snap.y) * S + 0.9 + Math.random() * 1.2, 1.3, 4.0);
      slot.mesh.visible = true;
      slot.mesh.position.set(x, y, this.glass.z - 0.015);
      var sc = 1.3 + Math.random() * 1.6;
      slot.mesh.scale.set(sc, sc, 1);
      slot.mesh.rotation.z = Math.random() * PI2;
      slot.life = 0;
      slot.maxLife = 20 + Math.random() * 14;
      slot.mat.opacity = 0.95;
    },

    syncSplatters: function (dt) {
      for (var i = 0; i < this.splats.length; i++) {
        var s = this.splats[i];
        if (!s.mesh.visible) continue;
        s.life += dt;
        if (s.life >= s.maxLife) {
          s.mesh.visible = false;
          s.mat.opacity = 0;
          continue;
        }
        var a = 1 - s.life / s.maxLife;
        s.mat.opacity = 0.9 * Math.pow(a, 0.6);
      }
    },

    /* ==================================================================== */
    updateCamera: function () {
      var idle = this.time - this.lastInteract;
      var sway = idle > 5 ? Math.sin(this.time * 0.22) * 0.018 : 0;
      var shake = this.sim.shake;
      var sx = (Math.random() - 0.5) * shake * 0.045;
      var sy = (Math.random() - 0.5) * shake * 0.035;
      var yaw = this.yaw + sway;
      var pitch = clamp(this.pitch + (Math.random() - 0.5) * shake * 0.01, -0.18, 0.9);
      var dist = this.baseDist * this.zoom;

      var tx = this.target.x + sx;
      var ty = this.target.y + sy;
      var tz = this.target.z;

      this.camera.position.set(
        tx + dist * Math.sin(yaw) * Math.cos(pitch),
        ty + dist * Math.sin(pitch),
        tz + dist * Math.cos(yaw) * Math.cos(pitch)
      );
      this.camera.lookAt(tx, ty, tz);
    },

    /* ==================================================================== */
    render: function (dt) {
      var now = this.time + (dt || 0.016);
      this.time = now;
      var sim = this.sim;

      this.updateCamera();
      this.syncMachine();
      this.syncBalls(now);
      this.syncPool();
      this.syncStains();
      this.syncStrands();
      this.syncParticles();
      this.syncSweats();
      this.syncSplatters(dt || 0.016);

      if (this.dust) {
        this.dust.rotation.y += (dt || 0.016) * 0.012;
        this.dust.position.y = Math.sin(now * 0.15) * 0.08;
      }

      this.renderer.render(this.scene, this.camera);
    },

    /* ==================================================================== */
    dispose: function () {
      var self = this;
      for (var i = 0; i < this._eventCleanup.length; i++) {
        try { this._eventCleanup[i](); } catch (e) {}
      }
      this._eventCleanup = [];

      if (this._ro) {
        try { this._ro.disconnect(); } catch (e) {}
        this._ro = null;
      }

      this.ballViews.forEach(function (v) { self.disposeBallView(v); });
      this.ballViews.clear();

      var disposedGeo = new Set();
      var disposedMat = new Set();
      var disposedTex = new Set();

      function disposeTexture(t) {
        if (!t || disposedTex.has(t)) return;
        disposedTex.add(t);
        try { t.dispose(); } catch (e) {}
      }

      function disposeMaterial(m) {
        if (!m || disposedMat.has(m)) return;
        disposedMat.add(m);
        var keys = ['map', 'bumpMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'alphaMap', 'envMap'];
        for (var k = 0; k < keys.length; k++) disposeTexture(m[keys[k]]);
        try { m.dispose(); } catch (e) {}
      }

      this.scene.traverse(function (o) {
        if (o.geometry && !disposedGeo.has(o.geometry)) {
          disposedGeo.add(o.geometry);
          try { o.geometry.dispose(); } catch (e) {}
        }
        if (o.material) {
          if (Array.isArray(o.material)) {
            for (var m = 0; m < o.material.length; m++) disposeMaterial(o.material[m]);
          } else {
            disposeMaterial(o.material);
          }
        }
      });

      disposeTexture(this.envTex);
      disposeTexture(this.brandTex);
      disposeTexture(this.hazardTex);
      disposeTexture(this.warnTex);
      disposeTexture(this.floorTex);
      disposeTexture(this.backdropTex);
      disposeTexture(this.glowTex);
      disposeTexture(this.shadowTex);
      disposeTexture(this.bumpTex);
      disposeTexture(this.plaqueTex);
      disposeTexture(this.glassStreakTex);
      for (var s = 0; s < (this.splatTextures || []).length; s++) {
        disposeTexture(this.splatTextures[s]);
      }

      var shared = this.faceGeos ? this.faceGeos.slice() : [this.ballGeo, this.shadowGeo, this.woundCapGeo];
      for (var g = 0; g < shared.length; g++) {
        if (shared[g] && !disposedGeo.has(shared[g])) {
          disposedGeo.add(shared[g]);
          try { shared[g].dispose(); } catch (e) {}
        }
      }
      if (this.faceMats) {
        for (var fm in this.faceMats) {
          if (Object.prototype.hasOwnProperty.call(this.faceMats, fm)) {
            disposeMaterial(this.faceMats[fm]);
          }
        }
      }

      if (this.envRT) {
        try { this.envRT.dispose(); } catch (e) {}
        this.envRT = null;
      }

      if (this.renderer) {
        try { this.renderer.renderLists.dispose(); } catch (e) {}
        try { this.renderer.dispose(); } catch (e) {}
        var dom = this.renderer.domElement;
        if (dom && dom.parentNode) dom.parentNode.removeChild(dom);
        try { this.renderer.forceContextLoss(); } catch (e) {}
        this.renderer = null;
      }
    }
  };

  BHP.Game3D = Game3D;
})();
