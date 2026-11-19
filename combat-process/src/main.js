// ---------------------------------------------------------------------------
// COMBAT PROCESS — main game orchestration
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { Boot } from './boot.js';
import { AsciiRenderer } from './ascii.js';
import { audio } from './audio.js';
import { World } from './world.js';
import { FX } from './fx.js';
import { EnemyManager } from './enemies.js';
import { Player } from './player.js';
import { HUD } from './hud.js';
import { Input } from './input.js';
import { Boss } from './boss.js';
import { t, setLang, sectorName, getLang } from './i18n.js';
import { makeRng, randInt, clamp } from './utils.js';

const STORE_BEST = 'cp.best';
const STORE_LANG = 'cp.lang';
const STORE_SENS = 'cp.sens';
const STORE_VOL = 'cp.vol';

function readStore(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : v;
  } catch (e) {
    return fallback;
  }
}
function writeStore(key, value) {
  try { localStorage.setItem(key, String(value)); } catch (e) {}
}

class Game {
  constructor() {
    this.state = 'boot';
    this.whitebox = false;
    this.floor = 1;
    this.best = parseInt(readStore(STORE_BEST, '0'), 10) || 0;
    this.bestAtStart = this.best;
    this.newRecord = false;
    this.time = 0;
    this.fps = 60;
    this.deathT = 0;
    this.inRide = false;
    this.waveIndex = 0;
    this.wavesTotal = 3;
    this.waveState = 'idle';
    this.waitT = 0;
    this.scanT = 0;
    this.betweenT = 0;
    this.floorKind = 'normal';
    this.specialType = 'melee';
    this.bossBarHideT = 0;
    this.bossSummonT = 0;
    this.specialRewards = new Set();
    this.last = performance.now();
    this.lockedAt = 0;
    this.rng = makeRng((Date.now() ^ 0x9e3779b9) >>> 0);
    this.kills = 0;
    this.runStart = performance.now();
    this.god = false;

    const lang = readStore(STORE_LANG, '');
    if (lang === 'zh' || lang === 'en') setLang(lang);

    this._initThree();
    this._initSystems();
    this._initBoot();
    this._bindWindow();

    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // =========================================================================
  // initialization
  // =========================================================================
  _initThree() {
    const canvas = document.getElementById('gl');
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x02040a, 1);

    this.scene = new THREE.Scene();
    this.scene.background = null;
    this.camera = new THREE.PerspectiveCamera(76, window.innerWidth / window.innerHeight, 0.08, 150);
    this.camera.rotation.order = 'YXZ';
    this.camera.position.set(0, 1.62, 26);
    this.scene.add(this.camera);

    this.ascii = new AsciiRenderer(this.renderer);
    this.ascii.resize(window.innerWidth, window.innerHeight);
  }

  _initSystems() {
    this.audio = audio;
    this.fx = new FX(this.scene);
    this.fx.setAsciiMode(true);
    this.world = new World(this.scene, audio);
    this.enemies = new EnemyManager({
      scene: this.scene,
      world: this.world,
      fx: this.fx,
      audio,
      onKill: (e) => this._onKill(e),
      onPickup: (kind, amount) => this._onPickup(kind, amount),
    });

    this.hud = new HUD({
      onResume: () => this.resume(),
      onRestart: () => this.fullReboot(),
      onBios: () => this.returnToBios(),
      onLanguage: (l) => this.setLanguage(l),
      onSensitivity: (v) => this.setSensitivity(v),
      onVolume: (v) => this.setVolume(v),
      onMute: (m) => this.setMuted(m),
      onEngage: () => this.engage(),
      onRetry: () => this.retryFloor(),
      onFullReboot: () => this.fullReboot(),
    });

    this.input = new Input(this.canvas, {
      onLockChange: (locked) => this._onLockChange(locked),
      onPauseKey: () => this._onPauseKey(),
    });

    this.player = new Player({
      camera: this.camera,
      world: this.world,
      enemies: this.enemies,
      fx: this.fx,
      audio,
      input: this.input,
      hud: this.hud,
      scene: this.scene,
      callbacks: { onDeath: () => this._onDeath() },
    });
    this.enemies.setPlayer(this.player);
    this.player.setAspect(window.innerWidth / window.innerHeight);

    this.boss = new Boss({
      scene: this.scene,
      world: this.world,
      fx: this.fx,
      audio,
      onEvent: (type, data) => this._onBossEvent(type, data),
    });
    this.player.boss = this.boss;

    this.world.onRideStart = () => this._onRideStart();
    this.world.onRideArrive = (floor) => this._onRideArrive(floor);

    // settings
    const sens = parseFloat(readStore(STORE_SENS, '1')) || 1;
    const vol = parseFloat(readStore(STORE_VOL, '0.65'));
    this.hud.setSensitivity(clamp(sens, 0.4, 2.4));
    this.player.sensitivity = 0.0022 * clamp(sens, 0.4, 2.4);
    this.hud.setVolume(isNaN(vol) ? 0.65 : clamp(vol, 0, 1));
    audio.setVolume(isNaN(vol) ? 0.65 : clamp(vol, 0, 1));

    this.hud.showHud(false);
    this._exposeDebug();
  }

  _initBoot() {
    this.state = 'boot';
    this.input.enabled = false;
    document.body.classList.add('state-boot');
    this.hud.showHud(false);
    this.hud.showPause(false);
    this.hud.hideDeath();
    this.hud.showEngage(false);
    this.boot = new Boot({
      best: this.best,
      onAccept: () => {
        audio.init();
        this.audioUnlocked = true;
        this.input.requestLock();
      },
      onStart: () => this.onBootStart(),
    });
    this.boot.start();
  }

  _bindWindow() {
    window.addEventListener('resize', () => this._resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.pause();
    });
    const unlock = () => {
      audio.init();
      this.audioUnlocked = true;
    };
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
  }

  _resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.player.setAspect(w / h);
    this.ascii.resize(w, h);
  }

  // =========================================================================
  // boot → game
  // =========================================================================
  onBootStart() {
    if (this.boot) {
      this.boot.destroy();
      this.boot = null;
    }
    document.body.classList.remove('state-boot');
    this.audio.init();
    audio.setVolume(this.hud.volume / 100);
    this.input.enabled = true;
    this.state = 'playing';
    this.hud.applyLanguage();
    this.hud.showHud(true);
    this.hud.showPause(false);
    this.hud.hideDeath();
    this._startNewRun();
    if (!this.input.locked) {
      setTimeout(() => {
        if (this.state === 'playing' && !this.input.locked) this.hud.showEngage(true);
      }, 400);
    }
  }

  forceStart() {
    if (this.boot) {
      this.boot.destroy();
      this.boot = null;
    }
    document.body.classList.remove('state-boot');
    audio.init();
    this.input.enabled = true;
    this.state = 'playing';
    this.hud.applyLanguage();
    this.hud.showHud(true);
    this.hud.showPause(false);
    this.hud.hideDeath();
    this._startNewRun();
  }

  _startNewRun() {
    this.floor = 1;
    this.kills = 0;
    this.enemies.kills = 0;
    this.runStart = performance.now();
    this.bestAtStart = this.best;
    this.newRecord = false;
    this.inRide = false;
    this.deathT = 0;
    this.rng = makeRng((Date.now() ^ 0x51ed270b) >>> 0);
    this.floorKind = 'normal';
    this.specialType = 'melee';
    this.bossBarHideT = 0;
    this.bossSummonT = 0;
    this.specialRewards = new Set();
    if (this.boss) { this.boss.stop(); this.hud.hideBoss(); }
    if (this.whitebox) {
      this.whitebox = false;
      this.world.setWhitebox(false);
      this.enemies.setWhitebox(false);
      this.hud.setMode(false);
    }
    this.world.loadFloor(1, true);
    this.enemies.clearAll();
    this.fx.clear();
    const spawn = this.world.getPlayerSpawn(this.rng);
    this.player.resetRun(spawn);
    this.player.alive = true;
    this.hud.setFloor(1);
    this.hud.setWave(0, this.wavesForFloor(1));
    this.player.setFloor(1, false);
    this.hud.bannerBig('FLOOR 01', sectorName(1), 'good');
    this.hud.log(t('toast.welcome'), '');
    this.beginFloor(1, 1.4);
    if (!this.input.locked) this.hud.showEngage(true);
  }

  beginFloor(floor, delay = 1.4) {
    const kind = this.getFloorKind(floor);
    this.floorKind = kind;
    this.waveIndex = 0;
    this.wavesTotal = kind === 'normal' ? this.wavesForFloor(floor) : 1;
    this.waveState = kind === 'boss' ? 'boss' : 'wait';
    this.waitT = kind === 'boss' ? 0 : delay;
    this.scanT = 0;
    this.betweenT = 0;
    this.inRide = false;
    this.bossBarHideT = 0;
    this.bossSummonT = 5;
    if (kind === 'special') this.specialType = this.rng.pick(['melee', 'ranged', 'drone']);
    this.hud.setFloor(floor);
    this.hud.setWave(kind === 'boss' ? 1 : 0, this.wavesTotal);
    this.hud.setHostiles(0);
    this.player.setFloor(floor, true);

    if (kind === 'boss') {
      this.enemies.clearAll();
      this.fx.clear();
      this.hud.showBoss();
      this.boss.start(floor);
      this.hud.setWave(1, 1);
      this.hud.bannerBig(t('boss.intro'), t('boss.objective1'), 'warn');
      this.hud.log(t('toast.bossIntro'), 'warn');
      this.fx.ring(0, 0.1, 12, 0xff3b52, 10, 0.9);
    } else {
      if (this.boss && (this.boss.active || this.boss.dead)) this.boss.stop();
      this.hud.hideBoss();
      if (kind === 'special') {
        this.hud.setWave(0, 1);
      }
    }
  }

  getFloorKind(floor) {
    if (floor % 10 === 0) return 'boss';
    if (floor % 5 === 0) return 'special';
    return 'normal';
  }

  wavesForFloor(floor) {
    return Math.min(5, 3 + Math.floor((floor - 1) / 3));
  }

  waveSizeForFloor(floor) {
    return Math.min(20, randInt(3, 5) + Math.floor((floor - 1) / 3));
  }

  // =========================================================================
  // sim
  // =========================================================================
  update(dt) {
    this.time += dt;
    if (this.input.pressed('KeyM')) this.toggleMute();
    if (this.state === 'playing' && this.input.pressed('KeyP')) this.toggleWhitebox();
    if (this.inRide && !this.world.ride && this.state === 'playing') this.inRide = false;

    if (this.state === 'playing') {
      this.player.update(dt);
      if (this.state !== 'playing') return;
      const simDt = dt * this.player.timeWarp;
      this.enemies.update(simDt);
      if (this.boss) this.boss.update(simDt, this.player);
      if (this.floorKind === 'boss' && this.boss && this.boss.active && this.boss.phase === 2) {
        this.bossSummonT -= simDt;
        if (this.bossSummonT <= 0) {
          this.bossSummonT = 5;
          const room = 20 - this.enemies.aliveCount();
          if (room > 0) {
            const n = Math.min(5, room);
            this.enemies.spawnWave(n, this.floor, this.rng);
            this.hud.toast(t('boss.summon', { n }), 'warn');
            this.hud.log(t('boss.summon', { n }), 'warn');
            this.audio.play('summon');
          }
        }
      }
      if (this.bossBarHideT > 0) {
        this.bossBarHideT -= dt;
        if (this.bossBarHideT <= 0) this.hud.hideBoss();
      }
      this.world.update(dt, this.player.pos);
      this.fx.update(simDt);
      this.ascii.update(dt);
      this._updateWaves(dt);
      this._checkElevator();
      this._updateHud();
    } else if (this.state === 'dying') {
      this.deathT -= dt;
      this.world.update(dt, this.player.pos);
      this.fx.update(dt);
      this.ascii.update(dt);
      this._updateHud();
      if (this.deathT <= 0) this._showDeath();
    } else if (this.state === 'paused' || this.state === 'dead') {
      this.ascii.update(dt * 0.25);
      this._updateHud();
    }
  }

  _updateWaves(dt) {
    if (this.inRide) return;
    if (this.floorKind === 'boss') return;
    if (this.waveState === 'wait') {
      this.waitT -= dt;
      if (this.waitT <= 0) this._beginScan();
    } else if (this.waveState === 'scan') {
      this.scanT -= dt;
      if (this.scanT <= 0) this._startWave(1);
    } else if (this.waveState === 'active') {
      if (this.enemies.aliveCount() === 0) this._onWaveCleared();
    } else if (this.waveState === 'between') {
      this.betweenT -= dt;
      if (this.betweenT <= 0) {
        if (this.waveIndex >= this.wavesTotal) this._onFloorCleared();
        else this._startWave(this.waveIndex + 1);
      }
    }
  }

  _beginScan() {
    this.waveState = 'scan';
    this.scanT = 1.9;
    this.fx.scan(this.player.pos.x, this.player.pos.y, this.player.pos.z, 0x7cffb2);
    this.audio.play('scan');
    this.hud.bannerBig(t('hud.scan'), t('hud.hostiles'), '');
    this.hud.log(t('toast.scan'), 'dim');
  }

  _startWave(n) {
    this.waveIndex = n;
    this.waveState = 'active';
    if (this.floorKind === 'special' && n === 1) {
      const types = new Array(20).fill(this.specialType);
      this.enemies.spawnList(types, this.floor, this.rng, 0);
      this.hud.setWave(1, 1);
      this.hud.bannerBig(t('hud.specialWave'), t('enemy.' + this.specialType), 'warn');
      this.hud.log(t('toast.specialWave', { type: t('enemy.' + this.specialType) }), 'warn');
      this.audio.play('wave');
      this.audio.play('alarm');
      return;
    }
    const count = this.waveSizeForFloor(this.floor);
    this.enemies.spawnWave(count, this.floor, this.rng);
    this.hud.setWave(n, this.wavesTotal);
    this.hud.bannerBig(t('hud.waveIncoming', { n, total: this.wavesTotal }), '', 'warn');
    this.hud.log(t('toast.waveIncoming', { n, total: this.wavesTotal }), 'warn');
    this.audio.play('wave');
  }

  _onWaveCleared() {
    this.player.heal(8);
    this.player.addMemory(8);
    this.hud.bannerBig(t('hud.waveClear', { n: this.waveIndex }), '', 'good');
    this.hud.log(t('toast.waveClear', { n: this.waveIndex }), 'good');
    this.audio.play('clear');
    if (this.waveIndex >= this.wavesTotal) {
      this.waveState = 'between';
      this.betweenT = 0.85;
    } else {
      this.waveState = 'between';
      this.betweenT = 1.65;
    }
  }

  _onFloorCleared() {
    if (this.waveState === 'cleared') return;
    this.waveState = 'cleared';
    this.world.setCleared(true);
    this.player.heal(12);
    this.player.addMemory(15);
    if (this.floorKind === 'special' && !this.specialRewards.has(this.floor)) {
      this.specialRewards.add(this.floor);
      this.player.gainMemoryCapacity(50);
      this.hud.toast(t('hud.memoryCap', { max: this.player.maxMemory }), 'good');
      this.hud.log(t('hud.memoryCap', { max: this.player.maxMemory }), 'good');
    }
    this.hud.bannerBig(t('hud.sectorClear'), t('hud.elevatorOpen'), 'good');
    this.hud.log(t('toast.sectorClear'), 'good');
    this.audio.play('clear');
    this._saveBest(this.floor);
  }

  _checkElevator() {
    if (this.inRide || !this.world.cleared || this.world.needsExit) return;
    if (this.world.isInsideElevator(this.player.pos)) {
      if (this.world.requestRide()) {
        this.inRide = true;
        this.hud.bannerBig(t('hud.elevatorEngaged'), t('hud.ascending'), 'good');
        this.hud.log(t('hud.elevatorTravel', { n: this.floor + 1 }), '');
        this.audio.play('elevator');
      }
    }
  }

  _onRideStart() {
    this.inRide = true;
    this.audio.play('door');
  }

  _onRideArrive(floor) {
    this.inRide = false;
    this.floor = floor;
    this.enemies.clearAll();
    this.player.setFloor(floor, true);
    this.hud.setFloor(floor);
    this.hud.bannerBig('FLOOR ' + String(floor).padStart(2, '0'), sectorName(floor), 'good');
    this.hud.log(t('toast.floorReached', { n: floor, name: sectorName(floor) }), 'good');
    this.audio.play('ding');
    if (floor > this.bestAtStart) {
      this.newRecord = true;
      this.hud.toast(t('toast.newRecord', { n: floor }), 'warn');
    }
    this._saveBest(floor);
    this.beginFloor(floor, 1.6);
  }

  _saveBest(floor) {
    if (floor > this.best) {
      this.best = floor;
      writeStore(STORE_BEST, floor);
    }
  }

  _updateHud() {
    let objective = t('hud.elevatorLocked');
    let open = false;
    if (this.floorKind === 'boss' && this.boss && this.boss.active) {
      const d = this.boss.hudData;
      this.hud.updateBoss(d);
      objective = d.phase === 1 ? t('boss.objective1') : t('boss.objective2');
    } else if (this.floorKind === 'special' && this.waveState === 'active') {
      objective = t('hud.specialWave');
    } else if (this.inRide) {
      objective = t('hud.elevatorTravel', { n: this.floor + 1 });
    } else if (this.waveState === 'cleared' || this.world.cleared) {
      objective = t('hud.elevatorOpen');
      open = true;
    } else if (this.waveState === 'wait' || this.waveState === 'scan') {
      objective = t('hud.scan');
    }
    if (this.boss && this.boss.dead && this.bossBarHideT > 0) this.hud.updateBoss(this.boss.hudData);
    this.hud.setObjective(objective, open);
    let debug = null;
    if (this.whitebox) {
      const p = this.player;
      debug =
        'WHITEBOX // COLLIDER VIEW\n' +
        'FPS ' + Math.round(this.fps) + '\n' +
        'POS ' + p.pos.x.toFixed(1) + ' ' + p.pos.y.toFixed(1) + ' ' + p.pos.z.toFixed(1) + '\n' +
        'HP ' + Math.round(p.health) + '  MEM ' + Math.round(p.memory) + '\n' +
        'HOSTILES ' + this.enemies.aliveCount() + '  PROJ ' + this.enemies.projectiles.length + '\n' +
        'WAVE ' + this.waveIndex + '/' + this.wavesTotal + '  COLLIDERS ' + this.world.getColliders().length;
    }
    this.hud.update(this.player, this.world, this.enemies, { fps: this.fps, debug });
  }

  _onBossEvent(type, data) {
    if (type === 'battery') {
      this.hud.toast(t('boss.batteries', { n: data.left }), 'warn');
      this.hud.log(t('boss.batteries', { n: data.left }), 'warn');
    } else if (type === 'shieldHit') {
      if (this.time - (this._lastShieldMsg || 0) > 1.1) {
        this._lastShieldMsg = this.time;
        this.hud.toast(t('boss.shieldHit'), 'warn');
      }
    } else if (type === 'phase2') {
      this.hud.bannerBig(t('boss.phase2Banner'), t('boss.objective2'), 'warn');
      this.hud.log(t('boss.phase2Banner'), 'warn');
      this.hud.showBoss();
      this.bossSummonT = 5;
      this.player.addShake(0.5);
      this.audio.play('alarm');
    } else if (type === 'defeated') {
      this._onBossDefeated();
    }
  }

  _onBossDefeated() {
    if (this.waveState === 'bossDead') return;
    this.waveState = 'bossDead';
    this.bossSummonT = 0;
    this.world.setCleared(true);
    this.enemies.killAll();
    this.player.gainDashCharge();
    this.player.heal(30);
    this.player.addMemory(35);
    this.hud.setHostiles(0);
    this.hud.bannerBig(t('boss.defeatBanner'), t('hud.elevatorOpen'), 'good');
    this.hud.log(t('boss.defeatBanner'), 'good');
    this.audio.play('clear');
    this.bossBarHideT = 2.8;
  }

  // =========================================================================
  // death / pause / navigation
  // =========================================================================
  _onDeath() {
    if (this.state !== 'playing') return;
    this.state = 'dying';
    this.deathT = 1.4;
    this.input.enabled = false;
    this._saveBest(this.floor);
    try { document.exitPointerLock(); } catch (e) {}
  }

  _showDeath() {
    this.state = 'dead';
    this.hud.showDeath({
      floor: this.floor,
      kills: this.enemies.kills,
      time: (performance.now() - this.runStart) / 1000,
      record: this.newRecord,
    });
    this.hud.showEngage(false);
  }

  retryFloor() {
    if (this.state !== 'dead') return;
    this.hud.hideDeath();
    this.hud.showPause(false);
    this.state = 'playing';
    this.input.enabled = true;
    this.enemies.clearAll();
    this.fx.clear();
    if (this.boss) { this.boss.stop(); this.hud.hideBoss(); }
    this.bossBarHideT = 0;
    this.bossSummonT = 0;
    this.world.loadFloor(this.floor, true);
    const spawn = this.world.getPlayerSpawn(this.rng);
    this.player.resetForFloor(spawn);
    this.player.setFloor(this.floor, false);
    this.beginFloor(this.floor, 1.0);
    this.hud.showHud(true);
    this.input.requestLock();
    setTimeout(() => {
      if (this.state === 'playing' && !this.input.locked) this.hud.showEngage(true);
    }, 350);
  }

  fullReboot() {
    this.hud.hideDeath();
    this.hud.showPause(false);
    this.hud.showEngage(false);
    this.state = 'playing';
    this.input.enabled = true;
    this._startNewRun();
    this.input.requestLock();
  }

  returnToBios() {
    this.state = 'boot';
    this.input.enabled = false;
    this.hud.showHud(false);
    this.hud.showPause(false);
    this.hud.hideDeath();
    this.hud.showEngage(false);
    try { document.exitPointerLock(); } catch (e) {}
    this.enemies.clearAll();
    this.fx.clear();
    if (this.boss) { this.boss.stop(); this.hud.hideBoss(); }
    this.bossBarHideT = 0;
    this.bossSummonT = 0;
    if (this.boot) {
      this.boot.destroy();
      this.boot = null;
    }
    this._initBoot();
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.enabled = false;
    this.hud.showPause(true);
    this.hud.showEngage(false);
    try { document.exitPointerLock(); } catch (e) {}
    audio.play('ui');
  }

  resume() {
    if (this.state !== 'paused') return;
    this.hud.showPause(false);
    this.state = 'playing';
    this.input.enabled = true;
    this.last = performance.now();
    this.hud.showEngage(false);
    audio.play('ui');
    this.input.requestLock();
    setTimeout(() => {
      if (this.state === 'playing' && !this.input.locked) this.hud.showEngage(true);
    }, 350);
  }

  engage() {
    if (this.state !== 'playing' && this.state !== 'paused') return;
    this.input.requestLock();
    this.hud.showEngage(false);
  }

  _onPauseKey() {
    if (this.state === 'playing') this.pause();
    else if (this.state === 'paused') this.resume();
  }

  _onLockChange(locked) {
    if (locked) {
      this.lockedAt = performance.now();
      this.hud.showEngage(false);
    } else {
      const wasLong = this.lockedAt && performance.now() - this.lockedAt > 500;
      this.lockedAt = 0;
      if (this.state === 'playing') {
        if (wasLong) this.pause();
        else this.hud.showEngage(true);
      }
    }
  }

  // =========================================================================
  // settings / debug
  // =========================================================================
  setLanguage(lang) {
    setLang(lang);
    writeStore(STORE_LANG, lang);
    this.hud.applyLanguage();
    this.hud.setFloor(this.floor);
    this.hud.setWave(this.waveIndex, this.wavesTotal);
    audio.play('ui');
  }

  setSensitivity(v) {
    this.player.sensitivity = 0.0022 * v;
    writeStore(STORE_SENS, v);
  }

  setVolume(v) {
    audio.setVolume(v);
    writeStore(STORE_VOL, v);
  }

  setMuted(m) {
    audio.setMuted(m);
    this.hud.setMuted(m);
  }

  toggleMute() {
    const m = !audio.muted;
    audio.setMuted(m);
    this.hud.setMuted(m);
    this.hud.toast(t(m ? 'menu.mute' : 'menu.unmute'), 'warn');
  }

  toggleWhitebox() {
    this.whitebox = !this.whitebox;
    this.world.setWhitebox(this.whitebox);
    this.enemies.setWhitebox(this.whitebox);
    this.fx.setAsciiMode(!this.whitebox);
    this.hud.setMode(this.whitebox);
    audio.play('ui');
    this.hud.toast(this.whitebox ? t('ui.mode.whitebox') : t('ui.mode.ascii'), 'warn');
  }

  _onKill(enemy) {
    // kills are tracked by the manager; HUD feedback is handled by the hitmarker
  }

  _onPickup(kind, amount) {
    this.hud.toast(t(kind === 'repair' ? 'hud.repair' : 'hud.memGain', { n: amount }), 'good');
    audio.play('pickup');
  }

  debugNextFloor() {
    if (this.boss) { this.boss.stop(); this.hud.hideBoss(); }
    this.bossBarHideT = 0;
    this.bossSummonT = 0;
    this.floor += 1;
    this.world.loadFloor(this.floor, true);
    this.hud.setFloor(this.floor);
    this.enemies.clearAll();
    const spawn = this.world.getPlayerSpawn(this.rng);
    this.player.resetForFloor(spawn);
    this.player.setFloor(this.floor, true);
    this.beginFloor(this.floor, 0.4);
    this.hud.showEngage(false);
    return this.floor;
  }

  _exposeDebug() {
    const g = this;
    window.__CP__ = {
      game: g,
      player: g.player,
      world: g.world,
      enemies: g.enemies,
      hud: g.hud,
      ascii: g.ascii,
      fx: g.fx,
      audio,
      get state() { return g.state; },
      get floor() { return g.floor; },
      get wave() { return { index: g.waveIndex, total: g.wavesTotal, state: g.waveState, alive: g.enemies.aliveCount() }; },
      start: () => g.forceStart(),
      skipBoot: () => g.forceStart(),
      nextFloor: () => g.debugNextFloor(),
      gotoFloor: (n) => { g.floor = Math.max(1, n | 0) - 1; return g.debugNextFloor(); },
      killAll: () => { for (const e of [...g.enemies.enemies]) g.enemies.killEnemy(e); },
      clearWave: () => { for (const e of [...g.enemies.enemies]) g.enemies.killEnemy(e); },
      spawnWave: (n) => g.enemies.spawnWave(n || 3, g.floor, g.rng),
      spawnList: (types) => g.enemies.spawnList(types, g.floor, g.rng, 0),
      boss: g.boss,
      get floorKind() { return g.floorKind; },
      get specialType() { return g.specialType; },
      skipDelay: () => { g.waitT = 0; g.scanT = 0; g.betweenT = 0; },
      teleport: (x, z) => { g.player.pos.set(x, 0, z); g.player.vel.set(0, 0, 0); },
      look: (yaw, pitch) => { g.player.yaw = yaw; g.player.pitch = pitch || 0; },
      setWhitebox: (v) => { if (!!v !== g.whitebox) g.toggleWhitebox(); },
      damage: (n) => g.player.takeDamage(n, null),
      god: (v) => { g.player.godMode = v !== false; },
      enterElevator: () => { g.player.pos.set(0, 0, 0.8); g.player.vel.set(0, 0, 0); },
      giveUnlocks: (floor) => g.player.setFloor(floor, true),
      renderInfo: () => ({ ...g.renderer.info.render, cols: g.ascii.cols, rows: g.ascii.rows }),
    };
  }

  // =========================================================================
  // loop / render
  // =========================================================================
  loop(now) {
    requestAnimationFrame(this.loop);
    let dt = (now - this.last) / 1000;
    this.last = now;
    if (!isFinite(dt) || dt < 0) dt = 0.016;
    dt = Math.min(0.05, dt);
    if (dt > 0) this.fps = this.fps * 0.92 + (1 / dt) * 0.08;

    if (this.state === 'boot') {
      this.input.endFrame();
      return;
    }
    this.update(dt);
    this.render();
    this.input.endFrame();
  }

  render() {
    if (this.whitebox) {
      const r = this.renderer;
      r.setRenderTarget(null);
      r.autoClear = true;
      r.setClearColor(0x05080b, 1);
      r.clear(true, true, true);
      r.render(this.scene, this.camera);
      r.clearDepth();
      r.autoClear = false;
      r.render(this.player.gunScene, this.player.gunCamera);
      r.autoClear = true;
    } else {
      this.ascii.render(this.scene, this.camera);
      // crisp full-resolution weapon viewmodel over the ASCII frame
      const r = this.renderer;
      r.setRenderTarget(null);
      r.autoClear = true;
      r.clearDepth();
      r.autoClear = false;
      r.render(this.player.gunScene, this.player.gunCamera);
      r.autoClear = true;
    }
  }
}

// ---------------------------------------------------------------------------
function boot() {
  try {
    window.__CP_GAME__ = new Game();
  } catch (err) {
    console.error(err);
    document.body.innerHTML =
      '<div style="color:#ff3b52;font-family:monospace;padding:40px;font-size:14px;line-height:1.7">' +
      'FATAL: COMBAT PROCESS FAILED TO MOUNT<br><br>' +
      String(err && err.stack ? err.stack : err).replace(/</g, '&lt;') +
      '<br><br>WEBGL2 IS REQUIRED.</div>';
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
