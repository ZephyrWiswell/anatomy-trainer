# Sharper models

Goal: bones stop looking blocky, and every model stops looking like flat plastic. Approved 2026-12-28.

## Decisions
- No new dataset. The one labeled CT set found (BoneHub Visible Human, CC BY 4.0) has a one-piece skull,
  merged phalanges and truncated elbows, and is a different body from the muscles and vessels.
- **Bones:** `scripts/smooth-models.ts` reads `models-src/skeletal.glb` (the untouched original), and for each
  mesh welds seams, drops degenerate triangles, makes the winding consistent and outward, and applies one
  level of Loop subdivision. It writes `public/models/skeletal.glb`. Node names, hierarchy and transforms
  are unchanged, so items and landmarks keep working. Other models' files are untouched.
- **Normals:** every model's normals are recomputed on load; the stored ones are quantized by Draco.
- **Light:** a neutral studio environment plus tone mapping, in both the main and whole-body views. System
  colors, green highlight and landmark glow keep their look.
- **Depth:** ambient occlusion in the main view only, on by default, with a "High-quality shading" switch in
  Settings, saved on the device.

## Checks
- Unit tests for the repair and subdivision functions; existing tests and `npm run check` pass.
- Sweep of every landmark: its center is still about as close to the bone's surface as before.
- Before/after screenshots (femur, scapula, vertebra, skull, pelvis, wrist bone, whole body) go to the user
  before the PR. Anything that doesn't look better is dropped.
- The user checks speed on their phone.
