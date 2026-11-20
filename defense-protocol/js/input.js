/* =====================================================================
 * 输入层：键鼠 + 双摇杆触屏
 *   - 桌面：WASD 移动，鼠标瞄准，左键开火；选中炮台后左键放置
 *   - 手机：左摇杆移动；右侧「瞄准」摇杆只转向，「开火」摇杆转向并射击
 *   - 手机点选炮台后，在场地按住可预览、松手放置
 * ===================================================================== */
(function () {
  'use strict';
  var DP = window.DP;
  var U = DP.U;

  /* ------------------------------ 摇杆 ------------------------------ */
  function Stick(el, opts) {
    this.el = el;
    this.knob = el.querySelector('.stick-knob');
    this.radius = opts.radius || 52;
    this.deadzone = opts.deadzone || 0.14;
    this.pointerId = null;
    this.active = false;
    this.x = 0;
    this.y = 0;
    this.mag = 0;
    this.cx = 0;
    this.cy = 0;
    this._bind();
  }

  Stick.prototype._bind = function () {
    var self = this;
    var el = this.el;

    function down(e) {
      if (self.pointerId !== null) return;
      self.pointerId = e.pointerId;
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      self.active = true;
      el.classList.add('active');
      self.recenter();
      self._move(e);
      e.preventDefault();
      e.stopPropagation();
    }
    function move(e) {
      if (self.pointerId !== e.pointerId) return;
      self._move(e);
      e.preventDefault();
      e.stopPropagation();
    }
    function up(e) {
      if (self.pointerId !== e.pointerId) return;
      self.pointerId = null;
      self.active = false;
      self.x = self.y = self.mag = 0;
      el.classList.remove('active');
      self.knob.style.transform = 'translate(0px,0px)';
      e.preventDefault();
      e.stopPropagation();
    }

    el.addEventListener('pointerdown', down, { passive: false });
    el.addEventListener('pointermove', move, { passive: false });
    el.addEventListener('pointerup', up, { passive: false });
    el.addEventListener('pointercancel', up, { passive: false });
    el.addEventListener('lostpointercapture', function (e) {
      if (self.pointerId !== null) up(e);
    });
    el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  };

  Stick.prototype.recenter = function () {
    var r = this.el.getBoundingClientRect();
    this.cx = r.left + r.width / 2;
    this.cy = r.top + r.height / 2;
    this.radius = Math.max(28, r.width * 0.42);
  };

  Stick.prototype._move = function (e) {
    var dx = e.clientX - this.cx;
    var dy = e.clientY - this.cy;
    var len = Math.sqrt(dx * dx + dy * dy);
    var max = this.radius;
    var cl = Math.min(len, max);
    var nx = len > 1e-4 ? dx / len : 0;
    var ny = len > 1e-4 ? dy / len : 0;
    this.knob.style.transform = 'translate(' + (nx * cl).toFixed(1) + 'px,' + (ny * cl).toFixed(1) + 'px)';
    var mag = cl / max;
    if (mag < this.deadzone) { this.x = this.y = this.mag = 0; return; }
    this.x = nx * mag;
    this.y = ny * mag;
    this.mag = mag;
  };

  /* =============================== Input =============================== */
  function Input(app) {
    this.app = app;
    this.renderer = app.renderer;
    this.canvas = app.canvas;

    this.keys = Object.create(null);
    this.mouse = { x: 0, y: 0, gx: 0, gz: 0, down: false, inside: false };
    this.moveVec = { x: 0, z: 0 };
    this.aimVec = { x: 1, z: 0 };
    this.firing = false;
    this.placing = null;
    this.isTouch = this._detectTouch() || /[?&]touch=1/.test(location.search);
    this.lastPlaceTime = 0;

    this.sticks = {};
    this._initSticks();
    this._bindKeyboard();
    this._bindMouse();
    this._bindTouch();
    this.resize();
  }

  Input.prototype._detectTouch = function () {
    var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    return (coarse || (navigator.maxTouchPoints || 0) > 0);
  };

  Input.prototype._initSticks = function () {
    var moveEl = document.getElementById('stick-move');
    var aimEl = document.getElementById('stick-aim');
    var fireEl = document.getElementById('stick-fire');
    if (!moveEl || !aimEl || !fireEl) return;

    var self = this;
    this.sticks.move = new Stick(moveEl, { radius: 52 });
    this.sticks.aim = new Stick(aimEl, { radius: 42, deadzone: 0.18 });
    this.sticks.fire = new Stick(fireEl, { radius: 52, deadzone: 0.18 });

    // 摇杆上的文字
    [['move', '移动'], ['aim', '瞄准'], ['fire', '开火']].forEach(function (pair) {
      var el = self.sticks[pair[0]].el;
      if (!el.querySelector('.stick-label')) {
        var lab = document.createElement('div');
        lab.className = 'stick-label';
        lab.textContent = pair[1];
        el.appendChild(lab);
      }
    });
  };

  /* ------------------------------ 键盘 ------------------------------ */
  Input.prototype._bindKeyboard = function () {
    var self = this;
    window.addEventListener('keydown', function (e) {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      var k = e.key.toLowerCase();
      self.keys[k] = true;
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].indexOf(k) >= 0) e.preventDefault();

      if (k >= '1' && k <= '5') {
        self.app.selectTool(parseInt(k, 10) - 1);
      } else if (k === 'x' || k === 'q') {
        self.app.selectTool(-1); // 删除工具
      } else if (k === 'escape') {
        self.app.selectTool(null);
      } else if (k === 'p') {
        self.app.togglePause && self.app.togglePause();
      }
    }, { passive: false });

    window.addEventListener('keyup', function (e) {
      var k = e.key.toLowerCase();
      self.keys[k] = false;
    });

    window.addEventListener('blur', function () {
      self.keys = Object.create(null);
      self.firing = false;
    });
  };

  /* ------------------------------ 鼠标 ------------------------------ */
  Input.prototype._bindMouse = function () {
    var self = this;
    var canvas = this.canvas;

    canvas.addEventListener('mousemove', function (e) {
      var g = self.renderer.screenToGround(e.clientX, e.clientY);
      self.mouse.x = e.clientX;
      self.mouse.y = e.clientY;
      self.mouse.inside = true;
      if (g) { self.mouse.gx = g.x; self.mouse.gz = g.z; }
    });

    canvas.addEventListener('mouseleave', function () { self.mouse.inside = false; self.mouse.down = false; self.firing = false; });

    canvas.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      var g = self.renderer.screenToGround(e.clientX, e.clientY);
      if (g) { self.mouse.gx = g.x; self.mouse.gz = g.z; }
      var tool = self.app.selectedTool;
      if (tool != null) {
        self._useTool(g ? g.x : self.mouse.gx, g ? g.z : self.mouse.gz);
      } else {
        self.mouse.down = true;
        self.firing = true;
      }
      e.preventDefault();
    });

    window.addEventListener('mouseup', function (e) {
      if (e.button !== 0) return;
      self.mouse.down = false;
      self.firing = false;
    });

    canvas.addEventListener('contextmenu', function (e) {
      e.preventDefault();
      self.app.selectTool(null);
    });

    // 触屏设备上鼠标事件可能是模拟出来的，避免重复触发
    canvas.addEventListener('touchstart', function (e) {
      if (e.cancelable) e.preventDefault();
    }, { passive: false });
  };

  /* ------------------------------ 触屏 ------------------------------ */
  Input.prototype._bindTouch = function () {
    var self = this;
    var canvas = this.canvas;
    var placePointer = null;

    function locate(e) {
      var t = e.changedTouches && e.changedTouches[0];
      var x = t ? t.clientX : e.clientX;
      var y = t ? t.clientY : e.clientY;
      var g = self.renderer.screenToGround(x, y);
      return g;
    }

    canvas.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse') return;
      if (self.app.selectedTool == null) return;
      var g = locate(e);
      if (!g) return;
      placePointer = e.pointerId;
      self.placing = { x: g.x, z: g.z };
      self._updateGhostValidity();
      e.preventDefault();
    }, { passive: false });

    canvas.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'mouse') return;
      if (placePointer !== e.pointerId) return;
      var g = locate(e);
      if (!g) return;
      self.placing.x = g.x;
      self.placing.z = g.z;
      self._updateGhostValidity();
      e.preventDefault();
    }, { passive: false });

    function finishPlace(e) {
      if (e.pointerType === 'mouse') return;
      if (placePointer !== e.pointerId) return;
      placePointer = null;
      if (!self.placing) return;
      var x = self.placing.x, z = self.placing.z;
      self.placing = null;
      self._useTool(x, z);
      e.preventDefault();
    }
    canvas.addEventListener('pointerup', finishPlace, { passive: false });
    canvas.addEventListener('pointercancel', function (e) {
      if (placePointer === e.pointerId) { placePointer = null; self.placing = null; }
    });
  };

  Input.prototype._updateGhostValidity = function () {
    if (!this.placing) return;
    var chk = this.app.checkPlace(this.placing.x, this.placing.z);
    this.placing.valid = chk.ok;
    this.placing.reason = chk.reason || '';
  };

  /** 使用当前选中的工具（建造 / 删除） */
  Input.prototype._useTool = function (x, z) {
    var now = U.now();
    if (now - this.lastPlaceTime < 60) return;   // 防连点
    this.lastPlaceTime = now;
    var tool = this.app.selectedTool;
    if (tool === -1) {
      this.app.cmdDelete(x, z);
    } else if (tool != null && tool >= 0) {
      this.app.cmdPlace(tool, x, z);
    }
    if (this.placing) this.placing.valid = false;
  };

  /* ------------------------------ 坐标/布局 ------------------------------ */
  Input.prototype.resize = function () {
    var w = window.innerWidth;

    // 摇杆位置：底部让开炮台栏
    var bar = document.getElementById('turretbar');
    var barH = bar ? bar.getBoundingClientRect().height : 60;
    var bottom = barH + 18;
    var safe = 0;
    var stickSize = 132;

    var moveEl = this.sticks.move && this.sticks.move.el;
    var aimEl = this.sticks.aim && this.sticks.aim.el;
    var fireEl = this.sticks.fire && this.sticks.fire.el;

    var side = w > 720 ? 26 : 12;
    var shortScreen = window.innerHeight < 430;
    var moveSize = shortScreen ? 112 : 132;
    var fireSize = shortScreen ? 112 : 132;
    var aimSize = shortScreen ? 92 : 106;
    var gap = shortScreen ? 4 : 10;

    if (moveEl) {
      moveEl.style.left = side + 'px';
      moveEl.style.bottom = bottom + 'px';
      moveEl.style.width = moveSize + 'px';
      moveEl.style.height = moveSize + 'px';
    }
    if (fireEl) {
      fireEl.style.right = side + 'px';
      fireEl.style.bottom = bottom + 'px';
      fireEl.style.width = fireSize + 'px';
      fireEl.style.height = fireSize + 'px';
    }
    if (aimEl) {
      aimEl.style.right = (side + (fireSize - aimSize) / 2) + 'px';
      aimEl.style.bottom = (bottom + fireSize + gap) + 'px';
      aimEl.style.width = aimSize + 'px';
      aimEl.style.height = aimSize + 'px';
    }

    // 重新计算摇杆中心
    var self = this;
    Object.keys(this.sticks).forEach(function (k) { self.sticks[k].recenter(); });
  };

  /* ------------------------------ 输出 ------------------------------ */
  Input.prototype.getMove = function () {
    var k = this.keys;
    var mx = 0, mz = 0;
    if (k['a'] || k['arrowleft']) mx -= 1;
    if (k['d'] || k['arrowright']) mx += 1;
    if (k['w'] || k['arrowup']) mz -= 1;
    if (k['s'] || k['arrowdown']) mz += 1;

    var st = this.sticks.move;
    if (st && st.mag > 0) {
      mx = st.x;
      mz = st.y;
    }
    return { x: mx, z: mz };
  };

  /** 返回给世界/服务器的输入 */
  Input.prototype.sample = function (localPlayer) {
    var mv = this.getMove();
    var ax = this.aimVec.x, az = this.aimVec.z;
    var fire = false;

    var aimStick = this.sticks.aim;
    var fireStick = this.sticks.fire;

    if (fireStick && fireStick.mag > 0) {
      ax = fireStick.x; az = fireStick.y;
      this.aimVec.x = ax; this.aimVec.z = az;
      fire = fireStick.mag > 0.32;
    } else if (aimStick && aimStick.mag > 0) {
      ax = aimStick.x; az = aimStick.y;
      this.aimVec.x = ax; this.aimVec.z = az;
    } else if (!this.isTouch && this.mouse.inside && localPlayer) {
      var dx = this.mouse.gx - localPlayer.x;
      var dz = this.mouse.gz - localPlayer.z;
      var n = U.norm(dx, dz);
      if (n.len > 0.05) { ax = n.x; az = n.z; this.aimVec.x = ax; this.aimVec.z = az; }
      fire = this.firing;
    }

    if (this.isTouch && this.firing) fire = true;

    return { mx: mv.x, mz: mv.z, ax: ax, az: az, fire: !!fire };
  };

  /** 渲染用的临时状态：放置预览、瞄准线 */
  Input.prototype.getUiState = function (localPlayer) {
    var tool = this.app.selectedTool;
    var ghost = null;
    var aimPreview = null;

    if (tool != null) {
      if (this.placing) {
        ghost = { x: this.placing.x, z: this.placing.z, valid: tool === -1 ? true : this.placing.valid !== false, del: tool === -1 };
      } else if (!this.isTouch && this.mouse.inside) {
        var chk = this.app.checkPlace(this.mouse.gx, this.mouse.gz);
        ghost = { x: this.mouse.gx, z: this.mouse.gz, valid: tool === -1 ? true : chk.ok, del: tool === -1 };
      }
    }
    if (!this.isTouch && localPlayer && this.mouse.inside && tool == null) {
      aimPreview = { x: this.mouse.gx, z: this.mouse.gz, ox: localPlayer.x, oz: localPlayer.z };
    }
    return {
      ghost: ghost,
      aimPreview: aimPreview,
      selectedTool: tool,
      hoverTurretId: null,
    };
  };

  DP.Input = Input;
})();

