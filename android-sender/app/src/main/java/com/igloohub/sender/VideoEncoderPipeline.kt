package com.igloohub.sender

import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.media.projection.MediaProjection
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread

/**
 * Zero-copy hardware H.265 (with H.264 fallback) video pipeline:
 *   MediaProjection -> VirtualDisplay -> MediaCodec.createInputSurface() -> Direct ByteBuffer -> C++ P1Transport
 */
class VideoEncoderPipeline(
    private val width: Int = 1920,
    private val height: Int = 1080,
    private val fps: Int = 60,
    private val bitrateBps: Int = 35_000_000,
    private val preferHevc: Boolean = true
) {
    private var codec: MediaCodec? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var handlerThread: HandlerThread? = null
    private var isHevc = preferHevc

    fun start(projection: MediaProjection, densityDpi: Int) {
        val mime = if (preferHevc) MediaFormat.MIMETYPE_VIDEO_HEVC else MediaFormat.MIMETYPE_VIDEO_AVC
        val encoder = try {
            isHevc = preferHevc
            MediaCodec.createEncoderByType(mime)
        } catch (_: Exception) {
            isHevc = false
            MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
        }

        val format = MediaFormat.createVideoFormat(
            if (isHevc) MediaFormat.MIMETYPE_VIDEO_HEVC else MediaFormat.MIMETYPE_VIDEO_AVC,
            width,
            height
        ).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
            setInteger(MediaFormat.KEY_BIT_RATE, bitrateBps)
            setInteger(MediaFormat.KEY_FRAME_RATE, fps)
            setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1) // 1s IDR for instant POV switching
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                setInteger(MediaFormat.KEY_LOW_LATENCY, 1)
            }
            setInteger(MediaFormat.KEY_PRIORITY, 0) // Real-time encoder priority
        }

        handlerThread = HandlerThread("IglooHubVideoEnc").apply { start() }
        val handler = Handler(handlerThread!!.looper)

        encoder.setCallback(object : MediaCodec.Callback() {
            override fun onInputBufferAvailable(mc: MediaCodec, index: Int) = Unit

            override fun onOutputBufferAvailable(mc: MediaCodec, index: Int, info: MediaCodec.BufferInfo) {
                val outBuf = mc.getOutputBuffer(index)
                if (outBuf != null && info.size > 0) {
                    var flags = if (isHevc) NativeP1Bridge.FLAG_H265 else 0
                    val isKey = (info.flags and (MediaCodec.BUFFER_FLAG_KEY_FRAME or MediaCodec.BUFFER_FLAG_CODEC_CONFIG)) != 0
                    if (isKey) flags = flags or NativeP1Bridge.FLAG_KEYFRAME
                    NativeP1Bridge.nativePushDirectBuffer(
                        NativeP1Bridge.STREAM_VIDEO,
                        flags,
                        info.presentationTimeUs,
                        outBuf,
                        info.offset,
                        info.size
                    )
                }
                mc.releaseOutputBuffer(index, false)
            }

            override fun onError(mc: MediaCodec, e: MediaCodec.CodecException) = Unit
            override fun onOutputFormatChanged(mc: MediaCodec, format: MediaFormat) = Unit
        }, handler)

        encoder.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        val inputSurface = encoder.createInputSurface()
        encoder.start()

        virtualDisplay = projection.createVirtualDisplay(
            "IglooHubPOV",
            width,
            height,
            densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            inputSurface,
            null,
            handler
        )
        codec = encoder
    }

    /** Triggers an immediate hardware IDR keyframe when requested by IglooHub or OBS. */
    fun requestSyncFrame() {
        val params = Bundle().apply { putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0) }
        try { codec?.setParameters(params) } catch (_: Exception) {}
    }

    fun stop() {
        try { virtualDisplay?.release() } catch (_: Exception) {}
        try { codec?.stop(); codec?.release() } catch (_: Exception) {}
        handlerThread?.quitSafely()
        virtualDisplay = null
        codec = null
        handlerThread = null
    }
}
