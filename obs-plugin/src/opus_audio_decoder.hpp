#pragma once

#include <atomic>
#include <cstdint>
#include <vector>
#include <opus/opus.h>

extern "C" {
#include <obs-module.h>
}

namespace igloohub {

/**
 * Low-latency 48 kHz Opus decoder that pushes PCM directly into an OBS audio source.
 * Each phone slot instantiates two independent decoders:
 *   1. Game Audio (P1_STREAM_GAME_AUDIO, stereo)
 *   2. Mic Audio  (P1_STREAM_MIC_AUDIO, stereo/mono)
 */
class OpusAudioTrack {
public:
    static constexpr int kSampleRate = 48000;
    static constexpr int kChannels = 2;
    static constexpr int kMaxFrameSamples = 960 * 2; // up to 40 ms @ 48 kHz

    OpusAudioTrack() {
        int err = 0;
        decoder_ = opus_decoder_create(kSampleRate, kChannels, &err);
        pcm_.resize(kMaxFrameSamples * kChannels);
    }

    ~OpusAudioTrack() {
        if (decoder_) opus_decoder_destroy(decoder_);
    }

    void set_mix(int gain_pct, bool muted) {
        gain_.store(static_cast<float>(gain_pct) / 100.0f, std::memory_order_relaxed);
        muted_.store(muted, std::memory_order_relaxed);
    }

    void decode_and_push(obs_source_t* target_source, const uint8_t* opus_data, size_t len, uint64_t pts_us) {
        if (!decoder_ || !target_source || !opus_data || len == 0) return;

        const int samples = opus_decode_float(
            decoder_,
            opus_data,
            static_cast<opus_int32>(len),
            pcm_.data(),
            kMaxFrameSamples,
            0
        );
        if (samples <= 0) return;

        const float g = muted_.load(std::memory_order_relaxed) ? 0.0f : gain_.load(std::memory_order_relaxed);
        if (g != 1.0f) {
            const size_t total = static_cast<size_t>(samples) * kChannels;
            for (size_t i = 0; i < total; ++i) pcm_[i] *= g;
        }

        obs_source_audio audio{};
        audio.data[0] = reinterpret_cast<uint8_t*>(pcm_.data());
        audio.frames = static_cast<uint32_t>(samples);
        audio.speakers = SPEAKERS_STEREO;
        audio.format = AUDIO_FORMAT_FLOAT;
        audio.samples_per_sec = kSampleRate;
        audio.timestamp = pts_us * 1000ULL; // us -> ns
        obs_source_output_audio(target_source, &audio);
    }

private:
    OpusDecoder* decoder_ = nullptr;
    std::vector<float> pcm_;
    std::atomic<float> gain_{1.0f};
    std::atomic<bool> muted_{false};
};

} // namespace igloohub
