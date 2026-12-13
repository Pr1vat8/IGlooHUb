package com.igloohub.sender

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {
    private lateinit var statusPill: TextView
    private lateinit var pairStatusText: TextView
    private lateinit var lanDiscoveryStatus: TextView
    private lateinit var scanLanBtn: TextView
    private lateinit var signalInput: EditText
    private lateinit var lanInput: EditText
    private lateinit var advancedContainer: LinearLayout
    private lateinit var toggleAdvancedBtn: TextView
    private lateinit var primaryActionBtn: Button
    private lateinit var liveTelemetryCard: LinearLayout
    private lateinit var teleTransport: TextView
    private lateinit var teleCodec: TextView
    private lateinit var teleBattery: TextView

    private val slotButtons = mutableListOf<TextView>()
    private val bitrateButtons = mutableListOf<Pair<Int, TextView>>()
    private val codecButtons = mutableListOf<Pair<Boolean, TextView>>()
    private val modeButtons = mutableListOf<Pair<Boolean, TextView>>()
    private val linkButtons = mutableListOf<Pair<Boolean, TextView>>()
    private val discoveryExec = Executors.newSingleThreadExecutor()

    private var selectedSlot = 1
    private var selectedBitrateMbps = 80
    private var useHevc = false // Default H.264 High Profile (ultra crisp); user can toggle H.265 anytime
    private var fullScreenMirror = true
    private var preferLan = true // Default 5GHz Wireless Priority with automatic USB failover
    private var isLive = false

    private val uiHandler = Handler(Looper.getMainLooper())
    private val telemetryTick = object : Runnable {
        override fun run() {
            if (!isLive) return
            val transport = when (NativeP1Bridge.nativeActiveTransport()) {
                1 -> "USB"
                2 -> "5GHz LAN"
                3 -> "WAN P2P"
                else -> "CLOUD"
            }
            val bm = getSystemService(BatteryManager::class.java)
            val pct = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY) ?: -1
            teleTransport.text = transport
            teleCodec.text = "${if (useHevc) "H.265" else "H.264"} · ${selectedBitrateMbps}M"
            teleBattery.text = if (pct in 0..100) "$pct%" else "--%"
            uiHandler.postDelayed(this, 2000)
        }
    }

    private val requestMicPermission = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { launchSingleAppCapture() }

    private val captureLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK && result.data != null) {
            savePrefs()
            val svc = Intent(this, BroadcastForegroundService::class.java).apply {
                putExtra(BroadcastForegroundService.EXTRA_SLOT, selectedSlot)
                putExtra(BroadcastForegroundService.EXTRA_SIGNAL_URL, signalInput.text.toString().trim())
                putExtra(BroadcastForegroundService.EXTRA_LAN_HOST, lanInput.text.toString().trim())
                putExtra(BroadcastForegroundService.EXTRA_PREFER_LAN, preferLan)
                putExtra(BroadcastForegroundService.EXTRA_BITRATE_MBPS, selectedBitrateMbps)
                putExtra(BroadcastForegroundService.EXTRA_USE_HEVC, useHevc)
                putExtra(BroadcastForegroundService.EXTRA_RESULT_CODE, result.resultCode)
                putExtra(BroadcastForegroundService.EXTRA_RESULT_DATA, result.data)
            }
            startForegroundService(svc)
            setLiveUi(true)
        } else {
            pairStatusText.text = "Capture permission cancelled."
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        statusPill = findViewById(R.id.statusPill)
        pairStatusText = findViewById(R.id.pairStatusText)
        lanDiscoveryStatus = findViewById(R.id.lanDiscoveryStatus)
        scanLanBtn = findViewById(R.id.scanLanBtn)
        signalInput = findViewById(R.id.signalInput)
        lanInput = findViewById(R.id.lanInput)
        advancedContainer = findViewById(R.id.advancedContainer)
        toggleAdvancedBtn = findViewById(R.id.toggleAdvancedBtn)
        primaryActionBtn = findViewById(R.id.primaryActionBtn)
        liveTelemetryCard = findViewById(R.id.liveTelemetryCard)
        teleTransport = findViewById(R.id.teleTransport)
        teleCodec = findViewById(R.id.teleCodec)
        teleBattery = findViewById(R.id.teleBattery)

        loadPrefs()
        buildLinkPills()
        buildModePills()
        buildSlotPills()
        buildCodecPills()
        buildBitratePills()

        scanLanBtn.setOnClickListener { scanForObsPc() }

        toggleAdvancedBtn.setOnClickListener {
            val showing = advancedContainer.visibility == View.VISIBLE
            advancedContainer.visibility = if (showing) View.GONE else View.VISIBLE
            toggleAdvancedBtn.text = if (showing) "Settings" else "Hide"
        }

        primaryActionBtn.setOnClickListener {
            if (isLive) {
                startService(Intent(this, BroadcastForegroundService::class.java).apply {
                    action = BroadcastForegroundService.ACTION_STOP
                })
                setLiveUi(false)
            } else {
                requestMicPermission.launch(Manifest.permission.RECORD_AUDIO)
            }
        }

        applyDeepLink(intent?.data)
        refreshPairStatus()
        scanForObsPc()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        applyDeepLink(intent.data)
        refreshPairStatus()
    }

    override fun onDestroy() {
        uiHandler.removeCallbacks(telemetryTick)
        discoveryExec.shutdownNow()
        super.onDestroy()
    }

    private fun scanForObsPc() {
        lanDiscoveryStatus.text = "Scanning 5GHz LAN for OBS PC..."
        lanDiscoveryStatus.setTextColor(Color.parseColor("#8495AD"))
        discoveryExec.execute {
            val found = LanDiscovery.discover(1200)
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                if (found != null) {
                    lanInput.setText(found.ipAddress)
                    savePrefs()
                    lanDiscoveryStatus.text = "OBS PC Found: ${found.hostName} (${found.ipAddress})"
                    lanDiscoveryStatus.setTextColor(Color.parseColor("#6EE7B7"))
                } else {
                    val savedIp = lanInput.text.toString().trim()
                    if (savedIp.isNotEmpty()) {
                        lanDiscoveryStatus.text = "Saved 5GHz PC: $savedIp (tap Scan to refresh)"
                        lanDiscoveryStatus.setTextColor(Color.parseColor("#38BDF8"))
                    } else {
                        lanDiscoveryStatus.text = "No OBS PC found yet — open OBS on 5GHz LAN or plug USB"
                        lanDiscoveryStatus.setTextColor(Color.parseColor("#8495AD"))
                    }
                }
            }
        }
    }

    private fun buildLinkPills() {
        val row = findViewById<LinearLayout>(R.id.linkRow)
        row.removeAllViews()
        linkButtons.clear()

        val links = listOf(true to "5GHz Wireless\n(USB Failover)", false to "Wired USB\n(5GHz Failover)")
        links.forEachIndexed { idx, (lanFirst, label) ->
            val btn = TextView(this).apply {
                text = label
                gravity = Gravity.CENTER
                textSize = 12f
                setTypeface(null, Typeface.BOLD)
                layoutParams = LinearLayout.LayoutParams(0, dp(46), 1f).apply {
                    marginEnd = if (idx == 0) dp(8) else 0
                }
                setOnClickListener {
                    preferLan = lanFirst
                    savePrefs()
                    refreshLinkPills()
                }
            }
            linkButtons.add(lanFirst to btn)
            row.addView(btn)
        }
        refreshLinkPills()
    }

    private fun refreshLinkPills() {
        for ((lanFirst, btn) in linkButtons) {
            val active = lanFirst == preferLan
            btn.setBackgroundResource(if (active) R.drawable.bg_btn_primary else R.drawable.bg_btn_secondary)
            btn.setTextColor(if (active) Color.WHITE else Color.parseColor("#C9D5E8"))
        }
    }

    private fun buildModePills() {
        val row = findViewById<LinearLayout>(R.id.modeRow)
        row.removeAllViews()
        modeButtons.clear()

        val modes = listOf(true to "Full Screen Mirror\n(Auto-Rotate)", false to "Single-App Privacy\n(Game Only)")
        modes.forEachIndexed { idx, (isFull, label) ->
            val btn = TextView(this).apply {
                text = label
                gravity = Gravity.CENTER
                textSize = 12f
                setTypeface(null, Typeface.BOLD)
                layoutParams = LinearLayout.LayoutParams(0, dp(48), 1f).apply {
                    marginEnd = if (idx == 0) dp(8) else 0
                }
                setOnClickListener {
                    fullScreenMirror = isFull
                    savePrefs()
                    refreshModePills()
                }
            }
            modeButtons.add(isFull to btn)
            row.addView(btn)
        }
        refreshModePills()
    }

    private fun refreshModePills() {
        for ((isFull, btn) in modeButtons) {
            val active = isFull == fullScreenMirror
            btn.setBackgroundResource(if (active) R.drawable.bg_btn_primary else R.drawable.bg_btn_secondary)
            btn.setTextColor(if (active) Color.WHITE else Color.parseColor("#C9D5E8"))
        }
        if (!isLive) {
            primaryActionBtn.text = if (fullScreenMirror) "Start Screen Mirroring to OBS" else "Start Single-App POV Capture"
        }
    }

    private fun buildSlotPills() {
        val row1 = findViewById<LinearLayout>(R.id.slotRow1)
        val row2 = findViewById<LinearLayout>(R.id.slotRow2)
        row1.removeAllViews()
        row2.removeAllViews()
        slotButtons.clear()

        for (slot in 1..8) {
            val btn = TextView(this).apply {
                text = "0$slot"
                gravity = Gravity.CENTER
                textSize = 14f
                setTypeface(null, Typeface.BOLD)
                layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f).apply {
                    marginEnd = if (slot % 4 != 0) dp(8) else 0
                }
                setOnClickListener {
                    selectedSlot = slot
                    savePrefs()
                    refreshSlotPills()
                }
            }
            slotButtons.add(btn)
            if (slot <= 4) row1.addView(btn) else row2.addView(btn)
        }
        refreshSlotPills()
    }

    private fun refreshSlotPills() {
        slotButtons.forEachIndexed { idx, btn ->
            val active = (idx + 1) == selectedSlot
            btn.setBackgroundResource(if (active) R.drawable.bg_btn_primary else R.drawable.bg_btn_secondary)
            btn.setTextColor(if (active) Color.WHITE else Color.parseColor("#C9D5E8"))
        }
    }

    private fun buildCodecPills() {
        val row = findViewById<LinearLayout>(R.id.codecRow)
        row.removeAllViews()
        codecButtons.clear()

        val codecs = listOf(false to "H.264 (AVC High)", true to "H.265 (HEVC Main)")
        codecs.forEachIndexed { idx, (hevc, label) ->
            val btn = TextView(this).apply {
                text = label
                gravity = Gravity.CENTER
                textSize = 12.5f
                setTypeface(null, Typeface.BOLD)
                layoutParams = LinearLayout.LayoutParams(0, dp(42), 1f).apply {
                    marginEnd = if (idx == 0) dp(8) else 0
                }
                setOnClickListener {
                    useHevc = hevc
                    savePrefs()
                    refreshCodecPills()
                }
            }
            codecButtons.add(hevc to btn)
            row.addView(btn)
        }
        refreshCodecPills()
    }

    private fun refreshCodecPills() {
        for ((hevc, btn) in codecButtons) {
            val active = hevc == useHevc
            btn.setBackgroundResource(if (active) R.drawable.bg_btn_primary else R.drawable.bg_btn_secondary)
            btn.setTextColor(if (active) Color.WHITE else Color.parseColor("#C9D5E8"))
        }
    }

    private fun buildBitratePills() {
        val row = findViewById<LinearLayout>(R.id.bitrateRow)
        row.removeAllViews()
        bitrateButtons.clear()

        val presets = listOf(40 to "40M\nLAN", 60 to "60M\nPro", 80 to "80M\n5GHz+", 100 to "100M\nMezz")
        presets.forEachIndexed { idx, (mbps, label) ->
            val btn = TextView(this).apply {
                text = label
                gravity = Gravity.CENTER
                textSize = 12f
                setTypeface(null, Typeface.BOLD)
                layoutParams = LinearLayout.LayoutParams(0, dp(48), 1f).apply {
                    marginEnd = if (idx < presets.lastIndex) dp(8) else 0
                }
                setOnClickListener {
                    selectedBitrateMbps = mbps
                    savePrefs()
                    refreshBitratePills()
                }
            }
            bitrateButtons.add(mbps to btn)
            row.addView(btn)
        }
        refreshBitratePills()
    }

    private fun refreshBitratePills() {
        for ((mbps, btn) in bitrateButtons) {
            val active = mbps == selectedBitrateMbps
            btn.setBackgroundResource(if (active) R.drawable.bg_btn_primary else R.drawable.bg_btn_secondary)
            btn.setTextColor(if (active) Color.WHITE else Color.parseColor("#C9D5E8"))
        }
    }

    private fun setLiveUi(live: Boolean) {
        isLive = live
        if (live) {
            statusPill.text = "LIVE · SLOT 0$selectedSlot"
            statusPill.setBackgroundResource(R.drawable.bg_pill_live)
            statusPill.setTextColor(Color.parseColor("#6EE7B7"))
            primaryActionBtn.text = "Stop Broadcast"
            primaryActionBtn.setBackgroundResource(R.drawable.bg_btn_danger)
            liveTelemetryCard.visibility = View.VISIBLE
            uiHandler.removeCallbacks(telemetryTick)
            uiHandler.post(telemetryTick)
        } else {
            statusPill.text = "READY"
            statusPill.setBackgroundResource(R.drawable.bg_pill_idle)
            statusPill.setTextColor(Color.parseColor("#C9D5E8"))
            primaryActionBtn.text = if (fullScreenMirror) "Start Screen Mirroring to OBS" else "Start Single-App POV Capture"
            primaryActionBtn.setBackgroundResource(R.drawable.bg_btn_primary)
            liveTelemetryCard.visibility = View.GONE
            uiHandler.removeCallbacks(telemetryTick)
        }
    }

    private fun applyDeepLink(uri: Uri?) {
        if (uri == null || uri.scheme != "igloohub") return
        uri.getQueryParameter("slot")?.toIntOrNull()?.coerceIn(1, 8)?.let {
            selectedSlot = it
            refreshSlotPills()
        }
        uri.getQueryParameter("signal")?.let {
            signalInput.setText(it)
        }
        uri.getQueryParameter("lan")?.let {
            lanInput.setText(it)
        }
        savePrefs()
    }

    private fun refreshPairStatus() {
        val url = signalInput.text.toString().trim()
        if (url.startsWith("ws://") || url.startsWith("wss://")) {
            val host = Uri.parse(url).host ?: "IglooHub Cloud"
            pairStatusText.text = "Paired with $host (Slot 0$selectedSlot)"
            pairStatusText.setTextColor(Color.parseColor("#6EE7B7"))
        } else {
            pairStatusText.text = "Not paired yet — tap Settings or Pair in IglooHub"
            pairStatusText.setTextColor(Color.parseColor("#8495AD"))
        }
    }

    private fun loadPrefs() {
        val prefs = getSharedPreferences("igloohub_pov", MODE_PRIVATE)
        selectedSlot = prefs.getInt("slot", 1).coerceIn(1, 8)
        selectedBitrateMbps = prefs.getInt("bitrate", 80)
        if (selectedBitrateMbps !in listOf(40, 60, 80, 100)) selectedBitrateMbps = 80
        useHevc = prefs.getBoolean("use_hevc", false)
        fullScreenMirror = prefs.getBoolean("full_screen_mirror", true)
        preferLan = prefs.getBoolean("prefer_lan", true)
        signalInput.setText(prefs.getString("signal", ""))
        lanInput.setText(prefs.getString("lan", ""))
    }

    private fun savePrefs() {
        getSharedPreferences("igloohub_pov", MODE_PRIVATE).edit()
            .putInt("slot", selectedSlot)
            .putInt("bitrate", selectedBitrateMbps)
            .putBoolean("use_hevc", useHevc)
            .putBoolean("full_screen_mirror", fullScreenMirror)
            .putBoolean("prefer_lan", preferLan)
            .putString("signal", signalInput.text.toString().trim())
            .putString("lan", lanInput.text.toString().trim())
            .apply()
        refreshPairStatus()
    }

    private fun launchSingleAppCapture() {
        val mpm = getSystemService(MediaProjectionManager::class.java)
        val captureIntent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            if (fullScreenMirror) {
                mpm.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay())
            } else {
                mpm.createScreenCaptureIntent(MediaProjectionConfig.createConfigForUserChoice())
            }
        } else {
            mpm.createScreenCaptureIntent()
        }
        captureLauncher.launch(captureIntent)
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
