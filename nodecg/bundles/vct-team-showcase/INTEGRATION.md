# Standalone NODECS TEST project and future integration

Standalone test project directory:

`D:\Documents\NODECS TEST`

The NodeCG bundle is installed under `D:\Documents\NODECS TEST\nodecg\bundles\vct-team-showcase`. It runs independently from your existing VALORANT Mobile Overlay Manager. This does **not** replace your existing `/overlay/showcase` route, Top Overlay Manager, OBS score-filtering workflow, Team Library, Discord registration, or map-veto module. The notes below are for optional **future** integration only.

## Rules preserved from your earlier design

- Local JSON/image assets remain the source of truth.
- Team data consists of logo, name, abbreviation, five player names/portraits/roles, and optional coach.
- Team showcase supports one team or two teams in one screen.
- Portrait positions can be freely dragged and finely adjusted numerically.
- Dashboard edits go to a draft. The program source changes only on Apply Live.
- There is **no OBS WebSocket** integration.
- Client-provided backgrounds are regular PNG/JPG/WebP files.

## How data currently flows

```
nodecg/bundles/vct-team-showcase/data/teams/<id>/team.json
  ↓ extension/index.js loads and normalizes roster
NodeCG teamLibrary Replicant
  ↓ Controller chooses approved teams and saves draft
NodeCG showcaseDraft Replicant
  ↓ Stage Draft -> showcasePreview Replicant -> Dashboard iframe
  ↓ Apply Live -> showcaseProgram Replicant -> OBS Browser Source
```

The new NodeCG bundle stores its assets under its own `data/` directory. It does **not yet** automatically share the existing overlay manager's `data/teams` directory; avoid editing the same roster in two locations indefinitely. For a final integrated system, connect the existing Team Library API to `saveTeam` / `reloadTeamLibrary`, or write a one-way approved-roster import into this bundle and remove its duplicate team editor.

## Existing team JSON adapter

Typical upstream team:

```
{
  "team_id": "team_001",
  "team_name": "Example Team",
  "abbreviation": "EX",
  "team_logo": "logo.png",
  "players": [
    {"ign":"ACE", "role":"Duelist", "photo":"players/ace.png"}
  ]
}
```

Target NodeCG team JSON:

```
{
  "id": "team_001",
  "name": "Example Team",
  "abbreviation": "EX",
  "logo": "teams/team_001/logo.png",
  "accentColor": "#ff4655",
  "approved": true,
  "coach": "",
  "players": [
    {"ign":"ACE", "role":"Duelist", "photo":"teams/team_001/players/ace.png"}
  ]
}
```

Five players are required for a full showcase. The extension fills missing slots with placeholders.

## Extension points for your future integration

- `extension/index.js` controls local roster loading and NodeCG state (can add a file-watcher or local HTTP endpoint later).
- `data/teams/<id>/team.json` is the team library (adapt from Discord-approved submissions).
- `graphics/showcase.js` uses GSAP; add your client-specific motion presets here.
- `dashboard/control.js` can be replaced by your existing manager; NodeCG `sendMessage` triggers are `saveDraft`, `stagePreview`, `previewControl`, `takeLive`, and `liveControl`.
- `showcaseProgram` and `showcasePreview` Replicants are intentionally separate to prevent accidental on-air changes.

## To turn the package into a professional tournament tool

1. Consolidate on one Team Library source and import approved Discord submissions.
2. Implement multiple named client template profiles and per-client intro timings.
3. Add independently animated transparent client design elements and more cinematic player photo masks.
4. Add per-player `NEXT` stages and an optional automated 5-player sequence.
5. Add operator authentication, a live/rehearsal safety indicator, revision history and safe revert.
6. Test with 60 FPS OBS capture and keep a static fallback scene ready.

**This starter is a working code template with standalone mock tests, not a finished VCT-equivalent production suite.**
