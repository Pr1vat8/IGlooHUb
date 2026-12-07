# Workspace, Stability & Low-RAM Agent Rules

## Mandatory Rules

1. **No `C:\` Drive Modifications or Downloads**
   - Strictly **DO NOT** create, modify, delete, install, or download any files, packages, caches, or resources onto the `C:` drive (`C:\`).
   - Do not use default global caches, temp directories, or installation paths located on `C:\` when running package managers, installers, or scripts.

2. **Mandatory Download & Resource Location (`D:\DevTools\gemini`)**
   - All downloaded resources, external tools, binaries, caches, temporary downloads, and SDK/package artifacts **MUST** be stored under:
     `D:\DevTools\gemini`
   - Ensure the target directory under `D:\DevTools\gemini` exists before downloading or extracting any files.
   - When configuring tools (e.g., npm/pnpm cache, temp folders, downloaded assets), explicitly point them to subdirectories within `D:\DevTools\gemini`.

3. **Protected Project Directories & Cloud-First Updates**
   - Do not modify `scoresight (OBS DONT TOUCH)` unless explicitly instructed by the user.
   - Always update the cloud version/server (`vct-broadcast-cloud/`) and keep the deployed Cloudflare Workers build in sync when making UI or feature changes.

4. **Broadcast Stability, Performance & Ultra-Low RAM Usage (Critical)**
   - Follow all rules in [PERFORMANCE_AGENT.md](file:///d:/Documents/NODECS%20TEST/PERFORMANCE_AGENT.md):
     - **Keep RAM Usage Minimal**: Never apply permanent `will-change: transform, opacity` or `backdrop-filter: blur(...)` to static/idle overlay layers. Free DOM nodes, `<img>` bitmaps, and background textures immediately when an overlay is hidden (`hide`).
     - **Right-Size Assets & Clean Up Canvases**: Compress images to WebP at display-appropriate resolutions (logos max `360px`, portraits max `760px`, layers max `1280px`, backgrounds max `1920px`), set `canvas.width = 0; canvas.height = 0` after compression, and remove superseded asset files.
     - **Bounded Memory & V8 Heap**: Cap editor undo stacks to 20 snapshots, throttle preview updates with `requestAnimationFrame`, skip rendering in hidden/collapsed editor tabs, avoid infinite `repeat: -1` GSAP loops, and run Node.js with `--max-old-space-size=256`.
