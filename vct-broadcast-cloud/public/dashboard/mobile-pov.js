'use strict';
(() => {
  const SLOT_COUNT = 8;
  const $ = (id) => document.getElementById(id);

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

  function getClientId() {
    const key = 'igloo_mob_dash_cid';
    try {
      let id = sessionStorage.getItem(key);
      if (!id) {
        id = `mc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
        sessionStorage.setItem(key, id);
      }
      return id;
    } catch (_) {
      return `mc_${Math.random().toString(36).slice(2, 10)}`;
    }
  }

  const clientId = getClientId();
  let state = null;
  let mobileKey = '';
  let ws = null;
  let pingTimer = null;
  let reconnectTimer = null;
  let wsFailures = 0;

  // Local view controls (per-operator, do not affect other operators)
  let multiviewOn = true;
  let programAudioOn = false;
  const hiddenSlots = new Set(); // slot nums manually hidden locally

  // Modals
  let editingSlot = 0;
  const debounceTimers = new Map();

  // Persistent single-iframe stage
  const directorApp = $('directorApp');
  const programViewport = $('programViewport');
  const programStandby = $('programStandby');
  const programHudOverlay = $('programHudOverlay');
  const povGrid = $('povGrid');
  const liveFeedStage = $('liveFeedStage');

  const cardRefs = new Map(); // slot -> { card, numEl, titleEl, pillEl, telPillEl, viewport, msgEl, ignInput, tagInput, tokenEl, genBtn, hideBtn, muteBtn, slider, pctEl, cutBtn, armBtn }
  const feedBoxes = new Map(); // slot -> { box, iframe, shield, url }
  let layoutRaf = 0;

  function setSignalStatus(text, tone = 'ok') {
    const el = $('signalStatus');
    if (!el) return;
    el.classList.remove('is-warn', 'is-err');
    if (tone === 'warn') el.classList.add('is-warn');
    if (tone === 'err') el.classList.add('is-err');
    el.innerHTML = '';
    el.appendChild(document.createElement('i'));
    el.appendChild(document.createTextNode(text));
  }

  async function rpc(name, payload = {}) {
    return window.nodecg.sendMessage(name, payload);
  }

  async function fetchCurrentUserKey() {
    try {
      const res = await fetch('/api/auth/me', { cache: 'no-store' });
      if (res.status === 401) {
        location.href = `/login.html?next=${encodeURIComponent(location.pathname + location.search)}`;
        return false;
      }
      if (!res.ok) return true;
      const body = await res.json();
      if (body?.user?.mobileKey) mobileKey = body.user.mobileKey;
      return true;
    } catch (_) {
      return true;
    }
  }

  function buildObsOverlayUrl(pinnedSlot = 0) {
    const q = new URLSearchParams();
    if (mobileKey) q.set('key', mobileKey);
    if (pinnedSlot >= 1 && pinnedSlot <= SLOT_COUNT) q.set('slot', String(pinnedSlot));
    const qs = q.toString();
    return `${location.origin}/graphics/mobile-pov.html${qs ? `?${qs}` : ''}`;
  }

  function slotDisplayName(slot) {
    const ign = String(slot.playerName || '').trim();
    const tag = String(slot.teamAbbr || '').trim().toUpperCase();
    if (ign && tag) return `${tag} ${ign}`;
    if (ign) return ign;
    return slot.label || `POV ${slot.slot}`;
  }

  function sendIframeAudio(entry, muted, gainPct = 100, force = false) {
    if (!entry || !entry.iframe || !entry.iframe.contentWindow) return;
    const isMuted = Boolean(muted);
    const gain = Number(gainPct ?? 100);
    if (!force && entry.lastMuted === isMuted && entry.lastGain === gain) return;
    entry.lastMuted = isMuted;
    entry.lastGain = gain;
    try {
      const vol = isMuted ? 0 : Math.max(0, Math.min(1.5, gain / 100));
      entry.iframe.contentWindow.postMessage({ mute: isMuted }, '*');
      entry.iframe.contentWindow.postMessage({ volume: vol }, '*');
    } catch (_) {}
  }

  function destroyFeedBox(slotNum) {
    const entry = feedBoxes.get(slotNum);
    if (!entry) return;
    entry.iframe.onload = null;
    entry.iframe.src = 'about:blank';
    entry.box.remove();
    feedBoxes.delete(slotNum);
  }

  function createFeedBox(slotNum, url) {
    const box = document.createElement('div');
    box.className = 'live-feed-box is-parked';
    box.dataset.slot = String(slotNum);

    const iframe = document.createElement('iframe');
    iframe.className = 'live-feed-iframe';
    iframe.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media';
    iframe.referrerPolicy = 'no-referrer';
    iframe.src = url;

    const shield = document.createElement('button');
    shield.type = 'button';
    shield.className = 'live-feed-click-shield';
    shield.title = `Cut POV ${slotNum} to ON AIR`;
    const shieldLabel = document.createElement('span');
    shieldLabel.textContent = `CUT TO POV ${slotNum}`;
    shield.appendChild(shieldLabel);
    shield.addEventListener('click', () => {
      if (state && state.activeSlot !== slotNum) cutToSlot(slotNum);
    });

    const entry = { box, iframe, shield, url, lastMuted: null, lastGain: null };
    iframe.addEventListener('load', () => {
      if (!state) return;
      const slot = state.slots[slotNum - 1];
      if (!slot) return;
      const isActive = state.activeSlot === slotNum;
      const muted = !isActive || !programAudioOn || Boolean(slot.gameAudioMuted);
      sendIframeAudio(entry, muted, slot.gameAudioGain, true);
    });

    box.append(iframe, shield);
    liveFeedStage.appendChild(box);
    feedBoxes.set(slotNum, entry);
    return entry;
  }

  function syncFeedPool() {
    if (!state) return;
    for (let i = 1; i <= SLOT_COUNT; i++) {
      const slot = state.slots[i - 1];
      const url = safeHttpUrl(slot?.resolvedEmbedUrl);
      const isActive = state.activeSlot === i;
      const isHidden = hiddenSlots.has(i);
      const shouldExist = Boolean(url) && (isActive || (Boolean(slot.armed) && multiviewOn && !isHidden));

      const existing = feedBoxes.get(i);
      if (!shouldExist) {
        if (existing) destroyFeedBox(i);
        continue;
      }
      if (existing && existing.url !== url) {
        destroyFeedBox(i);
      }
      const entry = feedBoxes.get(i) || createFeedBox(i, url);
      const muted = !isActive || !programAudioOn || Boolean(slot.gameAudioMuted);
      sendIframeAudio(entry, muted, slot.gameAudioGain);
    }
    scheduleLayout();
  }

  function reloadSlotFeed(slotNum) {
    if (!state) return;
    const slot = state.slots[slotNum - 1];
    const url = safeHttpUrl(slot?.resolvedEmbedUrl);
    if (!url) {
      window.iglooUI.toast(`POV ${slotNum} has no link yet. Click Generate first.`, 'error');
      return;
    }
    hiddenSlots.delete(slotNum);
    destroyFeedBox(slotNum);
    createFeedBox(slotNum, url);
    render();
    window.iglooUI.toast(`Reloaded POV ${slotNum} feed.`, 'ok', 1800);
  }

  function placeBox(entry, rect, appRect, isProgram) {
    const x = Math.round(rect.left - appRect.left);
    const y = Math.round(rect.top - appRect.top);
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (w < 8 || h < 8) {
      entry.box.classList.add('is-parked');
      entry.box.classList.remove('is-program');
      return;
    }
    entry.box.classList.remove('is-parked');
    entry.box.classList.toggle('is-program', isProgram);
    entry.box.style.left = `${x}px`;
    entry.box.style.top = `${y}px`;
    entry.box.style.width = `${w}px`;
    entry.box.style.height = `${h}px`;
  }

  function layoutFeeds() {
    layoutRaf = 0;
    if (!state) return;
    const appRect = directorApp.getBoundingClientRect();
    const progRect = programViewport.getBoundingClientRect();

    for (const [slotNum, entry] of feedBoxes.entries()) {
      const isActive = state.activeSlot === slotNum;
      if (isActive) {
        placeBox(entry, progRect, appRect, true);
        continue;
      }
      if (!multiviewOn || hiddenSlots.has(slotNum)) {
        entry.box.classList.add('is-parked');
        entry.box.classList.remove('is-program');
        continue;
      }
      const ref = cardRefs.get(slotNum);
      if (!ref) {
        entry.box.classList.add('is-parked');
        continue;
      }
      const cardRect = ref.viewport.getBoundingClientRect();
      placeBox(entry, cardRect, appRect, false);
    }
  }

  function scheduleLayout() {
    if (layoutRaf) return;
    layoutRaf = requestAnimationFrame(layoutFeeds);
  }

  function buildGridOnce() {
    if (cardRefs.size === SLOT_COUNT) return;
    povGrid.innerHTML = '';

    for (let i = 1; i <= SLOT_COUNT; i++) {
      const card = document.createElement('article');
      card.className = 'pov-card';
      card.dataset.slot = String(i);

      const head = document.createElement('div');
      head.className = 'card-head';
      const headLeft = document.createElement('div');
      headLeft.className = 'card-head-left';
      const numEl = document.createElement('span');
      numEl.className = 'slot-num';
      numEl.textContent = String(i).padStart(2, '0');
      const titleEl = document.createElement('span');
      titleEl.className = 'card-title';
      titleEl.textContent = `POV ${i}`;
      headLeft.append(numEl, titleEl);

      const badges = document.createElement('div');
      badges.className = 'card-badges';
      const telPillEl = document.createElement('span');
      telPillEl.className = 'slot-pill is-tel';
      telPillEl.hidden = true;
      const pillEl = document.createElement('span');
      pillEl.className = 'slot-pill';
      pillEl.textContent = 'NO LINK';
      badges.append(telPillEl, pillEl);
      head.append(headLeft, badges);

      const viewport = document.createElement('div');
      viewport.className = 'slot-live-viewport';
      const msgEl = document.createElement('div');
      msgEl.className = 'viewport-msg';
      msgEl.textContent = 'NO LINK — CLICK GENERATE';
      viewport.appendChild(msgEl);
      viewport.addEventListener('click', () => {
        if (!state) return;
        const slot = state.slots[i - 1];
        if (slot?.resolvedEmbedUrl && state.activeSlot !== i) {
          cutToSlot(i);
        } else if (!slot?.resolvedEmbedUrl) {
          generateSlot(i);
        }
      });

      const metaRow = document.createElement('div');
      metaRow.className = 'meta-row';
      const ignInput = document.createElement('input');
      ignInput.type = 'text';
      ignInput.maxLength = 32;
      ignInput.placeholder = `Player ${i} IGN`;
      ignInput.setAttribute('aria-label', `POV ${i} Player IGN`);
      const tagInput = document.createElement('input');
      tagInput.type = 'text';
      tagInput.maxLength = 8;
      tagInput.placeholder = 'TAG';
      tagInput.setAttribute('aria-label', `POV ${i} Team Tag`);
      metaRow.append(ignInput, tagInput);

      const scheduleMetaSave = () => {
        clearTimeout(debounceTimers.get(i));
        debounceTimers.set(i, setTimeout(() => {
          rpc('mobileUpdateSlot', {
            slot: i,
            playerName: ignInput.value.trim(),
            teamAbbr: tagInput.value.trim().toUpperCase()
          }).catch(() => {});
        }, 420));
      };
      ignInput.addEventListener('input', scheduleMetaSave);
      tagInput.addEventListener('input', scheduleMetaSave);

      const tokenRow = document.createElement('div');
      tokenRow.className = 'token-row';
      const tokenEl = document.createElement('span');
      tokenEl.className = 'token-text is-empty';
      tokenEl.textContent = 'No stream ID — click Generate';
      const copyIdBtn = document.createElement('button');
      copyIdBtn.type = 'button';
      copyIdBtn.className = 'ig-btn ig-btn-sm ig-btn-ghost';
      copyIdBtn.textContent = 'Copy ID';
      copyIdBtn.style.cssText = 'padding:2px 6px;min-height:22px;font-size:10px;';
      copyIdBtn.addEventListener('click', () => {
        const s = state?.slots[i - 1];
        if (!s?.whipToken) return window.iglooUI.toast('No Stream ID yet.', 'error');
        window.iglooUI.copy(s.whipToken, copyIdBtn);
      });
      tokenRow.append(tokenEl, copyIdBtn);

      const miniRow = document.createElement('div');
      miniRow.className = 'mini-btn-row';
      const copyPhoneBtn = document.createElement('button');
      copyPhoneBtn.type = 'button';
      copyPhoneBtn.className = 'ig-btn ig-btn-sm';
      copyPhoneBtn.textContent = 'Phone Link';
      copyPhoneBtn.title = 'Copy pure VDO.Ninja push link for player phone';
      copyPhoneBtn.addEventListener('click', () => {
        const s = state?.slots[i - 1];
        if (!s?.resolvedPushUrl) return window.iglooUI.toast('Click Generate first.', 'error');
        window.iglooUI.copy(s.resolvedPushUrl, copyPhoneBtn);
      });

      const copyViewBtn = document.createElement('button');
      copyViewBtn.type = 'button';
      copyViewBtn.className = 'ig-btn ig-btn-sm ig-btn-ghost';
      copyViewBtn.textContent = 'View URL';
      copyViewBtn.title = 'Copy solo clean viewer URL';
      copyViewBtn.addEventListener('click', () => {
        const s = state?.slots[i - 1];
        if (!s?.resolvedEmbedUrl) return window.iglooUI.toast('Click Generate first.', 'error');
        window.iglooUI.copy(s.resolvedEmbedUrl, copyViewBtn);
      });

      const genBtn = document.createElement('button');
      genBtn.type = 'button';
      genBtn.className = 'ig-btn ig-btn-sm ig-btn-ghost';
      genBtn.textContent = 'Generate';
      genBtn.addEventListener('click', () => generateSlot(i));
      miniRow.append(copyPhoneBtn, copyViewBtn, genBtn);

      const feedRow = document.createElement('div');
      feedRow.className = 'feed-ctrl-row';
      const hideBtn = document.createElement('button');
      hideBtn.type = 'button';
      hideBtn.className = 'ig-btn ig-btn-sm ig-btn-ghost';
      hideBtn.textContent = 'Hide';
      hideBtn.title = 'Hide or show this feed preview locally';
      hideBtn.addEventListener('click', () => {
        if (hiddenSlots.has(i)) hiddenSlots.delete(i);
        else hiddenSlots.add(i);
        render();
      });

      const reloadBtn = document.createElement('button');
      reloadBtn.type = 'button';
      reloadBtn.className = 'ig-btn ig-btn-sm ig-btn-ghost';
      reloadBtn.textContent = '↻';
      reloadBtn.title = `Reload POV ${i} iframe`;
      reloadBtn.addEventListener('click', () => reloadSlotFeed(i));

      const muteBtn = document.createElement('button');
      muteBtn.type = 'button';
      muteBtn.className = 'ig-btn ig-btn-sm ig-btn-ghost';
      muteBtn.textContent = 'Audio';
      muteBtn.addEventListener('click', () => {
        const s = state?.slots[i - 1];
        if (!s) return;
        rpc('mobileSetAudio', { slot: i, gameAudioMuted: !s.gameAudioMuted }).catch(() => {});
      });

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'audio-slider';
      slider.min = '0';
      slider.max = '150';
      slider.value = '100';
      slider.setAttribute('aria-label', `POV ${i} volume`);

      const pctEl = document.createElement('span');
      pctEl.className = 'audio-pct';
      pctEl.textContent = '100%';

      slider.addEventListener('input', () => {
        const val = Number(slider.value);
        pctEl.textContent = `${val}%`;
        const entry = feedBoxes.get(i);
        if (entry && state && state.activeSlot === i && programAudioOn) {
          sendIframeAudio(entry, Boolean(state.slots[i - 1]?.gameAudioMuted), val);
        }
      });
      slider.addEventListener('change', () => {
        rpc('mobileSetAudio', { slot: i, gameAudioGain: Number(slider.value) }).catch(() => {});
      });
      feedRow.append(hideBtn, reloadBtn, muteBtn, slider, pctEl);

      const foot = document.createElement('div');
      foot.className = 'card-foot';
      const cutBtn = document.createElement('button');
      cutBtn.type = 'button';
      cutBtn.className = 'ig-btn ig-btn-sm ig-btn-primary';
      cutBtn.textContent = `Cut to POV ${i}`;
      cutBtn.addEventListener('click', () => cutToSlot(i));

      const armBtn = document.createElement('button');
      armBtn.type = 'button';
      armBtn.className = 'ig-btn ig-btn-sm ig-btn-ghost';
      armBtn.textContent = 'Armed';
      armBtn.addEventListener('click', () => {
        const s = state?.slots[i - 1];
        if (!s) return;
        rpc('mobileUpdateSlot', { slot: i, armed: !s.armed }).catch(() => {});
      });

      const setupBtn = document.createElement('button');
      setupBtn.type = 'button';
      setupBtn.className = 'ig-btn ig-btn-sm ig-btn-ghost';
      setupBtn.textContent = 'Setup';
      setupBtn.addEventListener('click', () => openSetupModal(i));
      foot.append(cutBtn, armBtn, setupBtn);

      card.append(head, viewport, metaRow, tokenRow, miniRow, feedRow, foot);
      povGrid.appendChild(card);

      cardRefs.set(i, {
        card, numEl, titleEl, pillEl, telPillEl, viewport, msgEl,
        ignInput, tagInput, tokenEl, genBtn, hideBtn, muteBtn,
        slider, pctEl, cutBtn, armBtn
      });
    }
  }

  function render() {
    if (!state) return;
    buildGridOnce();

    const active = state.activeSlot >= 1 ? state.slots[state.activeSlot - 1] : null;
    const progBadge = $('programBadge');
    if (active) {
      progBadge.textContent = `ON AIR · POV ${String(active.slot).padStart(2, '0')}`;
      progBadge.classList.add('active');
      $('programLabel').textContent = `${slotDisplayName(active)}${active.resolvedEmbedUrl ? '' : ' · NO LINK'}`;
    } else {
      progBadge.textContent = 'OFF AIR';
      progBadge.classList.remove('active');
      $('programLabel').textContent = 'Standby — No Active POV';
    }

    $('armedBadge').textContent = `${state.armedStreams || 0} / ${SLOT_COUNT} Armed`;
    $('operatorsBadge').textContent = `Operators: ${Math.max(1, state.dashboardsConnected || 1)}`;
    const obsCount = Number(state.obsConnected || 0);
    $('obsBadge').textContent = obsCount > 0 ? `OBS Overlay: Live (${obsCount})` : 'OBS Overlay: Waiting';
    $('roomBadge').textContent = `Room: ${state.roomName || '—'}`;

    $('programAudioBtn').textContent = `Program Audio: ${programAudioOn ? 'ON' : 'Muted'}`;
    $('programAudioBtn').setAttribute('aria-pressed', programAudioOn ? 'true' : 'false');
    $('toggleMultiviewBtn').textContent = `Live Multiview: ${multiviewOn ? 'ON' : 'OFF'}`;
    $('toggleMultiviewBtn').setAttribute('aria-pressed', multiviewOn ? 'true' : 'false');
    $('toggleHudBtn').textContent = `HUD: ${state.showHud !== false ? 'ON' : 'OFF'}`;
    $('toggleHudBtn').setAttribute('aria-pressed', state.showHud !== false ? 'true' : 'false');
    $('toggleWarmPoolBtn').textContent = `0ms Warm Pool: ${state.standbyPool !== false ? 'ON' : 'OFF'}`;
    $('toggleWarmPoolBtn').setAttribute('aria-pressed', state.standbyPool !== false ? 'true' : 'false');

    const showStandby = !active || !active.resolvedEmbedUrl;
    programStandby.hidden = !showStandby;
    if (active && !active.resolvedEmbedUrl) {
      $('standbyTitle').textContent = `POV ${String(active.slot).padStart(2, '0')} has no VDO.Ninja link yet`;
      $('standbySub').textContent = 'Click "Generate" on that slot card to create a pure VDO.Ninja phone link.';
    } else {
      $('standbyTitle').textContent = 'Select any POV slot below or press 1–8 to cut live';
      $('standbySub').textContent = 'Dedicated pure VDO.Ninja gameplay room — all crew view simultaneously with zero Meshcast.';
    }

    if (active && state.showHud !== false) {
      programHudOverlay.hidden = false;
      $('hudSlotText').textContent = `POV ${String(active.slot).padStart(2, '0')}`;
      const teamEl = $('hudTeamText');
      if (active.teamAbbr) {
        teamEl.hidden = false;
        teamEl.textContent = active.teamAbbr;
      } else {
        teamEl.hidden = true;
      }
      $('hudPlayerText').textContent = active.playerName || active.label || `POV ${active.slot}`;
    } else {
      programHudOverlay.hidden = true;
    }

    for (let i = 1; i <= SLOT_COUNT; i++) {
      const s = state.slots[i - 1];
      const r = cardRefs.get(i);
      if (!s || !r) continue;
      const isActive = state.activeSlot === i;
      const hasUrl = Boolean(safeHttpUrl(s.resolvedEmbedUrl));
      const isHidden = hiddenSlots.has(i);

      r.card.classList.toggle('is-onair', isActive);
      r.card.classList.toggle('is-armed', hasUrl && Boolean(s.armed));
      r.titleEl.textContent = slotDisplayName(s);

      if (s.connected && (s.bitrateKbps > 0 || s.fps > 0)) {
        r.telPillEl.hidden = false;
        const mbps = (s.bitrateKbps / 1000).toFixed(1);
        r.telPillEl.textContent = `${mbps}M · ${Math.round(s.fps || 0)}fps`;
      } else {
        r.telPillEl.hidden = true;
      }

      r.pillEl.className = 'slot-pill';
      if (isActive) {
        r.pillEl.classList.add('is-live');
        r.pillEl.textContent = 'ON AIR';
      } else if (hasUrl && s.armed) {
        r.pillEl.classList.add('is-armed');
        r.pillEl.textContent = 'ARMED';
      } else if (hasUrl) {
        r.pillEl.textContent = 'STANDBY';
      } else {
        r.pillEl.textContent = 'NO LINK';
      }

      if (isActive) {
        r.msgEl.textContent = hasUrl ? 'ON AIR IN MAIN PROGRAM ↑' : 'ON AIR — NO LINK';
      } else if (!hasUrl) {
        r.msgEl.textContent = 'NO LINK — CLICK GENERATE';
      } else if (!s.armed) {
        r.msgEl.textContent = 'DISARMED — CLICK ARM';
      } else if (!multiviewOn) {
        r.msgEl.textContent = 'MULTIVIEW PAUSED';
      } else if (isHidden) {
        r.msgEl.textContent = 'LIVE FEED HIDDEN';
      } else {
        r.msgEl.textContent = 'CONNECTING FEED...';
      }

      if (document.activeElement !== r.ignInput) r.ignInput.value = s.playerName || '';
      if (document.activeElement !== r.tagInput) r.tagInput.value = s.teamAbbr || '';

      if (s.whipToken) {
        r.tokenEl.textContent = s.whipToken;
        r.tokenEl.classList.remove('is-empty');
        r.genBtn.textContent = 'New ID';
      } else {
        r.tokenEl.textContent = 'No stream ID — click Generate';
        r.tokenEl.classList.add('is-empty');
        r.genBtn.textContent = 'Generate';
      }

      r.hideBtn.textContent = isHidden ? 'Show' : 'Hide';
      r.muteBtn.textContent = s.gameAudioMuted ? 'Muted' : 'Audio';
      r.muteBtn.setAttribute('aria-pressed', s.gameAudioMuted ? 'false' : 'true');
      if (document.activeElement !== r.slider) {
        r.slider.value = String(s.gameAudioGain ?? 100);
        r.pctEl.textContent = `${s.gameAudioGain ?? 100}%`;
      }

      r.cutBtn.textContent = isActive ? 'ON AIR (Active)' : `Cut to POV ${i}`;
      r.cutBtn.className = `ig-btn ig-btn-sm ${isActive ? 'ig-btn-danger' : 'ig-btn-primary'}`;
      r.armBtn.textContent = s.armed ? 'Armed' : 'Arm';
      r.armBtn.setAttribute('aria-pressed', s.armed ? 'true' : 'false');
    }

    syncFeedPool();
  }

  async function cutToSlot(slotNum) {
    try {
      await rpc('mobileSetActivePov', { slot: slotNum });
    } catch (err) {
      window.iglooUI.toast(err.message || 'Failed to switch POV.', 'error');
    }
  }

  async function generateSlot(slotNum) {
    try {
      const res = await rpc('mobileGenerateToken', { slot: slotNum });
      if (res?.state) {
        state = res.state;
        render();
      }
      if (res?.resolvedPushUrl) {
        await window.iglooUI.copy(res.resolvedPushUrl);
        window.iglooUI.toast(`POV ${slotNum} link generated & copied.`, 'ok', 2600);
      }
    } catch (err) {
      window.iglooUI.toast(err.message || 'Failed to generate link.', 'error');
    }
  }

  async function generateAll() {
    try {
      const res = await rpc('mobileGenerateAll', { force: false });
      if (res?.state) {
        state = res.state;
        render();
      }
      window.iglooUI.toast(
        res?.generated > 0
          ? `Generated ${res.generated} pure VDO.Ninja phone link(s).`
          : 'All 8 slots already have stream links.',
        'ok'
      );
    } catch (err) {
      window.iglooUI.toast(err.message || 'Failed to generate links.', 'error');
    }
  }

  // Setup Modal
  function openSetupModal(slotNum) {
    if (!state) return;
    const s = state.slots[slotNum - 1];
    if (!s) return;
    editingSlot = slotNum;
    $('setupModalTitle').textContent = `Setup POV ${String(slotNum).padStart(2, '0')} — ${slotDisplayName(s)}`;
    $('setupStreamId').value = s.whipToken || '';
    $('setupCaptureMode').value = s.captureMode || 'screen';
    $('setupBuffer').value = String(s.vdoBuffer ?? '0');
    $('setupCustomQuery').value = s.vdoCustomQuery || '';
    $('setupStereo').checked = s.vdoStereo !== false;
    $('setupArmed').checked = Boolean(s.armed);
    $('setupPushBox').textContent = s.resolvedPushUrl || 'Save a Stream ID first';
    $('setupPinnedObsBox').textContent = buildObsOverlayUrl(slotNum);
    $('setupModal').hidden = false;
    $('setupStreamId').focus();
  }

  function closeSetupModal() {
    $('setupModal').hidden = true;
    editingSlot = 0;
  }

  async function saveSetupModal() {
    if (!editingSlot) return;
    try {
      const res = await rpc('mobileUpdateSlot', {
        slot: editingSlot,
        whipToken: $('setupStreamId').value.trim(),
        captureMode: $('setupCaptureMode').value,
        vdoBuffer: $('setupBuffer').value,
        vdoCustomQuery: $('setupCustomQuery').value.trim(),
        vdoStereo: $('setupStereo').checked,
        armed: $('setupArmed').checked
      });
      if (res?.state) state = res.state;
      closeSetupModal();
      render();
      window.iglooUI.toast('Slot settings saved.', 'ok', 2000);
    } catch (err) {
      window.iglooUI.toast(err.message || 'Failed to save slot.', 'error');
    }
  }

  async function clearEditingSlot() {
    if (!editingSlot) return;
    const ok = await window.iglooUI.confirm({
      title: `Clear POV ${editingSlot}?`,
      message: 'This clears the player name, tag, and stream ID for this slot.',
      confirmText: 'Clear Slot',
      danger: true
    });
    if (!ok) return;
    try {
      const res = await rpc('mobileClearSlot', { slot: editingSlot });
      if (res?.state) state = res.state;
      destroyFeedBox(editingSlot);
      hiddenSlots.delete(editingSlot);
      closeSetupModal();
      render();
      window.iglooUI.toast('Slot cleared.', 'ok', 2000);
    } catch (err) {
      window.iglooUI.toast(err.message || 'Failed to clear slot.', 'error');
    }
  }

  // Room Modal
  function openRoomModal() {
    if (!state) return;
    $('modalRoomName').value = state.roomName || '';
    $('modalRoomPass').value = state.roomPassword || '';
    $('inviteUrlBox').textContent = state.roomInviteUrl || '—';
    $('roomModal').hidden = false;
    $('modalRoomName').focus();
  }

  function closeRoomModal() {
    $('roomModal').hidden = true;
  }

  async function saveRoomModal() {
    try {
      const res = await rpc('mobileSetConfig', {
        roomName: $('modalRoomName').value.trim(),
        roomPassword: $('modalRoomPass').value.trim()
      });
      if (res?.state) state = res.state;
      closeRoomModal();
      render();
      window.iglooUI.toast('Mobile POV room updated.', 'ok', 2200);
    } catch (err) {
      window.iglooUI.toast(err.message || 'Failed to update room.', 'error');
    }
  }

  // WebSocket signaling
  function connectSocket() {
    clearTimeout(reconnectTimer);
    clearInterval(pingTimer);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}/api/mobile/signal?role=dashboard&cid=${encodeURIComponent(clientId)}`;
    try {
      ws = new WebSocket(url);
    } catch (_) {
      reconnectTimer = setTimeout(connectSocket, 2000);
      return;
    }

    ws.addEventListener('open', () => {
      wsFailures = 0;
      setSignalStatus('HUB LIVE', 'ok');
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify({ type: 'ping' })); } catch (_) {}
        }
      }, 25000);
    });

    ws.addEventListener('message', (event) => {
      let msg;
      try { msg = JSON.parse(event.data); } catch (_) { return; }
      if ((msg.type === 'mobile_init' || msg.type === 'mobile_state') && msg.state) {
        state = msg.state;
        render();
      } else if (msg.type === 'slot_telemetry' && state && msg.slot >= 1 && msg.slot <= SLOT_COUNT && msg.data) {
        state.slots[msg.slot - 1] = { ...state.slots[msg.slot - 1], ...msg.data };
        render();
      } else if (msg.type === 'pov_cut' && state) {
        state.activeSlot = Number(msg.slot) || 0;
        render();
      }
    });

    const onDrop = async () => {
      clearInterval(pingTimer);
      wsFailures += 1;
      setSignalStatus('RECONNECTING...', 'warn');
      if (wsFailures >= 2) {
        const ok = await fetchCurrentUserKey();
        if (!ok) return;
      }
      reconnectTimer = setTimeout(connectSocket, 2000);
    };
    ws.addEventListener('close', onDrop);
    ws.addEventListener('error', () => { try { ws.close(); } catch (_) {} });
  }

  // Event wiring
  $('generateAllBtn').addEventListener('click', generateAll);
  $('roomSettingsBtn').addEventListener('click', openRoomModal);
  $('copyRoomInviteBtn').addEventListener('click', () => {
    if (!state?.roomInviteUrl) return window.iglooUI.toast('Room not ready yet.', 'error');
    window.iglooUI.copy(state.roomInviteUrl, $('copyRoomInviteBtn'));
  });
  $('copyObsOverlayBtn').addEventListener('click', () => {
    window.iglooUI.copy(buildObsOverlayUrl(0), $('copyObsOverlayBtn'));
  });

  $('programAudioBtn').addEventListener('click', () => {
    programAudioOn = !programAudioOn;
    render();
  });
  $('fullscreenBtn').addEventListener('click', () => {
    if (!state || state.activeSlot < 1) {
      window.iglooUI.toast('Cut a POV live first to open fullscreen.', 'info');
      return;
    }
    const entry = feedBoxes.get(state.activeSlot);
    const target = entry?.iframe || programViewport;
    if (target?.requestFullscreen) target.requestFullscreen().catch(() => {});
  });
  $('toggleMultiviewBtn').addEventListener('click', () => {
    multiviewOn = !multiviewOn;
    render();
  });
  $('toggleHudBtn').addEventListener('click', async () => {
    if (!state) return;
    try {
      const res = await rpc('mobileSetConfig', { showHud: state.showHud === false });
      if (res?.state) state = res.state;
      render();
    } catch (err) {
      window.iglooUI.toast(err.message || 'Failed to toggle HUD.', 'error');
    }
  });
  $('toggleWarmPoolBtn').addEventListener('click', async () => {
    if (!state) return;
    try {
      const res = await rpc('mobileSetConfig', { standbyPool: state.standbyPool === false });
      if (res?.state) state = res.state;
      render();
    } catch (err) {
      window.iglooUI.toast(err.message || 'Failed to toggle warm pool.', 'error');
    }
  });
  $('cutOffAirBtn').addEventListener('click', () => cutToSlot(0));

  $('closeSetupModal').addEventListener('click', closeSetupModal);
  $('saveSetupModalBtn').addEventListener('click', saveSetupModal);
  $('clearSlotBtn').addEventListener('click', clearEditingSlot);
  $('copySetupPushBtn').addEventListener('click', () => {
    const s = state?.slots[editingSlot - 1];
    if (s?.resolvedPushUrl) window.iglooUI.copy(s.resolvedPushUrl, $('copySetupPushBtn'));
  });
  $('copyPinnedObsBtn').addEventListener('click', () => {
    if (editingSlot) window.iglooUI.copy(buildObsOverlayUrl(editingSlot), $('copyPinnedObsBtn'));
  });
  $('setupModal').addEventListener('click', (e) => { if (e.target === $('setupModal')) closeSetupModal(); });

  $('closeRoomModal').addEventListener('click', closeRoomModal);
  $('saveRoomModalBtn').addEventListener('click', saveRoomModal);
  $('copyInviteModalBtn').addEventListener('click', () => {
    if (state?.roomInviteUrl) window.iglooUI.copy(state.roomInviteUrl, $('copyInviteModalBtn'));
  });
  $('roomModal').addEventListener('click', (e) => { if (e.target === $('roomModal')) closeRoomModal(); });

  // Hotkeys: 1-8 Cut, 0 Off Air, Escape closes modals
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeSetupModal();
      closeRoomModal();
      return;
    }
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === '0') {
      e.preventDefault();
      cutToSlot(0);
    } else if (/^[1-8]$/.test(e.key)) {
      e.preventDefault();
      cutToSlot(Number(e.key));
    }
  });

  // ResizeObserver + scroll coalescing for zero-reload stage positioning
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(scheduleLayout);
    ro.observe(directorApp);
    ro.observe(programViewport);
    ro.observe(povGrid);
  }
  window.addEventListener('resize', scheduleLayout, { passive: true });
  window.addEventListener('scroll', scheduleLayout, { passive: true });

  window.addEventListener('beforeunload', () => {
    clearInterval(pingTimer);
    clearTimeout(reconnectTimer);
    for (const slotNum of Array.from(feedBoxes.keys())) destroyFeedBox(slotNum);
    try { if (ws) ws.close(); } catch (_) {}
  });

  // Init
  (async () => {
    await fetchCurrentUserKey();
    try {
      state = await rpc('mobileGetState');
      render();
    } catch (_) {}
    connectSocket();
  })();
})();
