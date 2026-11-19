// ---------------------------------------------------------------------------
// COMBAT PROCESS — player controller, weapons, skills, gun viewmodel
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { TAU, clamp, damp, lerp, rand, rayAABB } from './utils.js';
import { ARENA_RADIUS, ARENA_HEIGHT } from './world.js';
import { t, weaponName, skillName } from './i18n.js';

export const WEAPON_DEFS = [
  { id: 'pistol', unlock: 1, dmg: 26, rpm: 330, mag: 12, reload: 1.0, pellets: 1, spread: 0.006, auto: false, color: 0x7cffb2, kick: 0.010, shake: 0.10, range: 75, projectile: false, tip: [0, 0.04, -0.37] },
  { id: 'rifle', unlock: 3, dmg: 12, rpm: 720, mag: 30, reload: 1.55, pellets: 1, spread: 0.016, auto: true, color: 0x5ff0ff, kick: 0.006, shake: 0.06, range: 90, projectile: false, tip: [0, 0.02, -0.72] },
  { id: 'shotgun', unlock: 6, dmg: 9, rpm: 82, mag: 6, reload: 2.1, pellets: 8, spread: 0.065, auto: false, color: 0xffc247, kick: 0.028, shake: 0.24, range: 40, projectile: false, tip: [0, 0.02, -0.63] },
  { id: 'grenade', unlock: 9, dmg: 90, rpm: 62, mag: 4, reload: 2.3, pellets: 1, spread: 0.008, auto: false, color: 0xff7a3c, kick: 0.04, shake: 0.28, range: 60, projectile: true, tip: [0, 0, -0.4] },
  { id: 'blade', unlock: 1, dmg: 58, rpm: 92, mag: 0, reload: 0, pellets: 1, spread: 0, auto: false, melee: true, color: 0x9ff5ff, kick: 0.008, shake: 0.20, range: 3.8, projectile: false, tip: [0, 0, -1.4] },
];

const SKILL_DEFS = [
  { id: 'wallhack', duration: 20, cooldown: 5, cost: 30, unlock: 3 },
  { id: 'aimbot', duration: 10, cooldown: 10, cost: 50, unlock: 6 },
  { id: 'overclock', duration: 10, cooldown: 20, cost: 100, unlock: 9 },
];

const GUN_BASE = { x: 0.28, y: -0.10, z: -0.55 };
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();

function matCache(hex) {
  if (!matCache.cache) matCache.cache = new Map();
  if (!matCache.cache.has(hex)) matCache.cache.set(hex, new THREE.MeshBasicMaterial({ color: hex }));
  return matCache.cache.get(hex);
}
function bx(w, h, d, color, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), matCache(color));
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  return m;
}
function cyl(rt, rb, h, seg, color, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), matCache(color));
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  return m;
}

function buildPistol(color) {
  const g = new THREE.Group();
  const body = 0x9a8763, metal = 0xc9b184, dark = 0x4a3f2c;
  g.add(bx(0.075, 0.075, 0.33, body, 0, 0.02, -0.1));
  g.add(bx(0.082, 0.048, 0.22, metal, 0, -0.025, -0.03));
  g.add(bx(0.07, 0.19, 0.09, dark, 0, -0.13, 0.03, -0.18, 0, 0));
  g.add(bx(0.032, 0.032, 0.13, metal, 0, 0.035, -0.3));
  g.add(bx(0.014, 0.022, 0.06, color, 0, 0.072, -0.19));
  g.add(bx(0.05, 0.02, 0.05, color, 0, -0.062, -0.08));
  return g;
}
function buildRifle(color) {
  const g = new THREE.Group();
  const body = 0x8d7c5f, metal = 0xc0aa80, dark = 0x453b2b;
  g.add(bx(0.085, 0.09, 0.5, body, 0, 0.01, -0.14));
  g.add(bx(0.068, 0.06, 0.24, dark, 0, 0.0, -0.38));
  g.add(bx(0.03, 0.03, 0.3, metal, 0, 0.02, -0.55));
  g.add(bx(0.072, 0.075, 0.17, body, 0, 0.0, 0.16));
  g.add(bx(0.05, 0.16, 0.08, dark, 0, -0.11, -0.08, 0.18, 0, 0));
  g.add(bx(0.055, 0.13, 0.06, dark, 0, -0.09, 0.09, -0.12, 0, 0));
  g.add(bx(0.02, 0.03, 0.2, color, 0, 0.08, -0.23));
  g.add(bx(0.05, 0.015, 0.12, color, 0, 0.05, -0.02));
  return g;
}
function buildShotgun(color) {
  const g = new THREE.Group();
  const body = 0x8f7f63, metal = 0xc4ae86, dark = 0x463c2d;
  g.add(bx(0.09, 0.09, 0.34, body, 0, 0, -0.06));
  g.add(cyl(0.026, 0.026, 0.36, 8, metal, -0.03, 0.025, -0.41, Math.PI / 2, 0, 0));
  g.add(cyl(0.026, 0.026, 0.36, 8, metal, 0.03, 0.025, -0.41, Math.PI / 2, 0, 0));
  g.add(bx(0.11, 0.07, 0.15, dark, 0, -0.045, -0.29));
  g.add(bx(0.08, 0.09, 0.22, body, 0, -0.02, 0.2));
  g.add(bx(0.1, 0.02, 0.08, color, 0, 0.055, -0.1));
  g.add(bx(0.06, 0.02, 0.1, color, 0, -0.085, -0.29));
  return g;
}
function buildGrenade(color) {
  const g = new THREE.Group();
  const body = 0x77724a, metal = 0xaaa06a, dark = 0x3c3a26;
  g.add(cyl(0.07, 0.07, 0.38, 10, body, 0, 0, -0.12, Math.PI / 2, 0, 0));
  g.add(cyl(0.088, 0.088, 0.13, 10, metal, 0.07, -0.03, 0.02, 0, 0, Math.PI / 2));
  g.add(bx(0.05, 0.17, 0.06, dark, 0, -0.1, 0.07, -0.2, 0, 0));
  g.add(bx(0.03, 0.03, 0.16, color, 0, 0.075, -0.2));
  g.add(cyl(0.078, 0.078, 0.03, 10, color, 0, 0, -0.3, Math.PI / 2, 0, 0));
  return g;
}

function buildBlade(color) {
  const g = new THREE.Group();
  const steel = 0xd7edf3, dark = 0x24343c;
  g.add(bx(0.075, 0.075, 0.34, dark, 0, 0, 0.06));
  g.add(bx(0.09, 0.09, 0.1, color, 0, 0, -0.1));
  g.add(bx(0.38, 0.055, 0.08, color, 0, 0, -0.16));
  g.add(bx(0.12, 0.042, 1.18, steel, 0, 0.02, -0.77));
  g.add(bx(0.035, 0.026, 1.08, color, 0, 0.047, -0.76));
  g.add(bx(0.04, 0.026, 1.06, 0xffffff, -0.058, 0.02, -0.77));
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.30, 4), matCache(steel));
  tip.rotation.x = -Math.PI / 2;
  tip.position.set(0, 0.02, -1.50);
  g.add(tip);
  g.add(bx(0.08, 0.07, 0.08, dark, 0.19, 0, -0.15));
  g.add(bx(0.08, 0.07, 0.08, dark, -0.19, 0, -0.15));
  g.rotation.z = 0.12;
  return g;
}
function buildGunModel(index, color) {
  if (index === 0) return buildPistol(color);
  if (index === 1) return buildRifle(color);
  if (index === 2) return buildShotgun(color);
  if (index === 4) return buildBlade(color);
  return buildGrenade(color);
}

function addGunOutlines(group, color) {
  const meshes = [];
  group.traverse((o) => {
    if (o.isMesh) meshes.push(o);
  });
  const mat = new THREE.LineBasicMaterial({
    color, transparent: true, opacity: 0.72, depthTest: false, depthWrite: false,
  });
  for (const m of meshes) {
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), mat);
    edges.position.copy(m.position);
    edges.rotation.copy(m.rotation);
    edges.scale.copy(m.scale);
    edges.renderOrder = 10;
    group.add(edges);
  }
}

class Grenade {
  constructor(scene, fx, audio, x, y, z, dx, dy, dz, player) {
    this.scene = scene;
    this.fx = fx;
    this.audio = audio;
    this.player = player;
    this.pos = new THREE.Vector3(x, y, z);
    this.prev = this.pos.clone();
    this.vel = new THREE.Vector3(dx, dy, dz).multiplyScalar(24);
    this.vel.y += 2.2;
    this.life = 3.0;
    this.dead = false;
    this.color = 0xff7a3c;
    this.group = new THREE.Group();
    const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.17, 0), new THREE.MeshBasicMaterial({ color: 0xffb27a }));
    this.group.add(mesh);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: fx.tex, color: this.color, transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    glow.scale.setScalar(0.9);
    this.group.add(glow);
    this.group.position.copy(this.pos);
    scene.add(this.group);
    this.mesh = mesh;
  }

  update(dt, world, enemies) {
    if (this.dead) return;
    this.life -= dt;
    this.prev.copy(this.pos);
    this.vel.y -= 20 * dt;
    this.pos.addScaledVector(this.vel, dt);

    this.mesh.rotation.x += dt * 12;
    this.mesh.rotation.y += dt * 9;
    this.group.position.copy(this.pos);

    if (this.life <= 0) return this.explode(world, enemies);
    if (this.pos.y <= 0.18) {
      this.pos.y = 0.18;
      return this.explode(world, enemies);
    }
    if (this.pos.y > ARENA_HEIGHT - 0.2) return this.explode(world, enemies);
    if (Math.hypot(this.pos.x, this.pos.z) > ARENA_RADIUS - 0.3) return this.explode(world, enemies);

    for (const e of enemies.enemies) {
      if (e.dead || e.spawnT < 0.6) continue;
      if (Math.hypot(this.pos.x - e.pos.x, this.pos.y - e.centerY, this.pos.z - e.pos.z) < 1.5) {
        return this.explode(world, enemies);
      }
    }

    const dx = this.pos.x - this.prev.x;
    const dy = this.pos.y - this.prev.y;
    const dz = this.pos.z - this.prev.z;
    const len = Math.hypot(dx, dy, dz);
    if (len > 1e-5) {
      const nx = dx / len, ny = dy / len, nz = dz / len;
      for (const b of world.getColliders()) {
        if (rayAABB(this.prev.x, this.prev.y, this.prev.z, nx, ny, nz, b, len) < len) {
          return this.explode(world, enemies);
        }
      }
    }
  }

  explode(world, enemies) {
    if (this.dead) return;
    this.dead = true;
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && !o.material.userData.shared) o.material.dispose();
    });
    const p = this.pos;
    this.audio.play('explosion');
    this.fx.burst(p.x, p.y, p.z, 0xffa04a, 38, { speed: 12, life: 1.0, size: 0.8, gravity: 8 });
    this.fx.burst(p.x, p.y, p.z, 0xff5a2a, 24, { speed: 7, life: 1.2, size: 0.6, gravity: 4 });
    this.fx.ring(p.x, Math.max(0.1, p.y - 0.1), p.z, 0xffb060, 7, 0.8);
    enemies.damageRadius(p.x, p.y, p.z, 6.0, WEAPON_DEFS[3].dmg);
    this.player.addShake(0.7);
  }
}

export class Player {
  constructor({ camera, world, enemies, fx, audio, input, hud, scene, callbacks }) {
    this.camera = camera;
    this.world = world;
    this.enemies = enemies;
    this.fx = fx;
    this.audio = audio;
    this.input = input;
    this.hud = hud;
    this.scene = scene;
    this.callbacks = callbacks || {};

    this.pos = new THREE.Vector3(0, 0, 26);
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.eyeHeight = 1.62;
    this.radius = 0.35;
    this.height = 1.75;
    this.alive = true;
    this.health = 100;
    this.maxHealth = 100;
    this.memory = 100;
    this.maxMemory = 100;
    this.grounded = true;
    this.jumpsUsed = 0;
    this.coyote = 0;
    this.iFrames = 0;
    this.shake = 0;
    this.sensitivity = 0.0022;
    this.bobT = 0;
    this.landDip = 0;
    this.moveSpeed = 7.4;

    // dash
    this.dashCd = 0;
    this.dashCdMax = 0.8;
    this.dashT = 0;
    this.dashDuration = 0.16;
    this.dashDirX = 0;
    this.dashDirZ = -1;
    this.dashFov = 0;
    this.dashRoll = 0;
    this.dashTrailT = 0;
    this.dashCharges = 1;
    this.dashMaxCharges = 1;
    this.dashRechargeT = 0;

    this.mags = WEAPON_DEFS.map(() => Infinity);
    this.unlockedWeapons = new Set([0]);
    this.weaponIndex = 0;
    this.fireCd = 0;
    this.reloadT = 0;
    this.reloadTotal = 0;
    this.switchT = 0;
    this.gunKick = 0;
    this.swingT = 0;
    this.muzzleT = 0;
    this.grenades = [];
    this.boss = null;

    this.skills = SKILL_DEFS.map((d) => ({
      id: d.id, duration: d.duration, cdMax: d.cooldown, cost: d.cost, unlock: d.unlock,
      unlocked: false, active: 0, cd: 0,
    }));
    this.selectedSkill = 0;
    this.lockTarget = null;
    this.aimT = 0;

    this.runFloor = 1;
    this.kills = 0;
    this.godMode = false;

    this._buildGun();
    this.equipWeapon(0, true);
  }

  // =========================================================================
  // gun viewmodel (rendered as a separate overlay scene)
  // =========================================================================
  _buildGun() {
    this.gunScene = new THREE.Scene();
    this.gunCamera = new THREE.PerspectiveCamera(58, 1.7, 0.01, 8);
    this.gunScene.add(this.gunCamera);
    this.gunRoot = new THREE.Group();
    this.gunRoot.position.set(GUN_BASE.x, GUN_BASE.y, GUN_BASE.z);
    this.gunRoot.scale.setScalar(0.62);
    this.gunCamera.add(this.gunRoot);

    this.gunModels = WEAPON_DEFS.map((def, i) => {
      const g = buildGunModel(i, def.color);
      addGunOutlines(g, 0xffe9c0);
      g.visible = false;
      this.gunRoot.add(g);
      return g;
    });

    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 64; glowCanvas.height = 64;
    const ctx = glowCanvas.getContext('2d');
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.3, 'rgba(255,255,255,0.55)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    this.flashTex = new THREE.CanvasTexture(glowCanvas);
    this.flashMat = new THREE.SpriteMaterial({
      map: this.flashTex, color: 0xfff2c0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
    });
    this.muzzle = new THREE.Sprite(this.flashMat);
    this.muzzle.scale.setScalar(0.34);
    this.muzzle.visible = false;
    this.muzzle.renderOrder = 20;
    this.gunRoot.add(this.muzzle);

    this.gunModels[0].visible = true;
  }

  setAspect(aspect) {
    this.gunCamera.aspect = aspect;
    this.gunCamera.updateProjectionMatrix();
  }

  equipWeapon(index, silent = false) {
    if (index < 0 || index >= WEAPON_DEFS.length) return;
    if (!this.unlockedWeapons.has(index)) {
      if (!silent) {
        this.toast(t('hud.weaponLocked'), 'warn');
        this.audio.play('empty');
      }
      return;
    }
    if (this.weaponIndex === index && !silent) return;
    this.weaponIndex = index;
    this.reloadT = 0;
    this.fireCd = 0.12;
    this.switchT = 0.32;
    this.swingT = 0;
    this.muzzle.visible = false;
    this.muzzleT = 0;
    for (let i = 0; i < this.gunModels.length; i++) this.gunModels[i].visible = i === index;
    if (!silent) this.audio.play('reload');
  }

  cycleWeapon(dir) {
    const unlocked = [];
    for (let i = 0; i < WEAPON_DEFS.length; i++) if (this.unlockedWeapons.has(i)) unlocked.push(i);
    if (unlocked.length < 2) return;
    let pos = unlocked.indexOf(this.weaponIndex);
    pos = (pos + dir + unlocked.length) % unlocked.length;
    this.equipWeapon(unlocked[pos]);
  }

  get def() {
    return WEAPON_DEFS[this.weaponIndex];
  }

  get mag() {
    return this.mags[this.weaponIndex];
  }

  get reloadProgress() {
    if (this.reloadT <= 0) return 0;
    return 1 - this.reloadT / this.reloadTotal;
  }

  // =========================================================================
  // run / floor state
  // =========================================================================
  resetRun(spawn) {
    this.unlockedWeapons = new Set([0]);
    this.maxMemory = 100;
    this.dashMaxCharges = 1;
    this.dashCharges = 1;
    this.dashRechargeT = 0;
    for (const s of this.skills) {
      s.unlocked = false;
      s.active = 0;
      s.cd = 0;
    }
    this.selectedSkill = 0;
    this.mags = WEAPON_DEFS.map(() => Infinity);
    this.weaponIndex = 0;
    for (let i = 0; i < this.gunModels.length; i++) this.gunModels[i].visible = i === 0;
    this.setFloor(1, false);
    this.equipWeapon(0, true);
    this.resetForFloor(spawn);
  }

  resetForFloor(spawn) {
    this.pos.set(spawn.x, spawn.y || 0, spawn.z);
    this.vel.set(0, 0, 0);
    this.yaw = spawn.yaw || 0;
    this.pitch = 0;
    this.health = this.maxHealth;
    this.memory = this.maxMemory;
    this.alive = true;
    this.iFrames = 0;
    this.grounded = true;
    this.jumpsUsed = 0;
    this.shake = 0;
    this.landDip = 0;
    this.lockTarget = null;
    this.mags = WEAPON_DEFS.map(() => Infinity);
    this.fireCd = 0;
    this.reloadT = 0;
    this.switchT = 0;
    this.swingT = 0;
    this.dashCd = 0;
    this.dashT = 0;
    this.dashFov = 0;
    this.dashRoll = 0;
    this.dashCharges = this.dashMaxCharges;
    this.dashRechargeT = 0;
    for (const s of this.skills) {
      s.active = 0;
      s.cd = 0;
    }
    this.enemies.setWallhack(false);
    for (const g of this.grenades) {
      this.scene.remove(g.group);
      g.dead = true;
    }
    this.grenades.length = 0;
  }

  setFloor(floor, announce = true) {
    this.runFloor = floor;
    const newWeapons = [];
    const newSkills = [];
    for (let i = 0; i < WEAPON_DEFS.length; i++) {
      const def = WEAPON_DEFS[i];
      if (def.unlock <= floor && !this.unlockedWeapons.has(i)) {
        this.unlockedWeapons.add(i);
        newWeapons.push(i);
      }
    }
    for (let i = 0; i < this.skills.length; i++) {
      const s = this.skills[i];
      if (s.unlock <= floor && !s.unlocked) {
        s.unlocked = true;
        newSkills.push(i);
      }
    }
    if (newWeapons.length) {
      const best = newWeapons[newWeapons.length - 1];
      this.equipWeapon(best, true);
      if (announce) {
        for (const i of newWeapons) {
          this.toast(t('hud.unlockWeapon', { name: weaponName(WEAPON_DEFS[i].id) }), 'good');
        }
      }
    }
    if (newSkills.length) {
      this.selectedSkill = newSkills[newSkills.length - 1];
      if (announce) {
        for (const i of newSkills) {
          this.toast(t('hud.unlockSkill', { name: skillName(this.skills[i].id) }), 'good');
        }
      }
    }
    if (announce && (newWeapons.length || newSkills.length)) {
      this.audio.play('unlock');
      if (this.hud && this.hud.unlockFlash) this.hud.unlockFlash();
    }
  }

  // =========================================================================
  // input helpers
  // =========================================================================
  toForward(out) {
    const cp = Math.cos(this.pitch);
    out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    return out;
  }

  cameraPos(out) {
    return out.set(
      this.camera.position.x,
      this.camera.position.y,
      this.camera.position.z
    );
  }

  toast(text, cls = '') {
    if (this.hud && this.hud.toast) this.hud.toast(text, cls);
  }
  log(text, cls = '') {
    if (this.hud && this.hud.log) this.hud.log(text, cls);
  }

  addShake(v) {
    this.shake = Math.min(1.2, this.shake + v);
  }

  heal(n) {
    this.health = Math.min(this.maxHealth, this.health + n);
  }
  addMemory(n) {
    this.memory = Math.min(this.maxMemory, this.memory + n);
  }

  gainMemoryCapacity(n) {
    this.maxMemory += n;
    this.memory = Math.min(this.maxMemory, this.memory + n);
  }

  gainDashCharge() {
    if (this.dashMaxCharges >= 3) return false;
    this.dashMaxCharges++;
    this.dashCharges = this.dashMaxCharges;
    this.dashRechargeT = 0;
    if (this.hud && this.hud.toast) {
      this.hud.toast(t('hud.dashUpgrade', { n: this.dashMaxCharges }), 'good');
    }
    if (this.hud && this.hud.dashPulse) this.hud.dashPulse();
    this.audio.play('unlock');
    return true;
  }

  get timeWarp() {
    return this.skills[2] && this.skills[2].active > 0 ? 0.1 : 1;
  }

  toggleSkillSelection(dir) {
    this.selectedSkill = (this.selectedSkill + dir + this.skills.length) % this.skills.length;
    this.audio.play('ui');
  }

  activateSkill() {
    const s = this.skills[this.selectedSkill];
    if (!s.unlocked) {
      this.toast(t('hud.skillLocked'), 'warn');
      this.audio.play('empty');
      return;
    }
    if (s.active > 0) {
      this.toast(t('hud.skillAlready', { name: skillName(s.id) }), 'warn');
      return;
    }
    if (s.cd > 0) {
      this.toast(t('hud.cd', { name: skillName(s.id) }), 'warn');
      return;
    }
    if (this.memory < s.cost) {
      this.toast(t('hud.noMem'), 'bad');
      this.audio.play('empty');
      return;
    }
    this.memory -= s.cost;
    s.active = s.duration;
    s.cd = 0;
    this.audio.play(s.id === 'overclock' ? 'overclock' : 'skill');
    this.toast(t('hud.skillOn', { name: skillName(s.id) }), 'good');
    if (s.id === 'wallhack') this.enemies.setWallhack(true);
    if (s.id === 'overclock' && this.hud && this.hud.timePulse) this.hud.timePulse();
  }

  _endSkill(s) {
    s.active = 0;
    s.cd = s.cdMax;
    this.audio.play('skill_end');
    if (s.id === 'wallhack') this.enemies.setWallhack(false);
    this.toast(t('hud.skillEnd', { name: skillName(s.id) }), 'warn');
  }

  // =========================================================================
  // per-frame update
  // =========================================================================
  update(dt) {
    if (!this.ctx) this.ctx = {};
    if (!this.alive) return;
    if (this.iFrames > 0) this.iFrames -= dt;
    this.shake = Math.max(0, this.shake - dt * 2.4);
    this.landDip = Math.max(0, this.landDip - dt * 0.5);

    // skills / memory
    this.memory = Math.min(this.maxMemory, this.memory + dt * 1.0);
    for (const s of this.skills) {
      if (s.active > 0) {
        s.active -= dt;
        if (s.active <= 0) this._endSkill(s);
      } else if (s.cd > 0) {
        s.cd = Math.max(0, s.cd - dt);
      }
    }
    if (this.skills[0].active <= 0 && this.enemies.wallhack) this.enemies.setWallhack(false);

    // look
    const md = this.input.consumeMouse();
    this.yaw -= md.dx * this.sensitivity;
    this.pitch -= md.dy * this.sensitivity;
    this.pitch = clamp(this.pitch, -1.48, 1.48);
    this.yaw = ((this.yaw + Math.PI) % TAU + TAU) % TAU - Math.PI;

    // aimbot
    const aim = this.skills[1];
    if (aim.active > 0) {
      this.aimT -= dt;
      if (this.aimT <= 0) {
        this.aimT = 0.08;
        const origin = new THREE.Vector3(this.pos.x, this.pos.y + this.eyeHeight, this.pos.z);
        const dir = this.toForward(new THREE.Vector3());
        this.lockTarget = this.enemies.findBestTarget(origin, dir, 0.90, 58);
      }
      if (this.lockTarget && !this.lockTarget.dead) {
        const e = this.lockTarget;
        const dx = e.pos.x - this.pos.x;
        const dy = e.centerY - (this.pos.y + this.eyeHeight);
        const dz = e.pos.z - this.pos.z;
        const desiredYaw = Math.atan2(-dx, -dz);
        const desiredPitch = Math.atan2(dy, Math.hypot(dx, dz));
        let dyaw = ((desiredYaw - this.yaw + Math.PI) % TAU + TAU) % TAU - Math.PI;
        const k = Math.min(1, dt * 6.5);
        this.yaw += dyaw * k;
        this.pitch += (desiredPitch - this.pitch) * k;
        this.pitch = clamp(this.pitch, -1.48, 1.48);
      }
      if (this.lockTarget && this.lockTarget.dead) this.lockTarget = null;
    } else {
      this.lockTarget = null;
      this.aimT = 0;
    }

    // movement
    this._move(dt);
    this._updateCamera(dt);

    // weapon input
    this._updateWeapon(dt);

    // weapon switching
    for (let i = 0; i < WEAPON_DEFS.length; i++) {
      if (this.input.pressed('Digit' + (i + 1))) this.equipWeapon(i);
    }
    const wheel = this.input.consumeWheel();
    if (wheel !== 0) this.cycleWeapon(wheel > 0 ? 1 : -1);
    if (this.input.pressed('KeyQ')) this.toggleSkillSelection(-1);
    if (this.input.pressed('KeyE')) this.toggleSkillSelection(1);
    if (this.input.pressed('KeyF')) this.activateSkill();

    // grenades
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.update(dt, this.world, this.enemies);
      if (g.dead) this.grenades.splice(i, 1);
    }

    this._updateGun(dt);
  }

  _move(dt) {
    const k = this.input;
    let fwd = 0, side = 0;
    if (k.down('KeyW')) fwd += 1;
    if (k.down('KeyS')) fwd -= 1;
    if (k.down('KeyD')) side += 1;
    if (k.down('KeyA')) side -= 1;
    const len = Math.hypot(fwd, side);
    if (len > 0) { fwd /= len; side /= len; }
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const dirX = -sin * fwd + cos * side;
    const dirZ = -cos * fwd - sin * side;

    if (this.dashCharges < this.dashMaxCharges) {
      this.dashRechargeT -= dt;
      if (this.dashRechargeT <= 0) {
        this.dashCharges++;
        this.dashRechargeT = this.dashCharges < this.dashMaxCharges ? this.dashCdMax : 0;
      }
    }
    const dashPressed = k.pressed('ShiftLeft') || k.pressed('ShiftRight');
    if (dashPressed && this.dashCharges > 0 && this.dashT <= 0) {
      this._startDash(dirX, dirZ, fwd, side);
    }

    if (this.dashT > 0) {
      const dashK = Math.max(0, this.dashT / this.dashDuration);
      const sp = 21 + 9 * dashK;
      this.vel.x = this.dashDirX * sp;
      this.vel.z = this.dashDirZ * sp;
      this.dashFov = Math.max(this.dashFov, 0.55 + 0.45 * dashK);
      this.dashTrailT -= dt;
      if (this.dashTrailT <= 0) {
        this.dashTrailT = 0.024;
        this.fx.burst(this.pos.x, this.pos.y + 0.75, this.pos.z, 0x5ff0ff, 2, {
          speed: 1.2, life: 0.32, gravity: 0, size: 0.32, drag: 3,
        });
      }
      this.dashT -= dt;
    } else {
      this.vel.x = damp(this.vel.x, dirX * this.moveSpeed, this.grounded ? 18 : 5.2, dt);
      this.vel.z = damp(this.vel.z, dirZ * this.moveSpeed, this.grounded ? 18 : 5.2, dt);
      this.dashFov = damp(this.dashFov, 0, 8, dt);
      this.dashRoll = damp(this.dashRoll, 0, 12, dt);
    }

    // jump
    if (this.coyote > 0) this.coyote -= dt;
    if (k.pressed('Space')) {
      const pad = this.world.getJumpPadAt ? this.world.getJumpPadAt(this.pos.x, this.pos.z) : null;
      if (pad && this.pos.y < 0.9 && (this.grounded || this.coyote > 0)) {
        this.vel.y = 18.5;
        this.grounded = false;
        this.coyote = 0;
        this.jumpsUsed = 1;
        this.addShake(0.32);
        pad.pulse = 1;
        this.audio.play('jumppad');
        this.fx.ring(pad.x, 0.16, pad.z, 0xffc247, 4.4, 0.6);
        this.fx.burst(this.pos.x, this.pos.y + 0.35, this.pos.z, 0xffc247, 18, {
          speed: 5.5, life: 0.55, gravity: 3, size: 0.45,
        });
      } else if (this.grounded || this.coyote > 0) {
        this.vel.y = 7.8;
        this.grounded = false;
        this.coyote = 0;
        this.jumpsUsed = 1;
        this.audio.play('jump');
      } else if (this.jumpsUsed < 2) {
        this.vel.y = 7.4;
        this.jumpsUsed = 2;
        this.audio.play('doublejump');
        this.fx.ring(this.pos.x, this.pos.y, this.pos.z, 0x7cffb2, 2.2, 0.5);
        this.fx.burst(this.pos.x, this.pos.y + 0.4, this.pos.z, 0x7cffb2, 8, { speed: 3, life: 0.35, gravity: 2 });
      }
    }

    this.vel.y -= 23.5 * dt;
    if (this.vel.y < -32) this.vel.y = -32;

    const steps = Math.min(4, Math.max(1, Math.ceil(dt / 0.012)));
    const sdt = dt / steps;
    for (let s = 0; s < steps; s++) this._integrate(sdt);
  }

  _startDash(dirX, dirZ, fwd, side) {
    if (this.dashCharges <= 0) return;
    this.dashCharges--;
    if (this.dashCharges < this.dashMaxCharges && this.dashRechargeT <= 0) {
      this.dashRechargeT = this.dashCdMax;
    }
    let dx = dirX, dz = dirZ;
    if (fwd === 0 && side === 0) {
      dx = -Math.sin(this.yaw);
      dz = -Math.cos(this.yaw);
    }
    const l = Math.hypot(dx, dz) || 1;
    this.dashDirX = dx / l;
    this.dashDirZ = dz / l;
    this.dashT = this.dashDuration;
    this.dashTrailT = 0;
    this.dashFov = 1;
    const rightX = Math.cos(this.yaw), rightZ = -Math.sin(this.yaw);
    const lateral = this.dashDirX * rightX + this.dashDirZ * rightZ;
    this.dashRoll = -lateral * 0.075;
    this.iFrames = Math.max(this.iFrames, 0.16);
    this.audio.play('dash');
    if (this.hud && this.hud.dashPulse) this.hud.dashPulse();
    this.fx.ring(this.pos.x, this.pos.y + 0.05, this.pos.z, 0x5ff0ff, 2.6, 0.4);
    this.fx.burst(this.pos.x, this.pos.y + 0.8, this.pos.z, 0x5ff0ff, 18, {
      speed: 5.5, life: 0.42, gravity: 0, size: 0.42,
    });
  }

  _integrate(dt) {
    const cols = this.world.getColliders();
    const half = this.radius, height = this.height;

    // horizontal X
    this.pos.x += this.vel.x * dt;
    for (let pass = 0; pass < 2; pass++) {
      for (const b of cols) {
        if (this.pos.x + half > b.min.x && this.pos.x - half < b.max.x &&
            this.pos.y + height > b.min.y && this.pos.y < b.max.y &&
            this.pos.z + half > b.min.z && this.pos.z - half < b.max.z) {
          if (this.vel.x > 0) this.pos.x = b.min.x - half;
          else if (this.vel.x < 0) this.pos.x = b.max.x + half;
          else {
            const dl = Math.abs(this.pos.x - half - b.max.x);
            const dr = Math.abs(this.pos.x + half - b.min.x);
            if (dl < dr) this.pos.x = b.max.x + half;
            else this.pos.x = b.min.x - half;
          }
          this.vel.x = 0;
        }
      }
    }

    // horizontal Z
    this.pos.z += this.vel.z * dt;
    for (let pass = 0; pass < 2; pass++) {
      for (const b of cols) {
        if (this.pos.x + half > b.min.x && this.pos.x - half < b.max.x &&
            this.pos.y + height > b.min.y && this.pos.y < b.max.y &&
            this.pos.z + half > b.min.z && this.pos.z - half < b.max.z) {
          if (this.vel.z > 0) this.pos.z = b.min.z - half;
          else if (this.vel.z < 0) this.pos.z = b.max.z + half;
          else {
            const dl = Math.abs(this.pos.z - half - b.max.z);
            const dr = Math.abs(this.pos.z + half - b.min.z);
            if (dl < dr) this.pos.z = b.max.z + half;
            else this.pos.z = b.min.z - half;
          }
          this.vel.z = 0;
        }
      }
    }

    // vertical
    const prevY = this.pos.y;
    this.pos.y += this.vel.y * dt;
    let landed = false;
    if (this.pos.y < 0) {
      this.pos.y = 0;
      if (this.vel.y < 0) landed = true;
      this.vel.y = 0;
    }
    for (const b of cols) {
      const overlapX = this.pos.x + half > b.min.x && this.pos.x - half < b.max.x;
      const overlapZ = this.pos.z + half > b.min.z && this.pos.z - half < b.max.z;
      if (!overlapX || !overlapZ) continue;
      if (this.pos.y + height <= b.min.y || this.pos.y >= b.max.y) continue;
      if (this.vel.y <= 0 && prevY >= b.max.y - 0.12) {
        this.pos.y = b.max.y;
        this.vel.y = 0;
        landed = true;
      } else if (this.vel.y > 0 && prevY + height <= b.min.y + 0.12) {
        this.pos.y = b.min.y - height;
        this.vel.y = 0;
      } else if (prevY >= b.max.y - 0.12) {
        this.pos.y = b.max.y;
        this.vel.y = 0;
        landed = true;
      }
    }
    if (this.pos.y + height > ARENA_HEIGHT) {
      this.pos.y = ARENA_HEIGHT - height;
      if (this.vel.y > 0) this.vel.y = 0;
    }

    // arena cylinder
    const r = Math.hypot(this.pos.x, this.pos.z);
    const maxR = ARENA_RADIUS - 0.6;
    if (r > maxR) {
      this.pos.x = (this.pos.x / r) * maxR;
      this.pos.z = (this.pos.z / r) * maxR;
    }

    // grounded check
    let onGround = this.vel.y <= 0.1 && this.pos.y <= 0.02;
    if (this.vel.y <= 0.1) {
      for (const b of cols) {
        if (this.pos.x + half > b.min.x && this.pos.x - half < b.max.x &&
            this.pos.z + half > b.min.z && this.pos.z - half < b.max.z &&
            Math.abs(this.pos.y - b.max.y) < 0.12) {
          onGround = true;
          break;
        }
      }
    }
    if (onGround && !this.grounded) {
      if (this.vel.y <= 0) {
        this.landDip = 0.10;
        this.audio.play('land');
      }
    }
    if (onGround) {
      this.grounded = true;
      this.jumpsUsed = 0;
      this.coyote = 0.1;
    } else {
      if (this.grounded) this.coyote = 0.1;
      this.grounded = false;
    }
    if (landed) this.jumpsUsed = 0;
  }

  _updateCamera(dt) {
    const speed = Math.hypot(this.vel.x, this.vel.z);
    this.bobT += dt * (3.2 + speed * 1.35);
    const moveAmt = Math.min(1, speed / 6.4);
    const bobY = Math.sin(this.bobT * 2) * 0.022 * moveAmt;
    const bobX = Math.cos(this.bobT) * 0.016 * moveAmt;
    const shakeX = (Math.random() - 0.5) * this.shake * 0.09;
    const shakeY = (Math.random() - 0.5) * this.shake * 0.09;
    this.camera.position.set(
      this.pos.x + bobX + shakeX,
      this.pos.y + this.eyeHeight + bobY - this.landDip + shakeY,
      this.pos.z
    );
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
    this.camera.rotation.z = Math.cos(this.bobT) * 0.003 * moveAmt + this.dashRoll;
    const targetFov = 76 + this.dashFov * 10;
    if (Math.abs(this.camera.fov - targetFov) > 0.04) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.updateMatrixWorld();
  }

  _updateWeapon(dt) {
    if (this.fireCd > 0) this.fireCd -= dt;
    if (this.switchT > 0) this.switchT -= dt;
    if (this.muzzleT > 0) {
      this.muzzleT -= dt;
      this.muzzle.visible = this.muzzleT > 0;
    }

    const wantFire = this.def.auto ? this.input.mouse.left : this.input.pressed('Mouse0');
    if (wantFire && this.switchT <= 0 && this.fireCd <= 0) {
      this._fire();
    }
  }

  startReload() {
    // ammunition is unlimited — kept as a no-op for compatibility
  }

  _fire() {
    const def = this.def;
    this.fireCd = 60 / def.rpm;
    this.gunKick = Math.min(1.4, this.gunKick + 0.9);
    this.pitch = clamp(this.pitch + def.kick, -1.48, 1.48);
    this.addShake(def.shake);
    if (def.melee) {
      this._meleeAttack();
      return;
    }
    this.muzzleT = 0.07;
    this.muzzle.visible = true;
    this.muzzle.material.color.setHex(def.color);
    const tip = def.tip;
    this.muzzle.position.set(tip[0], tip[1] + 0.01, tip[2] - 0.02);
    this.muzzle.scale.setScalar(0.36 + Math.random() * 0.2);

    if (def.projectile) {
      this.audio.play('grenade_fire');
      const origin = this.camera.position.clone();
      const dir = this.toForward(new THREE.Vector3());
      const g = new Grenade(
        this.scene, this.fx, this.audio,
        origin.x + dir.x * 0.7, origin.y + dir.y * 0.7, origin.z + dir.z * 0.7,
        dir.x, dir.y, dir.z, this
      );
      this.grenades.push(g);
      return;
    }

    this.audio.play('shot_' + def.id);
    const origin = this.camera.position.clone();
    const baseDir = this.toForward(new THREE.Vector3());
    const aimActive = this.skills[1].active > 0;
    if (aimActive && this.lockTarget && !this.lockTarget.dead) {
      const e = this.lockTarget;
      baseDir.set(e.pos.x - origin.x, e.centerY - origin.y, e.pos.z - origin.z).normalize();
    }
    const spread = def.spread * (this.grounded ? 1 : 1.4) * (aimActive ? 0.22 : 1);
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const up = new THREE.Vector3().crossVectors(right, baseDir).normalize();
    if (up.lengthSq() < 0.01) up.set(0, 1, 0);

    let anyHit = false;
    let anyKill = false;
    const maxRange = def.range;
    for (let p = 0; p < def.pellets; p++) {
      const dir = baseDir.clone();
      dir.addScaledVector(right, rand(-1, 1) * spread);
      dir.addScaledVector(up, rand(-1, 1) * spread);
      dir.normalize();
      const muzzleWorld = origin.clone().addScaledVector(dir, 0.35);
      const eh = this.enemies.raycast(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, maxRange);
      const wt = this.raycastWorld(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, maxRange);
      const bh = this.boss ? this.boss.raycast(origin, dir, maxRange) : null;
      const et = eh ? eh.t : Infinity;
      const bt = bh ? bh.t : Infinity;
      if (bt < et && bt < wt) {
        const ep = bh.point;
        const res = this.boss.hit(def.dmg, ep);
        anyHit = true;
        if (res.killed) anyKill = true;
        this.fx.impact(ep.x, ep.y, ep.z, res.blocked ? 0x5ff0ff : def.color);
        this.fx.beam(muzzleWorld.x, muzzleWorld.y, muzzleWorld.z, ep.x, ep.y, ep.z, res.blocked ? 0x5ff0ff : def.color, 0.05);
      } else if (eh && et < wt) {
        const ep = new THREE.Vector3(origin.x + dir.x * eh.t, origin.y + dir.y * eh.t, origin.z + dir.z * eh.t);
        const killed = this.enemies.damage(eh.enemy, def.dmg, ep);
        anyHit = true;
        if (killed) anyKill = true;
        this.fx.impact(ep.x, ep.y, ep.z, def.color);
        this.fx.beam(muzzleWorld.x, muzzleWorld.y, muzzleWorld.z, ep.x, ep.y, ep.z, def.color, 0.05);
      } else {
        const tHit = Math.min(wt, maxRange);
        const ep = new THREE.Vector3(origin.x + dir.x * tHit, origin.y + dir.y * tHit, origin.z + dir.z * tHit);
        this.fx.impact(ep.x, ep.y, ep.z, def.color);
        this.fx.beam(muzzleWorld.x, muzzleWorld.y, muzzleWorld.z, ep.x, ep.y, ep.z, def.color, 0.045);
      }
    }
    if (anyHit) {
      this.audio.play('hitmark');
      if (this.hud && this.hud.hit) this.hud.hit(anyKill);
    }
  }

  _meleeAttack() {
    this.swingT = 1;
    this.audio.play('blade_swing');
    if (this.hud && this.hud.slashPulse) this.hud.slashPulse();

    const def = this.def;
    const origin = this.camera.position.clone();
    const fwd = this.toForward(new THREE.Vector3());
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    let anyHit = false;
    let anyKill = false;

    for (const e of [...this.enemies.enemies]) {
      if (e.dead || e.spawnT < 0.3) continue;
      const dx = e.pos.x - origin.x;
      const dy = e.centerY - origin.y;
      const dz = e.pos.z - origin.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > def.range + 0.9) continue;
      const nx = dx / dist, ny = dy / dist, nz = dz / dist;
      const dot = nx * fwd.x + ny * fwd.y + nz * fwd.z;
      if (dot < 0.30) continue;
      const wt = this.raycastWorld(origin.x, origin.y, origin.z, nx, ny, nz, dist);
      if (wt < dist - 0.35) continue;
      const ep = new THREE.Vector3(e.pos.x, e.centerY, e.pos.z);
      const killed = this.enemies.damage(e, def.dmg, ep);
      anyHit = true;
      if (killed) anyKill = true;
      this.fx.impact(ep.x, ep.y, ep.z, 0x9ff5ff);
      this.fx.burst(ep.x, ep.y, ep.z, 0x9ff5ff, 9, { speed: 3.2, life: 0.4, gravity: 4 });
    }

    const center = origin.clone().addScaledVector(fwd, 1.45);
    for (let i = -3; i <= 3; i++) {
      const p = center.clone().addScaledVector(right, i * 0.34);
      p.y += 0.08 + Math.abs(i) * 0.025;
      this.fx.burst(p.x, p.y, p.z, 0x9ff5ff, 1, { speed: 0.7, life: 0.24, gravity: 0, size: 0.3 });
    }

    if (anyHit) {
      this.audio.play('blade_hit');
      if (this.hud && this.hud.hit) this.hud.hit(anyKill);
    }
  }

  raycastWorld(ox, oy, oz, dx, dy, dz, maxT) {
    let best = this.world.clipRayToArena(ox, oy, oz, dx, dy, dz, maxT);
    for (const b of this.world.getColliders()) {
      const t = rayAABB(ox, oy, oz, dx, dy, dz, b, best);
      if (t < best) best = t;
    }
    return best;
  }

  _updateGun(dt) {
    this.gunKick = Math.max(0, this.gunKick - dt * 5.5);
    this.swingT = Math.max(0, this.swingT - dt / 0.26);
    const speed = Math.hypot(this.vel.x, this.vel.z);
    const moveAmt = Math.min(1, speed / this.moveSpeed);
    const switchK = Math.max(0, this.switchT) / 0.32;
    const yOff = -switchK * 0.30;
    const bob = this.bobT;
    const sw = this.def.melee ? Math.sin(this.swingT * Math.PI) : 0;
    this.gunRoot.position.set(
      GUN_BASE.x + Math.cos(bob) * 0.008 * moveAmt - sw * 0.12,
      GUN_BASE.y + Math.sin(bob * 2) * 0.006 * moveAmt + yOff + sw * 0.18,
      GUN_BASE.z + this.gunKick * 0.09 - sw * 0.04
    );
    this.gunRoot.rotation.set(
      -0.01 + this.gunKick * 0.16 + sw * 0.42,
      0.24 - sw * 1.25,
      Math.sin(bob) * 0.012 * moveAmt + (1 - switchK) * 0.03 + this.dashRoll * 0.4 + sw * 0.82
    );
    if (this.muzzleT > 0) this.muzzle.visible = true;
  }

  die() {
    if (!this.alive) return;
    this.alive = false;
    this.audio.play('death');
    this.enemies.setWallhack(false);
    for (const s of this.skills) s.active = 0;
    this.fx.burst(this.pos.x, this.pos.y + 1, this.pos.z, 0xff3b52, 40, { speed: 8, life: 1.2, size: 0.7 });
    if (this.callbacks.onDeath) this.callbacks.onDeath();
  }

  takeDamage(amount, source) {
    if (!this.alive || this.iFrames > 0 || this.godMode) return;
    this.health -= amount;
    this.iFrames = 0.55;
    this.addShake(0.55);
    this.audio.play('hurt');
    if (this.hud && this.hud.damageFlash) this.hud.damageFlash();
    if (source) {
      const dx = this.pos.x - source.x;
      const dz = this.pos.z - source.z;
      const d = Math.hypot(dx, dz) || 1;
      this.vel.x += (dx / d) * 3.2;
      this.vel.z += (dz / d) * 3.2;
    }
    if (this.health <= 0) {
      this.health = 0;
      this.die();
    }
  }
}
