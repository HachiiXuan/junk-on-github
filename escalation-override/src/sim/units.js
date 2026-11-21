import { UNIT_TYPES, T, FACTION, MAX_UNITS, WORLD } from '../config.js';
import { angleLerp, clamp } from '../util/rng.js';

const ALIVE = 1;
const PATROL = 2;
const JUMPING = 4;

export const STATE = {
  ADVANCE: 0,
  ENGAGE: 1,
  RETREAT: 2,
  FLANK: 3,
};

const TYPE = UNIT_TYPES;

/** Structure-of-arrays unit pool + tactical AI. */
export class Units {
  constructor(sim) {
    this.sim = sim;
    const cap = MAX_UNITS + 1;
    this.capacity = cap;
    this.aliveCount = 0;
    this.usedMax = 0;
    this.factionCount = [0, 0, 0];

    this.px = new Float32Array(cap);
    this.py = new Float32Array(cap);
    this.pz = new Float32Array(cap);
    this.vx = new Float32Array(cap);
    this.vz = new Float32Array(cap);
    this.heading = new Float32Array(cap);
    this.hp = new Float32Array(cap);
    this.uid = new Int32Array(cap);
    this.target = new Int32Array(cap).fill(-1);
    this.targetUid = new Int32Array(cap);
    this.think = new Float32Array(cap);
    this.cooldown = new Float32Array(cap);
    this.stateT = new Float32Array(cap);
    this.destX = new Float32Array(cap);
    this.destZ = new Float32Array(cap);
    this.destT = new Float32Array(cap);
    this.phase = new Float32Array(cap);
    this.jumpFromX = new Float32Array(cap);
    this.jumpFromZ = new Float32Array(cap);
    this.jumpToX = new Float32Array(cap);
    this.jumpToZ = new Float32Array(cap);
    this.jumpT = new Float32Array(cap);
    this.jumpDur = new Float32Array(cap);
    this.jumpHeight = new Float32Array(cap);
    this.jumpCooldown = new Float32Array(cap);
    this.engageTime = new Float32Array(cap);
    this.lastHit = new Float32Array(cap);
    this.type = new Uint8Array(cap);
    this.faction = new Uint8Array(cap);
    this.state = new Uint8Array(cap);
    this.flags = new Uint8Array(cap);
    this.burstLeft = new Uint8Array(cap);

    this.free = new Int32Array(cap);
    this.freeCount = 0;
    this.nextUid = 1;
    this.step = 0;
    this.ms = 0;
    this.perf = { noAcquire: false, noSep: false, noMove: false, noFire: false };
  }

  // -------------------------------------------------------------------------
  spawn(typeId, x, z, faction, opts = {}) {
    let i;
    if (this.freeCount > 0) {
      i = this.free[--this.freeCount];
    } else {
      if (this.usedMax >= this.capacity) return -1;
      i = this.usedMax++;
    }
    const cfg = TYPE[typeId];
    const sim = this.sim;
    const placed = sim.resolveCollision(x, z, x, z, cfg.radius);
    this.px[i] = placed.x;
    this.pz[i] = placed.z;
    const y = sim.heightAt(placed.x, placed.z);
    this.py[i] = y;
    this.vx[i] = 0;
    this.vz[i] = 0;
    this.heading[i] = opts.heading ?? sim.rng.range(0, Math.PI * 2);
    this.hp[i] = cfg.hp;
    this.uid[i] = this.nextUid++;
    this.target[i] = -1;
    this.targetUid[i] = 0;
    this.think[i] = sim.rng.range(0, 0.5);
    this.cooldown[i] = sim.rng.range(0, 0.5);
    this.stateT[i] = 0;
    this.engageTime[i] = 0;
    this.phase[i] = sim.rng.next();
    this.jumpT[i] = 0;
    this.jumpDur[i] = 1;
    this.jumpCooldown[i] = sim.rng.range(1.5, 6);
    this.lastHit[i] = -10;
    this.type[i] = typeId;
    this.faction[i] = faction;
    this.state[i] = STATE.ADVANCE;
    this.burstLeft[i] = cfg.burst;
    this.flags[i] = ALIVE | (opts.patrol ? PATROL : 0);
    this.aliveCount++;
    if (typeId !== T.PLAYER) this.factionCount[faction]++;
    this.chooseObjective(i);
    if (opts.patrol) this.destT[i] = sim.time + sim.rng.range(12, 22);

    sim.events.spawn(placed.x, y, placed.z, faction, typeId);
    return i;
  }

  remove(index) {
    if (!(this.flags[index] & ALIVE)) return;
    this.flags[index] &= ~ALIVE;
    this.aliveCount--;
    if (this.type[index] !== T.PLAYER) this.factionCount[this.faction[index]]--;
    this.target[index] = -1;
    this.free[this.freeCount++] = index;
    if (index === this.sim.playerIndex) this.sim.onPlayerKilled(index);
  }

  damage(index, amount, sourceFaction) {
    if (index < 0 || !(this.flags[index] & ALIVE)) return 0;
    this.hp[index] -= amount;
    this.lastHit[index] = this.sim.time;
    if (this.hp[index] <= 0) {
      const cfg = TYPE[this.type[index]];
      this.sim.events.death(
        this.px[index],
        this.py[index] + (cfg.hover ? cfg.hover : 1),
        this.pz[index],
        this.faction[index],
        this.type[index],
        this.sim.heightAt(this.px[index], this.pz[index])
      );
      this.remove(index);
      return amount;
    }
    return amount;
  }

  isAlive(i) {
    return i >= 0 && (this.flags[i] & ALIVE) !== 0;
  }

  /** Chosen target still valid? */
  validTarget(i) {
    const t = this.target[i];
    return t >= 0 && (this.flags[t] & ALIVE) !== 0 && this.uid[t] === this.targetUid[i];
  }

  chooseObjective(i) {
    const sim = this.sim;
    const faction = this.faction[i];
    const cfg = TYPE[this.type[i]];

    if (sim.level === 1 && (this.flags[i] & PATROL)) {
      const a = sim.rng.range(0, Math.PI * 2);
      const r = sim.rng.range(250, 1150);
      this.destX[i] = Math.cos(a) * r;
      this.destZ[i] = Math.sin(a) * r;
      this.destT[i] = sim.time + sim.rng.range(16, 30);
      return;
    }

    // pick one of the two hostile bases, biased towards the closer one
    let best = null;
    let bestScore = Infinity;
    for (const site of sim.sites) {
      if (site.faction === faction) continue;
      const d = Math.hypot(site.x - this.px[i], site.z - this.pz[i]);
      const score = d + sim.rng.range(0, 700);
      if (score < bestScore) { bestScore = score; best = site; }
    }
    if (!best) {
      const a = sim.rng.range(0, Math.PI * 2);
      this.destX[i] = Math.cos(a) * 600;
      this.destZ[i] = Math.sin(a) * 600;
      this.destT[i] = sim.time + 15;
      return;
    }
    const spread = cfg.weapon === 'launcher' ? 320 : cfg.weapon === 'claw' ? 150 : 210;
    const a = sim.rng.range(0, Math.PI * 2);
    const r = Math.sqrt(sim.rng.next()) * spread;
    this.destX[i] = clamp(best.x + Math.cos(a) * r, -WORLD.playHalf + 60, WORLD.playHalf - 60);
    this.destZ[i] = clamp(best.z + Math.sin(a) * r, -WORLD.playHalf + 60, WORLD.playHalf - 60);
    this.destT[i] = sim.time + sim.rng.range(14, 28);
  }

  nearestEnemyBase(x, z, faction) {
    let best = null;
    let bd = Infinity;
    for (const site of this.sim.sites) {
      if (site.faction === faction) continue;
      const d = Math.hypot(site.x - x, site.z - z);
      if (d < bd) { bd = d; best = site; }
    }
    return best;
  }

  acquire(i) {
    const cfg = TYPE[this.type[i]];
    if (!cfg.detect) return;
    const faction = this.faction[i];
    const px = this.px[i];
    const pz = this.pz[i];
    const detect = cfg.detect;
    const detect2 = detect * detect;
    const range2 = cfg.range * cfg.range;
    let best = -1;
    let bestDist = Infinity;
    let bestScore = -Infinity;
    let checked = 0;
    const maxChecks = cfg.preferStrong ? 300 : 160;
    const alive = this.flags;
    const grids = this.sim.enemyGrids;
    let stop = false;

    for (let f = 0; f < 3 && !stop; f++) {
      if (f === faction) continue;
      grids[f].query(px, pz, detect, (j) => {
        if (++checked > maxChecks) { stop = true; return true; }
        if (j === i || !(alive[j] & ALIVE)) return;
        const dx = this.px[j] - px;
        const dz = this.pz[j] - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 > detect2) return;
        if (cfg.preferStrong) {
          const tj = TYPE[this.type[j]];
          const val = tj.threatValue - Math.sqrt(d2) * 0.22;
          if (val > bestScore) { bestScore = val; best = j; }
        } else if (d2 < bestDist) {
          bestDist = d2;
          best = j;
          // an enemy already inside weapon range is good enough; stop scanning
          if (d2 <= range2) { stop = true; return true; }
        }
      });
    }

    this.target[i] = best;
    this.targetUid[i] = best >= 0 ? this.uid[best] : 0;
  }

  /**
   * Close-range priority scan. Used when the current target is far away, so a
   * unit never marches past an enemy that is standing right next to it.
   */
  findNearestEnemy(i, radius) {
    if (!(radius > 0)) return -1;
    const cfg = TYPE[this.type[i]];
    if (!cfg.detect) return -1;
    const faction = this.faction[i];
    const px = this.px[i];
    const pz = this.pz[i];
    const r2 = radius * radius;
    const alive = this.flags;
    const grids = this.sim.enemyGrids;
    let best = -1;
    let bestDist = Infinity;
    let checked = 0;
    let stop = false;

    for (let f = 0; f < 3 && !stop; f++) {
      if (f === faction) continue;
      grids[f].query(px, pz, radius, (j) => {
        if (++checked > 96) { stop = true; return true; }
        if (j === i || !(alive[j] & ALIVE)) return;
        const dx = this.px[j] - px;
        const dz = this.pz[j] - pz;
        const d2 = dx * dx + dz * dz;
        if (d2 > r2 || d2 >= bestDist) return;
        bestDist = d2;
        best = j;
      });
    }
    return best;
  }

  face(i, tx, tz, dt) {
    const desired = Math.atan2(tx - this.px[i], tz - this.pz[i]);
    this.heading[i] = angleLerp(this.heading[i], desired, 1 - Math.exp(-9 * dt));
  }

  moveToward(i, tx, tz, speed, dt, skipSeparation = false) {
    const px = this.px[i];
    const pz = this.pz[i];
    let dx = tx - px;
    let dz = tz - pz;
    const d = Math.hypot(dx, dz);
    if (d < 0.35) {
      this.vx[i] *= 0.7;
      this.vz[i] *= 0.7;
      return d;
    }
    dx /= d;
    dz /= d;

    const cfg = TYPE[this.type[i]];
    const heavy = this.aliveCount > 5000;
    if (!skipSeparation && !this.perf.noSep && ((this.step + i) & (heavy ? 7 : 3)) === 0) {
      if (!cfg.hover) {
        const push = this.separation(i, cfg.radius * 2.4 + 1.2);
        dx += push.x;
        dz += push.z;
        const nd = Math.hypot(dx, dz) || 1;
        dx /= nd;
        dz /= nd;
      }
    }

    const k = 1 - Math.exp(-12 * dt);
    this.vx[i] += (dx * speed - this.vx[i]) * k;
    this.vz[i] += (dz * speed - this.vz[i]) * k;
    const rawX = clamp(px + this.vx[i] * dt, -WORLD.playHalf + 40, WORLD.playHalf - 40);
    const rawZ = clamp(pz + this.vz[i] * dt, -WORLD.playHalf + 40, WORLD.playHalf - 40);
    const placed = this.sim.resolveCollision(rawX, rawZ, px, pz, cfg.radius);
    this.px[i] = placed.x;
    this.pz[i] = placed.z;
    this.heading[i] = angleLerp(this.heading[i], Math.atan2(dx, dz), 1 - Math.exp(-7 * dt));

    if (((this.step + i) & 7) === 0) {
      this.py[i] = this.sim.heightAt(this.px[i], this.pz[i]);
    }
    return d;
  }

  separation(i, radius) {
    const crowd = this.sim.crowd;
    const ci = crowd.cellIndex(this.px[i], this.pz[i]);
    if (crowd.counts[ci] < 2) return ZERO;
    const r2 = radius * radius;
    let sx = 0, sz = 0, n = 0;
    const self = i;
    crowd.query(this.px[i], this.pz[i], radius, (j) => {
      if (j === self || !(this.flags[j] & ALIVE)) return;
      const dx = this.px[self] - this.px[j];
      const dz = this.pz[self] - this.pz[j];
      const d2 = dx * dx + dz * dz;
      if (d2 > r2 || d2 < 1e-5) return;
      const d = Math.sqrt(d2);
      const w = (1 - d / radius) / d;
      sx += dx * w;
      sz += dz * w;
      if (++n >= 5) return true;
    });
    if (n === 0) return ZERO;
    const inv = 0.55 / Math.max(1, n * 0.55);
    return { x: sx * inv, z: sz * inv };
  }

  // -------------------------------------------------------------------------
  update(dt) {
    this.step++;
    const t0 = performance.now();
    const n = this.usedMax;
    const sim = this.sim;
    const alive = this.flags;
    const cohorts = sim.detailMode ? 1 : this.aliveCount > 16000 ? 4 : this.aliveCount > 8000 ? 3 : this.aliveCount > 4000 ? 2 : 1;
    const slice = cohorts > 1 ? this.step % cohorts : 0;

    for (let i = 0; i < n; i++) {
      if (!(alive[i] & ALIVE)) continue;
      const typeId = this.type[i];
      if (typeId === T.PLAYER) continue;
      const cfg = TYPE[typeId];

      // Only marching units are time-sliced; engaged units always update.
      const advancing = cohorts > 1 && this.target[i] < 0 && this.state[i] === STATE.ADVANCE &&
        !(alive[i] & JUMPING);
      if (advancing && (i % cohorts) !== slice) continue;
      const udt = advancing ? dt * cohorts : dt;

      this.cooldown[i] -= udt;
      this.think[i] -= udt;
      this.jumpCooldown[i] -= udt;

      if (alive[i] & JUMPING) {
        this.updateJump(i, udt, cfg);
        continue;
      }

      if (this.think[i] <= 0) {
        const heavy = sim.units.aliveCount > 6000;
        this.think[i] = sim.detailMode
          ? 0.14 + sim.rng.next() * 0.18
          : (heavy ? 0.72 : 0.32) + sim.rng.next() * (heavy ? 0.72 : 0.42);
        let needTarget = !this.validTarget(i);
        let targetD2 = Infinity;
        if (!needTarget) {
          const t = this.target[i];
          const ddx = this.px[t] - this.px[i];
          const ddz = this.pz[t] - this.pz[i];
          targetD2 = ddx * ddx + ddz * ddz;
          if (targetD2 > cfg.detect * cfg.detect * 2.2) {
            needTarget = true;
            this.target[i] = -1;
          }
        }
        // A nearby hostile always outranks a distant chase target.
        if (!needTarget && cfg.priorityRange && targetD2 > cfg.priorityRange * cfg.priorityRange) {
          const near = this.findNearestEnemy(i, cfg.priorityRange);
          if (near >= 0 && near !== this.target[i]) {
            this.target[i] = near;
            this.targetUid[i] = this.uid[near];
            if (this.state[i] === STATE.RETREAT || this.state[i] === STATE.FLANK) {
              this.state[i] = STATE.ENGAGE;
              this.engageTime[i] = 0;
            }
          }
        }
        if (needTarget && !this.perf.noAcquire) this.acquire(i);
        if (!this.validTarget(i)) {
          if (this.destT[i] <= sim.time || Math.hypot(this.destX[i] - this.px[i], this.destZ[i] - this.pz[i]) < 45) {
            this.chooseObjective(i);
          }
        }
      }

      if (!this.validTarget(i)) {
        this.target[i] = -1;
        this.state[i] = STATE.ADVANCE;
        this.engageTime[i] = 0;
        if (!this.perf.noMove) this.moveToward(i, this.destX[i], this.destZ[i], cfg.marchSpeed, udt);
        continue;
      }

      const ti = this.target[i];
      const dx = this.px[ti] - this.px[i];
      const dz = this.pz[ti] - this.pz[i];
      const dist = Math.hypot(dx, dz);

      // ---- rebel hit-and-run rhythm ---------------------------------------
      if (cfg.retreat) {
        this.engageTime[i] += udt;
        if (this.state[i] === STATE.ENGAGE && this.engageTime[i] > 6.5 + this.phase[i] * 5) {
          this.state[i] = STATE.RETREAT;
          this.stateT[i] = 0;
          const a = Math.atan2(this.pz[i] - this.pz[ti], this.px[i] - this.px[ti]);
          this.destX[i] = this.px[i] + Math.sin(a) * 110;
          this.destZ[i] = this.pz[i] + Math.cos(a) * 110;
        } else if (this.state[i] === STATE.RETREAT) {
          this.stateT[i] += udt;
          this.moveToward(i, this.destX[i], this.destZ[i], cfg.speed * 1.65, udt);
          if (this.stateT[i] > 2.2) {
            this.state[i] = STATE.FLANK;
            this.stateT[i] = 0;
            const a = Math.atan2(this.pz[ti] - this.pz[i], this.px[ti] - this.px[i]) +
              (this.phase[i] > 0.5 ? 1 : -1) * (0.8 + this.phase[i] * 0.5);
            const r = 95 + this.phase[i] * 70;
            this.destX[i] = clamp(this.px[ti] + Math.sin(a) * r, -WORLD.playHalf, WORLD.playHalf);
            this.destZ[i] = clamp(this.pz[ti] + Math.cos(a) * r, -WORLD.playHalf, WORLD.playHalf);
          }
          continue;
        } else if (this.state[i] === STATE.FLANK) {
          this.stateT[i] += udt;
          const arrived = this.moveToward(i, this.destX[i], this.destZ[i], cfg.speed * 1.15, udt) < 8;
          if (arrived || this.stateT[i] > 4.4) {
            this.state[i] = STATE.ENGAGE;
            this.engageTime[i] = 0;
          }
          continue;
        }
      }

      // ---- aerial jump -----------------------------------------------------
      if (cfg.jump && this.jumpCooldown[i] <= 0 && dist > 55 && dist < 300 && this.phase[i] > 0.25) {
        if (sim.rng.next() < 0.55) {
          this.startJump(i, ti, cfg);
          continue;
        }
        this.jumpCooldown[i] = 3.5;
      }

      this.state[i] = STATE.ENGAGE;
      this.face(i, this.px[ti], this.pz[ti], udt);

      if (dist > cfg.range * 0.92) {
        if (!this.perf.noMove) this.moveToward(i, this.px[ti], this.pz[ti], cfg.speed, udt, true);
      } else {
        this.vx[i] *= 0.82;
        this.vz[i] *= 0.82;
        if (cfg.weapon === 'beam') {
          // hovering defenders drift a little to keep their beam moving
          this.px[i] += Math.sin(sim.time * 0.7 + this.phase[i] * 6.28) * 0.6 * udt;
          this.pz[i] += Math.cos(sim.time * 0.5 + this.phase[i] * 6.28) * 0.6 * udt;
        }
        if (!this.perf.noFire && this.cooldown[i] <= 0) this.fire(i, ti);
      }
    }

    this.ms = performance.now() - t0;
  }

  startJump(i, targetIdx, cfg) {
    const sim = this.sim;
    const angle = Math.atan2(this.px[targetIdx] - this.px[i], this.pz[targetIdx] - this.pz[i]);
    const jumpDist = Math.min(230, 90 + this.phase[i] * 110);
    this.jumpFromX[i] = this.px[i];
    this.jumpFromZ[i] = this.pz[i];
    this.jumpToX[i] = clamp(this.px[i] + Math.sin(angle) * jumpDist, -WORLD.playHalf, WORLD.playHalf);
    this.jumpToZ[i] = clamp(this.pz[i] + Math.cos(angle) * jumpDist, -WORLD.playHalf, WORLD.playHalf);
    this.jumpT[i] = 0;
    this.jumpDur[i] = 1.05 + this.phase[i] * 0.35;
    this.jumpHeight[i] = 26 + this.phase[i] * 22;
    this.flags[i] |= JUMPING;
    this.jumpCooldown[i] = 7 + this.phase[i] * 6;
    this.heading[i] = angle;
    sim.events.jump(this.px[i], this.py[i] + 1.5, this.pz[i], this.faction[i]);
  }

  updateJump(i, dt, cfg) {
    const sim = this.sim;
    this.jumpT[i] += dt / this.jumpDur[i];
    const t = Math.min(1, this.jumpT[i]);
    this.px[i] = this.jumpFromX[i] + (this.jumpToX[i] - this.jumpFromX[i]) * t;
    this.pz[i] = this.jumpFromZ[i] + (this.jumpToZ[i] - this.jumpFromZ[i]) * t;
    let ground = sim.heightAt(this.px[i], this.pz[i]);
    this.py[i] = ground + Math.sin(t * Math.PI) * this.jumpHeight[i];
    if (t >= 1) {
      const placed = sim.resolveCollision(this.px[i], this.pz[i], this.px[i], this.pz[i], cfg.radius);
      this.px[i] = placed.x;
      this.pz[i] = placed.z;
      ground = sim.heightAt(this.px[i], this.pz[i]);
      this.flags[i] &= ~JUMPING;
      this.py[i] = ground;
      this.state[i] = STATE.ENGAGE;
      this.engageTime[i] = 0;
      this.cooldown[i] = Math.min(this.cooldown[i], 0.4);
    }
  }

  // -------------------------------------------------------------------------
  fire(i, ti) {
    const sim = this.sim;
    const cfg = TYPE[this.type[i]];
    const tcfg = TYPE[this.type[ti]];
    const tx = this.px[ti];
    const tz = this.pz[ti];
    const ty = this.py[ti] + (tcfg.hover || 0);
    const fx = Math.sin(this.heading[i]);
    const fz = Math.cos(this.heading[i]);
    const mx = this.px[i] + fx * 0.55;
    const mz = this.pz[i] + fz * 0.55;
    const my = this.py[i] + (cfg.hover || 0) + cfg.muzzleY;

    const dx = tx - this.px[i];
    const dz = tz - this.pz[i];
    const dist = Math.hypot(dx, dz);
    const rng = sim.rng;

    if (cfg.projectile === 'bullet') {
      const speed = cfg.bulletSpeed;
      const lead = dist / speed;
      let ax = tx + this.vx[ti] * lead * 0.9;
      let az = tz + this.vz[ti] * lead * 0.9;
      let ay = ty + 1.05;
      let aimX = ax - mx;
      let aimY = ay - my;
      let aimZ = az - mz;
      const spread = cfg.spread;
      aimX += rng.gauss() * spread * dist;
      aimY += rng.gauss() * spread * dist * 0.45;
      aimZ += rng.gauss() * spread * dist;
      const len = Math.hypot(aimX, aimY, aimZ) || 1;
      sim.projectiles.bullet(
        mx, my, mz,
        aimX / len, aimY / len, aimZ / len,
        speed, dist / speed + 0.12, cfg.damage,
        ti, this.uid[ti], this.faction[i]
      );
      sim.events.shot(mx, my, mz, this.faction[i], i);
    } else if (cfg.projectile === 'rocket') {
      const speed = cfg.bulletSpeed;
      let ax = tx + this.vx[ti] * (dist / speed);
      let az = tz + this.vz[ti] * (dist / speed);
      let ay = ty + 1.0;
      let aimX = ax - mx;
      let aimY = ay - my;
      let aimZ = az - mz;
      aimX += rng.gauss() * cfg.spread * dist;
      aimZ += rng.gauss() * cfg.spread * dist;
      const len = Math.hypot(aimX, aimY, aimZ) || 1;
      sim.projectiles.rocket(
        mx, my, mz,
        aimX / len, aimY / len, aimZ / len,
        speed, ax, ay, az,
        cfg.damage, cfg.splash, cfg.splashDamage, this.faction[i]
      );
      sim.events.shot(mx, my, mz, this.faction[i], i);
      sim.events.rocketTrail(mx, my, mz, 1);
    } else if (cfg.projectile === 'laser') {
      sim.events.beam(mx, my, mz, tx, ty + 1.1, tz, 1.4, 0xff8a3d, 0.14);
      sim.events.shot(mx, my, mz, this.faction[i], i);
      sim.units.damage(ti, cfg.damage, this.faction[i]);
      sim.events.impact(tx, ty + 1.1, tz, this.faction[i]);
    } else if (cfg.projectile === 'beam') {
      sim.events.beam(mx, my, mz, tx, ty + 1.0, tz, 2.4, 0xff5ce1, 0.11);
      sim.units.damage(ti, cfg.damage, this.faction[i]);
      if (rng.next() < 0.25) sim.events.impact(tx, ty + 1.0, tz, this.faction[i]);
    } else if (cfg.projectile === 'melee') {
      sim.events.melee(this.px[i] + fx * 1.6, this.py[i] + 1.6, this.pz[i] + fz * 1.6, this.heading[i], this.faction[i]);
      sim.units.damage(ti, cfg.damage, this.faction[i]);
    }

    // burst / reload cadence
    if (cfg.burst > 1) {
      this.burstLeft[i]--;
      if (this.burstLeft[i] > 0) {
        this.cooldown[i] = cfg.rof;
      } else {
        this.burstLeft[i] = cfg.burst;
        this.cooldown[i] = cfg.burstPause;
      }
    } else {
      this.cooldown[i] = cfg.rof;
    }
  }

  counts() {
    return this.factionCount;
  }
}

const ZERO = { x: 0, z: 0 };
