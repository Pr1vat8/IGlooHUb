# Separate Design Editor

Open http://localhost:9090/bundles/vct-team-showcase/dashboard/editor.html?standalone=true for the dedicated editor window. It is also available through the **Design Editor** dashboard tab and **Open Design Editor** in the controller.

The editor has a central canvas, document and layer properties on the left, and a front-to-back layer stack on the right. It is designed for single-team compositions. VS mode remains available in the controller.

1. Select a team roster. Use **Edit team photos, names & logo** for roster changes.
2. Use **Import Client Design** to load the client's background. It sits behind the roster and custom layers. Built-in broadcast decorations are hidden for client artwork.
3. Select a layer in the list or on the canvas. Drag to move it, drag the corner to resize it, or use exact X/Y/width/height values.
4. Use **+ Image** and **+ Text** for additional artwork and labels. Reorder, hide, lock, adjust opacity, or choose optional Fade, Slide up, or Zoom animation. The five photos, five IGN labels, logo, team name, and background cannot be deleted.
5. Enter a design name and use **Save Layout**. Saved designs can be reopened with **Load**. Opening or editing a design does not change the controller's rehearsal or live scene.
6. Choose **Use in Controller** when ready to prepare the design for rehearsal. Use **Apply Live & Play** in the controller to send it to OBS.

Extra images are stored locally in data/clients/layers/ and backgrounds in data/clients/designs/. Existing team data and images stay in their team folders. Layouts use NodeCG's persistent Replicant database.

OBS Browser Source: http://localhost:9090/bundles/vct-team-showcase/graphics/showcase.html?mode=live at 1920 by 1080. Disable Shutdown source when not visible.