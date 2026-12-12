#pragma once

#include <atomic>
#include <cstdint>
#include <mutex>
#include <vector>

extern "C" {
#include <libavcodec/avcodec.h>
#include <libavutil/hwcontext.h>
#include <obs-module.h>
}

#ifdef IGLOOHUB_USE_D3D11VA
#include <d3d11.h>
#include <dxgi.h>
#endif

namespace igloohub {

struct DecodedGpuFrame {
    gs_texture_t* texture = nullptr;
    uint32_t width = 0;
    uint32_t height = 0;
    uint64_t pts_us = 0;
};

/**
 * Hardware-accelerated H.265 / H.264 / AV1 video decoder.
 * - Windows: FFmpeg D3D11VA -> shared ID3D11Texture2D -> gs_texture_open_shared() (zero-copy GPU).
 * - Linux/Fallback: VA-API / NV12 frame path.
 * - Holds the last valid GPU texture during brief transport failover drops.
 */
class HwVideoDecoder {
public:
    HwVideoDecoder() = default;
    ~HwVideoDecoder();

    bool init(AVCodecID codec_id);
    void shutdown();

    /**
     * Decodes a single Annex-B elementary bitstream packet from P1_STREAM_VIDEO.
     * Returns true if a new GPU frame is ready to be swapped in.
     */
    bool decode_packet(const uint8_t* data, size_t len, uint64_t pts_us, bool is_keyframe);

    /** Returns the latest valid GPU texture (held across reconnects). Must be called on OBS graphics thread. */
    DecodedGpuFrame latest_frame_gfx();

    AVCodecID current_codec() const { return codec_id_; }
    uint64_t decoded_frames() const { return decoded_frames_.load(std::memory_order_relaxed); }

private:
    bool ensure_hw_device();
    void update_shared_texture_from_frame(AVFrame* frame, uint64_t pts_us);

    AVCodecID codec_id_ = AV_CODEC_ID_NONE;
    AVCodecContext* ctx_ = nullptr;
    AVBufferRef* hw_device_ctx_ = nullptr;
    AVFrame* frame_ = nullptr;
    AVPacket* pkt_ = nullptr;

    std::mutex tex_mutex_;
    uint32_t width_ = 0;
    uint32_t height_ = 0;
    uint64_t last_pts_us_ = 0;
    gs_texture_t* obs_texture_ = nullptr;
#ifdef IGLOOHUB_USE_D3D11VA
    HANDLE shared_handle_ = nullptr;
    bool handle_dirty_ = false;
#endif
    std::atomic<uint64_t> decoded_frames_{0};
};

} // namespace igloohub
