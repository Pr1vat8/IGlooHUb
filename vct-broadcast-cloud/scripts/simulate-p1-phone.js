/**
 * Live P1 Android Phone & OBS Plugin Signaling Simulator.
 * Usage:
 *   node scripts/simulate-p1-phone.js <MOBILE_KEY> [BASE_WS_URL] [SLOT_COUNT]
 *
 * Example (against live Cloudflare Worker):
 *   node scripts/simulate-p1-phone.js igm_xxxx wss://igloohub-broadcast.igloohub.workers.dev 4
 */
const mobileKey = process.argv[2] || process.env.IGLOO_MOBILE_KEY || '';
const baseUrl = (process.argv[3] || 'wss://igloohub-broadcast.igloohub.workers.dev').replace(/\/$/, '');
const count = Math.max(1, Math.min(8, Number(process.argv[4] || 4)));

if (!mobileKey) {
  console.error('Usage: node scripts/simulate-p1-phone.js <MOBILE_KEY> [wss://host] [slotCount=4]');
  console.error('Copy your Mobile Key from IglooHub -> Workspace -> OBS Links.');
  process.exit(1);
}

const TRANSPORTS = ['usb', 'lan', 'wan', 'usb', 'lan', 'wan', 'usb', 'lan'];
const DEVICES = ['ROG Phone 8', 'RedMagic 9 Pro', 'Galaxy S24 Ultra', 'OnePlus 12', 'iQOO 12', 'Xiaomi 14', 'Pixel 9 Pro', 'ROG Phone 7'];

function openObsSimulator() {
  const ws = new WebSocket(`${baseUrl}/api/mobile/signal?role=obs&key=${encodeURIComponent(mobileKey)}`);
  ws.addEventListener('open', () => console.log('[OBS Plugin Sim] Connected to IglooHub signaling'));
  ws.addEventListener('message', (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'pov_cut') {
        console.log(`[OBS Plugin Sim] 0ms ATOMIC CUT -> Slot ${msg.slot} (seq #${msg.seq})`);
      } else if (msg.type === 'audio_update') {
        console.log(`[OBS Plugin Sim] Audio Slot ${msg.slot}: Game=${msg.gameAudioGain}% (muted=${msg.gameAudioMuted}), Mic=${msg.micAudioGain}% (muted=${msg.micAudioMuted})`);
      }
    } catch (_) {}
  });
  return ws;
}

function openPhoneSimulator(slot) {
  const transport = TRANSPORTS[(slot - 1) % TRANSPORTS.length];
  const deviceName = DEVICES[(slot - 1) % DEVICES.length];
  const ws = new WebSocket(`${baseUrl}/api/mobile/signal?role=phone&slot=${slot}&key=${encodeURIComponent(mobileKey)}`);
  let timer = null;

  ws.addEventListener('open', () => {
    console.log(`[Phone Slot ${slot}] Connected (${deviceName} · ${transport.toUpperCase()})`);
    const sendTelemetry = () => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const baseRate = transport === 'usb' ? 42000 : transport === 'lan' ? 32000 : 14000;
      ws.send(JSON.stringify({
        type: 'telemetry',
        slot,
        transport,
        codec: 'h265',
        deviceName,
        bitrateKbps: baseRate + Math.round((Math.random() - 0.5) * 3000),
        fps: 60,
        rttMs: transport === 'usb' ? 3 : transport === 'lan' ? 9 : 34,
        batteryPct: 92 - slot * 3,
        tempC: 35.5 + (slot % 4) * 1.2
      }));
    };
    sendTelemetry();
    timer = setInterval(sendTelemetry, 2000);
  });

  ws.addEventListener('message', (ev) => {
    try {
      const msg = JSON.parse(ev.data);
      if (msg.type === 'keyframe_request') {
        console.log(`[Phone Slot ${slot}] Emitted instant hardware H.265 IDR keyframe!`);
      }
    } catch (_) {}
  });

  ws.addEventListener('close', () => clearInterval(timer));
  return ws;
}

const sockets = [openObsSimulator()];
for (let s = 1; s <= count; s++) sockets.push(openPhoneSimulator(s));

process.on('SIGINT', () => {
  for (const s of sockets) try { s.close(); } catch (_) {}
  process.exit(0);
});
