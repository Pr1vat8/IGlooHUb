'use strict';
(() => {
  const povGrid = document.getElementById('povGrid');
  const programBar = document.getElementById('programBar');
  const programBadge = document.getElementById('programBadge');
  const programLabel = document.getElementById('programLabel');
  const phonesBadge = document.getElementById('phonesBadge');
  const obsBadge = document.getElementById('obsBadge');
  const signalStatus = document.getElementById('signalStatus');
  const pairModal = document.getElementById('pairModal');

  let state = null;
  let mobileKey = '';
  let ws = null;
  let reconnectTimer = null;
  let pingTimer = null;
  let audioDebounce = new Map();

  async function apiRpc(name, payload = {}) {
    const res = await fetch('/api/rpc', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, payload })
    });
    if (res.status === 401) {
      if (window.top) window.top.location.href = '/login.html';
      else location.href = '/login.html';
      throw new Error('Session expired.');
    }
    const data = await res.json().catch(() => ({ ok: false, error: 'Network error' }));
    if (!res.ok || data.ok === false) throw new Error(data.error || 'Request failed');
    return data.result;
  }

  function formatBitrate(kbps) {
    if (!kbps) return '—';
    return kbps >= 1000 ? `${(kbps / 1000).toFixed(1)} Mbps` : `${kbps} kbps`;
  }

  function transportLabel(t) {
    if (t === 'usb') return 'USB';
    if (t === 'lan') return '5GHz LAN';
    if (t === 'wan') return 'WAN P2P';
    return 'OFFLINE';
  }

  function openPairModal(slot) {
    const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const baseWs = `${wsProto}//${location.host}/api/mobile/signal`;
    const keyPart = mobileKey ? `&key=${encodeURIComponent(mobileKey)}` : '';
    const phoneWs = `${baseWs}?role=phone&slot=${slot.slot}${keyPart}`;
    const obsWs = `${baseWs}?role=obs${keyPart}`;
    const androidUri = `igloohub://pair?signal=${encodeURIComponent(phoneWs)}&slot=${slot.slot}&codec=h265`;

    document.getElementById('pairModalTitle').textContent = `Pair Slot 0${slot.slot} (${slot.playerName || slot.label})`;
    document.getElementById('androidUriBox').textContent = androidUri;
    document.getElementById('obsWsBox').textContent = obsWs;
    pairModal.hidden = false;
  }

  function renderProgramBar() {
    if (!state) return;
    const active = state.activeSlot ? state.slots.find(s => s.slot === state.activeSlot) : null;
    programBar.classList.toggle('has-live', Boolean(active));
    programBadge.classList.toggle('active', Boolean(active));
    programBadge.textContent = active ? `ON AIR · POV ${active.slot}` : 'OFF AIR';
    programLabel.textContent = active
      ? `${active.playerName || active.label}${active.teamAbbr ? ` (${active.teamAbbr})` : ''} · ${transportLabel(active.transport)}`
      : 'Select a phone slot below or press keys 1–8 to cut live.';

    phonesBadge.textContent = `${state.phonesConnected || 0} / ${state.slotCount || 8} Phones`;
    phonesBadge.className = 'ig-badge ' + ((state.phonesConnected || 0) > 0 ? 'ig-badge-ok' : '');
    obsBadge.textContent = state.obsConnected > 0 ? `OBS Plugin: Connected (${state.obsConnected})` : 'OBS Plugin: Waiting';
    obsBadge.className = 'ig-badge ' + (state.obsConnected > 0 ? 'ig-badge-ok' : 'ig-badge-warn');
  }

  function buildAudioRow(slot, kind, labelText, mutedKey, gainKey) {
    const row = document.createElement('div');
    row.className = 'audio-row';

    const lbl = document.createElement('span');
    lbl.className = 'audio-label';
    lbl.textContent = labelText;

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = 'audio-mute' + (slot[mutedKey] ? ' is-muted' : '');
    muteBtn.textContent = slot[mutedKey] ? 'Muted' : 'On';
    muteBtn.addEventListener('click', async () => {
      try {
        await apiRpc('mobileSetAudio', { slot: slot.slot, [mutedKey]: !slot[mutedKey] });
      } catch (err) {
        window.iglooUI.toast(err.message, 'error');
      }
    });

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '150';
    slider.value = String(slot[gainKey] ?? 100);
    slider.className = 'audio-slider';
    slider.setAttribute('aria-label', `${labelText} gain for slot ${slot.slot}`);

    const pct = document.createElement('span');
    pct.className = 'audio-pct';
    pct.textContent = `${slot[gainKey] ?? 100}%`;

    slider.addEventListener('input', () => {
      pct.textContent = `${slider.value}%`;
      const dKey = `${slot.slot}:${kind}`;
      clearTimeout(audioDebounce.get(dKey));
      audioDebounce.set(dKey, setTimeout(() => {
        apiRpc('mobileSetAudio', { slot: slot.slot, [gainKey]: Number(slider.value) })
          .catch(err => window.iglooUI.toast(err.message, 'error'));
      }, 120));
    });

    row.append(lbl, muteBtn, slider, pct);
    return row;
  }

  function renderGrid() {
    if (!state) return;
    renderProgramBar();

    // Preserve focus if user is currently typing in an identity input
    const activeEl = document.activeElement;
    const focusedKey = activeEl?.dataset?.focusKey || '';

    povGrid.replaceChildren(...state.slots.map(slot => {
      const isLive = state.activeSlot === slot.slot;
      const card = document.createElement('article');
      card.className = 'pov-card' + (slot.connected ? ' is-online' : '') + (isLive ? ' is-active' : '');

      // Header
      const head = document.createElement('div');
      head.className = 'pov-card-head';

      const idWrap = document.createElement('div');
      idWrap.className = 'pov-slot-id';
      const num = document.createElement('span');
      num.className = 'pov-num';
      num.textContent = `0${slot.slot}`;
      const title = document.createElement('strong');
      title.textContent = slot.playerName || slot.label;
      idWrap.append(num, title);

      const badges = document.createElement('div');
      badges.className = 'pov-badges';
      if (isLive) {
        const livePill = document.createElement('span');
        livePill.className = 'onair active';
        livePill.textContent = 'ON AIR';
        badges.appendChild(livePill);
      }
      const trans = document.createElement('span');
      trans.className = `transport-pill ${slot.transport || 'offline'}`;
      trans.textContent = transportLabel(slot.transport);
      badges.appendChild(trans);

      head.append(idWrap, badges);

      // Editable identity
      const identity = document.createElement('div');
      identity.className = 'pov-identity';

      const playerIn = document.createElement('input');
      playerIn.placeholder = `Player ${slot.slot} IGN`;
      playerIn.maxLength = 32;
      playerIn.value = slot.playerName || '';
      playerIn.dataset.focusKey = `player-${slot.slot}`;

      const teamIn = document.createElement('input');
      teamIn.placeholder = 'TAG';
      teamIn.maxLength = 8;
      teamIn.value = slot.teamAbbr || '';
      teamIn.dataset.focusKey = `team-${slot.slot}`;

      const saveIdentity = () => {
        if (playerIn.value.trim() === (slot.playerName || '') && teamIn.value.trim().toUpperCase() === (slot.teamAbbr || '')) return;
        apiRpc('mobileUpdateSlot', {
          slot: slot.slot,
          playerName: playerIn.value.trim(),
          teamAbbr: teamIn.value.trim().toUpperCase()
        }).catch(err => window.iglooUI.toast(err.message, 'error'));
      };
      playerIn.addEventListener('change', saveIdentity);
      teamIn.addEventListener('change', saveIdentity);
      identity.append(playerIn, teamIn);

      // Telemetry Strip
      const tele = document.createElement('div');
      tele.className = 'pov-telemetry';
      const cells = [
        ['Codec / Rate', slot.connected ? `${(slot.codec || 'h265').toUpperCase()} · ${formatBitrate(slot.bitrateKbps)}` : '—'],
        ['FPS / RTT', slot.connected ? `${slot.fps || 0} fps · ${slot.rttMs || 0} ms` : '—'],
        ['Battery / Temp', slot.batteryPct !== null ? `${slot.batteryPct}% · ${slot.tempC ?? '—'}°C` : '—']
      ];
      for (const [label, val] of cells) {
        const c = document.createElement('div');
        c.className = 'tele-cell';
        const l = document.createElement('span');
        l.className = 'tele-label';
        l.textContent = label;
        const v = document.createElement('span');
        v.className = 'tele-val';
        v.textContent = val;
        c.append(l, v);
        tele.appendChild(c);
      }

      // Dual Audio Tracks (Game + Mic Opus)
      const audio = document.createElement('div');
      audio.className = 'pov-audio';
      audio.append(
        buildAudioRow(slot, 'game', 'Game', 'gameAudioMuted', 'gameAudioGain'),
        buildAudioRow(slot, 'mic', 'Mic', 'micAudioMuted', 'micAudioGain')
      );

      // Actions
      const actions = document.createElement('div');
      actions.className = 'pov-actions';

      const cutBtn = document.createElement('button');
      cutBtn.type = 'button';
      cutBtn.className = isLive ? 'primary' : 'subtle';
      cutBtn.textContent = isLive ? 'ON AIR (Active)' : `Cut to POV ${slot.slot}`;
      cutBtn.addEventListener('click', () => cutToSlot(slot.slot));

      const idrBtn = document.createElement('button');
      idrBtn.type = 'button';
      idrBtn.className = 'ghost';
      idrBtn.title = 'Request immediate IDR keyframe from phone encoder';
      idrBtn.textContent = 'IDR';
      idrBtn.addEventListener('click', async () => {
        try {
          await apiRpc('mobileRequestKeyframe', { slot: slot.slot });
          window.iglooUI.toast(`Requested IDR keyframe from Slot 0${slot.slot}.`, 'ok', 2000);
        } catch (err) {
          window.iglooUI.toast(err.message, 'error');
        }
      });

      const pairBtn = document.createElement('button');
      pairBtn.type = 'button';
      pairBtn.className = 'ghost';
      pairBtn.textContent = 'Pair';
      pairBtn.addEventListener('click', () => openPairModal(slot));

      actions.append(cutBtn, idrBtn, pairBtn);
      card.append(head, identity, tele, audio, actions);
      return card;
    }));

    if (focusedKey) {
      const restore = povGrid.querySelector(`[data-focus-key="${focusedKey}"]`);
      if (restore) restore.focus();
    }
  }

  async function cutToSlot(slotNum) {
    try {
      await apiRpc('mobileSetActivePov', { slot: slotNum });
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  }

  function connectSignal() {
    clearTimeout(reconnectTimer);
    clearInterval(pingTimer);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    ws = new WebSocket(`${proto}//${location.host}/api/mobile/signal?role=dashboard`);

    ws.addEventListener('open', () => {
      signalStatus.textContent = '';
      const dot = document.createElement('i');
      signalStatus.append(dot, 'SIGNALING LIVE');
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify({ type: 'ping' })); } catch (_) {}
        }
      }, 25000);
    });

    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(event.data);
        if ((msg.type === 'mobile_init' || msg.type === 'mobile_state') && msg.state) {
          state = msg.state;
          renderGrid();
        } else if (msg.type === 'slot_telemetry' && state && msg.data) {
          const idx = state.slots.findIndex(s => s.slot === msg.slot);
          if (idx >= 0) {
            state.slots[idx] = { ...state.slots[idx], ...msg.data };
            renderGrid();
          }
        }
      } catch (_) {}
    });

    const onDisconnect = () => {
      clearInterval(pingTimer);
      signalStatus.textContent = '';
      const dot = document.createElement('i');
      signalStatus.append(dot, 'RECONNECTING...');
      reconnectTimer = setTimeout(connectSignal, 2000);
    };
    ws.addEventListener('close', onDisconnect);
    ws.addEventListener('error', () => { try { ws.close(); } catch (_) {} });
  }

  // Hotkeys 1-8 for instant POV cut, 0 to clear (ignored while typing in inputs)
  document.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key >= '1' && e.key <= '8') {
      cutToSlot(Number(e.key));
    } else if (e.key === '0') {
      cutToSlot(0);
    } else if (e.key === 'Escape' && !pairModal.hidden) {
      pairModal.hidden = true;
    }
  });

  document.getElementById('clearPovBtn').addEventListener('click', () => cutToSlot(0));
  document.getElementById('closePairModal').addEventListener('click', () => { pairModal.hidden = true; });
  pairModal.addEventListener('click', (e) => { if (e.target === pairModal) pairModal.hidden = true; });
  document.getElementById('copyAndroidUri').addEventListener('click', (e) => {
    window.iglooUI.copy(document.getElementById('androidUriBox').textContent, e.currentTarget);
  });
  document.getElementById('copyObsWs').addEventListener('click', (e) => {
    window.iglooUI.copy(document.getElementById('obsWsBox').textContent, e.currentTarget);
  });

  (async () => {
    try {
      const meRes = await fetch('/api/auth/me');
      const me = await meRes.json();
      if (me?.user?.mobileKey) mobileKey = me.user.mobileKey;
      const stRes = await fetch('/api/mobile/state', { cache: 'no-store' });
      if (stRes.ok) {
        const body = await stRes.json();
        if (body?.state) {
          state = body.state;
          renderGrid();
        }
      }
      connectSignal();
    } catch (_) {
      window.iglooUI.toast('Could not load Mobile POV state.', 'error');
    }
  })();
})();
