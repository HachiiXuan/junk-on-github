/* =====================================================================
 * 网络层
 *   - Net：两种联机方式
 *       · lan    —— 连自己的 server.js（同一 WiFi，最稳、延迟最低）
 *       · online —— 通过免费公共 MQTT broker 中转（GitHub Pages 等纯静态托管可用）
 *    对外接口完全一致：relay() / start() / close() + welcome/room/msg/error 事件
 *   - Snapshot：主机把 World 压成快照，客户端还原成 View
 *   - Predictor：客户端本地预测
 * 游戏逻辑永远是「主机权威」，中转只负责转发。
 * ===================================================================== */
(function () {
  'use strict';
  var DP = window.DP;
  var CFG = DP.CFG;
  var U = DP.U;

  var ID_CHARS = 'abcdefghijkmnpqrstuvwxyz23456789';
  function randId(n) {
    var s = '';
    for (var i = 0; i < (n || 8); i++) s += ID_CHARS[Math.floor(Math.random() * ID_CHARS.length)];
    return s;
  }

  /* =============================== Net =============================== */
  function Net() {
    this.mode = 'lan';          // 'lan' | 'online'
    this.ws = null;
    this.mqtt = null;
    this.id = null;
    this.name = '';
    this.room = null;           // {code, players, started, maxPlayers, hostId}
    this.isHost = false;
    this.players = [];
    this.maxPlayers = CFG.MAX_PLAYERS;
    this.handlers = {};
    this.connected = false;
    this.rtt = 0;
    this.brokerName = '';
    this._timers = [];
    this._pending = null;
    this._peerSeen = {};
  }

  Net.supported = function () {
    return typeof WebSocket !== 'undefined';
  };

  /** 局域网模式是否可用：页面由本地服务器托管时才算 */
  Net.detectLan = function () {
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return Promise.resolve(false);
    if (!window.fetch) return Promise.resolve(false);
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 1500);
    return fetch('api/info', { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { clearTimeout(timer); return r.ok ? r.json() : null; })
      .then(function (j) { return !!(j && j.ok); })
      .catch(function () { clearTimeout(timer); return false; });
  };

  Net.defaultUrl = function () {
    if (location.protocol === 'file:') return '';
    var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    return proto + location.host + '/ws';
  };

  Net.prototype.on = function (ev, fn) {
    (this.handlers[ev] || (this.handlers[ev] = [])).push(fn);
    return this;
  };
  Net.prototype.emit = function (ev, a, b, c) {
    var list = this.handlers[ev];
    if (list) for (var i = 0; i < list.length; i++) list[i](a, b, c);
  };
  Net.prototype.off = function (ev) { delete this.handlers[ev]; };

  Net.prototype._every = function (fn, ms) {
    var t = setInterval(fn, ms);
    this._timers.push(t);
    return t;
  };

  Net.prototype._clearTimers = function () {
    for (var i = 0; i < this._timers.length; i++) clearInterval(this._timers[i]);
    this._timers.length = 0;
  };

  /* ---------------------------- 统一入口 ---------------------------- */
  Net.prototype.connect = function (opts) {
    opts = opts || {};
    this.name = opts.name || '玩家';
    this.mode = opts.mode === 'online' ? 'online' : 'lan';
    if (this.mode === 'online') return this._connectOnline(opts);
    return this._connectLan(opts);
  };

  /* ============================ 局域网模式 ============================ */
  Net.prototype._connectLan = function (opts) {
    var self = this;
    var url = opts.url || Net.defaultUrl();
    var code = (opts.room || '').toUpperCase();
    if (!url) return Promise.reject(new Error('当前是本地文件模式，无法连接局域网服务器'));

    return new Promise(function (resolve, reject) {
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        try { ws.close(); } catch (e) {}
        reject(new Error('连接超时：请确认服务器已启动（双击 start.bat）'));
      }, 8000);

      var ws;
      try { ws = new WebSocket(url); } catch (e) {
        clearTimeout(timer);
        return reject(new Error('无法创建连接：' + e.message));
      }
      self.ws = ws;
      self._pending = {
        resolve: resolve, reject: reject, timer: timer,
        done: function () { settled = true; clearTimeout(timer); },
        isDone: function () { return settled; },
      };

      ws.onopen = function () {
        ws.send(JSON.stringify({ t: 'hello', name: self.name, room: code || null }));
      };
      ws.onmessage = function (ev) {
        var msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        self._handleLan(msg);
      };
      ws.onerror = function () {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('连接失败：地址 ' + url + ' 无法访问'));
        }
      };
      ws.onclose = function () {
        self.connected = false;
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('连接被关闭'));
        }
        self._clearTimers();
        self.emit('close');
      };
    });
  };

  Net.prototype._handleLan = function (msg) {
    switch (msg.t) {
      case 'welcome': {
        this.id = msg.id;
        this.room = msg.room;
        this.isHost = !!msg.isHost;
        this.players = msg.room.players;
        this.maxPlayers = msg.maxPlayers || CFG.MAX_PLAYERS;
        this.connected = true;
        this._settlePending(msg);
        this._every(function () { this._lanPing(); }.bind(this), 4000);
        this.emit('welcome', msg);
        break;
      }
      case 'room':
        this.room = msg.room;
        this.players = msg.room.players;
        this.isHost = msg.room.hostId === this.id;
        this.connected = true;
        this.emit('room', msg.room);
        break;
      case 'm':
        this.emit('msg', msg.d, msg.from);
        break;
      case 'error':
        if (this._pending && !this._pending.isDone()) {
          var p = this._pending;
          p.done();
          p.reject(new Error(msg.msg || '进入房间失败'));
          this._pending = null;
        }
        this.emit('error', msg);
        break;
      case 'host-changed':
        this.emit('hostchanged', msg);
        break;
      case 'pong':
        this.rtt = Math.round(U.now() - (msg.v || 0));
        break;
      default:
        break;
    }
  };

  Net.prototype._settlePending = function (msg) {
    if (this._pending && !this._pending.isDone()) {
      var p = this._pending;
      p.done();
      p.resolve(msg);
      this._pending = null;
    }
  };

  Net.prototype._lanPing = function () {
    this._send({ t: 'ping', v: Math.round(U.now()) });
  };

  Net.prototype._send = function (obj) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    try { this.ws.send(JSON.stringify(obj)); return true; } catch (e) { return false; }
  };

  /* ============================ 在线模式 ============================ */
  /*  话题：dpx/v1/r/<CODE>/lobby | /h2c | /c2h
   *  主机发布 h2c，客户端发布 c2h，房间管理消息走 lobby。            */

  Net.prototype._connectOnline = function (opts) {
    var self = this;
    this.maxPlayers = CFG.MAX_PLAYERS;
    this.id = 'u' + randId(9);

    var brokers = opts.brokerUrl
      ? [{ url: opts.brokerUrl, name: '自定义服务器' }]
      : (DP.BROKERS || []).slice();

    var lastErr = null;
    function tryBroker(i) {
      if (i >= brokers.length) {
        var finalErr = new Error(lastErr ? lastErr.message : '所有公共消息服务器都连不上，请检查网络后重试');
        finalErr.allFailed = true;
        return Promise.reject(finalErr);
      }
      var b = brokers[i];
      var mqtt = new DP.Mqtt({ clientId: 'dp_' + randId(10) });
      return mqtt.connect(b.url).then(function () {
        self.mqtt = mqtt;
        self.brokerName = b.name;
        mqtt.onClose = function (why) {
          if (self.connected) {
            self.connected = false;
            self._clearTimers();
            self.emit('close', why);
          }
        };
        return opts.room ? self._onlineJoin(opts.room.toUpperCase()) : self._onlineHost(opts.hostRoom);
      }).catch(function (err) {
        lastErr = err || lastErr;
        try { mqtt.close(); } catch (e) {}
        self.connected = false;
        self.mqtt = null;
        return tryBroker(i + 1);
      });
    }
    return tryBroker(0);
  };

  Net.prototype._topic = function (code, name) {
    return 'dpx/v1/r/' + code + '/' + name;
  };

  /** 主机：开房 */
  Net.prototype._onlineHost = function (forceCode) {
    var self = this;
    this.isHost = true;

    function attempt(n) {
      if (n > 4) return Promise.reject(new Error('创建房间失败，请重试'));
      var code = (forceCode && n === 0) ? String(forceCode).toUpperCase() : randId(5).toUpperCase();
      var topics = {
        lobby: self._topic(code, 'lobby'),
        h2c: self._topic(code, 'h2c'),
        c2h: self._topic(code, 'c2h'),
      };
      self._topics = topics;
      self._roomCode = code;

      var gotConflict = false;
      self.mqtt.onMessage = function (topic, text) {
        if (topic === topics.lobby) {
          var m = safeJson(text);
          if (m && m.t === 'alive' && m.code === code) gotConflict = true;
        }
      };

      return self.mqtt.subscribe(topics.lobby)
        .then(function () { return self.mqtt.subscribe(topics.c2h); })
        .then(function () {
          self.mqtt.publish(topics.lobby, JSON.stringify({ t: 'probe', host: self.id, code: code, name: self.name }));
          return new Promise(function (r) { setTimeout(r, 600); });
        })
        .then(function () {
          if (gotConflict) throw new Error('房间号冲突');
          return self._onlineHostReady(code, topics);
        })
        .catch(function (e) {
          if (e && e.message === '房间号冲突') return attempt(n + 1);
          throw e;
        });
    }
    return attempt(0);
  };

  Net.prototype._onlineHostReady = function (code, topics) {
    var self = this;
    this.players = [{ id: this.id, name: this.name, host: true }];
    this._peerSeen = {};
    this._peerSeen[this.id] = Date.now();
    this._started = false;

    this.room = { code: code, players: this.players, started: false, maxPlayers: this.maxPlayers, hostId: this.id };

    this.mqtt.onMessage = function (topic, text) {
      var m = safeJson(text);
      if (!m) return;
      if (topic === topics.lobby) self._onLobby(msgToLobby(m));
      else if (topic === topics.c2h && m.t === 'd') self.emit('msg', m.d, m.from);
      else if (topic === topics.c2h && m.t === 'join') self._hostAcceptJoin(m);
      else if (topic === topics.c2h && m.t === 'bye') self._hostRemove(m.id, true);
    };

    // 主机心跳：广播名单 + 清理掉线玩家
    this._every(function () {
      var now = Date.now();
      var dead = [];
      for (var i = 0; i < self.players.length; i++) {
        var p = self.players[i];
        if (p.id === self.id) continue;
        if (now - (self._peerSeen[p.id] || 0) > 12000) dead.push(p.id);
      }
      for (var d = 0; d < dead.length; d++) self._hostRemove(dead[d], false);
      self._publishLobby({ t: 'hb', host: self.id, players: self.players, started: self._started, max: self.maxPlayers });
    }, 2500);

    this.connected = true;
    this._publishLobby({ t: 'open', host: this.id, name: this.name, max: this.maxPlayers, players: this.players });
    var welcome = {
      t: 'welcome', id: this.id, isHost: true,
      room: this.room, maxPlayers: this.maxPlayers, broker: this.brokerName,
    };
    this.emit('welcome', welcome);
    return Promise.resolve(welcome);
  };

  function msgToLobby(m) { return m; }

  Net.prototype._onLobby = function (m) {
    if (!m) return;
    if (m.t === 'join-req') this._hostAcceptJoin(m);
    else if (m.t === 'beat') {
      this._peerSeen[m.id] = Date.now();
      if (this.players.some(function (p) { return p.id === m.id; })) return;
      // 心跳但不在名单里：可能是主机重开时丢了，重新走加入流程由对方发起
    } else if (m.t === 'bye') {
      this._hostRemove(m.id, true);
    }
  };

  Net.prototype._hostAcceptJoin = function (m) {
    if (this.mode !== 'online' || !this.isHost) return;
    var exists = null;
    for (var i = 0; i < this.players.length; i++) if (this.players[i].id === m.id) exists = this.players[i];
    if (exists) {
      exists.name = m.name || exists.name;
      this._publishLobby({ t: 'join-ok', to: m.id, players: this.players, max: this.maxPlayers, started: this._started });
      return;
    }
    if (this._started) {
      this._publishLobby({ t: 'join-err', to: m.id, code: 'started', msg: '游戏已经开始，无法加入' });
      return;
    }
    if (this.players.length >= this.maxPlayers) {
      this._publishLobby({ t: 'join-err', to: m.id, code: 'full', msg: '房间已满（' + this.maxPlayers + ' 人）' });
      return;
    }
    this.players.push({ id: m.id, name: (m.name || '玩家').slice(0, 12), host: false });
    this._peerSeen[m.id] = Date.now();
    this.room.players = this.players;
    this._publishLobby({ t: 'join-ok', to: m.id, players: this.players, max: this.maxPlayers, started: this._started });
    this._publishLobby({ t: 'roster', players: this.players, max: this.maxPlayers, started: this._started });
    this.emit('room', this.room);
  };

  Net.prototype._hostRemove = function (id, announce) {
    var idx = -1;
    for (var i = 0; i < this.players.length; i++) if (this.players[i].id === id) idx = i;
    if (idx < 0) return;
    var name = this.players[idx].name;
    this.players.splice(idx, 1);
    delete this._peerSeen[id];
    this.room.players = this.players;
    if (announce) this._publishLobby({ t: 'roster', players: this.players, max: this.maxPlayers, started: this._started });
    this.emit('room', this.room);
    this.emit('peer-left', { name: name, id: id });
  };

  Net.prototype._publishLobby = function (obj) {
    if (!this.mqtt || !this._topics) return;
    this.mqtt.publish(this._topics.lobby, JSON.stringify(obj));
  };

  /** 客户端：加入房间 */
  Net.prototype._onlineJoin = function (code) {
    var self = this;
    var topics = {
      lobby: this._topic(code, 'lobby'),
      h2c: this._topic(code, 'h2c'),
      c2h: this._topic(code, 'c2h'),
    };
    this._topics = topics;
    this._roomCode = code;
    this.isHost = false;

    return new Promise(function (resolve, reject) {
      var settled = false;
      var lastErr = null;
      var hostSeen = 0;
      var tries = 0;

      function fail(msg) {
        if (settled) return;
        settled = true;
        if (joinTimer) clearInterval(joinTimer);
        if (hardTimer) clearTimeout(hardTimer);
        self._clearTimers();
        var e = new Error(msg);
        e.joinFailed = true;
        reject(e);
      }
      var hardTimer = setTimeout(function () {
        if (!settled) fail(lastErr || '没有找到房间（主机可能不在这个服务器上）');
      }, 6500);

      self.mqtt.onMessage = function (topic, text) {
        var m = safeJson(text);
        if (!m) return;
        if (topic === topics.h2c && m.t === 'd') { self.emit('msg', m.d, m.from); return; }
        if (topic !== topics.lobby) return;

        if (m.t === 'join-ok' && m.to === self.id) {
          if (settled) return;
          settled = true;
          clearInterval(joinTimer);
          clearTimeout(hardTimer);
          hostSeen = Date.now();
          self._settled = true;
          self.players = m.players || [];
          self.maxPlayers = m.max || CFG.MAX_PLAYERS;
          self.room = {
            code: code, players: self.players, started: !!m.started,
            maxPlayers: self.maxPlayers, hostId: (m.players && m.players[0] && m.players[0].id) || null,
          };
          self._started = !!m.started;
          self.connected = true;
          var welcome = { t: 'welcome', id: self.id, isHost: false, room: self.room, maxPlayers: self.maxPlayers, broker: self.brokerName };
          self.emit('welcome', welcome);
          resolve(welcome);
          return;
        }
        if (m.t === 'join-err' && m.to === self.id) {
          lastErr = m.msg || '无法加入房间';
          fail(lastErr);
          return;
        }
        if (m.t === 'hb') {
          hostSeen = Date.now();
          self._hostId = m.host;
          if (m.players) {
            self.players = m.players;
            self.maxPlayers = m.max || self.maxPlayers;
            self.room = { code: code, players: m.players, started: !!m.started, maxPlayers: self.maxPlayers, hostId: m.host };
            if (settled) self.emit('room', self.room);
          }
          return;
        }
        if (m.t === 'roster' && m.players) {
          self.players = m.players;
          self.room = { code: code, players: m.players, started: !!m.started, maxPlayers: m.max || self.maxPlayers, hostId: m.host || self._hostId };
          if (settled) self.emit('room', self.room);
          return;
        }
        if (m.t === 'locked') {
          self._started = true;
          if (self.room) self.room.started = true;
          if (settled) self.emit('room', self.room);
          return;
        }
        if (m.t === 'closed') {
          if (settled) self.emit('hostchanged', { reset: true });
        }
      };

      self.mqtt.subscribe(topics.lobby).then(function () { return self.mqtt.subscribe(topics.h2c); })
        .then(function () {
          var req = { t: 'join-req', id: self.id, name: self.name };
          self.mqtt.publish(topics.lobby, JSON.stringify(req));
          tries++;
        });

      var joinTimer = self._every(function () {
        if (settled) return;
        tries++;
        if (tries > 3) {
          fail(lastErr || '没有找到房间（主机可能不在这个服务器上）');
          return;
        }
        self.mqtt.publish(topics.lobby, JSON.stringify({ t: 'join-req', id: self.id, name: self.name }));
      }, 1500);

      self._every(function () {
        if (!self.mqtt || !self.mqtt.connected) return;
        self.mqtt.publish(topics.lobby, JSON.stringify({ t: 'beat', id: self.id }));
      }, 3000);

      // 主机失联检测
      self._every(function () {
        if (!settled || !hostSeen) return;
        if (Date.now() - hostSeen > 15000) {
          if (self.connected) {
            self.connected = false;
            self.emit('hostchanged', { reset: true, timeout: true });
            fail('主机已离线');
          }
        }
      }, 3000);

    });
  };

  function safeJson(text) {
    try { return JSON.parse(text); } catch (e) { return null; }
  }

  /* ---------------------------- 通用方法 ---------------------------- */
  Net.prototype.relay = function (data) {
    if (this.mode === 'online') {
      if (!this.mqtt || !this.mqtt.connected) return false;
      if (this.isHost) {
        return this.mqtt.publish(this._topics.h2c, JSON.stringify({ t: 'd', from: this.id, d: data }));
      }
      return this.mqtt.publish(this._topics.c2h, JSON.stringify({ t: 'd', from: this.id, d: data }));
    }
    return this._send({ t: 'relay', d: data });
  };

  Net.prototype.start = function () {
    if (this.mode === 'online') {
      this._started = true;
      if (this.room) this.room.started = true;
      this._publishLobby({ t: 'locked', host: this.id });
      this._publishLobby({ t: 'roster', players: this.players, max: this.maxPlayers, started: true });
      return true;
    }
    return this._send({ t: 'start' });
  };

  Net.prototype.close = function () {
    this._clearTimers();
    if (this.mode === 'online') {
      if (this.mqtt) {
        if (this.isHost) {
          this._publishLobby({ t: 'closed' });
        } else {
          try {
            this.mqtt.publish(this._topics.lobby, JSON.stringify({ t: 'bye', id: this.id }));
          } catch (e) {}
        }
        try { this.mqtt.close(); } catch (e) {}
        this.mqtt = null;
      }
      this.connected = false;
      return;
    }
    if (this.ws) try { this.ws.close(); } catch (e) {}
    this.ws = null;
    this.connected = false;
  };

  DP.Net = Net;

  /* ============================ Snapshot ============================ */
  function r2(v) { return Math.round(v * 100) / 100; }
  function r1(v) { return Math.round(v * 10) / 10; }

  DP.Snapshot = {
    encode: function (w, opts) {
      opts = opts || {};
      var rough = !!opts.online;
      var R = rough ? r1 : r2;
      var s = {
        t: 's',
        p: [
          w.round, w.wave, w.wavesTotal,
          DP.PHASE_CODE[w.phase] || 0,
          Math.round(w.phaseTime * 10) / 10,
          w.money, w.kills,
          w.phase === DP.PHASE.WAVE ? w.enemiesRemaining() : 0,
          Math.round(w.core.shield), Math.round(w.core.maxShield),
          Math.round(w.core.hp), Math.round(w.core.maxHp),
          w.allReadyLatch ? 1 : 0,
          Math.ceil(w.readyCountdown),
        ],
        pl: [], en: [], ba: [], sh: [], ep: [],
      };

      w.players.forEach(function (p) {
        s.pl.push([
          p.id, p.name, p.colorIdx,
          R(p.x), R(p.z), r2(p.aimX), r2(p.aimZ),
          Math.round(p.hp), p.dead ? 1 : 0,
          p.ready ? 1 : 0, Math.ceil(p.respawn), p.kills,
        ]);
      });

      for (var i = 0; i < w.enemies.length; i++) {
        var e = w.enemies[i];
        if (e.dead) continue;
        s.en.push([e.id, e.k, R(e.x), R(e.z), Math.round(e.hp), Math.round(e.maxHp), e.hitFlash > 0 ? 1 : 0]);
      }

      for (var b = 0; b < w.batteries.length; b++) {
        var bt = w.batteries[b];
        s.ba.push([bt.id, R(bt.x), R(bt.z), Math.round(bt.hp), Math.round(bt.maxHp), bt.alive ? 1 : 0]);
      }

      for (var sh = 0; sh < w.shells.length; sh++) s.sh.push([R(w.shells[sh].x), R(w.shells[sh].z), w.shells[sh].color]);
      for (var ep = 0; ep < w.eprojs.length; ep++) s.ep.push([R(w.eprojs[ep].x), R(w.eprojs[ep].z), w.eprojs[ep].color]);

      if (opts.turrets) {
        s.tu = [];
        for (var t = 0; t < w.turrets.length; t++) {
          var tt = w.turrets[t];
          s.tu.push([tt.id, tt.k, R(tt.x), R(tt.z), Math.round(tt.hp), Math.round(tt.maxHp), r2(tt.aim || 0)]);
        }
      }
      if (opts.fx && w.fx.length) s.fx = w.fx.slice(0, opts.online ? 40 : 80);
      return s;
    },

    apply: function (s, view) {
      if (!s || s.t !== 's') return;
      var p = s.p;
      view.phase = DP.PHASE_BY_CODE[p[3]] || 'wave';
      view.round = p[0];
      view.wave = p[1];
      view.wavesTotal = p[2];
      view.phaseTime = p[4];
      view.money = p[5];
      view.kills = p[6];
      view.enemiesLeft = p[7];
      view.core.shield = p[8];
      view.core.maxShield = p[9];
      view.core.hp = p[10];
      view.core.maxHp = p[11];
      view.allReadyLatch = !!p[12];
      view.readyCountdown = p[13];
      view.revision++;

      var i, arr = s.pl || [];
      for (i = 0; i < arr.length; i++) {
        var d = arr[i];
        var v = view.findPlayer(d[0]);
        if (!v) { v = {}; view.players.push(v); }
        v.id = d[0]; v.name = d[1]; v.colorIdx = d[2];
        v.tx = d[3]; v.tz = d[4];
        if (v.x == null) { v.x = v.tx; v.z = v.tz; }
        v.aimX = d[5]; v.aimZ = d[6];
        v.hp = d[7]; v.maxHp = CFG.PLAYER_HP;
        v.dead = !!d[8]; v.ready = !!d[9]; v.respawn = d[10]; v.kills = d[11];
      }
      view.prunePlayers(arr.map(function (x) { return x[0]; }));

      arr = s.en || [];
      for (i = 0; i < arr.length; i++) {
        var de = arr[i];
        var ev = view.findEnemy(de[0]);
        if (!ev) { ev = {}; view.enemies.push(ev); ev.x = de[2]; ev.z = de[3]; }
        ev.id = de[0]; ev.k = de[1];
        ev.tx = de[2]; ev.tz = de[3];
        ev.x = ev.x == null ? ev.tx : ev.x;
        ev.z = ev.z == null ? ev.tz : ev.z;
        ev.hp = de[4]; ev.maxHp = de[5]; ev.r = (DP.ENEMIES[de[1]] || { r: 0.8 }).r;
        ev.flash = de[6] ? 1 : 0;
      }
      view.pruneEnemies(arr.map(function (x) { return x[0]; }));

      arr = s.ba || [];
      for (i = 0; i < arr.length; i++) {
        var db = arr[i];
        var bv = null;
        for (var k = 0; k < view.batteries.length; k++) if (view.batteries[k].id === db[0]) bv = view.batteries[k];
        if (!bv) { bv = {}; view.batteries.push(bv); }
        bv.id = db[0]; bv.x = db[1]; bv.z = db[2];
        bv.hp = db[3]; bv.maxHp = db[4]; bv.alive = !!db[5];
      }

      if (s.tu) {
        view.turrets.length = 0;
        for (i = 0; i < s.tu.length; i++) {
          var dt2 = s.tu[i];
          view.turrets.push({
            id: dt2[0], k: dt2[1], x: dt2[2], z: dt2[3],
            hp: dt2[4], maxHp: dt2[5], aim: dt2[6], flash: 0,
          });
        }
      }

      view.shells.length = 0;
      arr = s.sh || [];
      for (i = 0; i < arr.length; i++) view.shells.push({ x: arr[i][0], z: arr[i][1], color: arr[i][2] });

      view.eprojs.length = 0;
      arr = s.ep || [];
      for (i = 0; i < arr.length; i++) view.eprojs.push({ x: arr[i][0], z: arr[i][1], color: arr[i][2] });
    },
  };

  /* --------------------------- View 扩展方法 --------------------------- */
  var View = DP.View;

  View.prototype.findPlayer = function (id) {
    for (var i = 0; i < this.players.length; i++) if (this.players[i].id === id) return this.players[i];
    return null;
  };
  View.prototype.findEnemy = function (id) {
    for (var i = 0; i < this.enemies.length; i++) if (this.enemies[i].id === id) return this.enemies[i];
    return null;
  };
  View.prototype.prunePlayers = function (ids) {
    var keep = {};
    for (var i = 0; i < ids.length; i++) keep[ids[i]] = 1;
    for (var j = this.players.length - 1; j >= 0; j--) {
      if (!keep[this.players[j].id]) this.players.splice(j, 1);
    }
  };
  View.prototype.pruneEnemies = function (ids) {
    var keep = {};
    for (var i = 0; i < ids.length; i++) keep[ids[i]] = 1;
    for (var j = this.enemies.length - 1; j >= 0; j--) {
      if (!keep[this.enemies[j].id]) this.enemies.splice(j, 1);
    }
  };

  View.prototype.smooth = function (dt) {
    var k = 1 - Math.exp(-CFG.NET_INTERP * dt);
    var i;
    for (i = 0; i < this.enemies.length; i++) {
      var e = this.enemies[i];
      if (e.tx == null) continue;
      e.x += (e.tx - e.x) * k;
      e.z += (e.tz - e.z) * k;
      if (e.flash > 0) e.flash -= dt;
    }
    for (i = 0; i < this.players.length; i++) {
      var p = this.players[i];
      if (p.tx == null) continue;
      p.x += (p.tx - p.x) * k;
      p.z += (p.tz - p.z) * k;
    }
  };

  /* --------------------------- 本地预测 --------------------------- */
  function Predictor() {
    this.x = 0;
    this.z = 0;
    this.active = false;
  }
  Predictor.prototype.reset = function (x, z) {
    this.x = x; this.z = z; this.active = true;
  };
  Predictor.prototype.step = function (dt, mx, mz) {
    var fake = { x: this.x, z: this.z };
    DP.playerMove(fake, dt, mx, mz);
    this.x = fake.x;
    this.z = fake.z;
  };
  Predictor.prototype.correct = function (ax, az, dt) {
    var dx = ax - this.x, dz = az - this.z;
    var d2 = dx * dx + dz * dz;
    if (d2 > 16) { this.x = ax; this.z = az; return true; }
    var k = 1 - Math.exp(-9 * dt);
    this.x += dx * k;
    this.z += dz * k;
    return false;
  };
  DP.Predictor = Predictor;
})();




