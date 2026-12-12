# IglooHub Android POV Sender (API 29+ / Android 14 Single-App)

Minimal-overhead Android sender using hardware **H.265 (`video/hevc`)** zero-copy `MediaProjection` → `MediaCodec.createInputSurface()`, dual separate audio tracks (`AudioPlaybackCapture` Game Audio + `Oboe` Mic), and C++20 NDK `P1` 16-byte multiplexed framing with automatic USB → 5GHz LAN → WAN failover.

## Pairing with IglooHub
1. Open **IglooHub → Live Control → Mobile POV** and click **Pair** on any slot (`01`–`08`).
2. Copy or open the `igloohub://pair?...` URI on the Android device.
3. For zero-latency wired USB capture, run on the OBS PC:
   ```powershell
   adb reverse tcp:19001 tcp:19001
   ```
   *(Use `19001`..`19008` for Slots 1..8.)*
4. Tap **Start Single-App POV Capture** and pick only the game window (Android 14+ single-app privacy).

## Building (Keep All SDK / Gradle Caches on `D:\DevTools\gemini`)
```powershell
$env:GRADLE_USER_HOME = "D:\DevTools\gemini\gradle"
$env:ANDROID_HOME = "D:\DevTools\gemini\android-sdk"
cd android-sender
gradle assembleRelease
```
