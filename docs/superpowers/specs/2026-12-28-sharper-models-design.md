# Sharper models

Goal: bones stop looking blocky, and every model stops looking like flat plastic. Approved 2026-12-28.

## Decisions
- No new dataset. The one labeled CT set found (BoneHub Visible Human, CC BY 4.0) has a one-piece skull,
  merged phalanges and truncated elbows, and is a different body from the muscles and vessels.
- **Bones:** `scripts/smooth-models.ts` reads `models-src/skeletal.glb` (the untouched original), and for each
  mesh welds seams, drops degenerate triangles, makes the winding consistent and outward, and applies up to
  two levels of Loop subdivision (never past 14,000 triangles, or 45,000 for bones whose surface
  is still coarse because their triangles sit in tiny details, like the ethmoid). It writes `public/models/skeletal.glb`. Node names, hierarchy and transforms
  are unchanged, so items and landmarks keep working. Other models' files are untouched.
- **Normals:** the stored ones turned out to be accurate, so other models keep theirs (recomputing per patch
  on load would show seams). Bones get new normals, computed on the welded surface and saved in the file.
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

## Second step: CT bones (2026-12-28)
Approved after a side-by-side trial. `scripts/fit-ct-bones.ts` fits the BoneHub Visible Human male bones onto ours
(turn, scale, then a gentle bend of the overall shape so muscles still fit) and writes `models-src/ct-bones.glb`;
`npm run smooth` puts them in. Of 54 bones tried, only L1–L5, hip, femur, tibia and patella are used. The scan blurs
facets, foramina and articular processes on hand, foot, neck and thoracic bones, and the fibula looked no better.
All 52 right-side and midline landmarks on these bones were compared in pictures. Seven were already misplaced before
the swap (ASIS, AIIS, symphyseal surface, neck, greater and lesser trochanter, intertrochanteric crest) and were moved.
Landmarks on other bones have not been checked this way yet.
