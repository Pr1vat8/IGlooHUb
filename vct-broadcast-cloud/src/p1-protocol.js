/**
 * JavaScript codec for the IglooHub 16-byte P1 multiplexed packet header (/protocol/protocol.h).
 * Little-endian layout:
 *   0..1  uint16  magic (0x5031)
 *   2     uint8   streamType (0x01..0x05)
 *   3     uint8   flags
 *   4..11 uint64  ptsUs (monotonic microseconds)
 *   12..15 uint32 payloadLen
 */
export const P1_MAGIC = 0x5031;
export const P1_HEADER_SIZE = 16;
export const P1_MAX_PAYLOAD_BYTES = 4 * 1024 * 1024;

export const P1_STREAM = Object.freeze({
  VIDEO: 0x01,
  GAME_AUDIO: 0x02,
  MIC_AUDIO: 0x03,
  TELEMETRY: 0x04,
  CONTROL: 0x05
});

export const P1_FLAG = Object.freeze({
  KEYFRAME: 1 << 0,
  H265: 1 << 1,
  OPUS: 1 << 2,
  AV1: 1 << 3
});

export function encodeP1Header({ streamType, flags = 0, ptsUs = 0n, payloadLen = 0 }) {
  if (payloadLen < 0 || payloadLen > P1_MAX_PAYLOAD_BYTES) {
    throw new Error(`Invalid P1 payload length: ${payloadLen}`);
  }
  const buf = new Uint8Array(P1_HEADER_SIZE);
  const view = new DataView(buf.buffer);
  view.setUint16(0, P1_MAGIC, true);
  view.setUint8(2, streamType & 0xff);
  view.setUint8(3, flags & 0xff);
  view.setBigUint64(4, typeof ptsUs === 'bigint' ? ptsUs : BigInt(Math.max(0, Math.floor(Number(ptsUs) || 0))), true);
  view.setUint32(12, payloadLen >>> 0, true);
  return buf;
}

export function decodeP1Header(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (arr.byteLength < P1_HEADER_SIZE) return null;
  const view = new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
  const magic = view.getUint16(0, true);
  if (magic !== P1_MAGIC) return null;
  const streamType = view.getUint8(2);
  const flags = view.getUint8(3);
  const ptsUs = view.getBigUint64(4, true);
  const payloadLen = view.getUint32(12, true);
  if (payloadLen > P1_MAX_PAYLOAD_BYTES) return null;
  return { magic, streamType, flags, ptsUs, payloadLen };
}

export function encodeP1Packet({ streamType, flags = 0, ptsUs = 0n, payload }) {
  const body = payload instanceof Uint8Array
    ? payload
    : typeof payload === 'string'
      ? new TextEncoder().encode(payload)
      : new TextEncoder().encode(JSON.stringify(payload ?? {}));
  const header = encodeP1Header({ streamType, flags, ptsUs, payloadLen: body.byteLength });
  const packet = new Uint8Array(P1_HEADER_SIZE + body.byteLength);
  packet.set(header, 0);
  packet.set(body, P1_HEADER_SIZE);
  return packet;
}
