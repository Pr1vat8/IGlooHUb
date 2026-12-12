#pragma once

#include <atomic>
#include <cstdint>
#include <vector>

#ifdef IGLOOHUB_HAS_OPUS
#include <opus/opus.h>
#endif

extern "C" {
#include <obs-module.h>
}

namespace igloohub {

/**
 * Low-latency 48 kHz audio track decoder pushing directly into an OBS audio source.
 * Supports both:
 *   - Opus frames (when P1_FLAG_AUDIO_OPUS is set and built with libopus)
 *   - Raw 48 kHz stereo 16-bit PCM frames (when P1_FLAG_AUDIO_OPUS is 0)
 */
class OpusAudioTrack {
public:
    static constexpr int kSampleRate = 48000;
    static constexpr int kChannels = 2;
    static constexpr int kMaxFrameSamples = 960 * 2;

    OpusAudioTrack() {
#ifdef IGLOOHUB_HAS_OPUS
        int err = 0;
        decoder_ = opus_decoder_create(kSampleRate, kChannels, &err);
#endif
        pcm_float_.resize(kMaxFrameSamples * kChannels);
    }

    ~OpusAudioTrack() {
#ifdef IGLOOHUB_HAS_OPUS
        if (decoder_) opus_decoder_destroy(decoder_);
#endif
    }

    void set_mix(int gain_pct, bool muted) {
        gain_.store(static_cast<float>(gain_pct) / 100.0f, std::memory_order_relaxed);
        muted_.store(muted, std::memory_order_relaxed);
    }

    void decode_and_push(obs_source_t* target_source, const uint8_t* data, size_t len, uint64_t pts_us, bool is_opus) {
        if (!target_source || !data || len == 0) return;
        const float g = muted_.load(std::memory_order_relaxed) ? 0.0f : gain_.load(std::memory_order_relaxed);

        if (is_opus) {
#ifdef IGLOOHUB_HAS_OPUS
            if (!decoder_) return;
            const int samples = opus_decode_float(
                decoder_, data, static_cast<opus_int32>(len),
                pcm_float_.data(), kMaxFrameSamples, 0
            );
            if (samples <= 0) return;
            if (g != 1.0f) {
                const size_t total = static_cast<size_t>(samples) * kChannels;
                for (size_t i = 0; i < total; ++i) pcm_float_[i] *= g;
            }
            obs_source_audio audio{};
            audio.data[0] = reinterpret_cast<uint8_t*>(pcm_float_.data());
            audio.frames = static_cast<uint32_t>(samples);
            audio.speakers = SPEAKERS_STEREO;
            audio.format = AUDIO_FORMAT_FLOAT;
            audio.samples_per_sec = kSampleRate;
            audio.timestamp = pts_us * 1000ULL;
            obs_source_output_audio(target_source, &audio);
#endif
            return;
        }

        // Raw 48 kHz 16-bit interleaved stereo PCM
        const size_t total_samples = len / sizeof(int16_t);
        const uint32_t frames = static_cast<uint32_t>(total_samples / kChannels);
        if (frames == 0) return;

        if (pcm_float_.size() < total_samples) pcm_float_.resize(total_samples);
        const auto* src16 = reinterpret_cast<const int16_t*>(data);
        const float scale = g / 32768.0f;
        for (size_t i = 0; i < total_samples; ++i) {
            pcm_float_[i] = static_cast<float>(src16[i]) * scale;
        }

        obs_source_audio audio{};
        audio.data[0] = reinterpret_cast<uint8_t*>(pcm_float_.data());
        audio.frames = frames;
        audio.speakers = SPEAKERS_STEREO;
        audio.format = AUDIO_FORMAT_FLOAT;
        audio.samples_per_sec = kSampleRate;
        audio.timestamp = pts_us * 1000ULL;
        obs_source_output_audio(target_source, &audio);
    }

private:
#ifdef IGLOOHUB_HAS_OPUS
    OpusDecoder* decoder_ = nullptr;
#endif
    std::vector<float> pcm_float_;
    std::atomic<float> gain_{1.0f};
    std::atomic<bool> muted_{false};
};

} // namespace igloohub
