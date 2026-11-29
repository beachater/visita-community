# Cafe scan setup

Admins prepare a walkthrough from an uploaded `.sog` in **Venues → cafe → Set up 3D scan**.
An upload creates a draft; the current cafe scan stays live. The `.sog` is not
modified by setup. The optional smaller preview `.sog` uses the same coordinates.

Scans that were already live before the admin setup feature are registered from
their existing venue scan URL. Open the cafe's 3D scan page and choose **Set up
walkthrough**; the original `.sog` appears in the viewer without another upload.
These older scans have no saved entrance, walking boundary, or tour stops until
an admin captures them. Saving the setup updates the live walkthrough.

The setup workspace keeps the scan viewer visible beside the controls on a wide
screen. Choose a step in the right panel; **Save draft** and **Publish scan** stay
at its bottom. Open **How to set up a scan** for plain-language help. On smaller
screens, the viewer appears above the controls.

1. Upload the full scan and enter its capture date. A preview file can be added
   if one is available; it is not required.
2. Open the new draft's setup preview. Click it, drag to look, use W/A/S/D to
   move relative to the direction you face, Q/E to change height, and Shift to
   move faster. **Advanced: jump to coordinates** helps if the scan is far from
   the default camera.
3. Set the scan orientation first. The current exports normally use X = 180°.
   Changing orientation clears positions and the boundary so they cannot be
   published against the wrong transform.
4. Choose an eye-height entrance view and select **Set start here**.
5. Open **3 · Walking area** (use **Full screen** for room to work). Set the
   floor height until the drawn lines sit on the real floor in 3D. With the
   Boundary tool (B) click each corner of the room in order; click the first
   corner to finish (**Add corner at camera** still works). Mark what visitors
   must not walk through: No-go box (R, drag) for tables and counters, No-go
   shape (P) for odd shapes, Barrier line (L) for glass, railings and counter
   fronts. **Top-down** looks straight down at a slice of the floor (lower the
   slice if the ceiling covers it); **3D on the floor** shows whether shapes sit
   on the furniture. Select (V) drags points and shapes, clicking an edge of the
   selection adds a point, Delete removes, Ctrl+Z undoes; the inspector takes
   exact sizes, positions, rotation and padding. Set the visitor body radius
   (0.25 m suits most rooms), then Test walk (T) and try to walk into
   everything.
6. Optionally name stops and capture each view. Reorder them to define the
   visitor's Previous / Next sequence. Stops use the entrance eye height.
7. Save the draft while working. After testing, publish. Publication switches
   the scan URL and its viewing setup together. On a published scan, choose
   **Edit walkthrough** to change its orientation, entrance, walking area, or
   stops without uploading the `.sog` again. **Save live changes** updates the
   public walkthrough immediately; **Cancel editing** discards local changes.
   Changing orientation clears the saved positions and boundary, which must be
   captured again before saving. Existing live scans without a setup keep their
   previous starting view and free movement.

Each floor has its own outline, no-go areas and barrier lines; a body radius
keeps visitors that far from all of them. Scans set up before obstacles
existed keep a radius of 0 until an admin sets one.

**Floors and stairs.** Use **+ Add floor** in the editor's floor bar, set the
new floor's height (or stand at its level and use **Floor = camera height −
eye height**), and draw its boundary. Then, on the lower floor, choose Stairs
(S, from outside the preview since S also walks back) and drag over the
flight. The arrow points up; **Flip direction** reverses it. Visitors get on
only at either end, rise smoothly between the two floor heights, and step off
onto the other floor, so line the top edge up with the upper floor's boundary.
Other floors show faintly while you edit one. Tour stops are added on the
floor selected in the editor, at that floor's eye height. Visitors see a floor
switch at the top of the walkthrough; it jumps to the floor's first tour stop,
else the top of its stairs, else its middle. The ground floor stays in the
original fields, so older visitor pages keep working. Place the outline conservatively. Generated voxel
collision and automatic preview creation are later enhancements and will need
processing outside the Cloudflare upload Worker.

Drafts are absent from public listings, but scan files under the versioned
`splats/` asset path can be fetched by anyone who knows the URL. Do not upload
unreleased private material to that path.
