#include "pov_hub.hpp"

namespace igloohub {

PovHub& PovHub::instance() {
    static PovHub hub;
    return hub;
}

void PovHub::start_all() {
    if (started_.exchange(true)) return;
    for (int i = 0; i < kMobileSlotCount; ++i) {
        const int slot_num = i + 1;
        auto pipe = std::make_unique<PhoneSlotPipeline>();
        pipe->slot = slot_num;
        pipe->video.init(AV_CODEC_ID_HEVC); // Default H.265; auto-switches on P1 flags
        pipe->transport = std::make_unique<TransportReceiver>(
            slot_num,
            static_cast<uint16_t>(kBaseTcpPort + i),
            [this, slot_num](const p1_packet_header_t& hdr, const uint8_t* payload) {
                on_p1_packet(slot_num, hdr, payload);
            }
        );
        pipe->transport->start();
        slots_[i] = std::move(pipe);
    }
}

void PovHub::stop_all() {
    if (!started_.exchange(false)) return;
    for (auto& pipe : slots_) {
        if (pipe && pipe->transport) pipe->transport->stop();
        pipe.reset();
    }
}

void PovHub::set_signaling_url(const std::string& ws_url) {
    signaling_url_ = ws_url;
    // When built with libdatachannel, connect rtc::WebSocket to signaling_url_
    // and dispatch incoming `pov_cut`, `audio_update`, and WebRTC `offer`/`ice` messages.
}

void PovHub::cut_to_slot(int slot_num) {
    if (slot_num < 0 || slot_num > kMobileSlotCount) return;
    active_slot_.store(slot_num, std::memory_order_release);
    active_seq_.fetch_add(1, std::memory_order_acq_rel);
}

PhoneSlotPipeline* PovHub::slot(int slot_num) {
    if (slot_num < 1 || slot_num > kMobileSlotCount) return nullptr;
    return slots_[slot_num - 1].get();
}

DecodedGpuFrame PovHub::active_frame_gfx() {
    const int s = active_slot_.load(std::memory_order_acquire);
    auto* pipe = slot(s);
    if (!pipe) return {};
    return pipe->video.latest_frame_gfx();
}

void PovHub::on_p1_packet(int slot_num, const p1_packet_header_t& hdr, const uint8_t* payload) {
    auto* pipe = slot(slot_num);
    if (!pipe) return;

    switch (hdr.stream_type) {
        case P1_STREAM_VIDEO: {
            AVCodecID target = AV_CODEC_ID_H264;
            if (hdr.flags & P1_FLAG_CODEC_AV1) target = AV_CODEC_ID_AV1;
            else if (hdr.flags & P1_FLAG_CODEC_H265) target = AV_CODEC_ID_HEVC;

            if (pipe->video.current_codec() != target) {
                pipe->video.init(target);
            }
            pipe->video.decode_packet(payload, hdr.payload_len, hdr.pts_us, (hdr.flags & P1_FLAG_KEYFRAME) != 0);
            break;
        }
        case P1_STREAM_GAME_AUDIO: {
            if (auto* src = pipe->video_source.load(std::memory_order_acquire)) {
                pipe->game_audio.decode_and_push(src, payload, hdr.payload_len, hdr.pts_us);
            }
            break;
        }
        case P1_STREAM_MIC_AUDIO: {
            if (auto* mic = pipe->mic_source.load(std::memory_order_acquire)) {
                pipe->mic_audio.decode_and_push(mic, payload, hdr.payload_len, hdr.pts_us);
            }
            break;
        }
        default:
            break;
    }
}

} // namespace igloohub
