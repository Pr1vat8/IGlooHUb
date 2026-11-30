import { createTenantEngine } from './tenant-engine.js';
import { createAccountManager, makeSessionCookie, clearSessionCookie, canRoleRunRpc, canRoleAccessPage } from './auth.js';

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-igloohub-version': '2.3'
};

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

export class BroadcastHubDO {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sockets = new Map(); // ws -> { pinnedGameId: string }
    this.readyPromise = null;

    this.auth = createAccountManager({
      defaultUser: env?.ADMIN_USER || 'admin',
      defaultPass: env?.ADMIN_PASSWORD || '12345',
      secret: env?.AUTH_SECRET || 'igloohub-cloud-secret-2026',
      loadAccounts: async () => (await this.state.storage.get('accounts')) || [],
      saveAccounts: async (list) => { await this.state.storage.put('accounts', list); }
    });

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
          await this.env.ASSETS_BUCKET.put(relPath, bytes, {
            httpMetadata: { contentType, cacheControl: 'public, max-age=31536000, immutable' }
          });
        } else {
          await this.state.storage.put(`asset:${relPath}`, { bytes: Array.from(bytes), contentType });
        }
      },
      deleteAssetPrefix: async (prefix, keepRelPath) => {
        if (this.env?.ASSETS_BUCKET && typeof this.env.ASSETS_BUCKET.list === 'function') {
          const listed = await this.env.ASSETS_BUCKET.list({ prefix });
          for (const obj of listed.objects || []) {
            if (obj.key !== keepRelPath) {
              await this.env.ASSETS_BUCKET.delete(obj.key);
            }
          }
        }
      }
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

  async ensureReady() {
    if (!this.readyPromise) {
      this.readyPromise = (async () => {
        await this.auth.ensureInitialized();
        await this.engine.init();
      })();
    }
    return this.readyPromise;
  }

  async fetch(request) {
    await this.ensureReady();
    const url = new URL(request.url);
    const pathname = normalizeUrlPath(url.pathname);
    const pinnedGameId = url.searchParams.get('game') || '';

    // Auth registry endpoints (routed to the global auth DO)
    if (pathname === '/api/auth/login' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const user = await this.auth.verifyCredentials(body.username, body.password);
      if (!user) return jsonResponse({ ok: false, error: 'Invalid username or password.' }, 401);
      const token = await this.auth.createToken(user);
      return jsonResponse({ ok: true, user, token }, 200, { 'set-cookie': makeSessionCookie(token) });
    }

    if (pathname === '/api/auth/logout' && request.method === 'POST') {
      return jsonResponse({ ok: true }, 200, { 'set-cookie': clearSessionCookie() });
    }

    if (pathname === '/api/auth/me') {
      const keyParam = url.searchParams.get('key') || '';
      const user = await this.auth.authenticateHeaders(request.headers, keyParam);
      return jsonResponse({ authenticated: Boolean(user), user: user || null });
    }

    if (pathname === '/api/auth/resolve-key') {
      const keyParam = url.searchParams.get('key') || '';
      const user = await this.auth.findByOverlayKey(keyParam);
      return jsonResponse({ found: Boolean(user), user: user || null });
    }

    if (pathname === '/api/auth/profile' && request.method === 'POST') {
      const user = await this.auth.authenticateHeaders(request.headers);
      if (!user) return jsonResponse({ error: 'Authentication required.' }, 401);
      try {
        const body = await request.json().catch(() => ({}));
        const updated = await this.auth.updateProfile(user.username, body);
        return jsonResponse({ ok: true, user: updated });
      } catch (err) {
        return jsonResponse({ error: err.message }, 400);
      }
    }

    if (pathname === '/api/auth/regenerate-key' && request.method === 'POST') {
      const user = await this.auth.authenticateHeaders(request.headers);
      if (!user) return jsonResponse({ error: 'Authentication required.' }, 401);
      try {
        const updated = await this.auth.regenerateOverlayKey(user);
        return jsonResponse({ ok: true, user: updated });
      } catch (err) {
        return jsonResponse({ error: err.message }, 403);
      }
    }

    if (pathname === '/api/auth/accounts') {
      const user = await this.auth.authenticateHeaders(request.headers);
      if (!user || !['admin', 'manager'].includes(user.role)) return jsonResponse({ error: 'Admin or Production Manager login required.' }, 403);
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

    if (pathname.startsWith('/api/do-asset/')) {
      const relPath = pathname.slice('/api/do-asset/'.length);
      const item = await this.state.storage.get(`asset:${relPath}`);
      if (!item) return new Response('Not found', { status: 404 });
      return new Response(new Uint8Array(item.bytes), {
        headers: {
          'content-type': item.contentType || 'application/octet-stream',
          'cache-control': 'public, max-age=31536000, immutable'
        }
      });
    }

    // Tenant RPC & Replicant mutations (auth verified by top-level Worker router)
    if (pathname === '/api/rpc' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      try {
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

async function resolveAuthUser(request, env, authStub) {
  const url = new URL(request.url);
  const authCheckUrl = new URL(request.url);
  authCheckUrl.pathname = '/api/auth/me';
  const res = await authStub.fetch(new Request(authCheckUrl.toString(), { headers: request.headers }));
  const data = await res.json().catch(() => ({ authenticated: false, user: null }));
  return data.authenticated ? data.user : null;
}

function getTenantStub(env, username) {
  const clean = String(username || 'admin').trim().toLowerCase();
  // Preserve existing 'global-broadcast-room' data seamlessly for primary 'admin' account
  const roomName = clean === 'admin' ? 'global-broadcast-room' : `tenant:${clean}`;
  return env.BROADCAST_HUB.get(env.BROADCAST_HUB.idFromName(roomName));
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

    // Resolve tenant workspace from session cookie, Bearer/Basic header, or ?key=<overlayKey>
    const authUser = await resolveAuthUser(request, env, authStub);
    const tenantWorkspaceId = authUser ? (authUser.workspaceId || authUser.username) : 'admin';
    const tenantStub = getTenantStub(env, tenantWorkspaceId);

    // Tenant API routes
    if (pathname.startsWith('/api/')) {
      if (pathname === '/api/rpc' && request.method === 'POST') {
        const cloneReq = request.clone();
        const body = await cloneReq.json().catch(() => ({}));
        const readOnly = new Set(['listCustomFonts', 'getLayout', 'getVictoryLayout', 'scoreboardGetLayout', 'scoreboardGetTemplate', 'listGameProfiles']);
        if (!readOnly.has(body.name)) {
          if (!authUser) {
            return jsonResponse({ ok: false, error: 'Authentication required. Please sign in or use a valid overlay key.' }, 401);
          }
          if (!canRoleRunRpc(authUser.role, body.name)) {
            return jsonResponse({ ok: false, error: `Permission denied: role "${authUser.role}" cannot run "${body.name}".` }, 403);
          }
        }
      } else if (pathname === '/api/replicant' && request.method === 'POST') {
        if (!authUser) return jsonResponse({ ok: false, error: 'Authentication required.' }, 401);
        if (!['admin', 'manager', 'editor', 'controller'].includes(authUser.role)) {
          return jsonResponse({ ok: false, error: 'Permission denied.' }, 403);
        }
      }
      const forwardUrl = new URL(request.url);
      forwardUrl.pathname = pathname;
      return tenantStub.fetch(new Request(forwardUrl.toString(), request));
    }

    // Serve uploaded assets from R2 / tenant DO / seed-assets
    if (pathname.startsWith('/asset-library/')) {
      const relPath = decodeURIComponent(pathname.slice('/asset-library/'.length));
      if (env.ASSETS_BUCKET) {
        const obj = await env.ASSETS_BUCKET.get(`tenants/${tenantWorkspaceId}/${relPath}`) || await env.ASSETS_BUCKET.get(relPath);
        if (obj) {
          const headers = new Headers();
          obj.writeHttpMetadata(headers);
          headers.set('etag', obj.httpEtag);
          headers.set('cache-control', 'public, max-age=31536000, immutable');
          return new Response(obj.body, { headers });
        }
      } else {
        const doUrl = new URL(request.url);
        doUrl.pathname = `/api/do-asset/${relPath}`;
        const doRes = await tenantStub.fetch(new Request(doUrl.toString(), request));
        if (doRes.status === 200) return doRes;
      }
      if (env.ASSETS) {
        const seedUrl = new URL(request.url);
        seedUrl.pathname = `/seed-assets/${relPath}`;
        return env.ASSETS.fetch(new Request(seedUrl.toString(), request));
      }
    }

    // Protect / and /dashboard/*.html behind auth + role permissions
    const isProtectedHtml =
      pathname === '/' ||
      pathname === '/index.html' ||
      (pathname.startsWith('/dashboard/') && pathname.endsWith('.html'));
    if (isProtectedHtml) {
      if (!authUser) {
        const loginUrl = new URL('/login.html', request.url);
        loginUrl.searchParams.set('next', pathname + url.search);
        return Response.redirect(loginUrl.toString(), 302);
      }
      if (!canRoleAccessPage(authUser.role, pathname)) {
        return new Response(`Access denied for role "${authUser.role}".`, { status: 403 });
      }
    }

    if (env.ASSETS) {
      const assetUrl = new URL(request.url);
      assetUrl.pathname = pathname === '/' ? '/index.html' : pathname;
      return env.ASSETS.fetch(new Request(assetUrl.toString(), request));
    }

    return new Response('IGlooHUb Cloudflare Worker Ready', { status: 200 });
  }
};
