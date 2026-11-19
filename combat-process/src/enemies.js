// ---------------------------------------------------------------------------
// COMBAT PROCESS — glitch-code hostiles
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { TAU, clamp, damp, rand, randInt, segmentBlocked, dist2 } from './utils.js';
import { ARENA_RADIUS, ARENA_HEIGHT } from './world.js';
import { t } from './i18n.js';

const DEFS = {
  melee: {
    key: 'melee', color: 0xff4fd8, hp: 36, grow: 8, speed: 4.9, w: 1.9, h: 2.2,
    radius: 0.95, dmg: 12, range: 2.6, cooldown: 1.15, name: ['CRAWLER', '爬行者'], weight: 0.45,
  },
  ranged: {
    key: 'ranged', color: 0x5ff0ff, hp: 30, grow: 7, speed: 2.9, w: 1.7, h: 2.5,
    radius: 0.85, dmg: 8, range: 26, cooldown: 2.5, name: ['SPITTER', '喷吐者'], weight: 0.35,
  },
  drone: {
    key: 'drone', color: 0xffc247, hp: 26, grow: 6.2, speed: 3.7, w: 1.6, h: 1.7,
    radius: 0.8, dmg: 10, range: 24, cooldown: 3.0, name: ['DRIFTER', '浮游者'], weight: 0.2,
  },
};

function makeGlowTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.28)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,0.92)');
  g.addColorStop(0.62, 'rgba(0,0,0,0.82)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeBracketTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  ctx.strokeStyle = '#ffffff';
  ctx.fillStyle = '#ffffff';
  ctx.lineWidth = 4;
  const L = 22;
  const m = 5;
  // corner brackets
  for (const [x, y, sx, sy] of [[m, m, 1, 1], [128 - m, m, -1, 1], [m, 128 - m, 1, -1], [128 - m, 128 - m, -1, -1]]) {
    ctx.beginPath();
    ctx.moveTo(x + sx * L, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + sy * L);
    ctx.stroke();
  }
  // small center reticle ticks
  ctx.globalAlpha = 0.8;
  ctx.fillRect(62, 4, 4, 10);
  ctx.fillRect(62, 114, 4, 10);
  ctx.fillRect(4, 62, 10, 4);
  ctx.fillRect(114, 62, 10, 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

function makeGlitchTexture(type) {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S; c.height = S;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, S, S);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const chars = '01<>[]{}#$%&*+=?/\\|!;:';
  const put = (x, y, size, alpha) => {
    ctx.globalAlpha = alpha;
    ctx.font = `700 ${size}px "Consolas", monospace`;
    ctx.fillText(chars[(Math.random() * chars.length) | 0], x, y);
  };

  if (type === 'melee') {
    for (let i = 0; i < 78; i++) {
      const a = Math.random() * TAU;
      const r = Math.pow(Math.random(), 0.6) * 56;
      put(64 + Math.cos(a) * r, 64 + Math.sin(a) * r * 0.9, 12 + Math.random() * 9, 0.4 + Math.random() * 0.6);
    }
    for (let i = 0; i < 18; i++) {
      ctx.globalAlpha = 0.45 + Math.random() * 0.4;
      ctx.fillRect(64 + rand(-56, 56), 64 + rand(-56, 56), rand(3, 14), rand(2, 5));
    }
  } else if (type === 'ranged') {
    for (let y = 8; y < 122; y += 10) {
      for (let x = 36; x < 94; x += 9) {
        if (Math.random() < 0.83) put(x, y, 10 + Math.random() * 7, 0.4 + Math.random() * 0.6);
      }
    }
    ctx.globalAlpha = 0.95;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(44, 38, 14, 6);
    ctx.fillRect(70, 38, 14, 6);
    ctx.globalAlpha = 0.6;
    ctx.fillRect(38, 78, 52, 3);
  } else {
    for (let i = 0; i < 54; i++) {
      const a = (i / 54) * TAU;
      const r = 45 + Math.sin(i * 2.1) * 7;
      put(64 + Math.cos(a) * r, 64 + Math.sin(a) * r, 11 + Math.random() * 7, 0.5 + Math.random() * 0.5);
    }
    for (let i = 0; i < 28; i++) {
      put(64 + rand(-24, 24), 64 + rand(-20, 20), 10 + Math.random() * 7, 0.45 + Math.random() * 0.55);
    }
  }

  // digital tear lines
  for (let i = 0; i < 6; i++) {
    ctx.globalAlpha = 0.35 + Math.random() * 0.5;
    ctx.fillRect(rand(0, S * 0.4), rand(0, S), rand(20, 80), rand(1, 4));
  }
  // broken outline
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 4; i++) {
    if (Math.random() < 0.75) ctx.fillRect(4 + Math.random() * 20, 4, 24 + Math.random() * 30, 2);
    if (Math.random() < 0.75) ctx.fillRect(4 + Math.random() * 20, 122, 24 + Math.random() * 30, 2);
    if (Math.random() < 0.75) ctx.fillRect(4, 4 + Math.random() * 20, 2, 24 + Math.random() * 30);
    if (Math.random() < 0.75) ctx.fillRect(122, 4 + Math.random() * 20, 2, 24 + Math.random() * 30);
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

class Enemy {
  constructor(mgr, type, x, y, z, floor) {
    this.mgr = mgr;
    this.type = type;
    this.def = DEFS[type];
    this.floor = floor;
    this.pos = { x, y, z };
    this.homeY = y;
    this.hp = this.def.hp + (floor - 1) * this.def.grow;
    this.maxHp = this.hp;
    this.speed = this.def.speed * (1 + Math.min(0.45, (floor - 1) * 0.022));
    this.cooldown = rand(0.4, 1.6);
    this.windup = 0;
    this.flash = 0;
    this.dead = false;
    this.spawnDelay = 0;
    this.spawnT = 0;
    this.animOffset = Math.random() * 10;
    this.bobPhase = Math.random() * TAU;
    this.wobble = rand(0, TAU);
    this.strafeDir = Math.random() < 0.5 ? -1 : 1;

    const tex = mgr.textures[type][0];
    this.mat = new THREE.SpriteMaterial({
      map: tex,
      color: this.def.color,
      transparent: true,
      depthWrite: false,
      opacity: 0,
      fog: true,
    });
    this.sprite = new THREE.Sprite(this.mat);
    this.sprite.scale.set(this.def.w, this.def.h, 1);
    this.sprite.position.set(x, y + this.def.h * 0.5, z);
    this.sprite.visible = false;
    mgr.scene.add(this.sprite);

    this.glowMat = new THREE.SpriteMaterial({
      map: mgr.glowTex,
      color: this.def.color,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.glow = new THREE.Sprite(this.glowMat);
    this.glow.scale.set(this.def.w * 2.0, this.def.h * 1.7, 1);
    this.glow.position.copy(this.sprite.position);
    this.glow.visible = false;
    this.glow.renderOrder = 2;
    mgr.scene.add(this.glow);

    this.shadowMat = new THREE.SpriteMaterial({
      map: mgr.shadowTex,
      color: 0x000000,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      fog: true,
    });
    this.shadow = new THREE.Sprite(this.shadowMat);
    this.shadow.scale.set(this.def.w * 1.5, this.def.h * 1.4, 1);
    this.shadow.position.copy(this.sprite.position);
    this.shadow.visible = false;
    this.shadow.renderOrder = 1;
    mgr.scene.add(this.shadow);
    this.sprite.renderOrder = 3;

    this.bracketMat = new THREE.SpriteMaterial({
      map: mgr.bracketTex,
      color: this.def.color,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.bracket = new THREE.Sprite(this.bracketMat);
    this.bracket.scale.set(this.def.w * 1.55, this.def.h * 1.4, 1);
    this.bracket.position.copy(this.sprite.position);
    this.bracket.visible = false;
    this.bracket.renderOrder = 4;
    mgr.scene.add(this.bracket);

    this.ghostMat = new THREE.SpriteMaterial({
      map: tex,
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NormalBlending,
      fog: false,
    });
    this.ghost = new THREE.Sprite(this.ghostMat);
    this.ghost.scale.set(this.def.w * 1.1, this.def.h * 1.1, 1);
    this.ghost.visible = false;
    this.ghost.renderOrder = 999;
    mgr.scene.add(this.ghost);

    this.ghostGlowMat = new THREE.SpriteMaterial({
      map: mgr.glowTex, color: this.def.color, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, fog: false,
    });
    this.ghostGlow = new THREE.Sprite(this.ghostGlowMat);
    this.ghostGlow.scale.set(this.def.w * 2.1, this.def.h * 1.9, 1);
    this.ghostGlow.position.copy(this.sprite.position);
    this.ghostGlow.visible = false;
    this.ghostGlow.renderOrder = 998;
    mgr.scene.add(this.ghostGlow);

    this.ghostBracketMat = new THREE.SpriteMaterial({
      map: mgr.bracketTex, color: this.def.color, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, fog: false,
    });
    this.ghostBracket = new THREE.Sprite(this.ghostBracketMat);
    this.ghostBracket.scale.set(this.def.w * 1.75, this.def.h * 1.6, 1);
    this.ghostBracket.position.copy(this.sprite.position);
    this.ghostBracket.visible = false;
    this.ghostBracket.renderOrder = 1000;
    mgr.scene.add(this.ghostBracket);
  }

  get centerY() {
    return this.pos.y + this.def.h * 0.55;
  }

  get radius() {
    return this.def.radius;
  }

  update(dt) {
    if (this.spawnDelay > 0) {
      this.spawnDelay -= dt;
      return;
    }
    const m = this.mgr;
    const p = m.player;
    this.spawnT = Math.min(1, this.spawnT + dt / 0.55);
    const sp = this.spawnT;
    this.sprite.visible = true;
    this.glow.visible = !m.whitebox;
    this.shadow.visible = !m.whitebox;
    this.bracket.visible = !m.whitebox;
    this.mat.opacity = sp;
    this.glowMat.opacity = 0.30 * sp;
    this.shadowMat.opacity = 0.8 * sp;
    this.bracketMat.opacity = 0.72 * sp;
    const sc = 0.35 + 0.65 * sp;
    this.sprite.scale.set(this.def.w * sc, this.def.h * sc, 1);
    this.glow.scale.set(this.def.w * 2.0 * sc, this.def.h * 1.7 * sc, 1);
    this.shadow.scale.set(this.def.w * 1.5 * sc, this.def.h * 1.4 * sc, 1);
    this.bracket.scale.set(this.def.w * 1.55 * sc, this.def.h * 1.4 * sc, 1);

    if (this.flash > 0) this.flash -= dt;

    const tnow = m.time;
    const px = p.pos.x;
    const pz = p.pos.z;
    const py = p.pos.y;
    const dx = px - this.pos.x;
    const dz = pz - this.pos.z;
    const horiz = Math.hypot(dx, dz);
    const nx = horiz > 0.001 ? dx / horiz : 0;
    const nz = horiz > 0.001 ? dz / horiz : 0;

    if (sp < 1) {
      this.syncVisual(tnow);
      return;
    }

    if (this.type === 'melee') {
      this.updateMelee(dt, nx, nz, horiz, px, pz, py);
    } else if (this.type === 'ranged') {
      this.updateRanged(dt, nx, nz, horiz, px, pz, py);
    } else {
      this.updateDrone(dt, nx, nz, horiz, px, pz, py);
    }

    this.separate(dt);
    this.keepDistance(px, pz);
    this.clampArena();
    this.syncVisual(tnow);
  }

  keepDistance(px, pz) {
    const minD = this.type === 'melee' ? 2.35 : 4.0;
    const dx = px - this.pos.x;
    const dz = pz - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < minD && d > 0.001) {
      const push = minD - d;
      this.pos.x -= (dx / d) * push;
      this.pos.z -= (dz / d) * push;
    }
  }

  updateMelee(dt, nx, nz, horiz, px, pz, py) {
    const m = this.mgr;
    this.wobble += dt * 7;
    const side = Math.sin(this.wobble) * 0.35;
    let moveX = 0, moveZ = 0;
    if (horiz > this.def.range - 0.2) {
      moveX = (nx - nz * side) * this.speed;
      moveZ = (nz + nx * side) * this.speed;
    }
    this.pos.x += moveX * dt;
    this.pos.z += moveZ * dt;

    const ground = m.world.heightAt(this.pos.x, this.pos.z);
    const targetY = Math.min(Math.max(ground, py), py + 0.2);
    this.pos.y = damp(this.pos.y, targetY, 4.2, dt);

    this.cooldown -= dt;
    if (horiz < this.def.range && Math.abs(this.pos.y - py) < 2.2) {
      if (this.cooldown <= 0 && this.windup <= 0) {
        this.windup = 0.42;
      }
    }
    if (this.windup > 0) {
      this.windup -= dt;
      this.mat.color.setHex(0xffffff);
      this.glowMat.color.setHex(0xffffff);
      if (this.windup <= 0) {
        this.mat.color.setHex(this.def.color);
        this.glowMat.color.setHex(this.def.color);
        if (horiz < this.def.range + 0.9 && Math.abs(this.pos.y - py) < 2.4) {
          m.player.takeDamage(this.def.dmg, this.pos);
          m.fx.burst(this.pos.x, this.centerY, this.pos.z, this.def.color, 18, { speed: 5, life: 0.5 });
          m.audio.play('hurt');
        }
        this.cooldown = this.def.cooldown;
      }
    }
  }

  updateRanged(dt, nx, nz, horiz, px, pz, py) {
    const m = this.mgr;
    this.wobble += dt * 2;
    let moveX = 0, moveZ = 0;
    if (horiz < 8.5) {
      moveX = -nx * this.speed;
      moveZ = -nz * this.speed;
    } else if (horiz > 16) {
      moveX = nx * this.speed;
      moveZ = nz * this.speed;
    } else {
      moveX = -nz * this.speed * 0.75 * this.strafeDir;
      moveZ = nx * this.speed * 0.75 * this.strafeDir;
    }
    this.pos.x += moveX * dt;
    this.pos.z += moveZ * dt;
    const ground = m.world.heightAt(this.pos.x, this.pos.z);
    this.pos.y = damp(this.pos.y, ground + 0.9, 3.5, dt);

    this.cooldown -= dt;
    const canSee = !segmentBlocked(this.pos.x, this.centerY, this.pos.z, px, py + 1.0, pz, m.world.getColliders());
    if (this.cooldown <= 0 && horiz < this.def.range && canSee) {
      this.fireAt(px, py + 1.0, pz, 15.5, this.def.dmg, this.def.color, false);
      this.cooldown = this.def.cooldown * rand(0.85, 1.2);
    }
    if (this.cooldown < 0.45) {
      this.mat.color.setHex(0xffffff);
      this.glowMat.color.setHex(0xffffff);
    } else if (this.flash <= 0) {
      this.mat.color.setHex(this.def.color);
      this.glowMat.color.setHex(this.def.color);
    }
  }

  updateDrone(dt, nx, nz, horiz, px, pz, py) {
    const m = this.mgr;
    this.wobble += dt * 1.6;
    const desired = 11;
    let moveX = 0, moveZ = 0;
    if (horiz > desired + 2) {
      moveX = nx * this.speed;
      moveZ = nz * this.speed;
    } else if (horiz < desired - 2) {
      moveX = -nx * this.speed;
      moveZ = -nz * this.speed;
    } else {
      moveX = -nz * this.speed * 0.8 * this.strafeDir;
      moveZ = nx * this.speed * 0.8 * this.strafeDir;
    }
    this.pos.x += moveX * dt;
    this.pos.z += moveZ * dt;
    const targetY = Math.max(m.world.heightAt(this.pos.x, this.pos.z) + 2.6, py + 2.6) + Math.sin(this.wobble) * 0.35;
    this.pos.y = damp(this.pos.y, targetY, 2.5, dt);

    this.cooldown -= dt;
    if (this.cooldown <= 0 && horiz < this.def.range) {
      this.fireAt(px, py + 1.1, pz, 10.5, this.def.dmg, this.def.color, true);
      this.cooldown = this.def.cooldown * rand(0.85, 1.2);
    }
    if (this.cooldown < 0.55) {
      this.mat.color.setHex(0xffffff);
      this.glowMat.color.setHex(0xffffff);
    } else if (this.flash <= 0) {
      this.mat.color.setHex(this.def.color);
      this.glowMat.color.setHex(this.def.color);
    }
  }

  fireAt(tx, ty, tz, speed, damage, color, homing) {
    const ox = this.pos.x, oy = this.centerY, oz = this.pos.z;
    const dx = tx - ox, dy = ty - oy, dz = tz - oz;
    const len = Math.hypot(dx, dy, dz) || 1;
    this.mgr.spawnProjectile(ox, oy, oz, dx / len, dy / len, dz / len, { speed, damage, color, homing, owner: this });
    this.mgr.audio.play('enemy_shot');
    this.mgr.fx.burst(ox, oy, oz, color, 5, { speed: 2, life: 0.25, gravity: 0, size: 0.3 });
  }

  separate(dt) {
    const m = this.mgr;
    for (const o of m.enemies) {
      if (o === this || o.dead) continue;
      const dx = this.pos.x - o.pos.x;
      const dz = this.pos.z - o.pos.z;
      const d = Math.hypot(dx, dz);
      const min = this.def.radius + o.def.radius + 0.35;
      if (d > 0.001 && d < min) {
        const push = ((min - d) / min) * 4 * dt;
        this.pos.x += (dx / d) * push;
        this.pos.z += (dz / d) * push;
      }
    }
  }

  clampArena() {
    const r = Math.hypot(this.pos.x, this.pos.z);
    const maxR = ARENA_RADIUS - 1.4;
    if (r > maxR) {
      this.pos.x = (this.pos.x / r) * maxR;
      this.pos.z = (this.pos.z / r) * maxR;
    }
    // keep out of the elevator shaft
    if (Math.abs(this.pos.x) < 4.1 && Math.abs(this.pos.z) < 4.1) {
      if (Math.abs(this.pos.x) > Math.abs(this.pos.z)) this.pos.x = this.pos.x > 0 ? 4.1 : -4.1;
      else this.pos.z = this.pos.z > 0 ? 4.1 : -4.1;
    }
    // push out of solid obstacles unless standing on top of them
    const rr = this.def.radius * 0.45;
    for (const b of this.mgr.world.obstacleColliders) {
      if (this.pos.x > b.min.x - rr && this.pos.x < b.max.x + rr &&
          this.pos.z > b.min.z - rr && this.pos.z < b.max.z + rr &&
          this.pos.y < b.max.y - 0.3) {
        const dl = this.pos.x - b.min.x, dr = b.max.x - this.pos.x;
        const db = this.pos.z - b.min.z, df = b.max.z - this.pos.z;
        const m = Math.min(dl, dr, db, df);
        if (m === dl) this.pos.x = b.min.x - rr;
        else if (m === dr) this.pos.x = b.max.x + rr;
        else if (m === db) this.pos.z = b.min.z - rr;
        else this.pos.z = b.max.z + rr;
      }
    }
    this.pos.y = clamp(this.pos.y, 0, ARENA_HEIGHT - 2);
  }

  syncVisual(tnow) {
    const bob = Math.sin(tnow * 2.4 + this.bobPhase) * 0.10;
    const cx = this.pos.x;
    const cy = this.pos.y + this.def.h * 0.5 + bob;
    const cz = this.pos.z;
    this.sprite.position.set(cx, cy, cz);
    this.glow.position.set(cx, cy, cz);
    this.shadow.position.set(cx, cy, cz);
    this.ghost.position.set(cx, cy, cz);
    this.ghostGlow.position.set(cx, cy, cz);
    this.ghostBracket.position.set(cx, cy, cz);
    this.bracket.position.set(cx, cy, cz);

    // fade the glitch mass when it is right in the player's face
    const p = this.mgr.player;
    const eyeY = p.pos.y + 1.62;
    const dist = Math.hypot(cx - p.pos.x, cy - eyeY, cz - p.pos.z);
    const nearFade = Math.min(1, Math.max(0.16, (dist - 1.35) / 2.3));
    this.mat.opacity = this.spawnT * nearFade;
    this.glowMat.opacity = 0.30 * this.spawnT * nearFade;
    this.bracketMat.opacity = 0.72 * this.spawnT * (0.45 + 0.55 * nearFade);

    if (!this.mgr.whitebox) {
      const frame = ((tnow * 8 + this.animOffset) | 0) % 3;
      const tex = this.mgr.textures[this.type][frame];
      if (this.mat.map !== tex) {
        this.mat.map = tex;
        this.ghostMat.map = tex;
      }
    }
    if (this.flash > 0) {
      this.mat.color.setHex(0xffffff);
      this.glowMat.color.setHex(0xffffff);
    }
    this.ghost.visible = this.mgr.wallhack && !this.mgr.whitebox && this.spawnT > 0.8;
    this.ghostGlow.visible = this.ghost.visible;
    this.ghostBracket.visible = this.ghost.visible;
    if (this.ghost.visible) {
      this.ghostMat.opacity = 0.55 + 0.3 * Math.sin(tnow * 6 + this.bobPhase);
      this.ghostGlowMat.opacity = 0.2 + 0.08 * Math.sin(tnow * 4);
      this.ghostBracketMat.opacity = 0.75 + 0.2 * Math.sin(tnow * 6);
      const gs = 1.04 + 0.04 * Math.sin(tnow * 4);
      this.ghostBracket.scale.set(this.def.w * 1.75 * gs, this.def.h * 1.6 * gs, 1);
    }
  }

  applyWhitebox(on) {
    if (on) {
      this.mat.map = null;
      this.mat.color.setHex(this.def.color);
      this.mat.needsUpdate = true;
      this.glow.visible = false;
      this.shadow.visible = false;
      this.bracket.visible = false;
      this.ghost.visible = false;
      this.ghostGlow.visible = false;
      this.ghostBracket.visible = false;
    } else {
      this.mat.map = this.mgr.textures[this.type][0];
      this.mat.needsUpdate = true;
      this.glow.visible = this.spawnT > 0.2;
      this.shadow.visible = this.spawnT > 0.2;
      this.bracket.visible = this.spawnT > 0.2;
    }
  }

  dispose() {
    this.mgr.scene.remove(this.sprite);
    this.mgr.scene.remove(this.glow);
    this.mgr.scene.remove(this.ghost);
    this.mgr.scene.remove(this.shadow);
    this.mgr.scene.remove(this.bracket);
    this.mgr.scene.remove(this.ghostGlow);
    this.mgr.scene.remove(this.ghostBracket);
    this.mat.dispose();
    this.glowMat.dispose();
    this.ghostMat.dispose();
    this.shadowMat.dispose();
    this.bracketMat.dispose();
    this.ghostGlowMat.dispose();
    this.ghostBracketMat.dispose();
  }
}

class Projectile {
  constructor(mgr, x, y, z, dx, dy, dz, opts) {
    this.mgr = mgr;
    this.pos = new THREE.Vector3(x, y, z);
    this.prev = this.pos.clone();
    this.vel = new THREE.Vector3(dx, dy, dz).multiplyScalar(opts.speed);
    this.damage = opts.damage;
    this.color = opts.color;
    this.homing = opts.homing ? 2.1 : 0;
    this.life = 5;
    this.dead = false;
    this.trailT = 0;
    this.mat = new THREE.SpriteMaterial({
      map: mgr.glowTex,
      color: this.color,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.95,
      fog: false,
    });
    this.sprite = new THREE.Sprite(this.mat);
    this.sprite.scale.setScalar(0.85);
    this.sprite.position.copy(this.pos);
    this.sprite.renderOrder = 4;
    mgr.scene.add(this.sprite);
  }

  update(dt) {
    this.life -= dt;
    if (this.life <= 0) return this.kill(false);
    this.prev.copy(this.pos);

    if (this.homing) {
      const pl = this.mgr.player;
      const tx = pl.pos.x - this.pos.x;
      const ty = pl.pos.y + 1.0 - this.pos.y;
      const tz = pl.pos.z - this.pos.z;
      const len = Math.hypot(tx, ty, tz) || 1;
      const speed = this.vel.length();
      const desired = new THREE.Vector3(tx / len, ty / len, tz / len).multiplyScalar(speed);
      this.vel.lerp(desired, Math.min(1, this.homing * dt));
      this.vel.setLength(speed);
    }

    this.pos.addScaledVector(this.vel, dt);
    if (this.pos.length() > ARENA_RADIUS + 2 || this.pos.y < 0.05 || this.pos.y > ARENA_HEIGHT - 0.1) {
      this.mgr.fx.impact(this.pos.x, Math.max(0.2, this.pos.y), this.pos.z, this.color);
      return this.kill(false);
    }
    if (Math.hypot(this.pos.x, this.pos.z) > ARENA_RADIUS - 0.3) {
      this.mgr.fx.impact(this.pos.x, this.pos.y, this.pos.z, this.color);
      return this.kill(false);
    }

    const pl = this.mgr.player;
    const pcx = pl.pos.x, pcy = pl.pos.y + 1.0, pcz = pl.pos.z;
    const dx = this.pos.x - pcx, dy = this.pos.y - pcy, dz = this.pos.z - pcz;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 0.95) {
      pl.takeDamage(this.damage, this.pos);
      this.mgr.fx.burst(this.pos.x, this.pos.y, this.pos.z, this.color, 14, { speed: 4, life: 0.45 });
      return this.kill(false);
    }

    // obstacle / door collision
    const cols = this.mgr.world.getColliders();
    if (segmentBlocked(this.prev.x, this.prev.y, this.prev.z, this.pos.x, this.pos.y, this.pos.z, cols)) {
      this.mgr.fx.impact(this.pos.x, this.pos.y, this.pos.z, this.color);
      return this.kill(false);
    }

    this.sprite.position.copy(this.pos);
    this.trailT -= dt;
    if (this.trailT <= 0) {
      this.trailT = 0.06;
      this.mgr.fx.burst(this.pos.x, this.pos.y, this.pos.z, this.color, 1, { speed: 0.7, life: 0.28, gravity: 0, size: 0.22, drag: 3 });
    }
  }

  kill(explode) {
    if (this.dead) return;
    this.dead = true;
    this.mgr.scene.remove(this.sprite);
    this.mat.dispose();
    if (explode) this.mgr.fx.burst(this.pos.x, this.pos.y, this.pos.z, this.color, 10, { speed: 3 });
  }
}

class Pickup {
  constructor(scene, kind, x, y, z) {
    this.kind = kind;
    this.pos = { x, y, z };
    this.scene = scene;
    this.t = 0;
    this.dead = false;
    this.color = kind === 'repair' ? 0x7cffb2 : 0x5ff0ff;
    this.group = new THREE.Group();
    this.mesh = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.34, 0),
      new THREE.MeshBasicMaterial({ color: this.color })
    );
    this.group.add(this.mesh);
    const mat = new THREE.SpriteMaterial({ map: Pickup.glowTex, color: this.color, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
    this.glow = new THREE.Sprite(mat);
    this.glow.scale.setScalar(2.2);
    this.group.add(this.glow);
    this.group.position.set(x, y + 0.9, z);
    scene.add(this.group);
  }

  update(dt, player) {
    this.t += dt;
    if (this.t > 25) return this.kill();
    this.group.position.y = this.pos.y + 0.9 + Math.sin(this.t * 3) * 0.18;
    this.mesh.rotation.y += dt * 2;
    this.mesh.rotation.x += dt * 1.2;
    const dx = player.pos.x - this.pos.x;
    const dz = player.pos.z - this.pos.z;
    const dy = player.pos.y + 0.9 - this.group.position.y;
    if (dx * dx + dz * dz < 2.4 && Math.abs(dy) < 2.0) {
      if (this.kind === 'repair') player.heal(12);
      else player.addMemory(16);
      if (this.mgr && this.mgr.onPickup) this.mgr.onPickup(this.kind, this.kind === 'repair' ? 12 : 16);
      return this.kill();
    }
    return false;
  }

  kill() {
    if (this.dead) return true;
    this.dead = true;
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material && !o.material.userData.shared) o.material.dispose();
    });
    return true;
  }
}

export class EnemyManager {
  constructor({ scene, world, fx, audio, onKill, onPickup }) {
    this.scene = scene;
    this.world = world;
    this.fx = fx;
    this.audio = audio;
    this.onKill = onKill || (() => {});
    this.onPickup = onPickup || (() => {});
    this.enemies = [];
    this.projectiles = [];
    this.pickups = [];
    this.player = null;
    this.wallhack = false;
    this.whitebox = false;
    this.time = 0;
    this.kills = 0;
    this.glowTex = makeGlowTexture();
    this.shadowTex = makeShadowTexture();
    this.bracketTex = makeBracketTexture();
    Pickup.glowTex = this.glowTex;
    this.textures = {
      melee: [makeGlitchTexture('melee'), makeGlitchTexture('melee'), makeGlitchTexture('melee')],
      ranged: [makeGlitchTexture('ranged'), makeGlitchTexture('ranged'), makeGlitchTexture('ranged')],
      drone: [makeGlitchTexture('drone'), makeGlitchTexture('drone'), makeGlitchTexture('drone')],
    };
  }

  setPlayer(p) {
    this.player = p;
  }

  setWallhack(on) {
    this.wallhack = on;
    if (!on) {
      for (const e of this.enemies) {
        e.ghost.visible = false;
        e.ghostGlow.visible = false;
        e.ghostBracket.visible = false;
      }
    }
  }

  setWhitebox(on) {
    this.whitebox = on;
    for (const e of this.enemies) e.applyWhitebox(on);
  }

  spawnWave(count, floor, rng, spawnDelayBase = 0) {
    const types = [];
    for (let i = 0; i < count; i++) {
      const r = rng.next();
      if (r < 0.45) types.push('melee');
      else if (r < 0.8) types.push('ranged');
      else types.push('drone');
    }
    this.spawnList(types, floor, rng, spawnDelayBase);
    return types.length;
  }

  spawnList(types, floor, rng, base = 0) {
    let spawned = 0;
    for (let i = 0; i < types.length; i++) {
      const type = types[i];
      let pt = this.world.findSpawnPoint(this.player.pos, rng, 10, 22);
      if (!pt) pt = this.world.findSpawnPoint(this.player.pos, rng, 7, 28);
      if (!pt) {
        // fallback ring
        const a = rng.range(0, TAU);
        const x = Math.cos(a) * 26, z = Math.sin(a) * 26;
        pt = { x, z, y: this.world.heightAt(x, z) };
      }
      if (type === 'drone') {
        pt.y = Math.max(pt.y + 2.4, this.player.pos.y + 2.2);
      }
      const e = new Enemy(this, type, pt.x, pt.y, pt.z, floor);
      e.spawnDelay = base + i * 0.16;
      this.enemies.push(e);
      if (this.whitebox) e.applyWhitebox(true);
      spawned++;
      if (this.fx) {
        this.fx.ring(pt.x, pt.y, pt.z, DEFS[type].color, 3.2, 0.55);
        this.fx.burst(pt.x, pt.y + 1, pt.z, DEFS[type].color, 12, { speed: 3, life: 0.6, gravity: -1 });
      }
    }
    return spawned;
  }

  spawnProjectile(x, y, z, dx, dy, dz, opts) {
    this.projectiles.push(new Projectile(this, x, y, z, dx, dy, dz, opts));
  }

  ensurePickup(kind, x, y, z) {
    const p = new Pickup(this.scene, kind, x, y, z);
    p.mgr = this;
    this.pickups.push(p);
  }

  aliveCount() {
    let n = 0;
    for (const e of this.enemies) if (!e.dead) n++;
    return n;
  }

  update(dt) {
    this.time += dt;
    if (!this.player) return;
    for (const e of this.enemies) if (!e.dead) e.update(dt);

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.update(dt);
      if (p.dead) this.projectiles.splice(i, 1);
    }

    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      if (p.update(dt, this.player)) this.pickups.splice(i, 1);
    }
  }

  raycast(ox, oy, oz, dx, dy, dz, maxDist) {
    let best = null;
    let bestT = maxDist;
    for (const e of this.enemies) {
      if (e.dead || e.spawnT < 0.65) continue;
      const cx = e.pos.x, cy = e.centerY, cz = e.pos.z;
      const lx = cx - ox, ly = cy - oy, lz = cz - oz;
      const tca = lx * dx + ly * dy + lz * dz;
      if (tca < 0) continue;
      const d2 = lx * lx + ly * ly + lz * lz - tca * tca;
      const r = e.def.w * 0.62;
      if (d2 > r * r) continue;
      const thc = Math.sqrt(Math.max(0, r * r - d2));
      const t0 = Math.max(0, tca - thc);
      if (t0 < bestT) {
        bestT = t0;
        best = e;
      }
    }
    return best ? { enemy: best, t: bestT } : null;
  }

  damage(enemy, amount, hitPos, isSplash = false) {
    if (!enemy || enemy.dead) return false;
    enemy.hp -= amount;
    enemy.flash = 0.09;
    enemy.mat.color.setHex(0xffffff);
    enemy.glowMat.color.setHex(0xffffff);
    if (this.fx) this.fx.burst(hitPos.x, hitPos.y, hitPos.z, enemy.def.color, isSplash ? 5 : 8, { speed: 3.5, life: 0.35, size: 0.3, gravity: 5 });
    if (enemy.hp <= 0) {
      this.killEnemy(enemy);
      return true;
    }
    return false;
  }

  damageRadius(x, y, z, radius, amount) {
    let hits = 0;
    for (const e of [...this.enemies]) {
      if (e.dead) continue;
      const d = Math.hypot(e.pos.x - x, e.centerY - y, e.pos.z - z);
      if (d > radius) continue;
      const falloff = 1 - (d / radius) * 0.65;
      const blocked = segmentBlocked(x, y, z, e.pos.x, e.centerY, e.pos.z, this.world.getColliders());
      if (blocked && d > 1.5) continue;
      this.damage(e, amount * falloff, { x: e.pos.x, y: e.centerY, z: e.pos.z }, true);
      hits++;
    }
    return hits;
  }

  killEnemy(enemy) {
    if (enemy.dead) return;
    enemy.dead = true;
    this.kills++;
    this.fx.burst(enemy.pos.x, enemy.centerY, enemy.pos.z, enemy.def.color, 34, { speed: 8, life: 1.0, size: 0.6, gravity: 7 });
    this.fx.ring(enemy.pos.x, enemy.pos.y, enemy.pos.z, enemy.def.color, 4.5, 0.7);
    this.audio.play('kill');
    if (Math.random() < 0.22) {
      const kind = Math.random() < 0.55 ? 'repair' : 'memory';
      const py = this.world.heightAt(enemy.pos.x, enemy.pos.z);
      this.ensurePickup(kind, enemy.pos.x, py, enemy.pos.z);
    }
    enemy.dispose();
    const idx = this.enemies.indexOf(enemy);
    if (idx >= 0) this.enemies.splice(idx, 1);
    this.onKill(enemy);
  }

  clearAll() {
    for (const e of this.enemies) e.dispose();
    this.enemies.length = 0;
    for (const p of this.projectiles) p.kill(false);
    this.projectiles.length = 0;
    for (const p of this.pickups) p.kill();
    this.pickups.length = 0;
  }

  killAll() {
    let n = 0;
    for (const e of [...this.enemies]) {
      if (!e.dead) {
        e.dead = true;
        this.kills++;
        n++;
        this.fx.burst(e.pos.x, e.centerY, e.pos.z, e.def.color, 18, {
          speed: 6, life: 0.65, size: 0.45, gravity: 6,
        });
        this.fx.ring(e.pos.x, e.pos.y, e.pos.z, e.def.color, 3.2, 0.55);
      }
      e.dispose();
    }
    this.enemies.length = 0;
    for (const p of this.projectiles) p.kill(false);
    this.projectiles.length = 0;
    if (n > 0) this.audio.play('kill');
    return n;
  }

  findBestTarget(origin, dir, maxAngleDot = 0.94, maxDist = 60) {
    let best = null;
    let bestScore = -1;
    for (const e of this.enemies) {
      if (e.dead || e.spawnT < 0.7) continue;
      const dx = e.pos.x - origin.x;
      const dy = e.centerY - origin.y;
      const dz = e.pos.z - origin.z;
      const d = Math.hypot(dx, dy, dz);
      if (d > maxDist || d < 0.5) continue;
      const dot = (dx * dir.x + dy * dir.y + dz * dir.z) / d;
      if (dot < maxAngleDot) continue;
      const blocked = segmentBlocked(origin.x, origin.y, origin.z, e.pos.x, e.centerY, e.pos.z, this.world.getColliders());
      if (blocked) continue;
      const score = dot - d * 0.0015;
      if (score > bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  getDebug() {
    return {
      enemies: this.enemies.length,
      projectiles: this.projectiles.length,
      pickups: this.pickups.length,
      wallhack: this.wallhack,
    };
  }
}

export { DEFS as ENEMY_DEFS };
