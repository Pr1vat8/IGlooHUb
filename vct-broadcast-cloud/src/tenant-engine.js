import { createBroadcastEngine, DEFAULT_SEED_TEAMS, SCOREBOARD_BASE_LAYERS, normalizeTeam, clone } from './engine.js';
import {
  BUILTIN_GAME_PROFILES,
  DEFAULT_GAME_ID,
  mergeGameProfiles,
  normalizeGameId,
  normalizeGameProfile
} from './game-profiles.js';

const MAX_BACKUP_ASSETS_BYTES = 6 * 1024 * 1024; // 6 MB total embedded assets cap
const MAX_SINGLE_ASSET_BYTES = 2 * 1024 * 1024;  // 2 MB per asset cap
const SAFE_ASSET_RE = /^(teams|clients)\/[a-z0-9_/-]+\.(png|jpe?g|webp|woff2?|ttf|otf)$/i;

function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let bin = '';
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
  return btoa(bin);
}

function base64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function isValidAssetMagic(relPath, bytes) {
  if (!bytes || bytes.length < 4) return false;
  const ext = relPath.split('.').pop().toLowerCase();
  if (ext === 'png') return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (ext === 'jpg' || ext === 'jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (ext === 'webp') {
    return bytes.length >= 12 &&
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  }
  if (ext === 'woff') return bytes[0] === 0x77 && bytes[1] === 0x4f && bytes[2] === 0x46 && bytes[3] === 0x46;
  if (ext === 'woff2') return bytes[0] === 0x77 && bytes[1] === 0x4f && bytes[2] === 0x46 && bytes[3] === 0x32;
  if (ext === 'ttf') return (bytes[0] === 0x00 && bytes[1] === 0x01 && bytes[2] === 0x00 && bytes[3] === 0x00) ||
    (bytes[0] === 0x74 && bytes[1] === 0x72 && bytes[2] === 0x75 && bytes[3] === 0x65);
  if (ext === 'otf') return bytes[0] === 0x4f && bytes[1] === 0x54 && bytes[2] === 0x54 && bytes[3] === 0x4f;
  return false;
}

function collectReferencedAssets(gamesObj, customFonts) {
  const refs = new Set();
  const add = (p) => {
    if (typeof p === 'string' && SAFE_ASSET_RE.test(p) && !p.includes('..')) refs.add(p);
  };
  const scanDraft = (d) => {
    if (!d || typeof d !== 'object') return;
    add(d.designAsset);
    add(d.backgroundAsset);
    if (Array.isArray(d.layers)) {
      for (const l of d.layers) {
        add(l?.asset);
        add(l?.src);
      }
    }
    if (Array.isArray(d.sponsors)) {
      for (const s of d.sponsors) add(s?.logo);
    }
  };
  for (const f of customFonts || []) add(f?.asset);
  for (const g of Object.values(gamesObj || {})) {
    if (!g || typeof g !== 'object') continue;
    for (const t of g.teamLibrary || []) {
      add(t?.logo);
      for (const p of t?.players || []) add(p?.photo);
    }
    scanDraft(g.showcaseDraft);
    scanDraft(g.victoryDraft);
    scanDraft(g.scoreboardDraft);
    for (const l of g.showcaseLayouts || []) scanDraft(l?.draft);
    for (const l of g.victoryLayouts || []) scanDraft(l?.draft);
    for (const l of g.scoreboardLayouts || []) scanDraft(l?.draft);
  }
  return Array.from(refs);
}

function blankScoreboardLayers() {
  return clone(SCOREBOARD_BASE_LAYERS).map(layer => ({ ...layer, visible: false }));
}

function seedForGame(profile) {
  const teams = clone(DEFAULT_SEED_TEAMS).map(team => ({
    ...team,
    players: team.players.map((p, idx) => ({
      ...p,
      role: profile.roles?.[idx] || p.role
    }))
  }));
  const firstMap = profile.maps?.[0] || 'GAME 1';
  const sbDraft = {
    mapName: firstMap,
    stage: `${profile.shortName || 'TOURNAMENT'} PLAYOFFS`
  };
  if (profile.noDefaultOverlay) {
    sbDraft.layers = blankScoreboardLayers();
  }
  return {
    teamLibrary: teams,
    scoreboardDraft: sbDraft,
    ...(profile.noDefaultOverlay ? { blankOverlayApplied: true } : {})
  };
}

/**
 * Multi-game tenant engine: isolates teams, drafts, layouts, and live overlays per Game Profile
 * inside a single user account workspace.
 */
export function createTenantEngine(adapter = {}) {
  let activeGameId = DEFAULT_GAME_ID;
  let gameProfiles = mergeGameProfiles([]);
  let customFonts = [];
  const savedGames = new Map();
  const liveGames = new Map();
  const listeners = new Set();

  function getProfile(gameId) {
    const id = normalizeGameId(gameId || activeGameId);
    return gameProfiles.find(g => g.id === id) || gameProfiles[0] || BUILTIN_GAME_PROFILES[0];
  }

  function decorateState(gameId, rawState) {
    const profile = getProfile(gameId);
    const decorated = clone(rawState);
    for (const key of ['showcasePreview', 'showcaseProgram', 'scoreboardPreview', 'scoreboardProgram']) {
      if (decorated[key]?.scene) {
        decorated[key].scene.gameProfile = clone(profile);
      }
    }
    decorated.activeGameId = profile.id;
    decorated.tenantActiveGameId = activeGameId;
    decorated.activeGameProfile = clone(profile);
    decorated.gameProfiles = clone(gameProfiles);
    decorated.customFonts = clone(customFonts);
    return decorated;
  }

  function emit(gameId, changedKeys, rawState, switchedGlobal = false) {
    const decorated = decorateState(gameId, rawState);
    const keys = [...new Set([...changedKeys, 'activeGameId', 'activeGameProfile', 'gameProfiles'])];
    for (const fn of listeners) {
      try {
        fn({ gameId, changedKeys: keys, state: decorated, switchedGlobal });
      } catch (_) {}
    }
  }

  async function saveTenantSnapshot() {
    if (typeof adapter.saveTenantState !== 'function') return;
    const gamesObj = {};
    for (const [gid, data] of savedGames.entries()) {
      gamesObj[gid] = data;
    }
    await adapter.saveTenantState({
      activeGameId,
      gameProfiles,
      customFonts,
      games: gamesObj
    });
  }

  async function ensureGameEngine(requestedGameId) {
    const profile = getProfile(requestedGameId);
    const gid = profile.id;
    if (liveGames.has(gid)) return liveGames.get(gid);

    const engine = createBroadcastEngine({
      loadState: async () => {
        if (savedGames.has(gid)) {
          const existing = savedGames.get(gid);
          if (profile.noDefaultOverlay && !existing.blankOverlayApplied && !existing.scoreboardDraft?.designAsset) {
            const migrated = clone(existing);
            migrated.scoreboardDraft = { ...(migrated.scoreboardDraft || {}), layers: blankScoreboardLayers() };
            migrated.blankOverlayApplied = true;
            savedGames.set(gid, migrated);
            return migrated;
          }
          return existing;
        }
        return seedForGame(profile);
      },
      saveState: async (snapshot) => {
        savedGames.set(gid, profile.noDefaultOverlay ? { ...snapshot, blankOverlayApplied: true } : snapshot);
        if (Array.isArray(snapshot.customFonts) && snapshot.customFonts.length) {
          customFonts = clone(snapshot.customFonts);
        }
        await saveTenantSnapshot();
      },
      reloadTeamsFromDisk: adapter.reloadTeamsFromDisk
        ? async () => (gid === DEFAULT_GAME_ID ? adapter.reloadTeamsFromDisk() : null)
        : undefined,
      saveTeamToDisk: adapter.saveTeamToDisk
        ? async (team) => { if (gid === DEFAULT_GAME_ID) await adapter.saveTeamToDisk(team); }
        : undefined,
      putAsset: adapter.putAsset,
      deleteAssetPrefix: adapter.deleteAssetPrefix,
      listFonts: adapter.listFonts
    });

    await engine.init();
    engine.subscribe((changedKeys, rawState) => {
      emit(gid, changedKeys, rawState, false);
    });
    liveGames.set(gid, engine);
    return engine;
  }

  async function init() {
    if (typeof adapter.loadTenantState === 'function') {
      const loaded = await adapter.loadTenantState();
      if (loaded && typeof loaded === 'object') {
        if (Array.isArray(loaded.gameProfiles)) {
          const beforeJson = JSON.stringify(loaded.gameProfiles);
          gameProfiles = mergeGameProfiles(loaded.gameProfiles);
          if (JSON.stringify(gameProfiles) !== beforeJson) {
            await saveTenantSnapshot();
          }
        }
        if (loaded.activeGameId) {
          const cand = normalizeGameId(loaded.activeGameId);
          if (gameProfiles.some(g => g.id === cand)) activeGameId = cand;
        }
        if (Array.isArray(loaded.customFonts)) {
          customFonts = clone(loaded.customFonts);
        }
        if (loaded.games && typeof loaded.games === 'object') {
          for (const [gid, data] of Object.entries(loaded.games)) {
            savedGames.set(normalizeGameId(gid), data);
          }
        } else if (loaded.teamLibrary || loaded.scoreboardDraft || loaded.showcaseDraft) {
          savedGames.set(DEFAULT_GAME_ID, loaded);
        }
      }
    }
    await ensureGameEngine(activeGameId);
  }

  async function getState(requestedGameId) {
    const profile = getProfile(requestedGameId);
    const engine = await ensureGameEngine(profile.id);
    return decorateState(profile.id, engine.getState());
  }

  async function setReplicant(name, value, requestedGameId) {
    const profile = getProfile(requestedGameId);
    const engine = await ensureGameEngine(profile.id);
    return engine.setReplicant(name, value);
  }

  function mergeLayoutsByName(existing = [], incoming = []) {
    const map = new Map();
    for (const l of existing) if (l?.name) map.set(l.name.toLowerCase(), clone(l));
    for (const l of incoming) if (l?.name) map.set(l.name.toLowerCase(), clone(l));
    return Array.from(map.values());
  }

  function mergeTeamsById(existing = [], incoming = []) {
    const map = new Map();
    for (const t of existing) if (t?.id) map.set(t.id, normalizeTeam(t, t.id));
    for (const t of incoming) if (t?.id) map.set(t.id, normalizeTeam(t, t.id));
    return Array.from(map.values());
  }

  async function exportWorkspace({ includeAssets = true } = {}) {
    await ensureGameEngine(activeGameId);
    const gamesObj = {};
    const allGameIds = new Set([activeGameId, ...savedGames.keys(), ...liveGames.keys()]);
    for (const gid of allGameIds) {
      const data = liveGames.has(gid) ? liveGames.get(gid).getState() : savedGames.get(gid);
      if (!data) continue;
      gamesObj[gid] = {
        teamLibrary: clone(data.teamLibrary || []),
        showcaseDraft: clone(data.showcaseDraft || null),
        showcaseLayouts: clone(data.showcaseLayouts || []),
        victoryDraft: clone(data.victoryDraft || null),
        victoryLayouts: clone(data.victoryLayouts || []),
        scoreboardDraft: clone(data.scoreboardDraft || null),
        scoreboardLayouts: clone(data.scoreboardLayouts || [])
      };
    }

    const assets = {};
    const warnings = [];
    if (includeAssets && typeof adapter.readAsset === 'function') {
      const refs = collectReferencedAssets(gamesObj, customFonts);
      let totalBytes = 0;
      let skipped = 0;
      for (const relPath of refs) {
        const item = await adapter.readAsset(relPath);
        if (!item || !item.bytes?.length) continue;
        if (totalBytes + item.bytes.length > MAX_BACKUP_ASSETS_BYTES) {
          skipped++;
          continue;
        }
        totalBytes += item.bytes.length;
        assets[relPath] = {
          contentType: item.contentType || 'application/octet-stream',
          base64: bytesToBase64(item.bytes)
        };
      }
      if (skipped > 0) {
        warnings.push(`${skipped} asset(s) omitted because the 6 MB embedded backup limit was reached.`);
      }
    }

    return {
      format: 'igloohub-workspace-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      activeGameId,
      gameProfiles: clone(gameProfiles),
      customFonts: clone(customFonts),
      games: gamesObj,
      assets,
      warnings
    };
  }

  async function importWorkspace({ mode = 'merge', backup } = {}) {
    if (!backup || typeof backup !== 'object' || backup.format !== 'igloohub-workspace-backup') {
      throw new Error('Invalid backup file format. Expected an IglooHub workspace backup.');
    }
    if (!['merge', 'replace'].includes(mode)) {
      throw new Error('Import mode must be "merge" or "replace".');
    }

    const warnings = [];
    let assetsRestored = 0;

    // 1. Validate & restore embedded assets first
    if (backup.assets && typeof backup.assets === 'object' && typeof adapter.putAsset === 'function') {
      let totalBytes = 0;
      for (const [relPath, entry] of Object.entries(backup.assets)) {
        if (!SAFE_ASSET_RE.test(relPath) || relPath.includes('..')) {
          warnings.push(`Skipped invalid asset path: ${relPath}`);
          continue;
        }
        if (!entry || typeof entry.base64 !== 'string') continue;
        let bytes;
        try {
          bytes = base64ToBytes(entry.base64);
        } catch (_) {
          warnings.push(`Skipped corrupted asset: ${relPath}`);
          continue;
        }
        if (bytes.length > MAX_SINGLE_ASSET_BYTES) {
          warnings.push(`Skipped oversized asset (>2 MB): ${relPath}`);
          continue;
        }
        if (totalBytes + bytes.length > MAX_BACKUP_ASSETS_BYTES) {
          warnings.push(`Skipped asset over 6 MB total cap: ${relPath}`);
          continue;
        }
        if (!isValidAssetMagic(relPath, bytes)) {
          warnings.push(`Skipped asset failing file signature check: ${relPath}`);
          continue;
        }
        totalBytes += bytes.length;
        await adapter.putAsset(relPath, bytes, entry.contentType || 'application/octet-stream');
        assetsRestored++;
      }
    }

    // 2. Profiles & fonts
    const incomingProfiles = Array.isArray(backup.gameProfiles) ? backup.gameProfiles : [];
    if (mode === 'replace') {
      gameProfiles = mergeGameProfiles(incomingProfiles);
      savedGames.clear();
      liveGames.clear();
    } else {
      const merged = mergeGameProfiles([...gameProfiles, ...incomingProfiles]);
      gameProfiles = merged;
    }

    if (Array.isArray(backup.customFonts)) {
      const cleanFonts = backup.customFonts.filter(f => f && typeof f.family === 'string' && SAFE_ASSET_RE.test(f.asset || ''));
      if (mode === 'replace') {
        customFonts = clone(cleanFonts);
      } else {
        const fontMap = new Map(customFonts.map(f => [f.family, f]));
        for (const f of cleanFonts) fontMap.set(f.family, clone(f));
        customFonts = Array.from(fontMap.values());
      }
    }

    // 3. Games (teams, drafts, layouts) — validated through createBroadcastEngine normalizers
    const incomingGames = backup.games && typeof backup.games === 'object' ? backup.games : {};
    let gamesImported = 0;
    let teamsImported = 0;
    let layoutsImported = 0;

    for (const [rawGid, gData] of Object.entries(incomingGames)) {
      if (!gData || typeof gData !== 'object') continue;
      const gid = normalizeGameId(rawGid);
      if (!gameProfiles.some(g => g.id === gid)) continue;

      const existing = liveGames.has(gid) ? liveGames.get(gid).getState() : (savedGames.get(gid) || {});
      const nextSnapshot = mode === 'replace'
        ? {
            teamLibrary: Array.isArray(gData.teamLibrary) ? gData.teamLibrary.map(t => normalizeTeam(t, t?.id)) : [],
            showcaseDraft: gData.showcaseDraft || undefined,
            showcaseLayouts: Array.isArray(gData.showcaseLayouts) ? gData.showcaseLayouts : [],
            victoryDraft: gData.victoryDraft || undefined,
            victoryLayouts: Array.isArray(gData.victoryLayouts) ? gData.victoryLayouts : [],
            scoreboardDraft: gData.scoreboardDraft || undefined,
            scoreboardLayouts: Array.isArray(gData.scoreboardLayouts) ? gData.scoreboardLayouts : []
          }
        : {
            ...clone(existing),
            teamLibrary: mergeTeamsById(existing.teamLibrary, gData.teamLibrary),
            showcaseDraft: gData.showcaseDraft || existing.showcaseDraft,
            showcaseLayouts: mergeLayoutsByName(existing.showcaseLayouts, gData.showcaseLayouts),
            victoryDraft: gData.victoryDraft || existing.victoryDraft,
            victoryLayouts: mergeLayoutsByName(existing.victoryLayouts, gData.victoryLayouts),
            scoreboardDraft: gData.scoreboardDraft || existing.scoreboardDraft,
            scoreboardLayouts: mergeLayoutsByName(existing.scoreboardLayouts, gData.scoreboardLayouts)
          };

      savedGames.set(gid, nextSnapshot);
      liveGames.delete(gid);
      const engine = await ensureGameEngine(gid);
      const normalized = engine.getState();
      savedGames.set(gid, normalized);

      gamesImported++;
      teamsImported += (gData.teamLibrary || []).length;
      layoutsImported += (gData.showcaseLayouts || []).length + (gData.victoryLayouts || []).length + (gData.scoreboardLayouts || []).length;
    }

    if (backup.activeGameId) {
      const cand = normalizeGameId(backup.activeGameId);
      if (gameProfiles.some(g => g.id === cand)) activeGameId = cand;
    }

    await saveTenantSnapshot();
    const activeEngine = await ensureGameEngine(activeGameId);
    const raw = activeEngine.getState();
    emit(activeGameId, Object.keys(raw), raw, true);

    return {
      ok: true,
      mode,
      gamesImported,
      teamsImported,
      layoutsImported,
      assetsRestored,
      warnings
    };
  }

  async function rpc(name, payload = {}, requestedGameId = '') {
    if (name === 'listGameProfiles') {
      return { activeGameId, gameProfiles: clone(gameProfiles) };
    }
    if (name === 'exportWorkspace') {
      return exportWorkspace(payload || {});
    }
    if (name === 'importWorkspace') {
      return importWorkspace(payload || {});
    }
    if (name === 'setActiveGame') {
      const targetId = normalizeGameId(payload.gameId);
      if (!gameProfiles.some(g => g.id === targetId)) {
        throw new Error('Game profile not found.');
      }
      activeGameId = targetId;
      const engine = await ensureGameEngine(activeGameId);
      await saveTenantSnapshot();
      const raw = engine.getState();
      emit(activeGameId, Object.keys(raw), raw, true);
      return { activeGameId, activeGameProfile: clone(getProfile(activeGameId)) };
    }
    if (name === 'saveGameProfile') {
      const existing = gameProfiles.find(g => g.id === normalizeGameId(payload.id || payload.name));
      const normalized = normalizeGameProfile({ ...payload, id: payload.id || normalizeGameId(payload.name) }, existing || BUILTIN_GAME_PROFILES[0]);
      const idx = gameProfiles.findIndex(g => g.id === normalized.id);
      if (idx >= 0) gameProfiles[idx] = normalized;
      else gameProfiles.push(normalized);
      await saveTenantSnapshot();
      const engine = await ensureGameEngine(activeGameId);
      const raw = engine.getState();
      emit(activeGameId, ['gameProfiles', 'activeGameProfile'], raw, false);
      return { profile: clone(normalized), gameProfiles: clone(gameProfiles) };
    }
    if (name === 'deleteGameProfile') {
      const targetId = normalizeGameId(payload.gameId);
      const existing = gameProfiles.find(g => g.id === targetId);
      if (!existing) throw new Error('Game profile not found.');
      if (existing.builtin) throw new Error('Built-in game profiles can be edited, but not deleted.');
      gameProfiles = gameProfiles.filter(g => g.id !== targetId);
      savedGames.delete(targetId);
      liveGames.delete(targetId);
      if (activeGameId === targetId) activeGameId = DEFAULT_GAME_ID;
      await saveTenantSnapshot();
      const engine = await ensureGameEngine(activeGameId);
      const raw = engine.getState();
      emit(activeGameId, Object.keys(raw), raw, true);
      return { ok: true, activeGameId, gameProfiles: clone(gameProfiles) };
    }

    const profile = getProfile(requestedGameId || payload?.gameId);
    const engine = await ensureGameEngine(profile.id);
    return engine.rpc(name, payload);
  }

  return {
    init,
    getActiveGameId: () => activeGameId,
    getGameProfiles: () => clone(gameProfiles),
    getState,
    setReplicant,
    rpc,
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }
  };
}
