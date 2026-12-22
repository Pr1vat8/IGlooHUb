'use strict';
(() => {
  const stage = document.getElementById('povStage');
  const pool = document.getElementById('iframePool');
  const hud = document.getElementById('povHud');

  const params = new URLSearchParams(location.search);
  const key = params.get('key') || '';
  const pinnedSlot = Math.floor(Number(params.get('slot') || 0));
  const hudParam = params.get('hud'); // optional ?hud=0 or ?hud=1 override

  // slotNum -> { iframe: HTMLIFrameElement, url: string, loaded: boolean }
  const mounted = new Map();

  let state = null;
  let ws = null;
  let reconnectTimer = null;
  let pingTimer = null;
  let rafPending = false;

  function fitViewport() {
    const vw = window.innerWidth || 1920;
    const vh = window.innerHeight || 1080;
    if (vw === 1920 && vh === 1080) {
      stage.style.transform = 'none';
      return;
    }
    const scale = Math.min(vw / 1920, vh / 1080);
    stage.style.transformOrigin = 'top left';
    stage.style.transform = `scale(${scale})`;
  }

  window.addEventListener('resize', fitViewport);
  fitViewport();

  function unmountSlot(slotNum) {
    const entry = mounted.get(slotNum);
    if (!entry) return;
    mounted.delete(slotNum);
    try {
      entry.iframe.onload = null;
      entry.iframe.src = 'about:blank';
      entry.iframe.remove();
    } catch (_) {}
  }

  function applyVdoAudio(entry, isOnAir, slotData) {
    if (!entry || !entry.iframe || !entry.iframe.contentWindow) return;
    const shouldMute = !isOnAir || Boolean(slotData?.gameAudioMuted);
    const gainPct = Math.max(0, Math.min(150, Number(slotData?.gameAudioGain ?? 100)));
    const volFloat = Math.max(0, Math.min(1, gainPct / 100));
    try {
      const win = entry.iframe.contentWindow;
      win.postMessage({ mute: shouldMute }, '*');
      win.postMessage({ speaker: !shouldMute }, '*');
      win.postMessage({ action: 'speaker', value: !shouldMute }, '*');
      win.postMessage({ volume: shouldMute ? 0 : volFloat }, '*');
      win.postMessage({ action: 'volume', value: shouldMute ? 0 : gainPct }, '*');
    } catch (_) {}
  }

  function renderHud(activeSlotObj) {
    const allowHud = hudParam === '0' ? false : (hudParam === '1' ? true : Boolean(state?.showHud));
    if (!allowHud || !activeSlotObj) {
      hud.hidden = true;
      hud.replaceChildren();
      return;
    }

    const slotBadge = document.createElement('span');
    slotBadge.className = 'pov-hud-slot';
    slotBadge.textContent = `POV 0${activeSlotObj.slot}`;

    const meta = document.createElement('div');
    meta.className = 'pov-hud-meta';

    if (activeSlotObj.teamAbbr) {
      const teamEl = document.createElement('span');
      teamEl.className = 'pov-hud-team';
      teamEl.textContent = activeSlotObj.teamAbbr;
      meta.appendChild(teamEl);
    }

    const playerEl = document.createElement('span');
    playerEl.className = 'pov-hud-player';
    playerEl.textContent = activeSlotObj.playerName || activeSlotObj.label || `Player ${activeSlotObj.slot}`;
    meta.appendChild(playerEl);

    hud.replaceChildren(slotBadge, meta);
    hud.hidden = false;
  }

  function reconcileNow() {
    rafPending = false;
    if (!state || !Array.isArray(state.slots)) return;

    const effectiveActive = pinnedSlot >= 1 && pinnedSlot <= 8
      ? pinnedSlot
      : Math.floor(Number(state.activeSlot) || 0);
    const keepStandby = pinnedSlot >= 1 && pinnedSlot <= 8
      ? false
      : state.standbyPool !== false;

    const desiredSlots = new Set();
    for (const slot of state.slots) {
      const url = String(slot.resolvedEmbedUrl || '');
      const isTarget = slot.slot === effectiveActive;
      const shouldMount = Boolean(url) && (
        pinnedSlot >= 1 && pinnedSlot <= 8
          ? (isTarget && slot.armed !== false)
          : (keepStandby ? slot.armed !== false : isTarget)
      );

      if (!shouldMount) continue;
      desiredSlots.add(slot.slot);

      let entry = mounted.get(slot.slot);
      if (entry && entry.url !== url) {
        unmountSlot(slot.slot);
        entry = null;
      }

      if (!entry) {
        const iframe = document.createElement('iframe');
        iframe.className = 'pov-frame';
        iframe.allow = 'autoplay; fullscreen; camera; microphone; display-capture';
        iframe.setAttribute('referrerpolicy', 'no-referrer');
        const created = { iframe, url, loaded: false };
        iframe.onload = () => {
          created.loaded = true;
          const liveNow = (pinnedSlot >= 1 && pinnedSlot <= 8 ? pinnedSlot : (state?.activeSlot || 0)) === slot.slot;
          const latestSlot = state?.slots?.find(s => s.slot === slot.slot) || slot;
          applyVdoAudio(created, liveNow, latestSlot);
          setTimeout(() => applyVdoAudio(created, liveNow, latestSlot), 600);
        };
        iframe.src = url;
        pool.appendChild(iframe);
        mounted.set(slot.slot, created);
        entry = created;
      }

      entry.iframe.classList.toggle('is-onair', isTarget);
      applyVdoAudio(entry, isTarget, slot);
    }

    // Immediately free unused / disarmed iframes to keep OBS RAM minimal
    for (const existingSlot of Array.from(mounted.keys())) {
      if (!desiredSlots.has(existingSlot)) {
        unmountSlot(existingSlot);
      }
    }

    const activeObj = effectiveActive >= 1
      ? state.slots.find(s => s.slot === effectiveActive && mounted.has(effectiveActive))
      : null;
    renderHud(activeObj);
  }

  function scheduleReconcile() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(reconcileNow);
  }

  function connect() {
    clearTimeout(reconnectTimer);
    clearInterval(pingTimer);

    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const q = new URLSearchParams({ role: 'viewer' });
    if (key) q.set('key', key);
    ws = new WebSocket(`${proto}//${location.host}/api/mobile/signal?${q.toString()}`);

    ws.addEventListener('open', () => {
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify({ type: 'ping' })); } catch (_) {}
        }
      }, 25000);
    });

    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if ((msg.type === 'mobile_init' || msg.type === 'mobile_state') && msg.state) {
          state = msg.state;
          scheduleReconcile();
        } else if (msg.type === 'pov_cut' && state) {
          state.activeSlot = msg.slot;
          scheduleReconcile();
        } else if (msg.type === 'audio_update' && state) {
          const target = state.slots.find(s => s.slot === msg.slot);
          if (target) {
            if (msg.gameAudioGain !== undefined) target.gameAudioGain = msg.gameAudioGain;
            if (msg.gameAudioMuted !== undefined) target.gameAudioMuted = msg.gameAudioMuted;
            if (msg.micAudioGain !== undefined) target.micAudioGain = msg.micAudioGain;
            if (msg.micAudioMuted !== undefined) target.micAudioMuted = msg.micAudioMuted;
            scheduleReconcile();
          }
        }
      } catch (_) {}
    });

    const scheduleRetry = () => {
      clearInterval(pingTimer);
      reconnectTimer = setTimeout(connect, 2000);
    };
    ws.addEventListener('close', scheduleRetry);
    ws.addEventListener('error', () => { try { ws.close(); } catch (_) {} });
  }

  (async () => {
    try {
      const q = key ? `?key=${encodeURIComponent(key)}` : '';
      const res = await fetch(`/api/mobile/state${q}`, { cache: 'no-store' });
      if (res.ok) {
        const body = await res.json();
        if (body?.state) {
          state = body.state;
          scheduleReconcile();
        }
      }
    } catch (_) {}
    connect();
  })();
})();
