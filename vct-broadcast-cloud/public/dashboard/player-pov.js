'use strict';
(() => {
  const povGrid = document.getElementById('povGrid');
  const programStage = document.getElementById('programStage');
  const programBadge = document.getElementById('programBadge');
  const programLabel = document.getElementById('programLabel');
  const armedBadge = document.getElementById('armedBadge');
  const operatorsBadge = document.getElementById('operatorsBadge');
  const obsBadge = document.getElementById('obsBadge');
  const toggleAllMeshcastBtn = document.getElementById('toggleAllMeshcastBtn');
  const multiUserBanner = document.getElementById('multiUserBanner');
  const multiUserText = document.getElementById('multiUserText');
  const bannerEnableMeshcastBtn = document.getElementById('bannerEnableMeshcastBtn');
  const roomConfigBtn = document.getElementById('roomConfigBtn');
  const toggleProgramAudioBtn = document.getElementById('toggleProgramAudioBtn');
  const fullscreenProgramBtn = document.getElementById('fullscreenProgramBtn');
  const toggleMultiviewBtn = document.getElementById('toggleMultiviewBtn');
  const toggleHudBtn = document.getElementById('toggleHudBtn');
  const togglePoolBtn = document.getElementById('togglePoolBtn');
  const importRosterBtn = document.getElementById('importRosterBtn');
  const generateAllBtn = document.getElementById('generateAllBtn');
  const copyDirectorBtn = document.getElementById('copyDirectorBtn');
  const copyObsOverlayBtn = document.getElementById('copyObsOverlayBtn');
  const signalStatus = document.getElementById('signalStatus');
  const filterBtns = Array.from(document.querySelectorAll('.filter-pill'));

  // Main Program Monitor & Persistent Feed Stage elements
  const appEl = document.querySelector('.app');
  const liveFeedStage = document.getElementById('liveFeedStage');
  const programViewport = document.getElementById('programViewport');
  const programStandby = document.getElementById('programStandby');
  const programStandbyPill = document.getElementById('programStandbyPill');
  const programStandbyTitle = document.getElementById('programStandbyTitle');
  const programStandbySub = document.getElementById('programStandbySub');
  const programHudOverlay = document.getElementById('programHudOverlay');

  // Slot Setup Modal elements
  const slotModal = document.getElementById('slotModal');
  const modalCaptureMode = document.getElementById('modalCaptureMode');
  const modalSide = document.getElementById('modalSide');
  const modalVdoSection = document.getElementById('modalVdoSection');
  const modalCustomSection = document.getElementById('modalCustomSection');
  const modalStreamId = document.getElementById('modalStreamId');
  const modalVdoBuffer = document.getElementById('modalVdoBuffer');
  const modalVdoCustom = document.getElementById('modalVdoCustom');
  const modalVdoStereo = document.getElementById('modalVdoStereo');
  const modalVdoMeshcast = document.getElementById('modalVdoMeshcast');
  const modalArmed = document.getElementById('modalArmed');
  const modalCustomViewUrl = document.getElementById('modalCustomViewUrl');
  const modalCustomArmed = document.getElementById('modalCustomArmed');
  const modalPushUrlBox = document.getElementById('modalPushUrlBox');
  const modalViewUrlBox = document.getElementById('modalViewUrlBox');
  const pinnedSlotUrlBox = document.getElementById('pinnedSlotUrlBox');

  // Room Modal elements
  const roomModal = document.getElementById('roomModal');
  const modalRoomName = document.getElementById('modalRoomName');
  const modalRoomPassword = document.getElementById('modalRoomPassword');
  const modalDirectorUrlBox = document.getElementById('modalDirectorUrlBox');

  let state = null;
  let mobileKey = '';
  let editingSlotNum = null;
  let activeFilter = 'all'; // 'all' | 'left' | 'right'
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

  const pausedCardSlots = new Set();
  const audioDebounce = new Map();
  const cardEls = new Map();
  const slotFeeds = new Map(); // slotNum -> { url, box, iframe, clickLayer, clickHint, timer }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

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
    if (slotNum >= 1 && slotNum <= 10) q.set('slot', String(slotNum));
    const qs = q.toString();
    return `${location.origin}/graphics/player-pov.html${qs ? `?${qs}` : ''}`;
  }

  function previewDirectorUrl(roomName, password) {
    const room = String(roomName || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
    if (!room) return '';
    const parts = [`director=${encodeURIComponent(room)}`];
    const pw = String(password || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
    if (pw) parts.push(`password=${encodeURIComponent(pw)}`);
    return `https://vdo.ninja/?${parts.join('&')}`;
  }

  function previewPushUrl(mode, streamId, roomName, password, label, meshcast = false) {
    if (mode === 'custom') return '';
    const id = String(streamId || '').trim().replace(/[^a-zA-Z0-9_.-]/g, '');
    const room = String(roomName || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
    if (!id || !room) return '';
    const parts = [`push=${encodeURIComponent(id)}`, `room=${encodeURIComponent(room)}`];
    const pw = String(password || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
    if (pw) parts.push(`password=${encodeURIComponent(pw)}`);
    const cleanLabel = String(label || '').trim().slice(0, 32);
    if (cleanLabel) parts.push(`label=${encodeURIComponent(cleanLabel)}`);
    if (mode === 'screen') parts.push('screenshare', 'quality=0', 'stereo=1', 'autostart');
    else if (mode === 'webcam') parts.push('webcam', 'quality=1', 'noaudio');
    else parts.push('quality=0', 'stereo=1');
    if (meshcast) parts.push('meshcast');
    return `https://vdo.ninja/?${parts.join('&')}`;
  }

  function previewViewUrl(mode, streamId, roomName, password, stereo, buffer, meshcast, customQuery) {
    if (mode === 'custom') return '';
    const id = String(streamId || '').trim().replace(/[^a-zA-Z0-9_.-]/g, '');
    const room = String(roomName || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
    if (!id || !room) return '';
    const parts = [`view=${encodeURIComponent(id)}`, `room=${encodeURIComponent(room)}`, 'solo', 'cleanoutput', 'autostart'];
    const pw = String(password || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
    if (pw) parts.push(`password=${encodeURIComponent(pw)}`);
    if (stereo && mode !== 'webcam') parts.push('stereo=1');
    if (buffer && buffer !== 'off') parts.push(`buffer=${buffer}`);
    if (meshcast) parts.push('meshcast');
    const extra = String(customQuery || '').trim().replace(/^[?&]+/, '');
    if (extra) parts.push(extra);
    return `https://vdo.ninja/?${parts.join('&')}`;
  }

  function slotBadgeInfo(slot) {
    const mode = slot.captureMode || 'webcam';
    const isArmed = slot.armed !== false;
    const hasUrl = Boolean(slot.resolvedViewUrl);
    if (!hasUrl) return { text: 'NO LINK', cls: 'offline', ready: false };
    const stateTxt = isArmed ? 'ARMED' : 'IDLE';
    if (mode === 'webcam') return { text: `CAM · ${stateTxt}`, cls: isArmed ? 'webcam' : 'offline', ready: isArmed };
    if (mode === 'screen') return { text: `SCREEN · ${stateTxt}`, cls: isArmed ? 'screen' : 'offline', ready: isArmed };
    if (mode === 'both') return { text: `VDO · ${stateTxt}`, cls: isArmed ? 'both' : 'offline', ready: isArmed };
    return { text: `CUSTOM · ${stateTxt}`, cls: isArmed ? 'custom' : 'offline', ready: isArmed };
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
      muted: programAudioMuted || Boolean(slot.audioMuted),
      gain: slot.audioGain ?? 100
    };
  }

  function ensureSlotFeed(slot) {
    const url = slot.resolvedViewUrl ? String(slot.resolvedViewUrl) : '';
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
    clickLayer.title = `Click to cut P${pad2(slot.slot)} ON AIR`;
    const clickHint = document.createElement('span');
    clickHint.className = 'slot-click-hint';
    clickHint.textContent = `CUT TO P${pad2(slot.slot)}`;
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
      entry.clickHint.textContent = `CUT TO P${pad2(slotNum)}`;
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

  function refreshModalPreviews() {
    const mode = modalCaptureMode.value;
    const slot = editingSlotNum ? state?.slots?.find(s => s.slot === editingSlotNum) : null;
    const room = state?.roomName || '';
    const pw = state?.roomPassword || '';
    const pushUrl = previewPushUrl(mode, modalStreamId.value, room, pw, slot?.playerName || slot?.label || '', modalVdoMeshcast.checked);
    const viewUrl = previewViewUrl(
      mode,
      modalStreamId.value,
      room,
      pw,
      modalVdoStereo.checked,
      modalVdoBuffer.value,
      modalVdoMeshcast.checked,
      modalVdoCustom.value
    );
    modalPushUrlBox.textContent = pushUrl || 'Generate or enter a Stream ID above to create the Player Push Link.';
    modalViewUrlBox.textContent = viewUrl || 'Generate or enter a Stream ID above to create the VDO.Ninja View URL.';
  }

  function syncSlotModalSections() {
    const isCustom = modalCaptureMode.value === 'custom';
    modalVdoSection.hidden = isCustom;
    modalCustomSection.hidden = !isCustom;
    refreshModalPreviews();
  }

  function openSlotModal(slot) {
    editingSlotNum = slot.slot;
    document.getElementById('slotModalTitle').textContent = `Configure P${pad2(slot.slot)} (${slot.playerName || slot.label})`;
    modalCaptureMode.value = slot.captureMode || 'webcam';
    modalSide.value = slot.side === 'right' ? 'right' : 'left';
    modalStreamId.value = slot.streamId || '';
    modalVdoBuffer.value = String(slot.vdoBuffer ?? '0');
    modalVdoCustom.value = slot.vdoCustomQuery || '';
    modalVdoStereo.checked = slot.vdoStereo !== false;
    modalVdoMeshcast.checked = Boolean(slot.vdoMeshcast);
    modalArmed.checked = slot.armed !== false;
    modalCustomViewUrl.value = slot.customViewUrl || '';
    modalCustomArmed.checked = slot.armed !== false;
    pinnedSlotUrlBox.textContent = buildObsOverlayUrl(slot.slot);
    syncSlotModalSections();
    slotModal.hidden = false;
  }

  function openRoomModal() {
    modalRoomName.value = state?.roomName || '';
    modalRoomPassword.value = state?.roomPassword || '';
    modalDirectorUrlBox.textContent = previewDirectorUrl(modalRoomName.value, modalRoomPassword.value) || '—';
    roomModal.hidden = false;
  }

  function renderProgramBar(active) {
    const isLeft = active?.side === 'left';
    programStage.classList.toggle('has-live', Boolean(active));
    programStage.classList.toggle('side-left', Boolean(active && isLeft));
    programBadge.classList.toggle('active', Boolean(active));
    programBadge.textContent = active ? `ON AIR · P${pad2(active.slot)}` : 'OFF AIR';
    if (active) {
      const info = slotBadgeInfo(active);
      programLabel.textContent = `${active.playerName || active.label}${active.teamAbbr ? ` (${active.teamAbbr})` : ''} · ${info.text}`;
    } else {
      programLabel.textContent = 'Select a player slot below or press keys 1–9 (0 for P10) to cut live.';
    }

    const armedCount = state?.armedStreams || 0;
    armedBadge.textContent = `${armedCount} / ${state?.slotCount || 10} Armed`;
    armedBadge.className = 'ig-badge ' + (armedCount > 0 ? 'ig-badge-ok' : '');

    const opsCount = state?.dashboardsConnected || 1;
    operatorsBadge.textContent = `Operators: ${opsCount}`;
    operatorsBadge.className = 'ig-badge ' + (opsCount > 1 ? 'ig-badge-warn' : '');

    const totalObs = state?.viewersConnected || 0;
    obsBadge.textContent = totalObs > 0 ? `OBS Receivers: Live (${totalObs})` : 'OBS Overlay: Waiting';
    obsBadge.className = 'ig-badge ' + (totalObs > 0 ? 'ig-badge-ok' : 'ig-badge-warn');

    const allMesh = Boolean(state?.allMeshcast);
    toggleAllMeshcastBtn.textContent = `Multi-Viewer Meshcast: ${allMesh ? 'ON' : 'OFF'}`;

    const showMultiBanner = !allMesh && (opsCount > 1 || totalObs > 0);
    multiUserBanner.hidden = !showMultiBanner;
    if (showMultiBanner) {
      multiUserText.textContent = `${opsCount} operator(s) / ${totalObs} OBS receiver(s) connected. Enable Meshcast Relay so each player only uploads 1 stream and every operator + OBS can watch simultaneously.`;
    }

    roomConfigBtn.textContent = state?.roomName ? `Room: ${state.roomName}` : 'Room: —';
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
    programHudOverlay.classList.toggle('side-left', active.side === 'left');
    const pill = document.createElement('span');
    pill.className = 'hud-pill-live';
    pill.textContent = `ON AIR · P${pad2(active.slot)}`;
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

    const targetUrl = active?.resolvedViewUrl ? String(active.resolvedViewUrl) : '';
    if (!targetUrl) {
      programStandby.hidden = false;
      if (!active) {
        programStandbyPill.textContent = 'PROGRAM STANDBY';
        programStandbyTitle.textContent = 'OFF AIR';
        programStandbySub.textContent = 'Click any live player feed below or press keys 1–9 (0 for P10) to cut straight to Program.';
      } else {
        programStandbyPill.textContent = `P${pad2(active.slot)} · NO LINK`;
        programStandbyTitle.textContent = `${active.playerName || active.label}`;
        programStandbySub.textContent = 'Click Generate or Setup on this slot to create a VDO.Ninja player link.';
      }
      renderProgramHud(null);
      return;
    }

    programStandby.hidden = true;
    renderProgramHud(active);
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
    numEl.textContent = pad2(slotNum);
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
    clickLayer.title = `Click to cut P${pad2(slotNum)} ON AIR`;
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
      apiRpc('playerPovUpdateSlot', {
        slot: slotNum,
        playerName: playerIn.value.trim(),
        teamAbbr: teamIn.value.trim().toUpperCase()
      }).catch(err => window.iglooUI.toast(err.message, 'error'));
    };
    playerIn.addEventListener('change', saveIdentity);
    teamIn.addEventListener('change', saveIdentity);
    identity.append(playerIn, teamIn);

    // VDO.Ninja Quick Strip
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

    const copyPushBtn = document.createElement('button');
    copyPushBtn.type = 'button';
    copyPushBtn.className = 'primary';
    copyPushBtn.textContent = 'Copy Player Link';
    copyPushBtn.addEventListener('click', () => {
      const slot = state?.slots?.find(s => s.slot === slotNum);
      if (slot?.resolvedPushUrl) {
        window.iglooUI.copy(slot.resolvedPushUrl, copyPushBtn);
      }
    });

    const copyViewBtn = document.createElement('button');
    copyViewBtn.type = 'button';
    copyViewBtn.className = 'subtle';
    copyViewBtn.textContent = 'View URL';
    copyViewBtn.addEventListener('click', () => {
      const slot = state?.slots?.find(s => s.slot === slotNum);
      if (slot?.resolvedViewUrl) window.iglooUI.copy(slot.resolvedViewUrl, copyViewBtn);
    });

    const genBtn = document.createElement('button');
    genBtn.type = 'button';
    genBtn.className = 'ghost';
    genBtn.addEventListener('click', async () => {
      try {
        const res = await apiRpc('playerPovGenerateSlot', { slot: slotNum });
        window.iglooUI.toast(`Generated P${pad2(slotNum)} Stream ID: ${res.streamId}`, 'ok', 2600);
      } catch (err) {
        window.iglooUI.toast(err.message, 'error');
      }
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
    reloadFeedBtn.title = 'Force-reload this VDO.Ninja feed';
    reloadFeedBtn.textContent = '↻ Reload';
    reloadFeedBtn.addEventListener('click', () => {
      const slot = state?.slots?.find(s => s.slot === slotNum);
      if (!slot || !slot.resolvedViewUrl) return;
      unmountSlotFeed(slotNum);
      pausedCardSlots.delete(slotNum);
      scheduleRender();
    });

    miniBtns.append(copyPushBtn, copyViewBtn, genBtn, toggleFeedBtn, reloadFeedBtn);
    casterStrip.append(tokRow, miniBtns);

    // Audio Row
    const audioBox = document.createElement('div');
    audioBox.className = 'pov-audio';
    const audioRow = document.createElement('div');
    audioRow.className = 'audio-row';
    const audioLbl = document.createElement('span');
    audioLbl.className = 'audio-label';
    audioLbl.textContent = 'Audio';
    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = 'audio-mute';
    muteBtn.addEventListener('click', async () => {
      const slot = state?.slots?.find(s => s.slot === slotNum);
      if (!slot) return;
      try {
        await apiRpc('playerPovSetAudio', { slot: slotNum, audioMuted: !slot.audioMuted });
      } catch (err) {
        window.iglooUI.toast(err.message, 'error');
      }
    });
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '150';
    slider.className = 'audio-slider';
    slider.setAttribute('aria-label', `Audio gain for player slot ${slotNum}`);
    const pct = document.createElement('span');
    pct.className = 'audio-pct';
    slider.addEventListener('input', () => {
      pct.textContent = `${slider.value}%`;
      clearTimeout(audioDebounce.get(slotNum));
      audioDebounce.set(slotNum, setTimeout(() => {
        apiRpc('playerPovSetAudio', { slot: slotNum, audioGain: Number(slider.value) })
          .catch(err => window.iglooUI.toast(err.message, 'error'));
      }, 120));
    });
    audioRow.append(audioLbl, muteBtn, slider, pct);
    audioBox.appendChild(audioRow);

    // Actions
    const actions = document.createElement('div');
    actions.className = 'pov-actions';
    const cutBtn = document.createElement('button');
    cutBtn.type = 'button';
    cutBtn.addEventListener('click', () => cutToSlot(slotNum));

    const armBtn = document.createElement('button');
    armBtn.type = 'button';
    armBtn.className = 'ghost';
    armBtn.addEventListener('click', async () => {
      const slot = state?.slots?.find(s => s.slot === slotNum);
      if (!slot) return;
      try {
        await apiRpc('playerPovUpdateSlot', { slot: slotNum, armed: !(slot.armed !== false) });
      } catch (err) {
        window.iglooUI.toast(err.message, 'error');
      }
    });

    const setupBtn = document.createElement('button');
    setupBtn.type = 'button';
    setupBtn.className = 'ghost';
    setupBtn.textContent = 'Setup';
    setupBtn.addEventListener('click', () => {
      const slot = state?.slots?.find(s => s.slot === slotNum);
      if (slot) openSlotModal(slot);
    });
    actions.append(cutBtn, armBtn, setupBtn);

    card.append(head, viewport, identity, casterStrip, audioBox, actions);
    povGrid.appendChild(card);

    const refs = {
      card, numEl, titleEl, livePill, transPill,
      viewport, placeholderEl, clickLayer, clickHint,
      playerIn, teamIn,
      tokLbl, tokVal, copyPushBtn, copyViewBtn, genBtn, toggleFeedBtn, reloadFeedBtn,
      muteBtn, slider, pct,
      cutBtn, armBtn, setupBtn
    };
    cardEls.set(slotNum, refs);
    return refs;
  }

  function reconcileCards() {
    if (!state || !Array.isArray(state.slots)) return;

    for (const slot of state.slots) {
      const r = ensureCard(slot.slot);
      const isLeft = slot.side !== 'right';
      const isLive = state.activeSlot === slot.slot;
      const mode = slot.captureMode || 'webcam';
      const badgeInfo = slotBadgeInfo(slot);
      const isArmed = slot.armed !== false;
      const url = slot.resolvedViewUrl ? String(slot.resolvedViewUrl) : '';
      const pushUrl = slot.resolvedPushUrl ? String(slot.resolvedPushUrl) : '';
      const filteredOut = activeFilter !== 'all' && slot.side !== activeFilter;

      r.card.hidden = filteredOut;
      r.card.classList.toggle('is-side-left', isLeft);
      r.card.classList.toggle('is-side-right', !isLeft);
      r.card.classList.toggle('is-online', badgeInfo.ready);
      r.card.classList.toggle('is-active', isLive);
      r.titleEl.textContent = slot.playerName || slot.label;
      r.livePill.hidden = !isLive;
      r.transPill.className = `transport-pill ${badgeInfo.cls}`;
      r.transPill.textContent = badgeInfo.text;
      r.clickHint.textContent = isLive ? 'ON AIR' : `CUT TO P${pad2(slot.slot)}`;

      if (document.activeElement !== r.playerIn) r.playerIn.value = slot.playerName || '';
      if (document.activeElement !== r.teamIn) r.teamIn.value = slot.teamAbbr || '';

      // Mount one persistent iframe per armed slot — never reload on POV cut, team filter, or tab switch
      const isPaused = pausedCardSlots.has(slot.slot);
      const shouldMount = Boolean(url) && isArmed && (isLive || (multiviewEnabled && !isPaused));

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
        if (!url) {
          r.placeholderEl.textContent = 'NO LINK — CLICK GENERATE';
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

      // VDO.Ninja strip
      r.tokLbl.textContent = mode === 'custom' ? 'Custom View URL' : 'VDO Stream ID';
      const hasDisplay = mode === 'custom' ? Boolean(url) : Boolean(slot.streamId);
      r.tokVal.className = 'caster-token-val' + (hasDisplay ? '' : ' is-empty');
      r.tokVal.textContent = mode === 'custom'
        ? (url || 'No view URL set')
        : (slot.streamId || 'No link — click Generate');

      r.copyPushBtn.hidden = !pushUrl;
      r.copyViewBtn.hidden = !url;
      r.genBtn.hidden = mode === 'custom';
      r.genBtn.textContent = slot.streamId ? 'New ID' : 'Generate';
      r.toggleFeedBtn.hidden = !url;
      r.toggleFeedBtn.textContent = isPaused ? 'Show Feed' : 'Hide Feed';
      r.reloadFeedBtn.hidden = !url;

      // Audio controls
      r.muteBtn.className = 'audio-mute' + (slot.audioMuted ? ' is-muted' : '');
      r.muteBtn.textContent = slot.audioMuted ? 'Muted' : 'On';
      if (document.activeElement !== r.slider) {
        const g = slot.audioGain ?? 100;
        r.slider.value = String(g);
        r.pct.textContent = `${g}%`;
      }

      // Action row
      r.cutBtn.className = isLive ? 'primary' : 'subtle';
      r.cutBtn.textContent = isLive ? 'ON AIR (Active)' : `Cut to P${pad2(slot.slot)}`;
      r.armBtn.title = isArmed ? 'Disarm slot to free RAM' : 'Arm slot in OBS & Multiviewer';
      r.armBtn.textContent = isArmed ? 'Armed' : 'Arm';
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
      await apiRpc('playerPovSetActive', { slot: slotNum });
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
    ws = new WebSocket(`${proto}//${location.host}/api/player-pov/signal?${q.toString()}`);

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
        if ((msg.type === 'player_pov_init' || msg.type === 'player_pov_state') && msg.state) {
          state = msg.state;
          scheduleRender();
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

  // Hotkeys: 1-9 = P1-P9, 0 = P10, Backspace = Off Air
  document.addEventListener('keydown', (e) => {
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!slotModal.hidden || !roomModal.hidden) {
      if (e.key === 'Escape') {
        slotModal.hidden = true;
        roomModal.hidden = true;
      }
      return;
    }
    if (e.key >= '1' && e.key <= '9') {
      cutToSlot(Number(e.key));
    } else if (e.key === '0') {
      cutToSlot(10);
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      cutToSlot(0);
    }
  });

  // Team Filter Tabs
  for (const btn of filterBtns) {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter || 'all';
      for (const b of filterBtns) b.classList.toggle('is-active', b === btn);
      scheduleRender();
    });
  }

  // Top Header Controls
  importRosterBtn.addEventListener('click', async () => {
    try {
      await apiRpc('playerPovImportRoster', {});
      window.iglooUI.toast('Imported Team A & Team B rosters from active Scoreboard match.', 'ok', 2800);
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  });

  generateAllBtn.addEventListener('click', async () => {
    try {
      const res = await apiRpc('playerPovGenerateAll', { force: false });
      const msg = res.generated > 0
        ? `Generated ${res.generated} VDO.Ninja player link${res.generated === 1 ? '' : 's'}.`
        : 'All non-custom slots already have Stream IDs.';
      window.iglooUI.toast(msg, 'ok', 2600);
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  });

  copyDirectorBtn.addEventListener('click', (e) => {
    if (state?.directorUrl) window.iglooUI.copy(state.directorUrl, e.currentTarget);
  });

  copyObsOverlayBtn.addEventListener('click', (e) => {
    window.iglooUI.copy(buildObsOverlayUrl(0), e.currentTarget);
  });

  // Program Bar Controls
  roomConfigBtn.addEventListener('click', openRoomModal);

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
      document.exitFullscreen().catch(() => {});
    } else {
      const activeEntry = state?.activeSlot ? slotFeeds.get(state.activeSlot) : null;
      const target = activeEntry ? activeEntry.box : programViewport;
      if (target.requestFullscreen) target.requestFullscreen().catch(() => {});
    }
  });

  toggleAllMeshcastBtn.addEventListener('click', async () => {
    try {
      const next = !Boolean(state?.allMeshcast);
      await apiRpc('playerPovSetAllMeshcast', { enabled: next });
      window.iglooUI.toast(
        next ? 'Enabled Meshcast relay on all player push & view links (resend updated links to players).' : 'Disabled Meshcast relay on player slots.',
        'ok',
        3400
      );
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  });

  bannerEnableMeshcastBtn.addEventListener('click', async () => {
    try {
      await apiRpc('playerPovSetAllMeshcast', { enabled: true });
      window.iglooUI.toast('Multi-Viewer Meshcast enabled on all player slots!', 'ok', 3200);
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  });

  toggleMultiviewBtn.addEventListener('click', () => {
    multiviewEnabled = !multiviewEnabled;
    scheduleRender();
  });

  toggleHudBtn.addEventListener('click', async () => {
    try {
      await apiRpc('playerPovSetConfig', { showHud: !(state?.showHud !== false) });
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  });

  togglePoolBtn.addEventListener('click', async () => {
    try {
      await apiRpc('playerPovSetConfig', { standbyPool: !(state?.standbyPool !== false) });
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  });

  document.getElementById('clearPovBtn').addEventListener('click', () => cutToSlot(0));

  // Slot Modal Events
  modalCaptureMode.addEventListener('change', syncSlotModalSections);
  for (const el of [modalStreamId, modalVdoBuffer, modalVdoCustom, modalVdoStereo, modalVdoMeshcast]) {
    el.addEventListener('input', refreshModalPreviews);
    el.addEventListener('change', refreshModalPreviews);
  }

  document.getElementById('genModalStreamIdBtn').addEventListener('click', async () => {
    if (!editingSlotNum) return;
    try {
      const res = await apiRpc('playerPovGenerateSlot', { slot: editingSlotNum });
      modalStreamId.value = res.streamId;
      modalCaptureMode.value = res.slot.captureMode || 'webcam';
      modalArmed.checked = true;
      syncSlotModalSections();
      window.iglooUI.toast('Generated new VDO.Ninja Stream ID.', 'ok', 2000);
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  });

  document.getElementById('copyModalStreamIdBtn').addEventListener('click', (e) => {
    if (modalStreamId.value.trim()) window.iglooUI.copy(modalStreamId.value.trim(), e.currentTarget);
  });
  document.getElementById('copyModalPushBtn').addEventListener('click', (e) => {
    const txt = modalPushUrlBox.textContent.trim();
    if (txt.startsWith('http')) window.iglooUI.copy(txt, e.currentTarget);
  });
  document.getElementById('copyModalViewBtn').addEventListener('click', (e) => {
    const txt = modalViewUrlBox.textContent.trim();
    if (txt.startsWith('http')) window.iglooUI.copy(txt, e.currentTarget);
  });
  document.getElementById('copyPinnedSlotBtn').addEventListener('click', (e) => {
    window.iglooUI.copy(pinnedSlotUrlBox.textContent, e.currentTarget);
  });

  document.getElementById('saveSlotModalBtn').addEventListener('click', async () => {
    if (!editingSlotNum) return;
    const mode = modalCaptureMode.value;
    const armed = mode === 'custom' ? modalCustomArmed.checked : modalArmed.checked;
    try {
      await apiRpc('playerPovUpdateSlot', {
        slot: editingSlotNum,
        side: modalSide.value,
        captureMode: mode,
        streamId: modalStreamId.value.trim(),
        vdoBuffer: modalVdoBuffer.value,
        vdoCustomQuery: modalVdoCustom.value.trim(),
        vdoStereo: modalVdoStereo.checked,
        vdoMeshcast: modalVdoMeshcast.checked,
        customViewUrl: modalCustomViewUrl.value.trim(),
        armed
      });
      slotModal.hidden = true;
      window.iglooUI.toast(`Saved P${pad2(editingSlotNum)} settings.`, 'ok', 2200);
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  });

  document.getElementById('resetSlotBtn').addEventListener('click', async () => {
    if (!editingSlotNum) return;
    try {
      await apiRpc('playerPovClearSlot', { slot: editingSlotNum });
      slotModal.hidden = true;
      window.iglooUI.toast(`Cleared P${pad2(editingSlotNum)}.`, 'ok', 2000);
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  });

  document.getElementById('closeSlotModal').addEventListener('click', () => { slotModal.hidden = true; });
  slotModal.addEventListener('click', (e) => { if (e.target === slotModal) slotModal.hidden = true; });

  // Room Modal Events
  for (const el of [modalRoomName, modalRoomPassword]) {
    el.addEventListener('input', () => {
      modalDirectorUrlBox.textContent = previewDirectorUrl(modalRoomName.value, modalRoomPassword.value) || 'Auto-generates on save';
    });
  }
  document.getElementById('copyModalDirectorBtn').addEventListener('click', (e) => {
    const txt = modalDirectorUrlBox.textContent.trim();
    if (txt.startsWith('http')) window.iglooUI.copy(txt, e.currentTarget);
  });
  document.getElementById('saveRoomModalBtn').addEventListener('click', async () => {
    try {
      await apiRpc('playerPovSetConfig', {
        roomName: modalRoomName.value.trim(),
        roomPassword: modalRoomPassword.value.trim()
      });
      roomModal.hidden = true;
      window.iglooUI.toast('Updated VDO.Ninja room settings.', 'ok', 2200);
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  });
  document.getElementById('closeRoomModal').addEventListener('click', () => { roomModal.hidden = true; });
  roomModal.addEventListener('click', (e) => { if (e.target === roomModal) roomModal.hidden = true; });

  // Boot
  (async () => {
    try {
      const meRes = await fetch('/api/auth/me', { cache: 'no-store' });
      const me = await meRes.json().catch(() => ({}));
      mobileKey = me?.user?.mobileKey || '';
    } catch (_) {}

    try {
      const res = await fetch('/api/player-pov/state', { cache: 'no-store' });
      if (res.ok) {
        const body = await res.json();
        if (body?.state) {
          state = body.state;
          scheduleRender();
        }
      }
    } catch (_) {}
    connectSignal();
  })();
})();
