/* ============================================================================
   BHP · single-page controller
   index.html boots directly into the game shell. The 2D/3D choice is an
   in-stage control-deck overlay; there is no separate entry gate or menu page.
   ========================================================================== */
(function () {
  'use strict';

  var BHP = (window.BHP = window.BHP || {});
  var I18N = BHP.I18N;
  var MAX_BALLS = BHP.Sim ? BHP.Sim.MAX_BALLS : 12;

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function clamp(v, a, b) {
    if (!isFinite(v)) return a;
    return v < a ? a : v > b ? b : v;
  }

  var APP = {
    lang: 'en',
    mode: null,
    sim: null,
    game: null,
    audio: null,
    ready: false,
    running: false,
    paused: false,
    chooserOpen: true,
    raf: 0,
    last: 0,
    detected: false,
    manualLang: false,
    muted: false,
    speed: 'normal',
    startToken: 0,
    threePromise: null,
    hudAt: 0,
    sliderHeld: false,
    errorCount: 0
  };

  var els = {};
  var toastTimer = 0;
  var langTimer = 0;

  /* ------------------------------------------------------------------------ */
  function recordError(msg) {
    try {
      if (!window.__BHP_ERRORS) window.__BHP_ERRORS = [];
      window.__BHP_ERRORS.push(String(msg));
      document.documentElement.setAttribute('data-bhp-error', '1');
    } catch (e) {}
  }

  function boot() {
    cacheEls();
    APP.audio = new BHP.AudioEngine();

    bindGlobalLanguage();
    bindChooser();
    bindGameControls();
    bindKeyboard();
    bindDiagnostics();

    I18N.setLang('en', { silent: true });
    var params = getParams();
    var langParam = params.get('lang');
    if (langParam === 'en' || langParam === 'zh') {
      APP.manualLang = true;
      I18N.setLang(langParam, { silent: true });
    }

    initialiseChooser();
    syncDynamicUI();
    updateSoundButton();

    /* English first, then one automatic switch based on the browser. */
    window.setTimeout(function () {
      if (APP.manualLang || APP.detected) return;
      APP.detected = true;
      var detected = I18N.detectBrowserLang();
      if (detected !== I18N.current()) {
        applyLanguage(detected, { auto: true });
      } else {
        announce(I18N.t('a11y.autoLang'));
      }
    }, 480);

    var modeParam = params.get('mode');
    if (modeParam === '2d' || modeParam === '3d') {
      window.setTimeout(function () { startGame(modeParam); }, 40);
    }

    document.documentElement.setAttribute('data-app-ready', '1');
    APP.refreshHUD = updateHUD;
    APP.step = function (seconds, dt) {
      if (!APP.sim || !APP.game || APP.chooserOpen) return 0;
      var step = dt || 1 / 60;
      var frames = Math.max(1, Math.min(3000, Math.ceil(seconds / step)));
      for (var i = 0; i < frames; i++) APP.sim.update(step);
      try { APP.game.render(step); } catch (e) { console.warn(e); }
      APP.refreshHUD();
      return frames;
    };
    window.BHP.app = APP;
  }

  function getParams() {
    try { return new URLSearchParams(window.location.search); }
    catch (e) { return { get: function () { return null; } }; }
  }

  function cacheEls() {
    els.app = $('#app');
    els.game = $('#game');
    els.gamebar = $('#gamebar');
    els.modeLabel = $('#modeLabel');
    els.modeBtn = $('#modeBtn');
    els.soundBtn = $('#soundBtn');
    els.stagewrap = $('#stagewrap');
    els.cv2d = $('#cv2d');
    els.stage3d = $('#stage3d');
    els.badge = $('#stageBadge');
    els.hint = $('#stageHint');
    els.chooser = $('#modeChooser');
    els.chooserStatus = $('#chooserStatus');
    els.mode2dBtn = $('#mode2dBtn');
    els.mode3dBtn = $('#mode3dBtn');
    els.resumeBtn = $('#resumeBtn');
    els.modeBtns = $$('.chamber-switch');
    els.loading = $('#stageLoading');
    els.error = $('#stageError');
    els.errorTitle = $('#stageErrorTitle');
    els.errorBody = $('#stageErrorBody');
    els.retry2d = $('#retry2d');
    els.errModeSelect = $('#errModeSelect');
    els.toast = $('#toast');
    els.add = $('#btnAdd');
    els.press = $('#btnPress');
    els.lift = $('#btnLift');
    els.slider = $('#pressSlider');
    els.sliderVal = $('#sliderVal');
    els.speedSeg = $('#speedSeg');
    els.speedBtns = $$('#speedSeg button[data-speed]');
    els.ballCount = $('#ballCount');
    els.pressureVal = $('#pressureVal');
    els.bloodVal = $('#bloodVal');
    els.pressureBar = $('#pressureBar');
    els.bloodBar = $('#bloodBar');
    els.panelHint = $('#panelHint');
    els.panel = $('#panel');
    els.live = $('#liveRegion');
  }

  /* ------------------------------------------------------------------------ */
  /* Language                                                                  */
  /* ------------------------------------------------------------------------ */
  function bindGlobalLanguage() {
    document.addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('.lang-btn[data-lang]') : null;
      if (!btn) return;
      var lang = btn.getAttribute('data-lang');
      if (!lang) return;
      APP.manualLang = true;
      applyLanguage(lang, { manual: true });
    });
  }

  function applyLanguage(lang, opts) {
    opts = opts || {};
    if (lang !== 'en' && lang !== 'zh') return;
    if (lang === I18N.current() && !opts.force) {
      syncDynamicUI();
      return;
    }

    document.body.classList.add('lang-changing');
    I18N.setLang(lang);
    APP.lang = lang;
    syncDynamicUI();

    if (APP.game && typeof APP.game.setLanguage === 'function') {
      try { APP.game.setLanguage(); } catch (e) { console.warn(e); }
    }

    announce(opts.auto ? I18N.t('a11y.autoLang') : I18N.t('a11y.langChanged'));
    if (opts.manual) showToast(I18N.t('game.toast.lang'));

    window.clearTimeout(langTimer);
    langTimer = window.setTimeout(function () {
      document.body.classList.remove('lang-changing');
    }, 260);
  }

  function syncDynamicUI() {
    if (els.modeLabel) {
      var labelKey = APP.chooserOpen ? 'game.modeLabelChoose'
        : (APP.mode === '3d' ? 'game.mode3dLabel' : 'game.mode2dLabel');
      els.modeLabel.textContent = I18N.t(labelKey);
    }
    if (els.badge) {
      els.badge.textContent = I18N.t(APP.mode === '3d' ? 'game.mode3dLabel' : 'game.mode2dLabel');
    }
    if (els.hint) els.hint.textContent = stageHintText();
    if (els.chooserStatus) {
      var statusKey = (APP.chooserOpen && APP.game && APP.sim)
        ? 'chooser.statusPaused'
        : 'chooser.statusStandby';
      els.chooserStatus.textContent = I18N.t(statusKey);
    }
    if (els.slider) els.slider.setAttribute('aria-label', I18N.t('game.sliderAria'));
    if (els.panelHint) {
      els.panelHint.textContent = isFinePointer() ? I18N.t('game.hintKb') : '';
      els.panelHint.hidden = !isFinePointer();
    }
    if (els.resumeBtn) els.resumeBtn.hidden = !(APP.chooserOpen && APP.game && APP.sim);
    markCurrentMode();
    updateSoundButton();
  }

  function markCurrentMode() {
    for (var i = 0; i < els.modeBtns.length; i++) {
      els.modeBtns[i].classList.toggle('is-current', els.modeBtns[i].getAttribute('data-mode') === APP.mode);
    }
  }

  function announce(msg) {
    if (!els.live) return;
    els.live.textContent = '';
    window.setTimeout(function () {
      if (els.live) els.live.textContent = msg;
    }, 30);
  }

  function isFinePointer() {
    try { return window.matchMedia('(hover:hover) and (pointer:fine)').matches; }
    catch (e) { return true; }
  }

  function stageHintText() {
    if (APP.chooserOpen || !APP.mode) return '';
    if (APP.mode === '3d') {
      return isFinePointer() ? I18N.t('game.hint3d') : I18N.t('game.hintTouch');
    }
    return isFinePointer() ? I18N.t('game.hintKb') : '';
  }

  /* ------------------------------------------------------------------------ */
  /* Mode chooser                                                              */
  /* ------------------------------------------------------------------------ */
  function initialiseChooser() {
    APP.chooserOpen = true;
    APP.paused = false;
    if (els.app) els.app.classList.add('is-chooser');
    if (els.chooser) els.chooser.hidden = false;
    if (els.resumeBtn) els.resumeBtn.hidden = true;
    setControlsEnabled(false);
    setURLMode(null);
    syncDynamicUI();
  }

  function bindChooser() {
    if (els.mode2dBtn) els.mode2dBtn.addEventListener('click', function () { chooseMode('2d'); });
    if (els.mode3dBtn) els.mode3dBtn.addEventListener('click', function () { chooseMode('3d'); });
    if (els.resumeBtn) els.resumeBtn.addEventListener('click', resumeGame);
  }

  function chooseMode(mode) {
    if (mode !== '2d' && mode !== '3d') return;
    if (APP.game && APP.sim && APP.mode === mode) {
      resumeGame();
      return;
    }
    startGame(mode);
  }

  function openChooser() {
    if (!APP.ready || !APP.game) return;
    APP.chooserOpen = true;
    APP.paused = true;
    stopLoop();
    if (APP.sim) APP.sim.stopMotion();
    if (els.app) els.app.classList.add('is-chooser');
    if (els.app) els.app.classList.remove('has-error');
    if (els.chooser) els.chooser.hidden = false;
    if (els.error) els.error.hidden = true;
    if (els.loading) els.loading.hidden = true;
    setControlsEnabled(false);
    setURLMode(null);
    syncDynamicUI();
    var focusBtn = APP.mode === '3d' ? els.mode3dBtn : els.mode2dBtn;
    if (focusBtn) {
      try { focusBtn.focus({ preventScroll: true }); } catch (e) {}
    }
    announce(I18N.t('game.modeLabelChoose'));
  }

  function resumeGame() {
    if (!APP.game || !APP.sim) return;
    APP.chooserOpen = false;
    APP.paused = false;
    if (els.app) els.app.classList.remove('is-chooser');
    if (els.chooser) els.chooser.hidden = true;
    if (els.error) els.error.hidden = true;
    if (els.loading) els.loading.hidden = true;
    setURLMode(APP.mode);
    syncDynamicUI();
    setControlsEnabled(true);
    window.requestAnimationFrame(function () {
      try { if (APP.game && APP.game.resize) APP.game.resize(); } catch (e) {}
      APP.last = 0;
      startLoop();
      focusStage();
      updateHUD();
    });
    announce(APP.mode === '3d' ? I18N.t('a11y.modeChanged3d') : I18N.t('a11y.modeChanged'));
  }

  function returnToChooser() {
    stopLoop();
    disposeGame();
    APP.mode = null;
    APP.ready = false;
    APP.chooserOpen = true;
    APP.paused = false;
    APP.errorCount = 0;
    if (els.app) {
      els.app.classList.add('is-chooser');
      els.app.classList.remove('has-error');
    }
    if (els.chooser) els.chooser.hidden = false;
    if (els.error) els.error.hidden = true;
    if (els.loading) els.loading.hidden = true;
    setControlsEnabled(false);
    setURLMode(null);
    syncDynamicUI();
    var focusBtn = els.mode2dBtn;
    if (focusBtn) {
      try { focusBtn.focus({ preventScroll: true }); } catch (e) {}
    }
  }

  /* ------------------------------------------------------------------------ */
  /* Game lifecycle                                                            */
  /* ------------------------------------------------------------------------ */
  function startGame(mode) {
    if (mode !== '2d' && mode !== '3d') return;

    if (APP.game && APP.sim && APP.mode === mode && APP.chooserOpen) {
      resumeGame();
      return;
    }

    var keepCount = APP.sim && APP.sim.balls ? APP.sim.balls.length : 1;
    var keepSpeed = APP.sim ? APP.sim.speedMode : APP.speed;
    var token = ++APP.startToken;

    stopLoop();
    disposeGame();

    APP.mode = mode;
    APP.chooserOpen = false;
    APP.paused = false;
    APP.ready = false;
    APP.errorCount = 0;
    APP.speed = keepSpeed || 'normal';

    if (els.app) {
      els.app.classList.remove('is-chooser');
      els.app.classList.remove('has-error');
    }
    if (els.chooser) els.chooser.hidden = true;
    if (els.error) els.error.hidden = true;
    if (els.loading) els.loading.hidden = true;
    if (els.cv2d) els.cv2d.style.display = 'none';
    if (els.stage3d) els.stage3d.style.display = 'none';

    setURLMode(mode);
    syncDynamicUI();
    syncSpeedUI();
    setControlsEnabled(false);

    try { APP.audio.init(); APP.audio.resume(); } catch (e) {}

    APP.sim = new BHP.Sim({
      audio: APP.audio,
      i18n: I18N,
      ballScale: mode === '3d' ? 0.82 : 1
    });
    APP.sim.speedMode = APP.speed;

    if (mode === '2d') {
      if (els.cv2d) els.cv2d.style.display = 'block';
      if (els.stage3d) els.stage3d.innerHTML = '';
      try {
        APP.game = new BHP.Game2D({
          canvas: els.cv2d,
          host: els.stagewrap,
          sim: APP.sim,
          i18n: I18N
        });
      } catch (err) {
        recordError(err && err.stack ? err.stack : err);
        showGameError(err, '2d');
        return;
      }
      APP.sim.addBall();
      for (var i = 1; i < keepCount && i < MAX_BALLS; i++) APP.sim.addBall();
      APP.ready = true;
      setControlsEnabled(true);
      startLoop();
      focusStage();
      updateHUD();
      announce(I18N.t('a11y.modeChanged'));
      return;
    }

    /* ---- 3D ---- */
    if (els.stage3d) els.stage3d.style.display = 'block';
    if (els.loading) els.loading.hidden = false;
    if (els.chooser) els.chooser.hidden = true;

    ensureThree().then(function () {
      if (token !== APP.startToken || APP.mode !== '3d' || APP.chooserOpen) return;
      var host = els.stage3d;
      if (!host) return;

      var game;
      try {
        game = new BHP.Game3D({
          host: host,
          sim: APP.sim,
          i18n: I18N,
          quality: (getParams().get('q') === 'low') ? 'low' : 'high',
          onContextLost: function () {
            if (APP.game === game) {
              stopLoop();
              APP.ready = false;
              showGameError(new Error('WebGL context lost'), '3d');
            }
          }
        });
      } catch (err) {
        recordError(err && err.stack ? err.stack : err);
        if (host) host.innerHTML = '';
        showGameError(err, '3d');
        return;
      }

      APP.game = game;
      var sim = APP.sim;
      sim.onExplode = function (snap) {
        try { game.addSplatter(snap); } catch (e) {}
      };

      APP.sim.addBall();
      for (var i = 1; i < keepCount && i < MAX_BALLS; i++) APP.sim.addBall();

      if (els.loading) els.loading.hidden = true;
      APP.ready = true;
      setControlsEnabled(true);
      startLoop();
      focusStage();
      updateHUD();
      showToast(I18N.t('game.toast.ready'));
      announce(I18N.t('a11y.modeChanged3d'));
    }).catch(function (err) {
      if (token !== APP.startToken || APP.mode !== '3d' || APP.chooserOpen) return;
      recordError(err && err.message ? err.message : err);
      if (els.stage3d) els.stage3d.innerHTML = '';
      showGameError(err, '3d');
    });
  }

  function ensureThree() {
    if (window.THREE) return Promise.resolve();
    if (APP.threePromise) return APP.threePromise;

    APP.threePromise = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = './lib/three.js';
      script.async = true;
      script.onload = function () {
        if (window.THREE) resolve();
        else reject(new Error('Three.js loaded but window.THREE is missing.'));
      };
      script.onerror = function () {
        APP.threePromise = null;
        reject(new Error('Could not load lib/three.js'));
      };
      document.head.appendChild(script);
    });
    return APP.threePromise;
  }

  function disposeGame() {
    if (APP.game) {
      try { APP.game.dispose(); } catch (e) { console.warn('dispose error', e); }
      APP.game = null;
    }
    if (APP.sim) {
      try { APP.sim.stopMotion(); } catch (e) {}
      APP.sim = null;
    }
    if (APP.audio) {
      try { APP.audio.setHydraulic(false, 0); } catch (e) {}
    }
    if (els.stage3d) els.stage3d.innerHTML = '';
    if (els.cv2d) {
      els.cv2d.style.display = 'none';
      try {
        var ctx = els.cv2d.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, els.cv2d.width, els.cv2d.height);
      } catch (e) {}
    }
    if (els.stage3d) els.stage3d.style.display = 'none';
    if (els.loading) els.loading.hidden = true;
    if (els.error) els.error.hidden = true;
    APP.ready = false;
  }

  function focusStage() {
    if (!els.stagewrap) return;
    try { els.stagewrap.focus({ preventScroll: true }); } catch (e) {}
  }

  /* ------------------------------------------------------------------------ */
  /* Game UI                                                                   */
  /* ------------------------------------------------------------------------ */
  function bindGameControls() {
    if (els.modeBtn) els.modeBtn.addEventListener('click', openChooser);

    if (els.add) {
      els.add.addEventListener('click', function () {
        if (!gameInputEnabled()) return;
        if (APP.sim.isMaxBalls()) {
          showToast(I18N.t('game.toast.max'));
          return;
        }
        APP.sim.addBall();
        updateHUD();
      });
    }

    if (els.press) {
      els.press.addEventListener('click', function () {
        if (!gameInputEnabled()) return;
        APP.sim.press();
      });
    }

    if (els.lift) {
      els.lift.addEventListener('click', function () {
        if (!gameInputEnabled()) return;
        APP.sim.lift();
      });
    }

    if (els.speedSeg) {
      els.speedSeg.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('button[data-speed]') : null;
        if (!btn) return;
        if (!APP.ready || !APP.sim) return;
        setSpeed(btn.getAttribute('data-speed'));
      });
    }

    if (els.slider) {
      els.slider.addEventListener('input', function () {
        if (!gameInputEnabled()) return;
        var raw = parseFloat(els.slider.value);
        if (!isFinite(raw)) return;
        APP.sim.setProgress(raw / 1000);
        if (els.sliderVal) els.sliderVal.textContent = Math.round(APP.sim.progress * 100) + '%';
      });
      els.slider.addEventListener('pointerdown', function () { APP.sliderHeld = true; });
      window.addEventListener('pointerup', function () { APP.sliderHeld = false; });
      window.addEventListener('pointercancel', function () { APP.sliderHeld = false; });
      els.slider.addEventListener('keydown', function () {
        APP.sliderHeld = true;
        window.setTimeout(function () { APP.sliderHeld = false; }, 260);
      });
    }

    if (els.soundBtn) {
      els.soundBtn.addEventListener('click', function () {
        try { APP.audio.init(); APP.audio.resume(); } catch (e) {}
        APP.muted = !APP.muted;
        try { APP.audio.setMuted(APP.muted); } catch (e) {}
        updateSoundButton();
      });
    }

    if (els.retry2d) {
      els.retry2d.addEventListener('click', function () { startGame('2d'); });
    }
    if (els.errModeSelect) {
      els.errModeSelect.addEventListener('click', returnToChooser);
    }
  }

  function gameInputEnabled() {
    return !!(APP.ready && APP.sim && !APP.paused && !APP.chooserOpen);
  }

  function setSpeed(mode) {
    if (!mode) return;
    APP.speed = mode;
    if (APP.ready && APP.sim) APP.sim.setSpeed(mode);
    syncSpeedUI();
  }

  function syncSpeedUI() {
    for (var i = 0; i < els.speedBtns.length; i++) {
      var b = els.speedBtns[i];
      var active = b.getAttribute('data-speed') === APP.speed;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  function setControlsEnabled(on) {
    var controls = [els.add, els.press, els.lift, els.slider];
    for (var i = 0; i < controls.length; i++) {
      if (controls[i]) controls[i].disabled = !on;
    }
    for (var j = 0; j < els.speedBtns.length; j++) {
      els.speedBtns[j].disabled = !on;
    }
  }

  function updateSoundButton() {
    if (!els.soundBtn) return;
    els.soundBtn.classList.toggle('is-muted', APP.muted);
    els.soundBtn.setAttribute('aria-pressed', APP.muted ? 'true' : 'false');
    els.soundBtn.setAttribute('aria-label', I18N.t(APP.muted ? 'game.soundOff' : 'game.soundOn'));
    els.soundBtn.setAttribute('title', I18N.t(APP.muted ? 'game.soundOff' : 'game.soundOn'));
  }

  function showToast(text) {
    if (!els.toast || !text) return;
    els.toast.textContent = text;
    els.toast.classList.add('is-on');
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(function () {
      els.toast.classList.remove('is-on');
    }, 1900);
  }

  function showGameError(err, mode) {
    APP.ready = false;
    APP.paused = true;
    setControlsEnabled(false);
    stopLoop();
    if (els.app) {
      els.app.classList.remove('is-chooser');
      els.app.classList.add('has-error');
    }
    if (els.chooser) els.chooser.hidden = true;
    if (els.loading) els.loading.hidden = true;
    if (mode === '3d' && els.stage3d) els.stage3d.style.display = 'none';
    if (els.error) els.error.hidden = false;
    if (els.errorTitle) els.errorTitle.textContent = I18N.t('game.err.title');
    if (els.errorBody) {
      els.errorBody.textContent = mode === '3d'
        ? I18N.t('game.err.body')
        : (err && err.message ? String(err.message) : I18N.t('game.err.body'));
    }
    recordError(err && err.message ? err.message : String(err));
  }

  /* ------------------------------------------------------------------------ */
  /* Keyboard                                                                  */
  /* ------------------------------------------------------------------------ */
  function isTypingTarget(t) {
    if (!t) return false;
    var tag = t.tagName ? t.tagName.toUpperCase() : '';
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
  }

  function bindKeyboard() {
    window.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      var code = e.code || '';
      var tag = e.target && e.target.tagName ? e.target.tagName.toUpperCase() : '';
      if ((code === 'Space' || code === 'Enter') && (tag === 'BUTTON' || tag === 'A')) return;

      if (APP.chooserOpen) {
        if (code === 'Escape' && APP.game && APP.sim) {
          e.preventDefault();
          resumeGame();
        }
        return;
      }
      if (!APP.ready) return;

      if (code === 'Escape') {
        e.preventDefault();
        openChooser();
        return;
      }
      if (APP.paused) return;

      if (code === 'Space') {
        e.preventDefault();
        if (APP.sim) APP.sim.press();
      } else if (code === 'KeyR') {
        e.preventDefault();
        if (APP.sim) APP.sim.lift();
      } else if (code === 'KeyA') {
        e.preventDefault();
        if (APP.sim) {
          if (APP.sim.isMaxBalls()) showToast(I18N.t('game.toast.max'));
          else APP.sim.addBall();
        }
      } else if (code === 'Digit1') {
        setSpeed('slow');
      } else if (code === 'Digit2') {
        setSpeed('normal');
      } else if (code === 'Digit3') {
        setSpeed('fast');
      }
    }, { passive: false });
  }

  /* ------------------------------------------------------------------------ */
  /* Main loop                                                                 */
  /* ------------------------------------------------------------------------ */
  function startLoop() {
    stopLoop();
    APP.running = true;
    APP.last = 0;
    APP.raf = window.requestAnimationFrame(frame);
  }

  function stopLoop() {
    APP.running = false;
    if (APP.raf) {
      window.cancelAnimationFrame(APP.raf);
      APP.raf = 0;
    }
    APP.last = 0;
  }

  function frame(now) {
    if (!APP.running) return;
    APP.raf = window.requestAnimationFrame(frame);

    if (!APP.last) APP.last = now;
    var dt = (now - APP.last) / 1000;
    APP.last = now;
    if (!isFinite(dt) || dt < 0) dt = 0;
    if (dt > 0.05) dt = 0.05;
    if (document.hidden) return;
    if (!APP.sim || !APP.game || APP.paused || APP.chooserOpen) return;

    try {
      APP.sim.update(dt);
      APP.game.render(dt);
    } catch (err) {
      APP.errorCount++;
      recordError(err && err.stack ? err.stack : err);
      if (APP.errorCount <= 2) console.warn('Frame error:', err);
      if (APP.errorCount === 3) showGameError(err, APP.mode);
      return;
    }

    if (now - APP.hudAt > 90) {
      APP.hudAt = now;
      updateHUD();
    }
  }

  function updateHUD() {
    var sim = APP.sim;
    var count = sim && sim.balls ? sim.balls.length : 0;
    if (els.ballCount) els.ballCount.textContent = count + ' / ' + MAX_BALLS;

    var pressure = sim ? Math.round(sim.progress * 100) : 0;
    var blood = 0;
    if (sim && sim.bloodPool && sim.bloodPool.maxLevel > 0) {
      blood = Math.round(clamp(sim.bloodPool.level / sim.bloodPool.maxLevel, 0, 1) * 100);
    }

    if (els.pressureVal) els.pressureVal.textContent = pressure + '%';
    if (els.bloodVal) els.bloodVal.textContent = blood + '%';
    if (els.pressureBar) els.pressureBar.style.width = pressure + '%';
    if (els.bloodBar) els.bloodBar.style.width = blood + '%';

    if (els.slider) {
      var v = String(Math.round((sim ? sim.progress : 0) * 1000));
      if (!APP.sliderHeld && els.slider.value !== v) els.slider.value = v;
    }
    if (els.sliderVal) {
      els.sliderVal.textContent = (sim ? Math.round(sim.progress * 100) : 0) + '%';
    }

    if (els.add) els.add.disabled = !APP.ready || !sim || sim.isMaxBalls();
    if (els.press) els.press.disabled = !APP.ready || !sim;
    if (els.lift) els.lift.disabled = !APP.ready || !sim || sim.progress <= 0;
    if (els.modeBtn) els.modeBtn.disabled = !APP.ready;
    syncSpeedUI();
  }

  /* ------------------------------------------------------------------------ */
  /* URL + diagnostics                                                         */
  /* ------------------------------------------------------------------------ */
  function setURLMode(mode) {
    try {
      var u = new URL(window.location.href);
      if (mode) u.searchParams.set('mode', mode);
      else u.searchParams.delete('mode');
      var qs = u.searchParams.toString();
      window.history.replaceState(null, '', u.pathname + (qs ? '?' + qs : '') + u.hash);
    } catch (e) {}
  }

  function bindDiagnostics() {
    window.addEventListener('error', function (e) {
      recordError((e.message || 'error') + (e.filename ? ' @ ' + e.filename + ':' + e.lineno : ''));
    });
    window.addEventListener('unhandledrejection', function (e) {
      var r = e.reason;
      recordError('Unhandled rejection: ' + (r && r.message ? r.message : String(r)));
    });
    document.addEventListener('visibilitychange', function () {
      APP.last = 0;
    });
  }

  /* ------------------------------------------------------------------------ */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
