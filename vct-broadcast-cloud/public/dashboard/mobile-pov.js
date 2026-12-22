'use strict';
(() => {
  const povGrid = document.getElementById('povGrid');
  const programBar = document.getElementById('programBar');
  const programBadge = document.getElementById('programBadge');
  const programLabel = document.getElementById('programLabel');
  const armedBadge = document.getElementById('armedBadge');
  const obsBadge = document.getElementById('obsBadge');
  const toggleHudBtn = document.getElementById('toggleHudBtn');
  const togglePoolBtn = document.getElementById('togglePoolBtn');
  const copyObsOverlayBtn = document.getElementById('copyObsOverlayBtn');
  const signalStatus = document.getElementById('signalStatus');
  const pairModal = document.getElementById('pairModal');

  // Modal controls
  const modalIngestMode = document.getElementById('modalIngestMode');
  const modalWhipSection = document.getElementById('modalWhipSection');
  const modalEmbedSection = document.getElementById('modalEmbedSection');
  const modalP1Section = document.getElementById('modalP1Section');
  const modalWhipEndpoint = document.getElementById('modalWhipEndpoint');
  const modalWhipToken = document.getElementById('modalWhipToken');
  const modalVdoBuffer = document.getElementById('modalVdoBuffer');
  const modalVdoCustom = document.getElementById('modalVdoCustom');
  const modalVdoStereo = document.getElementById('modalVdoStereo');
  const modalVdoMeshcast = document.getElementById('modalVdoMeshcast');
  const modalArmed = document.getElementById('modalArmed');
  const modalCustomEmbedUrl = document.getElementById('modalCustomEmbedUrl');
  const modalEmbedArmed = document.getElementById('modalEmbedArmed');
  const directVdoUrlBox = document.getElementById('directVdoUrlBox');
  const pinnedSlotUrlBox = document.getElementById('pinnedSlotUrlBox');

  let state = null;
  let mobileKey = '';
  let editingSlotNum = null;
  let previewSlotNum = 0; // At most 1 dashboard monitor iframe mounted at once (ultra-low RAM)
  let ws = null;
  let reconnectTimer = null;
  let pingTimer = null;
  const audioDebounce = new Map();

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

  function buildObsOverlayUrl(slotNum = 0) {
    const q = new URLSearchParams();
    if (mobileKey) q.set('key', mobileKey);
    if (slotNum >= 1 && slotNum <= 8) q.set('slot', String(slotNum));
    const qs = q.toString();
    return `${location.origin}/graphics/mobile-pov.html${qs ? `?${qs}` : ''}`;
  }

  function buildVdoUrlPreview(token, stereo, buffer, meshcast, customQuery) {
    const cleanToken = String(token || '').trim().replace(/[^a-zA-Z0-9_.-]/g, '');
    if (!cleanToken) return '';
    const parts = [`whipview=${encodeURIComponent(cleanToken)}`, 'cleanoutput', 'autostart'];
    if (stereo) parts.push('stereo=1');
    if (buffer && buffer !== 'off') parts.push(`buffer=${buffer}`);
    if (meshcast) parts.push('meshcast');
    const extra = String(customQuery || '').trim().replace(/^[?&]+/, '');
    if (extra) parts.push(extra);
    return `https://vdo.ninja/?${parts.join('&')}`;
  }

  function formatBitrate(kbps) {
    if (!kbps) return '—';
    return kbps >= 1000 ? `${(kbps / 1000).toFixed(1)} Mbps` : `${kbps} kbps`;
  }

  function slotBadgeInfo(slot) {
    const mode = slot.ingestMode || 'whip';
    if (mode === 'whip') {
      if (slot.whipToken) {
        return { text: slot.armed !== false ? 'VDO WHIP · ARMED' : 'VDO WHIP · IDLE', cls: slot.armed !== false ? 'whip' : 'offline', ready: slot.armed !== false };
      }
      return { text: 'WHIP · NO TOKEN', cls: 'offline', ready: false };
    }
    if (mode === 'embed') {
      if (slot.resolvedEmbedUrl) {
        return { text: slot.armed !== false ? 'WEB EMBED · ARMED' : 'WEB EMBED · IDLE', cls: slot.armed !== false ? 'embed' : 'offline', ready: slot.armed !== false };
      }
      return { text: 'EMBED · EMPTY', cls: 'offline', ready: false };
    }
    if (slot.transport === 'usb') return { text: 'P1 · USB', cls: 'usb', ready: true };
    if (slot.transport === 'lan') return { text: 'P1 · 5GHz LAN', cls: 'lan', ready: true };
    if (slot.transport === 'wan') return { text: 'P1 · WAN P2P', cls: 'wan', ready: true };
    return { text: 'P1 · OFFLINE', cls: 'offline', ready: false };
  }

  function syncModalSections() {
    const mode = modalIngestMode.value;
    modalWhipSection.hidden = mode !== 'whip';
    modalEmbedSection.hidden = mode !== 'embed';
    modalP1Section.hidden = mode !== 'p1';
    refreshModalUrlPreview();
  }

  function refreshModalUrlPreview() {
    const url = buildVdoUrlPreview(
      modalWhipToken.value,
      modalVdoStereo.checked,
      modalVdoBuffer.value,
      modalVdoMeshcast.checked,
      modalVdoCustom.value
    );
    directVdoUrlBox.textContent = url || 'Enter or generate a Stream Token above to create the VDO.Ninja WHIP receiver URL.';
  }

  function openSetupModal(slot) {
    editingSlotNum = slot.slot;
    const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const baseWs = `${wsProto}//${location.host}/api/mobile/signal`;
    const keyPart = mobileKey ? `&key=${encodeURIComponent(mobileKey)}` : '';
    const phoneWs = `${baseWs}?role=phone&slot=${slot.slot}${keyPart}`;
    const obsWs = `${baseWs}?role=obs${keyPart}`;
    const androidUri = `igloohub://pair?signal=${encodeURIComponent(phoneWs)}&slot=${slot.slot}&codec=h265`;

    document.getElementById('pairModalTitle').textContent = `Configure Slot 0${slot.slot} (${slot.playerName || slot.label})`;
    modalIngestMode.value = slot.ingestMode || 'whip';
    modalWhipEndpoint.value = slot.whipEndpoint || 'https://whip.vdo.ninja';
    modalWhipToken.value = slot.whipToken || '';
    modalVdoBuffer.value = String(slot.vdoBuffer ?? '0');
    modalVdoCustom.value = slot.vdoCustomQuery || '';
    modalVdoStereo.checked = slot.vdoStereo !== false;
    modalVdoMeshcast.checked = Boolean(slot.vdoMeshcast);
    modalArmed.checked = slot.armed !== false;
    modalCustomEmbedUrl.value = slot.customEmbedUrl || '';
    modalEmbedArmed.checked = slot.armed !== false;

    document.getElementById('androidUriBox').textContent = androidUri;
    document.getElementById('obsWsBox').textContent = obsWs;
    pinnedSlotUrlBox.textContent = buildObsOverlayUrl(slot.slot);

    syncModalSections();
    pairModal.hidden = false;
  }

  function renderProgramBar() {
    if (!state) return;
    const active = state.activeSlot ? state.slots.find(s => s.slot === state.activeSlot) : null;
    programBar.classList.toggle('has-live', Boolean(active));
    programBadge.classList.toggle('active', Boolean(active));
    programBadge.textContent = active ? `ON AIR · POV 0${active.slot}` : 'OFF AIR';
    if (active) {
      const info = slotBadgeInfo(active);
      programLabel.textContent = `${active.playerName || active.label}${active.teamAbbr ? ` (${active.teamAbbr})` : ''} · ${info.text}`;
    } else {
      programLabel.textContent = 'Select a player slot below or press keys 1–8 to cut live.';
    }

    const armedCount = state.armedStreams || 0;
    const p1Count = state.phonesConnected || 0;
    armedBadge.textContent = p1Count > 0
      ? `${armedCount} WHIP · ${p1Count} P1`
      : `${armedCount} / ${state.slotCount || 8} Armed`;
    armedBadge.className = 'ig-badge ' + ((armedCount + p1Count) > 0 ? 'ig-badge-ok' : '');

    const totalObs = (state.viewersConnected || 0) + (state.obsConnected || 0);
    obsBadge.textContent = totalObs > 0
      ? `OBS Receivers: Live (${totalObs})`
      : 'OBS Overlay: Waiting';
    obsBadge.className = 'ig-badge ' + (totalObs > 0 ? 'ig-badge-ok' : 'ig-badge-warn');

    toggleHudBtn.textContent = `HUD: ${state.showHud !== false ? 'ON' : 'OFF'}`;
    togglePoolBtn.textContent = `0ms Warm Pool: ${state.standbyPool !== false ? 'ON' : 'OFF'}`;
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

  function unmountExistingPreview() {
    povGrid.querySelectorAll('.slot-preview-wrap iframe').forEach((ifr) => {
      try {
        ifr.src = 'about:blank';
        ifr.remove();
      } catch (_) {}
    });
  }

  function renderGrid() {
    if (!state) return;
    renderProgramBar();

    const activeEl = document.activeElement;
    const focusedKey = activeEl?.dataset?.focusKey || '';

    unmountExistingPreview();

    povGrid.replaceChildren(...state.slots.map(slot => {
      const isLive = state.activeSlot === slot.slot;
      const badgeInfo = slotBadgeInfo(slot);
      const card = document.createElement('article');
      card.className = 'pov-card' + ((slot.connected || badgeInfo.ready) ? ' is-online' : '') + (isLive ? ' is-active' : '');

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
      trans.className = `transport-pill ${badgeInfo.cls}`;
      trans.textContent = badgeInfo.text;
      badges.appendChild(trans);

      head.append(idWrap, badges);

      // Editable Player IGN & Team Tag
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

      // Middle Section: IglooCaster WHIP / Embed Strip OR P1 Telemetry
      let midSection;
      const mode = slot.ingestMode || 'whip';
      if (mode === 'whip' || mode === 'embed') {
        midSection = document.createElement('div');
        midSection.className = 'caster-strip';

        const tokRow = document.createElement('div');
        tokRow.className = 'caster-token-row';

        const tokLbl = document.createElement('span');
        tokLbl.className = 'caster-token-label';
        tokLbl.textContent = mode === 'whip' ? 'IglooCaster Token' : 'Embed Stream';

        const tokVal = document.createElement('span');
        const hasVal = mode === 'whip' ? Boolean(slot.whipToken) : Boolean(slot.resolvedEmbedUrl);
        tokVal.className = 'caster-token-val' + (hasVal ? '' : ' is-empty');
        tokVal.textContent = mode === 'whip'
          ? (slot.whipToken || 'No token — click Generate')
          : (slot.resolvedEmbedUrl || 'No embed URL set');

        tokRow.append(tokLbl, tokVal);

        const miniBtns = document.createElement('div');
        miniBtns.className = 'caster-mini-btns';

        if (mode === 'whip') {
          const genBtn = document.createElement('button');
          genBtn.type = 'button';
          genBtn.className = 'ghost';
          genBtn.textContent = slot.whipToken ? 'New Token' : 'Generate Token';
          genBtn.addEventListener('click', async () => {
            try {
              const res = await apiRpc('mobileGenerateToken', { slot: slot.slot });
              window.iglooUI.toast(`Generated Slot 0${slot.slot} Token: ${res.token}`, 'ok', 2800);
            } catch (err) {
              window.iglooUI.toast(err.message, 'error');
            }
          });
          miniBtns.appendChild(genBtn);

          if (slot.whipToken) {
            const copyTokBtn = document.createElement('button');
            copyTokBtn.type = 'button';
            copyTokBtn.className = 'subtle';
            copyTokBtn.textContent = 'Copy Token';
            copyTokBtn.addEventListener('click', () => window.iglooUI.copy(slot.whipToken, copyTokBtn));
            miniBtns.appendChild(copyTokBtn);
          }
        }

        if (slot.resolvedEmbedUrl) {
          const copyUrlBtn = document.createElement('button');
          copyUrlBtn.type = 'button';
          copyUrlBtn.className = 'ghost';
          copyUrlBtn.textContent = mode === 'whip' ? 'VDO URL' : 'Copy URL';
          copyUrlBtn.addEventListener('click', () => window.iglooUI.copy(slot.resolvedEmbedUrl, copyUrlBtn));
          miniBtns.appendChild(copyUrlBtn);

          const monBtn = document.createElement('button');
          monBtn.type = 'button';
          monBtn.className = previewSlotNum === slot.slot ? 'primary' : 'ghost';
          monBtn.textContent = previewSlotNum === slot.slot ? 'Close Monitor' : 'Monitor';
          monBtn.title = 'Preview stream locally (Note: close before live match if not using Meshcast so OBS holds the P2P WHIP link)';
          monBtn.addEventListener('click', () => {
            previewSlotNum = previewSlotNum === slot.slot ? 0 : slot.slot;
            renderGrid();
          });
          miniBtns.appendChild(monBtn);
        }

        midSection.append(tokRow, miniBtns);

        if (previewSlotNum === slot.slot && slot.resolvedEmbedUrl) {
          const prevWrap = document.createElement('div');
          prevWrap.className = 'slot-preview-wrap';
          const ifr = document.createElement('iframe');
          ifr.allow = 'autoplay; fullscreen';
          ifr.src = slot.resolvedEmbedUrl;
          ifr.onload = () => {
            try { ifr.contentWindow.postMessage({ mute: true, volume: 0 }, '*'); } catch (_) {}
          };
          prevWrap.appendChild(ifr);
          midSection.appendChild(prevWrap);
        }
      } else {
        midSection = document.createElement('div');
        midSection.className = 'pov-telemetry';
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
          midSection.appendChild(c);
        }
      }

      // Audio Mix Controls (Stream/Game Audio drives VDO.Ninja OBS postMessage + P1 Opus)
      const audio = document.createElement('div');
      audio.className = 'pov-audio';
      audio.appendChild(
        buildAudioRow(slot, 'game', mode === 'p1' ? 'Game' : 'Stream', 'gameAudioMuted', 'gameAudioGain')
      );
      if (mode === 'p1') {
        audio.appendChild(buildAudioRow(slot, 'mic', 'Mic', 'micAudioMuted', 'micAudioGain'));
      }

      // Primary Slot Actions
      const actions = document.createElement('div');
      actions.className = 'pov-actions';

      const cutBtn = document.createElement('button');
      cutBtn.type = 'button';
      cutBtn.className = isLive ? 'primary' : 'subtle';
      cutBtn.textContent = isLive ? 'ON AIR (Active)' : `Cut to POV ${slot.slot}`;
      cutBtn.addEventListener('click', () => cutToSlot(slot.slot));

      const auxBtn = document.createElement('button');
      auxBtn.type = 'button';
      auxBtn.className = 'ghost';
      if (mode === 'p1') {
        auxBtn.title = 'Request immediate IDR keyframe from P1 phone encoder';
        auxBtn.textContent = 'IDR';
        auxBtn.addEventListener('click', async () => {
          try {
            await apiRpc('mobileRequestKeyframe', { slot: slot.slot });
            window.iglooUI.toast(`Requested IDR keyframe from Slot 0${slot.slot}.`, 'ok', 2000);
          } catch (err) {
            window.iglooUI.toast(err.message, 'error');
          }
        });
      } else {
        const isArmed = slot.armed !== false;
        auxBtn.title = isArmed ? 'Disarm slot to unload iframe from OBS RAM' : 'Arm slot in OBS 0ms switcher';
        auxBtn.textContent = isArmed ? 'Armed' : 'Arm';
        auxBtn.addEventListener('click', async () => {
          try {
            await apiRpc('mobileUpdateSlot', { slot: slot.slot, armed: !isArmed });
          } catch (err) {
            window.iglooUI.toast(err.message, 'error');
          }
        });
      }

      const setupBtn = document.createElement('button');
      setupBtn.type = 'button';
      setupBtn.className = 'ghost';
      setupBtn.textContent = 'Setup';
      setupBtn.addEventListener('click', () => openSetupModal(slot));

      actions.append(cutBtn, auxBtn, setupBtn);
      card.append(head, identity, midSection, audio, actions);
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
      signalStatus.append(dot, 'HUB LIVE');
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

  // Keyboard Hotkeys 1-8 for instant POV cut, 0 to cut off air
  document.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!pairModal.hidden) {
      if (e.key === 'Escape') pairModal.hidden = true;
      return;
    }
    if (e.key >= '1' && e.key <= '8') {
      cutToSlot(Number(e.key));
    } else if (e.key === '0') {
      cutToSlot(0);
    }
  });

  copyObsOverlayBtn.addEventListener('click', (e) => {
    window.iglooUI.copy(buildObsOverlayUrl(0), e.currentTarget);
  });

  toggleHudBtn.addEventListener('click', async () => {
    if (!state) return;
    try {
      await apiRpc('mobileSetConfig', { showHud: !(state.showHud !== false) });
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  });

  togglePoolBtn.addEventListener('click', async () => {
    if (!state) return;
    try {
      await apiRpc('mobileSetConfig', { standbyPool: !(state.standbyPool !== false) });
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  });

  document.getElementById('clearPovBtn').addEventListener('click', () => cutToSlot(0));
  document.getElementById('closePairModal').addEventListener('click', () => { pairModal.hidden = true; });
  pairModal.addEventListener('click', (e) => { if (e.target === pairModal) pairModal.hidden = true; });

  modalIngestMode.addEventListener('change', syncModalSections);
  [modalWhipToken, modalVdoBuffer, modalVdoCustom, modalVdoStereo, modalVdoMeshcast].forEach(el => {
    el.addEventListener('input', refreshModalUrlPreview);
    el.addEventListener('change', refreshModalUrlPreview);
  });

  document.getElementById('genModalTokenBtn').addEventListener('click', () => {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    const bytes = new Uint8Array(10);
    crypto.getRandomValues(bytes);
    let rand = '';
    for (let i = 0; i < bytes.length; i++) rand += chars[bytes[i] % chars.length];
    modalWhipToken.value = `igloo_pov${editingSlotNum || 1}_${rand}`;
    refreshModalUrlPreview();
  });

  document.getElementById('copyWhipEndpointBtn').addEventListener('click', (e) => {
    window.iglooUI.copy(modalWhipEndpoint.value.trim() || 'https://whip.vdo.ninja', e.currentTarget);
  });
  document.getElementById('copyWhipTokenBtn').addEventListener('click', (e) => {
    if (!modalWhipToken.value.trim()) {
      window.iglooUI.toast('Generate or enter a Stream Token first.', 'error');
      return;
    }
    window.iglooUI.copy(modalWhipToken.value.trim(), e.currentTarget);
  });
  document.getElementById('copyDirectVdoBtn').addEventListener('click', (e) => {
    const url = buildVdoUrlPreview(
      modalWhipToken.value,
      modalVdoStereo.checked,
      modalVdoBuffer.value,
      modalVdoMeshcast.checked,
      modalVdoCustom.value
    );
    if (!url) {
      window.iglooUI.toast('Generate a Stream Token first.', 'error');
      return;
    }
    window.iglooUI.copy(url, e.currentTarget);
  });
  document.getElementById('copyPinnedSlotBtn').addEventListener('click', (e) => {
    window.iglooUI.copy(pinnedSlotUrlBox.textContent, e.currentTarget);
  });
  document.getElementById('copyAndroidUri').addEventListener('click', (e) => {
    window.iglooUI.copy(document.getElementById('androidUriBox').textContent, e.currentTarget);
  });
  document.getElementById('copyObsWs').addEventListener('click', (e) => {
    window.iglooUI.copy(document.getElementById('obsWsBox').textContent, e.currentTarget);
  });

  document.getElementById('saveSlotModalBtn').addEventListener('click', async () => {
    if (!editingSlotNum) return;
    const mode = modalIngestMode.value;
    const armed = mode === 'embed' ? modalEmbedArmed.checked : modalArmed.checked;
    try {
      await apiRpc('mobileUpdateSlot', {
        slot: editingSlotNum,
        ingestMode: mode,
        whipEndpoint: modalWhipEndpoint.value.trim() || 'https://whip.vdo.ninja',
        whipToken: modalWhipToken.value.trim(),
        vdoBuffer: modalVdoBuffer.value,
        vdoCustomQuery: modalVdoCustom.value.trim(),
        vdoStereo: modalVdoStereo.checked,
        vdoMeshcast: modalVdoMeshcast.checked,
        customEmbedUrl: modalCustomEmbedUrl.value.trim(),
        armed
      });
      pairModal.hidden = true;
      window.iglooUI.toast(`Saved Slot 0${editingSlotNum} configuration.`, 'ok', 2200);
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  });

  document.getElementById('resetSlotBtn').addEventListener('click', async () => {
    if (!editingSlotNum) return;
    const ok = await window.iglooUI.confirm({
      title: `Clear Slot 0${editingSlotNum}?`,
      message: `Reset player name, IglooCaster token, and settings for Slot 0${editingSlotNum}?`,
      confirmText: 'Clear Slot',
      danger: true
    });
    if (!ok) return;
    try {
      await apiRpc('mobileClearSlot', { slot: editingSlotNum });
      pairModal.hidden = true;
      window.iglooUI.toast(`Cleared Slot 0${editingSlotNum}.`, 'ok');
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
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
