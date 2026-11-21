import { MAX_BULLETS, MAX_ROCKETS, UNIT_TYPES } from '../config.js';

const KIND_BULLET = 0;
const KIND_ROCKET = 1;
const KIND_MISSILE = 2;

/**
 * Pooled projectiles. Bullets are bound to the unit they were fired at and use
 * a swept segment test; rockets fly straight (no gravity) and detonate.
 */
export class Projectiles {
  constructor(sim) {
    this.sim = sim;
    const cap = MAX_BULLETS + MAX_ROCKETS;
    this.capacity = cap;
    this.x = new Float32Array(cap);
    this.y = new Float32Array(cap);
    this.z = new Float32Array(cap);
    this.vx = new Float32Array(cap);
    this.vy = new Float32Array(cap);
    this.vz = new Float32Array(cap);
    this.ttl = new Float32Array(cap);
    this.life = new Float32Array(cap);
    this.damage = new Float32Array(cap);
    this.splash = new Float32Array(cap);
    this.splashDamage = new Float32Array(cap);
    this.aimX = new Float32Array(cap);
    this.aimY = new Float32Array(cap);
    this.aimZ = new Float32Array(cap);
    this.target = new Int32Array(cap);
    this.targetUid = new Int32Array(cap);
    this.kind = new Uint8Array(cap);
    this.faction = new Uint8Array(cap);
    this.bulletCount = 0;
    this.rocketCount = 0;

    this.free = new Int32Array(cap);
    for (let i = 0; i < cap; i++) this.free[i] = i;
    this.freeCount = cap;
    this.active = new Int32Array(cap);
    this.count = 0;
    this.tick = 0;
    this.dropped = 0;
    this.simMs = 0;
  }

  alloc() {
    if (this.freeCount === 0) {
      this.dropped++;
      return -1;
    }
    return this.free[--this.freeCount];
  }

  bullet(x, y, z, dx, dy, dz, speed, ttl, damage, target, targetUid, faction) {
    const i = this.alloc();
    if (i < 0) return;
    this.x[i] = x; this.y[i] = y; this.z[i] = z;
    this.vx[i] = dx * speed; this.vy[i] = dy * speed; this.vz[i] = dz * speed;
    this.ttl[i] = ttl;
    this.life[i] = 0;
    this.damage[i] = damage;
    this.target[i] = target;
    this.targetUid[i] = targetUid;
    this.kind[i] = KIND_BULLET;
    this.faction[i] = faction;
    this.active[this.count++] = i;
    this.bulletCount++;
  }

  rocket(x, y, z, dx, dy, dz, speed, aimX, aimY, aimZ, damage, splash, splashDamage, faction, kind = KIND_ROCKET) {
    const i = this.alloc();
    if (i < 0) return;
    this.x[i] = x; this.y[i] = y; this.z[i] = z;
    this.vx[i] = dx * speed; this.vy[i] = dy * speed; this.vz[i] = dz * speed;
    this.ttl[i] = Math.hypot(aimX - x, aimY - y, aimZ - z) / speed + 0.8;
    this.life[i] = 0;
    this.damage[i] = damage;
    this.splash[i] = splash;
    this.splashDamage[i] = splashDamage;
    this.aimX[i] = aimX; this.aimY[i] = aimY; this.aimZ[i] = aimZ;
    this.kind[i] = kind;
    this.faction[i] = faction;
    this.active[this.count++] = i;
    this.rocketCount++;
  }

  update(dt) {
    const t0 = performance.now();
    this.tick++;
    const sim = this.sim;
    const units = sim.units;
    const cfg = UNIT_TYPES;

    for (let k = this.count - 1; k >= 0; k--) {
      const i = this.active[k];
      const kind = this.kind[i];
      const px = this.x[i];
      const py = this.y[i];
      const pz = this.z[i];
      this.x[i] += this.vx[i] * dt;
      this.y[i] += this.vy[i] * dt;
      this.z[i] += this.vz[i] * dt;
      this.ttl[i] -= dt;
      this.life[i] += dt;
      let dead = false;

      if (kind === KIND_BULLET) {
        const t = this.target[i];
        if (units.isAlive(t) && units.uid[t] === this.targetUid[i]) {
          const tcfg = cfg[units.type[t]];
          const tx = units.px[t];
          const ty = units.py[t] + (tcfg.hover || 0) + 1.0;
          const tz = units.pz[t];
          const ex = this.x[i] - px;
          const ey = this.y[i] - py;
          const ez = this.z[i] - pz;
          const len2 = ex * ex + ey * ey + ez * ez;
          let s = 0;
          if (len2 > 1e-6) {
            s = ((tx - px) * ex + (ty - py) * ey + (tz - pz) * ez) / len2;
            s = s < 0 ? 0 : s > 1 ? 1 : s;
          }
          const cx = px + ex * s - tx;
          const cy = py + ey * s - ty;
          const cz = pz + ez * s - tz;
          const hitR = 0.85 + tcfg.radius * 0.8;
          if (cx * cx + cy * cy + cz * cz < hitR * hitR) {
            units.damage(t, this.damage[i], this.faction[i]);
            sim.events.impact(tx, ty, tz, this.faction[i]);
            dead = true;
          }
        }
        if (this.ttl[i] <= 0) dead = true;
      } else {
        // straight rocket / missile
        if ((this.tick + i) % 3 === 0) {
          sim.events.rocketTrail(this.x[i], this.y[i], this.z[i], kind);
        }
        if (this.ttl[i] <= 0) {
          dead = true;
          this.explode(
            this.aimX[i], this.aimY[i], this.aimZ[i],
            this.splash[i], this.damage[i] + this.splashDamage[i],
            this.faction[i], kind
          );
        }
      }

      if (dead) {
        this.active[k] = this.active[--this.count];
        if (kind === KIND_BULLET) this.bulletCount--;
        else this.rocketCount--;
        this.free[this.freeCount++] = i;
      }
    }
    this.simMs = performance.now() - t0;
  }

  explode(x, y, z, radius, damage, faction, kind = 1) {
    const sim = this.sim;
    const units = sim.units;
    const r2 = radius * radius;
    const groundY = sim.heightAt(x, z) + 0.35;
    sim.events.explosion(x, groundY, z, radius, kind);
    sim.grid.query(x, z, radius, (j) => {
      if (!units.isAlive(j)) return;
      if (units.faction[j] === faction) return;
      const dx = units.px[j] - x;
      const dz = units.pz[j] - z;
      const ds = dx * dx + dz * dz;
      if (ds > r2) return;
      const d = Math.sqrt(ds);
      const falloff = 1 - (d / radius) * 0.7;
      units.damage(j, damage * falloff, faction);
    });
  }
}

export const PROJ_KIND = { BULLET: KIND_BULLET, ROCKET: KIND_ROCKET, MISSILE: KIND_MISSILE };
