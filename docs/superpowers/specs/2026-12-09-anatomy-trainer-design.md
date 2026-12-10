# Anatomy Trainer — Design

**Date:** 2026-12-09
**Status:** Approved in brainstorming, pending written-spec review

## Purpose

A personal study tool for a 3000-level college human anatomy course. It shows one
anatomical structure at a time as a rotating 3D model, gives a first-letter hint,
and asks the student to type the name. Spaced repetition decides what comes up
next. The tool starts with the skeletal system and grows unit by unit through the
semester.

## Decisions

| Topic | Decision |
|---|---|
| Devices | Mac first, served locally in the browser. Layout and storage must not block a later phone/PWA version. |
| Spelling | Toggle per session: **lenient** (default) or **strict**. |
| Left/right | Side is required. Paired structures are separate items ("Right femur", "Left femur"). Side words are always graded strictly. |
| Models | Prebuilt Z-Anatomy GLBs from `github.com/nqwrc/3d-anatomy` (`public/models/*.glb`, Draco-compressed, one file per body system, one named node per structure). |
| Scheduling | FSRS via the `ts-fsrs` library. |
| Stack | Vite + TypeScript + three.js. Tests with Vitest. |

## Licensing

The models are distributed under CC BY-NC-SA 4.0 (derived from BodyParts3D, CC BY-SA
2.1 JP, and Z-Anatomy, CC BY-SA 4.0). The app is for personal, non-commercial use.
`LICENSE`, `NOTICE`, and `public/models/License.txt` from the upstream repo are copied
into the project unmodified, and the required attribution strings are shown on an
About screen.

## Study experience

1. **Session setup:** choose one or more units, or "Everything". The queue mixes items
   due for review with new items, capped by a daily new-item limit (default 20,
   adjustable). Choose lenient or strict grading.
2. **Item display:**
   1. *In place*, about 1.5 s: the full system model rendered faded, with the target
      highlighted.
   2. *Isolated*: the target animates out alone, centered and auto-rotating. Drag to
      rotate and scroll or pinch to zoom.
3. **Hint:** the first letter of each word with the rest masked, e.g. `R____ F____`
   for "Right femur". A "more" button reveals one more letter per word each press.
   Using it caps the grade at **Hard**.
4. **Answer:** the student types a name and presses Enter.
5. **Grading:**
   - *Correct*: matches the answer or any alias after normalization. FSRS grade
     **Good**, or **Hard** if the hint was extended.
   - *Close* (lenient mode only): within the fuzzy threshold. Counts as correct,
     shows the exact spelling, FSRS grade **Hard**.
   - *Wrong*: shows the answer. The student must type it correctly once before
     continuing. FSRS grade **Again**.
6. **Progress screen:** for each unit, counts of new, learning, and mastered items,
   plus a "trouble items" list of the most-missed items. *New* means never seen.
   *Mastered* means an FSRS card in the Review state with stability of at least 21
   days. *Learning* is everything else that has been seen. "Most-missed" ranks by
   FSRS lapse count, then by the number of Again grades.

### Answer matching rules

- Normalize both strings: lowercase, trim, collapse whitespace, strip punctuation,
  and treat "1st"/"first", "2nd"/"second", and so on as equal.
- **Side check first:** if the item has a side, the answer must contain the correct
  side word ("left"/"right", or "l"/"r" as a whole word) and must not contain the
  opposite one. Otherwise the answer is **wrong** in both modes.
- Compare the rest of the answer, with side words removed, against the item's base
  name and each alias:
  - Exact match: **correct**.
  - Lenient mode, Damerau-Levenshtein distance ≤ `max(1, floor(len / 6))`, the
    candidate is at least 3 characters, and every digit-bearing token (`5th`, `c3`)
    matches exactly: **close**. A wrong number is never close.
  - Anything else: **wrong**.

## Architecture

```
anatomy-trainer/
  public/models/          upstream GLBs, License.txt, Draco decoder
  content/units/*.json    course content, one file per unit
  scripts/
    draft-skeleton.ts     reads skeletal.glb node names and drafts unit files
    check-content.ts      validates content against the models
  src/
    viewer/   three.js scene, GLB loading, highlight, isolate animation, controls
    content/  loads and validates unit files, exposes items
    quiz/     answer matching and session queue (pure logic, no DOM)
    srs/      wrapper around ts-fsrs: grade to next due date
    storage/  IndexedDB persistence plus JSON export/import
    ui/       screens: home, study, progress, landmark editor, about
```

Each module exposes a small interface. `quiz/` and `srs/` have no three.js or DOM
dependencies, so they can be unit tested.

### Content format

```json
{
  "id": "appendicular-skeleton",
  "title": "Appendicular Skeleton",
  "model": "skeletal",
  "items": [
    {
      "id": "femur-r",
      "answer": "Right femur",
      "side": "right",
      "aliases": ["femur"],
      "target": { "kind": "mesh", "node": "Femur.r" }
    },
    {
      "id": "greater-trochanter-r",
      "answer": "Right greater trochanter",
      "side": "right",
      "aliases": ["greater trochanter of femur"],
      "target": {
        "kind": "landmark",
        "node": "Femur.r",
        "point": [0.01, 0.42, -0.03],
        "radius": 0.02
      }
    }
  ]
}
```

- Aliases are written without side words. The side is supplied by `side`.
- A landmark `point` is stored in the node's local coordinates, so it stays attached
  to the bone however the bone is posed.

### Skeleton drafting

`draft-skeleton.ts` reads the node names in `skeletal.glb`, skips helper or group
nodes that have no mesh, and maps `.l`/`.r` suffixes to sides ("Femur.r" becomes
"Right femur"). It groups bones into units (Axial Skeleton: skull, vertebral
column, thoracic cage; Appendicular Skeleton: girdles and limbs) and writes a draft
file per unit. The drafts are then edited by hand to match the syllabus.

### Landmark editor

1. Choose a unit and a bone. The bone is shown isolated.
2. Click the surface. A raycast hit is converted to the node's local coordinates.
3. Adjust a radius slider while the glow previews live (a fragment-shader highlight
   of all surface points within the radius).
4. Enter the answer, side, and aliases, then save.

Saving writes to `content/units/*.json` through a small Vite dev-server endpoint, so
landmarks live in version-controlled content files and not in browser storage.

### Persistence

- Each item's FSRS card state is stored in IndexedDB, keyed by item id.
- Settings are stored there too: daily new limit, last-used grading mode, and the
  last export date.
- Export downloads a single JSON backup file, and import restores it. If seven or
  more days have passed since the last export, a banner reminds the student. The
  same file is the planned way to move progress to a phone later.

## Error handling

- `npm run check` validates every content file: well-formed JSON, unique ids, every
  `node` present in its model, and sides consistent with `.l`/`.r` node suffixes.
- At runtime, an item whose node is missing is skipped with a visible warning and
  does not crash the session.
- If IndexedDB is unavailable or a write fails, a persistent banner warns that
  progress isn't being saved and offers an export.

## Testing

- **Vitest unit tests:** answer matching (exact, close, wrong, side rules, aliases,
  ordinal normalization, strict vs. lenient); the SRS wrapper (grade mapping, due
  dates); content validation; and an export/import round trip.
- **Content check:** `npm run check` runs against the real models.
- **Manual verification:** run the app in a browser and complete a study session,
  a landmark creation, and an export/import before calling the work done.

## Scope

**First version:** all skeletal bones with sides, the full study flow, the progress
screen, export/import, the landmark editor, and the About/credits screen.

**Later, not in the first version:** other body systems (models already present;
mostly content work), the phone/PWA build and hosting, and question types beyond
naming (origins, insertions, actions, innervation).
