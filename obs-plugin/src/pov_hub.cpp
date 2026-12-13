#ifdef _WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
#else
#include <arpa/inet.h>
#include <sys/socket.h>
#include <unistd.h>
#endif

#include "pov_hub.hpp"
#include <chrono>
#include <cstdlib>
#include <cstring>

#ifdef IGLOOHUB_HAS_LIBDATACHANNEL
#include <rtc/rtc.hpp>
#endif

namespace igloohub {

namespace {
// Minimal dependency-free JSON field extractors for signaling control messages
std::string json_get_string(const std::string& json, const char* key) {
    const std::string needle = std::string("\"") + key + "\"";
    const auto pos = json.find(needle);
    if (pos == std::string::npos) return {};
    const auto colon = json.find(':', pos + needle.size());
    if (colon == std::string::npos) return {};
    const auto q1 = json.find('"', colon + 1);
    if (q1 == std::string::npos) return {};
    std::string out;
    for (size_t i = q1 + 1; i < json.size(); ++i) {
        if (json[i] == '\\' && i + 1 < json.size()) {
            out.push_back(json[++i]);
        } else if (json[i] == '"') {
            break;
        } else {
            out.push_back(json[i]);
        }
    }
    return out;
}

int json_get_int(const std::string& json, const char* key, int fallback = 0) {
    const std::string needle = std::string("\"") + key + "\"";
    const auto pos = json.find(needle);
    if (pos == std::string::npos) return fallback;
    const auto colon = json.find(':', pos + needle.size());
    if (colon == std::string::npos) return fallback;
    return std::atoi(json.c_str() + colon + 1);
}

bool json_get_bool(const std::string& json, const char* key, bool fallback = false) {
    const std::string needle = std::string("\"") + key + "\"";
    const auto pos = json.find(needle);
    if (pos == std::string::npos) return fallback;
    const auto colon = json.find(':', pos + needle.size());
    if (colon == std::string::npos) return fallback;
    const auto rest = json.substr(colon + 1, 12);
    if (rest.find("true") != std::string::npos) return true;
    if (rest.find("false") != std::string::npos) return false;
    return fallback;
}
} // namespace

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
        pipe->video.set_frame_callback([this, slot_num](const obs_source_frame& frame) {
            if (auto* p = slot(slot_num)) {
                if (auto* slot_src = p->video_source.load(std::memory_order_acquire)) {
                    obs_source_output_video(slot_src, &frame);
                }
            }
            if (active_slot_.load(std::memory_order_acquire) == slot_num) {
                if (auto* sw = switcher_source_.load(std::memory_order_acquire)) {
                    obs_source_output_video(sw, &frame);
                }
            }
        });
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
    discovery_thread_ = std::thread(&PovHub::discovery_loop, this);
}

void PovHub::stop_all() {
    if (!started_.exchange(false)) return;
    if (discovery_thread_.joinable()) discovery_thread_.join();
#ifdef IGLOOHUB_HAS_LIBDATACHANNEL
    if (signal_ws_) {
        signal_ws_->close();
        signal_ws_.reset();
    }
    for (auto& pc : peer_connections_) pc.reset();
#endif
    for (auto& pipe : slots_) {
        if (pipe && pipe->transport) pipe->transport->stop();
        pipe.reset();
    }
}

void PovHub::set_signaling_url(const std::string& ws_url) {
    if (ws_url == signaling_url_) return;
    signaling_url_ = ws_url;
#ifdef IGLOOHUB_HAS_LIBDATACHANNEL
    if (signal_ws_) {
        signal_ws_->close();
        signal_ws_.reset();
    }
    if (signaling_url_.empty()) return;

    signal_ws_ = std::make_shared<rtc::WebSocket>();
    signal_ws_->onMessage([this](auto data) {
        if (!std::holds_alternative<std::string>(data)) return;
        const auto& msg = std::get<std::string>(data);
        const std::string type = json_get_string(msg, "type");

        if (type == "pov_cut") {
            cut_to_slot(json_get_int(msg, "slot", 0));
        } else if (type == "audio_update") {
            const int s = json_get_int(msg, "slot", 0);
            if (auto* pipe = slot(s)) {
                pipe->game_audio.set_mix(json_get_int(msg, "gameAudioGain", 100), json_get_bool(msg, "gameAudioMuted", false));
                pipe->mic_audio.set_mix(json_get_int(msg, "micAudioGain", 100), json_get_bool(msg, "micAudioMuted", false));
            }
        } else if (type == "offer") {
            const int s = json_get_int(msg, "slot", 0);
            const std::string sdp = json_get_string(msg, "sdp");
            if (s < 1 || s > kMobileSlotCount || sdp.empty()) return;

            rtc::Configuration cfg;
            cfg.iceServers.emplace_back("stun:stun.l.google.com:19302");
            auto pc = std::make_shared<rtc::PeerConnection>(cfg);
            pc->onDataChannel([this, s](std::shared_ptr<rtc::DataChannel> dc) {
                dc->onMessage([this, s](auto payload) {
                    if (auto* bin = std::get_if<rtc::binary>(&payload)) {
                        if (auto* pipe = slot(s); pipe && pipe->transport) {
                            pipe->transport->on_datachannel_bytes(
                                reinterpret_cast<const uint8_t*>(bin->data()),
                                bin->size()
                            );
                        }
                    }
                });
            });
            pc->onLocalDescription([this, s](rtc::Description desc) {
                if (signal_ws_ && signal_ws_->isOpen()) {
                    const std::string answer = "{\"type\":\"answer\",\"slot\":" + std::to_string(s) +
                        ",\"sdp\":\"" + std::string(desc) + "\"}";
                    signal_ws_->send(answer);
                }
            });
            pc->onLocalCandidate([this, s](rtc::Candidate cand) {
                if (signal_ws_ && signal_ws_->isOpen()) {
                    const std::string ice = "{\"type\":\"ice\",\"slot\":" + std::to_string(s) +
                        ",\"candidate\":\"" + std::string(cand) + "\"}";
                    signal_ws_->send(ice);
                }
            });
            pc->setRemoteDescription(rtc::Description(sdp, rtc::Description::Type::Offer));
            peer_connections_[s - 1] = std::move(pc);
        } else if (type == "ice") {
            const int s = json_get_int(msg, "slot", 0);
            const std::string cand = json_get_string(msg, "candidate");
            if (s >= 1 && s <= kMobileSlotCount && peer_connections_[s - 1] && !cand.empty()) {
                peer_connections_[s - 1]->addRemoteCandidate(rtc::Candidate(cand));
            }
        }
    });
    signal_ws_->open(signaling_url_);
#endif
}

void PovHub::set_switcher_source(obs_source_t* source) {
    switcher_source_.store(source, std::memory_order_release);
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
            const bool is_key = (hdr.flags & P1_FLAG_KEYFRAME) != 0;
            const bool ok = pipe->video.decode_packet(payload, hdr.payload_len, hdr.pts_us, is_key);
            if (!ok && !is_key && pipe->transport) {
                const uint64_t now_ms = static_cast<uint64_t>(
                    std::chrono::duration_cast<std::chrono::milliseconds>(
                        std::chrono::steady_clock::now().time_since_epoch()
                    ).count()
                );
                uint64_t prev = pipe->last_idr_req_ms.load(std::memory_order_relaxed);
                if (now_ms - prev > 1500 && pipe->last_idr_req_ms.compare_exchange_strong(prev, now_ms)) {
                    pipe->transport->request_idr();
                }
            }
            break;
        }
        case P1_STREAM_GAME_AUDIO: {
            const bool is_opus = (hdr.flags & P1_FLAG_AUDIO_OPUS) != 0;
            if (auto* src = pipe->video_source.load(std::memory_order_acquire)) {
                pipe->game_audio.decode_and_push(src, payload, hdr.payload_len, hdr.pts_us, is_opus);
            }
            if (active_slot_.load(std::memory_order_acquire) == slot_num) {
                if (auto* sw = switcher_source_.load(std::memory_order_acquire)) {
                    pipe->game_audio.decode_and_push(sw, payload, hdr.payload_len, hdr.pts_us, is_opus);
                }
            }
            break;
        }
        case P1_STREAM_MIC_AUDIO: {
            if (auto* mic = pipe->mic_source.load(std::memory_order_acquire)) {
                pipe->mic_audio.decode_and_push(mic, payload, hdr.payload_len, hdr.pts_us, (hdr.flags & P1_FLAG_AUDIO_OPUS) != 0);
            }
            break;
        }
        default:
            break;
    }
}

void PovHub::discovery_loop() {
#ifdef _WIN32
    SOCKET sock = ::socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    if (sock == INVALID_SOCKET) return;
    DWORD timeout_ms = 500;
    setsockopt(sock, SOL_SOCKET, SO_RCVTIMEO, reinterpret_cast<const char*>(&timeout_ms), sizeof(timeout_ms));
#else
    int sock = ::socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP);
    if (sock < 0) return;
    timeval tv{0, 500000};
    setsockopt(sock, SOL_SOCKET, SO_RCVTIMEO, &tv, sizeof(tv));
#endif

    int reuse = 1;
    setsockopt(sock, SOL_SOCKET, SO_REUSEADDR, reinterpret_cast<const char*>(&reuse), sizeof(reuse));
    int bcast = 1;
    setsockopt(sock, SOL_SOCKET, SO_BROADCAST, reinterpret_cast<const char*>(&bcast), sizeof(bcast));

    sockaddr_in bind_addr{};
    bind_addr.sin_family = AF_INET;
    bind_addr.sin_addr.s_addr = INADDR_ANY;
    bind_addr.sin_port = htons(kDiscoveryUdpPort);
    if (::bind(sock, reinterpret_cast<sockaddr*>(&bind_addr), sizeof(bind_addr)) != 0) {
#ifdef _WIN32
        closesocket(sock);
#else
        close(sock);
#endif
        return;
    }

    char host_buf[128] = "OBS-PC";
    ::gethostname(host_buf, sizeof(host_buf) - 1);
    host_buf[sizeof(host_buf) - 1] = '\0';
    const std::string reply = std::string("IGLOOHUB_OBS|") + host_buf + "|" +
        std::to_string(kBaseTcpPort) + "|" + std::to_string(kMobileSlotCount);

    char rx[256]{};
    while (started_.load(std::memory_order_relaxed)) {
        sockaddr_in from{};
        socklen_t from_len = sizeof(from);
        const int n = ::recvfrom(sock, rx, sizeof(rx) - 1, 0, reinterpret_cast<sockaddr*>(&from), &from_len);
        if (n <= 0) continue;
        rx[n] = '\0';
        if (std::strncmp(rx, "IGLOOHUB_DISCOVER", 17) == 0) {
            ::sendto(sock, reply.c_str(), static_cast<int>(reply.size()), 0,
                     reinterpret_cast<const sockaddr*>(&from), from_len);
        }
    }

#ifdef _WIN32
    closesocket(sock);
#else
    close(sock);
#endif
}

} // namespace igloohub
