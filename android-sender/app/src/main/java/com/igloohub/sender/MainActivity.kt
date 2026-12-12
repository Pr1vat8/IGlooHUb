package com.igloohub.sender

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity

/**
 * Minimal-overhead Android pairing & launch activity.
 * Supports `igloohub://pair?signal=...&slot=N` deep links from IglooHub Mobile POV Pair modal
 * and Android 14+ single-app capture via MediaProjectionConfig.createConfigForUserChoice().
 */
class MainActivity : AppCompatActivity() {
    private lateinit var slotInput: EditText
    private lateinit var signalInput: EditText
    private lateinit var lanInput: EditText
    private lateinit var statusText: TextView

    private val requestMicPermission = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { launchSingleAppCapture() }

    private val captureLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        if (result.resultCode == Activity.RESULT_OK && result.data != null) {
            val svc = Intent(this, BroadcastForegroundService::class.java).apply {
                putExtra(BroadcastForegroundService.EXTRA_SLOT, slotInput.text.toString().toIntOrNull() ?: 1)
                putExtra(BroadcastForegroundService.EXTRA_SIGNAL_URL, signalInput.text.toString().trim())
                putExtra(BroadcastForegroundService.EXTRA_LAN_HOST, lanInput.text.toString().trim())
                putExtra(BroadcastForegroundService.EXTRA_BITRATE_MBPS, 35)
                putExtra(BroadcastForegroundService.EXTRA_RESULT_CODE, result.resultCode)
                putExtra(BroadcastForegroundService.EXTRA_RESULT_DATA, result.data)
            }
            startForegroundService(svc)
            statusText.text = "Live on Slot ${slotInput.text} (H.265 · 35 Mbps · Single-App Privacy)"
        } else {
            statusText.text = "Screen capture permission cancelled."
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 64, 48, 48)
        }
        val title = TextView(this).apply {
            text = "IglooHub Mobile POV Sender"
            textSize = 20f
        }
        slotInput = EditText(this).apply { hint = "Slot (1-8)"; setText("1") }
        signalInput = EditText(this).apply { hint = "Paste IglooHub Pair URI or WSS URL" }
        lanInput = EditText(this).apply { hint = "Optional 5GHz LAN PC IP (USB works automatically)" }
        statusText = TextView(this).apply { text = "Ready to pair with IglooHub." }

        val startBtn = Button(this).apply {
            text = "Start Single-App POV Capture"
            setOnClickListener { requestMicPermission.launch(Manifest.permission.RECORD_AUDIO) }
        }
        val stopBtn = Button(this).apply {
            text = "Stop Capture"
            setOnClickListener {
                startService(Intent(this@MainActivity, BroadcastForegroundService::class.java).apply {
                    action = BroadcastForegroundService.ACTION_STOP
                })
                statusText.text = "Stopped."
            }
        }

        root.addView(title)
        root.addView(slotInput)
        root.addView(signalInput)
        root.addView(lanInput)
        root.addView(startBtn)
        root.addView(stopBtn)
        root.addView(statusText)
        setContentView(root)

        applyDeepLink(intent?.data)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        applyDeepLink(intent.data)
    }

    private fun applyDeepLink(uri: Uri?) {
        if (uri == null || uri.scheme != "igloohub") return
        uri.getQueryParameter("slot")?.let { slotInput.setText(it) }
        uri.getQueryParameter("signal")?.let { signalInput.setText(it) }
        statusText.text = "Paired with Slot ${slotInput.text}. Tap Start to select your game window."
    }

    private fun launchSingleAppCapture() {
        val mpm = getSystemService(MediaProjectionManager::class.java)
        val captureIntent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            // Android 14+ single-app privacy: player selects only the game window
            mpm.createScreenCaptureIntent(MediaProjectionConfig.createConfigForUserChoice())
        } else {
            mpm.createScreenCaptureIntent()
        }
        captureLauncher.launch(captureIntent)
    }
}
