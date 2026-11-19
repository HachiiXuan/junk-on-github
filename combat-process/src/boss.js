// ---------------------------------------------------------------------------
// BOSS — SECURITY NODE
// A hanging surveillance monitor wired to a giant laser emitter. Phase 1 is
// shielded by three battery banks; the player must bait the tracking laser
// into them, then shoot the exposed node in phase 2.
// ---------------------------------------------------------------------------
import * as THREE from 'three';
import { clamp } from './utils.js';

const MONITOR = new THREE.Vector3(0, 22.6, 12);
const EMITTER = new THREE.Vector3(0, 18.2, 12);
const BATTERY_POS = [
  [-14, 4],
  [14, 4],
  [-16, 20],
];
const DOWN = new THREE.Vector3(0, -1, 0);

function basic(color, opts = {}) {
  return new THREE.MeshBasicMaterial({
    color, toneMapped: false,
    transparent: opts.opacity !== undefined,
    opacity: opts.opacity !== undefined ? opts.opacity : 1,
    side: opts.side || THREE.FrontSide,
    blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: opts.depthWrite !== undefined ? opts.depthWrite : true,
    wireframe: !!opts.wireframe,
  });
}

function box(w, h, d, color, x, y, z, opts = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), basic(color, opts));
  m.position.set(x, y, z);
  return m;
}

function cylinder(rTop, rBottom, h, seg, color, x, y, z, opts = {}) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBottom, h, seg), basic(color, opts));
  m.position.set(x, y, z);
  return m;
}

function cylinderBetween(a, b, radius, color, opts = {}) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 6), basic(color, opts));
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return m;
}

function distPointSegment(p, a, b) {
  const ab = new THREE.Vector3().subVectors(b, a);
  const ap = new THREE.Vector3().subVectors(p, a);
  const denom = ab.lengthSq();
  if (denom < 1e-6) return ap.length();
  const t = clamp(ap.dot(ab) / denom, 0, 1);
  const c = new THREE.Vector3().copy(a).addScaledVector(ab, t);
  return c.distanceTo(p);
}

function raySphere(origin, dir, center, radius) {
  const oc = new THREE.Vector3().subVectors(origin, center);
  const b = oc.dot(dir);
  const c = oc.dot(oc) - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const t = -b - Math.sqrt(disc);
  return t > 0 ? t : -1;
}

export class Boss {
  constructor({ scene, world, fx, audio, onEvent }) {
    this.scene = scene;
    this.world = world;
    this.fx = fx;
    this.audio = audio;
    this.onEvent = onEvent || (() => {});
    this.active = false;
    this.dead = false;
    this.phase = 1;
    this.floor = 10;
    this.maxHp = 1000;
    this.hp = 1000;
    this.batteriesLeft = 3;
    this.laserActive = false;
    this.laserT = 0;
    this.laserRestLen = 2;
    this.laserRestAfter = 2;
    this.laserResting = 2;
    this.laserDamageCd = 0;
    this.hitAudioCd = 0;
    this.shieldFlash = 0;
    this.hitFlash = 0;
    this.deathT = 0;
    this.screenT = 0;
    this.explodeT = 0;
    this.aim = new THREE.Vector2(0, 9);
    this.lastTarget = new THREE.Vector2(0, 9);
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this._tmpC = new THREE.Vector3();
    this._tmpD = new THREE.Vector3();
    this._tmpDir = new THREE.Vector3();
    this.animT = 0;
    this.laserResting = 2;
    this._build();
    this.stop();
  }

  // -------------------------------------------------------------------------
  _build() {
    this.group = new THREE.Group();
    this.group.frustumCulled = false;
    this.scene.add(this.group);

    // hanging gantry / cables ------------------------------------------------
    const gantry = box(9.5, 0.7, 2.4, 0x26343c, 0, 31.0, 12);
    this.group.add(gantry);
    for (const x of [-3.0, -1.0, 1.0, 3.0]) {
      this.group.add(cylinderBetween(
        new THREE.Vector3(x, 31.0, 12),
        new THREE.Vector3(x, 24.45, 12),
        0.10, 0x141c22,
      ));
      this.group.add(box(0.16, 0.3, 0.16, 0xff3b52, x, 27.2, 12.25));
    }

    // monitor ---------------------------------------------------------------
    this.monitor = new THREE.Group();
    this.monitor.position.copy(MONITOR);
    this.monitor.rotation.x = -0.62; // tilt the screen down toward the arena
    this.group.add(this.monitor);

    this.monitor.add(box(6.6, 3.7, 1.2, 0x314752, 0, 0, 0));
    this.monitor.add(box(6.9, 0.22, 1.35, 0x6f8b96, 0, 1.82, 0));
    this.monitor.add(box(6.9, 0.22, 1.35, 0x6f8b96, 0, -1.82, 0));
    this.monitor.add(box(0.22, 3.7, 1.35, 0x6f8b96, -3.3, 0, 0));
    this.monitor.add(box(0.22, 3.7, 1.35, 0x6f8b96, 3.3, 0, 0));
    this.monitor.add(box(1.5, 0.35, 0.6, 0xff3b52, -2.3, 1.62, -0.62));
    this.monitor.add(box(1.5, 0.35, 0.6, 0xff3b52, 2.3, 1.62, -0.62));
    this.monitor.add(box(6.2, 0.12, 0.35, 0x5ff0ff, 0, -1.56, -0.62));
    this.monitor.add(box(0.42, 0.42, 1.8, 0x0f171c, -2.6, 1.35, 0.7));
    this.monitor.add(box(0.42, 0.42, 1.8, 0x0f171c, 2.6, 1.35, 0.7));
    const monitorEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(6.6, 3.7, 1.2)),
      new THREE.LineBasicMaterial({ color: 0x91f6ff, transparent: true, opacity: 0.55 }),
    );
    this.monitor.add(monitorEdges);

    this.screenCanvas = document.createElement('canvas');
    this.screenCanvas.width = 512;
    this.screenCanvas.height = 256;
    this.screenCtx = this.screenCanvas.getContext('2d');
    this.screenTex = new THREE.CanvasTexture(this.screenCanvas);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    this.screenMat = new THREE.MeshBasicMaterial({
      map: this.screenTex, toneMapped: false, side: THREE.DoubleSide,
    });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(5.7, 2.85), this.screenMat);
    screen.position.set(0, 0, -0.63);
    screen.rotation.y = Math.PI;
    this.monitor.add(screen);

    // giant laser emitter ---------------------------------------------------
    this.emitter = new THREE.Group();
    this.emitter.position.copy(EMITTER);
    this.group.add(this.emitter);
    this.emitter.add(box(5.2, 3.4, 4.6, 0x334851, 0, 0, 0));
    this.emitter.add(box(5.7, 0.4, 5.0, 0x6c8994, 0, 1.75, 0));
    this.emitter.add(box(0.9, 3.4, 0.9, 0x162228, -2.0, 0, 0));
    this.emitter.add(box(0.9, 3.4, 0.9, 0x162228, 2.0, 0, 0));
    this.emitter.add(box(4.8, 0.25, 0.2, 0xff3b52, 0, -1.2, -2.32));
    const emitterEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(5.2, 3.4, 4.6)),
      new THREE.LineBasicMaterial({ color: 0xff7583, transparent: true, opacity: 0.5 }),
    );
    this.emitter.add(emitterEdges);
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.16, 6, 36), basic(0xff3b52));
    ring1.rotation.x = Math.PI / 2;
    this.emitter.add(ring1);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.11, 6, 32), basic(0xffd0a0));
    ring2.rotation.x = Math.PI / 2;
    ring2.position.y = -1.35;
    this.emitter.add(ring2);

    this.aimGroup = new THREE.Group();
    this.emitter.add(this.aimGroup);
    this.aimGroup.add(cylinder(0.85, 0.62, 3.4, 12, 0x4a606b, 0, -1.6, 0));
    this.aimGroup.add(cylinder(0.82, 0.82, 0.32, 12, 0xff3b52, 0, -3.25, 0));
    this.aimGroup.add(cylinder(0.5, 0.5, 0.2, 12, 0xffe0d0, 0, -3.43, 0));
    this.lens = new THREE.Mesh(new THREE.SphereGeometry(0.5, 12, 10), basic(0xffe0d0));
    this.lens.position.set(0, -3.55, 0);
    this.aimGroup.add(this.lens);

    // hot lens glow, visible from across the arena
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 128; glowCanvas.height = 128;
    const gctx = glowCanvas.getContext('2d');
    const grad = gctx.createRadialGradient(64, 64, 3, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255,245,225,1)');
    grad.addColorStop(0.18, 'rgba(255,120,90,0.95)');
    grad.addColorStop(0.48, 'rgba(255,45,64,0.55)');
    grad.addColorStop(1, 'rgba(255,20,40,0)');
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, 128, 128);
    this.emitterGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(glowCanvas), color: 0xff6a6a,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
    }));
    this.emitterGlow.scale.setScalar(4.8);
    this.emitterGlow.position.set(0, -3.5, 0);
    this.emitterGlow.renderOrder = 18;
    this.aimGroup.add(this.emitterGlow);

    // shield bubble ---------------------------------------------------------
    this.shield = new THREE.Mesh(
      new THREE.SphereGeometry(4.8, 22, 14),
      basic(0x5ff0ff, { wireframe: true, opacity: 0.22, additive: true, depthWrite: false }),
    );
    this.shield.position.copy(MONITOR);
    this.group.add(this.shield);
    this.shieldCore = new THREE.Mesh(
      new THREE.SphereGeometry(4.55, 22, 14),
      basic(0x2ac8ee, { opacity: 0.045, additive: true, depthWrite: false }),
    );
    this.shieldCore.position.copy(MONITOR);
    this.group.add(this.shieldCore);

    // support arms from monitor to emitter
    this.group.add(cylinderBetween(
      new THREE.Vector3(-3.0, 21.1, 12), new THREE.Vector3(-1.9, 19.9, 12), 0.24, 0x5a7480,
    ));
    this.group.add(cylinderBetween(
      new THREE.Vector3(3.0, 21.1, 12), new THREE.Vector3(1.9, 19.9, 12), 0.24, 0x5a7480,
    ));

    // battery banks ---------------------------------------------------------
    this.batteries = BATTERY_POS.map(([x, z], i) => this._buildBattery(x, z, i));

    // laser beams -----------------------------------------------------------
    this.beamInner = new THREE.Mesh(
      new THREE.CylinderGeometry(0.15, 0.15, 1, 8),
      basic(0xffd8d0, { additive: true, opacity: 0.98, depthWrite: false }),
    );
    this.beamOuter = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.62, 1, 12),
      basic(0xff2438, { additive: true, opacity: 0.22, depthWrite: false }),
    );
    this.beamGlow = new THREE.Mesh(
      new THREE.CylinderGeometry(1.05, 1.05, 1, 12),
      basic(0xff1028, { additive: true, opacity: 0.07, depthWrite: false }),
    );
    this.warnBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 1, 5),
      basic(0xff3048, { additive: true, opacity: 0.32, depthWrite: false }),
    );
    this.impact = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 1.55, 32),
      basic(0xff3b52, { additive: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.impact.rotation.x = -Math.PI / 2;
    this.aimRing = new THREE.Mesh(
      new THREE.RingGeometry(2.1, 2.45, 32),
      basic(0xff3b52, { additive: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.aimRing.rotation.x = -Math.PI / 2;
    for (const m of [this.beamInner, this.beamOuter, this.beamGlow, this.warnBeam, this.impact, this.aimRing]) {
      m.visible = false;
      this.group.add(m);
    }

    // arena warning ring under the boss
    this.floorRing = new THREE.Mesh(
      new THREE.RingGeometry(5.0, 5.35, 48),
      basic(0xff3b52, { additive: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.floorRing.rotation.x = -Math.PI / 2;
    this.floorRing.position.set(0, 0.03, 12);
    this.group.add(this.floorRing);

    // light + telemetry
    this.redLight = new THREE.PointLight(0xff3344, 220, 34, 2);
    this.redLight.position.set(0, 20.0, 12);
    this.scene.add(this.redLight);
    this.redLight.visible = false;

    this.screenCtx.fillStyle = '#040807';
    this.screenCtx.fillRect(0, 0, 512, 256);
    this.screenTex.needsUpdate = true;
  }

  _buildBattery(x, z, i) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    this.group.add(g);

    g.add(box(3.0, 0.35, 3.0, 0x202c32, 0, 0.17, 0));
    g.add(box(2.0, 3.6, 2.0, 0x27363c, 0, 2.0, 0));
    g.add(box(2.15, 0.22, 2.15, 0x4a5e68, 0, 3.85, 0));
    g.add(box(0.24, 3.4, 0.12, 0xff3b52, -1.01, 2.0, 0));
    g.add(box(0.24, 3.4, 0.12, 0xff3b52, 1.01, 2.0, 0));
    const coreMat = basic(0x5ff0ff, { additive: true, opacity: 0.9, depthWrite: false });
    const core = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.7, 0.55), coreMat);
    core.position.set(0, 2.0, -0.99);
    g.add(core);
    const sideCore = new THREE.Mesh(new THREE.BoxGeometry(0.55, 2.7, 0.55), coreMat);
    sideCore.position.set(0, 2.0, 0.99);
    g.add(sideCore);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.7, 0.09, 6, 28),
      basic(0x5ff0ff, { additive: true, opacity: 0.75, depthWrite: false }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 4.2;
    g.add(ring);
    const pad = new THREE.Mesh(
      new THREE.RingGeometry(2.1, 2.45, 32),
      basic(0x5ff0ff, { opacity: 0.24, depthWrite: false, side: THREE.DoubleSide }),
    );
    pad.rotation.x = -Math.PI / 2;
    pad.position.y = 0.02;
    g.add(pad);

    const tetherGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 4.1, 0),
      new THREE.Vector3(-x, MONITOR.y - 0.4, MONITOR.z - z),
    ]);
    const tether = new THREE.Line(tetherGeo, new THREE.LineBasicMaterial({
      color: 0x5ff0ff, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    g.add(tether);
    const scorch = box(2.05, 0.18, 2.05, 0x1a1012, 0, 2.2, 0);
    scorch.visible = false;
    g.add(scorch);

    return {
      index: i, group: g, coreMat, core, sideCore, ring, pad, tether, scorch,
      alive: true, x, z, hitR: 3.2,
    };
  }

  // -------------------------------------------------------------------------
  start(floor) {
    this.stop();
    this.floor = floor;
    this.active = true;
    this.dead = false;
    this.phase = 1;
    this.maxHp = 900 + floor * 30;
    this.hp = this.maxHp;
    this.batteriesLeft = 3;
    this.laserActive = false;
    this.laserT = 0;
    this.laserRestLen = 2;
    this.laserRestAfter = 2;
    this.laserResting = 2;
    this.laserDamageCd = 0;
    this.hitAudioCd = 0;
    this.shieldFlash = 0;
    this.hitFlash = 0;
    this.deathT = 0;
    this.explodeT = 0;
    this.screenT = 0;
    this.animT = 0;
    this.aim.set(0, 7);
    this.lastTarget.set(0, 7);
    this.group.visible = true;
    this.shield.visible = true;
    this.shieldCore.visible = true;
    this.shield.scale.setScalar(1);
    this.monitor.rotation.z = 0;
    this.screenMat.color.setRGB(1, 1, 1);
    this.redLight.visible = true;
    this._setBeams(false);
    this.warnBeam.visible = true;
    this.aimRing.visible = true;
    this.monitor.rotation.x = -0.62;
    this.monitor.position.copy(MONITOR);
    for (const b of this.batteries) {
      b.alive = true;
      b.group.visible = true;
      b.core.visible = true;
      b.sideCore.visible = true;
      b.ring.visible = true;
      b.pad.visible = true;
      b.tether.visible = true;
      if (b.scorch) b.scorch.visible = false;
      b.coreMat.color.setHex(0x5ff0ff);
      b.coreMat.opacity = 0.9;
    }
    this._drawScreen();
    this.screenTex.needsUpdate = true;
    this._syncBatteryColliders();
    this.audio.play('alarm');
  }

  _syncBatteryColliders() {
    if (!this.world) return;
    const cols = [];
    for (const b of this.batteries) {
      if (!b.alive) continue;
      cols.push({
        min: { x: b.x - 1.12, y: 0, z: b.z - 1.12 },
        max: { x: b.x + 1.12, y: 4.0, z: b.z + 1.12 },
        kind: 'battery',
      });
    }
    this.world.setDynamicColliders(cols);
  }

  stop() {
    this.active = false;
    this.dead = false;
    this.phase = 1;
    this.laserActive = false;
    this.laserT = 0;
    this.laserDamageCd = 0;
    this.hitAudioCd = 0;
    this.deathT = 0;
    this.group.visible = false;
    this.redLight.visible = false;
    this._setBeams(false);
    this.warnBeam.visible = false;
    this.aimRing.visible = false;
    if (this.world) this.world.setDynamicColliders([]);
  }

  // -------------------------------------------------------------------------
  get hudData() {
    return {
      phase: this.phase,
      hp: this.hp,
      maxHp: this.maxHp,
      batteries: this.batteriesLeft,
      laserActive: this.laserActive,
      laserCharging: !this.laserActive && this.laserT > this.laserResting - 0.9,
    };
  }

  aliveBatteryCount() {
    return this.batteries.reduce((n, b) => n + (b.alive ? 1 : 0), 0);
  }

  // -------------------------------------------------------------------------
  update(dt, player) {
    if (!this.group.visible) return;
    dt = Math.min(dt, 0.08);
    this.hitAudioCd = Math.max(0, this.hitAudioCd - dt);
    this.animT += dt;
    this.screenT -= dt;
    if (this.screenT <= 0) {
      this.screenT = 0.12;
      this._drawScreen();
      this.screenTex.needsUpdate = true;
    }

    if (this.dead) {
      this.deathT -= dt;
      this.explodeT -= dt;
      if (this.explodeT <= 0) {
        this.explodeT = 0.34;
        const p = new THREE.Vector3(
          (Math.random() - 0.5) * 6,
          24.5 + Math.random() * 4,
          12 + (Math.random() - 0.5) * 1.5,
        );
        this.fx.burst(p.x, p.y, p.z, 0xff4b5c, 18, { speed: 1.5, life: 0.35, gravity: 3 });
        this.fx.ring(p.x, p.y, p.z, 0xff3b52, 2.0, 0.45);
        this.audio.play('explosion');
        this.monitor.rotation.z += (Math.random() - 0.5) * 0.03;
      }
      this.redLight.intensity = 80 + Math.random() * 60;
      if (this.deathT <= 0) {
        this.group.visible = false;
        this.redLight.visible = false;
      }
      return;
    }

    if (!this.active) return;

    // gentle hang sway
    this.monitor.position.y = MONITOR.y + Math.sin(this.laserT * 0.7) * 0.06;

    // shield/hit flashes
    this.shieldFlash = Math.max(0, this.shieldFlash - dt * 5);
    this.hitFlash = Math.max(0, this.hitFlash - dt * 4);
    this.shield.material.opacity = 0.18 + this.shieldFlash * 0.9;
    this.shield.scale.setScalar(1 + this.shieldFlash * 0.05);
    this.shieldCore.material.opacity = 0.04 + this.shieldFlash * 0.18;
    this.screenMat.color.setRGB(1, 1 - this.hitFlash * 0.35, 1 - this.hitFlash * 0.35);
    this.emitterGlow.material.opacity = 0.55 + Math.sin(this.animT * 3.2) * 0.12 + (this.laserActive ? 0.25 : 0);
    this.emitterGlow.scale.setScalar(4.8 + Math.sin(this.animT * 2.6) * 0.25 + (this.laserActive ? 1.1 : 0));

    // aim tracking is deliberately slow; overclock makes it even slower
    const targetX = player.pos.x;
    const targetZ = player.pos.z;
    const speed = (this.laserActive ? 5.6 : 3.7) + this.floor * 0.03;
    const dx = targetX - this.aim.x;
    const dz = targetZ - this.aim.y;
    const d = Math.hypot(dx, dz);
    if (d > 0.001) {
      const step = Math.min(d, speed * dt);
      this.aim.x += (dx / d) * step;
      this.aim.y += (dz / d) * step;
    }
    const rr = Math.hypot(this.aim.x, this.aim.y);
    if (rr > 33) {
      this.aim.x = (this.aim.x / rr) * 33;
      this.aim.y = (this.aim.y / rr) * 33;
    }

    // laser cycle: 2s standby (tracking), 5s active, 2s standby, repeat
    const restLen = this.laserResting;
    if (this.laserActive) {
      this.laserT += dt;
      if (this.laserT >= 5) {
        this.laserActive = false;
        this.laserT = 0;
        this.laserResting = this.laserRestAfter;
        this._setBeams(false);
        this.warnBeam.visible = true;
        this.onEvent('laserEnd');
      }
    } else {
      this.laserT += dt;
      if (this.laserT >= restLen) {
        this.laserActive = true;
        this.laserT = 0;
        this.warnBeam.visible = false;
        this.onEvent('laserStart');
        this.audio.play('laser');
        if (player.addShake) player.addShake(0.16);
      }
    }

    // beam endpoint: battery if phase 1, otherwise the tracked floor point
    let end = this._tmpA.set(this.aim.x, 0.06, this.aim.y);
    let batteryHit = null;
    if (this.phase === 1 && this.laserActive) {
      for (const b of this.batteries) {
        if (!b.alive) continue;
        if (Math.hypot(this.aim.x - b.x, this.aim.y - b.z) < b.hitR) {
          batteryHit = b;
          end = this._tmpA.set(b.x, 2.0, b.z);
          break;
        }
      }
    }

    // aim the emitter
    const dir = this._tmpDir.subVectors(end, EMITTER).normalize();
    this.aimGroup.quaternion.setFromUnitVectors(DOWN, dir);
    const lensPos = this._tmpB.copy(EMITTER).addScaledVector(dir, 3.55);

    this.aimRing.position.set(this.aim.x, 0.04, this.aim.y);
    this.aimRing.visible = !this.laserActive;

    if (this.laserActive) {
      this.warnBeam.visible = false;
      this._setBeams(true);
      this._placeBeam(this.beamInner, lensPos, end, 1);
      this._placeBeam(this.beamOuter, lensPos, end, 1);
      this._placeBeam(this.beamGlow, lensPos, end, 1);
      // Fade the beam out when it is right on top of the camera, otherwise
      // a 1m-radius cylinder a few centimetres away fills the whole frame.
      const cam = this._tmpD.set(player.pos.x, player.pos.y + 1.62, player.pos.z);
      const near = distPointSegment(cam, lensPos, end);
      const fade = clamp((near - 1.1) / 3.2, 0, 1);
      this.beamInner.material.opacity = 0.96 * fade;
      this.beamOuter.material.opacity = 0.22 * fade;
      this.beamGlow.material.opacity = 0.07 * fade;
      this.impact.visible = true;
      this.impact.material.opacity = 0.7 * (0.25 + 0.75 * fade);
      this.impact.position.set(end.x, Math.max(0.06, end.y + 0.02), end.z);
      this.impact.scale.setScalar(1 + Math.sin(this.laserT * 18) * 0.12);
      if (batteryHit) this._destroyBattery(batteryHit);

      this.laserDamageCd -= dt;
      const chest = this._tmpC.set(player.pos.x, player.pos.y + 1.0, player.pos.z);
      if (this.laserDamageCd <= 0 && distPointSegment(chest, lensPos, end) < 1.25) {
        this.laserDamageCd = 0.5;
        player.takeDamage(10 + this.floor * 0.35, EMITTER);
        this.fx.burst(player.pos.x, player.pos.y + 1.0, player.pos.z, 0xff5a4b, 8, { speed: 0.8, life: 0.2, gravity: 2 });
        if (player.addShake) player.addShake(0.08);
      }
      // occasional sparks at impact
      if (Math.random() < dt * 16) {
        this.fx.burst(end.x, end.y + 0.2, end.z, 0xff5a4b, 2, { speed: 0.55, life: 0.16, gravity: 2 });
      }
    } else {
      this._setBeams(false);
      this.warnBeam.visible = true;
      this._placeBeam(this.warnBeam, lensPos, this._tmpA.set(this.aim.x, 0.06, this.aim.y), 1);
      this.aimRing.visible = true;
      this.impact.visible = false;
    }

    this.shield.visible = this.phase === 1;
    this.shieldCore.visible = this.phase === 1;
    this.redLight.intensity = 180 + Math.sin(this.laserT * 3) * 30 + (this.laserActive ? 90 : 0);
    this.floorRing.material.opacity = 0.09 + Math.sin(this.laserT * 2) * 0.03;
  }

  _setBeams(on) {
    this.beamInner.visible = on;
    this.beamOuter.visible = on;
    this.beamGlow.visible = on;
    this.impact.visible = on;
    if (!on) {
      this.warnBeam.visible = this.active && !this.dead;
      this.impact.visible = false;
    }
  }

  _placeBeam(mesh, a, b, scaleR) {
    const dir = this._tmpDir.subVectors(b, a);
    const len = dir.length();
    if (len < 0.01) return;
    mesh.visible = true;
    mesh.position.copy(a).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    mesh.scale.set(scaleR, len, scaleR);
  }

  _destroyBattery(b) {
    if (!b.alive) return;
    b.alive = false;
    this.batteriesLeft--;
    b.core.visible = false;
    b.sideCore.visible = false;
    b.ring.visible = false;
    b.pad.visible = false;
    b.tether.visible = false;
    b.coreMat.color.setHex(0x571e22);
    if (b.scorch) b.scorch.visible = true;
    this._syncBatteryColliders();
    this.audio.play('explosion');
    this.fx.burst(b.x, 2.2, b.z, 0x5ff0ff, 28, { speed: 2.2, life: 0.5, gravity: 4 });
    this.fx.ring(b.x, 0.1, b.z, 0x5ff0ff, 3.0, 0.6);
    this.onEvent('battery', { left: this.batteriesLeft });
    if (this.batteriesLeft <= 0) this._enterPhase2();
  }

  _enterPhase2() {
    if (this.phase !== 1) return;
    this.phase = 2;
    this.shield.visible = false;
    this.shieldCore.visible = false;
    for (const b of this.batteries) if (b.alive) this._destroyBattery(b);
    this.maxHp = 900 + this.floor * 30;
    this.hp = this.maxHp;
    this.hitFlash = 1;
    this.audio.play('alarm');
    this.fx.ring(MONITOR.x, MONITOR.y, MONITOR.z, 0xff3b52, 5.0, 0.9);
    this.fx.burst(MONITOR.x, MONITOR.y, MONITOR.z, 0xff3b52, 42, { speed: 3.0, life: 0.9, gravity: 3 });
    this.onEvent('phase2');
  }

  hit(amount, point) {
    if (!this.active || this.dead) return { blocked: false, killed: false };
    if (this.phase === 1) {
      this.shieldFlash = 1;
      if (point) this.fx.burst(point.x, point.y, point.z, 0x5ff0ff, 5, { speed: 0.8, life: 0.22, gravity: 2 });
      this.onEvent('shieldHit');
      if (this.hitAudioCd <= 0) {
        this.audio.play('hit');
        this.hitAudioCd = 0.055;
      }
      return { blocked: true, killed: false };
    }
    this.hp -= amount;
    this.hitFlash = 0.7;
    if (point) this.fx.burst(point.x, point.y, point.z, 0xffb08a, 4, { speed: 0.8, life: 0.18, gravity: 2 });
    if (this.hp <= 0) {
      this.hp = 0;
      this._defeat();
      return { blocked: false, killed: true };
    }
    return { blocked: false, killed: false };
  }

  raycast(origin, dir, maxT) {
    if (!this.active || this.dead) return null;
    const t = raySphere(origin, dir, MONITOR, 4.5);
    if (t < 0 || t > maxT) return null;
    return { t, point: new THREE.Vector3().copy(origin).addScaledVector(dir, t) };
  }

  _defeat() {
    if (this.dead) return;
    this.dead = true;
    this.active = false;
    this.laserActive = false;
    this._setBeams(false);
    this.warnBeam.visible = false;
    this.aimRing.visible = false;
    this.shield.visible = false;
    this.shieldCore.visible = false;
    this.deathT = 3.2;
    this.explodeT = 0;
    if (this.world) this.world.setDynamicColliders([]);
    this.audio.play('bossDown');
    this.fx.burst(MONITOR.x, MONITOR.y, MONITOR.z, 0xff7a55, 60, { speed: 4.0, life: 1.2, gravity: 4 });
    this.onEvent('defeated');
  }

  // -------------------------------------------------------------------------
  _drawScreen() {
    const c = this.screenCtx;
    const w = 512, h = 256;
    c.fillStyle = '#030807';
    c.fillRect(0, 0, w, h);

    // scan grid
    c.strokeStyle = 'rgba(95,240,255,0.10)';
    c.lineWidth = 1;
    for (let x = 0; x < w; x += 32) {
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke();
    }
    for (let y = 0; y < h; y += 24) {
      c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke();
    }

    const exposed = this.phase === 2 || this.dead;
    const accent = exposed ? '#ff3b52' : '#5ff0ff';
    c.strokeStyle = accent;
    c.lineWidth = 3;
    c.strokeRect(10, 10, w - 20, h - 20);
    c.fillStyle = accent;
    c.font = '700 22px Consolas, monospace';
    c.fillText(exposed ? '!! CORE EXPOSED !!' : 'SECURITY NODE // CP-10', 28, 42);

    // big eye / face
    const cx = w / 2 + Math.sin(this.animT * 0.4) * 8;
    const cy = h / 2 + 8;
    c.strokeStyle = accent;
    c.lineWidth = 3;
    c.beginPath();
    c.ellipse(cx, cy, 94, 46, 0, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = exposed ? 'rgba(255,59,82,0.30)' : 'rgba(95,240,255,0.22)';
    c.beginPath();
    c.ellipse(cx, cy, 84, 38, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = accent;
    c.beginPath();
    c.arc(cx + Math.sin(this.animT * 0.7) * 24, cy, exposed ? 16 : 10, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#021012';
    c.beginPath();
    c.arc(cx + Math.sin(this.animT * 0.7) * 24, cy, 5, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = accent;
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(cx - 120, cy); c.lineTo(cx - 102, cy);
    c.moveTo(cx + 102, cy); c.lineTo(cx + 120, cy);
    c.stroke();

    // glitch bars
    for (let i = 0; i < 4; i++) {
      if (Math.random() < 0.45) {
        const y = 48 + Math.random() * 158;
        const ww = 40 + Math.random() * 200;
        c.fillStyle = exposed ? 'rgba(255,59,82,0.5)' : 'rgba(95,240,255,0.4)';
        c.fillRect(20 + Math.random() * (w - 60), y, ww, 2 + Math.random() * 4);
      }
    }

    c.fillStyle = exposed ? '#ff8b95' : '#8ff8ff';
    c.font = '700 16px Consolas, monospace';
    c.fillText(exposed ? 'PHASE 02 // NO SHIELD' : 'PHASE 01 // SHIELD ONLINE', 28, h - 44);
    c.font = '700 13px Consolas, monospace';
    c.fillStyle = 'rgba(255,255,255,0.55)';
    c.fillText('SAFE // LOCK // 安全节点', 28, h - 22);

    // scanlines
    c.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < h; y += 4) c.fillRect(0, y, w, 1);
  }
}
