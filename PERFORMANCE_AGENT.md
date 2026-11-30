# Stability, Performance & Ultra-Low RAM Agent Rules

## Core Mission
Every feature, graphic overlay, dashboard panel, and backend extension in this workspace **MUST** prioritize **broadcast stability, fast responsiveness, and ultra-low RAM consumption** across both Node.js and Chromium / OBS Browser Sources (CEF).

---

## Mandatory Rules

### 1. Ultra-Low RAM & GPU Memory Footprint (Highest Priority)
- **No Permanent `will-change` Layers**:
  - Strictly **DO NOT** place permanent `will-change: transform, opacity` or `backdrop-filter: blur(...)` on static or idle DOM rules (`.scene-layer`, `.player-card`, `.score-layer`, `.backdrop`). Each promoted layer forces Chromium/OBS CEF to allocate an uncompressed RGBA32 texture in RAM/VRAM (up to 8.3 MB per 1080p layer).
- **Free DOM & Decoded Bitmaps When Off-Air (`hide`)**:
  - When an overlay transitions to `hide` (off-air), immediately kill active GSAP timelines, clear timers, remove heavy child DOM nodes/`<img>` elements, and clear background image URLs so OBS and rehearsal monitors release decoded image bitmaps back to the OS.
- **Right-Size Image Assets & Release Temp Canvases**:
  - Downscale uploaded images to match their actual broadcast display size before encoding to WebP:
    - Team logos: max `360px`
    - Player portraits: max `760px`
    - Custom layer images: max `1280px`
    - Full-screen client backgrounds: max `1920px`
  - Always zero out temporary HTML5 `<canvas>` dimensions (`canvas.width = 0; canvas.height = 0;`) and call `URL.revokeObjectURL(...)` in a `finally` block immediately after image compression.
  - Set `decoding="async"` on dynamically created `<img>` elements.
- **Bounded In-Memory State & Undo History**:
  - Cap undo/redo history stacks in all editors (`editor.js`, `victory-editor.js`, `scoreboard-editor.js`) to at most **20** snapshots.
  - Never accumulate unbounded arrays, logs, or base64 strings in NodeCG Replicants or Node.js memory.
- **Node.js V8 Heap Cap**:
  - Run NodeCG / Node.js with `--max-old-space-size=256` so V8 performs timely garbage collection instead of allowing heap memory to grow lazily.

### 2. CPU / Render Efficiency & Broadcast Stability
- **No Infinite 60 FPS Animation Loops**:
  - Never use `repeat: -1` on GSAP particle/ambient effects. All entrance and celebration animations must have a finite duration and settle into a 0% CPU static hold state.
- **Frame-Throttled Editor Previews**:
  - Coalesce high-frequency editor `input` events (sliders, color pickers, text inputs) using `requestAnimationFrame` before posting scene updates to preview iframes.
- **Lazy / Dormant Background Iframes**:
  - Use `loading="lazy"` on embedded preview `<iframe>` elements and skip rendering preview updates while an editor tab is hidden or collapsed (`document.hidden` or zero client width).
- **Clean Timer & Observer Lifecycle**:
  - Always clear `setTimeout`/`setInterval` handles and disconnect `ResizeObserver` instances before re-rendering or hiding components.

### 3. Filesystem & Workspace Restrictions
- **No `C:\` Drive Modifications or Downloads**:
  - Strictly **DO NOT** create, modify, delete, install, or download any files, packages, caches, or resources onto `C:\`.
- **Mandatory Download & Resource Location (`D:\DevTools\gemini`)**:
  - Store all external downloads, caches, temporary files, and tool artifacts under `D:\DevTools\gemini`.
- **Protected Project Directories**:
  - Do not modify `scoresight (OBS DONT TOUCH)` unless explicitly instructed by the user.
