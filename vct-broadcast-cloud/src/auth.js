const COOKIE_NAME = 'igloohub_session';
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const PBKDF2_ITERATIONS = 100000; // Cloudflare Workers WebCrypto maximum
export const MIN_PASSWORD_LENGTH = 10;

export const VALID_ROLES = ['admin', 'manager', 'editor', 'controller', 'data_manager'];

// Read-only RPCs that OBS / vMix overlay keys (role "overlay") may call.
export const READ_ONLY_RPCS = new Set([
  'listCustomFonts', 'getLayout', 'getVictoryLayout', 'scoreboardGetLayout', 'scoreboardGetTemplate', 'listGameProfiles'
]);

const ROLE_ALLOWED_RPCS = {
  overlay: READ_ONLY_RPCS,
  mobile: new Set([
    'mobileGetState', 'mobileUpdateTelemetry', 'mobileSetActivePov', 'mobileRequestKeyframe',
    'playerPovGetState', 'playerPovSetActive'
  ]),
  editor: new Set([
    'listCustomFonts', 'listGameProfiles', 'setActiveGame', 'saveGameProfile',
    'saveDraft', 'saveLayout', 'loadLayout', 'getLayout',
    'saveVictoryDraft', 'saveVictoryLayout', 'getVictoryLayout', 'loadVictoryLayout', 'resetVictoryTemplate',
    'stagePreview', 'previewControl',
    'scoreboardSaveDraft', 'scoreboardSaveLayout', 'scoreboardGetLayout', 'scoreboardLoadLayout', 'scoreboardGetTemplate',
    'scoreboardStage', 'scoreboardPreviewAction',
    'uploadDesign', 'uploadLayerAsset', 'uploadCustomFont'
  ]),
  controller: new Set([
    'listCustomFonts', 'listGameProfiles', 'setActiveGame',
    'loadLayout', 'getLayout', 'loadVictoryLayout', 'getVictoryLayout',
    'stagePreview', 'previewControl', 'takeLive', 'liveControl', 'triggerWinShowcase',
    'scoreboardSwapSides', 'scoreboardAdjustScore', 'scoreboardSaveDraft',
    'scoreboardStage', 'scoreboardPreviewAction', 'scoreboardTakeLive', 'scoreboardUpdateLive', 'scoreboardHideLive',
    'scoreboardLoadLayout', 'scoreboardGetLayout', 'scoreboardGetTemplate',
    'mobileGetState', 'mobileUpdateSlot', 'mobileGenerateToken', 'mobileSetConfig',
    'mobileSetActivePov', 'mobileSetAudio', 'mobileRequestKeyframe', 'mobileClearSlot',
    'playerPovGetState', 'playerPovUpdateSlot', 'playerPovGenerateSlot', 'playerPovGenerateAll',
    'playerPovSetConfig', 'playerPovSetActive', 'playerPovSetAudio', 'playerPovClearSlot',
    'playerPovImportRoster', 'playerPovSetAllMeshcast'
  ]),
  data_manager: new Set([
    'listCustomFonts', 'listGameProfiles', 'setActiveGame', 'saveGameProfile',
    'saveTeam', 'uploadAsset', 'reloadTeamLibrary'
  ])
};

// RPCs only the workspace owner (admin / manager) may run.
export const OWNER_ONLY_RPCS = new Set(['exportWorkspace', 'importWorkspace', 'deleteGameProfile']);

export function canRoleRunRpc(role, rpcName) {
  if (role === 'admin' || role === 'manager') return true;
  const set = ROLE_ALLOWED_RPCS[role];
  return set ? set.has(rpcName) : false;
}

// Roles allowed to write replicants directly (drafts only; see engine.setReplicant).
export function canRoleWriteReplicant(role) {
  return ['admin', 'manager', 'editor', 'controller'].includes(role);
}

export function canRoleAccessPage(role, pathname) {
  if (role === 'overlay' || role === 'mobile') return false;
  if (role === 'admin' || role === 'manager') return true;
  if (pathname === '/' || pathname === '/index.html' || pathname === '/login.html') return true;
  if (role === 'editor') {
    return ['/dashboard/editor.html', '/dashboard/victory-editor.html', '/dashboard/scoreboard-editor.html'].includes(pathname);
  }
  if (role === 'controller') {
    return ['/dashboard/control.html', '/dashboard/scoreboard-control.html', '/dashboard/dock.html', '/dashboard/mobile-pov.html', '/dashboard/player-pov.html'].includes(pathname);
  }
  if (role === 'data_manager') {
    return ['/dashboard/library.html'].includes(pathname);
  }
  return false;
}

/** Only allow same-origin relative redirect targets (blocks //evil.com and /\evil.com). */
export function safeNextPath(next) {
  const s = String(next || '');
  if (!s.startsWith('/') || s.startsWith('//') || s.startsWith('/\\') || /[\r\n]/.test(s)) return '/';
  return s;
}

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

function randomHex(byteLength) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

/** Constant-time string comparison (avoids timing side channels on hashes/signatures). */
export function timingSafeEqual(a, b) {
  const sa = String(a ?? '');
  const sb = String(b ?? '');
  let diff = sa.length ^ sb.length;
  const len = Math.max(sa.length, sb.length);
  for (let i = 0; i < len; i++) {
    diff |= (sa.charCodeAt(i) || 0) ^ (sb.charCodeAt(i) || 0);
  }
  return diff === 0;
}

export function generateOverlayKey() {
  return 'ig_' + randomHex(16);
}

export function generateDockKey() {
  return 'igd_' + randomHex(16);
}

export function generateMobileKey() {
  return 'igm_' + randomHex(16);
}

export function generateSecret() {
  return randomHex(32);
}

async function hmacSign(payloadStr, secret) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payloadStr));
  return bytesToHex(sig);
}

async function legacySha256(password, salt = 'igloohub-v1') {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${password}`));
  return bytesToHex(digest);
}

async function pbkdf2Hex(password, saltHex, iterations) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const salt = new Uint8Array(saltHex.match(/.{2}/g).map(h => parseInt(h, 16)));
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, keyMaterial, 256);
  return bytesToHex(bits);
}

/** Returns "pbkdf2$<iterations>$<saltHex>$<hashHex>". */
export async function hashPassword(password) {
  const saltHex = randomHex(16);
  const hash = await pbkdf2Hex(String(password), saltHex, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${saltHex}$${hash}`;
}

/** Verifies against PBKDF2 hashes and legacy single-SHA-256 hashes. Returns { ok, needsUpgrade }. */
export async function verifyPassword(password, stored) {
  const s = String(stored || '');
  if (s.startsWith('pbkdf2$')) {
    const [, iterStr, saltHex, hash] = s.split('$');
    const iterations = Number(iterStr);
    if (!iterations || !saltHex || !hash) return { ok: false, needsUpgrade: false };
    const candidate = await pbkdf2Hex(String(password), saltHex, iterations);
    return { ok: timingSafeEqual(candidate, hash), needsUpgrade: iterations < PBKDF2_ITERATIONS };
  }
  const legacy = await legacySha256(String(password));
  return { ok: timingSafeEqual(legacy, s), needsUpgrade: true };
}

export function validateNewPassword(password) {
  const p = String(password ?? '');
  if (p.length < MIN_PASSWORD_LENGTH) throw new Error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  if (p.length > 200) throw new Error('Password is too long.');
}

export async function createSessionToken(user, secret) {
  if (!secret) throw new Error('AUTH_SECRET is not configured.');
  const payload = {
    u: user.username,
    r: user.role || 'manager',
    w: user.workspaceId || user.username.toLowerCase(),
    v: Number(user.sessionVersion) || 0,
    sid: randomHex(8),
    exp: Date.now() + TOKEN_TTL_MS
  };
  const encoded = toBase64Url(JSON.stringify(payload));
  const sig = await hmacSign(encoded, secret);
  return `${encoded}.${sig}`;
}

export async function verifySessionToken(token, secret) {
  if (!secret || !token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expected = await hmacSign(encoded, secret);
  if (!timingSafeEqual(expected, sig)) return null;
  try {
    const payload = JSON.parse(fromBase64Url(encoded));
    if (!payload || !payload.u || Number(payload.exp) < Date.now()) return null;
    return {
      username: payload.u,
      role: payload.r || 'controller',
      workspaceId: payload.w || payload.u.toLowerCase(),
      sessionVersion: Number(payload.v) || 0,
      sid: typeof payload.sid === 'string' ? payload.sid : '',
      exp: Number(payload.exp) || 0
    };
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
      try { out[k] = decodeURIComponent(v); } catch (_) { out[k] = v; }
    }
  }
  return out;
}

export function makeSessionCookie(token, { secure = false, maxAgeSeconds = 60 * 60 * 24 * 7 } = {}) {
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

export function clearSessionCookie({ secure = false } = {}) {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`;
}

/** Simple in-memory sliding-window limiter for failed logins (per DO instance / per local server). */
export function createLoginLimiter({ maxFailures = 5, windowMs = 15 * 60 * 1000 } = {}) {
  const failures = new Map(); // key -> [timestamps]
  const prune = (key, now) => {
    const list = (failures.get(key) || []).filter(t => now - t < windowMs);
    if (list.length) failures.set(key, list); else failures.delete(key);
    return list;
  };
  return {
    isBlocked(key) {
      return prune(key, Date.now()).length >= maxFailures;
    },
    recordFailure(key) {
      const now = Date.now();
      const list = prune(key, now);
      list.push(now);
      failures.set(key, list);
      if (failures.size > 5000) failures.delete(failures.keys().next().value);
    },
    reset(key) {
      failures.delete(key);
    }
  };
}

/**
 * Account manager.
 * - adminPassword is only required the very first time (when no admin account exists yet).
 * - onGeneratedAdminPassword(pass) is called if no adminPassword was supplied and a random one had to be generated.
 */
export function createAccountManager({ defaultUser = 'admin', adminPassword = '', secret, loadAccounts, saveAccounts, onGeneratedAdminPassword } = {}) {
  if (!secret) throw new Error('AUTH_SECRET is required. Set it as a secret (wrangler secret put AUTH_SECRET) or environment variable.');
  const accounts = new Map();
  const revokedSids = new Map(); // sid -> expiresAt (bounded to 500 entries)
  const adminKey = String(defaultUser || 'admin').toLowerCase();

  function ownerOf(acc) {
    return accounts.get((acc.workspaceId || acc.username).toLowerCase()) || acc;
  }

  function toPublicAccount(acc, { viewerRole } = {}) {
    if (!acc) return null;
    const owner = ownerOf(acc);
    const role = acc.role || 'manager';
    const isOwnerRole = role === 'admin' || role === 'manager';
    const seeRole = viewerRole || role;
    return {
      username: acc.username,
      role,
      workspaceId: (acc.workspaceId || acc.username).toLowerCase(),
      displayName: acc.displayName || acc.username,
      // Read-only overlay key: safe for every workspace member (OBS / vMix graphics).
      overlayKey: owner.overlayKey || '',
      // Dock key grants live-control permissions; only owners and controllers see it.
      dockKey: (['admin', 'manager', 'controller'].includes(seeRole) && (isOwnerRole || role === 'controller' || viewerRole)) ? (owner.dockKey || '') : '',
      // Mobile key authenticates Android POV senders and the native libobs Mobile POV plugin.
      mobileKey: (['admin', 'manager', 'controller'].includes(seeRole) && (isOwnerRole || role === 'controller' || viewerRole)) ? (owner.mobileKey || '') : ''
    };
  }

  function normalizeStored(acc) {
    const rawRole = acc.role === 'operator' ? 'manager' : acc.role;
    const role = VALID_ROLES.includes(rawRole) ? rawRole : 'manager';
    const wsId = String(acc.workspaceId || acc.username).trim().toLowerCase();
    const isOwner = role === 'admin' || role === 'manager';
    return {
      username: String(acc.username),
      role,
      workspaceId: wsId,
      displayName: String(acc.displayName || acc.username).slice(0, 48),
      overlayKey: isOwner ? (typeof acc.overlayKey === 'string' && acc.overlayKey.length >= 8 ? acc.overlayKey : generateOverlayKey()) : '',
      dockKey: isOwner ? (typeof acc.dockKey === 'string' && acc.dockKey.length >= 8 ? acc.dockKey : generateDockKey()) : '',
      mobileKey: isOwner ? (typeof acc.mobileKey === 'string' && acc.mobileKey.length >= 8 ? acc.mobileKey : generateMobileKey()) : '',
      sessionVersion: Number(acc.sessionVersion) || 0,
      passwordHash: acc.passwordHash
    };
  }

  let initPromise = null;
  async function ensureInitialized() {
    if (!initPromise) {
      initPromise = (async () => {
        let dirty = false;
        if (typeof loadAccounts === 'function') {
          const saved = await loadAccounts();
          if (Array.isArray(saved)) {
            for (const acc of saved) {
              if (acc && acc.username && acc.passwordHash) {
                const normalized = normalizeStored(acc);
                const isOwner = normalized.role === 'admin' || normalized.role === 'manager';
                if (acc.role === 'operator' || !acc.workspaceId || (isOwner && (!acc.overlayKey || !acc.dockKey || !acc.mobileKey))) dirty = true;
                accounts.set(normalized.username.toLowerCase(), normalized);
              }
            }
          }
        }
        if (!accounts.has(adminKey)) {
          let pass = String(adminPassword || '');
          if (!pass) {
            pass = randomHex(9);
            if (typeof onGeneratedAdminPassword === 'function') onGeneratedAdminPassword(pass);
            else throw new Error('ADMIN_PASSWORD is required to create the first admin account.');
          }
          accounts.set(adminKey, {
            username: String(defaultUser || 'admin'),
            role: 'admin',
            workspaceId: adminKey,
            displayName: 'IglooHub Admin',
            overlayKey: generateOverlayKey(),
            dockKey: generateDockKey(),
            mobileKey: generateMobileKey(),
            sessionVersion: 0,
            passwordHash: await hashPassword(pass)
          });
          dirty = true;
        }
        if (dirty) await persistAccounts();
      })().catch((err) => { initPromise = null; throw err; });
    }
    return initPromise;
  }

  async function persistAccounts() {
    if (typeof saveAccounts === 'function') {
      await saveAccounts(Array.from(accounts.values()));
    }
  }

  async function getAccount(username) {
    await ensureInitialized();
    return toPublicAccount(accounts.get(String(username || '').trim().toLowerCase()));
  }

  /** Resolves an OBS key into a scoped, non-account identity. Never returns an owner account. */
  async function findByKey(key) {
    await ensureInitialized();
    const clean = String(key || '').trim();
    if (clean.length < 8) return null;
    for (const acc of accounts.values()) {
      if (acc.role !== 'admin' && acc.role !== 'manager') continue;
      const ws = (acc.workspaceId || acc.username).toLowerCase();
      if (acc.overlayKey && timingSafeEqual(acc.overlayKey, clean)) {
        return { username: `overlay@${ws}`, role: 'overlay', workspaceId: ws, displayName: 'OBS / vMix Overlay', viaKey: 'overlay', overlayKey: acc.overlayKey, dockKey: '' };
      }
      if (acc.dockKey && timingSafeEqual(acc.dockKey, clean)) {
        return { username: `dock@${ws}`, role: 'controller', workspaceId: ws, displayName: 'OBS Dock', viaKey: 'dock', overlayKey: acc.overlayKey, dockKey: acc.dockKey, mobileKey: acc.mobileKey || '' };
      }
      if (acc.mobileKey && timingSafeEqual(acc.mobileKey, clean)) {
        return { username: `mobile@${ws}`, role: 'mobile', workspaceId: ws, displayName: 'Mobile POV Client', viaKey: 'mobile', overlayKey: '', dockKey: '', mobileKey: acc.mobileKey };
      }
    }
    return null;
  }

  async function verifyCredentials(username, password) {
    await ensureInitialized();
    const key = String(username || '').trim().toLowerCase();
    const acc = accounts.get(key);
    if (!acc) {
      // Burn comparable time so username existence is not revealed by timing.
      await verifyPassword(String(password ?? ''), 'pbkdf2$100000$00000000000000000000000000000000$00');
      return null;
    }
    const { ok, needsUpgrade } = await verifyPassword(String(password ?? ''), acc.passwordHash);
    if (!ok) return null;
    if (needsUpgrade) {
      acc.passwordHash = await hashPassword(String(password));
      await persistAccounts();
    }
    return { ...toPublicAccount(acc), sessionVersion: acc.sessionVersion || 0 };
  }

  async function accountFromToken(token) {
    const tokenUser = await verifySessionToken(token, secret);
    if (!tokenUser) return null;
    if (tokenUser.sid && revokedSids.has(tokenUser.sid)) return null; // single-session logout
    const acc = accounts.get(tokenUser.username.toLowerCase());
    if (!acc) return null;
    if ((acc.sessionVersion || 0) !== tokenUser.sessionVersion) return null; // revoked
    return { ...toPublicAccount(acc), sid: tokenUser.sid || '', sessionExp: tokenUser.exp || 0 };
  }

  async function authenticateHeaders(headers = {}, keyParam = '') {
    await ensureInitialized();
    const getHeader = (name) => {
      if (typeof headers.get === 'function') return headers.get(name) || '';
      return headers[name] || headers[name.toLowerCase()] || '';
    };
    const cookies = parseCookies(getHeader('cookie'));
    if (cookies[COOKIE_NAME]) {
      const user = await accountFromToken(cookies[COOKIE_NAME]);
      if (user) return user;
    }
    const authHeader = getHeader('authorization');
    if (authHeader.startsWith('Bearer ')) {
      const user = await accountFromToken(authHeader.slice(7).trim());
      if (user) return user;
    }
    const headerKey = getHeader('x-igloo-key') || keyParam;
    if (headerKey) {
      const byKey = await findByKey(headerKey);
      if (byKey) return byKey;
    }
    return null;
  }

  async function listAccounts(requester) {
    await ensureInitialized();
    if (!requester || requester.viaKey) return [];
    const all = Array.from(accounts.values()).map(acc => toPublicAccount(acc, { viewerRole: requester.role }));
    if (requester.role === 'admin') return all;
    if (requester.role === 'manager') return all.filter(a => a.workspaceId === requester.workspaceId);
    return [];
  }

  async function upsertAccount(requester, { username, password, role = 'controller', displayName = '' }) {
    await ensureInitialized();
    if (!requester || requester.viaKey || !['admin', 'manager'].includes(requester.role)) {
      throw new Error('Only Admin or Production Managers can create accounts.');
    }
    const cleanUser = String(username || '').trim();
    if (!/^[a-zA-Z0-9_.-]{2,32}$/.test(cleanUser)) {
      throw new Error('Username must be 2–32 letters, numbers, _, ., or -.');
    }
    const key = cleanUser.toLowerCase();
    const existing = accounts.get(key);

    const staffRoles = ['editor', 'controller', 'data_manager'];
    let targetRole = VALID_ROLES.includes(role) ? role : 'controller';
    let targetWorkspace = requester.workspaceId;

    if (requester.role === 'manager') {
      if (!staffRoles.includes(targetRole)) {
        throw new Error('Production Managers can only create Editor, Livestream Controller, or Data Manager accounts.');
      }
      if (existing && existing.workspaceId !== requester.workspaceId) {
        throw new Error('That username is already taken.');
      }
      if (existing && (existing.role === 'admin' || existing.role === 'manager')) {
        throw new Error('Cannot overwrite a manager account.');
      }
      targetWorkspace = requester.workspaceId;
    } else if (key === adminKey) {
      targetRole = 'admin';
      targetWorkspace = adminKey;
    } else if (targetRole === 'manager' || targetRole === 'admin') {
      targetRole = 'manager';
      targetWorkspace = key; // Isolated workspace for this Production Manager
    } else {
      targetWorkspace = existing?.workspaceId || requester.workspaceId;
    }

    const cleanPass = String(password ?? '');
    if (!existing || cleanPass) validateNewPassword(cleanPass);

    const isOwner = targetRole === 'admin' || targetRole === 'manager';
    const entry = {
      username: existing ? existing.username : cleanUser,
      role: targetRole,
      workspaceId: targetWorkspace,
      displayName: String(displayName || existing?.displayName || cleanUser).trim().slice(0, 48) || cleanUser,
      overlayKey: isOwner ? (existing?.overlayKey || generateOverlayKey()) : '',
      dockKey: isOwner ? (existing?.dockKey || generateDockKey()) : '',
      mobileKey: isOwner ? (existing?.mobileKey || generateMobileKey()) : '',
      sessionVersion: (existing?.sessionVersion || 0) + (existing && (cleanPass || existing.role !== targetRole) ? 1 : 0),
      passwordHash: cleanPass ? await hashPassword(cleanPass) : existing.passwordHash
    };
    accounts.set(key, entry);
    await persistAccounts();
    return toPublicAccount(entry, { viewerRole: requester.role });
  }

  async function updateProfile(requester, { displayName, password, currentPassword } = {}) {
    await ensureInitialized();
    if (!requester || requester.viaKey) throw new Error('Sign in to edit your profile.');
    const acc = accounts.get(String(requester.username || '').trim().toLowerCase());
    if (!acc) throw new Error('Account not found.');
    if (displayName !== undefined) {
      const cleanName = String(displayName).trim().slice(0, 48);
      if (cleanName) acc.displayName = cleanName;
    }
    let revoked = false;
    if (password !== undefined && String(password).length > 0) {
      const check = await verifyPassword(String(currentPassword ?? ''), acc.passwordHash);
      if (!check.ok) throw new Error('Current password is incorrect.');
      validateNewPassword(password);
      acc.passwordHash = await hashPassword(String(password));
      acc.sessionVersion = (acc.sessionVersion || 0) + 1; // sign out other sessions
      revoked = true;
    }
    await persistAccounts();
    return { user: toPublicAccount(acc), sessionVersion: acc.sessionVersion || 0, revoked };
  }

  /** Signs out a single browser session token without kicking out other devices on the same login. */
  function revokeSingleSession(sid, exp = 0) {
    if (!sid) return;
    const now = Date.now();
    for (const [k, expiresAt] of revokedSids.entries()) {
      if (expiresAt <= now) revokedSids.delete(k);
    }
    revokedSids.set(sid, Number(exp) > now ? Number(exp) : now + TOKEN_TTL_MS);
    while (revokedSids.size > 500) {
      revokedSids.delete(revokedSids.keys().next().value);
    }
  }

  /** Signs the user out everywhere by bumping their session version. */
  async function revokeSessions(requester) {
    await ensureInitialized();
    if (!requester || requester.viaKey) return;
    const acc = accounts.get(String(requester.username || '').trim().toLowerCase());
    if (!acc) return;
    acc.sessionVersion = (acc.sessionVersion || 0) + 1;
    await persistAccounts();
  }

  async function regenerateKeys(requester, which = 'both') {
    await ensureInitialized();
    if (!requester || requester.viaKey || !['admin', 'manager'].includes(requester.role)) {
      throw new Error('Only Admin or Production Managers can rotate workspace keys.');
    }
    const acc = accounts.get(String(requester.workspaceId || requester.username).trim().toLowerCase());
    if (!acc) throw new Error('Workspace owner account not found.');
    if (which === 'overlay' || which === 'both' || which === 'all') acc.overlayKey = generateOverlayKey();
    if (which === 'dock' || which === 'both' || which === 'all') acc.dockKey = generateDockKey();
    if (which === 'mobile' || which === 'all') acc.mobileKey = generateMobileKey();
    await persistAccounts();
    return toPublicAccount(acc);
  }

  async function removeAccount(requester, username) {
    await ensureInitialized();
    if (!requester || requester.viaKey || !['admin', 'manager'].includes(requester.role)) {
      throw new Error('Only Admin or Production Managers can remove accounts.');
    }
    const key = String(username || '').trim().toLowerCase();
    if (key === adminKey) throw new Error('Cannot delete the primary admin account.');
    const target = accounts.get(key);
    if (!target) throw new Error('Account not found.');
    if (requester.role === 'manager') {
      if (target.workspaceId !== requester.workspaceId || target.role === 'manager' || target.role === 'admin') {
        throw new Error('You can only remove staff accounts in your own workspace.');
      }
    }
    accounts.delete(key);
    await persistAccounts();
    return { ok: true };
  }

  return {
    ensureInitialized,
    getAccount,
    findByKey,
    verifyCredentials,
    authenticateHeaders,
    createToken: (user) => createSessionToken(user, secret),
    verifyToken: (token) => verifySessionToken(token, secret),
    listAccounts,
    upsertAccount,
    updateProfile,
    revokeSingleSession,
    revokeSessions,
    regenerateKeys,
    removeAccount
  };
}
