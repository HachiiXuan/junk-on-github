// ---------------------------------------------------------------------------
// COMBAT PROCESS — localization (EN / 中文)
// ---------------------------------------------------------------------------

const D = {
  // HUD -------------------------------------------------------------------
  'hud.floor': ['FLOOR', '楼层'],
  'hud.wave': ['WAVE', '波次'],
  'hud.hp': ['INTEGRITY', '完整度'],
  'hud.mem': ['MEMORY', '内存'],
  'hud.weapon': ['WEAPON', '武器'],
  'hud.skills': ['SKILLS', '技能'],
  'hud.ammo': ['AMMO', '弹药'],
  'hud.unlimited': ['UNLIMITED FIRE', '无限火力'],
  'hud.dash': ['DASH', '冲刺'],
  'hud.reload': ['RELOAD', '换弹'],
  'hud.reloading': ['RELOADING', '换弹中'],
  'hud.ready': ['READY', '就绪'],
  'hud.active': ['ACTIVE', '运行中'],
  'hud.cooldown': ['COOLDOWN', '冷却'],
  'hud.locked': ['LOCKED', '未解锁'],
  'hud.none': ['NO MODULE', '无模块'],
  'hud.elevatorLocked': ['ELEVATOR LOCKED — CLEAR ALL HOSTILES', '电梯已锁定 — 清除全部敌人'],
  'hud.elevatorOpen': ['ELEVATOR ONLINE — ENTER TO ASCEND', '电梯已就绪 — 进入以上升'],
  'hud.elevatorEngaged': ['ELEVATOR ENGAGED', '电梯已启动'],
  'hud.ascending': ['ASCENDING', '正在上升'],
  'hud.waveIncoming': ['WAVE {n}/{total}', '第 {n}/{total} 波'],
  'hud.waveClear': ['WAVE {n} CLEARED', '第 {n} 波已清除'],
  'hud.sectorClear': ['SECTOR CLEARED', '区域肃清'],
  'hud.unlockWeapon': ['WEAPON LINK ONLINE: {name}', '武器链路上线：{name}'],
  'hud.unlockSkill': ['SKILL MODULE ONLINE: {name}', '技能模块上线：{name}'],
  'hud.noMem': ['INSUFFICIENT MEMORY', '内存不足'],
  'hud.cd': ['{name} RECHARGING', '{name} 冷却中'],
  'hud.skillEnd': ['{name} OFFLINE', '{name} 已离线'],
  'hud.repair': ['REPAIR +{n}', '修复 +{n}'],
  'hud.memGain': ['MEMORY +{n}', '内存 +{n}'],
  'hud.damage': ['INTEGRITY COMPROMISED', '完整度受损'],
  'hud.scan': ['PERIMETER SCAN', '周界扫描'],
  'hud.hostiles': ['HOSTILES DETECTED', '检测到敌对信号'],
  'hud.skillsOff': ['SKILL MODULES OFFLINE', '技能模块离线'],
  'hud.skillLocked': ['SKILL MODULE LOCKED', '技能模块未解锁'],
  'hud.skillAlready': ['{name} ALREADY ACTIVE', '{name} 已在运行'],
  'hud.skillOn': ['{name} ENGAGED', '{name} 已启动'],
  'hud.weaponLocked': ['WEAPON LINK LOCKED', '武器链路未解锁'],
  'hud.qe': ['Q/E SELECT · F TRIGGER', 'Q/E 选择 · F 触发'],
  'hud.hostileCount': ['HOSTILES', '敌人'],
  'hud.costLine': ['{cost} MEM · {dur}S', '{cost} 内存 · {dur}秒'],
  'hud.lock': ['LOCK', '锁定'],
  'hud.debugAscii': ['ASCII', 'ASCII'],
  'hud.debugWhite': ['WHITEBOX', '白模'],
  'hud.record': ['NEW RECORD', '新纪录'],
  'hud.elevatorTravel': ['ASCENDING TO FLOOR {n}', '正在上升至第 {n} 层'],
  'hud.elevatorWait': ['ELEVATOR LOCKED', '电梯已锁定'],
  'hud.fps': ['FPS', '帧率'],
  'hud.waveShort': ['WAVE {n}/{total}', '波次 {n}/{total}'],

  // Weapons ---------------------------------------------------------------
  'weapon.pistol': ['PISTOL', '手枪'],
  'weapon.rifle': ['RIFLE', '步枪'],
  'weapon.shotgun': ['SHOTGUN', '霰弹枪'],
  'weapon.grenade': ['GRENADE', '榴弹'],
  'weapon.pistol.short': ['PST', '手枪'],
  'weapon.rifle.short': ['RIF', '步枪'],
  'weapon.shotgun.short': ['SHT', '霰弹'],
  'weapon.grenade.short': ['GRN', '榴弹'],
  'weapon.blade': ['LONGSWORD', '长刀'],
  'weapon.blade.short': ['BLD', '长刀'],

  // Enemies / waves -------------------------------------------------------
  'enemy.melee': ['CRAWLER', '爬行者'],
  'enemy.ranged': ['SPITTER', '喷吐者'],
  'enemy.drone': ['DRIFTER', '浮游者'],
  'hud.specialWave': ['SPECIAL WAVE', '特殊波次'],
  'hud.waveBoss': ['BOSS', 'BOSS'],
  'hud.melee': ['MELEE', '近战'],
  'hud.dashCharges': ['DASH {n}/{max}', '冲刺 {n}/{max}'],
  'hud.dashUpgrade': ['DASH CHARGE +1 — {n} TOTAL', '冲刺层数 +1 — 共 {n} 层'],
  'hud.memoryCap': ['MEMORY CAPACITY +50 — MAX {max}', '内存上限 +50 — 上限 {max}'],
  'toast.specialWave': ['SPECIAL SWEEP — 20 × {type}', '特殊波次 — 20 个{type}'],

  // Boss ------------------------------------------------------------------
  'boss.securityNode': ['SECURITY NODE', '安全节点'],
  'boss.phase1': ['PHASE 1 // SHIELD', '阶段一 // 护盾'],
  'boss.phase2': ['PHASE 2 // EXPOSED', '阶段二 // 暴露'],
  'boss.batteries': ['BATTERIES {n}/3', '电池组 {n}/3'],
  'boss.integrity': ['INTEGRITY {hp}/{max}', '完整度 {hp}/{max}'],
  'boss.laserRest': ['LASER: STANDBY', '激光：待机'],
  'boss.laserActive': ['LASER: ACTIVE', '激光：发射中'],
  'boss.laserCharge': ['LASER: CHARGING', '激光：充能'],
  'boss.objective1': ['BREAK THE THREE BATTERY BANKS', '摧毁三个电池组'],
  'boss.objective2': ['DESTROY THE SECURITY NODE', '摧毁安全节点'],
  'boss.shieldHit': ['SHIELDED — BREAK THE BATTERIES', '护盾生效 — 摧毁电池组'],
  'boss.phase2Banner': ['SHIELD OFFLINE', '护盾离线'],
  'boss.defeatBanner': ['SECURITY NODE PURGED', '安全节点已清除'],
  'boss.intro': ['SECURITY NODE', '安全节点'],
  'toast.bossIntro': ['SECURITY NODE ONLINE // 安全节点上线', '安全节点上线 // SECURITY NODE ONLINE'],
  'boss.summon': ['SECURITY NODE: +{n} HOSTILES', '安全节点：召唤 {n} 个敌人'],

  // Skills ----------------------------------------------------------------
  'skill.wallhack': ['WALLHACK', '透视'],
  'skill.aimbot': ['AIMBOT', '自瞄'],
  'skill.overclock': ['OVERCLOCK', '计算加速'],
  'skill.wallhack.desc': ['SEE HOSTILES THROUGH GEOMETRY', '透视看到墙体后的敌人'],
  'skill.aimbot.desc': ['SOFT TARGET LOCK', '辅助瞄准锁定'],
  'skill.overclock.desc': ['SLOW THE WORLD TO 10%', '将周围时间减缓至 10%'],

  // Menus -----------------------------------------------------------------
  'menu.pauseTitle': ['PAUSED', '已暂停'],
  'menu.pauseSub': ['COMBAT PROCESS SUSPENDED', '战斗进程已挂起'],
  'menu.resume': ['RESUME', '继续'],
  'menu.settings': ['SETTINGS', '设置'],
  'menu.restart': ['RESTART RUN', '重新开始'],
  'menu.bios': ['RETURN TO BIOS', '返回 BIOS'],
  'menu.language': ['LANGUAGE', '语言'],
  'menu.sensitivity': ['MOUSE SENSITIVITY', '鼠标灵敏度'],
  'menu.volume': ['MASTER VOLUME', '主音量'],
  'menu.mute': ['MUTE', '静音'],
  'menu.unmute': ['UNMUTE', '取消静音'],
  'menu.controls': ['CONTROLS', '操作'],
  'menu.close': ['CLOSE', '关闭'],
  'menu.escResume': ['ESC TO RESUME', '按 ESC 继续'],
  'menu.mouseCapture': ['CLICK TO CAPTURE MOUSE', '点击以捕获鼠标'],
  'menu.deathTitle': ['UNIT DESTROYED', '机体损毁'],
  'menu.deathSub': ['COMBAT PROCESS TERMINATED', '战斗进程已终止'],
  'menu.retry': ['RETRY FLOOR', '重试本层'],
  'menu.restartFull': ['FULL REBOOT', '完全重启'],
  'menu.statsFloor': ['FLOOR REACHED', '抵达楼层'],
  'menu.statsKills': ['HOSTILES PURGED', '清除敌人'],
  'menu.statsTime': ['UPTIME', '运行时间'],
  'menu.newRecord': ['NEW DEPTH RECORD', '新的深度纪录'],
  'menu.saved': ['PROGRESS LOGGED', '进度已记录'],

  // Controls --------------------------------------------------------------
  'ctrl.move': ['MOVE', '移动'],
  'ctrl.jump': ['JUMP / DOUBLE JUMP', '跳跃 / 二段跳'],
  'ctrl.dash': ['DASH', '冲刺'],
  'ctrl.fire': ['FIRE', '开火'],
  'ctrl.reload': ['RELOAD', '换弹'],
  'ctrl.weapons': ['SWITCH WEAPON', '切换武器'],
  'ctrl.skills': ['SELECT SKILL', '选择技能'],
  'ctrl.trigger': ['TRIGGER SKILL', '触发技能'],
  'ctrl.debug': ['WHITEBOX DEBUG VIEW', '白模调试视图'],
  'ctrl.pause': ['PAUSE', '暂停'],
  'ctrl.mute': ['MUTE', '静音'],
  'ctrl.wheel': ['MOUSE WHEEL', '鼠标滚轮'],

  // General ---------------------------------------------------------------
  'ui.loading': ['MOUNTING COMBAT PROCESS', '正在挂载战斗进程'],
  'ui.clickToEngage': ['CLICK TO ENGAGE', '点击以接管'],
  'ui.pointer': ['MOUSE CAPTURE REQUIRED', '需要捕获鼠标'],
  'ui.mode.ascii': ['ASCII // OPTICAL FALLBACK', 'ASCII // 视觉回退'],
  'ui.mode.whitebox': ['WHITEBOX // DEBUG', '白模 // 调试'],
  'ui.sector': ['SECTOR', '区域'],
  'ui.optimal': ['OPTIMAL', '最佳'],
  'ui.continue': ['CONTINUE', '继续'],
  'ui.confirm': ['CONFIRM', '确认'],
  'ui.cancel': ['CANCEL', '取消'],
  'ui.resume': ['RESUME', '继续'],
  'ui.offline': ['OFFLINE', '离线'],
  'ui.yes': ['YES', '是'],
  'ui.no': ['NO', '否'],

  // Toasts ----------------------------------------------------------------
  'toast.welcome': ['UNIT REBOOT COMPLETE // CLIMB TO THE SURFACE', '机体重启完成 // 向上攀爬至地表'],
  'toast.scan': ['PERIMETER SCAN IN PROGRESS', '正在执行周界扫描'],
  'toast.hostiles': ['HOSTILES DETECTED // ENGAGE', '检测到敌对信号 // 开火'],
  'toast.waveIncoming': ['WAVE {n}/{total} INBOUND', '第 {n}/{total} 波接近'],
  'toast.waveClear': ['WAVE {n} CLEARED', '第 {n} 波已清除'],
  'toast.sectorClear': ['SECTOR CLEARED // ELEVATOR ONLINE', '区域肃清 // 电梯已解锁'],
  'toast.floorReached': ['FLOOR {n} // {name}', '第 {n} 层 // {name}'],
  'toast.descend': ['DESCEND? IMPOSSIBLE — NO SIGNAL BELOW', '下降？不可能 — 下方无信号'],
  'toast.newRecord': ['NEW DEPTH RECORD: FLOOR {n}', '新的深度纪录：第 {n} 层'],
  'toast.lowHp': ['CRITICAL INTEGRITY // SEEK REPAIR', '完整度危急 // 寻找修复'],
};

const SECTORS = [
  ['COOLANT SPINE', '冷却脊管'],
  ['SERVO GALLERY', '伺服回廊'],
  ['MEMORY CATHEDRAL', '记忆圣殿'],
  ['SLAG FURNACE', '熔渣熔炉'],
  ['NEURAL GARDEN', '神经庭园'],
  ['KILN 09', '九号窑炉'],
  ['DEAD UPLINK', '失效上行链路'],
  ['CHROME THROAT', '铬喉'],
  ['GHOST ASSEMBLY', '幽灵装配线'],
  ['BLACK COOLANT', '黑冷却液'],
  ['ORBITAL GUTTER', '轨道排水槽'],
  ['SURFACE SEAM', '地表接缝'],
  ['IRON MARROW', '铁髓'],
  ['NULL CHAPEL', '虚无礼拜堂'],
  ['ASH LADDER', '灰烬阶梯'],
  ['LAST BULKHEAD', '最后舱壁'],
];

let LANG = 'en';

export function getLang() {
  return LANG;
}
export function setLang(l) {
  LANG = l === 'zh' ? 'zh' : 'en';
  try { document.documentElement.lang = LANG === 'zh' ? 'zh-CN' : 'en'; } catch (e) {}
  return LANG;
}
export function otherLang() {
  return LANG === 'en' ? 'zh' : 'en';
}
export function langName(l) {
  return l === 'zh' ? '中文' : 'ENGLISH';
}
export function detectLang() {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const list = (nav && (nav.languages || [nav.language])) || [];
  for (const l of list) {
    if (l && l.toLowerCase().startsWith('zh')) return 'zh';
  }
  return 'en';
}
export function pick(en, zh) {
  return LANG === 'zh' ? zh : en;
}
export function t(key, vars) {
  const entry = D[key];
  let s = entry ? entry[LANG === 'zh' ? 1 : 0] : key;
  if (vars) {
    for (const k of Object.keys(vars)) {
      s = s.split('{' + k + '}').join(String(vars[k]));
    }
  }
  return s;
}
export function sectorName(floor, seed) {
  const idx = Math.abs((seed !== undefined ? seed : floor - 1)) % SECTORS.length;
  return SECTORS[idx][LANG === 'zh' ? 1 : 0];
}
export function weaponName(id) {
  return t('weapon.' + id);
}
export function skillName(id) {
  return t('skill.' + id);
}
export function languageList() {
  return [
    { id: 'en', name: 'ENGLISH', code: 'EN-US' },
    { id: 'zh', name: '中文', code: 'ZH-CN' },
  ];
}
