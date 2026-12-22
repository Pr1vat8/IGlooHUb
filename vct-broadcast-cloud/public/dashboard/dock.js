/* global nodecg */
'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const copy = val => JSON.parse(JSON.stringify(val));
  const request = (name, payload = {}) => nodecg.sendMessage(name, payload);
  const ctx = window.iglooContext || { key: '', game: '' };

  let teams = [], scoreDraft = null, scoreProgram = null, showcaseDraft = null, showcaseProgram = null;
  let activeGameProfile = null, gameProfiles = [];
  let busy = false;

  const approvedTeams = () => teams.filter(t => t.approved);
  const findTeam = id => teams.find(t => t.id === id);

  function setStatus(msg, isError = false) {
    $('status').textContent = msg;
    $('status').style.color = isError ? '#ff9da8' : '#8cd8bf';
  }

  function renderGameControls() {
    const profile = activeGameProfile || { id: 'valorant', name: 'Valorant', shortName: 'VALORANT', accentColor: '#ff4655', gameLabel: 'GAME', maps: ['ASCENT'] };
    document.documentElement.style.setProperty('--accent', profile.accentColor || '#ff4655');
    $('gameProfileBadge').textContent = `${profile.shortName || profile.name} · OBS DOCK`;
    $('dockTitle').textContent = `${profile.name}`;
    $('pinnedBadge').textContent = ctx.game ? 'PINNED' : 'SYNCED';
    $('pinnedBadge').classList.toggle('on', Boolean(ctx.game));

    const gameSel = $('dockGameSelect');
    if (gameProfiles.length) {
      gameSel.replaceChildren(...gameProfiles.map(g => {
        const opt = document.createElement('option');
        opt.value = g.id;
        opt.textContent = g.name;
        return opt;
      }));
      gameSel.value = profile.id;
    }

    const mapSel = $('dockMapSelect');
    const maps = Array.isArray(profile.maps) && profile.maps.length ? profile.maps : ['GAME 1', 'GAME 2', 'GAME 3'];
    const currentMap = scoreDraft?.mapName || maps[0];
    const allMaps = maps.includes(currentMap) ? maps : [currentMap, ...maps];
    mapSel.replaceChildren(...allMaps.map(m => {
      const opt = document.createElement('option');
      opt.value = m;
      opt.textContent = m;
      return opt;
    }));
    mapSel.value = currentMap;
  }

  function renderTeamsAndScores() {
    const approved = approvedTeams();
    for (const [selId, key] of [['dockLeftTeam', 'leftId'], ['dockRightTeam', 'rightId']]) {
      const sel = $(selId);
      sel.replaceChildren(...approved.map(t => {
        const opt = document.createElement('option');
        opt.value = t.id;
        opt.textContent = t.name;
        return opt;
      }));
      if (scoreDraft?.[key]) sel.value = scoreDraft[key];
    }

    const left = findTeam(scoreDraft?.leftId);
    const right = findTeam(scoreDraft?.rightId);
    $('leftTeam').textContent = left ? `${left.abbreviation} · ${left.name}` : 'Left team';
    $('rightTeam').textContent = right ? `${right.abbreviation} · ${right.name}` : 'Right team';
    $('leftScore').textContent = String(scoreDraft?.leftScore ?? 0);
    $('rightScore').textContent = String(scoreDraft?.rightScore ?? 0);
    $('leftSeries').textContent = String(scoreDraft?.leftSeries ?? 0);
    $('rightSeries').textContent = String(scoreDraft?.rightSeries ?? 0);
    if (scoreDraft?.bestOf) $('dockBestOf').value = String(scoreDraft.bestOf);
    if (scoreDraft?.mapNumber) $('dockGameNum').value = String(scoreDraft.mapNumber);

    const gLabel = activeGameProfile?.gameLabel || 'GAME';
    const gNum = scoreDraft?.mapNumber || 1;
    $('dockRoundWin1').textContent = `🏆 T1 ${gLabel} ${gNum} Win`;
    $('dockRoundWin2').textContent = `🏆 T2 ${gLabel} ${gNum} Win`;

    const scoreOn = Boolean(scoreProgram?.scene && scoreProgram.action !== 'hide');
    $('scoreAir').textContent = scoreOn ? 'ON AIR' : 'OFF';
    $('scoreAir').classList.toggle('on', scoreOn);

    const showOn = Boolean(showcaseProgram?.scene && showcaseProgram.action !== 'hide');
    $('showcaseAir').textContent = showOn ? 'ON AIR' : 'OFF';
    $('showcaseAir').classList.toggle('on', showOn);

    const sLeft = findTeam(showcaseDraft?.leftId);
    const sRight = findTeam(showcaseDraft?.rightId);
    $('showcaseTeams').textContent = sLeft && sRight ? `${sLeft.name} vs ${sRight.name}` : 'Choose two approved teams in Team Library.';

    const ready = approved.length >= 2 && Boolean(scoreDraft);
    document.querySelectorAll('button[data-field], #swapSides, #showScoreboard, #hideScoreboard, #showTeam1, #showTeam2, #dockRoundWin1, #dockRoundWin2, #dockSeriesWin1, #dockSeriesWin2, #fullRoster, #outro, #hideShowcase').forEach(btn => {
      btn.disabled = busy || !ready;
    });
    $('connection').textContent = '● Live';
  }

  async function runAction(fn, okMsg) {
    if (busy) return;
    busy = true;
    renderTeamsAndScores();
    try {
      await fn();
      if (okMsg) setStatus(okMsg);
    } catch (err) {
      setStatus(err.message || String(err), true);
    } finally {
      busy = false;
      renderTeamsAndScores();
    }
  }

  async function saveScorePatch(patch, okMsg) {
    if (!scoreDraft) return;
    const next = { ...copy(scoreDraft), ...patch };
    await runAction(async () => {
      await request('scoreboardSaveDraft', next);
      if (showcaseDraft && (patch.leftId || patch.rightId)) {
        await request('saveDraft', { ...copy(showcaseDraft), leftId: next.leftId, rightId: next.rightId });
      }
    }, okMsg);
  }

  $('dockGameSelect').addEventListener('change', async () => {
    const nextGameId = $('dockGameSelect').value;
    if (ctx.game) {
      // Navigate the OBS dock directly to the selected Game Profile URL preserving ?key=
      const q = new URLSearchParams(location.search);
      q.set('game', nextGameId);
      location.search = q.toString();
    } else {
      await runAction(() => request('setActiveGame', { gameId: nextGameId }), `Switched game profile to ${nextGameId.toUpperCase()}`);
    }
  });

  $('dockLeftTeam').addEventListener('change', () => {
    const nextLeft = $('dockLeftTeam').value;
    const nextRight = scoreDraft.rightId === nextLeft ? scoreDraft.leftId : scoreDraft.rightId;
    saveScorePatch({ leftId: nextLeft, rightId: nextRight }, 'Updated matchup teams.');
  });

  $('dockRightTeam').addEventListener('change', () => {
    const nextRight = $('dockRightTeam').value;
    const nextLeft = scoreDraft.leftId === nextRight ? scoreDraft.rightId : scoreDraft.leftId;
    saveScorePatch({ leftId: nextLeft, rightId: nextRight }, 'Updated matchup teams.');
  });

  $('dockBestOf').addEventListener('change', () => {
    saveScorePatch({ bestOf: Number($('dockBestOf').value) || 3 }, 'Updated series format.');
  });

  $('dockMapSelect').addEventListener('change', () => {
    const mapName = $('dockMapSelect').value;
    const next = copy(scoreDraft);
    next.mapName = mapName;
    const idx = Math.max(0, (Number(next.mapNumber) || 1) - 1);
    if (Array.isArray(next.seriesMaps) && next.seriesMaps[idx]) next.seriesMaps[idx].name = mapName;
    saveScorePatch({ mapName, seriesMaps: next.seriesMaps }, `Map set to ${mapName}.`);
  });

  $('dockGameNum').addEventListener('change', () => {
    const num = Number($('dockGameNum').value) || 1;
    saveScorePatch({ mapNumber: num, roundNumber: num }, `Switched to Game ${num}.`);
  });

  document.querySelectorAll('button[data-field]').forEach(btn => {
    btn.addEventListener('click', () => {
      runAction(() => request('scoreboardAdjustScore', { field: btn.dataset.field, delta: Number(btn.dataset.delta) }), 'Score updated.');
    });
  });

  $('swapSides').addEventListener('click', () => runAction(() => request('scoreboardSwapSides'), 'Swapped sides.'));
  $('showScoreboard').addEventListener('click', () => runAction(() => request('scoreboardTakeLive'), 'Scoreboard live.'));
  $('hideScoreboard').addEventListener('click', () => runAction(() => request('scoreboardHideLive'), 'Scoreboard hidden.'));

  $('showTeam1').addEventListener('click', () => runAction(() => request('takeLive', { teamSide: 'left' }), 'Showing Team 1 live.'));
  $('showTeam2').addEventListener('click', () => runAction(() => request('takeLive', { teamSide: 'right' }), 'Showing Team 2 live.'));
  $('dockRoundWin1').addEventListener('click', () => runAction(() => request('triggerWinShowcase', { type: 'game-win', teamSide: 'left', target: 'live', source: 'scoreboard' }), 'Team 1 Game Win live!'));
  $('dockRoundWin2').addEventListener('click', () => runAction(() => request('triggerWinShowcase', { type: 'game-win', teamSide: 'right', target: 'live', source: 'scoreboard' }), 'Team 2 Game Win live!'));
  $('dockSeriesWin1').addEventListener('click', () => runAction(() => request('triggerWinShowcase', { type: 'series-win', teamSide: 'left', target: 'live', source: 'scoreboard' }), 'Team 1 Series Win live!'));
  $('dockSeriesWin2').addEventListener('click', () => runAction(() => request('triggerWinShowcase', { type: 'series-win', teamSide: 'right', target: 'live', source: 'scoreboard' }), 'Team 2 Series Win live!'));
  $('fullRoster').addEventListener('click', () => runAction(() => request('liveControl', { action: 'next' }), 'Showing full roster.'));
  $('outro').addEventListener('click', () => runAction(() => request('liveControl', { action: 'outro' }), 'Animating out showcase.'));
  $('hideShowcase').addEventListener('click', () => runAction(() => request('liveControl', { action: 'hide' }), 'Showcase hidden.'));

  nodecg.Replicant('activeGameProfile').on('change', v => { activeGameProfile = v; renderGameControls(); renderTeamsAndScores(); });
  nodecg.Replicant('gameProfiles').on('change', v => { gameProfiles = Array.isArray(v) ? v : []; renderGameControls(); });
  nodecg.Replicant('teamLibrary').on('change', v => { teams = Array.isArray(v) ? v : []; renderTeamsAndScores(); });
  nodecg.Replicant('scoreboardDraft').on('change', v => { scoreDraft = v; renderGameControls(); renderTeamsAndScores(); });
  nodecg.Replicant('scoreboardProgram').on('change', v => { scoreProgram = v; renderTeamsAndScores(); });
  nodecg.Replicant('showcaseDraft').on('change', v => { showcaseDraft = v; renderTeamsAndScores(); });
  nodecg.Replicant('showcaseProgram').on('change', v => { showcaseProgram = v; renderTeamsAndScores(); });

  // --- Mobile POV (IglooCaster WHIP / P1) Quick-Cut inside OBS Dock ---
  let mobileState = null;
  let mobileWs = null;
  const povGridEl = $('dockPovGrid');
  const povAirEl = $('povAir');
  const povClearBtn = $('dockClearPov');

  function renderDockPov() {
    if (!povGridEl || !mobileState) return;
    const active = mobileState.activeSlot || 0;
    if (povAirEl) {
      povAirEl.textContent = active > 0 ? `POV 0${active}` : 'OFF';
      povAirEl.classList.toggle('on', active > 0);
    }
    povGridEl.replaceChildren(...(mobileState.slots || []).map(slot => {
      const isLive = active === slot.slot;
      const isArmed = Boolean(slot.resolvedEmbedUrl && slot.armed !== false) || Boolean(slot.connected);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'pov-dock-btn' + (isLive ? ' primary' : '') + (isArmed ? ' is-armed' : '');
      const top = document.createElement('strong');
      top.textContent = `0${slot.slot}`;
      const sub = document.createElement('span');
      sub.textContent = slot.playerName || slot.teamAbbr || (isArmed ? 'ARMED' : 'IDLE');
      btn.append(top, sub);
      btn.addEventListener('click', () => {
        runAction(() => request('mobileSetActivePov', { slot: slot.slot }), `Cut to Mobile POV 0${slot.slot}.`);
      });
      return btn;
    }));
  }

  if (povClearBtn) {
    povClearBtn.addEventListener('click', () => {
      runAction(() => request('mobileSetActivePov', { slot: 0 }), 'Mobile POV cut off air.');
    });
  }

  function connectDockMobileWs() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const q = new URLSearchParams({ role: 'dashboard' });
    if (ctx.key) q.set('key', ctx.key);
    mobileWs = new WebSocket(`${proto}//${location.host}/api/mobile/signal?${q.toString()}`);
    mobileWs.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if ((msg.type === 'mobile_init' || msg.type === 'mobile_state') && msg.state) {
          mobileState = msg.state;
          renderDockPov();
        } else if (msg.type === 'pov_cut' && mobileState) {
          mobileState.activeSlot = msg.slot;
          renderDockPov();
        }
      } catch (_) {}
    });
    mobileWs.addEventListener('close', () => setTimeout(connectDockMobileWs, 3000));
    mobileWs.addEventListener('error', () => { try { mobileWs.close(); } catch (_) {} });
  }

  request('mobileGetState').then((st) => {
    if (st) {
      mobileState = st;
      renderDockPov();
    }
  }).catch(() => {});
  connectDockMobileWs();
})();
