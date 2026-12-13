#include "p1_transport.hpp"

#include <arpa/inet.h>
#include <cerrno>
#include <chrono>
#include <cstring>
#include <fcntl.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <sys/socket.h>
#include <unistd.h>

namespace igloohub::android {

P1Transport::~P1Transport() {
    stop();
}

void P1Transport::start(int slot, const std::string& lan_host, uint16_t port, bool prefer_lan) {
    stop();
    slot_ = slot;
    lan_host_ = lan_host;
    port_ = port;
    prefer_lan_ = prefer_lan;
    idr_requested_.store(false, std::memory_order_relaxed);
    running_.store(true, std::memory_order_release);
    worker_ = std::thread(&P1Transport::sender_loop, this);
}

void P1Transport::stop() {
    if (!running_.exchange(false, std::memory_order_acq_rel)) return;
    queue_cv_.notify_all();
    if (worker_.joinable()) worker_.join();
    active_transport_.store(P1_TRANSPORT_OFFLINE, std::memory_order_relaxed);
    std::lock_guard<std::mutex> lock(queue_mutex_);
    queue_.clear();
}

void P1Transport::enqueue(uint8_t stream_type, uint8_t flags, uint64_t pts_us, const uint8_t* data, size_t len) {
    if (!running_.load(std::memory_order_relaxed) || !data || len == 0 || len > P1_MAX_PAYLOAD_BYTES) return;

    p1_packet_header_t hdr{};
    hdr.magic = P1_MAGIC;
    hdr.stream_type = stream_type;
    hdr.flags = flags;
    hdr.pts_us = pts_us;
    hdr.payload_len = static_cast<uint32_t>(len);

    QueuedPacket pkt;
    pkt.stream_type = stream_type;
    pkt.is_keyframe = (flags & P1_FLAG_KEYFRAME) != 0;
    pkt.bytes.resize(P1_HEADER_SIZE + len);
    std::memcpy(pkt.bytes.data(), &hdr, P1_HEADER_SIZE);
    std::memcpy(pkt.bytes.data() + P1_HEADER_SIZE, data, len);

    {
        std::lock_guard<std::mutex> lock(queue_mutex_);
        // If congested, drop oldest non-keyframe video packet to preserve ultra-low latency
        if (queue_.size() >= kMaxQueuedPackets) {
            for (auto it = queue_.begin(); it != queue_.end(); ++it) {
                if (it->stream_type == P1_STREAM_VIDEO && !it->is_keyframe) {
                    queue_.erase(it);
                    break;
                }
            }
            if (queue_.size() >= kMaxQueuedPackets) queue_.pop_front();
        }
        queue_.push_back(std::move(pkt));
    }
    queue_cv_.notify_one();
}

int P1Transport::connect_tcp(const std::string& host, uint16_t port, int timeout_ms) {
    if (host.empty()) return -1;
    int fd = ::socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (fd < 0) return -1;

    int flags = fcntl(fd, F_GETFL, 0);
    fcntl(fd, F_SETFL, flags | O_NONBLOCK);

    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(port);
    if (inet_pton(AF_INET, host.c_str(), &addr.sin_addr) != 1) {
        ::close(fd);
        return -1;
    }

    int rc = ::connect(fd, reinterpret_cast<sockaddr*>(&addr), sizeof(addr));
    if (rc != 0 && errno != EINPROGRESS) {
        ::close(fd);
        return -1;
    }

    if (rc != 0) {
        pollfd pfd{ fd, POLLOUT, 0 };
        if (::poll(&pfd, 1, timeout_ms) <= 0) {
            ::close(fd);
            return -1;
        }
        int err = 0;
        socklen_t err_len = sizeof(err);
        if (getsockopt(fd, SOL_SOCKET, SO_ERROR, &err, &err_len) != 0 || err != 0) {
            ::close(fd);
            return -1;
        }
    }

    // Restore blocking mode + TCP_NODELAY + 4 MB send buffer + DSCP EF QoS for 5GHz Mezzanine video
    fcntl(fd, F_SETFL, flags);
    int nodelay = 1;
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &nodelay, sizeof(nodelay));
    int sndbuf = 4 * 1024 * 1024;
    setsockopt(fd, SOL_SOCKET, SO_SNDBUF, &sndbuf, sizeof(sndbuf));
    int tos = 0xB8; // DSCP EF (Expedited Forwarding) for Wi-Fi WMM Video/Voice priority
    setsockopt(fd, IPPROTO_IP, IP_TOS, &tos, sizeof(tos));
    return fd;
}

void P1Transport::poll_control_rx(int fd) {
    uint8_t ctrl[64];
    const ssize_t n = ::recv(fd, ctrl, sizeof(ctrl), MSG_DONTWAIT);
    if (n >= static_cast<ssize_t>(P1_HEADER_SIZE)) {
        p1_packet_header_t hdr{};
        std::memcpy(&hdr, ctrl, P1_HEADER_SIZE);
        if (hdr.magic == P1_MAGIC && hdr.stream_type == P1_STREAM_CONTROL) {
            idr_requested_.store(true, std::memory_order_release);
        }
    }
}

bool P1Transport::send_all(int fd, const uint8_t* data, size_t len) {
    size_t sent = 0;
    while (sent < len && running_.load(std::memory_order_relaxed)) {
        const ssize_t n = ::send(fd, data + sent, len - sent, MSG_NOSIGNAL);
        if (n <= 0) return false;
        sent += static_cast<size_t>(n);
    }
    return sent == len;
}

void P1Transport::sender_loop() {
    int fd = -1;
    while (running_.load(std::memory_order_relaxed)) {
        if (fd < 0) {
            if (prefer_lan_ && !lan_host_.empty()) {
                // 5GHz LAN priority, with seamless USB failover
                fd = connect_tcp(lan_host_, port_, 500);
                if (fd >= 0) {
                    active_transport_.store(P1_TRANSPORT_LAN, std::memory_order_relaxed);
                } else {
                    fd = connect_tcp("127.0.0.1", port_, 200);
                    if (fd >= 0) active_transport_.store(P1_TRANSPORT_USB, std::memory_order_relaxed);
                }
            } else {
                // 1. Try Wired USB localhost (adb reverse tcp:19001..19008)
                fd = connect_tcp("127.0.0.1", port_, 200);
                if (fd >= 0) {
                    active_transport_.store(P1_TRANSPORT_USB, std::memory_order_relaxed);
                } else if (!lan_host_.empty()) {
                    // 2. Seamless failover to 5GHz LAN TCP
                    fd = connect_tcp(lan_host_, port_, 500);
                    if (fd >= 0) active_transport_.store(P1_TRANSPORT_LAN, std::memory_order_relaxed);
                }
            }
            if (fd < 0) {
                active_transport_.store(P1_TRANSPORT_OFFLINE, std::memory_order_relaxed);
                std::this_thread::sleep_for(std::chrono::milliseconds(400));
                continue;
            }
            // Request an immediate IDR keyframe whenever a link connects or fails over
            idr_requested_.store(true, std::memory_order_release);
        }

        poll_control_rx(fd);

        QueuedPacket pkt;
        {
            std::unique_lock<std::mutex> lock(queue_mutex_);
            queue_cv_.wait_for(lock, std::chrono::milliseconds(100), [this] {
                return !queue_.empty() || !running_.load(std::memory_order_relaxed);
            });
            if (!running_.load(std::memory_order_relaxed)) break;
            if (queue_.empty()) continue;
            pkt = std::move(queue_.front());
            queue_.pop_front();
        }

        if (!send_all(fd, pkt.bytes.data(), pkt.bytes.size())) {
            ::close(fd);
            fd = -1;
            active_transport_.store(P1_TRANSPORT_OFFLINE, std::memory_order_relaxed);
        }
    }

    if (fd >= 0) ::close(fd);
}

} // namespace igloohub::android
