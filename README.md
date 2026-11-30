# IGlooHUb — Cloud Broadcast Production Suite (Migrated from NodeCG)

**IGlooHUb** is a high-performance, ultra-low-RAM 60 FPS HTML5 broadcast graphics and remote production suite for **Team Showcases**, **Game 1, 2, 3… Win & Series Win Celebrations**, and the **Top Match Scoreboard**.

It has been migrated out of NodeCG into a **standalone Cloudflare Workers + Durable Objects + Zero-Dependency Edge/Local Server** architecture (`vct-broadcast-cloud/`).

---

## 1. Account Authentication (Default Credentials)

All operator dashboards, controllers, and visual designers are protected by account sign-in, while OBS and vMix Browser Source graphic endpoints remain accessible without a login prompt.

- **Login URL:** `http://localhost:9090/login.html` (or your Cloudflare domain `/login.html`)
- **Username:** `admin`
- **Password:** `12345`
- Additional operator accounts can be created or removed inside the **Accounts & OBS/vMix URLs** tab of the IGlooHUb Hub.

---

## 2. How to Run Standalone (No NodeCG Required)

### Option A: Deploy 100% Serverlessly on Cloudflare (Workers + Durable Objects)
1. Connect your GitHub repository (`https://github.com/Pr1vat8/IGlooHUb`) to **Cloudflare Workers & Pages** (root directory: `vct-broadcast-cloud`), or deploy via Wrangler:
   ```bash
   cd vct-broadcast-cloud
   npx wrangler deploy
   ```
2. Configured via [vct-broadcast-cloud/wrangler.toml](vct-broadcast-cloud/wrangler.toml):
   - **`BroadcastHubDO` (Durable Object):** Holds real-time match state, team rosters, and saved layouts in edge memory + SQLite storage and broadcasts WebSocket updates in milliseconds.
   - **`ASSETS` Binding:** Serves the 60 FPS HTML/GSAP overlays and operator dashboards from Cloudflare's edge CDN.
   - **`ADMIN_USER="admin"` / `ADMIN_PASSWORD="12345"`:** Default admin login credentials.

### Option B: Run Standalone Local / VPS Server (Zero Dependencies)
Double-click `START-IGLOOHUB.bat` or run:
```bash
cd vct-broadcast-cloud
npm start
```
Opens on **`http://localhost:9090`** with `--max-old-space-size=256` and uses **0 external npm dependencies**.

---

## 3. 60 FPS HTML Browser Source & vMix URLs

- **Control Hub (Single-Active-Tab Low-RAM Workspace):** `http://localhost:9090/`
- **Team Showcase + Game 1, 2, 3 Win & Series Win Overlay (OBS / vMix 1920×1080 Browser Source):**
  - `http://localhost:9090/graphics/showcase.html`
  - *(Legacy NodeCG path `/bundles/vct-team-showcase/graphics/showcase.html` is also automatically supported)*
- **Top Scoreboard Overlay (OBS / vMix 1920×1080 Browser Source):**
  - `http://localhost:9090/graphics/scoreboard.html`
- **vMix GT Title Designer Live JSON Data Source Feed:**
  - `http://localhost:9090/api/vmix-data.json`
