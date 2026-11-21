import { LEVELS, MAX_UNITS, T, FACTION, UNIT_TYPES, PLAYER, WORLD, SUPPORT_LEVEL } from '../config.js';
import { RNG, clamp, wrapAngle } from '../util/rng.js';
import { UnitGrid } from './grid.js';
import { Units } from './units.js';
import { Projectiles } from './projectiles.js';
import { Supports } from './supports.js';

const NOOP = () => {};
const EVENTS = {
  spawn: NOOP, death: NOOP, shot: NOOP, impact: NOOP, beam: NOOP, melee: NOOP,
  jump: NOOP, rocketTrail: NOOP, explosion: NOOP, mgShot: NOOP, shellTrail: NOOP,
  mantaBeam: NOOP, support: NOOP, muzzle: NOOP, level: NOOP, playerDeath: NOOP,
  playerSpawn: NOOP, playerRespawn: NOOP,
};

export class Simulation {
  constructor({ layout, heightfield, seed, scene, events }) {
    this.layout = layout;
    this.sites = layout.sites;
    this.heightAt = heightfield.heightAt;
    this.scene = scene;
    this.events = Object.assign({}, EVENTS, events || {});
    this.seed = seed;
    this.rng = new RNG((seed ^ 0x6f4f1a3d) >>> 0);
    this.time = 0;
    this.acc = 0;
    this.tick = 0;
    this.ms = 0;

    this.level = 1;
    this.mode = 'auto';
    this.levelTime = 0;
    this.levelProgress = 0;
    this.popLimit = MAX_UNITS;
    this.spawnEnabled = true;
    this.running = false;
    this.detailMode = false;
    this.stepDt = 1 / 40;

    this.grid = new UnitGrid(WORLD.half, 64, MAX_UNITS + 1);
    this.crowd = new UnitGrid(WORLD.half, 9, MAX_UNITS + 1);
    // Faction grids let target acquisition visit only hostile units; a dense
    // friendly crowd can no longer hide nearby enemies or burn the scan budget.
    this.enemyGrids = [
      new UnitGrid(WORLD.half, 64, MAX_UNITS + 1),
      new UnitGrid(WORLD.half, 64, MAX_UNITS + 1),
      new UnitGrid(WORLD.half, 64, MAX_UNITS + 1),
    ];
    this.units = new Units(this);
    this.projectiles = new Projectiles(this);
    this.supports = new Supports(this);

    this.playerIndex = -1;
    this.playerInput = { x: 0, z: 0, sprint: false, active: false };
    this._collision = { x: 0, z: 0 };
    this.player = {
      x: 0, y: 0, z: 0, hp: PLAYER.startHp, maxHp: PLAYER.startHp,
      alive: false, deployed: false, dead: false, respawnT: 0,
      speed: 0, sprinting: false,
    };
    this.spawnBudget = 0;
    this.spawnedTotal = 0;
    this.stats = { spawned: 0, deaths: 0 };
    this.lastPlayerDamage = -10;
    this.profSum = { spawn: 0, grid: 0, units: 0, proj: 0, sup: 0, total: 0 };
    this.profSteps = 0;

    // initial patrol deployment (frozen until start())
    this.prewarm();
    this.rebuildSpatial();
    this.crowd.rebuild(this.units);
  }

  rebuildSpatial() {
    this.grid.rebuild(this.units);
    for (let f = 0; f < 3; f++) this.enemyGrids[f].rebuild(this.units, f);
  }

  // -------------------------------------------------------------------------
  prewarm() {
    const L = LEVELS[0];
    let n = 0;
    while (n < L.target && n < 120) {
      if (this.spawnUnit(true)) n++;
      else break;
    }
  }

  start() {
    this.running = true;
    this.rebuildSpatial();
    this.crowd.rebuild(this.units);
  }

  setDetailMode(enabled) {
    this.detailMode = !!enabled;
    this.acc = 0;
  }

  update(dt) {
    if (!this.running) return;
    const t0 = performance.now();
    const alive = this.units.aliveCount;
    const hz = this.detailMode ? 60 : alive > 16000 ? 20 : alive > 9000 ? 25 : alive > 4500 ? 30 : 40;
    this.stepDt = 1 / hz;
    this.acc += Math.min(dt, 0.2);
    let steps = 0;
    const maxSteps = this.detailMode ? 4 : 3;
    while (this.acc >= this.stepDt && steps < maxSteps) {
      this.step(this.stepDt);
      this.acc -= this.stepDt;
      steps++;
      if (this.acc < 0) { this.acc = 0; break; }
    }
    if (steps === maxSteps) this.acc = Math.min(this.acc, this.stepDt);
    this.ms = performance.now() - t0;
  }

  step(dt) {
    const p0 = performance.now();
    this.time += dt;
    this.tick++;
    this.updateEscalation(dt);
    const p1 = performance.now();
    this.spawnDirector(dt);
    const p2 = performance.now();

    if (this.detailMode) {
      if (this.tick === 1 || (this.tick & 1) === 0) this.rebuildSpatial();
      if (this.tick === 1 || (this.tick & 1) === 0) this.crowd.rebuild(this.units);
    } else {
      if (this.tick === 1 || this.tick % (this.units.aliveCount > 6000 ? 3 : 2) === 0) this.rebuildSpatial();
      if ((this.tick & (this.units.aliveCount > 6000 ? 7 : 3)) === 0) this.crowd.rebuild(this.units);
    }
    const p3 = performance.now();

    this.updatePlayer(dt);
    this.units.update(dt);
    const p4 = performance.now();
    this.projectiles.update(dt);
    const p5 = performance.now();
    this.supports.update(dt);
    const p6 = performance.now();

    this.profile = {
      esc: p1 - p0, spawn: p2 - p1, grid: p3 - p2, units: p4 - p3,
      proj: p5 - p4, sup: p6 - p5, total: p6 - p0,
    };
    this.profSum.spawn += p2 - p1;
    this.profSum.grid += p3 - p2;
    this.profSum.units += p4 - p3;
    this.profSum.proj += p5 - p4;
    this.profSum.sup += p6 - p5;
    this.profSum.total += p6 - p0;
    this.profSteps++;
  }

  resetProfile() {
    this.profSum = { spawn: 0, grid: 0, units: 0, proj: 0, sup: 0, total: 0 };
    this.profSteps = 0;
  }

  profileAvg() {
    const n = Math.max(1, this.profSteps);
    const out = {};
    for (const k of Object.keys(this.profSum)) out[k] = +(this.profSum[k] / n).toFixed(2);
    out.steps = this.profSteps;
    return out;
  }

  // -------------------------------------------------------------------------
  updateEscalation(dt) {
    const L = LEVELS[this.level - 1];
    if (this.mode === 'auto') {
      if (this.level < 5) {
        this.levelTime += dt;
        if (this.levelTime >= L.hold) {
          this.levelTime -= L.hold;
          this.setLevelInternal(this.level + 1);
        }
      }
    }
    const cur = LEVELS[this.level - 1];
    this.levelProgress = this.level < 5 ? clamp(this.levelTime / cur.hold, 0, 1) : 1;
  }

  setLevelInternal(level) {
    if (level === this.level) return;
    this.level = clamp(level, 1, 5);
    this.levelTime = 0;
    this.levelProgress = 0;
    this.supports.setLevel(this.level);
    this.events.level(this.level);
  }

  setLevel(level) {
    this.mode = 'manual';
    if (level === this.level) {
      this.levelProgress = 0;
      this.levelTime = 0;
      return;
    }
    this.level = clamp(level, 1, 5);
    this.levelTime = 0;
    this.levelProgress = 0;
    this.supports.setLevel(this.level);
    this.events.level(this.level);
  }

  setMode(mode) {
    this.mode = mode === 'manual' ? 'manual' : 'auto';
    this.levelTime = 0;
    this.levelProgress = 0;
    this.supports.setLevel(this.level);
  }

  setPopLimit(v) {
    this.popLimit = clamp(v, 0, MAX_UNITS);
  }

  setSpawning(v) {
    this.spawnEnabled = !!v;
  }

  targetPopulation() {
    const L = LEVELS[this.level - 1];
    let target = this.level === 5 ? MAX_UNITS : L.target;
    if (this.popLimit > 0) target = Math.min(target, this.popLimit);
    return target;
  }

  spawnDirector(dt) {
    const alive = this.units.aliveCount - (this.player.alive ? 1 : 0);
    const target = this.targetPopulation();
    if (!this.spawnEnabled || alive >= target) {
      this.spawnBudget = Math.min(this.spawnBudget, 10);
      return;
    }
    const L = LEVELS[this.level - 1];
    this.spawnBudget += L.spawnRate * dt;
    let added = 0;
    while (this.spawnBudget >= 1 && alive + added < target && added < 55) {
      this.spawnBudget -= 1;
      if (this.spawnUnit(false)) added++;
      else break;
    }
    if (this.spawnBudget > 70) this.spawnBudget = 70;
  }

  spawnUnit(initial = false) {
    if (this.units.aliveCount >= MAX_UNITS) return false;
    const counts = this.units.factionCount;
    const share = Math.max(1, this.targetPopulation() / 3);
    let faction = 0;
    let best = Infinity;
    for (let f = 0; f < 3; f++) {
      const deficit = counts[f] - share + this.rng.range(0, 12);
      if (deficit < best) { best = deficit; faction = f; }
    }

    const r = this.rng.next();
    let typeId;
    if (faction === FACTION.SEC) typeId = r < 0.9 ? T.SEC_RIFLE : T.SEC_ELITE;
    else if (faction === FACTION.REB) typeId = r < 0.8 ? T.REB_RIFLE : T.REB_PRO;
    else typeId = r < 0.95 ? T.VOID_TRIPOD : T.VOID_DEFENDER;

    const own = this.sites.find((s) => s.faction === faction);
    let x = 0, z = 0;
    if (faction === FACTION.VOID) {
      const mode = this.rng.next();
      if (mode < 0.42) {
        x = this.rng.range(-WORLD.playHalf * 0.86, WORLD.playHalf * 0.86);
        z = this.rng.range(-WORLD.playHalf * 0.86, WORLD.playHalf * 0.86);
      } else if (mode < 0.72) {
        const enemies = this.sites.filter((s) => s.faction !== faction);
        const b = enemies[this.rng.int(0, enemies.length - 1)];
        const a = this.rng.range(0, Math.PI * 2);
        const rad = this.rng.range(20, 330);
        x = b.x + Math.cos(a) * rad;
        z = b.z + Math.sin(a) * rad;
      } else if (own) {
        const a = this.rng.range(0, Math.PI * 2);
        const rad = this.rng.range(70, 300);
        x = own.x + Math.cos(a) * rad;
        z = own.z + Math.sin(a) * rad;
      }
    } else if (own) {
      const a = this.rng.range(0, Math.PI * 2);
      const outsideChance = this.level >= 3 ? 0.7 : 0.16;
      const outside = this.rng.chance(outsideChance);
      const rad = outside ? this.rng.range(205, 340) : this.rng.range(70, 155);
      x = own.x + Math.cos(a) * rad;
      z = own.z + Math.sin(a) * rad;
    }
    x = clamp(x, -WORLD.playHalf + 60, WORLD.playHalf - 60);
    z = clamp(z, -WORLD.playHalf + 60, WORLD.playHalf - 60);

    // never materialise a reinforcement on top of the deployed observer
    if (this.player.deployed && this.player.alive) {
      const pdx = x - this.player.x;
      const pdz = z - this.player.z;
      if (pdx * pdx + pdz * pdz < 24 * 24) {
        const a = this.rng.range(0, Math.PI * 2);
        x = this.player.x + Math.cos(a) * 24;
        z = this.player.z + Math.sin(a) * 24;
      }
    }

    const enemyBase = this.units.nearestEnemyBase(x, z, faction);
    const heading = enemyBase ? Math.atan2(enemyBase.x - x, enemyBase.z - z) : this.rng.range(0, Math.PI * 2);
    const patrol = initial || this.level === 1;
    const i = this.units.spawn(typeId, x, z, faction, { heading, patrol });
    if (i >= 0) {
      this.stats.spawned++;
      this.spawnedTotal++;
      return true;
    }
    return false;
  }

  /** Dev helper: instantly fill to a given population. */
  fillTo(n) {
    let guard = 0;
    while (this.units.aliveCount < n && guard++ < 40000) {
      if (!this.spawnUnit(false)) break;
    }
    this.rebuildSpatial();
    this.crowd.rebuild(this.units);
    return this.units.aliveCount;
  }

  // -------------------------------------------------------------------------
  counts() {
    const c = this.units.factionCount;
    return { sec: c[0], reb: c[1], void: c[2], total: c[0] + c[1] + c[2] };
  }

  /**
   * Resolve movement against base structures and (for the observer only)
   * perimeter walls. Units may cross the wall ring freely so they never pile
   * up against it; the deployable player still has to use a gate.
   */
  resolveCollision(x, z, prevX, prevZ, radius, collideWalls = false) {
    let nx = x;
    let nz = z;
    for (let s = 0; s < this.sites.length; s++) {
      const site = this.sites[s];
      const sdx = nx - site.x;
      const sdz = nz - site.z;
      const reach = (site.radius || 172) + 80;
      if (sdx * sdx + sdz * sdz > reach * reach) continue;

      const wall = site.wall;
      if (wall && collideWalls) {
        const d = Math.sqrt(sdx * sdx + sdz * sdz);
        const pdx = prevX - site.x;
        const pdz = prevZ - site.z;
        const pd = Math.sqrt(pdx * pdx + pdz * pdz);
        if (d > 0.001 && pd > 0.001 && ((d < wall.radius) !== (pd < wall.radius))) {
          const ang = Math.atan2(sdx, sdz);
          let gate = false;
          for (let g = 0; g < wall.gates.length; g++) {
            if (Math.abs(wrapAngle(ang - wall.gates[g])) < wall.gateHalf) { gate = true; break; }
          }
          if (!gate) {
            const side = pd < wall.radius ? -1 : 1;
            const rr = wall.radius + side * (3.4 + radius);
            nx = site.x + (sdx / d) * rr;
            nz = site.z + (sdz / d) * rr;
          }
        }
      }

      const cols = site.colliders;
      if (cols) {
        for (let k = 0; k < cols.length; k++) {
          const c = cols[k];
          const dx = nx - c.x;
          const dz = nz - c.z;
          const rr = c.r + radius;
          const d2 = dx * dx + dz * dz;
          if (d2 < rr * rr) {
            const d = Math.sqrt(d2);
            if (d > 0.001) {
              nx = c.x + (dx / d) * rr;
              nz = c.z + (dz / d) * rr;
            } else {
              nx = c.x + rr;
              nz = c.z;
            }
          }
        }
      }
    }
    this._collision.x = nx;
    this._collision.z = nz;
    return this._collision;
  }

  // ---- player -------------------------------------------------------------
  deployPlayer() {
    if (this.player.deployed && this.player.alive) return false;
    const site = this.sites.find((s) => s.faction === FACTION.SEC);
    if (!site) return false;
    const a = this.rng.range(0, Math.PI * 2);
    let x = site.x + Math.cos(a) * this.rng.range(92, 138);
    let z = site.z + Math.sin(a) * this.rng.range(92, 138);
    const safe = this.resolveCollision(x, z, x, z, 1.35, true);
    x = safe.x;
    z = safe.z;
    const i = this.units.spawn(T.PLAYER, x, z, FACTION.SEC, { heading: Math.atan2(-x, -z) });
    if (i < 0) return false;
    this.playerIndex = i;
    this.player.deployed = true;
    this.player.dead = false;
    this.player.alive = true;
    this.player.hp = PLAYER.startHp;
    this.player.maxHp = PLAYER.startHp;
    this.player.x = this.units.px[i];
    this.player.y = this.units.py[i];
    this.player.z = this.units.pz[i];
    this.lastPlayerDamage = -10;
    this.events.playerSpawn();
    return true;
  }

  respawnPlayer() {
    this.player.deployed = true;
    this.player.dead = false;
    const site = this.sites.find((s) => s.faction === FACTION.SEC);
    if (!site) return;
    const a = this.rng.range(0, Math.PI * 2);
    let x = site.x + Math.cos(a) * 112;
    let z = site.z + Math.sin(a) * 112;
    const safe = this.resolveCollision(x, z, x, z, 1.35, true);
    x = safe.x;
    z = safe.z;
    const i = this.units.spawn(T.PLAYER, x, z, FACTION.SEC, { heading: 0 });
    if (i < 0) return;
    this.playerIndex = i;
    this.player.alive = true;
    this.player.hp = PLAYER.startHp;
    this.player.x = this.units.px[i];
    this.player.y = this.units.py[i];
    this.player.z = this.units.pz[i];
    this.lastPlayerDamage = -10;
    this.events.playerRespawn();
  }

  undeployPlayer() {
    if (this.playerIndex >= 0) {
      const idx = this.playerIndex;
      this.playerIndex = -1;
      if (this.units.isAlive(idx)) this.units.remove(idx);
    }
    this.player.deployed = false;
    this.player.alive = false;
    this.player.dead = false;
    this.playerIndex = -1;
  }

  onPlayerKilled(index) {
    if (index !== this.playerIndex) return;
    this.playerIndex = -1;
    this.player.alive = false;
    this.player.dead = true;
    this.player.hp = 0;
    this.player.respawnT = PLAYER.respawnDelay;
    this.events.playerDeath();
  }

  setPlayerInput(x, z, sprint) {
    this.playerInput.x = x;
    this.playerInput.z = z;
    this.playerInput.sprint = sprint;
    this.playerInput.active = true;
  }

  updatePlayer(dt) {
    if (!this.player.deployed) return;
    if (!this.player.alive) {
      if (this.player.dead) {
        this.player.respawnT -= dt;
        if (this.player.respawnT <= 0) this.respawnPlayer();
      }
      return;
    }
    const i = this.playerIndex;
    if (i < 0 || !this.units.isAlive(i)) {
      this.player.alive = false;
      return;
    }
    const input = this.playerInput;
    let { x: mx, z: mz } = input;
    const len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    const speed = input.sprint ? 11.5 : 6.4;
    const u = this.units;
    const ox = u.px[i];
    const oz = u.pz[i];
    if (len > 0.01) {
      const rawX = clamp(ox + mx * speed * dt, -WORLD.playHalf + 30, WORLD.playHalf - 30);
      const rawZ = clamp(oz + mz * speed * dt, -WORLD.playHalf + 30, WORLD.playHalf - 30);
      const c = this.resolveCollision(rawX, rawZ, ox, oz, 1.35, true);
      u.px[i] = c.x;
      u.pz[i] = c.z;
      u.heading[i] = Math.atan2(mx, mz);
      u.vx[i] = mx * speed;
      u.vz[i] = mz * speed;
    } else {
      u.vx[i] *= 0.7;
      u.vz[i] *= 0.7;
    }
    u.py[i] = this.heightAt(u.px[i], u.pz[i]);
    this.player.speed = len > 0.01 ? speed : 0;
    this.player.sprinting = !!input.sprint && len > 0.01;

    // regeneration after being out of contact
    if (this.time - u.lastHit[i] > PLAYER.regenDelay) {
      u.hp[i] = Math.min(PLAYER.startHp, u.hp[i] + PLAYER.regen * dt);
    }

    this.player.x = u.px[i];
    this.player.y = u.py[i];
    this.player.z = u.pz[i];
    this.player.hp = Math.max(0, u.hp[i]);
    this.player.alive = u.hp[i] > 0;
    if (!this.player.alive) {
      this.player.speed = 0;
      this.player.sprinting = false;
    }
  }

  playerDeployState() {
    return {
      deployed: this.player.deployed,
      alive: this.player.alive,
      dead: this.player.dead,
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      respawnT: this.player.respawnT,
      x: this.player.x,
      y: this.player.y,
      z: this.player.z,
    };
  }

  // ---- debug --------------------------------------------------------------
  analyze() {
    const u = this.units;
    const states = [0, 0, 0, 0];
    let withTarget = 0;
    const fcount = [0, 0, 0];
    for (let i = 0; i < u.usedMax; i++) {
      if (!(u.flags[i] & 1)) continue;
      states[u.state[i]] = (states[u.state[i]] || 0) + 1;
      if (u.validTarget(i)) withTarget++;
      if (u.type[i] !== 6) fcount[u.faction[i]]++;
    }
    // distance to nearest enemy for up to 300 sampled units
    let sum = 0, n = 0, near = 0;
    for (let k = 0; k < 300; k++) {
      const i = (Math.random() * u.usedMax) | 0;
      if (!(u.flags[i] & 1)) continue;
      let best = Infinity;
      this.grid.query(u.px[i], u.pz[i], 600, (j) => {
        if (j === i || !(u.flags[j] & 1) || u.faction[j] === u.faction[i]) return;
        const d = Math.hypot(u.px[j] - u.px[i], u.pz[j] - u.pz[i]);
        if (d < best) best = d;
      });
      if (best < Infinity) { sum += best; n++; if (best < 120) near++; }
    }
    return {
      alive: u.aliveCount,
      states,
      withTarget,
      fcount,
      sampleNear120: near,
      sampleN: n,
      avgNearestEnemy: n ? Math.round(sum / n) : -1,
      profile: this.profile,
    };
  }

  debugStats() {
    return {
      tick: this.tick,
      level: this.level,
      mode: this.mode,
      progress: +this.levelProgress.toFixed(2),
      supports: this.supports.describe(),
      spawned: this.stats.spawned,
      droppedProjectiles: this.projectiles.dropped,
      player: this.playerDeployedState(),
    };
  }

  playerDeployedState() {
    return {
      deployed: this.player.deployed,
      alive: this.player.alive,
      dead: this.player.dead,
      hp: Math.round(this.player.hp),
    };
  }
}
