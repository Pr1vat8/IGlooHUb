#include <jni.h>
#include <memory>
#include <string>
#include "p1_transport.hpp"
#include "audio_engine.hpp"

namespace {
std::unique_ptr<igloohub::android::P1Transport> g_transport;
std::unique_ptr<igloohub::android::MicAudioEngine> g_mic;
}

extern "C" {

JNIEXPORT void JNICALL
Java_com_igloohub_sender_NativeP1Bridge_nativeStart(
    JNIEnv* env, jobject, jint slot, jstring lanHost, jint port, jboolean preferLan
) {
    const char* host_chars = lanHost ? env->GetStringUTFChars(lanHost, nullptr) : nullptr;
    std::string host = host_chars ? host_chars : "";
    if (host_chars) env->ReleaseStringUTFChars(lanHost, host_chars);

    if (!g_transport) g_transport = std::make_unique<igloohub::android::P1Transport>();
    g_transport->start(slot, host, static_cast<uint16_t>(port), preferLan == JNI_TRUE);
    if (!g_mic) g_mic = std::make_unique<igloohub::android::MicAudioEngine>(g_transport.get());
    g_mic->start();
}

JNIEXPORT void JNICALL
Java_com_igloohub_sender_NativeP1Bridge_nativeStop(JNIEnv*, jobject) {
    if (g_mic) g_mic->stop();
    if (g_transport) g_transport->stop();
}

/**
 * Zero-copy direct ByteBuffer submission from MediaCodec / AudioRecord into C++ P1Transport.
 */
JNIEXPORT void JNICALL
Java_com_igloohub_sender_NativeP1Bridge_nativePushDirectBuffer(
    JNIEnv* env, jobject,
    jint streamType, jint flags, jlong ptsUs,
    jobject directBuffer, jint offset, jint length
) {
    if (!g_transport || !directBuffer || length <= 0) return;
    auto* base = static_cast<const uint8_t*>(env->GetDirectBufferAddress(directBuffer));
    if (!base) return;
    g_transport->enqueue(
        static_cast<uint8_t>(streamType),
        static_cast<uint8_t>(flags),
        static_cast<uint64_t>(ptsUs),
        base + offset,
        static_cast<size_t>(length)
    );
}

JNIEXPORT jint JNICALL
Java_com_igloohub_sender_NativeP1Bridge_nativeActiveTransport(JNIEnv*, jobject) {
    return g_transport ? static_cast<jint>(g_transport->active_transport()) : P1_TRANSPORT_OFFLINE;
}

JNIEXPORT jboolean JNICALL
Java_com_igloohub_sender_NativeP1Bridge_nativeConsumeIdrRequest(JNIEnv*, jobject) {
    return (g_transport && g_transport->consume_idr_request()) ? JNI_TRUE : JNI_FALSE;
}

} // extern "C"
