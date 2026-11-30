export const BUILTIN_GAME_PROFILES = [
  {
    id: 'valorant',
    name: 'Valorant / Valorant Mobile',
    shortName: 'VALORANT',
    masthead: 'VALORANT MOBILE',
    accentColor: '#ff4655',
    rosterSize: 5,
    gameLabel: 'GAME',
    roles: ['DUELIST', 'INITIATOR', 'CONTROLLER', 'SENTINEL', 'FLEX'],
    maps: ['ASCENT', 'BIND', 'HAVEN', 'SPLIT', 'LOTUS', 'SUNSET', 'ABYSS', 'ICEBOX', 'PEARL', 'BREEZE', 'FRACTURE']
  },
  {
    id: 'mlbb',
    name: 'Mobile Legends: Bang Bang',
    shortName: 'MLBB',
    masthead: 'MOBILE LEGENDS',
    accentColor: '#f6c453',
    rosterSize: 5,
    gameLabel: 'GAME',
    roles: ['EXP LANE', 'JUNGLER', 'MID LANE', 'GOLD LANE', 'ROAMER'],
    maps: ['LAND OF DAWN', 'GAME 1', 'GAME 2', 'GAME 3', 'GAME 4', 'GAME 5', 'GAME 6', 'GAME 7']
  },
  {
    id: 'cs2',
    name: 'Counter-Strike 2',
    shortName: 'CS2',
    masthead: 'COUNTER-STRIKE 2',
    accentColor: '#f59e0b',
    rosterSize: 5,
    gameLabel: 'MAP',
    roles: ['ENTRY', 'AWPER', 'IGL', 'SUPPORT', 'LURKER'],
    maps: ['MIRAGE', 'INFERNO', 'NUKE', 'ANCIENT', 'ANUBIS', 'VERTIGO', 'DUST II', 'TRAIN']
  },
  {
    id: 'dota2',
    name: 'Dota 2',
    shortName: 'DOTA 2',
    masthead: 'DOTA 2 CHAMPIONSHIP',
    accentColor: '#e11d48',
    rosterSize: 5,
    gameLabel: 'GAME',
    roles: ['POS 1 CARRY', 'POS 2 MID', 'POS 3 OFFLANE', 'POS 4 SUPPORT', 'POS 5 HARD SUPPORT'],
    maps: ['DOTA 2 ARENA', 'GAME 1', 'GAME 2', 'GAME 3', 'GAME 4', 'GAME 5']
  },
  {
    id: 'lol',
    name: 'League of Legends',
    shortName: 'LOL',
    masthead: 'LEAGUE OF LEGENDS',
    accentColor: '#34b9df',
    rosterSize: 5,
    gameLabel: 'GAME',
    roles: ['TOP', 'JUNGLE', 'MID', 'BOT', 'SUPPORT'],
    maps: ["SUMMONER'S RIFT", 'GAME 1', 'GAME 2', 'GAME 3', 'GAME 4', 'GAME 5']
  }
];

export const DEFAULT_GAME_ID = 'valorant';

const cleanText = (value, max = 48) => String(value ?? '').trim().slice(0, max);

export function normalizeGameId(raw) {
  const id = String(raw || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  return /^[a-z0-9_-]{2,32}$/.test(id) ? id : DEFAULT_GAME_ID;
}

export function normalizeGameProfile(input, fallback = null) {
  const base = fallback || BUILTIN_GAME_PROFILES[0];
  const v = input && typeof input === 'object' ? input : {};
  const id = normalizeGameId(v.id || base.id);
  const name = cleanText(v.name || base.name, 48) || id.toUpperCase();
  const shortName = cleanText(v.shortName || base.shortName || name.slice(0, 12), 16).toUpperCase();
  const masthead = cleanText(v.masthead || base.masthead || name, 40).toUpperCase();
  const accentColor = /^#[0-9a-f]{6}$/i.test(v.accentColor || '') ? v.accentColor : (base.accentColor || '#ff4655');
  const rosterSize = Math.max(1, Math.min(6, Math.round(Number(v.rosterSize ?? base.rosterSize ?? 5) || 5)));
  const gameLabel = cleanText(v.gameLabel || base.gameLabel || 'GAME', 12).toUpperCase();

  const rawRoles = Array.isArray(v.roles)
    ? v.roles
    : typeof v.roles === 'string'
      ? v.roles.split(',')
      : (base.roles || []);
  const roles = rawRoles.map(r => cleanText(r, 24).toUpperCase()).filter(Boolean).slice(0, 10);

  const rawMaps = Array.isArray(v.maps)
    ? v.maps
    : typeof v.maps === 'string'
      ? v.maps.split(',')
      : (base.maps || []);
  const maps = rawMaps.map(m => cleanText(m, 30).toUpperCase()).filter(Boolean).slice(0, 24);

  return {
    id,
    name,
    shortName,
    masthead,
    accentColor,
    rosterSize,
    gameLabel,
    roles: roles.length ? roles : ['PLAYER 1', 'PLAYER 2', 'PLAYER 3', 'PLAYER 4', 'PLAYER 5'],
    maps: maps.length ? maps : ['GAME 1', 'GAME 2', 'GAME 3'],
    builtin: BUILTIN_GAME_PROFILES.some(g => g.id === id)
  };
}

export function mergeGameProfiles(customList = []) {
  const byId = new Map();
  for (const g of BUILTIN_GAME_PROFILES) {
    byId.set(g.id, normalizeGameProfile(g, g));
  }
  if (Array.isArray(customList)) {
    for (const item of customList) {
      if (!item || typeof item !== 'object' || !item.id) continue;
      const id = normalizeGameId(item.id);
      const base = byId.get(id) || BUILTIN_GAME_PROFILES[0];
      byId.set(id, normalizeGameProfile({ ...item, id }, base));
    }
  }
  return Array.from(byId.values());
}
