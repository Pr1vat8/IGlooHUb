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

export function generateOverlayKey() {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  return 'ig_' + bytesToHex(bytes);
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

function toPublicAccount(acc) {
  if (!acc) return null;
  return {
    username: acc.username,
    role: acc.role || 'operator',
    displayName: acc.displayName || acc.username,
    overlayKey: acc.overlayKey || ''
  };
}

export function createAccountManager({ defaultUser = 'admin', defaultPass = '12345', secret = 'igloohub-cloud-secret-2026', loadAccounts, saveAccounts } = {}) {
  const accounts = new Map();

  async function ensureInitialized() {
    if (accounts.size > 0) return;
    let dirty = false;
    if (typeof loadAccounts === 'function') {
      const saved = await loadAccounts();
      if (Array.isArray(saved)) {
        for (const acc of saved) {
          if (acc && acc.username && acc.passwordHash) {
            const normalized = {
              username: String(acc.username),
              role: acc.role === 'admin' ? 'admin' : 'operator',
              displayName: String(acc.displayName || acc.username).slice(0, 48),
              overlayKey: typeof acc.overlayKey === 'string' && acc.overlayKey.length >= 8 ? acc.overlayKey : generateOverlayKey(),
              passwordHash: acc.passwordHash
            };
            if (!acc.overlayKey) dirty = true;
            accounts.set(normalized.username.toLowerCase(), normalized);
          }
        }
      }
    }
    const adminKey = String(defaultUser || 'admin').toLowerCase();
    if (!accounts.has(adminKey)) {
      accounts.set(adminKey, {
        username: String(defaultUser || 'admin'),
        role: 'admin',
        displayName: 'IGlooHUb Admin',
        overlayKey: generateOverlayKey(),
        passwordHash: await hashPassword(String(defaultPass || '12345'))
      });
      dirty = true;
    }
    if (dirty) await persistAccounts();
  }

  async function persistAccounts() {
    if (typeof saveAccounts === 'function') {
      await saveAccounts(Array.from(accounts.values()));
    }
  }

  async function getAccount(username) {
    await ensureInitialized();
    const acc = accounts.get(String(username || '').trim().toLowerCase());
    return toPublicAccount(acc);
  }

  async function findByOverlayKey(key) {
    await ensureInitialized();
    const clean = String(key || '').trim();
    if (!clean) return null;
    for (const acc of accounts.values()) {
      if (acc.overlayKey === clean) return toPublicAccount(acc);
    }
    return null;
  }

  async function verifyCredentials(username, password) {
    await ensureInitialized();
    const key = String(username || '').trim().toLowerCase();
    const acc = accounts.get(key);
    if (!acc) return null;
    const hash = await hashPassword(String(password ?? ''));
    if (hash !== acc.passwordHash) return null;
    return toPublicAccount(acc);
  }

  async function authenticateHeaders(headers = {}, overlayKeyParam = '') {
    await ensureInitialized();
    const getHeader = (name) => {
      if (typeof headers.get === 'function') return headers.get(name) || headers.get(name.toLowerCase()) || '';
      return headers[name] || headers[name.toLowerCase()] || '';
    };
    const cookies = parseCookies(getHeader('cookie'));
    if (cookies[COOKIE_NAME]) {
      const tokenUser = await verifySessionToken(cookies[COOKIE_NAME], secret);
      if (tokenUser) {
        const acc = accounts.get(tokenUser.username.toLowerCase());
        if (acc) return toPublicAccount(acc);
      }
    }
    const authHeader = getHeader('authorization');
    if (authHeader.startsWith('Bearer ')) {
      const tokenUser = await verifySessionToken(authHeader.slice(7).trim(), secret);
      if (tokenUser) {
        const acc = accounts.get(tokenUser.username.toLowerCase());
        if (acc) return toPublicAccount(acc);
      }
    }
    if (authHeader.startsWith('Basic ')) {
      try {
        const raw = fromBase64Url(authHeader.slice(6).trim());
        const sep = raw.indexOf(':');
        if (sep > 0) {
          return await verifyCredentials(raw.slice(0, sep), raw.slice(sep + 1));
        }
      } catch (_) {}
    }
    const headerKey = getHeader('x-igloo-key') || overlayKeyParam;
    if (headerKey) {
      const byKey = await findByOverlayKey(headerKey);
      if (byKey) return byKey;
    }
    return null;
  }

  async function listAccounts() {
    await ensureInitialized();
    return Array.from(accounts.values()).map(toPublicAccount);
  }

  async function upsertAccount({ username, password, role = 'operator', displayName = '' }) {
    await ensureInitialized();
    const cleanUser = String(username || '').trim();
    if (!/^[a-zA-Z0-9_.-]{2,32}$/.test(cleanUser)) {
      throw new Error('Username must be 2–32 letters, numbers, _, ., or -.');
    }
    const key = cleanUser.toLowerCase();
    const existing = accounts.get(key);
    const cleanPass = String(password ?? '');
    if (!existing && cleanPass.length < 3) {
      throw new Error('Password must be at least 3 characters.');
    }
    if (cleanPass && cleanPass.length < 3) {
      throw new Error('Password must be at least 3 characters.');
    }
    const entry = {
      username: existing ? existing.username : cleanUser,
      role: key === String(defaultUser || 'admin').toLowerCase() ? 'admin' : (role === 'admin' ? 'admin' : 'operator'),
      displayName: String(displayName || existing?.displayName || cleanUser).trim().slice(0, 48) || cleanUser,
      overlayKey: existing?.overlayKey || generateOverlayKey(),
      passwordHash: cleanPass ? await hashPassword(cleanPass) : existing.passwordHash
    };
    accounts.set(key, entry);
    await persistAccounts();
    return toPublicAccount(entry);
  }

  async function updateProfile(username, { displayName, password } = {}) {
    await ensureInitialized();
    const key = String(username || '').trim().toLowerCase();
    const acc = accounts.get(key);
    if (!acc) throw new Error('Account not found.');
    if (displayName !== undefined) {
      const cleanName = String(displayName).trim().slice(0, 48);
      if (cleanName) acc.displayName = cleanName;
    }
    if (password !== undefined && String(password).length > 0) {
      if (String(password).length < 3) throw new Error('Password must be at least 3 characters.');
      acc.passwordHash = await hashPassword(String(password));
    }
    await persistAccounts();
    return toPublicAccount(acc);
  }

  async function regenerateOverlayKey(username) {
    await ensureInitialized();
    const key = String(username || '').trim().toLowerCase();
    const acc = accounts.get(key);
    if (!acc) throw new Error('Account not found.');
    acc.overlayKey = generateOverlayKey();
    await persistAccounts();
    return toPublicAccount(acc);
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
    getAccount,
    findByOverlayKey,
    verifyCredentials,
    authenticateHeaders,
    createToken: (user) => createSessionToken(user, secret),
    verifyToken: (token) => verifySessionToken(token, secret),
    listAccounts,
    upsertAccount,
    updateProfile,
    regenerateOverlayKey,
    removeAccount
  };
}
