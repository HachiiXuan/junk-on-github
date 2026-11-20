/* ============================================================
   RE-DEPLOY / player.js
   First-person soldier: movement, weapons, turrets, death
   ============================================================ */
(function () {
  'use strict';
  const RD = (window.RD = window.RD || {});
  const U = RD.u;
  const T = THREE;
  const clamp = U.clamp, lerp = U.lerp, damp = U.damp;

  const EYE = 1.66;
  const RADIUS = 0.37;
  const GRAVITY = 19.5;
  const JUMP = 6.2;
  const WALK = 5.0;
  const SPRINT = 8.1;

  const WEAPONS = {
    rifle: {
      id: 'rifle', nameKey: 'weapon.rifle.name', code: 'AR', modeKey: 'weapon.rifle.mode',
      damage: 13, rpm: 660, auto: true, mag: 30, reserve: 210, reload: 2.0,
      spread: 0.006, moveSpread: 0.025, hipSpread: 0.004, recoil: 0.85, pellets: 1,
      sound: 'rifle', color: 0xffd08a, tracerWidth: 0.28, icon: 'rifle',
    },
    shotgun: {
      id: 'shotgun', nameKey: 'weapon.shotgun.name', code: 'SG', modeKey: 'weapon.shotgun.mode',
      damage: 11, rpm: 82, auto: false, mag: 6, reserve: 36, reload: 2.5,
      spread: 0.052, moveSpread: 0.03, hipSpread: 0.008, recoil: 2.9, pellets: 9,
      sound: 'shotgun', color: 0xffb060, tracerWidth: 0.35, icon: 'shotgun',
    },
    sniper: {
      id: 'sniper', nameKey: 'weapon.sniper.name', code: 'SR', modeKey: 'weapon.sniper.mode',
      damage: 108, rpm: 48, auto: false, mag: 5, reserve: 24, reload: 2.8,
      spread: 0.0008, moveSpread: 0.045, hipSpread: 0.03, recoil: 4.2, pellets: 1,
      sound: 'sniper', color: 0xaef0ff, tracerWidth: 0.55, icon: 'sniper', scope: true,
    },
    rpg: {
      id: 'rpg', nameKey: 'weapon.rpg.name', code: 'AT', modeKey: 'weapon.rpg.mode',
      damage: 265, rpm: 30, auto: false, mag: 1, reserve: 5, reload: 3.1,
      spread: 0.012, moveSpread: 0.03, hipSpread: 0.006, recoil: 3.6, pellets: 1,
      sound: 'rpg', color: 0xffa050, tracerWidth: 0.5, icon: 'rpg', projectile: true,
    },
  };
  for (const key of Object.keys(WEAPONS)) {
    const def = WEAPONS[key];
    Object.defineProperty(def, 'name', { get() { return RD.t(def.nameKey); }, configurable: true });
    Object.defineProperty(def, 'mode', { get() { return RD.t(def.modeKey); }, configurable: true });
  }

  // Unlit, colour-baked weapon materials. They stay legible against both
  // the bright desert and the dark trench interiors.
  const GUN_MATS = {
    metal: new T.MeshBasicMaterial({ color: 0x2b343b }),
    dark: new T.MeshBasicMaterial({ color: 0x10161a }),
    polymer: new T.MeshBasicMaterial({ color: 0x1d2428 }),
    accent: new T.MeshBasicMaterial({ color: 0x7fe8f4 }),
    amber: new T.MeshBasicMaterial({ color: 0xff9a42 }),
    glove: new T.MeshBasicMaterial({ color: 0x0d1011 }),
  };

  const UNIT = {
    box: new T.BoxGeometry(1, 1, 1),
    cyl: new T.CylinderGeometry(1, 1, 1, 12),
    cone: new T.ConeGeometry(1, 1, 12),
    sphere: new T.SphereGeometry(1, 12, 8),
  };

  function part(parent, geo, mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
    const m = new T.Mesh(geo, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    parent.add(m);
    return m;
  }

  /* ============================================================
     GUN MODEL FACTORY (shared by pickups, soldiers, viewmodel)
     ============================================================ */
  function buildGunModel(type, lowDetail = false) {
    const g = new T.Group();
    const M = GUN_MATS;
    const muzzle = new T.Object3D();
    const box = (mat, w, h, d, x, y, z, rx = 0) => part(g, UNIT.box, mat, w, h, d, x, y, z, rx);
    const cyl = (mat, r, len, x, y, z, rx = Math.PI / 2) => part(g, UNIT.cyl, mat, r, len, r, x, y, z, rx);

    if (type === 'rifle') {
      box(M.dark, 0.07, 0.11, 0.46, 0, 0, 0);
      box(M.metal, 0.06, 0.06, 0.34, 0, 0.01, -0.36);
      cyl(M.dark, 0.018, 0.42, 0, 0.015, -0.68);
      cyl(M.metal, 0.024, 0.09, 0, 0.015, -0.86);
      box(M.polymer, 0.055, 0.17, 0.09, 0, -0.13, -0.06, 0.22);
      box(M.polymer, 0.055, 0.1, 0.18, 0, -0.06, 0.18, -0.15);
      box(M.dark, 0.045, 0.1, 0.22, 0, 0.0, 0.34);
      box(M.polymer, 0.05, 0.12, 0.05, 0, -0.12, 0.02, 0.25);
      box(M.metal, 0.06, 0.03, 0.18, 0, 0.075, -0.05);
      box(M.dark, 0.035, 0.045, 0.09, 0, 0.11, -0.05);
      box(M.accent, 0.004, 0.012, 0.05, 0.037, 0.035, 0.05);
      if (!lowDetail) {
        box(M.metal, 0.012, 0.018, 0.07, 0.04, 0.00, -0.2);
        cyl(M.dark, 0.01, 0.1, -0.02, 0.05, -0.15);
      }
      muzzle.position.set(0, 0.015, -0.92);
    } else if (type === 'shotgun') {
      cyl(M.dark, 0.033, 0.78, 0, 0.03, -0.5);
      cyl(M.metal, 0.028, 0.62, 0, -0.02, -0.47);
      box(M.dark, 0.08, 0.1, 0.34, 0, 0, 0.02);
      box(M.polymer, 0.085, 0.075, 0.24, 0, -0.02, -0.36);
      box(M.polymer, 0.065, 0.12, 0.24, 0, -0.05, 0.28, -0.08);
      box(M.polymer, 0.06, 0.13, 0.06, 0, -0.1, 0.1, 0.2);
      box(M.amber, 0.006, 0.015, 0.06, 0.043, 0.02, 0.06);
      for (let i = 0; i < 4; i++) box(M.dark, 0.03, 0.02, 0.04, 0, 0.07, -0.2 - i * 0.1);
      muzzle.position.set(0, 0.03, -0.92);
    } else if (type === 'sniper') {
      cyl(M.dark, 0.028, 1.1, 0, 0.02, -0.5);
      cyl(M.metal, 0.035, 0.12, 0, 0.02, -1.08);
      box(M.dark, 0.08, 0.12, 0.42, 0, 0, 0.02);
      box(M.polymer, 0.075, 0.09, 0.3, 0, -0.03, -0.3);
      box(M.polymer, 0.07, 0.14, 0.3, 0, -0.04, 0.34, -0.06);
      box(M.polymer, 0.06, 0.13, 0.06, 0, -0.1, 0.12, 0.25);
      box(M.polymer, 0.065, 0.12, 0.08, 0, -0.1, -0.08, 0.15);
      // scope
      cyl(M.dark, 0.045, 0.34, 0, 0.12, -0.08);
      cyl(M.dark, 0.055, 0.05, 0, 0.12, -0.26);
      cyl(M.dark, 0.055, 0.05, 0, 0.12, 0.1);
      const lens = part(g, UNIT.sphere, M.accent, 0.038, 0.038, 0.01, 0, 0.12, -0.28);
      box(M.metal, 0.02, 0.03, 0.1, 0, 0.09, 0.02);
      // bipod
      box(M.dark, 0.014, 0.02, 0.3, -0.05, -0.03, -0.4);
      box(M.dark, 0.014, 0.2, 0.02, -0.06, -0.1, -0.5, 0.2);
      box(M.dark, 0.014, 0.2, 0.02, 0.06, -0.1, -0.5, 0.2);
      muzzle.position.set(0, 0.02, -1.16);
    } else if (type === 'rpg') {
      cyl(M.metal, 0.075, 1.15, 0, 0, 0.02);
      cyl(M.dark, 0.085, 0.12, 0, 0, -0.52);
      cyl(M.dark, 0.075, 0.18, 0, 0, 0.6);
      const warhead = part(g, UNIT.cone, M.polymer, 0.12, 0.26, 0.12, 0, 0, -0.72, -Math.PI / 2);
      warhead.material = M.polymer;
      box(M.metal, 0.03, 0.15, 0.05, 0, -0.11, 0.02);
      box(M.polymer, 0.06, 0.08, 0.2, 0, -0.02, 0.18);
      box(M.polymer, 0.06, 0.08, 0.12, 0.1, -0.02, 0.02);
      box(M.amber, 0.005, 0.02, 0.08, 0.076, 0.02, 0.12);
      box(M.dark, 0.02, 0.06, 0.02, 0, 0.07, -0.3);
      muzzle.position.set(0, 0, -0.88);
    } else if (type === 'turret') {
      cyl(M.dark, 0.08, 1.2, 0, 0, -0.5);
      muzzle.position.set(0, 0, -1.2);
    }
    g.add(muzzle);
    g.userData.muzzle = muzzle;
    return g;
  }

  /* ============================================================
     PLAYER
     ============================================================ */
  class Player {
    constructor(game, camera) {
      this.game = game;
      this.camera = camera;
      this.pos = new T.Vector3(0, 0, 0);
      this.velocity = new T.Vector3();
      this.yaw = 0;
      this.pitch = 0;
      this.roll = 0;
      this.hp = 100;
      this.maxHp = 100;
      this.alive = false;
      this.dead = false;
      this.invulnerable = 0;

      this.time = 0;
      this.onGround = true;
      this.vy = 0;
      this.keys = new Set();
      this.mouseDown = false;
      this.aimDown = false;
      this.reloading = false;
      this.reloadT = 0;
      this.reloadDur = 0;
      this.nextShot = 0;
      this.shots = [];
      this.recoil = 0;
      this.recoilPitch = 0;
      this.recoilYaw = 0;
      this.swayX = 0;
      this.swayY = 0;
      this.bobPhase = 0;
      this.landDip = 0;
      this.stepDist = 0;
      this.cameraFov = 75;
      this.mountedTurret = null;
      this.interactTarget = null;
      this.lastInteract = null;
      this.slot = 0;
      this.weapons = [];
      this.spread = 0;
      this.deathCamPos = new T.Vector3();
      this.deathCamYaw = 0;
      this.deathCamPitch = 0;
      this.deathCamRoll = 0;
      this.kills = 0;
      this.hitFlash = 0;
      this.weapons = [
        { id: 'rifle', mag: WEAPONS.rifle.mag, reserve: WEAPONS.rifle.reserve },
        { id: null, mag: 0, reserve: 0 },
        { id: null, mag: 0, reserve: 0 },
        { id: null, mag: 0, reserve: 0 },
      ];
      this._buildViewmodel();
      this.resetLoadout();
      this._bindInput();
      this._lastMoveYaw = 0;
      this.baseSensitivity = 0.0022;
      this.sensitivityScale = this._loadSensitivityScale();
      this.sensitivity = this.baseSensitivity * this.sensitivityScale;
      this.forceMouseLook = false;
    }

    _loadSensitivityScale() {
      try {
        const v = parseFloat(localStorage.getItem('redeploy.sensitivity'));
        if (Number.isFinite(v)) return clamp(Math.round(v * 20) / 20, 0.25, 3);
      } catch (e) { /* file:// / blocked storage */ }
      return 1;
    }

    setSensitivityScale(v) {
      this.sensitivityScale = clamp(Math.round(v * 20) / 20, 0.25, 3);
      this.sensitivity = this.baseSensitivity * this.sensitivityScale;
      try { localStorage.setItem('redeploy.sensitivity', this.sensitivityScale.toFixed(2)); } catch (e) { /* noop */ }
      if (this.game && this.game.dom && this.game.dom.sensValue) {
        this.game.dom.sensValue.textContent = this.sensitivityScale.toFixed(2);
      }
      return this.sensitivityScale;
    }

    adjustSensitivity(delta) {
      return this.setSensitivityScale(this.sensitivityScale + delta);
    }

    resetLoadout() {
      this.weapons = [
        { id: 'rifle', mag: WEAPONS.rifle.mag, reserve: WEAPONS.rifle.reserve },
        { id: null, mag: 0, reserve: 0 },
        { id: null, mag: 0, reserve: 0 },
        { id: null, mag: 0, reserve: 0 },
      ];
      this.slot = 0;
      this.reloading = false;
      this.reloadT = 0;
      this._showViewmodel();
    }

    /* ---------------- viewmodel ---------------- */
    _buildViewmodel() {
      this.vmRoot = new T.Group();
      this.vmRoot.position.set(0, 0, 0);
      this.camera.add(this.vmRoot);
      // small fill light so the weapon reads well in shadowed terrain
      const vmLight = new T.PointLight(0xffd9b8, 0.12, 1.4, 2);
      vmLight.position.set(0.25, -0.1, 0.1);
      this.camera.add(vmLight);
      this.vmLight = vmLight;
      this.vmModels = {};
      this.vmBase = {
        rifle: new T.Vector3(0.3, -0.275, -0.61),
        shotgun: new T.Vector3(0.3, -0.28, -0.6),
        sniper: new T.Vector3(0.28, -0.265, -0.59),
        rpg: new T.Vector3(0.31, -0.29, -0.57),
      };
      for (const type of ['rifle', 'shotgun', 'sniper', 'rpg']) {
        const holder = new T.Group();
        const gun = buildGunModel(type, false);
        gun.scale.setScalar(0.64);
        // gloved hands, kept tight to the weapon so they never fill the frame
        const supportZ = type === 'sniper' ? -0.36 : type === 'shotgun' ? -0.3 : -0.24;
        const gloveL = part(gun, UNIT.box, GUN_MATS.glove, 0.042, 0.055, 0.06, 0.0, -0.1, supportZ, 0.25);
        const gloveR = part(gun, UNIT.box, GUN_MATS.glove, 0.044, 0.06, 0.055, 0.012, -0.108, 0.04, 0.32);
        gloveL.castShadow = false; gloveR.castShadow = false;
        const flash = U.makeSprite(U.glowTexture(64), 0xffd090, 0);
        flash.scale.setScalar(0.55);
        flash.position.copy(gun.userData.muzzle.position);
        gun.add(flash);
        gun.userData.flash = flash;
        gun.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
        holder.add(gun);
        holder.visible = false;
        this.vmRoot.add(holder);
        this.vmModels[type] = { holder, gun, flash, base: this.vmBase[type] };
      }
      this._showViewmodel();
    }

    _showViewmodel() {
      const active = this.getWeapon();
      for (const t of Object.keys(this.vmModels)) {
        this.vmModels[t].holder.visible = !!active && active.def.id === t;
      }
      if (!this.alive) this.vmRoot.visible = false;
      else this.vmRoot.visible = true;
    }

    /* ---------------- input ---------------- */
    _bindInput() {
      const self = this;
      window.addEventListener('keydown', (e) => {
        if (e.repeat) return;
        const k = e.key.toLowerCase();
        self.keys.add(k);
        if (self.game.state !== 'play') return;
        if (k === 'r') { self.startReload(); e.preventDefault(); }
        if (k === 'e') { self.interact(); e.preventDefault(); }
        if (k >= '1' && k <= '4') { self.switchSlot(parseInt(k, 10) - 1); e.preventDefault(); }
        if (k === ' ') e.preventDefault();
      });
      window.addEventListener('keyup', (e) => {
        self.keys.delete(e.key.toLowerCase());
      });
      window.addEventListener('blur', () => { self.keys.clear(); self.mouseDown = false; self.aimDown = false; });
      window.addEventListener('mousedown', (e) => {
        if (self.game.state !== 'play') return;
        if (e.button === 0) {
          self.mouseDown = true;
          self.tryFire();
        } else if (e.button === 2) {
          // Toggle aim/scope: Edge right-drag gestures make hold-to-aim unreliable.
          e.preventDefault();
          self.aimDown = !self.aimDown;
          self._updateAds();
        }
      });
      window.addEventListener('mouseup', (e) => {
        if (e.button === 0) self.mouseDown = false;
        if (e.button === 2) e.preventDefault();
      });
      window.addEventListener('contextmenu', (e) => {
        if (self.game.state === 'play' || self.game.state === 'paused') e.preventDefault();
      });
      document.addEventListener('pointerdown', (e) => {
        if (e.button === 2 && self.game.state === 'play') e.preventDefault();
      }, { capture: true });
      window.addEventListener('mousemove', (e) => {
        if (self.game.state !== 'play') return;
        if (!self.alive || self.mountedTurret) {
          if (self.mountedTurret && document.pointerLockElement) {
            // Previous builds accidentally used 0.6 rad/px here instead of the
            // normal mouse scale, which made every turret feel unusable.
            self._look(e.movementX, e.movementY, self.sensitivity * 0.9);
          }
          return;
        }
        if (document.pointerLockElement || self.forceMouseLook) {
          let sens = self.sensitivity;
          if (self.aimDown && self.getWeapon().def.scope) sens *= 0.42;
          self._look(e.movementX, e.movementY, sens);
        }
      });
      window.addEventListener('wheel', (e) => {
        if (self.game.state !== 'play') return;
        self.cycleWeapon(e.deltaY > 0 ? 1 : -1);
      }, { passive: true });
      window.addEventListener('pointerlockerror', () => {
        self.forceMouseLook = true;
        if (self.game.hud) self.game.hud.toast(RD.t('prompt.locked'), 'warn');
      });
    }

    _look(mx, my, sens) {
      if (!mx && !my) return;
      const locked = document.pointerLockElement || this.forceMouseLook;
      if (!locked) return;
      if (this.mountedTurret) {
        this.mountedTurret.yaw -= mx * sens;
        this.mountedTurret.pitch = clamp(this.mountedTurret.pitch - my * sens, -0.35, 0.45);
        const rel = U.angleDiff(this.mountedTurret.baseYaw, this.mountedTurret.yaw);
        this.mountedTurret.yaw = this.mountedTurret.baseYaw + clamp(rel, -2.6, 2.6);
        return;
      }
      this.yaw -= mx * sens;
      this.pitch = clamp(this.pitch - my * sens, -1.45, 1.42);
      this.swayX = damp(this.swayX, clamp(-mx * 0.0018, -0.04, 0.04), 8, 1 / 60);
      this.swayY = damp(this.swayY, clamp(-my * 0.0018, -0.04, 0.04), 8, 1 / 60);
    }

    _updateAds() {
      if (!this.alive) return;
      const def = this.getWeapon().def;
      if (this.game.hud) this.game.hud.setScope(!!(this.aimDown && def.scope));
    }

    /* ---------------- weapons ---------------- */
    getWeapon() {
      const slot = this.weapons[this.slot];
      return { def: WEAPONS[slot.id] || WEAPONS.rifle, slot };
    }

    switchSlot(i) {
      if (i === this.slot || i < 0 || i > 3) return;
      const s = this.weapons[i];
      if (!s.id) {
        if (this.game.audio) this.game.audio.uiDeny();
        return;
      }
      if (this.mountedTurret) return;
      this.slot = i;
      this.reloading = false;
      this.reloadT = 0;
      this.aimDown = false;
      this._updateAds();
      this._showViewmodel();
      this.switchT = 0.28;
      if (this.game.audio) this.game.audio.weaponSwitch();
      if (this.game.hud) this.game.hud.onWeaponSwitch();
    }

    cycleWeapon(dir) {
      for (let i = 1; i <= 4; i++) {
        const idx = (this.slot + dir * i + 4) % 4;
        if (this.weapons[idx].id) { this.switchSlot(idx); return; }
      }
    }

    startReload() {
      if (this.mountedTurret) return;
      const { def, slot } = this.getWeapon();
      if (this.reloading || slot.mag >= def.mag || slot.reserve <= 0) return;
      this.reloading = true;
      this.reloadT = 0;
      this.reloadDur = def.reload;
      if (this.game.audio) this.game.audio.reload(0);
      if (this.game.hud) this.game.hud.onReloadStart(def.reload);
    }

    _finishReload() {
      const { def, slot } = this.getWeapon();
      const need = def.mag - slot.mag;
      const take = Math.min(need, slot.reserve);
      slot.mag += take;
      slot.reserve -= take;
      this.reloading = false;
      this.reloadT = 0;
      if (this.game.audio) this.game.audio.reload(1);
    }

    tryFire() {
      if (!this.alive || this.mountedTurret || this.game.state !== 'play') return;
      const { def, slot } = this.getWeapon();
      if (this.reloading) return;
      if (this.time < this.nextShot) return;
      if (slot.mag <= 0) {
        if (slot.reserve > 0) { this.startReload(); return; }
        if (this.game.audio) this.game.audio.dryFire();
        if (this.game.hud) this.game.hud.toast(RD.t('toast.outOfAmmo'), 'warn');
        this.nextShot = this.time + 0.4;
        return;
      }
      this.nextShot = this.time + 60 / def.rpm;
      slot.mag--;

      const origin = new T.Vector3();
      this.camera.getWorldPosition(origin);
      const dir = this._aimDir(origin);
      const muzzlePos = this._muzzleWorld();
      const spread = this._currentSpread(def);

      if (def.projectile) {
        this.game.fx.fireProjectile({
          pos: muzzlePos, dir, speed: 46, damage: def.damage, owner: 'player',
          type: 'rocket', radius: 0.22, color: 0xffb060, splash: 7.2, gravity: -1.2,
        });
      } else {
        for (let p = 0; p < def.pellets; p++) {
          const d = p === 0 && def.pellets === 1 ? dir : this._spreadDir(dir, spread);
          this._hitscan(origin, d, def.damage, def);
        }
      }

      this.recoil = Math.min(1.6, this.recoil + 1);
      this.recoilPitch += def.recoil * 0.0055;
      this.recoilYaw += (Math.random() - 0.5) * def.recoil * 0.004;
      if (this.game.audio) this.game.audio.shot(def.sound, null);
      this.game.fx.muzzle(muzzlePos, def.color, def.id === 'shotgun' ? 0.65 : 0.45);
      const camRight = new T.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
      this.game.fx.shellCasing(
        muzzlePos.clone().addScaledVector(camRight, 0.12).add(new T.Vector3(0, -0.08, 0)),
        new T.Vector3(camRight.x * 2 + (Math.random() - 0.5), 1.4, camRight.z * 2 + (Math.random() - 0.5))
      );
      if (this.game.hud) this.game.hud.onFire(slot.mag, def.mag);
      if (slot.mag <= 0) this.startReload();
    }

    _aimDir(origin) {
      this.camera.updateMatrixWorld(true);
      const dir = new T.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      const moveSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      const { def } = this.getWeapon();
      let spread = this._currentSpread(def);
      return this._spreadDir(dir, spread);
    }

    _currentSpread(def) {
      const moveSpeed = Math.hypot(this.velocity.x, this.velocity.z);
      let s = def.spread;
      if (!this.aimDown) s += def.hipSpread || 0;
      s += (def.moveSpread || 0) * clamp(moveSpeed / SPRINT, 0, 1.2);
      if (this.onGround === false) s *= 1.8;
      if (this.aimDown) s *= 0.25;
      return s;
    }

    _spreadDir(dir, spread) {
      if (spread <= 0) return dir;
      const up = new T.Vector3(0, 1, 0);
      const right = new T.Vector3().crossVectors(dir, up).normalize();
      if (right.lengthSq() < 0.01) right.set(1, 0, 0);
      const trueUp = new T.Vector3().crossVectors(right, dir).normalize();
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * spread;
      return dir.clone().addScaledVector(right, Math.cos(a) * r).addScaledVector(trueUp, Math.sin(a) * r).normalize();
    }

    _hitscan(origin, dir, damage, def) {
      const maxDist = def.id === 'sniper' ? 400 : 250;
      const mechHit = this.game.mech.rayHit(origin, dir, maxDist);
      const terrainHit = this.game.world.rayTerrain(origin, dir, maxDist);
      const wallDist = this._rayWorld(origin, dir, maxDist);
      const barrelHit = this._rayBarrel(origin, dir, maxDist);
      let best = { type: 'air', dist: maxDist, point: origin.clone().addScaledVector(dir, maxDist) };
      if (mechHit && mechHit.dist < best.dist) best = { type: 'mech', dist: mechHit.dist, point: mechHit.point, hit: mechHit };
      if (terrainHit && terrainHit.dist < best.dist) best = { type: 'terrain', dist: terrainHit.dist, point: terrainHit.point };
      if (wallDist && wallDist.dist < best.dist) best = { type: 'wall', dist: wallDist.dist, point: wallDist.point };
      if (barrelHit && barrelHit.dist < best.dist) best = { type: 'barrel', dist: barrelHit.dist, point: barrelHit.point, barrel: barrelHit.barrel };

      const muzzle = this._muzzleWorld();
      const end = best.point.clone();
      this.game.fx.tracer(muzzle, end, def.color, def.tracerWidth, def.id === 'sniper' ? 0.14 : 0.07);

      if (best.type === 'mech') {
        this.game.mech.takeDamage(damage, best.hit.part, best.point);
        if (this.game.hud) this.game.hud.hitmarker(best.hit.part === 'head');
      } else if (best.type === 'terrain') {
        this.game.fx.impact(best.point, this.game.world.normalAt(best.point.x, best.point.z), 'dirt');
      } else if (best.type === 'wall') {
        this.game.fx.impact(best.point, new T.Vector3(0, 1, 0), 'metal');
      } else if (best.type === 'barrel') {
        this.game.world.explodeBarrel(best.barrel);
      } else {
        this.game.fx.impact(end, new T.Vector3(0, 1, 0), 'dirt');
      }
    }

    worldGround(x, z) {
      return this.game.world.heightAt(x, z);
    }

    _rayWorld(origin, dir, maxDist) {
      let best = null;
      for (const c of this.game.world.colliders) {
        let t0 = 0, t1 = maxDist, ok = true;
        const axes = [
          [origin.x, dir.x, c.minX, c.maxX],
          [origin.y, dir.y, c.minY, c.maxY],
          [origin.z, dir.z, c.minZ, c.maxZ],
        ];
        for (const [o, d, lo, hi] of axes) {
          if (Math.abs(d) < 1e-7) {
            if (o < lo || o > hi) { ok = false; break; }
          } else {
            let a = (lo - o) / d, b = (hi - o) / d;
            if (a > b) { const tmp = a; a = b; b = tmp; }
            t0 = Math.max(t0, a); t1 = Math.min(t1, b);
            if (t0 > t1) { ok = false; break; }
          }
        }
        if (ok && t0 > 0.05 && t0 < maxDist && (!best || t0 < best.dist)) {
          best = { dist: t0, point: origin.clone().addScaledVector(dir, t0) };
        }
      }
      return best;
    }

    _rayBarrel(origin, dir, maxDist) {
      let best = null;
      for (const b of this.game.world.barrels) {
        if (b.dead) continue;
        const c = new T.Vector3(b.pos.x, b.pos.y + 0.55, b.pos.z);
        const oc = c.clone().sub(origin);
        const tca = oc.dot(dir);
        if (tca < 0 || tca > maxDist) continue;
        const d2 = oc.lengthSq() - tca * tca;
        const r = 0.5;
        if (d2 > r * r) continue;
        const thc = Math.sqrt(r * r - d2);
        const t = tca - thc;
        if (t > 0 && (!best || t < best.dist)) best = { dist: t, point: origin.clone().addScaledVector(dir, t), barrel: b };
      }
      return best;
    }

    _muzzleWorld() {
      const { def } = this.getWeapon();
      const vm = this.vmModels[def.id];
      if (vm) return vm.gun.userData.muzzle.getWorldPosition(new T.Vector3());
      return this.camera.position.clone();
    }

    /* ---------------- turret ---------------- */
    enterTurret(turret) {
      if (!turret || !turret.alive) return;
      this.mountedTurret = turret;
      turret.mounted = true;
      // Start from the turret's designed firing arc instead of its randomized
      // idle-scan yaw; otherwise the first mouse delta snaps the view.
      turret.yaw = turret.baseYaw;
      turret.pitch = -0.02;
      if (turret.holoLabel) turret.holoLabel.visible = false;
      if (turret.beaconRing) turret.beaconRing.visible = false;
      this.mouseDown = false;
      this.aimDown = false;
      this.reloading = false;
      this.vmRoot.visible = false;
      this.weaponHudHidden = true;
      if (this.game.audio) this.game.audio.turretEnter();
      if (this.game.hud) {
        this.game.hud.setScope(false);
        this.game.hud.setPrompt(null);
        this.game.hud.toast(RD.t('turret.enter', { turret: RD.t(turret.type === 'mg' ? 'turret.mg' : 'turret.flak') }), 'good');
      }
    }

    exitTurret(force = false) {
      const t = this.mountedTurret;
      if (!t) return;
      t.mounted = false;
      if (t.alive) {
        if (t.holoLabel) t.holoLabel.visible = true;
        if (t.beaconRing) t.beaconRing.visible = true;
      }
      this.mountedTurret = null;
      this.vmRoot.visible = this.alive;
      this.weaponHudHidden = false;
      if (!force) {
        // find a safe spot next to it
        const ang = Math.random() * Math.PI * 2;
        const x = t.pos.x + Math.cos(ang) * 2.4;
        const z = t.pos.z + Math.sin(ang) * 2.4;
        if (!this.game.world.pointBlocked(x, z, this.game.world.heightAt(x, z) + 0.8, 0.5)) {
          this.pos.set(x, this.game.world.heightAt(x, z), z);
        } else {
          this.pos.set(t.pos.x, this.game.world.heightAt(t.pos.x, t.pos.z), t.pos.z + 2.6);
        }
      }
      if (this.game.audio) this.game.audio.turretExit();
      if (this.game.hud) this.game.hud.setTurretInfo(null);
    }

    _updateTurret(dt) {
      const t = this.mountedTurret;
      if (!t) return;
      if (!t.alive) {
        this.exitTurret(true);
        this.damage(34, t.pos, RD.t('damage.turret'), 3);
        return;
      }
      // while mounted, the body remains at the turret so the mech can target it
      this.pos.set(t.pos.x, this.worldGround(t.pos.x, t.pos.z), t.pos.z);
      if (this.game.hud) this.game.hud.setPrompt({ key: 'E', text: RD.t('interact.leaveTurret') });
      const yaw = t.yaw;
      const pitch = t.pitch;
      const backX = Math.sin(yaw) * 1.05;
      const backZ = Math.cos(yaw) * 1.05;
      // Sit above the gun shield / barrels so the turret body never eats the view.
      const camY = t.pos.y + 2.3 + Math.sin(pitch) * 0.22;
      this.camera.position.set(t.pos.x + backX, camY, t.pos.z + backZ);
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.set(pitch, yaw, 0);
      const fov = 72;
      if (Math.abs(this.camera.fov - fov) > 0.01) {
        this.camera.fov = damp(this.camera.fov, fov, 8, dt);
        this.camera.updateProjectionMatrix();
      }

      if (this.mouseDown) this._turretFire(dt);
      if (this.game.hud) {
        this.game.hud.setTurretInfo({
          type: t.type, ammo: t.ammo, max: t.maxAmmo, heat: t.heat,
          hp: t.hp, maxHp: t.maxHp,
        });
      }
    }

    _turretFire(dt) {
      const t = this.mountedTurret;
      if (!t || !t.alive) return;
      if (t.cooldown > 0) return;
      if (t.ammo <= 0) {
        if (this.game.audio) this.game.audio.dryFire();
        t.cooldown = 0.5;
        return;
      }
      t.ammo--;
      t.fire();
      t.heat = Math.min(1, t.heat + 0.08);
      const origin = this.camera.getWorldPosition(new T.Vector3());
      const dir = new T.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      const muzzle = t.muzzleWorld();
      if (t.type === 'mg') {
        t.cooldown = 60 / 900;
        for (let i = 0; i < 1; i++) {
          const d = this._spreadDir(dir, 0.012);
          const mechHit = this.game.mech.rayHit(origin, d, 260);
          const terrainHit = this.game.world.rayTerrain(origin, d, 260);
          const wallDist = this._rayWorld(origin, d, 260);
          let best = { type: 'air', dist: 260, point: origin.clone().addScaledVector(d, 260) };
          if (mechHit && mechHit.dist < best.dist) best = { type: 'mech', dist: mechHit.dist, point: mechHit.point, hit: mechHit };
          if (terrainHit && terrainHit.dist < best.dist) best = { type: 'terrain', dist: terrainHit.dist, point: terrainHit.point };
          if (wallDist && wallDist.dist < best.dist) best = { type: 'wall', dist: wallDist.dist, point: wallDist.point };
          this.game.fx.tracer(muzzle, best.point, 0xffe0a0, 0.3, 0.06);
          if (best.type === 'mech') {
            this.game.mech.takeDamage(11, best.hit.part, best.point);
            if (this.game.hud) this.game.hud.hitmarker(best.hit.part === 'head');
          } else if (best.type === 'terrain') {
            this.game.fx.impact(best.point, this.game.world.normalAt(best.point.x, best.point.z), 'dirt');
          } else if (best.type === 'wall') {
            this.game.fx.impact(best.point, new T.Vector3(0, 1, 0), 'metal');
          }
        }
        this.game.fx.muzzle(muzzle, 0xffd090, 0.5);
        this.recoil = Math.min(1, this.recoil + 0.25);
        if (this.game.audio) this.game.audio.shot('mg', t.pos);
      } else {
        t.cooldown = 60 / 95;
        this.game.fx.fireProjectile({
          pos: muzzle, dir, speed: 95, damage: 62, owner: 'player', type: 'flak',
          radius: 0.18, color: 0xffd090, splash: 5.2,
        });
        this.game.fx.muzzle(muzzle, 0xffd090, 0.9);
        this.recoil = 1;
        this.game.fx.shake(0.1);
        if (this.game.audio) this.game.audio.shot('flak', t.pos);
      }
    }

    /* ---------------- interaction ---------------- */
    _findInteractable() {
      const game = this.game;
      const world = game.world;
      if (this.mountedTurret) return { type: 'exitTurret', label: RD.t('interact.leaveTurret'), turret: this.mountedTurret };
      // turret
      let best = null;
      for (const t of world.turrets) {
        if (!t.alive) continue;
        const d = Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z);
        if (d < 3.2 && (!best || d < best.d)) {
          best = {
            type: 'turret', d, turret: t,
            label: RD.t('interact.enterTurret', { turret: RD.t(t.type === 'mg' ? 'turret.mg' : 'turret.flak') }),
            sub: t.type === 'mg' ? 'M-9 // MG' : 'A-7 // FLAK',
          };
        }
      }
      // weapon pickup
      let pickupBest = null;
      for (const p of world.pickups) {
        if (p.taken) continue;
        const d = Math.hypot(p.pos.x - this.pos.x, p.pos.z - this.pos.z);
        if (d < 2.5 && (!pickupBest || d < pickupBest.d)) pickupBest = {
          type: 'pickup', d, pickup: p,
          label: RD.t('interact.pickup', { weapon: WEAPONS[p.type].name }),
          sub: WEAPONS[p.type].mode,
        };
      }
      if (pickupBest && (!best || pickupBest.d < best.d)) best = pickupBest;
      // mission node
      if (world.battery && game.mission) {
        const bp = world.battery.getPanelPos();
        const d = Math.hypot(bp.x - this.pos.x, bp.z - this.pos.z);
        if (d < 4.6 && game.mission.state === 'idle') {
          if (!best || d < best.d) {
            best = { type: 'mission', d, label: RD.t('interact.mission'), sub: 'GRID BATTERY // POWER NODE' };
          }
        }
      }
      return best;
    }

    interact() {
      if (!this.alive) return;
      const target = this._findInteractable();
      if (!target) return;
      if (target.type === 'exitTurret') { this.exitTurret(); return; }
      if (target.type === 'turret') { this.enterTurret(target.turret); return; }
      if (target.type === 'pickup') { this.pickupWeapon(target.pickup); return; }
      if (target.type === 'mission') { if (this.game.startMission) this.game.startMission(); return; }
    }

    pickupWeapon(pickup) {
      if (!pickup || pickup.taken) return;
      const type = pickup.type;
      const def = WEAPONS[type];
      let idx = this.weapons.findIndex((w, i) => i > 0 && !w.id);
      if (idx === -1) {
        idx = this.slot > 0 ? this.slot : 3;
      }
      this.weapons[idx] = { id: type, mag: def.mag, reserve: def.reserve };
      pickup.take();
      this.slot = idx;
      this.reloading = false;
      this._showViewmodel();
      if (this.game.audio) this.game.audio.pickup();
      if (this.game.hud) {
        this.game.hud.toast(RD.t('toast.pickup', { weapon: def.name }), 'good');
        this.game.hud.onWeaponSwitch();
      }
      if (this.game.fx) {
        this.game.fx.ring({ x: pickup.pos.x, y: pickup.pos.y + 0.6, z: pickup.pos.z }, 0.3, 3, 0xffb45c, 0.5, 0.6);
      }
    }

    /* ---------------- movement / update ---------------- */
    update(dt) {
      if (!this.alive) return;
      this.time += dt;
      this.invulnerable = Math.max(0, this.invulnerable - dt);

      if (this.mountedTurret) {
        this._updateTurret(dt);
        this._updateHealth(dt);
        return;
      }

      this._updateMovement(dt);
      this._updateWeapons(dt);
      this._updateCamera(dt);
      this._updateHealth(dt);
      this._updateInteract();
      this._updateViewmodel(dt);
    }

    _updateMovement(dt) {
      const game = this.game;
      const keys = this.keys;
      const forward = (keys.has('w') ? 1 : 0) - (keys.has('s') ? 1 : 0);
      const strafe = (keys.has('d') ? 1 : 0) - (keys.has('a') ? 1 : 0);
      const sprint = keys.has('shift') && forward > 0;
      const speed = sprint ? SPRINT : WALK;
      const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);
      const fx = -sinY, fz = -cosY;
      const rx = cosY, rz = -sinY;
      let dirX = fx * forward + rx * strafe;
      let dirZ = fz * forward + rz * strafe;
      const dl = Math.hypot(dirX, dirZ);
      if (dl > 0.001) { dirX /= dl; dirZ /= dl; }

      const accel = this.onGround ? 14 : 3.2;
      this.velocity.x = damp(this.velocity.x, dirX * speed, accel, dt);
      this.velocity.z = damp(this.velocity.z, dirZ * speed, accel, dt);

      // jump
      if (keys.has(' ') && this.onGround) {
        this.vy = JUMP;
        this.onGround = false;
        if (this.game.audio) this.game.audio.jump();
        this.landDip = 0;
      }
      if (!this.onGround) {
        this.vy -= GRAVITY * dt;
        this.pos.y += this.vy * dt;
      }

      this.pos.x += this.velocity.x * dt;
      this.pos.z += this.velocity.z * dt;
      this._resolveCollisions();

      const ground = game.world.heightAt(this.pos.x, this.pos.z);
      if (this.pos.y <= ground + 0.001) {
        if (!this.onGround && this.vy < -5) {
          this.landDip = clamp(-this.vy * 0.012, 0, 0.12);
          if (this.game.audio) this.game.audio.land(-this.vy > 7);
          this.game.fx.dustBurst({ x: this.pos.x, y: ground, z: this.pos.z }, 3, 0.5);
        }
        this.pos.y = ground;
        this.vy = 0;
        this.onGround = true;
      } else {
        this.onGround = false;
      }
      const r = Math.hypot(this.pos.x, this.pos.z);
      if (r > 106) {
        this.pos.x = (this.pos.x / r) * 106;
        this.pos.z = (this.pos.z / r) * 106;
      }

      // mech body block
      const mech = game.mech;
      if (mech && !mech.overloaded) {
        const dx = this.pos.x - mech.pos.x, dz = this.pos.z - mech.pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 1.25 && Math.abs(this.pos.y - mech.pos.y) < 2) {
          this.pos.x = mech.pos.x + (dx / (d || 1)) * 1.25;
          this.pos.z = mech.pos.z + (dz / (d || 1)) * 1.25;
          if (d < 0.9) this.damage(8, mech.pos, RD.t('damage.crush'), 2);
        }
      }

      // footsteps / bob
      const hs = Math.hypot(this.velocity.x, this.velocity.z);
      if (this.onGround && hs > 0.6) {
        this.bobPhase += hs * dt * 1.7;
        this.stepDist += hs * dt;
        if (this.stepDist > (sprint ? 2.6 : 2.1)) {
          this.stepDist = 0;
          if (game.audio) game.audio.footstep(sprint ? 1.2 : 1);
        }
      }
      this.sprinting = sprint && hs > 3;
      if (game.hud) game.hud.setSprinting(this.sprinting);
    }

    _resolveCollisions() {
      const colliders = this.game.world.colliders;
      const feet = this.pos.y;
      const head = feet + 1.72;
      for (let pass = 0; pass < 2; pass++) {
        for (const c of colliders) {
          if (head < c.minY + 0.05 || feet + 0.25 > c.maxY) continue;
          const cx = clamp(this.pos.x, c.minX, c.maxX);
          const cz = clamp(this.pos.z, c.minZ, c.maxZ);
          const dx = this.pos.x - cx, dz = this.pos.z - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 < RADIUS * RADIUS) {
            if (d2 > 1e-6) {
              const d = Math.sqrt(d2);
              const push = (RADIUS - d) / d;
              this.pos.x += dx * push;
              this.pos.z += dz * push;
            } else {
              // inside the box: push out along the smallest axis
              const left = this.pos.x - c.minX, right = c.maxX - this.pos.x;
              const back = this.pos.z - c.minZ, front = c.maxZ - this.pos.z;
              const m = Math.min(left, right, back, front);
              if (m === left) this.pos.x = c.minX - RADIUS;
              else if (m === right) this.pos.x = c.maxX + RADIUS;
              else if (m === back) this.pos.z = c.minZ - RADIUS;
              else this.pos.z = c.maxZ + RADIUS;
            }
          }
        }
      }
    }

    _updateWeapons(dt) {
      const { def, slot } = this.getWeapon();
      if (this.reloading) {
        this.reloadT += dt;
        if (this.game.hud) this.game.hud.setReloadProgress(this.reloadT / this.reloadDur);
        if (this.reloadT >= this.reloadDur) this._finishReload();
      }
      if (this.mouseDown && def.auto && this.alive) this.tryFire();
      this.recoil = Math.max(0, this.recoil - dt * 6);
      this.recoilPitch = damp(this.recoilPitch, 0, 9, dt);
      this.recoilYaw = damp(this.recoilYaw, 0, 9, dt);
      this.spread = this._currentSpread(def);
    }

    _updateCamera(dt) {
      const speed = Math.hypot(this.velocity.x, this.velocity.z);
      const sf = clamp(speed / SPRINT, 0, 1);
      const bob = Math.sin(this.bobPhase * 2) * 0.022 * sf * (this.onGround ? 1 : 0);
      const bobX = Math.cos(this.bobPhase) * 0.016 * sf * (this.onGround ? 1 : 0);
      const eyeY = this.pos.y + EYE + bob - this.landDip;
      if (this.landDip > 0) this.landDip = damp(this.landDip, 0, 7, dt);

      this.camera.rotation.order = 'YXZ';
      this.camera.position.set(this.pos.x + bobX, eyeY, this.pos.z);
      this.camera.rotation.y = this.yaw + this.recoilYaw;
      this.camera.rotation.x = this.pitch + this.recoilPitch;
      const strafe = (this.keys.has('d') ? 1 : 0) - (this.keys.has('a') ? 1 : 0);
      const targetRoll = -strafe * 0.012 + Math.sin(this.bobPhase) * 0.006 * sf;
      this.roll = damp(this.roll, targetRoll, 6, dt);
      this.camera.rotation.z = this.roll;

      const { def } = this.getWeapon();
      let fov = 75;
      if (this.sprinting) fov = 82;
      if (this.aimDown) fov = def.scope ? 30 : 66;
      if (this.reloading) fov = 77;
      this.camera.fov = damp(this.camera.fov, fov, 9, dt);
      this.camera.updateProjectionMatrix();

      if (this.game.fx) this.game.fx.setCameraFov && this.game.fx.setCameraFov(this.camera.fov);
      if (this.game.hud) {
        this.game.hud.setSpeedLines(this.sprinting, this.aimDown);
      }
    }

    _updateViewmodel(dt) {
      const { def } = this.getWeapon();
      const vm = this.vmModels[def.id];
      if (!vm) return;
      const isAds = this.aimDown;
      const hide = isAds && def.scope;
      vm.holder.visible = !hide && this.alive && !this.mountedTurret;
      if (hide) return;
      const t = this.time;
      const speed = Math.hypot(this.velocity.x, this.velocity.z);
      const sf = clamp(speed / SPRINT, 0, 1);
      const bobX = Math.cos(this.bobPhase) * 0.012 * sf;
      const bobY = Math.abs(Math.sin(this.bobPhase)) * 0.012 * sf;
      let base = vm.base;
      let px = base.x + bobX + this.swayX;
      let py = base.y - bobY + this.swayY;
      let pz = base.z + this.recoil * 0.09;
      let rx = this.recoil * 0.14;
      let ry = this.swayX * 2;
      let rz = 0;
      if (this.reloading) {
        const p = clamp(this.reloadT / this.reloadDur, 0, 1);
        const s = Math.sin(p * Math.PI);
        py -= s * 0.16;
        rx += s * 0.55;
        rz += s * 0.3;
      }
      if (this.switchT > 0) {
        this.switchT -= dt;
        const s = Math.max(0, this.switchT / 0.28);
        py -= s * 0.22;
        rx += s * 0.4;
      }
      if (isAds) {
        const adsX = def.scope ? 0 : 0.02;
        px = damp(px, adsX, 12, dt);
        py = damp(py, def.scope ? -0.2 : -0.16, 12, dt);
        pz = damp(pz, -0.42, 12, dt);
        rx = damp(rx, 0, 12, dt);
      }
      vm.gun.position.set(px, py, pz);
      vm.gun.rotation.set(rx, ry, rz);
      if (vm.flash.material.opacity > 0) {
        vm.flash.material.opacity = Math.max(0, vm.flash.material.opacity - dt * 10);
      }
      vm.flash.material.opacity = Math.max(vm.flash.material.opacity, this.recoil > 0.75 ? 1 : 0);
      vm.flash.scale.setScalar(0.45 + Math.random() * 0.2);
    }

    _updateHealth(dt) {
      if (!this.alive) return;
      // No passive regeneration: health is restored only on redeployment.
      if (this.game.hud) this.game.hud.setVitals(this.hp, this.maxHp);
      if (this.game.audio) this.game.audio.setLowHealth(this.hp < 34 && this.alive);
    }

    _updateInteract() {
      const t = this._findInteractable();
      this.interactTarget = t;
      if (this.game.hud) {
        this.game.hud.setPrompt(t ? { key: 'E', text: t.label, sub: t.sub } : null);
      }
    }

    /* ---------------- damage / death ---------------- */
    damage(amount, point, label, knockback = 0) {
      if (!this.alive || this.invulnerable > 0) return;
      if (this.mountedTurret && this.mountedTurret.alive) {
        this.mountedTurret.damage(amount * 1.4);
        this.fxShake(0.25);
        if (this.game.audio) this.game.audio.playerHurt(0.6);
        if (this.game.hud) this.game.hud.damageFlash(0.35);
        if (!this.mountedTurret.alive) {
          this.exitTurret(true);
          this.hp = Math.max(1, this.hp - 25);
          if (this.game.hud) this.game.hud.toast(RD.t('turret.destroyed'), 'warn');
        }
        return;
      }
      this.hp -= amount;
      this.hitFlash = 0.25;
      if (knockback && point) {
        const dx = this.pos.x - point.x, dz = this.pos.z - point.z;
        const d = Math.hypot(dx, dz) || 1;
        this.velocity.x += (dx / d) * knockback;
        this.velocity.z += (dz / d) * knockback;
        this.vy = Math.max(this.vy, knockback * 0.22);
        this.onGround = false;
      }
      if (this.game.audio) this.game.audio.playerHurt(clamp(amount / 40, 0.4, 1.4));
      if (this.game.fx) this.game.fx.shake(clamp(amount / 90, 0.08, 0.45));
      if (this.game.hud) {
        this.game.hud.damageFlash(clamp(amount / 45, 0.15, 1));
        if (label) this.game.hud.damageSource(label);
      }
      if (this.hp <= 0) this.die();
    }

    fxShake(v) {
      if (this.game.fx) this.game.fx.shake(v);
    }

    die() {
      if (!this.alive) return;
      this.alive = false;
      this.dead = true;
      this.hp = 0;
      this.mouseDown = false;
      this.aimDown = false;
      this.reloading = false;
      this.exitTurret(true);
      this.vmRoot.visible = false;
      this.deathCamPos.copy(this.camera.position);
      this.deathCamYaw = this.yaw;
      this.deathCamPitch = this.pitch;
      this.deathCamRoll = this.roll;
      if (this.game.hud) {
        this.game.hud.setScope(false);
        this.game.hud.setPrompt(null);
        this.game.hud.onPlayerDeath();
      }
      if (this.game.audio) this.game.audio.death();
      if (this.game.fx) {
        this.game.fx.shake(0.8);
        this.game.fx.dustBurst({ x: this.pos.x, y: this.pos.y, z: this.pos.z }, 8, 1.2);
      }
      if (this.game.onPlayerDeath) this.game.onPlayerDeath();
    }

    respawnAt(x, z, yaw) {
      this.pos.set(x, this.game.world.heightAt(x, z), z);
      this.velocity.set(0, 0, 0);
      this.vy = 0;
      this.onGround = true;
      this.yaw = yaw !== undefined ? yaw : 0;
      this.pitch = 0;
      this.roll = 0;
      this.hp = this.maxHp;
      this.alive = true;
      this.dead = false;
      this.invulnerable = 2.0;
      this.mountedTurret = null;
      if (this.game.audio) this.game.audio.setLowHealth(false);
      this.mouseDown = false;
      this.aimDown = false;
      this.reloading = false;
      this.resetLoadout();
      this.vmRoot.visible = true;
      this.switchT = 0;
      this.deathCamPos.copy(this.pos);
      if (this.game.hud) {
        this.game.hud.setScope(false);
        this.game.hud.setPrompt(null);
        this.game.hud.setVitals(this.hp, this.maxHp, 0);
      }
      this._updateCamera(0.016);
    }

    getHUDState() {
      const { def, slot } = this.getWeapon();
      return {
        def, slot, slotIndex: this.slot, weapons: this.weapons,
        spread: this.spread, reloading: this.reloading,
        reloadProgress: this.reloading ? clamp(this.reloadT / this.reloadDur, 0, 1) : 0,
        mounted: this.mountedTurret, hp: this.hp, maxHp: this.maxHp,
        alive: this.alive, ammoMag: slot.mag, ammoReserve: slot.reserve,
      };
    }
  }

  RD.WEAPONS = WEAPONS;
  RD.buildGunModel = buildGunModel;
  RD.Player = Player;
})();
