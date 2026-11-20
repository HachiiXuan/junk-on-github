/* =====================================================================
 * 游戏世界（权威模拟层）
 * 纯逻辑，不依赖 three.js，也不依赖 DOM。
 * 主机 / 单机模式下由它推进游戏；联机客户端只接收快照，不跑这一层。
 * ===================================================================== */
(function () {
  'use strict';
  var DP = window.DP;
  var CFG = DP.CFG;
  var U = DP.U;
  var PHASE = DP.PHASE;

  /* ------------------------- 空间网格（敌人分离） ------------------------- */
  function Grid(cell) {
    this.cell = cell || 4;
    this.map = new Map();
  }
  Grid.prototype.clear = function () { this.map.clear(); };
  Grid.prototype._k = function (cx, cz) { return cx * 73856093 ^ cz * 19349663; };
  Grid.prototype.insert = function (o) {
    var cx = Math.floor(o.x / this.cell), cz = Math.floor(o.z / this.cell);
    var k = this._k(cx, cz);
    var arr = this.map.get(k);
    if (!arr) { arr = []; this.map.set(k, arr); }
    arr.push(o);
  };
  Grid.prototype.near = function (x, z, out) {
    var cx = Math.floor(x / this.cell), cz = Math.floor(z / this.cell);
    for (var i = -1; i <= 1; i++) {
      for (var j = -1; j <= 1; j++) {
        var arr = this.map.get(this._k(cx + i, cz + j));
        if (arr) for (var n = 0; n < arr.length; n++) out.push(arr[n]);
      }
    }
    return out;
  };

  /* ------------------------------ 玩家移动 ------------------------------ */
  /** 玩家移动的纯函数，客户端本地预测也调用它，保证与主机一致 */
  DP.playerMove = function (p, dt, mx, mz) {
    var l = Math.sqrt(mx * mx + mz * mz);
    if (l > 1) { mx /= l; mz /= l; }
    if (l === 0) { /* 静止 */ }
    p.x += mx * CFG.PLAYER_SPEED * dt;
    p.z += mz * CFG.PLAYER_SPEED * dt;

    // 不能走进核心
    var dx = p.x, dz = p.z;
    var d = Math.sqrt(dx * dx + dz * dz);
    var minD = CFG.CORE_RADIUS + CFG.PLAYER_RADIUS;
    if (d < minD && d > 1e-4) {
      p.x = dx / d * minD;
      p.z = dz / d * minD;
    }
    // 场地边界
    var rad = Math.sqrt(p.x * p.x + p.z * p.z);
    var maxR = CFG.ARENA_R - CFG.PLAYER_RADIUS;
    if (rad > maxR) {
      p.x *= maxR / rad;
      p.z *= maxR / rad;
    }
  };

  /* =============================== World =============================== */
  function World(opts) {
    opts = opts || {};
    this.time = 0;
    this.tick = 0;

    this.round = 1;
    this.wave = 0;
    this.wavesTotal = DP.wavesInRound(1);
    this.phase = PHASE.PREP;
    this.phaseTime = CFG.PREP_TIME;

    this.money = CFG.START_MONEY;
    this.kills = 0;

    this.players = new Map();
    this.playerOrder = [];
    this.enemies = [];
    this.turrets = [];
    this.shells = [];
    this.eprojs = [];
    this.batteries = [];
    this.fx = [];

    this.enemySeq = 1;
    this.turretSeq = 1;
    this.batterySeq = 1;

    this.core = {
      x: 0, z: 0,
      hp: CFG.CORE_HP, maxHp: CFG.CORE_HP,
      shield: CFG.CORE_SHIELD, maxShield: CFG.CORE_SHIELD,
      atkCd: 0, hitFlash: 0, shieldFlash: 0,
    };

    this.spawnedInWave = 0;
    this.spawnTimer = 0;
    this.spawnAngle = U.rand() * Math.PI * 2;
    this.waveCleared = false;
    this.waveGap = 0;
    this.wavePlan = [];

    this.allReadyLatch = false;
    this.readyCountdown = 0;

    this.overReason = '';
    this.grid = new Grid(4);
    this._tmp = [];

    this.placeBatteries();
    this.pushFx({ t: 'roundstart', round: this.round });
  }

  World.prototype.pushFx = function (f) {
    if (this.fx.length > 260) this.fx.shift();
    this.fx.push(f);
  };

  /* ------------------------------ 玩家 ------------------------------ */
  World.prototype.addPlayer = function (id, name, colorIdx) {
    if (this.players.has(id)) return this.players.get(id);
    var ang = U.rand() * Math.PI * 2;
    var p = {
      id: id,
      name: name || '玩家',
      colorIdx: colorIdx == null ? this.playerOrder.length : colorIdx,
      x: Math.cos(ang) * 11,
      z: Math.sin(ang) * 11,
      aimX: -Math.cos(ang),
      aimZ: -Math.sin(ang),
      hp: CFG.PLAYER_HP,
      maxHp: CFG.PLAYER_HP,
      dead: false,
      respawn: 0,
      fireCd: 0,
      lastHit: -99,
      ready: false,
      kills: 0,
      input: { mx: 0, mz: 0, ax: 0, az: 0, fire: false },
    };
    this.players.set(id, p);
    this.playerOrder.push(id);
    this.pushFx({ t: 'join', x: p.x, z: p.z, color: DP.PLAYER_COLORS[p.colorIdx % DP.PLAYER_COLORS.length].hex });
    return p;
  };

  World.prototype.removePlayer = function (id) {
    if (!this.players.has(id)) return;
    var p = this.players.get(id);
    this.pushFx({ t: 'leave', x: p.x, z: p.z });
    this.players.delete(id);
    var i = this.playerOrder.indexOf(id);
    if (i >= 0) this.playerOrder.splice(i, 1);
    // 不是全场最后一个玩家就重新检查一次准备状态
    if (this.players.size > 0) this.checkAllReady();
  };

  World.prototype.getPlayer = function (id) { return this.players.get(id) || null; };

  World.prototype.setInput = function (id, inp) {
    var p = this.players.get(id);
    if (!p || !inp) return;
    p.input.mx = +inp.mx || 0;
    p.input.mz = +inp.mz || 0;
    p.input.ax = +inp.ax || 0;
    p.input.az = +inp.az || 0;
    p.input.fire = !!inp.fire;
  };

  World.prototype.setReady = function (id, v) {
    var p = this.players.get(id);
    if (!p || this.phase !== PHASE.PREP) return { ok: false };
    if (this.allReadyLatch) return { ok: false, reason: '已全员准备，无法取消' };
    p.ready = !!v;
    this.pushFx({ t: 'ready', id: id, v: p.ready });
    this.checkAllReady();
    return { ok: true, ready: p.ready };
  };

  World.prototype.checkAllReady = function () {
    if (this.phase !== PHASE.PREP || this.allReadyLatch) return;
    if (this.players.size === 0) return;
    var all = true;
    this.players.forEach(function (p) { if (!p.ready) all = false; });
    if (all) {
      this.allReadyLatch = true;
      this.readyCountdown = CFG.READY_COUNTDOWN;
      this.pushFx({ t: 'allready', sec: CFG.READY_COUNTDOWN });
    }
  };

  /* ------------------------------ 电池组 ------------------------------ */
  World.prototype.placeBatteries = function () {
    var self = this;
    this.batteries.length = 0;
    var tries, positions = [];
    for (var i = 0; i < CFG.BATTERY_COUNT; i++) {
      var ok = false;
      for (tries = 0; tries < 400 && !ok; tries++) {
        var ang = U.rand() * Math.PI * 2;
        var rad = U.range(CFG.BATTERY_MIN_FROM_CORE, CFG.BATTERY_MAX_FROM_CORE);
        var x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
        ok = true;
        for (var j = 0; j < positions.length; j++) {
          if (U.dist(x, z, positions[j].x, positions[j].z) < 22) { ok = false; break; }
        }
      }
      if (!ok) {
        var a2 = (i / CFG.BATTERY_COUNT) * Math.PI * 2 + U.rand();
        x = Math.cos(a2) * 18; z = Math.sin(a2) * 18;
      }
      positions.push({ x: x, z: z });
    }
    positions.forEach(function (pos) {
      self.batteries.push({
        id: self.batterySeq++,
        x: pos.x, z: pos.z,
        hp: CFG.BATTERY_HP, maxHp: CFG.BATTERY_HP,
        alive: true, hitFlash: 0, pulse: U.rand() * 6.28,
      });
    });
  };

  /** 新一轮开始：电池组留在原地、回满血复活（位置保持不变） */
  World.prototype.resetBatteries = function () {
    for (var i = 0; i < this.batteries.length; i++) {
      var b = this.batteries[i];
      if (!b.alive) {
        b.alive = true;
        this.pushFx({ t: 'batteryback', x: b.x, z: b.z });
      }
      b.hp = b.maxHp;
      b.hitFlash = 0;
    }
  };

  /* ------------------------------ 波次 ------------------------------ */
  World.prototype.buildWavePlan = function (round, waveIdx, wavesTotal) {
    var weights = {
      crawler: Math.max(3.0, 10 - round * 0.7),
      runner: round >= 2 ? 2.5 + round * 0.55 : 0,
      spitter: round >= 2 ? 1.2 + round * 0.35 : 0,
      bomber: round >= 3 ? 1.4 + round * 0.4 : 0,
      brute: round >= 3 ? 0.8 + round * 0.3 : 0,
    };
    var keys = Object.keys(weights).filter(function (k) { return weights[k] > 0; });
    var totalW = 0;
    keys.forEach(function (k) { totalW += weights[k]; });
    var plan = [];
    for (var i = 0; i < CFG.WAVE_ENEMIES; i++) {
      var r = U.rand() * totalW, acc = 0, picked = keys[0];
      for (var j = 0; j < keys.length; j++) {
        acc += weights[keys[j]];
        if (r <= acc) { picked = keys[j]; break; }
      }
      plan.push(DP.ENEMY_BY_KEY[picked]);
    }
    // 每轮最后一波，第 4 轮起额外塞一只泰坦（替换掉一只小怪，总数仍是 20）
    if (waveIdx === wavesTotal && round >= 4) {
      plan[CFG.WAVE_ENEMIES - 1] = DP.ENEMY_BY_KEY.titan;
    }
    return plan;
  };

  World.prototype.startWave = function (n) {
    this.wave = n;
    this.spawnedInWave = 0;
    this.spawnTimer = 0;
    this.waveCleared = false;
    this.waveGap = 0;
    this.spawnAngle = U.rand() * Math.PI * 2;
    this.wavePlan = this.buildWavePlan(this.round, n, this.wavesTotal);
    this.phase = PHASE.WAVE;
    this.pushFx({ t: 'wave', wave: n, total: this.wavesTotal, round: this.round });
  };

  World.prototype.startRound = function () {
    this.phase = PHASE.WAVE;
    this.allReadyLatch = false;
    this.readyCountdown = 0;
    this.wavesTotal = DP.wavesInRound(this.round);
    this.startWave(1);
  };

  World.prototype.finishRound = function () {
    this.round++;
    // 每轮结束发放资金
    this.money += CFG.ROUND_MONEY;
    this.pushFx({ t: 'roundmoney', amount: CFG.ROUND_MONEY, round: this.round - 1 });
    this.wave = 0;
    this.wavesTotal = DP.wavesInRound(this.round);
    this.phase = PHASE.PREP;
    this.phaseTime = CFG.PREP_TIME;
    this.allReadyLatch = false;
    this.readyCountdown = 0;
    this.players.forEach(function (p) { p.ready = false; });
    // 电池组位置开局固定，这里只把它们修好、原地复活
    this.resetBatteries();
    this.pushFx({ t: 'roundclear', round: this.round - 1, next: this.round });
  };

  World.prototype.gameOver = function (reason) {
    if (this.phase === PHASE.OVER) return;
    this.phase = PHASE.OVER;
    this.phaseTime = 0;
    this.overReason = reason || '核心被摧毁';
    this.pushFx({ t: 'gameover', round: this.round });
  };

  /* ------------------------------ 敌人 ------------------------------ */
  World.prototype.spawnEnemy = function (typeIdx) {
    var def = DP.ENEMIES[typeIdx];
    if (!def) return null;
    var sc = DP.enemyScaling(this.round);
    // 出生点按角度聚集，偶尔换一个方向
    if (this.spawnedInWave % 4 === 0) this.spawnAngle = U.rand() * Math.PI * 2;
    var ang = this.spawnAngle + U.range(-0.5, 0.5);
    var rad = CFG.SPAWN_R + U.range(-1.5, 1.5);
    var e = {
      id: this.enemySeq++,
      k: typeIdx,
      def: def,
      x: Math.cos(ang) * rad,
      z: Math.sin(ang) * rad,
      hp: def.hp * sc.hp,
      maxHp: def.hp * sc.hp,
      r: def.r,
      speed: def.speed * sc.speed,
      dmg: def.dmg * sc.dmg,
      armor: def.armor || 1,
      atkTimer: U.range(0, 0.4),
      retarget: 0,
      kx: 0, kz: 0,
      slow: 0, slowTime: 0,
      stun: 0,
      hitFlash: 0,
      dead: false,
      target: null,
      boss: !!def.boss,
    };
    this.enemies.push(e);
    this.pushFx({ t: 'spawn', x: e.x, z: e.z, k: typeIdx });
    return e;
  };

  World.prototype.pickTarget = function (e) {
    var best = { kind: 'core', ref: this.core, x: 0, z: 0, radius: CFG.CORE_RADIUS, d: U.dist(e.x, e.z, 0, 0) };
    var bestScore = best.d * 1.15;
    var d, s;

    for (var i = 0; i < this.batteries.length; i++) {
      var b = this.batteries[i];
      if (!b.alive) continue;
      d = U.dist(e.x, e.z, b.x, b.z);
      s = d * 0.86;
      if (s < bestScore) { bestScore = s; best = { kind: 'battery', ref: b, x: b.x, z: b.z, radius: CFG.BATTERY_RADIUS, d: d }; }
    }
    for (var j = 0; j < this.turrets.length; j++) {
      var t = this.turrets[j];
      d = U.dist(e.x, e.z, t.x, t.z);
      s = d * 0.9 + 1.2;
      if (s < bestScore) { bestScore = s; best = { kind: 'turret', ref: t, x: t.x, z: t.z, radius: 1.3, d: d }; }
    }
    var self = this;
    this.players.forEach(function (p) {
      if (p.dead) return;
      d = U.dist(e.x, e.z, p.x, p.z);
      s = d * 0.82;
      if (s < bestScore) { bestScore = s; best = { kind: 'player', ref: p, x: p.x, z: p.z, radius: CFG.PLAYER_RADIUS, d: d }; }
    });
    e.target = best;
  };

  World.prototype.updateEnemies = function (dt) {
    var grid = this.grid;
    grid.clear();
    var enemies = this.enemies;
    var i, e;

    // 分离用的邻居查询
    for (i = 0; i < enemies.length; i++) grid.insert(enemies[i]);

    for (i = 0; i < enemies.length; i++) {
      e = enemies[i];
      if (e.dead) continue;

      e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.slowTime > 0) { e.slowTime -= dt; if (e.slowTime <= 0) e.slow = 0; }
      if (e.stun > 0) e.stun -= dt;

      // 目标刷新
      e.retarget -= dt;
      if (!e.target || e.retarget <= 0) {
        this.pickTarget(e);
        e.retarget = 0.45 + U.rand() * 0.25;
      }
      var tg = e.target;
      if (tg.ref && tg.ref.alive === false) { this.pickTarget(e); tg = e.target; }
      if (tg.kind === 'player' && tg.ref.dead) { this.pickTarget(e); tg = e.target; }

      var tx = tg.kind === 'core' ? 0 : tg.x;
      var tz = tg.kind === 'core' ? 0 : tg.z;
      var tRad = tg.kind === 'core' ? CFG.CORE_RADIUS : tg.radius;
      var dTx = tx - e.x, dTz = tz - e.z;
      var dT = Math.sqrt(dTx * dTx + dTz * dTz) || 1e-4;
      var ux = dTx / dT, uz = dTz / dT;

      var speedMul = e.slowTime > 0 ? (1 - e.slow) : 1;
      if (e.stun > 0) speedMul = 0;
      var sp = e.speed * speedMul;

      var reach = tRad + e.r + 0.25;
      var moving = true;

      if (e.def.ranged) {
        var kite = e.def.kite;
        var maxR = e.def.range;
        if (dT > maxR * 0.92) { /* 靠近 */ }
        else if (dT < kite) { ux = -ux; uz = -uz; /* 后退 */ }
        else { moving = false; /* 停在射程里 */ }
        // 射击
        e.atkTimer -= dt;
        if (e.atkTimer <= 0 && dT <= maxR) {
          e.atkTimer = e.def.atkCd;
          this.spitAt(e, tg);
        }
      } else {
        e.atkTimer -= dt;
        if (dT <= reach) {
          moving = false;
          if (e.atkTimer <= 0) {
            e.atkTimer = e.def.atkCd;
            this.enemyMelee(e, tg);
          }
        }
      }

      if (moving && sp > 0) {
        e.x += ux * sp * dt;
        e.z += uz * sp * dt;
      }

      // 击退
      if (e.kx || e.kz) {
        e.x += e.kx * dt;
        e.z += e.kz * dt;
        var damp = Math.max(0, 1 - 7 * dt);
        e.kx *= damp; e.kz *= damp;
        if (Math.abs(e.kx) < 0.05) e.kx = 0;
        if (Math.abs(e.kz) < 0.05) e.kz = 0;
      }

      // 不和核心重叠
      var dc = Math.sqrt(e.x * e.x + e.z * e.z);
      var minC = CFG.CORE_RADIUS + e.r;
      if (dc < minC && dc > 1e-4) { e.x = e.x / dc * minC; e.z = e.z / dc * minC; }

      // 场地外不要跑太远
      var rad = Math.sqrt(e.x * e.x + e.z * e.z);
      if (rad > CFG.SPAWN_R + 8) { e.x *= (CFG.SPAWN_R + 8) / rad; e.z *= (CFG.SPAWN_R + 8) / rad; }
    }

    // 互相推开，避免叠成一坨
    for (i = 0; i < enemies.length; i++) {
      e = enemies[i];
      if (e.dead) continue;
      var near = grid.near(e.x, e.z, this._tmp);
      for (var n = 0; n < near.length; n++) {
        var o = near[n];
        if (o === e || o.dead) continue;
        var dx = e.x - o.x, dz = e.z - o.z;
        var d2 = dx * dx + dz * dz;
        var minD = e.r + o.r;
        if (d2 < minD * minD && d2 > 1e-6) {
          var d = Math.sqrt(d2);
          var push = (minD - d) * 0.5 / d;
          e.x += dx * push;
          e.z += dz * push;
        }
      }
      this._tmp.length = 0;
    }
  };

  /** 敌人近战攻击：核心 / 电池 / 炮台 / 玩家 */
  World.prototype.enemyMelee = function (e, tg) {
    if (e.def.explode) {
      this.detonate(e);
      return;
    }
    this.hitStructure(e, tg, e.dmg);
    if (e.def.aoe) {
      this.areaDamage(e.x, e.z, e.def.aoe, e.dmg * 0.6, true);
      this.pushFx({ t: 'slam', x: e.x, z: e.z, r: e.def.aoe });
    }
  };

  World.prototype.hitStructure = function (e, tg, dmg) {
    if (tg.kind === 'core') {
      this.damageCore(dmg);
      this.pushFx({ t: 'corehit', x: e.x, z: e.z });
    } else if (tg.kind === 'battery') {
      this.damageBattery(tg.ref, dmg);
    } else if (tg.kind === 'turret') {
      this.damageTurret(tg.ref, dmg);
    } else if (tg.kind === 'player') {
      this.damagePlayer(tg.ref, dmg);
    }
  };

  World.prototype.spitAt = function (e, tg) {
    var tx = tg.kind === 'core' ? 0 : tg.x;
    var tz = tg.kind === 'core' ? 0 : tg.z;
    var dir = U.norm(tx - e.x, tz - e.z);
    var sp = 17;
    this.eprojs.push({
      x: e.x, z: e.z,
      vx: dir.x * sp, vz: dir.z * sp,
      dmg: e.dmg * 0.75,
      life: 3.0,
      kind: tg.kind,
      color: e.def.color,
    });
    this.pushFx({ t: 'spit', x: e.x, z: e.z });
  };

  World.prototype.detonate = function (e) {
    if (e.dead) return;
    e.dead = true;
    this.areaDamage(e.x, e.z, e.def.blast || 3.6, e.dmg, true);
    this.pushFx({ t: 'boom', x: e.x, z: e.z, r: e.def.blast || 3.6, color: e.def.color, big: false });
    this.onEnemyRemoved(e);
  };

  /** 范围伤害：对玩家 / 炮台 / 电池 / 核心 */
  World.prototype.areaDamage = function (x, z, radius, dmg, hitEnemies) {
    var i;
    for (i = 0; i < this.turrets.length; i++) {
      var t = this.turrets[i];
      if (U.dist(x, z, t.x, t.z) < radius + 0.9) this.damageTurret(t, dmg);
    }
    for (i = 0; i < this.batteries.length; i++) {
      var b = this.batteries[i];
      if (b.alive && U.dist(x, z, b.x, b.z) < radius + CFG.BATTERY_RADIUS) this.damageBattery(b, dmg);
    }
    var self = this;
    this.players.forEach(function (p) {
      if (!p.dead && U.dist(x, z, p.x, p.z) < radius + CFG.PLAYER_RADIUS) self.damagePlayer(p, dmg);
    });
    if (U.dist(x, z, 0, 0) < radius + CFG.CORE_RADIUS) this.damageCore(dmg * 0.8);

    if (hitEnemies) {
      for (i = 0; i < this.enemies.length; i++) {
        var e = this.enemies[i];
        if (!e.dead && U.dist(x, z, e.x, e.z) < radius + e.r) this.damageEnemy(e, dmg * 0.5, 'blast');
      }
    }
  };

  World.prototype.damageEnemy = function (e, amount, src) {
    if (!e || e.dead) return;
    e.hp -= amount * (e.armor || 1);
    e.hitFlash = 0.1;
    if (e.hp <= 0) this.killEnemy(e, src);
  };

  World.prototype.killEnemy = function (e, src) {
    if (e.dead) return;
    e.dead = true;
    if (CFG.MONEY_PER_KILL) this.money += CFG.MONEY_PER_KILL;
    this.kills++;
    this.pushFx({ t: 'boom', x: e.x, z: e.z, r: e.r * 1.6, color: e.def.color, big: e.boss });
    if (e.def.explode) {
      this.areaDamage(e.x, e.z, e.def.blast || 3.6, e.dmg * 0.55, false);
      this.pushFx({ t: 'boom', x: e.x, z: e.z, r: (e.def.blast || 3.6) * 1.2, color: 0xff8a4c, big: true });
    }
    this.onEnemyRemoved(e);
  };

  World.prototype.onEnemyRemoved = function () {
    // 由 update 统一清理，这里只留个钩子
  };

  World.prototype.damagePlayer = function (p, dmg) {
    if (!p || p.dead) return;
    p.hp -= dmg;
    p.lastHit = this.time;
    this.pushFx({ t: 'phit', x: p.x, z: p.z, id: p.id });
    if (p.hp <= 0) {
      p.hp = 0;
      p.dead = true;
      p.respawn = CFG.PLAYER_RESPAWN_TIME;
      p.input.fire = false;
      this.pushFx({ t: 'pdie', x: p.x, z: p.z, id: p.id });
    }
  };

  World.prototype.damageTurret = function (t, dmg) {
    if (!t) return;
    t.hp -= dmg;
    t.hitFlash = 0.1;
    if (t.hp <= 0) {
      this.pushFx({ t: 'tbreak', x: t.x, z: t.z, k: t.k });
      var i = this.turrets.indexOf(t);
      if (i >= 0) this.turrets.splice(i, 1);
    }
  };

  World.prototype.damageBattery = function (b, dmg) {
    if (!b || !b.alive) return;
    b.hp -= dmg;
    b.hitFlash = 0.1;
    if (b.hp <= 0) {
      b.hp = 0;
      b.alive = false;
      this.pushFx({ t: 'bbreak', x: b.x, z: b.z });
    }
  };

  World.prototype.damageCore = function (dmg) {
    var c = this.core;
    if (dmg <= 0) return;
    if (c.shield > 0) {
      var absorbed = Math.min(c.shield, dmg);
      c.shield -= absorbed;
      dmg -= absorbed;
      c.shieldFlash = 0.25;
      this.pushFx({ t: 'shield', x: c.x, z: c.z, s: absorbed });
    }
    if (dmg > 0) {
      c.hp -= dmg;
      c.hitFlash = 0.2;
      this.pushFx({ t: 'corehit', x: c.x, z: c.z });
      if (c.hp <= 0) {
        c.hp = 0;
        this.gameOver('核心被摧毁');
      }
    }
  };

  /* ------------------------------ 玩家更新 ------------------------------ */
  World.prototype.playerFire = function (p) {
    var dmg = DP.playerDamage(this.round);
    var ox = p.x + p.aimX * (CFG.PLAYER_RADIUS + 0.35);
    var oz = p.z + p.aimZ * (CFG.PLAYER_RADIUS + 0.35);
    var range = CFG.PLAYER_BULLET_RANGE;
    var bestT = range, best = null;
    for (var i = 0; i < this.enemies.length; i++) {
      var e = this.enemies[i];
      if (e.dead) continue;
      var t = U.rayCircle(ox, oz, p.aimX, p.aimZ, e.x, e.z, e.r + CFG.PLAYER_HIT_SIZE, range);
      if (t >= 0 && t < bestT) { bestT = t; best = e; }
    }
    var ex = ox + p.aimX * bestT;
    var ez = oz + p.aimZ * bestT;
    this.pushFx({ t: 'shot', x1: ox, z1: oz, x2: ex, z2: ez, color: 0xffffff });
    if (best) {
      this.damageEnemy(best, dmg, 'player');
      this.pushFx({ t: 'hit', x: ex, z: ez, color: 0xffffff });
    }
  };

  World.prototype.updatePlayers = function (dt) {
    var self = this;
    this.players.forEach(function (p) {
      if (p.dead) {
        p.respawn -= dt;
        if (p.respawn <= 0) {
          var ang = U.rand() * Math.PI * 2;
          p.x = Math.cos(ang) * 9;
          p.z = Math.sin(ang) * 9;
          p.hp = p.maxHp * 0.6;
          p.dead = false;
          p.lastHit = self.time;
          self.pushFx({ t: 'prespawn', x: p.x, z: p.z, id: p.id });
        }
        return;
      }
      DP.playerMove(p, dt, p.input.mx, p.input.mz);

      if (p.input.ax || p.input.az) {
        var n = U.norm(p.input.ax, p.input.az);
        p.aimX = n.x;
        p.aimZ = n.z;
      }
      p.fireCd -= dt;
      if (p.input.fire && p.fireCd <= 0) {
        p.fireCd = CFG.PLAYER_FIRE_CD;
        self.playerFire(p);
      }
      if (self.time - p.lastHit > CFG.PLAYER_REGEN_DELAY && p.hp < p.maxHp) {
        p.hp = Math.min(p.maxHp, p.hp + CFG.PLAYER_REGEN_RATE * dt);
      }
    });
  };

  /* ------------------------------ 炮台 ------------------------------ */
  World.prototype.updateTurrets = function (dt) {
    var dmgMul = DP.turretDamageMul(this.round);
    for (var i = 0; i < this.turrets.length; i++) {
      var t = this.turrets[i];
      var def = DP.TURRETS[t.k];
      if (!def) continue;
      t.cd -= dt;
      t.hitFlash = Math.max(0, (t.hitFlash || 0) - dt);

      // 找最近的目标
      var best = null, bestD = def.range * def.range;
      for (var j = 0; j < this.enemies.length; j++) {
        var e = this.enemies[j];
        if (e.dead) continue;
        var d2 = U.dist2(t.x, t.z, e.x, e.z);
        if (d2 < bestD) { bestD = d2; best = e; }
      }
      if (!best) continue;

      var ang = Math.atan2(best.z - t.z, best.x - t.x);
      t.aim = ang;

      if (t.cd > 0) continue;
      t.cd = def.cd;
      this.turretFire(t, def, best, dmgMul);
    }
  };

  World.prototype.turretFire = function (t, def, target, dmgMul) {
    var dmg = def.dmg * dmgMul;
    var key = def.key;

    if (key === 'mg') {
      var range = def.range;
      var bestT = range, best = null;
      var dir = U.norm(target.x - t.x, target.z - t.z);
      for (var i = 0; i < this.enemies.length; i++) {
        var e = this.enemies[i];
        if (e.dead) continue;
        var tt = U.rayCircle(t.x, t.z, dir.x, dir.z, e.x, e.z, e.r, range);
        if (tt >= 0 && tt < bestT) { bestT = tt; best = e; }
      }
      var ex = t.x + dir.x * bestT, ez = t.z + dir.z * bestT;
      this.pushFx({ t: 'shot', x1: t.x, z1: t.z, x2: ex, z2: ez, color: def.color, w: 0.6 });
      if (best) {
        this.damageEnemy(best, dmg, 'turret');
        this.pushFx({ t: 'hit', x: ex, z: ez, color: def.color });
      }
      return;
    }

    if (key === 'cannon') {
      // 预判提前量
      var lead = U.dist(t.x, t.z, target.x, target.z) / def.shellSpeed;
      var tx = target.x + (target.target && target.target.kind !== 'core' ? 0 : 0);
      var px = target.x, pz = target.z;
      var sp = def.shellSpeed;
      var d = U.norm(px - t.x, pz - t.z);
      this.shells.push({
        x: t.x, z: t.z,
        vx: d.x * sp, vz: d.z * sp,
        life: 2.2,
        dmg: dmg,
        splash: def.splash,
        color: def.color,
      });
      this.pushFx({ t: 'muzzle', x: t.x, z: t.z, color: def.color });
      return;
    }

    if (key === 'laser') {
      var dirL = U.norm(target.x - t.x, target.z - t.z);
      var endX = t.x + dirL.x * def.range;
      var endZ = t.z + dirL.z * def.range;
      this.pushFx({ t: 'laser', x1: t.x, z1: t.z, x2: endX, z2: endZ, color: def.color });
      var hitAny = false;
      for (var m = 0; m < this.enemies.length; m++) {
        var en = this.enemies[m];
        if (en.dead) continue;
        var w = def.pierceWidth + en.r * 0.6;
        if (U.segDistSq(en.x, en.z, t.x, t.z, endX, endZ) <= w * w) {
          this.damageEnemy(en, dmg, 'turret');
          hitAny = true;
        }
      }
      if (hitAny) this.pushFx({ t: 'hit', x: target.x, z: target.z, color: def.color });
      return;
    }

    if (key === 'lightning') {
      var chainPts = [[t.x, t.z]];
      var cur = target;
      var used = new Set();
      var cdmg = dmg;
      var maxHits = def.chain;
      for (var c = 0; c < maxHits && cur; c++) {
        used.add(cur.id);
        chainPts.push([cur.x, cur.z]);
        this.damageEnemy(cur, cdmg, 'turret');
        cdmg *= def.chainFalloff;
        // 找下一个目标
        var next = null, nd = def.chainRange * def.chainRange;
        for (var n2 = 0; n2 < this.enemies.length; n2++) {
          var en2 = this.enemies[n2];
          if (en2.dead || used.has(en2.id)) continue;
          var dd = U.dist2(cur.x, cur.z, en2.x, en2.z);
          if (dd < nd) { nd = dd; next = en2; }
        }
        cur = next;
      }
      this.pushFx({ t: 'chain', pts: chainPts, color: def.color });
      return;
    }

    if (key === 'repulse') {
      this.pushFx({ t: 'pulse', x: t.x, z: t.z, r: def.range, color: def.color });
      for (var p = 0; p < this.enemies.length; p++) {
        var ep = this.enemies[p];
        if (ep.dead) continue;
        var dp = U.dist(t.x, t.z, ep.x, ep.z);
        if (dp <= def.range + ep.r) {
          this.damageEnemy(ep, dmg, 'turret');
          if (ep.dead) continue;
          var pushDir = U.norm(ep.x - t.x, ep.z - t.z);
          ep.kx += pushDir.x * def.push;
          ep.kz += pushDir.z * def.push;
          ep.slow = def.slow;
          ep.slowTime = def.slowTime;
        }
      }
      return;
    }
  };

  /* ------------------------------ 抛射物 ------------------------------ */
  World.prototype.updateShells = function (dt) {
    for (var i = this.shells.length - 1; i >= 0; i--) {
      var s = this.shells[i];
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      s.life -= dt;
      var hit = false;
      for (var j = 0; j < this.enemies.length; j++) {
        var e = this.enemies[j];
        if (e.dead) continue;
        if (U.dist2(s.x, s.z, e.x, e.z) < (e.r + 0.5) * (e.r + 0.5)) { hit = true; break; }
      }
      var out = Math.sqrt(s.x * s.x + s.z * s.z) > CFG.ARENA_R + 6;
      if (hit || s.life <= 0 || out) {
        this.explodeShell(s);
        this.shells.splice(i, 1);
      }
    }
  };

  World.prototype.explodeShell = function (s) {
    this.pushFx({ t: 'boom', x: s.x, z: s.z, r: s.splash, color: s.color });
    for (var i = 0; i < this.enemies.length; i++) {
      var e = this.enemies[i];
      if (e.dead) continue;
      var d = U.dist(s.x, s.z, e.x, e.z);
      if (d <= s.splash + e.r) {
        var falloff = 1 - U.clamp((d - e.r) / s.splash, 0, 1) * 0.55;
        this.damageEnemy(e, s.dmg * falloff, 'turret');
      }
    }
  };

  World.prototype.updateEprojs = function (dt) {
    for (var i = this.eprojs.length - 1; i >= 0; i--) {
      var p = this.eprojs[i];
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.life -= dt;
      var done = p.life <= 0;

      if (!done) {
        // 命中玩家
        var self = this, hitP = null;
        this.players.forEach(function (pl) {
          if (pl.dead) return;
          if (U.dist2(p.x, p.z, pl.x, pl.z) < (CFG.PLAYER_RADIUS + 0.4) * (CFG.PLAYER_RADIUS + 0.4)) hitP = pl;
        });
        if (hitP) { this.damagePlayer(hitP, p.dmg); done = true; }
      }
      if (!done) {
        for (var j = 0; j < this.turrets.length; j++) {
          var t = this.turrets[j];
          if (U.dist2(p.x, p.z, t.x, t.z) < 1.8 * 1.8) { this.damageTurret(t, p.dmg); done = true; break; }
        }
      }
      if (!done) {
        for (var b = 0; b < this.batteries.length; b++) {
          var bt = this.batteries[b];
          if (bt.alive && U.dist2(p.x, p.z, bt.x, bt.z) < (CFG.BATTERY_RADIUS + 0.3) * (CFG.BATTERY_RADIUS + 0.3)) {
            this.damageBattery(bt, p.dmg); done = true; break;
          }
        }
      }
      if (!done && U.dist2(p.x, p.z, 0, 0) < (CFG.CORE_RADIUS + 0.3) * (CFG.CORE_RADIUS + 0.3)) {
        this.damageCore(p.dmg); done = true;
      }
      if (done) {
        this.pushFx({ t: 'hit', x: p.x, z: p.z, color: p.color });
        this.eprojs.splice(i, 1);
      }
    }
  };

  /* ------------------------------ 核心 / 电池 ------------------------------ */
  World.prototype.updateCore = function (dt) {
    var c = this.core;
    c.hitFlash = Math.max(0, c.hitFlash - dt);
    c.shieldFlash = Math.max(0, c.shieldFlash - dt);
    c.atkCd -= dt;
    if (c.atkCd > 0) return;
    if (this.phase !== PHASE.WAVE) return;

    // 找范围内的敌人
    var inRange = [];
    for (var i = 0; i < this.enemies.length; i++) {
      var e = this.enemies[i];
      if (e.dead) continue;
      var d = U.dist(c.x, c.z, e.x, e.z);
      if (d <= CFG.CORE_ATTACK_RADIUS + e.r) inRange.push({ e: e, d: d });
    }
    if (!inRange.length) return;
    inRange.sort(function (a, b) { return a.d - b.d; });
    var n = Math.min(CFG.CORE_ATTACK_TARGETS, inRange.length);
    var pts = [[0, 0]];
    var dmg = CFG.CORE_ATTACK_DMG * DP.turretDamageMul(this.round);
    for (var j = 0; j < n; j++) {
      var tgt = inRange[j].e;
      pts.push([tgt.x, tgt.z]);
      this.damageEnemy(tgt, dmg, 'core');
    }
    c.atkCd = CFG.CORE_ATTACK_CD;
    this.pushFx({ t: 'corebeam', pts: pts });
  };

  World.prototype.updateBatteries = function (dt) {
    var regen = 0;
    for (var i = 0; i < this.batteries.length; i++) {
      var b = this.batteries[i];
      b.hitFlash = Math.max(0, (b.hitFlash || 0) - dt);
      b.pulse = (b.pulse || 0) + dt * 2;
      if (b.alive) regen += CFG.BATTERY_SHIELD_REGEN;
    }
    var c = this.core;
    if (c.shield < c.maxShield) {
      c.shield = Math.min(c.maxShield, c.shield + regen * dt);
    }
  };

  /* ------------------------------ 建造 ------------------------------ */
  /** 通用的建造合法性检查（本地模拟与联机客户端预览共用） */
  DP.placeCheck = function (x, z, turrets, batteries) {
    var r = Math.sqrt(x * x + z * z);
    if (r > CFG.TURRET_BUILD_RADIUS) return { ok: false, reason: '超出可建造范围' };
    if (r < CFG.CORE_RADIUS + CFG.TURRET_CORE_CLEAR) return { ok: false, reason: '离核心太近' };
    var i;
    for (i = 0; i < (batteries || []).length; i++) {
      var b = batteries[i];
      if (b.alive === false) continue;
      if (U.dist(x, z, b.x, b.z) < CFG.BATTERY_RADIUS + CFG.TURRET_BATTERY_CLEAR) {
        return { ok: false, reason: '和电池组重叠' };
      }
    }
    for (i = 0; i < (turrets || []).length; i++) {
      var t = turrets[i];
      if (U.dist(x, z, t.x, t.z) < CFG.TURRET_MIN_DIST) return { ok: false, reason: '和已有炮台重叠' };
    }
    return { ok: true };
  };

  World.prototype.canPlaceAt = function (x, z) {
    return DP.placeCheck(x, z, this.turrets, this.batteries);
  };

  World.prototype.placeTurret = function (playerId, k, x, z) {
    var def = DP.TURRETS[k];
    if (!def) return { ok: false, reason: '未知炮台' };
    if (this.phase === PHASE.OVER) return { ok: false, reason: '游戏已结束' };
    if (this.money < def.cost) return { ok: false, reason: '资金不足' };
    var chk = this.canPlaceAt(x, z);
    if (!chk.ok) return chk;
    this.money -= def.cost;
    var t = {
      id: this.turretSeq++,
      k: k,
      x: x, z: z,
      hp: def.hp, maxHp: def.hp,
      cd: 0.15,
      aim: 0,
      hitFlash: 0,
      born: this.time,
    };
    this.turrets.push(t);
    this.pushFx({ t: 'place', x: x, z: z, k: k });
    return { ok: true, turret: t };
  };

  World.prototype.findTurretNear = function (x, z, radius) {
    var best = null, bestD = (radius || 2.4) * (radius || 2.4);
    for (var i = 0; i < this.turrets.length; i++) {
      var t = this.turrets[i];
      var d2 = U.dist2(x, z, t.x, t.z);
      if (d2 < bestD) { bestD = d2; best = t; }
    }
    return best;
  };

  World.prototype.deleteTurret = function (playerId, x, z) {
    if (this.phase === PHASE.OVER) return { ok: false };
    var t = this.findTurretNear(x, z, 2.6);
    if (!t) return { ok: false, reason: '这里没有炮台' };
    var def = DP.TURRETS[t.k];
    this.money += Math.round(def.cost * CFG.REFUND_RATE);
    var i = this.turrets.indexOf(t);
    if (i >= 0) this.turrets.splice(i, 1);
    this.pushFx({ t: 'del', x: t.x, z: t.z, k: t.k });
    return { ok: true };
  };

  /* ------------------------------ 网络指令入口 ------------------------------ */
  World.prototype.handleCommand = function (playerId, cmd) {
    if (!cmd || typeof cmd !== 'object') return null;
    switch (cmd.c) {
      case 'place':
        return this.placeTurret(playerId, cmd.k | 0, +cmd.x || 0, +cmd.z || 0);
      case 'del':
        return this.deleteTurret(playerId, +cmd.x || 0, +cmd.z || 0);
      case 'ready':
        return this.setReady(playerId, !!cmd.v);
      default:
        return null;
    }
  };

  /* ------------------------------ 主循环 ------------------------------ */
  World.prototype.update = function (dt) {
    dt = Math.min(Math.max(dt, 0), 0.05);
    this.time += dt;
    this.tick++;

    if (this.phase !== PHASE.OVER) this.updatePhase(dt);

    this.updatePlayers(dt);
    this.updateEnemies(dt);
    this.updateTurrets(dt);
    this.updateShells(dt);
    this.updateEprojs(dt);
    this.updateCore(dt);
    this.updateBatteries(dt);

    // 清理死亡敌人
    if (this.enemies.length) {
      var alive = [];
      for (var i = 0; i < this.enemies.length; i++) {
        if (!this.enemies[i].dead) alive.push(this.enemies[i]);
      }
      if (alive.length !== this.enemies.length) this.enemies = alive;
    }
  };

  World.prototype.updatePhase = function (dt) {
    if (this.phase === PHASE.PREP) {
      if (this.readyCountdown > 0) {
        this.readyCountdown -= dt;
        if (this.readyCountdown <= 0) {
          this.readyCountdown = 0;
          this.startRound();
        }
      } else {
        this.phaseTime -= dt;
        if (this.phaseTime <= 0) {
          this.phaseTime = 0;
          this.startRound();
        }
      }
    } else if (this.phase === PHASE.WAVE) {
      // 刷怪
      if (this.spawnedInWave < CFG.WAVE_ENEMIES) {
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          var idx = Math.min(this.wavePlan.length - 1, this.spawnedInWave);
          this.spawnEnemy(this.wavePlan[idx] != null ? this.wavePlan[idx] : 0);
          this.spawnedInWave++;
          var remain = CFG.WAVE_ENEMIES - this.spawnedInWave;
          this.spawnTimer = remain > 0 ? (CFG.WAVE_SPAWN_TIME / CFG.WAVE_ENEMIES) * U.range(0.55, 1.45) : 999;
        }
      }
      // 本波清空
      if (this.spawnedInWave >= CFG.WAVE_ENEMIES && this.enemies.length === 0) {
        if (!this.waveCleared) {
          this.waveCleared = true;
          this.waveGap = CFG.WAVE_GAP;
          this.pushFx({ t: 'waveclear', wave: this.wave, total: this.wavesTotal });
        }
        this.waveGap -= dt;
        if (this.waveGap <= 0) {
          if (this.wave < this.wavesTotal) {
            this.startWave(this.wave + 1);
          } else {
            this.finishRound();
          }
        }
      }
    }
  };

  World.prototype.enemiesRemaining = function () {
    return Math.max(0, (CFG.WAVE_ENEMIES - this.spawnedInWave) + this.enemies.length);
  };

  DP.World = World;

  /* =============================== 视图层数据 =============================== */
  /* 渲染器只认这个结构：本机模拟和联机快照都先写进 View，再交给渲染器 */
  function View() {
    this.phase = PHASE.PREP;
    this.phaseTime = 0;
    this.round = 1;
    this.wave = 0;
    this.wavesTotal = 3;
    this.money = 0;
    this.kills = 0;
    this.enemiesLeft = 0;
    this.allReadyLatch = false;
    this.readyCountdown = 0;
    this.core = { hp: 1, maxHp: 1, shield: 1, maxShield: 1, flash: 0, shieldFlash: 0 };
    this.players = [];
    this.enemies = [];
    this.turrets = [];
    this.batteries = [];
    this.shells = [];
    this.eprojs = [];
    this.revision = 0;
  }

  View.prototype.fromWorld = function (w) {
    this.phase = w.phase;
    this.phaseTime = w.phaseTime;
    this.round = w.round;
    this.wave = w.wave;
    this.wavesTotal = w.wavesTotal;
    this.money = w.money;
    this.kills = w.kills;
    this.enemiesLeft = w.phase === PHASE.WAVE ? w.enemiesRemaining() : 0;
    this.allReadyLatch = w.allReadyLatch;
    this.readyCountdown = w.readyCountdown;
    this.revision++;

    var c = this.core;
    c.hp = w.core.hp; c.maxHp = w.core.maxHp;
    c.shield = w.core.shield; c.maxShield = w.core.maxShield;
    c.flash = w.core.hitFlash; c.shieldFlash = w.core.shieldFlash;

    // 玩家
    var self = this;
    var i = 0;
    w.players.forEach(function (p) {
      var v = self.players[i];
      if (!v) { v = {}; self.players[i] = v; }
      v.id = p.id; v.name = p.name; v.colorIdx = p.colorIdx;
      v.x = p.x; v.z = p.z; v.aimX = p.aimX; v.aimZ = p.aimZ;
      v.hp = p.hp; v.maxHp = p.maxHp; v.dead = p.dead; v.respawn = p.respawn;
      v.ready = p.ready; v.kills = p.kills;
      i++;
    });
    this.players.length = i;

    // 敌人
    i = 0;
    for (var j = 0; j < w.enemies.length; j++) {
      var e = w.enemies[j];
      if (e.dead) continue;
      var ev = this.enemies[i];
      if (!ev) { ev = {}; this.enemies[i] = ev; }
      ev.id = e.id; ev.k = e.k; ev.x = e.x; ev.z = e.z; ev.r = e.r;
      ev.hp = e.hp; ev.maxHp = e.maxHp; ev.flash = e.hitFlash; ev.boss = e.boss;
      i++;
    }
    this.enemies.length = i;

    // 炮台
    i = 0;
    for (var k = 0; k < w.turrets.length; k++) {
      var t = w.turrets[k];
      var tv = this.turrets[i];
      if (!tv) { tv = {}; this.turrets[i] = tv; }
      tv.id = t.id; tv.k = t.k; tv.x = t.x; tv.z = t.z;
      tv.hp = t.hp; tv.maxHp = t.maxHp; tv.aim = t.aim; tv.flash = t.hitFlash; tv.born = t.born;
      i++;
    }
    this.turrets.length = i;

    // 电池
    i = 0;
    for (var b = 0; b < w.batteries.length; b++) {
      var bb = w.batteries[b];
      var bv = this.batteries[i];
      if (!bv) { bv = {}; this.batteries[i] = bv; }
      bv.id = bb.id; bv.x = bb.x; bv.z = bb.z;
      bv.hp = bb.hp; bv.maxHp = bb.maxHp; bv.alive = bb.alive; bv.pulse = bb.pulse;
      i++;
    }
    this.batteries.length = i;

    // 抛射物
    i = 0;
    for (var s = 0; s < w.shells.length; s++) {
      var sv = this.shells[i];
      if (!sv) { sv = {}; this.shells[i] = sv; }
      sv.x = w.shells[s].x; sv.z = w.shells[s].z; sv.color = w.shells[s].color;
      i++;
    }
    this.shells.length = i;

    i = 0;
    for (var p2 = 0; p2 < w.eprojs.length; p2++) {
      var pv = this.eprojs[i];
      if (!pv) { pv = {}; this.eprojs[i] = pv; }
      pv.x = w.eprojs[p2].x; pv.z = w.eprojs[p2].z; pv.color = w.eprojs[p2].color;
      i++;
    }
    this.eprojs.length = i;
  };

  DP.View = View;
})();



