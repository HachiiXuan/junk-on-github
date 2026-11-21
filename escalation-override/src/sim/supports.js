import * as THREE from 'three';
import { FACTIONS, FACTION, LEVELS, SUPPORT_LEVEL, UNIT_TYPES } from '../config.js';
import { box, cyl, ico, mergeParts, part, createStructureMaterial } from '../util/geom.js';
import { makePortalTexture, makeGlowTexture } from '../util/textures.js';
import { damp } from '../util/rng.js';

/**
 * Tactical support assets:
 *  - SECURITY: giant ring drone (missile volleys + heavy MG)
 *  - REBELS:   3 long-barrel artillery pieces firing 2s-delay shells
 *  - VOIDBORN: manta that enters through a portal, sweeps a wide yellow beam,
 *              leaves through another portal, repeats every 10 seconds.
 */
export class Supports {
  constructor(sim) {
    this.sim = sim;
    this.scene = sim.scene;
    this.active = false;
    this.statusText = 'none';
    this.changed = false;
    this.material = createStructureMaterial();

    this.buildDrone();
    this.buildCannons();
    this.buildManta();
  }

  describe() {
    return this.sim.level < SUPPORT_LEVEL ? 'none' : 'all';
  }

  // =========================================================================
  // SECURITY DRONE
  // =========================================================================
  buildDrone() {
    const g = new THREE.Group();
    const parts = [];
    // outer ring
    const ring = new THREE.TorusGeometry(27, 2.2, 6, 48);
    parts.push(part(ring, 0x3d4a56, { rot: [-Math.PI / 2, 0, 0], emissive: 0.02 }));
    parts.push(part(new THREE.TorusGeometry(27, 0.55, 4, 48), 0x8fe3ff, {
      rot: [-Math.PI / 2, 0, 0], emissive: 1.2,
    }));
    // hub
    parts.push(cyl(9, 12, 5, 10, 0x2c3742, { pos: [0, 0, 0] }));
    parts.push(cyl(6, 9, 4, 10, 0x4f6272, { pos: [0, 3.5, 0] }));
    parts.push(ico(7, 0, 0x9fe7ff, { pos: [0, -4, 0], scale: [1, 0.5, 1], emissive: 1.4 }));
    // spokes + pods
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const x = Math.sin(a) * 22;
      const z = Math.cos(a) * 22;
      parts.push(box(5, 1.4, 24, 0x33404b, { pos: [x / 2, 0, z / 2], rot: [0, a, 0] }));
      parts.push(box(7, 4, 9, 0x43535f, { pos: [x, -1, z], rot: [0, a, 0] }));
      parts.push(cyl(1.5, 1.5, 10, 6, 0x202a33, { pos: [x, -4, z], rot: [Math.PI / 2, 0, 0] }));
      parts.push(box(2.5, 1, 3, 0xff8a3d, { pos: [x, 1.3, z], emissive: 1.3 }));
    }
    // central underside sensor
    parts.push(cyl(4, 2, 6, 8, 0x26313a, { pos: [0, -6, 0] }));
    parts.push(ico(2.2, 0, 0xff5b3c, { pos: [0, -9.2, 0], emissive: 1.6 }));
    const mesh = new THREE.Mesh(mergeParts(parts), this.material);
    g.add(mesh);

    const rotor = new THREE.Group();
    const spokeParts = [];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      spokeParts.push(box(1.3, 0.5, 24, 0x8fe3ff, {
        pos: [Math.sin(a) * 12, 5.5, Math.cos(a) * 12], rot: [0, a, 0], emissive: 0.6,
      }));
    }
    rotor.add(new THREE.Mesh(mergeParts(spokeParts), this.material));
    g.add(rotor);

    const site = this.sim.sites.find((s) => s.faction === FACTION.SEC);
    const baseY = site ? site.y : 0;
    g.position.set(site ? site.x : 0, baseY + 850, site ? site.z : 0);
    g.visible = false;
    this.scene.add(g);

    this.drone = {
      group: g,
      rotor,
      state: 'hidden',
      t: 0,
      x: g.position.x,
      y: g.position.y,
      z: g.position.z,
      target: { x: 0, y: 200, z: 0 },
      volleyTimer: 0,
      mgTimer: 0,
      repick: 0,
      missilesFired: 0,
      active: false,
    };
  }

  hotSpot() {
    // average position of a sample of combatants (any faction) to aim support
    const u = this.sim.units;
    let sx = 0, sz = 0, n = 0;
    const attempts = Math.min(120, u.usedMax);
    for (let k = 0; k < attempts; k++) {
      const i = (Math.random() * u.usedMax) | 0;
      if (!(u.flags[i] & 1)) continue;
      sx += u.px[i]; sz += u.pz[i]; n++;
    }
    if (n === 0) return { x: 0, z: 0 };
    return { x: sx / n, z: sz / n };
  }

  randomEnemy(maxDist, fromX, fromZ, faction = FACTION.SEC) {
    const u = this.sim.units;
    let best = -1;
    let bestScore = -Infinity;
    for (let k = 0; k < 24; k++) {
      const i = (Math.random() * u.usedMax) | 0;
      if (!(u.flags[i] & 1) || u.faction[i] === faction) continue;
      const d = Math.hypot(u.px[i] - fromX, u.pz[i] - fromZ);
      if (d > maxDist) continue;
      const score = Math.random() * 1000 - d * 0.15;
      if (score > bestScore) { bestScore = score; best = i; }
    }
    return best;
  }

  deployDrone() {
    const d = this.drone;
    d.active = true;
    d.state = 'descend';
    d.t = 0;
    d.group.visible = true;
    const site = this.sim.sites.find((s) => s.faction === FACTION.SEC) || this.sim.sites[0];
    d.x = site.x;
    d.y = site.y + 850;
    d.z = site.z;
    const spot = this.hotSpot();
    d.target = { x: spot.x, y: site.y + 210, z: spot.z };
    this.sim.events.support('drone_deploy', site.x, d.y, site.z);
  }

  updateDrone(dt) {
    const d = this.drone;
    const sim = this.sim;
    if (!d.active) {
      if (sim.level >= SUPPORT_LEVEL) this.deployDrone();
      return;
    }

    d.t += dt;
    if (d.state === 'descend') {
      const k = Math.min(1, d.t / 8);
      const ease = 1 - Math.pow(1 - k, 3);
      d.x = damp(d.x, d.target.x, 0.8, dt);
      d.z = damp(d.z, d.target.z, 0.8, dt);
      d.y = damp(d.y, d.target.y, 0.9, dt);
      d.group.rotation.y += dt * 0.1;
      if (k >= 1 && Math.abs(d.y - d.target.y) < 3) {
        d.state = 'idle';
        d.t = 0;
      }
    } else if (d.state === 'idle') {
      d.x = damp(d.x, d.target.x, 1.2, dt);
      d.z = damp(d.z, d.target.z, 1.2, dt);
      d.y = damp(d.y, d.target.y, 1.2, dt);
      d.repick -= dt;
      if (d.repick <= 0) {
        d.repick = 9;
        const spot = this.hotSpot();
        d.target = { x: spot.x, y: sim.sites[0].y + 215, z: spot.z };
      }
      if (d.t > 2.4) {
        d.state = 'missiles';
        d.t = 0;
        d.missilesFired = 0;
        sim.events.support('drone_volley', d.x, d.y, d.z);
      }
    } else if (d.state === 'missiles') {
      d.x = damp(d.x, d.target.x, 1.0, dt);
      d.z = damp(d.z, d.target.z, 1.0, dt);
      d.y = damp(d.y, d.target.y, 1.0, dt);
      d.volleyTimer -= dt;
      while (d.volleyTimer <= 0 && d.missilesFired < 100 && d.t < 5.2) {
        d.volleyTimer += 0.05;
        this.fireMissile(d);
        d.missilesFired++;
      }
      if (d.missilesFired >= 100 && d.t > 5.4) {
        d.state = 'idle2';
        d.t = 0;
      }
    } else if (d.state === 'idle2') {
      if (d.t > 2.0) {
        d.state = 'mg';
        d.t = 0;
        d.mgTimer = 0;
        d.mgCenter = null;
        d.mgSweepT = 0;
        sim.events.support('drone_mg', d.x, d.y, d.z);
      }
    } else if (d.state === 'mg') {
      d.mgTimer -= dt;
      while (d.mgTimer <= 0 && d.t < 4.2) {
        d.mgTimer += 0.055;
        this.fireMg(d);
      }
      if (d.t > 4.4) {
        d.state = 'idle';
        d.t = 0;
      }
    } else if (d.state === 'leave') {
      d.y += dt * 140;
      d.group.rotation.y += dt * 0.4;
      if (d.y > sim.sites[0].y + 900) {
        d.active = false;
        d.state = 'hidden';
        d.group.visible = false;
      }
    }

    if (sim.level < SUPPORT_LEVEL && d.state !== 'hidden' && d.state !== 'leave') {
      d.state = 'leave';
      d.t = 0;
    }

    d.group.position.set(d.x, d.y, d.z);
    d.group.rotation.y += dt * 0.06;
    d.rotor.rotation.y -= dt * 1.8;
    d.group.position.y += Math.sin(sim.time * 1.3) * 0.6;
  }

  fireMissile(d) {
    const sim = this.sim;
    const ti = this.randomEnemy(1200, d.x, d.z);
    let ax = d.x + (Math.random() - 0.5) * 500;
    let az = d.z + (Math.random() - 0.5) * 500;
    let ay = sim.heightAt(ax, az);
    if (ti >= 0) {
      const u = sim.units;
      ax = u.px[ti] + u.vx[ti] * 1.5;
      az = u.pz[ti] + u.vz[ti] * 1.5;
      ay = u.py[ti] + 1;
    }
    const muzzleA = Math.random() * Math.PI * 2;
    const sx = d.x + Math.sin(muzzleA) * 22;
    const sz = d.z + Math.cos(muzzleA) * 22;
    const sy = d.y - 3;
    const dx = ax - sx;
    const dy = ay - sy;
    const dz = az - sz;
    const len = Math.hypot(dx, dy, dz) || 1;
    sim.projectiles.rocket(
      sx, sy, sz, dx / len, dy / len, dz / len,
      150, ax, ay, az, 72, 12, 46, FACTION.SEC, 2
    );
    sim.events.shot(sx, sy, sz, FACTION.SEC, -1);
  }

  fireMg(d) {
    const sim = this.sim;
    const u = sim.units;
    if (!d.mgCenter) {
      // establish a beaten zone near the current hot spot
      const spot = this.hotSpot();
      const a = Math.random() * Math.PI * 2;
      const r = 220 + Math.random() * 380;
      d.mgCenter = { x: spot.x + Math.cos(a) * r, z: spot.z + Math.sin(a) * r };
      d.mgDir = { x: -Math.sin(a), z: Math.cos(a) };
      d.mgSweepT = 0;
    }
    d.mgSweepT += 0.055;
    const sweep = Math.sin(d.mgSweepT * 2.2) * 52 + Math.sin(d.mgSweepT * 9.7) * 9;
    const ax = d.mgCenter.x + d.mgDir.x * sweep + (Math.random() - 0.5) * 7;
    const az = d.mgCenter.z + d.mgDir.z * sweep + (Math.random() - 0.5) * 7;
    const ay = sim.heightAt(ax, az) + 0.3;
    const sx = d.x + (Math.random() - 0.5) * 20;
    const sy = d.y - 8;
    const sz = d.z + (Math.random() - 0.5) * 20;
    const ddx = ax - sx, ddy = ay - sy, ddz = az - sz;
    const len = Math.hypot(ddx, ddy, ddz) || 1;
    sim.projectiles.bullet(sx, sy, sz, ddx / len, ddy / len, ddz / len, 720, len / 720 + 0.2, 0, -1, 0, FACTION.SEC);
    sim.events.mgShot(sx, sy, sz);
    if (Math.random() < 0.55) sim.events.impact(ax, ay, az, FACTION.SEC);
    // area damage punch behind the visible strafing line
    if (Math.random() < 0.35) {
      sim.grid.query(ax, az, 9, (j) => {
        if (!u.isAlive(j) || u.faction[j] === FACTION.SEC) return;
        const dx = u.px[j] - ax;
        const dz = u.pz[j] - az;
        if (dx * dx + dz * dz < 81) u.damage(j, 34, FACTION.SEC);
      });
    }
    void u;
  }

  // =========================================================================
  // REBEL ARTILLERY
  // =========================================================================
  buildCannons() {
    this.cannons = [];
    const rebsite = this.sim.sites.find((s) => s.faction === FACTION.REB);
    if (!rebsite || !rebsite.cannonAnchors) return;
    for (let i = 0; i < rebsite.cannonAnchors.length; i++) {
      const a = rebsite.cannonAnchors[i];
      const g = new THREE.Group();
      g.position.set(a.x, a.y, a.z);
      g.rotation.y = a.facing;

      const parts = [];
      parts.push(cyl(9, 13, 4, 10, 0x6d6253, { pos: [0, 2, 0] }));
      parts.push(cyl(7, 7.5, 2.4, 10, 0x8b7d67, { pos: [0, 4.6, 0] }));
      parts.push(box(8, 5, 11, 0x5a5043, { pos: [0, 6, -2] }));
      parts.push(cyl(0.9, 0.9, 26, 4, 0x4d453b, { pos: [4, 8, -6], rot: [0, 0, 0] }));
      parts.push(box(2, 2, 2, 0xff8a3d, { pos: [4, 21, -6], emissive: 1.2 }));
      const base = new THREE.Mesh(mergeParts(parts), this.material);
      g.add(base);

      const turret = new THREE.Group();
      turret.position.y = 6.5;
      const tparts = [];
      tparts.push(cyl(6.4, 6.8, 5, 10, 0x7d7160, { pos: [0, 0, 0] }));
      // barrel pivot mesh is built separately so it can recoil
      turret.add(new THREE.Mesh(mergeParts(tparts), this.material));
      g.add(turret);

      const barrelPivot = new THREE.Group();
      barrelPivot.position.set(0, 1.4, 0);
      barrelPivot.rotation.x = -Math.PI / 4;
      const bparts = [];
      // cylinders built along +Z directly (rotate the primitive, then offset)
      bparts.push(part(new THREE.CylinderGeometry(1.9, 2.7, 56, 10), 0x3d3831, {
        rot: [Math.PI / 2, 0, 0], pos: [0, 0, 28],
      }));
      bparts.push(part(new THREE.CylinderGeometry(2.9, 2.9, 4, 10), 0x545046, {
        rot: [Math.PI / 2, 0, 0], pos: [0, 0, 3],
      }));
      bparts.push(part(new THREE.CylinderGeometry(3.4, 3.4, 2.5, 10), 0x2b2822, {
        rot: [Math.PI / 2, 0, 0], pos: [0, 0, 56.5],
      }));
      for (let k = 0; k < 3; k++) {
        bparts.push(part(new THREE.CylinderGeometry(3.2, 3.2, 1.2, 10), 0x8a8272, {
          rot: [Math.PI / 2, 0, 0], pos: [0, 0, 12 + k * 14],
        }));
      }
      const barrel = new THREE.Mesh(mergeParts(bparts), this.material);
      barrelPivot.add(barrel);
      turret.add(barrelPivot);

      const muzzle = new THREE.Object3D();
      muzzle.position.set(0, 0, 57.5);
      barrelPivot.add(muzzle);

      this.scene.add(g);
      this.cannons.push({
        group: g,
        turret,
        barrelPivot,
        muzzle,
        cooldown: 3 + i * 1.4,
        recoil: 0,
        aimYaw: a.facing,
        active: false,
        index: i,
      });
    }
  }

  updateCannons(dt) {
    const sim = this.sim;
    const active = sim.level >= SUPPORT_LEVEL;
    for (const c of this.cannons) {
      c.recoil = damp(c.recoil, 0, 6, dt);
      c.barrelPivot.position.z = c.recoil * -4.5;
      if (!active) continue;
      c.active = true;
      c.cooldown -= dt;
      if (c.cooldown > 0) continue;

      const ti = this.randomEnemy(2600, c.group.position.x, c.group.position.z, FACTION.REB);
      const u = sim.units;
      if (ti < 0) {
        c.cooldown = 1.2;
        continue;
      }
      const d = Math.hypot(u.px[ti] - c.group.position.x, u.pz[ti] - c.group.position.z);
      if (d < 320) {
        c.cooldown = 1.0;
        continue;
      }
      c.cooldown = 5.4 + Math.random() * 1.6;

      // aim turret
      const yaw = Math.atan2(u.px[ti] - c.group.position.x, u.pz[ti] - c.group.position.z);
      c.aimYaw = yaw;
      c.group.rotation.y = yaw;

      // fire: muzzle in world space
      c.group.updateMatrixWorld(true);
      const m = new THREE.Vector3();
      c.muzzle.getWorldPosition(m);
      const lead = 2.0;
      const tx = u.px[ti] + u.vx[ti] * lead;
      const tz = u.pz[ti] + u.vz[ti] * lead;
      const ty = sim.heightAt(tx, tz);
      c.recoil = 1;
      sim.events.support('cannon_fire', m.x, m.y, m.z);
      sim.events.muzzle(m.x, m.y, m.z, FACTION.REB, 3);
      this.shells = this.shells || [];
      this.shells.push({
        t: 0, dur: 2.0,
        sx: m.x, sy: m.y, sz: m.z,
        tx, ty, tz,
        px: m.x, py: m.y, pz: m.z,
        apex: 420 + Math.random() * 160,
        faction: FACTION.REB,
      });
    }
  }

  updateShells(dt) {
    if (!this.shells || !this.shells.length) return;
    const sim = this.sim;
    for (let i = this.shells.length - 1; i >= 0; i--) {
      const s = this.shells[i];
      s.t += dt;
      const k = Math.min(1, s.t / s.dur);
      const x = s.sx + (s.tx - s.sx) * k;
      const z = s.sz + (s.tz - s.sz) * k;
      const y = s.sy + (s.ty - s.sy) * k + Math.sin(k * Math.PI) * s.apex;
      sim.events.beam(s.px, s.py, s.pz, x, y, z, 4.5, 0xffd9a0, 0.14);
      sim.events.shellTrail(x, y, z);
      s.px = x; s.py = y; s.pz = z;
      if (k >= 1) {
        sim.projectiles.explode(s.tx, s.ty, s.tz, 34, 250, s.faction, 3);
        sim.events.support('cannon_impact', s.tx, s.ty, s.tz);
        this.shells.splice(i, 1);
      }
    }
  }

  // =========================================================================
  // VOID MANTA
  // =========================================================================
  buildManta() {
    const g = new THREE.Group();
    const parts = [];
    // body
    parts.push(ico(16, 0, 0x3a2350, { scale: [0.65, 0.25, 1.5], emissive: 0.05 }));
    parts.push(ico(7, 0, 0xb066f0, { pos: [0, 2, 8], scale: [0.7, 0.4, 1.2], emissive: 0.8 }));
    parts.push(box(4, 2, 24, 0x2b1838, { pos: [0, 1, -20] }));
    // wings
    const wings = [];
    for (const s of [-1, 1]) {
      const wing = new THREE.Group();
      wing.position.set(s * 7, 0, 0);
      const wparts = [];
      wparts.push(box(44, 1.2, 22, 0x4a2a66, { pos: [s * 22, 0, -2], rot: [0, 0, s * 0.06], emissive: 0.03 }));
      wparts.push(box(40, 0.5, 1.6, 0xff5ce1, { pos: [s * 22, 1, 8.5], rot: [0, 0, s * 0.06], emissive: 1.0 }));
      wparts.push(box(18, 0.5, 1.2, 0xff5ce1, { pos: [s * 36, 1, -10], rot: [0, 0, s * 0.06], emissive: 0.7 }));
      wing.add(new THREE.Mesh(mergeParts(wparts), this.material));
      g.add(wing);
      wings.push({ obj: wing, side: s });
    }
    // glowing eyes
    parts.push(ico(2.4, 0, 0xffd35c, { pos: [-5, -2, 12], emissive: 1.7 }));
    parts.push(ico(2.4, 0, 0xffd35c, { pos: [5, -2, 12], emissive: 1.7 }));
    g.add(new THREE.Mesh(mergeParts(parts), this.material));
    g.scale.setScalar(2.0);
    g.visible = false;
    this.scene.add(g);

    // beam meshes
    const beamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0xffc23a) },
        uOpacity: { value: 0.3 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec2 vUv;
        void main() {
          float edge = sin(vUv.x * 3.14159);
          float bands = 0.55 + 0.45 * sin(vUv.y * 60.0 - uTime * 22.0 + sin(vUv.x * 40.0 + uTime * 4.0) * 2.0);
          float a = uOpacity * edge * (0.34 + 0.44 * bands);
          gl_FragColor = vec4(uColor * (0.9 + bands * 0.55), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    const beamGeo = new THREE.CylinderGeometry(13, 15, 1, 20, 1, true);
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.visible = false;
    beam.frustumCulled = false;
    this.scene.add(beam);

    const coreMat = beamMat.clone();
    coreMat.uniforms = THREE.UniformsUtils.clone(beamMat.uniforms);
    coreMat.uniforms.uOpacity.value = 0.55;
    const core = new THREE.Mesh(new THREE.CylinderGeometry(5, 7, 1, 12, 1, true), coreMat);
    core.visible = false;
    core.frustumCulled = false;
    this.scene.add(core);

    // portal textures
    const portalTex = makePortalTexture(256);
    const portals = [];
    for (let i = 0; i < 2; i++) {
      const pg = new THREE.Group();
      const ring = new THREE.Mesh(
        mergeParts([part(new THREE.TorusGeometry(72, 5, 6, 40), 0x4a2a66, { emissive: 0.25 })]),
        this.material
      );
      pg.add(ring);
      const inner = new THREE.Mesh(
        new THREE.PlaneGeometry(145, 145),
        new THREE.MeshBasicMaterial({
          map: portalTex, transparent: true, opacity: 0.9,
          blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
        })
      );
      pg.add(inner);
      pg.visible = false;
      this.scene.add(pg);
      portals.push({ group: pg, inner, scale: 0 });
    }

    this.manta = {
      group: g,
      wings,
      beam,
      core,
      portals,
      state: 'hidden',
      t: 0,
      cooldown: 3,
      x: 0, y: 150, z: 0,
      dirX: 1, dirZ: 0,
      traveled: 0,
      travelDist: 1500,
      beamOn: false,
      groundY: 0,
      impactTimer: 0,
      exitX: 0, exitZ: 0,
      beamScale: 1.9,
    };
  }

  beginManta() {
    const m = this.manta;
    const sim = this.sim;
    const spot = this.hotSpot();
    const a = Math.random() * Math.PI * 2;
    m.dirX = Math.sin(a);
    m.dirZ = Math.cos(a);
    const centerX = spot.x + (Math.random() - 0.5) * 500;
    const centerZ = spot.z + (Math.random() - 0.5) * 500;
    m.x = centerX - m.dirX * m.travelDist * 0.55;
    m.z = centerZ - m.dirZ * m.travelDist * 0.55;
    m.y = 340;
    m.traveled = 0;
    m.state = 'portal-in';
    m.t = 0;
    m.group.visible = false;
    m.group.scale.setScalar(2.0);
    m.group.position.set(m.x, m.y, m.z);
    m.group.rotation.y = Math.atan2(m.dirX, m.dirZ);
    const p = m.portals[0];
    p.group.position.set(m.x, m.y, m.z);
    p.group.rotation.y = Math.atan2(m.dirX, m.dirZ);
    p.group.visible = true;
    p.scale = 0;
    sim.events.support('manta_in', m.x, m.y, m.z);
  }

  endManta() {
    const m = this.manta;
    if (m.state === 'hidden' || m.state === 'cooldown' || m.state === 'portal-out') return;
    const p = m.portals[1];
    m.exitX = m.x + m.dirX * 220;
    m.exitZ = m.z + m.dirZ * 220;
    p.group.position.set(m.exitX, m.y, m.exitZ);
    p.group.rotation.y = Math.atan2(m.dirX, m.dirZ);
    p.group.visible = true;
    p.scale = 0;
    m.state = 'portal-out';
    m.t = 0;
    m.beamOn = false;
    m.beam.visible = false;
    m.core.visible = false;
    this.sim.events.support('manta_out', m.x, m.y, m.z);
  }

  updateManta(dt) {
    const m = this.manta;
    const sim = this.sim;

    for (const p of m.portals) {
      if (!p.group.visible) continue;
      p.inner.rotation.z += dt * 0.7;
      p.group.scale.setScalar(0.4 + p.scale * 0.6);
    }

    if (m.state === 'hidden') {
      if (sim.level < SUPPORT_LEVEL) return;
      m.cooldown -= dt;
      if (m.cooldown <= 0) this.beginManta();
      return;
    }
    if (sim.level < SUPPORT_LEVEL && m.state !== 'portal-out') this.endManta();

    m.t += dt;
    if (m.state === 'portal-in') {
      const p = m.portals[0];
      p.scale = Math.min(1, m.t / 1.3);
      const emerge = Math.max(0, (m.t - 0.55) / 0.9);
      m.group.visible = emerge > 0;
      m.group.position.set(
        m.x - m.dirX * (1 - emerge) * 40,
        m.y,
        m.z - m.dirZ * (1 - emerge) * 40
      );
      m.group.rotation.y = Math.atan2(m.dirX, m.dirZ);
      if (p.scale >= 1) {
        m.state = 'flying';
        m.t = 0;
        m.portals[0].group.visible = false;
        m.group.visible = true;
        m.group.position.set(m.x, m.y, m.z);
        m.beamOn = true;
      }
    } else if (m.state === 'portal-out') {
      const p = m.portals[1];
      p.scale = Math.min(1, m.t / 0.5);
      const k = Math.min(1, m.t / 1.2);
      m.group.position.x += (m.exitX - m.group.position.x) * Math.min(1, dt * 4);
      m.group.position.z += (m.exitZ - m.group.position.z) * Math.min(1, dt * 4);
      m.group.position.y += dt * 10;
      m.group.scale.setScalar(2.0 * (1 - k * 0.35));
      m.beam.visible = false;
      m.core.visible = false;
      if (m.t > 1.35) {
        m.state = 'hidden';
        m.group.visible = false;
        m.group.scale.setScalar(2.0);
        m.cooldown = 10;
        m.portals[1].group.visible = false;
        m.beam.visible = false;
        m.core.visible = false;
        m.beamOn = false;
      }
    } else if (m.state === 'flying') {
      const speed = 58;
      m.x += m.dirX * speed * dt;
      m.z += m.dirZ * speed * dt;
      m.traveled += speed * dt;
      m.group.position.set(m.x, m.y + Math.sin(m.t * 0.8) * 2, m.z);
      m.group.rotation.y = Math.atan2(m.dirX, m.dirZ);
      for (const w of m.wings) {
        w.obj.rotation.z = Math.sin(m.t * 1.6) * 0.16 * w.side;
      }
      // beam
      m.groundY = sim.heightAt(m.x, m.z);
      const len = Math.max(1, m.y - m.groundY);
      m.beam.visible = true;
      m.core.visible = true;
      m.beam.position.set(m.x, m.groundY + len / 2, m.z);
      m.beam.scale.set(m.beamScale, len, m.beamScale);
      m.core.position.set(m.x, m.groundY + len / 2, m.z);
      m.core.scale.set(m.beamScale, len, m.beamScale);
      m.beam.material.uniforms.uTime.value = sim.time;
      m.core.material.uniforms.uTime.value = sim.time;
      m.beam.material.uniforms.uOpacity.value = 0.26 + Math.sin(sim.time * 7) * 0.04;
      this.beamDamage(dt);
      if (m.traveled >= m.travelDist) this.endManta();
    }
  }

  beamDamage(dt) {
    const sim = this.sim;
    const m = this.manta;
    const units = sim.units;
    const radius = 24;
    const dps = 520;
    sim.grid.query(m.x, m.z, radius, (j) => {
      if (!units.isAlive(j)) return;
      if (units.faction[j] === FACTION.VOID) return;
      const dx = units.px[j] - m.x;
      const dz = units.pz[j] - m.z;
      if (dx * dx + dz * dz > radius * radius) return;
      units.damage(j, dps * dt, FACTION.VOID);
    });
    m.impactTimer -= dt;
    if (m.impactTimer <= 0) {
      m.impactTimer = 0.05;
      sim.events.mantaBeam(m.x, m.groundY, m.z, radius);
    }
  }

  // =========================================================================
  setLevel(level) {
    const activeNow = level >= SUPPORT_LEVEL;
    if (activeNow !== this.active) {
      this.active = activeNow;
      this.changed = true;
      if (!activeNow) {
        if (this.drone.active) this.drone.state = 'leave';
        if (this.manta.state !== 'hidden') this.endManta();
      }
    }
  }

  update(dt) {
    this.updateDrone(dt);
    this.updateCannons(dt);
    this.updateShells(dt);
    this.updateManta(dt);
    if (this.changed) this.changed = false;
  }
}
