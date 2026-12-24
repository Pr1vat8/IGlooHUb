'use strict';
(() => {
  const povGrid = document.getElementById('povGrid');
  const programStage = document.getElementById('programStage');
  const programBadge = document.getElementById('programBadge');
  const programLabel = document.getElementById('programLabel');
  const armedBadge = document.getElementById('armedBadge');
  const operatorsBadge = document.getElementById('operatorsBadge');
  const obsBadge = document.getElementById('obsBadge');
  const videoLockBtn = document.getElementById('videoLockBtn');
  const multiUserBanner = document.getElementById('multiUserBanner');
  const multiUserText = document.getElementById('multiUserText');
  const bannerClaimVideoBtn = document.getElementById('bannerClaimVideoBtn');
  const bannerReleaseVideoBtn = document.getElementById('bannerReleaseVideoBtn');
  const toggleProgramAudioBtn = document.getElementById('toggleProgramAudioBtn');
  const fullscreenProgramBtn = document.getElementById('fullscreenProgramBtn');
  const toggleMultiviewBtn = document.getElementById('toggleMultiviewBtn');
  const toggleHudBtn = document.getElementById('toggleHudBtn');
  const togglePoolBtn = document.getElementById('togglePoolBtn');
  const copyObsOverlayBtn = document.getElementById('copyObsOverlayBtn');
  const signalStatus = document.getElementById('signalStatus');
  const pairModal = document.getElementById('pairModal');

  // Main Program Monitor & Persistent Feed Stage elements
  const appEl = document.querySelector('.app');
  const liveFeedStage = document.getElementById('liveFeedStage');
  const programViewport = document.getElementById('programViewport');
  const programStandby = document.getElementById('programStandby');
  const programStandbyPill = document.getElementById('programStandbyPill');
  const programStandbyTitle = document.getElementById('programStandbyTitle');
  const programStandbySub = document.getElementById('programStandbySub');
  const programHudOverlay = document.getElementById('programHudOverlay');

  // Modal controls
  const modalIngestMode = document.getElementById('modalIngestMode');
  const modalWhipSection = document.getElementById('modalWhipSection');
  const modalEmbedSection = document.getElementById('modalEmbedSection');
  const modalP1Section = document.getElementById('modalP1Section');
  const modalWhipEndpointWrap = document.getElementById('modalWhipEndpointWrap');
  const modalTokenLabel = document.getElementById('modalTokenLabel');
  const modalPushLinkWrap = document.getElementById('modalPushLinkWrap');
  const modalPushUrlBox = document.getElementById('modalPushUrlBox');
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
  let myPeerId = '';
  let editingSlotNum = null;
  let multiviewEnabled = true;
  let programAudioMuted = true;
  let rafPending = false;
  let layoutRafPending = false;
  let ws = null;
  let reconnectTimer = null;
  let pingTimer = null;
  let wsFailures = 0;

  function getTabClientId() {
    try {
      let cid = sessionStorage.getItem('igloohub_tab_cid');
      if (!cid) {
        cid = (crypto.randomUUID ? crypto.randomUUID() : `tab_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
        sessionStorage.setItem('igloohub_tab_cid', cid);
      }
      return cid;
    } catch (_) {
      return '';
    }
  }

  // Persistent per-slot state & DOM references (zero-reload WebRTC/WHIP — never destroy on cut or tab switch)
  const pausedCardSlots = new Set();
  const audioDebounce = new Map();
  const cardEls = new Map();
  const slotFeeds = new Map(); // slotNum -> { url, box, iframe, clickLayer, clickHint, timer }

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

  function buildVdoPushUrlPreview(token, label) {
    const cleanToken = String(token || '').trim().replace(/[^a-zA-Z0-9_.-]/g, '');
    if (!cleanToken) return '';
    const parts = [`push=${encodeURIComponent(cleanToken)}`, 'room=igloo_mobile'];
    const cleanLabel = String(label || '').trim().slice(0, 32);
    if (cleanLabel) parts.push(`label=${encodeURIComponent(cleanLabel)}`);
    parts.push('screenshare', 'quality=0', 'stereo=1', 'meshcast');
    return `https://vdo.ninja/?${parts.join('&')}`;
  }

  function buildVdoUrlPreview(mode, token, stereo, buffer, meshcast, customQuery) {
    const cleanToken = String(token || '').trim().replace(/[^a-zA-Z0-9_.-]/g, '');
    if (!cleanToken) return '';
    if (mode === 'vdo_multi') {
      const parts = [`view=${encodeURIComponent(cleanToken)}`, 'room=igloo_mobile', 'solo', 'cleanoutput', 'autostart'];
      if (stereo) parts.push('stereo=1');
      if (buffer && buffer !== 'off') parts.push(`buffer=${buffer}`);
      parts.push('meshcast');
      const extra = String(customQuery || '').trim().replace(/^[?&]+/, '');
      if (extra) parts.push(extra);
      return `https://vdo.ninja/?${parts.join('&')}`;
    }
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
    if (mode === 'vdo_multi') {
      if (slot.whipToken) {
        return {
          text: slot.armed !== false ? 'MULTI · ARMED' : 'MULTI · IDLE',
          cls: slot.armed !== false ? 'embed' : 'offline',
          ready: slot.armed !== false
        };
      }
      return { text: 'MULTI · NO ID', cls: 'offline', ready: false };
    }
    if (mode === 'whip') {
      if (slot.whipToken) {
        return {
          text: slot.armed !== false ? 'VDO WHIP · ARMED' : 'VDO WHIP · IDLE',
          cls: slot.armed !== false ? 'whip' : 'offline',
          ready: slot.armed !== false
        };
      }
      return { text: 'WHIP · NO TOKEN', cls: 'offline', ready: false };
    }
    if (mode === 'embed') {
      if (slot.resolvedEmbedUrl) {
        const isMeshcast = String(slot.customEmbedUrl || '').toLowerCase().includes('meshcast.io');
        const prefix = isMeshcast ? 'MESHCAST' : 'WEB EMBED';
        return {
          text: slot.armed !== false ? `${prefix} · ARMED` : `${prefix} · IDLE`,
          cls: slot.armed !== false ? 'embed' : 'offline',
          ready: slot.armed !== false
        };
      }
      return { text: 'EMBED · EMPTY', cls: 'offline', ready: false };
    }
    if (slot.transport === 'usb') return { text: 'P1 · USB', cls: 'usb', ready: true };
    if (slot.transport === 'lan') return { text: 'P1 · 5GHz LAN', cls: 'lan', ready: true };
    if (slot.transport === 'wan') return { text: 'P1 · WAN P2P', cls: 'wan', ready: true };
    return { text: 'P1 · OFFLINE', cls: 'offline', ready: false };
  }

  function applyIframeAudio(iframe, muted, gainPct) {
    if (!iframe || !iframe.contentWindow) return;
    const clampedGain = Math.max(0, Math.min(150, Number(gainPct ?? 100)));
    const volFloat = Math.max(0, Math.min(1, clampedGain / 100));
    try {
      const win = iframe.contentWindow;
      win.postMessage({ mute: Boolean(muted) }, '*');
      win.postMessage({ speaker: !muted }, '*');
      win.postMessage({ action: 'speaker', value: !muted }, '*');
      win.postMessage({ volume: muted ? 0 : volFloat }, '*');
      win.postMessage({ action: 'volume', value: muted ? 0 : clampedGain }, '*');
    } catch (_) {}
  }

  function unmountSlotFeed(slotNum) {
    const entry = slotFeeds.get(slotNum);
    if (!entry) return;
    slotFeeds.delete(slotNum);
    if (entry.timer) clearTimeout(entry.timer);
    try {
      entry.iframe.onload = null;
      entry.iframe.src = 'about:blank';
      entry.box.remove();
    } catch (_) {}
  }

  function unmountAllIframes() {
    for (const slotNum of Array.from(slotFeeds.keys())) {
      unmountSlotFeed(slotNum);
    }
  }

  function getFeedAudioState(slot) {
    const isLive = Boolean(state && state.activeSlot === slot.slot);
    if (!isLive) return { muted: true, gain: 0 };
    return {
      muted: programAudioMuted || Boolean(slot.gameAudioMuted),
      gain: slot.gameAudioGain ?? 100
    };
  }

  function ensureSlotFeed(slot) {
    const url = slot.resolvedEmbedUrl ? String(slot.resolvedEmbedUrl) : '';
    const existing = slotFeeds.get(slot.slot);
    if (existing && existing.url === url) return existing;
    if (existing) unmountSlotFeed(slot.slot);

    const box = document.createElement('div');
    box.className = 'live-feed-box is-parked';

    const iframe = document.createElement('iframe');
    iframe.allow = 'autoplay; fullscreen; camera; microphone; display-capture';
    iframe.setAttribute('referrerpolicy', 'no-referrer');

    const clickLayer = document.createElement('button');
    clickLayer.type = 'button';
    clickLayer.className = 'live-box-click-layer';
    clickLayer.title = `Click to cut POV 0${slot.slot} ON AIR`;
    const clickHint = document.createElement('span');
    clickHint.className = 'slot-click-hint';
    clickHint.textContent = `CUT TO POV 0${slot.slot}`;
    clickLayer.appendChild(clickHint);
    clickLayer.addEventListener('click', () => cutToSlot(slot.slot));

    const entry = { url, box, iframe, clickLayer, clickHint, timer: 0 };
    iframe.onload = () => {
      const latest = state?.slots?.find(s => s.slot === slot.slot) || slot;
      const aud = getFeedAudioState(latest);
      applyIframeAudio(iframe, aud.muted, aud.gain);
      entry.timer = setTimeout(() => {
        const cur = state?.slots?.find(s => s.slot === slot.slot) || latest;
        const a2 = getFeedAudioState(cur);
        applyIframeAudio(iframe, a2.muted, a2.gain);
      }, 650);
    };
    iframe.src = url;

    box.append(iframe, clickLayer);
    liveFeedStage.appendChild(box);
    slotFeeds.set(slot.slot, entry);
    return entry;
  }

  function syncFeedPositions() {
    layoutRafPending = false;
    if (!appEl) return;
    const appRect = appEl.getBoundingClientRect();
    const appHidden = appRect.width === 0 || appRect.height === 0;
    const activeNum = state?.activeSlot || 0;

    for (const [slotNum, entry] of slotFeeds.entries()) {
      const isLive = activeNum === slotNum;
      const cardRef = cardEls.get(slotNum);
      const targetEl = isLive ? programViewport : cardRef?.viewport;
      const targetRect = targetEl ? targetEl.getBoundingClientRect() : null;
      const canShow = !appHidden && targetRect && targetRect.width > 0 && targetRect.height > 0;

      if (!canShow) {
        entry.box.classList.add('is-parked');
        entry.box.classList.toggle('is-program', isLive);
        entry.clickLayer.hidden = isLive;
        continue;
      }

      entry.box.classList.remove('is-parked');
      entry.box.classList.toggle('is-program', isLive);
      entry.clickLayer.hidden = isLive;
      entry.clickHint.textContent = `CUT TO POV 0${slotNum}`;
      if (document.fullscreenElement !== entry.box) {
        entry.box.style.left = `${Math.round(targetRect.left - appRect.left)}px`;
        entry.box.style.top = `${Math.round(targetRect.top - appRect.top)}px`;
        entry.box.style.width = `${Math.round(targetRect.width)}px`;
        entry.box.style.height = `${Math.round(targetRect.height)}px`;
      }
    }
  }

  function scheduleLayout() {
    if (layoutRafPending) return;
    layoutRafPending = true;
    requestAnimationFrame(syncFeedPositions);
  }

  function syncModalSections() {
    const mode = modalIngestMode.value;
    const isVdoSection = mode === 'whip' || mode === 'vdo_multi';
    modalWhipSection.hidden = !isVdoSection;
    modalWhipEndpointWrap.hidden = mode === 'vdo_multi';
    modalPushLinkWrap.hidden = mode !== 'vdo_multi';
    modalTokenLabel.textContent = mode === 'vdo_multi'
      ? 'VDO.Ninja Stream ID'
      : '2. IglooCaster Stream Token (Bearer Token)';
    modalEmbedSection.hidden = mode !== 'embed';
    modalP1Section.hidden = mode !== 'p1';
    refreshModalUrlPreview();
  }

  function refreshModalUrlPreview() {
    const mode = modalIngestMode.value;
    const slot = editingSlotNum ? state?.slots?.find(s => s.slot === editingSlotNum) : null;
    if (mode === 'vdo_multi') {
      const pushUrl = buildVdoPushUrlPreview(modalWhipToken.value, slot?.playerName || slot?.label || '');
      modalPushUrlBox.textContent = pushUrl || 'Enter or generate a Stream ID above to create the Sender Push Link.';
    }
    const url = buildVdoUrlPreview(
      mode,
      modalWhipToken.value,
      modalVdoStereo.checked,
      modalVdoBuffer.value,
      modalVdoMeshcast.checked,
      modalVdoCustom.value
    );
    directVdoUrlBox.textContent = url || 'Enter or generate a Stream Token / ID above to create the VDO.Ninja receiver URL.';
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

  function isDirectWhipSlot(slot) {
    return (slot?.ingestMode || 'whip') === 'whip';
  }

  function hasVideoLease() {
    if (!state?.videoOwnerId) return false;
    if (!myPeerId) return false;
    return state.videoOwnerId === myPeerId;
  }

  function sendWsControl(type) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      try { ws.send(JSON.stringify({ type })); } catch (_) {}
    }
  }

  function renderProgramBar(active) {
    programStage.classList.toggle('has-live', Boolean(active));
    programBadge.classList.toggle('active', Boolean(active));
    programBadge.textContent = active ? `ON AIR · POV 0${active.slot}` : 'OFF AIR';
    if (active) {
      const info = slotBadgeInfo(active);
      programLabel.textContent = `${active.playerName || active.label}${active.teamAbbr ? ` (${active.teamAbbr})` : ''} · ${info.text}`;
    } else {
      programLabel.textContent = 'Select a player slot below or press keys 1–8 to cut live.';
    }

    const armedCount = state?.armedStreams || 0;
    const p1Count = state?.phonesConnected || 0;
    armedBadge.textContent = p1Count > 0
      ? `${armedCount} Web · ${p1Count} P1`
      : `${armedCount} / ${state?.slotCount || 8} Armed`;
    armedBadge.className = 'ig-badge ' + ((armedCount + p1Count) > 0 ? 'ig-badge-ok' : '');

    const opsCount = state?.dashboardsConnected || 1;
    operatorsBadge.textContent = `Operators: ${opsCount}`;
    operatorsBadge.className = 'ig-badge ' + (opsCount > 1 ? 'ig-badge-warn' : '');

    const totalObs = (state?.viewersConnected || 0) + (state?.obsConnected || 0);
    obsBadge.textContent = totalObs > 0
      ? `OBS Receivers: Live (${totalObs})`
      : 'OBS Overlay: Waiting';
    obsBadge.className = 'ig-badge ' + (totalObs > 0 ? 'ig-badge-ok' : 'ig-badge-warn');

    const leaseActive = hasVideoLease();
    videoLockBtn.textContent = leaseActive ? 'WHIP Video: Active' : 'WHIP Video: Control-Only';

    const hasDirectWhipArmed = Array.isArray(state?.slots)
      && state.slots.some(s => s.armed !== false && Boolean(s.resolvedEmbedUrl) && isDirectWhipSlot(s));
    const showMultiBanner = hasDirectWhipArmed && (opsCount > 1 || (state?.viewersConnected || 0) > 0);
    multiUserBanner.hidden = !showMultiBanner;
    if (showMultiBanner) {
      if ((state?.viewersConnected || 0) > 0 && !leaseActive) {
        multiUserText.textContent = `OBS Overlay is connected and holds direct whip.vdo.ninja feeds so they don't drop. You are in Control-Only Mode (0ms cuts still work). Switch to Meshcast/WHEP for unlimited simultaneous viewers.`;
      } else if (!leaseActive) {
        multiUserText.textContent = `${opsCount} operators are open. Another operator currently holds direct whip.vdo.ninja video so streams stay stable. You can cut POVs in Control-Only Mode or claim video here.`;
      } else {
        multiUserText.textContent = `${opsCount} operator(s) / ${state?.viewersConnected || 0} OBS viewer(s) connected. This tab holds the 1-to-1 whip.vdo.ninja video feed. Use Meshcast/WHEP for multi-viewer playback.`;
      }
      bannerClaimVideoBtn.hidden = leaseActive;
      bannerReleaseVideoBtn.hidden = !leaseActive;
    }

    toggleProgramAudioBtn.textContent = `Program Audio: ${programAudioMuted ? 'Muted' : 'ON'}`;
    toggleMultiviewBtn.textContent = `Live Multiview: ${multiviewEnabled ? 'ON' : 'OFF'}`;
    toggleHudBtn.textContent = `HUD: ${state?.showHud !== false ? 'ON' : 'OFF'}`;
    togglePoolBtn.textContent = `0ms Warm Pool: ${state?.standbyPool !== false ? 'ON' : 'OFF'}`;
  }

  function renderProgramHud(active) {
    if (!active || state?.showHud === false) {
      programHudOverlay.hidden = true;
      programHudOverlay.replaceChildren();
      return;
    }
    const pill = document.createElement('span');
    pill.className = 'hud-pill-live';
    pill.textContent = `ON AIR · POV 0${active.slot}`;
    const nodes = [pill];
    if (active.teamAbbr) {
      const tag = document.createElement('span');
      tag.className = 'hud-pill-tag';
      tag.textContent = active.teamAbbr;
      nodes.push(tag);
    }
    const name = document.createElement('span');
    name.textContent = active.playerName || active.label || `Player ${active.slot}`;
    nodes.push(name);
    programHudOverlay.replaceChildren(...nodes);
    programHudOverlay.hidden = false;
  }

  function reconcileProgramMonitor() {
    const active = state?.activeSlot ? state.slots.find(s => s.slot === state.activeSlot) : null;
    renderProgramBar(active);

    const targetUrl = active?.resolvedEmbedUrl ? String(active.resolvedEmbedUrl) : '';
    const blockedByLease = Boolean(active && isDirectWhipSlot(active) && !hasVideoLease());
    if (!targetUrl || blockedByLease) {
      programStandby.hidden = false;
      if (!active) {
        programStandbyPill.textContent = 'PROGRAM STANDBY';
        programStandbyTitle.textContent = 'OFF AIR';
        programStandbySub.textContent = 'Click any live player feed below or press keys 1–8 to cut straight to Program.';
      } else if (blockedByLease) {
        programStandbyPill.textContent = `POV 0${active.slot} · CONTROL-ONLY MODE`;
        programStandbyTitle.textContent = `${active.playerName || active.label} (Active ON AIR)`;
        programStandbySub.textContent = 'OBS or another operator currently holds this 1-to-1 whip.vdo.ninja feed. You can still switch POVs live or click "Watch Video Here".';
      } else if ((active.ingestMode || 'whip') === 'p1') {
        programStandbyPill.textContent = `POV 0${active.slot} · NATIVE P1`;
        programStandbyTitle.textContent = `${active.playerName || active.label} (OBS Native Feed)`;
        programStandbySub.textContent = 'Native P1 feeds render directly inside OBS Studio and have no browser preview URL.';
      } else {
        programStandbyPill.textContent = `POV 0${active.slot} · NO FEED URL`;
        programStandbyTitle.textContent = `${active.playerName || active.label}`;
        programStandbySub.textContent = 'Click Setup on this slot to generate a VDO.Ninja WHIP token or paste a Meshcast/WHEP watch URL.';
      }
      renderProgramHud(null);
      return;
    }

    programStandby.hidden = true;
    renderProgramHud(active);
  }

  function createAudioRow(slotNum, kind, labelText, mutedKey, gainKey) {
    const row = document.createElement('div');
    row.className = 'audio-row';

    const lbl = document.createElement('span');
    lbl.className = 'audio-label';
    lbl.textContent = labelText;

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = 'audio-mute';
    muteBtn.addEventListener('click', async () => {
      const slot = state?.slots?.find(s => s.slot === slotNum);
      if (!slot) return;
      try {
        await apiRpc('mobileSetAudio', { slot: slotNum, [mutedKey]: !slot[mutedKey] });
      } catch (err) {
        window.iglooUI.toast(err.message, 'error');
      }
    });

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '150';
    slider.className = 'audio-slider';
    slider.setAttribute('aria-label', `${labelText} gain for slot ${slotNum}`);

    const pct = document.createElement('span');
    pct.className = 'audio-pct';

    slider.addEventListener('input', () => {
      pct.textContent = `${slider.value}%`;
      const dKey = `${slotNum}:${kind}`;
      clearTimeout(audioDebounce.get(dKey));
      audioDebounce.set(dKey, setTimeout(() => {
        apiRpc('mobileSetAudio', { slot: slotNum, [gainKey]: Number(slider.value) })
          .catch(err => window.iglooUI.toast(err.message, 'error'));
      }, 120));
    });

    row.append(lbl, muteBtn, slider, pct);
    return { row, muteBtn, slider, pct };
  }

  function ensureCard(slotNum) {
    if (cardEls.has(slotNum)) return cardEls.get(slotNum);

    const card = document.createElement('article');
    card.className = 'pov-card';

    // Header
    const head = document.createElement('div');
    head.className = 'pov-card-head';

    const idWrap = document.createElement('div');
    idWrap.className = 'pov-slot-id';
    const numEl = document.createElement('span');
    numEl.className = 'pov-num';
    numEl.textContent = `0${slotNum}`;
    const titleEl = document.createElement('strong');
    idWrap.append(numEl, titleEl);

    const badgesEl = document.createElement('div');
    badgesEl.className = 'pov-badges';
    const livePill = document.createElement('span');
    livePill.className = 'onair active';
    livePill.textContent = 'ON AIR';
    const transPill = document.createElement('span');
    transPill.className = 'transport-pill';
    badgesEl.append(livePill, transPill);

    head.append(idWrap, badgesEl);

    // Real-time multiview viewport placeholder (persistent live iframe floats over this box via #liveFeedStage)
    const viewport = document.createElement('div');
    viewport.className = 'slot-live-viewport';
    const placeholderEl = document.createElement('div');
    placeholderEl.className = 'slot-live-placeholder';
    const clickLayer = document.createElement('button');
    clickLayer.type = 'button';
    clickLayer.className = 'slot-live-click-layer';
    clickLayer.title = `Click to cut POV 0${slotNum} ON AIR`;
    const clickHint = document.createElement('span');
    clickHint.className = 'slot-click-hint';
    clickLayer.appendChild(clickHint);
    clickLayer.addEventListener('click', () => cutToSlot(slotNum));
    viewport.append(placeholderEl, clickLayer);

    // Editable Player IGN & Team Tag
    const identity = document.createElement('div');
    identity.className = 'pov-identity';
    const playerIn = document.createElement('input');
    playerIn.placeholder = `Player ${slotNum} IGN`;
    playerIn.maxLength = 32;
    const teamIn = document.createElement('input');
    teamIn.placeholder = 'TAG';
    teamIn.maxLength = 8;

    const saveIdentity = () => {
      const slot = state?.slots?.find(s => s.slot === slotNum);
      if (!slot) return;
      if (playerIn.value.trim() === (slot.playerName || '') && teamIn.value.trim().toUpperCase() === (slot.teamAbbr || '')) return;
      apiRpc('mobileUpdateSlot', {
        slot: slotNum,
        playerName: playerIn.value.trim(),
        teamAbbr: teamIn.value.trim().toUpperCase()
      }).catch(err => window.iglooUI.toast(err.message, 'error'));
    };
    playerIn.addEventListener('change', saveIdentity);
    teamIn.addEventListener('change', saveIdentity);
    identity.append(playerIn, teamIn);

    // Token / Embed Strip OR P1 Telemetry
    const casterStrip = document.createElement('div');
    casterStrip.className = 'caster-strip';
    const tokRow = document.createElement('div');
    tokRow.className = 'caster-token-row';
    const tokLbl = document.createElement('span');
    tokLbl.className = 'caster-token-label';
    const tokVal = document.createElement('span');
    tokVal.className = 'caster-token-val';
    tokRow.append(tokLbl, tokVal);
    const miniBtns = document.createElement('div');
    miniBtns.className = 'caster-mini-btns';
    const genBtn = document.createElement('button');
    genBtn.type = 'button';
    genBtn.className = 'ghost';
    genBtn.addEventListener('click', async () => {
      try {
        const res = await apiRpc('mobileGenerateToken', { slot: slotNum });
        window.iglooUI.toast(`Generated Slot 0${slotNum} Token: ${res.token}`, 'ok', 2800);
      } catch (err) {
        window.iglooUI.toast(err.message, 'error');
      }
    });
    const copyTokBtn = document.createElement('button');
    copyTokBtn.type = 'button';
    copyTokBtn.className = 'subtle';
    copyTokBtn.textContent = 'Copy Token';
    copyTokBtn.addEventListener('click', () => {
      const slot = state?.slots?.find(s => s.slot === slotNum);
      if (!slot) return;
      if ((slot.ingestMode || 'whip') === 'vdo_multi') {
        if (slot.resolvedPushUrl) window.iglooUI.copy(slot.resolvedPushUrl, copyTokBtn);
      } else if (slot.whipToken) {
        window.iglooUI.copy(slot.whipToken, copyTokBtn);
      }
    });
    const copyUrlBtn = document.createElement('button');
    copyUrlBtn.type = 'button';
    copyUrlBtn.className = 'ghost';
    copyUrlBtn.addEventListener('click', () => {
      const slot = state?.slots?.find(s => s.slot === slotNum);
      if (slot?.resolvedEmbedUrl) window.iglooUI.copy(slot.resolvedEmbedUrl, copyUrlBtn);
    });
    const toggleFeedBtn = document.createElement('button');
    toggleFeedBtn.type = 'button';
    toggleFeedBtn.className = 'ghost';
    toggleFeedBtn.addEventListener('click', () => {
      if (pausedCardSlots.has(slotNum)) pausedCardSlots.delete(slotNum);
      else pausedCardSlots.add(slotNum);
      scheduleRender();
    });
    const reloadFeedBtn = document.createElement('button');
    reloadFeedBtn.type = 'button';
    reloadFeedBtn.className = 'ghost';
    reloadFeedBtn.title = 'Force-reload this WebRTC/WHIP feed';
    reloadFeedBtn.textContent = '↻ Reload';
    reloadFeedBtn.addEventListener('click', () => {
      const slot = state?.slots?.find(s => s.slot === slotNum);
      if (!slot || !slot.resolvedEmbedUrl) return;
      unmountSlotFeed(slotNum);
      pausedCardSlots.delete(slotNum);
      scheduleRender();
    });
    miniBtns.append(genBtn, copyTokBtn, copyUrlBtn, toggleFeedBtn, reloadFeedBtn);
    casterStrip.append(tokRow, miniBtns);

    const p1Telemetry = document.createElement('div');
    p1Telemetry.className = 'pov-telemetry';
    const teleVals = [];
    for (const label of ['Codec / Rate', 'FPS / RTT', 'Battery / Temp']) {
      const c = document.createElement('div');
      c.className = 'tele-cell';
      const l = document.createElement('span');
      l.className = 'tele-label';
      l.textContent = label;
      const v = document.createElement('span');
      v.className = 'tele-val';
      c.append(l, v);
      p1Telemetry.appendChild(c);
      teleVals.push(v);
    }

    // Audio rows
    const audioBox = document.createElement('div');
    audioBox.className = 'pov-audio';
    const gameAudio = createAudioRow(slotNum, 'game', 'Stream', 'gameAudioMuted', 'gameAudioGain');
    const micAudio = createAudioRow(slotNum, 'mic', 'Mic', 'micAudioMuted', 'micAudioGain');
    audioBox.append(gameAudio.row, micAudio.row);

    // Actions
    const actions = document.createElement('div');
    actions.className = 'pov-actions';
    const cutBtn = document.createElement('button');
    cutBtn.type = 'button';
    cutBtn.addEventListener('click', () => cutToSlot(slotNum));

    const auxBtn = document.createElement('button');
    auxBtn.type = 'button';
    auxBtn.className = 'ghost';
    auxBtn.addEventListener('click', async () => {
      const slot = state?.slots?.find(s => s.slot === slotNum);
      if (!slot) return;
      if ((slot.ingestMode || 'whip') === 'p1') {
        try {
          await apiRpc('mobileRequestKeyframe', { slot: slotNum });
          window.iglooUI.toast(`Requested IDR keyframe from Slot 0${slotNum}.`, 'ok', 2000);
        } catch (err) {
          window.iglooUI.toast(err.message, 'error');
        }
      } else {
        const isArmed = slot.armed !== false;
        try {
          await apiRpc('mobileUpdateSlot', { slot: slotNum, armed: !isArmed });
        } catch (err) {
          window.iglooUI.toast(err.message, 'error');
        }
      }
    });

    const setupBtn = document.createElement('button');
    setupBtn.type = 'button';
    setupBtn.className = 'ghost';
    setupBtn.textContent = 'Setup';
    setupBtn.addEventListener('click', () => {
      const slot = state?.slots?.find(s => s.slot === slotNum);
      if (slot) openSetupModal(slot);
    });
    actions.append(cutBtn, auxBtn, setupBtn);

    card.append(head, viewport, identity, casterStrip, p1Telemetry, audioBox, actions);
    povGrid.appendChild(card);

    const refs = {
      card, numEl, titleEl, livePill, transPill,
      viewport, placeholderEl, clickLayer, clickHint,
      playerIn, teamIn,
      casterStrip, tokLbl, tokVal, genBtn, copyTokBtn, copyUrlBtn, toggleFeedBtn, reloadFeedBtn,
      p1Telemetry, teleVals,
      gameAudio, micAudio,
      cutBtn, auxBtn, setupBtn
    };
    cardEls.set(slotNum, refs);
    return refs;
  }

  function reconcileCards() {
    if (!state || !Array.isArray(state.slots)) return;

    for (const slot of state.slots) {
      const r = ensureCard(slot.slot);
      const isLive = state.activeSlot === slot.slot;
      const mode = slot.ingestMode || 'whip';
      const badgeInfo = slotBadgeInfo(slot);
      const isArmed = slot.armed !== false;
      const url = slot.resolvedEmbedUrl ? String(slot.resolvedEmbedUrl) : '';

      r.card.classList.toggle('is-online', Boolean(slot.connected || badgeInfo.ready));
      r.card.classList.toggle('is-active', isLive);
      r.titleEl.textContent = slot.playerName || slot.label;
      r.livePill.hidden = !isLive;
      r.transPill.className = `transport-pill ${badgeInfo.cls}`;
      r.transPill.textContent = badgeInfo.text;
      r.clickHint.textContent = isLive ? 'ON AIR' : `CUT TO POV 0${slot.slot}`;

      // Keep active typing undisturbed
      if (document.activeElement !== r.playerIn) r.playerIn.value = slot.playerName || '';
      if (document.activeElement !== r.teamIn) r.teamIn.value = slot.teamAbbr || '';

      // Mount one persistent iframe per armed slot — never reload on POV cut or tab switch.
      // For 1-to-1 non-Meshcast whip.vdo.ninja slots, only the single videoOwner tab mounts video so multiple users never steal the feed.
      const isPaused = pausedCardSlots.has(slot.slot);
      const blockedByLease = isDirectWhipSlot(slot) && !hasVideoLease();
      const shouldMount = Boolean(url) && isArmed && !blockedByLease && (isLive || (multiviewEnabled && !isPaused));

      if (shouldMount) {
        const entry = ensureSlotFeed(slot);
        const aud = getFeedAudioState(slot);
        applyIframeAudio(entry.iframe, aud.muted, aud.gain);
      } else {
        unmountSlotFeed(slot.slot);
      }

      if (isLive && shouldMount) {
        r.placeholderEl.hidden = false;
        r.placeholderEl.classList.add('is-onair-mirror');
        r.placeholderEl.textContent = 'ON AIR IN MAIN PROGRAM ↑';
      } else if (shouldMount) {
        r.placeholderEl.hidden = true;
        r.placeholderEl.classList.remove('is-onair-mirror');
      } else {
        r.placeholderEl.hidden = false;
        r.placeholderEl.classList.remove('is-onair-mirror');
        if (blockedByLease && url && isArmed) {
          r.placeholderEl.textContent = 'CONTROL-ONLY (OBS / OTHER OPERATOR HAS VIDEO)';
        } else if (mode === 'p1') {
          r.placeholderEl.textContent = 'NATIVE P1 FEED (OBS ONLY)';
        } else if (!url) {
          r.placeholderEl.textContent = 'NO FEED — CLICK SETUP';
        } else if (!isArmed) {
          r.placeholderEl.textContent = 'DISARMED';
        } else if (!multiviewEnabled) {
          r.placeholderEl.textContent = 'MULTIVIEW OFF';
        } else if (isPaused) {
          r.placeholderEl.textContent = 'FEED PAUSED';
        } else {
          r.placeholderEl.textContent = 'FEED STANDBY';
        }
      }

      // Middle strip (token / embed vs P1 telemetry)
      if (mode === 'whip' || mode === 'vdo_multi' || mode === 'embed') {
        r.casterStrip.hidden = false;
        r.p1Telemetry.hidden = true;
        r.tokLbl.textContent = mode === 'vdo_multi'
          ? 'Multi-Viewer Stream ID'
          : (mode === 'whip' ? 'IglooCaster Token' : 'Embed / WHEP Stream');
        const hasVal = mode === 'embed' ? Boolean(url) : Boolean(slot.whipToken);
        r.tokVal.className = 'caster-token-val' + (hasVal ? '' : ' is-empty');
        r.tokVal.textContent = mode === 'embed'
          ? (url || 'No embed URL set')
          : (slot.whipToken || (mode === 'vdo_multi' ? 'No ID — click Generate' : 'No token — click Generate'));

        r.genBtn.hidden = mode === 'embed';
        r.genBtn.textContent = slot.whipToken
          ? (mode === 'vdo_multi' ? 'New ID' : 'New Token')
          : (mode === 'vdo_multi' ? 'Generate ID' : 'Generate Token');
        r.copyTokBtn.hidden = mode === 'embed' || !slot.whipToken;
        r.copyTokBtn.textContent = mode === 'vdo_multi' ? 'Copy Sender Link' : 'Copy Token';
        r.copyUrlBtn.hidden = !url;
        r.copyUrlBtn.textContent = mode === 'whip' ? 'VDO URL' : (mode === 'vdo_multi' ? 'View URL' : 'Copy URL');
        r.toggleFeedBtn.hidden = !url;
        r.toggleFeedBtn.textContent = isPaused ? 'Show Feed' : 'Hide Feed';
        r.reloadFeedBtn.hidden = !url;
      } else {
        r.casterStrip.hidden = true;
        r.p1Telemetry.hidden = false;
        r.teleVals[0].textContent = slot.connected ? `${(slot.codec || 'h265').toUpperCase()} · ${formatBitrate(slot.bitrateKbps)}` : '—';
        r.teleVals[1].textContent = slot.connected ? `${slot.fps || 0} fps · ${slot.rttMs || 0} ms` : '—';
        r.teleVals[2].textContent = slot.batteryPct !== null ? `${slot.batteryPct}% · ${slot.tempC ?? '—'}°C` : '—';
      }

      // Audio controls
      r.gameAudio.row.querySelector('.audio-label').textContent = mode === 'p1' ? 'Game' : 'Stream';
      r.gameAudio.muteBtn.className = 'audio-mute' + (slot.gameAudioMuted ? ' is-muted' : '');
      r.gameAudio.muteBtn.textContent = slot.gameAudioMuted ? 'Muted' : 'On';
      if (document.activeElement !== r.gameAudio.slider) {
        const g = slot.gameAudioGain ?? 100;
        r.gameAudio.slider.value = String(g);
        r.gameAudio.pct.textContent = `${g}%`;
      }
      r.micAudio.row.hidden = mode !== 'p1';
      if (mode === 'p1') {
        r.micAudio.muteBtn.className = 'audio-mute' + (slot.micAudioMuted ? ' is-muted' : '');
        r.micAudio.muteBtn.textContent = slot.micAudioMuted ? 'Muted' : 'On';
        if (document.activeElement !== r.micAudio.slider) {
          const mg = slot.micAudioGain ?? 100;
          r.micAudio.slider.value = String(mg);
          r.micAudio.pct.textContent = `${mg}%`;
        }
      }

      // Primary actions
      r.cutBtn.className = isLive ? 'primary' : 'subtle';
      r.cutBtn.textContent = isLive ? 'ON AIR (Active)' : `Cut to POV ${slot.slot}`;
      if (mode === 'p1') {
        r.auxBtn.title = 'Request immediate IDR keyframe from P1 phone encoder';
        r.auxBtn.textContent = 'IDR';
      } else {
        r.auxBtn.title = isArmed ? 'Disarm slot to unload iframe from RAM' : 'Arm slot in OBS & Multiviewer';
        r.auxBtn.textContent = isArmed ? 'Armed' : 'Arm';
      }
    }
  }

  function reconcileAll() {
    rafPending = false;
    reconcileProgramMonitor();
    reconcileCards();
    syncFeedPositions();
  }

  function scheduleRender() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(reconcileAll);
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
    const cid = getTabClientId();
    const q = new URLSearchParams({ role: 'dashboard' });
    if (cid) q.set('cid', cid);
    ws = new WebSocket(`${proto}//${location.host}/api/mobile/signal?${q.toString()}`);

    ws.addEventListener('open', () => {
      wsFailures = 0;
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
        if (msg.type === 'mobile_init' && msg.peerId) {
          myPeerId = msg.peerId;
        }
        if ((msg.type === 'mobile_init' || msg.type === 'mobile_state') && msg.state) {
          state = msg.state;
          scheduleRender();
        } else if (msg.type === 'slot_telemetry' && state && msg.data) {
          const idx = state.slots.findIndex(s => s.slot === msg.slot);
          if (idx >= 0) {
            state.slots[idx] = { ...state.slots[idx], ...msg.data };
            scheduleRender();
          }
        }
      } catch (_) {}
    });

    const onDisconnect = () => {
      clearInterval(pingTimer);
      wsFailures += 1;
      signalStatus.textContent = '';
      const dot = document.createElement('i');
      signalStatus.append(dot, 'RECONNECTING...');
      if (wsFailures >= 2) {
        fetch('/api/auth/me', { cache: 'no-store' })
          .then(r => r.json().catch(() => null))
          .then(data => {
            if (data && data.authenticated === false) {
              if (window.top) window.top.location.href = '/login.html';
              else location.href = '/login.html';
            }
          })
          .catch(() => {});
      }
      reconnectTimer = setTimeout(connectSignal, 2000);
    };
    ws.addEventListener('close', onDisconnect);
    ws.addEventListener('error', () => { try { ws.close(); } catch (_) {} });
  }

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(scheduleLayout);
    if (appEl) ro.observe(appEl);
    ro.observe(programViewport);
    ro.observe(povGrid);
  }
  window.addEventListener('resize', scheduleLayout);
  document.addEventListener('fullscreenchange', scheduleLayout);
  window.addEventListener('beforeunload', unmountAllIframes);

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

  toggleProgramAudioBtn.addEventListener('click', () => {
    programAudioMuted = !programAudioMuted;
    const active = state?.activeSlot ? state.slots.find(s => s.slot === state.activeSlot) : null;
    toggleProgramAudioBtn.textContent = `Program Audio: ${programAudioMuted ? 'Muted' : 'ON'}`;
    if (active) {
      const entry = slotFeeds.get(active.slot);
      if (entry?.iframe) {
        const aud = getFeedAudioState(active);
        applyIframeAudio(entry.iframe, aud.muted, aud.gain);
      }
    }
  });

  fullscreenProgramBtn.addEventListener('click', () => {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      const activeEntry = state?.activeSlot ? slotFeeds.get(state.activeSlot) : null;
      const target = activeEntry ? activeEntry.box : programViewport;
      target.requestFullscreen?.().catch(() => {});
    }
  });

  videoLockBtn.addEventListener('click', () => {
    sendWsControl(hasVideoLease() ? 'release_video' : 'claim_video');
  });
  bannerClaimVideoBtn.addEventListener('click', () => sendWsControl('claim_video'));
  bannerReleaseVideoBtn.addEventListener('click', () => sendWsControl('release_video'));

  toggleMultiviewBtn.addEventListener('click', () => {
    multiviewEnabled = !multiviewEnabled;
    scheduleRender();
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
  document.getElementById('copyModalPushBtn').addEventListener('click', (e) => {
    const txt = modalPushUrlBox.textContent.trim();
    if (!txt.startsWith('http')) {
      window.iglooUI.toast('Generate a Stream ID first.', 'error');
      return;
    }
    window.iglooUI.copy(txt, e.currentTarget);
  });
  document.getElementById('copyDirectVdoBtn').addEventListener('click', (e) => {
    const url = buildVdoUrlPreview(
      modalIngestMode.value,
      modalWhipToken.value,
      modalVdoStereo.checked,
      modalVdoBuffer.value,
      modalVdoMeshcast.checked,
      modalVdoCustom.value
    );
    if (!url) {
      window.iglooUI.toast('Generate a Stream Token / ID first.', 'error');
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
          scheduleRender();
        }
      }
      connectSignal();
    } catch (_) {
      window.iglooUI.toast('Could not load Mobile POV state.', 'error');
    }
  })();
})();
