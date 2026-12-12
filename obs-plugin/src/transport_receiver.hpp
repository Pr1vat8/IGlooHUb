#pragma once

#include <atomic>
#include <cstdint>
#include <functional>
#include <memory>
#include <thread>
#include "p1_demuxer.hpp"

namespace igloohub {

/**
 * Per-slot P1 transport receiver supporting:
 *   1. Wired USB TCP (127.0.0.1:19000+slot via `adb reverse`)
 *   2. 5GHz LAN TCP
 *   3. Remote WAN P2P WebRTC DataChannel (when built with libdatachannel)
 * Seamless failover: preserves the decoder and last GPU frame when switching transports.
 */
class TransportReceiver {
public:
    using PacketHandler = P1Demuxer::PacketCallback;

    TransportReceiver(int slot, uint16_t tcp_port, PacketHandler handler);
    ~TransportReceiver();

    void start();
    void stop();

    /** Feeds raw P1 bytes received over a WebRTC DataChannel directly into the shared demuxer. */
    void on_datachannel_bytes(const uint8_t* data, size_t len);

    bool is_connected() const { return connected_.load(std::memory_order_relaxed); }

private:
    void tcp_accept_loop();

    int slot_;
    uint16_t tcp_port_;
    P1Demuxer demuxer_;
    std::atomic<bool> running_{false};
    std::atomic<bool> connected_{false};
    std::thread accept_thread_;
};

} // namespace igloohub
