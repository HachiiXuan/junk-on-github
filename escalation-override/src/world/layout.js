import { WORLD, FACTION, FACTIONS } from '../config.js';
import { RNG, TAU } from '../util/rng.js';

/**
 * Choose three base sites around the map centre. Each site gets a faction and
 * stays far away from the other two so that fronts are meaningful.
 */
export function createLayout(seed) {
  const rng = new RNG((seed ^ 0x9e3779b9) >>> 0);
  const sites = [];
  const start = rng.range(0, TAU);
  let ok = false;

  for (let attempt = 0; attempt < 600 && !ok; attempt++) {
    sites.length = 0;
    for (let i = 0; i < 3; i++) {
      const ang = start + (i * TAU) / 3 + rng.range(-0.30, 0.30);
      const rad = rng.range(620, 840);
      sites.push({
        id: i,
        x: Math.cos(ang) * rad,
        z: Math.sin(ang) * rad,
        radius: 172,
        faction: 0,
      });
    }
    ok = true;
    for (let i = 0; i < 3 && ok; i++) {
      for (let j = i + 1; j < 3; j++) {
        const dx = sites[i].x - sites[j].x;
        const dz = sites[i].z - sites[j].z;
        if (Math.hypot(dx, dz) < 1000) { ok = false; break; }
      }
      if (Math.abs(sites[i].x) > WORLD.playHalf - 500 || Math.abs(sites[i].z) > WORLD.playHalf - 500) ok = false;
    }
  }

  // safety fallback (practically never used)
  if (!ok) {
    sites.length = 0;
    for (let i = 0; i < 3; i++) {
      const ang = start + (i * TAU) / 3;
      sites.push({ id: i, x: Math.cos(ang) * 750, z: Math.sin(ang) * 750, radius: 172, faction: 0 });
    }
  }

  const factions = [FACTION.SEC, FACTION.REB, FACTION.VOID];
  for (let i = factions.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [factions[i], factions[j]] = [factions[j], factions[i]];
  }
  for (let i = 0; i < 3; i++) {
    sites[i].faction = factions[i];
    sites[i].name = baseName(sites[i].faction, rng);
    sites[i].yaw = Math.atan2(-sites[i].x, -sites[i].z); // roughly face map centre
  }

  const byFaction = [];
  for (const s of sites) byFaction[s.faction] = s;

  return { sites, byFaction, rngSeed: seed };
}

const NAMES = {
  [FACTION.SEC]: ['铁穹前哨', '冷钢要塞', '第七码头'],
  [FACTION.REB]: ['灰墙阵地', '余烬堡垒', '长风窑'],
  [FACTION.VOID]: ['紫晶之眼', '虚界裂口', '寂灭圣所'],
};

function baseName(faction, rng) {
  const list = NAMES[faction];
  return list[Math.floor(rng.next() * list.length)];
}

export function factionInfo(id) {
  return FACTIONS[id] || FACTIONS[0];
}
