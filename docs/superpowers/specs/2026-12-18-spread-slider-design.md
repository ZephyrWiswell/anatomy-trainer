# Whole-body view: spread slider, tap-to-name, movable pieces — design

Date: 2026-12-18. Approved by the user in conversation.

Three features for the whole-body view (the corner / split locator). The big study view is unchanged.

1. **Spread slider:** pull the body apart around the quizzed structure by any amount.
2. **Tap to name:** tap a piece to see its name, except the quizzed one.
3. **Move pieces:** while spread, slide or spin a tapped piece to get a better look.

---

## 1. Spread slider

### Decisions (from the user)

- It's an adjustable distance from fully together to spread, not an on/off button.
- The highlighted (quizzed) structure stays put; everything else moves away from it.
- The slider keeps its setting between items, saved on the device like the layer toggles.

### Behaviour

- A **Spread** slider sits in the whole-body view's layer bar, labeled "Together" at the left and
  "Spread" at the right. It is a continuous `<input type="range">` from 0 to 1, follows the finger
  or mouse live, and works by touch on a phone.
- The value is saved in `localStorage` under `anatomy-trainer.body-spread` (default 0). A missing or
  invalid stored value reads as 0.
- Every mesh in the locator except the highlighted ones is moved away from the **focus**, the center
  of the highlighted structure's bounding box. All pieces of a multi-piece structure count as
  highlighted and stay together. Meshes that belong to the same named node move by the same offset
  (computed from the node's center), so a piece split into several meshes never comes apart.
- Offset for a mesh whose (unspread) world-space center is `c`, with `d = c − focus`:

  `offset = t · (GAP · bodyHeight · d̂ + SCALE · d)`

  where `t` is the slider value, `GAP = 0.04` (a fixed gap, so touching neighbours separate at
  once) and `SCALE = 0.5` (proportional spread, so at `t = 1` the body is about 1.5× its size
  around the focus). If `|d|` is effectively zero, the direction falls back to `(0, 1, 0)`.
- With no highlighted structure (between questions), the focus is the body's center.
- A new item recalculates offsets around its structure at the saved slider value.
- Turning layers on or off doesn't change the spread. Hidden meshes still keep their offsets, so
  they appear in place when turned back on, and models that load later get the current spread
  as soon as they're added.
- The camera does not move while dragging the slider, and auto-spin continues. `maxDistance` is
  raised by the factor `1 + SCALE + GAP` so the fully spread body can still be zoomed out to.

---

## 2. Tap to name

### Behaviour

- A **tap** is a pointer press and release that moves less than 6 CSS pixels. Anything longer is a
  drag and rotates the view as now (except dragging a selected piece; see section 3). Mouse and
  touch behave the same.
- A tap raycasts against the visible meshes at their current (spread or moved) positions.
  - **Hit the quizzed structure:** the highlight is drawn on top of everything, so if the ray
    crosses any highlighted mesh at any depth, the tap counts as the quizzed structure. The label
    reads "? — that's the one you're naming" and nothing extra lights up.
  - **Hit any other piece:** the nearest hit is **selected**. It gets a selection color (magenta,
    `SELECT_COLOR = 0xd23cd2`, distinct from the green quiz highlight and from every system color;
    blue would read as a vein), and a
    label shows its name at the tap point.
  - **Hit nothing:** clears the selection and the label.
- The label is an HTML element over the canvas, positioned at the tap point and clamped inside the
  view. It stays until another tap, the next item, or the view unmounts.
- **Hidden names:** before the item is answered, the hidden set is the quizzed item's target nodes
  plus their **mirror nodes** (the same name with `.l` ↔ `.r` swapped). The side is picked with
  buttons, so naming the other side would give away the answer. A tapped mirror piece shows
  "? — hidden until you answer". Hidden pieces other than the quizzed structure itself can still be selected and moved;
  only their name is withheld.
- **After the item is graded or revealed,** nothing is hidden: tapping the quizzed structure or its
  mirror shows the real name.

### Names

- **Course name first:** an index built once from all units maps `model` + node name → display
  name for every **mesh** target (its `node` and every one of its `parts`). The display name is the
  item's `answer`, which already includes the side ("Right calcaneus"). If several items claim the
  same node, the first in unit order wins. Landmark targets are points on a bone, not pieces, so
  they don't enter the index.
- **Otherwise the model's name,** cleaned: strip a trailing `.l` / `.r` / `.g` suffix, prefix
  "Left " / "Right " for `.l` / `.r`, and lowercase the first letter of the original name after the
  prefix unless the second letter is also a capital or a digit, so abbreviations like "C3" or "CN"
  are kept (e.g. `Rectus femoris muscle.l` → "Left rectus femoris muscle"). With no suffix the name
  is shown as is.
- The name comes from `nodeName` of the nearest ancestor that has one (as `prepare` does for colors).

---

## 3. Move pieces

### Decisions (from the user)

- Both slide and spin.
- Moved pieces go home when the next item loads, and a "Reset pieces" button puts them back at any time.

### Behaviour

- Moving works only while the spread value is above 0 and a piece is selected. The quizzed
  structure can never be selected, so it can't be moved.
- A drag that **starts on the selected piece** moves the piece instead of rotating the view. A drag
  that starts anywhere else rotates the view as now.
- **Slide:** the piece follows the pointer in the plane through its center facing the camera.
- **Spin:** the piece turns around its own center like a trackball. Horizontal drag turns it about
  the camera's up axis, vertical drag about the camera's right axis, at 1 turn per view width.
- **Choosing slide or spin:** the label has a **Move / Spin** toggle (default Move, reset to Move on
  each new selection). With a mouse, a left-drag uses the toggle's mode and a right-drag always
  spins (the context menu is suppressed on the canvas).
- While a piece is selected, auto-spin pauses. It resumes when the selection clears.
- A moved piece keeps a manual offset (position) and manual rotation, layered on top of its spread
  position. Changing the slider keeps the manual changes. Moving the slider to 0 does not reset them.
- **Reset pieces:** a small button in the view appears whenever any piece has been moved. It returns
  every piece to its spread position and rotation and hides itself. Loading the next item does the
  same reset, and also clears the selection and label.
- Pieces that are split into several meshes move as one when they share a named ancestor. The unit
  of selection and movement is the named node (the nearest ancestor with a `nodeName`), not the raw mesh.

---

## Architecture

- **`src/viewer/explode.ts`** (new, pure math): `spreadOffset(center, focus, t, bodyHeight)`, plus
  the constants `SPREAD_GAP` and `SPREAD_SCALE`.
- **`src/viewer/labels.ts`** (new, pure): `cleanName(zaName)`, `mirrorName(zaName)`,
  `buildNameIndex(units)` → `Map<string, string>` keyed `${model}/${node}`, `displayName(index, model, node)`,
  and `hiddenNodes(nodes)` (the target's nodes plus their mirrors).
- **`src/viewer/pieceDrag.ts`** (new): turns pointer events on the locator canvas into tap / slide /
  spin. It owns the 6 px tap threshold, the mode, and the drag math, and calls back into the
  locator through a small interface (`pick(x, y)`, `moveBy(world delta)`, `spinBy(quaternion)`).
  It disables the OrbitControls only for the duration of a piece drag.
- **`src/viewer/locator.ts`**:
  - Records each mesh's rest position and world-space rest center when a model is added. Moved
    pieces are tracked per named node (manual offset + rotation).
  - `setSpread(t)` and `applySpread()` (positions = rest + spread offset + manual offset).
  - `pickAt(clientX, clientY)` → `{ kind: 'quizzed' } | { kind: 'piece'; model; node } | null`.
  - `select(model, node | null)` applies or removes the selection material. `resetPieces()`.
  - Events or callbacks the UI listens to: selection changed (with screen position) and
    moved-pieces state changed (to show or hide Reset).
- **`src/viewer/viewer.ts`**: passes `setSpread` through to the locator, stored until the locator
  exists, like `setLayers`. It exposes the locator's selection and reset hooks for the UI.
- **`src/ui/study.ts`**: the slider and its saved value; the name label with its Move / Spin toggle;
  the Reset pieces button. It tells the viewer when the current item is answered (so hidden names
  unlock) and builds the name index from the loaded units.
- **`src/styles.css`**: slider row, label, toggle and Reset button, fitting at phone width.

## Testing

- `npm test`: unit tests for `spreadOffset` (t = 0 gives zero, the offset points away from the
  focus and grows with t and distance, the zero-distance fallback is finite). Tests for
  `cleanName` / `mirrorName` (`.l` / `.r` / `.g` / none), `buildNameIndex` (sides, parts, first wins)
  and `hiddenNodes`. Tests for the `pieceDrag` tap-vs-drag threshold and spin mapping, using plain numbers.
- `npm run check` and `npm run build` stay green.
- A headless Chrome check (temporary playwright-core, deleted afterward) at desktop and phone
  widths:
  - Spread: screenshots at 0, 0.5 and 1 for a bone (femur), a muscle and an organ (heart). The
    highlight doesn't move, neighbours separate, and the value survives a reload.
  - Name: tapping a neighbour shows its name. Tapping the quizzed structure or its mirror shows "?",
    then the real names after reveal.
  - Move: a selected piece slides and spins, Reset returns it, and the next item resets it.

## Out of scope

- Anything in the big study view.
- Animating the spread on its own, or per-system spread amounts.
- Saving moved-piece positions between items or sessions.
