#include "transport_receiver.hpp"
#include <array>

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
    if (accept_thread_.joinable()) accept_thread_.join();
}

void TransportReceiver::on_datachannel_bytes(const uint8_t* data, size_t len) {
    connected_.store(true, std::memory_order_relaxed);
    demuxer_.feed(data, len);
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

        demuxer_.reset();
        connected_.store(true, std::memory_order_relaxed);

        while (running_.load(std::memory_order_relaxed)) {
            const int n = ::recv(client, reinterpret_cast<char*>(rx.data()), static_cast<int>(rx.size()), 0);
            if (n <= 0) break;
            demuxer_.feed(rx.data(), static_cast<size_t>(n));
        }

        connected_.store(false, std::memory_order_relaxed);
        close_sock(client);
    }

    close_sock(server);
}

} // namespace igloohub
