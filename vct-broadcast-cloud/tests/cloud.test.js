import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createIglooServer } from '../src/local-server.js';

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
  const testDataDir = 'D:/DevTools/gemini/tmp/igloohub-rbac-test-' + Date.now();
  fs.mkdirSync(testDataDir, { recursive: true });

  const { server } = await createIglooServer({
    adminUser: 'admin',
    adminPass: '12345',
    dataDir: testDataDir,
    isolatedSeed: true
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Admin logs in and creates Production Manager "studio_b" (isolated workspace)
    const admin = await login(baseUrl, 'admin', '12345');
    assert.equal(admin.user.workspaceId, 'admin');

    const createMgr = await fetch(`${baseUrl}/api/auth/accounts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: admin.cookie },
      body: JSON.stringify({ username: 'studio_b', displayName: 'Studio B', password: 'mgrpass', role: 'manager' })
    });
    assert.equal(createMgr.status, 200);
    const mgrAcc = (await createMgr.json()).account;
    assert.equal(mgrAcc.role, 'manager');
    assert.equal(mgrAcc.workspaceId, 'studio_b');
    assert.notEqual(mgrAcc.overlayKey, admin.user.overlayKey);

    // 2. Production Manager "studio_b" logs in and creates its own Editor, Controller, and Data Manager
    const mgr = await login(baseUrl, 'studio_b', 'mgrpass');
    for (const staff of [
      { username: 'sb_editor', displayName: 'B Editor', password: '123', role: 'editor' },
      { username: 'sb_ctrl', displayName: 'B Controller', password: '123', role: 'controller' },
      { username: 'sb_data', displayName: 'B Data', password: '123', role: 'data_manager' }
    ]) {
      const r = await fetch(`${baseUrl}/api/auth/accounts`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: mgr.cookie },
        body: JSON.stringify(staff)
      });
      assert.equal(r.status, 200, `Manager should be able to create ${staff.role}`);
      const created = (await r.json()).account;
      assert.equal(created.workspaceId, 'studio_b', 'Staff must inherit manager workspaceId');
      assert.equal(created.overlayKey, mgr.user.overlayKey, 'Staff must share workspace overlayKey');
    }

    // 3. Verify Data Manager permissions & workspace isolation
    const sbData = await login(baseUrl, 'sb_data', '123');
    const saveTeamRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: sbData.cookie },
      body: JSON.stringify({ name: 'saveTeam', payload: { id: 'studio_b_team', name: 'STUDIO B SQUAD', abbreviation: 'SBT', approved: true, createOnly: true } })
    });
    assert.equal(saveTeamRes.status, 200, 'Data Manager must be able to save teams');

    const blockedLive = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: sbData.cookie },
      body: JSON.stringify({ name: 'scoreboardTakeLive', payload: {} })
    });
    assert.equal(blockedLive.status, 403, 'Data Manager must be blocked from live broadcast controls');

    // Team created by sb_data appears in studio_b workspace, NOT in admin workspace
    const mgrState = (await (await fetch(`${baseUrl}/api/state`, { headers: { cookie: mgr.cookie } })).json()).state;
    const adminState = (await (await fetch(`${baseUrl}/api/state`, { headers: { cookie: admin.cookie } })).json()).state;
    assert.ok(mgrState.teamLibrary.some(t => t.id === 'studio_b_team'), 'studio_b workspace must see team uploaded by its Data Manager');
    assert.ok(!adminState.teamLibrary.some(t => t.id === 'studio_b_team'), 'admin workspace must remain 100% isolated from studio_b');

    // 4. Verify Editor permissions
    const sbEditor = await login(baseUrl, 'sb_editor', '123');
    assert.equal((await fetch(`${baseUrl}/dashboard/victory-editor.html`, { headers: { cookie: sbEditor.cookie } })).status, 200);
    assert.equal((await fetch(`${baseUrl}/dashboard/control.html`, { headers: { cookie: sbEditor.cookie } })).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: sbEditor.cookie },
      body: JSON.stringify({ name: 'takeLive', payload: {} })
    })).status, 403);

    // 5. Verify Livestream Controller permissions
    const sbCtrl = await login(baseUrl, 'sb_ctrl', '123');
    assert.equal((await fetch(`${baseUrl}/dashboard/dock.html`, { headers: { cookie: sbCtrl.cookie } })).status, 200);
    assert.equal((await fetch(`${baseUrl}/dashboard/library.html`, { headers: { cookie: sbCtrl.cookie } })).status, 403);
    assert.equal((await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: sbCtrl.cookie },
      body: JSON.stringify({ name: 'scoreboardTakeLive', payload: {} })
    })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: sbCtrl.cookie },
      body: JSON.stringify({ name: 'saveTeam', payload: { id: 'bad', name: 'Bad' } })
    })).status, 403);

    console.log('PASS: Production Manager workspace isolation & Editor / Controller / Data Manager RBAC verified.');
  } finally {
    server.close();
    fs.rmSync(testDataDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
