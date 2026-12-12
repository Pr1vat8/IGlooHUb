#include "audio_engine.hpp"
#include <chrono>

namespace igloohub::android {

bool MicAudioEngine::start() {
    if (running_.exchange(true)) return true;

    oboe::AudioStreamBuilder builder;
    builder.setDirection(oboe::Direction::Input)
        ->setPerformanceMode(oboe::PerformanceMode::LowLatency)
        ->setSharingMode(oboe::SharingMode::Exclusive)
        ->setFormat(oboe::AudioFormat::I16)
        ->setSampleRate(48000)
        ->setChannelCount(oboe::ChannelCount::Stereo)
        ->setInputPreset(oboe::InputPreset::VoiceCommunication)
        ->setDataCallback(this);

    const auto result = builder.openStream(stream_);
    if (result != oboe::Result::OK || !stream_) {
        running_.store(false);
        return false;
    }

    if (stream_->requestStart() != oboe::Result::OK) {
        stream_->close();
        stream_.reset();
        running_.store(false);
        return false;
    }
    return true;
}

void MicAudioEngine::stop() {
    if (!running_.exchange(false)) return;
    if (stream_) {
        stream_->requestStop();
        stream_->close();
        stream_.reset();
    }
}

oboe::DataCallbackResult MicAudioEngine::onAudioReady(
    oboe::AudioStream*,
    void* audioData,
    int32_t numFrames
) {
    if (!running_.load(std::memory_order_relaxed) || !transport_ || !audioData || numFrames <= 0) {
        return oboe::DataCallbackResult::Continue;
    }
    const auto now_us = static_cast<uint64_t>(
        std::chrono::duration_cast<std::chrono::microseconds>(
            std::chrono::steady_clock::now().time_since_epoch()
        ).count()
    );
    const size_t bytes = static_cast<size_t>(numFrames) * 2 * sizeof(int16_t);
    transport_->enqueue(
        P1_STREAM_MIC_AUDIO,
        0, // 48 kHz stereo 16-bit PCM
        now_us,
        static_cast<const uint8_t*>(audioData),
        bytes
    );
    return oboe::DataCallbackResult::Continue;
}

} // namespace igloohub::android
