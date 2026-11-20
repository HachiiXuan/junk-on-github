/* ============================================================
   RE-DEPLOY / mech.js
   The single humanoid war machine: detailed rig, procedural
   animation, target-agnostic combat AI and an extensible
   skill registry (RD.MECH_SKILLS).
   ============================================================ */
(function () {
  'use strict';
  const RD = (window.RD = window.RD || {});
  const U = RD.u;
  const T = THREE;
  const clamp = U.clamp, lerp = U.lerp, smoothstep = U.smoothstep, damp = U.damp;
  const V = {
    tmp: new T.Vector3(), tmp2: new T.Vector3(), tmp3: new T.Vector3(),
  };

  function facingYaw(dx, dz) {
    return Math.atan2(-dx, -dz);
  }

  /* ============================================================
     SKILL REGISTRY — add new skills here.
     Each entry: { id, name, code, cooldown, weight, initialCd, canUse,
                   start(mech, game), update(mech, dt, game), end(mech) }
     ============================================================ */
  const SKILLS = [
    {
      id: 'blink',
      name: 'Blink Dash',
      code: 'BLINK_DASH',
      cooldown: 8,
      initialCd: 4,
      weight: 1.0,
      canUse(mech) {
        const d = mech.distanceToTarget();
        return d > 6 && d < 34;
      },
      start(mech, game) {
        const tp = mech.getTargetPos();
        const a = Math.random() * Math.PI * 2;
        const dist = 5 + Math.random() * 8;
        const to = new T.Vector3(tp.x + Math.cos(a) * dist, 0, tp.z + Math.sin(a) * dist);
        mech.clampToField(to);
        to.y = game.world.heightAt(to.x, to.z);
        mech.action = { skill: 'blink', t: 0, dur: 0.62, to: to.clone(), teleported: false };
        mech.actionType = 'skill';
        mech.rs = 8;
        mech.velocity.set(0, 0, 0);
        if (game.audio) game.audio.servo(mech.pos, 1.6);
        if (game.fx) game.fx.ring({ x: mech.pos.x, y: mech.pos.y + 0.04, z: mech.pos.z }, 0.5, 4, 0xff5544, 0.4, 0.35);
      },
      update(mech, dt, game) {
        const a = mech.action;
        a.t += dt;
        if (!a.teleported && a.t >= 0.23) {
          a.teleported = true;
          if (game.fx) {
            game.fx.ring({ x: mech.pos.x, y: mech.pos.y + 0.05, z: mech.pos.z }, 0.5, 5, 0xff4a58, 0.45, 0.55);
            for (let i = 0; i < 26; i++) {
              const ang = Math.random() * Math.PI * 2;
              game.fx.additive.spawn({
                pos: { x: mech.pos.x + Math.cos(ang) * 0.5, y: mech.pos.y + Math.random() * 2, z: mech.pos.z + Math.sin(ang) * 0.5 },
                vel: { x: Math.cos(ang) * 9, y: Math.random() * 3, z: Math.sin(ang) * 9 },
                life: 0.3 + Math.random() * 0.3,
                size0: 0.4, size1: 0.02, color0: 0xff5544, color1: 0x661010,
                alpha0: 0.9, alpha1: 0, grav: 0, drag: 2,
              });
            }
          }
          mech.pos.x = a.to.x;
          mech.pos.z = a.to.z;
          mech.pos.y = game.world.heightAt(a.to.x, a.to.z);
          mech.airborne = false;
          if (game.audio) game.audio.blink(mech.pos);
          if (game.fx) {
            game.fx.ring({ x: mech.pos.x, y: mech.pos.y + 0.05, z: mech.pos.z }, 0.4, 6, 0xff5a48, 0.5, 0.7);
            game.fx.dustBurst({ x: mech.pos.x, y: mech.pos.y, z: mech.pos.z }, 14, 2);
            game.fx.shake(0.16);
          }
          mech.faceTargetInstant();
        }
        if (a.t >= a.dur) mech.endSkill();
      },
    },
    {
      id: 'leap',
      name: 'Leap Jump',
      code: 'LEAP_JUMP',
      cooldown: 7,
      initialCd: 3,
      weight: 0.9,
      canUse(mech) { return mech.distanceToTarget() > 7; },
      start(mech, game) {
        const a = Math.random() * Math.PI * 2;
        const dist = 8 + Math.random() * 10;
        const to = { x: mech.pos.x + Math.cos(a) * dist, z: mech.pos.z + Math.sin(a) * dist };
        mech.clampToField(to);
        mech.action = {
          skill: 'leap', t: 0, dur: 1.0, to,
          vy: 10.5, groundY: game.world.heightAt(to.x, to.z),
        };
        mech.actionType = 'skill';
        mech.airborne = true;
        mech.velocity.set((to.x - mech.pos.x) / 0.9, 0, (to.z - mech.pos.z) / 0.9);
        if (game.audio) game.audio.leap(mech.pos);
        if (game.fx) game.fx.dustBurst({ x: mech.pos.x, y: mech.pos.y, z: mech.pos.z }, 12, 1.5);
      },
      update(mech, dt, game) {
        const a = mech.action;
        a.t += dt;
        mech.pos.x += mech.velocity.x * dt;
        mech.pos.z += mech.velocity.z * dt;
        mech.pos.y += a.vy * dt;
        a.vy -= 26 * dt;
        const ground = game.world.heightAt(mech.pos.x, mech.pos.z);
        if (mech.pos.y <= ground && a.t > 0.3) {
          mech.pos.y = ground;
          mech.airborne = false;
          game.applyRadialDamage(mech.pos, 3.6, 42, { source: 'mech', knockback: 8, label: RD.t('damage.leap') });
          if (game.audio) game.audio.land(true);
          if (game.fx) {
            game.fx.dustBurst({ x: mech.pos.x, y: ground, z: mech.pos.z }, 18, 2.5);
            game.fx.shake(0.22);
          }
          mech.endSkill();
        }
      },
    },
    {
      id: 'slam',
      name: 'Sky Slam',
      code: 'SKY_SLAM',
      cooldown: 10,
      initialCd: 5,
      weight: 1.0,
      canUse(mech) { return mech.distanceToTarget() < 30; },
      start(mech, game) {
        const tp = mech.getTargetPos();
        const aAng = Math.random() * Math.PI * 2;
        const r = Math.random() * 4;
        const to = { x: tp.x + Math.cos(aAng) * r, z: tp.z + Math.sin(aAng) * r };
        mech.clampToField(to);
        mech.action = {
          skill: 'slam', t: 0, phase: 0, to,
          startX: mech.pos.x, startZ: mech.pos.z,
          startGround: game.world.heightAt(mech.pos.x, mech.pos.z),
          destGround: game.world.heightAt(to.x, to.z),
          height: 15,
        };
        mech.actionType = 'skill';
        mech.airborne = true;
        mech.velocity.set(0, 0, 0);
        if (game.audio) game.audio.leap(mech.pos);
      },
      update(mech, dt, game) {
        const a = mech.action;
        a.t += dt;
        if (a.t < 0.62) {
          const p = U.easeOutCubic(a.t / 0.62);
          mech.pos.y = a.startGround + p * a.height;
          mech.pos.x = lerp(a.startX, a.to.x, p * 0.55);
          mech.pos.z = lerp(a.startZ, a.to.z, p * 0.55);
          mech.airborne = true;
        } else if (a.t < 0.9) {
          mech.pos.y = a.startGround + a.height + Math.sin((a.t - 0.62) * 12) * 0.25;
          mech.pos.x = lerp(a.startX, a.to.x, 0.55);
          mech.pos.z = lerp(a.startZ, a.to.z, 0.55);
        } else if (a.t < 1.2) {
          const p = U.easeInCubic((a.t - 0.9) / 0.3);
          mech.pos.x = lerp(a.startX + (a.to.x - a.startX) * 0.55, a.to.x, p);
          mech.pos.z = lerp(a.startZ + (a.to.z - a.startZ) * 0.55, a.to.z, p);
          mech.pos.y = a.destGround + a.height * (1 - p);
        } else if (!a.impacted) {
          a.impacted = true;
          mech.pos.x = a.to.x;
          mech.pos.z = a.to.z;
          mech.pos.y = a.destGround;
          mech.airborne = false;
          game.applyRadialDamage(mech.pos, 9.0, 118, { source: 'mech', knockback: 12, label: RD.t('damage.slam') });
          if (game.fx) {
            game.fx.explosion({ x: mech.pos.x, y: mech.pos.y + 0.4, z: mech.pos.z }, 1.5, { silent: true });
            game.fx.ring({ x: mech.pos.x, y: mech.pos.y + 0.06, z: mech.pos.z }, 1, 9, 0xff7040, 0.65, 0.9);
            game.fx.dustBurst({ x: mech.pos.x, y: mech.pos.y, z: mech.pos.z }, 30, 4);
            game.fx.shake(0.85);
          }
          if (game.audio) game.audio.slam(mech.pos, 1.4);
        }
        if (a.t >= 1.5) mech.endSkill();
      },
    },
    {
      id: 'charge',
      name: 'Impact Rush',
      code: 'IMPACT_RUSH',
      cooldown: 9,
      initialCd: 4,
      weight: 0.9,
      canUse(mech) {
        const d = mech.distanceToTarget();
        return d > 7 && d < 42;
      },
      start(mech, game) {
        const tp = mech.getTargetPos();
        const dx = tp.x - mech.pos.x, dz = tp.z - mech.pos.z;
        const len = Math.hypot(dx, dz) || 1;
        mech.action = {
          skill: 'charge', t: 0, dur: 1.35, dirX: dx / len, dirZ: dz / len,
          hitSet: new Set(), impacted: false,
        };
        mech.actionType = 'skill';
        mech.velocity.set(0, 0, 0);
        mech.yaw = facingYaw(dx, dz);
        if (game.audio) {
          game.audio.servo(mech.pos, 1.4);
          game.audio.mechMelee(mech.pos);
        }
        if (game.fx) {
          game.fx.sparkBurst(new T.Vector3(mech.pos.x, mech.pos.y + 1.2, mech.pos.z), 12, 6, 0xff6040, 0.1);
        }
      },
      update(mech, dt, game) {
        const a = mech.action;
        a.t += dt;
        if (a.t > 0.45 && a.t < 1.22) {
          const speed = 31;
          mech.pos.x += a.dirX * speed * dt;
          mech.pos.z += a.dirZ * speed * dt;
          mech.pos.y = game.world.heightAt(mech.pos.x, mech.pos.z);
          mech.clampToField(mech.pos);
          // trail
          if (Math.random() < 0.9 && game.fx) {
            game.fx.additive.spawn({
              pos: { x: mech.pos.x + (Math.random() - 0.5), y: mech.pos.y + 0.5 + Math.random() * 1.5, z: mech.pos.z + (Math.random() - 0.5) },
              vel: { x: -a.dirX * 5, y: 0.4, z: -a.dirZ * 5 },
              life: 0.4, size0: 0.3, size1: 0.02, color0: 0xff8a50, color1: 0x401010,
              alpha0: 0.6, alpha1: 0, grav: 0, drag: 1.5,
            });
          }
          if (game.fx && Math.random() < 0.5) game.fx.dustBurst({ x: mech.pos.x, y: mech.pos.y, z: mech.pos.z }, 2, 1.2);
          // contact damage
          const targets = game.getCombatTargets();
          for (const t of targets) {
            const key = t.kind + (t.obj.id !== undefined ? t.obj.id : 'x');
            if (a.hitSet.has(key)) continue;
            const d = Math.hypot(t.pos.x - mech.pos.x, t.pos.z - mech.pos.z);
            if (d < 2.0) {
              a.hitSet.add(key);
              game.applyDamageToTarget(t, 165, mech.pos, { knockback: 18, label: RD.t('damage.charge') });
              if (game.fx) {
                game.fx.sparkBurst(t.pos, 12, 8, 0xff7040, 0.12);
                game.fx.shake(0.35);
              }
            }
          }
          if (!a.impacted && a.t > 0.65) {
            a.impacted = true;
            if (game.fx) game.fx.shake(0.18);
          }
        }
        if (a.t >= a.dur) {
          if (game.fx) game.fx.dustBurst({ x: mech.pos.x, y: mech.pos.y, z: mech.pos.z }, 12, 2);
          mech.endSkill();
        }
      },
    },
    {
      id: 'shockwave',
      name: 'Overcharge Pulse',
      code: 'OVERCHARGE_PULSE',
      cooldown: 14,
      initialCd: 7,
      weight: 0.85,
      canUse(mech) { return mech.distanceToTarget() < 24; },
      start(mech, game) {
        mech.action = {
          skill: 'shockwave', t: 0, dur: 5.85, released: false, pulseTimer: 0,
        };
        mech.actionType = 'skill';
        mech.state = 'charged';
        mech.velocity.set(0, 0, 0);
        if (game.audio) game.audio.chargeStart();
      },
      update(mech, dt, game) {
        const a = mech.action;
        a.t += dt;
        if (a.t < 5) {
          a.pulseTimer -= dt;
          if (a.pulseTimer <= 0) {
            a.pulseTimer = 0.55;
            if (game.fx) {
              game.fx.ring({ x: mech.pos.x, y: mech.pos.y + 0.04, z: mech.pos.z }, 5.2, 1.2, 0xff4433, 0.55, 0.5);
              for (let i = 0; i < 6; i++) {
                const ang = Math.random() * Math.PI * 2;
                const r = 3 + Math.random() * 3;
                game.fx.additive.spawn({
                  pos: { x: mech.pos.x + Math.cos(ang) * r, y: mech.pos.y + 0.2 + Math.random() * 2.2, z: mech.pos.z + Math.sin(ang) * r },
                  vel: { x: -Math.cos(ang) * 4, y: 0.4, z: -Math.sin(ang) * 4 },
                  life: 0.55, size0: 0.16, size1: 0.02, color0: 0xff5a44, color1: 0x400000,
                  alpha0: 0.8, alpha1: 0, grav: 0, drag: 0.5,
                });
              }
              game.fx.shake(0.03);
            }
          }
        } else if (!a.released) {
          a.released = true;
          if (game.audio) {
            game.audio.chargeStop();
            game.audio.shockwave(mech.pos);
          }
          if (game.fx) game.fx.shockwave({ x: mech.pos.x, y: mech.pos.y, z: mech.pos.z }, 20);
          game.applyRadialDamage(mech.pos, 22, 105, { source: 'mech', knockback: 24, label: RD.t('damage.shockwave') });
          mech.state = 'skill';
        }
        if (a.t >= a.dur) mech.endSkill();
      },
      end(mech) {
        if (mech.game.audio) mech.game.audio.chargeStop();
      },
    },
    {
      id: 'laser',
      name: 'Prism Laser',
      code: 'PRISM_LANCE',
      cooldown: 24,
      initialCd: 8,
      weight: 0.72,
      canUse(mech) {
        return mech.game.getCombatTargets().length > 0;
      },
      start(mech) {
        mech.startLaserSkill();
      },
      update(mech, dt) {
        mech.updateLaserSkill(dt);
      },
      end(mech) {
        mech.endLaserSkill();
      },
    },
    {
      id: 'missiles',
      name: 'Missile Storm',
      code: 'MISSILE_STORM',
      cooldown: 28,
      initialCd: 10,
      weight: 0.72,
      canUse(mech) {
        return mech.game.getCombatTargets().length > 0;
      },
      start(mech) {
        mech.startMissileSkill();
      },
      update(mech, dt) {
        mech.updateMissileSkill(dt);
      },
      end(mech) {
        mech.endMissileSkill();
      },
    },
  ];

  const PART_ALIAS = {
    '胸部': 'chest', '头部': 'head', '骨盆': 'pelvis',
    '左臂': 'armL', '右臂': 'armR', '左腿': 'legL', '右腿': 'legR',
    chest: 'chest', head: 'head', pelvis: 'pelvis',
    armL: 'armL', armR: 'armR', legL: 'legL', legR: 'legR',
  };

  for (const skill of SKILLS) {
    Object.defineProperty(skill, 'name', {
      get() { return RD.t('skill.' + skill.id); },
      configurable: true,
    });
  }

  /* ============================================================
     MECH
     ============================================================ */
  class Mech {
    constructor(game) {
      this.game = game;
      this.scene = game.scene;
      this.world = game.world;
      this.root = new T.Group();
      this.root.name = 'warform';
      this.scene.add(this.root);
      this.pos = new T.Vector3(30, 0, -35);
      this.velocity = new T.Vector3();
      this.yaw = 0;
      this.target = null;
      this.targetPoint = new T.Vector3();
      this.maxHp = 12000;
      this.hp = this.maxHp;
      this.state = 'spawn';
      this.stateLabel = RD.t('debug.state.spawn');
      this.stateTimer = 0;
      this.time = 0;
      this.walkPhase = 0;
      this.stepAcc = 0;
      this.radius = 0.6;
      this.airborne = false;
      this.vy = 0;
      this.overloaded = false;
      this.overloadTimer = 0;
      this.spawnGrace = 1.6;
      this.activeSkill = null;
      this.skillId = '';
      this.skillName = '';
      this.action = null;
      this.actionType = 'idle';
      this.skillCd = {};
      this.damageSmokeTimer = 0;
      this.retargetTimer = 0;
      this.nextSkillTime = 0;
      this.orbitRange = 12;
      this.orbitAngle = Math.random() * Math.PI * 2;
      this.orbitDir = Math.random() < 0.5 ? 1 : -1;
      this.meleeCd = 0;
      this.rangedCd = 0;
      this.suppressCd = 0.8;
      this.lureUntil = 0;
      this.lureTarget = null;
      this.bladeExt = 0;
      this.recoil = 0;
      this.swingT = 0;
      this.attackCount = 0;
      this.dead = false;
      this.hitParts = [];
      this.lastDamagePart = '';
      this.laserGroup = null;
      this.laserScorch = null;
      this.missiles = [];
      this.missilePodSprites = [];
      this.thrusterTimer = 0;
      this.mats = this._makeMaterials();
      this._build();
      SKILLS.forEach((s) => { this.skillCd[s.id] = s.initialCd || 4; });
      this.nextSkillTime = 3;
    }

    /* ---------------- materials ---------------- */
    _makeMaterials() {
      const tex = U.metalTexture(98, '#1a1d22', 2);
      return {
        bone: new T.MeshStandardMaterial({ color: 0xb3aa9a, roughness: 0.52, metalness: 0.28 }),
        boneDark: new T.MeshStandardMaterial({ color: 0x7f776b, roughness: 0.58, metalness: 0.4 }),
        dark: new T.MeshStandardMaterial({ map: tex, color: 0x40454d, roughness: 0.44, metalness: 0.88 }),
        darker: new T.MeshStandardMaterial({ map: tex, color: 0x22262c, roughness: 0.4, metalness: 0.92 }),
        joint: new T.MeshStandardMaterial({ color: 0x121417, roughness: 0.5, metalness: 0.85 }),
        gold: new T.MeshStandardMaterial({ color: 0x9a7745, roughness: 0.36, metalness: 0.92 }),
        glow: new T.MeshStandardMaterial({ color: 0x1a0203, emissive: 0xff2f3c, emissiveIntensity: 3.2, roughness: 0.3, metalness: 0.2 }),
        glowDim: new T.MeshStandardMaterial({ color: 0x100203, emissive: 0xa01822, emissiveIntensity: 2.0, roughness: 0.4 }),
        core: new T.MeshStandardMaterial({ color: 0x1b0502, emissive: 0xff5a1e, emissiveIntensity: 3.4, roughness: 0.25 }),
        blade: new T.MeshStandardMaterial({ color: 0xc8d2d8, roughness: 0.16, metalness: 0.96 }),
        bladeGlow: new T.MeshStandardMaterial({ color: 0x3a0608, emissive: 0xff4048, emissiveIntensity: 4.0, roughness: 0.3 }),
        cable: new T.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.8, metalness: 0.2 }),
        hazard: new T.MeshStandardMaterial({ map: U.hazardTexture(8), roughness: 0.65, metalness: 0.35 }),
        flame: new T.MeshBasicMaterial({ color: 0xff8a3c, transparent: true, opacity: 0.75, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false }),
        arc: new T.MeshBasicMaterial({ color: 0xff5a50, transparent: true, opacity: 0, side: T.DoubleSide, blending: T.AdditiveBlending, depthWrite: false, toneMapped: false }),
      };
    }

    /* ---------------- model ---------------- */
    _build() {
      const M = this.mats;
      const root = this.root;
      const unit = this.world.unitGeo;

      const box = (parent, mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => {
        const m = new T.Mesh(unit.box, mat);
        m.scale.set(w, h, d); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
        m.castShadow = true; m.receiveShadow = true;
        parent.add(m);
        return m;
      };
      const bev = (parent, mat, w, h, d, x, y, z, r = 0.02, rx = 0, ry = 0, rz = 0) => {
        const m = new T.Mesh(U.bevelBoxGeometry(w, h, d, r, 1), mat);
        m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
        m.castShadow = true; m.receiveShadow = true;
        parent.add(m);
        return m;
      };
      const cyl = (parent, mat, rt, rb, h, seg, x, y, z, rx = 0, ry = 0, rz = 0) => {
        const geo = new T.CylinderGeometry(rt, rb, h, seg);
        const m = new T.Mesh(geo, mat);
        m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
        m.castShadow = true;
        parent.add(m);
        return m;
      };
      const sphere = (parent, mat, r, x, y, z) => {
        const m = new T.Mesh(unit.sphere, mat);
        m.scale.setScalar(r); m.position.set(x, y, z);
        m.castShadow = true;
        parent.add(m);
        return m;
      };

      /* ------- pelvis ------- */
      const pelvis = new T.Group();
      pelvis.position.y = 1.0;
      root.add(pelvis);
      this.rig = { pelvis };
      const pelvisCore = bev(pelvis, M.darker, 0.36, 0.24, 0.28, 0, 0.0, 0, 0.035);
      bev(pelvis, M.bone, 0.17, 0.2, 0.26, -0.17, 0.01, 0, 0.02);
      bev(pelvis, M.bone, 0.17, 0.2, 0.26, 0.17, 0.01, 0, 0.02);
      bev(pelvis, M.dark, 0.16, 0.21, 0.13, 0, 0.04, -0.12, 0.02, -0.15);
      box(pelvis, M.glow, 0.05, 0.12, 0.02, 0, 0.02, -0.155);
      box(pelvis, M.dark, 0.12, 0.16, 0.16, -0.22, 0.06, 0.04, 0, 0, 0.1);
      box(pelvis, M.dark, 0.12, 0.16, 0.16, 0.22, 0.06, 0.04, 0, 0, -0.1);
      // hip cables
      cyl(pelvis, M.cable, 0.018, 0.018, 0.28, 5, -0.22, -0.12, 0.12, 0.4, 0, 0.2);
      cyl(pelvis, M.cable, 0.018, 0.018, 0.28, 5, 0.22, -0.12, 0.12, 0.4, 0, -0.2);

      /* ------- legs ------- */
      const legs = [];
      [-1, 1].forEach((side) => {
        const hip = new T.Group();
        hip.position.set(side * 0.175, -0.03, 0);
        pelvis.add(hip);
        sphere(pelvis, M.joint, 0.1, side * 0.175, -0.03, 0);
        const thigh = cyl(hip, M.dark, 0.085, 0.075, 0.4, 8, 0, -0.21, 0);
        box(hip, M.bone, 0.15, 0.25, 0.12, side * 0.03, -0.2, -0.08, 0.06);
        box(hip, M.darker, 0.13, 0.16, 0.1, side * 0.02, -0.3, 0.08, -0.1);
        box(hip, M.dark, 0.08, 0.3, 0.08, side * 0.11, -0.2, 0.02);
        // hydraulic pistons
        cyl(hip, M.gold, 0.018, 0.018, 0.27, 6, side * 0.1, -0.23, 0.09, 0.14, 0, 0);
        cyl(hip, M.joint, 0.026, 0.026, 0.1, 6, side * 0.1, -0.34, 0.09, 0.14, 0, 0);
        box(hip, M.glowDim, 0.035, 0.14, 0.02, side * 0.055, -0.23, -0.145);

        const knee = new T.Group();
        knee.position.y = -0.42;
        hip.add(knee);
        sphere(knee, M.joint, 0.095, 0, 0, 0);
        cyl(knee, M.dark, 0.07, 0.062, 0.4, 8, 0, -0.21, 0);
        bev(knee, M.bone, 0.17, 0.26, 0.15, 0, -0.13, -0.06, 0.02);
        bev(knee, M.boneDark, 0.14, 0.18, 0.12, 0, -0.04, -0.13, 0.02, 0.15);
        // knee guard spike
        const spike = new T.Mesh(unit.cone, M.gold);
        spike.scale.set(0.035, 0.15, 0.035);
        spike.position.set(0, 0.03, -0.2);
        spike.rotation.x = -Math.PI / 2;
        knee.add(spike);
        box(knee, M.glow, 0.08, 0.025, 0.02, 0, -0.02, -0.16);
        // calf thrusters
        cyl(knee, M.darker, 0.05, 0.06, 0.18, 8, 0, -0.27, 0.14);
        const calfGlow = new T.Mesh(unit.cyl, M.glowDim);
        calfGlow.scale.set(0.045, 0.03, 0.045);
        calfGlow.position.set(0, -0.36, 0.14);
        knee.add(calfGlow);
        box(knee, M.hazard, 0.1, 0.12, 0.02, 0, -0.2, -0.15);

        const ankle = new T.Group();
        ankle.position.y = -0.42;
        knee.add(ankle);
        sphere(ankle, M.joint, 0.075, 0, 0, 0);
        const foot = bev(ankle, M.dark, 0.24, 0.11, 0.38, 0, -0.04, -0.08, 0.02);
        bev(ankle, M.bone, 0.2, 0.06, 0.16, 0, 0.03, -0.2, 0.02);
        box(ankle, M.darker, 0.05, 0.05, 0.18, -0.1, -0.04, -0.27);
        box(ankle, M.darker, 0.05, 0.05, 0.18, 0.1, -0.04, -0.27);
        box(ankle, M.darker, 0.05, 0.05, 0.18, 0, -0.04, -0.29);
        const heel = new T.Mesh(unit.cone, M.gold);
        heel.scale.set(0.05, 0.18, 0.05);
        heel.position.set(0, 0.02, 0.18);
        heel.rotation.x = Math.PI / 2;
        ankle.add(heel);

        legs.push({ hip, knee, ankle, foot, side });
      });
      this.rig.legL = legs[0];
      this.rig.legR = legs[1];

      /* ------- torso ------- */
      const torso = new T.Group();
      torso.position.y = 0.12;
      pelvis.add(torso);
      this.rig.torso = torso;
      cyl(torso, M.darker, 0.15, 0.17, 0.2, 8, 0, 0.07, 0);
      box(torso, M.bone, 0.13, 0.14, 0.1, -0.14, 0.08, 0.06, 0.1);
      box(torso, M.bone, 0.13, 0.14, 0.1, 0.14, 0.08, 0.06, 0.1);
      box(torso, M.glowDim, 0.1, 0.06, 0.02, 0, 0.06, -0.14);

      const chest = new T.Group();
      chest.position.y = 0.3;
      torso.add(chest);
      this.rig.chest = chest;

      // chest core
      bev(chest, M.darker, 0.44, 0.32, 0.3, 0, 0.01, 0, 0.04);
      bev(chest, M.bone, 0.23, 0.27, 0.15, -0.13, 0.06, -0.11, 0.035, 0.08, 0.1, -0.06);
      bev(chest, M.bone, 0.23, 0.27, 0.15, 0.13, 0.06, -0.11, 0.035, 0.08, -0.1, 0.06);
      bev(chest, M.boneDark, 0.3, 0.1, 0.12, 0, 0.21, -0.08, 0.02, -0.1);
      box(chest, M.glow, 0.06, 0.16, 0.02, 0, 0.02, -0.16);
      box(chest, M.glow, 0.14, 0.02, 0.02, 0, -0.06, -0.16);
      // vents
      for (let i = 0; i < 3; i++) {
        box(chest, M.glowDim, 0.02, 0.04, 0.09, -0.215, 0.08 - i * 0.05, -0.03, 0, 0, 0.1);
        box(chest, M.glowDim, 0.02, 0.04, 0.09, 0.215, 0.08 - i * 0.05, -0.03, 0, 0, -0.1);
      }
      // collar
      cyl(chest, M.darker, 0.12, 0.14, 0.08, 10, 0, 0.27, 0);
      cyl(chest, M.gold, 0.125, 0.125, 0.025, 10, 0, 0.305, 0);
      // chest decal
      const decalCanvas = document.createElement('canvas');
      decalCanvas.width = 128; decalCanvas.height = 128;
      const dc = decalCanvas.getContext('2d');
      dc.clearRect(0, 0, 128, 128);
      dc.fillStyle = 'rgba(220,215,200,.85)';
      dc.font = 'bold 66px Consolas, monospace';
      dc.fillText('07', 22, 88);
      dc.fillStyle = 'rgba(255,60,70,.8)';
      dc.fillRect(18, 100, 88, 4);
      const decalTex = U.canvasTexture(decalCanvas, { srgb: true });
      const decalMat = new T.MeshStandardMaterial({ map: decalTex, transparent: true, roughness: 0.8, metalness: 0.1, depthWrite: false });
      const decal = new T.Mesh(new T.PlaneGeometry(0.115, 0.115), decalMat);
      decal.position.set(-0.09, 0.09, -0.19);
      chest.add(decal);

      // shoulder sockets + pauldrons
      [-1, 1].forEach((side) => {
        sphere(chest, M.joint, 0.105, side * 0.3, 0.16, 0);
      });

      /* ------- head ------- */
      const head = new T.Group();
      head.position.set(0, 0.33, 0);
      chest.add(head);
      this.rig.head = head;
      cyl(head, M.joint, 0.065, 0.075, 0.1, 8, 0, -0.02, 0);
      bev(head, M.darker, 0.23, 0.2, 0.24, 0, 0.08, 0, 0.035);
      bev(head, M.bone, 0.19, 0.15, 0.09, 0, 0.075, -0.13, 0.025, -0.12);
      box(head, M.glow, 0.15, 0.026, 0.02, 0, 0.095, -0.18);
      box(head, M.darker, 0.17, 0.06, 0.06, 0, 0.02, -0.15, 0.1);
      // jaw grille
      for (let i = 0; i < 4; i++) {
        box(head, M.glowDim, 0.025, 0.04, 0.02, -0.06 + i * 0.04, 0.0, -0.17);
      }
      // side sensors
      cyl(head, M.gold, 0.026, 0.026, 0.06, 8, -0.13, 0.08, -0.02, 0, 0, Math.PI / 2);
      cyl(head, M.gold, 0.026, 0.026, 0.06, 8, 0.13, 0.08, -0.02, 0, 0, Math.PI / 2);
      sphere(head, M.glow, 0.018, -0.17, 0.08, -0.02);
      sphere(head, M.glow, 0.018, 0.17, 0.08, -0.02);
      // antenna
      const ant = cyl(head, M.dark, 0.008, 0.012, 0.4, 5, 0.1, 0.27, 0.04, 0.18, 0, 0.1);
      sphere(head, M.glow, 0.02, 0.135, 0.47, 0.07);
      // rear cables
      for (let i = 0; i < 3; i++) {
        const cb = cyl(head, M.cable, 0.012, 0.012, 0.28, 5, -0.05 + i * 0.05, 0.12, 0.16, 0.7, 0, 0);
      }

      /* ------- arms ------- */
      const arms = [];
      [-1, 1].forEach((side) => {
        const shoulder = new T.Group();
        shoulder.position.set(side * 0.3, 0.16, 0);
        shoulder.rotation.z = side * 0.1;
        chest.add(shoulder);

        // pauldron (3 layers)
        bev(shoulder, M.dark, 0.22, 0.18, 0.26, side * 0.03, 0.03, 0, 0.03);
        bev(shoulder, M.bone, 0.2, 0.13, 0.24, side * 0.05, 0.1, -0.01, 0.03, 0, 0, side * 0.12);
        bev(shoulder, M.boneDark, 0.16, 0.08, 0.2, side * 0.07, 0.16, -0.02, 0.02);
        const pSpike = new T.Mesh(unit.cone, M.gold);
        pSpike.scale.set(0.03, 0.13, 0.03);
        pSpike.position.set(side * 0.14, 0.19, 0.03);
        pSpike.rotation.z = side * -0.35;
        shoulder.add(pSpike);
        box(shoulder, M.hazard, 0.1, 0.08, 0.02, side * 0.06, 0.01, -0.14);

        cyl(shoulder, M.dark, 0.075, 0.07, 0.3, 8, 0, -0.17, 0);
        bev(shoulder, M.bone, 0.13, 0.2, 0.13, side * 0.02, -0.16, -0.05, 0.02);
        cyl(shoulder, M.gold, 0.02, 0.02, 0.22, 6, side * 0.1, -0.18, 0.03, 0.08);

        const elbow = new T.Group();
        elbow.position.y = -0.33;
        shoulder.add(elbow);
        sphere(elbow, M.joint, 0.085, 0, 0, 0);
        cyl(elbow, M.dark, 0.065, 0.06, 0.3, 8, 0, -0.16, 0);
        bev(elbow, M.bone, 0.13, 0.22, 0.14, 0, -0.16, -0.04, 0.02);
        box(elbow, M.glowDim, 0.02, 0.12, 0.02, side * 0.07, -0.16, -0.1);
        // joint ring
        cyl(elbow, M.gold, 0.09, 0.09, 0.035, 12, 0, 0, 0, 0, 0, Math.PI / 2);

        const wrist = new T.Group();
        wrist.position.y = -0.32;
        elbow.add(wrist);
        sphere(wrist, M.joint, 0.065, 0, 0, 0);

        if (side === 1) {
          // RIGHT: arm cannon
          bev(wrist, M.darker, 0.19, 0.22, 0.22, 0, -0.1, -0.03, 0.03);
          bev(wrist, M.boneDark, 0.15, 0.2, 0.16, 0, -0.03, 0.02, 0.02);
          // twin barrels along -Y
          cyl(wrist, M.dark, 0.033, 0.033, 0.32, 8, -0.045, -0.3, -0.06);
          cyl(wrist, M.dark, 0.033, 0.033, 0.32, 8, 0.045, -0.3, -0.06);
          cyl(wrist, M.gold, 0.04, 0.04, 0.04, 8, -0.045, -0.45, -0.06);
          cyl(wrist, M.gold, 0.04, 0.04, 0.04, 8, 0.045, -0.45, -0.06);
          box(wrist, M.glow, 0.12, 0.02, 0.02, 0, -0.2, -0.15);
          // hand / grip
          bev(wrist, M.dark, 0.12, 0.1, 0.12, 0, -0.17, 0.09, 0.02);
          box(wrist, M.joint, 0.05, 0.12, 0.05, -0.06, -0.22, 0.12);
          this.cannonMuzzle = new T.Object3D();
          this.cannonMuzzle.position.set(0, -0.48, -0.06);
          wrist.add(this.cannonMuzzle);
          this.cannonGlow = sphere(wrist, M.glow, 0.06, 0, -0.47, -0.06);
        } else {
          // LEFT: claw + blade
          bev(wrist, M.boneDark, 0.15, 0.18, 0.15, 0, -0.06, 0, 0.02);
          bev(wrist, M.dark, 0.09, 0.07, 0.16, 0, -0.15, -0.03, 0.015);
          // 3 fingers
          for (let f = 0; f < 3; f++) {
            const fx = -0.05 + f * 0.05;
            box(wrist, M.joint, 0.025, 0.13, 0.03, fx, -0.22, -0.06, 0.15 + f * 0.08);
            box(wrist, M.dark, 0.02, 0.08, 0.02, fx, -0.3, -0.09, 0.3);
          }
          box(wrist, M.gold, 0.03, 0.07, 0.03, 0, -0.18, 0.07);
          // blade housing
          const housing = bev(wrist, M.darker, 0.1, 0.34, 0.12, -0.11, -0.1, 0.02, 0.02);
          const bladeGroup = new T.Group();
          bladeGroup.position.set(-0.11, -0.24, 0.02);
          wrist.add(bladeGroup);
          const blade = new T.Mesh(new T.BoxGeometry(0.055, 0.85, 0.018), M.blade);
          blade.position.y = -0.38;
          blade.castShadow = true;
          bladeGroup.add(blade);
          const bladeEdge = new T.Mesh(new T.BoxGeometry(0.012, 0.85, 0.026), M.bladeGlow);
          bladeEdge.position.set(0.03, -0.38, 0);
          bladeGroup.add(bladeEdge);
          bladeGroup.scale.y = 0.25;
          this.bladeGroup = bladeGroup;
          this.blade = blade;
          this.bladeEdge = bladeEdge;
          const tip = new T.Mesh(unit.cone, M.blade);
          tip.scale.set(0.028, 0.1, 0.009);
          tip.position.y = -0.84;
          bladeGroup.add(tip);
          // energy edge glow sprite
          const bg = U.makeSprite(U.glowTexture(64), 0xff4048, 0.0);
          bg.scale.set(0.35, 0.9, 1);
          bg.position.y = -0.4;
          bladeGroup.add(bg);
          this.bladeGlowSprite = bg;
        }
        arms.push({ shoulder, elbow, wrist, side });
      });
      this.rig.armL = arms[0];
      this.rig.armR = arms[1];

      /* ------- backpack ------- */
      const pack = new T.Group();
      pack.position.set(0, 0.03, 0.2);
      chest.add(pack);
      this.rig.pack = pack;
      bev(pack, M.darker, 0.34, 0.36, 0.16, 0, 0, 0.05, 0.03);
      bev(pack, M.boneDark, 0.28, 0.3, 0.06, 0, 0.01, 0.14, 0.02);
      cyl(pack, M.gold, 0.1, 0.1, 0.03, 12, 0, 0.12, 0.17, Math.PI / 2);
      const core = cyl(pack, M.core, 0.07, 0.07, 0.02, 12, 0, 0.12, 0.19, Math.PI / 2);
      this.backpackCore = core;
      // thruster nozzles
      this.jetFlames = [];
      [-1, 1].forEach((side) => {
        cyl(pack, M.dark, 0.045, 0.06, 0.16, 8, side * 0.14, -0.18, 0.06, 0.25);
        const flame = new T.Mesh(unit.cone, M.flame);
        flame.scale.set(0.05, 0.35, 0.05);
        flame.position.set(side * 0.14, -0.36, 0.12);
        flame.rotation.x = Math.PI;
        flame.visible = false;
        pack.add(flame);
        this.jetFlames.push(flame);
        // calf-style vents
        box(pack, M.glowDim, 0.02, 0.1, 0.03, side * 0.18, 0.0, 0.1);
      });
      // backpack cables to shoulders
      cyl(chest, M.cable, 0.017, 0.017, 0.28, 5, -0.2, 0.19, 0.14, -0.5, 0, 0.3);
      cyl(chest, M.cable, 0.017, 0.017, 0.28, 5, 0.2, 0.19, 0.14, -0.5, 0, -0.3);

      // right-shoulder suppression autocannon
      box(chest, M.darker, 0.16, 0.15, 0.3, 0.33, 0.24, -0.04, 0, 0, -0.15);
      box(chest, M.boneDark, 0.1, 0.08, 0.22, 0.35, 0.29, -0.1, 0, 0, -0.15);
      const shoulderBarrel = new T.Mesh(unit.cyl, M.dark);
      shoulderBarrel.position.set(0.33, 0.22, -0.34);
      shoulderBarrel.rotation.x = Math.PI / 2;
      shoulderBarrel.scale.set(0.035, 0.42, 0.035);
      shoulderBarrel.castShadow = true;
      chest.add(shoulderBarrel);
      const shoulderMuzzle = new T.Object3D();
      shoulderMuzzle.position.set(0.33, 0.22, -0.57);
      chest.add(shoulderMuzzle);
      this.shoulderMuzzle = shoulderMuzzle;
      this.suppressCd = 0.8;

      // shoulder missile pods (used by the Missile Storm skill)
      this.missilePodMat = new T.MeshStandardMaterial({
        color: 0x24262a, roughness: 0.45, metalness: 0.75,
        emissive: 0x2a0a04, emissiveIntensity: 0.6,
      });
      for (const side of [-1, 1]) {
        box(chest, M.dark, 0.2, 0.16, 0.3, side * 0.27, 0.1, 0.23, 0, 0, side * 0.12);
        box(chest, this.missilePodMat, 0.17, 0.1, 0.22, side * 0.27, 0.17, 0.19, 0, 0, side * 0.12);
        for (let row = 0; row < 2; row++) {
          for (let col = 0; col < 2; col++) {
            cyl(
              chest, M.dark, 0.026, 0.026, 0.08, 6,
              side * 0.27 + (col - 0.5) * 0.065,
              0.12 + row * 0.055,
              0.08,
              Math.PI / 2, 0, 0
            );
          }
        }
        const podGlow = U.makeSprite(U.glowTexture(64), 0xff7a3a, 0.0);
        podGlow.position.set(side * 0.27, 0.17, 0.04);
        podGlow.scale.setScalar(0.9);
        chest.add(podGlow);
        this.missilePodSprites.push(podGlow);
      }

      // energy aura for hover skills
      this.aura = U.makeSprite(U.glowTexture(128), 0xff4a22, 0);
      this.aura.position.set(0, 1.2, 0);
      this.aura.scale.setScalar(4.4);
      this.root.add(this.aura);

      this.hoverRings = [];
      for (let i = 0; i < 3; i++) {
        const ring = new T.Mesh(
          new T.TorusGeometry(1.35 + i * 0.22, 0.016, 5, 48),
          new T.MeshBasicMaterial({
            color: i === 1 ? 0xffb060 : 0xff3a18,
            transparent: true, opacity: 0.45 - i * 0.08,
            blending: T.AdditiveBlending, depthWrite: false, toneMapped: false,
          })
        );
        ring.position.y = 1.0 + i * 0.08;
        ring.rotation.x = -Math.PI / 2 + i * 0.35;
        ring.rotation.z = i * 0.8;
        ring.visible = false;
        this.root.add(ring);
        this.hoverRings.push(ring);
      }

      this.chestGlow = U.makeSprite(U.glowTexture(64), 0xff4a20, 0.16);
      this.chestGlow.position.set(0, 0.02, -0.2);
      this.chestGlow.scale.setScalar(0.85);
      if (chest) chest.add(this.chestGlow);

      /* ------- melee arc ------- */
      const arcMat = M.arc.clone();
      const arc = new T.Mesh(new T.RingGeometry(1.1, 3.3, 40, 1, Math.PI / 2 - 0.95, 1.9), arcMat);
      arc.rotation.x = -Math.PI / 2;
      arc.position.y = 1.05;
      arc.visible = false;
      root.add(arc);
      this.swingArc = arc;

      /* ------- hit anchors ------- */
      const anchor = (parent, x, y, z, r, part, mul) => {
        const o = new T.Object3D();
        o.position.set(x, y, z);
        parent.add(o);
        this.hitParts.push({ node: o, radius: r, part, mul });
      };
      anchor(chest, 0, 0.05, -0.02, 0.34, 'chest', 1.0);
      anchor(head, 0, 0.08, 0, 0.2, 'head', 1.8);
      anchor(pelvis, 0, 0.02, 0, 0.27, 'pelvis', 0.8);
      anchor(this.rig.armL.elbow, 0, -0.16, 0, 0.16, 'armL', 0.55);
      anchor(this.rig.armR.elbow, 0, -0.16, 0, 0.16, 'armR', 0.55);
      anchor(this.rig.legL.knee, 0, -0.15, 0, 0.17, 'legL', 0.65);
      anchor(this.rig.legR.knee, 0, -0.15, 0, 0.17, 'legR', 0.65);

      this.root.traverse((o) => {
        if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
      });
      // warm internal light that keeps the warform readable in shadow
      const rim = new T.PointLight(0xffc09a, 0.3, 3.0, 2);
      rim.position.set(0, 1.55, -0.15);
      root.add(rim);
      this.rimLight = rim;
      this.rig.pelvisBaseY = 1.0;
    }

    /* ---------------- reset / spawn ---------------- */
    reset(spawn) {
      const s = spawn || this.world.getMechSpawn(30);
      this.pos.set(s.x, this.world.heightAt(s.x, s.z), s.z);
      this.velocity.set(0, 0, 0);
      this.hp = this.maxHp;
      this.overloaded = false;
      this.dead = false;
      this.target = null;
      this.state = 'spawn';
      this.stateLabel = RD.t('debug.state.spawn');
      this.stateTimer = 1.5;
      this.spawnGrace = 1.8;
      this.airborne = false;
      this.activeSkill = null;
      this.skillId = '';
      this.skillName = '';
      this.action = null;
      this.actionType = 'idle';
      this.charging = false;
      this.lureUntil = 0;
      this.clearSkillEffects();
      this.orbitAngle = Math.random() * Math.PI * 2;
      this.orbitRange = 8 + Math.random() * 8;
      this.retargetTimer = 0;
      this.nextSkillTime = this.time + 2 + Math.random() * 1.5;
      this.suppressCd = 0.8;
      SKILLS.forEach((s2) => { this.skillCd[s2.id] = (s2.initialCd || 4) + Math.random() * 1.5; });
      this.root.visible = true;
      this.root.position.copy(this.pos);
      this.root.rotation.set(0, this.yaw, 0);
      if (this.bladeGroup) this.bladeGroup.scale.y = 0.25;
      this.bladeExt = 0;
      if (this.game.audio) this.game.audio.mechStep(this.pos, 1.5);
      if (this.game.fx) {
        this.game.fx.ring({ x: s.x, y: this.pos.y + 0.05, z: s.z }, 1, 7, 0xff4a40, 0.7, 0.5);
        this.game.fx.dustBurst({ x: s.x, y: this.pos.y, z: s.z }, 22, 3);
      }
    }

    /* ---------------- target helpers ---------------- */
    getTargetPos() {
      const t = this.target;
      this.targetPoint.set(0, 0, 0);
      if (!t) return this.targetPoint;
      if (t.kind === 'player') {
        const p = this.game.player;
        this.targetPoint.set(p.pos.x, p.pos.y + 0.95, p.pos.z);
      } else if (t.kind === 'soldier') {
        const s = t.obj;
        this.targetPoint.set(s.pos.x, s.pos.y + 1.0, s.pos.z);
      } else if (t.kind === 'battery') {
        const b = this.game.world.battery;
        this.targetPoint.set(b.pos.x, b.pos.y + 1.4, b.pos.z);
      }
      return this.targetPoint;
    }

    distanceToTarget() {
      const p = this.getTargetPos();
      return Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
    }

    isTargetAlive(t) {
      if (!t) return false;
      if (t.kind === 'player') return this.game.player.alive;
      if (t.kind === 'soldier') return t.obj.alive;
      if (t.kind === 'battery') return this.game.mission && this.game.mission.state === 'active';
      return false;
    }

    chooseTarget() {
      const list = this.game.getCombatTargets();
      if (!list.length) { this.target = null; return; }
      const missionLure = this.lureUntil > this.time;
      const candidates = list.slice();
      let chosen = null;
      if (missionLure) {
        const battery = candidates.find((c) => c.kind === 'battery');
        if (battery && Math.random() < 0.82) chosen = battery;
      }
      if (!chosen) {
        // Equal treatment for every soldier on the field (including the player).
        chosen = U.weightedPick(candidates, (c) => {
          const d = Math.hypot(c.pos.x - this.pos.x, c.pos.z - this.pos.z);
          let w = 1 / Math.pow(d + 9, 1.05);
          if (c.kind === 'battery' && missionLure) w *= 2.5;
          w *= 0.7 + Math.random() * 0.6;
          return w;
        });
      }
      this.target = chosen;
      this.orbitAngle = Math.random() * Math.PI * 2;
      this.orbitDir = Math.random() < 0.5 ? 1 : -1;
      this.orbitRange = chosen.kind === 'battery' ? 6 : 7 + Math.random() * 9;
      if (this.target.kind === 'player' || this.target.kind === 'soldier') this.orbitRange = Math.max(4.5, this.orbitRange);
    }

    faceTargetInstant() {
      const tp = this.getTargetPos();
      this.yaw = facingYaw(tp.x - this.pos.x, tp.z - this.pos.z);
    }

    /* ---------------- skills ---------------- */
    setLure(duration) {
      this.lureUntil = this.time + duration;
    }

    trySkill() {
      const available = SKILLS.filter((s) => (this.skillCd[s.id] || 0) <= 0 && (!s.canUse || s.canUse(this)));
      if (!available.length) return false;
      const def = U.weightedPick(available, (s) => s.weight);
      this.startSkill(def);
      return true;
    }

    startSkill(def) {
      if (this.overloaded || this.activeSkill) return;
      this.activeSkill = def;
      this.skillId = def.id;
      this.skillName = def.name;
      this.state = 'skill';
      this.stateLabel = RD.t('debug.state.skill', { skill: def.name });
      this.skillCd[def.id] = def.cooldown;
      this.actionType = 'skill';
      this.action = { skill: def.id, t: 0, dur: 1, to: this.pos.clone(), teleported: false };
      this.charging = false;
      if (def.start) def.start(this, this.game);
    }

    endSkill() {
      if (this.activeSkill && this.activeSkill.end) this.activeSkill.end(this, this.game);
      this.activeSkill = null;
      this.skillId = '';
      this.skillName = '';
      this.action = null;
      this.actionType = 'idle';
      this.charging = false;
      this.airborne = false;
      this.velocity.multiplyScalar(0.2);
      if (this.state !== 'overload') this.state = 'engage';
      this.nextSkillTime = this.time + 1.2 + Math.random() * 1.6;
      this.retargetTimer = 0;
    }

    /* ---------------- combat ---------------- */
    startMelee() {
      this.state = 'melee';
      this.stateLabel = RD.t('debug.state.melee');
      this.actionType = 'melee';
      const hits = 4 + ((Math.random() * 3) | 0); // 4–6-hit continuous combo
      this.action = {
        t: 0, dur: 0.34 + hits * 0.285, hits, done: 0,
        nextHit: 0.2, swing: 1,
      };
      this.meleeCd = 1.2;
      this.velocity.multiplyScalar(0.25);
      this.bladeExt = 1;
      this.faceTargetInstant();
      if (this.game.audio) this.game.audio.mechMelee(this.pos);
      if (this.game.fx) {
        this.game.fx.ring({ x: this.pos.x, y: this.pos.y + 0.05, z: this.pos.z }, 0.5, 3.2, 0xff4a32, 0.35, 0.35);
      }
    }

    meleeStrike() {
      const fwdX = -Math.sin(this.yaw), fwdZ = -Math.cos(this.yaw);
      const targets = this.game.getCombatTargets();
      let hitAny = false;
      for (const t of targets) {
        const dx = t.pos.x - this.pos.x, dz = t.pos.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 5.2) continue;
        const dot = (dx * fwdX + dz * fwdZ) / (d || 1);
        if (dot < 0.05) continue;
        hitAny = true;
        const dmg = t.kind === 'player' ? 30 : t.kind === 'battery' ? 68 : 58;
        this.game.applyDamageToTarget(t, dmg, this.pos, { knockback: 0, label: RD.t('damage.blade') });
      }
      // visual arc
      const arc = this.swingArc;
      if (arc) {
        arc.visible = true;
        arc.material.opacity = 0.9;
        arc.scale.setScalar(1);
        this.swingT = 0.22;
      }
      if (this.game.fx) {
        const c = new T.Vector3(this.pos.x + fwdX * 1.8, this.pos.y + 1.1, this.pos.z + fwdZ * 1.8);
        this.game.fx.sparkBurst(c, hitAny ? 15 : 8, 9, 0xff5a4a, 0.1);
        this.game.fx.shake(hitAny ? 0.28 : 0.13);
        if (hitAny) {
          this.game.fx.ring({ x: c.x, y: Math.max(this.pos.y + 0.1, c.y - 0.9), z: c.z }, 0.25, 2.4, 0xff5a3a, 0.45, 0.3);
          this.game.fx.lightFlash(c, 0xff5a30, 80, 0.16, 10);
        }
      }
      if (this.game.audio) this.game.audio.mechMelee(this.pos);
    }

    startRanged() {
      this.state = 'ranged';
      this.stateLabel = RD.t('debug.state.ranged');
      this.actionType = 'ranged';
      this.action = {
        t: 0, dur: 5.0, fireTimer: 0.04,
        // A fixed forward firing arc; the mech never sprays a full circle.
        arcYaw: this.yaw, arcHalfAngle: Math.PI * 0.28,
        fireTarget: null, fireTargetKey: '',
        strafeTimer: 0, strafeAngle: Math.random() * Math.PI * 2,
        moveTimer: 0,
      };
      const candidates = this._rangedTargetList();
      let base = null;
      if (this.target && (this.target.kind === 'player' || this.target.kind === 'soldier')) {
        base = candidates.find((t) => this._rangedKey(t) === this._rangedKey(this.target)) || null;
      }
      if (!base && candidates.length) {
        let best = Infinity;
        for (const t of candidates) {
          const d = Math.hypot(t.pos.x - this.pos.x, t.pos.z - this.pos.z);
          if (d < best) { best = d; base = t; }
        }
      }
      if (base) {
        this.action.arcYaw = facingYaw(base.pos.x - this.pos.x, base.pos.z - this.pos.z);
        this.action.fireTarget = base;
        this.action.fireTargetKey = this._rangedKey(base);
        this.target = base;
        this.faceTargetInstant();
      }
      this.rangedCd = 6.4 + Math.random() * 0.6;
      this.recoil = 0;
      if (this.game.audio) this.game.audio.mechRanged(this.pos);
    }

    _rangedKey(t) {
      if (!t) return '';
      return t.kind + ':' + (t.obj && t.obj.id !== undefined ? t.obj.id : 'player');
    }

    _rangedTargetList() {
      return this.game.getCombatTargets().filter((t) =>
        (t.kind === 'player' || t.kind === 'soldier') &&
        t.obj && t.obj.alive !== false
      );
    }

    _rangedTargetAllowed(a, t) {
      if (!a || !t) return false;
      const dx = t.pos.x - this.pos.x, dz = t.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 1.5 || d > 58) return false;
      if (!this.hasLineOfSight(t.pos)) return false;
      const ang = facingYaw(dx, dz);
      return Math.abs(U.angleDiff(a.arcYaw, ang)) <= a.arcHalfAngle;
    }

    _pickRangedTarget(a, previousKey = '') {
      const candidates = this._rangedTargetList();
      let best = null;
      let bestScore = Infinity;
      for (const t of candidates) {
        if (!this._rangedTargetAllowed(a, t)) continue;
        const key = this._rangedKey(t);
        if (key === previousKey) continue;
        const dx = t.pos.x - this.pos.x, dz = t.pos.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        const ang = facingYaw(dx, dz);
        // Prefer a nearby target close to the current sight line; still inside the arc.
        const score = Math.abs(U.angleDiff(this.yaw, ang)) * 2.2 + d * 0.025;
        if (score < bestScore) { bestScore = score; best = t; }
      }
      return best;
    }

    fireBoltAt(tpIn, damage = 30, directTarget = null) {
      if (!this.game.fx) return;
      const muzzle = this.cannonMuzzle.getWorldPosition(new T.Vector3());
      const tp = tpIn.clone();
      tp.x += (Math.random() - 0.5) * 0.35;
      tp.y += (Math.random() - 0.5) * 0.3;
      tp.z += (Math.random() - 0.5) * 0.35;
      const dir = tp.clone().sub(muzzle).normalize();
      // high-velocity direct rounds, not slow energy bolts
      this.game.fx.fireProjectile({
        pos: muzzle, dir, speed: 245, damage: directTarget ? 0 : damage, owner: 'mech', type: 'bullet',
        radius: 0.055, color: 0xffd0a0, splash: 0,
      });
      this.game.fx.tracer(muzzle, tp, 0xffe0b0, 0.18, 0.05);
      this.game.fx.muzzle(muzzle, 0xffb070, 0.55);
      this.game.fx.shellCasing(muzzle, {
        x: (Math.random() - 0.5) * 3, y: 2 + Math.random() * 2, z: (Math.random() - 0.5) * 3,
      });
      if (directTarget) {
        // Ranged skill rounds are aimed hits; the projectile is the visible streak.
        this.game.applyDamageToTarget(directTarget, damage, tp, { label: RD.t('damage.mechFire') });
        this.game.fx.sparkBurst(tp, 4, 6, 0xffd0a0, 0.06);
      }
      this.recoil = 1;
      if (this.game.audio && Math.random() < 0.55) this.game.audio.shot('mech', this.pos);
      const d = this.game.camera.position.distanceTo(this.pos);
      if (d < 25) this.game.fx.shake(0.045);
    }

    fireBolt() {
      this.fireBoltAt(this.getTargetPos(), 22);
    }

    _updateSuppression(dt) {
      if (this.overloaded || this.state === 'spawn') return;
      this.suppressCd -= dt;
      if (this.suppressCd > 0) return;
      const targets = this.game.getCombatTargets();
      if (!targets.length) { this.suppressCd = 0.3; return; }
      const order = targets.slice();
      for (let i = order.length - 1; i > 0; i--) {
        const j = (Math.random() * (i + 1)) | 0;
        [order[i], order[j]] = [order[j], order[i]];
      }
      let target = null;
      let tp = null;
      for (const t of order) {
        const dx = t.pos.x - this.pos.x, dz = t.pos.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 62) continue;
        // Shoulder autocannon is also forward-facing, not a 360° turret.
        if (Math.abs(U.angleDiff(facingYaw(dx, dz), this.yaw)) > Math.PI * 0.28) continue;
        if (!this.hasLineOfSight(t.pos)) continue;
        target = t; tp = t.pos; break;
      }
      if (!target) { this.suppressCd = 0.35; return; }
      const muzzle = this.shoulderMuzzle.getWorldPosition(new T.Vector3());
      const aim = tp.clone();
      aim.x += (Math.random() - 0.5) * 0.4;
      aim.y += (Math.random() - 0.5) * 0.3;
      aim.z += (Math.random() - 0.5) * 0.4;
      const dir = aim.sub(muzzle).normalize();
      this.game.fx.fireProjectile({
        pos: muzzle, dir, speed: 260, damage: 20, owner: 'mech', type: 'bullet',
        radius: 0.05, color: 0xffc080, splash: 0,
      });
      this.game.fx.tracer(muzzle, tp, 0xffd0a0, 0.16, 0.045);
      this.game.fx.muzzle(muzzle, 0xffb070, 0.4);
      if (this.game.audio && Math.random() < 0.45) this.game.audio.shot('mech', this.pos);
      this.suppressCd = 0.42 + Math.random() * 0.42;
    }

    /* ---------------- hover skills: prism laser ---------------- */
    startLaserSkill() {
      this.clearSkillEffects();
      const ground = this.world.heightAt(this.pos.x, this.pos.z);
      this.action = {
        skill: 'laser', t: 0, rise: 0.7, beamStart: 0.42, beamEnd: 10.25,
        landStart: 10.4, dur: 11.15, ground, height: 13.5,
        beamPoint: new T.Vector3(this.pos.x, this.pos.y + 1.4, this.pos.z - 2),
        target: null, targetTimer: 0, tick: 0, fxTimer: 0, audioTimer: 0,
      };
      this.actionType = 'skill';
      this.state = 'skill';
      this.airborne = true;
      this.vy = 0;
      this.velocity.set(0, 0, 0);
      this.pos.y = ground;
      this._buildLaser();
      if (this.game.audio) this.game.audio.laserStart(this.pos);
      if (this.game.fx) {
        this.game.fx.ring({ x: this.pos.x, y: ground + 0.05, z: this.pos.z }, 0.8, 7, 0xff4a20, 0.7, 0.6);
        this.game.fx.dustBurst({ x: this.pos.x, y: ground, z: this.pos.z }, 26, 3.2);
        this.game.fx.shake(0.35);
        this.game.fx.lightFlash(this.pos, 0xff4a20, 220, 0.5, 26);
      }
    }

    updateLaserSkill(dt) {
      const a = this.action;
      if (!a) return;
      a.t += dt;
      if (a.t < a.rise) {
        this.pos.y = a.ground + a.height * U.easeOutCubic(a.t / a.rise);
      } else if (a.t < a.landStart) {
        this.pos.y = a.ground + a.height + Math.sin((a.t - a.rise) * 2.2) * 0.35;
      } else {
        const p = clamp((a.t - a.landStart) / (a.dur - a.landStart), 0, 1);
        this.pos.y = a.ground + a.height * (1 - U.easeInCubic(p));
      }
      if (a.t > a.beamStart && a.t < a.beamEnd) this._updateLaserBeam(dt);
      else this._setLaserVisible(false);
      if (a.t >= a.dur) {
        this.pos.y = a.ground;
        this.airborne = false;
        this.endSkill();
      }
    }

    _buildLaser() {
      this._removeLaser();
      const group = new T.Group();
      group.visible = false;
      const coreMat = new T.MeshBasicMaterial({
        color: 0xff5a28, transparent: true, opacity: 1,
        blending: T.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      const glowMat = new T.MeshBasicMaterial({
        color: 0xff2a10, transparent: true, opacity: 0.24,
        blending: T.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      const core = new T.Mesh(new T.CylinderGeometry(0.075, 0.075, 1, 7, 1, true), coreMat);
      const glow = new T.Mesh(new T.CylinderGeometry(0.52, 0.52, 1, 7, 1, true), glowMat);
      core.frustumCulled = false; glow.frustumCulled = false;
      group.add(core); group.add(glow);
      const origin = U.makeSprite(U.glowTexture(64), 0xff8a50, 0.85);
      origin.scale.setScalar(2.1);
      group.add(origin);
      const impact = U.makeSprite(U.glowTexture(128), 0xffb070, 1);
      impact.scale.setScalar(3.8);
      group.add(impact);
      this.scene.add(group);
      this.laserGroup = group;
      this.laserCore = core;
      this.laserGlow = glow;
      this.laserOrigin = origin;
      this.laserImpact = impact;

      const scorch = new T.Mesh(
        new T.RingGeometry(1.4, 2.4, 28),
        new T.MeshBasicMaterial({
          color: 0xff3a18, transparent: true, opacity: 0.35,
          blending: T.AdditiveBlending, depthWrite: false,
          side: T.DoubleSide, toneMapped: false,
        })
      );
      scorch.rotation.x = -Math.PI / 2;
      scorch.visible = false;
      this.scene.add(scorch);
      this.laserScorch = scorch;
    }

    _removeLaser() {
      if (this.laserGroup) {
        this.laserGroup.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) o.material.dispose();
        });
        if (this.laserGroup.parent) this.laserGroup.parent.remove(this.laserGroup);
        this.laserGroup = null;
      }
      if (this.laserScorch) {
        if (this.laserScorch.geometry) this.laserScorch.geometry.dispose();
        if (this.laserScorch.material) this.laserScorch.material.dispose();
        if (this.laserScorch.parent) this.laserScorch.parent.remove(this.laserScorch);
        this.laserScorch = null;
      }
      this.laserCore = null; this.laserGlow = null;
      this.laserOrigin = null; this.laserImpact = null;
    }

    _setLaserVisible(v) {
      if (this.laserGroup) this.laserGroup.visible = !!v;
      if (this.laserScorch) this.laserScorch.visible = !!v;
    }

    _updateLaserBeam(dt) {
      if (!this.laserGroup || !this.action) return;
      const g = this.game;
      const a = this.action;
      a.targetTimer -= dt;
      if (!a.target || !this.isTargetAlive(a.target) || a.targetTimer <= 0) {
        const targets = g.getCombatTargets().filter((t) => t.kind === 'player' || t.kind === 'soldier');
        if (targets.length) {
          a.target = targets[(Math.random() * targets.length) | 0];
          a.targetTimer = 0.34 + Math.random() * 0.3;
        } else {
          a.target = null;
        }
      }
      const desired = a.target
        ? new T.Vector3(a.target.pos.x, a.target.pos.y + 0.25, a.target.pos.z)
        : new T.Vector3(this.pos.x, this.pos.y + 2, this.pos.z - 20);
      const delta = desired.clone().sub(a.beamPoint);
      const dist = delta.length();
      if (dist > 0.01) a.beamPoint.addScaledVector(delta.normalize(), Math.min(dist, 115 * dt));

      const origin = new T.Vector3(
        this.pos.x - Math.sin(this.yaw) * 0.38,
        this.pos.y + 1.35,
        this.pos.z - Math.cos(this.yaw) * 0.38
      );
      const beam = a.beamPoint.clone().sub(origin);
      const len = Math.max(0.4, beam.length());
      const dir = beam.clone().normalize();
      const up = new T.Vector3(0, 1, 0);
      this.laserGroup.position.copy(origin);
      this.laserGroup.visible = true;
      for (const [mesh, radiusScale] of [[this.laserCore, 1], [this.laserGlow, 1]]) {
        if (!mesh) continue;
        mesh.quaternion.setFromUnitVectors(up, dir);
        mesh.position.copy(dir).multiplyScalar(len * 0.5);
        mesh.scale.set(radiusScale, len, radiusScale);
      }
      this.laserCore.material.opacity = 0.82 + Math.sin(this.time * 36) * 0.12;
      this.laserGlow.material.opacity = 0.26 + Math.sin(this.time * 24) * 0.08;
      this.laserImpact.position.copy(beam);
      this.laserImpact.scale.setScalar(3.2 + Math.sin(this.time * 30) * 0.7);
      this.laserOrigin.scale.setScalar(1.8 + Math.sin(this.time * 40) * 0.25);
      if (this.laserScorch) {
        this.laserScorch.visible = true;
        const gy = this.world.heightAt(a.beamPoint.x, a.beamPoint.z);
        this.laserScorch.position.set(a.beamPoint.x, gy + 0.07, a.beamPoint.z);
        this.laserScorch.scale.setScalar(0.8 + Math.sin(this.time * 17) * 0.12);
        this.laserScorch.material.opacity = 0.26 + Math.sin(this.time * 20) * 0.08;
      }

      a.tick -= dt;
      if (a.tick <= 0) {
        a.tick = 0.085;
        for (const t of g.getCombatTargets()) {
          if (t.kind === 'battery') continue;
          if (t.pos.distanceToSquared(a.beamPoint) < 3.4) {
            g.applyDamageToTarget(t, 14, a.beamPoint, {
              knockback: 2, label: RD.t('damage.laser'),
            });
          }
        }
      }
      a.fxTimer -= dt;
      if (a.fxTimer <= 0) {
        a.fxTimer = 0.09;
        if (g.fx) {
          g.fx.sparkBurst(a.beamPoint, 5, 6, 0xff8a50, 0.08);
          g.fx.shake(0.025);
          if (Math.random() < 0.35) {
            g.fx.lightFlash(a.beamPoint, 0xff5a28, 110, 0.18, 14);
          }
          if (Math.random() < 0.16) {
            g.fx.ring({ x: a.beamPoint.x, y: this.world.heightAt(a.beamPoint.x, a.beamPoint.z) + 0.06, z: a.beamPoint.z }, 0.3, 2.6, 0xff6a30, 0.4, 0.35);
          }
        }
        a.audioTimer -= dt;
        if (a.audioTimer <= 0) {
          a.audioTimer = 0.18;
          if (g.audio) g.audio.laserImpact(a.beamPoint);
        }
      }
    }

    endLaserSkill() {
      this._setLaserVisible(false);
      this._removeLaser();
      if (this.game.audio) this.game.audio.laserStop();
      if (this.game.fx) {
        const gy = this.world.heightAt(this.pos.x, this.pos.z);
        this.game.fx.dustBurst({ x: this.pos.x, y: gy, z: this.pos.z }, 18, 2.4);
        this.game.fx.ring({ x: this.pos.x, y: gy + 0.05, z: this.pos.z }, 0.5, 5, 0xff5a30, 0.5, 0.5);
      }
    }

    /* ---------------- hover skills: missile storm ---------------- */
    startMissileSkill() {
      this.clearSkillEffects();
      const ground = this.world.heightAt(this.pos.x, this.pos.z);
      this.action = {
        skill: 'missiles', t: 0, rise: 0.62, fireStart: 0.62, fireEnd: 5.62,
        landStart: 5.86, dur: 6.7, ground, height: 14,
        fired: 0, fireTimer: 0.04, burstTotal: 30, targetPool: [],
      };
      this.actionType = 'skill';
      this.state = 'skill';
      this.airborne = true;
      this.vy = 0;
      this.velocity.set(0, 0, 0);
      this.pos.y = ground;
      this.missiles = [];
      if (this.game.audio) this.game.audio.missileStorm(this.pos);
      if (this.game.fx) {
        this.game.fx.ring({ x: this.pos.x, y: ground + 0.05, z: this.pos.z }, 0.8, 7, 0xff7a30, 0.7, 0.6);
        this.game.fx.dustBurst({ x: this.pos.x, y: ground, z: this.pos.z }, 30, 3.6);
        this.game.fx.shake(0.4);
        this.game.fx.lightFlash(this.pos, 0xff6a30, 240, 0.5, 30);
      }
    }

    updateMissileSkill(dt) {
      const a = this.action;
      if (!a) return;
      a.t += dt;
      if (a.t < a.rise) {
        this.pos.y = a.ground + a.height * U.easeOutCubic(a.t / a.rise);
      } else if (a.t < a.landStart) {
        this.pos.y = a.ground + a.height + Math.sin((a.t - a.rise) * 2.4) * 0.3;
      } else {
        const p = clamp((a.t - a.landStart) / (a.dur - a.landStart), 0, 1);
        this.pos.y = a.ground + a.height * (1 - U.easeInCubic(p));
      }

      if (a.t >= a.fireStart && a.t <= a.fireEnd && a.fired < a.burstTotal) {
        a.fireTimer -= dt;
        while (a.fireTimer <= 0 && a.fired < a.burstTotal) {
          this._launchMissile(a);
          a.fired++;
          a.fireTimer += 5 / a.burstTotal;
        }
      }
      this._updateMissiles(dt);
      for (const sp of this.missilePodSprites) {
        if (sp) sp.material.opacity = a.t < a.dur ? 0.55 + Math.sin(this.time * 18) * 0.2 : 0;
      }
      if (a.t >= a.dur) {
        this.pos.y = a.ground;
        this.airborne = false;
        this.endSkill();
      }
    }

    _launchMissile(a) {
      const g = this.game;
      const liveTargets = g.getCombatTargets().filter((t) => t.kind === 'player' || t.kind === 'soldier');
      if (!liveTargets.length) return;
      const target = liveTargets[(Math.random() * liveTargets.length) | 0];
      const side = (a.fired % 2 === 0) ? -1 : 1;
      const origin = new T.Vector3(
        this.pos.x + side * 0.34 - Math.sin(this.yaw) * 0.05,
        this.pos.y + 1.28,
        this.pos.z + 0.12 - Math.cos(this.yaw) * 0.05
      );
      const tp = target ? target.pos.clone() : origin.clone().add(new T.Vector3(0, 0, -10));
      const group = new T.Group();
      const bodyMat = new T.MeshBasicMaterial({ color: 0xffc090, toneMapped: false });
      const body = new T.Mesh(new T.CylinderGeometry(0.045, 0.065, 0.42, 6), bodyMat);
      group.add(body);
      const glow = U.makeSprite(U.glowTexture(64), 0xff9a50, 0.95);
      glow.scale.setScalar(3.3);
      group.add(glow);
      group.position.copy(origin);
      this.scene.add(group);
      const dir = tp.clone().sub(origin).normalize();
      const m = {
        group, body, pos: origin.clone(), vel: dir.multiplyScalar(16).add(new T.Vector3(0, 9, 0)),
        target, targetPos: tp.clone(), life: 0, trailTimer: 0, smokeTimer: 0, dead: false,
      };
      this.missiles.push(m);
      if (g.audio) g.audio.missileLaunch(origin);
      if (g.fx) {
        g.fx.muzzle(origin, 0xffb070, 0.45);
        g.fx.sparkBurst(origin, 5, 5, 0xffb070, 0.05);
      }
    }

    _updateMissiles(dt) {
      const g = this.game;
      const up = new T.Vector3(0, 1, 0);
      for (const m of this.missiles) {
        if (m.dead) continue;
        m.life += dt;
        if (m.target && this.isTargetAlive(m.target)) m.targetPos.copy(m.target.pos);
        const toTarget = m.targetPos.clone().sub(m.pos);
        const dist = toTarget.length();
        if (dist < 2.3 || m.life > 4.4) {
          this._explodeMissile(m);
          continue;
        }
        const speed = 54 + Math.min(26, m.life * 7);
        const desired = toTarget.normalize().multiplyScalar(speed);
        m.vel.lerp(desired, Math.min(0.22, dt * 5.2));
        m.pos.addScaledVector(m.vel, dt);
        const ground = this.world.heightAt(m.pos.x, m.pos.z);
        if (m.pos.y <= ground + 0.35) {
          m.pos.y = ground + 0.25;
          this._explodeMissile(m);
          continue;
        }
        m.group.position.copy(m.pos);
        const v = m.vel.clone().normalize();
        m.body.quaternion.setFromUnitVectors(up, v);
        m.trailTimer -= dt;
        if (m.trailTimer <= 0) {
          m.trailTimer = 0.035;
          if (g.fx) {
            g.fx.additive.spawn({
              pos: { x: m.pos.x, y: m.pos.y, z: m.pos.z }, vel: { x: (Math.random() - 0.5) * 1.2, y: 1.5, z: (Math.random() - 0.5) * 1.2 },
              life: 0.28 + Math.random() * 0.18, size0: 0.32, size1: 0.02,
              color0: 0xffa060, color1: 0x401000, alpha0: 0.8, alpha1: 0, grav: 0, drag: 1.5,
            });
          }
        }
        m.smokeTimer -= dt;
        if (m.smokeTimer <= 0) {
          m.smokeTimer = 0.09;
          if (g.fx && Math.random() < 0.7) g.fx.smokeBurst(m.pos, 1, 1.5, 0x343130, 1.0);
        }
      }
      for (let i = this.missiles.length - 1; i >= 0; i--) {
        const m = this.missiles[i];
        if (m.dead) {
          if (m.group.parent) m.group.parent.remove(m.group);
          m.group.traverse((o) => {
            if (o.geometry) o.geometry.dispose();
            if (o.material) o.material.dispose();
          });
          this.missiles.splice(i, 1);
        }
      }
    }

    _explodeMissile(m) {
      if (m.dead) return;
      m.dead = true;
      const p = { x: m.pos.x, y: m.pos.y, z: m.pos.z };
      const g = this.game;
      if (g.fx) {
        g.fx.explosion(p, 1.1, { silent: true });
        g.fx.ring({ x: p.x, y: Math.max(g.world.heightAt(p.x, p.z) + 0.06, p.y - 1), z: p.z }, 0.35, 4.2, 0xff7a30, 0.5, 0.55);
        g.fx.dustBurst({ x: p.x, y: g.world.heightAt(p.x, p.z), z: p.z }, 10, 1.8);
        g.fx.sparkBurst(p, 8, 7, 0xffa060, 0.08);
        g.fx.shake(0.12);
      }
      if (g.audio) g.audio.explosion(p, 1.1);
      // Missile Storm: normal damaging explosion with the usual knockback.
      g.applyExplosionDamage(p, 4.6, 105, 'mech', { label: RD.t('damage.missile'), knockback: 9 });
    }

    _removeMissiles() {
      for (const m of this.missiles) {
        if (m.group.parent) m.group.parent.remove(m.group);
        m.group.traverse((o) => {
          if (o.geometry) o.geometry.dispose();
          if (o.material) o.material.dispose();
        });
      }
      this.missiles = [];
    }

    endMissileSkill() {
      this._removeMissiles();
      for (const sp of this.missilePodSprites) if (sp) sp.material.opacity = 0;
      if (this.game.audio) this.game.audio.laserStop();
      if (this.game.fx) {
        const gy = this.world.heightAt(this.pos.x, this.pos.z);
        this.game.fx.dustBurst({ x: this.pos.x, y: gy, z: this.pos.z }, 24, 2.8);
        this.game.fx.ring({ x: this.pos.x, y: gy + 0.05, z: this.pos.z }, 0.5, 6, 0xff7a30, 0.6, 0.55);
      }
    }

    clearSkillEffects() {
      this._removeLaser();
      this._removeMissiles();
      for (const sp of this.missilePodSprites) if (sp) sp.material.opacity = 0;
      if (this.aura) this.aura.visible = false;
      if (this.hoverRings) for (const ring of this.hoverRings) ring.visible = false;
      if (this.jetFlames) for (const f of this.jetFlames) f.visible = false;
      if (this.game.audio) this.game.audio.laserStop();
    }

    /* ---------------- damage ---------------- */
    takeDamage(amount, part, point, quiet = false) {
      if (this.overloaded || this.spawnGrace > 0 || this.state === 'spawn') return 0;
      part = PART_ALIAS[part] || part;
      const mult = this.hitParts.find((h) => h.part === part)?.mul || 1;
      const dmg = amount * mult;
      this.hp -= dmg;
      this.lastDamagePart = part || '';
      if (!quiet && point && this.game.fx) {
        this.game.fx.mechHitSparks(point, mult);
        this.game.fx.impact(point, new T.Vector3(0, 1, 0), 'metal');
      }
      if (!quiet && this.game.audio && Math.random() < 0.7) this.game.audio.impact('metal', point || this.pos);
      if (!quiet && this.game.hud) this.game.hud.onHit(dmg, part, mult);
      if (this.hp <= 0) this.overload();
      return dmg;
    }

    sparkAt(point) {
      if (this.game.fx) this.game.fx.mechHitSparks(point, 1);
    }

    overload() {
      if (this.overloaded) return;
      this.overloaded = true;
      this.hp = 0;
      this.state = 'overload';
      this.stateLabel = RD.t('debug.state.overload');
      this.overloadTimer = 10;
      this.target = null;
      if (this.activeSkill && this.activeSkill.end) this.activeSkill.end(this, this.game);
      this.activeSkill = null;
      this.action = null;
      this.actionType = 'overload';
      this.charging = false;
      this.velocity.set(0, 0, 0);
      this.airborne = false;
      this.pos.y = this.world.heightAt(this.pos.x, this.pos.z);
      this.clearSkillEffects();
      if (this.game.audio) {
        this.game.audio.overload(this.pos);
        this.game.audio.chargeStop();
      }
      if (this.game.fx) {
        this.game.fx.explosion({ x: this.pos.x, y: this.pos.y + 1.2, z: this.pos.z }, 1.1, { silent: true });
        this.game.fx.lightFlash(this.pos, 0xff5520, 300, 1.2, 30);
      }
      if (this.game.onMechOverload) this.game.onMechOverload();
    }

    reboot() {
      const spawn = this.world.getMechSpawn(30);
      this.reset(spawn);
      if (this.game.onMechReboot) this.game.onMechReboot();
      if (this.game.audio) {
        this.game.audio.respawnChord();
        this.game.audio.mechStep(this.pos, 1.6);
      }
    }

    /* ---------------- hit tests ---------------- */
    _updateHitTransforms() {
      this.root.updateMatrixWorld(true);
    }

    segmentHit(a, b, extra = 0.1) {
      if (this.overloaded) return null;
      this._updateHitTransforms();
      const ab = new T.Vector3().subVectors(b, a);
      const len2 = ab.lengthSq() || 1e-6;
      let best = null;
      for (const h of this.hitParts) {
        const c = h.node.getWorldPosition(V.tmp);
        const ac = new T.Vector3().subVectors(c, a);
        let t = ac.dot(ab) / len2;
        t = clamp(t, 0, 1);
        const closest = V.tmp2.copy(a).addScaledVector(ab, t);
        const dist = closest.distanceTo(c);
        if (dist <= h.radius + extra) {
          if (!best || t < best.t) {
            best = { point: closest.clone(), part: h.part, mul: h.mul, t, dist };
          }
        }
      }
      return best;
    }

    rayHit(origin, dir, maxDist) {
      if (this.overloaded) return null;
      this._updateHitTransforms();
      let best = null;
      for (const h of this.hitParts) {
        const c = h.node.getWorldPosition(V.tmp);
        const oc = V.tmp2.subVectors(c, origin);
        const b = oc.dot(dir);
        const cc = oc.lengthSq() - h.radius * h.radius;
        const disc = b * b - cc;
        if (disc < 0) continue;
        const sq = Math.sqrt(disc);
        let t = b - sq;
        if (t < 0) t = b + sq;
        if (t < 0 || t > maxDist) continue;
        if (!best || t < best.dist) {
          const point = origin.clone().addScaledVector(dir, t);
          best = { point, dist: t, part: h.part, mul: h.mul };
        }
      }
      return best;
    }

    hasLineOfSight(point) {
      const from = this.getChestPos();
      if (this.world.segmentBlocked(from, point)) return false;
      const dx = point.x - from.x, dy = point.y - from.y, dz = point.z - from.z;
      for (let i = 1; i <= 9; i++) {
        const t = i / 10;
        const x = from.x + dx * t, z = from.z + dz * t, y = from.y + dy * t;
        if (y < this.world.heightAt(x, z) + 0.25) return false;
      }
      return true;
    }

    getChestPos() {
      return this.rig.chest.getWorldPosition(new T.Vector3());
    }

    clampToField(p) {
      const r = Math.hypot(p.x, p.z);
      const maxR = 103;
      if (r > maxR) {
        p.x = (p.x / r) * maxR;
        p.z = (p.z / r) * maxR;
      }
    }

    /* ---------------- main update ---------------- */
    update(dt) {
      this.time += dt;
      this.spawnGrace = Math.max(0, this.spawnGrace - dt);
      this.meleeCd = Math.max(0, this.meleeCd - dt);
      this.rangedCd = Math.max(0, this.rangedCd - dt);
      this.swingT = Math.max(0, this.swingT - dt);
      for (const s of SKILLS) {
        this.skillCd[s.id] = Math.max(0, (this.skillCd[s.id] || 0) - dt);
      }
      this.recoil = Math.max(0, this.recoil - dt * 4.2);

      if (this.swinging) {
        // handled via swingT
      }
      if (this.swingArc) {
        if (this.swingT > 0) {
          this.swingArc.visible = true;
          const t = 1 - this.swingT / 0.22;
          this.swingArc.material.opacity = 0.85 * (1 - t) * (1 - t);
          this.swingArc.scale.setScalar(0.9 + t * 1.2);
        } else {
          this.swingArc.visible = false;
        }
      }

      if (this.overloaded) {
        this.overloadTimer -= dt;
        this.stateTimer += dt;
        this._updateOverload(dt);
        this._updateShadowless();
        this.animate(dt);
        this.root.position.copy(this.pos);
        this.root.rotation.y = this.yaw;
        if (this.overloadTimer <= 0) this.reboot();
        return;
      }

      if (this.state === 'spawn') {
        this.stateTimer -= dt;
        this.stateLabel = RD.t('debug.state.spawn');
        this.pos.y = this.world.heightAt(this.pos.x, this.pos.z);
        this.animate(dt);
        this.root.position.copy(this.pos);
        this.root.rotation.y = this.yaw;
        if (this.stateTimer <= 0) {
          this.state = 'engage';
          this.stateLabel = RD.t('debug.state.engage');
          this.chooseTarget();
          this.retargetTimer = 1 + Math.random() * 2;
        }
        return;
      }

      // active skill branch
      if (this.activeSkill) {
        const def = this.activeSkill;
        if (this.action && def.update) def.update(this, dt, this.game);
        this._updateYForSkill(dt);
        this._updateSuppression(dt);
        this._updateThrusters();
        this.animate(dt);
        this.root.position.copy(this.pos);
        this.root.rotation.y = this.yaw;
        if (this.game.fx && Math.random() < 0.25) this._trailSparks();
        return;
      }

      // acquire / refresh target
      this.retargetTimer -= dt;
      if (!this.isTargetAlive(this.target) || this.retargetTimer <= 0) {
        this.chooseTarget();
        this.retargetTimer = 3.2 + Math.random() * 3.2;
      }
      if (this.state === 'charged') {
        // handled by shockwave skill update normally; safety
        if (!this.activeSkill) this.state = 'engage';
      }

      const targetPos = this.getTargetPos();
      const dist = Math.hypot(targetPos.x - this.pos.x, targetPos.z - this.pos.z);

      switch (this.state) {
        case 'melee':
          this._updateMelee(dt);
          break;
        case 'ranged':
          this._updateRanged(dt, dist);
          break;
        case 'engage':
        case 'hunt':
        default:
          this._updateEngage(dt, targetPos, dist);
          break;
      }

      this._updateFacing(dt, targetPos);
      this._updateSuppression(dt);
      this._updateThrusters();
      this.animate(dt);
      this.root.position.copy(this.pos);
      this.root.rotation.y = this.yaw;
      this._updateDamageSmoke(dt);
    }

    _updateYForSkill(dt) {
      if (this.airborne) {
        if (this.skillId === 'leap' || this.skillId === 'slam' || this.skillId === 'charge' || this.skillId === 'blink' || this.skillId === 'laser' || this.skillId === 'missiles') {
          // skills drive Y themselves; clamp to reasonable
        } else {
          this.vy -= 28 * dt;
          this.pos.y += this.vy * dt;
          const g = this.world.heightAt(this.pos.x, this.pos.z);
          if (this.pos.y <= g) { this.pos.y = g; this.airborne = false; }
        }
      }
    }

    _updateEngage(dt, targetPos, dist) {
      if (!this.target) {
        this.stateLabel = RD.t('debug.state.hunt');
        // wander
        if (!this._wanderPoint || Math.hypot(this._wanderPoint.x - this.pos.x, this._wanderPoint.z - this.pos.z) < 2) {
          this._wanderPoint = { x: this.pos.x + (Math.random() - 0.5) * 30, z: this.pos.z + (Math.random() - 0.5) * 30 };
          this.clampToField(this._wanderPoint);
        }
        this._steer(this._wanderPoint.x, this._wanderPoint.z, 4.2, dt);
        return;
      }

      this.stateLabel = this.state === 'hunt' ? RD.t('debug.state.hunt') : RD.t('debug.state.engage');
      this.orbitAngle += this.orbitDir * dt * (0.35 + (this.target.kind === 'battery' ? 0.1 : 0.24));
      let desiredRange = this.orbitRange;
      if (this.target.kind === 'battery') desiredRange = 6.4;
      let desiredX, desiredZ;
      if (dist > desiredRange + 8) {
        // close in
        const dx = targetPos.x - this.pos.x, dz = targetPos.z - this.pos.z;
        const len = Math.hypot(dx, dz) || 1;
        desiredX = targetPos.x - (dx / len) * desiredRange;
        desiredZ = targetPos.z - (dz / len) * desiredRange;
      } else {
        desiredX = targetPos.x + Math.cos(this.orbitAngle) * desiredRange;
        desiredZ = targetPos.z + Math.sin(this.orbitAngle) * desiredRange;
      }
      const speed = dist > 34 ? 8.2 : 5.4 + (this.target.kind === 'battery' ? 0.5 : 0);
      this._steer(desiredX, desiredZ, speed, dt);

      // attack decisions: melee and gunfire are deliberately relentless
      if (this.meleeCd <= 0 && dist < 4.3) {
        this.startMelee();
        return;
      }
      if (this.rangedCd <= 0 && dist > 2.4 && dist < 55 && this.hasLineOfSight(targetPos)) {
        this.startRanged();
        return;
      }
      if (this.time > this.nextSkillTime) {
        if (this.trySkill()) {
          this.nextSkillTime = this.time + 1.1 + Math.random() * 1.2;
          return;
        }
        this.nextSkillTime = this.time + 0.8;
      }
    }

    _updateMelee(dt) {
      const a = this.action;
      if (!a) { this.state = 'engage'; return; }
      a.t += dt;
      // close the gap between combo swings
      if (this.target) {
        const tp = this.getTargetPos();
        const dx = tp.x - this.pos.x, dz = tp.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 1.9) {
          const step = Math.min(d - 1.7, 2.6 * dt);
          this.pos.x += (dx / (d || 1)) * step;
          this.pos.z += (dz / (d || 1)) * step;
          this.pos.y = this.world.heightAt(this.pos.x, this.pos.z);
          this.clampToField(this.pos);
        }
      }
      if (a.done < a.hits && a.t >= a.nextHit) {
        a.done++;
        a.nextHit += 0.285;
        a.swing = -a.swing;
        this.bladeExt = a.swing > 0 ? 1 : 0.9;
        this.meleeStrike();
      }
      if (a.t >= a.dur) {
        this.state = 'engage';
        this.stateLabel = RD.t('debug.state.engage');
        this.action = null;
        this.actionType = 'idle';
        this.bladeExt = 0.2;
      }
    }

    _updateRanged(dt, dist) {
      const a = this.action;
      if (!a) { this.state = 'engage'; return; }
      a.t += dt;

      // Keep the current target locked while it lives. On a kill, acquire the
      // next soldier inside the same limited forward arc (never 360°).
      let target = null;
      const candidates = this._rangedTargetList();
      if (a.fireTargetKey) {
        target = candidates.find((t) => this._rangedKey(t) === a.fireTargetKey) || null;
      }
      if (!target || !this._rangedTargetAllowed(a, target)) {
        target = this._pickRangedTarget(a, a.fireTargetKey);
        if (target) {
          a.fireTarget = target;
          a.fireTargetKey = this._rangedKey(target);
          this.target = target;
        } else {
          a.fireTarget = null;
          a.fireTargetKey = '';
        }
      }
      if (target) {
        this.target = target;
        a.strafeTimer -= dt;
        if (a.strafeTimer <= 0) {
          a.strafeTimer = 0.8 + Math.random() * 0.55;
          a.strafeAngle += (Math.random() < 0.5 ? -1 : 1) * (0.7 + Math.random() * 1.1);
        }
        const r = 8 + Math.random() * 5;
        const desiredX = target.pos.x + Math.cos(a.strafeAngle) * r;
        const desiredZ = target.pos.z + Math.sin(a.strafeAngle) * r;
        this._steer(desiredX, desiredZ, 7.0, dt);
      } else {
        this.velocity.multiplyScalar(Math.max(0, 1 - dt * 7));
      }

      a.fireTimer -= dt;
      if (target && a.fireTimer <= 0 && a.t < 4.92) {
        a.fireTimer += 0.095;
        this.fireBoltAt(target.pos, 18, target);
      }
      if (a.t >= a.dur) {
        this.state = 'engage';
        this.stateLabel = RD.t('debug.state.engage');
        this.action = null;
        this.actionType = 'idle';
        this.target = null;
        this.retargetTimer = 0;
      }
    }

    _steer(dx, dz, speed, dt) {
      let vx = dx - this.pos.x, vz = dz - this.pos.z;
      let len = Math.hypot(vx, vz);
      if (len < 0.5) {
        this.velocity.multiplyScalar(Math.max(0, 1 - dt * 6));
        return;
      }
      vx /= len; vz /= len;
      // boundary keep-in
      const r = Math.hypot(this.pos.x, this.pos.z);
      if (r > 100) {
        vx -= (this.pos.x / r) * 1.6;
        vz -= (this.pos.z / r) * 1.6;
        const l2 = Math.hypot(vx, vz) || 1;
        vx /= l2; vz /= l2;
      }
      // obstacle avoidance: probe ahead
      const probe = 2.4;
      const world = this.world;
      let blocked = world.pointBlocked(this.pos.x + vx * probe, this.pos.z + vz * probe, this.pos.y + 0.6, 0.55);
      if (!blocked) {
        blocked = world.pointBlocked(this.pos.x + vx * probe * 1.6, this.pos.z + vz * probe * 1.6, this.pos.y + 0.6, 0.55);
      }
      if (blocked) {
        const angles = [0.9, -0.9, 1.6, -1.6, 2.4, -2.4];
        for (const ang of angles) {
          const c = Math.cos(ang), s = Math.sin(ang);
          const nx = vx * c - vz * s, nz = vx * s + vz * c;
          if (!world.pointBlocked(this.pos.x + nx * probe, this.pos.z + nz * probe, this.pos.y + 0.6, 0.55)) {
            vx = nx; vz = nz; len = 1; break;
          }
        }
      }
      const targetVX = vx * speed, targetVZ = vz * speed;
      this.velocity.x = damp(this.velocity.x, targetVX, 8, dt);
      this.velocity.z = damp(this.velocity.z, targetVZ, 8, dt);
      const step = Math.hypot(this.velocity.x, this.velocity.z) * dt;
      this.pos.x += this.velocity.x * dt;
      this.pos.z += this.velocity.z * dt;
      this.pos.y = this.world.heightAt(this.pos.x, this.pos.z);
      this.clampToField(this.pos);
      this.stepAcc += step;
      if (this.stepAcc > 1.45) {
        this.stepAcc = 0;
        if (this.game.audio) this.game.audio.mechStep(this.pos, 0.9);
        if (this.game.fx) {
          this.game.fx.dustBurst({ x: this.pos.x, y: this.pos.y + 0.05, z: this.pos.z }, 2, 0.8);
        }
      }
    }

    _updateFacing(dt, targetPos) {
      let desired;
      const speed = Math.hypot(this.velocity.x, this.velocity.z);
      if (this.target && this.isTargetAlive(this.target)) {
        if (this.state === 'engage' || this.state === 'melee' || this.state === 'ranged' || this.state === 'skill' || this.state === 'charged') {
          desired = facingYaw(targetPos.x - this.pos.x, targetPos.z - this.pos.z);
        } else if (speed > 2) {
          desired = facingYaw(this.velocity.x, this.velocity.z);
        } else {
          desired = facingYaw(targetPos.x - this.pos.x, targetPos.z - this.pos.z);
        }
      } else if (speed > 0.8) {
        desired = facingYaw(this.velocity.x, this.velocity.z);
      } else {
        desired = this.yaw;
      }
      this.yaw = U.dampAngle(this.yaw, desired, this.state === 'ranged' || this.state === 'melee' ? 10 : 6, dt);
    }

    _updateThrusters() {
      const active = this.airborne || this.skillId === 'blink' || this.skillId === 'charge' || this.skillId === 'laser' || this.skillId === 'missiles';
      for (const f of this.jetFlames) {
        f.visible = active;
        if (active) {
          f.scale.set(0.05 + Math.random() * 0.02, 0.25 + Math.random() * 0.4, 0.05 + Math.random() * 0.02);
        }
      }
      if (this.aura) {
        this.aura.visible = active;
        if (active) {
          const pulse = 0.5 + Math.sin(this.time * 9) * 0.5;
          this.aura.material.opacity = 0.12 + pulse * 0.09;
          this.aura.scale.setScalar(4.2 + pulse * 0.9);
        }
      }
      if (this.hoverRings) {
        for (let i = 0; i < this.hoverRings.length; i++) {
          const ring = this.hoverRings[i];
          ring.visible = active;
          if (active) {
            ring.rotation.z += 0.012 + i * 0.004;
            ring.rotation.x += 0.003 * (i % 2 ? -1 : 1);
            ring.material.opacity = 0.24 + Math.sin(this.time * (4 + i) + i) * 0.15;
          }
        }
      }
      if (this.chestGlow) {
        this.chestGlow.material.opacity = 0.24 + Math.sin(this.time * 7) * 0.09 + (active ? 0.2 : 0);
      }
      if (this.cannonGlow) {
        this.cannonGlow.material.emissiveIntensity = 3.2 + Math.sin(this.time * 8) * 0.8 + (this.state === 'ranged' ? 3 : 0);
      }
      if (active && this.game.fx && Math.random() < 0.22) {
        const side = Math.random() < 0.5 ? -1 : 1;
        this.game.fx.additive.spawn({
          pos: { x: this.pos.x + side * 0.35, y: this.pos.y + 0.45, z: this.pos.z + 0.15 },
          vel: { x: (Math.random() - 0.5) * 0.8, y: -4 - Math.random() * 2, z: (Math.random() - 0.5) * 0.8 },
          life: 0.28, size0: 0.28, size1: 0.02,
          color0: 0xff6a30, color1: 0x401000, alpha0: 0.55, alpha1: 0, grav: -2, drag: 1.2,
        });
      }
    }

    _updateOverload(dt) {
      this.pos.y = this.world.heightAt(this.pos.x, this.pos.z);
      this.damageSmokeTimer -= dt;
      if (this.damageSmokeTimer <= 0) {
        this.damageSmokeTimer = 0.16;
        const p = { x: this.pos.x, y: this.pos.y + 1.2, z: this.pos.z };
        if (this.game.fx) {
          this.game.fx.smokeBurst(p, 2, 2.2, 0x1c1c1c, 1.8);
          if (Math.random() < 0.6) this.game.fx.sparkBurst(p, 4, 5, 0xffa050, 0.06);
          if (Math.random() < 0.25) this.game.fx.lightFlash(p, 0xff5a30, 120, 0.25, 12);
        }
      }
      if (Math.random() < 0.2) this.velocity.set(0, 0, 0);
    }

    _updateDamageSmoke(dt) {
      if (this.hp / this.maxHp > 0.4) return;
      this.damageSmokeTimer -= dt;
      if (this.damageSmokeTimer <= 0) {
        this.damageSmokeTimer = 0.35;
        const p = { x: this.pos.x, y: this.pos.y + 1.6, z: this.pos.z };
        if (this.game.fx) {
          this.game.fx.smokeBurst(p, 1, 1.2, 0x262626, 1.4);
          this.game.fx.sparkBurst(p, 2, 3, 0xff8a40, 0.05);
        }
      }
    }

    _trailSparks() {
      if (!this.game.fx) return;
      const p = { x: this.pos.x + (Math.random() - 0.5), y: this.pos.y + 0.5 + Math.random() * 1.2, z: this.pos.z + (Math.random() - 0.5) };
      this.game.fx.additive.spawn({
        pos: p, vel: { x: (Math.random() - 0.5) * 1.2, y: 0.4, z: (Math.random() - 0.5) * 1.2 },
        life: 0.4, size0: 0.12, size1: 0.01, color0: 0xff5a3a, color1: 0x300000,
        alpha0: 0.6, alpha1: 0, grav: 1.2, drag: 1,
      });
    }

    _updateShadowless() { /* placeholder for future effect hooks */ }

    /* ---------------- procedural animation ---------------- */
    animate(dt) {
      const t = this.time;
      const speed = Math.hypot(this.velocity.x, this.velocity.z);
      const s = clamp(speed / 7, 0, 1);
      const airborne = this.airborne;
      if (!airborne) this.walkPhase += speed * dt * 1.55;
      const ph = this.walkPhase;
      const R = this.rig;

      // default pose
      let pelvisY = 1.0 + Math.abs(Math.sin(ph)) * 0.035 * s;
      let pelvisRX = 0.02 + 0.13 * s;
      let pelvisRY = Math.sin(ph) * 0.14 * s;
      let pelvisRZ = Math.cos(ph) * 0.035 * s;
      let torsoRX = 0.05 + 0.1 * s;
      let torsoRY = -Math.sin(ph) * 0.1 * s;
      let torsoRZ = -Math.cos(ph) * 0.03 * s;
      let headRX = -0.04;
      let headRY = 0;
      let hips = [Math.sin(ph) * 0.58 * s, -Math.sin(ph) * 0.58 * s];
      let knees = [Math.max(0, -Math.sin(ph)) * 0.9 * s + 0.06, Math.max(0, Math.sin(ph)) * 0.9 * s + 0.06];
      let ankles = [-hips[0] * 0.45 - knees[0] * 0.45, -hips[1] * 0.45 - knees[1] * 0.45];
      let shX = [-Math.sin(ph) * 0.34 * s, Math.sin(ph) * 0.34 * s];
      let shY = [0, 0];
      let shZ = [-0.12, 0.12];
      let elX = [-0.2 - 0.12 * s, -0.2 - 0.12 * s];
      let elY = [0, 0];
      let headBaseY = 0;

      // idle breathing
      if (s < 0.05) {
        pelvisY = 1.0 + Math.sin(t * 1.5) * 0.008;
        torsoRX = 0.035 + Math.sin(t * 1.5) * 0.008;
      }

      // look at target
      if (this.target && this.isTargetAlive(this.target)) {
        const tp = this.getTargetPos();
        const dx = tp.x - this.pos.x, dz = tp.z - this.pos.z;
        const worldYaw = Math.atan2(-dx, -dz);
        headRY = clamp(U.angleDiff(this.yaw, worldYaw) * 0.7, -0.6, 0.6);
        const dy = tp.y - (this.pos.y + 1.7);
        const dist = Math.hypot(dx, dz);
        headRX = clamp(-Math.atan2(dy, dist) * 0.6, -0.4, 0.35);
      }

      // state overrides
      if (this.state === 'melee' && this.action) {
        const p = clamp(this.action.t / this.action.dur, 0, 1);
        const wind = smoothstep(0.0, 0.3, p);
        const swing = smoothstep(0.28, 0.55, p) * (1 - smoothstep(0.55, 0.85, p));
        torsoRY = -0.55 * wind + 0.75 * swing;
        pelvisRY = -0.25 * wind + 0.3 * swing;
        shX[1] = 1.5 - 1.2 * swing;
        shY[1] = 1.4 * swing;
        shZ[1] = -0.9 - 0.6 * wind + 1.2 * swing;
        elX[1] = -0.15;
        shX[0] = -0.35;
        shZ[0] = -0.3;
        pelvisY -= 0.05 * wind;
        hips[0] = -0.18; hips[1] = 0.18;
        knees[0] = 0.22; knees[1] = 0.3;
        headRY = 0;
      } else if (this.state === 'ranged') {
        shX[1] = 1.35 - this.recoil * 0.12;
        shY[1] = -0.1;
        shZ[1] = -0.2;
        elX[1] = -0.15;
        shX[0] = -0.25;
        shZ[0] = -0.55;
        elX[0] = -0.45;
        torsoRY = 0.12;
        torsoRX = 0.02;
        pelvisY -= 0.015;
        hips[0] = -0.1; hips[1] = 0.1;
        knees[0] = 0.16; knees[1] = 0.16;
      } else if (this.state === 'spawn') {
        const p = clamp(1 - this.stateTimer / 1.5, 0, 1);
        pelvisY = lerp(0.55, 1.0, U.easeOutCubic(p));
        hips[0] = lerp(1.2, 0.0, U.easeOutCubic(p));
        hips[1] = lerp(1.2, 0.0, U.easeOutCubic(p));
        knees[0] = lerp(1.9, 0.1, U.easeOutCubic(p));
        knees[1] = lerp(1.9, 0.1, U.easeOutCubic(p));
        torsoRX = lerp(0.55, 0.05, U.easeOutCubic(p));
        shX = [-0.15, -0.15];
        shZ = [-0.5, 0.5];
      } else if (this.state === 'overload') {
        pelvisY = 0.55 + Math.sin(t * 1.2) * 0.01;
        hips[0] = 1.35; hips[1] = 1.35;
        knees[0] = 2.1; knees[1] = 2.1;
        ankles[0] = -1.4; ankles[1] = -1.4;
        torsoRX = 0.7;
        torsoRY = Math.sin(t * 0.4) * 0.05;
        shX = [0.25, 0.1];
        shZ = [-0.5, 0.5];
        elX = [-0.35, -0.35];
        headRX = 0.45;
        headRY = Math.sin(t * 0.3) * 0.2;
      } else if (this.skillId === 'leap') {
        hips[0] = 0.9; hips[1] = 0.7;
        knees[0] = 1.7; knees[1] = 1.5;
        shX = [-1.5, -1.4];
        shZ = [-0.7, 0.7];
        torsoRX = 0.2;
      } else if (this.skillId === 'slam') {
        const a = this.action;
        if (a && a.t < 0.9) {
          shX = [-2.2, -2.2];
          shZ = [-0.5, 0.5];
          hips[0] = 0.7; hips[1] = 0.7;
          knees[0] = 1.5; knees[1] = 1.5;
          torsoRX = -0.15;
        } else {
          shX = [-0.3, -0.3];
          shZ = [-0.3, 0.3];
          hips[0] = -0.2; hips[1] = 0.2;
          knees[0] = 0.9; knees[1] = 0.9;
          torsoRX = 0.4;
        }
      } else if (this.skillId === 'charge') {
        const a = this.action;
        const dashing = a && a.t > 0.45 && a.t < 1.22;
        if (dashing) {
          torsoRX = 0.65;
          shX = [0.55, 0.55];
          shZ = [-0.55, 0.55];
          hips[0] = 0.5 + Math.sin(t * 20) * 0.2;
          hips[1] = -0.4 + Math.sin(t * 20) * 0.2;
          knees[0] = 0.7; knees[1] = 0.5;
          pelvisY -= 0.08;
        } else {
          pelvisY -= 0.12;
          torsoRX = 0.35;
          hips[0] = 0.4; hips[1] = -0.3;
          knees[0] = 1.0; knees[1] = 0.8;
          shX = [-0.8, -0.8];
          shZ = [-0.7, 0.7];
        }
      } else if (this.skillId === 'blink') {
        const a = this.action;
        if (a && a.t > 0.1 && a.t < 0.3) {
          pelvisY -= 0.18;
          torsoRX = 0.55;
          hips[0] = 0.8; hips[1] = -0.3;
          knees[0] = 1.4; knees[1] = 0.6;
          shX = [0.2, 0.2];
          shZ = [-0.9, 0.9];
        } else {
          shX = [-0.4, -0.3];
          shZ = [-0.6, 0.6];
        }
      } else if (this.skillId === 'shockwave') {
        const a = this.action;
        const p = a ? clamp(a.t / 5, 0, 1) : 0;
        const quiver = Math.sin(t * 34) * 0.02 * p;
        pelvisY = 0.86 + quiver;
        torsoRX = -0.22 + quiver;
        hips[0] = 0.55; hips[1] = 0.55;
        knees[0] = 1.25; knees[1] = 1.25;
        ankles[0] = -0.8; ankles[1] = -0.8;
        shX = [-0.6, -0.6];
        shZ = [-1.35 - p * 0.25, 1.35 + p * 0.25];
        elX = [-0.25, -0.25];
        headRX = -0.35;
        if (a && a.t >= 5) {
          pelvisY = 0.95;
          torsoRX = -0.4;
          shZ = [-1.7, 1.7];
        }
      }

      // blade extension
      let bladeTarget = 0.22;
      if (this.state === 'melee') bladeTarget = 1.0;
      else if (this.skillId === 'charge') bladeTarget = 0.6;
      this.bladeExt = damp(this.bladeExt, bladeTarget, 12, dt);
      if (this.bladeGroup) {
        this.bladeGroup.scale.y = lerp(0.25, 1.25, this.bladeExt);
        if (this.bladeGlowSprite) this.bladeGlowSprite.material.opacity = this.bladeExt * 0.55;
        if (this.bladeEdge) this.bladeEdge.material.emissiveIntensity = 1.5 + this.bladeExt * 3.5;
      }

      // apply with damping
      const k = 14;
      R.pelvis.position.y = damp(R.pelvis.position.y, pelvisY, k, dt);
      R.pelvis.rotation.x = damp(R.pelvis.rotation.x, pelvisRX, k, dt);
      R.pelvis.rotation.y = damp(R.pelvis.rotation.y, pelvisRY, k, dt);
      R.pelvis.rotation.z = damp(R.pelvis.rotation.z, pelvisRZ, k, dt);
      R.torso.rotation.x = damp(R.torso.rotation.x, torsoRX, k, dt);
      R.torso.rotation.y = damp(R.torso.rotation.y, torsoRY, k, dt);
      R.torso.rotation.z = damp(R.torso.rotation.z, torsoRZ, k, dt);
      R.head.rotation.x = damp(R.head.rotation.x, headRX, 10, dt);
      R.head.rotation.y = damp(R.head.rotation.y, headRY, 10, dt);

      const legL = R.legL, legR = R.legR;
      legL.hip.rotation.x = damp(legL.hip.rotation.x, hips[0], k, dt);
      legL.hip.rotation.z = damp(legL.hip.rotation.z, 0.02, k, dt);
      legL.knee.rotation.x = damp(legL.knee.rotation.x, knees[0], k, dt);
      legL.ankle.rotation.x = damp(legL.ankle.rotation.x, ankles[0], 12, dt);
      legR.hip.rotation.x = damp(legR.hip.rotation.x, hips[1], k, dt);
      legR.hip.rotation.z = damp(legR.hip.rotation.z, -0.02, k, dt);
      legR.knee.rotation.x = damp(legR.knee.rotation.x, knees[1], k, dt);
      legR.ankle.rotation.x = damp(legR.ankle.rotation.x, ankles[1], 12, dt);

      const armL = R.armL, armR = R.armR;
      armL.shoulder.rotation.x = damp(armL.shoulder.rotation.x, shX[0], k, dt);
      armL.shoulder.rotation.y = damp(armL.shoulder.rotation.y, shY[0], k, dt);
      armL.shoulder.rotation.z = damp(armL.shoulder.rotation.z, shZ[0], k, dt);
      armL.elbow.rotation.x = damp(armL.elbow.rotation.x, elX[0], k, dt);
      armL.elbow.rotation.y = damp(armL.elbow.rotation.y, elY[0], k, dt);
      armR.shoulder.rotation.x = damp(armR.shoulder.rotation.x, shX[1], k, dt);
      armR.shoulder.rotation.y = damp(armR.shoulder.rotation.y, shY[1], k, dt);
      armR.shoulder.rotation.z = damp(armR.shoulder.rotation.z, shZ[1], k, dt);
      armR.elbow.rotation.x = damp(armR.elbow.rotation.x, elX[1], k, dt);
      armR.elbow.rotation.y = damp(armR.elbow.rotation.y, elY[1], k, dt);

      if (this.backpackCore) {
        this.backpackCore.material.emissiveIntensity = 3.0 + Math.sin(t * 3.1) * 0.7 + (this.skillId === 'shockwave' ? 3 : 0);
      }
      if (this.cannonMuzzle) {
        this.cannonMuzzle.position.y = -0.48 + (this.recoil * 0.08);
      }
    }

    /* ---------------- debug ---------------- */
    getDebugInfo() {
      return {
        state: this.stateLabel,
        stateCode: this.activeSkill ? 'skill' : this.state,
        skillId: this.skillId || '',
        id: this.skillId || this.state,
        targetKind: this.target ? this.target.kind : null,
        target: this.target ? this.target.kind : null,
        hp: this.hp,
        maxHp: this.maxHp,
        pos: this.pos,
        dist: this.target ? this.distanceToTarget() : 0,
        skills: SKILLS.map((s) => ({ id: s.id, name: s.name, cd: this.skillCd[s.id] || 0, max: s.cooldown })),
        playerBias: false,
      };
    }
  }

  RD.MECH_SKILLS = SKILLS;
  RD.Mech = Mech;
})();
