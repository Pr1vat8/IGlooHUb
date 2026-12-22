#include "srt_receiver.hpp"

#include <algorithm>
#include <chrono>
#include <cstring>

#include <util/platform.h>

extern "C" {
#include <libavcodec/avcodec.h>
#include <libavformat/avformat.h>
#include <libavutil/avutil.h>
#include <libavutil/channel_layout.h>
#include <libavutil/hwcontext.h>
#include <libavutil/imgutils.h>
#include <libavutil/opt.h>
#include <libavutil/pixdesc.h>
#include <libswresample/swresample.h>
}

namespace igloo_srt {

namespace {

enum AVPixelFormat choose_hw_pix_fmt(AVCodecContext* ctx, const enum AVPixelFormat* pix_fmts) {
    auto* target = static_cast<AVPixelFormat*>(ctx->opaque);
    if (target) {
        for (const enum AVPixelFormat* p = pix_fmts; *p != AV_PIX_FMT_NONE; ++p) {
            if (*p == *target) return *p;
        }
    }
    return pix_fmts[0];
}

enum video_format to_obs_video_format(AVPixelFormat fmt) {
    switch (fmt) {
    case AV_PIX_FMT_NV12:
        return VIDEO_FORMAT_NV12;
    case AV_PIX_FMT_YUV420P:
    case AV_PIX_FMT_YUVJ420P:
        return VIDEO_FORMAT_I420;
    case AV_PIX_FMT_YUV422P:
    case AV_PIX_FMT_YUVJ422P:
        return VIDEO_FORMAT_I422;
    case AV_PIX_FMT_YUV444P:
    case AV_PIX_FMT_YUVJ444P:
        return VIDEO_FORMAT_I444;
    case AV_PIX_FMT_BGRA:
        return VIDEO_FORMAT_BGRA;
    case AV_PIX_FMT_RGBA:
        return VIDEO_FORMAT_RGBA;
    default:
        return VIDEO_FORMAT_NONE;
    }
}

enum video_colorspace to_obs_colorspace(AVColorSpace cs, int height) {
    switch (cs) {
    case AVCOL_SPC_BT709:
        return VIDEO_CS_709;
    case AVCOL_SPC_BT470BG:
    case AVCOL_SPC_SMPTE170M:
        return VIDEO_CS_601;
    case AVCOL_SPC_BT2020_NCL:
    case AVCOL_SPC_BT2020_CL:
        return VIDEO_CS_2100_PQ;
    default:
        return height >= 720 ? VIDEO_CS_709 : VIDEO_CS_601;
    }
}

enum video_range_type to_obs_range(AVColorRange range, AVPixelFormat fmt) {
    if (range == AVCOL_RANGE_JPEG || fmt == AV_PIX_FMT_YUVJ420P || fmt == AV_PIX_FMT_YUVJ422P ||
        fmt == AV_PIX_FMT_YUVJ444P) {
        return VIDEO_RANGE_FULL;
    }
    return VIDEO_RANGE_PARTIAL;
}

} // namespace

SrtReceiver::SrtReceiver(obs_source_t* source) : source_(source) {}

SrtReceiver::~SrtReceiver() {
    stop();
}

void SrtReceiver::start(const SrtReceiverConfig& cfg) {
    {
        std::lock_guard<std::mutex> lock(cfg_mutex_);
        config_ = cfg;
    }
    if (running_.load(std::memory_order_acquire)) {
        restart_requested_.store(true, std::memory_order_release);
        return;
    }
    running_.store(true, std::memory_order_release);
    restart_requested_.store(false, std::memory_order_release);
    worker_ = std::thread(&SrtReceiver::worker_loop, this);
}

void SrtReceiver::stop() {
    running_.store(false, std::memory_order_release);
    restart_requested_.store(true, std::memory_order_release);
    if (worker_.joinable()) {
        worker_.join();
    }
    connected_.store(false, std::memory_order_relaxed);
}

void SrtReceiver::restart() {
    restart_requested_.store(true, std::memory_order_release);
}

int SrtReceiver::interrupt_cb(void* opaque) {
    auto* self = static_cast<SrtReceiver*>(opaque);
    if (!self) return 1;
    if (!self->running_.load(std::memory_order_relaxed) ||
        self->restart_requested_.load(std::memory_order_relaxed)) {
        return 1;
    }
    return 0;
}

std::string SrtReceiver::build_srt_url(const SrtReceiverConfig& cfg) const {
    const std::string host = cfg.host.empty() ? "0.0.0.0" : cfg.host;
    const int port = std::clamp(cfg.port, 1024, 65535);
    const int latency_us = std::clamp(cfg.latency_ms, 10, 2000) * 1000;

    std::string url = "srt://" + host + ":" + std::to_string(port) +
                      "?mode=" + (cfg.mode == SrtMode::Listener ? "listener" : "caller") +
                      "&latency=" + std::to_string(latency_us) +
                      "&rcvlatency=" + std::to_string(latency_us) +
                      "&tlpktdrop=1&nakreport=1&rcvbuf=2097152&fc=8192";

    if (!cfg.stream_id.empty()) {
        url += "&streamid=" + cfg.stream_id;
    }
    if (cfg.passphrase.size() >= 10 && cfg.passphrase.size() <= 79) {
        url += "&passphrase=" + cfg.passphrase;
    }
    return url;
}

void SrtReceiver::worker_loop() {
    while (running_.load(std::memory_order_acquire)) {
        SrtReceiverConfig cfg;
        {
            std::lock_guard<std::mutex> lock(cfg_mutex_);
            cfg = config_;
        }
        restart_requested_.store(false, std::memory_order_release);

        const bool had_frames = run_session(cfg);
        connected_.store(false, std::memory_order_relaxed);

        if (!cfg.hold_last_frame && source_) {
            obs_source_output_video(source_, nullptr);
        }

        if (!running_.load(std::memory_order_acquire)) break;

        // Instant re-listen after an active session ends, short backoff if bind/connect failed
        const int sleep_ms = had_frames ? 50 : 250;
        for (int waited = 0; waited < sleep_ms && running_.load(std::memory_order_relaxed); waited += 25) {
            if (restart_requested_.load(std::memory_order_relaxed)) break;
            std::this_thread::sleep_for(std::chrono::milliseconds(25));
        }
    }
}

bool SrtReceiver::run_session(const SrtReceiverConfig& cfg) {
    const std::string url = build_srt_url(cfg);
    blog(LOG_INFO, "[igloohub-srt] Opening %s (hw=%d, audio=%d)",
         url.c_str(), cfg.hw_decode ? 1 : 0, cfg.enable_audio ? 1 : 0);

    AVFormatContext* fmt_ctx = avformat_alloc_context();
    if (!fmt_ctx) return false;

    fmt_ctx->interrupt_callback.callback = &SrtReceiver::interrupt_cb;
    fmt_ctx->interrupt_callback.opaque = this;
    fmt_ctx->flags |= AVFMT_FLAG_NOBUFFER | AVFMT_FLAG_FLUSH_PACKETS | AVFMT_FLAG_DISCARD_CORRUPT;

    AVDictionary* opts = nullptr;
    av_dict_set(&opts, "fflags", "nobuffer+discardcorrupt", 0);
    av_dict_set(&opts, "flags", "low_delay", 0);
    av_dict_set(&opts, "probesize", "65536", 0);
    av_dict_set(&opts, "analyzeduration", "150000", 0);
    av_dict_set(&opts, "max_delay", "0", 0);
    av_dict_set(&opts, "reorder_queue_size", "0", 0);
    av_dict_set(&opts, "timeout", "5000000", 0); // 5s poll so interrupt_cb stays responsive

    const AVInputFormat* mpegts_fmt = av_find_input_format("mpegts");
    int ret = avformat_open_input(&fmt_ctx, url.c_str(), mpegts_fmt, &opts);
    av_dict_free(&opts);

    if (ret < 0) {
        if (running_.load(std::memory_order_relaxed) && !restart_requested_.load(std::memory_order_relaxed)) {
            char errbuf[128] = {};
            av_strerror(ret, errbuf, sizeof(errbuf));
            blog(LOG_DEBUG, "[igloohub-srt] Listener/open ended (%s), re-listening...", errbuf);
        }
        avformat_free_context(fmt_ctx);
        return false;
    }

    // Minimal stream info probe (150ms cap) to grab video/audio codec parameters
    fmt_ctx->probesize = 65536;
    fmt_ctx->max_analyze_duration = 150000;
    ret = avformat_find_stream_info(fmt_ctx, nullptr);
    if (ret < 0) {
        blog(LOG_WARNING, "[igloohub-srt] avformat_find_stream_info failed (%d)", ret);
        avformat_close_input(&fmt_ctx);
        return false;
    }

    int video_stream_idx = av_find_best_stream(fmt_ctx, AVMEDIA_TYPE_VIDEO, -1, -1, nullptr, 0);
    int audio_stream_idx = cfg.enable_audio
        ? av_find_best_stream(fmt_ctx, AVMEDIA_TYPE_AUDIO, -1, video_stream_idx, nullptr, 0)
        : -1;

    AVCodecContext* vdec = nullptr;
    AVBufferRef* hw_device_ctx = nullptr;
    AVPixelFormat hw_pix_fmt = AV_PIX_FMT_NONE;

    if (video_stream_idx >= 0) {
        AVStream* vs = fmt_ctx->streams[video_stream_idx];
        const AVCodec* codec = avcodec_find_decoder(vs->codecpar->codec_id);
        if (codec) {
            vdec = avcodec_alloc_context3(codec);
            if (vdec && avcodec_parameters_to_context(vdec, vs->codecpar) >= 0) {
                // Critical low-latency decoder flags: NEVER use FF_THREAD_FRAME (adds 2-4 frames latency!)
                vdec->flags |= AV_CODEC_FLAG_LOW_DELAY;
                vdec->flags2 |= AV_CODEC_FLAG2_FAST;
                vdec->thread_count = 1;
                vdec->thread_type = FF_THREAD_SLICE;

#ifdef IGLOO_SRT_USE_D3D11VA
                if (cfg.hw_decode) {
                    for (int i = 0;; ++i) {
                        const AVCodecHWConfig* hw_cfg = avcodec_get_hw_config(codec, i);
                        if (!hw_cfg) break;
                        if ((hw_cfg->methods & AV_CODEC_HW_CONFIG_METHOD_HW_DEVICE_CTX) &&
                            hw_cfg->device_type == AV_HWDEVICE_TYPE_D3D11VA) {
                            if (av_hwdevice_ctx_create(&hw_device_ctx, AV_HWDEVICE_TYPE_D3D11VA, nullptr, nullptr, 0) == 0) {
                                hw_pix_fmt = hw_cfg->pix_fmt;
                                vdec->hw_device_ctx = av_buffer_ref(hw_device_ctx);
                                vdec->opaque = &hw_pix_fmt;
                                vdec->get_format = choose_hw_pix_fmt;
                                blog(LOG_INFO, "[igloohub-srt] Using D3D11VA hardware decode for %s", codec->name);
                            }
                            break;
                        }
                    }
                }
#endif
                if (avcodec_open2(vdec, codec, nullptr) < 0) {
                    blog(LOG_WARNING, "[igloohub-srt] Failed to open video decoder %s", codec->name);
                    avcodec_free_context(&vdec);
                }
            }
        }
    }

    AVCodecContext* adec = nullptr;
    SwrContext* swr = nullptr;
    if (audio_stream_idx >= 0) {
        AVStream* as = fmt_ctx->streams[audio_stream_idx];
        const AVCodec* acodec = avcodec_find_decoder(as->codecpar->codec_id);
        if (acodec) {
            adec = avcodec_alloc_context3(acodec);
            if (adec && avcodec_parameters_to_context(adec, as->codecpar) >= 0) {
                if (avcodec_open2(adec, acodec, nullptr) < 0) {
                    blog(LOG_WARNING, "[igloohub-srt] Failed to open audio decoder %s", acodec->name);
                    avcodec_free_context(&adec);
                }
            }
        }
    }

    AVPacket* pkt = av_packet_alloc();
    AVFrame* frame = av_frame_alloc();
    AVFrame* sw_frame = av_frame_alloc();
    AVFrame* aframe = av_frame_alloc();

    std::vector<float> audio_l;
    std::vector<float> audio_r;

    bool had_frames = false;
    uint64_t frame_count = 0;

    if (vdec || adec) {
        connected_.store(true, std::memory_order_relaxed);
        blog(LOG_INFO, "[igloohub-srt] Stream connected (video=%s, audio=%s)",
             vdec ? vdec->codec->name : "none",
             adec ? adec->codec->name : "none");
    }

    while (running_.load(std::memory_order_relaxed) &&
           !restart_requested_.load(std::memory_order_relaxed)) {
        ret = av_read_frame(fmt_ctx, pkt);
        if (ret < 0) {
            if (ret == AVERROR(EAGAIN)) continue;
            break;
        }

        if (pkt->stream_index == video_stream_idx && vdec) {
            if (avcodec_send_packet(vdec, pkt) == 0) {
                while (avcodec_receive_frame(vdec, frame) == 0) {
                    AVFrame* out = frame;
                    if (hw_pix_fmt != AV_PIX_FMT_NONE && frame->format == hw_pix_fmt) {
                        av_frame_unref(sw_frame);
                        if (av_hwframe_transfer_data(sw_frame, frame, 0) == 0) {
                            sw_frame->color_range = frame->color_range;
                            sw_frame->colorspace = frame->colorspace;
                            out = sw_frame;
                        } else {
                            continue;
                        }
                    }

                    const auto av_fmt = static_cast<AVPixelFormat>(out->format);
                    const enum video_format obs_fmt = to_obs_video_format(av_fmt);
                    if (obs_fmt != VIDEO_FORMAT_NONE && source_) {
                        struct obs_source_frame obs_f{};
                        obs_f.width = static_cast<uint32_t>(out->width);
                        obs_f.height = static_cast<uint32_t>(out->height);
                        obs_f.format = obs_fmt;
                        obs_f.timestamp = os_gettime_ns(); // Zero-buffer live wall-clock output!
                        obs_f.full_range = (to_obs_range(out->color_range, av_fmt) == VIDEO_RANGE_FULL);

                        const enum video_colorspace cs = to_obs_colorspace(out->colorspace, out->height);
                        const enum video_range_type rng = to_obs_range(out->color_range, av_fmt);
                        video_format_get_parameters_for_format(
                            cs, rng, obs_fmt,
                            obs_f.color_matrix, obs_f.color_range_min, obs_f.color_range_max
                        );

                        for (int p = 0; p < MAX_AV_PLANES && p < AV_NUM_DATA_POINTERS; ++p) {
                            obs_f.data[p] = out->data[p];
                            obs_f.linesize[p] = static_cast<uint32_t>(out->linesize[p]);
                        }

                        obs_source_output_video(source_, &obs_f);
                        had_frames = true;
                        ++frame_count;
                    }
                    av_frame_unref(frame);
                }
            }
        } else if (pkt->stream_index == audio_stream_idx && adec && source_) {
            if (avcodec_send_packet(adec, pkt) == 0) {
                while (avcodec_receive_frame(adec, aframe) == 0) {
                    if (!swr) {
                        AVChannelLayout out_layout = AV_CHANNEL_LAYOUT_STEREO;
                        AVChannelLayout in_layout = aframe->ch_layout;
                        if (in_layout.nb_channels <= 0) {
                            av_channel_layout_default(&in_layout, 2);
                        }
                        if (swr_alloc_set_opts2(
                                &swr,
                                &out_layout,
                                AV_SAMPLE_FMT_FLTP,
                                48000,
                                &in_layout,
                                static_cast<AVSampleFormat>(aframe->format),
                                aframe->sample_rate > 0 ? aframe->sample_rate : 48000,
                                0,
                                nullptr) < 0 ||
                            swr_init(swr) < 0) {
                            swr_free(&swr);
                        }
                    }

                    if (swr) {
                        const int max_out = static_cast<int>(av_rescale_rnd(
                            swr_get_delay(swr, aframe->sample_rate > 0 ? aframe->sample_rate : 48000) + aframe->nb_samples,
                            48000,
                            aframe->sample_rate > 0 ? aframe->sample_rate : 48000,
                            AV_ROUND_UP
                        ));
                        if (max_out > 0) {
                            if (static_cast<int>(audio_l.size()) < max_out) {
                                audio_l.resize(static_cast<size_t>(max_out));
                                audio_r.resize(static_cast<size_t>(max_out));
                            }
                            uint8_t* out_planes[2] = {
                                reinterpret_cast<uint8_t*>(audio_l.data()),
                                reinterpret_cast<uint8_t*>(audio_r.data())
                            };
                            const int out_samples = swr_convert(
                                swr,
                                out_planes,
                                max_out,
                                const_cast<const uint8_t**>(aframe->extended_data),
                                aframe->nb_samples
                            );
                            if (out_samples > 0) {
                                struct obs_source_audio obs_a{};
                                obs_a.data[0] = out_planes[0];
                                obs_a.data[1] = out_planes[1];
                                obs_a.frames = static_cast<uint32_t>(out_samples);
                                obs_a.speakers = SPEAKERS_STEREO;
                                obs_a.format = AUDIO_FORMAT_FLOAT_PLANAR;
                                obs_a.samples_per_sec = 48000;
                                obs_a.timestamp = os_gettime_ns();
                                obs_source_output_audio(source_, &obs_a);
                            }
                        }
                    }
                    av_frame_unref(aframe);
                }
            }
        }

        av_packet_unref(pkt);
    }

    if (had_frames) {
        blog(LOG_INFO, "[igloohub-srt] Session ended after %llu video frames",
             static_cast<unsigned long long>(frame_count));
    }

    av_packet_free(&pkt);
    av_frame_free(&frame);
    av_frame_free(&sw_frame);
    av_frame_free(&aframe);
    if (swr) swr_free(&swr);
    if (vdec) avcodec_free_context(&vdec);
    if (adec) avcodec_free_context(&adec);
    if (hw_device_ctx) av_buffer_unref(&hw_device_ctx);
    if (fmt_ctx) avformat_close_input(&fmt_ctx);

    return had_frames;
}

} // namespace igloo_srt
