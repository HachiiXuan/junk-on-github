/* ============================================================
   RE-DEPLOY / main.js
   Game orchestration: boot, radar, drop pod, combat loop,
   mission, death and three respawn routes.
   ============================================================ */
(function () {
  'use strict';
  const RD = (window.RD = window.RD || {});
  const U = RD.u;
  const T = THREE;
  const clamp = U.clamp, lerp = U.lerp;

  /* ============================================================
     MISSION NODE 01 : GRID DEFENSE
     ============================================================ */
  class MissionManager {
    constructor(game) {
      this.game = game;
      this.state = 'idle';          // idle | active | cooldown
      this.duration = 30;
      this.timer = 0;
      this.hp = 1000;
      this.maxHp = 1000;
      this.repairTimer = 0;
      this.labelKey = 'mission.label.idle';
      this.result = null;
      this.batteryPos = game.world.battery.pos.clone();
      this.completions = 0;
    }

    get label() {
      return RD.t(this.labelKey);
    }

    start() {
      if (this.state !== 'idle') return false;
      const b = this.game.world.battery;
      this.state = 'active';
      this.timer = this.duration;
      this.hp = this.maxHp;
      this.labelKey = 'mission.label.active';
      this.result = null;
      b.setActive(true);
      this.game.mech.setLure(this.duration + 3);
      if (this.game.audio) {
        this.game.audio.alarmStart();
        this.game.audio.missionStart();
      }
      if (this.game.hud) {
        this.game.hud.say(RD.t('radio.command'), RD.t('mission.start.radio'), 6, 'mission.start.radio');
        this.game.hud.addEvent(RD.t('mission.start.event'), 'warn');
        this.game.hud.toast(RD.t('mission.start.toast'), 'good');
      }
      return true;
    }

    update(dt) {
      const game = this.game;
      if (this.state === 'active') {
        this.timer -= dt;
        this.labelKey = 'mission.label.active';
        this.hp = game.world.battery.hp;
        game.mech.setLure(2);
        if (this.timer <= 0) {
          this.timer = 0;
          this.success();
          return;
        }
        if (this.hp <= 0) {
          this.hp = 0;
          this.fail();
          return;
        }
      } else if (this.state === 'cooldown') {
        this.repairTimer -= dt;
        this.labelKey = this.result === 'success' ? 'mission.label.complete' : 'mission.label.cooldown';
        if (this.repairTimer <= 0) {
          this.state = 'idle';
          this.labelKey = 'mission.label.idle';
          this.timer = 0;
          this.hp = this.maxHp;
          game.world.battery.repair();
          if (game.hud) game.hud.addEvent(RD.t('mission.repair.event'), 'good');
        }
      }
    }

    damageBattery(amount, point) {
      if (this.state !== 'active') return;
      const b = this.game.world.battery;
      b.damage(amount, point);
      this.hp = b.hp;
      if (this.hp <= 0) this.fail();
      else if (this.game.hud && Math.random() < 0.35) {
        this.game.hud.addEvent(RD.t('mission.batteryHit', { amount: Math.round(amount) }), 'bad');
      }
    }

    success() {
      if (this.state !== 'active') return;
      this.state = 'cooldown';
      this.repairTimer = 22;
      this.result = 'success';
      this.completions++;
      this.labelKey = 'mission.label.complete';
      const game = this.game;
      game.world.battery.hp = this.maxHp;
      game.world.battery.setActive(false);
      game.mech.lureUntil = 0;
      if (game.audio) {
        game.audio.alarmStop();
        game.audio.missionSuccess();
      }
      if (game.hud) {
        game.hud.toast(RD.t('mission.success.toast'), 'good');
        game.hud.say(RD.t('radio.command'), RD.t('mission.success.radio'), 6, 'mission.success.radio');
        game.hud.addEvent(RD.t('mission.success.event'), 'good');
      }
      // reward: ammunition only — there is no passive or reward healing
      if (game.player && game.player.alive) {
        for (const w of game.player.weapons) {
          if (w.id && RD.WEAPONS[w.id]) {
            w.mag = RD.WEAPONS[w.id].mag;
            w.reserve = RD.WEAPONS[w.id].reserve;
          }
        }
        if (game.hud) game.hud.toast(RD.t('toast.supply'), 'good');
      }
      for (const s of game.soldiers) {
        if (s.alive) s.hp = Math.min(s.maxHp, s.hp + 35);
      }
      if (game.squad) {
        setTimeout(() => { if (!game.squad) return; game.squad.spawnOne(false); }, 1200);
      }
      if (game.fx) {
        const p = game.world.battery.pos;
        game.fx.ring({ x: p.x, y: p.y + 0.2, z: p.z }, 1, 12, 0x66ffb0, 0.9, 0.75);
      }
    }

    fail() {
      if (this.state !== 'active') return;
      this.state = 'cooldown';
      this.repairTimer = 24;
      this.result = 'fail';
      this.labelKey = 'mission.label.failed';
      this.hp = 0;
      const game = this.game;
      game.world.battery.hp = 0;
      game.world.battery.explode();
      game.mech.lureUntil = 0;
      if (game.audio) {
        game.audio.alarmStop();
        game.audio.missionFail();
      }
      if (game.hud) {
        game.hud.toast(RD.t('mission.fail.toast'), 'warn');
        game.hud.say(RD.t('radio.command'), RD.t('mission.fail.radio'), 5, 'mission.fail.radio');
        game.hud.addEvent(RD.t('mission.fail.event'), 'bad');
      }
    }
  }

  /* ============================================================
     GAME
     ============================================================ */
  class Game {
    constructor() {
      this.ready = false;
      this.state = 'boot';
      this.time = 0;
      this.dt = 0.016;
      this.fps = 60;
      this.deployCount = 0;
      this.deathTimer = 0;
      this.radarReady = false;
      this.soldiers = [];
      this.contacts = [];
      this.mute = false;
      this.qualityLevel = 0;
      this.qualityTimer = 0;
      this.isAutomated = !!navigator.webdriver;
      this.artilleryTimer = 8;
      this.artilleryShells = [];

      this.cacheDom();
      this.setupRenderer();
      this.audio = new RD.AudioEngine();
      this.fx = new RD.FX(this.scene, this.camera, this.audio);
      this.fx.game = this;
      this.fx.renderer = this.renderer;
      this.world = new RD.World(this);
      this.setupRadar();
      this.bindGlobalInput();
      this.registerDebug();
      this.startLoop();
      this.init();
    }

    cacheDom() {
      this.dom = {
        scene: document.getElementById('scene'),
        radar: document.getElementById('radar'),
        radarContacts: document.getElementById('radarContacts'),
        hintMain: document.getElementById('hintMain'),
        hintSub: document.getElementById('hintSub'),
        hintAudio: document.getElementById('hintAudio'),
        buildState: document.getElementById('buildState'),
        teleScan: document.getElementById('teleScan'),
        bootScan: document.getElementById('bootScan'),
        contactCount: document.getElementById('contactCount'),
        fade: document.getElementById('fade'),
        flash: document.getElementById('flash'),
        pause: document.getElementById('pause'),
        resumeBtn: document.getElementById('resumeBtn'),
        muteBtn: document.getElementById('muteBtn'),
        sensDown: document.getElementById('sensDown'),
        sensUp: document.getElementById('sensUp'),
        sensValue: document.getElementById('sensValue'),
        death: document.getElementById('death'),
        deathTimer: document.getElementById('deathTimer'),
      };
      this.canvas = this.dom.scene;
      this.fadeEl = this.dom.fade;
    }

    setupRenderer() {
      const renderer = new T.WebGLRenderer({
        canvas: this.canvas,
        antialias: false,
        powerPreference: 'high-performance',
        stencil: false,
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = T.PCFSoftShadowMap;
      renderer.outputColorSpace = T.SRGBColorSpace;
      renderer.toneMapping = T.NoToneMapping;
      renderer.info.autoReset = false;
      this.renderer = renderer;

      this.scene = new T.Scene();
      this.camera = new T.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.06, 3200);
      this.camera.rotation.order = 'YXZ';
      this.camera.position.set(6, 8, 22);
      this.scene.add(this.camera);

      this.postfx = new RD.PostFX(renderer, this.scene, this.camera);
      if (!this.postfx.enabled) {
        renderer.toneMapping = T.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.08;
      }
      this.postfx.setSize();

      this.clockLast = performance.now();
      this.fpsAccum = 0;
      this.fpsFrames = 0;
      this.fpsSmooth = 60;

      window.addEventListener('resize', () => this.onResize());
    }

    onResize() {
      const w = window.innerWidth, h = window.innerHeight;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.pixelCap || 1.5));
      this.renderer.setSize(w, h);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      if (this.postfx) this.postfx.setSize();
      if (this.hud) this.hud._resizeMarker();
    }

    /* ---------------- boot ---------------- */
    async init() {
      try {
        await this.world.build((p, label) => {
          const pct = Math.round(clamp(p, 0, 1) * 100);
          if (this.dom.hintMain) this.dom.hintMain.textContent = RD.t(label) + '…';
          if (this.dom.buildState) this.dom.buildState.textContent = pct + '%';
          if (this.dom.teleScan) this.dom.teleScan.textContent = RD.t('radar.scanning', { pct });
          if (this.dom.bootScan) this.dom.bootScan.classList.add('active');
        });
        this.afterWorldReady();
      } catch (err) {
        console.error('[boot] world build failed', err && err.stack ? err.stack : err);
        if (this.dom.hintMain) this.dom.hintMain.textContent = RD.t('radar.error');
        if (this.dom.hintSub) this.dom.hintSub.textContent = String(err && err.stack || err);
        if (this.dom.buildState) this.dom.buildState.textContent = 'ERROR';
      }
    }

    afterWorldReady() {
      // entities
      this.mech = new RD.Mech(this);
      this.mech.reset({ x: 30, z: -30 });
      this.soldiers = [];
      this.squad = new RD.Squad(this, 60);
      this.squad.seed();
      this.player = new RD.Player(this, this.camera);
      if (this.dom.sensValue) this.dom.sensValue.textContent = this.player.sensitivityScale.toFixed(2);
      this.player.pos.set(6, this.world.heightAt(6, 22), 22);
      this.player.yaw = Math.atan2(-(this.mech.pos.x - 6), -(this.mech.pos.z - 22));
      this.player.vmRoot.visible = false;
      this.hud = new RD.HUD(this);
      this.mission = new MissionManager(this);
      this.hud.hide();
      this.hud.setRedeployCount(0);
      this.hud.update(0.016);
      this.fx.game = this;
      this.fx.renderer = this.renderer;

      // camera for warm-up
      this.camera.position.set(6, this.world.heightAt(6, 22) + 1.66, 22);
      this.camera.rotation.set(-0.03, Math.atan2(-(30 - 6), -(-25 - 22)), 0);
      this.camera.updateMatrixWorld(true);
      this.renderer.info.reset();
      this.renderer.compile(this.scene, this.camera);
      try {
        if (this.postfx && this.postfx.enabled) this.postfx.render(0.016);
        else { this.renderer.setRenderTarget(null); this.renderer.render(this.scene, this.camera); }
      } catch (e) {
        console.warn('[warmup] render failed', e);
      }

      this.ready = true;
      this.state = 'radar';
      this.onRadarReady();
      this.audio.setMuted(this.mute);

      // keep the radar hint in sync
      if (this.dom.hintAudio) {
        this.dom.hintAudio.textContent = this.audio.ready
          ? RD.t('radar.audio.online')
          : RD.t('radar.audio.standby');
        this.dom.hintAudio.classList.toggle('live', this.audio.ready);
      }
      if (RD.i18n) RD.i18n.addListener(() => this.onLanguageChanged());
    }

    onLanguageChanged() {
      if (this.hud) this.hud.refreshLanguage();
      if (this.dom.muteBtn) this.dom.muteBtn.textContent = RD.t(this.mute ? 'radar.mute.on' : 'radar.mute.off');
      this.refreshRadarLanguage();
      if (this.dropPod && this.hud) {
        const d = this.dropPod;
        this.hud.showCinematic(
          RD.t('cine.kicker'),
          d.intro ? RD.t('cine.pod.title') : RD.t('cine.redeploy.title'),
          d.intro ? RD.t('cine.pod.sub') : RD.t('cine.redeploy.sub')
        );
      } else if (this.respawnSeq && this.hud) {
        if (this.respawnSeq.type === 'bunker') {
          this.hud.showCinematic(RD.t('cine.kicker'), RD.t('cine.bunker.title'), RD.t('cine.bunker.sub'));
        } else if (this.respawnSeq.type === 'replace') {
          this.hud.showCinematic(RD.t('cine.kicker'), RD.t('cine.replace.title'), RD.t('cine.replace.sub'));
        }
      }
    }

    refreshRadarLanguage() {
      if (this.radarReady) {
        if (this.dom.hintMain) this.dom.hintMain.textContent = RD.t('radar.ready');
        if (this.dom.hintSub) this.dom.hintSub.textContent = RD.t('radar.click');
      }
      if (this.dom.hintAudio) {
        this.dom.hintAudio.textContent = this.audio.ready ? RD.t('radar.audio.online') : RD.t('radar.audio.standby');
      }
      if (this.beaconEl) {
        const label = this.beaconEl.querySelector('.contact-label');
        if (label) label.textContent = RD.t('radar.contact.beacon');
      }
      document.querySelectorAll('#radarContacts .contact.grey').forEach((el) => {
        const label = el.querySelector('.contact-label');
        if (label && el.dataset.labelKey) label.textContent = RD.t(el.dataset.labelKey);
      });
    }

    /* ---------------- radar ---------------- */
    setupRadar() {
      const rng = Math.random;
      const used = [];
      const randPos = () => {
        for (let tries = 0; tries < 40; tries++) {
          const a = rng() * Math.PI * 2;
          const r = 0.16 + rng() * 0.52;
          const x = 50 + Math.cos(a) * r * 50;
          const y = 50 + Math.sin(a) * r * 50;
          if (used.every((p) => Math.hypot(p.x - x, p.y - y) > 16)) return { x, y };
        }
        return { x: 50, y: 30 };
      };
      const labelKeys = ['radar.contact.debris', 'radar.contact.noResponse', 'radar.contact.ghost'];
      for (let i = 0; i < 3; i++) {
        const p = randPos();
        used.push(p);
        const el = document.createElement('div');
        el.className = 'contact grey';
        el.dataset.labelKey = labelKeys[i];
        el.style.left = p.x + '%';
        el.style.top = p.y + '%';
        el.innerHTML = '<span class="ping"></span><span class="blip"></span><span class="contact-label">' + RD.t(labelKeys[i]) + '</span>';
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this.audio.ready) this.audio.uiDeny();
          const label = el.querySelector('.contact-label');
          label.textContent = RD.t('radar.contact.noCarrier');
          label.style.opacity = '1';
          el.animate(
            [
              { transform: 'translate(-50%,-50%) scale(1)' },
              { transform: 'translate(-53%,-49%) scale(1.25)' },
              { transform: 'translate(-48%,-51%) scale(.9)' },
              { transform: 'translate(-50%,-50%) scale(1)' },
            ],
            { duration: 260 }
          );
          const key = el.dataset.labelKey || 'radar.contact.debris';
          setTimeout(() => { label.style.opacity = ''; label.textContent = RD.t(key); }, 1800);
        });
        el.addEventListener('mouseenter', () => { if (this.audio.ready) this.audio.uiHover(); });
        this.dom.radarContacts.appendChild(el);
      }
      const gp = randPos();
      used.push(gp);
      const beacon = document.createElement('button');
      beacon.type = 'button';
      beacon.className = 'contact beacon disabled';
      beacon.id = 'beacon';
      beacon.setAttribute('aria-label', 'Redeploy');
      beacon.style.left = gp.x + '%';
      beacon.style.top = gp.y + '%';
      beacon.innerHTML = '<span class="beacon-ring"></span><span class="beacon-ring d2"></span><span class="beacon-ring d3"></span><span class="beacon-core"></span><span class="contact-label">' + RD.t('radar.contact.beacon') + '</span>';
      beacon.addEventListener('mouseenter', () => { if (this.audio.ready) this.audio.uiHover(); });
      beacon.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!this.radarReady) return;
        this.startGame();
      });
      this.dom.radarContacts.appendChild(beacon);
      this.beaconEl = beacon;
      this.dom.contactCount.textContent = '04';
      this.dom.radarContacts.addEventListener('click', () => {
        if (!this.radarReady || !this.audio.ready) this.initAudio();
      });
    }

    onRadarReady() {
      this.radarReady = true;
      this.beaconEl.classList.remove('disabled');
      this.beaconEl.classList.add('ready');
      if (this.dom.hintMain) this.dom.hintMain.textContent = RD.t('radar.ready');
      if (this.dom.hintSub) this.dom.hintSub.textContent = RD.t('radar.click');
      if (this.dom.buildState) this.dom.buildState.textContent = 'READY';
      if (this.dom.teleScan) this.dom.teleScan.textContent = RD.t('radar.scanComplete');
      if (this.dom.bootScan) this.dom.bootScan.classList.remove('active');
      // reveal contacts (staggered)
      const contacts = Array.from(this.dom.radarContacts.children);
      contacts.forEach((c, i) => {
        const isBeacon = c === this.beaconEl;
        c.animate([{ opacity: 0, transform: 'translate(-50%,-50%) scale(.4)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }], {
          duration: 450, delay: isBeacon ? 40 : 260 + i * 120, fill: 'backwards', easing: 'ease-out',
        });
      });
    }

    initAudio() {
      if (this.audio.ready) { this.audio.resume(); return; }
      const ok = this.audio.init();
      if (this.dom.hintAudio) {
        this.dom.hintAudio.textContent = ok ? RD.t('radar.audio.online') : RD.t('radar.audio.unavailable');
        this.dom.hintAudio.classList.toggle('live', ok);
      }
      if (ok) this.audio.setMuted(this.mute);
    }

    bindGlobalInput() {
      const activate = () => {
        this.initAudio();
      };
      window.addEventListener('pointerdown', activate);
      window.addEventListener('keydown', activate);
      window.addEventListener('keydown', (e) => {
        if (e.repeat) return;
        if (e.key === 'Enter' && this.state === 'radar' && this.radarReady) {
          this.startGame();
        }
        if (e.key.toLowerCase() === 'p' && this.ready && this.hud) {
          if (this.state === 'play' || this.state === 'paused' || this.state === 'dead') {
            this.hud.toggleDebugForce();
          }
        }
        if (e.key.toLowerCase() === 'm' && this.ready) {
          this.toggleMute();
        }
        if (e.key === 'Escape' && this.state === 'play' && !document.pointerLockElement) {
          this.pauseGame();
        }
      });
      document.addEventListener('pointerlockchange', () => {
        const locked = document.pointerLockElement === this.canvas;
        if (locked) {
          if (this.state === 'paused') this.resumeGame(false);
        } else if (this.state === 'play' && this.player && !this.player.forceMouseLook) {
          this.pauseGame();
        }
      });
      document.addEventListener('pointerlockerror', () => {
        if (this.player) this.player.forceMouseLook = true;
      });
      this.dom.resumeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.resumeGame(true);
      });
      this.dom.pause.addEventListener('click', (e) => {
        if (e.target === this.dom.pause) this.resumeGame(true);
      });
      this.dom.muteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleMute();
      });
      const syncSens = () => {
        if (this.dom.sensValue && this.player) this.dom.sensValue.textContent = this.player.sensitivityScale.toFixed(2);
      };
      if (this.dom.sensDown) {
        this.dom.sensDown.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this.player) this.player.adjustSensitivity(-0.05);
          syncSens();
        });
      }
      if (this.dom.sensUp) {
        this.dom.sensUp.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this.player) this.player.adjustSensitivity(0.05);
          syncSens();
        });
      }
      if (this.player) syncSens();
      document.addEventListener('visibilitychange', () => {
        if (document.hidden && this.state === 'play') this.pauseGame();
      });
    }

    toggleMute() {
      this.mute = !this.mute;
      if (this.audio) this.audio.setMuted(this.mute);
      if (this.dom.muteBtn) this.dom.muteBtn.textContent = RD.t(this.mute ? 'radar.mute.on' : 'radar.mute.off');
      if (this.hud && this.state === 'play') this.hud.toast(RD.t(this.mute ? 'toast.audioMuted' : 'toast.audioOn'), '');
    }

    /* ---------------- start / intro ---------------- */
    startGame() {
      if (!this.ready || this.state !== 'radar' || this._starting) return;
      this._starting = true;
      this.initAudio();
      if (this.audio.ready) {
        this.audio.radarStop();
        this.audio.uiClick();
      }
      try {
        const lock = this.canvas.requestPointerLock && this.canvas.requestPointerLock();
        if (lock && lock.catch) lock.catch(() => { if (this.player) this.player.forceMouseLook = true; });
      } catch (e) {
        if (this.player) this.player.forceMouseLook = true;
      }

      this.dom.radar.classList.add('launch');
      setTimeout(() => { this.dom.radar.style.display = 'none'; }, 190);
      this.hud.hide();
      this.hud.hideDeath();
      this.hud.hideCinematic();
      this.state = 'intro';

      let spawn = { x: 6, z: 22 };
      if (this.world.pointBlocked(spawn.x, spawn.z, this.world.heightAt(spawn.x, spawn.z) + 0.8, 0.8)) {
        spawn = this.world.getOpenSpawn(30) || spawn;
      }
      this.introSpawn = spawn;
      const yaw = Math.atan2(-(30 - spawn.x), -(-25 - spawn.z));
      if (this.player) {
        this.player.pos.set(spawn.x, this.world.heightAt(spawn.x, spawn.z), spawn.z);
        this.player.yaw = yaw;
        this.player.alive = false;
        this.player.vmRoot.visible = false;
      }
      this.startDropPod({
        x: spawn.x, z: spawn.z, yaw,
        duration: 2.75, startAlt: 82, intro: true,
        onDone: () => this.finishIntro(spawn.x, spawn.z, yaw),
      });
    }

    finishIntro(x, z, yaw) {
      if (!this.player) return;
      this.player.respawnAt(x, z, yaw);
      this.player.invulnerable = 2.4;
      this.player.vmRoot.visible = true;
      this.state = 'play';
      this.hud.show();
      this.hud.hideCinematic();
      this.hud.hideDeath();
      this.hud.setScope(false);
      if (this.fadeEl) this.fadeEl.classList.remove('in');
      this.deployCount = 1;
      this.hud.setRedeployCount(this.deployCount);
      if (this.audio.ready) {
        this.audio.respawnChord();
        this.audio.setIntensity(0.45);
      }
      this.hud.say(RD.t('radio.command'), RD.t('redeploy.intro.radio'), 7, 'redeploy.intro.radio');
      this.hud.addEvent(RD.t('redeploy.intro.event'), 'good');
      if (this.fx) {
        const gy = this.world.heightAt(x, z);
        this.fx.ring({ x, y: gy + 0.06, z }, 0.5, 6, 0x7ef0ff, 0.8, 0.4);
        this.fx.dustBurst({ x, y: gy, z }, 10, 1.6);
      }
      if (!document.pointerLockElement) {
        this.player.forceMouseLook = true;
        this.hud.toast(RD.t('toast.mouseLock'), 'warn');
      }
      if (this.dom.fade) this.dom.fade.classList.remove('in');
    }

    startDropPod(opts) {
      const d = {
        t: 0,
        dur: opts.duration || 2.6,
        startAlt: opts.startAlt || 80,
        x: opts.x,
        z: opts.z,
        yaw: opts.yaw || 0,
        intro: !!opts.intro,
        onDone: opts.onDone,
        hatchOpen: false,
        impacted: false,
        endTimer: 0,
      };
      this.dropPod = d;
      this.buildPod();
      this.podGroup.visible = true;
      this.podGroup.position.set(d.x, this.world.heightAt(d.x, d.z) + d.startAlt + 1.55, d.z);
      this.podGroup.rotation.y = d.yaw;
      this.hatchPivot.rotation.x = 0;
      this.camera.fov = 78;
      this.camera.updateProjectionMatrix();
      this.camera.position.set(d.x, this.podGroup.position.y, d.z);
      this.camera.rotation.set(-0.2, d.yaw, 0);
      this.hud.hide();
      this.hud.showCinematic(
        RD.t('cine.kicker'),
        d.intro ? RD.t('cine.pod.title') : RD.t('cine.redeploy.title'),
        d.intro ? RD.t('cine.pod.sub') : RD.t('cine.redeploy.sub')
      );
      if (this.audio.ready) this.audio.podRumble(d.dur);
      if (!d.intro) {
        if (this.fx) this.fx.flashScreen();
      }
    }

    buildPod() {
      if (this.podGroup) return;
      const g = new T.Group();
      g.visible = false;
      const metal = new T.MeshStandardMaterial({
        map: U.metalTexture(151, '#2c3138', 2), color: 0x9aa0a8, metalness: 0.8, roughness: 0.55,
        side: T.BackSide,
      });
      const dark = new T.MeshStandardMaterial({ color: 0x14181d, metalness: 0.8, roughness: 0.55, side: T.DoubleSide });
      const hull = new T.Mesh(
        new T.CylinderGeometry(1.52, 1.7, 3.8, 18, 1, true, Math.PI + 0.48, Math.PI * 2 - 0.96),
        metal
      );
      hull.position.y = -0.1;
      g.add(hull);
      const floor = new T.Mesh(new T.CylinderGeometry(1.5, 1.5, 0.12, 18), dark);
      floor.position.y = -1.92;
      g.add(floor);
      const roof = new T.Mesh(new T.CylinderGeometry(1.45, 1.55, 0.12, 18), dark);
      roof.position.y = 1.78;
      g.add(roof);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.4;
        const rib = new T.Mesh(new T.BoxGeometry(0.07, 3.6, 0.12), dark);
        rib.position.set(Math.sin(a) * 1.48, -0.1, Math.cos(a) * 1.48);
        rib.rotation.y = a;
        g.add(rib);
      }
      // hatch
      this.hatchPivot = new T.Group();
      this.hatchPivot.position.set(0, 1.72, -1.28);
      const hatchMat = new T.MeshStandardMaterial({
        map: U.metalTexture(152, '#343b44', 3), color: 0x8b929b, metalness: 0.78, roughness: 0.52,
      });
      const hatch = new T.Mesh(new T.BoxGeometry(1.95, 3.45, 0.14), hatchMat);
      hatch.position.set(0, -1.72, 0);
      this.hatchPivot.add(hatch);
      for (const side of [-1, 1]) {
        const rib = new T.Mesh(new T.BoxGeometry(0.12, 3.2, 0.1), dark);
        rib.position.set(side * 0.78, -1.72, 0.09);
        this.hatchPivot.add(rib);
      }
      const stripeMat = new T.MeshStandardMaterial({ map: U.hazardTexture(12), roughness: 0.6, metalness: 0.3 });
      const stripe = new T.Mesh(new T.PlaneGeometry(1.25, 0.22), stripeMat);
      stripe.position.set(0, -1.72, 0.09);
      this.hatchPivot.add(stripe);
      // hatch status display
      const hatchCanvas = document.createElement('canvas');
      hatchCanvas.width = 256; hatchCanvas.height = 96;
      const hc = hatchCanvas.getContext('2d');
      hc.fillStyle = '#03090c'; hc.fillRect(0, 0, 256, 96);
      hc.strokeStyle = 'rgba(126,240,255,.4)'; hc.strokeRect(6.5, 6.5, 243, 83);
      hc.fillStyle = 'rgba(126,240,255,.85)'; hc.font = '600 22px Consolas, monospace';
      hc.fillText('SEAL LOCKED', 30, 42);
      hc.fillStyle = 'rgba(255,90,70,.9)'; hc.font = '600 16px Consolas, monospace';
      hc.fillText('BLAST BOLTS // ARMED', 30, 70);
      const hatchScreen = new T.Mesh(new T.PlaneGeometry(0.55, 0.22), new T.MeshBasicMaterial({ map: U.canvasTexture(hatchCanvas, { srgb: true }), toneMapped: false }));
      hatchScreen.position.set(0, -0.62, 0.09);
      this.hatchPivot.add(hatchScreen);
      // pilot console below the seal
      const consoleGroup = new T.Group();
      consoleGroup.position.set(0, -1.35, -0.72);
      consoleGroup.rotation.x = -0.65;
      const consoleBody = new T.Mesh(new T.BoxGeometry(1.0, 0.26, 0.3), dark);
      consoleGroup.add(consoleBody);
      const consoleCanvas = document.createElement('canvas');
      consoleCanvas.width = 256; consoleCanvas.height = 80;
      const cc = consoleCanvas.getContext('2d');
      cc.fillStyle = '#031016'; cc.fillRect(0, 0, 256, 80);
      cc.strokeStyle = 'rgba(126,240,255,.5)'; cc.strokeRect(3.5, 3.5, 249, 73);
      cc.fillStyle = 'rgba(126,240,255,.9)'; cc.font = '600 18px Consolas, monospace';
      cc.fillText('ALT 082  VEL 184', 18, 30);
      cc.fillStyle = 'rgba(255,180,92,.9)'; cc.font = '11px Consolas, monospace';
      cc.fillText('AUTOPILOT // IMPACT COORD LOCK', 18, 54);
      const consoleScreen = new T.Mesh(new T.PlaneGeometry(0.9, 0.2), new T.MeshBasicMaterial({ map: U.canvasTexture(consoleCanvas, { srgb: true }), toneMapped: false }));
      consoleScreen.position.z = 0.16;
      consoleGroup.add(consoleScreen);
      g.add(consoleGroup);
      const hatchLight = new T.Mesh(new T.BoxGeometry(0.1, 0.1, 0.02), new T.MeshStandardMaterial({ color: 0x220000, emissive: 0xff2233, emissiveIntensity: 3 }));
      hatchLight.position.set(0.65, -0.2, 0.08);
      this.hatchPivot.add(hatchLight);
      g.add(this.hatchPivot);
      // interior lights
      const stripMat = new T.MeshStandardMaterial({ color: 0x180300, emissive: 0xff4422, emissiveIntensity: 0.8, roughness: 0.4 });
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const strip = new T.Mesh(new T.BoxGeometry(0.02, 0.24, 0.02), stripMat);
          strip.position.set(side * 1.18, 0.3 + (i - 1) * 0.5, -0.86);
          g.add(strip);
        }
      }
      const light = new T.PointLight(0xff4a34, 9, 5, 2);
      light.position.set(0, 0.5, -0.4);
      g.add(light);
      this.podLight = light;
      const topLight = new T.PointLight(0x9fd8ff, 6, 4, 2);
      topLight.position.set(0, 1.55, -0.1);
      g.add(topLight);
      this.podTopLight = topLight;
      // overhead light bar
      const barMat = new T.MeshStandardMaterial({ color: 0x101820, emissive: 0xa8eaff, emissiveIntensity: 1.4 });
      const bar = new T.Mesh(new T.BoxGeometry(0.8, 0.04, 0.16), barMat);
      bar.position.set(0, 1.6, -0.55);
      g.add(bar);
      // side instrument panel
      const panelCanvas = document.createElement('canvas');
      panelCanvas.width = 256; panelCanvas.height = 192;
      const pc = panelCanvas.getContext('2d');
      pc.fillStyle = '#030b10'; pc.fillRect(0, 0, 256, 192);
      pc.strokeStyle = 'rgba(126,240,255,.35)'; pc.strokeRect(8.5, 8.5, 239, 175);
      pc.fillStyle = 'rgba(126,240,255,.9)'; pc.font = '600 17px Consolas, monospace';
      pc.fillText('DROP POD // 07', 22, 44);
      pc.fillStyle = 'rgba(255,110,90,.9)'; pc.font = '600 14px Consolas, monospace';
      pc.fillText('DESCENT LOCK', 22, 74);
      pc.fillStyle = 'rgba(126,240,255,.5)'; pc.font = '11px Consolas, monospace';
      pc.fillText('HULL 98   LAT 44.2', 22, 102);
      pc.fillText('IMPACT 00:' + String(Math.floor(Math.random() * 9) + 1).padStart(2, '0'), 22, 120);
      pc.fillStyle = 'rgba(255,180,92,.5)';
      for (let i = 0; i < 8; i++) pc.fillRect(22 + i * 26, 146, 18, 3 + Math.random() * 8);
      const panelTex = U.canvasTexture(panelCanvas, { srgb: true });
      const panelMat = new T.MeshBasicMaterial({ map: panelTex, toneMapped: false });
      const sidePanel = new T.Mesh(new T.PlaneGeometry(0.55, 0.42), panelMat);
      sidePanel.position.set(-1.14, 0.42, 0.1);
      sidePanel.rotation.y = Math.PI / 2;
      g.add(sidePanel);
      const sidePanel2 = sidePanel.clone();
      sidePanel2.position.x = 1.14;
      sidePanel2.rotation.y = -Math.PI / 2;
      g.add(sidePanel2);
      // deck grating
      for (let i = 0; i < 5; i++) {
        const grate = new T.Mesh(new T.BoxGeometry(2.4, 0.02, 0.08), new T.MeshStandardMaterial({ color: 0x3a3f45, metalness: 0.7, roughness: 0.6 }));
        grate.position.set(0, -1.85, -1 + i * 0.4);
        g.add(grate);
      }
      // seats
      this.podSeats = [];
      for (const side of [-1, 1]) {
        const seat = new T.Mesh(new T.BoxGeometry(0.45, 0.9, 0.32), dark);
        seat.position.set(side * 0.95, -0.75, 0.8);
        seat.rotation.x = -0.2;
        g.add(seat);
        this.podSeats.push(seat);
      }
      // thruster glow
      this.podThruster = U.makeSprite(U.glowTexture(64), 0xff6a30, 0);
      this.podThruster.scale.setScalar(2.2);
      this.podThruster.position.set(0, -2.25, 0);
      g.add(this.podThruster);
      this.scene.add(g);
      this.podGroup = g;
    }

    updateDropPod(dt) {
      const d = this.dropPod;
      if (!d) return;
      d.t += dt;
      const p = clamp(d.t / d.dur, 0, 1);
      const ground = this.world.heightAt(d.x, d.z);
      let alt;
      if (!d.impacted) alt = d.startAlt * (1 - p * p);
      else alt = 0;
      const shake = d.impacted ? 0 : (0.02 + p * 0.045);
      const camY = ground + alt + 1.55 + (Math.random() - 0.5) * shake;
      this.camera.position.set(d.x + (Math.random() - 0.5) * shake, camY, d.z + (Math.random() - 0.5) * shake);
      this.camera.rotation.set(-0.2 - p * 0.04, d.yaw + Math.sin(d.t * 30) * 0.002, Math.sin(d.t * 19) * 0.003);
      this.camera.fov = 78;
      this.camera.updateProjectionMatrix();
      this.podGroup.position.copy(this.camera.position);
      this.podGroup.rotation.y = d.yaw;
      this.podGroup.visible = !d.impacted || d.endTimer < 0.2;

      if (p > 0.36 && !d.hatchOpen) {
        d.hatchOpen = true;
        if (this.audio.ready) this.audio.podDoor();
        if (this.fx) this.fx.lightFlash(this.camera.position.clone().add(new T.Vector3(0, 0, -1.5)), 0xff5a30, 160, 0.5, 14);
      }
      if (d.hatchOpen) {
        this.hatchPivot.rotation.x = U.damp(this.hatchPivot.rotation.x, -1.85, 6, dt);
      }
      if (this.podLight) this.podLight.intensity = 8 + Math.sin(this.time * 18) * 3;
      if (this.podTopLight) this.podTopLight.intensity = 5 + Math.sin(this.time * 7) * 1.5;
      if (this.podThruster) {
        this.podThruster.material.opacity = d.impacted ? 0 : 0.5 + Math.random() * 0.4 + p * 0.3;
        this.podThruster.scale.setScalar(1.8 + p * 1.6 + Math.random() * 0.3);
      }
      // speed streaks
      if (!d.impacted && this.fx) {
        for (let i = 0; i < 2; i++) {
          const ang = Math.random() * Math.PI * 2;
          const r = 0.3 + Math.random() * 1.2;
          this.fx.additive.spawn({
            pos: {
              x: this.camera.position.x + Math.cos(ang) * r,
              y: this.camera.position.y + Math.random() * 0.5,
              z: this.camera.position.z + Math.sin(ang) * r,
            },
            vel: { x: 0, y: -30 - Math.random() * 30, z: 0 },
            life: 0.22, size0: 0.05, size1: 0.02,
            color0: 0xffb080, color1: 0xff3000,
            alpha0: 0.6, alpha1: 0, grav: 0, drag: 0,
          });
        }
        if (Math.random() < 0.5) this.fx.dustBurst({ x: this.camera.position.x, y: this.camera.position.y - 1.5, z: this.camera.position.z }, 1, 1.5);
      }
      d.progress = p;
      if (this.hud) this.hud.updateCinematic(p, alt);

      if (!d.impacted && p >= 1) {
        d.impacted = true;
        d.endTimer = 0;
        this.podGroup.visible = false;
        if (this.audio.ready) this.audio.podLand();
        if (this.fx) {
          this.fx.explosion({ x: d.x, y: ground + 0.4, z: d.z }, 1.4, { silent: true });
          this.fx.dustBurst({ x: d.x, y: ground, z: d.z }, 30, 4);
          this.fx.ring({ x: d.x, y: ground + 0.04, z: d.z }, 1, 12, 0xffb080, 0.8, 0.55);
          this.fx.shake(0.9);
          this.fx.flashScreen();
        }
        this.hud.updateCinematic(1, 0);
      }
      if (d.impacted) {
        d.endTimer += dt;
        this.camera.position.y = ground + 1.6;
        if (d.endTimer > 0.45) {
          const cb = d.onDone;
          this.dropPod = null;
          this.podGroup.visible = false;
          if (this.hud) this.hud.hideCinematic();
          if (cb) cb();
        }
      }
    }

    /* ---------------- death / respawn ---------------- */
    onPlayerDeath() {
      if (this.state !== 'play') return;
      this.state = 'dead';
      this.deathTimer = 2.0;
      this.hud.setDeathTimer(2.0);
      if (this.audio.ready) this.audio.alarmStop();
    }

    updateDeath(dt) {
      this.deathTimer -= dt;
      this.hud.setDeathTimer(this.deathTimer);
      const t = 1 - clamp(this.deathTimer / 2, 0, 1);
      const p = this.player;
      const cam = this.camera;
      const ground = this.world.heightAt(p.pos.x, p.pos.z);
      cam.position.set(p.deathCamPos.x, this.world.heightAt(p.pos.x, p.pos.z) + 1.66, p.deathCamPos.z);
      cam.position.y = Math.max(ground + 0.55, cam.position.y - t * 0.75);
      cam.position.x += Math.sin(this.time * 1.7) * 0.02;
      cam.rotation.order = 'YXZ';
      cam.rotation.set(p.deathCamPitch - t * 0.35, p.deathCamYaw + t * 0.16, t * 0.42);
      cam.fov = lerp(cam.fov, 82, 0.05);
      cam.updateProjectionMatrix();
      if (this.deathTimer <= 0) {
        this.beginRespawn();
      }
    }

    beginRespawn() {
      this.state = 'respawn';
      this.deathTimer = 0;
      this.hud.hideDeath();
      this.hud.hide();
      this.hud.setScope(false);
      this.hud.setPrompt(null);
      if (this.player) this.player.vmRoot.visible = false;
      this.setFade(true);
      const methods = ['pod', 'bunker'];
      if (this.squad && this.squad.getReplaceable().length > 0) methods.push('replace');
      const method = methods[(Math.random() * methods.length) | 0];
      this.respawnPlan = { method, t: 0, delay: 0.42, started: false };
      this.respawnSeq = null;
    }

    setFade(on) {
      if (!this.fadeEl) return;
      this.fadeEl.classList.toggle('in', !!on);
    }

    updateRespawn(dt) {
      if (this.dropPod) {
        this.updateDropPod(dt);
        return;
      }
      const plan = this.respawnPlan;
      if (!plan) return;
      plan.t += dt;
      if (!plan.started) {
        if (plan.t >= plan.delay) {
          plan.started = true;
          this.startRespawnMethod(plan.method);
        }
        return;
      }
      if (this.respawnSeq) this.updateRespawnSeq(dt);
    }

    startRespawnMethod(method) {
      const world = this.world;
      if (method === 'pod') {
        this.setFade(false);
        if (this.fx) this.fx.flashScreen();
        const sp = world.getOpenSpawn(30) || { x: 0, z: 0 };
        const yaw = Math.atan2(-(this.mech.pos.x - sp.x), -(this.mech.pos.z - sp.z));
        this.startDropPod({
          x: sp.x, z: sp.z, yaw,
          duration: 1.45, startAlt: 40, intro: false,
          onDone: () => this.finishRespawn({ x: sp.x, z: sp.z, yaw }),
        });
        return;
      }
      if (method === 'bunker') {
        const bunkers = world.bunkers;
        const b = bunkers[(Math.random() * bunkers.length) | 0] || bunkers[0];
        this.hud.showCinematic(RD.t('cine.kicker'), RD.t('cine.bunker.title'), RD.t('cine.bunker.sub'));
        this.respawnSeq = {
          type: 'bunker', t: 0, dur: 2.0, bunker: b,
          x: b.interior.x, z: b.interior.z, yaw: b.yaw,
          teleported: false,
        };
        this.setFade(true);
        return;
      }
      if (method === 'replace') {
        const allies = this.squad.getReplaceable();
        if (!allies.length) { this.startRespawnMethod('pod'); return; }
        const target = allies[(Math.random() * allies.length) | 0];
        this.setFade(false);
        this.hud.showCinematic(RD.t('cine.kicker'), RD.t('cine.replace.title'), RD.t('cine.replace.sub'));
        this.respawnSeq = {
          type: 'replace', t: 0, dur: 1.55, target,
          fromX: this.player.deathCamPos.x, fromY: this.player.deathCamPos.y, fromZ: this.player.deathCamPos.z,
          fromYaw: this.player.deathCamYaw,
          fromPitch: this.player.deathCamPitch,
        };
        if (this.audio.ready) this.audio.radio();
        return;
      }
      this.finishRespawn(world.getOpenSpawn(20) || { x: 0, z: 0, yaw: 0 });
    }

    updateRespawnSeq(dt) {
      const s = this.respawnSeq;
      if (!s) return;
      s.t += dt;
      if (s.type === 'bunker') {
        const b = s.bunker;
        if (!s.teleported && s.t > 0.12) {
          s.teleported = true;
          const eye = this.world.heightAt(b.interior.x, b.interior.z) + 1.66;
          this.camera.position.set(b.interior.x, eye, b.interior.z);
          this.camera.rotation.set(0, b.yaw, 0);
          this.camera.fov = 76;
          this.camera.updateProjectionMatrix();
        }
        if (s.t > 0.62) this.setFade(false);
        // step forward out of the bunker
        if (s.t > 0.75) {
          const fw = new T.Vector3(-Math.sin(b.yaw), 0, -Math.cos(b.yaw));
          const k = Math.min(1.6, (s.t - 0.75) * 1.5);
          this.camera.position.x = b.interior.x + fw.x * k;
          this.camera.position.z = b.interior.z + fw.z * k;
        }
        this.camera.rotation.y += Math.sin(s.t * 1.7) * 0.0015;
        if (this.hud) this.hud.updateCinematic(clamp(s.t / s.dur, 0, 1), 0);
        if (s.t >= s.dur) {
          this.finishRespawn({ x: s.x, z: s.z, yaw: s.yaw });
        }
      } else if (s.type === 'replace') {
        const target = s.target;
        const tx = target.pos.x, tz = target.pos.z;
        const ty = this.world.heightAt(tx, tz) + 1.66;
        const p = U.easeInOutCubic(clamp(s.t / s.dur, 0, 1));
        this.camera.position.set(lerp(s.fromX, tx, p), lerp(s.fromY, ty, p) + Math.sin(p * Math.PI) * 3, lerp(s.fromZ, tz, p));
        this.camera.rotation.order = 'YXZ';
        this.camera.rotation.set(
          lerp(s.fromPitch, 0, p) - Math.sin(p * Math.PI) * 0.25,
          s.fromYaw + U.angleDiff(s.fromYaw, target.yaw) * p,
          Math.sin(p * Math.PI) * 0.12
        );
        this.camera.fov = 75 + Math.sin(p * Math.PI) * 12;
        this.camera.updateProjectionMatrix();
        if (this.fx && Math.random() < 0.7) {
          this.fx.additive.spawn({
            pos: { x: this.camera.position.x + (Math.random() - 0.5) * 1.5, y: this.camera.position.y + (Math.random() - 0.5) * 1.5, z: this.camera.position.z + (Math.random() - 0.5) * 1.5 },
            vel: { x: (Math.random() - 0.5) * 2, y: Math.random() * 2, z: (Math.random() - 0.5) * 2 },
            life: 0.5, size0: 0.14, size1: 0.01, color0: 0x6ff2ff, color1: 0x0a2a40,
            alpha0: 0.8, alpha1: 0, grav: 0, drag: 1,
          });
        }
        if (this.hud) this.hud.updateCinematic(clamp(s.t / s.dur, 0, 1), 0);
        if (s.t >= s.dur) {
          if (!target.alive) {
            const alts = this.squad.getReplaceable();
            if (!alts.length) { this.startRespawnMethod('pod'); return; }
            s.target = alts[0];
            s.t = 0;
            s.fromX = this.camera.position.x;
            s.fromY = this.camera.position.y;
            s.fromZ = this.camera.position.z;
            s.fromYaw = this.camera.rotation.y;
            s.fromPitch = this.camera.rotation.x;
            return;
          }
          const yaw = target.yaw;
          target.detachForReplacement();
          this.finishRespawn({ x: target.pos.x, z: target.pos.z, yaw, replacement: true });
        }
      }
    }

    finishRespawn(spawn) {
      if (!this.player) return;
      this.player.respawnAt(spawn.x, spawn.z, spawn.yaw);
      this.player.invulnerable = 2.2;
      this.player.vmRoot.visible = true;
      this.state = 'play';
      this.deathTimer = 0;
      this.dropPod = null;
      this.respawnPlan = null;
      this.respawnSeq = null;
      if (this.podGroup) this.podGroup.visible = false;
      this.setFade(false);
      this.hud.show();
      this.hud.hideCinematic();
      this.hud.hideDeath();
      this.hud.setScope(false);
      this.deployCount++;
      this.hud.setRedeployCount(this.deployCount);
      if (this.audio.ready) {
        this.audio.respawnChord();
        this.audio.setIntensity(0.35);
      }
      this.hud.toast(RD.t(spawn.replacement ? 'redeploy.replace.toast' : 'redeploy.pod.toast'), 'good');
      this.hud.addEvent(RD.t(spawn.replacement ? 'redeploy.event.replace' : 'redeploy.event.pod'), 'good');
      this.player.keys.clear();
      if (!document.pointerLockElement) {
        this.player.forceMouseLook = true;
      }
      this.player._updateCamera(0.016);
    }

    /* ---------------- camera / render ---------------- */
    startLoop() {
      const loop = (now) => {
        this.raf = requestAnimationFrame(loop);
        const elapsed = Math.max(0, (now - this.clockLast) / 1000);
        this.clockLast = now;
        const rawDt = Math.min(0.05, elapsed);
        this.fpsAccum += Math.min(0.5, elapsed);
        this.fpsFrames++;
        if (this.fpsAccum > 0.5) {
          const fps = this.fpsFrames / this.fpsAccum;
          const smoothDt = rawDt || 0.016;
          this.fpsSmooth = U.damp(this.fpsSmooth, fps, 6, smoothDt);
          this.fps = this.fpsSmooth;
          this.fpsAccum = 0;
          this.fpsFrames = 0;
        }
        this.dt = rawDt || 0.016;
        if (this.state === 'boot') {
          if (this.audio.ready) this.audio.update(rawDt, this.camera);
          return;
        }
        try {
          this.update(this.dt);
          this.render(this.dt);
        } catch (err) {
          if (!this._loopErrLogged) {
            this._loopErrLogged = true;
            this.lastError = err;
            console.error('[loop] update/render failed: ' + (err && err.stack ? err.stack : err));
          }
        }
      };
      this.raf = requestAnimationFrame(loop);
    }

    update(dt) {
      if (!this.ready) return;
      this.time += dt;

      if (this.state === 'paused') return;
      if (this.state === 'radar') {
        if (this.audio.ready) this.audio.update(dt, this.camera);
        return;
      }

      this.world.update(dt);
      if (this.mech) this.mech.update(dt);
      if (this.squad) this.squad.update(dt);
      if (this.mission) this.mission.update(dt);
      this.updateArtillery(dt);

      if (this.state === 'play') {
        this.player.update(dt);
      } else if (this.state === 'dead') {
        this.updateDeath(dt);
      } else if (this.state === 'respawn') {
        this.updateRespawn(dt);
      } else if (this.state === 'intro') {
        this.updateDropPod(dt);
      }

      if (this.state === 'play' || this.state === 'dead') {
        if (this.hud) this.hud.update(dt);
      }
      if (this.state === 'play' || this.state === 'intro' || this.state === 'dead' || this.state === 'respawn') {
        this.fx.update(dt, this.camera);
      }
      if (this.audio.ready) {
        this.audio.update(dt, this.camera);
        const d = this.mech ? this.camera.position.distanceTo(this.mech.pos) : 50;
        const intensity = clamp(1 - d / 65, 0, 1);
        this.audio.setIntensity(this.state === 'play' ? intensity : intensity * 0.5);
      }
      if (this.state === 'play' || this.state === 'dead' || this.state === 'respawn' || this.state === 'intro') {
        this.fx.applyCameraShake(this.camera);
      }
      this.updateQuality(dt);
    }

    updateQuality(dt) {
      if (this.isAutomated) return;
      this.qualityTimer += dt;
      if (this.qualityTimer < 6) return;
      this.qualityTimer = 0;
      if (this.fps < 42 && this.qualityLevel < 2) {
        this.qualityLevel++;
        if (this.qualityLevel === 1) {
          this.pixelCap = 1.2;
          this.onResize();
          if (this.postfx) this.postfx.setQuality(0.8);
        } else {
          this.renderer.shadowMap.enabled = false;
          this.pixelCap = 1.0;
          this.onResize();
          if (this.postfx) { this.postfx.setQuality(0.6); this.postfx.bloomStrength = 0.65; }
        }
      } else if (this.fps > 58 && this.qualityLevel > 0 && this.qualityTimer > 20) {
        // do not aggressively raise quality; keep stable
      }
    }

    render(dt) {
      if (this.state === 'radar') return;
      const r = this.renderer;
      r.info.reset();
      if (this.postfx && this.postfx.enabled) {
        this.postfx.render(dt);
      } else {
        r.setRenderTarget(null);
        r.render(this.scene, this.camera);
      }
    }

    /* ---------------- pause ---------------- */
    pauseGame() {
      if (this.state !== 'play') return;
      this.state = 'paused';
      this.player.keys.clear();
      this.player.mouseDown = false;
      this.player.aimDown = false;
      this.player._updateAds();
      this.hud.setScope(false);
      this.dom.pause.classList.remove('is-hidden');
      if (this.audio.ready) this.audio.setLowHealth(false);
    }

    resumeGame(requestLock = true) {
      if (this.state !== 'paused') return;
      this.dom.pause.classList.add('is-hidden');
      this.state = 'play';
      if (this.audio.ready) this.audio.resume();
      if (requestLock && this.canvas.requestPointerLock) {
        try {
          const p = this.canvas.requestPointerLock();
          if (p && p.catch) p.catch(() => { if (this.player) this.player.forceMouseLook = true; });
        } catch (e) {
          if (this.player) this.player.forceMouseLook = true;
        }
      }
    }

    /* ---------------- combat helpers ---------------- */
    getCombatTargets() {
      const list = [];
      const p = this.player;
      if (p && p.alive) {
        list.push({
          kind: 'player', obj: p,
          pos: new T.Vector3(p.pos.x, p.pos.y + 1.0, p.pos.z),
          radius: 0.62,
        });
      }
      for (const s of this.soldiers) {
        if (!s.alive) continue;
        list.push({
          kind: 'soldier', obj: s,
          pos: new T.Vector3(s.pos.x, s.pos.y + 1.0, s.pos.z),
          radius: 0.58,
        });
      }
      if (this.mission && this.mission.state === 'active' && this.world.battery) {
        const b = this.world.battery;
        list.push({
          kind: 'battery', obj: b,
          pos: new T.Vector3(b.pos.x, b.pos.y + 1.3, b.pos.z),
          radius: 2.1,
        });
      }
      return list;
    }

    applyDamageToTarget(t, amount, point, opts = {}) {
      if (!t) return;
      const label = opts.label || RD.t('damage.mechFire');
      if (t.kind === 'player') {
        t.obj.damage(amount, point, label, opts.knockback || 0);
      } else if (t.kind === 'soldier') {
        t.obj.damage(amount, point, 'mech');
        if (opts.knockback && point && t.obj.applyPush) {
          const dx = t.pos.x - point.x, dz = t.pos.z - point.z;
          const d = Math.hypot(dx, dz);
          if (d > 0.001) t.obj.applyPush(dx / d, dz / d, opts.knockback * 0.8);
        }
      } else if (t.kind === 'battery') {
        if (this.mission) this.mission.damageBattery(amount, point);
      }
    }

    applyRadialDamage(center, radius, damage, opts = {}) {
      const targets = this.getCombatTargets();
      for (const t of targets) {
        const d = Math.hypot(t.pos.x - center.x, t.pos.z - center.z);
        if (d > radius + t.radius) continue;
        const falloff = 1 - clamp(d / (radius + t.radius), 0, 1) * 0.55;
        const dmg = damage * falloff;
        this.applyDamageToTarget(t, dmg, center, {
          label: opts.label || RD.t('damage.explosion'),
          knockback: (opts.knockback || 0) * falloff,
        });
      }
      if (this.fx && opts.effects !== false) {
        this.fx.dustBurst(center, 12, radius * 0.4);
      }
    }

    applyExplosionDamage(center, radius, damage, source, opts = {}) {
      if (source === 'artillery') {
        // Orbital fire is a suppression barrage: it shoves infantry away,
        // never wounds them, but still damages the warform.
        this.applyRadialRepulsion(center, radius, 18);
        if (this.mech && !this.mech.overloaded) {
          const chest = this.mech.getChestPos();
          const d = chest.distanceTo(center);
          if (d < radius + 1.2) {
            const falloff = 1 - clamp(d / (radius + 1.2), 0, 1) * 0.55;
            this.mech.takeDamage(damage * falloff * 0.45, 'chest', center);
          }
        }
        return;
      }
      const targets = this.getCombatTargets();
      for (const t of targets) {
        if (source === 'player') continue; // no friendly fire from the player's explosives
        if (source === 'artillery' && t.kind === 'battery') continue; // orbital fire targets people, not the node
        if (t.kind === 'battery' && (!this.mission || this.mission.state !== 'active')) continue;
        const d = Math.hypot(t.pos.x - center.x, t.pos.z - center.z);
        if (d > radius + t.radius) continue;
        const falloff = 1 - clamp(d / (radius + t.radius), 0, 1) * 0.6;
        this.applyDamageToTarget(t, damage * falloff, center, {
          label: opts.label || RD.t('damage.explosion'),
          knockback: opts.knockback !== undefined ? opts.knockback * falloff : 8 * falloff,
        });
      }
      if (source === 'world' || source === 'player' || source === 'artillery') {
        if (this.mech && !this.mech.overloaded) {
          const chest = this.mech.getChestPos();
          const d = chest.distanceTo(center);
          if (d < radius + 1.2) {
            const falloff = 1 - clamp(d / (radius + 1.2), 0, 1) * 0.55;
            this.mech.takeDamage(damage * falloff * (source === 'artillery' ? 0.45 : 1), 'chest', center);
          }
        }
      }
    }

    applyRadialRepulsion(center, radius, strength) {
      const targets = this.getCombatTargets();
      for (const t of targets) {
        if (!t.obj || t.kind === 'battery') continue;
        if (t.kind === 'player' && !t.obj.alive) continue;
        if (t.kind === 'soldier' && !t.obj.alive) continue;
        const dx = t.pos.x - center.x, dz = t.pos.z - center.z;
        const d = Math.hypot(dx, dz);
        if (d > radius || d < 0.001) continue;
        const falloff = 1 - d / radius;
        const nx = dx / d, nz = dz / d;
        if (t.kind === 'player') {
          t.obj.velocity.x += nx * strength * falloff;
          t.obj.velocity.z += nz * strength * falloff;
          t.obj.vy = Math.max(t.obj.vy, 2.2 + falloff * 2.8);
          t.obj.onGround = false;
        } else if (t.kind === 'soldier') {
          t.obj.applyPush(nx, nz, strength * falloff);
        }
      }
    }

    /* ---------------- orbital / field artillery ---------------- */
    updateArtillery(dt) {
      if (!this.mech) return;
      this.artilleryTimer -= dt;
      if (this.artilleryTimer <= 0) {
        this.fireArtilleryVolley();
        this.artilleryTimer = 6.5 + Math.random() * 5.5;
      }
      for (const shell of this.artilleryShells) {
        if (shell.delay > 0) {
          shell.delay -= dt;
          shell.group.visible = false;
          continue;
        }
        shell.group.visible = true;
        shell.t += dt;
        shell.pos.addScaledVector(shell.vel, dt);
        shell.group.position.copy(shell.pos);
        // leave a bright smoke trail
        if (this.fx && Math.random() < 0.8) {
          this.fx.additive.spawn({
            pos: { x: shell.pos.x, y: shell.pos.y, z: shell.pos.z },
            vel: { x: (Math.random() - 0.5) * 1.5, y: 2 + Math.random() * 2, z: (Math.random() - 0.5) * 1.5 },
            life: 0.35 + Math.random() * 0.35,
            size0: 0.35, size1: 0.03,
            color0: 0xffb060, color1: 0x501200,
            alpha0: 0.85, alpha1: 0, grav: 0, drag: 1.2,
          });
        }
        if (this.fx && Math.random() < 0.5) {
          this.fx.smokeBurst(shell.pos, 1, 1.6, 0x3a3530, 1.3);
        }
        const ground = this.world.heightAt(shell.pos.x, shell.pos.z);
        if (shell.pos.y <= ground + 0.6 || shell.t > 8) {
          shell.hit = true;
          const p = { x: shell.pos.x, y: ground + 0.2, z: shell.pos.z };
          if (this.fx) {
            this.fx.explosion(p, 2.1, { silent: true });
            this.fx.dustBurst({ x: p.x, y: ground, z: p.z }, 26, 3.6);
            this.fx.ring({ x: p.x, y: ground + 0.06, z: p.z }, 1, 11, 0xffa060, 0.75, 0.7);
            this.fx.shake(0.45);
          }
          if (this.audio) this.audio.explosion(p, 2.0);
          this.applyExplosionDamage(p, 9.5, 125, 'artillery', { label: RD.t('damage.artillery') });
          if (this.hud) this.hud.addEvent(RD.t('event.artilleryImpact'), 'warn');
        }
      }
      for (let i = this.artilleryShells.length - 1; i >= 0; i--) {
        const s = this.artilleryShells[i];
        if (s.hit) {
          s.group.traverse((o) => {
            if (o.geometry) o.geometry.dispose();
            if (o.material) o.material.dispose();
          });
          if (s.group.parent) s.group.parent.remove(s.group);
          this.artilleryShells.splice(i, 1);
        }
      }
    }

    fireArtilleryVolley() {
      const mech = this.mech;
      if (!mech) return;
      const count = 2 + ((Math.random() * 2) | 0);
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const r = Math.random() * 11;
        const tx = mech.pos.x + Math.cos(ang) * r;
        const tz = mech.pos.z + Math.sin(ang) * r;
        const gy = this.world.heightAt(tx, tz);
        const target = new T.Vector3(tx, gy, tz);
        // Bias the entry vector toward the player's camera so the fall is visible.
        const cam = this.camera.position;
        let ox = cam.x - tx, oz = cam.z - tz;
        const ol = Math.hypot(ox, oz) || 1;
        ox = (ox / ol) * (24 + Math.random() * 18);
        oz = (oz / ol) * (24 + Math.random() * 18);
        const start = new T.Vector3(tx + ox, gy + 58, tz + oz);
        const dir = target.clone().sub(start).normalize();
        const group = new T.Group();
        const shellMesh = new T.Mesh(
          new T.CylinderGeometry(0.26, 0.42, 2.1, 7),
          new T.MeshBasicMaterial({ color: 0xffa050, toneMapped: false })
        );
        shellMesh.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir);
        group.add(shellMesh);
        const trail = new T.Mesh(
          new T.CylinderGeometry(1.1, 0.1, 11, 6, 1, true),
          new T.MeshBasicMaterial({
            color: 0xff7a32, transparent: true, opacity: 0.32,
            blending: T.AdditiveBlending, depthWrite: false,
            toneMapped: false, side: T.DoubleSide,
          })
        );
        trail.quaternion.copy(shellMesh.quaternion);
        trail.position.copy(dir).multiplyScalar(-5);
        group.add(trail);
        const glow = U.makeSprite(U.glowTexture(64), 0xffb060, 0.9);
        glow.scale.setScalar(8);
        group.add(glow);
        group.position.copy(start);
        group.visible = false;
        this.scene.add(group);
        const speed = 72 + Math.random() * 16;
        this.artilleryShells.push({
          group, pos: start, vel: dir.multiplyScalar(speed), target,
          delay: i * 0.28, t: 0, hit: false,
          radius: 9.5, damage: 125,
        });
        if (this.audio) this.audio.artilleryIncoming(target, 1.2 + i * 0.28);
      }
      if (this.hud) this.hud.addEvent(RD.t('event.artilleryIncoming'), 'warn');
    }

    startMission() {
      if (this.mission) return this.mission.start();
      return false;
    }

    onMechOverload() {
      if (this.hud) {
        this.hud.toast(RD.t('event.mechOverloadToast'), 'good');
        this.hud.addEvent(RD.t('event.mechOverload'), 'good');
        this.hud.say(RD.t('radio.command'), RD.t('radio.overload'), 5, 'radio.overload');
      }
      if (this.audio.ready) this.audio.missionStart();
    }

    onMechReboot() {
      if (this.hud) {
        this.hud.toast(RD.t('event.mechRebootToast'), 'warn');
        this.hud.addEvent(RD.t('event.mechReboot'), 'bad');
      }
    }

    /* ---------------- debug API ---------------- */
    registerDebug() {
      window.RD.game = this;
      window.RD.debug = {
        game: this,
        ready: () => this.ready,
        start: () => this.startGame(),
        skipIntro: () => {
          if (this.state === 'intro' && this.dropPod) {
            this.dropPod.t = this.dropPod.dur;
          }
        },
        finishIntroNow: () => {
          if (!this.introSpawn) return false;
          this.dropPod = null;
          if (this.podGroup) this.podGroup.visible = false;
          if (this.hud) this.hud.hideCinematic();
          this.finishIntro(this.introSpawn.x, this.introSpawn.z, this.player ? this.player.yaw : 0);
          this.state = 'play';
          return true;
        },
        state: () => ({
          state: this.state,
          ready: this.ready,
          player: this.player ? {
            alive: this.player.alive,
            hp: this.player.hp,
            x: this.player.pos.x, y: this.player.pos.y, z: this.player.pos.z,
            yaw: this.player.yaw, pitch: this.player.pitch, slot: this.player.slot,
            mounted: !!this.player.mountedTurret,
          } : null,
          mech: this.mech ? {
            state: this.mech.state,
            label: this.mech.stateLabel,
            hp: this.mech.hp,
            x: this.mech.pos.x, z: this.mech.pos.z,
            target: this.mech.target ? this.mech.target.kind : null,
            skill: this.mech.skillId,
          } : null,
          soldiers: this.squad ? this.squad.aliveCount() : 0,
          mission: this.mission ? this.mission.state : null,
          fps: this.fps,
          calls: this.renderer ? this.renderer.info.render.calls : 0,
        }),
        teleport: (x, z, yaw) => {
          if (!this.player) return;
          this.player.pos.set(x, this.world.heightAt(x, z), z);
          if (yaw !== undefined) this.player.yaw = yaw;
          this.player._updateCamera(0.016);
        },
        look: (yaw, pitch) => {
          if (!this.player) return;
          this.player.yaw = yaw;
          this.player.pitch = pitch;
          this.player._updateCamera(0.016);
        },
        killPlayer: () => { if (this.player) this.player.damage(999, this.player.pos, RD.t('damage.debug')); },
        healPlayer: () => { if (this.player) this.player.hp = this.player.maxHp; },
        forceSkill: (id) => {
          if (!this.mech) return;
          const def = RD.MECH_SKILLS.find((s) => s.id === id);
          if (def) { this.mech.endSkill(); this.mech.startSkill(def); }
        },
        teleportMech: (x, z) => {
          if (!this.mech) return;
          this.mech.pos.set(x, this.world.heightAt(x, z), z);
          this.mech.root.position.copy(this.mech.pos);
        },
        startMission: () => this.startMission(),
        giveWeapon: (type) => {
          if (!this.player) return;
          const def = RD.WEAPONS[type];
          if (!def) return;
          const idx = 1;
          this.player.weapons[idx] = { id: type, mag: def.mag, reserve: def.reserve };
          this.player.switchSlot(idx);
        },
        setState: (s) => { this.state = s; },
        advance: (seconds) => {
          const step = 1 / 60;
          const n = Math.max(1, Math.ceil(seconds / step));
          for (let i = 0; i < n; i++) this.update(step);
          this.render(step);
          return this.state;
        },
        renderNow: () => { this.render(0.016); },
        hideRadar: () => { this.dom.radar.style.display = 'none'; this.state = 'play'; this.hud.show(); },
        inspectMech: (dist = 4.2, side = 0) => {
          if (!this.mech) return false;
          this.state = 'paused';
          if (this.dom.pause) this.dom.pause.classList.add('is-hidden');
          if (this.player) this.player.vmRoot.visible = false;
          const mech = this.mech;
          const gy = this.world.heightAt(mech.pos.x, mech.pos.z);
          let px = mech.pos.x + dist * 0.72 + side;
          let pz = mech.pos.z + dist * 0.72;
          if (this.world.pointBlocked(px, pz, gy + 1.2, 0.5)) {
            px = mech.pos.x - dist * 0.75;
            pz = mech.pos.z + dist * 0.7;
          }
          this.camera.position.set(px, gy + 1.9, pz);
          this.camera.rotation.order = 'YXZ';
          this.camera.lookAt(mech.pos.x, gy + 1.05, mech.pos.z);
          this.camera.fov = 52;
          this.camera.updateProjectionMatrix();
          this.camera.updateMatrixWorld(true);
          this.render(0.016);
          return { camera: this.camera.position.toArray(), mech: [mech.pos.x, gy, mech.pos.z] };
        },
        hideHud: () => { if (this.hud) this.hud.hide(); },
        showHud: () => { if (this.hud) this.hud.show(); },
        setTimeScale: (s) => { this.timeScale = s; },
        overview: (x = 0, y = 105, z = 115) => {
          this.state = 'paused';
          if (this.dom.pause) this.dom.pause.classList.add('is-hidden');
          if (this.player) this.player.vmRoot.visible = false;
          this.camera.position.set(x, y, z);
          this.camera.rotation.order = 'YXZ';
          this.camera.lookAt(0, 0, 0);
          this.camera.fov = 55;
          this.camera.updateProjectionMatrix();
          this.camera.updateMatrixWorld(true);
          this.render(0.016);
          return true;
        },
      };
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    try {
      new Game();
    } catch (err) {
      console.error('[boot] catastrophic failure', err);
      const hint = document.getElementById('hintMain');
      if (hint) hint.textContent = RD.t('boot.failed') + ': ' + (err && err.message ? err.message : err);
    }
  });
})();
