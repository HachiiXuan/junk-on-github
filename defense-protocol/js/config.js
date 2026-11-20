/* =====================================================================
 * 《防御协议》 Defense Protocol —— 配置与平衡数值
 * 所有可调参数集中在这里，方便改数值不用翻逻辑代码。
 * ===================================================================== */
(function () {
  'use strict';
  var DP = (window.DP = window.DP || {});

  DP.VERSION = '1.0.0';

  /* ---------------------------- 基础配置 ---------------------------- */
  DP.CFG = {
    // 房间人数上限。设计要求最多 4 人，但逻辑里所有地方都按动态数量处理。
    MAX_PLAYERS: 4,

    // 场地
    ARENA_R: 52,            // 场地半径（圆形平台）
    SPAWN_R: 60,            // 怪物出生半径
    GROUND_Y: 0,

    // 玩家
    PLAYER_SPEED: 14.5,
    PLAYER_RADIUS: 0.85,
    PLAYER_HP: 120,
    PLAYER_FIRE_CD: 0.155,      // 约 6.4 发/秒
    PLAYER_BULLET_RANGE: 34,
    PLAYER_HIT_SIZE: 0.42,      // 子弹判定半径
    PLAYER_BASE_DMG: 11,        // 第 1 轮伤害
    PLAYER_DMG_PER_ROUND: 3.2,  // 每轮递增（设计要求：射击伤害随波次提升）
    PLAYER_REGEN_DELAY: 4.0,
    PLAYER_REGEN_RATE: 12,
    PLAYER_RESPAWN_TIME: 6.0,

    // 核心
    CORE_RADIUS: 3.2,
    CORE_HP: 320,
    CORE_SHIELD: 420,
    CORE_ATTACK_RADIUS: 12,
    CORE_ATTACK_CD: 1.05,
    CORE_ATTACK_DMG: 10,
    CORE_ATTACK_TARGETS: 2,

    // 电池组
    BATTERY_COUNT: 3,
    BATTERY_HP: 260,
    BATTERY_RADIUS: 1.9,
    BATTERY_SHIELD_REGEN: 2.4,  // 每个存活电池每秒恢复的护盾
    BATTERY_MIN_FROM_CORE: 18,
    BATTERY_MAX_FROM_CORE: 38,

    // 经济
    START_MONEY: 10,
    MONEY_PER_KILL: 0,          // 击杀不再给钱
    ROUND_MONEY: 5,             // 每轮结束时发放的资金
    REFUND_RATE: 1.0,           // 删除炮台返还比例

    // 波次 / 轮次
    WAVE_ENEMIES: 20,           // 每波 20 只
    WAVES_BASE: 3,              // 前 3 轮每轮 3 波
    WAVES_MAX: 5,               // 最多 5 波
    WAVES_EVERY: 3,             // 每通关 3 轮 +1 波
    WAVE_SPAWN_TIME: 9.0,       // 一波怪在这段时间内陆续刷完
    WAVE_GAP: 3.0,              // 波与波之间的间隔
    PREP_TIME: 120,             // 每轮之间的休息倒计时（秒）
    READY_COUNTDOWN: 5,         // 全员准备后的 5 秒倒计时

    // 炮台
    TURRET_MIN_DIST: 3.0,       // 炮台之间的最小间距
    TURRET_CORE_CLEAR: 2.0,     // 与核心表面的额外间距
    TURRET_BATTERY_CLEAR: 1.4,  // 与电池表面的额外间距
    TURRET_BUILD_RADIUS: 46,    // 只能在场地内放置
    TURRET_DMG_PER_ROUND: 0.2,  // 炮台伤害随轮次成长

    // 敌人整体成长
    ENEMY_HP_GROWTH: 0.34,      // 每轮基础增长
    ENEMY_DMG_GROWTH: 0.16,
    ENEMY_SPEED_GROWTH: 0.015,

    // 网络
    NET_INPUT_HZ: 30,
    NET_INPUT_HZ_ONLINE: 20,
    NET_SNAPSHOT_HZ: 20,
    NET_SNAPSHOT_HZ_ONLINE: 12,
    NET_INTERP: 16,

    // 跟随相机：视野半径（世界单位），越小越近
    CAM_VIEW_R: 23,
    CAM_VIEW_R_MOBILE: 18.5,
    CAM_LEAD: 2.5,              // 相机朝准星方向预先偏移
    CAM_SMOOTH: 7.5,
  };

  /* ---------------------------- 阶段常量 ---------------------------- */
  DP.PHASE = {
    LOBBY: 'lobby',
    PREP: 'prep',
    WAVE: 'wave',
    OVER: 'over',
  };
  DP.PHASE_CODE = { lobby: 0, prep: 1, wave: 2, over: 3 };
  DP.PHASE_BY_CODE = ['lobby', 'prep', 'wave', 'over'];

  /* ---------------------------- 炮台定义 ---------------------------- */
  // 顺序必须与界面下方炮台栏一致（删除工具是单独的，不在这个数组里）
  DP.TURRETS = [
    {
      key: 'mg', name: '机枪', short: 'MG', icon: '▮', color: 0x8fe3ff, cssColor: '#8fe3ff',
      cost: 1, hp: 150, range: 15.5, cd: 0.13, dmg: 7,
      desc: '高射速单体伤害，专门清理小怪。',
    },
    {
      key: 'cannon', name: '炮弹', short: 'CN', icon: '◎', color: 0xffb86c, cssColor: '#ffb86c',
      cost: 2, hp: 220, range: 19, cd: 1.15, dmg: 46, splash: 3.4, shellSpeed: 20,
      desc: '抛射爆炸弹，范围伤害，对付成群敌人。',
    },
    {
      key: 'laser', name: '激光', short: 'LS', icon: '⇢', color: 0xff5ce0, cssColor: '#ff5ce0',
      cost: 2, hp: 170, range: 18, cd: 0.4, dmg: 17, pierceWidth: 1.15,
      desc: '穿透光束，一条线上所有敌人都会被贯穿。',
    },
    {
      key: 'lightning', name: '闪电', short: 'LT', icon: '⚡', color: 0x9d7bff, cssColor: '#9d7bff',
      cost: 3, hp: 190, range: 16.5, cd: 1.25, dmg: 26, chain: 5, chainRange: 7.5, chainFalloff: 0.85,
      desc: '最多在 5 个目标之间连锁跳跃，伤害逐跳衰减。',
    },
    {
      key: 'repulse', name: '推斥', short: 'RP', icon: '◎', color: 0x5ef2c0, cssColor: '#5ef2c0',
      cost: 2, hp: 200, range: 9.5, cd: 1.4, dmg: 8, push: 16, slow: 0.5, slowTime: 1.1,
      desc: '脉冲把敌人向外推，并短暂减速。',
    },
  ];
  DP.TURRET_BY_KEY = {};
  DP.TURRETS.forEach(function (t, i) { DP.TURRET_BY_KEY[t.key] = i; });

  /* ---------------------------- 怪物定义 ---------------------------- */
  // 序号就是网络协议里的类型索引，不要随意插队
  DP.ENEMIES = [
    {
      key: 'crawler', name: '爬行者', hp: 26, speed: 4.0, dmg: 9, r: 0.8, atkCd: 1.0,
      color: 0x6ee7a0, css: '#6ee7a0', reward: 1,
      desc: '最基础的近战怪物，成群出现。',
    },
    {
      key: 'runner', name: '疾行者', hp: 15, speed: 7.4, dmg: 6, r: 0.62, atkCd: 0.8,
      color: 0xffe066, css: '#ffe066', reward: 1,
      desc: '速度极快，血量很低，难以命中。',
    },
    {
      key: 'spitter', name: '吐酸者', hp: 34, speed: 3.0, dmg: 11, r: 0.85, atkCd: 1.9,
      color: 0xb07cff, css: '#b07cff', reward: 1, ranged: true, range: 19, kite: 11,
      desc: '远程吐酸，会保持距离攻击核心与炮台。',
    },
    {
      key: 'bomber', name: '自爆虫', hp: 30, speed: 5.2, dmg: 30, r: 0.8, atkCd: 1.2,
      color: 0xff8a4c, css: '#ff8a4c', reward: 1, explode: true, blast: 3.6,
      desc: '靠近后引爆，死亡时也会炸开。',
    },
    {
      key: 'brute', name: '重甲兽', hp: 120, speed: 2.7, dmg: 20, r: 1.5, atkCd: 1.3,
      color: 0xd94f4f, css: '#d94f4f', reward: 1, armor: 0.78,
      desc: '厚甲慢速，免疫部分伤害，专拆炮台。',
    },
    {
      key: 'titan', name: '泰坦', hp: 900, speed: 2.1, dmg: 45, r: 2.6, atkCd: 1.6,
      color: 0xff3b6b, css: '#ff3b6b', reward: 1, armor: 0.85, aoe: 4.2, boss: true,
      desc: '首领级怪物，重击会覆盖一片区域。',
    },
  ];
  DP.ENEMY_BY_KEY = {};
  DP.ENEMIES.forEach(function (e, i) { DP.ENEMY_BY_KEY[e.key] = i; });

  /* ---------------------------- 玩家配色 ---------------------------- */
  DP.PLAYER_COLORS = [
    { hex: 0x4fd6ff, css: '#4fd6ff', name: '青' },
    { hex: 0xff7a9c, css: '#ff7a9c', name: '粉' },
    { hex: 0xffd45e, css: '#ffd45e', name: '黄' },
    { hex: 0x8bff9c, css: '#8bff9c', name: '绿' },
    { hex: 0xc79cff, css: '#c79cff', name: '紫' },
    { hex: 0xff9d5c, css: '#ff9d5c', name: '橙' },
    { hex: 0x6cf0d8, css: '#6cf0d8', name: '碧' },
    { hex: 0xf06cf0, css: '#f06cf0', name: '桃' },
  ];

  /* ---------------------------- 派生公式 ---------------------------- */
  /** 第 round 轮有几波怪：3 波起步，每通关 3 轮 +1 波，最多 5 波 */
  DP.wavesInRound = function (round) {
    var extra = Math.floor((Math.max(1, round) - 1) / DP.CFG.WAVES_EVERY);
    return Math.min(DP.CFG.WAVES_MAX, DP.CFG.WAVES_BASE + extra);
  };

  /** 玩家射击伤害（随轮次提升） */
  DP.playerDamage = function (round) {
    return DP.CFG.PLAYER_BASE_DMG + DP.CFG.PLAYER_DMG_PER_ROUND * (Math.max(1, round) - 1);
  };

  /** 炮台伤害倍率 */
  DP.turretDamageMul = function (round) {
    return 1 + DP.CFG.TURRET_DMG_PER_ROUND * (Math.max(1, round) - 1);
  };

  /** 怪物成长倍率 */
  DP.enemyScaling = function (round) {
    var r = Math.max(1, round) - 1;
    return {
      hp: 1 + DP.CFG.ENEMY_HP_GROWTH * r,
      dmg: 1 + DP.CFG.ENEMY_DMG_GROWTH * r,
      speed: 1 + DP.CFG.ENEMY_SPEED_GROWTH * r,
    };
  };
})();




