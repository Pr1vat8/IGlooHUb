#ifndef IGLOOHUB_P1_PROTOCOL_H
#define IGLOOHUB_P1_PROTOCOL_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

/**
 * IglooHub Unified 16-Byte Multiplexed Packet Header ('P','1' = 0x5031)
 * Shared across Wired USB TCP, 5GHz LAN, P2P WebRTC DataChannel, and SRT.
 * All multi-byte integer fields are transmitted in little-endian byte order.
 */
#define P1_MAGIC                0x5031u
#define P1_HEADER_SIZE          16u
#define P1_MAX_PAYLOAD_BYTES    (4u * 1024u * 1024u) /* 4 MB safety cap per packet */

/* stream_type values */
typedef enum {
    P1_STREAM_VIDEO      = 0x01, /* Annex-B H.265 / H.264 / AV1 elementary NAL units */
    P1_STREAM_GAME_AUDIO = 0x02, /* Opus (48 kHz stereo, 10-20 ms) or AAC in-game audio */
    P1_STREAM_MIC_AUDIO  = 0x03, /* Opus (48 kHz mono/stereo) player microphone audio */
    P1_STREAM_TELEMETRY  = 0x04, /* UTF-8 JSON telemetry (bitrate, fps, rtt, battery, temp) */
    P1_STREAM_CONTROL    = 0x05  /* UTF-8 JSON control (keyframe_request, audio_gain, failover) */
} p1_stream_type_t;

/* flags bitmask */
#define P1_FLAG_KEYFRAME        (1u << 0) /* Bit 0: IDR Keyframe / Codec config (VPS/SPS/PPS) */
#define P1_FLAG_CODEC_H265      (1u << 1) /* Bit 1: 1 = H.265/HEVC, 0 = H.264/AVC */
#define P1_FLAG_AUDIO_OPUS      (1u << 2) /* Bit 2: 1 = Opus, 0 = AAC */
#define P1_FLAG_CODEC_AV1       (1u << 3) /* Bit 3: 1 = AV1 (overrides Bit 1 when set) */

/* Transport identifiers used in signaling & telemetry */
typedef enum {
    P1_TRANSPORT_OFFLINE = 0,
    P1_TRANSPORT_USB     = 1,
    P1_TRANSPORT_LAN     = 2,
    P1_TRANSPORT_WAN     = 3
} p1_transport_t;

#if defined(_MSC_VER)
#pragma pack(push, 1)
typedef struct {
    uint16_t magic;       /* 0x5031 ('P','1') */
    uint8_t  stream_type; /* p1_stream_type_t */
    uint8_t  flags;       /* P1_FLAG_* bitmask */
    uint64_t pts_us;      /* Monotonic capture timestamp in microseconds */
    uint32_t payload_len; /* Byte length of payload following this header */
} p1_packet_header_t;
#pragma pack(pop)
#else
typedef struct __attribute__((packed)) {
    uint16_t magic;       /* 0x5031 ('P','1') */
    uint8_t  stream_type; /* p1_stream_type_t */
    uint8_t  flags;       /* P1_FLAG_* bitmask */
    uint64_t pts_us;      /* Monotonic capture timestamp in microseconds */
    uint32_t payload_len; /* Byte length of payload following this header */
} p1_packet_header_t;
#endif

#ifdef __cplusplus
static_assert(sizeof(p1_packet_header_t) == P1_HEADER_SIZE, "p1_packet_header_t must be exactly 16 bytes");
}
#endif

#endif /* IGLOOHUB_P1_PROTOCOL_H */
