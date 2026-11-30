import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeTeam, idOk } from './engine.js';
import { createTenantEngine } from './tenant-engine.js';
import { createAccountManager, makeSessionCookie, clearSessionCookie, canRoleRunRpc, canRoleAccessPage } from './auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');
const LEGACY_DATA_DIR = path.resolve(ROOT, '..', 'nodecg', 'bundles', 'vct-team-showcase', 'data');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf'
};

function atomicWriteJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, filePath);
}

function readJsonSafe(filePath, fallback = null) {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (_) {
    return fallback;
  }
}

function readTeamsFromDir(teamsRoot) {
  if (!fs.existsSync(teamsRoot)) return [];
  const list = [];
  for (const ent of fs.readdirSync(teamsRoot, { withFileTypes: true })) {
    if (!ent.isDirectory() || !idOk(ent.name)) continue;
    const jsonPath = path.join(teamsRoot, ent.name, 'team.json');
    if (!fs.existsSync(jsonPath)) continue;
    try {
      list.push(normalizeTeam(JSON.parse(fs.readFileSync(jsonPath, 'utf8')), ent.name));
    } catch (_) {}
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}

function listFontsFromDirs(dirs) {
  const seen = new Map();
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!ent.isFile()) continue;
      const m = /^font-([a-z0-9-]{1,32})-([a-z0-9]{6,16})\.(woff2?|ttf|otf)$/i.exec(ent.name);
      if (!m) continue;
      const family = `VCTFont-${m[2]}`;
      if (!seen.has(family)) {
        seen.set(family, { name: m[1].replace(/-/g, ' '), family, asset: `clients/fonts/${ent.name}` });
      }
    }
  }
  return Array.from(seen.values());
}

function encodeWsFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payload]);
}

function decodeWsFrames(buffer, onMessage, onClose) {
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const first = buffer[offset];
    const second = buffer[offset + 1];
    const opcode = first & 0x0f;
    const masked = (second & 0x80) !== 0;
    let len = second & 0x7f;
    let headerLen = 2;
    if (len === 126) {
      if (offset + 4 > buffer.length) break;
      len = buffer.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (len === 127) {
      if (offset + 10 > buffer.length) break;
      len = Number(buffer.readBigUInt64BE(offset + 2));
      headerLen = 10;
    }
    const maskLen = masked ? 4 : 0;
    if (offset + headerLen + maskLen + len > buffer.length) break;
    const payload = Buffer.from(buffer.subarray(offset + headerLen + maskLen, offset + headerLen + maskLen + len));
    if (masked) {
      const mask = buffer.subarray(offset + headerLen, offset + headerLen + 4);
      for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
    }
    offset += headerLen + maskLen + len;
    if (opcode === 0x08) {
      onClose();
      return buffer.subarray(offset);
    }
    if (opcode === 0x01) onMessage(payload.toString('utf8'));
  }
  return buffer.subarray(offset);
}

export async function createIglooServer(options = {}) {
  const dataRoot = options.dataDir || DATA_DIR;
  const accountsFile = path.join(dataRoot, 'accounts.json');
  fs.mkdirSync(dataRoot, { recursive: true });

  const auth = createAccountManager({
    defaultUser: options.adminUser || process.env.ADMIN_USER || 'admin',
    defaultPass: options.adminPass || process.env.ADMIN_PASSWORD || '12345',
    secret: options.authSecret || process.env.AUTH_SECRET || 'igloohub-cloud-secret-2026',
    loadAccounts: async () => readJsonSafe(accountsFile, []),
    saveAccounts: async (list) => atomicWriteJson(accountsFile, list)
  });
  await auth.ensureInitialized();

  const tenantEngines = new Map(); // tenantKey -> { engine, sockets: Map<sock, { pinnedGameId }>, dir }

  async function getTenant(username) {
    const key = String(username || 'admin').trim().toLowerCase();
    if (tenantEngines.has(key)) return tenantEngines.get(key);

    const tenantDir = key === 'admin' ? dataRoot : path.join(dataRoot, 'tenants', key);
    const stateFile = path.join(tenantDir, 'state.json');
    const teamsDir = path.join(tenantDir, 'teams');
    const legacyTeamsDir = path.join(LEGACY_DATA_DIR, 'teams');
    fs.mkdirSync(tenantDir, { recursive: true });

    const sockets = new Map();
    const engine = createTenantEngine({
      loadTenantState: async () => {
        const saved = readJsonSafe(stateFile, null);
        if (saved && saved.games) return saved;
        const merged = saved ? { ...saved } : {};
        if (key === 'admin' && !options.isolatedSeed) {
          const diskTeams = readTeamsFromDir(teamsDir);
          const legacyTeams = readTeamsFromDir(legacyTeamsDir);
          const map = new Map();
          for (const t of legacyTeams) map.set(t.id, t);
          for (const t of diskTeams) map.set(t.id, t);
          if (merged.teamLibrary) {
            for (const t of merged.teamLibrary) if (t?.id && !map.has(t.id)) map.set(t.id, normalizeTeam(t, t.id));
          }
          if (map.size) merged.teamLibrary = Array.from(map.values());
          const fonts = listFontsFromDirs([path.join(tenantDir, 'clients', 'fonts'), path.join(LEGACY_DATA_DIR, 'clients', 'fonts')]);
          if (fonts.length) merged.customFonts = fonts;
        }
        return Object.keys(merged).length ? merged : null;
      },
      saveTenantState: async (snapshot) => {
        atomicWriteJson(stateFile, snapshot);
      },
      reloadTeamsFromDisk: key === 'admin' && !options.isolatedSeed ? async () => {
        const map = new Map();
        for (const t of readTeamsFromDir(legacyTeamsDir)) map.set(t.id, t);
        for (const t of readTeamsFromDir(teamsDir)) map.set(t.id, t);
        return Array.from(map.values());
      } : undefined,
      saveTeamToDisk: async (team) => {
        atomicWriteJson(path.join(teamsDir, team.id, 'team.json'), team);
      },
      putAsset: async (relPath, bytes) => {
        const dest = path.join(tenantDir, ...relPath.split('/'));
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, Buffer.from(bytes));
      },
      deleteAssetPrefix: async (prefix, keepRelPath) => {
        const dirRel = path.posix.dirname(prefix);
        const filePrefix = path.posix.basename(prefix);
        const keepBase = path.posix.basename(keepRelPath);
        const targetDir = path.join(tenantDir, ...dirRel.split('/'));
        if (!fs.existsSync(targetDir)) return;
        for (const ent of fs.readdirSync(targetDir, { withFileTypes: true })) {
          if (ent.isFile() && ent.name.startsWith(filePrefix) && ent.name !== keepBase) {
            try { fs.unlinkSync(path.join(targetDir, ent.name)); } catch (_) {}
          }
        }
      },
      listFonts: async () => listFontsFromDirs([
        path.join(tenantDir, 'clients', 'fonts'),
        ...(key === 'admin' ? [path.join(LEGACY_DATA_DIR, 'clients', 'fonts')] : [])
      ])
    });

    await engine.init();
    engine.subscribe(({ gameId, changedKeys, state: decorated, switchedGlobal }) => {
      for (const [sock, meta] of sockets.entries()) {
        const targetGame = meta.pinnedGameId || engine.getActiveGameId();
        if (meta.pinnedGameId) {
          if (meta.pinnedGameId !== gameId) continue;
        } else if (!switchedGlobal && gameId !== targetGame) {
          continue;
        }
        const patch = {};
        if (switchedGlobal && !meta.pinnedGameId) {
          Object.assign(patch, decorated);
        } else {
          for (const k of changedKeys) if (k in decorated) patch[k] = decorated[k];
        }
        const frame = encodeWsFrame(JSON.stringify({
          type: switchedGlobal && !meta.pinnedGameId ? 'init' : 'replicants',
          data: patch
        }));
        try { sock.write(frame); } catch (_) { sockets.delete(sock); }
      }
    });

    const entry = { engine, sockets, dir: tenantDir };
    tenantEngines.set(key, entry);
    return entry;
  }

  await getTenant('admin');

  function sendJson(res, status, data, extraHeaders = {}) {
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extraHeaders
    });
    res.end(JSON.stringify(data));
  }

  function readBody(req, maxBytes = 2500000) {
    return new Promise((resolve, reject) => {
      const chunks = [];
      let total = 0;
      req.on('data', (chunk) => {
        total += chunk.length;
        if (total > maxBytes) {
          reject(new Error('Payload too large'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve(text ? JSON.parse(text) : {});
        } catch (_) {
          resolve({});
        }
      });
      req.on('error', reject);
    });
  }

  function normalizePathname(rawPathname) {
    if (rawPathname.startsWith('/bundles/vct-team-showcase/')) {
      return rawPathname.replace('/bundles/vct-team-showcase/', '/');
    }
    return rawPathname;
  }

  function resolveAssetFile(tenantDir, relPath) {
    if (!relPath || relPath.includes('..') || relPath.includes('\\')) return null;
    const cleanRel = relPath.replace(/^\/+/, '');
    const candidates = [
      path.join(tenantDir, ...cleanRel.split('/')),
      path.join(LEGACY_DATA_DIR, ...cleanRel.split('/')),
      path.join(PUBLIC_DIR, 'seed-assets', ...cleanRel.split('/'))
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    }
    return null;
  }

  const server = http.createServer(async (req, res) => {
    try {
      const host = req.headers.host || 'localhost:9090';
      const url = new URL(req.url || '/', `http://${host}`);
      const pathname = normalizePathname(url.pathname);
      const keyParam = url.searchParams.get('key') || '';
      const pinnedGameId = url.searchParams.get('game') || '';

      // Auth & Profile Endpoints
      if (pathname === '/api/auth/login' && req.method === 'POST') {
        const body = await readBody(req);
        const user = await auth.verifyCredentials(body.username, body.password);
        if (!user) return sendJson(res, 401, { ok: false, error: 'Invalid username or password.' });
        const token = await auth.createToken(user);
        return sendJson(res, 200, { ok: true, user, token }, { 'set-cookie': makeSessionCookie(token) });
      }

      if (pathname === '/api/auth/logout' && req.method === 'POST') {
        return sendJson(res, 200, { ok: true }, { 'set-cookie': clearSessionCookie() });
      }

      if (pathname === '/api/auth/me') {
        const user = await auth.authenticateHeaders(req.headers, keyParam);
        return sendJson(res, 200, { authenticated: Boolean(user), user: user || null });
      }

      if (pathname === '/api/auth/profile' && req.method === 'POST') {
        const user = await auth.authenticateHeaders(req.headers, keyParam);
        if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
        try {
          const body = await readBody(req);
          const updated = await auth.updateProfile(user.username, body);
          return sendJson(res, 200, { ok: true, user: updated });
        } catch (err) {
          return sendJson(res, 400, { error: err.message });
        }
      }

      if (pathname === '/api/auth/regenerate-key' && req.method === 'POST') {
        const user = await auth.authenticateHeaders(req.headers, keyParam);
        if (!user) return sendJson(res, 401, { error: 'Authentication required.' });
        try {
          const updated = await auth.regenerateOverlayKey(user);
          return sendJson(res, 200, { ok: true, user: updated });
        } catch (err) {
          return sendJson(res, 403, { error: err.message });
        }
      }

      if (pathname === '/api/auth/accounts') {
        const user = await auth.authenticateHeaders(req.headers, keyParam);
        if (!user || !['admin', 'manager'].includes(user.role)) return sendJson(res, 403, { error: 'Admin or Production Manager login required.' });
        if (req.method === 'GET') return sendJson(res, 200, { accounts: await auth.listAccounts(user) });
        if (req.method === 'POST') {
          try {
            const body = await readBody(req);
            const created = await auth.upsertAccount(user, body);
            return sendJson(res, 200, { ok: true, account: created, accounts: await auth.listAccounts(user) });
          } catch (err) {
            return sendJson(res, 400, { error: err.message });
          }
        }
        if (req.method === 'DELETE') {
          try {
            const body = await readBody(req);
            await auth.removeAccount(user, body.username);
            return sendJson(res, 200, { ok: true, accounts: await auth.listAccounts(user) });
          } catch (err) {
            return sendJson(res, 400, { error: err.message });
          }
        }
      }

      // Resolve tenant workspace (staff accounts share their Production Manager's isolated workspaceId!)
      const authUser = await auth.authenticateHeaders(req.headers, keyParam);
      const tenant = await getTenant(authUser ? (authUser.workspaceId || authUser.username) : 'admin');

      // State & vMix Feed
      if (pathname === '/api/state' && req.method === 'GET') {
        const st = await tenant.engine.getState(pinnedGameId);
        return sendJson(res, 200, { ok: true, state: st });
      }

      if (pathname === '/api/vmix-data.json' && req.method === 'GET') {
        const st = await tenant.engine.getState(pinnedGameId);
        const sb = st.scoreboardDraft || {};
        const left = st.teamLibrary.find(t => t.id === sb.leftId) || {};
        const right = st.teamLibrary.find(t => t.id === sb.rightId) || {};
        const keyQ = keyParam ? `?key=${encodeURIComponent(keyParam)}` : '';
        return sendJson(res, 200, {
          gameProfile: st.activeGameProfile?.name || 'Valorant',
          masthead: st.activeGameProfile?.masthead || 'VALORANT MOBILE',
          stage: sb.stage,
          bestOf: `BO${sb.bestOf || 3}`,
          gameNumber: `${st.activeGameProfile?.gameLabel || 'GAME'} ${sb.mapNumber || 1}`,
          mapName: sb.mapName,
          gameTime: sb.roundTime,
          leftTeamName: left.name || '',
          leftTeamAbbr: left.abbreviation || '',
          leftTeamLogo: left.logo ? `http://${host}/asset-library/${left.logo}${keyQ}` : '',
          leftGameScore: sb.leftScore ?? 0,
          leftSeriesScore: sb.leftSeries ?? 0,
          rightTeamName: right.name || '',
          rightTeamAbbr: right.abbreviation || '',
          rightTeamLogo: right.logo ? `http://${host}/asset-library/${right.logo}${keyQ}` : '',
          rightGameScore: sb.rightScore ?? 0,
          rightSeriesScore: sb.rightSeries ?? 0
        });
      }

      // RPC & Replicant mutations
      if (pathname === '/api/rpc' && req.method === 'POST') {
        const body = await readBody(req);
        const readOnly = new Set(['listCustomFonts', 'getLayout', 'getVictoryLayout', 'scoreboardGetLayout', 'scoreboardGetTemplate', 'listGameProfiles']);
        if (!readOnly.has(body.name)) {
          if (!authUser) {
            return sendJson(res, 401, { ok: false, error: 'Authentication required. Please sign in.' });
          }
          if (!canRoleRunRpc(authUser.role, body.name)) {
            return sendJson(res, 403, { ok: false, error: `Permission denied: role "${authUser.role}" cannot run "${body.name}".` });
          }
        }
        try {
          const result = await tenant.engine.rpc(body.name, body.payload || {}, pinnedGameId || body.gameId || '');
          return sendJson(res, 200, { ok: true, result });
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: err.message || String(err) });
        }
      }

      if (pathname === '/api/replicant' && req.method === 'POST') {
        if (!authUser) return sendJson(res, 401, { ok: false, error: 'Authentication required.' });
        if (!['admin', 'manager', 'editor', 'controller'].includes(authUser.role)) {
          return sendJson(res, 403, { ok: false, error: 'Permission denied.' });
        }
        try {
          const body = await readBody(req);
          const value = await tenant.engine.setReplicant(body.name, body.value, pinnedGameId || body.gameId || '');
          return sendJson(res, 200, { ok: true, value });
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: err.message || String(err) });
        }
      }

      // Asset Library
      if (pathname.startsWith('/asset-library/')) {
        const rel = decodeURIComponent(pathname.slice('/asset-library/'.length));
        const filePath = resolveAssetFile(tenant.dir, rel);
        if (!filePath) {
          res.writeHead(404);
          res.end('Asset not found');
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, {
          'content-type': MIME_TYPES[ext] || 'application/octet-stream',
          'cache-control': 'public, max-age=31536000, immutable'
        });
        fs.createReadStream(filePath).pipe(res);
        return;
      }

      // Protect dashboard & hub HTML pages with auth + role permissions
      const isProtectedHtml =
        pathname === '/' ||
        pathname === '/index.html' ||
        (pathname.startsWith('/dashboard/') && pathname.endsWith('.html'));
      if (isProtectedHtml) {
        if (!authUser) {
          const nextParam = encodeURIComponent(pathname + url.search);
          res.writeHead(302, { location: `/login.html?next=${nextParam}` });
          res.end();
          return;
        }
        if (!canRoleAccessPage(authUser.role, pathname)) {
          res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
          res.end(`Access denied for role "${authUser.role}".`);
          return;
        }
      }

      // Static files from public/
      const targetRel = pathname === '/' ? '/index.html' : pathname;
      if (targetRel.includes('..')) {
        res.writeHead(400);
        res.end('Bad path');
        return;
      }
      const staticFile = path.join(PUBLIC_DIR, ...targetRel.split('/').filter(Boolean));
      if (fs.existsSync(staticFile) && fs.statSync(staticFile).isFile()) {
        const ext = path.extname(staticFile).toLowerCase();
        res.writeHead(200, {
          'content-type': MIME_TYPES[ext] || 'application/octet-stream',
          'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=3600'
        });
        fs.createReadStream(staticFile).pipe(res);
        return;
      }

      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    } catch (err) {
      sendJson(res, 500, { error: err.message || 'Internal Server Error' });
    }
  });

  server.on('upgrade', async (req, socket) => {
    try {
      const host = req.headers.host || 'localhost:9090';
      const url = new URL(req.url || '/', `http://${host}`);
      const pathname = normalizePathname(url.pathname);
      const key = req.headers['sec-websocket-key'];
      if (pathname !== '/api/ws' || !key) {
        socket.destroy();
        return;
      }
      const keyParam = url.searchParams.get('key') || '';
      const pinnedGameId = url.searchParams.get('game') || '';
      const authUser = await auth.authenticateHeaders(req.headers, keyParam);
      const tenant = await getTenant(authUser ? (authUser.workspaceId || authUser.username) : 'admin');

      const accept = crypto
        .createHash('sha1')
        .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
        .digest('base64');
      socket.write(
        'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
      );
      tenant.sockets.set(socket, { pinnedGameId });
      const initial = await tenant.engine.getState(pinnedGameId);
      socket.write(encodeWsFrame(JSON.stringify({ type: 'init', data: initial })));

      let buffer = Buffer.alloc(0);
      socket.on('data', (chunk) => {
        buffer = Buffer.concat([buffer, chunk]);
        buffer = decodeWsFrames(
          buffer,
          (msgText) => {
            try {
              const msg = JSON.parse(msgText);
              if (msg.type === 'ping') socket.write(encodeWsFrame(JSON.stringify({ type: 'pong' })));
            } catch (_) {}
          },
          () => {
            tenant.sockets.delete(socket);
            socket.end();
          }
        );
      });
      const cleanup = () => tenant.sockets.delete(socket);
      socket.on('close', cleanup);
      socket.on('error', cleanup);
    } catch (_) {
      socket.destroy();
    }
  });

  return { server, auth, getTenant };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const port = Number(process.env.PORT) || 9090;
  createIglooServer().then(({ server }) => {
    server.listen(port, '0.0.0.0', () => {
      console.log(`[IGlooHUb Cloud Broadcast] Standalone server running on http://localhost:${port}`);
      console.log(`[IGlooHUb Cloud Broadcast] Login with username: admin | password: 12345`);
    });
  });
}
