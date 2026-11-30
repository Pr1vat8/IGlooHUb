import { createBroadcastEngine, DEFAULT_SEED_TEAMS, SCOREBOARD_BASE_LAYERS, clone } from './engine.js';
import {
  BUILTIN_GAME_PROFILES,
  DEFAULT_GAME_ID,
  mergeGameProfiles,
  normalizeGameId,
  normalizeGameProfile
} from './game-profiles.js';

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
          // Seamless migration from single-game state snapshot into the default 'valorant' game profile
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

  async function rpc(name, payload = {}, requestedGameId = '') {
    if (name === 'listGameProfiles') {
      return { activeGameId, gameProfiles: clone(gameProfiles) };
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
