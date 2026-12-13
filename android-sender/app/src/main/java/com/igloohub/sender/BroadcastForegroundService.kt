package com.igloohub.sender

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.display.DisplayManager
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.net.wifi.WifiManager
import android.os.BatteryManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.view.Display
import android.view.WindowManager
import androidx.core.content.ContextCompat
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class BroadcastForegroundService : Service() {
    private var projection: MediaProjection? = null
    private var videoPipeline: VideoEncoderPipeline? = null
    private var gameAudio: GameAudioCapture? = null
    private var signalWs: WebSocket? = null
    private var displayManager: DisplayManager? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private val http = OkHttpClient.Builder().pingInterval(20, TimeUnit.SECONDS).build()
    private val telemetryExec = Executors.newSingleThreadScheduledExecutor()

    private fun currentDisplayBounds(): Triple<Int, Int, Int> {
        val dpi = resources.displayMetrics.densityDpi
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val wm = getSystemService(WindowManager::class.java)
            val bounds = wm?.maximumWindowMetrics?.bounds
            if (bounds != null && bounds.width() > 0 && bounds.height() > 0) {
                return Triple(bounds.width(), bounds.height(), dpi)
            }
        }
        val dm = resources.displayMetrics
        return Triple(dm.widthPixels, dm.heightPixels, dpi)
    }

    private val displayListener = object : DisplayManager.DisplayListener {
        override fun onDisplayAdded(displayId: Int) = Unit
        override fun onDisplayRemoved(displayId: Int) = Unit
        override fun onDisplayChanged(displayId: Int) {
            if (displayId != Display.DEFAULT_DISPLAY) return
            val (w, h, dpi) = currentDisplayBounds()
            videoPipeline?.onDisplaySizeChanged(w, h, dpi)
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopSelf()
            return START_NOT_STICKY
        }

        val slot = intent?.getIntExtra(EXTRA_SLOT, 1)?.coerceIn(1, 8) ?: 1
        val signalUrl = intent?.getStringExtra(EXTRA_SIGNAL_URL).orEmpty()
        val lanHost = intent?.getStringExtra(EXTRA_LAN_HOST).orEmpty()
        val preferLan = intent?.getBooleanExtra(EXTRA_PREFER_LAN, false) ?: false
        val bitrateMbps = intent?.getIntExtra(EXTRA_BITRATE_MBPS, 60) ?: 60
        val useHevc = intent?.getBooleanExtra(EXTRA_USE_HEVC, false) ?: false
        val resultCode = intent?.getIntExtra(EXTRA_RESULT_CODE, 0) ?: 0
        val resultData = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            intent?.getParcelableExtra(EXTRA_RESULT_DATA, Intent::class.java)
        } else {
            @Suppress("DEPRECATION")
            intent?.getParcelableExtra(EXTRA_RESULT_DATA)
        }

        if (resultData == null || resultCode != Activity.RESULT_OK) {
            stopSelf()
            return START_NOT_STICKY
        }

        startAsForeground(slot)
        acquireLowLatencyLocks()

        val mpm = getSystemService(MediaProjectionManager::class.java)
        projection = mpm.getMediaProjection(resultCode, resultData)

        NativeP1Bridge.nativeStart(slot, lanHost, 19000 + slot, preferLan)

        projection?.let { proj ->
            val mainHandler = Handler(Looper.getMainLooper())
            // Required on Android 14+ (API 34/35) before createVirtualDisplay()
            proj.registerCallback(object : MediaProjection.Callback() {
                override fun onStop() {
                    stopSelf()
                }
            }, mainHandler)

            val (w, h, dpi) = currentDisplayBounds()
            videoPipeline = VideoEncoderPipeline(
                bitrateBps = bitrateMbps * 1_000_000,
                preferHevc = useHevc
            ).apply {
                start(proj, w, h, dpi)
            }
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                try {
                    gameAudio = GameAudioCapture(proj).apply { start() }
                } catch (_: Exception) {}
            }
            displayManager = getSystemService(DisplayManager::class.java)
            displayManager?.registerDisplayListener(displayListener, mainHandler)
        }

        // Poll native P1 control channel for instant OBS IDR keyframe requests (200ms)
        telemetryExec.scheduleAtFixedRate({
            if (NativeP1Bridge.nativeConsumeIdrRequest()) {
                videoPipeline?.requestSyncFrame()
            }
        }, 150, 200, TimeUnit.MILLISECONDS)

        if (signalUrl.isNotBlank()) {
            connectSignaling(signalUrl, slot, bitrateMbps, useHevc)
        }

        return START_NOT_STICKY
    }

    private fun acquireLowLatencyLocks() {
        try {
            val wm = applicationContext.getSystemService(WifiManager::class.java)
            val lockMode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                WifiManager.WIFI_MODE_FULL_LOW_LATENCY
            } else {
                @Suppress("DEPRECATION")
                WifiManager.WIFI_MODE_FULL_HIGH_PERF
            }
            wifiLock = wm?.createWifiLock(lockMode, "IglooHub:5GHzLowLatency")?.apply {
                setReferenceCounted(false)
                acquire()
            }
        } catch (_: Exception) {}

        try {
            val pm = getSystemService(PowerManager::class.java)
            wakeLock = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "IglooHub:BroadcastWake")?.apply {
                setReferenceCounted(false)
                acquire(6 * 60 * 60 * 1000L) // 6h safety cap
            }
        } catch (_: Exception) {}
    }

    private fun startAsForeground(slot: Int) {
        val channelId = "igloohub_pov_capture"
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(channelId, "IglooHub POV Capture", NotificationManager.IMPORTANCE_LOW)
        )
        val notif = Notification.Builder(this, channelId)
            .setContentTitle("IglooHub POV Slot $slot Live")
            .setContentText("Hardware H.265 + Dual Audio capture active")
            .setSmallIcon(android.R.drawable.ic_menu_camera)
            .build()

        val hasMic = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && hasMic) {
            startForeground(
                1001,
                notif,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
            )
        } else {
            startForeground(1001, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
        }
    }

    private fun connectSignaling(url: String, slot: Int, bitrateMbps: Int, useHevc: Boolean) {
        val req = Request.Builder().url(url).build()
        signalWs = http.newWebSocket(req, object : WebSocketListener() {
            override fun onMessage(webSocket: WebSocket, text: String) {
                try {
                    val obj = JSONObject(text)
                    if (obj.optString("type") == "keyframe_request") {
                        videoPipeline?.requestSyncFrame()
                    }
                } catch (_: Exception) {}
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = Unit
        })

        // Emit lightweight telemetry every 2 seconds to IglooHub Mobile POV dashboard
        telemetryExec.scheduleAtFixedRate({
            val transport = when (NativeP1Bridge.nativeActiveTransport()) {
                1 -> "usb"
                2 -> "lan"
                3 -> "wan"
                else -> "wan"
            }
            val bm = getSystemService(BatteryManager::class.java)
            val battery = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
            val payload = JSONObject()
                .put("type", "telemetry")
                .put("slot", slot)
                .put("transport", transport)
                .put("codec", if (useHevc) "h265" else "h264")
                .put("bitrateKbps", bitrateMbps * 1000)
                .put("fps", 60)
                .put("deviceName", Build.MODEL)
                .put("batteryPct", battery)
            signalWs?.send(payload.toString())
        }, 1, 2, TimeUnit.SECONDS)
    }

    override fun onDestroy() {
        try { displayManager?.unregisterDisplayListener(displayListener) } catch (_: Exception) {}
        try { if (wifiLock?.isHeld == true) wifiLock?.release() } catch (_: Exception) {}
        try { if (wakeLock?.isHeld == true) wakeLock?.release() } catch (_: Exception) {}
        wifiLock = null
        wakeLock = null
        telemetryExec.shutdownNow()
        signalWs?.close(1000, "Stopped")
        gameAudio?.stop()
        videoPipeline?.stop()
        NativeP1Bridge.nativeStop()
        projection?.stop()
        super.onDestroy()
    }

    companion object {
        const val ACTION_STOP = "com.igloohub.sender.STOP"
        const val EXTRA_SLOT = "slot"
        const val EXTRA_SIGNAL_URL = "signal_url"
        const val EXTRA_LAN_HOST = "lan_host"
        const val EXTRA_PREFER_LAN = "prefer_lan"
        const val EXTRA_BITRATE_MBPS = "bitrate_mbps"
        const val EXTRA_USE_HEVC = "use_hevc"
        const val EXTRA_RESULT_CODE = "result_code"
        const val EXTRA_RESULT_DATA = "result_data"
    }
}
