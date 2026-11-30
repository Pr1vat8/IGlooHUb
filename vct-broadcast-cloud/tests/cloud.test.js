import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createIglooServer } from '../src/local-server.js';

async function runTests() {
  const testDataDir = 'D:/DevTools/gemini/tmp/igloohub-test-' + Date.now();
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
    // 1. Admin login & profile + overlay key check
    const goodLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: '12345' })
    });
    assert.equal(goodLogin.status, 200);
    const adminLogin = await goodLogin.json();
    assert.equal(adminLogin.user.username, 'admin');
    assert.ok(adminLogin.user.overlayKey.startsWith('ig_'), 'Admin must have a unique overlayKey');
    const adminCookie = goodLogin.headers.get('set-cookie');

    // 2. Create a second isolated account (caster2) with its own overlayKey
    const createAcc = await fetch(`${baseUrl}/api/auth/accounts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({ username: 'caster2', displayName: 'Studio B', password: 'secret', role: 'operator' })
    });
    assert.equal(createAcc.status, 200);
    const caster2 = (await createAcc.json()).account;
    assert.equal(caster2.username, 'caster2');
    assert.ok(caster2.overlayKey && caster2.overlayKey !== adminLogin.user.overlayKey, 'caster2 must have its own distinct overlayKey');

    // 3. Unauthenticated OBS Dock redirects to login; key-authenticated OBS Dock works directly!
    const unauthDock = await fetch(`${baseUrl}/dashboard/dock.html`, { redirect: 'manual' });
    assert.equal(unauthDock.status, 302);

    const keyDock = await fetch(`${baseUrl}/dashboard/dock.html?key=${encodeURIComponent(caster2.overlayKey)}&game=cs2`, { redirect: 'manual' });
    assert.equal(keyDock.status, 200, 'OBS Custom Browser Dock with ?key=&game= must authenticate without login screen');

    // 4. Multi-tenant + Per-Game isolation check
    // Mutate caster2's CS2 scoreboard via its overlayKey without affecting admin's Valorant scoreboard
    const cs2Score = await fetch(`${baseUrl}/api/rpc?key=${encodeURIComponent(caster2.overlayKey)}&game=cs2`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'scoreboardAdjustScore', payload: { field: 'leftScore', delta: 1 } })
    });
    assert.equal(cs2Score.status, 200);

    const caster2Cs2State = (await (await fetch(`${baseUrl}/api/state?key=${encodeURIComponent(caster2.overlayKey)}&game=cs2`)).json()).state;
    const caster2ValState = (await (await fetch(`${baseUrl}/api/state?key=${encodeURIComponent(caster2.overlayKey)}&game=valorant`)).json()).state;
    const adminValState = (await (await fetch(`${baseUrl}/api/state?key=${encodeURIComponent(adminLogin.user.overlayKey)}&game=valorant`)).json()).state;

    assert.equal(caster2Cs2State.scoreboardDraft.leftScore, 1, 'caster2 CS2 leftScore should be 1');
    assert.equal(caster2Cs2State.activeGameProfile.masthead, 'COUNTER-STRIKE 2');
    assert.equal(caster2ValState.scoreboardDraft.leftScore, 0, 'caster2 Valorant state must be isolated from CS2');
    assert.equal(adminValState.scoreboardDraft.leftScore, 0, 'admin state must be isolated from caster2');

    // 5. vMix JSON feed respects both ?key= and ?game=
    const vmixCs2 = await (await fetch(`${baseUrl}/api/vmix-data.json?key=${encodeURIComponent(caster2.overlayKey)}&game=cs2`)).json();
    assert.equal(vmixCs2.masthead, 'COUNTER-STRIKE 2');
    assert.equal(vmixCs2.leftGameScore, 1);
    assert.equal(vmixCs2.gameNumber, 'MAP 1');

    // 6. Custom Game Profile creation
    const customRes = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: adminCookie },
      body: JSON.stringify({
        name: 'saveGameProfile',
        payload: { id: 'pubgm', name: 'PUBG Mobile', masthead: 'PUBG MOBILE PRO', gameLabel: 'MATCH', maps: 'ERANGEL, MIRAMAR' }
      })
    });
    assert.equal(customRes.status, 200);
    const customData = (await customRes.json()).result;
    assert.equal(customData.profile.id, 'pubgm');
    assert.deepEqual(customData.profile.maps, ['ERANGEL', 'MIRAMAR']);

    console.log('PASS: Multi-tenant account isolation, per-game profiles, key-authenticated OBS Dock, and vMix feed verified.');
  } finally {
    server.close();
    fs.rmSync(testDataDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
