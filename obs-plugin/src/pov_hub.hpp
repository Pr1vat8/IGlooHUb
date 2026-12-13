#pragma once

#include <array>
#include <atomic>
#include <cstdint>
#include <memory>
#include <string>
#include <thread>
#include "hw_video_decoder.hpp"
#include "opus_audio_decoder.hpp"
#include "transport_receiver.hpp"

#ifdef IGLOOHUB_HAS_LIBDATACHANNEL
namespace rtc {
class WebSocket;
class PeerConnection;
}
#endif

namespace igloohub {

static constexpr int kMobileSlotCount = 8;
static constexpr uint16_t kBaseTcpPort = 19001;     // Slots 1..8 -> TCP 19001..19008
static constexpr uint16_t kDiscoveryUdpPort = 19000; // 5GHz LAN auto-discovery beacon

struct PhoneSlotPipeline {
    int slot = 0;
    HwVideoDecoder video;
    OpusAudioTrack game_audio;
    OpusAudioTrack mic_audio;
    std::unique_ptr<TransportReceiver> transport;
    std::atomic<uint64_t> last_idr_req_ms{0};

    // Optional OBS sources bound to this slot (set on registration)
    std::atomic<obs_source_t*> video_source{nullptr};
    std::atomic<obs_source_t*> mic_source{nullptr};
};

/**
 * Singleton 8-slot Mobile POV Hub inside OBS.
 * - Manages all 8 phone decoders & transport receivers.
 * - Connects to IglooHub Cloud `/api/mobile/signal?role=obs&key=<mobileKey>`.
 * - Exposes atomic `active_slot_` for 0 ms cut latency in the Mobile POV Switcher source.
 */
class PovHub {
public:
    static PovHub& instance();

    void start_all();
    void stop_all();

    void set_signaling_url(const std::string& ws_url);
    void set_switcher_source(obs_source_t* source);
    void cut_to_slot(int slot);
    int active_slot() const { return active_slot_.load(std::memory_order_acquire); }
    uint64_t active_seq() const { return active_seq_.load(std::memory_order_acquire); }

    PhoneSlotPipeline* slot(int slot_num);

private:
    PovHub() = default;
    void on_p1_packet(int slot_num, const p1_packet_header_t& hdr, const uint8_t* payload);
    void discovery_loop();

    std::array<std::unique_ptr<PhoneSlotPipeline>, kMobileSlotCount> slots_;
    std::atomic<obs_source_t*> switcher_source_{nullptr};
    std::atomic<int> active_slot_{1}; // Default Slot 1 for instant DouWan/ApowerMirror-style mirroring
    std::atomic<uint64_t> active_seq_{0};
    std::atomic<bool> started_{false};
    std::thread discovery_thread_;
    std::string signaling_url_;
#ifdef IGLOOHUB_HAS_LIBDATACHANNEL
    std::shared_ptr<rtc::WebSocket> signal_ws_;
    std::array<std::shared_ptr<rtc::PeerConnection>, kMobileSlotCount> peer_connections_;
#endif
};

} // namespace igloohub
