# VCT-inspired Team Showcase for OBS — NodeCG + GSAP

**Version:** 1.4.0  
**Video output:** OBS Browser Source only  
**Graphics canvas:** 1920 × 1080 (designed for 60 FPS)  
**Storage:** local `data/` JSON, player images, team logos, client background assets  
**No CasparCG, NDI, or OBS WebSocket necessary.**

This is an **original VCT-inspired design**, not Riot Games' official VCT graphics package. Sample player portraits and team logos are fictional placeholders. Replace them before broadcasting.

## What is included

- Cinematic 5-player lineup, with single-team and 2-team VS modes.
- GSAP presets: Flash + Wipe, Slide + Fade, Cinematic Zoom; automatic staggered reveals.
- Preview / Apply Live workflow with completely independent NodeCG Replicants.
- Play Preview, Skip to Roster, Outro, Hide; Apply Live, Next, Animate Out, Emergency Hide.
- Separate full-window Design Editor with a central canvas, layer stack, and properties. Open it from the Design Editor dashboard tab or the controller button.
- Photoshop-style layer editor with a protected background, five player photos, five IGN text layers, team logo, and team name.
- Add custom image and text layers; reorder, drag, resize, hide, lock, set opacity, and choose optional per-layer animation.
- Save or reload named layouts with all layer positions and settings.
- Separate Top Scoreboard controller, editor, and transparent OBS output with team logos, map scores, maps won, match details, and sponsor branding.
- Upload a client design locally and arrange roster and custom layers above it.
- Team Library panel: edit five player IGNs/roles, coach, team name, logo, team color, approval status, photos.
- Photo uploads automatically resized/converted to WebP. Unique filenames avoid changing live snapshot assets.
- Custom client-provided full-screen PNG/JPG/WebP background support.
- Locally installed GSAP (after `npm install`), so no external CDN is needed during a tournament.

## Prerequisites

- Windows 10/11, OBS Studio with Browser Source, Node.js **22** and npm installed.
- Internet access **for the initial NodeCG and GSAP installation**, not during broadcasting.
- NodeCG **2.x**; validated to follow v2.8.0 docs, but the full NodeCG runtime could not be installed in the build environment.

## 1. Create a NodeCG host folder

Open **PowerShell**:

```powershell
Set-Location "D:\Documents\NODECS TEST"
New-Item -ItemType Directory -Path ".\nodecg" -Force | Out-Null
Set-Location ".\nodecg"
npm init -y
npm install nodecg@2.8.0
New-Item -ItemType Directory -Path ".\bundles" -Force | Out-Null
```

This uses the project directory `D:\Documents\NODECS TEST`. This is a standalone NodeCG test setup, separate from your existing VALORANT Mobile Overlay Manager.

If you already installed NodeCG separately, use that installation's `bundles` folder instead.

## 2. Install this bundle

Extract this ZIP, and copy the entire `vct-team-showcase` folder to:

```text
D:\Documents\NODECS TEST\nodecg\bundles\vct-team-showcase\
```

You should see `package.json`, `extension/`, `dashboard/`, `graphics/`, and `data/` inside that folder.

In PowerShell:

```powershell
Set-Location "D:\Documents\NODECS TEST\nodecg\bundles\vct-team-showcase"
npm install
```

`npm install` downloads **GSAP 3.15.0** and the postinstall script copies its JS to:
`graphics/vendor/gsap.min.js`.

**Important:** Confirm this file exists. Otherwise, the graphic displays statically without GSAP animation. There is no bundled proprietary footage or commercial motion package.

## 3. Start NodeCG

```powershell
Set-Location "D:\Documents\NODECS TEST\nodecg"
npx nodecg start
```

Open: `http://localhost:9090/`

You should see two new dashboard panels:
- **VCT Showcase • Control**
- **VCT Showcase • Teams**

The standalone graphics page is:

```text
http://localhost:9090/bundles/vct-team-showcase/graphics/showcase.html?mode=live
```

Use `http://localhost:9090/bundles/vct-team-showcase/graphics/showcase.html?mode=preview` to inspect rehearsal output directly if needed. Note: the dashboard embeds this preview with `&edit=1` for positioning.

## 4. Add OBS Browser Source

1. Add **Sources → + → Browser Source** in OBS.
2. Name it `VCT — Team Showcase`.
3. Paste the LIVE URL shown above.
4. Set width **1920**, height **1080**, and leave the background transparent.
5. Put this source **above gameplay and your top overlay** whenever a full-screen showcase is desired.
6. For a persistent responsive overlay source, turn OFF **Shutdown source when not visible**.
7. Never load the PREVIEW URL as your broadcast source.

OBS does not need a plugin or OBS WebSocket for this project. It simply renders HTML as a Browser Source.

## 5. Build a team

Go to **VCT Showcase • Teams**. The package comes with demo Team Alpha and Team Bravo.

To add a team:
1. Click **New Team**.
2. Enter a permanent lowercase team ID (`team_001`), name, abbreviation, team color, and approval status.
3. Click **Save Team** once to create the local folder.
4. Upload the logo and five portraits (PNG, JPG or WebP). The browser resizes each image and creates a local WebP.
5. Add player IGNs and roles, and click **Save Team** again.

Teams are stored at `data/teams/<team_id>/team.json` with their image assets in that directory.

You can also manually copy image files into the folder and reference paths relative to `data/`, e.g. `teams/alpha/players/player-0.png`. Use forward slashes.

Unapproved teams cannot be used in the live showcase. This makes it possible to keep incomplete registration submissions off-air.

## 6. Build & preview the showcase

In the **VCT Showcase • Control** panel:
1. Select **Single Team** or **VS Showcase**.
2. Choose your approved team(s).
3. Choose an animation preset and background.
4. Click **Stage Draft**. The preview displays the final static roster.
5. Drag portrait cards to reposition them, or select a player slot and set X/Y/W/H numerically.
6. Click **Play Preview** to rehearse the animation.
7. Click **Apply Live & Play** to show that snapshot in OBS.
8. Use **Next / Full Roster**, **Animate Out**, or **Emergency Hide** as necessary.

Changes to draft settings or approved team data NEVER modify the currently playing OBS scene until **Apply Live & Play** is pressed again. This avoids surprise graphics changes during a live tournament. Emergency Hide is immediate.

## 7. Client branding

Copy a client's design image to e.g.:

```text
data/clients/client_red/showcase-background.png
```

From the Control panel, select **Client-provided PNG / JPG / WebP** and set the path:

```text
clients/client_red/showcase-background.png
```

This places the client design behind all dynamically animated photos, logos, names and captions. Flattened artwork cannot have its internal layers animated separately; for independent logo/banner animations, provide those pieces as separate transparent PNG/SVG assets.

## 8. Match-day safety and limitations

- NodeCG should run only on your trusted production machine or trusted LAN. The sample build does **not** include custom operator authentication or roles.
- A team roster must be approved before it is selected live. Double-check all player photos and image rights.
- The transparent OBS source is black/transparent when hidden; when playing the showcase, it intentionally covers gameplay with a full-screen cinematic background.
- Portrait uploads over roughly 750 KB **after compression** are rejected; use a smaller image. The uploader accepts PNG/JPG/WebP and saves optimized WebP.
- Do not run NodeCG from temporary/extracted folders that get deleted after a restart.
- Make backups of `data/` before events and after registrations. NodeCG also stores layout draft settings in Replicant storage under its NodeCG host directory.
- `Next` fast-forwards an animation to the complete roster; it does not advance through individual player-by-player manual cues. That can be extended later.
- This module does not include Discord bot ingestion, direct integration with your existing web dashboard, a timeline GUI editor, an OBS virtual camera, or broadcast-grade failover. Those are future integration steps, not shipped features.

## 9. How to test

Run:

```powershell
Set-Location "D:\Documents\NODECS TEST\nodecg\bundles\vct-team-showcase"
npm test
npm run check
```

`npm test` validates data sanitization, draft/live separation, preview cues and emergency-hide behavior with mocked NodeCG APIs. It does **not** replace a live OBS rehearsal.

`graphics/showcase.html` can be opened locally for a static sample preview with sample team data (NodeCG controls are unavailable outside NodeCG).

## Important URLs and documentation

- NodeCG installation: https://www.nodecg.dev/docs/installing-new/
- NodeCG bundles/manifests: https://www.nodecg.dev/docs/manifest/
- NodeCG graphics/Replicants: https://www.nodecg.dev/docs/concepts-and-terminology/
- GSAP installation: https://gsap.com/docs/v3/Installation/

Copyright 2026. Starter project code and placeholder illustrations are provided for adaptation. VALORANT is a trademark of Riot Games; this project is not affiliated with Riot Games.
