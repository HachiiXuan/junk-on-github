import { FACTIONS } from '../config.js';
import {
  t, getLanguage, initLanguage, onLanguageChange, toggleLanguage,
  levelNumeral, levelName, levelShort, factionName,
} from './i18n.js';

const $ = (id) => document.getElementById(id);

const INTRO_SPECS = [
  { faction: 0, comp: 'intro.secComp', color: '#7fb4e8' },
  { faction: 1, comp: 'intro.rebComp', color: '#e0ad62' },
  { faction: 2, comp: 'intro.voidComp', color: '#c084fc' },
];

export class HUD {
  constructor(actions = {}) {
    this.actions = actions;
    this.el = {
      intro: $('intro'), loader: $('loader'), start: $('start'),
      panel: $('panel'), panelOpen: $('panel-open'), panelClose: $('panel-close'),
      modeSeg: $('mode-seg'), levelButtons: $('level-buttons'),
      popLimit: $('pop-limit'), popLimitVal: $('pop-limit-val'),
      spawnToggle: $('spawn-toggle'), soundToggle: $('sound-toggle'),
      detailToggle: $('detail-toggle'), qualityStatus: $('quality-status'),
      deployBtn: $('deploy-btn'), focusBtn: $('focus-btn'),
      levelNum: $('level-num'), levelName: $('level-name'), sitFill: $('sit-fill'),
      sitTicks: $('sit-ticks'), levelMode: $('level-mode'), levelTimer: $('level-timer'),
      roTotal: $('ro-total'), roSec: $('ro-sec'), roReb: $('ro-reb'), roVoid: $('ro-void'), roFps: $('ro-fps'),
      toast: $('toast'), toastV: $('toast-v'), toastN: $('toast-n'),
      factionList: $('faction-list'), introFactions: $('intro-factions'),
      hint: $('hint'), playerHud: $('player-hud'), playerHp: $('player-hp'),
      playerHpFill: $('player-hp-fill'), playerState: $('player-state'),
      death: $('death'), deathTimer: $('death-timer'),
      supportStatus: $('support-status'), supportBanner: $('support-banner'), supportText: $('support-text'),
      langToggle: $('lang-toggle'),
    };
    this.mode = 'auto';
    this.level = 1;
    this.supportKey = 'none';
    this._counts = null;
    this._deployed = false;
    this._detailMode = true;
    this._toastLevel = 1;
    this._bannerKey = null;

    initLanguage();
    this.buildStatic();
    this.wire();
    this.refreshLanguage();
    onLanguageChange(() => this.refreshLanguage());
  }

  // -------------------------------------------------------------------------
  buildStatic() {
    const ticks = this.el.sitTicks;
    ticks.innerHTML = '';
    for (let i = 0; i < 5; i++) {
      const d = document.createElement('div');
      d.className = 'sit-tick';
      d.style.bottom = `${((i + 0.5) / 5) * 100}%`;
      d.innerHTML = `<i>0${i + 1}</i>`;
      ticks.appendChild(d);
    }

    // faction rows
    this.el.factionList.innerHTML = '';
    for (const f of FACTIONS) {
      const row = document.createElement('div');
      row.className = `fl-row ${f.key}`;
      row.innerHTML = '<span class="swatch"></span><span class="name"></span>'
        + '<span class="bar"><i></i></span><span class="num">0</span>';
      row.querySelector('.name').textContent = t(`faction.${f.id}.row`);
      this.el.factionList.appendChild(row);
    }

    // intro faction cards
    this.el.introFactions.innerHTML = '';
    for (const spec of INTRO_SPECS) {
      const f = FACTIONS[spec.faction];
      const d = document.createElement('div');
      d.className = 'if-card';
      d.style.setProperty('--c', spec.color);
      d.innerHTML = '<b></b><span></span><em></em>';
      d.querySelector('b').textContent = factionName(f.id);
      d.querySelector('span').textContent = f.english;
      d.querySelector('em').textContent = t(spec.comp);
      this.el.introFactions.appendChild(d);
    }

    // manual escalation tiles
    for (const b of this.el.levelButtons.querySelectorAll('button[data-level]')) {
      const n = Number(b.dataset.level);
      b.querySelector('b').textContent = levelNumeral(n);
      b.querySelector('span').textContent = levelShort(n);
    }
  }

  wire() {
    const a = this.actions;
    this.el.start.addEventListener('click', () => a.start?.());
    this.el.panelOpen.addEventListener('click', () => this.setPanelOpen(true));
    this.el.panelClose.addEventListener('click', () => this.setPanelOpen(false));

    this.el.modeSeg.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-mode]');
      if (!b) return;
      a.mode?.(b.dataset.mode);
    });
    this.el.levelButtons.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-level]');
      if (!b) return;
      a.level?.(Number(b.dataset.level));
    });
    this.el.popLimit.addEventListener('input', () => {
      const v = Number(this.el.popLimit.value);
      this.setPopLimit(v);
      a.popLimit?.(v);
    });
    this.el.spawnToggle.addEventListener('change', () => a.spawnToggle?.(this.el.spawnToggle.checked));
    this.el.soundToggle.addEventListener('change', () => a.soundToggle?.(this.el.soundToggle.checked));
    this.el.detailToggle.addEventListener('change', () => a.detail?.(this.el.detailToggle.checked));
    this.el.deployBtn.addEventListener('click', () => a.deploy?.());
    this.el.focusBtn.addEventListener('click', () => a.focus?.());
    this.el.langToggle.addEventListener('click', () => toggleLanguage());

    setTimeout(() => this.el.hint?.classList.add('fade'), 16000);
  }

  refreshLanguage() {
    this.buildStatic();
    this.setMode(this.mode);
    this.setLevel(this.level);
    this.setDeployed(this._deployed);
    this.setPopLimit(Number(this.el.popLimit.value));
    this.setSupport(this.supportKey);
    this.setDetail(this._detailMode);
    if (this._counts) this.setCounts(...this._counts);
    else this.setCounts(0, 0, 0, 0, 0);

    const lang = getLanguage();
    this.el.langToggle.classList.toggle('lang-en', lang === 'en');
    this.el.langToggle.classList.toggle('lang-zh', lang === 'zh');
    this.el.langToggle.setAttribute('aria-label', t('hud.langTitle'));
    this.el.langToggle.title = t('hud.langTitle');

    this.el.toastV.textContent = levelNumeral(this._toastLevel || this.level);
    this.el.toastN.textContent = levelName(this._toastLevel || this.level);
    if (this._bannerKey) {
      this.el.supportText.textContent = `${t('support.label')}${t('support.sep')}${t(`support.${this._bannerKey}`)}`;
    }
  }

  setPanelOpen(open) {
    this.el.panel.classList.toggle('open', open);
    this.el.panel.setAttribute('aria-hidden', String(!open));
    document.body.classList.toggle('panel-open', open);
  }

  togglePanel() {
    this.setPanelOpen(!this.el.panel.classList.contains('open'));
  }

  setStarted() {
    document.body.classList.add('started');
    this.el.intro.classList.add('gone');
  }

  loaderDone() {
    this.el.loader.classList.add('gone');
  }

  setMode(mode) {
    this.mode = mode;
    for (const b of this.el.modeSeg.querySelectorAll('button')) {
      b.classList.toggle('on', b.dataset.mode === mode);
      b.textContent = b.dataset.mode === 'auto' ? t('panel.auto') : t('panel.manual');
    }
    this.el.levelMode.textContent = mode === 'auto' ? t('hud.auto') : t('hud.manual');
  }

  setLevel(level) {
    this.level = level;
    for (const b of this.el.levelButtons.querySelectorAll('button')) {
      const n = Number(b.dataset.level);
      b.classList.toggle('on', n === level);
      b.querySelector('b').textContent = levelNumeral(n);
      b.querySelector('span').textContent = levelShort(n);
    }
    for (let i = 0; i < 5; i++) {
      this.el.sitTicks.children[i]?.classList.toggle('on', i < level);
    }
    this.el.levelNum.textContent = levelNumeral(level);
    this.el.levelName.textContent = levelName(level);
  }

  setProgress(level, progress, timerText) {
    const fill = ((level - 1) + Math.min(1, Math.max(0, progress))) / 5;
    this.el.sitFill.style.height = `${Math.max(2, fill * 100).toFixed(1)}%`;
    this.el.levelTimer.textContent = timerText;
  }

  toast(level) {
    this._toastLevel = level;
    this.el.toastV.textContent = levelNumeral(level);
    this.el.toastN.textContent = levelName(level);
    this.el.toast.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => this.el.toast.classList.remove('show'), 3200);
  }

  setCounts(sec, reb, voidN, total, fps) {
    this._counts = [sec, reb, voidN, total, fps];
    this.el.roSec.textContent = sec.toLocaleString();
    this.el.roReb.textContent = reb.toLocaleString();
    this.el.roVoid.textContent = voidN.toLocaleString();
    this.el.roTotal.textContent = total.toLocaleString();
    this.el.roFps.textContent = fps ? Math.round(fps) : '--';

    const nums = [sec, reb, voidN];
    this.el.factionList.querySelectorAll('.fl-row').forEach((row, i) => {
      row.querySelector('.num').textContent = nums[i].toLocaleString();
      const max = Math.max(1, sec, reb, voidN);
      row.querySelector('.bar i').style.width = `${(nums[i] / max) * 100}%`;
    });
  }

  setDeployed(deployed) {
    this._deployed = deployed;
    document.body.classList.toggle('deployed', deployed);
    this.el.deployBtn.classList.toggle('active', deployed);
    this.el.deployBtn.querySelector('b').textContent = deployed ? t('panel.return') : t('panel.deploy');
    if (!deployed) document.body.classList.remove('dead');
  }

  setPlayerHp(hp, max) {
    const r = Math.max(0, Math.min(1, hp / max));
    this.el.playerHp.textContent = Math.max(0, Math.ceil(hp));
    this.el.playerHpFill.style.width = `${r * 100}%`;
    this.el.playerHpFill.style.background = r < 0.3
      ? 'linear-gradient(90deg,#ff5b3c,#ff9a6d)'
      : 'linear-gradient(90deg,#76e0c2,#a9f4d8)';
  }

  setPlayerState(text) {
    this.el.playerState.textContent = text;
  }

  setDead(dead, timer = 0) {
    document.body.classList.toggle('dead', dead);
    if (dead) this.el.deathTimer.textContent = Math.ceil(timer);
  }

  setSupport(key, banner = false) {
    this.supportKey = key || 'none';
    const text = `${t('support.label')}${t('support.sep')}${t(`support.${this.supportKey}`)}`;
    this.el.supportStatus.textContent = text;
    if (banner) {
      this._bannerKey = this.supportKey;
      this._bannerText = text;
      this.banner(text);
    }
  }

  banner(text) {
    this.el.supportText.textContent = text;
    this.el.supportBanner.classList.add('show');
    clearTimeout(this._sbT);
    this._sbT = setTimeout(() => {
      this.el.supportBanner.classList.remove('show');
      this._bannerKey = null;
    }, 3600);
  }

  setPopLimit(v) {
    this.el.popLimitVal.textContent = v >= 22000 ? t('panel.unlimited') : v.toLocaleString();
  }

  setDetail(enabled) {
    this._detailMode = !!enabled;
    this.el.detailToggle.checked = this._detailMode;
    this.el.qualityStatus.textContent = t(this._detailMode ? 'panel.detailActive' : 'panel.optimized');
    this.el.qualityStatus.classList.toggle('on', this._detailMode);
    document.body.classList.toggle('detail', this._detailMode);
  }
}
