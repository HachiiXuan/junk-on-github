/* ============================================================
   RE-DEPLOY / i18n.js
   Bilingual UI (English default, Chinese available), first-run
   browser-language detection, persisted manual choice.
   ============================================================ */
(function () {
  'use strict';
  const RD = (window.RD = window.RD || {});
  const STORAGE_KEY = 'redeploy.lang';

  const DICT = {
    en: {
      'app.title': 'RE-DEPLOY // Battlefield Recovery',

      'build.heightfield': 'Generating terrain heightfield',
      'build.terrain': 'Laying battlefield surface',
      'build.environment': 'Initializing lighting environment',
      'build.sky': 'Building sky and orbital debris',
      'build.bunkers': 'Casting fortifications',
      'build.airship': 'Crashing the airship',
      'build.turrets': 'Deploying turret nodes',
      'build.pickups': 'Placing weapons and supplies',
      'build.battery': 'Powering the battery node',
      'build.scatter': 'Scattering rocks and trench lines',
      'build.atmosphere': 'Seeding battlefield atmosphere',
      'build.done': 'Battlefield synchronized',
      'radar.build': 'Synchronizing battlefield terrain…',
      'radar.ready': 'Scan complete · Friendly beacon confirmed',
      'radar.click': 'Click the green beacon · Execute solo drop',
      'radar.audio.standby': 'Audio offline · Click anywhere to wake',
      'radar.audio.online': 'Audio online · Idle scan',
      'radar.audio.unavailable': 'Audio unavailable · Silent mode',
      'radar.scanning': 'Scanning {pct}%',
      'radar.scanComplete': 'SCAN COMPLETE // 04 SIGNALS',
      'radar.error': 'Battlefield initialization failed · Refresh the page',
      'radar.contact.debris': 'DEBRIS',
      'radar.contact.noResponse': 'NO RESPONSE',
      'radar.contact.ghost': 'SIGNAL GHOST',
      'radar.contact.noCarrier': 'NO CARRIER',
      'radar.contact.beacon': 'FRIENDLY BEACON',
      'radar.mute.off': 'Audio: ON',
      'radar.mute.on': 'Audio: OFF',
      'radar.lang': 'Language',

      'weapon.rifle.name': 'VK-77 Assault Rifle',
      'weapon.rifle.mode': 'Full-auto · 5.56 AP',
      'weapon.shotgun.name': 'BR-12 Combat Shotgun',
      'weapon.shotgun.mode': 'Pump · 12 GA',
      'weapon.sniper.name': 'M-99 Anti-Materiel Rifle',
      'weapon.sniper.mode': 'Bolt · 6.0× optic',
      'weapon.rpg.name': 'AT-4 Rocket Launcher',
      'weapon.rpg.mode': 'Single shot · HEAT',

      'turret.mg': 'M-9 Machine Gun',
      'turret.flak': 'A-7 AA Gun',
      'turret.mg.short': 'MG',
      'turret.flak.short': 'FLAK',
      'turret.mode.mg': 'Direct fire',
      'turret.mode.flak': 'Airburst',
      'interact.enterTurret': 'Mount {turret}',
      'interact.leaveTurret': 'Leave turret',
      'interact.pickup': 'Pick up {weapon}',
      'interact.mission': 'Activate defense protocol',
      'turret.enter': '{turret} linked',
      'turret.destroyed': 'TURRET DESTROYED // Ejecting',
      'turret.info': 'TURRET LINK · {mode} · HULL {pct}%',
      'turret.hint': 'LMB Fire · E Leave turret',
      'turret.ammo': '{type} · {ammo}',

      'hud.vitals.stable': 'STABLE',
      'hud.vitals.damaged': 'DAMAGED',
      'hud.vitals.critical': 'CRITICAL',
      'hud.weapon.hint': 'LMB Fire · R Reload · Wheel Switch',
      'hud.mission.battery': 'BATTERY {pct}%',
      'hud.mission.active': 'DEFENSE PROTOCOL ACTIVE',
      'hud.mission.name': 'GRID BATTERY · DEFENSE PROTOCOL',

      'prompt.locked': 'Mouse lock unavailable · Free-look fallback',

      'debug.title': 'WARFORM TELEMETRY',
      'debug.warform': 'WARFORM // WAR MACHINE',
      'debug.state': 'STATE',
      'debug.target': 'TARGET',
      'debug.distance': 'DISTANCE',
      'debug.integrity': 'INTEGRITY',
      'debug.equal': 'Target selection: equal weight · no player bias',
      'debug.skills': 'SKILL COOLDOWNS',
      'debug.modules': '{n} MODULES',
      'debug.zone': 'BATTLEFIELD STATUS',
      'debug.player': 'PLAYER',
      'debug.allies': 'ALLIES',
      'debug.mission': 'MISSION NODE',
      'debug.mechPos': 'MECH COORD',
      'debug.fps': 'FPS',
      'debug.calls': 'CALLS',
      'debug.tris': 'TRIS',
      'debug.gamestate': 'STATE',
      'debug.hide': 'P HIDE TELEMETRY',
      'debug.signalLost': 'SIGNAL LOST',
      'debug.hp': 'HP {hp}',
      'debug.ready': 'READY',
      'debug.live': 'LIVE',
      'debug.target.player': 'Player',
      'debug.target.soldier': 'Ally infantry',
      'debug.target.battery': 'Grid battery',
      'debug.target.none': 'NONE',
      'debug.state.spawn': 'DEPLOYING',
      'debug.state.hunt': 'HUNTING',
      'debug.state.engage': 'ENGAGED',
      'debug.state.melee': 'MELEE ATTACK',
      'debug.state.ranged': 'RANGED FIRE',
      'debug.state.skill': 'SKILL: {skill}',
      'debug.state.charged': 'CHARGING SHOCKWAVE',
      'debug.state.overload': 'OVERLOADED',

      'skill.blink': 'Blink Dash',
      'skill.leap': 'Leap Jump',
      'skill.slam': 'Sky Slam',
      'skill.charge': 'Impact Rush',
      'skill.shockwave': 'Overcharge Pulse',
      'skill.laser': 'Prism Laser',
      'skill.missiles': 'Missile Storm',

      'mission.label.idle': 'STANDBY',
      'mission.label.active': 'DEFENDING',
      'mission.label.cooldown': 'REPAIRING',
      'mission.label.complete': 'COMPLETE',
      'mission.label.failed': 'DESTROYED',
      'mission.start.radio': 'Defense protocol active. The warform is turning toward the battery — hold it for thirty seconds.',
      'mission.start.toast': 'Mission node: Grid Battery · Hold 30 seconds',
      'mission.start.event': 'MISSION NODE 01 // <b>DEFENSE PROTOCOL ACTIVE</b>',
      'mission.success.radio': 'Good work. The battery is stable and the warform is recalculating. Rearm and regroup.',
      'mission.success.toast': 'Defense protocol complete // Battery stable',
      'mission.success.event': 'MISSION NODE 01 // <b>DEFENSE COMPLETE</b>',
      'mission.success.reward': 'Resupply complete · all weapons refilled',
      'mission.fail.radio': 'Node lost. The battery is scrap — wait for repairs, then try again.',
      'mission.fail.toast': 'Defense protocol failed // Battery destroyed',
      'mission.fail.event': 'MISSION NODE 01 // <b>DEFENSE FAILED</b>',
      'mission.batteryHit': 'Battery hit <b>-{amount}</b>',
      'mission.repair.event': 'Battery repaired // Node available',

      'death.kicker': 'SIGNAL LOST',
      'death.title': 'SIGNAL LOST',
      'death.sub': 'VITALS FLATLINED · REDEPLOY PROTOCOL',

      'cine.kicker': 'REDEPLOY PROTOCOL',
      'cine.pod.title': 'DROP POD DEPLOYMENT',
      'cine.pod.sub': 'DROP POD · ATMOSPHERIC ENTRY',
      'cine.redeploy.title': 'DEPLOYING',
      'cine.redeploy.sub': 'DROP POD · EMERGENCY INSERTION',
      'cine.bunker.title': 'BUNKER EXIT',
      'cine.bunker.sub': 'BUNKER EXIT · SURFACE ACCESS',
      'cine.replace.title': 'FIELD REPLACEMENT',
      'cine.replace.sub': 'NEW SOLDIER · TACTICAL HANDOFF',

      'redeploy.pod.toast': 'Redeploy complete',
      'redeploy.replace.toast': 'Field replacement complete',
      'redeploy.event.pod': 'REDEPLOY // <b>SIGNAL RESTORED</b>',
      'redeploy.event.replace': 'REDEPLOY // <b>FIELD REPLACEMENT</b>',
      'redeploy.intro.radio': 'Redeploy complete. The warform is in the zone — keep moving, use the turrets and heavy weapons.',
      'redeploy.intro.event': 'DROP COMPLETE // <b>SECTOR LINK</b>',
      'redeploy.drop.complete': 'DROP COMPLETE',

      'event.allyDown': 'ALLY SIGNAL LOST',
      'event.damage': 'HIT // <b>{source}</b>',
      'event.mechOverload': 'WARFORM OVERLOAD // <b>SHUTDOWN</b>',
      'event.mechReboot': 'WARFORM REBOOT // <b>THREAT RESTORED</b>',
      'event.mechOverloadToast': 'WARFORM CORE OVERLOAD // 10 SECOND WINDOW',
      'event.mechRebootToast': 'WARFORM REBOOTING',
      'event.artilleryIncoming': 'ORBITAL ARTILLERY // <b>WARFORM LOCKED</b>',
      'event.artilleryImpact': 'ORBITAL ARTILLERY // <b>AREA IMPACT</b>',
      'event.missionStart': 'MISSION NODE 01 // <b>DEFENSE PROTOCOL ACTIVE</b>',

      'radio.command': 'COMMAND',
      'radio.overload': "It's overloaded! Ten seconds — reposition and prepare.",
      'radio.redeploy': 'Redeploy complete. The warform is in the zone — keep moving, use the turrets and heavy weapons.',

      'toast.outOfAmmo': 'OUT OF AMMO',
      'toast.mouseLock': 'Mouse lock unavailable · Free-look fallback',
      'toast.audioMuted': 'AUDIO MUTED',
      'toast.audioOn': 'AUDIO RESTORED',
      'toast.supply': 'RESUPPLY COMPLETE · ALL WEAPONS REFILLED',
      'toast.pickup': 'PICKED UP {weapon}',
      'toast.redeploy': 'REDEPLOY COMPLETE',
      'toast.replace': 'FIELD REPLACEMENT COMPLETE',
      'toast.missionActive': 'MISSION NODE: GRID BATTERY · HOLD 30 SECONDS',
      'toast.missionSuccess': 'DEFENSE PROTOCOL COMPLETE // BATTERY STABLE',
      'toast.missionFail': 'DEFENSE PROTOCOL FAILED // BATTERY DESTROYED',

      'damage.blade': 'WARFORM BLADE',
      'damage.leap': 'WARFORM IMPACT',
      'damage.charge': 'WARFORM IMPACT',
      'damage.slam': 'SKY SLAM',
      'damage.shockwave': 'SHOCKWAVE',
      'damage.laser': 'PRISM LASER',
      'damage.missile': 'MISSILE STORM',
      'damage.artillery': 'ARTILLERY',
      'damage.explosion': 'EXPLOSION',
      'damage.mechFire': 'WARFORM FIRE CONTROL',
      'damage.turret': 'TURRET DESTRUCTION',
      'damage.crush': 'WARFORM CRUSH',
      'damage.debug': 'DEBUG KILL',
      'boot.failed': 'BOOT FAILED',

      'hud.ammoInf': '∞',
      'hud.mg': 'MG',
      'hud.flak': 'FLAK',
    },
    zh: {
      'app.title': 'RE-DEPLOY // 再部署',

      'build.heightfield': '生成地形高度场',
      'build.terrain': '铺设战区地表',
      'build.environment': '初始化光照环境',
      'build.sky': '构建天空与轨道残骸',
      'build.bunkers': '浇筑掩体工事',
      'build.airship': '坠落空艇残骸',
      'build.turrets': '部署炮台节点',
      'build.pickups': '布置武器与补给',
      'build.battery': '电磁电池组',
      'build.scatter': '散布岩石与壕沟防线',
      'build.atmosphere': '战场氛围粒子',
      'build.done': '战场同步完成',
      'radar.build': '正在同步战场地形数据…',
      'radar.ready': '扫描完成 · 已确认友军信标',
      'radar.click': '点击绿色信标 · 执行单人空降',
      'radar.audio.standby': '音频系统待机 · 点击任意处唤醒',
      'radar.audio.online': '音频系统在线 · 待机扫描中',
      'radar.audio.unavailable': '音频不可用 · 静默模式',
      'radar.scanning': '扫描中 {pct}%',
      'radar.scanComplete': '扫描完成 // 04 信号',
      'radar.error': '战区初始化失败 · 请刷新页面',
      'radar.contact.debris': '残骸',
      'radar.contact.noResponse': '无应答',
      'radar.contact.ghost': '信号残影',
      'radar.contact.noCarrier': '无信号',
      'radar.contact.beacon': '友军信标',
      'radar.mute.off': '声音：开',
      'radar.mute.on': '声音：关',
      'radar.lang': '语言',

      'weapon.rifle.name': 'VK-77 突击步枪',
      'weapon.rifle.mode': '全自动 · 5.56 AP',
      'weapon.shotgun.name': 'BR-12 战术霰弹枪',
      'weapon.shotgun.mode': '泵动 · 12 GA',
      'weapon.sniper.name': 'M-99 反器材步枪',
      'weapon.sniper.mode': '栓动 · 6.0× 光学',
      'weapon.rpg.name': 'AT-4 火箭筒',
      'weapon.rpg.mode': '单发 · 破甲战斗部',

      'turret.mg': 'M-9 机枪炮台',
      'turret.flak': 'A-7 高射炮',
      'turret.mg.short': '机枪',
      'turret.flak.short': '高射炮',
      'turret.mode.mg': '指向火力',
      'turret.mode.flak': '防空爆破',
      'interact.enterTurret': '进入{turret}',
      'interact.leaveTurret': '离开炮台',
      'interact.pickup': '拾取 {weapon}',
      'interact.mission': '启动防御协议',
      'turret.enter': '已接入{turret}',
      'turret.destroyed': '炮台损毁 // 紧急脱离',
      'turret.info': '炮台接入 · {mode} · 结构 {pct}%',
      'turret.hint': 'LMB 射击 · E 离开炮台',
      'turret.ammo': '{type} · {ammo}',

      'hud.vitals.stable': '稳定',
      'hud.vitals.damaged': '受损',
      'hud.vitals.critical': '危殆',
      'hud.weapon.hint': 'LMB 射击 · R 装填 · 滚轮换枪',
      'hud.mission.battery': '电池 {pct}%',
      'hud.mission.active': '防御协议进行中',
      'hud.mission.name': '电磁电池组 · 防御协议',

      'prompt.locked': '鼠标锁定不可用 · 免锁定视角',

      'debug.title': '战争机甲遥测',
      'debug.warform': '战争机甲',
      'debug.state': '状态',
      'debug.target': '目标',
      'debug.distance': '距离',
      'debug.integrity': '完整度',
      'debug.equal': '目标选择：全员等权 · 无玩家偏置',
      'debug.skills': '技能冷却',
      'debug.modules': '{n} 个模块',
      'debug.zone': '战区状态',
      'debug.player': '玩家',
      'debug.allies': '友军',
      'debug.mission': '任务节点',
      'debug.mechPos': '机甲坐标',
      'debug.fps': 'FPS',
      'debug.calls': 'CALLS',
      'debug.tris': 'TRIS',
      'debug.gamestate': 'STATE',
      'debug.hide': 'P 隐藏遥测',
      'debug.signalLost': '信号中断',
      'debug.hp': '生命 {hp}',
      'debug.ready': '就绪',
      'debug.live': '在线',
      'debug.target.player': '玩家士兵',
      'debug.target.soldier': '友军步兵',
      'debug.target.battery': '电磁电池组',
      'debug.target.none': '无',
      'debug.state.spawn': '部署中',
      'debug.state.hunt': '搜索',
      'debug.state.engage': '交战',
      'debug.state.melee': '近战攻击',
      'debug.state.ranged': '远程射击',
      'debug.state.skill': '技能：{skill}',
      'debug.state.charged': '蓄力冲击波',
      'debug.state.overload': '过载停机',

      'skill.blink': '瞬时突进',
      'skill.leap': '跃迁跳跃',
      'skill.slam': '高空震地',
      'skill.charge': '冲刺撞击',
      'skill.shockwave': '蓄力冲击波',
      'skill.laser': '棱镜激光',
      'skill.missiles': '导弹风暴',

      'mission.label.idle': '待命',
      'mission.label.active': '防御中',
      'mission.label.cooldown': '修复中',
      'mission.label.complete': '已完成',
      'mission.label.failed': '已损毁',
      'mission.start.radio': '防御协议启动。战争机甲正在转向电池组 —— 把它拖住三十秒。',
      'mission.start.toast': '任务节点：电磁电池组 · 坚守 30 秒',
      'mission.start.event': '任务节点 01 // <b>防御协议启动</b>',
      'mission.success.radio': '漂亮。电池组保持稳定，机甲正在重新计算威胁。全员重新武装。',
      'mission.success.toast': '防御协议完成 // 电池组稳定',
      'mission.success.event': '任务节点 01 // <b>防御成功</b>',
      'mission.success.reward': '补给完成 · 全武器弹药已补充',
      'mission.fail.radio': '节点丢失。电池组报废了 —— 等它冷却，我们再试一次。',
      'mission.fail.toast': '防御协议失败 // 电池组损毁',
      'mission.fail.event': '任务节点 01 // <b>防御失败</b>',
      'mission.batteryHit': '电池组受击 <b>-{amount}</b>',
      'mission.repair.event': '电池组修复完成 // 节点可用',

      'death.kicker': '信号中断',
      'death.title': '信号中断',
      'death.sub': '生命信号中断 · 再部署协议启动',

      'cine.kicker': '再部署协议',
      'cine.pod.title': '空降仓投放',
      'cine.pod.sub': 'DROP POD · 大气层突入',
      'cine.redeploy.title': '正在空降',
      'cine.redeploy.sub': 'DROP POD · 紧急再投送',
      'cine.bunker.title': '碉堡出口',
      'cine.bunker.sub': '碉堡出口 · 地表通道',
      'cine.replace.title': '战场替补',
      'cine.replace.sub': '替补士兵 · 战术交接',

      'redeploy.pod.toast': '再部署完成',
      'redeploy.replace.toast': '战场替补完成',
      'redeploy.event.pod': '再部署 // <b>信号恢复</b>',
      'redeploy.event.replace': '再部署 // <b>替补士兵</b>',
      'redeploy.intro.radio': '再部署完成。那台战争机甲就在战区里 —— 别停下，尽量利用炮台和重型武器。',
      'redeploy.intro.event': '空降完成 // <b>战区接入</b>',
      'redeploy.drop.complete': '空降完成',

      'event.allyDown': '友军信号消失',
      'event.damage': '受击 // <b>{source}</b>',
      'event.mechOverload': '机甲过载 // <b>短暂停机</b>',
      'event.mechReboot': '机甲重启 // <b>威胁恢复</b>',
      'event.mechOverloadToast': '战争机甲核心过载 // 10 秒停机窗口',
      'event.mechRebootToast': '战争机甲重新上线',
      'event.artilleryIncoming': '轨道炮击 // <b>锁定战争机甲</b>',
      'event.artilleryImpact': '轨道炮击 // <b>覆盖目标区域</b>',
      'event.missionStart': '任务节点 01 // <b>防御协议启动</b>',

      'radio.command': '指挥部',
      'radio.overload': '它过载了！十秒钟窗口 —— 重新站位，准备下一轮。',
      'radio.redeploy': '再部署完成。那台战争机甲就在战区里 —— 别停下，尽量利用炮台和重型武器。',

      'toast.outOfAmmo': '弹药耗尽',
      'toast.mouseLock': '鼠标锁定不可用 · 使用裸鼠标准星',
      'toast.audioMuted': '音频静音',
      'toast.audioOn': '音频恢复',
      'toast.supply': '补给完成 · 全武器弹药已补充',
      'toast.pickup': '已拾取 {weapon}',
      'toast.redeploy': '再部署完成',
      'toast.replace': '战场替补完成',
      'toast.missionActive': '任务节点：电磁电池组 · 坚守 30 秒',
      'toast.missionSuccess': '防御协议完成 // 电池组稳定',
      'toast.missionFail': '防御协议失败 // 电池组损毁',

      'damage.blade': '机甲利刃',
      'damage.leap': '机甲落地',
      'damage.charge': '机甲冲撞',
      'damage.slam': '高空震地',
      'damage.shockwave': '蓄力冲击波',
      'damage.laser': '棱镜激光',
      'damage.missile': '导弹风暴',
      'damage.artillery': '轨道炮击',
      'damage.explosion': '爆炸冲击',
      'damage.mechFire': '机甲火控',
      'damage.turret': '炮台损毁',
      'damage.crush': '机甲挤压',
      'damage.debug': '调试击杀',
      'boot.failed': '启动失败',

      'hud.ammoInf': '∞',
      'hud.mg': '机枪',
      'hud.flak': '高射炮',
    },
  };

  let lang = 'en';
  const listeners = [];
  let initialised = false;
  let manualChoice = false;

  function safeGet() {
    try { return localStorage.getItem(STORAGE_KEY); } catch (e) { return null; }
  }
  function safeSet(v) {
    try { localStorage.setItem(STORAGE_KEY, v); } catch (e) { /* file:// or private mode */ }
  }

  function t(key, vars) {
    const table = DICT[lang] || DICT.en;
    let s = table[key];
    if (s === undefined) s = DICT.en[key];
    if (s === undefined) return key;
    if (vars) {
      for (const k of Object.keys(vars)) {
        s = s.split('{' + k + '}').join(String(vars[k]));
      }
    }
    return s;
  }

  function applyStatic() {
    document.querySelectorAll('[data-en]').forEach((el) => {
      const value = lang === 'zh' ? el.getAttribute('data-zh') : el.getAttribute('data-en');
      if (value === null) return;
      if (el.hasAttribute('data-i18n-html')) el.innerHTML = value;
      else el.textContent = value;
    });
    // glitched title keeps its ::before / ::after text
    document.querySelectorAll('[data-text-en]').forEach((el) => {
      const value = lang === 'zh' ? el.getAttribute('data-text-zh') : el.getAttribute('data-text-en');
      el.setAttribute('data-text', value);
    });
    document.querySelectorAll('[data-lang-toggle]').forEach((btn) => {
      btn.innerHTML = lang === 'en'
        ? '<b>EN</b><i>/</i><span>中文</span>'
        : '<span>EN</span><i>/</i><b>中文</b>';
      btn.setAttribute('aria-label', lang === 'en' ? 'Switch to Chinese' : '切换为英文');
    });
    document.title = t('app.title');
    document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
    document.documentElement.classList.toggle('lang-zh', lang === 'zh');
  }

  function setLang(next, opts = {}) {
    if (next !== 'zh' && next !== 'en') next = 'en';
    lang = next;
    applyStatic();
    if (opts.save) safeSet(lang);
    document.documentElement.classList.add('i18n-ready');
    for (const fn of listeners) {
      try { fn(lang); } catch (e) { /* keep language switching resilient */ }
    }
  }

  function detectBrowserLang() {
    const list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || 'en'];
    for (const code of list) {
      if (String(code).toLowerCase().startsWith('zh')) return 'zh';
      if (String(code).toLowerCase().startsWith('en')) return 'en';
    }
    return 'en';
  }

  function addListener(fn) {
    listeners.push(fn);
    // immediately sync a freshly created component
    try { fn(lang); } catch (e) { /* noop */ }
    return fn;
  }

  function init() {
    if (initialised) return;
    initialised = true;
    const stored = safeGet();
    const initial = stored === 'zh' || stored === 'en' ? stored : 'en';
    setLang(initial, { save: false });
    document.querySelectorAll('[data-lang-toggle]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        manualChoice = true;
        setLang(lang === 'en' ? 'zh' : 'en', { save: true });
      });
    });
    if (!stored) {
      // Requirement: start in English, then re-apply based on the browser language.
      setTimeout(() => {
        if (!manualChoice) setLang(detectBrowserLang(), { save: true });
      }, 30);
    }
  }

  RD.t = t;
  RD.i18n = {
    get lang() { return lang; },
    setLang,
    toggle: () => setLang(lang === 'en' ? 'zh' : 'en', { save: true }),
    addListener,
    detectBrowserLang,
    applyStatic,
    dict: DICT,
  };

  init();
})();
