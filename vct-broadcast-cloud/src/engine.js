const CLAMP = (n, a, b) => Math.max(a, Math.min(b, Number.isFinite(Number(n)) ? Number(n) : a));
const ID_RE = /^[a-z0-9_-]{2,40}$/;
const ASSET_RE = /^(?:teams|clients)\/[a-z0-9_/-]+\.(?:png|jpe?g|webp)$/i;
const FONT_ASSET_RE = /^clients\/fonts\/font-[a-z0-9-]{1,32}-[a-z0-9]{6,16}\.(?:woff2?|ttf|otf)$/i;
const FONT_FAMILY_RE = /^VCTFont-[a-z0-9]{6,16}$/;
const BUILTIN_FONTS = ['Impact', 'Arial', 'Arial Narrow', 'Georgia', 'Trebuchet MS', 'Verdana', 'Courier New'];

export const DEFAULT_TEXT_STYLE = {
  fontFamily: 'Impact',
  fontAsset: '',
  fontSize: 0,
  fontWeight: 900,
  color: '#ffffff',
  align: 'center',
  verticalAlign: 'middle',
  letterSpacing: 2,
  lineHeight: 1.05,
  textTransform: 'uppercase',
  shadow: 'strong',
  strokeColor: '#000000',
  strokeWidth: 0
};

export const clone = obj => JSON.parse(JSON.stringify(obj));
export const idOk = x => typeof x === 'string' && ID_RE.test(x);
export const assetOk = x => typeof x === 'string' && (x === '' || (ASSET_RE.test(x) && !x.includes('..') && !x.includes('//')));
export const fontOk = x => typeof x === 'string' && FONT_ASSET_RE.test(x);

export function imageSignature(bytes) {
  if (!bytes || bytes.length < 12) return false;
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const isPng = u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47 &&
                u8[4] === 0x0d && u8[5] === 0x0a && u8[6] === 0x1a && u8[7] === 0x0a;
  if (isPng) return true;
  const isJpg = u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff;
  if (isJpg) return true;
  const riff = String.fromCharCode(u8[0], u8[1], u8[2], u8[3]);
  const webp = String.fromCharCode(u8[8], u8[9], u8[10], u8[11]);
  return riff === 'RIFF' && webp === 'WEBP';
}

export function decodeBase64(b64) {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function normalizeTextStyle(value) {
  const v = value && typeof value === 'object' ? value : {};
  const family = String(v.fontFamily || DEFAULT_TEXT_STYLE.fontFamily);
  const custom = FONT_FAMILY_RE.test(family) && FONT_ASSET_RE.test(String(v.fontAsset || ''));
  return {
    fontFamily: custom ? family : BUILTIN_FONTS.includes(family) ? family : DEFAULT_TEXT_STYLE.fontFamily,
    fontAsset: custom ? String(v.fontAsset) : '',
    fontSize: Math.round(CLAMP(v.fontSize ?? 0, 0, 240)),
    fontWeight: [400, 500, 600, 700, 800, 900].includes(Number(v.fontWeight)) ? Number(v.fontWeight) : 900,
    color: /^#[0-9a-f]{6}$/i.test(v.color || '') ? v.color : DEFAULT_TEXT_STYLE.color,
    align: ['left', 'center', 'right'].includes(v.align) ? v.align : 'center',
    verticalAlign: ['top', 'middle', 'bottom'].includes(v.verticalAlign) ? v.verticalAlign : 'middle',
    letterSpacing: Math.round(CLAMP(v.letterSpacing ?? 2, -5, 30)),
    lineHeight: Math.round(CLAMP(v.lineHeight ?? 1.05, 0.7, 2) * 100) / 100,
    textTransform: ['none', 'uppercase', 'lowercase', 'capitalize'].includes(v.textTransform) ? v.textTransform : 'uppercase',
    shadow: ['none', 'soft', 'strong'].includes(v.shadow) ? v.shadow : 'strong',
    strokeColor: /^#[0-9a-f]{6}$/i.test(v.strokeColor || '') ? v.strokeColor : '#000000',
    strokeWidth: Math.round(CLAMP(v.strokeWidth ?? 0, 0, 8))
  };
}

const DEFAULT_LEFT_SINGLE = Array.from({ length: 5 }, (_, i) => ({ x: 140 + i * 333, y: 427, w: 306, h: 505 }));
const DEFAULT_LEFT_VERSUS = Array.from({ length: 5 }, (_, i) => ({ x: 75 + i * 170, y: 490, w: 158, h: 408 }));
const DEFAULT_RIGHT_VERSUS = Array.from({ length: 5 }, (_, i) => ({ x: 1000 + i * 170, y: 490, w: 158, h: 408 }));

const DEFAULT_LAYERS = [
  { id: 'base-background', name: 'Client Design / Background', kind: 'background', source: 'background', x: 0, y: 0, w: 1920, h: 1080, opacity: 1, visible: true, locked: true, animation: 'none' },
  { id: 'base-team-logo', name: 'Team Logo', kind: 'bound-image', source: 'team-logo', x: 760, y: 48, w: 180, h: 180, opacity: 1, visible: true, locked: false, animation: 'fade' },
  { id: 'base-team-name', name: 'Team Name', kind: 'bound-text', source: 'team-name', x: 350, y: 245, w: 1220, h: 140, opacity: 1, visible: true, locked: false, animation: 'fade' }
];
for (let i = 0; i < 5; i++) {
  DEFAULT_LAYERS.push({ id: `base-player-${i}`, name: `Player ${i + 1} Photo`, kind: 'bound-image', source: `player-${i}`, x: 140 + i * 333, y: 427, w: 306, h: 505, opacity: 1, visible: true, locked: false, animation: 'slide-up' });
}
for (let i = 0; i < 5; i++) {
  DEFAULT_LAYERS.push({ id: `base-ign-${i}`, name: `Player ${i + 1} IGN`, kind: 'bound-text', source: `ign-${i}`, x: 140 + i * 333, y: 830, w: 306, h: 70, opacity: 1, visible: true, locked: false, animation: 'slide-up' });
}

export const defaultLayers = () => clone(DEFAULT_LAYERS);
export const defaultPlacements = () => ({
  single: { left: clone(DEFAULT_LEFT_SINGLE) },
  versus: { left: clone(DEFAULT_LEFT_VERSUS), right: clone(DEFAULT_RIGHT_VERSUS) }
});

export function defaultVictoryLayers(mode = 'game-win') {
  const isSeries = mode === 'series-win';
  const accent = isSeries ? '#f6c453' : '#ff4655';
  const layers = [
    { id: 'base-background', name: 'Client Design / Background', kind: 'background', source: 'background', x: 0, y: 0, w: 1920, h: 1080, opacity: 1, visible: true, locked: true, animation: 'none' },
    { id: 'base-victory-wing-left', name: 'Left Callout Panel', kind: 'shape', source: 'shape', fill: '#101a28', x: 72, y: 88, w: 620, h: 124, opacity: 0.92, visible: true, locked: false, animation: 'fade' },
    { id: 'base-victory-wing-right', name: 'Right Score Panel', kind: 'shape', source: 'shape', fill: '#101a28', x: 1228, y: 88, w: 620, h: 124, opacity: 0.92, visible: true, locked: false, animation: 'fade' },
    { id: 'base-victory-lower-bg', name: 'Bottom Victory Bar', kind: 'shape', source: 'shape', fill: '#0d1622', x: 72, y: 944, w: 1776, h: 68, opacity: 0.94, visible: true, locked: false, animation: 'fade' },
    { id: 'base-victory-kicker', name: 'Game / Stage Kicker', kind: 'bound-text', source: 'victory-kicker', x: 96, y: 98, w: 570, h: 28, opacity: 1, visible: true, locked: false, animation: 'fade', textStyle: { ...DEFAULT_TEXT_STYLE, fontFamily: 'Arial Narrow', fontSize: 18, fontWeight: 800, color: accent, align: 'left', letterSpacing: 4, shadow: 'soft' } },
    { id: 'base-victory-title', name: 'Victory Headline', kind: 'bound-text', source: 'victory-title', x: 96, y: 126, w: 570, h: 72, opacity: 1, visible: true, locked: false, animation: 'zoom', textStyle: { ...DEFAULT_TEXT_STYLE, fontFamily: 'Impact', fontSize: 60, fontWeight: 900, color: isSeries ? '#fff6d6' : '#ffffff', align: 'left', letterSpacing: 3, shadow: 'strong' } },
    { id: 'base-victory-score', name: 'Series Score', kind: 'bound-text', source: 'victory-score', x: 1252, y: 106, w: 570, h: 88, opacity: 1, visible: true, locked: false, animation: 'zoom', textStyle: { ...DEFAULT_TEXT_STYLE, fontFamily: 'Impact', fontSize: 54, fontWeight: 900, color: accent, align: 'right', letterSpacing: 3, shadow: 'strong' } },
    { id: 'base-victory-subtitle', name: 'Bottom Winner Banner', kind: 'bound-text', source: 'victory-subtitle', x: 72, y: 944, w: 1776, h: 68, opacity: 1, visible: true, locked: false, animation: 'fade', textStyle: { ...DEFAULT_TEXT_STYLE, fontFamily: 'Impact', fontSize: 32, fontWeight: 900, color: accent, align: 'center', letterSpacing: 4, shadow: 'strong' } },
    { id: 'base-team-logo', name: 'Winning Team Logo', kind: 'bound-image', source: 'team-logo', x: 870, y: 48, w: 180, h: 180, opacity: 1, visible: true, locked: false, animation: 'zoom' },
    { id: 'base-team-name', name: 'Winning Team Name', kind: 'bound-text', source: 'team-name', x: 350, y: 245, w: 1220, h: 140, opacity: 1, visible: true, locked: false, animation: 'fade' }
  ];
  for (let i = 0; i < 5; i++) {
    layers.push({ id: `base-player-${i}`, name: `Player ${i + 1} Photo`, kind: 'bound-image', source: `player-${i}`, x: 140 + i * 333, y: 427, w: 306, h: 505, opacity: 1, visible: true, locked: false, animation: 'slide-up' });
  }
  for (let i = 0; i < 5; i++) {
    layers.push({ id: `base-ign-${i}`, name: `Player ${i + 1} IGN`, kind: 'bound-text', source: `ign-${i}`, x: 140 + i * 333, y: 830, w: 306, h: 70, opacity: 1, visible: true, locked: false, animation: 'slide-up' });
  }
  return layers;
}

export function normalizeVictoryLayers(input, mode = 'game-win') {
  const source = Array.isArray(input) ? input : [];
  const baseDefaults = defaultVictoryLayers(mode);
  const layers = baseDefaults.map(def => {
    const v = source.find(x => x?.id === def.id) || {};
    const item = {
      ...def,
      x: Math.round(CLAMP(v.x ?? def.x, 0, 1920)),
      y: Math.round(CLAMP(v.y ?? def.y, 0, 1080)),
      w: Math.round(CLAMP(v.w ?? def.w, 1, 1920)),
      h: Math.round(CLAMP(v.h ?? def.h, 1, 1080)),
      opacity: CLAMP(v.opacity ?? def.opacity, 0, 1),
      visible: v.visible !== false,
      locked: v.locked === undefined ? def.locked === true : v.locked === true,
      animation: ['none', 'fade', 'slide-up', 'zoom'].includes(v.animation) ? v.animation : def.animation
    };
    if (def.kind === 'shape') item.fill = /^#[0-9a-f]{6}$/i.test(v.fill || '') ? v.fill : def.fill;
    if (def.kind === 'bound-text') {
      item.textStyle = normalizeTextStyle(v.textStyle || def.textStyle);
      if (typeof v.customText === 'string') item.customText = v.customText.slice(0, 100);
    }
    return item;
  });
  for (const v of source) {
    if (!v || typeof v !== 'object' || !/^custom-[a-z0-9_-]{2,36}$/.test(v.id || '') || layers.some(x => x.id === v.id)) continue;
    const kind = ['text', 'image', 'shape'].includes(v.kind) ? v.kind : null;
    if (!kind) continue;
    if (kind === 'image' && !assetOk(v.src)) continue;
    layers.push({
      id: v.id,
      name: String(v.name || (kind === 'text' ? 'Text Layer' : kind === 'shape' ? 'Shape Layer' : 'Image Layer')).slice(0, 48),
      kind,
      source: kind,
      src: kind === 'image' ? v.src : '',
      text: kind === 'text' ? String(v.text || 'Text').slice(0, 100) : '',
      ...(kind === 'shape' ? { fill: /^#[0-9a-f]{6}$/i.test(v.fill || '') ? v.fill : '#ff4655' } : {}),
      ...(kind === 'text' ? { textStyle: normalizeTextStyle(v.textStyle) } : {}),
      x: Math.round(CLAMP(v.x ?? 300, 0, 1920)),
      y: Math.round(CLAMP(v.y ?? 400, 0, 1080)),
      w: Math.round(CLAMP(v.w ?? 420, 1, 1920)),
      h: Math.round(CLAMP(v.h ?? 100, 1, 1080)),
      opacity: CLAMP(v.opacity ?? 1, 0, 1),
      visible: v.visible !== false,
      locked: v.locked === true,
      animation: ['none', 'fade', 'slide-up', 'zoom'].includes(v.animation) ? v.animation : 'none'
    });
  }
  const ordered = [], seen = new Set();
  const add = id => {
    const layer = layers.find(item => item.id === id);
    if (layer && !seen.has(id)) { ordered.push(layer); seen.add(id); }
  };
  add('base-background');
  for (const item of source) add(item?.id);
  for (const layer of layers) add(layer.id);
  return ordered;
}

export function normalizeVictoryModeConfig(v, mode = 'game-win') {
  v = v && typeof v === 'object' ? v : {};
  return {
    preset: ['flash-wipe', 'slide-fade', 'cinematic-zoom'].includes(v.preset) ? v.preset : (mode === 'series-win' ? 'cinematic-zoom' : 'flash-wipe'),
    background: ['transparent', 'gradient', 'client-png'].includes(v.background) ? v.background : 'transparent',
    portraitStyle: v.portraitStyle === 'cutout' ? 'cutout' : 'cards',
    customBackground: assetOk(v.customBackground) ? v.customBackground : 'clients/demo/showcase-background.png',
    layers: normalizeVictoryLayers(v.layers, mode)
  };
}

export function normalizeVictoryDraft(v, teamIds) {
  v = v && typeof v === 'object' ? v : {};
  const validId = (id, fallback) => teamIds.includes(id) ? id : fallback;
  const fallback = teamIds[0] || 'alpha';
  const leftId = validId(v.leftId, fallback);
  const right = teamIds.find(id => id !== leftId) || leftId;
  const migrate = !v.transparentDefault;
  const fixMode = (cfg, mode) => {
    const norm = normalizeVictoryModeConfig(cfg, mode);
    if (migrate) {
      if (norm.background === 'gradient') norm.background = 'transparent';
      for (const id of ['base-victory-wing-left', 'base-victory-wing-right', 'base-victory-lower-bg']) {
        const l = norm.layers.find(item => item.id === id);
        if (l && l.animation === 'slide-up') l.animation = 'fade';
      }
      const sub = norm.layers.find(item => item.id === 'base-victory-subtitle');
      if (sub && sub.x === 100 && sub.y === 954) { sub.x = 72; sub.y = 944; sub.w = 1776; sub.h = 68; }
    }
    return norm;
  };
  const gameWinConfig = fixMode(v.gameWin || v.roundWin, 'game-win');
  return {
    leftId,
    rightId: v.rightId !== leftId ? validId(v.rightId, right) : right,
    teamSide: v.teamSide === 'right' ? 'right' : 'left',
    gameNumber: Math.round(CLAMP(v.gameNumber ?? 1, 1, 7)),
    transparentDefault: true,
    gameWin: gameWinConfig,
    roundWin: clone(gameWinConfig),
    seriesWin: fixMode(v.seriesWin, 'series-win')
  };
}

const DEFAULT_DRAFT = {
  layout: 'single',
  leftId: 'alpha',
  rightId: 'bravo',
  preset: 'flash-wipe',
  background: 'transparent',
  transparentDefault: true,
  portraitStyle: 'cards',
  customBackground: 'clients/demo/showcase-background.png',
  placements: defaultPlacements(),
  layers: defaultLayers()
};

const clampPos = (v, def) => ({
  x: Math.round(CLAMP(v?.x ?? def.x, 0, 1920)),
  y: Math.round(CLAMP(v?.y ?? def.y, 0, 1080)),
  w: Math.round(CLAMP(v?.w ?? def.w, 70, 800)),
  h: Math.round(CLAMP(v?.h ?? def.h, 130, 850))
});

export function normalizeLayers(input) {
  const source = Array.isArray(input) ? input : [];
  const layers = defaultLayers().map(def => {
    const v = source.find(x => x?.id === def.id) || {};
    return {
      ...def,
      x: Math.round(CLAMP(v.x ?? def.x, 0, 1920)),
      y: Math.round(CLAMP(v.y ?? def.y, 0, 1080)),
      w: Math.round(CLAMP(v.w ?? def.w, 1, 1920)),
      h: Math.round(CLAMP(v.h ?? def.h, 1, 1080)),
      opacity: CLAMP(v.opacity ?? def.opacity, 0, 1),
      visible: v.visible !== false,
      locked: v.locked === undefined ? def.locked === true : v.locked === true,
      animation: ['none', 'fade', 'slide-up', 'zoom'].includes(v.animation) ? v.animation : def.animation,
      ...(def.kind === 'bound-text' ? { textStyle: normalizeTextStyle(v.textStyle) } : {})
    };
  });
  for (const v of source) {
    if (!v || typeof v !== 'object' || !/^custom-[a-z0-9_-]{2,36}$/.test(v.id || '') || layers.some(x => x.id === v.id)) continue;
    const kind = ['text', 'image'].includes(v.kind) ? v.kind : null;
    if (!kind) continue;
    if (kind === 'image' && !assetOk(v.src)) continue;
    layers.push({
      id: v.id,
      name: String(v.name || (kind === 'text' ? 'Text Layer' : 'Image Layer')).slice(0, 48),
      kind,
      source: kind,
      src: kind === 'image' ? v.src : '',
      text: kind === 'text' ? String(v.text || 'Text').slice(0, 100) : '',
      ...(kind === 'text' ? { textStyle: normalizeTextStyle(v.textStyle) } : {}),
      x: Math.round(CLAMP(v.x ?? 300, 0, 1920)),
      y: Math.round(CLAMP(v.y ?? 400, 0, 1080)),
      w: Math.round(CLAMP(v.w ?? 420, 1, 1920)),
      h: Math.round(CLAMP(v.h ?? 100, 1, 1080)),
      opacity: CLAMP(v.opacity ?? 1, 0, 1),
      visible: v.visible !== false,
      locked: v.locked === true,
      animation: ['none', 'fade', 'slide-up', 'zoom'].includes(v.animation) ? v.animation : 'none'
    });
  }
  const ordered = [], seen = new Set();
  const add = id => {
    const layer = layers.find(item => item.id === id);
    if (layer && !seen.has(id)) { ordered.push(layer); seen.add(id); }
  };
  add('base-background');
  for (const item of source) add(item?.id);
  for (const layer of layers) add(layer.id);
  return ordered;
}

export function normalizeDraft(v, teamIds) {
  v = v && typeof v === 'object' ? v : {};
  const validId = (id, fallback) => teamIds.includes(id) ? id : fallback;
  const fallback = teamIds[0] || 'alpha';
  const leftId = validId(v.leftId, fallback);
  const right = teamIds.find(id => id !== leftId) || leftId;
  const p = v.placements || {};
  const layers = normalizeLayers(v.layers);
  const background = (!v.transparentDefault && v.background === 'gradient')
    ? 'transparent'
    : (['transparent', 'gradient', 'client-png'].includes(v.background) ? v.background : 'transparent');
  return {
    layout: ['single', 'versus'].includes(v.layout) ? v.layout : 'single',
    leftId,
    rightId: v.rightId !== leftId ? validId(v.rightId, right) : right,
    preset: ['flash-wipe', 'slide-fade', 'cinematic-zoom'].includes(v.preset) ? v.preset : 'flash-wipe',
    background,
    transparentDefault: true,
    portraitStyle: v.portraitStyle === 'cutout' ? 'cutout' : 'cards',
    customBackground: assetOk(v.customBackground) ? v.customBackground : DEFAULT_DRAFT.customBackground,
    layers,
    placements: {
      single: { left: DEFAULT_LEFT_SINGLE.map((def, i) => clampPos(p.single?.left?.[i], def)) },
      versus: {
        left: DEFAULT_LEFT_VERSUS.map((def, i) => clampPos(p.versus?.left?.[i], def)),
        right: DEFAULT_RIGHT_VERSUS.map((def, i) => clampPos(p.versus?.right?.[i], def))
      }
    }
  };
}

export function normalizeTeam(team, forcedId) {
  const id = forcedId || team?.id;
  if (!idOk(id)) throw new Error('Team ID must contain 2–40 lowercase letters, digits, _ or -.');
  const clean = (value, max = 60) => String(value ?? '').trim().slice(0, max);
  const image = value => assetOk(value) ? value : '';
  return {
    id,
    name: clean(team?.name, 52) || id.toUpperCase(),
    abbreviation: clean(team?.abbreviation, 8).toUpperCase() || id.slice(0, 3).toUpperCase(),
    accentColor: /^#[0-9a-f]{6}$/i.test(team?.accentColor || '') ? team.accentColor : '#ff4655',
    logo: image(team?.logo),
    coach: clean(team?.coach, 48),
    approved: team?.approved !== false,
    players: Array.from({ length: 5 }, (_, i) => ({
      ign: clean(team?.players?.[i]?.ign, 24) || `PLAYER ${i + 1}`,
      role: clean(team?.players?.[i]?.role, 25),
      photo: image(team?.players?.[i]?.photo)
    }))
  };
}

export function buildMatchInfo(scoreDraft, leftTeam, rightTeam, wonGameNumber) {
  const s = scoreDraft && typeof scoreDraft === 'object' ? scoreDraft : {};
  const bestOf = Math.round(CLAMP(s.bestOf ?? 3, 1, 7));
  const gameNumber = Math.round(CLAMP(wonGameNumber ?? s.mapNumber ?? s.roundNumber ?? 1, 1, bestOf));
  const seriesMaps = Array.isArray(s.seriesMaps) ? clone(s.seriesMaps) : [];
  const scheduledMap = seriesMaps[gameNumber - 1]?.name;
  return {
    leftAbbr: leftTeam?.abbreviation || leftTeam?.name || 'TEAM 1',
    rightAbbr: rightTeam?.abbreviation || rightTeam?.name || 'TEAM 2',
    leftScore: Math.round(CLAMP(s.leftScore ?? 0, 0, 99)),
    rightScore: Math.round(CLAMP(s.rightScore ?? 0, 0, 99)),
    leftSeries: Math.round(CLAMP(s.leftSeries ?? 0, 0, 9)),
    rightSeries: Math.round(CLAMP(s.rightSeries ?? 0, 0, 9)),
    gameNumber,
    mapNumber: gameNumber,
    roundNumber: gameNumber,
    mapName: String(scheduledMap || s.mapName || 'ASCENT').slice(0, 30).toUpperCase(),
    bestOf,
    stage: String(s.stage || 'PLAYOFFS').slice(0, 36).toUpperCase(),
    seriesMaps
  };
}

export const normalizeCelebrationMode = val => val === 'series-win' ? 'series-win' : (['game-win', 'round-win'].includes(val) ? 'game-win' : '');

export function sceneFromDraft(draft, teams, teamSide = 'left', options = {}) {
  const approved = teams.filter(t => t.approved);
  const leftId = options.leftId || draft.leftId;
  const rightId = options.rightId || draft.rightId;
  const a = approved.find(t => t.id === leftId);
  if (!a) throw new Error('Left team is not approved or missing.');
  const b = approved.find(t => t.id === rightId);
  if (!b || a.id === b.id) throw new Error('Choose two different approved teams for the showcase.');
  const celebration = normalizeCelebrationMode(options.celebration);
  const layout = celebration ? 'single' : draft.layout;
  const vKey = celebration === 'series-win' ? 'seriesWin' : 'gameWin';
  const vConfig = celebration ? (options.victoryDraft?.[vKey] || options.victoryDraft?.roundWin || normalizeVictoryModeConfig({}, celebration)) : null;
  const scene = {
    layout,
    preset: vConfig ? vConfig.preset : draft.preset,
    background: vConfig ? vConfig.background : draft.background,
    portraitStyle: vConfig ? vConfig.portraitStyle : draft.portraitStyle,
    customBackground: vConfig ? vConfig.customBackground : draft.customBackground,
    layers: clone(vConfig ? vConfig.layers : draft.layers),
    placements: clone(draft.placements[layout]),
    left: clone(a),
    right: clone(b),
    teamSide: teamSide === 'right' ? 'right' : 'left',
    ...(options.gameProfile ? { gameProfile: clone(options.gameProfile) } : {})
  };
  if (celebration) {
    scene.celebration = celebration;
    const gameNum = options.gameNumber ?? options.wonGameNumber ?? options.wonRoundNumber ?? options.victoryDraft?.gameNumber;
    scene.matchInfo = buildMatchInfo(options.scoreDraft, a, b, gameNum);
  }
  return scene;
}

// Scoreboard Engine Helpers
const sbTextStyle = { fontFamily: 'Arial Narrow', fontAsset: '', fontSize: 36, fontWeight: 900, color: '#ffffff', align: 'center', letterSpacing: 1, shadow: 'none' };
const sbText = (id, name, source, x, y, w, h, size, align = 'center') => ({ id, name, kind: 'bound-text', source, x, y, w, h, opacity: 1, visible: true, locked: false, animation: 'fade', textStyle: { ...sbTextStyle, fontSize: size, align } });
const sbImage = (id, name, source, x, y, w, h) => ({ id, name, kind: 'bound-image', source, x, y, w, h, opacity: 1, visible: true, locked: false, animation: 'fade' });
const sbDiamonds = (id, name, source, x, y, w, h) => ({ id, name, kind: 'bound-diamonds', source, x, y, w, h, opacity: 1, visible: true, locked: false, animation: 'fade' });
const sbShape = (id, name, x, y, w, h, fill, opacity = 1) => ({ id, name, kind: 'shape', source: 'shape', x, y, w, h, fill, opacity, visible: true, locked: false, animation: 'fade' });

export const SCOREBOARD_BASE_LAYERS = [
  sbShape('base-bar', 'Scoreboard Bar', 620, 0, 680, 72, '#101722', 0.96),
  { ...sbImage('base-client-design', 'Client Design / Artwork', 'client-design', 0, 0, 1920, 1080), visible: false, animation: 'none' },
  sbShape('base-left-accent', 'Left Team Panel', 630, 5, 246, 61, '#115e59', 0.52),
  sbShape('base-right-accent', 'Right Team Panel', 1044, 5, 246, 61, '#702d3d', 0.52),
  { id: 'base-map-series', name: 'Map Series / History', kind: 'bound-map-series-text', source: 'map-series', textStyle: { ...sbTextStyle, fontFamily: 'Impact', fontSize: 16, fontWeight: 800, color: '#ffffff', align: 'left', letterSpacing: 0, shadow: 'soft' }, x: 28, y: 2, w: 580, h: 58, opacity: 1, visible: true, locked: false, animation: 'fade' },
  sbText('base-event-title', 'Event / Stage', 'event-title', 1340, 2, 350, 23, 15, 'right'),
  sbImage('base-left-logo', 'Left Team Logo', 'left-logo', 680, 11, 49, 48),
  sbText('base-left-name', 'Left Team Name', 'left-name', 742, 12, 68, 47, 36, 'left'),
  sbText('base-left-score', 'Left Game Score', 'left-score', 810, 2, 76, 62, 61),
  sbDiamonds('base-left-series', 'Left Series Diamonds', 'left-series', 807, 65, 82, 22),
  sbText('base-round', 'Game Number', 'round', 903, 8, 114, 20, 17),
  sbText('base-timer', 'Game Time', 'timer', 897, 27, 126, 42, 42),
  sbText('base-right-score', 'Right Game Score', 'right-score', 1034, 2, 76, 62, 61),
  sbDiamonds('base-right-series', 'Right Series Diamonds', 'right-series', 1030, 65, 82, 22),
  sbText('base-right-name', 'Right Team Name', 'right-name', 1123, 12, 68, 47, 36, 'right'),
  sbImage('base-right-logo', 'Right Team Logo', 'right-logo', 1208, 11, 49, 48),
  { id: 'base-sponsor-carousel', name: 'Sponsor Rotation', kind: 'bound-sponsor-carousel-text', source: 'sponsor-carousel', textStyle: { ...sbTextStyle, fontFamily: 'Arial Narrow', fontSize: 24, fontWeight: 800, color: '#ffffff', align: 'right', letterSpacing: 0, shadow: 'strong' }, x: 1708, y: 27, w: 200, h: 62, opacity: 1, visible: true, locked: false, animation: 'fade' }
];

const cleanStr = (value, max) => String(value ?? '').trim().slice(0, max);

function normalizeSbStyle(value, defaultValue = sbTextStyle) {
  const v = value && typeof value === 'object' ? value : {};
  const family = cleanStr(v.fontFamily || defaultValue.fontFamily, 48);
  const custom = /^VCTFont-[a-z0-9]{6,16}$/.test(family) && fontOk(v.fontAsset);
  return {
    fontFamily: custom ? family : BUILTIN_FONTS.includes(family) ? family : defaultValue.fontFamily,
    fontAsset: custom ? v.fontAsset : '',
    fontSize: Math.round(CLAMP(v.fontSize ?? defaultValue.fontSize, 8, 180)),
    fontWeight: [400, 500, 600, 700, 800, 900].includes(Number(v.fontWeight)) ? Number(v.fontWeight) : defaultValue.fontWeight,
    color: /^#[0-9a-f]{6}$/i.test(v.color || '') ? v.color : defaultValue.color,
    align: ['left', 'center', 'right'].includes(v.align) ? v.align : defaultValue.align,
    letterSpacing: Math.round(CLAMP(v.letterSpacing ?? defaultValue.letterSpacing, -5, 20)),
    shadow: ['none', 'soft', 'strong'].includes(v.shadow) ? v.shadow : defaultValue.shadow
  };
}

export function normalizeScoreboardLayers(value) {
  const input = Array.isArray(value) ? value : [];
  const permitted = new Map(SCOREBOARD_BASE_LAYERS.map(layer => [layer.id, layer]));
  const result = [];
  function add(v) {
    if (!v || typeof v !== 'object' || result.length >= 80 || result.some(item => item.id === v.id)) return;
    const base = permitted.get(v.id);
    if (!base && !/^custom-[a-z0-9_-]{2,36}$/.test(v.id || '')) return;
    const kind = base?.kind || (['text', 'image', 'shape'].includes(v.kind) ? v.kind : null);
    if (!kind) return;
    if (kind === 'image' && !base && (!v.src || !assetOk(v.src))) return;
    const def = base || { id: v.id, name: kind === 'text' ? 'Text Layer' : kind === 'shape' ? 'Shape Layer' : 'Image Layer', kind, source: kind, x: 800, y: 260, w: 320, h: 80, opacity: 1, visible: true, locked: false, animation: 'none', fill: '#ffffff', text: 'CUSTOM TEXT' };
    const item = {
      ...def,
      name: base ? def.name : cleanStr(v.name || def.name, 48),
      x: Math.round(CLAMP(v.x ?? def.x, 0, 1919)),
      y: Math.round(CLAMP(v.y ?? def.y, 0, 1079)),
      w: Math.round(CLAMP(v.w ?? def.w, 1, 1920)),
      h: Math.round(CLAMP(v.h ?? def.h, 1, 1080)),
      opacity: CLAMP(v.opacity ?? def.opacity, 0, 1),
      visible: v.visible === undefined ? def.visible !== false : v.visible !== false,
      locked: v.locked === true,
      animation: ['none', 'fade', 'slide-up', 'zoom'].includes(v.animation) ? v.animation : def.animation
    };
    if (kind === 'shape') item.fill = /^#[0-9a-f]{6}$/i.test(v.fill || '') ? v.fill : def.fill;
    if (kind === 'text') item.text = cleanStr(v.text || def.text, 160);
    if (kind === 'image') item.src = base ? '' : v.src;
    if (kind === 'text' || kind === 'bound-text' || kind === 'bound-map-series-text' || kind === 'bound-sponsor-carousel-text') {
      item.textStyle = normalizeSbStyle(v.textStyle, def.textStyle || sbTextStyle);
    }
    result.push(item);
  }
  add(input.find(layer => layer?.id === 'base-bar') || SCOREBOARD_BASE_LAYERS[0]);
  add(input.find(layer => layer?.id === 'base-client-design') || SCOREBOARD_BASE_LAYERS[1]);
  for (const item of input) add(item);
  for (const base of SCOREBOARD_BASE_LAYERS) add(base);
  return result;
}

export function normalizeScoreboardDraft(value, teams) {
  const v = value && typeof value === 'object' ? value : {};
  const legacyHistory = cleanStr(v.mapHistory ?? '', 120).split(/\s*[|•]\s*/);
  const oldMap1 = cleanStr(v.previousMap1 ?? legacyHistory[0] ?? '', 55);
  const oldMap2 = cleanStr(v.previousMap2 ?? legacyHistory[1] ?? '', 55);
  const parsedMap1 = /^(.*?)\s+(\d{1,2}\s*[-:]\s*\d{1,2})$/.exec(oldMap1);
  const parsedMap2 = /^(.*?)\s+(\d{1,2}\s*[-:]\s*\d{1,2})$/.exec(oldMap2);
  const bestOf = Math.round(CLAMP(v.bestOf ?? 3, 1, 7));
  const mapsToWin = Math.floor(bestOf / 2) + 1;
  const mapNumber = Math.round(CLAMP(v.mapNumber ?? 1, 1, bestOf));
  const currentIndex = mapNumber - 1;
  let seriesMaps;
  if (Array.isArray(v.seriesMaps)) {
    seriesMaps = Array.from({ length: bestOf }, (_, index) => {
      const map = v.seriesMaps[index] && typeof v.seriesMaps[index] === 'object' ? v.seriesMaps[index] : {};
      return {
        name: cleanStr(map.name ?? '', 30).toUpperCase(),
        score: cleanStr(map.score ?? '', 14).toUpperCase(),
        status: index < currentIndex ? 'past' : index === currentIndex ? 'current' : 'next'
      };
    });
  } else {
    const past = [
      { name: cleanStr(parsedMap1?.[1] ?? oldMap1, 30).toUpperCase(), score: cleanStr(v.previousMap1Score ?? parsedMap1?.[2] ?? '', 14).toUpperCase() },
      { name: cleanStr(parsedMap2?.[1] ?? oldMap2, 30).toUpperCase(), score: cleanStr(v.previousMap2Score ?? parsedMap2?.[2] ?? '', 14).toUpperCase() }
    ].filter(map => map.name).slice(-currentIndex);
    seriesMaps = Array.from({ length: bestOf }, (_, index) => {
      if (index === currentIndex) return { name: cleanStr(v.mapName || 'ASCENT', 30).toUpperCase(), score: '', status: 'current' };
      if (index < currentIndex) {
        const map = past[Math.max(0, past.length - currentIndex + index)] || {};
        return { name: map.name || '', score: map.score || '', status: 'past' };
      }
      return { name: '', score: '', status: 'next' };
    });
  }
  const currentMap = seriesMaps[currentIndex] || { name: 'ASCENT' };
  if (!currentMap.name) currentMap.name = cleanStr(v.mapName || 'ASCENT', 30).toUpperCase();
  const completedMaps = seriesMaps.slice(0, currentIndex).filter(map => map.name).slice(-2);
  const sponsors = Array.isArray(v.sponsors) ? v.sponsors.slice(0, 12).map((sponsor, index) => ({
    id: /^sponsor-[a-z0-9-]{3,40}$/i.test(sponsor?.id || '') ? sponsor.id : `sponsor-${index + 1}`,
    name: cleanStr(sponsor?.name ?? '', 40),
    logo: sponsor?.logo && assetOk(sponsor.logo) ? sponsor.logo : '',
    duration: Math.round(CLAMP(sponsor?.duration ?? 8, 1, 120))
  })) : [{ id: 'sponsor-default', name: cleanStr(v.sponsorText || 'YOUR SPONSOR', 40), logo: v.sponsorAsset && assetOk(v.sponsorAsset) ? v.sponsorAsset : '', duration: 8 }];
  const approved = teams.filter(team => team.approved).map(team => team.id);
  const first = approved.includes(v.leftId) ? v.leftId : approved[0] || 'alpha';
  const second = approved.includes(v.rightId) && v.rightId !== first ? v.rightId : approved.find(id => id !== first) || 'bravo';
  return {
    leftId: first,
    rightId: second,
    leftScore: Math.round(CLAMP(v.leftScore ?? 0, 0, 99)),
    rightScore: Math.round(CLAMP(v.rightScore ?? 0, 0, 99)),
    leftSeries: Math.round(CLAMP(v.leftSeries ?? 0, 0, mapsToWin)),
    rightSeries: Math.round(CLAMP(v.rightSeries ?? 0, 0, mapsToWin)),
    mapName: currentMap.name,
    mapNumber,
    bestOf,
    seriesMaps,
    stage: cleanStr(v.stage || 'PLAYOFFS', 36).toUpperCase(),
    mapHistory: cleanStr(v.mapHistory ?? '', 120).toUpperCase(),
    previousMap1: completedMaps[0]?.name || '',
    previousMap1Score: completedMaps[0]?.score || '',
    previousMap2: completedMaps[1]?.name || '',
    previousMap2Score: completedMaps[1]?.score || '',
    roundNumber: Math.round(CLAMP(v.roundNumber ?? 1, 1, 99)),
    roundTime: cleanStr(v.roundTime || '1:40', 12).toUpperCase(),
    sponsorText: cleanStr(sponsors[0]?.name || v.sponsorText || 'YOUR SPONSOR', 40).toUpperCase(),
    sponsorAsset: sponsors[0]?.logo || '',
    sponsors,
    designAsset: v.designAsset && assetOk(v.designAsset) ? v.designAsset : '',
    layers: normalizeScoreboardLayers(v.layers)
  };
}

export function scoreboardSceneFromDraft(value, teams, gameProfile = null) {
  const left = teams.find(team => team.approved && team.id === value.leftId);
  const right = teams.find(team => team.approved && team.id === value.rightId);
  if (!left || !right || left.id === right.id) throw new Error('Choose two different approved teams for the scoreboard.');
  return { ...clone(value), left: clone(left), right: clone(right), ...(gameProfile ? { gameProfile: clone(gameProfile) } : {}) };
}

export function swapScoreboardSides(value, teams) {
  const next = normalizeScoreboardDraft(value, teams);
  for (const [left, right] of [['leftId', 'rightId'], ['leftScore', 'rightScore'], ['leftSeries', 'rightSeries']]) {
    [next[left], next[right]] = [next[right], next[left]];
  }
  next.seriesMaps = next.seriesMaps.map(map => ({
    ...map,
    score: map.score.replace(/^(\d{1,2})\s*([-:])\s*(\d{1,2})$/, (_, l, sep, r) => r + sep + l)
  }));
  return normalizeScoreboardDraft(next, teams);
}

export const DEFAULT_SEED_TEAMS = [
  normalizeTeam({
    id: 'alpha',
    name: 'TEAM ALPHA',
    abbreviation: 'ALP',
    accentColor: '#ff4655',
    logo: 'teams/alpha/logo.png',
    coach: 'COACH ZERO',
    approved: true,
    players: [
      { ign: 'ACE', role: 'DUELIST', photo: 'teams/alpha/players/player-0.png' },
      { ign: 'VIPER', role: 'CONTROLLER', photo: 'teams/alpha/players/player-1.png' },
      { ign: 'REX', role: 'INITIATOR', photo: 'teams/alpha/players/player-2.png' },
      { ign: 'NOVA', role: 'SENTINEL', photo: 'teams/alpha/players/player-3.png' },
      { ign: 'GHOST', role: 'FLEX', photo: 'teams/alpha/players/player-4.png' }
    ]
  }, 'alpha'),
  normalizeTeam({
    id: 'bravo',
    name: 'TEAM BRAVO',
    abbreviation: 'BRV',
    accentColor: '#34b9df',
    logo: 'teams/bravo/logo.png',
    coach: 'COACH ONE',
    approved: true,
    players: [
      { ign: 'BLAZE', role: 'DUELIST', photo: 'teams/bravo/players/player-0.png' },
      { ign: 'ECHO', role: 'INITIATOR', photo: 'teams/bravo/players/player-1.png' },
      { ign: 'FROST', role: 'SENTINEL', photo: 'teams/bravo/players/player-2.png' },
      { ign: 'SHADE', role: 'CONTROLLER', photo: 'teams/bravo/players/player-3.png' },
      { ign: 'SPARK', role: 'FLEX', photo: 'teams/bravo/players/player-4.png' }
    ]
  }, 'bravo')
];

/**
 * Creates a standalone BroadcastHub engine instance (works in Cloudflare Durable Objects or Node.js).
 * @param {object} adapter - { loadState(), saveState(state), putAsset(relPath, bytes, contentType), deleteAssetPrefix(dirPrefix, keepFile), listFonts() }
 */
export function createBroadcastEngine(adapter = {}) {
  const initialTeams = clone(DEFAULT_SEED_TEAMS);
  const teamIds = initialTeams.map(t => t.id);
  const state = {
    teamLibrary: initialTeams,
    showcaseDraft: normalizeDraft({}, teamIds),
    showcaseLayouts: [],
    victoryDraft: normalizeVictoryDraft({}, teamIds),
    victoryLayouts: [],
    showcasePreview: { seq: 0, action: 'hide', scene: null },
    showcaseProgram: { seq: 0, action: 'hide', scene: null },
    scoreboardDraft: normalizeScoreboardDraft({}, initialTeams),
    scoreboardLayouts: [],
    scoreboardPreview: { seq: 0, action: 'hide', scene: null },
    scoreboardProgram: { seq: 0, action: 'hide', scene: null },
    customFonts: []
  };

  const listeners = new Set();
  const notify = (changedKeys) => {
    for (const fn of listeners) {
      try { fn(changedKeys, state); } catch (_) {}
    }
  };

  async function persist(changedKeys = []) {
    if (typeof adapter.saveState === 'function') {
      await adapter.saveState({
        teamLibrary: state.teamLibrary,
        showcaseDraft: state.showcaseDraft,
        showcaseLayouts: state.showcaseLayouts,
        victoryDraft: state.victoryDraft,
        victoryLayouts: state.victoryLayouts,
        scoreboardDraft: state.scoreboardDraft,
        scoreboardLayouts: state.scoreboardLayouts,
        customFonts: state.customFonts
      });
    }
    if (changedKeys.length) notify(changedKeys);
  }

  function syncDraftTeams() {
    state.teamLibrary.sort((a, b) => a.name.localeCompare(b.name));
    const ids = state.teamLibrary.map(t => t.id);
    state.showcaseDraft = normalizeDraft(state.showcaseDraft, ids);
    state.victoryDraft = normalizeVictoryDraft(state.victoryDraft, ids);
    state.scoreboardDraft = normalizeScoreboardDraft(state.scoreboardDraft, state.teamLibrary);
  }

  async function init() {
    if (typeof adapter.loadState === 'function') {
      const loaded = await adapter.loadState();
      if (loaded && typeof loaded === 'object') {
        if (Array.isArray(loaded.teamLibrary) && loaded.teamLibrary.length) {
          state.teamLibrary = loaded.teamLibrary.map(t => normalizeTeam(t, t.id));
        }
        const ids = state.teamLibrary.map(t => t.id);
        if (loaded.showcaseDraft) state.showcaseDraft = normalizeDraft(loaded.showcaseDraft, ids);
        if (Array.isArray(loaded.showcaseLayouts)) state.showcaseLayouts = loaded.showcaseLayouts;
        if (loaded.victoryDraft) state.victoryDraft = normalizeVictoryDraft(loaded.victoryDraft, ids);
        if (Array.isArray(loaded.victoryLayouts)) state.victoryLayouts = loaded.victoryLayouts;
        if (loaded.scoreboardDraft) state.scoreboardDraft = normalizeScoreboardDraft(loaded.scoreboardDraft, state.teamLibrary);
        if (Array.isArray(loaded.scoreboardLayouts)) state.scoreboardLayouts = loaded.scoreboardLayouts;
        if (Array.isArray(loaded.customFonts)) state.customFonts = loaded.customFonts;
      }
    }
    syncDraftTeams();
    return state;
  }

  const makeState = (old, action, scene) => ({
    seq: (old?.seq || 0) + 1,
    action,
    scene: scene === undefined ? old?.scene || null : scene
  });

  function commitScoreboardControl(nextDraft) {
    const next = normalizeScoreboardDraft(nextDraft, state.teamLibrary);
    const scene = scoreboardSceneFromDraft(next, state.teamLibrary);
    state.scoreboardDraft = next;
    const changed = ['scoreboardDraft'];
    if (state.scoreboardProgram?.scene && state.scoreboardProgram.action !== 'hide') {
      state.scoreboardProgram = makeState(state.scoreboardProgram, 'update', scene);
      changed.push('scoreboardProgram');
    }
    if (state.scoreboardPreview.action !== 'hide') {
      state.scoreboardPreview = makeState(state.scoreboardPreview, 'hold', scene);
      changed.push('scoreboardPreview');
    }
    return changed;
  }

  function adjustScoreboardScore(field, delta) {
    if (!['leftScore', 'rightScore', 'leftSeries', 'rightSeries'].includes(field) || ![1, -1].includes(delta)) {
      throw new Error('Invalid score adjustment.');
    }
    const next = clone(state.scoreboardDraft);
    next[field] = (Number(next[field]) || 0) + delta;
    const normalized = normalizeScoreboardDraft(next, state.teamLibrary);
    if (field.endsWith('Series')) {
      normalized.mapNumber = Math.min(normalized.bestOf, normalized.leftSeries + normalized.rightSeries + 1);
      normalized.roundNumber = normalized.mapNumber;
    }
    const changed = commitScoreboardControl(normalized);
    return { draft: clone(state.scoreboardDraft), changed };
  }

  const ALLOWED_REPLICANTS = new Set(['showcaseDraft', 'victoryDraft', 'scoreboardDraft']);

  async function setReplicant(name, value) {
    if (typeof name !== 'string' || !ALLOWED_REPLICANTS.has(name)) {
      throw new Error(`Replicant "${String(name || '')}" cannot be written directly.`);
    }
    const ids = state.teamLibrary.map(t => t.id);
    if (name === 'showcaseDraft') state.showcaseDraft = normalizeDraft(value, ids);
    else if (name === 'victoryDraft') state.victoryDraft = normalizeVictoryDraft(value, ids);
    else if (name === 'scoreboardDraft') state.scoreboardDraft = normalizeScoreboardDraft(value, state.teamLibrary);
    await persist([name]);
    return clone(state[name]);
  }

  async function rpc(name, payload = {}) {
    const ids = () => state.teamLibrary.map(t => t.id);
    switch (name) {
      case 'reloadTeamLibrary': {
        if (typeof adapter.reloadTeamsFromDisk === 'function') {
          const diskTeams = await adapter.reloadTeamsFromDisk();
          if (Array.isArray(diskTeams) && diskTeams.length) {
            state.teamLibrary = diskTeams.map(t => normalizeTeam(t, t.id));
          }
        }
        syncDraftTeams();
        await persist(['teamLibrary', 'showcaseDraft', 'victoryDraft', 'scoreboardDraft']);
        return { count: state.teamLibrary.length };
      }
      case 'saveDraft': {
        state.showcaseDraft = normalizeDraft(payload, ids());
        await persist(['showcaseDraft']);
        return { ok: true };
      }
      case 'saveLayout': {
        const layoutName = String(payload.name || '').trim().slice(0, 48);
        if (!layoutName) throw new Error('Enter a name for this layout.');
        const layout = { name: layoutName, draft: normalizeDraft(payload.draft, ids()) };
        const list = state.showcaseLayouts.slice();
        const existing = list.findIndex(item => item.name.toLowerCase() === layoutName.toLowerCase());
        if (existing >= 0) list[existing] = layout;
        else list.push(layout);
        state.showcaseLayouts = list;
        await persist(['showcaseLayouts']);
        return { name: layoutName, count: list.length };
      }
      case 'loadLayout': {
        const item = state.showcaseLayouts.find(entry => entry.name === payload.name);
        if (!item) throw new Error('Saved layout not found.');
        state.showcaseDraft = normalizeDraft({
          ...item.draft,
          leftId: state.showcaseDraft.leftId,
          rightId: state.showcaseDraft.rightId
        }, ids());
        await persist(['showcaseDraft']);
        return { name: item.name };
      }
      case 'getLayout': {
        const item = state.showcaseLayouts.find(entry => entry.name === payload.name);
        if (!item) throw new Error('Saved layout not found.');
        return { name: item.name, draft: normalizeDraft(item.draft, ids()) };
      }
      case 'saveVictoryDraft': {
        let nextPayload = payload;
        if (nextPayload && nextPayload.roundWin && !nextPayload.gameWin) {
          nextPayload = { ...nextPayload, gameWin: nextPayload.roundWin };
        }
        state.victoryDraft = normalizeVictoryDraft(nextPayload, ids());
        await persist(['victoryDraft']);
        return { ok: true };
      }
      case 'saveVictoryLayout': {
        const layoutName = String(payload.name || '').trim().slice(0, 48);
        const mode = payload.mode === 'series-win' ? 'series-win' : 'game-win';
        if (!layoutName) throw new Error('Enter a name for this victory design.');
        const config = normalizeVictoryModeConfig(payload.config, mode);
        const entry = { name: layoutName, mode, config };
        const list = state.victoryLayouts.slice();
        const matchesMode = m => mode === 'series-win' ? m === 'series-win' : m !== 'series-win';
        const existing = list.findIndex(item => item.name.toLowerCase() === layoutName.toLowerCase() && matchesMode(item.mode));
        if (existing >= 0) list[existing] = entry;
        else list.push(entry);
        state.victoryLayouts = list;
        await persist(['victoryLayouts']);
        return { name: layoutName, mode, count: list.length };
      }
      case 'getVictoryLayout': {
        const isSeries = payload.mode === 'series-win';
        const item = state.victoryLayouts.find(entry =>
          entry.name === payload.name && (!payload.mode || (isSeries ? entry.mode === 'series-win' : entry.mode !== 'series-win'))
        );
        if (!item) throw new Error('Saved victory design not found.');
        const normMode = item.mode === 'series-win' ? 'series-win' : 'game-win';
        return { name: item.name, mode: normMode, config: normalizeVictoryModeConfig(item.config, normMode) };
      }
      case 'loadVictoryLayout': {
        const isSeries = payload.mode === 'series-win';
        const item = state.victoryLayouts.find(entry =>
          entry.name === payload.name && (!payload.mode || (isSeries ? entry.mode === 'series-win' : entry.mode !== 'series-win'))
        );
        if (!item) throw new Error('Saved victory design not found.');
        const normMode = item.mode === 'series-win' ? 'series-win' : 'game-win';
        const next = normMode === 'series-win'
          ? { ...state.victoryDraft, seriesWin: item.config }
          : { ...state.victoryDraft, gameWin: item.config, roundWin: item.config };
        state.victoryDraft = normalizeVictoryDraft(next, ids());
        await persist(['victoryDraft']);
        return { name: item.name, mode: normMode };
      }
      case 'resetVictoryTemplate': {
        const mode = payload.mode === 'series-win' ? 'series-win' : 'game-win';
        return { mode, config: normalizeVictoryModeConfig({}, mode) };
      }
      case 'stagePreview': {
        const celebration = normalizeCelebrationMode(payload?.celebration);
        const side = ['left', 'right'].includes(payload?.teamSide) ? payload.teamSide : (state.showcasePreview?.scene?.teamSide || 'left');
        const gameNumber = payload?.gameNumber;
        const scene = sceneFromDraft(
          state.showcaseDraft,
          state.teamLibrary,
          side,
          celebration ? { celebration, gameNumber, victoryDraft: state.victoryDraft, scoreDraft: state.scoreboardDraft } : {}
        );
        state.showcasePreview = makeState(state.showcasePreview, 'hold', scene);
        notify(['showcasePreview']);
        return { ok: true };
      }
      case 'previewControl': {
        const action = payload.action;
        const cel = normalizeCelebrationMode(action);
        const changed = ['showcasePreview'];
        if (cel) {
          if (!['left', 'right'].includes(payload.teamSide)) throw new Error('Choose Team 1 or Team 2.');
          if (payload.gameNumber) {
            state.victoryDraft = normalizeVictoryDraft({ ...state.victoryDraft, gameNumber: payload.gameNumber }, ids());
            changed.push('victoryDraft');
          }
          const scene = sceneFromDraft(state.showcaseDraft, state.teamLibrary, payload.teamSide, {
            celebration: cel,
            gameNumber: payload.gameNumber,
            victoryDraft: state.victoryDraft,
            scoreDraft: state.scoreboardDraft
          });
          state.showcasePreview = makeState(state.showcasePreview, 'play', scene);
          await persist(changed);
          return { ok: true };
        }
        if (action === 'team') {
          if (!['left', 'right'].includes(payload.teamSide)) throw new Error('Choose Team 1 or Team 2.');
          const baseScene = state.showcasePreview?.scene && !state.showcasePreview.scene.celebration
            ? state.showcasePreview.scene
            : sceneFromDraft(state.showcaseDraft, state.teamLibrary);
          if (baseScene.layout !== 'single') throw new Error('Use individual introductions to show one team at a time.');
          state.showcasePreview = makeState(state.showcasePreview, 'play', { ...clone(baseScene), teamSide: payload.teamSide });
          notify(['showcasePreview']);
          return { ok: true };
        }
        if (!['play', 'next', 'outro', 'hide'].includes(action)) throw new Error('Invalid preview action.');
        const prevScene = state.showcasePreview?.scene;
        const scene = action === 'play'
          ? sceneFromDraft(
              state.showcaseDraft,
              state.teamLibrary,
              prevScene?.teamSide,
              prevScene?.celebration
                ? { celebration: prevScene.celebration, gameNumber: prevScene.matchInfo?.gameNumber, victoryDraft: state.victoryDraft, scoreDraft: state.scoreboardDraft }
                : {}
            )
          : undefined;
        state.showcasePreview = makeState(state.showcasePreview, action, scene);
        notify(['showcasePreview']);
        return { ok: true };
      }
      case 'takeLive': {
        if (payload.teamSide !== undefined && !['left', 'right'].includes(payload.teamSide)) {
          throw new Error('Choose Team 1 or Team 2.');
        }
        const celebration = normalizeCelebrationMode(payload.celebration) ||
          (payload.teamSide === undefined ? normalizeCelebrationMode(state.showcasePreview?.scene?.celebration) : '');
        const side = payload.teamSide ?? state.showcasePreview?.scene?.teamSide;
        const gameNumber = payload.gameNumber ?? state.showcasePreview?.scene?.matchInfo?.gameNumber;
        const scene = sceneFromDraft(
          state.showcaseDraft,
          state.teamLibrary,
          side,
          celebration ? { celebration, gameNumber, victoryDraft: state.victoryDraft, scoreDraft: state.scoreboardDraft } : {}
        );
        state.showcaseProgram = makeState(state.showcaseProgram, 'play', scene);
        notify(['showcaseProgram']);
        return { ok: true };
      }
      case 'liveControl': {
        const action = payload.action;
        const cel = normalizeCelebrationMode(action);
        const changed = ['showcaseProgram'];
        if (cel) {
          if (!['left', 'right'].includes(payload.teamSide)) throw new Error('Choose Team 1 or Team 2.');
          if (payload.gameNumber) {
            state.victoryDraft = normalizeVictoryDraft({ ...state.victoryDraft, gameNumber: payload.gameNumber }, ids());
            changed.push('victoryDraft');
          }
          const liveScene = state.showcaseProgram?.scene;
          const scene = sceneFromDraft(state.showcaseDraft, state.teamLibrary, payload.teamSide, {
            celebration: cel,
            gameNumber: payload.gameNumber,
            victoryDraft: state.victoryDraft,
            scoreDraft: state.scoreboardDraft,
            leftId: liveScene?.left?.id || state.showcaseDraft.leftId,
            rightId: liveScene?.right?.id || state.showcaseDraft.rightId
          });
          state.showcaseProgram = makeState(state.showcaseProgram, 'play', scene);
          await persist(changed);
          return { ok: true };
        }
        if (action === 'team') {
          if (!['left', 'right'].includes(payload.teamSide)) throw new Error('Choose Team 1 or Team 2.');
          if (!state.showcaseProgram?.scene) throw new Error('Apply the showcase live before switching teams.');
          if (state.showcaseProgram.scene.layout !== 'single') throw new Error('Use individual introductions to show one team at a time.');
          const nextScene = clone(state.showcaseProgram.scene);
          delete nextScene.celebration;
          delete nextScene.matchInfo;
          state.showcaseProgram = makeState(state.showcaseProgram, 'play', { ...nextScene, teamSide: payload.teamSide });
          notify(['showcaseProgram']);
          return { ok: true };
        }
        if (!['next', 'outro', 'hide'].includes(action)) throw new Error('Invalid live action.');
        state.showcaseProgram = makeState(state.showcaseProgram, action);
        notify(['showcaseProgram']);
        return { ok: true };
      }
      case 'triggerWinShowcase': {
        const type = normalizeCelebrationMode(payload.type);
        const teamSide = payload.teamSide;
        const target = payload.target === 'preview' ? 'preview' : 'live';
        const incrementScore = payload.incrementScore === true;
        const source = payload.source === 'scoreboard' ? 'scoreboard' : 'showcase';
        if (!type) throw new Error('Choose game-win or series-win.');
        if (!['left', 'right'].includes(teamSide)) throw new Error('Choose Team 1 or Team 2.');
        let scoreDraft = clone(state.scoreboardDraft);
        const wonGameNumber = Number(payload.gameNumber) || scoreDraft?.mapNumber || ((Number(scoreDraft?.leftSeries) || 0) + (Number(scoreDraft?.rightSeries) || 0) + 1) || state.victoryDraft?.gameNumber || 1;
        const changed = [];
        if (payload.gameNumber) {
          state.victoryDraft = normalizeVictoryDraft({ ...state.victoryDraft, gameNumber: wonGameNumber }, ids());
          changed.push('victoryDraft');
        }
        if (incrementScore) {
          const seriesField = teamSide === 'left' ? 'leftSeries' : 'rightSeries';
          const res = adjustScoreboardScore(seriesField, 1);
          scoreDraft = res.draft;
          changed.push(...res.changed);
          state.victoryDraft = normalizeVictoryDraft({ ...state.victoryDraft, gameNumber: scoreDraft.mapNumber || wonGameNumber }, ids());
          if (!changed.includes('victoryDraft')) changed.push('victoryDraft');
        }
        const leftId = source === 'scoreboard' && scoreDraft?.leftId ? scoreDraft.leftId : state.showcaseDraft.leftId;
        const rightId = source === 'scoreboard' && scoreDraft?.rightId ? scoreDraft.rightId : state.showcaseDraft.rightId;
        const scene = sceneFromDraft(state.showcaseDraft, state.teamLibrary, teamSide, {
          celebration: type,
          victoryDraft: state.victoryDraft,
          scoreDraft,
          wonGameNumber,
          leftId,
          rightId
        });
        if (target === 'preview') {
          state.showcasePreview = makeState(state.showcasePreview, 'play', scene);
          changed.push('showcasePreview');
        } else {
          state.showcaseProgram = makeState(state.showcaseProgram, 'play', scene);
          changed.push('showcaseProgram');
        }
        await persist([...new Set(changed)]);
        return { ok: true, type, teamSide, target, gameNumber: wonGameNumber, incremented: incrementScore };
      }
      case 'saveTeam': {
        const team = normalizeTeam(payload);
        const existingIdx = state.teamLibrary.findIndex(t => t.id === team.id);
        if (payload.createOnly && existingIdx >= 0) {
          throw new Error('That Team ID already exists. Choose a different ID or select the existing team to edit it.');
        }
        if (existingIdx >= 0) state.teamLibrary[existingIdx] = team;
        else state.teamLibrary.push(team);
        if (typeof adapter.saveTeamToDisk === 'function') {
          await adapter.saveTeamToDisk(team);
        }
        syncDraftTeams();
        await persist(['teamLibrary', 'showcaseDraft', 'victoryDraft', 'scoreboardDraft']);
        return { team };
      }
      case 'uploadAsset': {
        const { teamId, slot, dataUrl } = payload;
        if (!idOk(teamId)) throw new Error('Invalid team ID.');
        if (!state.teamLibrary.some(t => t.id === teamId)) {
          throw new Error('Save the team before uploading its images.');
        }
        const match = /^data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
        if (!match || match[2].length > 1050000) throw new Error('Image is too large; compress to under 750 KB.');
        const bytes = decodeBase64(match[2]);
        if (bytes.length > 780000 || !imageSignature(bytes)) throw new Error('Invalid or oversized image.');
        const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
        const stamp = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
        let rel, dirPrefix;
        if (slot === 'logo') {
          rel = `teams/${teamId}/logo-${stamp}.${ext}`;
          dirPrefix = `teams/${teamId}/logo-`;
        } else if (/^player-[0-4]$/.test(slot)) {
          rel = `teams/${teamId}/players/${slot}-${stamp}.${ext}`;
          dirPrefix = `teams/${teamId}/players/${slot}-`;
        } else {
          throw new Error('Invalid image slot.');
        }
        if (typeof adapter.putAsset === 'function') {
          await adapter.putAsset(rel, bytes, `image/${match[1]}`);
        }
        if (typeof adapter.deleteAssetPrefix === 'function') {
          await adapter.deleteAssetPrefix(dirPrefix, rel);
        }
        return { path: rel };
      }
      case 'uploadDesign': {
        const { dataUrl } = payload;
        const match = /^data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
        if (!match || match[2].length > 1050000) throw new Error('Image is too large; compress to under 750 KB.');
        const bytes = decodeBase64(match[2]);
        if (bytes.length > 780000 || !imageSignature(bytes)) throw new Error('Invalid or oversized image.');
        const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
        const rel = `clients/designs/design-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
        if (typeof adapter.putAsset === 'function') {
          await adapter.putAsset(rel, bytes, `image/${match[1]}`);
        }
        return { path: rel };
      }
      case 'uploadLayerAsset': {
        const { dataUrl } = payload;
        const match = /^data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
        if (!match || match[2].length > 1050000) throw new Error('Image is too large; compress to under 750 KB.');
        const bytes = decodeBase64(match[2]);
        if (bytes.length > 780000 || !imageSignature(bytes)) throw new Error('Invalid or oversized image.');
        const ext = match[1] === 'jpeg' ? 'jpg' : match[1];
        const rel = `clients/layers/layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.${ext}`;
        if (typeof adapter.putAsset === 'function') {
          await adapter.putAsset(rel, bytes, `image/${match[1]}`);
        }
        return { path: rel };
      }
      case 'listCustomFonts': {
        if (typeof adapter.listFonts === 'function') {
          const diskFonts = await adapter.listFonts();
          if (Array.isArray(diskFonts)) state.customFonts = diskFonts;
        }
        return clone(state.customFonts);
      }
      case 'uploadCustomFont': {
        const ext = String(payload.extension || '').toLowerCase();
        if (!['woff2', 'woff', 'ttf', 'otf'].includes(ext)) throw new Error('Use a WOFF2, WOFF, TTF, or OTF font file.');
        const match = /^data:application\/x-vct-font;base64,([A-Za-z0-9+/=]+)$/.exec(payload.dataUrl || '');
        if (!match || match[1].length > 935000) throw new Error('Font is too large. Choose a font file under 700 KB.');
        const bytes = decodeBase64(match[1]);
        const sig = String.fromCharCode(bytes[0] || 0, bytes[1] || 0, bytes[2] || 0, bytes[3] || 0);
        const valid = bytes.length <= 700000 && (
          (ext === 'woff2' && sig === 'wOF2') ||
          (ext === 'woff' && sig === 'wOFF') ||
          (ext === 'otf' && sig === 'OTTO') ||
          (ext === 'ttf' && (sig === 'true' || (bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0)))
        );
        if (!valid) throw new Error('That file does not appear to be a valid font of the selected type.');
        const rawBase = String(payload.name || 'Imported Font').replace(new RegExp(`\\.${ext}$`, 'i'), '');
        const base = rawBase.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'imported-font';
        const token = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
        const filename = `font-${base}-${token}.${ext}`;
        const rel = `clients/fonts/${filename}`;
        if (typeof adapter.putAsset === 'function') {
          await adapter.putAsset(rel, bytes, `font/${ext}`);
        }
        const entry = { name: base.replace(/-/g, ' '), family: `VCTFont-${token}`, asset: rel };
        state.customFonts = [entry, ...state.customFonts.filter(f => f.family !== entry.family)];
        await persist(['customFonts']);
        return entry;
      }
      // Scoreboard RPCs
      case 'scoreboardSwapSides': {
        const changed = commitScoreboardControl(swapScoreboardSides(state.scoreboardDraft, state.teamLibrary));
        await persist(changed);
        return { ok: true };
      }
      case 'scoreboardAdjustScore': {
        const res = adjustScoreboardScore(payload.field, payload.delta);
        await persist(res.changed);
        return { ok: true };
      }
      case 'scoreboardSaveDraft': {
        state.scoreboardDraft = normalizeScoreboardDraft(payload, state.teamLibrary);
        const changed = ['scoreboardDraft'];
        if (state.scoreboardProgram?.scene && state.scoreboardProgram.action !== 'hide') {
          state.scoreboardProgram = makeState(state.scoreboardProgram, 'update', scoreboardSceneFromDraft(state.scoreboardDraft, state.teamLibrary));
          changed.push('scoreboardProgram');
        }
        await persist(changed);
        return { ok: true };
      }
      case 'scoreboardStage': {
        state.scoreboardPreview = makeState(state.scoreboardPreview, 'hold', scoreboardSceneFromDraft(state.scoreboardDraft, state.teamLibrary));
        notify(['scoreboardPreview']);
        return { ok: true };
      }
      case 'scoreboardPreviewAction': {
        if (!['hold', 'play', 'hide'].includes(payload.action)) throw new Error('Invalid preview action.');
        state.scoreboardPreview = makeState(
          state.scoreboardPreview,
          payload.action,
          payload.action === 'hide' ? undefined : scoreboardSceneFromDraft(state.scoreboardDraft, state.teamLibrary)
        );
        notify(['scoreboardPreview']);
        return { ok: true };
      }
      case 'scoreboardTakeLive': {
        state.scoreboardProgram = makeState(state.scoreboardProgram, 'show', scoreboardSceneFromDraft(state.scoreboardDraft, state.teamLibrary));
        notify(['scoreboardProgram']);
        return { ok: true };
      }
      case 'scoreboardUpdateLive': {
        if (!state.scoreboardProgram?.scene || state.scoreboardProgram.action === 'hide') {
          throw new Error('Show the scoreboard live first.');
        }
        state.scoreboardProgram = makeState(state.scoreboardProgram, 'update', scoreboardSceneFromDraft(state.scoreboardDraft, state.teamLibrary));
        notify(['scoreboardProgram']);
        return { ok: true };
      }
      case 'scoreboardHideLive': {
        state.scoreboardProgram = makeState(state.scoreboardProgram, 'hide');
        notify(['scoreboardProgram']);
        return { ok: true };
      }
      case 'scoreboardSaveLayout': {
        const layoutName = cleanStr(payload.name, 48);
        if (!layoutName) throw new Error('Enter a design name.');
        const design = normalizeScoreboardDraft(payload.draft, state.teamLibrary);
        const item = {
          name: layoutName,
          layers: design.layers,
          sponsorAsset: design.sponsorAsset,
          sponsorText: design.sponsorText,
          sponsors: design.sponsors,
          designAsset: design.designAsset
        };
        const list = state.scoreboardLayouts.slice();
        const index = list.findIndex(entry => entry.name.toLowerCase() === layoutName.toLowerCase());
        if (index >= 0) list[index] = item;
        else list.push(item);
        state.scoreboardLayouts = list;
        await persist(['scoreboardLayouts']);
        return { name: layoutName, count: list.length };
      }
      case 'scoreboardGetLayout': {
        const item = state.scoreboardLayouts.find(entry => entry.name === payload.name);
        if (!item) throw new Error('Scoreboard design not found.');
        return clone(item);
      }
      case 'scoreboardLoadLayout': {
        const item = state.scoreboardLayouts.find(entry => entry.name === payload.name);
        if (!item) throw new Error('Scoreboard design not found.');
        state.scoreboardDraft = normalizeScoreboardDraft({
          ...state.scoreboardDraft,
          layers: item.layers,
          sponsorAsset: item.sponsorAsset,
          sponsorText: item.sponsorText,
          sponsors: item.sponsors ?? state.scoreboardDraft.sponsors,
          designAsset: item.designAsset ?? state.scoreboardDraft.designAsset
        }, state.teamLibrary);
        await persist(['scoreboardDraft']);
        return { name: item.name };
      }
      case 'scoreboardGetTemplate': {
        return { layers: clone(SCOREBOARD_BASE_LAYERS) };
      }
      default:
        throw new Error(`Unknown command: ${name}`);
    }
  }

  return {
    init,
    getState: () => clone(state),
    getReplicant: (name) => clone(state[name]),
    setReplicant,
    rpc,
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }
  };
}
