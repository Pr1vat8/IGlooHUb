#include "hw_video_decoder.hpp"
#include <cstring>

namespace igloohub {

HwVideoDecoder::~HwVideoDecoder() {
    shutdown();
}

bool HwVideoDecoder::ensure_hw_device() {
    if (hw_device_ctx_) return true;
#ifdef IGLOOHUB_USE_D3D11VA
    if (av_hwdevice_ctx_create(&hw_device_ctx_, AV_HWDEVICE_TYPE_D3D11VA, nullptr, nullptr, 0) == 0) {
        return true;
    }
#elif defined(IGLOOHUB_USE_VAAPI)
    if (av_hwdevice_ctx_create(&hw_device_ctx_, AV_HWDEVICE_TYPE_VAAPI, nullptr, nullptr, 0) == 0) {
        return true;
    }
#endif
    return false;
}

bool HwVideoDecoder::init(AVCodecID codec_id) {
    if (ctx_ && codec_id_ == codec_id) return true;
    shutdown();

    const AVCodec* codec = avcodec_find_decoder(codec_id);
    if (!codec) return false;

    ctx_ = avcodec_alloc_context3(codec);
    if (!ctx_) return false;

    // Ultra-low latency decode flags: emit frames immediately without B-frame reordering delay
    ctx_->flags |= AV_CODEC_FLAG_LOW_DELAY;
    ctx_->flags2 |= AV_CODEC_FLAG2_FAST;
    ctx_->thread_count = 1; // Hardware decode needs no multi-thread frame buffering

    if (ensure_hw_device()) {
        ctx_->hw_device_ctx = av_buffer_ref(hw_device_ctx_);
    }

    if (avcodec_open2(ctx_, codec, nullptr) < 0) {
        shutdown();
        return false;
    }

    frame_ = av_frame_alloc();
    pkt_ = av_packet_alloc();
    codec_id_ = codec_id;
    return true;
}

void HwVideoDecoder::shutdown() {
    if (pkt_) { av_packet_free(&pkt_); pkt_ = nullptr; }
    if (frame_) { av_frame_free(&frame_); frame_ = nullptr; }
    if (ctx_) { avcodec_free_context(&ctx_); ctx_ = nullptr; }
    if (hw_device_ctx_) { av_buffer_unref(&hw_device_ctx_); hw_device_ctx_ = nullptr; }
    codec_id_ = AV_CODEC_ID_NONE;
}

bool HwVideoDecoder::decode_packet(const uint8_t* data, size_t len, uint64_t pts_us, bool is_keyframe) {
    if (!ctx_ || !data || len == 0) return false;

    pkt_->data = const_cast<uint8_t*>(data);
    pkt_->size = static_cast<int>(len);
    pkt_->pts = static_cast<int64_t>(pts_us);
    pkt_->flags = is_keyframe ? AV_PKT_FLAG_KEY : 0;

    if (avcodec_send_packet(ctx_, pkt_) < 0) {
        return false;
    }

    bool got_frame = false;
    while (avcodec_receive_frame(ctx_, frame_) == 0) {
        update_shared_texture_from_frame(frame_, pts_us);
        decoded_frames_.fetch_add(1, std::memory_order_relaxed);
        got_frame = true;
        av_frame_unref(frame_);
    }
    return got_frame;
}

void HwVideoDecoder::update_shared_texture_from_frame(AVFrame* frame, uint64_t pts_us) {
    std::lock_guard<std::mutex> lock(tex_mutex_);
    width_ = static_cast<uint32_t>(frame->width);
    height_ = static_cast<uint32_t>(frame->height);
    last_pts_us_ = pts_us;

#ifdef IGLOOHUB_USE_D3D11VA
    if (frame->format == AV_PIX_FMT_D3D11 && frame->data[0]) {
        auto* d3d_tex = reinterpret_cast<ID3D11Texture2D*>(frame->data[0]);
        IDXGIResource* dxgi_res = nullptr;
        if (SUCCEEDED(d3d_tex->QueryInterface(__uuidof(IDXGIResource), reinterpret_cast<void**>(&dxgi_res)))) {
            HANDLE h = nullptr;
            if (SUCCEEDED(dxgi_res->GetSharedHandle(&h)) && h && h != shared_handle_) {
                shared_handle_ = h;
                handle_dirty_ = true;
            }
            dxgi_res->Release();
        }
    }
#endif
}

DecodedGpuFrame HwVideoDecoder::latest_frame_gfx() {
    std::lock_guard<std::mutex> lock(tex_mutex_);
#ifdef IGLOOHUB_USE_D3D11VA
    if (handle_dirty_ && shared_handle_) {
        if (obs_texture_) {
            gs_texture_destroy(obs_texture_);
            obs_texture_ = nullptr;
        }
        // Zero-copy shared GPU surface directly inside OBS render context
        obs_texture_ = gs_texture_open_shared(static_cast<uint32_t>(reinterpret_cast<uintptr_t>(shared_handle_)));
        handle_dirty_ = false;
    }
#endif
    return DecodedGpuFrame{ obs_texture_, width_, height_, last_pts_us_ };
}

} // namespace igloohub
