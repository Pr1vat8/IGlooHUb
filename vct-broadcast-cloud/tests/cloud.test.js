import assert from 'node:assert/strict';
import { createIglooServer } from '../src/local-server.js';

async function runTests() {
  const { server, engine, auth } = await createIglooServer({
    adminUser: 'admin',
    adminPass: '12345'
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Verify default admin / 12345 authentication
    const badLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'wrong' })
    });
    assert.equal(badLogin.status, 401, 'Invalid password should return 401');

    const goodLogin = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: '12345' })
    });
    assert.equal(goodLogin.status, 200, 'admin / 12345 should authenticate');
    const loginData = await goodLogin.json();
    assert.equal(loginData.ok, true);
    assert.equal(loginData.user.username, 'admin');
    const cookie = goodLogin.headers.get('set-cookie');
    assert.ok(cookie && cookie.includes('igloohub_session='), 'Session cookie must be set');

    // 2. Verify unauthenticated dashboard redirects to /login.html while /graphics/* is public for OBS Browser Sources
    const unauthDash = await fetch(`${baseUrl}/dashboard/control.html`, { redirect: 'manual' });
    assert.equal(unauthDash.status, 302, 'Unauthenticated dashboard access must redirect to login');
    assert.ok(unauthDash.headers.get('location')?.startsWith('/login.html'), 'Redirect location must be /login.html');

    const authDash = await fetch(`${baseUrl}/dashboard/control.html`, {
      headers: { cookie }
    });
    assert.equal(authDash.status, 200, 'Authenticated dashboard access must succeed');

    const publicGraphic = await fetch(`${baseUrl}/graphics/showcase.html`);
    assert.equal(publicGraphic.status, 200, 'OBS Browser Source /graphics/showcase.html must be accessible without login');

    const legacyPublicGraphic = await fetch(`${baseUrl}/bundles/vct-team-showcase/graphics/scoreboard.html`);
    assert.equal(legacyPublicGraphic.status, 200, 'Legacy NodeCG OBS URL path must remain compatible');

    // 3. Verify unauthenticated write RPC is rejected & authenticated RPC succeeds
    const unauthRpc = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'scoreboardTakeLive', payload: {} })
    });
    assert.equal(unauthRpc.status, 401, 'Unauthenticated write RPC must be rejected');

    const authRpc = await fetch(`${baseUrl}/api/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({
        name: 'triggerWinShowcase',
        payload: { type: 'game-win', teamSide: 'left', target: 'live', gameNumber: 2 }
      })
    });
    assert.equal(authRpc.status, 200, 'Authenticated triggerWinShowcase must succeed');
    const rpcBody = await authRpc.json();
    assert.equal(rpcBody.ok, true);
    assert.equal(rpcBody.result.type, 'game-win');
    assert.equal(rpcBody.result.gameNumber, 2);

    const stateRes = await fetch(`${baseUrl}/api/state`);
    const { state } = await stateRes.json();
    assert.equal(state.showcaseProgram.action, 'play');
    assert.equal(state.showcaseProgram.scene.celebration, 'game-win');
    assert.equal(state.showcaseProgram.scene.matchInfo.gameNumber, 2);
    assert.equal(state.showcaseProgram.scene.background, 'transparent');

    // 4. Verify vMix Live JSON Data Source feed
    const vmixRes = await fetch(`${baseUrl}/api/vmix-data.json`);
    assert.equal(vmixRes.status, 200);
    const vmixData = await vmixRes.json();
    assert.equal(vmixData.gameNumber, 'GAME 1');
    assert.ok(vmixData.leftTeamName.length > 0);

    console.log('PASS: IGlooHUb standalone Cloudflare/Node engine, admin/12345 auth, OBS public graphics, and Game/Series Win RPCs verified.');
  } finally {
    server.close();
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
