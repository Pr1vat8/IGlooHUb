'use strict';
(() => {
  const shell = document.getElementById('hubShell');
  const collapseBtn = document.getElementById('collapseBtn');
  const mobileMenuBtn = document.getElementById('mobileMenuBtn');
  const sidebarBackdrop = document.getElementById('sidebarBackdrop');
  const mobilePageTitle = document.getElementById('mobilePageTitle');
  const frame = document.getElementById('activeToolFrame');
  const workspaceEl = frame ? frame.parentElement : null;
  const KEEP_ALIVE_ROUTES = new Set(['live/mobile', 'live/player-pov']);
  const keepAliveFrames = new Map(); // route -> HTMLIFrameElement
  const panels = {
    games: document.getElementById('gamesPanel'),
    links: document.getElementById('linksPanel'),
    staff: document.getElementById('staffPanel'),
    backup: document.getElementById('backupPanel')
  };
  const tabBtns = Array.from(document.querySelectorAll('.tab-btn'));
  const headerGameSelect = document.getElementById('headerGameSelect');

  function setSidebarCollapsed(collapsed) {
    shell.classList.toggle('is-collapsed', collapsed);
    if (collapseBtn) {
      collapseBtn.title = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
      collapseBtn.setAttribute('aria-label', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
    }
    try { localStorage.setItem('igloohub_sidebar_collapsed', collapsed ? '1' : '0'); } catch (_) {}
  }

  function setMobileMenu(open) {
    shell.classList.toggle('is-mobile-open', open);
  }

  if (localStorage.getItem('igloohub_sidebar_collapsed') === '1') {
    setSidebarCollapsed(true);
  }

  if (collapseBtn) {
    collapseBtn.addEventListener('click', () => {
      if (window.innerWidth <= 820) {
        setMobileMenu(false);
      } else {
        setSidebarCollapsed(!shell.classList.contains('is-collapsed'));
      }
    });
  }
  if (mobileMenuBtn) mobileMenuBtn.addEventListener('click', () => setMobileMenu(true));
  if (sidebarBackdrop) sidebarBackdrop.addEventListener('click', () => setMobileMenu(false));

  const ROLE_LABELS = {
    admin: 'Super Admin',
    manager: 'Production Manager',
    editor: 'Graphic Editor',
    controller: 'Livestream Controller',
    data_manager: 'Data Manager'
  };

  let currentUser = null;
  let activeGameId = 'valorant';
  let gameProfiles = [];
  let teamCount = 0;
  let pendingImportData = null;

  function setStatus(id, msg, isError = false) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = msg || '';
    el.classList.toggle('is-error', Boolean(isError));
  }

  function buildQuery(key, gameId) {
    const q = new URLSearchParams();
    if (key) q.set('key', key);
    if (gameId) q.set('game', gameId);
    const s = q.toString();
    return s ? `?${s}` : '';
  }

  function refreshUrls() {
    const overlayQ = buildQuery(currentUser?.overlayKey, activeGameId);
    const dockQ = buildQuery(currentUser?.dockKey, activeGameId);
    document.getElementById('showcaseUrl').textContent = `${location.origin}/graphics/showcase.html${overlayQ}`;
    document.getElementById('scoreboardUrl').textContent = `${location.origin}/graphics/scoreboard.html${overlayQ}`;
    document.getElementById('vmixUrl').textContent = `${location.origin}/api/vmix-data.json${overlayQ}`;

    const dockCard = document.getElementById('dockUrlCard');
    if (currentUser?.dockKey) {
      dockCard.hidden = false;
      document.getElementById('dockUrl').textContent = `${location.origin}/dashboard/dock.html${dockQ}`;
    } else {
      dockCard.hidden = true;
    }

    const mobileOverlayCard = document.getElementById('mobileOverlayCard');
    if (mobileOverlayCard) {
      if (currentUser?.mobileKey) {
        mobileOverlayCard.hidden = false;
        document.getElementById('mobileOverlayUrl').textContent =
          `${location.origin}/graphics/mobile-pov.html?key=${encodeURIComponent(currentUser.mobileKey)}`;
      } else {
        mobileOverlayCard.hidden = true;
      }
    }

    const playerPovOverlayCard = document.getElementById('playerPovOverlayCard');
    if (playerPovOverlayCard) {
      if (currentUser?.mobileKey) {
        playerPovOverlayCard.hidden = false;
        document.getElementById('playerPovOverlayUrl').textContent =
          `${location.origin}/graphics/player-pov.html?key=${encodeURIComponent(currentUser.mobileKey)}`;
      } else {
        playerPovOverlayCard.hidden = true;
      }
    }

    const mobileCard = document.getElementById('mobileSignalCard');
    if (mobileCard) {
      if (currentUser?.mobileKey) {
        mobileCard.hidden = false;
        const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        document.getElementById('mobileSignalUrl').textContent =
          `${wsProto}//${location.host}/api/mobile/signal?role=obs&key=${encodeURIComponent(currentUser.mobileKey)}`;
      } else {
        mobileCard.hidden = true;
      }
    }

    const activeProf = gameProfiles.find(g => g.id === activeGameId);
    const nameEl = document.getElementById('linksActiveGameName');
    if (nameEl) nameEl.textContent = activeProf?.name || activeGameId;
  }

  function renderChecklist() {
    const card = document.getElementById('onboardingCard');
    if (!card || !currentUser) return;
    const dismissKey = `igloohub_checklist_dismissed_${currentUser.workspaceId}`;
    if (localStorage.getItem(dismissKey) === '1') {
      card.hidden = true;
      return;
    }
    const copiedKey = `igloohub_copied_obs_${currentUser.workspaceId}`;
    const steps = [
      { num: 1, label: 'Add your teams', done: teamCount > 2, route: 'workspace/teams', action: 'Open Teams' },
      { num: 2, label: 'Pick active game profile', done: Boolean(activeGameId), route: 'workspace/games', action: 'Games' },
      { num: 3, label: 'Copy an OBS overlay link', done: localStorage.getItem(copiedKey) === '1', route: 'workspace/links', action: 'OBS Links' }
    ];
    const box = document.getElementById('checklistItems');
    box.replaceChildren(...steps.map(s => {
      const item = document.createElement('div');
      item.className = 'check-step' + (s.done ? ' done' : '');

      const num = document.createElement('span');
      num.className = 'check-num';
      num.textContent = s.done ? '✓' : String(s.num);

      const text = document.createElement('span');
      text.className = 'check-text';
      text.textContent = s.label;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ig-btn ig-btn-ghost ig-btn-sm';
      btn.textContent = s.action;
      btn.addEventListener('click', () => navigateTo(s.route));

      item.append(num, text, btn);
      return item;
    }));
    card.hidden = false;
  }

  function renderGameProfilesUI() {
    headerGameSelect.replaceChildren(...gameProfiles.map(g => {
      const opt = document.createElement('option');
      opt.value = g.id;
      opt.textContent = g.name;
      return opt;
    }));
    headerGameSelect.value = activeGameId;

    const activeProf = gameProfiles.find(g => g.id === activeGameId);
    if (activeProf?.accentColor) {
      document.documentElement.style.setProperty('--ig-accent', activeProf.accentColor);
    }

    const cards = document.getElementById('gameCards');
    if (!gameProfiles.length) {
      const empty = document.createElement('div');
      empty.className = 'ig-empty';
      empty.textContent = 'No game profiles configured yet.';
      cards.replaceChildren(empty);
      refreshUrls();
      return;
    }

    cards.replaceChildren(...gameProfiles.map(g => {
      const isActive = g.id === activeGameId;
      const overlayQ = buildQuery(currentUser?.overlayKey, g.id);
      const dockQ = buildQuery(currentUser?.dockKey, g.id);
      const showUrl = `${location.origin}/graphics/showcase.html${overlayQ}`;
      const scoreUrl = `${location.origin}/graphics/scoreboard.html${overlayQ}`;
      const dockUrl = `${location.origin}/dashboard/dock.html${dockQ}`;

      const card = document.createElement('div');
      card.className = 'game-card' + (isActive ? ' is-active' : '');
      card.style.setProperty('--card-accent', g.accentColor || '#ff4655');

      const head = document.createElement('div');
      head.className = 'game-card-head';
      const title = document.createElement('h3');
      title.textContent = g.name;
      const badge = document.createElement('span');
      badge.className = 'ig-badge ' + (isActive ? 'ig-badge-ok' : '');
      badge.textContent = isActive ? 'ACTIVE' : (g.shortName || g.id.toUpperCase());
      head.append(title, badge);

      const meta = document.createElement('div');
      meta.className = 'meta-tags';
      const mapPreview = (g.maps || []).slice(0, 4).join(', ') + ((g.maps || []).length > 4 ? '…' : '');
      meta.textContent = `Masthead: ${g.masthead} · Label: ${g.gameLabel} · Maps: ${mapPreview || 'None'}`;

      const row1 = document.createElement('div');
      row1.className = 'btn-row';
      const useBtn = document.createElement('button');
      useBtn.type = 'button';
      useBtn.className = 'ig-btn ig-btn-sm ' + (isActive ? 'ig-btn-primary' : '');
      useBtn.textContent = isActive ? 'Active' : 'Switch';
      useBtn.addEventListener('click', () => switchGame(g.id));

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'ig-btn ig-btn-sm ig-btn-ghost';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', () => {
        document.getElementById('gpId').value = g.id;
        document.getElementById('gpName').value = g.name;
        document.getElementById('gpMasthead').value = g.masthead;
        document.getElementById('gpLabel').value = g.gameLabel || 'GAME';
        document.getElementById('gpAccent').value = g.accentColor || '#ff4655';
        document.getElementById('gpRoles').value = (g.roles || []).join(', ');
        document.getElementById('gpMaps').value = (g.maps || []).join(', ');
        document.getElementById('gpName').focus();
      });
      row1.append(useBtn, editBtn);

      if (!g.builtin && ['admin', 'manager'].includes(currentUser?.role)) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'ig-btn ig-btn-sm ig-btn-danger';
        delBtn.textContent = 'Delete';
        delBtn.addEventListener('click', async () => {
          const ok = await window.iglooUI.confirm({
            title: 'Delete game profile?',
            message: `Delete "${g.name}" and its isolated teams, drafts, and layouts?`,
            confirmText: 'Delete',
            danger: true
          });
          if (!ok) return;
          try {
            await apiRpc('deleteGameProfile', { gameId: g.id });
            window.iglooUI.toast(`Deleted "${g.name}".`, 'ok');
            await loadState();
          } catch (err) {
            window.iglooUI.toast(err.message, 'error');
          }
        });
        row1.append(delBtn);
      }

      const row2 = document.createElement('div');
      row2.className = 'btn-row';
      const copyShow = document.createElement('button');
      copyShow.type = 'button';
      copyShow.className = 'ig-btn ig-btn-sm';
      copyShow.textContent = 'Showcase URL';
      copyShow.addEventListener('click', () => copyObsLink(showUrl, copyShow));

      const copyScore = document.createElement('button');
      copyScore.type = 'button';
      copyScore.className = 'ig-btn ig-btn-sm';
      copyScore.textContent = 'Scoreboard URL';
      copyScore.addEventListener('click', () => copyObsLink(scoreUrl, copyScore));

      row2.append(copyShow, copyScore);

      if (currentUser?.dockKey) {
        const copyDock = document.createElement('button');
        copyDock.type = 'button';
        copyDock.className = 'ig-btn ig-btn-sm ig-btn-gold';
        copyDock.textContent = 'Dock URL';
        copyDock.addEventListener('click', () => copyObsLink(dockUrl, copyDock));
        row2.append(copyDock);
      }

      card.append(head, meta, row1, row2);
      return card;
    }));

    refreshUrls();
    renderChecklist();
  }

  function copyObsLink(url, btn) {
    if (currentUser?.workspaceId) {
      localStorage.setItem(`igloohub_copied_obs_${currentUser.workspaceId}`, '1');
      renderChecklist();
    }
    window.iglooUI.copy(url, btn);
  }

  async function apiRpc(name, payload = {}) {
    const res = await fetch('/api/rpc', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, payload })
    });
    if (res.status === 401) {
      location.href = '/login.html';
      throw new Error('Session expired.');
    }
    const data = await res.json().catch(() => ({ ok: false, error: 'Network error' }));
    if (!res.ok || data.ok === false) throw new Error(data.error || 'Request failed');
    return data.result;
  }

  async function switchGame(gameId) {
    try {
      await apiRpc('setActiveGame', { gameId });
      activeGameId = gameId;
      renderGameProfilesUI();
      if (!frame.hidden && frame.getAttribute('src')) {
        const curSrc = frame.getAttribute('src');
        if (curSrc.startsWith('/dashboard/dock.html')) {
          frame.setAttribute('src', `/dashboard/dock.html${buildQuery(currentUser?.dockKey, activeGameId)}`);
        } else {
          frame.setAttribute('src', curSrc);
        }
      }
      window.iglooUI.toast('Switched active game profile.', 'ok', 2000);
    } catch (err) {
      window.iglooUI.toast(err.message, 'error');
    }
  }

  async function loadState() {
    const res = await fetch('/api/state', { cache: 'no-store' });
    if (res.status === 401) {
      location.href = '/login.html';
      return;
    }
    if (!res.ok) return;
    const body = await res.json();
    if (body?.state) {
      activeGameId = body.state.activeGameId || 'valorant';
      gameProfiles = Array.isArray(body.state.gameProfiles) ? body.state.gameProfiles : [];
      teamCount = Array.isArray(body.state.teamLibrary) ? body.state.teamLibrary.length : 0;
      renderGameProfilesUI();
    }
  }

  function isTabAllowed(btn) {
    if (!currentUser) return false;
    const allowed = (btn.dataset.roles || '').split(',');
    return allowed.includes(currentUser.role);
  }

  function defaultRouteForRole(role) {
    if (role === 'editor') return 'design/victory';
    if (role === 'data_manager') return 'workspace/teams';
    return 'live/showcase';
  }

  function activateRoute(rawRoute, updateHash = true) {
    const clean = String(rawRoute || '').replace(/^#?\/?/, '');
    let btn = tabBtns.find(b => b.dataset.route === clean && isTabAllowed(b));
    if (!btn) {
      const fallback = defaultRouteForRole(currentUser?.role);
      btn = tabBtns.find(b => b.dataset.route === fallback && isTabAllowed(b))
        || tabBtns.find(b => isTabAllowed(b));
    }
    if (!btn) return;

    const targetRoute = btn.dataset.route;
    if (updateHash && location.hash !== `#/${targetRoute}`) {
      history.pushState(null, '', `#/${targetRoute}`);
    }

    tabBtns.forEach(b => b.classList.toggle('active', b === btn));
    if (mobilePageTitle) mobilePageTitle.textContent = btn.title || btn.textContent.trim();
    setMobileMenu(false);

    for (const p of Object.values(panels)) p.hidden = true;
    frame.hidden = true;
    for (const kf of keepAliveFrames.values()) kf.hidden = true;

    if (btn.dataset.panel) {
      const panel = panels[btn.dataset.panel];
      if (panel) panel.hidden = false;
      if (btn.dataset.panel === 'games') loadState();
      if (btn.dataset.panel === 'links') refreshUrls();
      if (btn.dataset.panel === 'staff' && ['admin', 'manager'].includes(currentUser?.role)) loadAccounts();
      if (btn.dataset.panel === 'backup') refreshBackupMeta();
    } else if (KEEP_ALIVE_ROUTES.has(targetRoute) && workspaceEl) {
      let kf = keepAliveFrames.get(targetRoute);
      if (!kf) {
        kf = document.createElement('iframe');
        kf.className = 'hub-tool-frame';
        kf.title = btn.title || targetRoute;
        kf.setAttribute('src', btn.dataset.src);
        workspaceEl.appendChild(kf);
        keepAliveFrames.set(targetRoute, kf);
      }
      kf.hidden = false;
    } else {
      frame.hidden = false;
      const targetSrc = btn.dataset.src === '/dashboard/dock.html'
        ? `/dashboard/dock.html${buildQuery(currentUser?.dockKey, activeGameId)}`
        : btn.dataset.src;
      if (frame.getAttribute('src') !== targetSrc) {
        frame.setAttribute('src', targetSrc);
      }
    }
  }

  function navigateTo(route) {
    activateRoute(route, true);
  }

  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => navigateTo(btn.dataset.route));
  });

  window.addEventListener('hashchange', () => {
    if (currentUser) activateRoute(location.hash, false);
  });

  headerGameSelect.addEventListener('change', () => switchGame(headerGameSelect.value));
  document.getElementById('currentUser').addEventListener('click', () => {
    if (['admin', 'manager'].includes(currentUser?.role)) {
      navigateTo('workspace/staff');
    }
  });

  document.getElementById('dismissChecklistBtn').addEventListener('click', () => {
    if (currentUser?.workspaceId) {
      localStorage.setItem(`igloohub_checklist_dismissed_${currentUser.workspaceId}`, '1');
    }
    document.getElementById('onboardingCard').hidden = true;
  });

  document.querySelectorAll('[data-copy]').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.copy);
      if (target) copyObsLink(target.textContent, btn);
    });
  });

  document.getElementById('gameProfileForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiRpc('saveGameProfile', {
        id: document.getElementById('gpId').value.trim(),
        name: document.getElementById('gpName').value.trim(),
        masthead: document.getElementById('gpMasthead').value.trim(),
        gameLabel: document.getElementById('gpLabel').value.trim() || 'GAME',
        accentColor: document.getElementById('gpAccent').value,
        roles: document.getElementById('gpRoles').value,
        maps: document.getElementById('gpMaps').value
      });
      gameProfiles = res.gameProfiles;
      renderGameProfilesUI();
      setStatus('gpStatus', `Saved game profile: ${res.profile.name}`);
      window.iglooUI.toast(`Saved "${res.profile.name}".`, 'ok');
    } catch (err) {
      setStatus('gpStatus', err.message, true);
      window.iglooUI.toast(err.message, 'error');
    }
  });

  document.getElementById('profileForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = document.getElementById('profPass').value;
    const currentPassword = document.getElementById('profCurrentPass').value;
    const res = await fetch('/api/auth/profile', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        displayName: document.getElementById('profDisplay').value.trim(),
        currentPassword,
        password
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setStatus('profStatus', data.error || 'Could not update profile.', true);
      window.iglooUI.toast(data.error || 'Could not update profile.', 'error');
      return;
    }
    currentUser = data.user;
    document.getElementById('profPass').value = '';
    document.getElementById('profCurrentPass').value = '';
    renderUserCard();
    setStatus('profStatus', 'Profile updated.');
    window.iglooUI.toast('Profile updated.', 'ok');
  });

  async function rotateKey(which, label) {
    const ok = await window.iglooUI.confirm({
      title: `Rotate ${label}?`,
      message: `Existing OBS or vMix links using the old ${label.toLowerCase()} will stop working immediately and must be copied again.`,
      confirmText: 'Rotate Key',
      danger: true
    });
    if (!ok) return;
    const res = await fetch('/api/auth/regenerate-key', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ which })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.user) {
      currentUser = data.user;
      renderGameProfilesUI();
      setStatus('keyStatus', `${label} rotated. Copy your updated URLs above.`);
      window.iglooUI.toast(`${label} rotated.`, 'ok');
    } else {
      window.iglooUI.toast(data.error || 'Failed to rotate key.', 'error');
    }
  }

  document.getElementById('regenOverlayKeyBtn').addEventListener('click', () => rotateKey('overlay', 'Overlay Key'));
  document.getElementById('regenDockKeyBtn').addEventListener('click', () => rotateKey('dock', 'Dock Key'));
  const regenMobileBtn = document.getElementById('regenMobileKeyBtn');
  if (regenMobileBtn) regenMobileBtn.addEventListener('click', () => rotateKey('mobile', 'Mobile POV Key'));

  document.getElementById('logoutBtn').addEventListener('click', async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    location.href = '/login.html';
  });

  async function loadAccounts() {
    const box = document.getElementById('accountsList');
    const res = await fetch('/api/auth/accounts');
    if (!res.ok) return;
    const data = await res.json();
    const list = data.accounts || [];
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'ig-empty';
      empty.textContent = 'No staff accounts yet. Create one below.';
      box.replaceChildren(empty);
      return;
    }

    box.replaceChildren(...list.map(acc => {
      const row = document.createElement('div');
      row.className = 'account-row';

      const info = document.createElement('div');
      info.className = 'account-meta';

      const strongUser = document.createElement('strong');
      strongUser.textContent = acc.username;

      const disp = document.createElement('span');
      disp.textContent = `— ${acc.displayName || acc.username}`;

      const roleBadge = document.createElement('span');
      roleBadge.className = 'ig-badge';
      roleBadge.textContent = ROLE_LABELS[acc.role] || acc.role;

      info.append(strongUser, disp, roleBadge);

      if (acc.workspaceId) {
        const wsBadge = document.createElement('span');
        wsBadge.className = 'ig-badge';
        wsBadge.textContent = `Workspace: ${acc.workspaceId}`;
        info.appendChild(wsBadge);
      }

      row.appendChild(info);

      const actions = document.createElement('div');
      actions.className = 'btn-row';
      if ((acc.role === 'admin' || acc.role === 'manager') && acc.dockKey) {
        const copyKey = document.createElement('button');
        copyKey.type = 'button';
        copyKey.className = 'ig-btn ig-btn-sm ig-btn-ghost';
        copyKey.textContent = 'Copy Dock URL';
        copyKey.addEventListener('click', () => window.iglooUI.copy(`${location.origin}/dashboard/dock.html?key=${encodeURIComponent(acc.dockKey)}`, copyKey));
        actions.appendChild(copyKey);
      }
      const canDelete = acc.username.toLowerCase() !== 'admin' &&
        (currentUser?.role === 'admin' || (currentUser?.role === 'manager' && !['admin', 'manager'].includes(acc.role)));
      if (canDelete) {
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'ig-btn ig-btn-sm ig-btn-danger';
        del.textContent = 'Remove';
        del.addEventListener('click', async () => {
          const ok = await window.iglooUI.confirm({
            title: 'Remove account?',
            message: `Remove "${acc.username}"? They will lose access immediately.`,
            confirmText: 'Remove',
            danger: true
          });
          if (!ok) return;
          const delRes = await fetch('/api/auth/accounts', {
            method: 'DELETE',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ username: acc.username })
          });
          if (delRes.ok) {
            window.iglooUI.toast(`Removed "${acc.username}".`, 'ok');
            loadAccounts();
          } else {
            const errData = await delRes.json().catch(() => ({}));
            window.iglooUI.toast(errData.error || 'Could not remove account.', 'error');
          }
        });
        actions.appendChild(del);
      }
      row.appendChild(actions);
      return row;
    }));
  }

  document.getElementById('accountForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await fetch('/api/auth/accounts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        username: document.getElementById('accUser').value.trim(),
        displayName: document.getElementById('accDisplay').value.trim(),
        password: document.getElementById('accPass').value,
        role: document.getElementById('accRole').value
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setStatus('accStatus', data.error || 'Could not save account.', true);
      window.iglooUI.toast(data.error || 'Could not save account.', 'error');
      return;
    }
    const msg = `Saved ${ROLE_LABELS[data.account.role] || data.account.role} "${data.account.username}".`;
    setStatus('accStatus', msg);
    window.iglooUI.toast(msg, 'ok');
    document.getElementById('accUser').value = '';
    document.getElementById('accDisplay').value = '';
    document.getElementById('accPass').value = '';
    loadAccounts();
  });

  // Backup Export & Import
  function refreshBackupMeta() {
    if (!currentUser) return;
    const saved = localStorage.getItem(`igloohub_last_export_${currentUser.workspaceId}`);
    document.getElementById('lastExportTime').textContent = saved ? new Date(saved).toLocaleString() : 'Never';
  }

  document.getElementById('exportBackupBtn').addEventListener('click', async () => {
    const btn = document.getElementById('exportBackupBtn');
    btn.disabled = true;
    btn.textContent = 'Exporting...';
    setStatus('exportStatus', '');
    try {
      const includeAssets = document.getElementById('exportIncludeAssets').checked;
      const bundle = await apiRpc('exportWorkspace', { includeAssets });
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const stamp = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `${currentUser.workspaceId || 'workspace'}-${stamp}.igloohub.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      localStorage.setItem(`igloohub_last_export_${currentUser.workspaceId}`, new Date().toISOString());
      refreshBackupMeta();

      const warnText = bundle.warnings?.length ? ` (${bundle.warnings.join(' ')})` : '';
      const summary = `Exported ${bundle.gameProfiles?.length || 0} game profile(s) and ${Object.keys(bundle.assets || {}).length} embedded asset(s).${warnText}`;
      setStatus('exportStatus', summary);
      window.iglooUI.toast('Workspace backup downloaded.', 'ok');
    } catch (err) {
      setStatus('exportStatus', err.message, true);
      window.iglooUI.toast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Download Backup (.igloohub.json)';
    }
  });

  document.getElementById('importBackupFile').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    const importBtn = document.getElementById('importBackupBtn');
    pendingImportData = null;
    importBtn.disabled = true;
    setStatus('importStatus', '');
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!parsed || parsed.format !== 'igloohub-workspace-backup') {
        throw new Error('Not a valid IglooHub backup file.');
      }
      pendingImportData = parsed;
      importBtn.disabled = false;
      const gameCount = Object.keys(parsed.games || {}).length;
      const assetCount = Object.keys(parsed.assets || {}).length;
      setStatus('importStatus', `Ready to import: ${gameCount} game(s), ${assetCount} asset(s).`);
    } catch (err) {
      setStatus('importStatus', err.message, true);
      window.iglooUI.toast(err.message, 'error');
    }
  });

  document.getElementById('importBackupBtn').addEventListener('click', async () => {
    if (!pendingImportData) return;
    const mode = document.querySelector('input[name="importMode"]:checked')?.value || 'merge';
    const gameIds = Object.keys(pendingImportData.games || {});
    const totalTeams = gameIds.reduce((n, g) => n + (pendingImportData.games[g]?.teamLibrary?.length || 0), 0);
    const totalLayouts = gameIds.reduce((n, g) => {
      const gd = pendingImportData.games[g] || {};
      return n + (gd.showcaseLayouts?.length || 0) + (gd.victoryLayouts?.length || 0) + (gd.scoreboardLayouts?.length || 0);
    }, 0);
    const assetCount = Object.keys(pendingImportData.assets || {}).length;

    const ok = await window.iglooUI.confirm({
      title: mode === 'replace' ? 'Replace workspace data?' : 'Merge workspace backup?',
      message: [
        `Mode: ${mode.toUpperCase()}`,
        `Games: ${gameIds.length} · Teams: ${totalTeams} · Layouts: ${totalLayouts} · Assets: ${assetCount}`,
        mode === 'replace'
          ? 'Existing teams, layouts, and custom game profiles in this workspace will be replaced.'
          : 'Imported teams and layouts will be merged by ID/name into your existing workspace.'
      ].join('\n'),
      confirmText: mode === 'replace' ? 'Replace Workspace' : 'Merge Backup',
      danger: mode === 'replace'
    });
    if (!ok) return;

    const btn = document.getElementById('importBackupBtn');
    btn.disabled = true;
    btn.textContent = 'Importing...';
    try {
      const res = await apiRpc('importWorkspace', { mode, backup: pendingImportData });
      await loadState();
      const summary = `Imported ${res.gamesImported} game(s), ${res.teamsImported} team(s), ${res.assetsRestored} asset(s).`;
      setStatus('importStatus', summary);
      window.iglooUI.toast(summary, 'ok');
      document.getElementById('importBackupFile').value = '';
      pendingImportData = null;
    } catch (err) {
      setStatus('importStatus', err.message, true);
      window.iglooUI.toast(err.message, 'error');
      btn.disabled = false;
    } finally {
      btn.textContent = 'Review & Import';
    }
  });

  const logoutAllDevicesBtn = document.getElementById('logoutAllDevicesBtn');
  if (logoutAllDevicesBtn) {
    logoutAllDevicesBtn.addEventListener('click', async () => {
      const ok = await window.iglooUI.confirm({
        title: 'Sign out all devices?',
        message: 'Every browser and device currently signed in with this username will be logged out.',
        confirmText: 'Sign Out All',
        danger: true
      });
      if (!ok) return;
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ allDevices: true })
      }).catch(() => {});
      location.href = '/login.html';
    });
  }

  function renderUserCard() {
    if (!currentUser) return;
    const name = currentUser.displayName || currentUser.username;
    const roleLabel = ROLE_LABELS[currentUser.role] || currentUser.role;
    const initials = name.trim().split(/\s+/).map(p => p[0]).join('').slice(0, 2).toUpperCase() || 'IG';
    const av = document.getElementById('userAvatar');
    const nm = document.getElementById('userName');
    const rl = document.getElementById('userRole');
    if (av) av.textContent = initials;
    if (nm) nm.textContent = name;
    if (rl) rl.textContent = roleLabel;
  }

  function applyRoleVisibility(role) {
    document.querySelectorAll('[data-roles]').forEach(el => {
      const allowed = el.dataset.roles.split(',');
      el.hidden = !allowed.includes(role);
    });
    document.querySelectorAll('[data-group-roles]').forEach(grp => {
      const hasVisible = Array.from(grp.querySelectorAll('.tab-btn')).some(b => !b.hidden);
      grp.hidden = !hasVisible;
    });
    const keyRow = document.getElementById('keyRotationRow');
    if (keyRow) keyRow.hidden = !['admin', 'manager'].includes(role);
    const userPill = document.getElementById('currentUser');
    if (userPill) {
      const isOwner = ['admin', 'manager'].includes(role);
      userPill.classList.toggle('is-static', !isOwner);
      userPill.title = isOwner ? 'Open Profile & Staff' : (ROLE_LABELS[role] || role);
    }
  }

  (async () => {
    try {
      const res = await fetch('/api/auth/me');
      const data = await res.json();
      if (!data.authenticated || data.user?.viaKey) {
        location.href = '/login.html';
        return;
      }
      currentUser = data.user;
      renderUserCard();
      document.getElementById('profUser').value = `${currentUser.username} (Workspace: ${currentUser.workspaceId})`;
      document.getElementById('profDisplay').value = currentUser.displayName || currentUser.username;

      applyRoleVisibility(currentUser.role);

      if (['admin', 'manager'].includes(currentUser.role)) {
        document.getElementById('adminAccountsCard').hidden = false;
        if (currentUser.role === 'admin') {
          const roleSel = document.getElementById('accRole');
          const mgrOpt = document.createElement('option');
          mgrOpt.value = 'manager';
          mgrOpt.textContent = 'Production Manager (New Isolated Workspace)';
          roleSel.prepend(mgrOpt);
          roleSel.value = 'manager';
          document.getElementById('accountsCardTitle').textContent = 'Workspaces & Staff';
          document.getElementById('accountsCardDesc').textContent = 'Create Production Managers (each gets an isolated workspace and private keys) or add staff accounts to your workspace.';
        }
      }

      await loadState();
      activateRoute(location.hash || defaultRouteForRole(currentUser.role), !location.hash);
    } catch (_) {
      window.iglooUI.toast('Failed to load workspace session.', 'error');
    }
  })();
})();
