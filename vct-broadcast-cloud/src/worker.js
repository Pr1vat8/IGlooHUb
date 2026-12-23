import { createTenantEngine } from './tenant-engine.js';
import { createMobileHub } from './mobile-hub.js';
import { createPlayerPovHub } from './player-pov-hub.js';
import {
  createAccountManager,
  createLoginLimiter,
  generateSecret,
  makeSessionCookie,
  clearSessionCookie,
  canRoleRunRpc,
  canRoleWriteReplicant,
  canRoleAccessPage,
  READ_ONLY_RPCS
} from './auth.js';

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-igloohub-version': '3.0'
};

const CSP_HTML = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://valorant-api.com https://media.valorant-api.com",
  "font-src 'self' data:",
  "connect-src 'self' ws: wss: https://valorant-api.com",
  "media-src 'self' blob: https: http:",
  "frame-src 'self' https: http:",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');

function withSecurityHeaders(response, isHtml = false) {
  const headers = new Headers(response.headers);
  headers.set('x-content-type-options', 'nosniff');
  headers.set('referrer-policy', 'strict-origin-when-cross-origin');
  headers.set('x-frame-options', 'SAMEORIGIN');
  if (isHtml) headers.set('content-security-policy', CSP_HTML);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders }
  });
}

function normalizeUrlPath(pathname) {
  if (pathname.startsWith('/bundles/vct-team-showcase/')) {
    return pathname.replace('/bundles/vct-team-showcase/', '/');
  }
  return pathname;
}

function isSecureRequest(request) {
  try {
    return new URL(request.url).protocol === 'https:';
  } catch (_) {
    return false;
  }
}

export class BroadcastHubDO {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sockets = new Map(); // ws -> { pinnedGameId: string }
    this.authReadyPromise = null;
    this.engineReadyPromise = null;
    this.workspaceId = 'admin';
    this.loginLimiter = createLoginLimiter();
    this.auth = null;

    const r2Key = (relPath) => `tenants/${this.workspaceId}/${relPath}`;

    this.engine = createTenantEngine({
      loadTenantState: async () => {
        const tenant = await this.state.storage.get('tenantState');
        if (tenant) return tenant;
        return (await this.state.storage.get('broadcastState')) || null;
      },
      saveTenantState: async (snapshot) => {
        await this.state.storage.put('tenantState', snapshot);
      },
      putAsset: async (relPath, bytes, contentType) => {
        if (this.env?.ASSETS_BUCKET) {
          await this.env.ASSETS_BUCKET.put(r2Key(relPath), bytes, {
            httpMetadata: { contentType, cacheControl: 'public, max-age=31536000, immutable' }
          });
        } else {
          await this.state.storage.put(`asset:${relPath}`, { bytes: Array.from(bytes), contentType });
        }
      },
      readAsset: async (relPath) => {
        if (this.env?.ASSETS_BUCKET) {
          const obj = await this.env.ASSETS_BUCKET.get(r2Key(relPath));
          if (!obj) return null;
          return {
            bytes: new Uint8Array(await obj.arrayBuffer()),
            contentType: obj.httpMetadata?.contentType || 'application/octet-stream'
          };
        }
        const item = await this.state.storage.get(`asset:${relPath}`);
        if (!item) return null;
        return { bytes: new Uint8Array(item.bytes), contentType: item.contentType || 'application/octet-stream' };
      },
      deleteAssetPrefix: async (prefix, keepRelPath) => {
        if (this.env?.ASSETS_BUCKET && typeof this.env.ASSETS_BUCKET.list === 'function') {
          const fullPrefix = r2Key(prefix);
          const keepKey = r2Key(keepRelPath);
          const listed = await this.env.ASSETS_BUCKET.list({ prefix: fullPrefix });
          for (const obj of listed.objects || []) {
            if (obj.key !== keepKey) {
              await this.env.ASSETS_BUCKET.delete(obj.key);
            }
          }
        }
      }
    });

    this.mobile = createMobileHub({
      loadState: async () => (await this.state.storage.get('mobileState')) || null,
      saveState: async (snap) => { await this.state.storage.put('mobileState', snap); }
    });

    this.playerPov = createPlayerPovHub({
      loadState: async () => (await this.state.storage.get('playerPovState')) || null,
      saveState: async (snap) => { await this.state.storage.put('playerPovState', snap); }
    });

    this.engine.subscribe(({ gameId, changedKeys, state: decorated, switchedGlobal }) => {
      for (const [ws, meta] of this.sockets.entries()) {
        const targetGame = meta.pinnedGameId || this.engine.getActiveGameId();
        if (meta.pinnedGameId) {
          if (meta.pinnedGameId !== gameId) continue;
        } else if (!switchedGlobal && gameId !== targetGame) {
          continue;
        }
        const patch = {};
        if (switchedGlobal && !meta.pinnedGameId) {
          Object.assign(patch, decorated);
        } else {
          for (const k of changedKeys) {
            if (k in decorated) patch[k] = decorated[k];
          }
        }
        const msg = JSON.stringify({ type: switchedGlobal && !meta.pinnedGameId ? 'init' : 'replicants', data: patch });
        try { ws.send(msg); } catch (_) { this.sockets.delete(ws); }
      }
    });
  }

  async ensureAuthReady() {
    if (!this.authReadyPromise) {
      this.authReadyPromise = (async () => {
        let secret = this.env?.AUTH_SECRET || (await this.state.storage.get('authSecret'));
        if (!secret) {
          secret = generateSecret();
          await this.state.storage.put('authSecret', secret);
        }
        this.auth = createAccountManager({
          defaultUser: this.env?.ADMIN_USER || 'admin',
          adminPassword: this.env?.ADMIN_PASSWORD || '',
          secret,
          loadAccounts: async () => (await this.state.storage.get('accounts')) || [],
          saveAccounts: async (list) => { await this.state.storage.put('accounts', list); }
        });
        await this.auth.ensureInitialized();
      })().catch((err) => { this.authReadyPromise = null; throw err; });
    }
    return this.authReadyPromise;
  }

  async ensureEngineReady() {
    if (!this.engineReadyPromise) {
      this.engineReadyPromise = Promise.all([this.engine.init(), this.mobile.init(), this.playerPov.init()])
        .catch((err) => { this.engineReadyPromise = null; throw err; });
    }
    return this.engineReadyPromise;
  }

  async fetch(request) {
    const wsHeader = request.headers.get('x-igloo-workspace');
    if (wsHeader && /^[a-z0-9_.-]{2,32}$/.test(wsHeader)) {
      this.workspaceId = wsHeader;
    }

    const url = new URL(request.url);
    const pathname = normalizeUrlPath(url.pathname);
    const pinnedGameId = url.searchParams.get('game') || '';
    const secureCookie = isSecureRequest(request);

    // Auth registry endpoints (routed to the global auth DO)
    if (pathname.startsWith('/api/auth/')) {
      await this.ensureAuthReady();
    } else {
      await this.ensureEngineReady();
    }
    if (pathname === '/api/auth/login' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'unknown';
      const limitKey = `${ip}:${String(body.username || '').trim().toLowerCase()}`;
      if (this.loginLimiter.isBlocked(limitKey)) {
        return jsonResponse({ ok: false, error: 'Too many failed sign-in attempts. Try again in 15 minutes.' }, 429);
      }
      const user = await this.auth.verifyCredentials(body.username, body.password);
      if (!user) {
        this.loginLimiter.recordFailure(limitKey);
        return jsonResponse({ ok: false, error: 'Invalid username or password.' }, 401);
      }
      this.loginLimiter.reset(limitKey);
      const token = await this.auth.createToken(user);
      const { sessionVersion: _sv, ...publicUser } = user;
      return jsonResponse({ ok: true, user: publicUser, token }, 200, {
        'set-cookie': makeSessionCookie(token, { secure: secureCookie })
      });
    }

    if (pathname === '/api/auth/logout' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const user = await this.auth.authenticateHeaders(request.headers);
      if (user && !user.viaKey) {
        if (body?.allDevices === true || !user.sid) {
          await this.auth.revokeSessions(user);
        } else {
          this.auth.revokeSingleSession(user.sid, user.sessionExp);
        }
      }
      return jsonResponse({ ok: true }, 200, { 'set-cookie': clearSessionCookie({ secure: secureCookie }) });
    }

    if (pathname === '/api/auth/me') {
      const keyParam = url.searchParams.get('key') || '';
      const user = await this.auth.authenticateHeaders(request.headers, keyParam);
      if (!user) return jsonResponse({ authenticated: false, user: null });
      const { sid: _sid, sessionExp: _exp, ...publicUser } = user;
      return jsonResponse({ authenticated: true, user: publicUser });
    }

    if (pathname === '/api/auth/profile' && request.method === 'POST') {
      const user = await this.auth.authenticateHeaders(request.headers);
      if (!user || user.viaKey) return jsonResponse({ error: 'Authentication required.' }, 401);
      try {
        const body = await request.json().catch(() => ({}));
        const result = await this.auth.updateProfile(user, body);
        const extra = {};
        if (result.revoked) {
          const freshToken = await this.auth.createToken({ ...result.user, sessionVersion: result.sessionVersion });
          extra['set-cookie'] = makeSessionCookie(freshToken, { secure: secureCookie });
        }
        return jsonResponse({ ok: true, user: result.user }, 200, extra);
      } catch (err) {
        return jsonResponse({ error: err.message }, 400);
      }
    }

    if (pathname === '/api/auth/regenerate-key' && request.method === 'POST') {
      const user = await this.auth.authenticateHeaders(request.headers);
      if (!user || user.viaKey) return jsonResponse({ error: 'Authentication required.' }, 401);
      try {
        const body = await request.json().catch(() => ({}));
        const which = ['overlay', 'dock', 'mobile', 'both', 'all'].includes(body?.which) ? body.which : 'both';
        const updated = await this.auth.regenerateKeys(user, which);
        return jsonResponse({ ok: true, user: updated });
      } catch (err) {
        return jsonResponse({ error: err.message }, 403);
      }
    }

    if (pathname === '/api/auth/accounts') {
      const user = await this.auth.authenticateHeaders(request.headers);
      if (!user || user.viaKey || !['admin', 'manager'].includes(user.role)) {
        return jsonResponse({ error: 'Admin or Production Manager login required.' }, 403);
      }
      if (request.method === 'GET') {
        return jsonResponse({ accounts: await this.auth.listAccounts(user) });
      }
      if (request.method === 'POST') {
        try {
          const body = await request.json();
          const created = await this.auth.upsertAccount(user, body);
          return jsonResponse({ ok: true, account: created, accounts: await this.auth.listAccounts(user) });
        } catch (err) {
          return jsonResponse({ error: err.message }, 400);
        }
      }
      if (request.method === 'DELETE') {
        try {
          const body = await request.json();
          await this.auth.removeAccount(user, body.username);
          return jsonResponse({ ok: true, accounts: await this.auth.listAccounts(user) });
        } catch (err) {
          return jsonResponse({ error: err.message }, 400);
        }
      }
    }

    // Mobile POV WebRTC Signaling & OBS Bridge WebSocket
    if (pathname === '/api/mobile/signal' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const role = url.searchParams.get('role') || 'dashboard';
      const slot = Number(url.searchParams.get('slot') || 0);
      const clientId = url.searchParams.get('cid') || '';
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      const peerId = crypto.randomUUID();
      try {
        this.mobile.registerPeer(peerId, { role, slot, clientId, send: (msg) => server.send(msg) });
      } catch (err) {
        server.send(JSON.stringify({ type: 'error', error: err.message }));
        server.close(1008, err.message);
        return new Response(null, { status: 101, webSocket: client });
      }
      server.addEventListener('message', (event) => {
        if (typeof event.data === 'string' && event.data.length <= 65536) {
          this.mobile.handleMessage(peerId, event.data).catch(() => {});
        }
      });
      const cleanup = () => this.mobile.unregisterPeer(peerId);
      server.addEventListener('close', cleanup);
      server.addEventListener('error', cleanup);
      return new Response(null, { status: 101, webSocket: client });
    }

    if (pathname === '/api/mobile/state' && request.method === 'GET') {
      return jsonResponse({ ok: true, state: await this.mobile.getState() });
    }

    // Player POV (VDO.Ninja) Switcher WebSocket & State
    if (pathname === '/api/player-pov/signal' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const role = url.searchParams.get('role') || 'dashboard';
      const clientId = url.searchParams.get('cid') || '';
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      const peerId = crypto.randomUUID();
      try {
        this.playerPov.registerPeer(peerId, { role, clientId, send: (msg) => server.send(msg) });
      } catch (err) {
        server.send(JSON.stringify({ type: 'error', error: err.message }));
        server.close(1008, err.message);
        return new Response(null, { status: 101, webSocket: client });
      }
      server.addEventListener('message', (event) => {
        if (typeof event.data === 'string' && event.data.length <= 65536) {
          this.playerPov.handleMessage(peerId, event.data).catch(() => {});
        }
      });
      const cleanup = () => this.playerPov.unregisterPeer(peerId);
      server.addEventListener('close', cleanup);
      server.addEventListener('error', cleanup);
      return new Response(null, { status: 101, webSocket: client });
    }

    if (pathname === '/api/player-pov/state' && request.method === 'GET') {
      return jsonResponse({ ok: true, state: await this.playerPov.getState() });
    }

    // Tenant Workspace WebSocket
    if (pathname === '/api/ws' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      this.sockets.set(server, { pinnedGameId });
      const initial = await this.engine.getState(pinnedGameId);
      server.send(JSON.stringify({ type: 'init', data: initial }));

      server.addEventListener('message', (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'ping') server.send(JSON.stringify({ type: 'pong' }));
        } catch (_) {}
      });
      const cleanup = () => this.sockets.delete(server);
      server.addEventListener('close', cleanup);
      server.addEventListener('error', cleanup);
      return new Response(null, { status: 101, webSocket: client });
    }

    // Tenant State & vMix Data Source Feed
    if (pathname === '/api/state' && request.method === 'GET') {
      const st = await this.engine.getState(pinnedGameId);
      return jsonResponse({ ok: true, state: st });
    }

    if (pathname === '/api/vmix-data.json' && request.method === 'GET') {
      const st = await this.engine.getState(pinnedGameId);
      const sb = st.scoreboardDraft || {};
      const left = st.teamLibrary.find(t => t.id === sb.leftId) || {};
      const right = st.teamLibrary.find(t => t.id === sb.rightId) || {};
      const keyQ = url.searchParams.get('key') ? `?key=${encodeURIComponent(url.searchParams.get('key'))}` : '';
      return jsonResponse({
        gameProfile: st.activeGameProfile?.name || 'Valorant',
        masthead: st.activeGameProfile?.masthead || 'VALORANT MOBILE',
        stage: sb.stage,
        bestOf: `BO${sb.bestOf || 3}`,
        gameNumber: `${st.activeGameProfile?.gameLabel || 'GAME'} ${sb.mapNumber || 1}`,
        mapName: sb.mapName,
        gameTime: sb.roundTime,
        leftTeamName: left.name || '',
        leftTeamAbbr: left.abbreviation || '',
        leftTeamLogo: left.logo ? `${url.origin}/asset-library/${left.logo}${keyQ}` : '',
        leftGameScore: sb.leftScore ?? 0,
        leftSeriesScore: sb.leftSeries ?? 0,
        rightTeamName: right.name || '',
        rightTeamAbbr: right.abbreviation || '',
        rightTeamLogo: right.logo ? `${url.origin}/asset-library/${right.logo}${keyQ}` : '',
        rightGameScore: sb.rightScore ?? 0,
        rightSeriesScore: sb.rightSeries ?? 0
      });
    }

    if (pathname.startsWith('/internal/do-asset/')) {
      const relPath = pathname.slice('/internal/do-asset/'.length);
      const item = await this.state.storage.get(`asset:${relPath}`);
      if (!item) return new Response('Not found', { status: 404 });
      return new Response(new Uint8Array(item.bytes), {
        headers: {
          'content-type': item.contentType || 'application/octet-stream',
          'cache-control': 'public, max-age=31536000, immutable',
          'x-content-type-options': 'nosniff'
        }
      });
    }

    // Tenant RPC & Replicant mutations (auth verified by top-level Worker router)
    if (pathname === '/api/rpc' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      try {
        if (typeof body.name === 'string' && body.name.startsWith('mobile')) {
          const mobileRes = await this.mobile.rpc(body.name, body.payload || {});
          if (mobileRes !== null) return jsonResponse({ ok: true, result: mobileRes });
        }
        if (body.name === 'playerPovImportRoster') {
          const st = await this.engine.getState(pinnedGameId || body.gameId || '');
          const sb = st.scoreboardDraft || {};
          const left = st.teamLibrary.find(t => t.id === sb.leftId) || {};
          const right = st.teamLibrary.find(t => t.id === sb.rightId) || {};
          const leftPlayers = Array.isArray(left.players) ? left.players.slice(0, 5).map(p => p?.ign || p?.name || '') : [];
          const rightPlayers = Array.isArray(right.players) ? right.players.slice(0, 5).map(p => p?.ign || p?.name || '') : [];
          const rosterRes = await this.playerPov.rpc('playerPovApplyRoster', {
            leftTeamAbbr: left.abbreviation || '',
            leftPlayers,
            rightTeamAbbr: right.abbreviation || '',
            rightPlayers
          });
          return jsonResponse({ ok: true, result: rosterRes });
        }
        if (typeof body.name === 'string' && body.name.startsWith('playerPov')) {
          const povRes = await this.playerPov.rpc(body.name, body.payload || {});
          if (povRes !== null) return jsonResponse({ ok: true, result: povRes });
        }
        const result = await this.engine.rpc(body.name, body.payload || {}, pinnedGameId || body.gameId || '');
        return jsonResponse({ ok: true, result });
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message || String(err) }, 400);
      }
    }

    if (pathname === '/api/replicant' && request.method === 'POST') {
      try {
        const body = await request.json().catch(() => ({}));
        const value = await this.engine.setReplicant(body.name, body.value, pinnedGameId || body.gameId || '');
        return jsonResponse({ ok: true, value });
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message || String(err) }, 400);
      }
    }

    return jsonResponse({ error: 'Not found' }, 404);
  }
}

async function resolveAuthUser(request, authStub) {
  const authCheckUrl = new URL(request.url);
  authCheckUrl.pathname = '/api/auth/me';
  const authHeaders = new Headers();
  const cookie = request.headers.get('cookie');
  const authorization = request.headers.get('authorization');
  const iglooKey = request.headers.get('x-igloo-key');
  if (cookie) authHeaders.set('cookie', cookie);
  if (authorization) authHeaders.set('authorization', authorization);
  if (iglooKey) authHeaders.set('x-igloo-key', iglooKey);
  const res = await authStub.fetch(new Request(authCheckUrl.toString(), { headers: authHeaders }));
  const data = await res.json().catch(() => ({ authenticated: false, user: null }));
  return data.authenticated ? data.user : null;
}

function getTenantStub(env, workspaceId) {
  const clean = String(workspaceId || '').trim().toLowerCase();
  if (!clean) throw new Error('Workspace ID required.');
  const roomName = clean === 'admin' ? 'global-broadcast-room' : `tenant:${clean}`;
  return env.BROADCAST_HUB.get(env.BROADCAST_HUB.idFromName(roomName));
}

function forwardToTenant(tenantStub, request, pathname, workspaceId) {
  const forwardUrl = new URL(request.url);
  forwardUrl.pathname = pathname;
  const headers = new Headers(request.headers);
  headers.set('x-igloo-workspace', workspaceId);
  return tenantStub.fetch(new Request(forwardUrl.toString(), {
    method: request.method,
    headers,
    body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body
  }));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = normalizeUrlPath(url.pathname);
    const authStub = env.BROADCAST_HUB.get(env.BROADCAST_HUB.idFromName('global-broadcast-room'));

    // Route all /api/auth/* directly to the global auth registry DO
    if (pathname.startsWith('/api/auth/')) {
      const forwardUrl = new URL(request.url);
      forwardUrl.pathname = pathname;
      return authStub.fetch(new Request(forwardUrl.toString(), request));
    }

    // Health endpoint (no secrets or tenant data)
    if (pathname === '/api/health') {
      return jsonResponse({ ok: true, version: '3.0' });
    }

    const isProtectedHtml =
      pathname === '/' ||
      pathname === '/index.html' ||
      (pathname.startsWith('/dashboard/') && pathname.endsWith('.html'));
    const needsAuth = pathname.startsWith('/api/') || pathname.startsWith('/asset-library/') || isProtectedHtml;

    let authUser = null;
    if (needsAuth) {
      authUser = await resolveAuthUser(request, authStub);
    }

    // Tenant API routes — always require authentication (session cookie, Bearer token, or scoped key)
    if (pathname.startsWith('/api/')) {
      if (!authUser) {
        return jsonResponse({ ok: false, error: 'Authentication required. Sign in or supply a valid key.' }, 401);
      }
      const workspaceId = authUser.workspaceId || authUser.username;
      const tenantStub = getTenantStub(env, workspaceId);

      if (pathname.startsWith('/api/mobile/') || pathname.startsWith('/api/player-pov/')) {
        if (!['admin', 'manager', 'controller', 'mobile'].includes(authUser.role)) {
          return jsonResponse({ ok: false, error: 'POV access requires controller, owner, or mobile key.' }, 403);
        }
      } else if (pathname === '/api/rpc' && request.method === 'POST') {
        const cloneReq = request.clone();
        const body = await cloneReq.json().catch(() => ({}));
        if (!canRoleRunRpc(authUser.role, body.name)) {
          return jsonResponse({ ok: false, error: `Permission denied: role "${authUser.role}" cannot run "${body.name}".` }, 403);
        }
        if (authUser.role === 'overlay' && !READ_ONLY_RPCS.has(body.name)) {
          return jsonResponse({ ok: false, error: 'Overlay keys are read-only.' }, 403);
        }
      } else if (pathname === '/api/replicant' && request.method === 'POST') {
        if (!canRoleWriteReplicant(authUser.role)) {
          return jsonResponse({ ok: false, error: 'Permission denied.' }, 403);
        }
      }

      return forwardToTenant(tenantStub, request, pathname, workspaceId);
    }

    // Serve uploaded assets from tenant-prefixed R2 / tenant DO / seed-assets
    if (pathname.startsWith('/asset-library/')) {
      if (!authUser) {
        return new Response('Authentication required', { status: 401 });
      }
      const relPath = decodeURIComponent(pathname.slice('/asset-library/'.length));
      if (!relPath || relPath.includes('..') || relPath.includes('\\')) {
        return new Response('Bad path', { status: 400 });
      }
      const workspaceId = authUser.workspaceId || authUser.username;
      const tenantStub = getTenantStub(env, workspaceId);

      if (env.ASSETS_BUCKET) {
        const obj = await env.ASSETS_BUCKET.get(`tenants/${workspaceId}/${relPath}`);
        if (obj) {
          const headers = new Headers();
          obj.writeHttpMetadata(headers);
          headers.set('etag', obj.httpEtag);
          headers.set('cache-control', 'public, max-age=31536000, immutable');
          headers.set('x-content-type-options', 'nosniff');
          return new Response(obj.body, { headers });
        }
      } else {
        const doRes = await forwardToTenant(tenantStub, request, `/internal/do-asset/${relPath}`, workspaceId);
        if (doRes.status === 200) return doRes;
      }
      if (env.ASSETS) {
        const seedUrl = new URL(request.url);
        seedUrl.pathname = `/seed-assets/${relPath}`;
        return env.ASSETS.fetch(new Request(seedUrl.toString(), request));
      }
      return new Response('Asset not found', { status: 404 });
    }

    // Protect / and /dashboard/*.html behind auth + role permissions
    if (isProtectedHtml) {
      if (!authUser) {
        const loginUrl = new URL('/login.html', request.url);
        loginUrl.searchParams.set('next', pathname + url.search);
        return Response.redirect(loginUrl.toString(), 302);
      }
      if (!canRoleAccessPage(authUser.role, pathname)) {
        return withSecurityHeaders(
          new Response(`Access denied for role "${authUser.role}".`, { status: 403, headers: { 'content-type': 'text/plain; charset=utf-8' } }),
          false
        );
      }
    }

    if (env.ASSETS) {
      const assetUrl = new URL(request.url);
      assetUrl.pathname = pathname;
      const res = await env.ASSETS.fetch(new Request(assetUrl.toString(), request));
      const isHtml = pathname === '/' || pathname.endsWith('.html');
      return withSecurityHeaders(res, isHtml);
    }

    return withSecurityHeaders(new Response('IglooHub Cloudflare Worker Ready', { status: 200 }), false);
  }
};
