# Windows quickstart — NODECS TEST

**Project folder:** `D:\Documents\NODECS TEST`

## 1. Install prerequisites

Install Node.js 22 LTS (which includes npm) and OBS Studio. Check from PowerShell:

```powershell
node --version
npm --version
```

## 2. Set up NodeCG (run once)

```powershell
New-Item -ItemType Directory -Path "D:\Documents\NODECS TEST" -Force | Out-Null
Set-Location "D:\Documents\NODECS TEST"
New-Item -ItemType Directory -Path ".\nodecg" -Force | Out-Null
Set-Location ".\nodecg"
npm init -y
npm install nodecg@2.8.0
New-Item -ItemType Directory -Path ".\bundles" -Force | Out-Null
```

## 3. Extract the starter kit

Extract the ZIP so that `vct-team-showcase` is **directly inside** `nodecg\bundles`. Your directory should have:

```text
D:\Documents\NODECS TEST\nodecg\bundles\vct-team-showcase\package.json
```

If the ZIP is saved as `VCT_Team_Showcase_NodeCG_Starter_Kit_NODECS_TEST.zip` in your Downloads folder, you can extract it with PowerShell:

```powershell
$zip = Join-Path $HOME "Downloads\VCT_Team_Showcase_NodeCG_Starter_Kit_NODECS_TEST.zip"
Expand-Archive -LiteralPath $zip -DestinationPath "D:\Documents\NODECS TEST\nodecg\bundles" -Force
```

If you saved the ZIP somewhere else, change `$zip` to its actual path. Do not create an extra nested `vct-team-showcase` directory when extracting.

## 4. Install the bundle dependencies (run once)

```powershell
Set-Location "D:\Documents\NODECS TEST\nodecg\bundles\vct-team-showcase"
npm install
Test-Path ".\graphics\vendor\gsap.min.js"
```

`Test-Path` should return `True`. `npm install` runs the bundle's postinstall script, which copies GSAP to the graphics folder.

## 5. Start the NodeCG server (each session)

```powershell
Set-Location "D:\Documents\NODECS TEST\nodecg"
npx nodecg start
```

Leave this PowerShell window open. Then open the dashboard at http://localhost:9090 .

## 6. Connect OBS

Add a **Browser Source** in OBS Studio, using:

```text
http://localhost:9090/bundles/vct-team-showcase/graphics/showcase.html?mode=live
```

Set Width `1920`, Height `1080`, and place it above gameplay. The Browser Source is not the control dashboard: use `http://localhost:9090` for controls.

## 7. Optional tests

```powershell
Set-Location "D:\Documents\NODECS TEST\nodecg\bundles\vct-team-showcase"
npm run check
npm test
```

**Note:** This starter kit includes fictional sample team logos and portraits. Always rehearse transparency, animation quality, and the Preview → Apply Live workflow in OBS before broadcasting.
