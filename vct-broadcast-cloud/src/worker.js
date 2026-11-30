import { createBroadcastEngine } from './engine.js';
import { createAccountManager, makeSessionCookie, clearSessionCookie } from './auth.js';

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store'
};

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders }
  });
}

function normalizeUrlPath(pathname) {
  // Support legacy NodeCG paths seamlessly so existing OBS/vMix Browser Sources never break
  if (pathname.startsWith('/bundles/vct-team-showcase/')) {
    return pathname.replace('/bundles/vct-team-showcase/', '/');
  }
  return pathname;
}

export class BroadcastHubDO {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.sockets = new Set();
    this.readyPromise = null;

    this.auth = createAccountManager({
      defaultUser: env?.ADMIN_USER || 'admin',
      defaultPass: env?.ADMIN_PASSWORD || '12345',
      secret: env?.AUTH_SECRET || 'igloohub-cloud-secret-2026',
      loadAccounts: async () => (await this.state.storage.get('accounts')) || [],
      saveAccounts: async (list) => { await this.state.storage.put('accounts', list); }
    });

    this.engine = createBroadcastEngine({
      loadState: async () => (await this.state.storage.get('broadcastState')) || null,
      saveState: async (snapshot) => { await this.state.storage.put('broadcastState', snapshot); },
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

    this.engine.subscribe((changedKeys, fullState) => {
      const patch = {};
      for (const k of changedKeys) patch[k] = fullState[k];
      const msg = JSON.stringify({ type: 'replicants', data: patch });
      for (const ws of this.sockets) {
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

    // WebSocket upgrade for live Replicant sync
    if (pathname === '/api/ws' && request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      this.sockets.add(server);
      server.send(JSON.stringify({ type: 'init', data: this.engine.getState() }));

      server.addEventListener('message', async (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'ping') {
            server.send(JSON.stringify({ type: 'pong' }));
          }
        } catch (_) {}
      });
      const cleanup = () => this.sockets.delete(server);
      server.addEventListener('close', cleanup);
      server.addEventListener('error', cleanup);
      return new Response(null, { status: 101, webSocket: client });
    }

    // Authentication Endpoints
    if (pathname === '/api/auth/login' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const user = await this.auth.verifyCredentials(body.username, body.password);
      if (!user) return jsonResponse({ ok: false, error: 'Invalid username or password.' }, 401);
      const token = await this.auth.createToken(user);
      return jsonResponse(
        { ok: true, user, token },
        200,
        { 'set-cookie': makeSessionCookie(token) }
      );
    }

    if (pathname === '/api/auth/logout' && request.method === 'POST') {
      return jsonResponse({ ok: true }, 200, { 'set-cookie': clearSessionCookie() });
    }

    if (pathname === '/api/auth/me') {
      const user = await this.auth.authenticateHeaders(request.headers);
      return jsonResponse({ authenticated: Boolean(user), user: user || null });
    }

    if (pathname === '/api/auth/accounts') {
      const user = await this.auth.authenticateHeaders(request.headers);
      if (!user || user.role !== 'admin') return jsonResponse({ error: 'Admin login required.' }, 403);
      if (request.method === 'GET') {
        return jsonResponse({ accounts: await this.auth.listAccounts() });
      }
      if (request.method === 'POST') {
        try {
          const body = await request.json();
          const created = await this.auth.upsertAccount(body);
          return jsonResponse({ ok: true, account: created, accounts: await this.auth.listAccounts() });
        } catch (err) {
          return jsonResponse({ error: err.message }, 400);
        }
      }
      if (request.method === 'DELETE') {
        try {
          const body = await request.json();
          await this.auth.removeAccount(body.username);
          return jsonResponse({ ok: true, accounts: await this.auth.listAccounts() });
        } catch (err) {
          return jsonResponse({ error: err.message }, 400);
        }
      }
    }

    // Public read state (used by OBS/vMix Browser Sources & initial page load)
    if (pathname === '/api/state' && request.method === 'GET') {
      return jsonResponse({ ok: true, state: this.engine.getState() });
    }

    // vMix Data Source JSON Feed (for vMix GT Title Designer live integration)
    if (pathname === '/api/vmix-data.json' && request.method === 'GET') {
      const st = this.engine.getState();
      const sb = st.scoreboardDraft || {};
      const left = st.teamLibrary.find(t => t.id === sb.leftId) || {};
      const right = st.teamLibrary.find(t => t.id === sb.rightId) || {};
      return jsonResponse({
        stage: sb.stage,
        bestOf: `BO${sb.bestOf || 3}`,
        gameNumber: `GAME ${sb.mapNumber || 1}`,
        mapName: sb.mapName,
        gameTime: sb.roundTime,
        leftTeamName: left.name || '',
        leftTeamAbbr: left.abbreviation || '',
        leftTeamLogo: left.logo ? `${url.origin}/asset-library/${left.logo}` : '',
        leftGameScore: sb.leftScore ?? 0,
        leftSeriesScore: sb.leftSeries ?? 0,
        rightTeamName: right.name || '',
        rightTeamAbbr: right.abbreviation || '',
        rightTeamLogo: right.logo ? `${url.origin}/asset-library/${right.logo}` : '',
        rightGameScore: sb.rightScore ?? 0,
        rightSeriesScore: sb.rightSeries ?? 0
      });
    }

    // Fallback DO asset retrieval if R2 is not bound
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

    // Authenticated RPC & Replicant mutation endpoints
    if (pathname === '/api/rpc' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const readOnlyCommands = new Set(['listCustomFonts', 'getLayout', 'getVictoryLayout', 'scoreboardGetLayout', 'scoreboardGetTemplate']);
      if (!readOnlyCommands.has(body.name)) {
        const user = await this.auth.authenticateHeaders(request.headers);
        if (!user) return jsonResponse({ error: 'Authentication required. Please sign in as admin.' }, 401);
      }
      try {
        const result = await this.engine.rpc(body.name, body.payload || {});
        return jsonResponse({ ok: true, result });
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message || String(err) }, 400);
      }
    }

    if (pathname === '/api/replicant' && request.method === 'POST') {
      const user = await this.auth.authenticateHeaders(request.headers);
      if (!user) return jsonResponse({ error: 'Authentication required.' }, 401);
      try {
        const body = await request.json().catch(() => ({}));
        const value = await this.engine.setReplicant(body.name, body.value);
        return jsonResponse({ ok: true, value });
      } catch (err) {
        return jsonResponse({ ok: false, error: err.message || String(err) }, 400);
      }
    }

    return jsonResponse({ error: 'Not found' }, 404);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = normalizeUrlPath(url.pathname);
    const id = env.BROADCAST_HUB.idFromName('global-broadcast-room');
    const stub = env.BROADCAST_HUB.get(id);

    // Route all /api/* requests to the BroadcastHub Durable Object
    if (pathname.startsWith('/api/')) {
      const forwardUrl = new URL(request.url);
      forwardUrl.pathname = pathname;
      return stub.fetch(new Request(forwardUrl.toString(), request));
    }

    // Serve uploaded assets from R2 (or fallback to DO storage / seed-assets)
    if (pathname.startsWith('/asset-library/')) {
      const relPath = decodeURIComponent(pathname.slice('/asset-library/'.length));
      if (env.ASSETS_BUCKET) {
        const obj = await env.ASSETS_BUCKET.get(relPath);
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
        const doRes = await stub.fetch(new Request(doUrl.toString(), request));
        if (doRes.status === 200) return doRes;
      }
      if (env.ASSETS) {
        const seedUrl = new URL(request.url);
        seedUrl.pathname = `/seed-assets/${relPath}`;
        return env.ASSETS.fetch(new Request(seedUrl.toString(), request));
      }
    }

    // Protect /dashboard/* HTML routes behind login (while keeping /graphics/* public for OBS Browser Sources)
    if (pathname.startsWith('/dashboard/') && pathname.endsWith('.html')) {
      const authCheckUrl = new URL(request.url);
      authCheckUrl.pathname = '/api/auth/me';
      const authRes = await stub.fetch(new Request(authCheckUrl.toString(), { headers: request.headers }));
      const authData = await authRes.json().catch(() => ({ authenticated: false }));
      if (!authData.authenticated) {
        const loginUrl = new URL('/login.html', request.url);
        loginUrl.searchParams.set('next', pathname + url.search);
        return Response.redirect(loginUrl.toString(), 302);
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
