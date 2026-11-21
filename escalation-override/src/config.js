// -----------------------------------------------------------------------------
// Escalation Override — global configuration
// All world units are meters and seconds.
// -----------------------------------------------------------------------------

export const WORLD = {
  half: 3600,        // terrain extends to +/- half
  playHalf: 3200,    // units clamped to this box
  padRadius: 200,    // base terrain flattening radius
  padBlend: 170,     // flattening falloff
};

export const MAX_UNITS = 22000;
export const SIM_HZ = 40;
export const SIM_DT = 1 / SIM_HZ;

export const MAX_BULLETS = 16000;
export const MAX_ROCKETS = 1400;
export const MAX_SHELLS = 96;

export const MAX_STREAKS = 24000;
export const MAX_GLOW = 22000;
export const MAX_SMOKE = 10000;

// faction ids are also the ids used by the simulation -------------------------
export const FACTION = { SEC: 0, REB: 1, VOID: 2 };

export const FACTIONS = [
  {
    id: FACTION.SEC,
    key: 'sec',
    name: '安保部队',
    english: 'SECURITY DIVISION',
    short: 'SEC',
    hex: 0x6f95b8,
    ui: '#7fb4e8',
    dark: '#1a2733',
    accent: 0x9fe7ff,
    tracer: 0xd2ecff,
    baseMaterial: 'steel',
    threat: 1.0,
  },
  {
    id: FACTION.REB,
    key: 'reb',
    name: '反抗军',
    english: 'REBEL COALITION',
    short: 'REB',
    hex: 0xb08b55,
    ui: '#e0ad62',
    dark: '#2a2117',
    accent: 0xff8a3d,
    tracer: 0xffbd6e,
    baseMaterial: 'concrete',
    threat: 1.0,
  },
  {
    id: FACTION.VOID,
    key: 'void',
    name: '虚空裔',
    english: 'VOIDBORN',
    short: 'VOID',
    hex: 0x9256c9,
    ui: '#c084fc',
    dark: '#1c0f26',
    accent: 0xff5ce1,
    tracer: 0xff74e4,
    baseMaterial: 'crystal',
    threat: 1.0,
  },
];

// unit type ids ---------------------------------------------------------------
export const T = {
  SEC_RIFLE: 0,
  SEC_ELITE: 1,
  REB_RIFLE: 2,
  REB_PRO: 3,
  VOID_TRIPOD: 4,
  VOID_DEFENDER: 5,
  PLAYER: 6,
};

const pistol = {};

/**
 * Weapon model:
 *  kind: 'bullet' | 'rocket' | 'laser' | 'melee' | 'beam'
 *  range: distance at which the unit opens fire
 *  detect: target acquisition radius while on the move
 */
export const UNIT_TYPES = [
  {
    key: 'sec_rifle', name: '安保步枪兵', faction: FACTION.SEC, threat: 1,
    hp: 110, speed: 5.4, marchSpeed: 14, scale: 1.0, radius: 0.55,
    weapon: 'rifle', range: 210, detect: 330, priorityRange: 180,
    rof: 0.15, burst: 3, burstPause: 0.55, damage: 11, projectile: 'bullet',
    bulletSpeed: 340, spread: 0.028, muzzleY: 1.25, threatValue: 100,
    color: 0x6f95b8,
  },
  {
    key: 'sec_elite', name: '安保精锐', faction: FACTION.SEC, threat: 2,
    hp: 430, speed: 4.3, marchSpeed: 11.5, scale: 1.42, radius: 0.85,
    weapon: 'launcher', range: 450, detect: 500, priorityRange: 280,
    rof: 2.6, burst: 1, burstPause: 0, damage: 58, projectile: 'rocket',
    bulletSpeed: 245, spread: 0.012, splash: 7, splashDamage: 42, muzzleY: 1.9,
    preferStrong: true, threatValue: 300,
    color: 0x54748f,
  },
  {
    key: 'reb_rifle', name: '反抗军战士', faction: FACTION.REB, threat: 1,
    hp: 98, speed: 5.2, marchSpeed: 13.5, scale: 1.0, radius: 0.55,
    weapon: 'rifle', range: 190, detect: 310, priorityRange: 170,
    rof: 0.17, burst: 3, burstPause: 0.5, damage: 10, projectile: 'bullet',
    bulletSpeed: 325, spread: 0.032, muzzleY: 1.22,
    retreat: true, threatValue: 100,
    color: 0xb08b55,
  },
  {
    key: 'reb_pro', name: '反抗军专家', faction: FACTION.REB, threat: 2,
    hp: 185, speed: 5.9, marchSpeed: 14.5, scale: 1.06, radius: 0.6,
    weapon: 'laser', range: 320, detect: 380, priorityRange: 230,
    rof: 1.15, burst: 1, burstPause: 0, damage: 33, projectile: 'laser',
    bulletSpeed: 0, spread: 0.004, muzzleY: 1.35,
    jump: true, retreat: true, threatValue: 200,
    color: 0x9c6b4f,
  },
  {
    key: 'void_tripod', name: '虚空行者', faction: FACTION.VOID, threat: 1,
    hp: 240, speed: 7.0, marchSpeed: 17, scale: 1.18, radius: 1.25,
    weapon: 'claw', range: 4.6, detect: 260, priorityRange: 150,
    rof: 1.05, burst: 1, burstPause: 0, damage: 31, projectile: 'melee',
    muzzleY: 1.9, threatValue: 140,
    color: 0x9256c9,
  },
  {
    key: 'void_defender', name: '虚空防御者', faction: FACTION.VOID, threat: 2,
    hp: 300, speed: 3.8, marchSpeed: 10.5, scale: 1.35, radius: 1.15,
    weapon: 'beam', range: 260, detect: 360, priorityRange: 230,
    rof: 0.1, burst: 1, burstPause: 0, damage: 6.5, projectile: 'beam',
    muzzleY: 2.6, hover: 3.4, threatValue: 260,
    color: 0xa868e0,
  },
  {
    key: 'player', name: '观察员', faction: FACTION.SEC, threat: 0,
    hp: 500, speed: 6.4, marchSpeed: 6.4, scale: 1.05, radius: 0.6,
    weapon: 'none', range: 0, detect: 0,
    rof: 0, burst: 1, burstPause: 0, damage: 0, projectile: 'none',
    muzzleY: 1.3, threatValue: 0,
    color: 0x9fdcff,
  },
];

// escalation ---------------------------------------------------------------
// population target is the total living count the director tries to maintain.
export const LEVELS = [
  { level: 1, numeral: '一', name: '巡航接触', target: 90, hold: 45, spawnRate: 12, supports: false },
  { level: 2, numeral: '二', name: '全面搜敌', target: 300, hold: 65, spawnRate: 70, supports: false },
  { level: 3, numeral: '三', name: '兵团投入', target: 3000, hold: 80, spawnRate: 260, supports: false },
  { level: 4, numeral: '四', name: '战术支援', target: 10000, hold: 100, spawnRate: 420, supports: true },
  { level: 5, numeral: '五', name: '失控', target: MAX_UNITS, hold: Infinity, spawnRate: 260, supports: true },
];

export const SUPPORT_LEVEL = 4;

export const PLAYER = {
  startHp: 500,
  respawnDelay: 6,
  regen: 22,
  regenDelay: 5,
  spawnOffset: 150,
};

// random seed from URL (?seed=123) or random each load
export function resolveSeed() {
  try {
    const p = new URLSearchParams(location.search).get('seed');
    if (p !== null) return (Number(p) >>> 0) || 1;
  } catch {}
  return (Math.random() * 0xffffffff) >>> 0;
}
