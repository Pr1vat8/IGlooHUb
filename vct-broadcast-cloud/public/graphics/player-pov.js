'use strict';
(() => {
  const stage = document.getElementById('povStage');
  const pool = document.getElementById('iframePool');
  const hud = document.getElementById('povHud');

  const params = new URLSearchParams(location.search);
  const key = params.get('key') || '';
  const pinnedSlot = Math.floor(Number(params.get('slot') || 0));

  let state = null;
  let currentUrl = '';
  let frameEl = null;
  let ws = null;
  let reconnectTimer = null;
  let pingTimer = null;
  let rafPending = false;

  function fitViewport() {
    const vw = window.innerWidth || 1920;
    const vh = window.innerHeight || 1080;
    if (vw === 1920 && vh === 1080) {
      stage.style.transform = 'none';
      return;
    }
    const scale = Math.min(vw / 1920, vh / 1080);
    stage.style.transformOrigin = 'top left';
    stage.style.transform = `scale(${scale})`;
  }
  window.addEventListener('resize', fitViewport);
  fitViewport();

  function unmountFrame() {
    if (!frameEl) return;
    try {
      frameEl.onload = null;
      frameEl.src = 'about:blank';
      frameEl.remove();
    } catch (_) {}
    frameEl = null;
    currentUrl = '';
  }

  function resolveUrl() {
    if (!state) return '';
    if (pinnedSlot >= 1 && pinnedSlot <= (Number(state.slotCount) || 10)) {
      const slotObj = state.slots?.find(s => s.slot === pinnedSlot);
      return String(slotObj?.resolvedViewUrl || '');
    }
    return String(state.sceneUrl || '');
  }

  function reconcileNow() {
    rafPending = false;
    hud.hidden = true;
    const targetUrl = resolveUrl();
    if (!targetUrl) {
      unmountFrame();
      return;
    }
    if (currentUrl === targetUrl && frameEl) return;
    unmountFrame();
    const iframe = document.createElement('iframe');
    iframe.className = 'pov-frame is-onair';
    iframe.allow = 'autoplay; fullscreen; camera; microphone; display-capture';
    iframe.setAttribute('referrerpolicy', 'no-referrer');
    iframe.src = targetUrl;
    pool.appendChild(iframe);
    frameEl = iframe;
    currentUrl = targetUrl;
  }

  function scheduleReconcile() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(reconcileNow);
  }

  function connect() {
    clearTimeout(reconnectTimer);
    clearInterval(pingTimer);
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const q = new URLSearchParams({ role: 'viewer' });
    if (key) q.set('key', key);
    ws = new WebSocket(`${proto}//${location.host}/api/player-pov/signal?${q.toString()}`);

    ws.addEventListener('open', () => {
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === WebSocket.OPEN) {
          try { ws.send(JSON.stringify({ type: 'ping' })); } catch (_) {}
        }
      }, 25000);
    });

    ws.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if ((msg.type === 'player_pov_init' || msg.type === 'player_pov_state') && msg.state) {
          state = msg.state;
          scheduleReconcile();
        }
      } catch (_) {}
    });

    const retry = () => {
      clearInterval(pingTimer);
      reconnectTimer = setTimeout(connect, 2000);
    };
    ws.addEventListener('close', retry);
    ws.addEventListener('error', () => { try { ws.close(); } catch (_) {} });
  }

  window.addEventListener('beforeunload', unmountFrame);

  (async () => {
    try {
      const q = key ? `?key=${encodeURIComponent(key)}` : '';
      const res = await fetch(`/api/player-pov/state${q}`, { cache: 'no-store' });
      if (res.ok) {
        const body = await res.json();
        if (body?.state) {
          state = body.state;
          scheduleReconcile();
        }
      }
    } catch (_) {}
    connect();
  })();
})();
