export const BUILTIN_GAME_PROFILES = [
  {
    id: 'valorant',
    name: 'Valorant Mobile',
    shortName: 'VALM',
    masthead: 'VALORANT MOBILE',
    accentColor: '#ff4655',
    rosterSize: 5,
    gameLabel: 'GAME',
    noDefaultOverlay: false,
    roles: ['DUELIST', 'INITIATOR', 'CONTROLLER', 'SENTINEL', 'FLEX'],
    maps: ['ASCENT', 'BIND', 'HAVEN', 'SPLIT', 'LOTUS', 'SUNSET', 'ABYSS', 'ICEBOX', 'PEARL', 'BREEZE', 'FRACTURE']
  },
  {
    id: 'mlbb',
    name: 'Mobile Legends: Bang Bang',
    shortName: 'ML',
    masthead: 'MOBILE LEGENDS',
    accentColor: '#f6c453',
    rosterSize: 5,
    gameLabel: 'GAME',
    noDefaultOverlay: true,
    roles: ['EXP LANE', 'JUNGLER', 'MID LANE', 'GOLD LANE', 'ROAMER'],
    maps: ['LAND OF DAWN', 'GAME 1', 'GAME 2', 'GAME 3', 'GAME 4', 'GAME 5', 'GAME 6', 'GAME 7']
  },
  {
    id: 'codm',
    name: 'Call of Duty: Mobile',
    shortName: 'CODM',
    masthead: 'CALL OF DUTY: MOBILE',
    accentColor: '#f59e0b',
    rosterSize: 5,
    gameLabel: 'GAME',
    noDefaultOverlay: false,
    roles: ['SLAYER', 'OBJECTIVE', 'ANCHOR', 'SUPPORT', 'FLEX'],
    maps: ['STANDOFF', 'FIRING RANGE', 'RAID', 'SUMMIT', 'TAKEOFF', 'TUNISIA', 'HACKNEY YARD', 'CRASH', 'CROSSFIRE', 'NUKETOWN']
  }
];

const REMOVED_LEGACY_BUILTINS = new Set(['cs2', 'dota2', 'lol']);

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
  const noDefaultOverlay = v.noDefaultOverlay !== undefined ? Boolean(v.noDefaultOverlay) : Boolean(base.noDefaultOverlay);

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
    noDefaultOverlay,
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
      if (REMOVED_LEGACY_BUILTINS.has(id)) continue;
      const base = byId.get(id) || BUILTIN_GAME_PROFILES[0];
      const cleanedItem = { ...item, id };
      if (id === 'valorant' && cleanedItem.name === 'Valorant / Valorant Mobile') cleanedItem.name = 'Valorant Mobile';
      if (id === 'mlbb' && cleanedItem.shortName === 'MLBB') cleanedItem.shortName = 'ML';
      if (id === 'mlbb') cleanedItem.noDefaultOverlay = true;
      byId.set(id, normalizeGameProfile(cleanedItem, base));
    }
  }
  return Array.from(byId.values());
}
