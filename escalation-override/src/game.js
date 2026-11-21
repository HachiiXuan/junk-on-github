import * as THREE from 'three';
import { resolveSeed, LEVELS, MAX_UNITS } from './config.js';
import { createLayout } from './world/layout.js';
import { createHeightfield } from './world/heightfield.js';
import { createTerrain } from './world/terrain.js';
import { createSky, createLighting } from './world/sky.js';
import { createBases } from './world/bases.js';
import { createProps } from './world/props.js';
import { CameraRig } from './view/camera.js';
import { UnitsView } from './view/unitsView.js';
import { FX } from './view/fx.js';
import { Simulation } from './sim/world.js';
import { WarAudio } from './audio/audio.js';
import { Input } from './input.js';
import { HUD } from './ui/hud.js';
import { t, onLanguageChange } from './ui/i18n.js';

function mmss(t) {
  const s = Math.max(0, Math.ceil(t));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.seed = resolveSeed();
    this.started = false;
    this.time = 0;
    this.animTime = 0;
    this.frames = 0;
    this.fps = 0;
    this._fpsAcc = 0;
    this._fpsFrames = 0;
    this._hudTimer = 0;
    this._perfTimer = 4;
    this._lastLevel = 1;
    this.soundEnabled = true;
    this.playerDeployed = false;
    this.detailMode = false;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xd8c3a0, 2600, 9000);

    this.camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 1, 30000);
    this.camera.position.set(0, 1800, 1900);

    this.layout = createLayout(this.seed);
    this.heightfield = createHeightfield(this.layout);
    this.terrain = createTerrain(this.scene, this.heightfield, this.layout);
    this.sky = createSky(this.scene);
    this.lighting = createLighting(this.scene);
    this.bases = createBases(this.scene, this.layout, this.heightfield);
    this.props = createProps(this.scene, this.layout, this.heightfield, this.seed);

    this.rig = new CameraRig(this.camera, this.heightfield.heightAt);
    this.rig.cinematic = true;

    this.audio = new WarAudio();
    this.fx = new FX(this.scene, this.camera, this.renderer);
    this.sim = new Simulation({
      layout: this.layout,
      heightfield: this.heightfield,
      seed: this.seed,
      scene: this.scene,
      events: this.buildEvents(),
    });
    this.fx.sim = this.sim;
    this.views = new UnitsView(this.scene, this.sim, this.camera);
    this.rig.focus(0, 0, 1600);

    this.input = new Input(canvas);
    this.hud = new HUD({
      start: () => this.start(),
      deploy: () => this.toggleDeploy(),
      mode: (m) => this.setMode(m),
      level: (n) => this.setLevel(n),
      popLimit: (v) => this.setPopLimit(v),
      spawnToggle: (v) => this.setSpawning(v),
      soundToggle: (v) => this.setSound(v),
      detail: (v) => this.setDetail(v),
      focus: () => this.focusCenter(),
    });
    this.hud.setMode('auto');
    this.hud.setLevel(1);
    this.hud.setProgress(1, 0, '00:45');
    this.hud.setPopLimit(this.sim.popLimit);
    this.hud.setSupport(this.sim.supports.describe());
    this._updateHudCounts();

    // Detail mode is the default; an explicit saved choice still wins.
    let detailPref = true;
    try {
      const saved = localStorage.getItem('eo.detail');
      if (saved !== null) detailPref = saved === '1';
    } catch {}
    this.setDetail(detailPref, { silent: true, persist: false });
    this.hud.loaderDone();
    onLanguageChange(() => {
      this._updateHudSituation();
      this._updatePlayerHud();
    });

    this.input.actions.togglePanel = () => this.hud.togglePanel();
    this.input.actions.deploy = () => this.toggleDeploy();
    this.input.actions.mute = () => this.toggleSound();
    this.input.actions.escape = () => {
      this.hud.setPanelOpen(false);
      this.input.exitLock();
    };
    this.input.actions.pointerDown = () => {
      if (this.sim?.player.deployed) this.input.requestLock();
      this.audio?.resume?.();
    };

    window.addEventListener('resize', () => this.onResize());
  }

  buildEvents() {
    const fx = this.fx;
    return {
      spawn: (x, y, z, f, t) => { fx.spawn(x, y, z, f, t); this.sound('spawn', x, y, z, { faction: f }); },
      death: (x, y, z, f, t, gy) => { fx.death(x, y, z, f, t, gy); },
      shot: (x, y, z, f, i) => {
        fx.muzzle(x, y, z, f, 1);
        const type = i >= 0 && this.sim ? this.sim.units.type[i] : -1;
        this.sound('shot', x, y, z, { faction: f, type });
      },
      impact: (x, y, z, f) => { fx.impact(x, y, z, f); },
      beam: (x1, y1, z1, x2, y2, z2, width, color, life) => {
        fx.beam(x1, y1, z1, x2, y2, z2, width, color, life);
        if (width <= 3.2) this.sound('laser', x1, y1, z1, { color });
      },
      melee: (x, y, z, heading, f) => {
        fx.melee(x, y, z, heading, f);
        this.sound('melee', x, y, z, { faction: f });
      },
      jump: (x, y, z, f) => { fx.jump(x, y, z, f); this.sound('jump', x, y, z, { faction: f }); },
      rocketTrail: (x, y, z, kind) => fx.rocketTrail(x, y, z, kind),
      explosion: (x, y, z, radius, kind) => {
        fx.explosion(x, y, z, radius, kind);
        this.sound('explosion', x, y, z, { radius, kind });
      },
      mgShot: (x, y, z, f) => { fx.mgShot(x, y, z); this.sound('mg', x, y, z, {}); },
      shellTrail: (x, y, z) => fx.shellTrail(x, y, z),
      mantaBeam: (x, y, z, radius) => fx.mantaBeam(x, y, z, radius),
      support: (name, x, y, z) => {
        fx.support(name, x, y, z);
        this.sound('support', x, y, z, { name });
        this.onSupportEvent(name);
      },
      muzzle: (x, y, z, f, size) => fx.muzzle(x, y, z, f, size),
      level: (level) => this.onLevelEvent(level),
      playerDeath: () => {
        this.hud.setDead(true, this.sim?.player.respawnT || 0);
        this.sound('playerDeath', this.sim?.player.x || 0, this.sim?.player.y || 0, this.sim?.player.z || 0, {});
      },
      playerSpawn: () => this.hud.setDead(false),
      playerRespawn: () => this.hud.setDead(false),
    };
  }

  sound(name, x, y, z, opts) {
    this.audio?.event(name, x, y, z, opts, this.camera);
  }

  onLevelEvent(level) {
    this._lastLevel = level;
    this.hud.setLevel(level);
    this.hud.toast(level);
    this.hud.setSupport(this.sim.supports.describe(), level >= 4);
    this.sound('level', 0, 0, 0, { level });
  }

  onSupportEvent(name) {
    const key = {
      manta_in: 'banner.mantaIn',
      manta_out: 'banner.mantaOut',
      drone_deploy: 'banner.droneDeploy',
      drone_volley: 'banner.droneVolley',
      drone_mg: 'banner.droneMg',
    }[name];
    if (key) this.hud.banner(t(key));
  }

  setDetail(enabled, { silent = false, persist = true } = {}) {
    this.detailMode = !!enabled;
    this.sim?.setDetailMode(this.detailMode);
    this.fx?.setDetail(this.detailMode);
    this.hud?.setDetail(this.detailMode);
    document.body.classList.toggle('detail', this.detailMode);

    const cap = this.detailMode ? 2 : 1.75;
    this.renderScale = Math.min(window.devicePixelRatio || 1, cap);
    this.renderer.setPixelRatio(this.renderScale);
    this.renderer.toneMappingExposure = this.detailMode ? 1.035 : 0.98;
    this.fx?.resize();
    this._perfTimer = 2.0;

    if (persist) {
      try { localStorage.setItem('eo.detail', this.detailMode ? '1' : '0'); } catch {}
    }
    if (!silent && this.started) {
      this.hud.banner(t(this.detailMode ? 'banner.detailOn' : 'banner.detailOff'));
    }
  }

  start() {
    if (this.started) return;
    this.started = true;
    this.hud.setStarted();
    this.rig.cinematic = false;
    this.rig.target.set(0, 0, 0);
    this.rig.distTarget = 1500;
    this.rig.pitch = 0.52;
    this.sim.start();
    this.sim.supports.setLevel(this.sim.level);
    this.hud.setSupport(this.sim.supports.describe(), false);
    this.audio?.start?.();
    setTimeout(() => { if (this.sim.level === 1) this.hud.toast(1); }, 1800);
  }

  // ---- overrides ----------------------------------------------------------
  setMode(mode) {
    this.sim?.setMode(mode);
    this.hud.setMode(mode);
  }

  setLevel(level) {
    this.sim?.setLevel(level);
    this.hud.setLevel(level);
    this.hud.setMode('manual');
  }

  setPopLimit(v) {
    this.sim?.setPopLimit(v);
    this.hud.setPopLimit(v);
  }

  setSpawning(v) {
    this.sim?.setSpawning(v);
  }

  setSound(v) {
    this.soundEnabled = v;
    this.audio?.setEnabled(v);
  }

  toggleSound() {
    this.soundEnabled = !this.soundEnabled;
    this.hud.el.soundToggle.checked = this.soundEnabled;
    this.audio?.setEnabled(this.soundEnabled);
  }

  toggleDeploy() {
    if (!this.started || !this.sim) return;
    const p = this.sim.player;
    if (!p.deployed) {
      if (!this.sim.deployPlayer()) return;
      this.hud.setPanelOpen(false);
      this.hud.setDeployed(true);
      this.hud.setDead(false);
      this.rig.mode = 'player';
      this.rig.playerPitch = 0;
      this.rig.playerDist = 9;
      this.rig.playerYaw = this.sim.units.heading[this.sim.playerIndex] || 0;
      this.rig.bobPhase = 0;
      this.rig.bobAmt = 0;
      this.fx.shake = 0;
      this.input.requestLock();
    } else {
      const lx = p.x, lz = p.z;
      this.sim.undeployPlayer();
      this.hud.setDeployed(false);
      this.hud.setDead(false);
      this.rig.mode = 'orbit';
      this.rig.focus(lx, lz, 650);
      this.rig.pitch = 0.55;
      this.fx.shake = 0;
      this.input.exitLock();
    }
  }

  focusCenter() {
    if (this.sim?.player.deployed) {
      this.sim.undeployPlayer();
      this.hud.setDeployed(false);
      this.hud.setDead(false);
      this.rig.mode = 'orbit';
      this.input.exitLock();
    }
    this.rig.focus(0, 0, 1600);
    this.rig.pitch = 0.52;
  }

  onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const cap = this.detailMode ? 2 : 1.75;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, cap));
    this.renderer.setSize(w, h, false);
    this.renderScale = Math.min(window.devicePixelRatio || 1, cap);
    this.fx.resize();
  }

  update(dt) {
    this.frames++;
    this.animTime += dt;
    if (this._lastLevel !== (this.sim?.level ?? 1)) {
      this._lastLevel = this.sim.level;
      this.hud.setLevel(this.sim.level);
      this.hud.setSupport(this.sim.supports.describe(), false);
    }
    this._fpsAcc += dt;
    this._fpsFrames++;
    if (this._fpsAcc > 0.5) {
      this.fps = this._fpsFrames / this._fpsAcc;
      this._fpsAcc = 0;
      this._fpsFrames = 0;
    }

    if (this.started) {
      this.time += dt;
      if (this.sim.player.deployed) {
        const mv = this.rig.playerMove(this.input);
        this.sim.setPlayerInput(mv.x, mv.z, mv.sprint);
      }
      this.sim.update(dt);
    }

    for (const base of this.bases) {
      for (const a of base.animated) a.update(this.animTime);
    }

    this.rig.update(dt, this.input, this.sim.player);
    if (this.fx.shake > 0.01 && this.rig.mode !== 'player') {
      const s = this.fx.shake * 1.7;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s * 0.6;
      this.camera.position.z += (Math.random() - 0.5) * s;
    }

    this.views.update(dt);
    this.fx.update(dt);
    this.audio?.update(dt, this);

    // adaptive render resolution keeps the frame rate up on weaker GPUs;
    // detail mode intentionally disables it and stays at full resolution.
    this._perfTimer -= dt;
    if (this._perfTimer <= 0 && this.started && !this.detailMode) {
      this._perfTimer = 2.5;
      const cap = Math.min(window.devicePixelRatio || 1, 1.75);
      if (this.fps < 42 && this.renderScale > 1) {
        this.renderScale = Math.max(1, this.renderScale - 0.25);
        this.renderer.setPixelRatio(this.renderScale);
        this.fx.resize();
      } else if (this.fps > 57 && this.renderScale < cap) {
        this.renderScale = Math.min(cap, this.renderScale + 0.15);
        this.renderer.setPixelRatio(this.renderScale);
        this.fx.resize();
      }
    } else if (this._perfTimer <= 0) {
      this._perfTimer = 2.5;
    }

    this._hudTimer -= dt;
    if (this._hudTimer <= 0) {
      this._hudTimer = 0.2;
      this._updateHudCounts();
      this._updateHudSituation();
      this._updatePlayerHud();
    }
  }

  _updateHudCounts() {
    const c = this.sim?.counts() || { sec: 0, reb: 0, void: 0, total: 0 };
    this.hud.setCounts(c.sec, c.reb, c.void, c.total, this.fps);
  }

  _updateHudSituation() {
    const sim = this.sim;
    if (!sim) return;
    const level = sim.level;
    if (level !== this._lastLevel) {
      this._lastLevel = level;
      this.hud.setLevel(level);
    }
    const L = LEVELS[level - 1];
    let timer;
    if (sim.mode === 'manual') timer = t('hud.manualShort');
    else if (level === 5) timer = '∞';
    else timer = mmss(L.hold - sim.levelTime);
    this.hud.setProgress(level, sim.mode === 'auto' ? sim.levelProgress : 0, timer);
    const sup = sim.supports.describe();
    if (this.hud.supportKey !== sup) this.hud.setSupport(sup);
  }

  _updatePlayerHud() {
    const sim = this.sim;
    if (!sim) return;
    const p = sim.player;
    if (p.deployed) {
      this.hud.setPlayerHp(p.hp, p.maxHp);
      if (p.dead) {
        this.hud.setDead(true, p.respawnT);
        this.hud.setPlayerState(t('hud.signal'));
      } else {
        this.hud.setDead(false);
        this.hud.setPlayerState(t('hud.playerState'));
      }
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  // ---- debug helpers (headless tests use these) --------------------------
  debugFill(n) {
    const v = this.sim.fillTo(n);
    this._updateHudCounts();
    return v;
  }

  /** Dev-only: stage a close-quarters brawl around a point. */
  debugBattle(n = 600, cx = 0, cz = 0) {
    const sim = this.sim;
    const rng = sim.rng;
    for (let k = 0; k < n; k++) {
      const faction = k % 3;
      const r = rng.next();
      let type;
      if (faction === 0) type = r < 0.86 ? 0 : 1;
      else if (faction === 1) type = r < 0.76 ? 2 : 3;
      else type = r < 0.9 ? 4 : 5;
      const a = rng.range(0, Math.PI * 2);
      const rad = 40 + Math.sqrt(rng.next()) * 260;
      sim.units.spawn(type, cx + Math.cos(a) * rad, cz + Math.sin(a) * rad, faction, {});
    }
    sim.rebuildSpatial();
    sim.crowd.rebuild(sim.units);
    this._updateHudCounts();
    return sim.units.aliveCount;
  }

  /** Dev-only: run the simulation forward without rendering or effect spam. */
  debugAdvance(seconds) {
    const sim = this.sim;
    const events = sim.events;
    const noop = {};
    for (const k of Object.keys(events)) noop[k] = () => {};
    sim.events = noop;
    sim.resetProfile();
    let elapsed = 0;
    let guard = 0;
    while (elapsed < seconds && guard++ < 20000) {
      const alive = sim.units.aliveCount;
      const hz = alive > 16000 ? 20 : alive > 9000 ? 25 : alive > 4500 ? 30 : 40;
      const dt = 1 / hz;
      sim.step(dt);
      elapsed += dt;
    }
    const profileAvg = sim.profileAvg();
    sim.events = events;
    sim.rebuildSpatial();
    sim.crowd.rebuild(sim.units);
    this._updateHudCounts();
    return { ...this.stats(), profileAvg };
  }

  /** Dev-only: rough centre of mass of the living combatants. */
  debugHotSpot() {
    const u = this.sim.units;
    let sx = 0, sz = 0, n = 0;
    for (let k = 0; k < 800; k++) {
      const i = (Math.random() * u.usedMax) | 0;
      if (!(u.flags[i] & 1) || u.type[i] === 6) continue;
      sx += u.px[i]; sz += u.pz[i]; n++;
    }
    if (!n) return { x: 0, z: 0 };
    return { x: sx / n, z: sz / n };
  }

  debugFocus(x, z, dist = 800, pitch = 0.6) {
    this.rig.cinematic = false;
    this.rig.target.set(x, 0, z);
    this.rig.curTarget.set(x, this.heightfield.heightAt(x, z), z);
    this.rig.distTarget = dist;
    this.rig.curDist = dist;
    this.rig.pitch = pitch;
    this.rig.curPitch = pitch;
  }

  debugFocusBase(faction, dist = 600, pitch = 0.55) {
    const site = this.layout.sites.find((s) => s.faction === faction) || this.layout.sites[0];
    this.debugFocus(site.x, site.z, dist, pitch);
    return { x: site.x, z: site.z, faction: site.faction };
  }

  stats() {
    const sim = this.sim;
    return {
      seed: this.seed,
      started: this.started,
      fps: Math.round(this.fps),
      units: sim?.units.aliveCount ?? 0,
      bullets: sim?.projectiles.bulletCount ?? 0,
      rockets: sim?.projectiles.rocketCount ?? 0,
      level: sim?.level ?? 1,
      mode: sim?.mode,
      progress: +(sim?.levelProgress ?? 0).toFixed(2),
      counts: sim?.counts(),
      simMs: +(sim?.ms ?? 0).toFixed(2),
      projMs: +(sim?.projectiles.simMs ?? 0).toFixed(2),
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      player: sim ? { ...sim.player, respawnT: undefined } : null,
      supports: sim?.supports.describe(),
      audio: this.audio?.started ? this.audio.ctx.state : 'off',
      audioLevel: this.audio?.started ? +this.audio.level().toFixed(4) : 0,
      bases: this.layout.sites.map((s) => ({ x: Math.round(s.x), z: Math.round(s.z), faction: s.faction })),
    };
  }
}
