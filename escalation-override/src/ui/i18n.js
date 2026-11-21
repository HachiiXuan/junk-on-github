// -----------------------------------------------------------------------------
// Minimal bilingual layer. English is the default; on first visit a Chinese
// browser language automatically switches to Chinese. A saved choice wins.
// -----------------------------------------------------------------------------

const STORAGE_KEY = 'eo.lang';
const listeners = new Set();

const STRINGS = {
  'app.title': {
    en: 'ESCALATION OVERRIDE // Desert Theater 03',
    zh: '态势失控 // 沙漠战区 03',
  },
  'app.desc': {
    en: 'A Three.js desert mass-battle theater: three factions, five escalation levels and more than ten thousand soldiers.',
    zh: 'Three.js 沙漠大规模战场：三个派系、五级态势、万人同屏。',
  },
  'error.boot': { en: 'THEATER GENERATION FAILED', zh: '战区生成失败' },

  'brand.sub': {
    en: 'DESERT THEATER <i>/ SECTOR 03</i>',
    zh: '态势失控 <i>/ 沙漠战区 · 03</i>',
  },

  'hud.total': { en: 'COMBATANTS', zh: '战场单位' },
  'hud.sec': { en: 'SECURITY', zh: '安保' },
  'hud.reb': { en: 'REBELS', zh: '反抗' },
  'hud.void': { en: 'VOIDBORN', zh: '虚空' },
  'hud.levelUnit': { en: 'LV', zh: '级' },
  'hud.auto': { en: 'AUTO', zh: '自动演进' },
  'hud.manual': { en: 'MANUAL', zh: '手动覆盖' },
  'hud.manualShort': { en: 'MANUAL', zh: '手动' },
  'hud.toastK': { en: 'ESCALATION LEVEL', zh: '态势等级' },
  'hud.deathK': { en: 'OBSERVER DOWN', zh: '观察员阵亡' },
  'hud.redeploy': { en: 'REDEPLOY IN', zh: '重新部署' },
  'hud.observer': { en: 'OBSERVER', zh: '观察员' },
  'hud.playerState': { en: 'SECURITY ALLY · UNARMED', zh: '与安保部队友军 · 无武装' },
  'hud.signal': { en: 'SIGNAL LOST · REDEPLOYING', zh: '信号中断 · 正在重新部署' },
  'hud.command': { en: 'COMMAND', zh: '指 挥' },
  'hud.openTitle': { en: 'Command panel (Tab)', zh: '指挥面板 (Tab)' },
  'hud.closeTitle': { en: 'Close (Tab)', zh: '关闭 (Tab)' },
  'hud.panelTitle': { en: 'TACTICAL COMMAND', zh: '战术指挥' },
  'hud.langTitle': { en: 'Switch language', zh: '切换语言' },
  'hud.deployTitle': { en: 'Deploy observer', zh: '部署观察员' },

  'panel.situation': { en: 'SITUATION', zh: '态势演进' },
  'panel.auto': { en: 'AUTO', zh: '自动' },
  'panel.manual': { en: 'MANUAL', zh: '手动' },
  'panel.situationNote': {
    en: 'Manual override changes theater intensity immediately; over-cap units are not removed.',
    zh: '手动覆盖将立即改变战场强度；超额单位不会消失。',
  },
  'panel.force': { en: 'FORCE CONTROL', zh: '兵力管制' },
  'panel.popLimit': { en: 'POPULATION CAP', zh: '人数上限' },
  'panel.unlimited': { en: 'UNLIMITED', zh: '无限制' },
  'panel.spawn': { en: 'REINFORCEMENTS', zh: '持续生成新单位' },
  'panel.audio': { en: 'BATTLE AUDIO', zh: '战场音效' },
  'panel.render': { en: 'RENDER & SIMULATION', zh: '画面与模拟' },
  'panel.detail': { en: 'DETAIL MODE', zh: '细节模式' },
  'panel.detailNote': {
    en: '60 Hz unit simulation, native-resolution rendering and denser effects.',
    zh: '60Hz 单位模拟、原生分辨率与更密集特效。',
  },
  'panel.optimized': { en: 'OPTIMIZED · ADAPTIVE', zh: '优化模式 · 自适应' },
  'panel.detailActive': { en: 'DETAIL · 60 HZ', zh: '细节模式 · 60Hz' },
  'panel.observer': { en: 'OBSERVER', zh: '观察员' },
  'panel.deploy': { en: 'DEPLOY TO GROUND', zh: '部署到地面' },
  'panel.return': { en: 'RETURN TO OVERVIEW', zh: '返回高空视角' },
  'panel.observerNote': {
    en: 'Unarmed. Allied with Security; the other factions will attack you.',
    zh: '无武装。与安保部队友军，会被其他派系攻击。',
  },
  'panel.focus': { en: 'THEATER CENTER', zh: '回到战场中心' },
  'panel.theater': { en: 'THEATER', zh: '战区态势' },

  'support.label': { en: 'TACTICAL SUPPORT', zh: '战术支援' },
  'support.sep': { en: ': ', zh: '：' },
  'support.none': { en: 'NOT DEPLOYED', zh: '未部署' },
  'support.all': { en: 'DRONE · ARTILLERY · MANTA', zh: '无人机 · 火炮阵地 · 虚空蝠鲼' },
  'banner.mantaIn': { en: 'VOID MANTA · PORTAL OPEN', zh: '虚空蝠鲼 · 传送门开启' },
  'banner.mantaOut': { en: 'VOID MANTA · DEPARTING', zh: '虚空蝠鲼 · 离场' },
  'banner.droneDeploy': { en: 'SECURITY DRONE · ENTERING THEATER', zh: '安保无人机 · 进入战场' },
  'banner.droneVolley': { en: 'DRONE · MISSILE SALVO', zh: '无人机 · 导弹齐射' },
  'banner.droneMg': { en: 'DRONE · SUPPRESSIVE FIRE', zh: '无人机 · 机枪压制' },
  'banner.detailOn': { en: 'DETAIL MODE · 60 HZ', zh: '细节模式 · 60Hz' },
  'banner.detailOff': { en: 'OPTIMIZED MODE · ADAPTIVE', zh: '优化模式 · 自适应' },

  'hint.move': { en: '<b>WASD</b> PAN', zh: '<b>WASD</b> 移动视角' },
  'hint.zoom': { en: '<b>WHEEL</b> ZOOM', zh: '<b>滚轮</b> 缩放' },
  'hint.rotate': { en: '<b>Q / E</b> ROTATE', zh: '<b>Q / E</b> 旋转' },
  'hint.orbit': { en: '<b>RIGHT-DRAG</b> ORBIT', zh: '<b>右键拖动</b> 环绕' },
  'hint.panel': { en: '<b>TAB</b> COMMAND', zh: '<b>Tab</b> 指挥面板' },
  'hint.deploy': { en: '<b>V</b> DEPLOY', zh: '<b>V</b> 部署' },

  'intro.status': { en: 'LINK STABLE', zh: '链路稳定' },
  'intro.cn': { en: 'DESERT THEATER 03', zh: '态 势 失 控' },
  'intro.brief': {
    en: 'Three factions meet in a cloudless desert noon. The situation only escalates —<br>from patrol contact to a ten-thousand-strong melee, then tactical support rains down.<br><b>You have no weapon.</b> Watch, or step inside.',
    zh: '三个派系在无云的沙漠正午相遇。态势只会随时间升级——<br>从巡逻接触，到万人混战，再到战术支援倾泻而下。<br><b>你没有武器。</b>你只能观察，或走进去。',
  },
  'intro.enter': { en: 'ENTER THEATER', zh: '进 入 战 场' },
  'intro.enterSub': { en: '进 入 战 场', zh: 'ENTER THEATER' },
  'intro.keys': {
    en: '<span><b>WASD</b> PAN</span><span><b>WHEEL</b> ZOOM</span><span><b>Q/E</b> ROTATE</span><span><b>TAB</b> COMMAND</span><span><b>V</b> DEPLOY OBSERVER</span>',
    zh: '<span><b>WASD</b> 平移</span><span><b>滚轮</b> 缩放</span><span><b>Q/E</b> 旋转</span><span><b>Tab</b> 指挥面板</span><span><b>V</b> 部署观察员</span>',
  },
  'intro.bottom1': { en: 'DESERT FRONT · NOON', zh: '沙漠前线 · 正午' },
  'intro.bottom2': {
    en: '3 FACTIONS · 5 ESCALATION LEVELS · 10,000+ COMBATANTS',
    zh: '3 派系 · 5 级态势 · 万人同屏',
  },
  'intro.bottom3': { en: 'WEB AUDIO SYNTHESIS', zh: 'WEB AUDIO 合成' },
  'intro.secComp': { en: 'RIFLEMEN 90% · HEAVY 10%', zh: '步枪兵 90% · 重装精锐 10%' },
  'intro.rebComp': { en: 'FIGHTERS 80% · LASER 20%', zh: '战士 80% · 激光专家 20%' },
  'intro.voidComp': { en: 'TRIPODS 95% · DEFENDERS 5%', zh: '三足行者 95% · 晶核防御者 5%' },
  'loader.text': {
    en: 'GENERATING THEATER<i>正在生成战区</i>',
    zh: '正在生成战区<i>GENERATING THEATER</i>',
  },

  'level.1.numeral': { en: 'I', zh: '一' },
  'level.1.name': { en: 'Patrol Contact', zh: '巡航接触' },
  'level.1.short': { en: 'PATROL', zh: '巡航' },
  'level.2.numeral': { en: 'II', zh: '二' },
  'level.2.name': { en: 'Sweep', zh: '全面搜敌' },
  'level.2.short': { en: 'SEARCH', zh: '搜敌' },
  'level.3.numeral': { en: 'III', zh: '三' },
  'level.3.name': { en: 'Regiment', zh: '兵团投入' },
  'level.3.short': { en: 'REGIMENT', zh: '兵团' },
  'level.4.numeral': { en: 'IV', zh: '四' },
  'level.4.name': { en: 'Tactical Support', zh: '战术支援' },
  'level.4.short': { en: 'SUPPORT', zh: '支援' },
  'level.5.numeral': { en: 'V', zh: '五' },
  'level.5.name': { en: 'Override', zh: '失控' },
  'level.5.short': { en: 'OVERRIDE', zh: '失控' },

  'faction.0.name': { en: 'Security Division', zh: '安保部队' },
  'faction.0.row': { en: 'SECURITY', zh: '安保部队' },
  'faction.1.name': { en: 'Rebel Coalition', zh: '反抗军' },
  'faction.1.row': { en: 'REBELS', zh: '反抗军' },
  'faction.2.name': { en: 'Voidborn', zh: '虚空裔' },
  'faction.2.row': { en: 'VOIDBORN', zh: '虚空裔' },
};

function detectLanguage() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'en' || saved === 'zh') return saved;
  } catch {}
  const nav = (navigator.language || (navigator.languages && navigator.languages[0]) || 'en').toLowerCase();
  // English is the default; only a Chinese browser language flips to Chinese.
  return nav.startsWith('zh') ? 'zh' : 'en';
}

let current = detectLanguage();
let initialised = false;

export function getLanguage() {
  return current;
}

export function isChinese() {
  return current === 'zh';
}

export function t(key, vars) {
  const entry = STRINGS[key];
  const value = entry ? entry[current] ?? entry.en : key;
  if (!vars) return value;
  return value.replace(/\{(\w+)\}/g, (_, name) => (vars[name] ?? ''));
}

export function levelNumeral(level) {
  return t(`level.${level}.numeral`);
}

export function levelName(level) {
  return t(`level.${level}.name`);
}

export function levelShort(level) {
  return t(`level.${level}.short`);
}

export function factionName(id) {
  return t(`faction.${id}.name`);
}

export function setLanguage(language) {
  if (language !== 'en' && language !== 'zh') return;
  if (language === current && initialised) return;
  current = language;
  try { localStorage.setItem(STORAGE_KEY, language); } catch {}
  applyDom();
  for (const fn of listeners) fn(current);
}

export function toggleLanguage() {
  setLanguage(current === 'zh' ? 'en' : 'zh');
}

export function onLanguageChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function applyDom(root = document) {
  if (!root || !root.querySelectorAll) return;
  initialised = true;
  if (root.documentElement) root.documentElement.lang = current === 'zh' ? 'zh-CN' : 'en';
  if (root.title !== undefined) root.title = t('app.title');
  const desc = root.querySelector('meta[name="description"]');
  if (desc) desc.setAttribute('content', t('app.desc'));
  const ogTitle = root.querySelector('meta[property="og:title"]');
  if (ogTitle) ogTitle.setAttribute('content', t('app.title'));
  const ogDesc = root.querySelector('meta[property="og:description"]');
  if (ogDesc) ogDesc.setAttribute('content', t('app.desc'));

  for (const el of root.querySelectorAll('[data-i18n]')) {
    const value = t(el.dataset.i18n);
    if (el.hasAttribute('data-i18n-html')) el.innerHTML = value;
    else el.textContent = value;
  }
  for (const el of root.querySelectorAll('[data-i18n-title]')) {
    el.title = t(el.dataset.i18nTitle);
  }
}

export function initLanguage() {
  applyDom();
}
