'use strict';
(() => {
  const signalStatus = document.getElementById('signalStatus');
  const programBadge = document.getElementById('programBadge');
  const programRoomText = document.getElementById('programRoomText');
  const operatorsBadge = document.getElementById('operatorsBadge');
  const roleBadge = document.getElementById('roleBadge');
  const obsBadge = document.getElementById('obsBadge');
  const toggleProgramBtn = document.getElementById('toggleProgramBtn');
  const toggleProgramAudioBtn = document.getElementById('toggleProgramAudioBtn');
  const reloadSceneBtn = document.getElementById('reloadSceneBtn');
  const fullscreenSceneBtn = document.getElementById('fullscreenSceneBtn');
  const sceneViewport = document.getElementById('sceneViewport');
  const scenePlaceholder = document.getElementById('scenePlaceholder');

  const directorModeHint = document.getElementById('directorModeHint');
  const switchDirectorRoleBtn = document.getElementById('switchDirectorRoleBtn');
  const reloadDirectorBtn = document.getElementById('reloadDirectorBtn');
  const fullscreenDirectorBtn = document.getElementById('fullscreenDirectorBtn');
  const popOutDirectorBtn = document.getElementById('popOutDirectorBtn');
  const directorViewport = document.getElementById('directorViewport');
  const directorPlaceholder = document.getElementById('directorPlaceholder');

  const inviteGrid = document.getElementById('inviteGrid');
  const filterBtns = Array.from(document.querySelectorAll('.filter-pill'));
  const importRosterBtn = document.getElementById('importRosterBtn');
  const generateAllBtn = document.getElementById('generateAllBtn');
  const toggleLinksBtn = document.getElementById('toggleLinksBtn');
  const copyRoomInviteBtn = document.getElementById('copyRoomInviteBtn');
  const copyObsOverlayBtn = document.getElementById('copyObsOverlayBtn');
  const roomSettingsBtn = document.getElementById('roomSettingsBtn');

  // Room Modal
  const roomModal = document.getElementById('roomModal');
  const modalRoomName = document.getElementById('modalRoomName');
  const modalSceneName = document.getElementById('modalSceneName');
  const modalCdPass = document.getElementById('modalCdPass');
  const modalRoomPass = document.getElementById('modalRoomPass');
  const dirUrlBox = document.getElementById('dirUrlBox');
  const coDirUrlBox = document.getElementById('coDirUrlBox');
  const sceneUrlBox = document.getElementById('sceneUrlBox');

  let state = null;
  let mobileKey = '';
  let myPeerId = '';
  let activeFilter = 'all';
  let programEnabled = true;
  let programAudioMuted = true;
  let linksVisible = true;
  let rafPending = false;
  let ws = null;
  let reconnectTimer = null;
  let pingTimer = null;
  let wsFailures = 0;

  let sceneMount = null;    // { url, iframe, timer }
  let directorMount = null; // { url, iframe }
  const cardEls = new Map();

  function pad2(n) { return String(n).padStart(2, '0'); }

  function getTabClientId() {
    try {
      let cid = sessionStorage.getItem('igloohub_tab_cid');
      if (!cid) {
        cid = crypto.randomUUID ? crypto.randomUUID() : `tab_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        sessionStorage.setItem('igloohub_tab_cid', cid);
      }
      return cid;
    } catch (_) {
      return '';
    }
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

  function isPrimaryDirector() {
    if (!state?.primaryDirectorId) return true;
    if (!myPeerId) return false;
    return state.primaryDirectorId === myPeerId;
  }

  function activeDirectorUrl() {
    if (!state) return '';
    return isPrimaryDirector() ? (state.directorUrl || '') : (state.coDirectorUrl || state.directorUrl || '');
  }

  function applyIframeAudio(iframe, muted) {
    if (!iframe || !iframe.contentWindow) return;
    try {
      const win = iframe.contentWindow;
      win.postMessage({ mute: Boolean(muted) }, '*');
      win.postMessage({ speaker: !muted }, '*');
      win.postMessage({ action: 'speaker', value: !muted }, '*');
      win.postMessage({ volume: muted ? 0 : 1 }, '*');
      win.postMessage({ action: 'volume', value: muted ? 0 : 100 }, '*');
    } catch (_) {}
  }

  function unmountScene() {
    if (!sceneMount) return;
    if (sceneMount.timer) clearTimeout(sceneMount.timer);
    try {
      sceneMount.iframe.onload = null;
      sceneMount.iframe.src = 'about:blank';
      sceneMount.iframe.remove();
    } catch (_) {}
    sceneMount = null;
  }

  function unmountDirector() {
    if (!directorMount) return;
    try {
      directorMount.iframe.onload = null;
      directorMount.iframe.src = 'about:blank';
      directorMount.iframe.remove();
    } catch (_) {}
    directorMount = null;
  }

  function unmountAll() {
    unmountScene();
    unmountDirector();
  }

  function sendWsControl(type) {
    if (ws && ws.readyState === WebSocket.OPEN) {
      try { ws.send(JSON.stringify({ type })); } catch (_) {}
    }
  }

  function reconcileScene() {
    const url = state?.sceneUrl || '';
    sceneViewport.hidden = !programEnabled;
    if (!programEnabled || !url) {
      unmountScene();
      scenePlaceholder.hidden = false;
      scenePlaceholder.textContent = programEnabled ? 'No room configured yet.' : 'Program Monitor paused (RAM saved).';
      return;
    }
    scenePlaceholder.hidden = true;
    if (!sceneMount || sceneMount.url !== url) {
      unmountScene();
      const iframe = document.createElement('iframe');
      iframe.allow = 'autoplay; fullscreen; camera; microphone; display-capture';
      iframe.setAttribute('referrerpolicy', 'no-referrer');
      const created = { url, iframe, timer: 0 };
      iframe.onload = () => {
        applyIframeAudio(iframe, programAudioMuted);
        created.timer = setTimeout(() => applyIframeAudio(iframe, programAudioMuted), 700);
      };
      iframe.src = url;
      sceneViewport.appendChild(iframe);
      sceneMount = created;
    } else {
      applyIframeAudio(sceneMount.iframe, programAudioMuted);
    }
  }

  function reconcileDirector() {
    const url = activeDirectorUrl();
    if (!url) {
      unmountDirector();
      directorPlaceholder.hidden = false;
      directorPlaceholder.textContent = 'Waiting for room configuration...';
      return;
    }
    directorPlaceholder.hidden = true;
    if (!directorMount || directorMount.url !== url) {
      unmountDirector();
      const iframe = document.createElement('iframe');
      iframe.allow = 'autoplay; fullscreen; camera; microphone; display-capture';
      iframe.setAttribute('referrerpolicy', 'no-referrer');
      iframe.src = url;
      directorViewport.appendChild(iframe);
      directorMount = { url, iframe };
    }
  }

  function ensureInviteCard(slotNum) {
    if (cardEls.has(slotNum)) return cardEls.get(slotNum);

    const card = document.createElement('article');
    card.className = 'invite-card';

    const head = document.createElement('div');
    head.className = 'invite-head';
    const idWrap = document.createElement('span');
    idWrap.className = 'invite-id';
    const numEl = document.createElement('span');
    numEl.className = 'pov-num';
    numEl.textContent = pad2(slotNum);
    const titleEl = document.createElement('span');
    idWrap.append(numEl, titleEl);
    const streamEl = document.createElement('span');
    streamEl.className = 'invite-stream';
    head.append(idWrap, streamEl);

    const inputs = document.createElement('div');
    inputs.className = 'invite-inputs';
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
    inputs.append(playerIn, teamIn);

    const modeSelect = document.createElement('select');
    modeSelect.className = 'ig-select invite-mode-select';
    for (const [val, label] of [
      ['webcam', 'Camera / Facecam (Default)'],
      ['screen', 'Screen Share + Audio'],
      ['both', 'Player Choice (Cam + Screen)']
    ]) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      modeSelect.appendChild(opt);
    }
    modeSelect.addEventListener('change', () => {
      apiRpc('playerPovUpdateSlot', { slot: slotNum, captureMode: modeSelect.value })
        .catch(err => window.iglooUI.toast(err.message, 'error'));
    });

    const btns = document.createElement('div');
    btns.className = 'invite-btns';
    const copyPushBtn = document.createElement('button');
    copyPushBtn.type = 'button';
    copyPushBtn.className = 'primary';
    copyPushBtn.textContent = 'Copy Player Link';
    copyPushBtn.addEventListener('click', () => {
      const slot = state?.slots?.find(s => s.slot === slotNum);
      if (slot?.resolvedPushUrl) window.iglooUI.copy(slot.resolvedPushUrl, copyPushBtn);
    });

    const genBtn = document.createElement('button');
    genBtn.type = 'button';
    genBtn.className = 'ghost';
    genBtn.addEventListener('click', async () => {
      try {
        const res = await apiRpc('playerPovGenerateSlot', { slot: slotNum });
        window.iglooUI.toast(`Generated P${pad2(slotNum)} link (${res.streamId})`, 'ok', 2400);
      } catch (err) {
        window.iglooUI.toast(err.message, 'error');
      }
    });

    const copyObsSlotBtn = document.createElement('button');
    copyObsSlotBtn.type = 'button';
    copyObsSlotBtn.className = 'subtle';
    copyObsSlotBtn.textContent = 'OBS Solo';
    copyObsSlotBtn.title = `Copy pinned single-player OBS URL (?slot=${slotNum})`;
    copyObsSlotBtn.addEventListener('click', () => {
      window.iglooUI.copy(buildObsOverlayUrl(slotNum), copyObsSlotBtn);
    });

    btns.append(copyPushBtn, genBtn, copyObsSlotBtn);
    card.append(head, inputs, modeSelect, btns);
    inviteGrid.appendChild(card);

    const refs = { card, titleEl, streamEl, playerIn, teamIn, modeSelect, copyPushBtn, genBtn };
    cardEls.set(slotNum, refs);
    return refs;
  }

  function reconcileCards() {
    inviteGrid.hidden = !linksVisible;
    toggleLinksBtn.textContent = linksVisible ? 'Hide Links' : 'Show Links';
    if (!state || !Array.isArray(state.slots)) return;
    for (const slot of state.slots) {
      const r = ensureInviteCard(slot.slot);
      const isLeft = slot.side !== 'right';
      r.card.classList.toggle('is-side-left', isLeft);
      r.card.hidden = activeFilter !== 'all' && slot.side !== activeFilter;
      r.titleEl.textContent = slot.playerName || slot.label;
      r.streamEl.textContent = slot.streamId || 'No ID';
      r.streamEl.classList.toggle('is-empty', !slot.streamId);
      if (document.activeElement !== r.playerIn) r.playerIn.value = slot.playerName || '';
      if (document.activeElement !== r.teamIn) r.teamIn.value = slot.teamAbbr || '';
      if (document.activeElement !== r.modeSelect && ['webcam', 'screen', 'both'].includes(slot.captureMode)) {
        r.modeSelect.value = slot.captureMode;
      }
      r.copyPushBtn.hidden = !slot.resolvedPushUrl;
      r.genBtn.textContent = slot.streamId ? 'New ID' : 'Generate Link';
    }
  }

  function renderHeader() {
    const primary = isPrimaryDirector();
    const opsCount = state?.dashboardsConnected || 1;
    const totalObs = state?.viewersConnected || 0;
    const sceneLabel = state?.sceneName || '1';

    programBadge.textContent = `SCENE ${sceneLabel} · ON AIR`;
    programRoomText.textContent = state?.roomName ? `Room: ${state.roomName}` : 'Room: —';
    operatorsBadge.textContent = `Operators: ${opsCount}`;
    operatorsBadge.className = 'ig-badge ' + (opsCount > 1 ? 'ig-badge-warn' : '');
    roleBadge.textContent = primary ? 'Primary Director' : 'Co-Director (No Claim)';
    roleBadge.className = 'ig-badge ' + (primary ? 'ig-badge-ok' : 'ig-badge-warn');
    obsBadge.textContent = totalObs > 0 ? `OBS Scene: Live (${totalObs})` : 'OBS Scene: Waiting';
    obsBadge.className = 'ig-badge ' + (totalObs > 0 ? 'ig-badge-ok' : '');

    directorModeHint.textContent = primary
      ? `Connected as Primary Director. Click "Add to Scene ${sceneLabel}" on any camera to put it ON AIR.`
      : `Connected as Co-Director (&noclaim) so you & the Primary Director stay live together with zero conflicts.`;
    switchDirectorRoleBtn.textContent = primary ? 'Switch to Co-Director' : 'Claim Primary Director';

    toggleProgramBtn.textContent = `Program Monitor: ${programEnabled ? 'ON' : 'OFF'}`;
    toggleProgramAudioBtn.textContent = `Program Audio: ${programAudioMuted ? 'Muted' : 'ON'}`;
  }

  function reconcileAll() {
    rafPending = false;
    renderHeader();
    reconcileScene();
    reconcileDirector();
    reconcileCards();
  }

  function scheduleRender() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(reconcileAll);
  }

  function previewUrls() {
    const room = modalRoomName.value.trim().replace(/[^a-zA-Z0-9_-]/g, '');
    const scene = modalSceneName.value.trim().replace(/[^a-zA-Z0-9_-]/g, '') || '1';
    const cd = modalCdPass.value.trim().replace(/[^a-zA-Z0-9_-]/g, '');
    const pw = modalRoomPass.value.trim().replace(/[^a-zA-Z0-9_-]/g, '');
    if (!room) {
      dirUrlBox.textContent = 'Auto-generates on save';
      coDirUrlBox.textContent = 'Auto-generates on save';
      sceneUrlBox.textContent = 'Auto-generates on save';
      return;
    }
    const pwPart = pw ? `&password=${encodeURIComponent(pw)}` : '';
    const cdPart = cd ? `&codirector=${encodeURIComponent(cd)}` : '';
    dirUrlBox.textContent = `https://vdo.ninja/?director=${encodeURIComponent(room)}${cdPart}${pwPart}`;
    coDirUrlBox.textContent = `https://vdo.ninja/?director=${encodeURIComponent(room)}${cdPart}&noclaim${pwPart}`;
    sceneUrlBox.textContent = `https://vdo.ninja/?room=${encodeURIComponent(room)}&scene=${encodeURIComponent(scene)}&cleanoutput&autostart${pwPart}`;
  }

  function openRoomModal() {
    modalRoomName.value = state?.roomName || '';
    modalSceneName.value = state?.sceneName || '1';
    modalCdPass.value = state?.codirectorPassword || '';
    modalRoomPass.value = state?.roomPassword || '';
    previewUrls();
    roomModal.hidden = false;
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
      signalStatus.append(document.createElement('i'), 'HUB LIVE');
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify({ type: 'ping' })); } catch (_) {}
        }
      }, 25000);
    });

    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'player_pov_init' && msg.peerId) myPeerId = msg.peerId;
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
      signalStatus.append(document.createElement('i'), 'RECONNECTING...');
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

  // Controls
  importRosterBtn.addEventListener('click', async () => {
    try {
      await apiRpc('playerPovImportRoster', {});
      window.iglooUI.toast('Imported Team A & Team B rosters from Scoreboard.', 'ok', 2600);
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  });
  copyRoomInviteBtn.addEventListener('click', (e) => {
    if (state?.roomInviteUrl) window.iglooUI.copy(state.roomInviteUrl, e.currentTarget);
  });
  copyObsOverlayBtn.addEventListener('click', (e) => {
    window.iglooUI.copy(buildObsOverlayUrl(0), e.currentTarget);
  });
  roomSettingsBtn.addEventListener('click', openRoomModal);

  toggleProgramBtn.addEventListener('click', () => {
    programEnabled = !programEnabled;
    scheduleRender();
  });
  toggleProgramAudioBtn.addEventListener('click', () => {
    programAudioMuted = !programAudioMuted;
    toggleProgramAudioBtn.textContent = `Program Audio: ${programAudioMuted ? 'Muted' : 'ON'}`;
    if (sceneMount?.iframe) applyIframeAudio(sceneMount.iframe, programAudioMuted);
  });
  reloadSceneBtn.addEventListener('click', () => {
    unmountScene();
    programEnabled = true;
    scheduleRender();
  });
  fullscreenSceneBtn.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else sceneViewport.requestFullscreen?.().catch(() => {});
  });

  switchDirectorRoleBtn.addEventListener('click', () => {
    sendWsControl(isPrimaryDirector() ? 'release_director' : 'claim_director');
  });
  reloadDirectorBtn.addEventListener('click', () => {
    unmountDirector();
    scheduleRender();
  });
  fullscreenDirectorBtn.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else directorViewport.requestFullscreen?.().catch(() => {});
  });
  popOutDirectorBtn.addEventListener('click', () => {
    const url = activeDirectorUrl();
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  });

  for (const btn of filterBtns) {
    btn.addEventListener('click', () => {
      activeFilter = btn.dataset.filter || 'all';
      for (const b of filterBtns) b.classList.toggle('is-active', b === btn);
      reconcileCards();
    });
  }

  generateAllBtn.addEventListener('click', async () => {
    try {
      const res = await apiRpc('playerPovGenerateAll', { force: false });
      window.iglooUI.toast(
        res.generated > 0 ? `Generated ${res.generated} player camera link(s).` : 'All slots already have links.',
        'ok',
        2400
      );
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  });
  toggleLinksBtn.addEventListener('click', () => {
    linksVisible = !linksVisible;
    reconcileCards();
  });

  // Room Modal
  [modalRoomName, modalSceneName, modalCdPass, modalRoomPass].forEach(el => el.addEventListener('input', previewUrls));
  document.getElementById('copyDirUrlBtn').addEventListener('click', (e) => {
    if (dirUrlBox.textContent.startsWith('http')) window.iglooUI.copy(dirUrlBox.textContent, e.currentTarget);
  });
  document.getElementById('copyCoDirUrlBtn').addEventListener('click', (e) => {
    if (coDirUrlBox.textContent.startsWith('http')) window.iglooUI.copy(coDirUrlBox.textContent, e.currentTarget);
  });
  document.getElementById('copySceneUrlBtn').addEventListener('click', (e) => {
    if (sceneUrlBox.textContent.startsWith('http')) window.iglooUI.copy(sceneUrlBox.textContent, e.currentTarget);
  });
  document.getElementById('closeRoomModal').addEventListener('click', () => { roomModal.hidden = true; });
  roomModal.addEventListener('click', (e) => { if (e.target === roomModal) roomModal.hidden = true; });
  document.getElementById('saveRoomModalBtn').addEventListener('click', async () => {
    try {
      await apiRpc('playerPovSetConfig', {
        roomName: modalRoomName.value.trim(),
        sceneName: modalSceneName.value.trim() || '1',
        codirectorPassword: modalCdPass.value.trim(),
        roomPassword: modalRoomPass.value.trim()
      });
      roomModal.hidden = true;
      window.iglooUI.toast('Updated Player POV VDO.Ninja room settings.', 'ok', 2400);
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  });

  window.addEventListener('beforeunload', unmountAll);

  (async () => {
    try {
      const me = await (await fetch('/api/auth/me', { cache: 'no-store' })).json();
      if (me?.user?.mobileKey) mobileKey = me.user.mobileKey;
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
