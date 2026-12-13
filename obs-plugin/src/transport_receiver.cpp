#include "transport_receiver.hpp"
#include <array>
#include <cstring>

#ifdef _WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
using sock_t = SOCKET;
static constexpr sock_t kInvalidSock = INVALID_SOCKET;
static void close_sock(sock_t s) { if (s != INVALID_SOCKET) closesocket(s); }
#else
#include <arpa/inet.h>
#include <netinet/tcp.h>
#include <sys/socket.h>
#include <unistd.h>
using sock_t = int;
static constexpr sock_t kInvalidSock = -1;
static void close_sock(sock_t s) { if (s >= 0) close(s); }
#endif

namespace igloohub {

TransportReceiver::TransportReceiver(int slot, uint16_t tcp_port, PacketHandler handler)
    : slot_(slot), tcp_port_(tcp_port), demuxer_(std::move(handler)) {}

TransportReceiver::~TransportReceiver() {
    stop();
}

void TransportReceiver::start() {
    if (running_.exchange(true)) return;
    accept_thread_ = std::thread(&TransportReceiver::tcp_accept_loop, this);
}

void TransportReceiver::stop() {
    if (!running_.exchange(false)) return;
    {
        std::lock_guard<std::mutex> lock(client_mutex_);
        if (active_client_ != -1) {
            close_sock(static_cast<sock_t>(active_client_));
            active_client_ = -1;
        }
    }
    if (accept_thread_.joinable()) accept_thread_.join();
}

void TransportReceiver::on_datachannel_bytes(const uint8_t* data, size_t len) {
    connected_.store(true, std::memory_order_relaxed);
    demuxer_.feed(data, len);
}

void TransportReceiver::request_idr() {
    std::lock_guard<std::mutex> lock(client_mutex_);
    if (active_client_ == -1) return;
    static constexpr char kPayload[3] = { 'I', 'D', 'R' };
    uint8_t buf[P1_HEADER_SIZE + sizeof(kPayload)]{};
    p1_packet_header_t hdr{};
    hdr.magic = P1_MAGIC;
    hdr.stream_type = P1_STREAM_CONTROL;
    hdr.flags = P1_FLAG_KEYFRAME;
    hdr.pts_us = 0;
    hdr.payload_len = sizeof(kPayload);
    std::memcpy(buf, &hdr, P1_HEADER_SIZE);
    std::memcpy(buf + P1_HEADER_SIZE, kPayload, sizeof(kPayload));
    ::send(static_cast<sock_t>(active_client_), reinterpret_cast<const char*>(buf), static_cast<int>(sizeof(buf)), 0);
}

void TransportReceiver::tcp_accept_loop() {
    sock_t server = ::socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (server == kInvalidSock) return;

    int reuse = 1;
    setsockopt(server, SOL_SOCKET, SO_REUSEADDR, reinterpret_cast<const char*>(&reuse), sizeof(reuse));

    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = INADDR_ANY; // Accepts both USB localhost (adb reverse) and 5GHz LAN
    addr.sin_port = htons(tcp_port_);

    if (::bind(server, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) != 0 || ::listen(server, 2) != 0) {
        close_sock(server);
        return;
    }

    std::array<uint8_t, 65536> rx{};
    while (running_.load(std::memory_order_relaxed)) {
        sock_t client = ::accept(server, nullptr, nullptr);
        if (client == kInvalidSock) continue;

        int nodelay = 1;
        setsockopt(client, IPPROTO_TCP, TCP_NODELAY, reinterpret_cast<const char*>(&nodelay), sizeof(nodelay));
        int rcvbuf = 4 * 1024 * 1024; // 4 MB receive buffer for 80-120 Mbps 5GHz Mezzanine bursts
        setsockopt(client, SOL_SOCKET, SO_RCVBUF, reinterpret_cast<const char*>(&rcvbuf), sizeof(rcvbuf));

        {
            std::lock_guard<std::mutex> lock(client_mutex_);
            active_client_ = static_cast<intptr_t>(client);
        }

        demuxer_.reset();
        connected_.store(true, std::memory_order_relaxed);
        request_idr(); // Ask phone for an immediate keyframe on connect

        while (running_.load(std::memory_order_relaxed)) {
            const int n = ::recv(client, reinterpret_cast<char*>(rx.data()), static_cast<int>(rx.size()), 0);
            if (n <= 0) break;
            demuxer_.feed(rx.data(), static_cast<size_t>(n));
        }

        connected_.store(false, std::memory_order_relaxed);
        {
            std::lock_guard<std::mutex> lock(client_mutex_);
            if (active_client_ == static_cast<intptr_t>(client)) {
                active_client_ = -1;
            }
        }
        close_sock(client);
    }

    close_sock(server);
}

} // namespace igloohub
