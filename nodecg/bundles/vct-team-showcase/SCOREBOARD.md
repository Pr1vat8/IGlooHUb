# Top Scoreboard

The Top Scoreboard is a separate transparent 1920 × 1080 OBS Browser Source. It can stay over gameplay while the full-screen Team Showcase is hidden. The Team Showcase and scoreboard have independent preview and live controls.

1. Open the **Top Scoreboard • Control** panel in NodeCG, or visit:
   `http://127.0.0.1:9090/bundles/vct-team-showcase/dashboard/scoreboard-control.html?standalone=true`
2. Choose two approved teams from the existing Team Library. Enter the current map score, maps won, current map name, each previous map name and score, round number, manual round time, best-of format, event title, and sponsor name. Previous map names, scores, and team marks are separate editable layers on the upper-left edge, outside the center score bar. The series markers are diamonds beneath each team's score: best-of-3 shows two per side and fills one for each map won.
3. Use **Stage Draft** or **Play Animation** to inspect the rehearsal monitor.
4. Open **Top Scoreboard Editor**. Choose **Use Reference-Style Template** to apply the compact top bar to an older draft while keeping current team and match values. Choose **Import Client Design** to add the client's artwork behind the dynamic layers. Select its layer to drag, resize, position numerically, change opacity, or replace the image. Team logos, scores, diamonds, map history, round information, event title, and sponsor are separate layers and can be positioned independently. Add custom text, images, or shapes, and assign optional entrance animations. Save a named design and select **Use in Controller**.
5. Add a new OBS Browser Source at 1920 × 1080 with:
   `http://127.0.0.1:9090/bundles/vct-team-showcase/graphics/scoreboard.html?mode=live`
6. In the scoreboard controller, press **Show Live** to reveal it. For score changes, change the values, check the preview, then press **Update Live**. Press **Hide Scoreboard** to remove it from the OBS output.

Saved scoreboard designs keep the visual layer positions, client artwork, and sponsor branding. Loading one keeps the current teams and match values. The round time is a manual display field, not a synchronized in-game clock. The existing Team Showcase source and layouts are separate. Place the scoreboard source above gameplay and the full-screen Team Showcase above the scoreboard source.
