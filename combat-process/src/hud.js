// ---------------------------------------------------------------------------
// COMBAT PROCESS — HUD, menus, overlays
// ---------------------------------------------------------------------------
import { t, getLang, sectorName, weaponName, skillName, setLang } from './i18n.js';
import { ENEMY_DEFS } from './enemies.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class HUD {
  constructor(opts = {}) {
    this.root = document.getElementById('ui');
    this.fxLayer = document.getElementById('fx-layer');
    this.onResume = opts.onResume || (() => {});
    this.onRestart = opts.onRestart || (() => {});
    this.onBios = opts.onBios || (() => {});
    this.onLanguage = opts.onLanguage || (() => {});
    this.onSensitivity = opts.onSensitivity || (() => {});
    this.onVolume = opts.onVolume || (() => {});
    this.onMute = opts.onMute || (() => {});
    this.onEngage = opts.onEngage || (() => {});
    this.onRetry = opts.onRetry || (() => {});
    this.onFullReboot = opts.onFullReboot || (() => {});
    this.muted = false;
    this.sensitivity = 1;
    this.volume = 65;
    this._cache = {};
    this._objective = '';
    this._objectiveOpen = false;
    this._lastHit = 0;
    this._lastLog = '';
    this._buildEffects();
    this._build();
    this.applyLanguage();
  }

  _buildEffects() {
    const damage = document.createElement('div');
    damage.className = 'damage';
    const flash = document.createElement('div');
    flash.className = 'flash';
    const tint = document.createElement('div');
    tint.className = 'skill-tint';
    const aim = document.createElement('div');
    aim.className = 'aim-pulse';
    const dash = document.createElement('div');
    dash.className = 'dash-veil';
    const slash = document.createElement('div');
    slash.className = 'slash-veil';
    const timeTint = document.createElement('div');
    timeTint.className = 'time-tint';
    const timeVeil = document.createElement('div');
    timeVeil.className = 'time-veil';
    this.fxLayer.appendChild(tint);
    this.fxLayer.appendChild(aim);
    this.fxLayer.appendChild(timeTint);
    this.fxLayer.appendChild(dash);
    this.fxLayer.appendChild(slash);
    this.fxLayer.appendChild(timeVeil);
    this.fxLayer.appendChild(damage);
    this.fxLayer.appendChild(flash);
    this.damageEl = damage;
    this.flashEl = flash;
    this.tintEl = tint;
    this.aimEl = aim;
    this.dashEl = dash;
    this.slashEl = slash;
    this.timeEl = timeTint;
    this.timeVeil = timeVeil;
  }

  _build() {
    this.root.innerHTML = `
      <div id="hud">
        <div class="hud-top">
          <div class="floor-block">
            <div class="floor-num" id="floor-num">01</div>
            <div class="floor-label">
              <div class="k" data-i18n="hud.floor">FLOOR</div>
              <div class="v" id="sector-name">COOLANT SPINE</div>
              <div class="sector" id="sector-code">SECTOR 01</div>
            </div>
          </div>
          <div class="hud-right">
            <div class="mode-tag hidden" id="mode-tag" data-i18n="ui.mode.whitebox">WHITEBOX // DEBUG</div>
            <div class="hud-stat" id="stat-wave">WAVE <b>1/3</b></div>
            <div class="hud-stat" id="stat-hostiles">HOSTILES <b>0</b></div>
            <div class="hud-stat" id="stat-fps">FPS <b>--</b></div>
          </div>
        </div>

        <div class="objective" id="objective"></div>

        <div class="boss-bar" id="boss-bar">
          <div class="boss-head">
            <span class="boss-name" id="boss-name">SECURITY NODE</span>
            <span class="boss-phase" id="boss-phase">PHASE 1 // SHIELD</span>
          </div>
          <div class="boss-track"><div class="boss-fill" id="boss-fill"></div></div>
          <div class="boss-foot">
            <span id="boss-status">BATTERIES 3/3</span>
            <span id="boss-laser">LASER: STANDBY</span>
          </div>
        </div>

        <div class="crosshair" id="crosshair"><i></i><i></i><i></i><i></i><i></i></div>
        <div class="hitmark" id="hitmark"><i></i><i></i><i></i><i></i></div>
        <div class="target-tag" id="target-tag"></div>

        <div class="hud-bottom-left">
          <div class="stat hp" id="stat-hp">
            <div class="stat-head"><span data-i18n="hud.hp">INTEGRITY</span><b><span id="hp-val">100</span><span class="stat-side"> / 100</span></b></div>
            <div class="bar"><div class="bar-fill" id="hp-bar"></div></div>
          </div>
          <div class="stat mem" id="stat-mem">
            <div class="stat-head"><span data-i18n="hud.mem">MEMORY</span><b><span id="mem-val">100</span><span class="stat-side"> / <span id="mem-max">100</span></span></b></div>
            <div class="bar"><div class="bar-fill" id="mem-bar"></div></div>
          </div>
          <div class="dash-row" id="dash-row">
            <span class="dash-label" data-i18n="hud.dash">DASH</span>
            <span class="dash-key">SHIFT</span>
            <span class="dash-meter"><i id="dash-fill"></i></span>
            <span class="dash-state" id="dash-state">READY</span>
          </div>
        </div>

        <div class="hud-skills" id="skill-panel">
          <div class="skill-head"><span data-i18n="hud.skills">SKILLS</span> · <span data-i18n="hud.qe">Q/E SELECT · F TRIGGER</span></div>
          <div class="skill-card" data-skill="0">
            <div class="skill-row"><span class="skill-name" data-name>WALLHACK</span><span class="skill-key">Q/E</span></div>
            <div class="skill-meta"><span data-cost>30 MEM · 20S</span><span class="skill-time" data-time>LOCKED</span></div>
            <div class="cd-bar"><i class="cd-fill" data-cd></i></div>
          </div>
          <div class="skill-card" data-skill="1">
            <div class="skill-row"><span class="skill-name" data-name>AIMBOT</span><span class="skill-key">Q/E</span></div>
            <div class="skill-meta"><span data-cost>50 MEM · 10S</span><span class="skill-time" data-time>LOCKED</span></div>
            <div class="cd-bar"><i class="cd-fill" data-cd></i></div>
          </div>
          <div class="skill-card" data-skill="2">
            <div class="skill-row"><span class="skill-name" data-name>OVERCLOCK</span><span class="skill-key">Q/E</span></div>
            <div class="skill-meta"><span data-cost>100 MEM · 10S</span><span class="skill-time" data-time>LOCKED</span></div>
            <div class="cd-bar"><i class="cd-fill" data-cd></i></div>
          </div>
        </div>

        <div class="hud-bottom-right">
          <div class="weapon-name" id="weapon-name">PISTOL</div>
          <div class="ammo"><span class="ammo-mag" id="ammo-mag">∞</span><span class="ammo-max" id="ammo-max"></span></div>
          <div class="ammo-state" id="ammo-state">UNLIMITED FIRE</div>
          <div class="slots" id="weapon-slots"></div>
        </div>

        <div class="hud-msg" id="messages"></div>
        <div class="banner" id="banner"><div class="b1"></div><div class="b2"></div></div>
        <div class="toasts" id="toasts"></div>
        <div class="hud-debug" id="debug"></div>
      </div>

      <div class="engage" id="engage">
        <div class="frame">
          <div class="e1" data-i18n="ui.clickToEngage">CLICK TO ENGAGE</div>
          <div class="e2" data-i18n="ui.pointer">MOUSE CAPTURE REQUIRED</div>
        </div>
      </div>

      <div class="overlay" id="pause">
        <div class="panel">
          <h1 class="panel-title" data-i18n="menu.pauseTitle">PAUSED</h1>
          <div class="panel-sub" data-i18n="menu.pauseSub">COMBAT PROCESS SUSPENDED</div>
          <button class="btn primary" id="btn-resume" data-i18n="menu.resume">RESUME</button>
          <div class="settings-row">
            <span data-i18n="menu.language">LANGUAGE</span>
            <div class="toggle-row" style="margin:0">
              <button class="mini-btn" data-lang="en">ENGLISH</button>
              <button class="mini-btn" data-lang="zh">中文</button>
            </div>
            <b id="lang-val">EN</b>
          </div>
          <div class="settings-row">
            <span data-i18n="menu.sensitivity">MOUSE SENSITIVITY</span>
            <input type="range" id="sens" min="0.4" max="2.4" step="0.05" value="1">
            <b id="sens-val">1.00x</b>
          </div>
          <div class="settings-row">
            <span data-i18n="menu.volume">MASTER VOLUME</span>
            <input type="range" id="vol" min="0" max="100" step="1" value="65">
            <b id="vol-val">65%</b>
          </div>
          <div class="toggle-row">
            <button class="mini-btn" id="btn-mute" data-i18n="menu.mute">MUTE</button>
            <button class="mini-btn" id="btn-restart" data-i18n="menu.restart">RESTART RUN</button>
            <button class="mini-btn" id="btn-bios" data-i18n="menu.bios">RETURN TO BIOS</button>
          </div>
          <div class="panel-sub" style="margin:26px 0 8px" data-i18n="menu.controls">CONTROLS</div>
          <div class="controls-list">
            <div class="ctrl-row"><span data-i18n="ctrl.move">MOVE</span><b>W A S D</b></div>
            <div class="ctrl-row"><span data-i18n="ctrl.jump">JUMP / DOUBLE JUMP</span><b>SPACE</b></div>
            <div class="ctrl-row"><span data-i18n="ctrl.dash">DASH</span><b>SHIFT</b></div>
            <div class="ctrl-row"><span data-i18n="ctrl.fire">FIRE</span><b>MOUSE 1</b></div>
            <div class="ctrl-row"><span data-i18n="ctrl.weapons">SWITCH WEAPON</span><b>1-5 / WHEEL</b></div>
            <div class="ctrl-row"><span data-i18n="ctrl.skills">SELECT SKILL</span><b>Q / E</b></div>
            <div class="ctrl-row"><span data-i18n="ctrl.trigger">TRIGGER SKILL</span><b>F</b></div>
            <div class="ctrl-row"><span data-i18n="ctrl.debug">WHITEBOX DEBUG VIEW</span><b>P</b></div>
            <div class="ctrl-row"><span data-i18n="ctrl.pause">PAUSE</span><b>ESC</b></div>
            <div class="ctrl-row"><span data-i18n="ctrl.mute">MUTE</span><b>M</b></div>
          </div>
          <div class="panel-sub" style="margin:18px 0 0" data-i18n="menu.escResume">ESC TO RESUME</div>
        </div>
      </div>

      <div class="overlay" id="death">
        <div class="panel death-panel">
          <h1 class="panel-title" data-i18n="menu.deathTitle">UNIT DESTROYED</h1>
          <div class="panel-sub" data-i18n="menu.deathSub">COMBAT PROCESS TERMINATED</div>
          <div class="death-record" id="death-record" data-i18n="menu.newRecord">NEW DEPTH RECORD</div>
          <div class="death-stats">
            <div class="death-stat"><div class="k" data-i18n="menu.statsFloor">FLOOR REACHED</div><div class="v" id="death-floor">01</div></div>
            <div class="death-stat"><div class="k" data-i18n="menu.statsKills">HOSTILES PURGED</div><div class="v" id="death-kills">0</div></div>
            <div class="death-stat"><div class="k" data-i18n="menu.statsTime">UPTIME</div><div class="v" id="death-time">0:00</div></div>
          </div>
          <button class="btn primary" id="btn-retry" data-i18n="menu.retry">RETRY FLOOR</button>
          <button class="btn" id="btn-full" data-i18n="menu.restartFull">FULL REBOOT</button>
          <button class="btn danger" id="btn-bios2" data-i18n="menu.bios">RETURN TO BIOS</button>
        </div>
      </div>
    `;

    this.hud = this.root.querySelector('#hud');
    this.floorNum = this.root.querySelector('#floor-num');
    this.sectorName = this.root.querySelector('#sector-name');
    this.sectorCode = this.root.querySelector('#sector-code');
    this.modeTag = this.root.querySelector('#mode-tag');
    this.statWave = this.root.querySelector('#stat-wave');
    this.statHostiles = this.root.querySelector('#stat-hostiles');
    this.statFps = this.root.querySelector('#stat-fps');
    this.objectiveEl = this.root.querySelector('#objective');
    this.bossEl = this.root.querySelector('#boss-bar');
    this.bossName = this.root.querySelector('#boss-name');
    this.bossPhase = this.root.querySelector('#boss-phase');
    this.bossFill = this.root.querySelector('#boss-fill');
    this.bossStatus = this.root.querySelector('#boss-status');
    this.bossLaser = this.root.querySelector('#boss-laser');
    this.crosshair = this.root.querySelector('#crosshair');
    this.hitmark = this.root.querySelector('#hitmark');
    this.targetTag = this.root.querySelector('#target-tag');
    this.hpBar = this.root.querySelector('#hp-bar');
    this.hpVal = this.root.querySelector('#hp-val');
    this.statHp = this.root.querySelector('#stat-hp');
    this.memBar = this.root.querySelector('#mem-bar');
    this.memVal = this.root.querySelector('#mem-val');
    this.memMax = this.root.querySelector('#mem-max');
    this.dashRow = this.root.querySelector('#dash-row');
    this.dashFill = this.root.querySelector('#dash-fill');
    this.dashState = this.root.querySelector('#dash-state');
    this.weaponNameEl = this.root.querySelector('#weapon-name');
    this.ammoMag = this.root.querySelector('#ammo-mag');
    this.ammoMax = this.root.querySelector('#ammo-max');
    this.ammoState = this.root.querySelector('#ammo-state');
    this.weaponSlots = this.root.querySelector('#weapon-slots');
    this.skillCards = Array.from(this.root.querySelectorAll('.skill-card'));
    this.messages = this.root.querySelector('#messages');
    this.banner = this.root.querySelector('#banner');
    this.toasts = this.root.querySelector('#toasts');
    this.debugEl = this.root.querySelector('#debug');
    this.pauseEl = this.root.querySelector('#pause');
    this.deathEl = this.root.querySelector('#death');
    this.engageEl = this.root.querySelector('#engage');
    this.langVal = this.root.querySelector('#lang-val');
    this.sensInput = this.root.querySelector('#sens');
    this.sensVal = this.root.querySelector('#sens-val');
    this.volInput = this.root.querySelector('#vol');
    this.volVal = this.root.querySelector('#vol-val');
    this.muteBtn = this.root.querySelector('#btn-mute');

    this.root.querySelector('#btn-resume').addEventListener('click', () => this.onResume());
    this.root.querySelector('#btn-restart').addEventListener('click', () => this.onRestart());
    this.root.querySelector('#btn-bios').addEventListener('click', () => this.onBios());
    this.root.querySelector('#btn-retry').addEventListener('click', () => this.onRetry());
    this.root.querySelector('#btn-full').addEventListener('click', () => this.onFullReboot());
    this.root.querySelector('#btn-bios2').addEventListener('click', () => this.onBios());
    this.root.querySelector('#btn-mute').addEventListener('click', () => {
      this.muted = !this.muted;
      this.muteBtn.textContent = t(this.muted ? 'menu.unmute' : 'menu.mute');
      this.onMute(this.muted);
    });
    for (const b of this.root.querySelectorAll('[data-lang]')) {
      b.addEventListener('click', () => {
        if (getLang() === b.dataset.lang) return;
        this.onLanguage(b.dataset.lang);
      });
    }
    this.sensInput.addEventListener('input', () => {
      this.sensitivity = parseFloat(this.sensInput.value);
      this.sensVal.textContent = this.sensitivity.toFixed(2) + 'x';
      this.onSensitivity(this.sensitivity);
    });
    this.volInput.addEventListener('input', () => {
      this.volume = parseInt(this.volInput.value, 10);
      this.volVal.textContent = this.volume + '%';
      this.onVolume(this.volume / 100);
    });
    this.engageEl.addEventListener('click', () => this.onEngage());
    this._buildWeaponSlots();
    this._buildSkills();
  }

  _buildWeaponSlots() {
    this.weaponSlots.innerHTML = '';
    const ids = ['pistol', 'rifle', 'shotgun', 'grenade', 'blade'];
    for (let i = 0; i < ids.length; i++) {
      const d = document.createElement('div');
      d.className = 'slot';
      d.dataset.slot = String(i);
      d.textContent = (i + 1) + ' ' + t('weapon.' + ids[i] + '.short');
      this.weaponSlots.appendChild(d);
    }
  }

  _buildSkills() {
    const defs = [
      { id: 'wallhack', cost: 30, dur: 20 },
      { id: 'aimbot', cost: 50, dur: 10 },
      { id: 'overclock', cost: 100, dur: 10 },
    ];
    for (const card of this.skillCards) {
      const i = parseInt(card.dataset.skill, 10);
      const d = defs[i];
      card.querySelector('[data-name]').textContent = t('skill.' + d.id);
      card.querySelector('[data-cost]').textContent = t('hud.costLine', { cost: d.cost, dur: d.dur });
    }
  }

  applyLanguage() {
    for (const el of this.root.querySelectorAll('[data-i18n]')) {
      const key = el.dataset.i18n;
      el.textContent = t(key);
    }
    const l = getLang();
    this.langVal.textContent = l === 'en' ? 'EN' : 'ZH';
    for (const b of this.root.querySelectorAll('[data-lang]')) b.classList.toggle('on', b.dataset.lang === l);
    this.muteBtn.textContent = t(this.muted ? 'menu.unmute' : 'menu.mute');
    this.modeTag.textContent = t('ui.mode.whitebox');
    this._buildWeaponSlots();
    this._buildSkills();
    if (this.ammoState) this.ammoState.textContent = t('hud.unlimited');
    if (this._bossActive && this._bossData) this.updateBoss(this._bossData);
    this._cache = {};
    if (this._floor !== undefined) this.setFloor(this._floor);
    if (this._deathVisible) this._renderDeathLabels();
  }

  setFloor(floor) {
    this._floor = floor;
    this.floorNum.textContent = String(floor).padStart(2, '0');
    this.sectorName.textContent = sectorName(floor);
    this.sectorCode.textContent = t('ui.sector') + ' ' + String(floor).padStart(2, '0');
  }

  setWave(n, total) {
    this.statWave.innerHTML = t('hud.wave') + ' <b>' + n + '/' + total + '</b>';
  }

  setHostiles(n) {
    this.statHostiles.innerHTML = t('hud.hostileCount') + ' <b>' + n + '</b>';
  }

  setObjective(text, open = false) {
    if (this._objective !== text) {
      this._objective = text;
      this.objectiveEl.textContent = text;
    }
    if (this._objectiveOpen !== open) {
      this._objectiveOpen = open;
      this.objectiveEl.classList.toggle('open', open);
    }
  }

  showBoss() {
    this._bossActive = true;
    this.bossEl.classList.add('on');
  }

  updateBoss(data) {
    this._bossData = data;
    if (!this._bossActive) {
      this._bossActive = true;
      this.bossEl.classList.add('on');
    }
    this.bossName.textContent = t('boss.securityNode');
    const phase1 = data.phase === 1;
    this.bossEl.classList.toggle('shield', phase1);
    this.bossPhase.textContent = t(phase1 ? 'boss.phase1' : 'boss.phase2');
    const pct = phase1 ? data.batteries / 3 : Math.max(0, data.hp / data.maxHp);
    this.bossFill.style.width = (pct * 100) + '%';
    this.bossStatus.textContent = phase1
      ? t('boss.batteries', { n: data.batteries })
      : t('boss.integrity', { hp: Math.max(0, Math.round(data.hp)), max: Math.round(data.maxHp) });
    this.bossLaser.textContent = data.laserActive
      ? t('boss.laserActive')
      : (data.laserCharging ? t('boss.laserCharge') : t('boss.laserRest'));
  }

  hideBoss() {
    this._bossActive = false;
    this._bossData = null;
    this.bossEl.classList.remove('on');
  }

  setFps(fps) {
    this.statFps.innerHTML = 'FPS <b>' + Math.round(fps) + '</b>';
  }

  setMode(whitebox) {
    this.modeTag.classList.toggle('hidden', !whitebox);
    this.debugEl.classList.toggle('on', whitebox);
  }

  setDebug(text) {
    this.debugEl.textContent = text;
  }

  update(player, world, enemies, info) {
    const hp = Math.max(0, Math.round(player.health));
    const mem = Math.round(player.memory);
    if (this._cache.hp !== hp) {
      this._cache.hp = hp;
      this.hpVal.textContent = hp;
      this.hpBar.style.width = (hp / player.maxHealth) * 100 + '%';
      this.statHp.classList.toggle('low', hp <= 45 && hp > 25);
      this.statHp.classList.toggle('crit', hp <= 25);
    }
    if (this._cache.mem !== mem) {
      this._cache.mem = mem;
      this.memVal.textContent = mem;
      this.memBar.style.width = (mem / player.maxMemory) * 100 + '%';
    }
    if (this._cache.memMax !== player.maxMemory) {
      this._cache.memMax = player.maxMemory;
      if (this.memMax) this.memMax.textContent = Math.round(player.maxMemory);
      this.memBar.style.width = (mem / player.maxMemory) * 100 + '%';
    }

    const def = player.def;
    const wname = weaponName(def.id);
    if (this._cache.weapon !== def.id) {
      this._cache.weapon = def.id;
      this.weaponNameEl.textContent = wname;
      this._updateSlots(player);
      if (def.melee) {
        this.ammoMag.textContent = '—';
        this.ammoMax.textContent = '';
        this.ammoState.textContent = t('hud.melee');
      } else {
        this.ammoMag.textContent = '∞';
        this.ammoMax.textContent = '';
        this.ammoState.textContent = t('hud.unlimited');
      }
    }

    const maxCharges = player.dashMaxCharges || 1;
    const charges = player.dashCharges === undefined ? maxCharges : player.dashCharges;
    const recharging = charges < maxCharges;
    const partial = recharging
      ? clamp(1 - (player.dashRechargeT || 0) / (player.dashCdMax || 0.8), 0, 1)
      : 0;
    const dashPct = clamp((charges + partial) / maxCharges, 0, 1);
    this.dashFill.style.width = (dashPct * 100) + '%';
    const dashText = recharging
      ? `${charges}/${maxCharges} · ${(player.dashRechargeT || 0).toFixed(1)}s`
      : `${t('hud.ready')} ${maxCharges}/${maxCharges}`;
    if (this._cache.dash !== dashText) {
      this._cache.dash = dashText;
      this.dashState.textContent = dashText;
    }
    this.dashRow.classList.toggle('ready', !recharging);

    // skills
    for (let i = 0; i < this.skillCards.length; i++) {
      const card = this.skillCards[i];
      const s = player.skills[i];
      const sel = player.selectedSkill === i;
      card.classList.toggle('sel', sel);
      card.classList.toggle('active', s.active > 0);
      card.classList.toggle('locked', !s.unlocked);
      let timeText = t('hud.locked');
      let cdPct = 0;
      if (s.active > 0) {
        timeText = t('hud.active') + ' ' + s.active.toFixed(1) + 's';
        cdPct = 1;
      } else if (s.unlocked && s.cd > 0) {
        timeText = t('hud.cooldown') + ' ' + s.cd.toFixed(1) + 's';
        cdPct = 1 - s.cd / s.cdMax;
      } else if (s.unlocked) {
        timeText = t('hud.ready');
        cdPct = 0;
      }
      const tel = card.querySelector('[data-time]');
      if (tel.textContent !== timeText) tel.textContent = timeText;
      card.querySelector('[data-cd]').style.width = (cdPct * 100) + '%';
    }

    const lock = player.lockTarget && player.skills[1].active > 0;
    this.crosshair.classList.toggle('lock', !!lock);
    if (lock) {
      const e = player.lockTarget;
      const nm = ENEMY_DEFS[e.type].name[getLang() === 'zh' ? 1 : 0];
      const txt = t('hud.lock') + ' // ' + nm + ' // ' + Math.round(Math.hypot(e.pos.x - player.pos.x, e.pos.z - player.pos.z)) + 'M';
      if (this.targetTag.textContent !== txt) this.targetTag.textContent = txt;
      this.targetTag.classList.add('on');
    } else {
      this.targetTag.classList.remove('on');
    }

    // effects
    this.tintEl.classList.toggle('on', player.skills[0].active > 0);
    this.aimEl.classList.toggle('on', player.skills[1].active > 0);
    this.timeEl.classList.toggle('on', player.skills[2] && player.skills[2].active > 0);

    this.setHostiles(enemies.aliveCount());
    if (info && info.fps !== undefined) this.setFps(info.fps);
    if (info && info.debug) this.setDebug(info.debug);
  }

  _updateSlots(player) {
    const slots = this.weaponSlots.children;
    const ids = ['pistol', 'rifle', 'shotgun', 'grenade', 'blade'];
    for (let i = 0; i < slots.length; i++) {
      const d = slots[i];
      const unlocked = player.unlockedWeapons.has(i);
      d.classList.toggle('on', i === player.weaponIndex);
      d.classList.toggle('lock', !unlocked);
      d.textContent = (i + 1) + ' ' + (unlocked ? t('weapon.' + ids[i] + '.short') : '---');
    }
  }

  hit(kill) {
    const h = this.hitmark;
    h.className = 'hitmark' + (kill ? ' kill' : '');
    void h.offsetWidth;
    h.classList.add('on');
  }

  damageFlash() {
    this.damageEl.classList.add('on');
    clearTimeout(this._damageT);
    this._damageT = setTimeout(() => this.damageEl.classList.remove('on'), 150);
  }

  dashPulse() {
    this.dashEl.classList.remove('on');
    void this.dashEl.offsetWidth;
    this.dashEl.classList.add('on');
  }

  slashPulse() {
    this.slashEl.classList.remove('on');
    void this.slashEl.offsetWidth;
    this.slashEl.classList.add('on');
  }

  timePulse() {
    this.timeVeil.classList.remove('on');
    void this.timeVeil.offsetWidth;
    this.timeVeil.classList.add('on');
  }

  unlockFlash() {
    this.flashEl.classList.remove('on');
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add('on');
  }

  bannerBig(big, small = '', cls = '') {
    this.banner.className = 'banner ' + cls;
    this.banner.querySelector('.b1').textContent = big;
    this.banner.querySelector('.b2').textContent = small;
    void this.banner.offsetWidth;
    this.banner.classList.add('on');
  }

  toast(text, cls = '') {
    const d = document.createElement('div');
    d.className = 'toast ' + cls;
    d.textContent = text;
    this.toasts.appendChild(d);
    while (this.toasts.children.length > 5) this.toasts.removeChild(this.toasts.firstChild);
    setTimeout(() => {
      d.style.opacity = '0';
      d.style.transition = 'opacity 0.3s';
      setTimeout(() => d.remove(), 320);
    }, 3600);
  }

  log(text, cls = '') {
    if (this._lastLog === text) return;
    this._lastLog = text;
    const d = document.createElement('div');
    d.className = 'msg-line ' + cls;
    d.textContent = text;
    this.messages.appendChild(d);
    while (this.messages.children.length > 4) this.messages.removeChild(this.messages.firstChild);
    setTimeout(() => {
      d.style.opacity = '0';
      d.style.transition = 'opacity 0.4s';
      setTimeout(() => d.remove(), 420);
    }, 6200);
  }

  showHud(on) {
    this.hud.classList.toggle('on', on);
  }

  showPause(on) {
    this.pauseEl.classList.toggle('on', on);
    if (on) {
      for (const b of this.root.querySelectorAll('[data-lang]')) b.classList.toggle('on', b.dataset.lang === getLang());
    }
  }

  showDeath(stats) {
    this._deathVisible = true;
    this.deathEl.classList.add('on');
    this.root.querySelector('#death-floor').textContent = String(stats.floor).padStart(2, '0');
    this.root.querySelector('#death-kills').textContent = stats.kills;
    const m = Math.floor(stats.time / 60);
    const s = Math.floor(stats.time % 60);
    this.root.querySelector('#death-time').textContent = m + ':' + String(s).padStart(2, '0');
    this.root.querySelector('#death-record').style.display = stats.record ? 'block' : 'none';
    this._deathStats = stats;
  }

  _renderDeathLabels() {
    if (this._deathStats) this.showDeath(this._deathStats);
  }

  hideDeath() {
    this._deathVisible = false;
    this.deathEl.classList.remove('on');
  }

  showEngage(on) {
    this.engageEl.classList.toggle('on', on);
  }

  setSensitivity(v) {
    this.sensitivity = v;
    this.sensInput.value = v;
    this.sensVal.textContent = v.toFixed(2) + 'x';
  }

  setVolume(v) {
    this.volume = Math.round(v * 100);
    this.volInput.value = this.volume;
    this.volVal.textContent = this.volume + '%';
  }

  setMuted(m) {
    this.muted = m;
    this.muteBtn.textContent = t(m ? 'menu.unmute' : 'menu.mute');
  }
}
