#pragma once

#include <atomic>
#include <cstdint>
#include <functional>
#include <memory>
#include <mutex>
#include <thread>
#include "p1_demuxer.hpp"

namespace igloohub {

/**
 * Per-slot P1 transport receiver supporting:
 *   1. Wired USB TCP (127.0.0.1:19000+slot via `adb reverse`)
 *   2. 5GHz LAN TCP (with 4 MB receive buffers & instant IDR control recovery)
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

    /** Sends a 16-byte P1 control packet ("IDR") back to the connected phone for instant recovery. */
    void request_idr();

    bool is_connected() const { return connected_.load(std::memory_order_relaxed); }

private:
    void tcp_accept_loop();

    int slot_;
    uint16_t tcp_port_;
    P1Demuxer demuxer_;
    std::atomic<bool> running_{false};
    std::atomic<bool> connected_{false};
    std::mutex client_mutex_;
    intptr_t active_client_ = -1;
    std::thread accept_thread_;
};

} // namespace igloohub
