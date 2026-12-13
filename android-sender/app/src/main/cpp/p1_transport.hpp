#pragma once

#include <atomic>
#include <condition_variable>
#include <cstdint>
#include <deque>
#include <mutex>
#include <string>
#include <thread>
#include <vector>
#include "protocol.h"

namespace igloohub::android {

/**
 * High-priority C++20 P1 packetizer & transport failover engine.
 * - Zero Kotlin/Java heap copies: reads directly from JNI GetDirectBufferAddress().
 * - Failover priority:
 *     1. Wired USB TCP (127.0.0.1:19000 + slot via `adb reverse`)
 *     2. 5GHz LAN TCP  (lanHost:19000 + slot)
 *     3. WAN P2P WebRTC DataChannel (handled via IglooHub signaling when LAN/USB unavailable)
 * - Never tears down MediaProjection during transport reconnects.
 */
class P1Transport {
public:
    P1Transport() = default;
    ~P1Transport();

    void start(int slot, const std::string& lan_host, uint16_t port, bool prefer_lan = false);
    void stop();

    /** Enqueues a P1 packet from direct native memory (video NAL, Opus frame, or telemetry JSON). */
    void enqueue(uint8_t stream_type, uint8_t flags, uint64_t pts_us, const uint8_t* data, size_t len);

    /** Returns true once whenever OBS requests an immediate IDR keyframe or a new link connects. */
    bool consume_idr_request() { return idr_requested_.exchange(false, std::memory_order_acq_rel); }

    p1_transport_t active_transport() const { return active_transport_.load(std::memory_order_relaxed); }

private:
    struct QueuedPacket {
        std::vector<uint8_t> bytes;
        bool is_keyframe = false;
        uint8_t stream_type = 0;
    };

    void sender_loop();
    void poll_control_rx(int fd);
    int connect_tcp(const std::string& host, uint16_t port, int timeout_ms);
    bool send_all(int fd, const uint8_t* data, size_t len);

    int slot_ = 1;
    std::string lan_host_;
    uint16_t port_ = 19001;
    bool prefer_lan_ = false;

    std::atomic<bool> running_{false};
    std::atomic<bool> idr_requested_{false};
    std::atomic<p1_transport_t> active_transport_{P1_TRANSPORT_OFFLINE};
    std::thread worker_;

    std::mutex queue_mutex_;
    std::condition_variable queue_cv_;
    std::deque<QueuedPacket> queue_;
    static constexpr size_t kMaxQueuedPackets = 90; // ~1.5s @ 60fps cap to prevent RAM/latency bloat
};

} // namespace igloohub::android
