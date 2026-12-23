#pragma once

#include <atomic>
#include <cstdint>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include <obs-module.h>

namespace igloo_srt {

enum class SrtMode : int {
    Listener = 0,
    Caller = 1
};

enum class DecodeBackend : int {
    Auto = 0,
    Dxva2 = 1,
    D3d11va = 2,
    Software = 3
};

struct SrtReceiverConfig {
    SrtMode mode = SrtMode::Listener;
    std::string host = "0.0.0.0";
    int port = 9000;
    int latency_ms = 60;
    int smooth_buffer_ms = 60;
    std::string stream_id;
    std::string passphrase;
    DecodeBackend decode_backend = DecodeBackend::Auto;
    bool hw_decode = true;
    bool enable_audio = true;
    bool hold_last_frame = false;
    bool drop_corrupt_frames = true;
};

class SrtReceiver {
public:
    explicit SrtReceiver(obs_source_t* source);
    ~SrtReceiver();

    SrtReceiver(const SrtReceiver&) = delete;
    SrtReceiver& operator=(const SrtReceiver&) = delete;

    void start(const SrtReceiverConfig& cfg);
    void stop();
    void restart();

    bool is_connected() const { return connected_.load(std::memory_order_relaxed); }

    static std::string sanitize_host(const std::string& raw);

private:
    void worker_loop();
    bool run_session(const SrtReceiverConfig& cfg, bool* had_bind_error);
    std::string build_srt_url(const SrtReceiverConfig& cfg) const;

    static int interrupt_cb(void* opaque);

    obs_source_t* source_ = nullptr;

    mutable std::mutex cfg_mutex_;
    SrtReceiverConfig config_{};

    std::atomic<bool> running_{false};
    std::atomic<bool> restart_requested_{false};
    std::atomic<bool> connected_{false};
    std::thread worker_;
};

} // namespace igloo_srt
