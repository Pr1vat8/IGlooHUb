#pragma once

#include <atomic>
#include <cstdint>
#include <functional>
#include <mutex>

extern "C" {
#include <libavcodec/avcodec.h>
#include <libavutil/hwcontext.h>
#include <libavutil/imgutils.h>
}
#include <obs-module.h>

namespace igloohub {

/**
 * Low-latency hardware-accelerated H.265 / H.264 / AV1 video decoder.
 * Uses FFmpeg D3D11VA on Windows (VA-API on Linux) with automatic software fallback,
 * outputting NV12 / I420 frames directly into OBS's GPU color-conversion pipeline
 * via obs_source_output_video() for 100% reliable portrait & landscape mirroring.
 */
class HwVideoDecoder {
public:
    using FrameCallback = std::function<void(const obs_source_frame& frame)>;

    HwVideoDecoder() = default;
    ~HwVideoDecoder();

    bool init(AVCodecID codec_id);
    void shutdown();

    void set_frame_callback(FrameCallback cb);

    /** Decodes a single Annex-B elementary bitstream packet from P1_STREAM_VIDEO. */
    bool decode_packet(const uint8_t* data, size_t len, uint64_t pts_us, bool is_keyframe);

    AVCodecID current_codec() const { return codec_id_; }
    uint64_t decoded_frames() const { return decoded_frames_.load(std::memory_order_relaxed); }

private:
    bool ensure_hw_device();
    void emit_obs_frame(AVFrame* src_frame, uint64_t pts_us);

    AVCodecID codec_id_ = AV_CODEC_ID_NONE;
    AVCodecContext* ctx_ = nullptr;
    AVBufferRef* hw_device_ctx_ = nullptr;
    AVFrame* frame_ = nullptr;
    AVFrame* sw_frame_ = nullptr;
    AVPacket* pkt_ = nullptr;

    std::mutex cb_mutex_;
    FrameCallback on_frame_;
    std::atomic<uint64_t> decoded_frames_{0};
};

} // namespace igloohub
