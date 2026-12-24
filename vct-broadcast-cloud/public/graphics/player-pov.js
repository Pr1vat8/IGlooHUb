'use strict';
(() => {
  const SLOT_COUNT = 10;
  const params = new URLSearchParams(location.search);
  const mobileKey = params.get('key') || '';
  const pinnedSlot = (() => {
    const n = Math.floor(Number(params.get('slot')) || 0);
    return n >= 1 && n <= SLOT_COUNT ? n : 0;
  })();
  const hudOverride = params.has('hud') ? params.get('hud') !== '0' : null;
  const poolOverride = params.has('pool') ? params.get('pool') !== '0' : null;

  const iframePool = document.getElementById('iframePool');
  const povHud = document.getElementById('povHud');

  // slot -> { iframe, url }
  const pool = new Map();
  let state = null;
  let ws = null;
  let pingTimer = null;
  let reconnectTimer = null;

  function safeHttpUrl(raw) {
    const str = String(raw || '').trim();
    if (!str) return '';
    try {
      const u = new URL(str);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
      return u.toString();
    } catch (_) {
      return '';
    }
  }

  function destroyFrame(slotNum) {
    const entry = pool.get(slotNum);
    if (!entry) return;
    entry.iframe.onload = null;
    entry.iframe.src = 'about:blank';
    entry.iframe.remove();
    pool.delete(slotNum);
  }

  function sendAudio(entry, muted, gainPct = 100) {
    if (!entry?.iframe?.contentWindow) return;
    try {
      const vol = muted ? 0 : Math.max(0, Math.min(1.5, Number(gainPct || 0) / 100));
      entry.iframe.contentWindow.postMessage({ mute: Boolean(muted) }, '*');
      entry.iframe.contentWindow.postMessage({ volume: vol }, '*');
    } catch (_) {}
  }

  function createFrame(slotNum, url) {
    const iframe = document.createElement('iframe');
    iframe.className = 'pov-frame';
    iframe.allow = 'autoplay; fullscreen; encrypted-media';
    iframe.referrerPolicy = 'no-referrer';
    iframe.dataset.slot = String(slotNum);
    iframe.src = url;
    const entry = { iframe, url };
    iframe.addEventListener('load', () => {
      if (!state) return;
      const targetSlot = pinnedSlot || state.activeSlot;
      const slot = state.slots[slotNum - 1];
      if (!slot) return;
      const onAir = slotNum === targetSlot;
      sendAudio(entry, !onAir || Boolean(slot.audioMuted), slot.audioGain);
    });
    iframePool.appendChild(iframe);
    pool.set(slotNum, entry);
    return entry;
  }

  function renderHud(targetSlot) {
    const showHud = hudOverride !== null ? hudOverride : (state?.showHud !== false);
    if (!showHud || !targetSlot || !state) {
      povHud.hidden = true;
      return;
    }
    const slot = state.slots[targetSlot - 1];
    if (!slot) {
      povHud.hidden = true;
      return;
    }
    povHud.classList.toggle('side-left', slot.side === 'left');
    povHud.innerHTML = '';

    const slotBadge = document.createElement('span');
    slotBadge.className = 'pov-hud-slot';
    slotBadge.textContent = `P${String(slot.slot).padStart(2, '0')}`;

    const meta = document.createElement('div');
    meta.className = 'pov-hud-meta';
    if (slot.teamAbbr) {
      const teamEl = document.createElement('span');
      teamEl.className = 'pov-hud-team';
      teamEl.textContent = slot.teamAbbr;
      meta.appendChild(teamEl);
    }
    const playerEl = document.createElement('span');
    playerEl.className = 'pov-hud-player';
    playerEl.textContent = slot.playerName || slot.label || `P${slot.slot}`;
    meta.appendChild(playerEl);

    povHud.append(slotBadge, meta);
    povHud.hidden = false;
  }

  function syncOverlay() {
    if (!state || !Array.isArray(state.slots)) return;
    const targetSlot = pinnedSlot || Number(state.activeSlot || 0);
    const warmPool = !pinnedSlot && (poolOverride !== null ? poolOverride : state.standbyPool !== false);

    for (let i = 1; i <= SLOT_COUNT; i++) {
      const slot = state.slots[i - 1];
      const url = safeHttpUrl(slot?.resolvedViewUrl);
      const isOnAir = i === targetSlot;
      const shouldMount = Boolean(url) && (pinnedSlot ? i === pinnedSlot : (isOnAir || (warmPool && Boolean(slot.armed))));

      const existing = pool.get(i);
      if (!shouldMount) {
        if (existing) destroyFrame(i);
        continue;
      }
      if (existing && existing.url !== url) {
        destroyFrame(i);
      }
      const entry = pool.get(i) || createFrame(i, url);
      entry.iframe.classList.toggle('is-onair', isOnAir);
      sendAudio(entry, !isOnAir || Boolean(slot.audioMuted), slot.audioGain);
    }

    renderHud(targetSlot);
  }

  function buildWsUrl() {
    const q = new URLSearchParams({ role: 'viewer' });
    if (mobileKey) q.set('key', mobileKey);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${location.host}/api/player-pov/signal?${q.toString()}`;
  }

  async function fetchInitial() {
    try {
      const q = mobileKey ? `?key=${encodeURIComponent(mobileKey)}` : '';
      const res = await fetch(`/api/player-pov/state${q}`, { cache: 'no-store' });
      if (!res.ok) return;
      const body = await res.json();
      if (body?.state) {
        state = body.state;
        syncOverlay();
      }
    } catch (_) {}
  }

  function connect() {
    clearTimeout(reconnectTimer);
    clearInterval(pingTimer);
    try {
      ws = new WebSocket(buildWsUrl());
    } catch (_) {
      reconnectTimer = setTimeout(connect, 2200);
      return;
    }

    ws.addEventListener('open', () => {
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify({ type: 'ping' })); } catch (_) {}
        }
      }, 25000);
    });

    ws.addEventListener('message', (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch (_) { return; }
      if ((msg.type === 'player_pov_init' || msg.type === 'player_pov_state') && msg.state) {
        state = msg.state;
        syncOverlay();
      } else if (msg.type === 'player_pov_cut' && state) {
        state.activeSlot = Number(msg.slot) || 0;
        syncOverlay();
      } else if (msg.type === 'player_pov_audio' && state && msg.slot >= 1 && msg.slot <= SLOT_COUNT) {
        const s = state.slots[msg.slot - 1];
        if (s) {
          if (msg.audioGain !== undefined) s.audioGain = msg.audioGain;
          if (msg.audioMuted !== undefined) s.audioMuted = msg.audioMuted;
          syncOverlay();
        }
      }
    });

    const schedule = () => {
      clearInterval(pingTimer);
      reconnectTimer = setTimeout(connect, 2200);
    };
    ws.addEventListener('close', schedule);
    ws.addEventListener('error', () => { try { ws.close(); } catch (_) {} });
  }

  window.addEventListener('beforeunload', () => {
    clearInterval(pingTimer);
    clearTimeout(reconnectTimer);
    for (const slotNum of Array.from(pool.keys())) destroyFrame(slotNum);
    try { if (ws) ws.close(); } catch (_) {}
  });

  fetchInitial();
  connect();
})();
