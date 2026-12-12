#ifdef _WIN32
#include <winsock2.h>
#endif

#include "pov_hub.hpp"

OBS_DECLARE_MODULE()
OBS_MODULE_USE_DEFAULT_LOCALE("igloohub-mobile-pov", "en-US")

namespace {

struct SwitcherContext {
    obs_source_t* source = nullptr;
};

const char* switcher_get_name(void*) {
    return "IglooHub Phone Mirror & POV Switcher";
}

void switcher_defaults(obs_data_t* settings) {
    obs_data_set_default_int(settings, "active_slot", 1);
}

void* switcher_create(obs_data_t* settings, obs_source_t* source) {
    auto* ctx = new SwitcherContext();
    ctx->source = source;
    igloohub::PovHub::instance().set_switcher_source(source);
    const char* ws = obs_data_get_string(settings, "signaling_url");
    if (ws && *ws) igloohub::PovHub::instance().set_signaling_url(ws);
    const int s = static_cast<int>(obs_data_get_int(settings, "active_slot"));
    igloohub::PovHub::instance().cut_to_slot(s >= 0 && s <= igloohub::kMobileSlotCount ? s : 1);
    return ctx;
}

void switcher_destroy(void* data) {
    auto* ctx = static_cast<SwitcherContext*>(data);
    igloohub::PovHub::instance().set_switcher_source(nullptr);
    delete ctx;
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
    obs_properties_add_int(props, "active_slot", "Active Phone Slot (1-8, 0 = Off)", 0, igloohub::kMobileSlotCount, 1);
    obs_properties_add_text(props, "signaling_url", "IglooHub Signaling URL (Optional for USB/LAN Mirror)", OBS_TEXT_DEFAULT);
    return props;
}

struct SlotContext {
    obs_source_t* source = nullptr;
    int slot = 1;
    bool mic_only = false;
};

const char* slot_video_name(void*) { return "IglooHub Phone Mirror Slot (Video + Game Audio)"; }
const char* slot_mic_name(void*) { return "IglooHub Phone Mic Slot (Separate Mic Track)"; }

void slot_defaults(obs_data_t* settings) {
    obs_data_set_default_int(settings, "slot", 1);
}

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
    switcher.output_flags = OBS_SOURCE_ASYNC_VIDEO | OBS_SOURCE_AUDIO | OBS_SOURCE_DO_NOT_DUPLICATE;
    switcher.get_name = switcher_get_name;
    switcher.get_defaults = switcher_defaults;
    switcher.create = switcher_create;
    switcher.destroy = switcher_destroy;
    switcher.update = switcher_update;
    switcher.get_properties = switcher_properties;
    obs_register_source(&switcher);

    obs_source_info slot_video{};
    slot_video.id = "igloohub_mobile_slot_source";
    slot_video.type = OBS_SOURCE_TYPE_INPUT;
    slot_video.output_flags = OBS_SOURCE_ASYNC_VIDEO | OBS_SOURCE_AUDIO | OBS_SOURCE_DO_NOT_DUPLICATE;
    slot_video.get_name = slot_video_name;
    slot_video.get_defaults = slot_defaults;
    slot_video.create = slot_video_create;
    slot_video.destroy = slot_destroy;
    slot_video.get_properties = slot_properties;
    obs_register_source(&slot_video);

    obs_source_info slot_mic{};
    slot_mic.id = "igloohub_mobile_mic_source";
    slot_mic.type = OBS_SOURCE_TYPE_INPUT;
    slot_mic.output_flags = OBS_SOURCE_AUDIO | OBS_SOURCE_DO_NOT_DUPLICATE;
    slot_mic.get_name = slot_mic_name;
    slot_mic.get_defaults = slot_defaults;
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
