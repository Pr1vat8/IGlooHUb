#include "srt_receiver.hpp"

#include <algorithm>
#include <chrono>
#include <cstring>

#include <util/platform.h>

#ifdef _WIN32
#include <dxgi.h>
#endif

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

bool is_amd_polaris_gpu() {
#ifdef _WIN32
    IDXGIFactory1* factory = nullptr;
    if (FAILED(CreateDXGIFactory1(__uuidof(IDXGIFactory1), reinterpret_cast<void**>(&factory))) || !factory) {
        return false;
    }

    bool is_polaris = false;
    for (UINT i = 0;; ++i) {
        IDXGIAdapter1* adapter = nullptr;
        if (factory->EnumAdapters1(i, &adapter) == DXGI_ERROR_NOT_FOUND || !adapter) {
            break;
        }

        DXGI_ADAPTER_DESC1 desc = {};
        if (SUCCEEDED(adapter->GetDesc1(&desc)) && !(desc.Flags & DXGI_ADAPTER_FLAG_SOFTWARE)) {
            const UINT id = desc.DeviceId;
            if (desc.VendorId == 0x1002 &&
                ((id >= 0x67C0 && id <= 0x67FF) || (id >= 0x6980 && id <= 0x699F) || id == 0x6FDF)) {
                is_polaris = true;
            }
            adapter->Release();
            break;
        }
        adapter->Release();
    }

    factory->Release();
    return is_polaris;
#else
    return false;
#endif
}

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
    case AV_PIX_FMT_P010LE:
        return VIDEO_FORMAT_P010;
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

AVCodecContext* open_audio_decoder(AVStream* as) {
    if (!as || !as->codecpar) return nullptr;
    const AVCodec* acodec = avcodec_find_decoder(as->codecpar->codec_id);
    if (!acodec) {
        blog(LOG_WARNING, "[igloohub-srt] No decoder found for audio codec id %d",
             static_cast<int>(as->codecpar->codec_id));
        return nullptr;
    }
    AVCodecContext* adec = avcodec_alloc_context3(acodec);
    if (!adec) return nullptr;

    if (avcodec_parameters_to_context(adec, as->codecpar) < 0) {
        blog(LOG_WARNING, "[igloohub-srt] Failed to copy audio codec parameters for %s", acodec->name);
        avcodec_free_context(&adec);
        return nullptr;
    }

    // Opus-in-MPEG-TS often omits channel layout and sample rate in PMT headers
    if (adec->ch_layout.nb_channels <= 0) {
        av_channel_layout_uninit(&adec->ch_layout);
        av_channel_layout_default(&adec->ch_layout, 2);
    }
    if (adec->sample_rate <= 0) {
        adec->sample_rate = 48000;
    }

    if (avcodec_open2(adec, acodec, nullptr) < 0) {
        blog(LOG_WARNING, "[igloohub-srt] Failed to open audio decoder %s", acodec->name);
        avcodec_free_context(&adec);
        return nullptr;
    }

    blog(LOG_INFO, "[igloohub-srt] Opened audio decoder %s (%d Hz, %d ch)",
         acodec->name, adec->sample_rate, adec->ch_layout.nb_channels);
    return adec;
}

} // namespace

std::string SrtReceiver::sanitize_host(const std::string& raw) {
    size_t start = 0;
    size_t end = raw.size();
    while (start < end && (raw[start] == ' ' || raw[start] == '\t' || raw[start] == '\r' || raw[start] == '\n')) {
        ++start;
    }
    while (end > start && (raw[end - 1] == ' ' || raw[end - 1] == '\t' || raw[end - 1] == '\r' || raw[end - 1] == '\n')) {
        --end;
    }
    std::string host = raw.substr(start, end - start);
    if (host.empty()) return "0.0.0.0";

    // Strip accidental ":port" suffix from IPv4 addresses or hostnames (leave IPv6 untouched)
    const size_t first_colon = host.find(':');
    if (first_colon != std::string::npos && first_colon == host.rfind(':')) {
        host = host.substr(0, first_colon);
        if (host.empty()) return "0.0.0.0";
    }
    return host;
}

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
    const std::string host = sanitize_host(cfg.host);
    const int port = std::clamp(cfg.port, 1024, 65535);
    const int latency_us = std::clamp(cfg.latency_ms, 10, 2000) * 1000;

    // Use only standard FFmpeg libsrt URL options (no listen_timeout: expiring it leaks the UDP socket
    // on Windows with WSAEADDRINUSE/-10048). libsrt polls fmt_ctx->interrupt_callback while waiting in srt_accept().
    std::string url = "srt://" + host + ":" + std::to_string(port) +
                      "?mode=" + (cfg.mode == SrtMode::Listener ? "listener" : "caller") +
                      "&latency=" + std::to_string(latency_us) +
                      "&tlpktdrop=1";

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

        bool had_bind_error = false;
        const bool had_frames = run_session(cfg, &had_bind_error);
        connected_.store(false, std::memory_order_relaxed);

        if (!cfg.hold_last_frame && source_) {
            obs_source_output_video(source_, nullptr);
        }

        if (!running_.load(std::memory_order_acquire)) break;

        // Instant re-listen after an active session ends; 500ms backoff on genuine bind/socket errors
        const int sleep_ms = had_frames ? 50 : (had_bind_error ? 500 : 200);
        for (int waited = 0; waited < sleep_ms && running_.load(std::memory_order_relaxed); waited += 25) {
            if (restart_requested_.load(std::memory_order_relaxed)) break;
            std::this_thread::sleep_for(std::chrono::milliseconds(25));
        }
    }
}

bool SrtReceiver::run_session(const SrtReceiverConfig& cfg, bool* had_bind_error) {
    if (had_bind_error) *had_bind_error = false;

    const std::string url = build_srt_url(cfg);
    blog(LOG_INFO, "[igloohub-srt] Opening %s (backend=%d, hw=%d, audio=%d, smooth_buffer=%dms)",
         url.c_str(), static_cast<int>(cfg.decode_backend), cfg.hw_decode ? 1 : 0,
         cfg.enable_audio ? 1 : 0, std::clamp(cfg.smooth_buffer_ms, 0, 500));

    AVFormatContext* fmt_ctx = avformat_alloc_context();
    if (!fmt_ctx) return false;

    fmt_ctx->interrupt_callback.callback = &SrtReceiver::interrupt_cb;
    fmt_ctx->interrupt_callback.opaque = this;
    fmt_ctx->flags |= AVFMT_FLAG_NOBUFFER | AVFMT_FLAG_FLUSH_PACKETS;

    AVDictionary* opts = nullptr;
    av_dict_set(&opts, "fflags", "nobuffer", 0);
    av_dict_set(&opts, "flags", "low_delay", 0);
    av_dict_set(&opts, "probesize", "131072", 0);
    av_dict_set(&opts, "analyzeduration", "350000", 0);
    av_dict_set(&opts, "max_delay", "0", 0);
    av_dict_set(&opts, "reorder_queue_size", "0", 0);
    av_dict_set(&opts, "rcvbuf", "8388608", 0);
    av_dict_set(&opts, "oheadbw", "50", 0);

    const AVInputFormat* mpegts_fmt = av_find_input_format("mpegts");
    int ret = avformat_open_input(&fmt_ctx, url.c_str(), mpegts_fmt, &opts);
    av_dict_free(&opts);

    if (ret < 0) {
        if (running_.load(std::memory_order_relaxed) && !restart_requested_.load(std::memory_order_relaxed)) {
            if (ret == -138 || ret == AVERROR(ETIMEDOUT)) {
                blog(LOG_DEBUG, "[igloohub-srt] Idle listen poll timed out, re-listening...");
            } else {
                if (had_bind_error) *had_bind_error = true;
                char errbuf[128] = {};
                av_strerror(ret, errbuf, sizeof(errbuf));
                blog(LOG_WARNING, "[igloohub-srt] Listener/open error (%d: %s), retrying...", ret, errbuf);
            }
        }
        if (fmt_ctx) avformat_free_context(fmt_ctx);
        return false;
    }

    // Brief probe (350ms cap, 128KB) so both video and audio PIDs in MPEG-TS PAT/PMT are found
    fmt_ctx->probesize = 131072;
    fmt_ctx->max_analyze_duration = 350000;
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
                const bool is_hevc = (codec->id == AV_CODEC_ID_HEVC);

                // Low-delay flag is safe for H.264, but NEVER set AV_CODEC_FLAG_LOW_DELAY on HEVC:
                // it breaks HEVC DPB reordering / reference eviction with MediaTek & AMD Polaris.
                if (!is_hevc) {
                    vdec->flags |= AV_CODEC_FLAG_LOW_DELAY;
                }
                vdec->err_recognition = AV_EF_CAREFUL;

                const DecodeBackend backend = cfg.hw_decode ? cfg.decode_backend : DecodeBackend::Software;
                const char* hw_backend_name = nullptr;

#ifdef IGLOO_SRT_USE_D3D11VA
                bool skip_hw_for_polaris = false;
                if (backend == DecodeBackend::Auto && is_hevc && is_amd_polaris_gpu()) {
                    skip_hw_for_polaris = true;
                    blog(LOG_INFO,
                         "[igloohub-srt] AMD Polaris GPU (UVD 6.3) detected — using multi-threaded CPU decode for HEVC (bypassing Polaris DPB bug)");
                }

                if (backend != DecodeBackend::Software && !skip_hw_for_polaris) {
                    // Use clean D3D11VA (NO extra_hw_frames=8 or IGNORE_LEVEL: those corrupt Polaris HEVC NV12 staging!).
                    AVHWDeviceType candidates[2] = {AV_HWDEVICE_TYPE_NONE, AV_HWDEVICE_TYPE_NONE};
                    switch (backend) {
                    case DecodeBackend::Dxva2:
                        candidates[0] = AV_HWDEVICE_TYPE_DXVA2;
                        break;
                    case DecodeBackend::D3d11va:
                    case DecodeBackend::Auto:
                    default:
                        candidates[0] = AV_HWDEVICE_TYPE_D3D11VA;
                        break;
                    }

                    for (AVHWDeviceType hw_type : candidates) {
                        if (hw_type == AV_HWDEVICE_TYPE_NONE) continue;
                        const AVCodecHWConfig* matched_cfg = nullptr;
                        for (int i = 0;; ++i) {
                            const AVCodecHWConfig* hw_cfg = avcodec_get_hw_config(codec, i);
                            if (!hw_cfg) break;
                            if ((hw_cfg->methods & AV_CODEC_HW_CONFIG_METHOD_HW_DEVICE_CTX) &&
                                hw_cfg->device_type == hw_type) {
                                matched_cfg = hw_cfg;
                                break;
                            }
                        }
                        if (!matched_cfg) continue;

                        if (av_hwdevice_ctx_create(&hw_device_ctx, hw_type, nullptr, nullptr, 0) == 0) {
                            hw_pix_fmt = matched_cfg->pix_fmt;
                            vdec->hw_device_ctx = av_buffer_ref(hw_device_ctx);
                            vdec->opaque = &hw_pix_fmt;
                            vdec->get_format = choose_hw_pix_fmt;
                            vdec->thread_count = 1;
                            vdec->thread_type = FF_THREAD_SLICE;
                            hw_backend_name = (hw_type == AV_HWDEVICE_TYPE_DXVA2) ? "DXVA2" : "D3D11VA";
                            blog(LOG_INFO, "[igloohub-srt] Using %s hardware decode for %s",
                                 hw_backend_name, codec->name);
                            break;
                        }
                    }
                }
#endif
                if (!vdec->hw_device_ctx) {
                    if (cfg.smooth_buffer_ms > 0 && is_hevc) {
                        vdec->thread_count = 4;
                        vdec->thread_type = FF_THREAD_FRAME | FF_THREAD_SLICE;
                        blog(LOG_INFO,
                             "[igloohub-srt] Using multi-threaded frame+slice software decode (4 threads) for %s",
                             codec->name);
                    } else {
                        // Multi-threaded slice decoding adds zero frame latency (unlike FF_THREAD_FRAME)
                        vdec->thread_count = 0;
                        vdec->thread_type = FF_THREAD_SLICE;
                        blog(LOG_INFO, "[igloohub-srt] Using multi-threaded slice software decode for %s",
                             codec->name);
                    }
                }

                if (avcodec_open2(vdec, codec, nullptr) < 0) {
                    if (vdec->hw_device_ctx) {
                        blog(LOG_WARNING,
                             "[igloohub-srt] Hardware decoder (%s) open failed for %s; falling back to software",
                             hw_backend_name ? hw_backend_name : "unknown", codec->name);
                        av_buffer_unref(&vdec->hw_device_ctx);
                        if (hw_device_ctx) av_buffer_unref(&hw_device_ctx);
                        hw_pix_fmt = AV_PIX_FMT_NONE;
                        vdec->opaque = nullptr;
                        vdec->get_format = nullptr;
                        vdec->extra_hw_frames = 0;
                        if (cfg.smooth_buffer_ms > 0 && is_hevc) {
                            vdec->thread_count = 4;
                            vdec->thread_type = FF_THREAD_FRAME | FF_THREAD_SLICE;
                        } else {
                            vdec->thread_count = 0;
                            vdec->thread_type = FF_THREAD_SLICE;
                        }
                        if (avcodec_open2(vdec, codec, nullptr) < 0) {
                            blog(LOG_WARNING, "[igloohub-srt] Software fallback failed for %s", codec->name);
                            avcodec_free_context(&vdec);
                        }
                    } else {
                        blog(LOG_WARNING, "[igloohub-srt] Failed to open video decoder %s", codec->name);
                        avcodec_free_context(&vdec);
                    }
                }
            }
        }
    }

    AVCodecContext* adec = nullptr;
    SwrContext* swr = nullptr;
    int swr_in_rate = 0;
    int swr_in_fmt = -1;
    int swr_in_ch = 0;

    if (audio_stream_idx >= 0) {
        adec = open_audio_decoder(fmt_ctx->streams[audio_stream_idx]);
    } else if (cfg.enable_audio) {
        blog(LOG_INFO, "[igloohub-srt] Audio stream not yet present at connect; watching for late audio PID");
    }

    AVPacket* pkt = av_packet_alloc();
    AVFrame* frame = av_frame_alloc();
    AVFrame* sw_frame = av_frame_alloc();
    AVFrame* aframe = av_frame_alloc();

    std::vector<float> audio_l;
    std::vector<float> audio_r;

    const uint64_t buffer_ns = static_cast<uint64_t>(std::clamp(cfg.smooth_buffer_ms, 0, 500)) * 1000000ULL;
    const uint64_t drift_guard_ns = std::max<uint64_t>(60000000ULL, buffer_ns + 40000000ULL);
    const AVRational ns_base{1, 1000000000};

    bool video_pts_init = false;
    int64_t video_pts_offset_ns = 0;
    uint64_t last_video_ts = 0;
    uint64_t next_audio_ts = 0;

    bool had_frames = false;
    bool video_active_logged = false;
    bool audio_active_logged = false;
    bool wait_for_keyframe = cfg.drop_corrupt_frames;
    int audio_err_logs = 0;
    int corrupt_logs = 0;
    uint64_t video_frames = 0;
    uint64_t audio_frames = 0;
    uint64_t corrupt_gops = 0;
    uint64_t skipped_corrupt_frames = 0;

    if (vdec || adec) {
        connected_.store(true, std::memory_order_relaxed);
        blog(LOG_INFO, "[igloohub-srt] Stream connected (video=%s, audio=%s, smooth_buffer=%dms)",
             vdec ? vdec->codec->name : "none",
             adec ? adec->codec->name : "none",
             std::clamp(cfg.smooth_buffer_ms, 0, 500));
    }

    while (running_.load(std::memory_order_relaxed) &&
           !restart_requested_.load(std::memory_order_relaxed)) {
        ret = av_read_frame(fmt_ctx, pkt);
        if (ret < 0) {
            if (ret == AVERROR(EAGAIN)) continue;
            break;
        }

        // Dynamic late audio stream discovery (when audio PMT/packets arrive after initial probe)
        if (cfg.enable_audio && !adec && pkt->stream_index >= 0 &&
            pkt->stream_index < static_cast<int>(fmt_ctx->nb_streams)) {
            AVStream* cand = fmt_ctx->streams[pkt->stream_index];
            if (cand && cand->codecpar && cand->codecpar->codec_type == AVMEDIA_TYPE_AUDIO) {
                audio_stream_idx = pkt->stream_index;
                adec = open_audio_decoder(cand);
                if (adec) {
                    connected_.store(true, std::memory_order_relaxed);
                    blog(LOG_INFO, "[igloohub-srt] Attached late audio stream idx=%d", audio_stream_idx);
                }
            }
        }

        if (pkt->stream_index == video_stream_idx && vdec) {
            const bool is_corrupt_pkt = (pkt->flags & AV_PKT_FLAG_CORRUPT) != 0;
            const bool is_key_pkt = (pkt->flags & AV_PKT_FLAG_KEY) != 0;

            if (cfg.drop_corrupt_frames) {
                if (is_corrupt_pkt) {
                    if (!wait_for_keyframe) {
                        wait_for_keyframe = true;
                        avcodec_flush_buffers(vdec);
                        ++corrupt_gops;
                        if (corrupt_logs < 10) {
                            blog(LOG_INFO,
                                 "[igloohub-srt] Corrupt video packet — holding last clean frame until next keyframe");
                            ++corrupt_logs;
                        }
                    }
                    av_packet_unref(pkt);
                    continue;
                }
                if (wait_for_keyframe) {
                    if (!is_key_pkt) {
                        ++skipped_corrupt_frames;
                        av_packet_unref(pkt);
                        continue;
                    }
                    wait_for_keyframe = false;
                }
            }

            const int vsend_ret = avcodec_send_packet(vdec, pkt);
            if (vsend_ret < 0 && vsend_ret != AVERROR(EAGAIN)) {
                if (cfg.drop_corrupt_frames) {
                    wait_for_keyframe = true;
                    avcodec_flush_buffers(vdec);
                    ++corrupt_gops;
                }
            } else {
                while (avcodec_receive_frame(vdec, frame) == 0) {
                    if (cfg.drop_corrupt_frames &&
                        ((frame->flags & AV_FRAME_FLAG_CORRUPT) != 0 || frame->decode_error_flags != 0)) {
                        ++skipped_corrupt_frames;
                        wait_for_keyframe = true;
                        avcodec_flush_buffers(vdec);
                        ++corrupt_gops;
                        if (corrupt_logs < 10) {
                            blog(LOG_INFO,
                                 "[igloohub-srt] Corrupt decoded frame (flags=%d, err=%d) — waiting for clean keyframe",
                                 frame->flags, frame->decode_error_flags);
                            ++corrupt_logs;
                        }
                        av_frame_unref(frame);
                        break;
                    }

                    AVFrame* out = frame;
                    if (hw_pix_fmt != AV_PIX_FMT_NONE && frame->format == hw_pix_fmt) {
                        av_frame_unref(sw_frame);
                        if (av_hwframe_transfer_data(sw_frame, frame, 0) == 0) {
                            sw_frame->color_range = frame->color_range;
                            sw_frame->colorspace = frame->colorspace;
                            sw_frame->pts = frame->pts;
                            sw_frame->best_effort_timestamp = frame->best_effort_timestamp;
                            out = sw_frame;
                        } else {
                            av_frame_unref(frame);
                            continue;
                        }
                    }

                    const auto av_fmt = static_cast<AVPixelFormat>(out->format);
                    const enum video_format obs_fmt = to_obs_video_format(av_fmt);
                    if (obs_fmt != VIDEO_FORMAT_NONE && source_) {
                        const uint64_t target_now = os_gettime_ns() + buffer_ns;
                        uint64_t ts = target_now;

                        AVStream* vs = fmt_ctx->streams[video_stream_idx];
                        int64_t pts = (out->best_effort_timestamp != AV_NOPTS_VALUE)
                            ? out->best_effort_timestamp
                            : pkt->pts;

                        if (pts != AV_NOPTS_VALUE && vs && vs->time_base.den > 0) {
                            const int64_t dev_ns = av_rescale_q(pts, vs->time_base, ns_base);
                            if (!video_pts_init) {
                                video_pts_offset_ns = static_cast<int64_t>(target_now) - dev_ns;
                                video_pts_init = true;
                                ts = target_now;
                            } else {
                                int64_t mapped = dev_ns + video_pts_offset_ns;
                                const int64_t diff = static_cast<int64_t>(target_now) - mapped;
                                if (diff > static_cast<int64_t>(drift_guard_ns) ||
                                    diff < -static_cast<int64_t>(drift_guard_ns)) {
                                    video_pts_offset_ns = static_cast<int64_t>(target_now) - dev_ns;
                                    mapped = static_cast<int64_t>(target_now);
                                } else {
                                    video_pts_offset_ns += diff / 100;
                                }
                                ts = (mapped > 0) ? static_cast<uint64_t>(mapped) : target_now;
                            }
                        }

                        if (ts <= last_video_ts) {
                            ts = last_video_ts + 1000000ULL;
                        }
                        last_video_ts = ts;

                        struct obs_source_frame obs_f{};
                        obs_f.width = static_cast<uint32_t>(out->width);
                        obs_f.height = static_cast<uint32_t>(out->height);
                        obs_f.format = obs_fmt;
                        obs_f.timestamp = ts;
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
                        if (!video_active_logged) {
                            video_active_logged = true;
                            const char* vfmt_name = av_get_pix_fmt_name(av_fmt);
                            blog(LOG_INFO, "[igloohub-srt] Video active: %dx%d fmt=%s linesize=%d/%d",
                                 out->width, out->height, vfmt_name ? vfmt_name : "unknown",
                                 out->linesize[0], out->linesize[1]);
                        }
                        had_frames = true;
                        ++video_frames;
                    }
                    av_frame_unref(frame);
                }
            }
        } else if (pkt->stream_index == audio_stream_idx && adec && source_) {
            const int send_ret = avcodec_send_packet(adec, pkt);
            if (send_ret < 0 && send_ret != AVERROR(EAGAIN)) {
                if (audio_err_logs < 5) {
                    char errbuf[128] = {};
                    av_strerror(send_ret, errbuf, sizeof(errbuf));
                    blog(LOG_WARNING, "[igloohub-srt] avcodec_send_packet(audio) failed (%d: %s)", send_ret, errbuf);
                    ++audio_err_logs;
                }
            } else {
                while (avcodec_receive_frame(adec, aframe) == 0) {
                    const int in_rate = aframe->sample_rate > 0 ? aframe->sample_rate : 48000;
                    const int in_fmt = aframe->format;
                    const int in_ch = aframe->ch_layout.nb_channels > 0 ? aframe->ch_layout.nb_channels : 2;

                    if (!swr || swr_in_rate != in_rate || swr_in_fmt != in_fmt || swr_in_ch != in_ch) {
                        if (swr) swr_free(&swr);
                        AVChannelLayout out_layout = AV_CHANNEL_LAYOUT_STEREO;
                        AVChannelLayout in_layout{};
                        if (aframe->ch_layout.nb_channels > 0) {
                            av_channel_layout_copy(&in_layout, &aframe->ch_layout);
                        } else {
                            av_channel_layout_default(&in_layout, in_ch);
                        }
                        if (swr_alloc_set_opts2(
                                &swr,
                                &out_layout,
                                AV_SAMPLE_FMT_FLTP,
                                48000,
                                &in_layout,
                                static_cast<AVSampleFormat>(in_fmt),
                                in_rate,
                                0,
                                nullptr) < 0 ||
                            swr_init(swr) < 0) {
                            blog(LOG_WARNING, "[igloohub-srt] Failed to initialize SwrContext (%d Hz, %d ch, fmt=%d)",
                                 in_rate, in_ch, in_fmt);
                            swr_free(&swr);
                        } else {
                            swr_in_rate = in_rate;
                            swr_in_fmt = in_fmt;
                            swr_in_ch = in_ch;
                        }
                        av_channel_layout_uninit(&in_layout);
                    }

                    if (swr) {
                        const int max_out = static_cast<int>(av_rescale_rnd(
                            swr_get_delay(swr, in_rate) + aframe->nb_samples,
                            48000,
                            in_rate,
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
                                const uint64_t target_now = os_gettime_ns() + buffer_ns;
                                if (next_audio_ts == 0 ||
                                    target_now > next_audio_ts + drift_guard_ns ||
                                    next_audio_ts > target_now + drift_guard_ns) {
                                    next_audio_ts = target_now;
                                } else {
                                    const int64_t drift = static_cast<int64_t>(target_now) -
                                                          static_cast<int64_t>(next_audio_ts);
                                    const int64_t nudge = drift / 200;
                                    if (nudge < 0 && static_cast<uint64_t>(-nudge) >= next_audio_ts) {
                                        next_audio_ts = target_now;
                                    } else {
                                        next_audio_ts = static_cast<uint64_t>(
                                            static_cast<int64_t>(next_audio_ts) + nudge
                                        );
                                    }
                                }

                                struct obs_source_audio obs_a{};
                                obs_a.data[0] = out_planes[0];
                                obs_a.data[1] = out_planes[1];
                                obs_a.frames = static_cast<uint32_t>(out_samples);
                                obs_a.speakers = SPEAKERS_STEREO;
                                obs_a.format = AUDIO_FORMAT_FLOAT_PLANAR;
                                obs_a.samples_per_sec = 48000;
                                obs_a.timestamp = next_audio_ts;
                                obs_source_output_audio(source_, &obs_a);

                                next_audio_ts += static_cast<uint64_t>(out_samples) * 1000000000ULL / 48000ULL;
                                ++audio_frames;
                                had_frames = true;

                                if (!audio_active_logged) {
                                    audio_active_logged = true;
                                    const char* fmt_name = av_get_sample_fmt_name(static_cast<AVSampleFormat>(in_fmt));
                                    blog(LOG_INFO,
                                         "[igloohub-srt] Audio active: %s (%d Hz, %d ch, fmt=%s -> 48000 Hz stereo FLTP)",
                                         adec->codec->name, in_rate, in_ch, fmt_name ? fmt_name : "unknown");
                                }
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
        blog(LOG_INFO,
             "[igloohub-srt] Session ended after %llu video frames, %llu audio frames (corrupt_gops=%llu, skipped=%llu)",
             static_cast<unsigned long long>(video_frames),
             static_cast<unsigned long long>(audio_frames),
             static_cast<unsigned long long>(corrupt_gops),
             static_cast<unsigned long long>(skipped_corrupt_frames));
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
