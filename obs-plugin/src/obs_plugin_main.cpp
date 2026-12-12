#include "pov_hub.hpp"

#ifdef _WIN32
#include <winsock2.h>
#endif

OBS_DECLARE_MODULE()
OBS_MODULE_USE_DEFAULT_LOCALE("igloohub-mobile-pov", "en-US")

namespace {

struct SwitcherContext {
    obs_source_t* source = nullptr;
    uint32_t width = 1920;
    uint32_t height = 1080;
};

const char* switcher_get_name(void*) {
    return "IglooHub Mobile POV Switcher (0ms Cut)";
}

void* switcher_create(obs_data_t* settings, obs_source_t* source) {
    auto* ctx = new SwitcherContext();
    ctx->source = source;
    const char* ws = obs_data_get_string(settings, "signaling_url");
    if (ws && *ws) igloohub::PovHub::instance().set_signaling_url(ws);
    return ctx;
}

void switcher_destroy(void* data) {
    delete static_cast<SwitcherContext*>(data);
}

void switcher_update(void* data, obs_data_t* settings) {
    (void)data;
    const char* ws = obs_data_get_string(settings, "signaling_url");
    if (ws && *ws) igloohub::PovHub::instance().set_signaling_url(ws);
    const int manual_slot = static_cast<int>(obs_data_get_int(settings, "active_slot"));
    if (manual_slot >= 0 && manual_slot <= igloohub::kMobileSlotCount) {
        igloohub::PovHub::instance().cut_to_slot(manual_slot);
    }
}

obs_properties_t* switcher_properties(void*) {
    obs_properties_t* props = obs_properties_create();
    obs_properties_add_text(props, "signaling_url", "IglooHub Signaling WebSocket URL", OBS_TEXT_DEFAULT);
    obs_properties_add_int(props, "active_slot", "Active POV Slot (0 = Off, 1-8)", 0, igloohub::kMobileSlotCount, 1);
    return props;
}

uint32_t switcher_width(void* data) {
    return static_cast<SwitcherContext*>(data)->width;
}

uint32_t switcher_height(void* data) {
    return static_cast<SwitcherContext*>(data)->height;
}

void switcher_render(void* data, gs_effect_t* effect) {
    auto* ctx = static_cast<SwitcherContext*>(data);
    const auto frame = igloohub::PovHub::instance().active_frame_gfx();
    if (!frame.texture) return;

    ctx->width = frame.width ? frame.width : 1920;
    ctx->height = frame.height ? frame.height : 1080;

    gs_effect_set_texture(gs_effect_get_param_by_name(effect, "image"), frame.texture);
    gs_draw_sprite(frame.texture, 0, ctx->width, ctx->height);
}

struct SlotContext {
    obs_source_t* source = nullptr;
    int slot = 1;
    bool mic_only = false;
    uint32_t width = 1920;
    uint32_t height = 1080;
};

const char* slot_video_name(void*) { return "IglooHub Mobile POV Slot (Video + Game Audio)"; }
const char* slot_mic_name(void*) { return "IglooHub Mobile POV Mic (Separate Mic Track)"; }

void* slot_create_common(obs_data_t* settings, obs_source_t* source, bool mic_only) {
    auto* ctx = new SlotContext();
    ctx->source = source;
    ctx->mic_only = mic_only;
    ctx->slot = static_cast<int>(obs_data_get_int(settings, "slot"));
    if (ctx->slot < 1 || ctx->slot > igloohub::kMobileSlotCount) ctx->slot = 1;
    if (auto* pipe = igloohub::PovHub::instance().slot(ctx->slot)) {
        if (mic_only) pipe->mic_source.store(source, std::memory_order_release);
        else pipe->video_source.store(source, std::memory_order_release);
    }
    return ctx;
}

void* slot_video_create(obs_data_t* s, obs_source_t* src) { return slot_create_common(s, src, false); }
void* slot_mic_create(obs_data_t* s, obs_source_t* src) { return slot_create_common(s, src, true); }

void slot_destroy(void* data) {
    auto* ctx = static_cast<SlotContext*>(data);
    if (auto* pipe = igloohub::PovHub::instance().slot(ctx->slot)) {
        if (ctx->mic_only) pipe->mic_source.store(nullptr, std::memory_order_release);
        else pipe->video_source.store(nullptr, std::memory_order_release);
    }
    delete ctx;
}

obs_properties_t* slot_properties(void*) {
    obs_properties_t* props = obs_properties_create();
    obs_properties_add_int(props, "slot", "Phone Slot (1-8)", 1, igloohub::kMobileSlotCount, 1);
    return props;
}

void slot_render(void* data, gs_effect_t* effect) {
    auto* ctx = static_cast<SlotContext*>(data);
    auto* pipe = igloohub::PovHub::instance().slot(ctx->slot);
    if (!pipe) return;
    const auto frame = pipe->video.latest_frame_gfx();
    if (!frame.texture) return;

    ctx->width = frame.width ? frame.width : 1920;
    ctx->height = frame.height ? frame.height : 1080;
    gs_effect_set_texture(gs_effect_get_param_by_name(effect, "image"), frame.texture);
    gs_draw_sprite(frame.texture, 0, ctx->width, ctx->height);
}

uint32_t slot_width(void* data) { return static_cast<SlotContext*>(data)->width; }
uint32_t slot_height(void* data) { return static_cast<SlotContext*>(data)->height; }

} // namespace

bool obs_module_load(void) {
#ifdef _WIN32
    WSADATA wsa{};
    WSAStartup(MAKEWORD(2, 2), &wsa);
#endif
    igloohub::PovHub::instance().start_all();

    obs_source_info switcher{};
    switcher.id = "igloohub_mobile_pov_switcher";
    switcher.type = OBS_SOURCE_TYPE_INPUT;
    switcher.output_flags = OBS_SOURCE_VIDEO | OBS_SOURCE_CUSTOM_DRAW;
    switcher.get_name = switcher_get_name;
    switcher.create = switcher_create;
    switcher.destroy = switcher_destroy;
    switcher.update = switcher_update;
    switcher.get_properties = switcher_properties;
    switcher.get_width = switcher_width;
    switcher.get_height = switcher_height;
    switcher.video_render = switcher_render;
    obs_register_source(&switcher);

    obs_source_info slot_video{};
    slot_video.id = "igloohub_mobile_slot_source";
    slot_video.type = OBS_SOURCE_TYPE_INPUT;
    slot_video.output_flags = OBS_SOURCE_VIDEO | OBS_SOURCE_AUDIO | OBS_SOURCE_CUSTOM_DRAW;
    slot_video.get_name = slot_video_name;
    slot_video.create = slot_video_create;
    slot_video.destroy = slot_destroy;
    slot_video.get_properties = slot_properties;
    slot_video.get_width = slot_width;
    slot_video.get_height = slot_height;
    slot_video.video_render = slot_render;
    obs_register_source(&slot_video);

    obs_source_info slot_mic{};
    slot_mic.id = "igloohub_mobile_mic_source";
    slot_mic.type = OBS_SOURCE_TYPE_INPUT;
    slot_mic.output_flags = OBS_SOURCE_AUDIO;
    slot_mic.get_name = slot_mic_name;
    slot_mic.create = slot_mic_create;
    slot_mic.destroy = slot_destroy;
    slot_mic.get_properties = slot_properties;
    obs_register_source(&slot_mic);

    return true;
}

void obs_module_unload(void) {
    igloohub::PovHub::instance().stop_all();
#ifdef _WIN32
    WSACleanup();
#endif
}
