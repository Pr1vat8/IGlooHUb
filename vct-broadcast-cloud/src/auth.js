const COOKIE_NAME = 'igloohub_session';
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

function toBase64Url(str) {
  const b64 = typeof Buffer !== 'undefined'
    ? Buffer.from(str, 'utf8').toString('base64')
    : btoa(unescape(encodeURIComponent(str)));
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64url) {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  return typeof Buffer !== 'undefined'
    ? Buffer.from(b64, 'base64').toString('utf8')
    : decodeURIComponent(escape(atob(b64)));
}

function bytesToHex(bytes) {
  return Array.from(new Uint8Array(bytes)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function hmacSign(payloadStr, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payloadStr));
  return bytesToHex(sig);
}

export async function hashPassword(password, salt = 'igloohub-v1') {
  const enc = new TextEncoder();
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(`${salt}:${password}`));
  return bytesToHex(digest);
}

export async function createSessionToken(user, secret = 'igloohub-cloud-secret-2026') {
  const payload = {
    u: user.username,
    r: user.role || 'admin',
    exp: Date.now() + TOKEN_TTL_MS
  };
  const encoded = toBase64Url(JSON.stringify(payload));
  const sig = await hmacSign(encoded, secret);
  return `${encoded}.${sig}`;
}

export async function verifySessionToken(token, secret = 'igloohub-cloud-secret-2026') {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expected = await hmacSign(encoded, secret);
  if (expected !== sig) return null;
  try {
    const payload = JSON.parse(fromBase64Url(encoded));
    if (!payload || !payload.u || Number(payload.exp) < Date.now()) return null;
    return { username: payload.u, role: payload.r || 'operator' };
  } catch (_) {
    return null;
  }
}

export function parseCookies(cookieHeader = '') {
  const out = {};
  for (const part of String(cookieHeader || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

export function makeSessionCookie(token, maxAgeSeconds = 60 * 60 * 24 * 7) {
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export function clearSessionCookie() {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export function createAccountManager({ defaultUser = 'admin', defaultPass = '12345', secret = 'igloohub-cloud-secret-2026', loadAccounts, saveAccounts } = {}) {
  const accounts = new Map();

  async function ensureInitialized() {
    if (accounts.size > 0) return;
    if (typeof loadAccounts === 'function') {
      const saved = await loadAccounts();
      if (Array.isArray(saved)) {
        for (const acc of saved) {
          if (acc && acc.username && acc.passwordHash) {
            accounts.set(acc.username.toLowerCase(), acc);
          }
        }
      }
    }
    const adminKey = String(defaultUser || 'admin').toLowerCase();
    if (!accounts.has(adminKey)) {
      accounts.set(adminKey, {
        username: String(defaultUser || 'admin'),
        role: 'admin',
        passwordHash: await hashPassword(String(defaultPass || '12345'))
      });
      await persistAccounts();
    }
  }

  async function persistAccounts() {
    if (typeof saveAccounts === 'function') {
      await saveAccounts(Array.from(accounts.values()));
    }
  }

  async function verifyCredentials(username, password) {
    await ensureInitialized();
    const key = String(username || '').trim().toLowerCase();
    const acc = accounts.get(key);
    if (!acc) return null;
    const hash = await hashPassword(String(password ?? ''));
    if (hash !== acc.passwordHash) return null;
    return { username: acc.username, role: acc.role || 'admin' };
  }

  async function authenticateHeaders(headers = {}) {
    await ensureInitialized();
    const getHeader = (name) => {
      if (typeof headers.get === 'function') return headers.get(name) || headers.get(name.toLowerCase()) || '';
      return headers[name] || headers[name.toLowerCase()] || '';
    };
    const cookies = parseCookies(getHeader('cookie'));
    if (cookies[COOKIE_NAME]) {
      const user = await verifySessionToken(cookies[COOKIE_NAME], secret);
      if (user && accounts.has(user.username.toLowerCase())) return user;
    }
    const authHeader = getHeader('authorization');
    if (authHeader.startsWith('Bearer ')) {
      const user = await verifySessionToken(authHeader.slice(7).trim(), secret);
      if (user && accounts.has(user.username.toLowerCase())) return user;
    }
    if (authHeader.startsWith('Basic ')) {
      try {
        const raw = fromBase64Url(authHeader.slice(6).trim());
        const sep = raw.indexOf(':');
        if (sep > 0) {
          const u = raw.slice(0, sep);
          const p = raw.slice(sep + 1);
          return await verifyCredentials(u, p);
        }
      } catch (_) {}
    }
    return null;
  }

  async function listAccounts() {
    await ensureInitialized();
    return Array.from(accounts.values()).map(a => ({ username: a.username, role: a.role || 'operator' }));
  }

  async function upsertAccount({ username, password, role = 'operator' }) {
    await ensureInitialized();
    const cleanUser = String(username || '').trim();
    if (!/^[a-zA-Z0-9_.-]{2,32}$/.test(cleanUser)) {
      throw new Error('Username must be 2–32 letters, numbers, _, ., or -.');
    }
    const cleanPass = String(password ?? '');
    if (cleanPass.length < 3) {
      throw new Error('Password must be at least 3 characters.');
    }
    const key = cleanUser.toLowerCase();
    const entry = {
      username: cleanUser,
      role: role === 'admin' ? 'admin' : 'operator',
      passwordHash: await hashPassword(cleanPass)
    };
    accounts.set(key, entry);
    await persistAccounts();
    return { username: entry.username, role: entry.role };
  }

  async function removeAccount(username) {
    await ensureInitialized();
    const key = String(username || '').trim().toLowerCase();
    if (key === String(defaultUser || 'admin').toLowerCase()) {
      throw new Error('Cannot delete the primary admin account.');
    }
    if (!accounts.has(key)) throw new Error('Account not found.');
    accounts.delete(key);
    await persistAccounts();
    return { ok: true };
  }

  return {
    ensureInitialized,
    verifyCredentials,
    authenticateHeaders,
    createToken: (user) => createSessionToken(user, secret),
    verifyToken: (token) => verifySessionToken(token, secret),
    listAccounts,
    upsertAccount,
    removeAccount
  };
}
