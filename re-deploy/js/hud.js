/* ============================================================
   RE-DEPLOY / hud.js
   DOM HUD, enemy marker, compass, debug telemetry, radio,
   mission widget, scope, death / cinematic overlays
   ============================================================ */
(function () {
  'use strict';
  const RD = (window.RD = window.RD || {});
  const U = RD.u;
  const clamp = U.clamp, lerp = U.lerp;
  const T = THREE;

  const SVG_ICONS = {
    rifle: '<path d="M1 13h7l2-4h11l2 2h9v3h-7l-2 3h-3l1-3H12l-3 5H6l2-5H1z"/><path d="M23 9h4v3h-4z"/>',
    shotgun: '<path d="M1 12h14l3-3h10v3h10v3h-8l-2 3h-3l1-3H18l-3 5h-3l2-5H1z"/><path d="M18 9h8v2h-8z"/>',
    sniper: '<path d="M1 13h11l2-3h9v2h9l2-3h9v3h-9l-2 2h-6l-3 5h-3l2-5H9l-2 3H4l1-3H1z"/><path d="M25 7h13v3H25z"/><path d="M15 17l-2 6h2l3-6z"/>',
    rpg: '<path d="M2 10h38v5H26l-4 5h-4l2-5H2z"/><path d="M40 9l8 3-8 4z"/><path d="M14 15h4v7h-4z"/>',
    empty: '<path d="M6 10h44v4H34l-3 4h-3l1-4H6z" opacity=".35"/>',
  };

  class HUD {
    constructor(game) {
      this.game = game;
      this.$ = (s) => document.querySelector(s);
      this.hud = this.$('#hud');
      this.hpNum = this.$('#hpNum');
      this.hpFill = this.$('#hpFill');
      this.hpGhost = this.$('#hpGhost');
      this.vitals = this.$('#vitals');
      this.hpState = this.$('#hpState');
      this.weaponName = this.$('#weaponName');
      this.weaponMode = this.$('#weaponMode');
      this.ammoMag = this.$('#ammoMag');
      this.ammoReserve = this.$('#ammoReserve');
      this.ammoWrap = document.querySelector('.ammo');
      this.reloadFill = this.$('#reloadFill');
      this.slotsEl = this.$('#weaponSlots');
      this.weaponHint = this.$('#weaponHint');
      this.turretAmmo = this.$('#turretAmmo');
      this.interact = this.$('#interact');
      this.interactText = this.$('#interactText');
      this.crosshair = this.$('#crosshair');
      this.hitmarkerEl = this.$('#hitmarker');
      this.damageEl = this.$('#damageFlash');
      this.lowHealthEl = this.$('#lowHealth');
      this.speedLines = this.$('#speedLines');
      this.scopeEl = this.$('#scope');
      this.subtitle = this.$('#subtitle');
      this.subtitleSpeaker = this.$('#subtitleSpeaker');
      this.subtitleText = this.$('#subtitleText');
      this.toastEl = this.$('#toast');
      this.toastText = this.$('#toastText');
      this.eventsEl = this.$('#events');
      this.debugEl = this.$('#debug');
      this.debugBody = this.$('#debugBody');
      this.missionEl = this.$('#mission');
      this.missionTimer = this.$('#missionTimer');
      this.missionProgress = this.$('#missionProgress');
      this.batteryBar = this.$('#batteryBar');
      this.batteryLabel = this.$('#batteryLabel');
      this.deathEl = this.$('#death');
      this.deathTimer = this.$('#deathTimer');
      this.cineEl = this.$('#cinematic');
      this.cineKicker = this.$('#cineKicker');
      this.cineTitle = this.$('#cineTitle');
      this.cineSub = this.$('#cineSub');
      this.cineProgress = this.$('#cineProgress');
      this.cineAlt = this.$('#cineAlt');
      this.cineTelemetry = this.$('#cineTelemetry');
      this.headingDeg = this.$('#headingDeg');
      this.compassTape = this.$('#compassTape');
      this.allyCount = this.$('#allyCount');
      this.allyMax = this.$('#allyMax');
      this.redeployCount = this.$('#redeployCount');
      this.controlHint = this.$('#controlHint');
      this.mission = null;
      this.markerLayer = this.$('#markerLayer');
      this.enemyMarker = this.$('#enemyMarker');
      this.enemyArrow = this.$('#enemyArrow');
      this.markerDist = null;

      this.heading = 0;
      this.damage = 0;
      this.lowHealth = 0;
      this.lastHp = 100;
      // Telemetry starts hidden; P reveals it on demand.
      this.debugVisible = false;
      this.debugTimer = 0;
      if (this.debugEl) this.debugEl.classList.add('is-hidden');
      this.toastTimer = 0;
      this.subtitleTimer = 0;
      this.subtitleKey = null;
      this.subtitleFull = '';
      this.subtitleShown = 0;
      this.subtitleChars = 0;
      this.missionActive = false;
      this.sprinting = false;
      this.aiming = false;
      this.turretInfo = null;
      this.hitmarkerTimer = 0;
      this.elapsed = 0;
      this.lastWeaponId = null;
      this.lastAmmo = -1;
      this.hintTimer = 14;

      this._buildSlots();
      this._buildCompass();
      this._buildMarker();
      this._resizeMarker();
      window.addEventListener('resize', () => this._resizeMarker());
      this.setScope(false);
      this.controlHint.style.opacity = '1';
    }

    /* ---------------- construction ---------------- */
    _buildSlots() {
      this.slotsEl.innerHTML = '';
      this.slotEls = [];
      for (let i = 0; i < 4; i++) {
        const slot = document.createElement('div');
        slot.className = 'slot empty';
        slot.innerHTML = `<span class="slot-key">${i + 1}</span><svg viewBox="0 0 64 24">${SVG_ICONS.empty}</svg><span class="slot-code">--</span>`;
        this.slotsEl.appendChild(slot);
        this.slotEls.push(slot);
      }
    }

    _buildCompass() {
      const tape = this.compassTape;
      tape.innerHTML = '';
      for (let deg = -180; deg <= 540; deg += 5) {
        const left = (deg + 180) * 2.2;
        const major = deg % 30 === 0;
        const tick = document.createElement('i');
        tick.className = 'tick ' + (major ? 'major' : 'minor');
        tick.style.left = left + 'px';
        tape.appendChild(tick);
        if (major) {
          const norm = ((deg % 360) + 360) % 360;
          const label = document.createElement('span');
          const cardinals = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' };
          label.className = cardinals[norm] !== undefined ? 'tick-cardinal' : 'tick-label';
          label.style.left = left + 'px';
          label.textContent = cardinals[norm] !== undefined ? cardinals[norm] : String(norm).padStart(3, '0');
          tape.appendChild(label);
        }
      }
      // center is 50%; each deg = 2.2px
      tape.style.transform = 'translateX(0px)';
      this.degPx = 2.2;
    }

    _buildMarker() {
      this.enemyMarker.style.display = 'none';
      this.enemyArrow.style.display = 'none';
      if (!this.markerDist) {
        const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
        text.setAttribute('class', 'marker-distance');
        text.setAttribute('x', '50');
        text.setAttribute('y', '106');
        this.enemyMarker.appendChild(text);
        this.markerDist = text;
      }
      this.markerVisible = false;
    }

    _resizeMarker() {
      const w = window.innerWidth, h = window.innerHeight;
      if (this.markerLayer) {
        this.markerLayer.setAttribute('viewBox', `0 0 ${w} ${h}`);
      }
      this.viewport = { w, h };
    }

    /* ---------------- visibility ---------------- */
    show() {
      this.hud.classList.remove('is-hidden');
    }
    hide() {
      this.hud.classList.add('is-hidden');
    }
    toggleDebug() {
      this.debugVisible = !this.debugVisible;
      this.debugEl.classList.toggle('is-hidden', !this.debugVisible);
      if (this.debugVisible) this._updateDebug(0, true);
      return this.debugVisible;
    }

    /* ---------------- vitals ---------------- */
    setVitals(hp, maxHp, timeSinceDamage) {
      this.hp = hp;
      const pct = clamp(hp / maxHp, 0, 1);
      this.hpNum.textContent = String(Math.max(0, Math.round(hp)));
      this.hpFill.style.width = (pct * 100) + '%';
      this.hpGhost.style.width = (pct * 100) + '%';
      this.vitals.classList.toggle('warn', pct <= 0.65 && pct > 0.33);
      this.vitals.classList.toggle('crit', pct <= 0.33);
      this.lowHealth = pct <= 0.33 ? 1 : 0;
      this.hpState.textContent = pct > 0.65
        ? RD.t('hud.vitals.stable')
        : pct > 0.33 ? RD.t('hud.vitals.damaged') : RD.t('hud.vitals.critical');
      if (this.hpFill.style.width !== this._lastW) this._lastW = this.hpFill.style.width;
    }

    setTurretInfo(info) {
      if (!info) {
        this.turretInfo = null;
        this.turretAmmo.classList.add('is-hidden');
        this.slotsEl.style.opacity = '1';
        this.weaponHint.textContent = RD.t('hud.weapon.hint');
        return;
      }
      this.turretInfo = info;
      this.turretAmmo.classList.remove('is-hidden');
      this.turretAmmo.textContent = RD.t('turret.ammo', {
        type: RD.t(info.type === 'mg' ? 'hud.mg' : 'hud.flak'),
        ammo: info.ammo,
      });
      this.slotsEl.style.opacity = '0.35';
      this.weaponName.textContent = RD.t(info.type === 'mg' ? 'turret.mg' : 'turret.flak');
      this.weaponMode.textContent = RD.t('turret.info', {
        mode: RD.t(info.type === 'mg' ? 'turret.mode.mg' : 'turret.mode.flak'),
        pct: Math.round((info.hp / info.maxHp) * 100),
      });
      this.ammoMag.textContent = String(info.ammo);
      this.ammoReserve.textContent = info.type === 'mg' ? RD.t('hud.ammoInf') : 'HE';
      this.reloadFill.style.width = '0%';
      this.weaponHint.textContent = RD.t('turret.hint');
    }

    /* ---------------- weapon readout ---------------- */
    onWeaponSwitch() {
      const slot = this.slotEls[this.game.player.slot];
      if (slot) { slot.classList.remove('pulse'); void slot.offsetWidth; slot.classList.add('pulse'); }
    }

    onFire(mag, max) {
      this.ammoMag.textContent = String(mag);
      this.ammoWrap.classList.toggle('empty', mag <= 0);
    }

    onReloadStart(duration) {
      this.reloadFill.style.width = '0%';
    }

    setReloadProgress(p) {
      this.reloadFill.style.width = clamp(p, 0, 1) * 100 + '%';
    }

    _updateWeapons() {
      const player = this.game.player;
      if (!player) return;
      if (this.turretInfo) return;
      const st = player.getHUDState();
      const def = st.def;
      // slots
      for (let i = 0; i < 4; i++) {
        const w = st.weapons[i];
        const el = this.slotEls[i];
        const empty = !w.id;
        el.classList.toggle('empty', empty);
        el.classList.toggle('active', i === st.slotIndex);
        const svg = el.querySelector('svg');
        const code = el.querySelector('.slot-code');
        const icon = empty ? 'empty' : (RD.WEAPONS[w.id] ? RD.WEAPONS[w.id].icon : 'empty');
        if (el.dataset.icon !== icon) {
          el.dataset.icon = icon;
          svg.innerHTML = SVG_ICONS[icon] || SVG_ICONS.empty;
        }
        code.textContent = empty ? '--' : RD.WEAPONS[w.id].code;
      }
      this.weaponName.textContent = def.name;
      this.weaponMode.textContent = def.mode;
      this.weaponHint.textContent = RD.t('hud.weapon.hint');
      this.ammoMag.textContent = String(st.ammoMag);
      this.ammoReserve.textContent = String(st.ammoReserve);
      this.ammoWrap.classList.toggle('empty', st.ammoMag <= 0);
      if (!st.reloading) this.reloadFill.style.width = '0%';
      this._updateAmmoColor(st.ammoMag, def.mag);
    }

    _updateAmmoColor(mag, max) {
      if (this.turretInfo) return;
      this.ammoMag.style.color = mag <= 0 ? 'var(--red)' : mag <= Math.ceil(max * 0.25) ? 'var(--amber)' : '';
    }

    /* ---------------- combat feedback ---------------- */
    hitmarker(crit = false) {
      if (!this.hitmarkerEl) return;
      this.hitmarkerEl.classList.add('show');
      this.hitmarkerEl.classList.toggle('kill', !!crit);
      this.hitmarkerTimer = 0.09;
      if (this.game.audio) this.game.audio.hitmarker();
    }

    damageFlash(amount) {
      this.damage = clamp(Math.max(this.damage, amount), 0, 1);
    }

    onHit(amount, part, mult) {
      // reserved: damage numbers / hit confirmation for external damage sources
      if (this.game.hud && this.game.hud.crosshair) {
        this.crosshair.classList.toggle('enemy', true);
        clearTimeout(this._hitClassTimer);
        this._hitClassTimer = setTimeout(() => this.crosshair.classList.remove('enemy'), 160);
      }
    }

    damageSource(label) {
      this.addEvent(RD.t('event.damage', { source: label }), 'bad');
    }

    _updateFeedback(dt) {
      if (this.hitmarkerTimer > 0) {
        this.hitmarkerTimer -= dt;
        if (this.hitmarkerTimer <= 0) this.hitmarkerEl.classList.remove('show');
      }
      this.damage = Math.max(0, this.damage - dt * 2.6);
      this.damageEl.style.opacity = this.damage > 0.02 ? String(this.damage * 0.95) : '0';
      this.lowHealthEl.style.opacity = this.lowHealth ? '0.75' : '0';
      if (this.game.postfx) this.game.postfx.setDamage(this.damage * 0.7 + (this.lowHealth ? 0.15 : 0));
      // crosshair spread
      const player = this.game.player;
      if (player) {
        const spread = player.spread || 0;
        const px = clamp(6 + spread * 1200 + player.recoil * 6, 6, 40);
        this.crosshair.style.setProperty('--spread', px.toFixed(1) + 'px');
        this.crosshair.classList.toggle('hidden', !player.alive || !!player.mountedTurret);
        this.crosshair.classList.toggle('ads', !!player.aimDown);
      }
    }

    /* ---------------- prompt / toast / radio ---------------- */
    setPrompt(p) {
      if (!p) {
        this.interact.classList.add('is-hidden');
        return;
      }
      this.interact.classList.remove('is-hidden');
      this.interactText.textContent = p.text;
      const key = this.interact.querySelector('.keycap');
      if (key) key.textContent = p.key || 'E';
    }

    toast(text, cls = '') {
      this.toastText.textContent = text;
      this.toastEl.className = 'toast ' + (cls || '');
      this.toastEl.classList.remove('is-hidden');
      this.toastTimer = 2.8;
    }

    _updateToast(dt) {
      if (this.toastTimer > 0) {
        this.toastTimer -= dt;
        if (this.toastTimer <= 0) this.toastEl.classList.add('is-hidden');
      }
      if (this.subtitleTimer > 0) {
        this.subtitleTimer -= dt;
        this.subtitleChars += dt * 42;
        const n = Math.floor(this.subtitleChars);
        if (n < this.subtitleFull.length) {
          this.subtitleText.textContent = this.subtitleFull.slice(0, n);
        } else if (this.subtitleText.textContent !== this.subtitleFull) {
          this.subtitleText.textContent = this.subtitleFull;
        }
        if (this.subtitleTimer <= 0) {
        this.subtitle.classList.add('is-hidden');
        this.subtitleKey = null;
      }
      }
      if (this.hintTimer > 0) {
        this.hintTimer -= dt;
        if (this.hintTimer <= 0) this.controlHint.style.opacity = '0';
      }
    }

    say(speaker, text, hold = 5, key = null) {
      this.subtitle.classList.remove('is-hidden');
      this.subtitleSpeaker.textContent = speaker;
      this.subtitleFull = text;
      this.subtitleKey = key;
      this.subtitleShown = 0;
      this.subtitleChars = 0;
      this.subtitleText.textContent = '';
      this.subtitleTimer = hold + Math.min(2.5, text.length * 0.025);
      if (this.game.audio) this.game.audio.radio();
    }

    addEvent(html, cls = '') {
      const div = document.createElement('div');
      div.className = 'event ' + cls;
      const time = new Date();
      const stamp = `${String(time.getMinutes()).padStart(2, '0')}:${String(time.getSeconds()).padStart(2, '0')}`;
      div.innerHTML = `<span class="dim">${stamp}</span> ${html}`;
      this.eventsEl.prepend(div);
      while (this.eventsEl.children.length > 4) this.eventsEl.removeChild(this.eventsEl.lastChild);
      setTimeout(() => { if (div.parentNode) div.parentNode.removeChild(div); }, 9000);
    }

    onAllyDown(soldier) {
      this.addEvent(RD.t('event.allyDown'), 'bad');
    }

    /* ---------------- scope / fx toggles ---------------- */
    setScope(active) {
      if (!this.scopeEl) return;
      this.scopeEl.classList.toggle('active', !!active);
      this.aiming = !!active;
    }

    setSprinting(v) {
      if (this.sprinting === v) return;
      this.sprinting = v;
      this.speedLines.classList.toggle('sprinting', v);
    }

    setSpeedLines(sprinting, aiming) {
      this.setSprinting(sprinting);
      if (this.speedLines.classList.contains('sprinting') && aiming) this.speedLines.classList.remove('sprinting');
    }

    /* ---------------- compass ---------------- */
    _updateCompass() {
      const cam = this.game.camera;
      if (!cam) return;
      cam.updateMatrixWorld();
      const dir = new T.Vector3();
      cam.getWorldDirection(dir);
      const heading = ((Math.atan2(dir.x, -dir.z) * 180 / Math.PI) + 360) % 360;
      this.heading = heading;
      this.headingDeg.textContent = String(Math.round(heading)).padStart(3, '0');
      if (this.compassTape) {
        const x = -(heading + 180) * this.degPx;
        this.compassTape.style.transform = `translateX(${x.toFixed(1)}px)`;
      }
    }

    /* ---------------- enemy marker ---------------- */
    _updateMarker() {
      const game = this.game;
      if (!this.enemyMarker) return;
      const visible = game.state === 'play' || game.state === 'respawn';
      if (!visible || !game.mech || !game.mech.root.visible) {
        this.enemyMarker.style.display = 'none';
        this.enemyArrow.style.display = 'none';
        return;
      }
      const cam = game.camera;
      cam.updateMatrixWorld();
      const viewport = this.viewport || { w: window.innerWidth, h: window.innerHeight };
      const w = viewport.w, h = viewport.h;
      const chest = game.mech.getChestPos();
      const camPos = cam.position;
      const forward = new T.Vector3();
      cam.getWorldDirection(forward);
      const toTarget = chest.clone().sub(camPos);
      const behind = toTarget.dot(forward) <= 0;
      const p = chest.clone().project(cam);
      let x = (p.x * 0.5 + 0.5) * w;
      let y = (-p.y * 0.5 + 0.5) * h;
      const margin = 64;
      const onScreen = !behind && x > margin && x < w - margin && y > margin && y < h - margin;
      const distance = camPos.distanceTo(chest);

      if (onScreen) {
        this.enemyMarker.style.display = '';
        this.enemyArrow.style.display = 'none';
        this.enemyArrow.style.opacity = '0';
        const scale = 0.62;
        this.enemyMarker.setAttribute('transform', `translate(${(x - 50 * scale).toFixed(1)}, ${(y - 50 * scale).toFixed(1)}) scale(${scale})`);
        this.enemyMarker.classList.add('pulse');
        if (this.markerDist) {
          this.markerDist.setAttribute('x', '50');
          this.markerDist.setAttribute('y', '106');
          this.markerDist.textContent = `${Math.round(distance)}M`;
        }
      } else {
        this.enemyMarker.style.display = 'none';
        this.enemyArrow.style.display = '';
        this.enemyArrow.style.opacity = '1';
        let dx = x - w / 2;
        let dy = y - h / 2;
        if (behind) { dx = -dx; dy = -dy; }
        let len = Math.hypot(dx, dy);
        if (len < 0.5) {
          // target is right behind the camera: point the indicator downward
          dx = 0; dy = 1; len = 1;
        }
        dx /= len; dy /= len;
        const edgeX = w / 2 - margin;
        const edgeY = h / 2 - margin;
        const sx = Math.abs(dx) > 0.001 ? edgeX / Math.abs(dx) : 1e9;
        const sy = Math.abs(dy) > 0.001 ? edgeY / Math.abs(dy) : 1e9;
        const s = Math.min(sx, sy);
        const ax = w / 2 + dx * s;
        const ay = h / 2 + dy * s;
        const angle = Math.atan2(dy, dx) * 180 / Math.PI + 90;
        this.enemyArrow.setAttribute('transform', `translate(${(ax - 50).toFixed(1)}, ${(ay).toFixed(1)}) rotate(${angle.toFixed(1)}, 50, 0)`);
        if (this.markerDist) this.markerDist.textContent = `${Math.round(distance)}M`;
      }
    }

    /* ---------------- mission ---------------- */
    setMission(mission) {
      this.mission = mission;
      if (!mission || mission.state !== 'active') {
        this.missionEl.classList.add('is-hidden');
        this.missionActive = false;
        this.batteryLabel.textContent = RD.t('hud.mission.battery', { pct: 100 });
        return;
      }
      this.missionActive = true;
      this.missionEl.classList.remove('is-hidden');
      const remain = Math.max(0, mission.timer);
      this.missionTimer.textContent = U.formatTime(remain);
      const prog = clamp(1 - remain / mission.duration, 0, 1);
      this.missionProgress.style.width = (prog * 100) + '%';
      const bp = clamp(mission.hp / mission.maxHp, 0, 1);
      this.batteryBar.style.width = (bp * 100) + '%';
      this.batteryLabel.textContent = RD.t('hud.mission.battery', { pct: Math.round(bp * 100) });
      this.missionEl.classList.toggle('urgent', remain < 10 || bp < 0.35);
    }

    /* ---------------- debug ---------------- */
    _updateDebug(dt, force = false) {
      this.debugTimer -= dt;
      if (!force && this.debugTimer > 0) return;
      this.debugTimer = 0.34;
      if (!this.debugVisible) return;
      const game = this.game;
      const mech = game.mech;
      const player = game.player;
      if (!mech) return;
      const info = mech.getDebugInfo();
      const hpPct = clamp(info.hp / info.maxHp, 0, 1);
      const alive = game.soldiers ? game.soldiers.filter((s) => s.alive).length : 0;
      const fps = game.fps ? game.fps.toFixed(0) : '—';
      const calls = game.renderer ? game.renderer.info.render.calls : 0;
      const tris = game.renderer ? (game.renderer.info.render.triangles / 1000).toFixed(0) + 'K' : '—';
      let skills = '';
      for (const s of info.skills) {
        const ready = s.cd <= 0.01;
        skills += `<span class="cd-name">${s.name}</span><span class="cd-val ${ready ? 'ready' : ''}">${ready ? RD.t('debug.ready') : s.cd.toFixed(1) + 's'}</span>`;
      }
      const stateKey = info.stateCode === 'charged' ? 'charged' : info.stateCode;
      const stateText = stateKey === 'skill'
        ? RD.t('debug.state.skill', { skill: RD.t('skill.' + info.skillId) })
        : RD.t('debug.state.' + stateKey);
      const count = info.skills.filter((s) => s.cd <= 0.01).length;
      const stateClass = stateKey === 'overload' ? 'bad' : (stateKey === 'skill' || stateKey === 'ranged' || stateKey === 'melee') ? 'warn' : 'cyan';
      const hpClass = hpPct < 0.3 ? 'bad' : hpPct < 0.6 ? 'warn' : 'ok';
      const targetText = info.targetKind ? RD.t('debug.target.' + info.targetKind) : RD.t('debug.target.none');
      this.debugBody.innerHTML = `
        <div class="dbg-sec">
          <div class="dbg-title"><span>${RD.t('debug.warform')}</span><span>${info.id.toUpperCase()}</span></div>
          <div class="dbg-row">${RD.t('debug.state')} <b class="${stateClass}">${stateText}</b></div>
          <div class="dbg-row">${RD.t('debug.target')} <b>${targetText}</b></div>
          <div class="dbg-row">${RD.t('debug.distance')} <b>${info.dist.toFixed(1)} M</b></div>
          <div class="dbg-row">${RD.t('debug.integrity')} <b class="${hpClass}">${Math.round(info.hp)} / ${info.maxHp}</b></div>
          <div class="dbg-bar"><i class="${hpClass === 'bad' ? 'red' : ''}" style="width:${(hpPct * 100).toFixed(1)}%"></i></div>
          <div class="dbg-row dim">${RD.t('debug.equal')}</div>
        </div>
        <div class="dbg-sec">
          <div class="dbg-title"><span>${RD.t('debug.skills')}</span><span>${RD.t('debug.modules', { n: info.skills.length })}</span></div>
          <div class="dbg-cd">${skills}</div>
        </div>
        <div class="dbg-sec">
          <div class="dbg-title"><span>${RD.t('debug.zone')}</span><span>${RD.t('debug.live')}</span></div>
          <div class="dbg-row">${RD.t('debug.player')} <b class="${player && player.alive ? '' : 'bad'}">${player && player.alive ? RD.t('debug.hp', { hp: Math.round(player.hp) }) : RD.t('debug.signalLost')}</b></div>
          <div class="dbg-row">${RD.t('debug.allies')} <b>${alive} / ${game.squad ? game.squad.targetCount : 60}</b></div>
          <div class="dbg-row">${RD.t('debug.mission')} <b>${game.mission ? game.mission.label : '—'}</b></div>
          <div class="dbg-row">${RD.t('debug.mechPos')} <b>${info.pos.x.toFixed(0)}, ${info.pos.z.toFixed(0)}</b></div>
          <div class="dbg-row">${RD.t('debug.fps')} <b>${fps}</b> · ${RD.t('debug.calls')} <b>${calls}</b></div>
          <div class="dbg-row">${RD.t('debug.tris')} <b>${tris}</b> · ${RD.t('debug.gamestate')} <b>${game.state}</b></div>
        </div>
        <div class="dbg-foot"><span>${RD.t('debug.hide')}</span><span>RE-DEPLOY // v1.0</span></div>
      `;
    }

    toggleDebugForce() {
      this.debugVisible = !this.debugVisible;
      this.debugEl.classList.toggle('is-hidden', !this.debugVisible);
      this._updateDebug(0, true);
      return this.debugVisible;
    }

    /* ---------------- overlays ---------------- */
    onPlayerDeath() {
      this.deathEl.classList.remove('is-hidden');
      this.setScope(false);
      this.setPrompt(null);
      this.deathTimer.textContent = '2.0';
    }

    setDeathTimer(t) {
      if (this.deathTimer) this.deathTimer.textContent = Math.max(0, t).toFixed(1);
    }

    hideDeath() {
      this.deathEl.classList.add('is-hidden');
    }

    showCinematic(kicker, title, sub) {
      this.cineKicker.textContent = kicker;
      this.cineTitle.textContent = title;
      this.cineSub.textContent = sub;
      this.cineProgress.style.width = '0%';
      this.cineEl.classList.remove('is-hidden');
      this.cineEl.classList.add('active');
    }

    updateCinematic(progress, alt) {
      if (this.cineProgress) this.cineProgress.style.width = clamp(progress, 0, 1) * 100 + '%';
      if (alt !== undefined && this.cineAlt) this.cineAlt.textContent = String(Math.max(0, Math.round(alt)));
    }

    hideCinematic() {
      this.cineEl.classList.remove('active');
      this.cineEl.classList.add('is-hidden');
    }

    setRedeployCount(n) {
      if (this.redeployCount) this.redeployCount.textContent = String(n).padStart(2, '0');
    }

    setAllyCount(n) {
      if (this.allyCount) this.allyCount.textContent = String(n);
      if (this.allyMax && this.game.squad) this.allyMax.textContent = String(this.game.squad.targetCount);
    }

    fadeControls() {
      this.hintTimer = 0.01;
    }

    refreshLanguage() {
      if (this.game.player) {
        this._updateWeapons();
        this.setVitals(this.game.player.hp, this.game.player.maxHp);
      }
      this.weaponHint.textContent = this.turretInfo ? RD.t('turret.hint') : RD.t('hud.weapon.hint');
      this.setTurretInfo(this.turretInfo);
      this._updateDebug(0, true);
      if (this.game.mission) this.setMission(this.game.mission);
      if (this.subtitleKey) {
        this.subtitleFull = RD.t(this.subtitleKey);
        this.subtitleShown = this.subtitleFull.length;
        this.subtitleText.textContent = this.subtitleFull;
        this.subtitleSpeaker.textContent = RD.t('radio.command');
      }
      if (this.eventsEl) this.eventsEl.innerHTML = '';
      if (this.toastEl) this.toastEl.classList.add('is-hidden');
    }

    /* ---------------- per frame ---------------- */
    update(dt) {
      this.elapsed += dt;
      this._updateFeedback(dt);
      this._updateToast(dt);
      this._updateMarker();
      this._updateCompass();
      this._updateWeapons();
      this._updateDebug(dt);
      const game = this.game;
      if (game.squad) this.setAllyCount(game.squad.aliveCount());
      if (game.mission) this.setMission(game.mission);
      else this.missionEl.classList.add('is-hidden');
    }
  }

  RD.HUD = HUD;
})();
