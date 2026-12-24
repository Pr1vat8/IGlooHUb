export const MOBILE_SLOT_COUNT = 8;

const VALID_TRANSPORTS = new Set(['offline', 'usb', 'lan', 'wan', 'whip', 'rtmp', 'srt', 'vdo']);
const VALID_CAPTURE_MODES = new Set(['screen', 'webcam', 'both']);
const VALID_CODECS = new Set(['h265', 'h264', 'av1', 'vp8', 'vp9']);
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

export function generateMobileRoomName() {
  return `igloo_mob_${randomChars(8)}`;
}

export function generateCodirectorPassword() {
  return `cd_${randomChars(8)}`;
}

export function generateWhipToken(slotNum = 1) {
  return `igloo_mob${slotNum}_${randomChars(8)}`;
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

function sanitizeToken(raw) {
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

export function buildMobileDirectorUrl(roomName, codirectorPassword, roomPassword = '', isCoDirector = false) {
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

export function buildMobileSceneUrl(roomName, sceneName = '1', roomPassword = '') {
  const room = sanitizeRoomName(roomName);
  if (!room) return '';
  const scene = sanitizeSceneName(sceneName);
  const params = [`room=${encodeURIComponent(room)}`, `scene=${encodeURIComponent(scene)}`, 'cleanoutput', 'autostart', 'stereo=1'];
  const pw = sanitizeRoomPassword(roomPassword);
  if (pw) params.push(`password=${encodeURIComponent(pw)}`);
  return `https://vdo.ninja/?${params.join('&')}`;
}

export function buildMobileInviteUrl(roomName, roomPassword = '') {
  const room = sanitizeRoomName(roomName);
  if (!room) return '';
  const params = [`room=${encodeURIComponent(room)}`, 'screenshare', 'quality=0', 'stereo=1'];
  const pw = sanitizeRoomPassword(roomPassword);
  if (pw) params.push(`password=${encodeURIComponent(pw)}`);
  return `https://vdo.ninja/?${params.join('&')}`;
}

export function buildSlotPushUrl(slot, roomName = '', roomPassword = '') {
  if (!slot || typeof slot !== 'object') return '';
  const token = sanitizeToken(slot.whipToken);
  const room = sanitizeRoomName(roomName);
  if (!token || !room) return '';
  const mode = VALID_CAPTURE_MODES.has(slot.captureMode) ? slot.captureMode : 'screen';
  const params = [`push=${encodeURIComponent(token)}`, `room=${encodeURIComponent(room)}`];
  const pw = sanitizeRoomPassword(roomPassword);
  if (pw) params.push(`password=${encodeURIComponent(pw)}`);
  const label = String(slot.playerName || slot.label || '').trim().slice(0, 32);
  if (label) params.push(`label=${encodeURIComponent(label)}`);
  if (mode === 'webcam') {
    params.push('webcam', 'quality=1', 'noaudio');
  } else if (mode === 'both') {
    params.push('quality=0', 'stereo=1');
  } else {
    params.push('screenshare', 'quality=0', 'stereo=1');
  }
  return `https://vdo.ninja/?${params.join('&')}`;
}

export function buildSlotEmbedUrl(slot, roomName = '', roomPassword = '') {
  if (!slot || typeof slot !== 'object') return '';
  const token = sanitizeToken(slot.whipToken);
  const room = sanitizeRoomName(roomName);
  if (!token || !room) return '';
  const params = [`view=${encodeURIComponent(token)}`, `room=${encodeURIComponent(room)}`, 'solo', 'cleanoutput', 'autostart'];
  const pw = sanitizeRoomPassword(roomPassword);
  if (pw) params.push(`password=${encodeURIComponent(pw)}`);
  if (slot.vdoStereo !== false) params.push('stereo=1');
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
    label: `POV ${slot}`,
    playerName: '',
    teamAbbr: '',
    deviceName: '',
    captureMode: 'screen', // 'screen' | 'webcam' | 'both'
    whipToken: '', // reused as VDO.Ninja stream ID for backwards compatibility
    vdoStereo: true,
    vdoBuffer: '0',
    vdoCustomQuery: '',
    customEmbedUrl: '',
    armed: true,
    connected: false,
    transport: 'offline',
    codec: 'h264',
    bitrateKbps: 0,
    fps: 0,
    rttMs: 0,
    droppedFrames: 0,
    batteryPct: null,
    tempC: null,
    gameAudioGain: 100,
    gameAudioMuted: false,
    micAudioGain: 100,
    micAudioMuted: false,
    lastSeenAt: 0
  };
}

function normalizePersistedSlot(raw, slot) {
  const base = makeDefaultSlot(slot);
  if (!raw || typeof raw !== 'object') return base;
  const captureMode = VALID_CAPTURE_MODES.has(raw.captureMode) ? raw.captureMode : base.captureMode;
  const vdoBuffer = VALID_BUFFERS.has(String(raw.vdoBuffer ?? '0')) ? String(raw.vdoBuffer ?? '0') : '0';
  return {
    ...base,
    label: String(raw.label || base.label).trim().slice(0, 32) || base.label,
    playerName: String(raw.playerName || '').trim().slice(0, 32),
    teamAbbr: String(raw.teamAbbr || '').trim().toUpperCase().slice(0, 8),
    captureMode,
    whipToken: sanitizeToken(raw.whipToken),
    vdoStereo: raw.vdoStereo !== undefined ? Boolean(raw.vdoStereo) : true,
    vdoBuffer,
    vdoCustomQuery: sanitizeCustomQuery(raw.vdoCustomQuery),
    customEmbedUrl: sanitizeHttpUrl(raw.customEmbedUrl),
    armed: raw.armed !== undefined ? Boolean(raw.armed) : true,
    gameAudioGain: Math.round(clampNum(raw.gameAudioGain, 0, 150, 100)),
    gameAudioMuted: Boolean(raw.gameAudioMuted),
    micAudioGain: Math.round(clampNum(raw.micAudioGain, 0, 150, 100)),
    micAudioMuted: Boolean(raw.micAudioMuted)
  };
}

/**
 * Mobile POV (Gameplay Screens) — Pure VDO.Ninja Director's View + Co-Director + Scene 1 room manager.
 * Keeps a dedicated gameplay room separate from Player POV cameras.
 */
export function createMobileHub({ loadState, saveState } = {}) {
  const slots = Array.from({ length: MOBILE_SLOT_COUNT }, (_, i) => makeDefaultSlot(i + 1));
  let roomName = '';
  let codirectorPassword = '';
  let roomPassword = '';
  let sceneName = '1';
  let activeSlot = 0; // 0 = scene/none, 1..8 = optional solo slot reference
  let activeSeq = 0;
  let cutTimestamp = 0;
  let showHud = true;
  let standbyPool = true;
  let initialized = false;

  // id -> { id, role: 'phone' | 'obs' | 'viewer' | 'dashboard', slot: number, clientId: string, lastSeenAt: number, send }
  const peers = new Map();
  let primaryDirectorId = null;
  const STALE_PEER_MS = 75000;

  function ensureRoomDefaults() {
    if (!roomName) roomName = generateMobileRoomName();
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
    if (idx < 0 || idx >= MOBILE_SLOT_COUNT) {
      throw new Error(`Slot must be between 1 and ${MOBILE_SLOT_COUNT}.`);
    }
    return slots[idx];
  }

  function decorateSlot(s) {
    ensureRoomDefaults();
    return {
      ...s,
      resolvedPushUrl: buildSlotPushUrl(s, roomName, roomPassword),
      resolvedEmbedUrl: buildSlotEmbedUrl(s, roomName, roomPassword)
    };
  }

  function snapshot() {
    ensureRoomDefaults();
    let obsConnected = 0;
    let viewersConnected = 0;
    let phonesConnected = 0;
    let dashboardsConnected = 0;
    let armedStreams = 0;
    for (const p of peers.values()) {
      if (p.role === 'obs') obsConnected++;
      else if (p.role === 'viewer') viewersConnected++;
      else if (p.role === 'dashboard') dashboardsConnected++;
    }
    const decoratedSlots = slots.map((s) => {
      const d = decorateSlot(s);
      if (s.connected) phonesConnected++;
      if (d.armed && d.resolvedEmbedUrl) armedStreams++;
      return d;
    });
    return {
      slotCount: MOBILE_SLOT_COUNT,
      roomName,
      codirectorPassword,
      roomPassword,
      sceneName,
      directorUrl: buildMobileDirectorUrl(roomName, codirectorPassword, roomPassword, false),
      coDirectorUrl: buildMobileDirectorUrl(roomName, codirectorPassword, roomPassword, true),
      sceneUrl: buildMobileSceneUrl(roomName, sceneName, roomPassword),
      roomInviteUrl: buildMobileInviteUrl(roomName, roomPassword),
      activeSlot,
      activeSeq,
      cutTimestamp,
      showHud,
      standbyPool,
      obsConnected,
      viewersConnected,
      dashboardsConnected,
      primaryDirectorId,
      phonesConnected,
      armedStreams,
      slots: decoratedSlots
    };
  }

  function persistedSnapshot() {
    ensureRoomDefaults();
    return {
      roomName,
      codirectorPassword,
      roomPassword,
      sceneName,
      activeSlot,
      showHud,
      standbyPool,
      slots: slots.map((s) => ({
        slot: s.slot,
        label: s.label,
        playerName: s.playerName,
        teamAbbr: s.teamAbbr,
        captureMode: s.captureMode,
        whipToken: s.whipToken,
        vdoStereo: s.vdoStereo,
        vdoBuffer: s.vdoBuffer,
        vdoCustomQuery: s.vdoCustomQuery,
        customEmbedUrl: s.customEmbedUrl,
        armed: s.armed,
        gameAudioGain: s.gameAudioGain,
        gameAudioMuted: s.gameAudioMuted,
        micAudioGain: s.micAudioGain,
        micAudioMuted: s.micAudioMuted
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
    let needsSave = false;
    if (typeof loadState === 'function') {
      const saved = await loadState();
      if (saved && typeof saved === 'object') {
        const rn = sanitizeRoomName(saved.roomName);
        if (rn) roomName = rn;
        const cd = sanitizeCodirectorPassword(saved.codirectorPassword);
        if (cd) codirectorPassword = cd;
        if (saved.roomPassword !== undefined) roomPassword = sanitizeRoomPassword(saved.roomPassword);
        if (saved.sceneName !== undefined) sceneName = sanitizeSceneName(saved.sceneName);
        if (Array.isArray(saved.slots)) {
          for (let i = 0; i < MOBILE_SLOT_COUNT; i++) {
            const match = saved.slots.find((s) => Number(s?.slot) === i + 1) || saved.slots[i];
            slots[i] = normalizePersistedSlot(match, i + 1);
          }
        }
        const savedActive = Math.floor(Number(saved.activeSlot) || 0);
        activeSlot = savedActive >= 0 && savedActive <= MOBILE_SLOT_COUNT ? savedActive : 0;
        if (saved.showHud !== undefined) showHud = Boolean(saved.showHud);
        if (saved.standbyPool !== undefined) standbyPool = Boolean(saved.standbyPool);
        if (!saved.roomName || !saved.codirectorPassword) needsSave = true;
      } else {
        needsSave = true;
      }
    }
    ensureRoomDefaults();
    if (needsSave) await persist();
  }

  function sendTo(peer, obj) {
    try {
      peer.send(JSON.stringify(obj));
    } catch (_) {
      peers.delete(peer.id);
    }
  }

  function broadcast(obj, predicate = null) {
    const raw = JSON.stringify(obj);
    for (const [id, peer] of peers.entries()) {
      if (predicate && !predicate(peer)) continue;
      try {
        peer.send(raw);
      } catch (_) {
        peers.delete(id);
      }
    }
  }

  function broadcastState() {
    broadcast({ type: 'mobile_state', state: snapshot() });
  }

  function registerPeer(id, { role = 'dashboard', slot = 0, clientId = '', send }) {
    const cleanRole = ['phone', 'obs', 'viewer', 'dashboard'].includes(role) ? role : 'dashboard';
    const cleanSlot = cleanRole === 'phone' ? Math.floor(Number(slot) || 0) : 0;
    const cleanClientId = String(clientId || '').trim().replace(/[^a-zA-Z0-9_.-]/g, '').slice(0, 48);
    if (cleanRole === 'phone' && (cleanSlot < 1 || cleanSlot > MOBILE_SLOT_COUNT)) {
      throw new Error(`Phone socket requires a valid slot (1-${MOBILE_SLOT_COUNT}).`);
    }

    pruneStalePeers();

    if (cleanClientId) {
      for (const [oldId, oldPeer] of peers.entries()) {
        if (oldPeer.role === cleanRole && oldPeer.clientId === cleanClientId) {
          peers.delete(oldId);
          if (primaryDirectorId === oldId) primaryDirectorId = id;
        }
      }
    }

    const peer = { id, role: cleanRole, slot: cleanSlot, clientId: cleanClientId, lastSeenAt: Date.now(), send };
    peers.set(id, peer);

    if (cleanRole === 'phone') {
      const s = slots[cleanSlot - 1];
      s.connected = true;
      if (s.transport === 'offline') s.transport = 'wan';
      s.lastSeenAt = Date.now();
    }

    reconcilePrimaryDirector();
    sendTo(peer, { type: 'mobile_init', peerId: id, role: cleanRole, slot: cleanSlot, state: snapshot() });
    broadcastState();
    return peer;
  }

  function unregisterPeer(id) {
    const peer = peers.get(id);
    if (!peer) return;
    peers.delete(id);
    if (primaryDirectorId === id) primaryDirectorId = null;
    if (peer.role === 'phone' && peer.slot >= 1 && peer.slot <= MOBILE_SLOT_COUNT) {
      const stillConnected = Array.from(peers.values()).some((p) => p.role === 'phone' && p.slot === peer.slot);
      if (!stillConnected) {
        const s = slots[peer.slot - 1];
        s.connected = false;
        s.transport = 'offline';
        s.bitrateKbps = 0;
        s.fps = 0;
      }
    }
    reconcilePrimaryDirector();
    broadcastState();
  }

  function applyTelemetry(slotNum, data = {}) {
    const s = getSlot(slotNum);
    s.connected = data.connected !== undefined ? Boolean(data.connected) : true;
    if (typeof data.transport === 'string' && VALID_TRANSPORTS.has(data.transport.toLowerCase())) {
      s.transport = data.transport.toLowerCase();
    } else if (s.connected && s.transport === 'offline') {
      s.transport = 'lan';
    }
    if (typeof data.codec === 'string' && VALID_CODECS.has(data.codec.toLowerCase())) {
      s.codec = data.codec.toLowerCase();
    }
    if (data.deviceName !== undefined) s.deviceName = String(data.deviceName || '').trim().slice(0, 40);
    if (data.bitrateKbps !== undefined) s.bitrateKbps = Math.round(clampNum(data.bitrateKbps, 0, 200000, s.bitrateKbps));
    if (data.fps !== undefined) s.fps = Math.round(clampNum(data.fps, 0, 240, s.fps) * 10) / 10;
    if (data.rttMs !== undefined) s.rttMs = Math.round(clampNum(data.rttMs, 0, 10000, s.rttMs));
    if (data.droppedFrames !== undefined) s.droppedFrames = Math.round(clampNum(data.droppedFrames, 0, 10000000, s.droppedFrames));
    if (data.batteryPct !== undefined && data.batteryPct !== null) s.batteryPct = Math.round(clampNum(data.batteryPct, 0, 100, 0));
    if (data.tempC !== undefined && data.tempC !== null) s.tempC = Math.round(clampNum(data.tempC, 0, 100, 0) * 10) / 10;
    s.lastSeenAt = Date.now();
    const decorated = decorateSlot(s);
    broadcast({ type: 'slot_telemetry', slot: s.slot, data: decorated });
    return decorated;
  }

  async function setActivePov(slotNum) {
    const clean = Math.floor(Number(slotNum) || 0);
    if (clean < 0 || clean > MOBILE_SLOT_COUNT) {
      throw new Error(`Active POV slot must be 0 (scene) or 1-${MOBILE_SLOT_COUNT}.`);
    }
    activeSlot = clean;
    activeSeq += 1;
    cutTimestamp = Date.now();
    broadcast({ type: 'pov_cut', slot: activeSlot, seq: activeSeq, at: cutTimestamp });
    broadcastState();
    await persist();
    return { activeSlot, activeSeq, cutTimestamp };
  }

  function requestKeyframe(slotNum) {
    const s = getSlot(slotNum);
    const msg = { type: 'keyframe_request', slot: s.slot, at: Date.now() };
    broadcast(msg, (p) => (p.role === 'phone' && p.slot === s.slot) || p.role === 'obs' || p.role === 'viewer');
    return { ok: true, slot: s.slot };
  }

  async function updateAudio(slotNum, payload = {}) {
    const s = getSlot(slotNum);
    if (payload.gameAudioGain !== undefined) s.gameAudioGain = Math.round(clampNum(payload.gameAudioGain, 0, 150, s.gameAudioGain));
    if (payload.gameAudioMuted !== undefined) s.gameAudioMuted = Boolean(payload.gameAudioMuted);
    if (payload.micAudioGain !== undefined) s.micAudioGain = Math.round(clampNum(payload.micAudioGain, 0, 150, s.micAudioGain));
    if (payload.micAudioMuted !== undefined) s.micAudioMuted = Boolean(payload.micAudioMuted);
    broadcast({
      type: 'audio_update',
      slot: s.slot,
      gameAudioGain: s.gameAudioGain,
      gameAudioMuted: s.gameAudioMuted,
      micAudioGain: s.micAudioGain,
      micAudioMuted: s.micAudioMuted
    });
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

    if (msg.type === 'offer' || msg.type === 'answer' || msg.type === 'ice') {
      const slot = peer.role === 'phone' ? peer.slot : Math.floor(Number(msg.slot) || 0);
      if (slot < 1 || slot > MOBILE_SLOT_COUNT) return;
      const envelope = { type: msg.type, slot, from: peer.role, sdp: msg.sdp, candidate: msg.candidate };
      if (peer.role === 'phone') {
        broadcast(envelope, (p) => p.role === 'obs');
      } else if (peer.role === 'obs') {
        broadcast(envelope, (p) => p.role === 'phone' && p.slot === slot);
      }
      return;
    }

    if (msg.type === 'telemetry') {
      const slot = peer.role === 'phone' ? peer.slot : Math.floor(Number(msg.slot) || 0);
      if (slot >= 1 && slot <= MOBILE_SLOT_COUNT) {
        applyTelemetry(slot, msg.data || msg);
      }
      return;
    }

    if (msg.type === 'pov_cut' && peer.role !== 'phone') {
      await setActivePov(msg.slot);
      return;
    }

    if (msg.type === 'keyframe_request' && peer.role !== 'phone') {
      const slot = Math.floor(Number(msg.slot) || 0);
      if (slot >= 1 && slot <= MOBILE_SLOT_COUNT) requestKeyframe(slot);
      return;
    }

    if (msg.type === 'audio_update' && peer.role !== 'phone') {
      const slot = Math.floor(Number(msg.slot) || 0);
      if (slot >= 1 && slot <= MOBILE_SLOT_COUNT) await updateAudio(slot, msg);
    }
  }

  async function rpc(name, payload = {}) {
    await init();
    switch (name) {
      case 'mobileGetState':
        return snapshot();

      case 'mobileUpdateSlot': {
        const s = getSlot(payload.slot);
        if (payload.label !== undefined) {
          const clean = String(payload.label).trim().slice(0, 32);
          s.label = clean || `POV ${s.slot}`;
        }
        if (payload.playerName !== undefined) s.playerName = String(payload.playerName).trim().slice(0, 32);
        if (payload.teamAbbr !== undefined) s.teamAbbr = String(payload.teamAbbr).trim().toUpperCase().slice(0, 8);
        if (payload.captureMode !== undefined && VALID_CAPTURE_MODES.has(payload.captureMode)) {
          s.captureMode = payload.captureMode;
        }
        if (payload.whipToken !== undefined) s.whipToken = sanitizeToken(payload.whipToken);
        if (payload.vdoStereo !== undefined) s.vdoStereo = Boolean(payload.vdoStereo);
        if (payload.vdoBuffer !== undefined) {
          const b = String(payload.vdoBuffer);
          if (VALID_BUFFERS.has(b)) s.vdoBuffer = b;
        }
        if (payload.vdoCustomQuery !== undefined) s.vdoCustomQuery = sanitizeCustomQuery(payload.vdoCustomQuery);
        if (payload.customEmbedUrl !== undefined) {
          const raw = String(payload.customEmbedUrl || '').trim();
          if (raw && !sanitizeHttpUrl(raw)) {
            throw new Error('Custom URL must start with https:// or http://');
          }
          s.customEmbedUrl = sanitizeHttpUrl(raw);
        }
        if (payload.armed !== undefined) s.armed = Boolean(payload.armed);
        broadcastState();
        await persist();
        return { slot: decorateSlot(s), state: snapshot() };
      }

      case 'mobileGenerateToken': {
        const s = getSlot(payload.slot);
        s.whipToken = generateWhipToken(s.slot);
        s.armed = true;
        broadcastState();
        await persist();
        const decorated = decorateSlot(s);
        return {
          slot: decorated,
          token: s.whipToken,
          resolvedPushUrl: decorated.resolvedPushUrl,
          resolvedEmbedUrl: decorated.resolvedEmbedUrl,
          state: snapshot()
        };
      }

      case 'mobileGenerateAll': {
        ensureRoomDefaults();
        const force = Boolean(payload.force);
        let generated = 0;
        for (const s of slots) {
          if (force || !s.whipToken) {
            s.whipToken = generateWhipToken(s.slot);
            s.armed = true;
            generated++;
          }
        }
        broadcastState();
        await persist();
        return { generated, state: snapshot() };
      }

      case 'mobileSetConfig': {
        if (payload.roomName !== undefined) {
          const raw = String(payload.roomName || '').trim();
          if (!raw) {
            roomName = generateMobileRoomName();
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
        if (payload.roomPassword !== undefined) {
          roomPassword = sanitizeRoomPassword(payload.roomPassword);
        }
        if (payload.sceneName !== undefined) {
          sceneName = sanitizeSceneName(payload.sceneName);
        }
        if (payload.showHud !== undefined) showHud = Boolean(payload.showHud);
        if (payload.standbyPool !== undefined) standbyPool = Boolean(payload.standbyPool);
        broadcastState();
        await persist();
        return {
          roomName,
          codirectorPassword,
          roomPassword,
          sceneName,
          showHud,
          standbyPool,
          state: snapshot()
        };
      }

      case 'mobileSetActivePov':
        return setActivePov(payload.slot);

      case 'mobileSetAudio': {
        const updated = await updateAudio(payload.slot, payload);
        return { slot: updated, state: snapshot() };
      }

      case 'mobileUpdateTelemetry': {
        const updated = applyTelemetry(payload.slot, payload);
        return { slot: updated };
      }

      case 'mobileRequestKeyframe':
        return requestKeyframe(payload.slot);

      case 'mobileClearSlot': {
        const idx = getSlot(payload.slot).slot - 1;
        slots[idx] = makeDefaultSlot(idx + 1);
        if (activeSlot === idx + 1) activeSlot = 0;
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
