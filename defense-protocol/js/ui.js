/* =====================================================================
 * 界面层：HUD、炮台栏、玩家列表、名字浮层、大厅、结算
 * ===================================================================== */
(function () {
  'use strict';
  var DP = window.DP;
  var U = DP.U;
  var CFG = DP.CFG;

  var UI = (DP.UI = {});

  var el = {};
  var cache = {};
  var toastTimer = null;
  var nameTags = {};

  UI.init = function (app) {
    UI.app = app;
    el.hud = U.$('#hud');
    el.round = U.$('#hud-round');
    el.wave = U.$('#hud-wave');
    el.left = U.$('#hud-left');
    el.phaseLabel = U.$('#phase-label');
    el.timer = U.$('#phase-timer');
    el.ready = U.$('#btn-ready');
    el.playerList = U.$('#player-list');
    el.netInfo = U.$('#net-info');
    el.shieldFill = U.$('#shield-fill');
    el.shieldText = U.$('#shield-text');
    el.hpFill = U.$('#corehp-fill');
    el.hpText = U.$('#corehp-text');
    el.batDots = U.$('#battery-dots');
    el.money = U.$('#money-val');
    el.moneyPanel = U.$('.moneypanel');
    el.bar = U.$('#turretbar');
    el.toast = U.$('#toast');
    el.namelayer = U.$('#namelayer');
    el.overlay = U.$('#overlay');
    el.views = {
      loading: U.$('#view-loading'),
      lobby: U.$('#view-lobby'),
      over: U.$('#view-over'),
    };
    el.lobby = {
      name: U.$('#input-name'),
      code: U.$('#input-code'),
      server: U.$('#input-server'),
      single: U.$('#btn-single'),
      net: U.$('#lobby-net'),
      create: U.$('#btn-create'),
      join: U.$('#btn-join'),
      serverApply: U.$('#btn-server-apply'),
      serverRow: U.$('#server-row'),
      hint: U.$('#net-hint'),
      room: U.$('#lobby-room'),
      roomCode: U.$('#room-code'),
      roomPlayers: U.$('#room-players'),
      roomHint: U.$('#room-hint'),
      start: U.$('#btn-start'),
      leave: U.$('#btn-leave'),
      copy: U.$('#btn-copy'),
      body: U.$('#lobby-single'),
    };
    el.modeBtns = { online: U.$('#btn-mode-online'), lan: U.$('#btn-mode-lan') };
    el.corePointer = U.$('#core-pointer');
    if (el.corePointer) {
      el.cpArrow = el.corePointer.querySelector('.cp-arrow');
      el.cpText = el.corePointer.querySelector('.cp-text');
    }
    el.over = {
      title: U.$('#over-title'),
      sub: U.$('#over-sub'),
      stats: U.$('#over-stats'),
      restart: U.$('#btn-restart'),
      back: U.$('#btn-back'),
    };

    UI.buildTurretBar();
    UI._bind();
    UI._restoreName();
  };

  /* ------------------------------ 事件绑定 ------------------------------ */
  UI._bind = function () {
    var app = UI.app;

    el.ready && U.on(el.ready, 'click', function () { app.toggleReady(); });

    U.on(el.lobby.single, 'click', function () { app.startSingle(); });
    if (el.modeBtns.online) U.on(el.modeBtns.online, 'click', function () { app.setNetMode('online'); });
    if (el.modeBtns.lan) U.on(el.modeBtns.lan, 'click', function () { app.setNetMode('lan'); });
    U.on(el.lobby.create, 'click', function () { app.createRoom(); });
    U.on(el.lobby.join, 'click', function () { app.joinRoom(el.lobby.code.value); });
    U.on(el.lobby.code, 'keydown', function (e) {
      if (e.key === 'Enter') app.joinRoom(el.lobby.code.value);
    });
    U.on(el.lobby.name, 'change', function () { UI._saveName(el.lobby.name.value); });
    U.on(el.lobby.serverApply, 'click', function () {
      var v = (el.lobby.server.value || '').trim();
      if (v) app.setServerUrl(v);
      UI.toast('服务器地址已更新', 'good');
    });
    U.on(el.lobby.start, 'click', function () { app.hostStart(); });
    U.on(el.lobby.leave, 'click', function () { app.leaveRoom(); });
    U.on(el.lobby.copy, 'click', function () { UI._copyInvite(); });

    U.on(el.over.restart, 'click', function () { app.restart(); });
    U.on(el.over.back, 'click', function () { app.backToLobby(); });

    U.on(window, 'resize', function () { UI._clearNameTagsIfNeeded(true); });
  };

  UI._restoreName = function () {
    var n = '';
    try { n = localStorage.getItem('dp_name') || ''; } catch (e) {}
    if (!n) n = '指挥官' + (100 + Math.floor(Math.random() * 900));
    el.lobby.name.value = n;
  };
  UI._saveName = function (v) {
    try { localStorage.setItem('dp_name', v); } catch (e) {}
  };
  UI.getPlayerName = function () {
    return (el.lobby.name && el.lobby.name.value.trim()) || '指挥官';
  };

  UI._copyInvite = function () {
    var code = UI.app.roomCode || '';
    var url = location.origin + location.pathname + '?room=' + code;
    var done = function () { UI.toast('邀请链接已复制', 'good'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(done, function () {
        UI.toast('复制失败，请手动复制：' + url, 'warn');
      });
    } else {
      var tmp = document.createElement('input');
      tmp.value = url;
      document.body.appendChild(tmp);
      tmp.select();
      try { document.execCommand('copy'); done(); } catch (e) { UI.toast('请手动复制：' + url, 'warn'); }
      document.body.removeChild(tmp);
    }
  };

  /* ------------------------------ 炮台栏 ------------------------------ */
  UI.buildTurretBar = function () {
    var bar = el.bar;
    bar.innerHTML = '';

    // 删除工具
    var del = document.createElement('button');
    del.className = 'tbtn del';
    del.dataset.tool = '-1';
    del.innerHTML = '<span class="ic">✕</span><span class="nm">删除</span><span class="hk">X</span>';
    del.title = '删除炮台（返还全部资金）';
    U.on(del, 'click', function (e) {
      e.stopPropagation();
      UI.app.selectTool(UI.app.selectedTool === -1 ? null : -1);
    });
    bar.appendChild(del);

    var sep = document.createElement('div');
    sep.className = 'tbtn sep';
    bar.appendChild(sep);

    DP.TURRETS.forEach(function (def, i) {
      var b = document.createElement('button');
      b.className = 'tbtn';
      b.dataset.tool = String(i);
      b.style.color = def.cssColor;
      b.innerHTML =
        '<span class="ic">' + def.icon + '</span>' +
        '<span class="nm" style="color:#dcecff">' + def.name + '</span>' +
        '<span class="cost">◈' + def.cost + '</span>' +
        '<span class="hk">' + (i + 1) + '</span>';
      b.title = def.name + '：' + def.desc + '（花费 ' + def.cost + '）';
      U.on(b, 'click', function (e) {
        e.stopPropagation();
        UI.app.selectTool(UI.app.selectedTool === i ? null : i);
      });
      bar.appendChild(b);
    });
  };

  UI.refreshToolButtons = function (selected, money) {
    var btns = el.bar.querySelectorAll('.tbtn[data-tool]');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var t = parseInt(b.dataset.tool, 10);
      b.classList.toggle('sel', t === selected);
      if (t >= 0) {
        var cost = DP.TURRETS[t] ? DP.TURRETS[t].cost : 0;
        b.classList.toggle('poor', money < cost);
      }
    }
  };

  /* ------------------------------ 视图切换 ------------------------------ */
  UI.showView = function (name) {
    Object.keys(el.views).forEach(function (k) {
      el.views[k].classList.toggle('hidden', k !== name);
    });
    el.overlay.classList.toggle('hidden', !name);
    if (name !== 'lobby') UI._clearNameTagsIfNeeded(true);
  };
  UI.hideOverlay = function () {
    el.overlay.classList.add('hidden');
  };
  UI.setHudVisible = function (v) {
    el.hud.classList.toggle('hidden', !v);
  };

  /* ------------------------------ 大厅同步 ------------------------------ */
  UI.syncLobby = function (app) {
    var netOk = DP.Net.supported();
    var mode = app.netMode || 'online';

    el.lobby.net.classList.toggle('hidden', !netOk);
    el.lobby.single.classList.toggle('hidden', !!app.inRoom);
    el.lobby.room.classList.toggle('hidden', !app.inRoom);

    if (el.modeBtns.online) {
      el.modeBtns.online.classList.toggle('active', mode === 'online');
      el.modeBtns.lan.classList.toggle('active', mode === 'lan');
      el.modeBtns.lan.disabled = !app.lanAvailable;
      el.modeBtns.lan.title = app.lanAvailable ? '' : '需要通过 start.bat 启动本地服务器才能用局域网模式';
    }
    el.lobby.serverRow.classList.toggle('hidden', !(mode === 'lan' && app.lanAvailable));
    if (app.serverUrl) el.lobby.server.value = app.serverUrl;

    if (!netOk) {
      el.lobby.hint.innerHTML =
        '<span class="warn">当前浏览器不支持 WebSocket，无法联机。</span>';
      return;
    }
    if (app.inRoom) { el.lobby.hint.innerHTML = ''; return; }

    var maxN = app.net ? app.net.maxPlayers : CFG.MAX_PLAYERS;
    if (mode === 'online') {
      el.lobby.hint.innerHTML =
        '通过免费公共消息服务器中转，<b>任意网络</b>下都能一起玩。<br>' +
        '房主点「创建房间」，把 <b>5 位邀请码</b>发给朋友即可，最多 <b>' + maxN + '</b> 人。<br>' +
        '<span class="warn">公共服务器为公益免费服务，延迟约 0.1~0.3 秒；同一 WiFi 建议改用局域网模式。</span>';
    } else if (app.lanAvailable) {
      el.lobby.hint.innerHTML =
        '同一 WiFi 下的朋友，用浏览器打开 <b>' + location.host + '</b> 后输入邀请码即可加入，最多 <b>' + maxN + '</b> 人。<br>' +
        '局域网模式走自己的服务器，延迟最低、最稳定。';
    } else {
      el.lobby.hint.innerHTML =
        '<span class="warn">没有检测到本地服务器。</span> 局域网模式需要先双击运行 <b>start.bat</b>' +
        '（或执行 <b>node server.js</b>），再打开它给出的地址。<br>' +
        '如果只是想和朋友一起玩，直接用上面的<b>在线联机</b>即可。';
    }
  };

  UI.updateRoom = function (app) {
    if (!app.inRoom || !app.net) return;
    var room = app.net.room;
    if (!room) return;
    el.lobby.roomCode.textContent = room.code;
    el.lobby.start.classList.toggle('hidden', !app.net.isHost);

    var html = '';
    var list = room.players || [];
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      var col = DP.PLAYER_COLORS[i % DP.PLAYER_COLORS.length];
      html += '<div class="rp">' +
        '<span class="dot" style="background:' + col.css + ';color:' + col.css + '"></span>' +
        '<span class="nm">' + escapeHtml(p.name) + '</span>' +
        (p.id === app.net.id ? '<span class="tag">我</span>' : '') +
        (p.host ? '<span class="tag">房主</span>' : '') +
        '</div>';
    }
    var max = room.maxPlayers || CFG.MAX_PLAYERS;
    for (var k = list.length; k < max; k++) {
      html += '<div class="rp empty">等待玩家加入…</div>';
    }
    el.lobby.roomPlayers.innerHTML = html;
    el.lobby.roomHint.innerHTML = app.net.isHost
      ? '把邀请码或链接发给朋友（同一局域网）。满员或开始后可继续等待，游戏开始后将不再接收新玩家。'
      : '等待房主开始游戏…';
  };

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  /* ------------------------------ HUD 更新 ------------------------------ */
  UI.updateHud = function (view, app) {
    var i;

    // 轮次 / 波次
    setText(el.round, view.round);
    setText(el.wave, view.phase === 'wave' ? view.wave + ' / ' + view.wavesTotal : '— / ' + view.wavesTotal);
    setText(el.left, view.phase === 'wave' ? view.enemiesLeft : '—');

    // 阶段计时
    var label = '', timer = '', timerCls = '';
    if (view.phase === 'prep') {
      label = '准备阶段';
      if (view.readyCountdown > 0) {
        timer = String(Math.max(1, Math.ceil(view.readyCountdown)));
        timerCls = 'counting';
        label = '全员就绪 · 即将开始';
      } else {
        timer = U.fmtTime(view.phaseTime);
        timerCls = view.phaseTime < 20 ? 'warn' : '';
      }
    } else if (view.phase === 'wave') {
      label = '第 ' + view.round + ' 轮 · 第 ' + view.wave + ' 波';
      timer = '×' + view.enemiesLeft;
      timerCls = '';
    } else if (view.phase === 'over') {
      label = '战斗结束';
      timer = '—';
    }
    setText(el.phaseLabel, label);
    setText(el.timer, timer);
    var wantCls = 'timer ' + timerCls;
    if (el.timer.className !== wantCls) el.timer.className = wantCls;

    // 准备按钮
    var me = view.findPlayer ? view.findPlayer(app.localId) : null;
    var showReady = view.phase === 'prep';
    el.ready.classList.toggle('hidden', !showReady);
    if (showReady) {
      if (view.allReadyLatch) {
        el.ready.textContent = '已全员就绪';
        el.ready.className = 'btn-ready locked';
        el.ready.disabled = true;
      } else {
        var isReady = me && me.ready;
        el.ready.textContent = isReady ? '取消准备' : '准备就绪';
        el.ready.className = 'btn-ready' + (isReady ? ' ready' : '');
        el.ready.disabled = false;
      }
    }

    // 护盾 / 核心
    var sPct = view.core.maxShield > 0 ? (view.core.shield / view.core.maxShield) * 100 : 0;
    var hPct = view.core.maxHp > 0 ? (view.core.hp / view.core.maxHp) * 100 : 0;
    if (cache.sPct !== sPct) {
      cache.sPct = sPct;
      el.shieldFill.style.width = Math.max(0, sPct).toFixed(1) + '%';
      setText(el.shieldText, Math.round(view.core.shield));
    }
    if (cache.hPct !== hPct) {
      cache.hPct = hPct;
      el.hpFill.style.width = Math.max(0, hPct).toFixed(1) + '%';
      setText(el.hpText, Math.round(view.core.hp));
    }

    // 电池组指示灯
    if (cache.batSig !== (cache.batSig = view.batteries.length)) {
      el.batDots.innerHTML = '';
      for (i = 0; i < view.batteries.length; i++) {
        var d = document.createElement('div');
        d.className = 'bat-dot';
        d.innerHTML = '<div class="b"></div>';
        el.batDots.appendChild(d);
      }
    }
    for (i = 0; i < view.batteries.length; i++) {
      var dot = el.batDots.children[i];
      if (!dot) continue;
      var b = view.batteries[i];
      dot.classList.toggle('off', !b.alive);
      var fill = dot.querySelector('.b');
      if (fill) fill.style.width = Math.max(0, (b.hp / Math.max(1, b.maxHp)) * 100) + '%';
    }

    // 资金
    setText(el.money, view.money);
    UI.refreshToolButtons(app.selectedTool, view.money);

    // 玩家列表
    UI._updatePlayerList(view, app);

    // 网络信息
    if (app.mode === 'client' && app.net) {
      setText(el.netInfo, '联机 · 房间 ' + (app.net.room ? app.net.room.code : '') + ' · ' + app.net.rtt + 'ms');
    } else if (app.mode === 'host' && app.net) {
      setText(el.netInfo, '主机 · 房间 ' + (app.net.room ? app.net.room.code : '') + ' · ' + (view.players.length) + ' 人');
    } else {
      setText(el.netInfo, '单机模式');
    }

    UI._updateNameTags(view, app);
    UI.updateCorePointer(view, app);
  };

  function setText(node, v) {
    if (!node) return;
    var s = String(v);
    if (node.textContent !== s) node.textContent = s;
  }

  UI._updatePlayerList = function (view, app) {
    var sig = view.players.map(function (p) {
      return p.id + '|' + p.name + '|' + p.colorIdx + '|' + (p.ready ? 1 : 0) + '|' + (p.dead ? 1 : 0) + '|' + (p.kills || 0);
    }).join(';') + '|' + view.phase + '|' + (view.allReadyLatch ? 1 : 0);
    if (sig === cache.playerSig) return;
    cache.playerSig = sig;

    var html = '';
    for (var i = 0; i < view.players.length; i++) {
      var p = view.players[i];
      var col = DP.PLAYER_COLORS[p.colorIdx % DP.PLAYER_COLORS.length];
      var isMe = p.id === app.localId;
      var cls = 'pchip' + (p.ready ? ' ready' : '') + (p.dead ? ' dead' : '');
      var status = '';
      if (p.dead) status = '倒下';
      else if (view.phase === 'prep') status = p.ready ? '已准备' : '未准备';
      else status = '击杀 ' + (p.kills || 0);
      html += '<div class="' + cls + '">' +
        '<span class="dot" style="background:' + col.css + ';color:' + col.css + '"></span>' +
        '<span class="nm" style="color:' + (isMe ? '#a8ffe8' : '#dcecff') + '">' + escapeHtml(p.name) + '</span>' +
        '<span class="rk" style="color:' + (p.ready ? '#6cf28a' : '') + '">' + status + '</span>' +
        '</div>';
    }
    el.playerList.innerHTML = html;
  };


  /* ---------------------------- 核心方位指示 ---------------------------- */
  UI.updateCorePointer = function (view, app) {
    var node = el.corePointer;
    if (!node) return;
    if (app.mode === 'menu' || !app.renderer) {
      node.classList.add('hidden');
      return;
    }
    var lp = view.findPlayer ? view.findPlayer(app.localId) : null;
    if (!lp) { node.classList.add('hidden'); return; }

    var s = app.renderer.worldToScreen(0, 2.4, 0);
    var W = window.innerWidth, H = window.innerHeight;
    var safeL = 74, safeR = W - 74, safeT = 92, safeB = H - 96;
    var inside = s.visible && s.x > safeL && s.x < safeR && s.y > safeT && s.y < safeB;
    if (inside) { node.classList.add('hidden'); return; }

    // 摄像机朝向固定：世界 +X -> 屏幕右，世界 +Z -> 屏幕下（压缩约 0.78）
    var dx = -lp.x;
    var dz = -lp.z;
    var sx = dx;
    var sy = dz * 0.78;
    var len = Math.sqrt(sx * sx + sy * sy);
    if (len < 0.5) { node.classList.add('hidden'); return; }
    var ux = sx / len, uy = sy / len;

    var halfW = Math.max(40, W / 2 - 84);
    var halfH = Math.max(40, H / 2 - 110);
    var scale = Math.min(halfW / Math.max(1e-4, Math.abs(ux)), halfH / Math.max(1e-4, Math.abs(uy)));
    var px = W / 2 + ux * scale;
    var py = H / 2 + uy * scale;

    node.classList.remove('hidden');
    node.style.left = px.toFixed(0) + 'px';
    node.style.top = py.toFixed(0) + 'px';
    if (el.cpArrow) el.cpArrow.style.transform = 'rotate(' + (Math.atan2(ux, -uy) * 180 / Math.PI).toFixed(0) + 'deg)';
    if (el.cpText) el.cpText.textContent = Math.round(Math.hypot(lp.x, lp.z));

    var lowShield = view.core.maxShield > 0 && view.core.shield / view.core.maxShield < 0.35;
    var lowHp = view.core.maxHp > 0 && view.core.hp / view.core.maxHp < 0.5;
    node.classList.toggle('danger', lowShield || lowHp);
  };
  /* ------------------------------ 名字浮层 ------------------------------ */
  UI._updateNameTags = function (view, app) {
    var rend = app.renderer;
    if (!rend) return;
    var seen = {};
    var w = window.innerWidth, h = window.innerHeight;

    for (var i = 0; i < view.players.length; i++) {
      var p = view.players[i];
      if (p.dead) { seen[p.id] = 1; if (nameTags[p.id]) nameTags[p.id].style.opacity = '0'; continue; }
      seen[p.id] = 1;
      var tag = nameTags[p.id];
      if (!tag) {
        tag = document.createElement('div');
        tag.className = 'name-tag';
        el.namelayer.appendChild(tag);
        nameTags[p.id] = tag;
      }
      var isMe = p.id === app.localId;
      tag.classList.toggle('me', isMe);
      if (tag._name !== p.name) { tag._name = p.name; tag.textContent = p.name; }
      var s = rend.worldToScreen(p.x, 2.55, p.z);
      if (!s.visible || s.x < -80 || s.x > w + 80 || s.y < -40 || s.y > h + 40) {
        tag.style.opacity = '0';
        continue;
      }
      tag.style.opacity = '1';
      tag.style.left = s.x.toFixed(1) + 'px';
      tag.style.top = s.y.toFixed(1) + 'px';
    }
    Object.keys(nameTags).forEach(function (id) {
      if (!seen[id]) {
        nameTags[id].remove();
        delete nameTags[id];
      }
    });
  };

  UI._clearNameTagsIfNeeded = function (force) {
    if (!force) return;
    Object.keys(nameTags).forEach(function (id) {
      nameTags[id].remove();
      delete nameTags[id];
    });
  };

  /* ------------------------------ 提示 ------------------------------ */
  UI.toast = function (msg, kind) {
    if (!el.toast) return;
    el.toast.textContent = msg;
    el.toast.className = 'toast show' + (kind ? ' ' + kind : '');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.toast.className = 'toast' + (kind ? ' ' + kind : '');
    }, 1800);
  };

  UI.flashMoney = function () {
    if (!el.moneyPanel) return;
    el.moneyPanel.classList.remove('flash');
    void el.moneyPanel.offsetWidth;
    el.moneyPanel.classList.add('flash');
  };

  /* ------------------------------ 结算 ------------------------------ */
  UI.showGameOver = function (stats) {
    el.over.title.textContent = stats.won ? '防线守住了！' : '核心被摧毁';
    el.over.title.className = 'over-title' + (stats.won ? ' win' : '');
    el.over.sub.textContent = stats.won
      ? '你在所有轮次中活了下来'
      : '防线沦陷 —— 但下一局会更好';

    var items = [
      { k: '坚持轮次', v: stats.round },
      { k: '击杀总数', v: stats.kills },
      { k: '剩余资金', v: stats.money },
    ];
    var html = '';
    for (var i = 0; i < items.length; i++) {
      html += '<div class="stat"><div class="k">' + items[i].k + '</div><div class="v">' + items[i].v + '</div></div>';
    }
    el.over.stats.innerHTML = html;
    UI.showView('over');
  };

  /* ------------------------------ 触屏标记 ------------------------------ */
  UI.setTouchMode = function (on) {
    document.body.classList.toggle('touch-mode', !!on);
  };

  /* ------------------------------ 屏幕阅读层 ------------------------------ */
  UI.getHudInset = function () {
    // 供相机偏移使用：底部炮台栏高度
    var bar = el.bar;
    if (!bar || el.hud.classList.contains('hidden')) return { top: 0, bottom: 0 };
    var r = bar.getBoundingClientRect();
    return { top: 0, bottom: window.innerHeight - r.top + 6 };
  };
})();


