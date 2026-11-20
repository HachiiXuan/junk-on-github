/* ============================================================
   RE-DEPLOY / soldiers.js
   Allied infantry: models, locomotion, fire support, death,
   and the field-replacement respawn hook.
   ============================================================ */
(function () {
  'use strict';
  const RD = (window.RD = window.RD || {});
  const U = RD.u;
  const T = THREE;
  const clamp = U.clamp, lerp = U.lerp, damp = U.damp;

  let _soldierId = 0;

  // Shared, very cheap proxy used when an ally is too far away to need full detail.
  const LOW_GEO = {
    body: new T.CapsuleGeometry(0.17, 0.74, 4, 7),
    gun: new T.BoxGeometry(0.06, 0.07, 0.65),
  };
  const LOW_MATS = [
    new T.MeshStandardMaterial({ color: 0x4a5749, roughness: 0.9, metalness: 0.05 }),
    new T.MeshStandardMaterial({ color: 0x564a3c, roughness: 0.9, metalness: 0.05 }),
    new T.MeshStandardMaterial({ color: 0x3e4b55, roughness: 0.9, metalness: 0.05 }),
    new T.MeshStandardMaterial({ color: 0x535044, roughness: 0.9, metalness: 0.05 }),
  ];
  const LOW_HEAD_MAT = new T.MeshStandardMaterial({ color: 0x212522, roughness: 0.85, metalness: 0.1 });
  const LOW_GUN_MAT = new T.MeshStandardMaterial({ color: 0x111416, roughness: 0.7, metalness: 0.35 });

  class Soldier {
    constructor(game, x, z, opts = {}) {
      this.game = game;
      this.id = ++_soldierId;
      this.alive = true;
      this.removed = false;
      this.replaced = false;
      this.pos = new T.Vector3(x, game.world.heightAt(x, z), z);
      this.yaw = opts.yaw !== undefined ? opts.yaw : Math.random() * Math.PI * 2;
      this.hp = 60;
      this.maxHp = 60;
      this.speed = 3.3;
      this.phase = Math.random() * Math.PI * 2;
      this.walk = Math.random() * 6;
      this.weapon = opts.weapon || U.pick(['rifle', 'rifle', 'rifle', 'shotgun', 'sniper']);
      this.fireCd = 1 + Math.random() * 2;
      this.burst = 0;
      this.reload = 0;
      this.losTimer = 0;
      this.hasLos = false;
      this.strafeDir = Math.random() < 0.5 ? 1 : -1;
      this.repositionTimer = 2 + Math.random() * 4;
      this.orbitAngle = Math.random() * Math.PI * 2;
      this.deadTime = 0;
      this.spawnTimer = opts.spawnTimer !== undefined ? opts.spawnTimer : 0.6;
      this.recoil = 0;
      this.flinch = 0;
      this.aiming = false;
      this.targetPos = new T.Vector3();
      this.desired = new T.Vector3();
      this.velocity = new T.Vector3();
      this.pushVel = new T.Vector3();
      this.pushTimer = 0;
      this.preferRange = 14 + Math.random() * 12;
      this.preferSide = Math.random() < 0.5 ? -1 : 1;
      this._buildModel();
      this.group.position.copy(this.pos);
      this.group.rotation.y = this.yaw;
      game.scene.add(this.group);
      this._updateLod();
      if (game.fx) {
        game.fx.dustBurst({ x, y: this.pos.y, z }, 4, 0.8);
      }
    }

    _buildModel() {
      const world = this.game.world;
      const unit = world.unitGeo;
      const palettes = [
        { armor: 0x4d5a49, cloth: 0x2c342b, trim: 0x8a8f74 },
        { armor: 0x574a3d, cloth: 0x312a23, trim: 0x9a8060 },
        { armor: 0x3e4c58, cloth: 0x252e35, trim: 0x6f8a9a },
        { armor: 0x555044, cloth: 0x2e2c25, trim: 0x9c9171 },
      ];
      const pal = palettes[this.id % palettes.length];
      this.mats = {
        armor: new T.MeshStandardMaterial({ color: pal.armor, roughness: 0.82, metalness: 0.18 }),
        cloth: new T.MeshStandardMaterial({ color: pal.cloth, roughness: 0.96, metalness: 0.02 }),
        trim: new T.MeshStandardMaterial({ color: pal.trim, roughness: 0.65, metalness: 0.35 }),
        dark: new T.MeshStandardMaterial({ color: 0x1c1f1e, roughness: 0.7, metalness: 0.4 }),
        visor: new T.MeshStandardMaterial({ color: 0x04181a, emissive: 0x6fe8ff, emissiveIntensity: 1.7, roughness: 0.3 }),
        green: new T.MeshStandardMaterial({ color: 0x03170a, emissive: 0x5dff9d, emissiveIntensity: 1.8, roughness: 0.4 }),
      };
      const m = this.mats;
      const root = new T.Group();
      this.group = root;
      const fullGroup = new T.Group();
      root.add(fullGroup);
      this.fullGroup = fullGroup;

      const box = (parent, mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => {
        const mesh = new T.Mesh(unit.box, mat);
        mesh.scale.set(w, h, d); mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz);
        mesh.castShadow = true; mesh.receiveShadow = true;
        parent.add(mesh);
        return mesh;
      };
      const sphere = (parent, mat, r, x, y, z, sy = 1) => {
        const mesh = new T.Mesh(unit.sphere, mat);
        mesh.scale.set(r, r * sy, r); mesh.position.set(x, y, z);
        mesh.castShadow = true;
        parent.add(mesh);
        return mesh;
      };

      const torso = new T.Group();
      torso.position.y = 0.94;
      fullGroup.add(torso);
      this.torso = torso;
      // body
      box(torso, m.cloth, 0.34, 0.44, 0.22, 0, 0.26, 0);
      box(torso, m.armor, 0.37, 0.28, 0.25, 0, 0.32, -0.01);
      box(torso, m.armor, 0.2, 0.15, 0.26, 0, 0.48, 0);
      box(torso, m.dark, 0.36, 0.07, 0.23, 0, 0.08, 0);
      box(torso, m.trim, 0.08, 0.06, 0.02, 0.09, 0.34, -0.14);
      // backpack
      box(torso, m.cloth, 0.28, 0.32, 0.16, 0, 0.3, 0.18);
      box(torso, m.dark, 0.22, 0.1, 0.05, 0, 0.42, 0.27);
      box(torso, m.green, 0.03, 0.03, 0.02, 0.1, 0.42, 0.29);
      // shoulder pads
      box(torso, m.armor, 0.13, 0.12, 0.2, -0.24, 0.46, 0, 0, 0, 0.2);
      box(torso, m.armor, 0.13, 0.12, 0.2, 0.24, 0.46, 0, 0, 0, -0.2);
      // head
      const head = new T.Group();
      head.position.set(0, 0.61, 0);
      torso.add(head);
      sphere(head, m.armor, 0.145, 0, 0.04, 0, 1.08);
      box(head, m.dark, 0.2, 0.09, 0.2, 0, -0.02, 0);
      box(head, m.visor, 0.15, 0.035, 0.02, 0, 0.045, -0.135);
      box(head, m.dark, 0.03, 0.12, 0.05, 0.145, 0.08, 0.02, 0, 0, 0.2);
      box(head, m.trim, 0.12, 0.03, 0.06, 0, 0.16, 0.02);
      this.head = head;

      // legs
      const makeLeg = (side) => {
        const hip = new T.Group();
        hip.position.set(side * 0.105, 0.04, 0);
        torso.add(hip);
        box(hip, m.cloth, 0.13, 0.4, 0.15, 0, -0.2, 0);
        box(hip, m.armor, 0.15, 0.2, 0.16, 0, -0.08, -0.015);
        const knee = new T.Group();
        knee.position.y = -0.4;
        hip.add(knee);
        box(knee, m.cloth, 0.11, 0.36, 0.13, 0, -0.18, 0);
        box(knee, m.armor, 0.13, 0.16, 0.14, 0, -0.1, -0.02);
        box(knee, m.dark, 0.14, 0.12, 0.22, 0, -0.38, -0.03);
        return { hip, knee };
      };
      this.legL = makeLeg(-1);
      this.legR = makeLeg(1);

      // arms
      const makeArm = (side) => {
        const shoulder = new T.Group();
        shoulder.position.set(side * 0.23, 0.45, 0);
        torso.add(shoulder);
        box(shoulder, m.cloth, 0.1, 0.3, 0.12, 0, -0.14, 0);
        const elbow = new T.Group();
        elbow.position.y = -0.3;
        shoulder.add(elbow);
        box(elbow, m.cloth, 0.09, 0.28, 0.1, 0, -0.13, 0);
        box(elbow, m.armor, 0.11, 0.15, 0.12, 0, -0.1, -0.01);
        box(elbow, m.dark, 0.09, 0.09, 0.1, 0, -0.29, -0.02);
        return { shoulder, elbow };
      };
      this.armL = makeArm(-1);
      this.armR = makeArm(1);

      // weapon mount — chest height, not above the head
      this.weaponMount = new T.Group();
      this.weaponMount.position.set(0.14, 0.3, -0.26);
      torso.add(this.weaponMount);
      if (RD.buildGunModel) {
        const gm = RD.buildGunModel(this.weapon, true);
        gm.scale.setScalar(0.82);
        this.weaponMount.add(gm);
        this.gunModel = gm;
      } else {
        const gm = new T.Mesh(unit.box, m.dark);
        gm.scale.set(0.05, 0.06, 0.7);
        gm.position.z = -0.2;
        this.weaponMount.add(gm);
        this.gunModel = gm;
      }
      this.muzzle = new T.Object3D();
      this.muzzle.position.set(0, 0, -0.78);
      this.weaponMount.add(this.muzzle);
      this.muzzleFlash = U.makeSprite(U.glowTexture(64), 0xffd090, 0.0);
      this.muzzleFlash.scale.setScalar(0.5);
      this.muzzleFlash.position.copy(this.muzzle.position);
      this.weaponMount.add(this.muzzleFlash);

      // cheap distance proxy, so 60 allies do not flood the frame graph
      this.lowGroup = new T.Group();
      this.lowGroup.visible = false;
      const lowBody = new T.Mesh(LOW_GEO.body, LOW_MATS[this.id % LOW_MATS.length]);
      lowBody.position.set(0, 0.96, 0);
      this.lowGroup.add(lowBody);
      const lowGun = new T.Mesh(LOW_GEO.gun, LOW_GUN_MAT);
      lowGun.position.set(0.17, 1.14, -0.4);
      this.lowGroup.add(lowGun);
      this.lowGroup.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; } });
      root.add(this.lowGroup);

      // friendly marker
      const marker = U.makeSprite(U.glowTexture(32), 0x6ff2ff, 0.55);
      marker.scale.setScalar(0.22);
      marker.position.y = 2.05;
      root.add(marker);
      this.marker = marker;

      root.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; } });
      this._lodNear = true;
      this.spawnTimer = this.spawnTimer || 0.6;
    }

    _updateLod() {
      const dist = this.game.camera.position.distanceTo(this.pos);
      const near = dist < 21;
      if (near !== this._lodNear) {
        this._lodNear = near;
        this.fullGroup.visible = near;
        this.lowGroup.visible = !near;
      }
      // A friendly marker one metre from the camera becomes a screen-filling
      // bloom; hide it when that soldier is right next to the player/turret.
      if (this.marker) this.marker.visible = near && dist > 2.6;
    }

    /* ---------------- damage / death ---------------- */
    damage(amount, point, source) {
      if (!this.alive || this.replaced) return;
      this.hp -= amount;
      this.flinch = 0.25;
      if (this.game.fx && point) {
        this.game.fx.sparkBurst(point, 3, 3, 0xff8060, 0.05);
      }
      if (this.hp <= 0) this.die();
    }

    die() {
      if (!this.alive) return;
      this.alive = false;
      this.deadTime = 0;
      this.velocity.set(0, 0, 0);
      this.marker.visible = false;
      this.muzzleFlash.material.opacity = 0;
      this.fallDir = Math.random() < 0.5 ? -1 : 1;
      if (this.game.fx) {
        this.game.fx.dustBurst({ x: this.pos.x, y: this.pos.y, z: this.pos.z }, 5, 1);
      }
      if (this.game.hud) this.game.hud.onAllyDown(this);
      if (this.game.audio) {
        const d = this.game.camera.position.distanceTo(this.pos);
        if (d < 35) this.game.audio.impact('dirt', this.pos);
      }
    }

    applyPush(x, z, strength) {
      this.pushVel.x += x * strength;
      this.pushVel.z += z * strength;
      this.pushTimer = Math.max(this.pushTimer, 0.6);
      this.flinch = Math.max(this.flinch, 0.45);
    }

    /* ---------------- field replacement ---------------- */
    getReplacementData() {
      return {
        x: this.pos.x, z: this.pos.z, yaw: this.yaw, id: this.id,
      };
    }

    detachForReplacement() {
      this.replaced = true;
      this.alive = false;
      this.removed = true;
      this.group.visible = false;
      if (this.game.scene) this.game.scene.remove(this.group);
    }

    /* ---------------- LOS ---------------- */
    _hasLos(from, to) {
      if (this.game.world.segmentBlocked(from, to)) return false;
      const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
      for (let i = 1; i <= 6; i++) {
        const t = i / 7;
        const x = from.x + dx * t, z = from.z + dz * t, y = from.y + dy * t;
        if (y < this.game.world.heightAt(x, z) + 0.2) return false;
      }
      return true;
    }

    /* ---------------- main update ---------------- */
    update(dt) {
      if (this.removed) return;
      if (!this.alive) {
        this._updateDeath(dt);
        return;
      }
      this.spawnTimer -= dt;
      this.flinch = Math.max(0, this.flinch - dt);
      if (this.pushTimer > 0) {
        this.pushTimer -= dt;
        this.pos.x += this.pushVel.x * dt;
        this.pos.z += this.pushVel.z * dt;
        this.pushVel.multiplyScalar(Math.max(0, 1 - dt * 3.2));
        this.pos.x = clamp(this.pos.x, -106, 106);
        this.pos.z = clamp(this.pos.z, -106, 106);
        this.pos.y = this.game.world.heightAt(this.pos.x, this.pos.z);
      }
      this.fireCd -= dt;
      this.repositionTimer -= dt;
      this.losTimer -= dt;
      this.recoil = Math.max(0, this.recoil - dt * 7);

      const mech = this.game.mech;
      const mission = this.game.mission;
      const anchor = mission && mission.state === 'active'
        ? { x: mission.batteryPos.x, z: mission.batteryPos.z }
        : (mech ? { x: mech.pos.x, z: mech.pos.z } : { x: 0, z: 0 });
      const mechValid = mech && !mech.overloaded && mech.state !== 'spawn';
      const mechChest = mechValid ? mech.getChestPos() : null;

      if (this.spawnTimer > 0) {
        this.pos.y = this.game.world.heightAt(this.pos.x, this.pos.z);
        this._animate(dt, false);
        this.group.position.copy(this.pos);
        this.group.rotation.y = this.yaw;
        return;
      }

      // aim / LOS refresh
      if (mechChest && this.losTimer <= 0) {
        this.losTimer = 0.28 + Math.random() * 0.14;
        this.hasLos = this._hasLos(this._getEye(), mechChest) &&
          Math.hypot(mech.pos.x - this.pos.x, mech.pos.z - this.pos.z) < 58;
      }

      this.aiming = !!(mechValid && this.hasLos);
      this._updateMovement(dt, anchor, mech);
      // Explicitly keep the body oriented to the war machine when it is a valid target.
      if (mech && !mech.overloaded) {
        const desiredYaw = Math.atan2(-(mech.pos.x - this.pos.x), -(mech.pos.z - this.pos.z));
        this.yaw = U.dampAngle(this.yaw, desiredYaw, 11, dt);
      }
      this._updateFiring(dt, mech, mechChest);
      this._updateLod();
      this._animate(dt, this.aiming);
      this.group.position.copy(this.pos);
      this.group.rotation.y = this.yaw;

      // marker fade by distance
      this.marker.material.opacity = 0.25 + 0.3 * clamp(1 - this.game.camera.position.distanceTo(this.pos) / 45, 0, 1);
      this.marker.visible = true;
    }

    _getEye() {
      return new T.Vector3(this.pos.x, this.pos.y + 1.45, this.pos.z);
    }

    _updateMovement(dt, anchor, mech) {
      const world = this.game.world;
      let desiredX = this.pos.x, desiredZ = this.pos.z;
      const dxA = anchor.x - this.pos.x, dzA = anchor.z - this.pos.z;
      const dA = Math.hypot(dxA, dzA) || 1;
      this.orbitAngle += dt * 0.22 * this.strafeDir;

      if (mech && !mech.overloaded) {
        const dMech = Math.hypot(mech.pos.x - this.pos.x, mech.pos.z - this.pos.z);
        const flee = (mech.skillId === 'shockwave' || mech.skillId === 'slam' || mech.skillId === 'charge') && dMech < 26;
        if (flee) {
          const fx = (this.pos.x - mech.pos.x) / (dMech || 1);
          const fz = (this.pos.z - mech.pos.z) / (dMech || 1);
          desiredX = this.pos.x + fx * 12;
          desiredZ = this.pos.z + fz * 12;
        } else {
          const targetRange = this.game.mission && this.game.mission.state === 'active' ? 12 : this.preferRange;
          if (dA > targetRange + 7) {
            desiredX = anchor.x - (dxA / dA) * targetRange;
            desiredZ = anchor.z - (dzA / dA) * targetRange;
          } else {
            desiredX = anchor.x + Math.cos(this.orbitAngle) * targetRange;
            desiredZ = anchor.z + Math.sin(this.orbitAngle) * targetRange;
          }
          if (mech.skillId === 'shockwave' && dMech > 30) {
            desiredX = anchor.x + Math.cos(this.orbitAngle) * 18;
            desiredZ = anchor.z + Math.sin(this.orbitAngle) * 18;
          }
        }
      } else {
        // no mech: regroup / patrol around mission or center
        desiredX = anchor.x + Math.cos(this.orbitAngle) * 16;
        desiredZ = anchor.z + Math.sin(this.orbitAngle) * 16;
      }

      // separation from nearby allies
      let sepX = 0, sepZ = 0;
      for (const s of this.game.soldiers) {
        if (s === this || !s.alive) continue;
        const dx = this.pos.x - s.pos.x, dz = this.pos.z - s.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 6.25 && d2 > 0.001) {
          const d = Math.sqrt(d2);
          sepX += (dx / d) * (2.5 - d);
          sepZ += (dz / d) * (2.5 - d);
        }
      }
      // give the player some room
      const pl = this.game.player;
      if (pl && pl.alive) {
        const dx = this.pos.x - pl.pos.x, dz = this.pos.z - pl.pos.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 16 && d2 > 0.001) {
          const d = Math.sqrt(d2);
          sepX += (dx / d) * (4 - d) * 1.2;
          sepZ += (dz / d) * (4 - d) * 1.2;
        }
      }
      desiredX += sepX * 1.6;
      desiredZ += sepZ * 1.6;

      let vx = desiredX - this.pos.x, vz = desiredZ - this.pos.z;
      let len = Math.hypot(vx, vz);
      if (len > 0.35) {
        vx /= len; vz /= len;
        // obstacle probe
        let blocked = world.pointBlocked(this.pos.x + vx * 1.6, this.pos.z + vz * 1.6, this.pos.y + 0.4, 0.4);
        if (blocked) {
          for (const a of [0.9, -0.9, 1.6, -1.6]) {
            const c = Math.cos(a), s = Math.sin(a);
            const nx = vx * c - vz * s, nz = vx * s + vz * c;
            if (!world.pointBlocked(this.pos.x + nx * 1.6, this.pos.z + nz * 1.6, this.pos.y + 0.4, 0.4)) {
              vx = nx; vz = nz; break;
            }
          }
        }
        // keep in field
        const r = Math.hypot(this.pos.x, this.pos.z);
        if (r > 100) {
          vx -= (this.pos.x / r) * 1.5;
          vz -= (this.pos.z / r) * 1.5;
          const l2 = Math.hypot(vx, vz) || 1;
          vx /= l2; vz /= l2;
        }
        const sp = this.speed;
        this.velocity.x = damp(this.velocity.x, vx * sp, 5, dt);
        this.velocity.z = damp(this.velocity.z, vz * sp, 5, dt);
        this.pos.x += this.velocity.x * dt;
        this.pos.z += this.velocity.z * dt;
        this.walk += dt * 7.5;
        this.moving = true;
      } else {
        this.velocity.multiplyScalar(1 - dt * 5);
        this.pos.x += this.velocity.x * dt;
        this.pos.z += this.velocity.z * dt;
        this.moving = false;
      }
      this.pos.x = clamp(this.pos.x, -106, 106);
      this.pos.z = clamp(this.pos.z, -106, 106);
      this.pos.y = world.heightAt(this.pos.x, this.pos.z);

      // facing
      let targetYaw = this.yaw;
      if (mech && !mech.overloaded) {
        targetYaw = Math.atan2(-(mech.pos.x - this.pos.x), -(mech.pos.z - this.pos.z));
      } else if (this.moving) {
        targetYaw = Math.atan2(-this.velocity.x, -this.velocity.z);
      }
      this.yaw = U.dampAngle(this.yaw, targetYaw, 6, dt);
    }

    _updateFiring(dt, mech, mechChest) {
      this.muzzleFlash.material.opacity = Math.max(0, this.muzzleFlash.material.opacity - dt * 9);
      if (!mech || mech.overloaded || mech.state === 'spawn') return;
      if (!this.hasLos) return;
      if (this.fireCd > 0) return;
      const d = Math.hypot(mech.pos.x - this.pos.x, mech.pos.z - this.pos.z);
      if (d > 55) return;

      const def = {
        rifle: { interval: 1.25, dmg: 2.2, burst: 1, spread: 0.04, sound: 'rifle' },
        shotgun: { interval: 2.9, dmg: 5.0, burst: 1, spread: 0.08, sound: 'shotgun' },
        sniper: { interval: 3.9, dmg: 8.0, burst: 1, spread: 0.012, sound: 'sniper' },
      }[this.weapon];
      if (this.burst <= 0) {
        this.burst = def.burst;
        this.burstGap = 0.13;
      }
      this.fireCd = 0;
      if (this.burstGap > 0) this.burstGap -= 1;
      // fire one round
      this.burst--;
      this.fireCd = this.burst > 0 ? 0.12 : def.interval + Math.random() * 0.35;
      this.recoil = 1;
      this.muzzleFlash.material.opacity = 1;
      this.muzzleFlash.material.rotation = Math.random() * 6;

      const muzzle = this.muzzle.getWorldPosition(new T.Vector3());
      const hitChance = this.weapon === 'sniper' ? 0.72 : this.weapon === 'shotgun' ? 0.62 : 0.55;
      const hit = Math.random() < hitChance;
      const targetPoint = mechChest.clone();
      if (!hit) {
        targetPoint.x += (Math.random() - 0.5) * 4;
        targetPoint.y += (Math.random() - 0.5) * 2;
        targetPoint.z += (Math.random() - 0.5) * 4;
      } else {
        targetPoint.x += (Math.random() - 0.5) * 0.4;
        targetPoint.z += (Math.random() - 0.5) * 0.4;
      }
      const tracerColor = this.weapon === 'sniper' ? 0xaef0ff : 0xbfe4ff;
      this.game.fx.tracer(muzzle, targetPoint, tracerColor, this.weapon === 'sniper' ? 0.55 : 0.35, this.weapon === 'sniper' ? 0.18 : 0.07);
      this.game.fx.muzzle(muzzle, 0xffd6a0, this.weapon === 'shotgun' ? 0.4 : 0.3);
      if (hit) {
        const part = U.pick(['chest', 'chest', 'head', 'armR', 'armL', 'pelvis']);
        // quiet = no per-round spark/audio spam from fifty rifles
        mech.takeDamage(def.dmg, part, targetPoint, true);
      }
      if (this.game.audio && Math.random() < 0.16) {
        this.game.audio.shot(def.sound, this.pos);
      }
    }

    _updateDeath(dt) {
      this.deadTime += dt;
      const t = Math.min(1, this.deadTime / 0.65);
      const e = U.easeOutCubic(t);
      this.group.rotation.x = lerp(0, this.fallDir * Math.PI * 0.47, e);
      this.group.rotation.z = lerp(0, this.fallDir * 0.18, e);
      this.group.position.y = this.pos.y + lerp(0, 0.12, e);
      if (this.deadTime > 14) {
        const s = Math.max(0.01, 1 - (this.deadTime - 14) / 4);
        this.group.scale.setScalar(s);
        this.group.position.y = this.pos.y - (1 - s) * 0.6;
      }
      if (this.deadTime > 18) {
        this.removed = true;
        if (this.group.parent) this.group.parent.remove(this.group);
      }
    }

    _animate(dt, aiming) {
      const moving = this.moving ? 1 : 0;
      const ph = this.walk;
      const legSwing = Math.sin(ph) * 0.55 * moving;
      this.legL.hip.rotation.x = damp(this.legL.hip.rotation.x, legSwing, 12, dt);
      this.legR.hip.rotation.x = damp(this.legR.hip.rotation.x, -legSwing, 12, dt);
      // Knees hinge backwards (+Z) while the character faces -Z.
      this.legL.knee.rotation.x = damp(this.legL.knee.rotation.x, -Math.max(0, -Math.sin(ph)) * 0.8 * moving - 0.02, 12, dt);
      this.legR.knee.rotation.x = damp(this.legR.knee.rotation.x, -Math.max(0, Math.sin(ph)) * 0.8 * moving - 0.02, 12, dt);

      let armLX, armRX, elbowLX, elbowRX;
      if (aiming) {
        // Positive X rotation swings the arms toward the muzzle (-Z).
        armLX = 1.15;
        armRX = 1.2 - this.recoil * 0.08;
        elbowLX = 0.4;
        elbowRX = 0.35;
      } else {
        armLX = 0.2 - legSwing * 0.22;
        armRX = 0.2 + legSwing * 0.22;
        elbowLX = 0.45;
        elbowRX = 0.5;
      }
      this.armL.shoulder.rotation.x = damp(this.armL.shoulder.rotation.x, armLX, 10, dt);
      this.armR.shoulder.rotation.x = damp(this.armR.shoulder.rotation.x, armRX, 10, dt);
      // Rotate the shoulders inward so both hands converge on the rifle.
      this.armL.shoulder.rotation.z = damp(this.armL.shoulder.rotation.z, aiming ? 0.42 : 0.06, 10, dt);
      this.armR.shoulder.rotation.z = damp(this.armR.shoulder.rotation.z, aiming ? -0.34 : -0.06, 10, dt);
      this.armL.elbow.rotation.x = damp(this.armL.elbow.rotation.x, elbowLX, 10, dt);
      this.armR.elbow.rotation.x = damp(this.armR.elbow.rotation.x, elbowRX, 10, dt);
      this.torso.rotation.x = damp(this.torso.rotation.x, aiming ? 0.04 : 0.08 + Math.sin(ph * 2) * 0.02 * moving, 8, dt);
      this.torso.position.y = 0.94 + Math.abs(Math.sin(ph)) * 0.025 * moving;
      this.weaponMount.position.z = -0.26 + this.recoil * 0.055;
      this.weaponMount.rotation.x = this.recoil * 0.03;
      if (this.head) {
        this.head.rotation.x = damp(this.head.rotation.x, aiming ? -0.08 : 0.02, 8, dt);
      }
      if (this.flinch > 0) {
        this.torso.rotation.z = Math.sin(this.flinch * 40) * 0.1 * this.flinch;
      } else {
        this.torso.rotation.z = damp(this.torso.rotation.z, 0, 8, dt);
      }
    }
  }

  /* ============================================================
     SQUAD MANAGER
     ============================================================ */
  class Squad {
    constructor(game, count = 60) {
      this.game = game;
      this.targetCount = count;
      this.soldiers = game.soldiers; // shared array
      this.spawnTimer = 0;
    }

    seed() {
      for (let i = 0; i < this.targetCount; i++) this.spawnOne(true);
    }

    spawnOne(initial = false) {
      const game = this.game;
      const pts = game.world.spawnPoints.filter((p) => p.bunker === undefined);
      let p = U.pick(pts);
      if (!p) p = { x: 0, z: 0 };
      // keep away from the mech and from the player's landing zone
      const mech = game.mech;
      const lp = game.world.landPoint || { x: 6, z: 22 };
      for (let tries = 0; tries < 12; tries++) {
        const farFromMech = !mech || Math.hypot(p.x - mech.pos.x, p.z - mech.pos.z) > 28;
        const farFromLanding = Math.hypot(p.x - lp.x, p.z - lp.z) > 10;
        if (farFromMech && farFromLanding) break;
        p = U.pick(pts);
      }
      const weapon = U.pick(['rifle', 'rifle', 'rifle', 'shotgun', 'sniper']);
      const s = new Soldier(game, p.x, p.z, {
        weapon,
        yaw: p.yaw + (Math.random() - 0.5),
        spawnTimer: initial ? 0.5 + Math.random() * 1.2 : 0.4,
      });
      this.soldiers.push(s);
      if (!initial) {
        if (game.fx) {
          game.fx.ring({ x: p.x, y: game.world.heightAt(p.x, p.z) + 0.05, z: p.z }, 0.4, 2.6, 0x6ff2ff, 0.5, 0.5);
          game.fx.dustBurst({ x: p.x, y: game.world.heightAt(p.x, p.z), z: p.z }, 6, 1);
        }
        if (game.audio) game.audio.shipDrop ? game.audio.shipDrop() : game.audio.uiClick();
      }
      return s;
    }

    update(dt) {
      const game = this.game;
      // remove casualties
      for (let i = this.soldiers.length - 1; i >= 0; i--) {
        if (this.soldiers[i].removed) {
          this.soldiers.splice(i, 1);
        }
      }
      const alive = this.soldiers.filter((s) => s.alive).length;
      this.spawnTimer -= dt;
      if (alive < this.targetCount && this.spawnTimer <= 0) {
        const deficit = this.targetCount - alive;
        this.spawnTimer = 0.32 + Math.random() * 0.48;
        // Emergency reinforcement cadence: mass-casualty skills should not leave
        // the battlefield empty until the slow default respawn catches up.
        const batch = deficit > 40 ? 8 : deficit > 20 ? 5 : deficit > 8 ? 2 : 1;
        for (let i = 0; i < batch; i++) this.spawnOne(false);
      }
      // Distance-based simulation LOD: distant allies think at 8–14 Hz,
      // close allies at 60 Hz. Visual proxies keep the formation readable.
      const cam = game.camera ? game.camera.position : null;
      for (const s of this.soldiers) {
        let interval = 0.075;
        if (!s.alive) interval = 0.07;
        else if (cam) {
          const d = s.pos.distanceTo(cam);
          if (d < 18) interval = 0.016;
          else if (d < 38) interval = 0.042;
          else if (d < 72) interval = 0.075;
          else interval = 0.12;
        }
        s._aiAccum = (s._aiAccum || 0) + dt;
        if (s._aiAccum >= interval) {
          s.update(s._aiAccum);
          s._aiAccum = 0;
        }
      }
    }

    aliveCount() {
      let n = 0;
      for (const s of this.soldiers) if (s.alive) n++;
      return n;
    }

    getReplaceable() {
      return this.soldiers.filter((s) => s.alive && !s.replaced);
    }

    nearest(pos) {
      let best = null, bd = 1e9;
      for (const s of this.soldiers) {
        if (!s.alive) continue;
        const d = Math.hypot(s.pos.x - pos.x, s.pos.z - pos.z);
        if (d < bd) { bd = d; best = s; }
      }
      return best;
    }
  }

  RD.Soldier = Soldier;
  RD.Squad = Squad;
})();
