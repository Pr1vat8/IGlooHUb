#pragma once

#include <atomic>
#include <cstdint>
#include <memory>
#include <oboe/Oboe.h>
#include "p1_transport.hpp"

namespace igloohub::android {

/**
 * Low-latency C++20 Oboe / AAudio microphone capture stream (48 kHz stereo/mono, 10-20 ms).
 * Pushes PCM/Opus frames directly into P1Transport on P1_STREAM_MIC_AUDIO without touching Kotlin heap.
 */
class MicAudioEngine : public oboe::AudioStreamDataCallback {
public:
    explicit MicAudioEngine(P1Transport* transport) : transport_(transport) {}
    ~MicAudioEngine() override { stop(); }

    bool start();
    void stop();

    oboe::DataCallbackResult onAudioReady(
        oboe::AudioStream* stream,
        void* audioData,
        int32_t numFrames
    ) override;

private:
    P1Transport* transport_ = nullptr;
    std::shared_ptr<oboe::AudioStream> stream_;
    std::atomic<bool> running_{false};
};

} // namespace igloohub::android
