package com.igloohub.sender

import android.annotation.SuppressLint
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioPlaybackCaptureConfiguration
import android.media.AudioRecord
import android.media.projection.MediaProjection
import java.nio.ByteBuffer
import kotlin.concurrent.thread

/**
 * Captures in-game audio via AudioPlaybackCaptureConfiguration (USAGE_GAME / USAGE_MEDIA)
 * into a reusable direct ByteBuffer (zero Kotlin heap allocation per frame) and forwards
 * to the C++ native layer on P1_STREAM_GAME_AUDIO.
 */
class GameAudioCapture(private val projection: MediaProjection) {
    @Volatile private var running = false
    private var recorder: AudioRecord? = null

    @SuppressLint("MissingPermission")
    fun start() {
        val config = AudioPlaybackCaptureConfiguration.Builder(projection)
            .addMatchingUsage(AudioAttributes.USAGE_GAME)
            .addMatchingUsage(AudioAttributes.USAGE_MEDIA)
            .build()

        val format = AudioFormat.Builder()
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setSampleRate(48_000)
            .setChannelMask(AudioFormat.CHANNEL_IN_STEREO)
            .build()

        // 20 ms @ 48 kHz stereo 16-bit = 3840 bytes
        val frameBytes = 3840
        val minBuf = AudioRecord.getMinBufferSize(48_000, AudioFormat.CHANNEL_IN_STEREO, AudioFormat.ENCODING_PCM_16BIT)
        val rec = AudioRecord.Builder()
            .setAudioFormat(format)
            .setBufferSizeInBytes(maxOf(minBuf, frameBytes * 4))
            .setAudioPlaybackCaptureConfig(config)
            .build()

        recorder = rec
        running = true
        rec.startRecording()

        thread(name = "IglooHubGameAudio", priority = Thread.MAX_PRIORITY) {
            val directBuf = ByteBuffer.allocateDirect(frameBytes)
            while (running) {
                directBuf.clear()
                val read = rec.read(directBuf, frameBytes)
                if (read > 0) {
                    val ptsUs = System.nanoTime() / 1000L
                    NativeP1Bridge.nativePushDirectBuffer(
                        NativeP1Bridge.STREAM_GAME_AUDIO,
                        0, // 48 kHz stereo 16-bit PCM
                        ptsUs,
                        directBuf,
                        0,
                        read
                    )
                }
            }
        }
    }

    fun stop() {
        running = false
        try { recorder?.stop(); recorder?.release() } catch (_: Exception) {}
        recorder = null
    }
}
