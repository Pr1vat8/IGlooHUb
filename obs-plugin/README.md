# IglooHub Native `libobs` Mobile POV Plugin

Zero-copy hardware H.265/H.264/AV1 receiver, dual Opus audio mixer (Game + Mic), and 0 ms atomic **Mobile POV Switcher** for OBS Studio.

## Registered OBS Sources
1. **IglooHub Mobile POV Switcher (0ms Cut)** (`igloohub_mobile_pov_switcher`): Swaps an atomic slot index (`1..8`) directly on the GPU render thread with zero frame drop.
2. **IglooHub Mobile POV Slot** (`igloohub_mobile_slot_source`): Individual phone video (D3D11VA `gs_texture_open_shared`) + Game Audio Opus track.
3. **IglooHub Mobile POV Mic** (`igloohub_mobile_mic_source`): Dedicated separate player Microphone Opus track for independent OBS mixer control.

## Wired USB Setup (`adb reverse`)
Map each connected Android phone to its slot TCP port (`19001..19008`):
```powershell
adb -s <DEVICE_SERIAL> reverse tcp:19001 tcp:19001
```

## Building on Windows (Keep All Dependencies on `D:\DevTools\gemini`)
Install Visual Studio 2022 Build Tools + CMake, and stage `obs-deps` (OBS SDK, FFmpeg, Opus, optional `libdatachannel`) under `D:\DevTools\gemini\obs-deps`:
```powershell
cmake -S obs-plugin -B D:\DevTools\gemini\build\obs-plugin -DCMAKE_PREFIX_PATH="D:\DevTools\gemini\obs-deps"
cmake --build D:\DevTools\gemini\build\obs-plugin --config Release
```
Copy `igloohub-mobile-pov.dll` into your OBS Studio `obs-plugins/64bit/` directory, then paste the **Mobile POV Signaling (OBS Plugin)** WebSocket URL from **IglooHub → Workspace → OBS Links**.
