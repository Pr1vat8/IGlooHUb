'use strict';
(() => {
  if (typeof window.nodecg !== 'undefined') return;

  const pageParams = new URLSearchParams(location.search);
  const overlayKey = pageParams.get('key') || '';
  const pinnedGame = pageParams.get('game') || '';

  const buildQuery = (extra = {}) => {
    const q = new URLSearchParams();
    if (overlayKey) q.set('key', overlayKey);
    if (pinnedGame) q.set('game', pinnedGame);
    for (const [k, v] of Object.entries(extra)) {
      if (v) q.set(k, v);
    }
    const str = q.toString();
    return str ? `?${str}` : '';
  };

  window.iglooContext = { key: overlayKey, game: pinnedGame, buildQuery };

  const replicants = new Map();
  let ws = null;
  let reconnectTimer = null;
  let pingTimer = null;

  const clone = (val) => val === undefined ? undefined : JSON.parse(JSON.stringify(val));

  class CloudReplicant {
    constructor(name, opts = {}) {
      this.name = name;
      this.opts = opts;
      this._value = opts.defaultValue !== undefined ? clone(opts.defaultValue) : undefined;
      this._listeners = new Set();
      this._initialized = false;
    }

    get value() {
      return this._value;
    }

    set value(nextVal) {
      this._applyServerValue(nextVal);
      fetch(`/api/replicant${buildQuery()}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(overlayKey ? { 'x-igloo-key': overlayKey } : {})
        },
        body: JSON.stringify({ name: this.name, value: nextVal, gameId: pinnedGame })
      }).catch(() => {});
    }

    on(event, fn) {
      if (event !== 'change' || typeof fn !== 'function') return this;
      this._listeners.add(fn);
      if (this._initialized && this._value !== undefined) {
        const snapshot = clone(this._value);
        queueMicrotask(() => {
          if (this._listeners.has(fn)) fn(snapshot, undefined);
        });
      }
      return this;
    }

    removeListener(event, fn) {
      if (event === 'change') this._listeners.delete(fn);
      return this;
    }

    _applyServerValue(nextVal) {
      const prev = this._value;
      const prevJson = prev !== undefined ? JSON.stringify(prev) : '';
      const nextJson = nextVal !== undefined ? JSON.stringify(nextVal) : '';
      this._value = clone(nextVal);
      const firstInit = !this._initialized;
      this._initialized = true;
      if (!firstInit && prevJson === nextJson) return;
      for (const fn of this._listeners) {
        try {
          fn(clone(this._value), clone(prev));
        } catch (err) {
          console.error(`[IGlooHUb Replicant:${this.name}]`, err);
        }
      }
    }
  }

  function getOrCreateReplicant(name, opts = {}) {
    let rep = replicants.get(name);
    if (!rep) {
      rep = new CloudReplicant(name, opts);
      replicants.set(name, rep);
    } else if (!rep._initialized && opts.defaultValue !== undefined && rep._value === undefined) {
      rep._value = clone(opts.defaultValue);
    }
    return rep;
  }

  function applyStateMap(map) {
    if (!map || typeof map !== 'object') return;
    for (const [key, val] of Object.entries(map)) {
      const rep = getOrCreateReplicant(key);
      rep._applyServerValue(val);
    }
  }

  async function fetchInitialState() {
    try {
      const res = await fetch(`/api/state${buildQuery()}`, {
        cache: 'no-store',
        headers: overlayKey ? { 'x-igloo-key': overlayKey } : {}
      });
      if (!res.ok) return;
      const body = await res.json();
      if (body?.state) applyStateMap(body.state);
    } catch (_) {}
  }

  function connectWebSocket() {
    clearTimeout(reconnectTimer);
    clearInterval(pingTimer);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${proto}//${location.host}/api/ws${buildQuery()}`;
    try {
      ws = new WebSocket(url);
    } catch (_) {
      reconnectTimer = setTimeout(connectWebSocket, 2000);
      return;
    }

    ws.addEventListener('open', () => {
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify({ type: 'ping' })); } catch (_) {}
        }
      }, 25000);
    });

    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(event.data);
        if ((msg.type === 'init' || msg.type === 'replicants') && msg.data) {
          applyStateMap(msg.data);
        }
      } catch (_) {}
    });

    const scheduleReconnect = () => {
      clearInterval(pingTimer);
      reconnectTimer = setTimeout(connectWebSocket, 1800);
    };
    ws.addEventListener('close', scheduleReconnect);
    ws.addEventListener('error', () => {
      try { ws.close(); } catch (_) {}
    });
  }

  async function sendMessage(name, payload = {}, cb) {
    if (typeof payload === 'function') {
      cb = payload;
      payload = {};
    }
    const res = await fetch(`/api/rpc${buildQuery()}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(overlayKey ? { 'x-igloo-key': overlayKey } : {})
      },
      body: JSON.stringify({ name, payload, gameId: pinnedGame })
    });
    if (res.status === 401 && location.pathname.includes('/dashboard/') && !overlayKey) {
      location.href = `/login.html?next=${encodeURIComponent(location.pathname + location.search)}`;
      throw new Error('Session expired. Redirecting to login...');
    }
    const data = await res.json().catch(() => ({ ok: false, error: 'Network error' }));
    if (!res.ok || data.ok === false) {
      const err = new Error(data.error || `Command ${name} failed`);
      if (typeof cb === 'function') cb(err);
      throw err;
    }
    if (typeof cb === 'function') cb(null, data.result);
    return data.result;
  }

  window.nodecg = {
    Replicant: (name, opts) => getOrCreateReplicant(name, opts),
    sendMessage,
    listenFor: () => {},
    log: console
  };

  fetchInitialState();
  connectWebSocket();

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && (!ws || ws.readyState !== WebSocket.OPEN)) {
      fetchInitialState();
      connectWebSocket();
    }
  });
})();
