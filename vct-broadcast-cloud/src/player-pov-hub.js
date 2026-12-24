export const PLAYER_POV_SLOT_COUNT = 10;
const PLAYER_POV_SCHEMA_VERSION = 3;

const VALID_SIDES = new Set(['left', 'right']);
const VALID_CAPTURE_MODES = new Set(['webcam', 'screen', 'both', 'custom']);
const VALID_BUFFERS = new Set(['off', '0', '500', '1000']);
const TOKEN_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function clampNum(val, min, max, fallback = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function randomChars(len = 8) {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += TOKEN_ALPHABET[bytes[i] % TOKEN_ALPHABET.length];
  }
  return out;
}

export function generateRoomName() {
  return `igloo_cam_${randomChars(8)}`;
}

export function generateCodirectorPassword() {
  return `cd_${randomChars(8)}`;
}

export function generatePlayerStreamId(slotNum = 1) {
  return `igloo_p${slotNum}_${randomChars(8)}`;
}

function sanitizeRoomName(raw) {
  const clean = String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  return clean.length >= 3 ? clean : '';
}

function sanitizeRoomPassword(raw) {
  return String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
}

function sanitizeCodirectorPassword(raw) {
  const clean = String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  return clean.length >= 4 ? clean : '';
}

function sanitizeSceneName(raw) {
  const clean = String(raw || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  return clean || '1';
}

function sanitizeStreamId(raw) {
  return String(raw || '').trim().replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 64);
}

function sanitizeCustomQuery(raw) {
  return String(raw || '')
    .trim()
    .replace(/^[?&]+/, '')
    .replace(/[\s<>"'`]/g, '')
    .slice(0, 200);
}

export function sanitizeHttpUrl(raw) {
  const str = String(raw || '').trim().slice(0, 512);
  if (!str) return '';
  try {
    const parsed = new URL(str);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch (_) {
    return '';
  }
}

export function buildDirectorUrl(roomName, codirectorPassword = '', roomPassword = '', isCoDirector = false) {
  const room = sanitizeRoomName(roomName);
  if (!room) return '';
  const params = [`director=${encodeURIComponent(room)}`];
  const cd = sanitizeCodirectorPassword(codirectorPassword);
  if (cd) params.push(`codirector=${encodeURIComponent(cd)}`);
  if (isCoDirector) params.push('noclaim');
  const pw = sanitizeRoomPassword(roomPassword);
  if (pw) params.push(`password=${encodeURIComponent(pw)}`);
  return `https://vdo.ninja/?${params.join('&')}`;
}

export function buildSceneUrl(roomName, sceneName = '1', roomPassword = '') {
  const room = sanitizeRoomName(roomName);
  if (!room) return '';
  const scene = sanitizeSceneName(sceneName);
  const params = [`room=${encodeURIComponent(room)}`, `scene=${encodeURIComponent(scene)}`, 'cleanoutput', 'autostart'];
  const pw = sanitizeRoomPassword(roomPassword);
  if (pw) params.push(`password=${encodeURIComponent(pw)}`);
  return `https://vdo.ninja/?${params.join('&')}`;
}

export function buildRoomInviteUrl(roomName, roomPassword = '') {
  const room = sanitizeRoomName(roomName);
  if (!room) return '';
  const params = [`room=${encodeURIComponent(room)}`, 'webcam', 'quality=1', 'noaudio'];
  const pw = sanitizeRoomPassword(roomPassword);
  if (pw) params.push(`password=${encodeURIComponent(pw)}`);
  return `https://vdo.ninja/?${params.join('&')}`;
}

export function buildPlayerPushUrl(slot, roomName, roomPassword = '') {
  if (!slot || typeof slot !== 'object') return '';
  const mode = VALID_CAPTURE_MODES.has(slot.captureMode) ? slot.captureMode : 'webcam';
  if (mode === 'custom') return '';
  const streamId = sanitizeStreamId(slot.streamId);
  const room = sanitizeRoomName(roomName);
  if (!streamId || !room) return '';

  const params = [
    `push=${encodeURIComponent(streamId)}`,
    `room=${encodeURIComponent(room)}`
  ];
  const pw = sanitizeRoomPassword(roomPassword);
  if (pw) params.push(`password=${encodeURIComponent(pw)}`);
  const label = String(slot.playerName || slot.label || '').trim().slice(0, 32);
  if (label) params.push(`label=${encodeURIComponent(label)}`);

  if (mode === 'screen') {
    params.push('screenshare', 'quality=0', 'stereo=1');
  } else if (mode === 'webcam') {
    params.push('webcam', 'quality=1', 'noaudio');
  } else {
    params.push('quality=0', 'stereo=1');
  }
  return `https://vdo.ninja/?${params.join('&')}`;
}

export function buildPlayerViewUrl(slot, roomName, roomPassword = '') {
  if (!slot || typeof slot !== 'object') return '';
  const mode = VALID_CAPTURE_MODES.has(slot.captureMode) ? slot.captureMode : 'webcam';
  if (mode === 'custom') {
    return sanitizeHttpUrl(slot.customViewUrl);
  }
  const streamId = sanitizeStreamId(slot.streamId);
  const room = sanitizeRoomName(roomName);
  if (!streamId || !room) return '';

  const params = [
    `view=${encodeURIComponent(streamId)}`,
    `room=${encodeURIComponent(room)}`,
    'solo',
    'cleanoutput',
    'autostart'
  ];
  const pw = sanitizeRoomPassword(roomPassword);
  if (pw) params.push(`password=${encodeURIComponent(pw)}`);
  if (slot.vdoStereo !== false && mode !== 'webcam') params.push('stereo=1');
  const buf = String(slot.vdoBuffer ?? '0');
  if (buf !== 'off' && VALID_BUFFERS.has(buf)) {
    params.push(`buffer=${buf}`);
  }
  const extra = sanitizeCustomQuery(slot.vdoCustomQuery);
  if (extra) params.push(extra);
  return `https://vdo.ninja/?${params.join('&')}`;
}

function makeDefaultSlot(slot) {
  return {
    slot,
    side: slot <= 5 ? 'left' : 'right',
    label: `P${slot}`,
    playerName: '',
    teamAbbr: '',
    captureMode: 'webcam', // 'webcam' | 'screen' | 'both' | 'custom'
    streamId: '',
    vdoStereo: true,
    vdoBuffer: '0',
    vdoCustomQuery: '',
    customViewUrl: '',
    armed: true,
    audioGain: 100,
    audioMuted: false
  };
}

function normalizePersistedSlot(raw, slot) {
  const base = makeDefaultSlot(slot);
  if (!raw || typeof raw !== 'object') return base;
  const side = VALID_SIDES.has(raw.side) ? raw.side : base.side;
  const captureMode = VALID_CAPTURE_MODES.has(raw.captureMode) ? raw.captureMode : base.captureMode;
  const vdoBuffer = VALID_BUFFERS.has(String(raw.vdoBuffer ?? '0')) ? String(raw.vdoBuffer ?? '0') : '0';
  return {
    ...base,
    side,
    label: String(raw.label || base.label).trim().slice(0, 32) || base.label,
    playerName: String(raw.playerName || '').trim().slice(0, 32),
    teamAbbr: String(raw.teamAbbr || '').trim().toUpperCase().slice(0, 8),
    captureMode,
    streamId: sanitizeStreamId(raw.streamId),
    vdoStereo: raw.vdoStereo !== undefined ? Boolean(raw.vdoStereo) : true,
    vdoBuffer,
    vdoCustomQuery: sanitizeCustomQuery(raw.vdoCustomQuery),
    customViewUrl: sanitizeHttpUrl(raw.customViewUrl),
    armed: raw.armed !== undefined ? Boolean(raw.armed) : true,
    audioGain: Math.round(clampNum(raw.audioGain, 0, 150, 100)),
    audioMuted: Boolean(raw.audioMuted)
  };
}

/**
 * 10-slot Player POV (Cameras) — Pure VDO.Ninja Director's View + Co-Director + Scene 1 room manager.
 * Keeps a dedicated camera room separate from Mobile POV gameplay screens.
 */
export function createPlayerPovHub({ loadState, saveState } = {}) {
  const slots = Array.from({ length: PLAYER_POV_SLOT_COUNT }, (_, i) => makeDefaultSlot(i + 1));
  let roomName = '';
  let codirectorPassword = '';
  let roomPassword = '';
  let sceneName = '1';
  let activeSlot = 0; // 0 = scene/none, 1..10 = optional solo slot reference
  let activeSeq = 0;
  let cutTimestamp = 0;
  let showHud = true;
  let standbyPool = true;
  let initialized = false;

  // id -> { id, role: 'dashboard' | 'viewer', clientId: string, lastSeenAt: number, send }
  const peers = new Map();
  let primaryDirectorId = null;
  const STALE_PEER_MS = 75000;

  function ensureRoomDefaults() {
    if (!roomName) roomName = generateRoomName();
    if (!codirectorPassword) codirectorPassword = generateCodirectorPassword();
    if (!sceneName) sceneName = '1';
  }

  function pruneStalePeers() {
    const now = Date.now();
    for (const [id, p] of peers.entries()) {
      if (now - (p.lastSeenAt || now) > STALE_PEER_MS) {
        peers.delete(id);
        if (primaryDirectorId === id) primaryDirectorId = null;
      }
    }
  }

  function reconcilePrimaryDirector() {
    if (primaryDirectorId) {
      const owner = peers.get(primaryDirectorId);
      if (!owner || owner.role !== 'dashboard') primaryDirectorId = null;
    }
    if (!primaryDirectorId) {
      for (const p of peers.values()) {
        if (p.role === 'dashboard') {
          primaryDirectorId = p.id;
          break;
        }
      }
    }
  }

  function getSlot(slotNum) {
    const idx = Math.floor(Number(slotNum)) - 1;
    if (idx < 0 || idx >= PLAYER_POV_SLOT_COUNT) {
      throw new Error(`Slot must be between 1 and ${PLAYER_POV_SLOT_COUNT}.`);
    }
    return slots[idx];
  }

  function decorateSlot(s) {
    ensureRoomDefaults();
    return {
      ...s,
      resolvedPushUrl: buildPlayerPushUrl(s, roomName, roomPassword),
      resolvedViewUrl: buildPlayerViewUrl(s, roomName, roomPassword)
    };
  }

  function snapshot() {
    ensureRoomDefaults();
    let viewersConnected = 0;
    let dashboardsConnected = 0;
    for (const p of peers.values()) {
      if (p.role === 'viewer') viewersConnected++;
      else if (p.role === 'dashboard') dashboardsConnected++;
    }
    let armedStreams = 0;
    const decoratedSlots = slots.map((s) => {
      const d = decorateSlot(s);
      if (d.armed && d.resolvedViewUrl) armedStreams++;
      return d;
    });
    return {
      slotCount: PLAYER_POV_SLOT_COUNT,
      roomName,
      codirectorPassword,
      roomPassword,
      sceneName,
      directorUrl: buildDirectorUrl(roomName, codirectorPassword, roomPassword, false),
      coDirectorUrl: buildDirectorUrl(roomName, codirectorPassword, roomPassword, true),
      sceneUrl: buildSceneUrl(roomName, sceneName, roomPassword),
      roomInviteUrl: buildRoomInviteUrl(roomName, roomPassword),
      activeSlot,
      activeSeq,
      cutTimestamp,
      showHud,
      standbyPool,
      viewersConnected,
      dashboardsConnected,
      primaryDirectorId,
      armedStreams,
      slots: decoratedSlots
    };
  }

  function persistedSnapshot() {
    ensureRoomDefaults();
    return {
      schemaVersion: PLAYER_POV_SCHEMA_VERSION,
      roomName,
      codirectorPassword,
      roomPassword,
      sceneName,
      activeSlot,
      showHud,
      standbyPool,
      slots: slots.map((s) => ({
        slot: s.slot,
        side: s.side,
        label: s.label,
        playerName: s.playerName,
        teamAbbr: s.teamAbbr,
        captureMode: s.captureMode,
        streamId: s.streamId,
        vdoStereo: s.vdoStereo,
        vdoBuffer: s.vdoBuffer,
        vdoCustomQuery: s.vdoCustomQuery,
        customViewUrl: s.customViewUrl,
        armed: s.armed,
        audioGain: s.audioGain,
        audioMuted: s.audioMuted
      }))
    };
  }

  async function persist() {
    if (typeof saveState === 'function') {
      await saveState(persistedSnapshot());
    }
  }

  async function init() {
    if (initialized) return;
    initialized = true;
    let migrated = false;
    if (typeof loadState === 'function') {
      const saved = await loadState();
      if (saved && typeof saved === 'object') {
        const schemaVersion = Number(saved.schemaVersion || 1);
        const rn = sanitizeRoomName(saved.roomName);
        if (rn) roomName = rn;
        const cd = sanitizeCodirectorPassword(saved.codirectorPassword);
        if (cd) codirectorPassword = cd;
        if (saved.roomPassword !== undefined) roomPassword = sanitizeRoomPassword(saved.roomPassword);
        if (saved.sceneName !== undefined) sceneName = sanitizeSceneName(saved.sceneName);
        if (Array.isArray(saved.slots)) {
          for (let i = 0; i < PLAYER_POV_SLOT_COUNT; i++) {
            const match = saved.slots.find((s) => Number(s?.slot) === i + 1) || saved.slots[i];
            slots[i] = normalizePersistedSlot(match, i + 1);
            if (schemaVersion < 2 && slots[i].captureMode === 'screen') {
              slots[i].captureMode = 'webcam';
              migrated = true;
            }
          }
        }
        const savedActive = Math.floor(Number(saved.activeSlot) || 0);
        activeSlot = savedActive >= 0 && savedActive <= PLAYER_POV_SLOT_COUNT ? savedActive : 0;
        if (saved.showHud !== undefined) showHud = Boolean(saved.showHud);
        if (saved.standbyPool !== undefined) standbyPool = Boolean(saved.standbyPool);
        if (schemaVersion < PLAYER_POV_SCHEMA_VERSION || !saved.codirectorPassword) migrated = true;
      } else {
        migrated = true;
      }
    }
    ensureRoomDefaults();
    if (migrated) await persist();
  }

  function sendTo(peer, obj) {
    try {
      peer.send(JSON.stringify(obj));
    } catch (_) {
      peers.delete(peer.id);
    }
  }

  function broadcast(obj) {
    const raw = JSON.stringify(obj);
    for (const [id, peer] of peers.entries()) {
      try {
        peer.send(raw);
      } catch (_) {
        peers.delete(id);
      }
    }
  }

  function broadcastState() {
    broadcast({ type: 'player_pov_state', state: snapshot() });
  }

  function registerPeer(id, { role = 'dashboard', clientId = '', send }) {
    const cleanRole = role === 'viewer' ? 'viewer' : 'dashboard';
    const cleanClientId = String(clientId || '').trim().replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 48);
    pruneStalePeers();
    if (cleanClientId) {
      for (const [oldId, oldPeer] of peers.entries()) {
        if (oldPeer.role === cleanRole && oldPeer.clientId === cleanClientId) {
          peers.delete(oldId);
          if (primaryDirectorId === oldId) primaryDirectorId = id;
        }
      }
    }
    const peer = { id, role: cleanRole, clientId: cleanClientId, lastSeenAt: Date.now(), send };
    peers.set(id, peer);
    reconcilePrimaryDirector();
    sendTo(peer, { type: 'player_pov_init', peerId: id, role: cleanRole, state: snapshot() });
    broadcastState();
    return peer;
  }

  function unregisterPeer(id) {
    const peer = peers.get(id);
    if (!peer) return;
    peers.delete(id);
    if (primaryDirectorId === id) primaryDirectorId = null;
    reconcilePrimaryDirector();
    broadcastState();
  }

  async function setActive(slotNum) {
    const clean = Math.floor(Number(slotNum) || 0);
    if (clean < 0 || clean > PLAYER_POV_SLOT_COUNT) {
      throw new Error(`Active Player POV slot must be 0 (scene) or 1-${PLAYER_POV_SLOT_COUNT}.`);
    }
    activeSlot = clean;
    activeSeq += 1;
    cutTimestamp = Date.now();
    broadcast({ type: 'player_pov_cut', slot: activeSlot, seq: activeSeq, at: cutTimestamp });
    broadcastState();
    await persist();
    return { activeSlot, activeSeq, cutTimestamp };
  }

  async function updateAudio(slotNum, payload = {}) {
    const s = getSlot(slotNum);
    if (payload.audioGain !== undefined) s.audioGain = Math.round(clampNum(payload.audioGain, 0, 150, s.audioGain));
    if (payload.audioMuted !== undefined) s.audioMuted = Boolean(payload.audioMuted);
    broadcast({ type: 'player_pov_audio', slot: s.slot, audioGain: s.audioGain, audioMuted: s.audioMuted });
    broadcastState();
    await persist();
    return decorateSlot(s);
  }

  async function handleMessage(id, rawText) {
    const peer = peers.get(id);
    if (!peer) return;
    peer.lastSeenAt = Date.now();
    let msg;
    try {
      msg = JSON.parse(rawText);
    } catch (_) {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'ping') {
      sendTo(peer, { type: 'pong', at: Date.now() });
      return;
    }
    if (msg.type === 'claim_director' && peer.role === 'dashboard') {
      primaryDirectorId = id;
      broadcastState();
      return;
    }
    if (msg.type === 'release_director' && peer.role === 'dashboard') {
      if (primaryDirectorId === id) {
        primaryDirectorId = null;
        broadcastState();
      }
      return;
    }
    if (msg.type === 'player_pov_cut') {
      await setActive(msg.slot);
      return;
    }
    if (msg.type === 'player_pov_audio') {
      const slot = Math.floor(Number(msg.slot) || 0);
      if (slot >= 1 && slot <= PLAYER_POV_SLOT_COUNT) {
        await updateAudio(slot, msg);
      }
    }
  }

  async function rpc(name, payload = {}) {
    await init();
    switch (name) {
      case 'playerPovGetState':
        return snapshot();

      case 'playerPovUpdateSlot': {
        const s = getSlot(payload.slot);
        if (payload.side !== undefined && VALID_SIDES.has(payload.side)) s.side = payload.side;
        if (payload.label !== undefined) {
          const clean = String(payload.label).trim().slice(0, 32);
          s.label = clean || `P${s.slot}`;
        }
        if (payload.playerName !== undefined) s.playerName = String(payload.playerName).trim().slice(0, 32);
        if (payload.teamAbbr !== undefined) s.teamAbbr = String(payload.teamAbbr).trim().toUpperCase().slice(0, 8);
        if (payload.captureMode !== undefined && VALID_CAPTURE_MODES.has(payload.captureMode)) {
          s.captureMode = payload.captureMode;
        }
        if (payload.streamId !== undefined) s.streamId = sanitizeStreamId(payload.streamId);
        if (payload.vdoStereo !== undefined) s.vdoStereo = Boolean(payload.vdoStereo);
        if (payload.vdoBuffer !== undefined) {
          const b = String(payload.vdoBuffer);
          if (VALID_BUFFERS.has(b)) s.vdoBuffer = b;
        }
        if (payload.vdoCustomQuery !== undefined) s.vdoCustomQuery = sanitizeCustomQuery(payload.vdoCustomQuery);
        if (payload.customViewUrl !== undefined) {
          const raw = String(payload.customViewUrl || '').trim();
          if (raw && !sanitizeHttpUrl(raw)) {
            throw new Error('Custom View URL must start with https:// or http://');
          }
          s.customViewUrl = sanitizeHttpUrl(raw);
        }
        if (payload.armed !== undefined) s.armed = Boolean(payload.armed);
        broadcastState();
        await persist();
        return { slot: decorateSlot(s), state: snapshot() };
      }

      case 'playerPovGenerateSlot': {
        const s = getSlot(payload.slot);
        if (s.captureMode === 'custom') s.captureMode = 'webcam';
        s.streamId = generatePlayerStreamId(s.slot);
        s.armed = true;
        broadcastState();
        await persist();
        const decorated = decorateSlot(s);
        return {
          slot: decorated,
          streamId: s.streamId,
          resolvedPushUrl: decorated.resolvedPushUrl,
          resolvedViewUrl: decorated.resolvedViewUrl,
          state: snapshot()
        };
      }

      case 'playerPovGenerateAll': {
        ensureRoomDefaults();
        const force = Boolean(payload.force);
        let generated = 0;
        for (const s of slots) {
          if (s.captureMode === 'custom') continue;
          if (force || !s.streamId) {
            s.streamId = generatePlayerStreamId(s.slot);
            s.armed = true;
            generated++;
          }
        }
        broadcastState();
        await persist();
        return { generated, state: snapshot() };
      }

      case 'playerPovSetConfig': {
        if (payload.roomName !== undefined) {
          const raw = String(payload.roomName || '').trim();
          if (!raw) {
            roomName = generateRoomName();
          } else {
            const clean = sanitizeRoomName(raw);
            if (!clean) {
              throw new Error('Room name must be at least 3 alphanumeric characters (letters, numbers, _, -).');
            }
            roomName = clean;
          }
        }
        if (payload.codirectorPassword !== undefined) {
          const rawCd = String(payload.codirectorPassword || '').trim();
          if (!rawCd) {
            codirectorPassword = generateCodirectorPassword();
          } else {
            const cleanCd = sanitizeCodirectorPassword(rawCd);
            if (!cleanCd) {
              throw new Error('Co-director key must be at least 4 alphanumeric characters (letters, numbers, _, -).');
            }
            codirectorPassword = cleanCd;
          }
        }
        if (payload.roomPassword !== undefined) roomPassword = sanitizeRoomPassword(payload.roomPassword);
        if (payload.sceneName !== undefined) sceneName = sanitizeSceneName(payload.sceneName);
        if (payload.showHud !== undefined) showHud = Boolean(payload.showHud);
        if (payload.standbyPool !== undefined) standbyPool = Boolean(payload.standbyPool);
        broadcastState();
        await persist();
        return {
          roomName,
          codirectorPassword,
          roomPassword,
          sceneName,
          directorUrl: buildDirectorUrl(roomName, codirectorPassword, roomPassword, false),
          coDirectorUrl: buildDirectorUrl(roomName, codirectorPassword, roomPassword, true),
          sceneUrl: buildSceneUrl(roomName, sceneName, roomPassword),
          showHud,
          standbyPool,
          state: snapshot()
        };
      }

      case 'playerPovSetActive':
        return setActive(payload.slot);

      case 'playerPovSetAudio': {
        const updated = await updateAudio(payload.slot, payload);
        return { slot: updated, state: snapshot() };
      }

      case 'playerPovClearSlot': {
        const idx = getSlot(payload.slot).slot - 1;
        slots[idx] = makeDefaultSlot(idx + 1);
        if (activeSlot === idx + 1) activeSlot = 0;
        broadcastState();
        await persist();
        return { state: snapshot() };
      }

      case 'playerPovApplyRoster': {
        const leftAbbr = String(payload.leftTeamAbbr || '').trim().toUpperCase().slice(0, 8);
        const rightAbbr = String(payload.rightTeamAbbr || '').trim().toUpperCase().slice(0, 8);
        const leftPlayers = Array.isArray(payload.leftPlayers) ? payload.leftPlayers : [];
        const rightPlayers = Array.isArray(payload.rightPlayers) ? payload.rightPlayers : [];
        for (let i = 0; i < 5; i++) {
          slots[i].side = 'left';
          slots[i].teamAbbr = leftAbbr;
          slots[i].playerName = String(leftPlayers[i] || '').trim().slice(0, 32);
        }
        for (let i = 0; i < 5; i++) {
          slots[5 + i].side = 'right';
          slots[5 + i].teamAbbr = rightAbbr;
          slots[5 + i].playerName = String(rightPlayers[i] || '').trim().slice(0, 32);
        }
        broadcastState();
        await persist();
        return { state: snapshot() };
      }

      default:
        return null;
    }
  }

  return {
    init,
    getState: async () => { await init(); return snapshot(); },
    registerPeer,
    unregisterPeer,
    handleMessage,
    rpc
  };
}
