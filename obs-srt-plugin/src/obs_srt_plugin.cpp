#ifdef _WIN32
#include <winsock2.h>
#include <ws2tcpip.h>
#endif

#include <memory>
#include <string>

#include <obs-module.h>

#include "srt_receiver.hpp"

OBS_DECLARE_MODULE()
OBS_MODULE_USE_DEFAULT_LOCALE("igloohub-srt-receiver", "en-US")

namespace {

constexpr const char* PROP_MODE = "srt_mode";
constexpr const char* PROP_HOST = "srt_host";
constexpr const char* PROP_PORT = "srt_port";
constexpr const char* PROP_LATENCY = "srt_latency_ms";
constexpr const char* PROP_SMOOTH_BUFFER = "srt_smooth_buffer_ms";
constexpr const char* PROP_STREAM_ID = "srt_stream_id";
constexpr const char* PROP_PASSPHRASE = "srt_passphrase";
constexpr const char* PROP_DECODE_BACKEND = "srt_decode_backend";
constexpr const char* PROP_HW_DECODE = "srt_hw_decode";
constexpr const char* PROP_ENABLE_AUDIO = "srt_enable_audio";
constexpr const char* PROP_HOLD_LAST = "srt_hold_last_frame";
constexpr const char* PROP_DROP_CORRUPT = "srt_drop_corrupt";
constexpr const char* PROP_RESTART = "srt_restart_btn";

struct SrtSourceContext {
    obs_source_t* source = nullptr;
    int last_port = 9000;
    std::unique_ptr<igloo_srt::SrtReceiver> receiver;
};

std::string detect_lan_ipv4() {
#ifdef _WIN32
    char hostname[256] = {};
    if (gethostname(hostname, sizeof(hostname) - 1) != 0) {
        return "";
    }
    struct addrinfo hints{};
    hints.ai_family = AF_INET;
    hints.ai_socktype = SOCK_DGRAM;
    struct addrinfo* res = nullptr;
    if (getaddrinfo(hostname, nullptr, &hints, &res) != 0 || !res) {
        return "";
    }
    std::string best_private;
    std::string fallback_virtual;
    std::string fallback_other;
    for (struct addrinfo* p = res; p != nullptr; p = p->ai_next) {
        if (p->ai_family != AF_INET || !p->ai_addr) continue;
        char buf[INET_ADDRSTRLEN] = {};
        const auto* sin = reinterpret_cast<const struct sockaddr_in*>(p->ai_addr);
        if (!inet_ntop(AF_INET, &sin->sin_addr, buf, sizeof(buf))) continue;
        std::string ip(buf);
        if (ip.rfind("127.", 0) == 0 || ip.rfind("169.254.", 0) == 0) continue;

        const bool is_virtual = (ip.rfind("192.168.56.", 0) == 0 || ip.rfind("192.168.64.", 0) == 0);
        const bool is_rfc1918 = (ip.rfind("192.168.", 0) == 0 || ip.rfind("10.", 0) == 0 ||
                                 (ip.rfind("172.", 0) == 0));
        if (is_rfc1918 && !is_virtual) {
            if (best_private.empty()) best_private = ip;
        } else if (is_virtual) {
            if (fallback_virtual.empty()) fallback_virtual = ip;
        } else if (fallback_other.empty()) {
            fallback_other = ip;
        }
    }
    freeaddrinfo(res);
    if (!best_private.empty()) return best_private;
    if (!fallback_other.empty()) return fallback_other;
    return fallback_virtual;
#else
    return "";
#endif
}

igloo_srt::SrtReceiverConfig read_config(obs_data_t* settings) {
    igloo_srt::SrtReceiverConfig cfg;
    cfg.mode = obs_data_get_int(settings, PROP_MODE) == 1
        ? igloo_srt::SrtMode::Caller
        : igloo_srt::SrtMode::Listener;
    const char* host = obs_data_get_string(settings, PROP_HOST);
    cfg.host = (host && host[0]) ? host : "0.0.0.0";
    cfg.port = static_cast<int>(obs_data_get_int(settings, PROP_PORT));
    if (cfg.port < 1024 || cfg.port > 65535) cfg.port = 9000;
    cfg.latency_ms = static_cast<int>(obs_data_get_int(settings, PROP_LATENCY));
    if (cfg.latency_ms < 10) cfg.latency_ms = 60;
    cfg.smooth_buffer_ms = static_cast<int>(obs_data_get_int(settings, PROP_SMOOTH_BUFFER));
    if (cfg.smooth_buffer_ms < 0) cfg.smooth_buffer_ms = 0;
    if (cfg.smooth_buffer_ms > 500) cfg.smooth_buffer_ms = 500;
    const char* sid = obs_data_get_string(settings, PROP_STREAM_ID);
    cfg.stream_id = sid ? sid : "";
    const char* pass = obs_data_get_string(settings, PROP_PASSPHRASE);
    cfg.passphrase = pass ? pass : "";
    if (obs_data_has_user_value(settings, PROP_DECODE_BACKEND)) {
        const long long raw_backend = obs_data_get_int(settings, PROP_DECODE_BACKEND);
        if (raw_backend >= 0 && raw_backend <= 3) {
            cfg.decode_backend = static_cast<igloo_srt::DecodeBackend>(raw_backend);
        } else {
            cfg.decode_backend = igloo_srt::DecodeBackend::Auto;
        }
    } else if (obs_data_has_user_value(settings, PROP_HW_DECODE) && !obs_data_get_bool(settings, PROP_HW_DECODE)) {
        cfg.decode_backend = igloo_srt::DecodeBackend::Software;
    } else {
        cfg.decode_backend = igloo_srt::DecodeBackend::Auto;
    }
    cfg.hw_decode = (cfg.decode_backend != igloo_srt::DecodeBackend::Software);
    cfg.enable_audio = obs_data_get_bool(settings, PROP_ENABLE_AUDIO);
    cfg.hold_last_frame = obs_data_get_bool(settings, PROP_HOLD_LAST);
    cfg.drop_corrupt_frames = obs_data_get_bool(settings, PROP_DROP_CORRUPT);
    return cfg;
}

const char* srt_source_get_name(void*) {
    return "IglooHub Ultra-Low-Latency SRT";
}

void srt_source_defaults(obs_data_t* settings) {
    obs_data_set_default_int(settings, PROP_MODE, 0); // Listener
    obs_data_set_default_string(settings, PROP_HOST, "0.0.0.0");
    obs_data_set_default_int(settings, PROP_PORT, 9000);
    obs_data_set_default_int(settings, PROP_LATENCY, 60);
    obs_data_set_default_int(settings, PROP_SMOOTH_BUFFER, 60);
    obs_data_set_default_string(settings, PROP_STREAM_ID, "");
    obs_data_set_default_string(settings, PROP_PASSPHRASE, "");
    obs_data_set_default_int(settings, PROP_DECODE_BACKEND, 0); // Auto (DXVA2 for HEVC, D3D11VA for H.264)
    obs_data_set_default_bool(settings, PROP_HW_DECODE, true);
    obs_data_set_default_bool(settings, PROP_ENABLE_AUDIO, true);
    obs_data_set_default_bool(settings, PROP_HOLD_LAST, false);
    obs_data_set_default_bool(settings, PROP_DROP_CORRUPT, true);
}

bool on_restart_clicked(obs_properties_t*, obs_property_t*, void* data) {
    auto* ctx = static_cast<SrtSourceContext*>(data);
    if (ctx && ctx->receiver) {
        ctx->receiver->restart();
    }
    return false;
}

obs_properties_t* srt_source_properties(void* data) {
    obs_properties_t* props = obs_properties_create();
    const auto* ctx = static_cast<const SrtSourceContext*>(data);
    const int hint_port = (ctx && ctx->last_port >= 1024 && ctx->last_port <= 65535) ? ctx->last_port : 9000;
    const std::string lan_ip = detect_lan_ipv4();
    const std::string phone_hint = lan_ip.empty()
        ? ("IglooCaster Phone SRT URL: srt://<PC-IP>:" + std::to_string(hint_port))
        : ("IglooCaster Phone SRT URL: srt://" + lan_ip + ":" + std::to_string(hint_port));
    obs_properties_add_text(props, "srt_phone_hint", phone_hint.c_str(), OBS_TEXT_INFO);

    obs_property_t* mode = obs_properties_add_list(
        props, PROP_MODE, "SRT Mode",
        OBS_COMBO_TYPE_LIST, OBS_COMBO_FORMAT_INT
    );
    obs_property_list_add_int(mode, "Listener (Phone / IglooCaster connects to this PC)", 0);
    obs_property_list_add_int(mode, "Caller (Pull from remote SRT server)", 1);

    obs_properties_add_text(props, PROP_HOST, "Bind / Remote IP (0.0.0.0 for Listener)", OBS_TEXT_DEFAULT);
    obs_properties_add_int(props, PROP_PORT, "UDP Port (e.g. 9000, 9001, ...)", 1024, 65535, 1);
    obs_properties_add_int_slider(props, PROP_LATENCY, "SRT Latency (ms)", 10, 500, 5);
    obs_property_t* smooth_prop = obs_properties_add_int_slider(
        props, PROP_SMOOTH_BUFFER, "Smooth Buffer / Jitter Pacing (ms)", 0, 500, 10
    );
    obs_property_set_long_description(
        smooth_prop,
        "0 ms = unbuffered lowest latency; 50-120 ms = smooth consistent low latency; "
        "150-300 ms = maximum Wi-Fi stability."
    );
    obs_properties_add_text(props, PROP_STREAM_ID, "Stream ID (Optional, Caller mode)", OBS_TEXT_DEFAULT);
    obs_properties_add_text(props, PROP_PASSPHRASE, "Passphrase (Optional, 10-79 chars)", OBS_TEXT_PASSWORD);
    obs_property_t* dec_prop = obs_properties_add_list(
        props, PROP_DECODE_BACKEND, "Video Decoder (GPU / CPU)",
        OBS_COMBO_TYPE_LIST, OBS_COMBO_FORMAT_INT
    );
    obs_property_list_add_int(dec_prop, "Auto (GPU — DXVA2 for HEVC, D3D11VA for H.264)", 0);
    obs_property_list_add_int(dec_prop, "GPU — DXVA2 (AMD Polaris / RX 400-500 HEVC Safe)", 1);
    obs_property_list_add_int(dec_prop, "GPU — D3D11VA (Direct3D 11 + DPB Fix)", 2);
    obs_property_list_add_int(dec_prop, "CPU — Multi-Threaded Software (Zero GPU Artifacts)", 3);
    obs_property_set_long_description(
        dec_prop,
        "AMD RX 400/500 (Polaris UVD 6.3) has D3D11VA HEVC DPB bugs with MediaTek streams. "
        "Auto uses DXVA2 + extra_hw_frames=8 + no LOW_DELAY flag on HEVC for clean GPU decoding. "
        "Choose CPU Multi-Threaded Software if any driver-level HEVC artifacts still appear."
    );
    obs_properties_add_bool(props, PROP_ENABLE_AUDIO, "Receive Audio (Uncheck for Video-Only Ultra-Low Latency)");
    obs_properties_add_bool(props, PROP_HOLD_LAST, "Hold Last Frame on Disconnect");
    obs_properties_add_bool(props, PROP_DROP_CORRUPT, "Suppress Corrupt Frames (Zero Smearing / Wait for Keyframe)");
    obs_properties_add_button(props, PROP_RESTART, "Reconnect / Reset Listener", on_restart_clicked);

    return props;
}

void* srt_source_create(obs_data_t* settings, obs_source_t* source) {
    auto* ctx = new SrtSourceContext();
    ctx->source = source;
    const igloo_srt::SrtReceiverConfig cfg = read_config(settings);
    ctx->last_port = cfg.port;
    obs_source_set_async_unbuffered(ctx->source, cfg.smooth_buffer_ms == 0);
    ctx->receiver = std::make_unique<igloo_srt::SrtReceiver>(source);
    ctx->receiver->start(cfg);
    return ctx;
}

void srt_source_destroy(void* data) {
    auto* ctx = static_cast<SrtSourceContext*>(data);
    if (!ctx) return;
    if (ctx->receiver) {
        ctx->receiver->stop();
    }
    delete ctx;
}

void srt_source_update(void* data, obs_data_t* settings) {
    auto* ctx = static_cast<SrtSourceContext*>(data);
    if (!ctx || !ctx->receiver) return;
    const igloo_srt::SrtReceiverConfig cfg = read_config(settings);
    ctx->last_port = cfg.port;
    obs_source_set_async_unbuffered(ctx->source, cfg.smooth_buffer_ms == 0);
    ctx->receiver->start(cfg);
}

obs_source_info make_srt_source_info() {
    obs_source_info info{};
    info.id = "igloohub_ultra_srt_source";
    info.type = OBS_SOURCE_TYPE_INPUT;
    info.output_flags = OBS_SOURCE_ASYNC_VIDEO | OBS_SOURCE_AUDIO | OBS_SOURCE_DO_NOT_DUPLICATE;
    info.get_name = srt_source_get_name;
    info.create = srt_source_create;
    info.destroy = srt_source_destroy;
    info.update = srt_source_update;
    info.get_defaults = srt_source_defaults;
    info.get_properties = srt_source_properties;
    return info;
}

} // namespace

bool obs_module_load(void) {
    obs_source_info info = make_srt_source_info();
    obs_register_source(&info);
    blog(LOG_INFO, "[igloohub-srt] IglooHub Ultra-Low-Latency SRT Receiver v1.0.0 loaded");
    return true;
}

void obs_module_unload(void) {
    blog(LOG_INFO, "[igloohub-srt] IglooHub Ultra-Low-Latency SRT Receiver unloaded");
}
