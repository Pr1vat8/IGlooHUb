'use strict';
(() => {
  const video = document.getElementById('v');
  const statusEl = document.getElementById('status');
  const params = new URLSearchParams(location.search);
  const rawUrl = (params.get('url') || '').trim();

  function validateHttpUrl(str) {
    if (!str) return '';
    try {
      const parsed = new URL(str);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
      return parsed.toString();
    } catch (_) {
      return '';
    }
  }

  const whepUrl = validateHttpUrl(rawUrl);
  let pc = null;
  let retryTimer = null;
  let destroyed = false;
  let isMuted = true;
  let currentVol = 1;

  function setStatus(msg) {
    if (!msg) {
      statusEl.hidden = true;
      return;
    }
    statusEl.textContent = msg;
    statusEl.hidden = false;
  }

  function applyAudio() {
    video.muted = isMuted;
    video.volume = Math.max(0, Math.min(1, isMuted ? 0 : currentVol));
  }

  function cleanupPc() {
    clearTimeout(retryTimer);
    if (pc) {
      try {
        pc.ontrack = null;
        pc.onconnectionstatechange = null;
        pc.close();
      } catch (_) {}
      pc = null;
    }
    try { video.srcObject = null; } catch (_) {}
  }

  function scheduleRetry(msg) {
    if (destroyed) return;
    cleanupPc();
    setStatus(msg || 'Waiting for stream... retrying');
    retryTimer = setTimeout(connect, 3000);
  }

  async function waitForIceGathering(peer, maxMs = 1200) {
    if (peer.iceGatheringState === 'complete') return;
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, maxMs);
      peer.addEventListener('icegatheringstatechange', () => {
        if (peer.iceGatheringState === 'complete') {
          clearTimeout(timer);
          resolve();
        }
      });
    });
  }

  async function connect() {
    if (destroyed) return;
    if (!whepUrl) {
      setStatus('Invalid or missing WHEP URL.');
      return;
    }
    cleanupPc();
    setStatus('Connecting WHEP...');

    try {
      const peer = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
      });
      pc = peer;

      const mediaStream = new MediaStream();
      peer.addTransceiver('video', { direction: 'recvonly' });
      peer.addTransceiver('audio', { direction: 'recvonly' });

      peer.ontrack = (ev) => {
        if (ev.track) mediaStream.addTrack(ev.track);
        video.srcObject = mediaStream;
        applyAudio();
        video.play().catch(() => {});
        setStatus('');
      };

      peer.onconnectionstatechange = () => {
        if (peer !== pc || destroyed) return;
        const st = peer.connectionState;
        if (st === 'connected') {
          setStatus('');
        } else if (st === 'failed' || st === 'disconnected' || st === 'closed') {
          scheduleRetry('Stream disconnected — reconnecting...');
        }
      };

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await waitForIceGathering(peer, 1200);

      if (destroyed || peer !== pc) return;

      const res = await fetch(whepUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/sdp' },
        body: peer.localDescription?.sdp || offer.sdp
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const answerSdp = await res.text();
      if (destroyed || peer !== pc) return;

      await peer.setRemoteDescription({ type: 'answer', sdp: answerSdp });
    } catch (err) {
      scheduleRetry(`Waiting for WHEP stream (${err.message || 'offline'})...`);
    }
  }

  window.addEventListener('message', (ev) => {
    const msg = ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (typeof msg.mute === 'boolean') isMuted = msg.mute;
    if (typeof msg.speaker === 'boolean') isMuted = !msg.speaker;
    if (typeof msg.volume === 'number' && Number.isFinite(msg.volume)) {
      currentVol = msg.volume > 1 ? msg.volume / 100 : msg.volume;
    }
    if (msg.action === 'speaker' && typeof msg.value === 'boolean') {
      isMuted = !msg.value;
    }
    if (msg.action === 'volume' && typeof msg.value === 'number' && Number.isFinite(msg.value)) {
      currentVol = msg.value > 1 ? msg.value / 100 : msg.value;
    }
    applyAudio();
  });

  window.addEventListener('beforeunload', () => {
    destroyed = true;
    cleanupPc();
  });

  connect();
})();
