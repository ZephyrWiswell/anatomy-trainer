# Spread slider (exploded view) — design

Date: 2026-12-18. Approved by the user in conversation.

## Goal

Let the student pull the body apart around the highlighted structure, by any amount from fully
together to spread out, to see where that structure sits and what it attaches to. It must be an
adjustable distance, not an on/off button.

## Decisions (from the user)

- **Where:** only the whole-body view (the corner / split locator). The big study view is unchanged.
- **What moves:** the highlighted structure stays put; everything else moves away from it.
- **Between items:** the slider keeps its setting, saved on the device like the layer toggles.

## Behaviour

- A **Spread** slider sits in the whole-body view's layer bar, labeled "Together" at the left and
  "Spread" at the right. It is a continuous `<input type="range">` from 0 to 1, follows the finger
  or mouse live, and works by touch on a phone.
- The value is saved in `localStorage` under `anatomy-trainer.body-spread` (default 0). A missing or
  invalid stored value reads as 0.
- Every mesh in the locator except the highlighted ones is moved away from the **focus**, the center
  of the highlighted structure's bounding box. All pieces of a multi-piece structure count as
  highlighted and stay together.
- Offset for a mesh whose (unspread) world-space center is `c`, with `d = c − focus`:

  `offset = t · (GAP · bodyHeight · d̂ + SCALE · d)`

  where `t` is the slider value, `GAP = 0.04` (a fixed gap, so touching neighbours separate at
  once) and `SCALE = 0.5` (proportional spread, so at `t = 1` the body is about 1.5× its size
  around the focus). If `|d|` is effectively zero, the direction is the camera-independent
  fallback `(0, 1, 0)`.
- With no highlighted structure (between questions), the focus is the body's center.
- A new item recalculates offsets around its structure at the saved slider value.
- Turning layers on or off doesn't change the spread. Hidden meshes still keep their offsets, so
  they appear in place when turned back on, and models that load later get the current spread
  as soon as they're added.
- The camera does not move while dragging, and auto-spin continues. `maxDistance` is raised by the
  same factor (`1 + SCALE + GAP`) so the fully spread body can still be zoomed out to.

## Architecture

- **`src/viewer/explode.ts`** (new, pure math, no DOM):
  - `spreadOffset(center, focus, t, bodyHeight): THREE.Vector3`, implementing the formula above.
  - Exported constants `SPREAD_GAP` and `SPREAD_SCALE`.
- **`src/viewer/explode.test.ts`** (new): t = 0 gives a zero offset, the offset points away from the
  focus, it grows with t and with distance, and the zero-distance fallback is finite.
- **`src/viewer/locator.ts`**:
  - When a model is added, record each mesh's rest position (`mesh.position` clone) and its
    world-space rest center (bounding-box center) in `mesh.userData`.
  - `setSpread(t)` stores `t` and calls `applySpread()`.
  - `applySpread()` sets each non-highlighted mesh's position to rest + the world offset converted
    into the parent's local space. Highlighted meshes return to rest, then the matrices are updated.
  - Called from `setSpread`, `show` (new focus), and `add` (late-loading model).
- **`src/viewer/viewer.ts`**: `setSpread(t)` passes the value through to the locator (stored if the
  locator isn't created yet, like `setLayers`).
- **`src/ui/study.ts`**: adds the slider to the layer bar, reads and saves the stored value, and
  calls `viewer.setSpread`.
- **`src/styles.css`**: styles for the slider row, matching the layer bar and fitting at phone width.

## Testing

- `npm test` for the explode math; `npm run check` and `npm run build` stay green.
- A headless Chrome check (temporary playwright-core, deleted afterward) takes screenshots of the
  split view at 0, 0.5 and 1 for a bone (femur), a muscle and an organ (heart), at desktop and
  phone widths. It confirms the highlight doesn't move, neighbours separate, and the slider value
  survives a reload.

## Out of scope

- Spreading in the big study view.
- Animating the spread on its own, or per-system spread amounts.
