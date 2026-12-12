export const MOBILE_SLOT_COUNT = 8;

const VALID_TRANSPORTS = new Set(['offline', 'usb', 'lan', 'wan']);
const VALID_CODECS = new Set(['h265', 'h264', 'av1']);

function clampNum(val, min, max, fallback = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function makeDefaultSlot(slot) {
  return {
    slot,
    label: `POV ${slot}`,
    playerName: '',
    teamAbbr: '',
    deviceName: '',
    connected: false,
    transport: 'offline',
    codec: 'h265',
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
  return {
    ...base,
    label: String(raw.label || base.label).trim().slice(0, 32) || base.label,
    playerName: String(raw.playerName || '').trim().slice(0, 32),
    teamAbbr: String(raw.teamAbbr || '').trim().toUpperCase().slice(0, 8),
    gameAudioGain: Math.round(clampNum(raw.gameAudioGain, 0, 150, 100)),
    gameAudioMuted: Boolean(raw.gameAudioMuted),
    micAudioGain: Math.round(clampNum(raw.micAudioGain, 0, 150, 100)),
    micAudioMuted: Boolean(raw.micAudioMuted)
  };
}

/**
 * 8-slot Mobile POV state manager & WebRTC P2P signaling router.
 * Works identically inside Cloudflare Durable Objects and the local Node.js server.
 */
export function createMobileHub({ loadState, saveState } = {}) {
  const slots = Array.from({ length: MOBILE_SLOT_COUNT }, (_, i) => makeDefaultSlot(i + 1));
  let activeSlot = 0; // 0 = none, 1..8 = active POV slot
  let activeSeq = 0;
  let cutTimestamp = 0;
  let initialized = false;

  // id -> { id, role: 'phone' | 'obs' | 'dashboard', slot: number, send: (str) => void }
  const peers = new Map();

  function getSlot(slotNum) {
    const idx = Math.floor(Number(slotNum)) - 1;
    if (idx < 0 || idx >= MOBILE_SLOT_COUNT) {
      throw new Error(`Slot must be between 1 and ${MOBILE_SLOT_COUNT}.`);
    }
    return slots[idx];
  }

  function snapshot() {
    let obsConnected = 0;
    let phonesConnected = 0;
    for (const p of peers.values()) {
      if (p.role === 'obs') obsConnected++;
    }
    for (const s of slots) {
      if (s.connected) phonesConnected++;
    }
    return {
      slotCount: MOBILE_SLOT_COUNT,
      activeSlot,
      activeSeq,
      cutTimestamp,
      obsConnected,
      phonesConnected,
      slots: slots.map(s => ({ ...s }))
    };
  }

  function persistedSnapshot() {
    return {
      activeSlot,
      slots: slots.map(s => ({
        slot: s.slot,
        label: s.label,
        playerName: s.playerName,
        teamAbbr: s.teamAbbr,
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
    if (typeof loadState === 'function') {
      const saved = await loadState();
      if (saved && typeof saved === 'object') {
        if (Array.isArray(saved.slots)) {
          for (let i = 0; i < MOBILE_SLOT_COUNT; i++) {
            const match = saved.slots.find(s => Number(s?.slot) === i + 1) || saved.slots[i];
            slots[i] = normalizePersistedSlot(match, i + 1);
          }
        }
        const savedActive = Math.floor(Number(saved.activeSlot) || 0);
        activeSlot = savedActive >= 0 && savedActive <= MOBILE_SLOT_COUNT ? savedActive : 0;
      }
    }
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

  function registerPeer(id, { role = 'dashboard', slot = 0, send }) {
    const cleanRole = ['phone', 'obs', 'dashboard'].includes(role) ? role : 'dashboard';
    const cleanSlot = cleanRole === 'phone' ? Math.floor(Number(slot) || 0) : 0;
    if (cleanRole === 'phone' && (cleanSlot < 1 || cleanSlot > MOBILE_SLOT_COUNT)) {
      throw new Error(`Phone socket requires a valid slot (1-${MOBILE_SLOT_COUNT}).`);
    }
    const peer = { id, role: cleanRole, slot: cleanSlot, send };
    peers.set(id, peer);

    if (cleanRole === 'phone') {
      const s = slots[cleanSlot - 1];
      s.connected = true;
      if (s.transport === 'offline') s.transport = 'wan';
      s.lastSeenAt = Date.now();
    }

    sendTo(peer, { type: 'mobile_init', role: cleanRole, slot: cleanSlot, state: snapshot() });
    if (cleanRole === 'phone' || cleanRole === 'obs') {
      broadcastState();
    }
    return peer;
  }

  function unregisterPeer(id) {
    const peer = peers.get(id);
    if (!peer) return;
    peers.delete(id);
    if (peer.role === 'phone' && peer.slot >= 1 && peer.slot <= MOBILE_SLOT_COUNT) {
      // Only mark offline if no other socket holds the same slot (e.g. seamless USB/LAN/WAN failover)
      const stillConnected = Array.from(peers.values()).some(p => p.role === 'phone' && p.slot === peer.slot);
      if (!stillConnected) {
        const s = slots[peer.slot - 1];
        s.connected = false;
        s.transport = 'offline';
        s.bitrateKbps = 0;
        s.fps = 0;
      }
    }
    if (peer.role === 'phone' || peer.role === 'obs') {
      broadcastState();
    }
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
    broadcast({ type: 'slot_telemetry', slot: s.slot, data: { ...s } });
    return { ...s };
  }

  async function setActivePov(slotNum) {
    const clean = Math.floor(Number(slotNum) || 0);
    if (clean < 0 || clean > MOBILE_SLOT_COUNT) {
      throw new Error(`Active POV slot must be 0 (off) or 1-${MOBILE_SLOT_COUNT}.`);
    }
    activeSlot = clean;
    activeSeq += 1;
    cutTimestamp = Date.now();
    const cutEvent = { type: 'pov_cut', slot: activeSlot, seq: activeSeq, at: cutTimestamp };
    broadcast(cutEvent);
    broadcastState();
    await persist();
    return { activeSlot, activeSeq, cutTimestamp };
  }

  function requestKeyframe(slotNum) {
    const s = getSlot(slotNum);
    const msg = { type: 'keyframe_request', slot: s.slot, at: Date.now() };
    broadcast(msg, p => (p.role === 'phone' && p.slot === s.slot) || p.role === 'obs');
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
    return { ...s };
  }

  async function handleMessage(id, rawText) {
    const peer = peers.get(id);
    if (!peer) return;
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

    // WebRTC P2P Signaling Relay (SDP Offer / Answer / ICE Candidate)
    if (msg.type === 'offer' || msg.type === 'answer' || msg.type === 'ice') {
      const slot = peer.role === 'phone' ? peer.slot : Math.floor(Number(msg.slot) || 0);
      if (slot < 1 || slot > MOBILE_SLOT_COUNT) return;
      const envelope = {
        type: msg.type,
        slot,
        from: peer.role,
        sdp: msg.sdp,
        candidate: msg.candidate
      };
      if (peer.role === 'phone') {
        broadcast(envelope, p => p.role === 'obs');
      } else if (peer.role === 'obs') {
        broadcast(envelope, p => p.role === 'phone' && p.slot === slot);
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
        broadcastState();
        await persist();
        return { slot: { ...s }, state: snapshot() };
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
        return null; // Not a mobile RPC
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
