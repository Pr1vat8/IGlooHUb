import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createIglooServer } from '../src/local-server.js';
import { safeNextPath } from '../src/auth.js';
import { P1_MAGIC, P1_HEADER_SIZE, P1_STREAM, P1_FLAG, encodeP1Packet, decodeP1Header } from '../src/p1-protocol.js';

// 1x1 transparent PNG data URL for asset upload / backup tests
const TINY_PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

async function login(baseUrl, username, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  assert.equal(res.status, 200, `Login failed for ${username}`);
  const data = await res.json();
  return { user: data.user, cookie: res.headers.get('set-cookie') };
}

async function runTests() {
  const tmpBase = process.platform === 'win32' ? 'D:/DevTools/gemini/tmp' : os.tmpdir();
  const testDataDir = path.join(tmpBase, 'igloohub-commercial-test-' + Date.now());
  fs.mkdirSync(testDataDir, { recursive: true });

  // 0. Open-redirect helper check
  assert.equal(safeNextPath('/dashboard/control.html'), '/dashboard/control.html');
  assert.equal(safeNextPath('//evil.com'), '/');
  assert.equal(safeNextPath('/\\evil.com'), '/');
  assert.equal(safeNextPath('https://evil.com'), '/');

  // 1. Refuse startup without AUTH_SECRET
  await assert.rejects(
    () => createIglooServer({ adminUser: 'admin', adminPass: 'AdminPass123!', dataDir: testDataDir }),
    /AUTH_SECRET is required/
  );

  const { server } = await createIglooServer({
    adminUser: 'admin',
    adminPass: 'AdminPass123!',
    authSecret: 'test-secret-0123456789abcdef0123456789abcdef',
    dataDir: testDataDir,
    isolatedSeed: true
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 2. Unauthenticated requests return 401 (never fall back to admin tenant)
    for (const url of [
      `${baseUrl}/api/state`,
      `${baseUrl}/api/vmix-data.json`,
      `${baseUrl}/asset-library/teams/alpha/logo.png`
    ]) {
      const r = await fetch(url);
      assert.equal(r.status, 401, `Unauthenticated GET ${url} must return 401`);
    }
    assert.equal((await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'listGameProfiles' })
    })).status, 401);
    assert.equal((await fetch(`${baseUrl}/api/replicant`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'scoreboardDraft', value: {} })
    })).status, 401);

    // Security headers on HTML pages
    const loginHtmlRes = await fetch(`${baseUrl}/login.html`);
    assert.equal(loginHtmlRes.status, 200);
    assert.equal(loginHtmlRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(loginHtmlRes.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.ok(loginHtmlRes.headers.get('content-security-policy')?.includes("script-src 'self'"));
    const loginHtmlBody = await loginHtmlRes.text();
    assert.ok(!loginHtmlBody.includes('12345'), 'login.html must not contain default password hints');

    // 3. Admin logs in and creates Production Manager "studio_b" (min 10-char password enforced)
    const admin = await login(baseUrl, 'admin', 'AdminPass123!');
    assert.equal(admin.user.workspaceId, 'admin');
    assert.ok(admin.user.overlayKey && admin.user.dockKey);
    assert.notEqual(admin.user.overlayKey, admin.user.dockKey);

    const weakPass = await fetch(`${baseUrl}/api/auth/accounts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: admin.cookie },
      body: JSON.stringify({ username: 'studio_b', displayName: 'Studio B', password: 'short', role: 'manager' })
    });
    assert.equal(weakPass.status, 400, 'Passwords shorter than 10 chars must be rejected');

    const createMgr = await fetch(`${baseUrl}/api/auth/accounts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: admin.cookie },
      body: JSON.stringify({ username: 'studio_b', displayName: 'Studio B', password: 'ManagerPass123!', role: 'manager' })
    });
    assert.equal(createMgr.status, 200);
    const mgrAcc = (await createMgr.json()).account;
    assert.equal(mgrAcc.role, 'manager');
    assert.equal(mgrAcc.workspaceId, 'studio_b');
    assert.notEqual(mgrAcc.overlayKey, admin.user.overlayKey);
    assert.notEqual(mgrAcc.dockKey, admin.user.dockKey);

    // 4. Production Manager "studio_b" logs in and creates staff
    const mgr = await login(baseUrl, 'studio_b', 'ManagerPass123!');
    for (const staff of [
      { username: 'sb_editor', displayName: 'B Editor', password: 'EditorPass123!', role: 'editor' },
      { username: 'sb_ctrl', displayName: 'B Controller', password: 'ControlPass123!', role: 'controller' },
      { username: 'sb_data', displayName: 'B Data', password: 'DataMgrPass123!', role: 'data_manager' }
    ]) {
      const r = await fetch(`${baseUrl}/api/auth/accounts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: mgr.cookie },
        body: JSON.stringify(staff)
      });
      assert.equal(r.status, 200, `Manager should be able to create ${staff.role}`);
      const created = (await r.json()).account;
      assert.equal(created.workspaceId, 'studio_b');
      assert.equal(created.overlayKey, mgr.user.overlayKey);
    }

    // 5. Overlay key is strictly read-only
    const overlayKey = mgr.user.overlayKey;
    assert.equal((await fetch(`${baseUrl}/api/state?key=${overlayKey}`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/vmix-data.json?key=${overlayKey}`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/rpc?key=${overlayKey}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'listGameProfiles' })
    })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/rpc?key=${overlayKey}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'takeLive', payload: {} })
    })).status, 403, 'Overlay key must be blocked from write RPCs');
    assert.equal((await fetch(`${baseUrl}/api/replicant?key=${overlayKey}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'scoreboardDraft', value: {} })
    })).status, 403, 'Overlay key must be blocked from replicant writes');
    assert.equal((await fetch(`${baseUrl}/api/auth/accounts`, {
      headers: { 'x-igloo-key': overlayKey }
    })).status, 403, 'Overlay key must be blocked from /api/auth/accounts');
    assert.equal((await fetch(`${baseUrl}/dashboard/dock.html?key=${overlayKey}`)).status, 403, 'Overlay key must not open dock.html');

    // 6. Dock key is controller-scoped (can use dock, cannot touch accounts or team library)
    const dockKey = mgr.user.dockKey;
    assert.equal((await fetch(`${baseUrl}/dashboard/dock.html?key=${dockKey}`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/rpc?key=${dockKey}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'scoreboardTakeLive', payload: {} })
    })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/auth/accounts`, {
      headers: { 'x-igloo-key': dockKey }
    })).status, 403, 'Dock key must be blocked from /api/auth/accounts');
    assert.equal((await fetch(`${baseUrl}/api/rpc?key=${dockKey}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'saveTeam', payload: { id: 'bad', name: 'Bad' } })
    })).status, 403);

    // 7. Replicant allowlist blocks arbitrary state writes and __proto__
    assert.equal((await fetch(`${baseUrl}/api/replicant`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({ name: 'teamLibrary', value: [] })
    })).status, 400, 'Direct writes to teamLibrary replicant must be rejected');
    assert.equal((await fetch(`${baseUrl}/api/replicant`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({ name: '__proto__', value: { polluted: true } })
    })).status, 400, '__proto__ replicant write must be rejected');
    assert.equal((await fetch(`${baseUrl}/api/replicant`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({ name: 'scoreboardDraft', value: { stage: 'GRAND FINAL' } })
    })).status, 200);

    // 8. Data Manager creates a team + uploads a PNG logo; verify tenant asset isolation
    const sbData = await login(baseUrl, 'sb_data', 'DataMgrPass123!');
    const saveTeamRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: sbData.cookie },
      body: JSON.stringify({ name: 'saveTeam', payload: { id: 'studio_b_team', name: 'STUDIO B SQUAD', abbreviation: 'SBT', approved: true, createOnly: true } })
    });
    assert.equal(saveTeamRes.status, 200);

    const uploadRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: sbData.cookie },
      body: JSON.stringify({ name: 'uploadAsset', payload: { teamId: 'studio_b_team', slot: 'logo', dataUrl: TINY_PNG_DATA_URL } })
    });
    assert.equal(uploadRes.status, 200);
    const logoPath = (await uploadRes.json()).result.path;
    assert.ok(logoPath.startsWith('teams/studio_b_team/logo-'));

    // Attach uploaded logo to the team record so workspace backup references it
    const attachLogoRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: sbData.cookie },
      body: JSON.stringify({ name: 'saveTeam', payload: { id: 'studio_b_team', name: 'STUDIO B SQUAD', abbreviation: 'SBT', logo: logoPath, approved: true } })
    });
    assert.equal(attachLogoRes.status, 200);

    // studio_b overlay key can fetch it; admin CANNOT fetch studio_b's asset
    assert.equal((await fetch(`${baseUrl}/asset-library/${logoPath}?key=${overlayKey}`)).status, 200);
    assert.equal((await fetch(`${baseUrl}/asset-library/${logoPath}`, { headers: { cookie: admin.cookie } })).status, 404, 'Admin must not read studio_b assets');

    // 9. RBAC checks for Editor & Controller
    const sbEditor = await login(baseUrl, 'sb_editor', 'EditorPass123!');
    assert.equal((await fetch(`${baseUrl}/dashboard/victory-editor.html`, { headers: { cookie: sbEditor.cookie } })).status, 200);
    assert.equal((await fetch(`${baseUrl}/dashboard/control.html`, { headers: { cookie: sbEditor.cookie } })).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: sbEditor.cookie },
      body: JSON.stringify({ name: 'exportWorkspace', payload: {} })
    })).status, 403, 'Editor must not export workspace');

    const sbCtrl = await login(baseUrl, 'sb_ctrl', 'ControlPass123!');
    assert.equal((await fetch(`${baseUrl}/dashboard/dock.html`, { headers: { cookie: sbCtrl.cookie } })).status, 200);
    assert.equal((await fetch(`${baseUrl}/dashboard/library.html`, { headers: { cookie: sbCtrl.cookie } })).status, 403);

    // 10. Workspace Backup Export -> Import round trip into a fresh workspace "studio_c"
    const exportRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({ name: 'exportWorkspace', payload: { includeAssets: true } })
    });
    assert.equal(exportRes.status, 200);
    const backup = (await exportRes.json()).result;
    assert.equal(backup.format, 'igloohub-workspace-backup');
    assert.ok(backup.assets[logoPath]?.base64, 'Export must embed uploaded team logo');

    // Create fresh manager studio_c and import backup
    const createMgrC = await fetch(`${baseUrl}/api/auth/accounts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: admin.cookie },
      body: JSON.stringify({ username: 'studio_c', displayName: 'Studio C', password: 'StudioCPass123!', role: 'manager' })
    });
    assert.equal(createMgrC.status, 200);
    const mgrC = await login(baseUrl, 'studio_c', 'StudioCPass123!');

    const importRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgrC.cookie },
      body: JSON.stringify({ name: 'importWorkspace', payload: { mode: 'replace', backup } })
    });
    assert.equal(importRes.status, 200);
    const importSummary = (await importRes.json()).result;
    assert.equal(importSummary.assetsRestored, 1);

    const mgrCState = (await (await fetch(`${baseUrl}/api/state`, { headers: { cookie: mgrC.cookie } })).json()).state;
    assert.ok(mgrCState.teamLibrary.some(t => t.id === 'studio_b_team'), 'Imported workspace must contain backed-up team');
    assert.equal((await fetch(`${baseUrl}/asset-library/${logoPath}`, { headers: { cookie: mgrC.cookie } })).status, 200, 'Imported workspace must serve restored logo asset');

    // 11. Per-session logout (doesn't kick out other operators on same username), all-devices logout & login rate limiting
    const sbCtrl2 = await login(baseUrl, 'sb_ctrl', 'ControlPass123!');
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, { method: 'POST', headers: { cookie: sbCtrl.cookie } });
    assert.equal(logoutRes.status, 200);
    assert.equal((await fetch(`${baseUrl}/api/state`, { headers: { cookie: sbCtrl.cookie } })).status, 401, 'Logged-out session token must return 401');
    assert.equal((await fetch(`${baseUrl}/api/state`, { headers: { cookie: sbCtrl2.cookie } })).status, 200, 'Second session on same login must remain active');
    const logoutAllRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: sbCtrl2.cookie },
      body: JSON.stringify({ allDevices: true })
    });
    assert.equal(logoutAllRes.status, 200);
    assert.equal((await fetch(`${baseUrl}/api/state`, { headers: { cookie: sbCtrl2.cookie } })).status, 401, 'All-devices logout must revoke session');

    for (let i = 0; i < 5; i++) {
      const bad = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'sb_ctrl', password: 'WrongPassword!' })
      });
      assert.equal(bad.status, 401);
    }
    const throttled = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'sb_ctrl', password: 'WrongPassword!' })
    });
    assert.equal(throttled.status, 429, 'Login limiter must return 429 after 5 failed attempts');

    // 12. P1 16-byte wire protocol codec round-trip
    const p1Pkt = encodeP1Packet({
      streamType: P1_STREAM.VIDEO,
      flags: P1_FLAG.KEYFRAME | P1_FLAG.H265,
      ptsUs: 1234567890123n,
      payload: new Uint8Array([0x00, 0x00, 0x00, 0x01, 0x40])
    });
    assert.equal(p1Pkt.byteLength, P1_HEADER_SIZE + 5);
    const decoded = decodeP1Header(p1Pkt);
    assert.equal(decoded.magic, P1_MAGIC);
    assert.equal(decoded.streamType, P1_STREAM.VIDEO);
    assert.equal(decoded.flags, P1_FLAG.KEYFRAME | P1_FLAG.H265);
    assert.equal(decoded.ptsUs, 1234567890123n);
    assert.equal(decoded.payloadLen, 5);

    // 13. Mobile POV 8-slot hub, dual audio mix, and scoped mobileKey security
    const mobileKey = mgr.user.mobileKey;
    assert.ok(mobileKey && mobileKey.startsWith('igm_'), 'Owner must have a scoped mobileKey');
    assert.equal((await fetch(`${baseUrl}/api/mobile/state?key=${overlayKey}`)).status, 403, 'Overlay key must be blocked from mobile POV');
    assert.equal((await fetch(`${baseUrl}/api/mobile/state?key=${mobileKey}`)).status, 200, 'Mobile key must read mobile POV state');
    assert.equal((await fetch(`${baseUrl}/api/auth/accounts`, { headers: { 'x-igloo-key': mobileKey } })).status, 403, 'Mobile key must be blocked from accounts');
    assert.equal((await fetch(`${baseUrl}/api/rpc?key=${mobileKey}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'saveTeam', payload: { id: 'x', name: 'X' } })
    })).status, 403, 'Mobile key must be blocked from saveTeam');

    // Push telemetry using mobileKey, cut POV & update dual audio using manager session
    assert.equal((await fetch(`${baseUrl}/api/rpc?key=${mobileKey}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'mobileUpdateTelemetry', payload: { slot: 3, transport: 'usb', codec: 'h265', bitrateKbps: 38000, fps: 60, rttMs: 4, batteryPct: 88, tempC: 36.5 } })
    })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({ name: 'mobileSetActivePov', payload: { slot: 3 } })
    })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({ name: 'mobileSetAudio', payload: { slot: 3, gameAudioGain: 120, micAudioMuted: true } })
    })).status, 200);

    const mobileState = (await (await fetch(`${baseUrl}/api/mobile/state`, { headers: { cookie: mgr.cookie } })).json()).state;
    assert.equal(mobileState.slotCount, 8);
    assert.equal(mobileState.activeSlot, 3);
    assert.equal(typeof mobileState.dashboardsConnected, 'number', 'Mobile state must expose dashboardsConnected');
    assert.equal(mobileState.slots[2].transport, 'usb');
    assert.equal(mobileState.slots[2].bitrateKbps, 38000);
    assert.equal(mobileState.slots[2].gameAudioGain, 120);
    assert.equal(mobileState.slots[2].micAudioMuted, true);

    // Editor cannot open mobile-pov.html; Manager can
    assert.equal((await fetch(`${baseUrl}/dashboard/mobile-pov.html`, { headers: { cookie: sbEditor.cookie } })).status, 403);
    assert.equal((await fetch(`${baseUrl}/dashboard/mobile-pov.html`, { headers: { cookie: mgr.cookie } })).status, 200);

    // 14. IglooCaster VDO.Ninja WHIP tokens, embed URL generation, XSS URL rejection, and OBS Mobile POV overlay
    const genTokRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({ name: 'mobileGenerateToken', payload: { slot: 1 } })
    });
    assert.equal(genTokRes.status, 200);
    const genTokBody = (await genTokRes.json()).result;
    assert.ok(genTokBody.token.startsWith('igloo_pov1_'), 'Generated WHIP token must match slot prefix');
    assert.ok(genTokBody.resolvedEmbedUrl.includes(`whipview=${genTokBody.token}`), 'Resolved embed URL must include whipview token');
    assert.ok(genTokBody.resolvedEmbedUrl.includes('stereo=1'), 'Resolved embed URL must enable stereo by default');

    const updateWhipRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({
        name: 'mobileUpdateSlot',
        payload: { slot: 1, playerName: 'TENZ', teamAbbr: 'SEN', vdoBuffer: '500', vdoMeshcast: true, vdoCustomQuery: 'bitrate=9000' }
      })
    });
    assert.equal(updateWhipRes.status, 200);
    const updatedSlot1 = (await updateWhipRes.json()).result.slot;
    assert.equal(updatedSlot1.playerName, 'TENZ');
    assert.equal(updatedSlot1.teamAbbr, 'SEN');
    assert.ok(updatedSlot1.resolvedEmbedUrl.includes('buffer=500'));
    assert.ok(updatedSlot1.resolvedEmbedUrl.includes('&meshcast'));
    assert.ok(updatedSlot1.resolvedEmbedUrl.includes('bitrate=9000'));

    // Reject javascript: XSS in customEmbedUrl
    const badEmbedRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({
        name: 'mobileUpdateSlot',
        payload: { slot: 2, ingestMode: 'embed', customEmbedUrl: 'javascript:alert(1)' }
      })
    });
    assert.equal(badEmbedRes.status, 400, 'javascript: URLs must be rejected in customEmbedUrl');

    // Multi-Viewer VDO.Ninja + Meshcast mode generates both push & solo view URLs
    const multiRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({
        name: 'mobileUpdateSlot',
        payload: { slot: 4, ingestMode: 'vdo_multi', whipToken: 'igloo_multi_test' }
      })
    });
    assert.equal(multiRes.status, 200);
    const multiSlot = (await multiRes.json()).result.slot;
    assert.ok(multiSlot.resolvedPushUrl.includes('push=igloo_multi_test'), 'vdo_multi push URL must include push token');
    assert.ok(multiSlot.resolvedPushUrl.includes('room=igloo_mobile'), 'vdo_multi push URL must include room=igloo_mobile');
    assert.ok(multiSlot.resolvedPushUrl.includes('meshcast'), 'vdo_multi push URL must include meshcast');
    assert.ok(multiSlot.resolvedEmbedUrl.includes('view=igloo_multi_test'), 'vdo_multi view URL must include view token');
    assert.ok(multiSlot.resolvedEmbedUrl.includes('&solo'), 'vdo_multi view URL must include &solo');
    assert.ok(multiSlot.resolvedEmbedUrl.includes('meshcast'), 'vdo_multi view URL must include meshcast');

    // Raw WHEP URL in embed mode wraps inside /graphics/whep.html
    const whepRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({
        name: 'mobileUpdateSlot',
        payload: { slot: 5, ingestMode: 'embed', customEmbedUrl: 'https://sfo.meshcast.io/whep/demo123' }
      })
    });
    assert.equal(whepRes.status, 200);
    const whepSlot = (await whepRes.json()).result.slot;
    assert.ok(whepSlot.resolvedEmbedUrl.startsWith('/graphics/whep.html?url='), 'Raw WHEP URL must wrap in /graphics/whep.html');
    const whepPageRes = await fetch(`${baseUrl}/graphics/whep.html`);
    assert.equal(whepPageRes.status, 200, '/graphics/whep.html must serve 200');

    // Toggle HUD config
    const cfgRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({ name: 'mobileSetConfig', payload: { showHud: false, standbyPool: true } })
    });
    assert.equal(cfgRes.status, 200);
    assert.equal((await cfgRes.json()).result.showHud, false);

    // OBS Browser Source overlay /graphics/mobile-pov.html serves with frame-src https: http:
    const povOverlayRes = await fetch(`${baseUrl}/graphics/mobile-pov.html?key=${mobileKey}`);
    assert.equal(povOverlayRes.status, 200);
    assert.ok(povOverlayRes.headers.get('content-security-policy')?.includes('frame-src \'self\' https: http:'));

    // 15. Player POV (VDO.Ninja) 10-slot hub, push/view URL generation, roster import, XSS rejection, RBAC & OBS overlay
    assert.equal((await fetch(`${baseUrl}/api/player-pov/state?key=${overlayKey}`)).status, 403, 'Overlay key must be blocked from player POV');
    const ppStateInitRes = await fetch(`${baseUrl}/api/player-pov/state?key=${mobileKey}`);
    assert.equal(ppStateInitRes.status, 200, 'Mobile key must read player POV state');
    const ppInitState = (await ppStateInitRes.json()).state;
    assert.equal(ppInitState.slotCount, 10);
    assert.ok(ppInitState.roomName && ppInitState.roomName.startsWith('igloo_room_'), 'Room name must auto-generate');
    assert.ok(ppInitState.directorUrl.includes(`director=${ppInitState.roomName}`), 'Director URL must include room name');

    // Generate links for all 10 slots
    const genAllRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({ name: 'playerPovGenerateAll', payload: {} })
    });
    assert.equal(genAllRes.status, 200);
    const genAllBody = (await genAllRes.json()).result;
    assert.equal(genAllBody.generated, 10);
    for (const s of genAllBody.state.slots) {
      assert.ok(s.streamId, `Slot ${s.slot} must have streamId`);
      assert.ok(s.resolvedPushUrl.includes(`push=${s.streamId}`), `Slot ${s.slot} push URL must include streamId`);
      assert.ok(s.resolvedPushUrl.includes(`room=${ppInitState.roomName}`), `Slot ${s.slot} push URL must include room`);
      assert.ok(s.resolvedPushUrl.includes('webcam'), `Slot ${s.slot} default push URL must be webcam`);
      assert.ok(s.resolvedPushUrl.includes('noaudio'), `Slot ${s.slot} default push URL must include noaudio`);
      assert.ok(!s.resolvedPushUrl.includes('screenshare'), `Slot ${s.slot} default push URL must not be screenshare`);
      assert.ok(s.resolvedViewUrl.includes(`view=${s.streamId}`), `Slot ${s.slot} view URL must include streamId`);
      assert.ok(s.resolvedViewUrl.includes('&solo'), `Slot ${s.slot} view URL must include &solo for receiver-only mode`);
      assert.ok(s.resolvedViewUrl.includes('cleanoutput'), `Slot ${s.slot} view URL must include cleanoutput`);
    }

    // Switch slot 1 to screen share mode and check push URL flags
    const screenRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({ name: 'playerPovUpdateSlot', payload: { slot: 1, captureMode: 'screen' } })
    });
    assert.equal(screenRes.status, 200);
    const screenSlot1 = (await screenRes.json()).result.slot;
    assert.ok(screenSlot1.resolvedPushUrl.includes('screenshare'), 'Screen push URL must include screenshare flag');

    // Reject javascript: XSS in customViewUrl
    const badCustomRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({ name: 'playerPovUpdateSlot', payload: { slot: 2, captureMode: 'custom', customViewUrl: 'javascript:alert(1)' } })
    });
    assert.equal(badCustomRes.status, 400, 'javascript: URLs must be rejected in customViewUrl');

    // Cut active POV to slot 6 and adjust audio
    assert.equal((await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({ name: 'playerPovSetActive', payload: { slot: 6 } })
    })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({ name: 'playerPovSetAudio', payload: { slot: 6, audioGain: 115, audioMuted: true } })
    })).status, 200);

    // Import active match rosters from Scoreboard into slots 1–10
    const rosterRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({ name: 'playerPovImportRoster', payload: {} })
    });
    assert.equal(rosterRes.status, 200);

    const ppAfter = (await (await fetch(`${baseUrl}/api/player-pov/state`, { headers: { cookie: mgr.cookie } })).json()).state;
    assert.equal(ppAfter.activeSlot, 6);
    assert.equal(ppAfter.slots[5].audioGain, 115);
    assert.equal(ppAfter.slots[5].audioMuted, true);
    assert.ok(ppAfter.slots[0].teamAbbr || ppAfter.slots[5].teamAbbr, 'Import roster should populate team tags');

    // Bulk enable Meshcast relay for multi-viewer Player POV support
    const meshAllRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: mgr.cookie },
      body: JSON.stringify({ name: 'playerPovSetAllMeshcast', payload: { enabled: true } })
    });
    assert.equal(meshAllRes.status, 200);
    const meshAllState = (await meshAllRes.json()).result.state;
    assert.equal(meshAllState.allMeshcast, true);
    assert.equal(typeof meshAllState.dashboardsConnected, 'number', 'Player POV state must expose dashboardsConnected');
    for (const s of meshAllState.slots) {
      if (s.captureMode === 'custom') continue;
      assert.ok(s.resolvedPushUrl.includes('&meshcast'), `Slot ${s.slot} push URL must include &meshcast`);
      assert.ok(s.resolvedViewUrl.includes('&meshcast'), `Slot ${s.slot} view URL must include &meshcast`);
    }

    // RBAC on dashboard page & OBS overlay CSP
    assert.equal((await fetch(`${baseUrl}/dashboard/player-pov.html`, { headers: { cookie: sbEditor.cookie } })).status, 403);
    assert.equal((await fetch(`${baseUrl}/dashboard/player-pov.html`, { headers: { cookie: mgr.cookie } })).status, 200);
    const ppOverlayRes = await fetch(`${baseUrl}/graphics/player-pov.html?key=${mobileKey}`);
    assert.equal(ppOverlayRes.status, 200);
    assert.ok(ppOverlayRes.headers.get('content-security-policy')?.includes('frame-src \'self\' https: http:'));

    console.log('PASS: Security baseline, RBAC, tenant isolation, backup/export/import, P1 protocol, IglooCaster WHIP, Mobile POV & Player POV (VDO.Ninja) all verified.');
  } finally {
    server.close();
    fs.rmSync(testDataDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
