/* =====================================================================
 * 渲染层：three.js 2.5D 俯视角伪 3D
 * 只负责「把 View 画出来」，不含任何游戏规则。
 * ===================================================================== */
(function () {
  'use strict';
  var DP = window.DP;
  var CFG = DP.CFG;
  var U = DP.U;
  var THREE = window.THREE;

  var TILT = 54 * Math.PI / 180;      // 相机俯角
  var FOV = 40;
  var UP_AXIS = new THREE.Vector3(0, 1, 0);

  /* ---------------------------- 共享资源缓存 ---------------------------- */
  var geoCache = new Map();
  var matCache = new Map();

  function geo(key, factory) {
    var g = geoCache.get(key);
    if (!g) { g = factory(); geoCache.set(key, g); }
    return g;
  }
  function lambert(color, opts) {
    opts = opts || {};
    var key = 'L' + color + '_' + (opts.opacity || 1) + '_' + (opts.emissive || 0) + '_' + (opts.transparent ? 1 : 0);
    var m = matCache.get(key);
    if (!m) {
      m = new THREE.MeshLambertMaterial({
        color: color,
        emissive: opts.emissive || 0x000000,
        emissiveIntensity: opts.emissiveIntensity == null ? 1 : opts.emissiveIntensity,
        transparent: !!opts.transparent,
        opacity: opts.opacity == null ? 1 : opts.opacity,
        flatShading: opts.flat !== false,
        depthWrite: opts.depthWrite == null ? true : opts.depthWrite,
      });
      matCache.set(key, m);
    }
    return m;
  }
  function basic(color, opacity, blending) {
    var key = 'B' + color + '_' + opacity + '_' + (blending || 0);
    var m = matCache.get(key);
    if (!m) {
      m = new THREE.MeshBasicMaterial({
        color: color,
        transparent: true,
        opacity: opacity == null ? 1 : opacity,
        blending: blending === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthWrite: false,
      });
      matCache.set(key, m);
    }
    return m;
  }

  /* ================================ 主类 ================================ */
  function Renderer(canvas) {
    var self = this;
    this.canvas = canvas;
    this.insetTop = 0;
    this.insetBottom = 0;
    this.time = 0;
    this.shakeAmp = 0;
    this.shakeT = 0;

    this.renderer = new THREE.WebGLRenderer({
      canvas: canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    var isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints || 0) > 1;
    this.isMobile = isMobile;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 1.6 : 2));
    this.followX = 0;
    this.followZ = 0;
    this.hasFollow = false;
    this.renderer.setClearColor(0x05080f, 1);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x05080f, 72, 155);

    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.5, 260);

    this._buildLights();
    this._buildArena();
    this._buildCore();

    this.enemyNodes = new Map();
    this.playerNodes = new Map();
    this.turretNodes = new Map();
    this.batteryNodes = new Map();
    this.enemyPool = Object.create(null);

    this.beams = [];
    this.rings = [];
    this.effects = [];
    this.shellMeshes = [];
    this.eprojMeshes = [];

    this.ghost = this._buildGhost();
    this.aimLine = this._buildAimLine();

    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this._v3 = new THREE.Vector3();
    this._q = new THREE.Quaternion();

    this.resize();
  }

  /* ------------------------------ 灯光 ------------------------------ */
  Renderer.prototype._buildLights = function () {
    var hemi = new THREE.HemisphereLight(0x9fd0ff, 0x132234, 1.6);
    this.scene.add(hemi);

    var dir = new THREE.DirectionalLight(0xe6f2ff, 2.1);
    dir.position.set(18, 34, 20);
    this.scene.add(dir);

    var fill = new THREE.DirectionalLight(0x3366ff, 0.55);
    fill.position.set(-22, 14, -18);
    this.scene.add(fill);

    this.coreLight = new THREE.PointLight(0x38f0ff, 42, 34, 2);
    this.coreLight.position.set(0, 4.2, 0);
    this.scene.add(this.coreLight);
  };

  /* ------------------------------ 场地 ------------------------------ */
  Renderer.prototype._buildArena = function () {
    var R = CFG.ARENA_R;

    // 外面的大地面（压暗）
    var outer = new THREE.Mesh(
      geo('outer', function () { return new THREE.PlaneGeometry(220, 220); }),
      new THREE.MeshLambertMaterial({ color: 0x060a12, flatShading: true })
    );
    outer.rotation.x = -Math.PI / 2;
    outer.position.y = -0.35;
    this.scene.add(outer);

    // 圆形平台
    var tex = U.gridTexture(THREE, 1024, 24);
    tex.repeat.set(6, 6);
    var discGeo = geo('disc', function () { return new THREE.CircleGeometry(R + 1.2, 96); });
    var disc = new THREE.Mesh(discGeo, new THREE.MeshLambertMaterial({ map: tex, color: 0xffffff }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0;
    this.scene.add(disc);

    // 平台厚度（侧面）
    var side = new THREE.Mesh(
      geo('discside', function () { return new THREE.CylinderGeometry(R + 1.2, R + 1.2, 0.7, 96, 1, true); }),
      new THREE.MeshLambertMaterial({ color: 0x0c1a2c, side: THREE.DoubleSide, emissive: 0x081422 })
    );
    side.position.y = -0.35;
    this.scene.add(side);

    // 边缘发光环
    var ringGeo = geo('rim', function () { return new THREE.RingGeometry(R + 0.5, R + 1.2, 120); });
    var rim = new THREE.Mesh(ringGeo, basic(0x38f0ff, 0.55, 'add'));
    rim.rotation.x = -Math.PI / 2;
    rim.position.y = 0.02;
    this.scene.add(rim);
    this.rim = rim;

    // 可建造范围虚线环
    var buildRing = new THREE.Mesh(
      geo('buildring', function () { return new THREE.RingGeometry(CFG.TURRET_BUILD_RADIUS - 0.12, CFG.TURRET_BUILD_RADIUS + 0.12, 120); }),
      basic(0x2f7dff, 0.18, 'add')
    );
    buildRing.rotation.x = -Math.PI / 2;
    buildRing.position.y = 0.015;
    this.scene.add(buildRing);

    // 核心地面的辉光
    var glow = new THREE.Mesh(
      geo('coreglow', function () { return new THREE.PlaneGeometry(26, 26); }),
      new THREE.MeshBasicMaterial({
        map: U.glowTexture(THREE), color: 0x2fd8ff, transparent: true,
        opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.03;
    this.scene.add(glow);
    this.coreGlow = glow;
  };

  /* ------------------------------ 核心 ------------------------------ */
  Renderer.prototype._buildCore = function () {
    var g = (this.coreGroup = new THREE.Group());

    var base = new THREE.Mesh(
      geo('corebase', function () { return new THREE.CylinderGeometry(4.1, 4.7, 0.6, 12); }),
      lambert(0x24405c, { emissive: 0x0c2438 })
    );
    base.position.y = 0.3;
    g.add(base);

    var baseRing = new THREE.Mesh(
      geo('corebasering', function () { return new THREE.TorusGeometry(4.15, 0.09, 6, 40); }),
      basic(0x38f0ff, 0.95, 'add')
    );
    baseRing.rotation.x = Math.PI / 2;
    baseRing.position.y = 0.62;
    g.add(baseRing);

    var pillar = new THREE.Mesh(
      geo('pillar', function () { return new THREE.CylinderGeometry(1.4, 2.5, 2.4, 8); }),
      lambert(0x2c4a6e, { emissive: 0x103048 })
    );
    pillar.position.y = 1.7;
    g.add(pillar);

    // 水晶
    var crystal = new THREE.Mesh(
      geo('crystal', function () { return new THREE.OctahedronGeometry(1.85, 0); }),
      new THREE.MeshLambertMaterial({
        color: 0x8df2ff, emissive: 0x3fe4ff, emissiveIntensity: 1.7,
        flatShading: true, transparent: true, opacity: 0.96,
      })
    );
    crystal.position.y = 3.9;
    crystal.scale.set(1, 1.55, 1);
    g.add(crystal);
    this.crystal = crystal;

    var innerGlow = new THREE.Mesh(
      geo('innerglow', function () { return new THREE.SphereGeometry(1.25, 16, 12); }),
      basic(0xa8f4ff, 0.5, 'add')
    );
    innerGlow.position.y = 3.9;
    g.add(innerGlow);
    this.innerGlow = innerGlow;

    // 两个旋转环
    var ringA = new THREE.Mesh(
      geo('coreRingA', function () { return new THREE.TorusGeometry(2.5, 0.07, 6, 48); }),
      basic(0x5cd8ff, 0.8, 'add')
    );
    ringA.position.y = 3.9;
    ringA.rotation.x = Math.PI / 2.4;
    g.add(ringA);
    this.coreRingA = ringA;

    var ringB = new THREE.Mesh(
      geo('coreRingB', function () { return new THREE.TorusGeometry(3.2, 0.05, 6, 48); }),
      basic(0x9be6ff, 0.55, 'add')
    );
    ringB.position.y = 3.9;
    ringB.rotation.x = Math.PI / 2 - 0.5;
    g.add(ringB);
    this.coreRingB = ringB;

    // 护盾球
    var shieldR = CFG.CORE_RADIUS + 1.75;
    var shield = new THREE.Mesh(
      geo('shield', function () { return new THREE.SphereGeometry(shieldR, 32, 20); }),
      new THREE.MeshBasicMaterial({
        color: 0x38f0ff, transparent: true, opacity: 0.07,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      })
    );
    shield.position.y = 2.5;
    g.add(shield);
    this.shield = shield;

    var shieldWire = new THREE.Mesh(
      geo('shieldwire', function () { return new THREE.IcosahedronGeometry(shieldR + 0.04, 1); }),
      new THREE.MeshBasicMaterial({
        color: 0x6fe9ff, transparent: true, opacity: 0.12, wireframe: true,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    shieldWire.position.y = 2.5;
    g.add(shieldWire);
    this.shieldWire = shieldWire;

    // 护盾受击时的环
    var shieldRing = new THREE.Mesh(
      geo('shieldring', function () { return new THREE.TorusGeometry(shieldR + 0.1, 0.06, 5, 48); }),
      basic(0x9ff0ff, 0.35, 'add')
    );
    shieldRing.rotation.x = Math.PI / 2;
    shieldRing.position.y = 2.5;
    g.add(shieldRing);
    this.shieldRing = shieldRing;

    // 直冲云霄的定位光柱：跟随视角下远远也能看到核心
    var beam = new THREE.Mesh(
      geo('corepillar', function () { return new THREE.CylinderGeometry(0.28, 1.25, 26, 10, 1, true); }),
      new THREE.MeshBasicMaterial({
        color: 0x38f0ff, transparent: true, opacity: 0.045,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      })
    );
    beam.position.y = 12.5;
    g.add(beam);
    this.corePillar = beam;

    this.scene.add(g);
  };

  /* ------------------------------ 幽灵预览 ------------------------------ */
  Renderer.prototype._buildGhost = function () {
    var g = new THREE.Group();
    var ring = new THREE.Mesh(
      geo('ghostring', function () { return new THREE.RingGeometry(1.25, 1.6, 32); }),
      basic(0x5effa8, 0.85, 'add')
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    g.add(ring);

    var body = new THREE.Mesh(
      geo('ghostbody', function () { return new THREE.CylinderGeometry(0.6, 0.85, 1.0, 8); }),
      basic(0x5effa8, 0.35, 'add')
    );
    body.position.y = 0.5;
    g.add(body);

    var disc = new THREE.Mesh(
      geo('ghostdisc', function () { return new THREE.CircleGeometry(CFG.TURRET_MIN_DIST / 2, 32); }),
      new THREE.MeshBasicMaterial({ color: 0x5effa8, transparent: true, opacity: 0.08, depthWrite: false })
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.04;
    g.add(disc);
    g.visible = false;
    this.scene.add(g);
    return { group: g, ring: ring, body: body, disc: disc };
  };

  Renderer.prototype._buildAimLine = function () {
    var m = new THREE.Mesh(
      geo('aimline', function () { return new THREE.PlaneGeometry(1, 1); }),
      basic(0xffffff, 0.16, 'add')
    );
    m.rotation.x = -Math.PI / 2;
    m.visible = false;
    m.position.y = 0.05;
    this.scene.add(m);
    return m;
  };

  /* ------------------------------ 相机 ------------------------------ */
  Renderer.prototype.resize = function () {
    var w = this.canvas.clientWidth || window.innerWidth;
    var h = this.canvas.clientHeight || window.innerHeight;
    if (w === 0 || h === 0) return;
    this.width = w;
    this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;

    // 可用区域 = 整屏减去顶部 / 底部 UI，避免场地被炮台栏遮住
    var availH = Math.max(140, h - this.insetTop - this.insetBottom);
    var vScale = availH / h;

    // 跟随视角：固定「视野半径」，不再试图把整张地图塞进屏幕
    var viewR = this.isMobile ? CFG.CAM_VIEW_R_MOBILE : CFG.CAM_VIEW_R;
    var halfH = viewR * Math.sin(TILT);
    var halfW = viewR;
    var tanH = Math.tan((FOV * Math.PI / 180) / 2);
    var distH = halfH / (tanH * vScale);
    var distW = halfW / (tanH * this.camera.aspect);
    var dist = Math.max(distH, distW);

    var dir = new THREE.Vector3(0, Math.sin(TILT), Math.cos(TILT)).normalize();
    this.camDir = dir;
    this.camDist = dist;
    this._placeCamera(0, 0);

    var shift = Math.round((this.insetBottom - this.insetTop) * 0.5);
    if (shift !== 0) this.camera.setViewOffset(w, h, 0, shift, w, h);
    else this.camera.clearViewOffset();

    this.camera.updateProjectionMatrix();
  };

  Renderer.prototype._placeCamera = function (sx, sz) {
    var tx = this.followX + (sx || 0);
    var tz = this.followZ + (sz || 0);
    var ty = 1.4;
    this.camera.position.set(
      tx + this.camDir.x * this.camDist,
      ty + this.camDir.y * this.camDist,
      tz + this.camDir.z * this.camDist
    );
    this.camera.lookAt(tx, ty, tz);
  };

  /** 平滑跟随目标（世界坐标） */
  Renderer.prototype.setFollow = function (tx, tz, dt) {
    var maxR = CFG.ARENA_R + 6;
    var r = Math.sqrt(tx * tx + tz * tz);
    if (r > maxR) { tx = tx / r * maxR; tz = tz / r * maxR; }
    if (!this.hasFollow) {
      this.followX = tx; this.followZ = tz; this.hasFollow = true;
      this._placeCamera(0, 0);
      return;
    }
    var dx = tx - this.followX, dz = tz - this.followZ;
    if (dx * dx + dz * dz > 1600) {
      this.followX = tx; this.followZ = tz;
    } else {
      var k = 1 - Math.exp(-(CFG.CAM_SMOOTH || 7) * Math.min(dt, 0.1));
      this.followX += dx * k;
      this.followZ += dz * k;
    }
    if (!this.shakeAmp) this._placeCamera(0, 0);
  };

  Renderer.prototype.setInsets = function (top, bottom) {
    if (this.insetTop === top && this.insetBottom === bottom) return;
    this.insetTop = top;
    this.insetBottom = bottom;
    this.resize();
  };

  Renderer.prototype.shake = function (amp) {
    this.shakeAmp = Math.min(0.9, this.shakeAmp + amp);
  };

  /* --------------------------- 屏幕坐标转换 --------------------------- */
  Renderer.prototype.screenToGround = function (clientX, clientY) {
    var rect = this.canvas.getBoundingClientRect();
    var nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    var ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    var out = new THREE.Vector3();
    var hit = this.raycaster.ray.intersectPlane(this.groundPlane, out);
    if (!hit) return null;
    return { x: out.x, z: out.z };
  };

  Renderer.prototype.worldToScreen = function (x, y, z) {
    this._v3.set(x, y, z).project(this.camera);
    var rect = this.canvas.getBoundingClientRect();
    return {
      x: (this._v3.x * 0.5 + 0.5) * rect.width + rect.left,
      y: (-this._v3.y * 0.5 + 0.5) * rect.height + rect.top,
      visible: this._v3.z < 1,
    };
  };

  /* ------------------------------ 敌人建模 ------------------------------ */
  var ENEMY_BUILD = {
    crawler: function (g, def) {
      var body = new THREE.Mesh(
        geo('cr_body', function () { return new THREE.BoxGeometry(1.35, 0.62, 1.7); }),
        lambert(def.color, { emissive: 0x1c4a2e })
      );
      body.position.y = 0.5;
      g.add(body);
      var head = new THREE.Mesh(
        geo('cr_head', function () { return new THREE.ConeGeometry(0.5, 0.9, 4); }),
        lambert(0x9dffc4, { emissive: 0x2f7a4f })
      );
      head.rotation.x = Math.PI / 2;
      head.position.set(0, 0.6, 1.05);
      g.add(head);
      for (var s = -1; s <= 1; s += 2) {
        var leg = new THREE.Mesh(
          geo('cr_leg', function () { return new THREE.BoxGeometry(0.18, 0.45, 1.0); }),
          lambert(0x1e6b45, { emissive: 0x0d2c1c })
        );
        leg.position.set(s * 0.78, 0.32, 0);
        g.add(leg);
      }
      return 0.95;
    },
    runner: function (g, def) {
      var body = new THREE.Mesh(
        geo('rn_body', function () { return new THREE.ConeGeometry(0.52, 1.9, 6); }),
        lambert(def.color, { emissive: 0x5a4a10 })
      );
      body.rotation.x = Math.PI / 2;
      body.position.y = 0.55;
      g.add(body);
      var fin = new THREE.Mesh(
        geo('rn_fin', function () { return new THREE.BoxGeometry(0.1, 0.7, 0.9); }),
        lambert(0xfff3b0, { emissive: 0x6a5a12 })
      );
      fin.position.set(0, 0.95, -0.35);
      g.add(fin);
      return 0.8;
    },
    spitter: function (g, def) {
      var body = new THREE.Mesh(
        geo('sp_body', function () { return new THREE.SphereGeometry(0.92, 10, 8); }),
        lambert(def.color, { emissive: 0x33205a })
      );
      body.position.y = 0.85;
      body.scale.set(1, 0.85, 1);
      g.add(body);
      var sac = new THREE.Mesh(
        geo('sp_sac', function () { return new THREE.SphereGeometry(0.55, 8, 6); }),
        lambert(0xe0bcff, { emissive: 0x6b3fb0 })
      );
      sac.position.set(0, 1.5, -0.15);
      g.add(sac);
      var mouth = new THREE.Mesh(
        geo('sp_mouth', function () { return new THREE.CylinderGeometry(0.22, 0.32, 0.5, 6); }),
        lambert(0x2a1442, { emissive: 0x140a20 })
      );
      mouth.rotation.x = Math.PI / 2;
      mouth.position.set(0, 0.8, 0.85);
      g.add(mouth);
      return 0.9;
    },
    bomber: function (g, def) {
      var body = new THREE.Mesh(
        geo('bm_body', function () { return new THREE.IcosahedronGeometry(0.95, 0); }),
        lambert(def.color, { emissive: 0x7a2c08 })
      );
      body.position.y = 0.85;
      g.add(body);
      var core = new THREE.Mesh(
        geo('bm_core', function () { return new THREE.SphereGeometry(0.42, 8, 6); }),
        basic(0xffd08a, 0.95, 'add')
      );
      core.position.y = 0.85;
      g.add(core);
      g.userData.pulse = core;
      for (var i = 0; i < 4; i++) {
        var a = (i / 4) * Math.PI * 2;
        var spike = new THREE.Mesh(
          geo('bm_spike', function () { return new THREE.ConeGeometry(0.16, 0.6, 4); }),
          lambert(0x8a3a12, { emissive: 0x3a1605 })
        );
        spike.position.set(Math.cos(a) * 0.8, 0.85, Math.sin(a) * 0.8);
        spike.rotation.z = Math.PI / 2;
        spike.rotation.y = -a;
        g.add(spike);
      }
      return 1.0;
    },
    brute: function (g, def) {
      var body = new THREE.Mesh(
        geo('br_body', function () { return new THREE.BoxGeometry(2.3, 1.5, 2.5); }),
        lambert(def.color, { emissive: 0x3a0f0f })
      );
      body.position.y = 1.05;
      g.add(body);
      var plate = new THREE.Mesh(
        geo('br_plate', function () { return new THREE.BoxGeometry(2.5, 0.35, 1.1); }),
        lambert(0x6a2020, { emissive: 0x2a0808 })
      );
      plate.position.y = 1.85;
      g.add(plate);
      for (var s = -1; s <= 1; s += 2) {
        var horn = new THREE.Mesh(
          geo('br_horn', function () { return new THREE.ConeGeometry(0.28, 0.95, 5); }),
          lambert(0xffc8a0, { emissive: 0x6a3a20 })
        );
        horn.position.set(s * 0.75, 1.7, 1.35);
        horn.rotation.x = 0.5;
        g.add(horn);
      }
      return 1.5;
    },
    titan: function (g, def) {
      var body = new THREE.Mesh(
        geo('tt_body', function () { return new THREE.CylinderGeometry(2.1, 2.7, 3.2, 6); }),
        lambert(def.color, { emissive: 0x4a0a1e })
      );
      body.position.y = 2.0;
      g.add(body);
      var head = new THREE.Mesh(
        geo('tt_head', function () { return new THREE.ConeGeometry(1.3, 1.7, 6); }),
        lambert(0xff7a9c, { emissive: 0x6a1028 })
      );
      head.position.y = 4.1;
      g.add(head);
      var eye = new THREE.Mesh(
        geo('tt_eye', function () { return new THREE.SphereGeometry(0.45, 8, 6); }),
        basic(0xffe0e8, 0.95, 'add')
      );
      eye.position.set(0, 3.6, 1.9);
      g.add(eye);
      for (var i = 0; i < 3; i++) {
        var a = (i / 3) * Math.PI * 2;
        var spike = new THREE.Mesh(
          geo('tt_spike', function () { return new THREE.ConeGeometry(0.38, 1.6, 5); }),
          lambert(0x8a1b36, { emissive: 0x3a0714 })
        );
        spike.position.set(Math.cos(a) * 2.3, 2.4, Math.sin(a) * 2.3);
        spike.rotation.z = Math.PI / 2;
        spike.rotation.y = -a;
        g.add(spike);
      }
      return 2.6;
    },
  };

  Renderer.prototype._makeEnemy = function (k) {
    var pool = this.enemyPool[k] || (this.enemyPool[k] = []);
    if (pool.length) {
      var n = pool.pop();
      n.group.visible = true;
      return n;
    }
    var def = DP.ENEMIES[k];
    var group = new THREE.Group();
    var height = (ENEMY_BUILD[def.key] || ENEMY_BUILD.crawler)(group, def);

    // 地面光圈
    var ring = new THREE.Mesh(
      geo('enemrying', function () { return new THREE.RingGeometry(0.9, 1.25, 20); }),
      basic(def.color, 0.32, 'add')
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    ring.scale.setScalar(def.r * 1.15);
    group.add(ring);

    // 假阴影
    var shadow = new THREE.Mesh(
      geo('blob', function () { return new THREE.PlaneGeometry(1, 1); }),
      new THREE.MeshBasicMaterial({
        map: U.blobShadowTexture(THREE), transparent: true, opacity: 0.5, depthWrite: false,
      })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.03;
    shadow.scale.setScalar(def.r * 2.9);
    group.add(shadow);

    // 血条
    var bar = new THREE.Group();
    var bg = new THREE.Mesh(
      geo('hpbg', function () { return new THREE.PlaneGeometry(1.5, 0.16); }),
      new THREE.MeshBasicMaterial({ color: 0x120a10, transparent: true, opacity: 0.75, depthWrite: false })
    );
    bar.add(bg);
    var fill = new THREE.Mesh(
      geo('hpfill', function () { return new THREE.PlaneGeometry(1.46, 0.11); }),
      new THREE.MeshBasicMaterial({ color: 0x6ee7a0, transparent: true, opacity: 0.95, depthWrite: false })
    );
    fill.position.z = 0.01;
    bar.add(fill);
    bar.position.y = height * def.r * 1.35 + 0.7;
    bar.visible = false;
    group.add(bar);

    this.scene.add(group);
    return { group: group, ring: ring, bar: bar, fill: fill, height: height, def: def };
  };

  /* ------------------------------ 炮台建模 ------------------------------ */
  var TURRET_BUILD = {
    mg: function (head, def) {
      var barrel = new THREE.Mesh(
        geo('t_mg_barrel', function () { return new THREE.CylinderGeometry(0.13, 0.16, 1.18, 8); }),
        lambert(0x9fc4e8, { emissive: 0x224466 })
      );
      barrel.rotation.z = Math.PI / 2;
      barrel.position.set(0.45, 0.98, 0);
      head.add(barrel);
      var box = new THREE.Mesh(
        geo('t_mg_box', function () { return new THREE.BoxGeometry(0.55, 0.38, 0.5); }),
        lambert(0x2b4a6e, { emissive: 0x102a44 })
      );
      box.position.y = 0.98;
      head.add(box);
    },
    cannon: function (head, def) {
      var barrel = new THREE.Mesh(
        geo('t_cn_barrel', function () { return new THREE.CylinderGeometry(0.3, 0.36, 1.3, 10); }),
        lambert(0xffc98c, { emissive: 0x6b3a10 })
      );
      barrel.rotation.z = Math.PI / 2;
      barrel.position.set(0.5, 1.0, 0);
      head.add(barrel);
      var turret = new THREE.Mesh(
        geo('t_cn_body', function () { return new THREE.SphereGeometry(0.55, 10, 8); }),
        lambert(0x3b2f22, { emissive: 0x241a10 })
      );
      turret.position.y = 0.98;
      head.add(turret);
    },
    laser: function (head, def) {
      var tower = new THREE.Mesh(
        geo('t_ls_tower', function () { return new THREE.CylinderGeometry(0.26, 0.42, 0.9, 8); }),
        lambert(0x3a2a4a, { emissive: 0x241030 })
      );
      tower.position.y = 0.95;
      head.add(tower);
      var crys = new THREE.Mesh(
        geo('t_ls_crys', function () { return new THREE.OctahedronGeometry(0.34, 0); }),
        new THREE.MeshLambertMaterial({ color: 0xffb0f4, emissive: 0xff5ce0, emissiveIntensity: 1.5, flatShading: true })
      );
      crys.position.set(0.55, 1.2, 0);
      crys.scale.set(1.5, 1, 1);
      head.add(crys);
      head.userData.glow = crys;
    },
    lightning: function (head, def) {
      var coil = new THREE.Mesh(
        geo('t_lt_coil', function () { return new THREE.TorusGeometry(0.38, 0.1, 6, 14); }),
        lambert(0xa89aff, { emissive: 0x5a3ad0 })
      );
      coil.rotation.x = Math.PI / 2;
      coil.position.y = 0.9;
      head.add(coil);
      var sphere = new THREE.Mesh(
        geo('t_lt_ball', function () { return new THREE.SphereGeometry(0.34, 10, 8); }),
        basic(0xcfc0ff, 0.95, 'add')
      );
      sphere.position.set(0.3, 1.25, 0);
      head.add(sphere);
      head.userData.glow = sphere;
    },
    repulse: function (head, def) {
      var dish = new THREE.Mesh(
        geo('t_rp_dish', function () { return new THREE.ConeGeometry(0.62, 0.55, 12, 1, true); }),
        new THREE.MeshLambertMaterial({ color: 0x2a5a4a, emissive: 0x1a5a44, side: THREE.DoubleSide, flatShading: true })
      );
      dish.rotation.z = -Math.PI / 2;
      dish.position.set(0.3, 1.05, 0);
      head.add(dish);
      var orb = new THREE.Mesh(
        geo('t_rp_orb', function () { return new THREE.SphereGeometry(0.2, 8, 6); }),
        basic(0x9dffe0, 0.95, 'add')
      );
      orb.position.set(0.42, 1.05, 0);
      head.add(orb);
      head.userData.glow = orb;
    },
  };

  var TURRET_SCALE = 1.32;
  Renderer.prototype._makeTurret = function (k) {
    var def = DP.TURRETS[k];
    var group = new THREE.Group();
    group.scale.setScalar(TURRET_SCALE);

    var base = new THREE.Mesh(
      geo('t_base', function () { return new THREE.CylinderGeometry(0.85, 1.05, 0.5, 8); }),
      lambert(0x24384f, { emissive: 0x0c1b2a })
    );
    base.position.y = 0.25;
    group.add(base);

    var trim = new THREE.Mesh(
      geo('t_trim', function () { return new THREE.TorusGeometry(0.75, 0.06, 5, 16); }),
      basic(def.color, 0.7, 'add')
    );
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 0.52;
    group.add(trim);

    var shadow = new THREE.Mesh(
      geo('blob', function () { return new THREE.PlaneGeometry(1, 1); }),
      new THREE.MeshBasicMaterial({ map: U.blobShadowTexture(THREE), transparent: true, opacity: 0.55, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.035;
    shadow.scale.setScalar(2.7);
    group.add(shadow);

    var head = new THREE.Group();
    head.position.y = 0.5;
    (TURRET_BUILD[def.key] || TURRET_BUILD.mg)(head, def);
    group.add(head);

    var hpBar = new THREE.Group();
    var bg = new THREE.Mesh(
      geo('hpbg2', function () { return new THREE.PlaneGeometry(1.3, 0.14); }),
      new THREE.MeshBasicMaterial({ color: 0x120a10, transparent: true, opacity: 0.7, depthWrite: false })
    );
    hpBar.add(bg);
    var fill = new THREE.Mesh(
      geo('hpfill2', function () { return new THREE.PlaneGeometry(1.26, 0.1); }),
      new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: 0.9, depthWrite: false })
    );
    fill.position.z = 0.01;
    hpBar.add(fill);
    hpBar.position.y = 2.1;
    hpBar.visible = false;
    group.add(hpBar);

    // 射程圈（选中时显示）
    var rangeRing = new THREE.Mesh(
      geo('trange', function () { return new THREE.RingGeometry(0.98, 1.0, 64); }),
      basic(def.color, 0.4, 'add')
    );
    rangeRing.rotation.x = -Math.PI / 2;
    rangeRing.position.y = 0.06;
    rangeRing.visible = false;
    rangeRing.scale.setScalar(def.range / TURRET_SCALE);
    group.add(rangeRing);

    this.scene.add(group);
    return { group: group, head: head, trim: trim, hpBar: hpBar, fill: fill, rangeRing: rangeRing, def: def };
  };

  /* ------------------------------ 玩家建模 ------------------------------ */
  Renderer.prototype._makePlayer = function (p) {
    var col = DP.PLAYER_COLORS[p.colorIdx % DP.PLAYER_COLORS.length];
    var group = new THREE.Group();
    group.scale.setScalar(1.62);

    // 地面光圈
    var ring = new THREE.Mesh(
      geo('pring', function () { return new THREE.RingGeometry(0.72, 1.1, 28); }),
      basic(col.hex, 0.85, 'add')
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.07;
    group.add(ring);

    var ring2 = new THREE.Mesh(
      geo('pring2', function () { return new THREE.RingGeometry(1.2, 1.28, 28); }),
      basic(col.hex, 0.3, 'add')
    );
    ring2.rotation.x = -Math.PI / 2;
    ring2.position.y = 0.06;
    group.add(ring2);

    var shadow = new THREE.Mesh(
      geo('blob', function () { return new THREE.PlaneGeometry(1, 1); }),
      new THREE.MeshBasicMaterial({ map: U.blobShadowTexture(THREE), transparent: true, opacity: 0.55, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    shadow.scale.setScalar(2.6);
    group.add(shadow);

    // 身体
    var body = new THREE.Mesh(
      geo('pbody', function () { return new THREE.CylinderGeometry(0.46, 0.62, 1.05, 10); }),
      lambert(col.hex, { emissive: 0x1b3244 })
    );
    body.position.y = 1.05;
    group.add(body);

    var chest = new THREE.Mesh(
      geo('pchest', function () { return new THREE.BoxGeometry(0.5, 0.24, 0.34); }),
      basic(col.hex, 0.95, 'add')
    );
    chest.position.set(0, 1.28, 0.3);
    group.add(chest);

    // 肩甲
    for (var s = -1; s <= 1; s += 2) {
      var pad = new THREE.Mesh(
        geo('ppad', function () { return new THREE.SphereGeometry(0.24, 8, 6); }),
        lambert(0x9fb6cc, { emissive: 0x1c2c3c })
      );
      pad.position.set(s * 0.5, 1.42, 0);
      group.add(pad);
    }

    // 头
    var head = new THREE.Mesh(
      geo('phead', function () { return new THREE.SphereGeometry(0.33, 12, 10); }),
      lambert(0xe8f6ff, { emissive: 0x2a4a66 })
    );
    head.position.y = 1.85;
    group.add(head);

    var visor = new THREE.Mesh(
      geo('pvisor', function () { return new THREE.BoxGeometry(0.44, 0.13, 0.12); }),
      basic(col.hex, 1, 'add')
    );
    visor.position.set(0, 1.88, 0.26);
    group.add(visor);

    // 枪
    var gun = new THREE.Mesh(
      geo('pgun', function () { return new THREE.BoxGeometry(0.24, 0.22, 1.15); }),
      lambert(0xa8c8e0, { emissive: 0x2f5570 })
    );
    gun.position.set(0.16, 1.05, 0.6);
    group.add(gun);

    var muzzle = new THREE.Mesh(
      geo('pmuzzle', function () { return new THREE.SphereGeometry(0.14, 8, 6); }),
      basic(0xffffff, 0.9, 'add')
    );
    muzzle.position.set(0.16, 1.05, 1.22);
    muzzle.visible = false;
    group.add(muzzle);

    // 本地玩家的光柱，方便在混战里找到自己
    var beacon = new THREE.Mesh(
      geo('pbeacon', function () { return new THREE.CylinderGeometry(0.1, 0.34, 3.4, 8, 1, true); }),
      new THREE.MeshBasicMaterial({
        color: col.hex, transparent: true, opacity: 0.3,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      })
    );
    beacon.position.y = 2.9;
    beacon.visible = false;
    group.add(beacon);

    this.scene.add(group);
    return {
      group: group, ring: ring, ring2: ring2, body: body, head: head,
      gun: gun, muzzle: muzzle, beacon: beacon, col: col, colorIdx: p.colorIdx,
    };
  };

  Renderer.prototype._makeBattery = function (b) {
    var group = new THREE.Group();
    var col = 0x6cf28a;

    var base = new THREE.Mesh(
      geo('bt_base', function () { return new THREE.CylinderGeometry(2.05, 2.35, 0.65, 6); }),
      lambert(0x1d3a2e, { emissive: 0x0d2419 })
    );
    base.position.y = 0.32;
    group.add(base);

    var cell = new THREE.Mesh(
      geo('bt_cell', function () { return new THREE.CylinderGeometry(1.45, 1.6, 1.7, 6); }),
      new THREE.MeshLambertMaterial({ color: 0x3adf7c, emissive: 0x1a7a44, emissiveIntensity: 1.2, flatShading: true })
    );
    cell.position.y = 1.5;
    group.add(cell);

    var top = new THREE.Mesh(
      geo('bt_top', function () { return new THREE.CylinderGeometry(0.9, 1.45, 0.5, 6); }),
      lambert(0x8affb8, { emissive: 0x2fa060 })
    );
    top.position.y = 2.6;
    group.add(top);

    var glow = new THREE.Mesh(
      geo('bt_glow', function () { return new THREE.SphereGeometry(0.55, 10, 8); }),
      basic(0xa8ffcc, 0.75, 'add')
    );
    glow.position.y = 3.0;
    group.add(glow);

    var tether = new THREE.Mesh(
      geo('bt_tether', function () { return new THREE.BoxGeometry(1, 0.1, 0.26); }),
      new THREE.MeshBasicMaterial({
        color: 0x6cf28a, transparent: true, opacity: 0.28,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    tether.position.y = 0.3;
    this.scene.add(tether);

    var shadow = new THREE.Mesh(
      geo('blob', function () { return new THREE.PlaneGeometry(1, 1); }),
      new THREE.MeshBasicMaterial({ map: U.blobShadowTexture(THREE), transparent: true, opacity: 0.55, depthWrite: false })
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.04;
    shadow.scale.setScalar(4.4);
    group.add(shadow);

    var hpBar = new THREE.Group();
    var bg = new THREE.Mesh(
      geo('hpbg3', function () { return new THREE.PlaneGeometry(3.2, 0.22); }),
      new THREE.MeshBasicMaterial({ color: 0x0a1410, transparent: true, opacity: 0.75, depthWrite: false })
    );
    hpBar.add(bg);
    var fill = new THREE.Mesh(
      geo('hpfill3', function () { return new THREE.PlaneGeometry(3.14, 0.15); }),
      new THREE.MeshBasicMaterial({ color: 0x6cf28a, transparent: true, opacity: 0.95, depthWrite: false })
    );
    fill.position.z = 0.01;
    hpBar.add(fill);
    hpBar.position.y = 3.9;
    group.add(hpBar);

    this.scene.add(group);
    return { group: group, cell: cell, glow: glow, tether: tether, hpBar: hpBar, fill: fill, col: col, dead: false };
  };

  /* ------------------------------ 特效池 ------------------------------ */
  Renderer.prototype._getBeam = function () {
    var b = this.beams.pop();
    if (b) { b.mesh.visible = true; return b; }
    var mesh = new THREE.Mesh(
      geo('unitbox', function () { return new THREE.BoxGeometry(1, 1, 1); }),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    this.scene.add(mesh);
    return { mesh: mesh };
  };

  Renderer.prototype._beam = function (x1, z1, x2, z2, width, color, dur, y) {
    var b = this._getBeam();
    var dx = x2 - x1, dz = z2 - z1;
    var len = Math.sqrt(dx * dx + dz * dz) || 0.001;
    b.mesh.material.color.setHex(color);
    b.mesh.material.opacity = 1;
    b.mesh.position.set((x1 + x2) / 2, y == null ? 1.3 : y, (z1 + z2) / 2);
    b.mesh.scale.set(len, width, width);
    b.mesh.rotation.set(0, Math.atan2(-dz, dx), 0);
    b.mesh.visible = true;
    this.effects.push({
      kind: 'beam', obj: b, t: 0, dur: dur || 0.12, width: width,
      update: function (e, p) {
        e.obj.mesh.material.opacity = 1 - p;
        e.obj.mesh.scale.y = e.width * (1 - p * 0.6);
        e.obj.mesh.scale.z = e.width * (1 - p * 0.6);
      },
      done: function (e) { e.obj.mesh.visible = false; this.beams.push(e.obj); }.bind(this),
    });
  };

  Renderer.prototype._getRing = function () {
    var r = this.rings.pop();
    if (r) { r.mesh.visible = true; return r; }
    var mesh = new THREE.Mesh(
      geo('ringunit', function () { return new THREE.RingGeometry(0.82, 1, 40); }),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
    );
    mesh.rotation.x = -Math.PI / 2;
    this.scene.add(mesh);
    return { mesh: mesh };
  };

  Renderer.prototype._ring = function (x, z, r0, r1, color, dur, y) {
    var o = this._getRing();
    o.mesh.material.color.setHex(color);
    o.mesh.material.opacity = 1;
    o.mesh.position.set(x, y == null ? 0.12 : y, z);
    o.mesh.scale.setScalar(r0);
    o.mesh.visible = true;
    this.effects.push({
      kind: 'ring', obj: o, t: 0, dur: dur || 0.5, r0: r0, r1: r1,
      update: function (e, p) {
        var s = e.r0 + (e.r1 - e.r0) * (1 - Math.pow(1 - p, 2));
        e.obj.mesh.scale.setScalar(s);
        e.obj.mesh.material.opacity = (1 - p) * 0.9;
      },
      done: function (e) { e.obj.mesh.visible = false; this.rings.push(e.obj); }.bind(this),
    });
  };

  Renderer.prototype._getFlash = function () {
    var f = this.flashes || (this.flashes = []);
    var o = f.pop();
    if (o) { o.mesh.visible = true; return o; }
    var mesh = new THREE.Mesh(
      geo('flashunit', function () { return new THREE.SphereGeometry(1, 10, 8); }),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    this.scene.add(mesh);
    return { mesh: mesh };
  };

  Renderer.prototype._flash = function (x, z, r, color, dur, y) {
    var o = this._getFlash();
    o.mesh.material.color.setHex(color);
    o.mesh.material.opacity = 1;
    o.mesh.position.set(x, y == null ? r * 0.8 : y, z);
    o.mesh.scale.setScalar(r);
    o.mesh.visible = true;
    this.effects.push({
      kind: 'flash', obj: o, t: 0, dur: dur || 0.35, r: r,
      update: function (e, p) {
        var s = e.r * (0.5 + p * 1.1);
        e.obj.mesh.scale.setScalar(s);
        e.obj.mesh.material.opacity = Math.max(0, 1 - p) * 0.85;
      },
      done: function (e) { e.obj.mesh.visible = false; (this.flashes || (this.flashes = [])).push(e.obj); }.bind(this),
    });
  };

  /* ------------------------------ 特效入口 ------------------------------ */
  Renderer.prototype.pushFx = function (list) {
    for (var i = 0; i < list.length; i++) this.handleFx(list[i]);
  };

  Renderer.prototype.handleFx = function (f) {
    if (!f) return;
    var c;
    switch (f.t) {
      case 'shot':
        this._beam(f.x1, f.z1, f.x2, f.z2, f.w || 0.16, f.color || 0xffffff, 0.09, 1.15);
        break;
      case 'laser':
        this._beam(f.x1, f.z1, f.x2, f.z2, 0.4, f.color, 0.18, 1.35);
        this._beam(f.x1, f.z1, f.x2, f.z2, 0.9, f.color, 0.14, 1.35);
        break;
      case 'chain': {
        var pts = f.pts || [];
        for (var i = 0; i + 1 < pts.length; i++) {
          this._jaggedBeam(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 0.16, f.color, 0.2);
        }
        if (pts.length) this._flash(pts[0][0], pts[0][1], 0.8, f.color, 0.2, 1.2);
        break;
      }
      case 'corebeam': {
        var p2 = f.pts || [];
        for (var j = 1; j < p2.length; j++) {
          this._jaggedBeam(0, 0, p2[j][0], p2[j][1], 0.22, 0x9ff0ff, 0.22);
        }
        break;
      }
      case 'hit':
        this._flash(f.x, f.z, 0.5, f.color || 0xffffff, 0.18, 1.1);
        break;
      case 'muzzle':
        this._flash(f.x, f.z, 0.7, f.color, 0.14, 1.1);
        break;
      case 'boom':
        c = f.color == null ? 0xffa040 : f.color;
        this._ring(f.x, f.z, f.r * 0.3, f.r * (f.big ? 1.7 : 1.35), c, f.big ? 0.6 : 0.42, 0.16);
        this._flash(f.x, f.z, f.r * (f.big ? 0.95 : 0.7), c, f.big ? 0.45 : 0.3, f.r * 0.5);
        if (f.big) this.shake(0.28);
        break;
      case 'pulse':
        this._ring(f.x, f.z, f.r * 0.15, f.r, f.color, 0.45, 0.13);
        this._ring(f.x, f.z, f.r * 0.1, f.r * 0.8, f.color, 0.3, 0.2);
        break;
      case 'slam':
        this._ring(f.x, f.z, 0.5, f.r, 0xff5577, 0.5, 0.14);
        this.shake(0.25);
        break;
      case 'spawn':
        this._ring(f.x, f.z, 0.2, 2.4, DP.ENEMIES[f.k] ? DP.ENEMIES[f.k].color : 0xffffff, 0.55, 0.1);
        break;
      case 'spit':
        this._flash(f.x, f.z, 0.6, 0xb07cff, 0.2, 1.0);
        break;
      case 'place':
        c = DP.TURRETS[f.k] ? DP.TURRETS[f.k].color : 0x8fe3ff;
        this._ring(f.x, f.z, 0.4, 3.0, c, 0.5, 0.12);
        this._flash(f.x, f.z, 0.9, c, 0.3, 0.8);
        break;
      case 'del':
        c = DP.TURRETS[f.k] ? DP.TURRETS[f.k].color : 0x8fe3ff;
        this._ring(f.x, f.z, 2.4, 0.3, 0xff5577, 0.35, 0.12);
        this._flash(f.x, f.z, 1.0, 0xff5577, 0.25, 0.8);
        break;
      case 'tbreak':
        c = DP.TURRETS[f.k] ? DP.TURRETS[f.k].color : 0xff8844;
        this._flash(f.x, f.z, 1.6, 0xff8844, 0.4, 0.8);
        this._ring(f.x, f.z, 0.3, 2.6, c, 0.5, 0.12);
        this.shake(0.12);
        break;
      case 'batteryback':
        this._ring(f.x, f.z, 3.6, 0.6, 0x6cf28a, 0.6, 0.12);
        this._flash(f.x, f.z, 2.2, 0x6cf28a, 0.5, 1.4);
        break;
      case 'bbreak':
        this._flash(f.x, f.z, 3.2, 0x6cf28a, 0.6, 1.2);
        this._ring(f.x, f.z, 0.4, 5.0, 0x6cf28a, 0.7, 0.12);
        this.shake(0.35);
        break;
      case 'shield':
        this.shieldWire.material.opacity = Math.min(0.8, this.shieldWire.material.opacity + 0.25);
        this._flash(f.x, f.z, 3.2, 0x8ff0ff, 0.22, 2.4 + (f.y || 0));
        this.shake(0.05);
        break;
      case 'corehit':
        this._flash(f.x, f.z, 1.4, 0xff6a6a, 0.25, 2.0);
        this.shake(0.1);
        break;
      case 'pdie':
        this._ring(f.x, f.z, 0.3, 2.2, 0xff5577, 0.6, 0.12);
        this._flash(f.x, f.z, 1.2, 0xff5577, 0.4, 1.0);
        break;
      case 'prespawn':
        this._ring(f.x, f.z, 2.4, 0.4, 0x8ff0ff, 0.45, 0.1);
        break;
      case 'join':
        this._ring(f.x, f.z, 2.6, 0.5, f.color || 0x8ff0ff, 0.5, 0.1);
        break;
      default:
        break;
    }
  };

  Renderer.prototype._jaggedBeam = function (x1, z1, x2, z2, w, color, dur) {
    var dx = x2 - x1, dz = z2 - z1;
    var len = Math.sqrt(dx * dx + dz * dz) || 0.001;
    var nx = -dz / len, nz = dx / len;
    var segs = 3;
    var px = x1, pz = z1;
    for (var i = 1; i <= segs; i++) {
      var t = i / segs;
      var jitter = i === segs ? 0 : (U.rand() - 0.5) * Math.min(1.6, len * 0.18);
      var cx = x1 + dx * t + nx * jitter;
      var cz = z1 + dz * t + nz * jitter;
      this._beam(px, pz, cx, cz, w, color, dur, 1.25);
      px = cx; pz = cz;
    }
  };

  /* ------------------------------ 每帧更新 ------------------------------ */
  Renderer.prototype.update = function (view, dt, localId, uiState) {
    this.time += dt;
    var i, n, v;

    /* --- 相机跟随本地玩家 --- */
    var lp = null;
    for (i = 0; i < view.players.length; i++) {
      if (view.players[i].id === localId) { lp = view.players[i]; break; }
    }
    if (lp && !lp.dead) {
      var lead = CFG.CAM_LEAD || 2.5;
      this.setFollow(lp.x + (lp.aimX || 0) * lead, lp.z + (lp.aimZ || 0) * lead, dt);
    } else if (!this.hasFollow) {
      this.setFollow(0, 0, dt);
    }

    /* --- 核心 --- */
    var c = view.core;
    this.crystal.rotation.y += dt * 0.9;
    this.crystal.position.y = 3.9 + Math.sin(this.time * 1.7) * 0.16;
    this.innerGlow.position.y = this.crystal.position.y;
    this.innerGlow.scale.setScalar(1 + Math.sin(this.time * 2.4) * 0.08);
    this.coreRingA.rotation.z += dt * 0.6;
    this.coreRingA.position.y = this.crystal.position.y;
    this.coreRingB.rotation.z -= dt * 0.45;
    this.coreRingB.position.y = this.crystal.position.y;
    this.coreLight.intensity = 34 + Math.sin(this.time * 3) * 6 + (c.flash > 0 ? 40 : 0);

    var sr = c.maxShield > 0 ? c.shield / c.maxShield : 0;
    var visible = sr > 0.001;
    this.shield.visible = visible;
    this.shieldWire.visible = visible;
    this.shieldRing.visible = visible;
    this.shield.material.opacity = 0.04 + sr * 0.11 + (c.shieldFlash > 0 ? 0.14 : 0);
    this.shieldWire.material.opacity = Math.max(0.05, 0.07 + sr * 0.12);
    var pulse = 1 + Math.sin(this.time * 2) * 0.012;
    this.shield.scale.setScalar(pulse * (c.shieldFlash > 0 ? 1.03 : 1));
    this.shieldWire.scale.setScalar(pulse);
    this.shieldWire.rotation.y += dt * 0.25;
    this.shieldRing.rotation.z += dt * 0.35;
    this.shieldRing.material.opacity = 0.18 + sr * 0.3 + (c.shieldFlash > 0 ? 0.5 : 0);
    this.shield.material.color.setHex(c.flash > 0 ? 0xff6a6a : 0x38f0ff);

    var coreHpRatio = c.hp / Math.max(1, c.maxHp);
    this.crystal.material.color.setHex(coreHpRatio < 0.35 ? 0xff5a7a : 0x6fe9ff);
    this.crystal.material.emissive.setHex(coreHpRatio < 0.35 ? 0xff2a4a : 0x2fd8ff);
    this.coreGlow.material.opacity = 0.32 + (c.flash > 0 ? 0.4 : 0) + sr * 0.15;
    if (this.corePillar) this.corePillar.material.opacity = 0.038 + Math.sin(this.time * 1.6) * 0.012 + (c.flash > 0 ? 0.1 : 0);
    this.rim.material.opacity = 0.4 + Math.sin(this.time * 1.4) * 0.08;

    var bq = this.camera.quaternion;

    /* --- 电池 --- */
    var seenB = {};
    for (i = 0; i < view.batteries.length; i++) {
      var b = view.batteries[i];
      seenB[b.id] = 1;
      var node = this.batteryNodes.get(b.id);
      if (!node) { node = this._makeBattery(b); this.batteryNodes.set(b.id, node); }
      node.group.position.set(b.x, 0, b.z);

      var alive = b.alive !== false;
      if (node.dead !== !alive) {
        node.dead = !alive;
        node.cell.material.color.setHex(alive ? 0x3adf7c : 0x3a4444);
        node.cell.material.emissive.setHex(alive ? 0x1a7a44 : 0x101818);
        node.glow.visible = alive;
        node.tether.visible = alive;
      }
      if (alive) {
        var bt = 1 + Math.sin(this.time * 2 + b.pulse) * 0.05;
        node.glow.scale.setScalar(bt);
        node.cell.scale.y = 1 + Math.sin(this.time * 1.6 + b.pulse) * 0.02;
        // 连到核心的能量束
        var dxc = -b.x, dzc = -b.z;
        var lenT = Math.sqrt(dxc * dxc + dzc * dzc);
        node.tether.position.set(b.x + dxc * 0.5, 0.42, b.z + dzc * 0.5);
        node.tether.scale.set(lenT, 1, 1);
        node.tether.rotation.y = Math.atan2(-dzc, dxc);
        node.tether.material.opacity = 0.16 + Math.sin(this.time * 3 + b.pulse) * 0.07;
      }
      node.hpBar.quaternion.copy(bq);
      var bhp = b.hp / Math.max(1, b.maxHp);
      node.hpBar.visible = alive && bhp < 0.999;
      node.fill.scale.x = Math.max(0.001, bhp);
      node.fill.position.x = -1.57 * (1 - bhp);
    }
    this.batteryNodes.forEach(function (node, id) {
      if (!seenB[id]) { node.group.visible = false; }
    });
    this._sweepStale(this.batteryNodes, seenB, 90);

    /* --- 炮台 --- */
    var seenT = {};
    for (i = 0; i < view.turrets.length; i++) {
      var t = view.turrets[i];
      seenT[t.id] = 1;
      var tn = this.turretNodes.get(t.id);
      if (!tn) { tn = this._makeTurret(t.k); this.turretNodes.set(t.id, tn); }
      tn.group.visible = true;
      var born = Math.min(1, (this.time - (t.born || 0) * 0 + 0.001) * 4);
      tn.group.position.set(t.x, 0, t.z);
      tn.head.rotation.y = -(t.aim || 0);
      if (tn.trim) tn.trim.scale.setScalar(1 + Math.sin(this.time * 3 + t.id) * 0.05);
      var thp = t.hp / Math.max(1, t.maxHp);
      tn.hpBar.quaternion.copy(bq);
      tn.hpBar.visible = thp < 0.999;
      tn.fill.scale.x = Math.max(0.001, thp);
      tn.fill.position.x = -0.63 * (1 - thp);
      // 选中时显示射程
      tn.rangeRing.visible = uiState && uiState.hoverTurretId === t.id;
      if (tn.head.userData.glow) {
        tn.head.userData.glow.position.y = (tn.head.userData.glow.position.y || 1.2) + Math.sin(this.time * 4 + t.id) * 0.0006;
      }
    }
    this.turretNodes.forEach(function (node, id) {
      if (!seenT[id]) {
        node.group.visible = false;
      }
    });
    this._sweepStale(this.turretNodes, seenT, 120);

    /* --- 玩家 --- */
    var seenP = {};
    for (i = 0; i < view.players.length; i++) {
      var p = view.players[i];
      seenP[p.id] = 1;
      var pn = this.playerNodes.get(p.id);
      if (!pn) { pn = this._makePlayer(p); this.playerNodes.set(p.id, pn); }
      pn.group.visible = !p.dead;
      if (p.dead) continue;
      pn.group.position.set(p.x, 0, p.z);
      if (p.tz != null) {
        // 客户端平滑后的位置已写在 x/z 上，这里只做朝向
      }
      var aimAng = Math.atan2(p.aimZ, p.aimX);
      pn.group.rotation.y = -aimAng + Math.PI / 2;
      pn.ring.material.opacity = 0.6 + Math.sin(this.time * 3 + (p.colorIdx || 0)) * 0.18;
      pn.ring2.material.opacity = 0.22 + Math.sin(this.time * 3 + 1.4) * 0.12;
      pn.ring2.scale.setScalar(1 + Math.sin(this.time * 2.2) * 0.06);
      pn.body.position.y = 1.05 + Math.abs(Math.sin(this.time * 7 + (p.colorIdx || 0))) * 0.05;
      pn.head.position.y = 1.85 + Math.abs(Math.sin(this.time * 7 + (p.colorIdx || 0))) * 0.05;
      pn.beacon.visible = p.id === localId;
      if (pn.beacon.visible) pn.beacon.material.opacity = 0.16 + Math.sin(this.time * 4) * 0.06;
    }
    this.playerNodes.forEach(function (node, id) {
      if (!seenP[id]) node.group.visible = false;
    });
    this._sweepStale(this.playerNodes, seenP, 200);

    /* --- 敌人 --- */
    var seenE = {};
    for (i = 0; i < view.enemies.length; i++) {
      var e = view.enemies[i];
      seenE[e.id] = 1;
      var en = this.enemyNodes.get(e.id);
      if (!en) {
        en = this._makeEnemy(e.k);
        en.phase = (e.id * 1.37) % 6.28;
        en.group.scale.setScalar(0.01);
        this.enemyNodes.set(e.id, en);
      }
      en.group.visible = true;
      en.group.position.set(e.x, 0, e.z);
      // 出生弹入
      var sc = en.group.scale.x;
      if (sc < 1) en.group.scale.setScalar(Math.min(1, sc + dt * 6));

      // 面向核心
      var fa = Math.atan2(-e.z, -e.x);
      en.group.rotation.y = -fa + Math.PI / 2;

      var bob = Math.sin(this.time * 6 + en.phase) * 0.06;
      en.group.position.y = bob;
      en.ring.scale.setScalar(en.def.r * 1.15 * (1 + Math.sin(this.time * 4 + en.phase) * 0.07));
      if (en.group.userData.pulse) {
        var pu = 0.8 + Math.sin(this.time * 9 + en.phase) * 0.35;
        en.group.userData.pulse.scale.setScalar(pu);
      }
      if (e.flash > 0) {
        en.group.position.x += (U.rand() - 0.5) * 0.06;
      }
      var hpr = e.hp / Math.max(1, e.maxHp);
      this._q.setFromAxisAngle(UP_AXIS, -en.group.rotation.y);
      en.bar.quaternion.copy(this._q).multiply(bq);
      en.bar.visible = hpr < 0.985;
      en.fill.scale.x = Math.max(0.001, hpr);
      en.fill.position.x = -0.73 * (1 - hpr);
      var hpc = hpr > 0.5 ? 0x8ef0a8 : hpr > 0.22 ? 0xffcc55 : 0xff5a5a;
      en.fill.material.color.setHex(hpc);
    }
    // 回收
    var toDel = [];
    this.enemyNodes.forEach(function (node, id) {
      if (!seenE[id]) toDel.push(id);
    });
    for (i = 0; i < toDel.length; i++) {
      var node2 = this.enemyNodes.get(toDel[i]);
      this.enemyNodes.delete(toDel[i]);
      node2.group.visible = false;
      node2.bar.visible = false;
      var key = node2.def.key;
      (this.enemyPool[key] || (this.enemyPool[key] = [])).push(node2);
    }

    /* --- 炮弹 / 敌弹 --- */
    this._syncSimple(this.shellMeshes, view.shells, 0.28, 0xffb86c, 1.1);
    this._syncSimple(this.eprojMeshes, view.eprojs, 0.26, 0xb07cff, 1.0);

    /* --- 幽灵预览 --- */
    this._updateGhost(view, localId, uiState);

    /* --- 相机抖动 --- */
    if (this.shakeAmp > 0.0005) {
      this.shakeT += dt;
      var sx = (Math.sin(this.shakeT * 61) + Math.sin(this.shakeT * 37)) * this.shakeAmp * 0.35;
      var sz = (Math.cos(this.shakeT * 53) + Math.cos(this.shakeT * 29)) * this.shakeAmp * 0.35;
      this._placeCamera(sx, sz);
      this.shakeAmp *= Math.max(0, 1 - dt * 4.2);
    } else if (this.shakeAmp !== 0) {
      this.shakeAmp = 0;
      this._placeCamera(0, 0);
    }
  };

  /** 回收长时间没出现的节点（炮台被拆、玩家退出、电池重建） */
  Renderer.prototype._sweepStale = function (map, seen, frames) {
    var dead = [];
    map.forEach(function (node, id) {
      if (seen[id]) { node._miss = 0; return; }
      node._miss = (node._miss || 0) + 1;
      if (node._miss > (frames || 60)) dead.push(id);
    });
    for (var i = 0; i < dead.length; i++) {
      var n = map.get(dead[i]);
      if (n && n.group) {
        this.scene.remove(n.group);
        if (n.tether) this.scene.remove(n.tether);
      }
      map.delete(dead[i]);
    }
  };

  Renderer.prototype._syncSimple = function (pool, list, size, color, y) {
    var i;
    if (!this.simpleGeo) {
      this.simpleGeo = new THREE.SphereGeometry(size, 8, 6);
    }
    for (i = 0; i < pool.length; i++) pool[i].visible = false;
    for (i = 0; i < list.length; i++) {
      var o = pool[i];
      if (!o) {
        o = new THREE.Mesh(this.simpleGeo, basic(color, 0.95, 'add'));
        this.scene.add(o);
        pool[i] = o;
      }
      o.visible = true;
      o.position.set(list[i].x, y, list[i].z);
      var cc = list[i].color;
      if (cc != null && o.material.color.getHex() !== cc) o.material = basic(cc, 0.95, 'add');
    }
  };

  Renderer.prototype._updateGhost = function (view, localId, uiState) {
    var g = this.ghost;
    var show = uiState && uiState.ghost && uiState.selectedTool != null;
    g.group.visible = !!show;
    this.aimLine.visible = false;
    if (!show) return;
    var gh = uiState.ghost;
    g.group.position.set(gh.x, 0, gh.z);
    var col = gh.del ? 0xff5577 : (gh.valid ? 0x5effa8 : 0xff5577);
    g.ring.material = basic(col, 0.85, 'add');
    g.body.material = basic(col, 0.3, 'add');
    g.disc.material = basic(col, 0.06);
    g.body.visible = !gh.del;
    var pulse = 1 + Math.sin(this.time * 6) * 0.05;
    g.ring.scale.setScalar(pulse);
    g.body.rotation.y += 0.02;

    // 玩家到鼠标方向的辅助线
    if (uiState.aimPreview) {
      var a = uiState.aimPreview;
      this.aimLine.visible = true;
      var dx = a.x - a.ox, dz = a.z - a.oz;
      var len = Math.sqrt(dx * dx + dz * dz) || 0.001;
      this.aimLine.position.set((a.x + a.ox) / 2, 0.05, (a.z + a.oz) / 2);
      this.aimLine.scale.set(len, 0.07, 1);
      this.aimLine.rotation.z = -Math.atan2(dz, dx);
      this.aimLine.material.opacity = 0.1;
    }
  };

  Renderer.prototype.render = function (dt) {
    // 特效推进
    for (var i = this.effects.length - 1; i >= 0; i--) {
      var e = this.effects[i];
      e.t += dt || 0.016;
      var p = U.clamp(e.t / e.dur, 0, 1);
      if (e.update) e.update(e, p);
      if (p >= 1) {
        if (e.done) e.done(e);
        this.effects.splice(i, 1);
      }
    }
    this.renderer.render(this.scene, this.camera);
  };

  DP.Renderer = Renderer;
})();











