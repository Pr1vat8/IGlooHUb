#pragma once

#include <cstdint>
#include <cstring>
#include <functional>
#include <vector>
#include "protocol.h"

namespace igloohub {

/**
 * Streaming byte-buffer demuxer for the unified 16-byte P1 multiplexed protocol.
 * Reassembles packets across arbitrary TCP / DataChannel chunk boundaries and
 * resynchronizes automatically if corrupt bytes appear.
 */
class P1Demuxer {
public:
    using PacketCallback = std::function<void(const p1_packet_header_t& hdr, const uint8_t* payload)>;

    explicit P1Demuxer(PacketCallback cb) : callback_(std::move(cb)) {
        buffer_.reserve(256 * 1024);
    }

    void reset() {
        buffer_.clear();
    }

    void feed(const uint8_t* data, size_t len) {
        if (!data || len == 0) return;
        buffer_.insert(buffer_.end(), data, data + len);

        size_t offset = 0;
        while (buffer_.size() - offset >= P1_HEADER_SIZE) {
            p1_packet_header_t hdr{};
            std::memcpy(&hdr, buffer_.data() + offset, P1_HEADER_SIZE);

            if (hdr.magic != P1_MAGIC || hdr.payload_len > P1_MAX_PAYLOAD_BYTES) {
                // Scan forward 1 byte to resync on 0x5031 ('P','1')
                ++offset;
                continue;
            }

            const size_t total = P1_HEADER_SIZE + static_cast<size_t>(hdr.payload_len);
            if (buffer_.size() - offset < total) {
                break; // Wait for remaining payload bytes
            }

            if (callback_) {
                callback_(hdr, buffer_.data() + offset + P1_HEADER_SIZE);
            }
            offset += total;
        }

        if (offset > 0) {
            buffer_.erase(buffer_.begin(), buffer_.begin() + static_cast<std::ptrdiff_t>(offset));
        }
    }

private:
    PacketCallback callback_;
    std::vector<uint8_t> buffer_;
};

} // namespace igloohub
