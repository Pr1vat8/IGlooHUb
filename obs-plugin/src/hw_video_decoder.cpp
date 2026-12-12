#include "hw_video_decoder.hpp"
#include <cstring>

namespace igloohub {

HwVideoDecoder::~HwVideoDecoder() {
    shutdown();
}

void HwVideoDecoder::set_frame_callback(FrameCallback cb) {
    std::lock_guard<std::mutex> lock(cb_mutex_);
    on_frame_ = std::move(cb);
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

    ctx_->flags |= AV_CODEC_FLAG_LOW_DELAY;
    ctx_->flags2 |= AV_CODEC_FLAG2_FAST;
    ctx_->thread_count = 2;

    if (ensure_hw_device()) {
        ctx_->hw_device_ctx = av_buffer_ref(hw_device_ctx_);
    }

    if (avcodec_open2(ctx_, codec, nullptr) < 0) {
        shutdown();
        return false;
    }

    frame_ = av_frame_alloc();
    sw_frame_ = av_frame_alloc();
    pkt_ = av_packet_alloc();
    codec_id_ = codec_id;
    return true;
}

void HwVideoDecoder::shutdown() {
    if (pkt_) { av_packet_free(&pkt_); pkt_ = nullptr; }
    if (sw_frame_) { av_frame_free(&sw_frame_); sw_frame_ = nullptr; }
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
        emit_obs_frame(frame_, pts_us);
        decoded_frames_.fetch_add(1, std::memory_order_relaxed);
        got_frame = true;
        av_frame_unref(frame_);
    }
    return got_frame;
}

void HwVideoDecoder::emit_obs_frame(AVFrame* src, uint64_t pts_us) {
    AVFrame* out = src;
    if (src->format == AV_PIX_FMT_D3D11 || src->format == AV_PIX_FMT_VAAPI) {
        av_frame_unref(sw_frame_);
        if (av_hwframe_transfer_data(sw_frame_, src, 0) < 0) {
            return;
        }
        out = sw_frame_;
    }

    video_format fmt = VIDEO_FORMAT_NONE;
    if (out->format == AV_PIX_FMT_NV12) {
        fmt = VIDEO_FORMAT_NV12;
    } else if (out->format == AV_PIX_FMT_YUV420P || out->format == AV_PIX_FMT_YUVJ420P) {
        fmt = VIDEO_FORMAT_I420;
    } else {
        return;
    }

    obs_source_frame obs_frame{};
    obs_frame.width = static_cast<uint32_t>(out->width);
    obs_frame.height = static_cast<uint32_t>(out->height);
    obs_frame.format = fmt;
    obs_frame.timestamp = pts_us * 1000ULL;
    obs_frame.full_range = (out->color_range == AVCOL_RANGE_JPEG);
    video_format_get_parameters_for_format(
        VIDEO_CS_709,
        obs_frame.full_range ? VIDEO_RANGE_FULL : VIDEO_RANGE_PARTIAL,
        fmt,
        obs_frame.color_matrix,
        obs_frame.color_range_min,
        obs_frame.color_range_max
    );

    obs_frame.data[0] = out->data[0];
    obs_frame.linesize[0] = static_cast<uint32_t>(out->linesize[0]);
    obs_frame.data[1] = out->data[1];
    obs_frame.linesize[1] = static_cast<uint32_t>(out->linesize[1]);
    if (fmt == VIDEO_FORMAT_I420) {
        obs_frame.data[2] = out->data[2];
        obs_frame.linesize[2] = static_cast<uint32_t>(out->linesize[2]);
    }

    FrameCallback cb;
    {
        std::lock_guard<std::mutex> lock(cb_mutex_);
        cb = on_frame_;
    }
    if (cb) cb(obs_frame);
}

} // namespace igloohub
