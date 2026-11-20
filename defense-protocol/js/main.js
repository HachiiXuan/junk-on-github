/* =====================================================================
 * 主程序：把渲染、输入、界面、模拟、网络粘在一起
 * ===================================================================== */
(function () {
  'use strict';
  var DP = window.DP;
  var CFG = DP.CFG;
  var U = DP.U;
  var PHASE = DP.PHASE;

  var App = {
    mode: 'menu',          // menu | single | host | client
    world: null,
    view: null,
    renderer: null,
    input: null,
    net: null,
    localId: 'me',
    selectedTool: null,
    serverUrl: '',
    netMode: 'online',      // 'online' | 'lan'
    lanAvailable: false,
    inRoom: false,
    roomCode: '',
    last: 0,
    acc: 0,
    sendAcc: 0,
    snapAcc: 0,
    snapIndex: 0,
    pendingFx: [],
    overShown: false,
    predictor: new DP.Predictor(),
    toastQueue: 0,
  };

  window.App = App; // 方便调试

  /* ============================== 启动 ============================== */
  function installErrorReporter() {
    window.addEventListener('error', function (e) {
      var box = document.getElementById('errdump');
      if (!box) {
        box = document.createElement('pre');
        box.id = 'errdump';
        box.style.cssText = 'position:fixed;left:0;bottom:0;max-width:100%;max-height:38%;overflow:auto;' +
          'background:rgba(60,0,10,.92);color:#ffd6de;font:11px/1.5 monospace;z-index:9999;padding:8px;' +
          'white-space:pre-wrap;border-top:1px solid #ff5577;pointer-events:none';
        document.body.appendChild(box);
      }
      var file = (e.filename || '').split('/').pop();
      box.textContent += '⚠ ' + e.message + '  @' + file + ':' + e.lineno + '\n';
    });
  }

  function boot() {
    if (App._booted) return;
    App._booted = true;
    installErrorReporter();
    var canvas = document.getElementById('game');
    App.canvas = canvas;

    try {
      App.renderer = new DP.Renderer(canvas);
    } catch (e) {
      console.error(e);
      showFatal('你的浏览器无法创建 WebGL 画布，请换用 Chrome / Edge / Safari 最新版。');
      return;
    }

    App.view = new DP.View();

    DP.UI.init(App);
    DP.UI.setTouchMode(('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0 || readQuery('touch') === '1');
    App.input = new DP.Input(App);

    App.debug = readQuery('debug') === '1';
    App.serverUrl = readQuery('server') || DP.Net.defaultUrl();

    // 邀请链接自动填房间号
    var room = readQuery('room');
    if (room) {
      var rc = document.getElementById('input-code');
      if (rc) rc.value = room.toUpperCase();
      App.roomCode = room.toUpperCase();
    }

    DP.UI.syncLobby(App);
    DP.UI.showView('lobby');

    // 探测是否存在本地服务器：有的话优先局域网模式
    var forced = readQuery('mode');
    App.lanDetect = DP.Net.detectLan().then(function (ok) {
      App.lanAvailable = ok;
      App.lanReady = true;
      if (forced === 'online' || forced === 'lan') App.netMode = forced;
      else if (ok && location.protocol === 'http:') App.netMode = 'lan';
      DP.UI.syncLobby(App);
      return ok;
    });
    if (forced === 'online' || forced === 'lan') App.netMode = forced;

    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', function () { setTimeout(onResize, 220); });
    document.addEventListener('visibilitychange', function () {
      App.last = U.now();
    });

    // 首次交互解锁音频
    var unlock = function () {
      DP.Audio.ensure();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', unlock);

    App.last = U.now();
    requestAnimationFrame(frame);

    // 调试/测试用：?auto=1 直接开一局单人游戏
    if (readQuery('auto') === '1') {
      setTimeout(function () { App.startSingle(); }, 120);
    }
    // 调试/测试用：?host=1 自动建房，?autostart=毫秒 到点自动开始
    if (readQuery('host') === '1') {
      (App.lanDetect || Promise.resolve()).then(function () {
      setTimeout(function () {
        connectNet(null);
        var delay = parseInt(readQuery('autostart') || '0', 10);
        if (delay > 0) {
          setTimeout(function () {
            if (App.net && App.net.isHost && App.mode !== 'host') App.hostStart();
            if (readQuery('autoready') === '1') {
              setTimeout(function () { App.toggleReady(); }, 300);
            }
          }, delay);
        }
      }, 400);
      });
    }
    // 演示用：?demo=1 自动摆一圈炮台并准备，方便截图/录屏
    if (readQuery('demo') === '1') {
      setTimeout(function () {
        App.startSingle();
        App.world.money = 260;
        var kinds = [0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 0, 0, 1, 2];
        for (var i = 0; i < kinds.length; i++) {
          var a = (i / kinds.length) * Math.PI * 2;
          App.cmdPlace(kinds[i], Math.cos(a) * 14, Math.sin(a) * 14);
        }
        App.toggleReady();
        if (readQuery('far') === '1') {
          var mp = App.world.players.get('me');
          if (mp) { mp.x = 31; mp.z = 0; }
        }
      }, 150);
    }

    // 淡入
    setTimeout(function () {
      var l = document.getElementById('view-loading');
      if (l) l.classList.add('hidden');
    }, 300);
  }

  function readQuery(k) {
    var m = new RegExp('[?&]' + k + '=([^&]*)').exec(location.search);
    return m ? decodeURIComponent(m[1]) : '';
  }

  function showFatal(msg) {
    var l = document.getElementById('view-loading');
    if (l) {
      l.innerHTML = '<div class="logo">防御协议</div><div class="loading-text" style="max-width:420px;line-height:1.8">' + msg + '</div>';
    }
  }

  function onResize() {
    if (App.renderer) {
      var inset = DP.UI.getHudInset();
      App.renderer.setInsets(inset.top, inset.bottom);
      App.renderer.resize();
    }
    if (App.input) App.input.resize();
  }

  /* ============================== 场景搭建 ============================== */
  function buildWorld(playerList, myId) {
    var w = new DP.World();
    var list = playerList && playerList.length ? playerList : [{ id: myId, name: DP.UI.getPlayerName() }];
    for (var i = 0; i < list.length; i++) {
      w.addPlayer(list[i].id, list[i].name, i);
    }
    App.localId = myId;
    App.world = w;
    App.view = new DP.View();
    App.overShown = false;
    App.pendingFx.length = 0;
    App.predictor.active = false;
    return w;
  }

  function enterGame() {
    DP.UI.hideOverlay();
    DP.UI.setHudVisible(true);
    var inset = DP.UI.getHudInset();
    App.renderer.setInsets(inset.top, inset.bottom);
    App.renderer.resize();
    App.input.resize();
    App.last = U.now();
    App.acc = 0;
    App.sendAcc = 0;
    App.snapAcc = 0;
  }

  /* ============================== 模式 ============================== */
  App.startSingle = function () {
    DP.Audio.ensure();
    App.mode = 'single';
    App.localId = 'me';
    buildWorld([{ id: 'me', name: DP.UI.getPlayerName() }], 'me');
    App.selectedTool = null;
    enterGame();
    DP.UI.toast('回合准备中 · 先建几座炮台', 'good');
  };

  App.setNetMode = function (mode) {
    if (mode === 'lan' && !App.lanAvailable) {
      DP.UI.toast('局域网模式需要先双击 start.bat 启动服务器', 'warn');
      return;
    }
    App.netMode = mode;
    DP.UI.syncLobby(App);
  };

  App.createRoom = function () {
    DP.Audio.ensure();
    if (!DP.Net.supported()) {
      DP.UI.toast('当前浏览器不支持联机', 'warn');
      return;
    }
    if (!App.lanReady && App.lanDetect) {
      DP.UI.toast('正在检测网络环境…');
      App.lanDetect.then(function () { App.createRoom(); });
      return;
    }
    DP.UI.toast('正在创建房间…');
    connectNet(null);
  };

  App.joinRoom = function (code) {
    DP.Audio.ensure();
    if (!DP.Net.supported()) {
      DP.UI.toast('当前浏览器不支持联机', 'warn');
      return;
    }
    if (!App.lanReady && App.lanDetect) {
      DP.UI.toast('正在检测网络环境…');
      App.lanDetect.then(function () { App.joinRoom(code); });
      return;
    }
    var c = (code || '').trim().toUpperCase();
    if (!c) { DP.UI.toast('请输入邀请码', 'warn'); return; }
    DP.UI.toast('正在加入房间 ' + c + '…');
    connectNet(c);
  };

  App.setServerUrl = function (url) {
    App.serverUrl = url.replace(/^http/, 'ws');
    if (App.serverUrl.indexOf('ws') !== 0) App.serverUrl = 'ws://' + App.serverUrl;
    if (!/\/ws$/.test(App.serverUrl)) App.serverUrl = App.serverUrl.replace(/\/+$/, '') + '/ws';
  };

  function connectNet(code, hostRoom) {
    if (App.net) { App.net.close(); App.net = null; }
    var net = new DP.Net();
    App.net = net;
    App.roomCode = code || '';
    App.mode = 'menu';

    net.on('welcome', function () {
      App.inRoom = true;
      App.localId = net.id;
      App.roomCode = net.room ? net.room.code : '';
      DP.UI.syncLobby(App);
      DP.UI.updateRoom(App);
      DP.UI.showView('lobby');
      DP.UI.toast(net.isHost ? '房间已创建：' + App.roomCode : '已加入房间 ' + App.roomCode, 'good');
      if (code) {
        // 自动加入时清掉输入框
        var rc = document.getElementById('input-code');
        if (rc) rc.value = '';
      }
    });

    net.on('room', function () {
      DP.UI.updateRoom(App);
      if (App.mode === 'host') syncHostRoster();
    });

    net.on('msg', function (d, from) {
      if (App.mode === 'host') onHostMessage(d, from);
      else onClientMessage(d, from);
    });

    net.on('error', function (m) {
      DP.UI.toast(m.msg || '联机出错了', 'warn');
    });

    net.on('hostchanged', function (m) {
      if (App.mode === 'client') {
        DP.UI.toast('房主已离开，房间重置', 'warn');
        App.mode = 'menu';
        App.inRoom = true;
        DP.UI.setHudVisible(false);
        DP.UI.showView('lobby');
        DP.UI.syncLobby(App);
        DP.UI.updateRoom(App);
      }
    });

    net.on('close', function () {
      if (App.inRoom) {
        DP.UI.toast('与服务器的连接已断开', 'warn');
      }
      App.inRoom = false;
      if (App.mode === 'client' || App.mode === 'host') {
        App.mode = 'menu';
        DP.UI.setHudVisible(false);
        DP.UI.showView('lobby');
      }
      DP.UI.syncLobby(App);
    });

    net.connect({
      mode: App.netMode,
      url: App.serverUrl,
      name: DP.UI.getPlayerName(),
      room: code || null,
      hostRoom: hostRoom || readQuery('hostroom') || null,
    }).catch(function (err) {
      DP.UI.toast(err.message || '连接失败', 'warn');
      App.inRoom = false;
      App.net = null;
      DP.UI.syncLobby(App);
    });
  }

  App.leaveRoom = function () {
    if (App.net) { App.net.close(); App.net = null; }
    App.inRoom = false;
    App.roomCode = '';
    App.mode = 'menu';
    DP.UI.syncLobby(App);
    DP.UI.showView('lobby');
    DP.UI.setHudVisible(false);
  };

  /* --------------------------- 房主：开始游戏 --------------------------- */
  App.hostStart = function () {
    if (!App.net || !App.net.isHost) return;
    var players = (App.net.room && App.net.room.players) || [];
    if (!players.length) players = [{ id: App.net.id, name: DP.UI.getPlayerName() }];

    App.net.start(); // 通知服务器锁定房间
    App.net.relay({ t: 'start', players: players.map(function (p) { return { id: p.id, name: p.name }; }) });

    App.mode = 'host';
    buildWorld(players, App.net.id);
    App.selectedTool = null;
    enterGame();
    DP.UI.toast('房间已锁定 · 游戏开始', 'good');
  };

  /** 房主在游戏中：把玩家的加入/离开同步到世界 */
  function syncHostRoster() {
    if (!App.net || !App.world) return;
    var room = App.net.room;
    if (!room) return;
    var ids = {};
    room.players.forEach(function (p) {
      ids[p.id] = p;
      if (!App.world.players.has(p.id)) {
        App.world.addPlayer(p.id, p.name, App.world.playerOrder.length);
        DP.UI.toast(p.name + ' 加入了战场', 'good');
      }
    });
    var gone = [];
    App.world.players.forEach(function (p, id) {
      if (!ids[id] && id !== App.localId) gone.push(id);
    });
    gone.forEach(function (id) {
      var p = App.world.players.get(id);
      if (p) DP.UI.toast(p.name + ' 离开了战场', 'warn');
      App.world.removePlayer(id);
    });
  }

  function onHostMessage(d, from) {
    if (!d || !App.world) return;
    switch (d.t) {
      case 'i':
        App.world.setInput(from, d);
        break;
      case 'c': {
        var res = App.world.handleCommand(from, d);
        if (res && res.ok === false) {
          App.net.relay({ t: 'err', to: from, msg: res.reason || '操作失败' });
        }
        break;
      }
      case 'pi':
        App.net.relay({ t: 'po', to: from, ts: d.ts });
        break;
      case 'restart':
        App.restart();
        break;
      default:
        break;
    }
  }

  /* --------------------------- 客户端 --------------------------- */
  function onClientMessage(d) {
    if (!d) return;
    switch (d.t) {
      case 's':
        if (App.view) {
          DP.Snapshot.apply(d, App.view);
          if (d.fx && App.renderer) {
            App.renderer.pushFx(d.fx);
            playFxAudio(d.fx);
          }
        }
        break;
      case 'start':
        App.mode = 'client';
        App.localId = (App.net && App.net.id) || App.localId;
        App.selectedTool = null;
        App.view = new DP.View();
        App.overShown = false;
        App.predictor.active = false;
        enterGame();
        DP.UI.toast('战斗开始！', 'good');
        break;
      case 'err':
        if (!d.to || d.to === (App.net && App.net.id)) DP.UI.toast(d.msg || '操作失败', 'warn');
        break;
      case 'po':
        if (App.net && d.ts) App.net.rtt = Math.round(U.now() - d.ts);
        break;
      default:
        break;
    }
  }

  /* ============================== 操作 ============================== */
  App.selectTool = function (i) {
    if (i === null || i === undefined) {
      App.selectedTool = null;
    } else {
      if (App.selectedTool === i) { App.selectedTool = null; }
      else {
        App.selectedTool = i;
        if (i === -1) DP.UI.toast('删除模式：点击炮台拆除');
        else if (DP.TURRETS[i]) DP.UI.toast(DP.TURRETS[i].name + '塔 · 点击场地放置');
      }
    }
    DP.UI.refreshToolButtons(App.selectedTool, App.view ? App.view.money : 0);
    if (App.input) App.input.placing = null;
  };

  App.toggleReady = function () {
    var me = getLocalPlayer();
    if (!me) return;
    var target = !me.ready;
    if (App.mode === 'client') {
      if (App.net) App.net.relay({ t: 'c', c: 'ready', v: target });
    } else if (App.world) {
      var r = App.world.setReady(App.localId, target);
      if (r && r.ok === false && r.reason) DP.UI.toast(r.reason, 'warn');
      else if (r && r.ok) DP.Audio.ready();
    }
  };

  App.cmdPlace = function (k, x, z) {
    var def = DP.TURRETS[k];
    if (!def) return;
    var money = App.mode === 'client' ? (App.view ? App.view.money : 0) : (App.world ? App.world.money : 0);
    if (money < def.cost) {
      DP.UI.toast('资金不足（需要 ' + def.cost + '）', 'warn');
      DP.Audio.error();
      return;
    }
    if (App.mode === 'client') {
      if (App.net) App.net.relay({ t: 'c', c: 'place', k: k, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 });
      return;
    }
    if (!App.world) return;
    var res = App.world.placeTurret(App.localId, k, x, z);
    if (!res.ok) {
      DP.UI.toast(res.reason || '无法放置', 'warn');
      DP.Audio.error();
    } else {
      DP.Audio.place();
      DP.UI.refreshToolButtons(App.selectedTool, App.view.money);
    }
  };

  App.cmdDelete = function (x, z) {
    if (App.mode === 'client') {
      if (App.net) App.net.relay({ t: 'c', c: 'del', x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 });
      return;
    }
    if (!App.world) return;
    var res = App.world.deleteTurret(App.localId, x, z);
    if (!res.ok) {
      DP.UI.toast(res.reason || '这里没有炮台', 'warn');
      DP.Audio.error();
    } else {
      DP.Audio.remove();
    }
  };

  App.checkPlace = function (x, z) {
    if (App.mode !== 'client' && App.world) return App.world.canPlaceAt(x, z);
    if (!App.view) return { ok: false };
    return DP.placeCheck(x, z, App.view.turrets, App.view.batteries);
  };

  function getLocalPlayer() {
    if (App.mode === 'client' && App.view) return App.view.findPlayer(App.localId);
    if (App.world) return App.world.players.get(App.localId);
    return null;
  }

  /* ============================== 结束/重开 ============================== */
  App.restart = function () {
    if (App.mode === 'single') {
      App.startSingle();
    } else if (App.mode === 'host') {
      var list = [];
      App.world.players.forEach(function (p) { list.push({ id: p.id, name: p.name }); });
      buildWorld(list, App.localId);
      App.net && App.net.relay({ t: 'start', players: list });
      enterGame();
      DP.UI.toast('新的一局开始', 'good');
    } else if (App.mode === 'client') {
      if (App.net) App.net.relay({ t: 'restart' });
      DP.UI.toast('已请求房主重新开始');
    }
  };

  App.backToLobby = function () {
    if (App.mode === 'single') {
      App.mode = 'menu';
      App.world = null;
      DP.UI.setHudVisible(false);
      DP.UI.syncLobby(App);
      DP.UI.showView('lobby');
    } else {
      App.leaveRoom();
    }
  };

  function showGameOver(view) {
    if (App.overShown) return;
    App.overShown = true;
    DP.UI.showGameOver({
      round: view.round,
      kills: view.kills,
      money: view.money,
      won: false,
    });
    DP.Audio.lose();
  }

  /* ============================== 音效映射 ============================== */
  var fxAudioBudget = 0;
  function playFxAudio(fxList) {
    var now = U.now();
    var gate = now >= fxAudioBudget;
    if (gate) fxAudioBudget = now + 90;
    for (var i = 0; i < fxList.length; i++) {
      var f = fxList[i];
      switch (f.t) {
        case 'shot':
          if (f.src === 'p') DP.Audio.shoot();
          break;
        case 'boom':
          if (gate) DP.Audio.boom(!!f.big);
          break;
        case 'place': DP.Audio.place(); break;
        case 'del': DP.Audio.remove(); break;
        case 'bbreak': DP.Audio.boom(true); break;
        case 'corehit': if (gate) DP.Audio.hit(); break;
        case 'wave': DP.Audio.wave(); break;
        case 'roundmoney':
          DP.UI.toast('第 ' + f.round + ' 轮结算 · 资金 +' + f.amount, 'good');
          DP.UI.flashMoney();
          DP.Audio.ready();
          break;
        case 'batteryback': break;
        case 'allready': DP.Audio.alarm(); break;
        case 'tbreak': if (gate) DP.Audio.boom(false); break;
        default: break;
      }
    }
  }

  /* ============================== 主循环 ============================== */
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = (now - App.last) / 1000;
    App.last = now;
    if (!isFinite(dt) || dt < 0) dt = 0;
    if (dt > 0.12) dt = 0.12;

    App.frames = (App.frames || 0) + 1;
    step(dt);

    if (App.debug) {
      document.title = 't=' + (App.world ? App.world.time.toFixed(1) : '0') +
        ' f=' + App.frames +
        ' ph=' + (App.view ? App.view.phase : '-') +
        ' en=' + (App.view ? App.view.enemies.length : 0) +
        ' money=' + (App.view ? App.view.money : 0);
    }
  }

  function step(dt) {
    var view = App.view;

    if (App.mode === 'single' || App.mode === 'host') {
      stepAuthority(dt);
    } else if (App.mode === 'client') {
      stepClient(dt);
    }

    if (App.world && (App.mode === 'single' || App.mode === 'host')) {
      view.fromWorld(App.world);
    }

    if (view && App.renderer) {
      var lp = getLocalPlayer();
      var uiState = App.input ? App.input.getUiState(lp) : null;
      App.renderer.update(view, dt, App.localId, uiState);
      App.renderer.render(dt);
    }
    if (view && App.mode !== 'menu') {
      DP.UI.updateHud(view, App);
      if (view.phase === 'over') showGameOver(view);
    }
  }

  function isOnline() { return App.net && App.net.mode === 'online'; }

  function stepAuthority(dt) {
    var w = App.world;
    if (!w) return;

    // 本机输入
    var lp = w.players.get(App.localId);
    if (lp && App.input) {
      var inp = App.input.sample(lp);
      w.setInput(App.localId, inp);
    }

    // 固定步长推进
    App.acc += dt;
    var fixed = 1 / 60;
    var guard = 0;
    while (App.acc >= fixed && guard++ < 6) {
      w.update(fixed);
      App.acc -= fixed;
    }
    if (guard >= 6) App.acc = 0;

    // 特效
    if (w.fx.length) {
      var fx = w.fx;
      w.fx = [];
      App.renderer.pushFx(fx);
      playFxAudio(fx);
      if (App.mode === 'host' && App.net) {
        for (var i = 0; i < fx.length; i++) App.pendingFx.push(fx[i]);
        if (App.pendingFx.length > 120) App.pendingFx.splice(0, App.pendingFx.length - 120);
      }
    }

    // 网络广播
    if (App.mode === 'host' && App.net && App.net.connected) {
      App.snapAcc += dt;
      var snapHz = isOnline() ? CFG.NET_SNAPSHOT_HZ_ONLINE : CFG.NET_SNAPSHOT_HZ;
      if (App.snapAcc >= 1 / snapHz) {
        App.snapAcc = 0;
        App.snapIndex++;
        var opts = { turrets: App.snapIndex % 5 === 0, fx: true, online: isOnline() };
        var snap = DP.Snapshot.encode(w, opts);
        if (App.pendingFx.length) snap.fx = App.pendingFx.splice(0, App.pendingFx.length);
        App.net.relay(snap);
      }
    }

    // 房主自己也需要处理指令的失败提示（已在 App.cmdPlace 里做了）
  }

  function stepClient(dt) {
    var view = App.view;
    if (!view) return;

    var lp = view.findPlayer(App.localId);
    var inp = null;
    if (lp && App.input) inp = App.input.sample(lp);

    // 自身位置预测
    if (lp && !lp.dead && inp) {
      if (!App.predictor.active) App.predictor.reset(lp.x || 0, lp.z || 0);
      App.predictor.step(dt, inp.mx, inp.mz);
      if (lp.tx != null) App.predictor.correct(lp.tx, lp.tz, dt);
      lp.x = App.predictor.x;
      lp.z = App.predictor.z;
      lp.aimX = inp.ax;
      lp.aimZ = inp.az;
    } else if (lp && lp.tx != null) {
      App.predictor.reset(lp.tx, lp.tz);
    }

    // 其他实体平滑
    var k = 1 - Math.exp(-CFG.NET_INTERP * dt);
    for (var i = 0; i < view.enemies.length; i++) {
      var e = view.enemies[i];
      if (e.tx == null) continue;
      e.x += (e.tx - e.x) * k;
      e.z += (e.tz - e.z) * k;
      if (e.flash > 0) e.flash -= dt;
    }
    for (var j = 0; j < view.players.length; j++) {
      var p = view.players[j];
      if (p.id === App.localId || p.tx == null) continue;
      p.x += (p.tx - p.x) * k;
      p.z += (p.tz - p.z) * k;
    }

    // 发送输入
    if (App.net && App.net.connected && inp) {
      App.sendAcc += dt;
      var inHz = isOnline() ? CFG.NET_INPUT_HZ_ONLINE : CFG.NET_INPUT_HZ;
      if (App.sendAcc >= 1 / inHz) {
        App.sendAcc = 0;
        App.net.relay({ t: 'i', mx: +inp.mx.toFixed(3), mz: +inp.mz.toFixed(3), ax: +inp.ax.toFixed(3), az: +inp.az.toFixed(3), f: inp.fire });
      }
    }
  }

  /* ============================== 页面事件 ============================== */
  document.addEventListener('DOMContentLoaded', boot);

  if (document.readyState === 'interactive' || document.readyState === 'complete') {
    boot();
  }
})();









