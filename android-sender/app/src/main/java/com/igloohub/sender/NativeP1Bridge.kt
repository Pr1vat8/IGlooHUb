package com.igloohub.sender

import java.nio.ByteBuffer

object NativeP1Bridge {
    const val STREAM_VIDEO = 0x01
    const val STREAM_GAME_AUDIO = 0x02
    const val STREAM_MIC_AUDIO = 0x03
    const val STREAM_TELEMETRY = 0x04

    const val FLAG_KEYFRAME = 1 shl 0
    const val FLAG_H265 = 1 shl 1
    const val FLAG_OPUS = 1 shl 2

    init {
        System.loadLibrary("igloohub_p1")
    }

    external fun nativeStart(slot: Int, lanHost: String, port: Int, preferLan: Boolean = false)
    external fun nativeStop()
    external fun nativePushDirectBuffer(
        streamType: Int,
        flags: Int,
        ptsUs: Long,
        directBuffer: ByteBuffer,
        offset: Int,
        length: Int
    )
    external fun nativeActiveTransport(): Int
    external fun nativeConsumeIdrRequest(): Boolean
}
