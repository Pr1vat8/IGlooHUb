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
 * Zero-copy hardware H.265 (with H.264 fallback) video pipeline supporting
 * DouWan / ApowerMirror-style automatic Portrait <-> Landscape reconfiguration
 * without tearing down MediaProjection.
 */
class VideoEncoderPipeline(
    private val maxLongSide: Int = 1920,
    private val fps: Int = 60,
    private val bitrateBps: Int = 35_000_000,
    private val preferHevc: Boolean = true
) {
    private var projection: MediaProjection? = null
    private var codec: MediaCodec? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var handlerThread: HandlerThread? = null
    private var isHevc = preferHevc
    private var currentW = 0
    private var currentH = 0
    private var currentDpi = 320
    private var cachedConfig: ByteArray? = null

    private fun align16(v: Int): Int = maxOf(64, (v / 16) * 16)

    private fun computeSize(displayW: Int, displayH: Int): Pair<Int, Int> {
        val longSide = maxOf(displayW, displayH).coerceAtLeast(1)
        val scale = minOf(1.0f, maxLongSide.toFloat() / longSide.toFloat())
        return align16((displayW * scale).toInt()) to align16((displayH * scale).toInt())
    }

    @Synchronized
    fun start(proj: MediaProjection, displayWidth: Int, displayHeight: Int, densityDpi: Int) {
        projection = proj
        currentDpi = densityDpi
        val (w, h) = computeSize(displayWidth, displayHeight)
        startInternal(w, h)
    }

    /** Seamlessly reconfigures encoder + VirtualDisplay on Portrait <-> Landscape rotation. */
    @Synchronized
    fun onDisplaySizeChanged(displayWidth: Int, displayHeight: Int, densityDpi: Int) {
        if (projection == null) return
        currentDpi = densityDpi
        val (w, h) = computeSize(displayWidth, displayHeight)
        if (w == currentW && h == currentH) return
        stopEncoderOnly()
        startInternal(w, h)
    }

    private fun startInternal(width: Int, height: Int) {
        val proj = projection ?: return
        currentW = width
        currentH = height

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
            setInteger(MediaFormat.KEY_BITRATE_MODE, MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_VBR)
            setInteger(MediaFormat.KEY_FRAME_RATE, fps)
            setInteger(MediaFormat.KEY_OPERATING_RATE, fps)
            setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
            setInteger(MediaFormat.KEY_PREPEND_HEADER_TO_SYNC_FRAMES, 1)
            setInteger(MediaFormat.KEY_REPEAT_PREVIOUS_FRAME_AFTER, 100_000) // 100ms repeat on static screens
            if (isHevc) {
                setInteger(MediaFormat.KEY_PROFILE, MediaCodecInfo.CodecProfileLevel.HEVCProfileMain)
            } else {
                setInteger(MediaFormat.KEY_PROFILE, MediaCodecInfo.CodecProfileLevel.AVCProfileHigh)
                setInteger(MediaFormat.KEY_LEVEL, MediaCodecInfo.CodecProfileLevel.AVCLevel51)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                setInteger(MediaFormat.KEY_LOW_LATENCY, 1)
            }
            setInteger(MediaFormat.KEY_PRIORITY, 0)
        }

        if (handlerThread == null) {
            handlerThread = HandlerThread("IglooHubVideoEnc").apply { start() }
        }
        val handler = Handler(handlerThread!!.looper)

        encoder.setCallback(object : MediaCodec.Callback() {
            override fun onInputBufferAvailable(mc: MediaCodec, index: Int) = Unit

            override fun onOutputBufferAvailable(mc: MediaCodec, index: Int, info: MediaCodec.BufferInfo) {
                val outBuf = mc.getOutputBuffer(index)
                if (outBuf != null && info.size > 0) {
                    var flags = if (isHevc) NativeP1Bridge.FLAG_H265 else 0
                    val isConfig = (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0
                    val isKey = (info.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME) != 0

                    if (isConfig) {
                        val copy = ByteArray(info.size)
                        outBuf.position(info.offset)
                        outBuf.get(copy, 0, info.size)
                        cachedConfig = copy
                        flags = flags or NativeP1Bridge.FLAG_KEYFRAME
                        NativeP1Bridge.nativePushDirectBuffer(
                            NativeP1Bridge.STREAM_VIDEO,
                            flags,
                            info.presentationTimeUs,
                            outBuf,
                            info.offset,
                            info.size
                        )
                    } else {
                        if (isKey) {
                            flags = flags or NativeP1Bridge.FLAG_KEYFRAME
                            // Always replay SPS/PPS/VPS before every IDR keyframe so late-joining OBS locks on in <1s
                            cachedConfig?.let { cfg ->
                                val cfgBuf = java.nio.ByteBuffer.allocateDirect(cfg.size)
                                cfgBuf.put(cfg)
                                cfgBuf.flip()
                                NativeP1Bridge.nativePushDirectBuffer(
                                    NativeP1Bridge.STREAM_VIDEO,
                                    flags,
                                    info.presentationTimeUs,
                                    cfgBuf,
                                    0,
                                    cfg.size
                                )
                            }
                        }
                        NativeP1Bridge.nativePushDirectBuffer(
                            NativeP1Bridge.STREAM_VIDEO,
                            flags,
                            info.presentationTimeUs,
                            outBuf,
                            info.offset,
                            info.size
                        )
                    }
                }
                mc.releaseOutputBuffer(index, false)
            }

            override fun onError(mc: MediaCodec, e: MediaCodec.CodecException) = Unit
            override fun onOutputFormatChanged(mc: MediaCodec, format: MediaFormat) = Unit
        }, handler)

        encoder.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        val inputSurface = encoder.createInputSurface()
        encoder.start()

        virtualDisplay = proj.createVirtualDisplay(
            "IglooHubMirror",
            width,
            height,
            currentDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            inputSurface,
            null,
            handler
        )
        codec = encoder
    }

    fun requestSyncFrame() {
        val params = Bundle().apply { putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0) }
        try { codec?.setParameters(params) } catch (_: Exception) {}
    }

    private fun stopEncoderOnly() {
        try { virtualDisplay?.release() } catch (_: Exception) {}
        try { codec?.stop(); codec?.release() } catch (_: Exception) {}
        virtualDisplay = null
        codec = null
        cachedConfig = null
    }

    @Synchronized
    fun stop() {
        stopEncoderOnly()
        handlerThread?.quitSafely()
        handlerThread = null
        projection = null
        currentW = 0
        currentH = 0
    }
}
