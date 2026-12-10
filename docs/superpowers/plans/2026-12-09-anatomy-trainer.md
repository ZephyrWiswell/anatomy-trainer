# Anatomy Trainer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A local web app that quizzes a student on every skeletal structure: it shows each one as a rotating 3D model, gives a first-letter hint, grades the typed name, and schedules reviews with FSRS.

**Architecture:** Vite + TypeScript single-page app. Pure logic (answer matching, hints, scheduling, queueing, stats, validation) lives in DOM-free modules covered by Vitest. A three.js `Viewer` class renders Z-Anatomy GLB models. Plain-DOM screens wire them together. Course content is JSON in `content/units/`. Progress lives in IndexedDB and can be exported to a backup file. A dev-only Vite middleware lets the landmark editor write new landmarks back into the content files.

**Tech Stack:** Node 24, Vite 8.4.2, TypeScript 5.9.3, Vitest 5.1.2, three 0.187.0, ts-fsrs 5.4.2, idb 8.0.4, fake-indexeddb 6.2.9 (tests only).

**Spec:** `docs/superpowers/specs/2026-12-09-anatomy-trainer-design.md`

## Global Constraints

- Project root: `/Users/zephyrwiswell/anatomy-trainer` (git repo, branch `main`). Every path below is relative to it.
- Models are pinned to upstream commit `8ca3b7421bcfbe88b85859eb1983d5cf79f21749` of `github.com/nqwrc/3d-anatomy`. Copy them with their license files unmodified. Personal, non-commercial use only (CC BY-NC-SA 4.0).
- TypeScript must be erasable syntax only (`erasableSyntaxOnly`): no `enum`, no `namespace`, no constructor parameter properties. This lets Node 24 run `scripts/*.ts` directly.
- All relative imports include the `.ts` extension. Type-only imports use `import type` (`verbatimModuleSyntax`).
- Side is required for paired structures. Side words are always graded strictly, even in lenient mode.
- Close-spelling threshold: Damerau-Levenshtein distance ≤ `max(1, floor(len / 6))`, where `len` is the candidate's normalized length.
- A close spelling also requires that every token containing a digit (`5th`, `c3`, `t12`) matches the candidate's digit tokens exactly, and the candidate must be at least 3 characters long. Wrong numbers are never close.
- Mastered means an FSRS card in the `Review` state with `stability >= 21`.
- Daily new-item limit defaults to 20. Backup reminder appears after 7 days.
- In-place display lasts 1500 ms before the isolate animation.
- Grade mapping: wrong → `Again`; close → `Hard`; correct after an extended hint → `Hard`; correct → `Good`.
- When building a `Map` from `.map(...)`, annotate the callback's return as a tuple (`(x): [K, V] => ...`) so TypeScript doesn't widen it to an array.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## File Structure

```
package.json, tsconfig.json, vite.config.ts, index.html, .gitignore, README.md
public/models/*.glb, public/models/License.txt     upstream models (7 systems)
public/draco/*                                     Draco decoder
licenses/3d-anatomy-LICENSE.txt, licenses/3d-anatomy-NOTICE.txt
content/units/*.json                               course content (generated, then hand-edited)
dev/landmark-api.ts (+ .test.ts)                   dev-server endpoint that saves landmarks
scripts/glb-names.ts (+ .test.ts)                  reads node names from a GLB file
scripts/draft.ts (+ .test.ts)                      pure: node names → draft units
scripts/draft-skeleton.ts                          CLI: writes content/units/*.json
scripts/check-content.ts                           CLI: validates content against models
src/content/types.ts                               Unit / Item / Target / Side
src/content/naming.ts (+ .test.ts)                 node-name → side / base / answer / slug
src/content/validate.ts (+ .test.ts)               content validation rules
src/content/load.ts                                bundles content/units/*.json
src/quiz/match.ts (+ .test.ts)                     normalize + checkAnswer
src/quiz/hint.ts (+ .test.ts)                      masked hint text
src/quiz/session.ts (+ .test.ts)                   queue building + in-session requeue
src/quiz/stats.ts (+ .test.ts)                     per-unit counts + trouble items
src/srs/scheduler.ts (+ .test.ts)                  ts-fsrs wrapper
src/storage/store.ts, src/storage/backup.ts (+ store.test.ts)
src/viewer/material.ts, src/viewer/viewer.ts       three.js rendering
src/ui/dom.ts, app.ts, home.ts, study.ts, progress.ts, about.ts, editor.ts
src/main.ts, src/styles.css
```

---

### Task 1: Project scaffold, model assets, GLB name reader

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`, `src/main.ts`
- Create: `public/models/*`, `public/draco/*`, `licenses/*` (downloaded)
- Create: `scripts/glb-names.ts`
- Test: `scripts/glb-names.test.ts`

**Interfaces:**
- Produces: `readNodeNames(buf: Uint8Array): string[]`; `modelNodeNames(model: string): Set<string>` (reads `public/models/<model>.glb`). npm scripts `dev`, `build`, `test`, `check`, `draft`.

- [ ] **Step 1: Create config files**

`package.json`:
```json
{
  "name": "anatomy-trainer",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "dev": "vite --open",
    "build": "tsc && vite build",
    "preview": "vite preview",
    "test": "vitest run",
    "check": "node scripts/check-content.ts",
    "draft": "node scripts/draft-skeleton.ts"
  }
}
```

`tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true,
    "noEmit": true,
    "allowImportingTsExtensions": true,
    "verbatimModuleSyntax": true,
    "erasableSyntaxOnly": true,
    "resolveJsonModule": true,
    "skipLibCheck": true,
    "types": ["vite/client", "node"]
  },
  "include": ["src", "scripts", "dev", "vite.config.ts"]
}
```

`vite.config.ts` (the landmark plugin is added in Task 11):
```ts
import { defineConfig } from 'vite';

export default defineConfig({});
```

`index.html`:
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Anatomy Trainer</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

`src/main.ts` (placeholder, replaced in Task 10):
```ts
document.getElementById('app')!.textContent = 'Anatomy Trainer';
```

`.gitignore`:
```
node_modules
dist
.DS_Store
```

- [ ] **Step 2: Install dependencies**

Run:
```bash
npm install three@0.187.0 ts-fsrs@5.4.2 idb@8.0.4
npm install -D vite@8.4.2 vitest@5.1.2 typescript@5.9.3 @types/three@0.187.0 @types/node@24.19.4 fake-indexeddb@6.2.9
```
Expected: both commands finish without `ERR!` lines.

- [ ] **Step 3: Download pinned model assets and licenses**

Run:
```bash
BASE=https://raw.githubusercontent.com/nqwrc/3d-anatomy/8ca3b7421bcfbe88b85859eb1983d5cf79f21749
mkdir -p public/models public/draco licenses
for m in skeletal joints muscular nervous cardiovascular visceral lymphatic; do curl -fsSL -o public/models/$m.glb $BASE/public/models/$m.glb; done
curl -fsSL -o public/models/License.txt $BASE/public/models/License.txt
for f in draco_decoder.js draco_decoder.wasm draco_wasm_wrapper.js; do curl -fsSL -o public/draco/$f $BASE/public/draco/$f; done
curl -fsSL -o licenses/3d-anatomy-LICENSE.txt $BASE/LICENSE
curl -fsSL -o licenses/3d-anatomy-NOTICE.txt $BASE/NOTICE
ls -l public/models public/draco licenses
```
Expected: 7 `.glb` files (`skeletal.glb` is 1863828 bytes), `License.txt`, 3 draco files, and 2 license files, all non-empty.

- [ ] **Step 4: Write the failing test**

`scripts/glb-names.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { modelNodeNames, readNodeNames } from './glb-names.ts';

describe('readNodeNames', () => {
  it('reads every node name from the skeleton model', () => {
    const names = modelNodeNames('skeletal');
    expect(names.size).toBe(277);
    expect(names.has('Femur.r')).toBe(true);
    expect(names.has('Vertebra C3')).toBe(true);
  });

  it('rejects files that are not GLB', () => {
    expect(() => readNodeNames(new TextEncoder().encode('not a glb file at all'))).toThrow('not a GLB file');
  });
});
```

- [ ] **Step 5: Run test to verify it fails**

Run: `npx vitest run scripts/glb-names.test.ts`
Expected: FAIL, cannot resolve `./glb-names.ts`.

- [ ] **Step 6: Implement**

`scripts/glb-names.ts`:
```ts
import { readFileSync } from 'node:fs';

const GLB_MAGIC = 0x46546c67; // "glTF"

export function readNodeNames(buf: Uint8Array): string[] {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (buf.byteLength < 20 || view.getUint32(0, true) !== GLB_MAGIC) throw new Error('not a GLB file');
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + jsonLength))) as {
    nodes?: { name?: string }[];
  };
  return (json.nodes ?? []).map((n) => n.name).filter((n): n is string => typeof n === 'string');
}

export function modelNodeNames(model: string): Set<string> {
  return new Set(readNodeNames(readFileSync(new URL(`../public/models/${model}.glb`, import.meta.url))));
}
```

- [ ] **Step 7: Verify tests, types, and build**

Run: `npx vitest run scripts/glb-names.test.ts && npx tsc && npx vite build`
Expected: 2 tests pass, `tsc` prints nothing, and the Vite build ends with `built in`.

- [ ] **Step 8: Commit**

```bash
git add -A
git commit -m "Scaffold Vite app, add pinned Z-Anatomy models and GLB name reader

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Content types and naming helpers

**Files:**
- Create: `src/content/types.ts`, `src/content/naming.ts`
- Test: `src/content/naming.test.ts`

**Interfaces:**
- Produces types: `Side = 'left' | 'right'`; `Target = { kind: 'mesh'; node: string } | { kind: 'landmark'; node: string; point: [number, number, number]; radius: number }`; `Item { id; answer; side?; aliases: string[]; target: Target }`; `Unit { id; title; order: number; model: string; items: Item[] }`.
- Produces functions: `sideOfNode(node: string): Side | undefined`; `baseOfNode(node: string): string`; `sidedAnswer(base: string, side: Side | undefined): string`; `slug(text: string): string`.

- [ ] **Step 1: Write the types**

`src/content/types.ts`:
```ts
export type Side = 'left' | 'right';

export type Target =
  | { kind: 'mesh'; node: string }
  | { kind: 'landmark'; node: string; point: [number, number, number]; radius: number };

export interface Item {
  id: string;
  answer: string;
  side?: Side;
  aliases: string[];
  target: Target;
}

export interface Unit {
  id: string;
  title: string;
  order: number;
  model: string;
  items: Item[];
}
```

- [ ] **Step 2: Write the failing test**

`src/content/naming.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { baseOfNode, sideOfNode, sidedAnswer, slug } from './naming.ts';

describe('naming', () => {
  it('reads the side from .l / .r suffixes', () => {
    expect(sideOfNode('Femur.r')).toBe('right');
    expect(sideOfNode('Femur.l')).toBe('left');
    expect(sideOfNode('Vertebra C3')).toBeUndefined();
  });

  it('strips the side suffix for the base name', () => {
    expect(baseOfNode('Fifth metacarpal bone.l')).toBe('Fifth metacarpal bone');
    expect(baseOfNode('Sacrum')).toBe('Sacrum');
  });

  it('builds answers with the side first', () => {
    expect(sidedAnswer('Femur', 'right')).toBe('Right femur');
    expect(sidedAnswer('greater trochanter', 'left')).toBe('Left greater trochanter');
    expect(sidedAnswer('Atlas (C1)', undefined)).toBe('Atlas (C1)');
    expect(sidedAnswer('sacral promontory', undefined)).toBe('Sacral promontory');
  });

  it('makes URL-safe ids', () => {
    expect(slug('Femur.r')).toBe('femur-r');
    expect(slug('Atlas (C1)')).toBe('atlas-c1');
    expect(slug('Greater trochanter')).toBe('greater-trochanter');
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run src/content/naming.test.ts`
Expected: FAIL, cannot resolve `./naming.ts`.

- [ ] **Step 4: Implement**

`src/content/naming.ts`:
```ts
import type { Side } from './types.ts';

export function sideOfNode(node: string): Side | undefined {
  if (node.endsWith('.l')) return 'left';
  if (node.endsWith('.r')) return 'right';
  return undefined;
}

export function baseOfNode(node: string): string {
  return sideOfNode(node) ? node.slice(0, -2) : node;
}

export function sidedAnswer(base: string, side: Side | undefined): string {
  if (!side) return base.charAt(0).toUpperCase() + base.slice(1);
  return `${side === 'left' ? 'Left' : 'Right'} ${base.charAt(0).toLowerCase()}${base.slice(1)}`;
}

export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/\.([lr])$/, '-$1')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `npx vitest run src/content/naming.test.ts`
Expected: 4 tests pass.

- [ ] **Step 6: Commit**

```bash
git add src/content
git commit -m "Add content types and naming helpers

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Answer matching and hints

**Files:**
- Create: `src/quiz/match.ts`, `src/quiz/hint.ts`
- Test: `src/quiz/match.test.ts`, `src/quiz/hint.test.ts`

**Interfaces:**
- Consumes: `Item`, `Side` from `src/content/types.ts`.
- Produces: `type Verdict = 'correct' | 'close' | 'wrong'`; `type Mode = 'lenient' | 'strict'`; `normalize(s: string): string`; `editDistance(a: string, b: string): number`; `checkAnswer(input: string, item: Pick<Item, 'answer' | 'side' | 'aliases'>, mode: Mode): Verdict`; `maskHint(answer: string, revealed: number): string`.

- [ ] **Step 1: Write the failing tests**

`src/quiz/match.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { checkAnswer, editDistance, normalize } from './match.ts';

const femur = { answer: 'Right femur', side: 'right' as const, aliases: ['thigh bone'] };
const c3 = { answer: 'Vertebra C3', aliases: ['c3', 'third cervical vertebra'] };
const metacarpal = { answer: 'Left fifth metacarpal bone', side: 'left' as const, aliases: ['fifth metacarpal'] };

describe('normalize', () => {
  it('lowercases, strips punctuation, and collapses spaces', () => {
    expect(normalize('  Atlas  (C1)! ')).toBe('atlas c1');
  });
  it('turns ordinal words into numerals', () => {
    expect(normalize('Fifth rib')).toBe('5th rib');
    expect(normalize('5th rib')).toBe('5th rib');
  });
});

describe('editDistance', () => {
  it('counts a transposition as one edit', () => {
    expect(editDistance('femur', 'fmeur')).toBe(1);
  });
  it('counts substitutions', () => {
    expect(editDistance('humerus', 'humorus')).toBe(1);
  });
});

describe('checkAnswer', () => {
  it('accepts the exact answer in any case', () => {
    expect(checkAnswer('right FEMUR', femur, 'strict')).toBe('correct');
  });
  it('accepts the side in any position and as a single letter', () => {
    expect(checkAnswer('femur right', femur, 'strict')).toBe('correct');
    expect(checkAnswer('r femur', femur, 'strict')).toBe('correct');
  });
  it('accepts aliases with the side', () => {
    expect(checkAnswer('right thigh bone', femur, 'strict')).toBe('correct');
  });
  it('rejects a missing side even in lenient mode', () => {
    expect(checkAnswer('femur', femur, 'lenient')).toBe('wrong');
  });
  it('rejects the wrong side even in lenient mode', () => {
    expect(checkAnswer('left femur', femur, 'lenient')).toBe('wrong');
  });
  it('rejects both sides at once', () => {
    expect(checkAnswer('left right femur', femur, 'lenient')).toBe('wrong');
  });
  it('marks small misspellings close in lenient mode', () => {
    expect(checkAnswer('right femer', femur, 'lenient')).toBe('close');
  });
  it('marks small misspellings wrong in strict mode', () => {
    expect(checkAnswer('right femer', femur, 'strict')).toBe('wrong');
  });
  it('rejects a different bone in lenient mode', () => {
    expect(checkAnswer('right tibia', femur, 'lenient')).toBe('wrong');
  });
  it('treats ordinal words and numerals as equal', () => {
    expect(checkAnswer('left 5th metacarpal bone', metacarpal, 'strict')).toBe('correct');
    expect(checkAnswer('left fifth metacarpal', metacarpal, 'strict')).toBe('correct');
  });
  it('handles unsided items and their aliases', () => {
    expect(checkAnswer('vertebra c3', c3, 'strict')).toBe('correct');
    expect(checkAnswer('C3', c3, 'strict')).toBe('correct');
    expect(checkAnswer('3rd cervical vertebra', c3, 'strict')).toBe('correct');
  });
  it('rejects empty input and a bare side word', () => {
    expect(checkAnswer('   ', c3, 'lenient')).toBe('wrong');
    expect(checkAnswer('right', femur, 'lenient')).toBe('wrong');
  });
});
```

`src/quiz/hint.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { maskHint } from './hint.ts';

describe('maskHint', () => {
  it('shows the first letter of each word', () => {
    expect(maskHint('Right femur', 1)).toBe('R____ f____');
  });
  it('keeps punctuation visible', () => {
    expect(maskHint('Atlas (C1)', 1)).toBe('A____ (C_)');
  });
  it('reveals more letters per word', () => {
    expect(maskHint('Right femur', 3)).toBe('Rig__ fem__');
  });
  it('shows the full answer once enough letters are revealed', () => {
    expect(maskHint('Right femur', 10)).toBe('Right femur');
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/quiz`
Expected: FAIL, cannot resolve `./match.ts` and `./hint.ts`.

- [ ] **Step 3: Implement**

`src/quiz/match.ts`:
```ts
import type { Item, Side } from '../content/types.ts';

export type Verdict = 'correct' | 'close' | 'wrong';
export type Mode = 'lenient' | 'strict';

const ORDINALS: Record<string, string> = {
  first: '1st', second: '2nd', third: '3rd', fourth: '4th', fifth: '5th', sixth: '6th',
  seventh: '7th', eighth: '8th', ninth: '9th', tenth: '10th', eleventh: '11th', twelfth: '12th',
};

const SIDE_WORDS: Record<Side, string[]> = { left: ['left', 'l'], right: ['right', 'r'] };
const ALL_SIDE_WORDS = new Set([...SIDE_WORDS.left, ...SIDE_WORDS.right]);

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => ORDINALS[w] ?? w)
    .join(' ');
}

function withoutSide(normalized: string): string {
  return normalized.split(' ').filter((w) => !ALL_SIDE_WORDS.has(w)).join(' ');
}

/** Optimal-string-alignment Damerau-Levenshtein distance. */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...new Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

export function checkAnswer(input: string, item: Pick<Item, 'answer' | 'side' | 'aliases'>, mode: Mode): Verdict {
  const typed = normalize(input);
  let rest = typed;
  const side = item.side;
  if (side) {
    const tokens = typed.split(' ');
    const opposite: Side = side === 'left' ? 'right' : 'left';
    const hasSide = tokens.some((w) => SIDE_WORDS[side].includes(w));
    const hasOpposite = tokens.some((w) => SIDE_WORDS[opposite].includes(w));
    if (!hasSide || hasOpposite) return 'wrong';
    rest = withoutSide(typed);
  }
  if (!rest) return 'wrong';
  const base = side ? withoutSide(normalize(item.answer)) : normalize(item.answer);
  const candidates = [base, ...item.aliases.map(normalize)];
  if (candidates.includes(rest)) return 'correct';
  if (mode === 'lenient' && candidates.some((c) => editDistance(rest, c) <= Math.max(1, Math.floor(c.length / 6)))) {
    return 'close';
  }
  return 'wrong';
}
```

`src/quiz/hint.ts`:
```ts
/** Masks each word of the answer, showing its first `revealed` letters or digits. */
export function maskHint(answer: string, revealed: number): string {
  return answer
    .split(' ')
    .map((word) => {
      let shown = 0;
      return [...word]
        .map((ch) => {
          if (!/[a-z0-9]/i.test(ch)) return ch;
          shown += 1;
          return shown <= revealed ? ch : '_';
        })
        .join('');
    })
    .join(' ');
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/quiz`
Expected: all tests in `match.test.ts` (16) and `hint.test.ts` (4) pass.

- [ ] **Step 5: Commit**

```bash
git add src/quiz
git commit -m "Add answer matching and hint masking

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: FSRS scheduler wrapper

**Files:**
- Create: `src/srs/scheduler.ts`
- Test: `src/srs/scheduler.test.ts`

**Interfaces:**
- Consumes: `Verdict` from `src/quiz/match.ts`.
- Produces: `type Card` (re-exported from ts-fsrs); `MASTERED_STABILITY_DAYS = 21`; `gradeFor(verdict: Verdict, hintExtended: boolean): Grade`; `newCard(now: Date): Card`; `review(card: Card, grade: Grade, now: Date): Card`; `isMastered(card: Card): boolean`; `isDue(card: Card, now: Date): boolean`.

- [ ] **Step 1: Write the failing test**

`src/srs/scheduler.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { Rating, State } from 'ts-fsrs';
import { gradeFor, isDue, isMastered, newCard, review } from './scheduler.ts';

const now = new Date('2027-01-10T12:00:00Z');

describe('gradeFor', () => {
  it('maps verdicts to FSRS grades', () => {
    expect(gradeFor('wrong', false)).toBe(Rating.Again);
    expect(gradeFor('wrong', true)).toBe(Rating.Again);
    expect(gradeFor('close', false)).toBe(Rating.Hard);
    expect(gradeFor('correct', true)).toBe(Rating.Hard);
    expect(gradeFor('correct', false)).toBe(Rating.Good);
  });
});

describe('review', () => {
  it('makes a new card due immediately', () => {
    expect(isDue(newCard(now), now)).toBe(true);
  });

  it('schedules Good later than Again', () => {
    const card = newCard(now);
    const good = review(card, Rating.Good, now);
    const again = review(card, Rating.Again, now);
    expect(good.due.getTime()).toBeGreaterThan(again.due.getTime());
    expect(good.reps).toBe(1);
  });

  it('counts a lapse when a review card is failed', () => {
    let card = newCard(now);
    let t = now;
    for (let i = 0; i < 4; i++) {
      card = review(card, Rating.Good, t);
      t = card.due;
    }
    expect(card.state).toBe(State.Review);
    expect(review(card, Rating.Again, t).lapses).toBe(1);
  });
});

describe('isMastered', () => {
  it('requires the Review state and at least 21 days of stability', () => {
    const base = newCard(now);
    expect(isMastered({ ...base, state: State.Review, stability: 30 })).toBe(true);
    expect(isMastered({ ...base, state: State.Review, stability: 5 })).toBe(false);
    expect(isMastered({ ...base, state: State.Learning, stability: 30 })).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/srs`
Expected: FAIL, cannot resolve `./scheduler.ts`.

- [ ] **Step 3: Implement**

`src/srs/scheduler.ts`:
```ts
import { createEmptyCard, fsrs, generatorParameters, Rating, State, type Card, type Grade } from 'ts-fsrs';
import type { Verdict } from '../quiz/match.ts';

export type { Card };

export const MASTERED_STABILITY_DAYS = 21;

const scheduler = fsrs(generatorParameters({ enable_fuzz: true }));

export function gradeFor(verdict: Verdict, hintExtended: boolean): Grade {
  if (verdict === 'wrong') return Rating.Again;
  if (verdict === 'close' || hintExtended) return Rating.Hard;
  return Rating.Good;
}

export function newCard(now: Date): Card {
  return createEmptyCard(now);
}

export function review(card: Card, grade: Grade, now: Date): Card {
  return scheduler.next(card, now, grade).card;
}

export function isMastered(card: Card): boolean {
  return card.state === State.Review && card.stability >= MASTERED_STABILITY_DAYS;
}

export function isDue(card: Card, now: Date): boolean {
  return card.due.getTime() <= now.getTime();
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/srs`
Expected: 5 tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/srs
git commit -m "Add FSRS scheduler wrapper

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Storage and backups

**Files:**
- Create: `src/storage/store.ts`, `src/storage/backup.ts`
- Test: `src/storage/store.test.ts`

**Interfaces:**
- Consumes: `Card` from `src/srs/scheduler.ts`; `Mode` from `src/quiz/match.ts`.
- Produces:
  - `interface ItemProgress { itemId: string; card: Card; againCount: number }`
  - `interface Settings { newPerDay: number; mode: Mode; lastExport: string | null; newToday: { date: string; count: number } }`
  - `DEFAULT_SETTINGS: Settings`
  - `interface Store { readonly persistent: boolean; allProgress(): Promise<Map<string, ItemProgress>>; putProgress(p: ItemProgress): Promise<void>; getSettings(): Promise<Settings>; putSettings(s: Settings): Promise<void>; replaceAll(progress: ItemProgress[], settings: Settings): Promise<void> }`
  - `openStore(name?: string): Promise<Store>`; `memoryStore(): Store`
  - `exportBackup(store: Store, now: Date): Promise<string>`; `importBackup(store: Store, json: string): Promise<number>`; `backupOverdue(settings: Settings, now: Date): boolean`

- [ ] **Step 1: Write the failing test**

`src/storage/store.test.ts`:
```ts
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { newCard } from '../srs/scheduler.ts';
import { backupOverdue, exportBackup, importBackup } from './backup.ts';
import { DEFAULT_SETTINGS, memoryStore, openStore, type Store } from './store.ts';

const now = new Date('2027-01-10T12:00:00Z');
let dbCount = 0;
const freshDb = (): Promise<Store> => openStore(`test-${dbCount++}`);
const freshMemory = async (): Promise<Store> => memoryStore();

describe.each([
  ['indexeddb', freshDb],
  ['memory', freshMemory],
])('%s store', (_name, make) => {
  it('saves and reads progress with dates intact', async () => {
    const store = await make();
    await store.putProgress({ itemId: 'femur-r', card: newCard(now), againCount: 2 });
    const all = await store.allProgress();
    expect(all.get('femur-r')?.againCount).toBe(2);
    expect(all.get('femur-r')?.card.due).toBeInstanceOf(Date);
  });

  it('returns defaults before settings are saved', async () => {
    expect(await (await make()).getSettings()).toEqual(DEFAULT_SETTINGS);
  });
});

describe('backup', () => {
  it('round-trips progress and settings and restores dates', async () => {
    const source = await freshDb();
    await source.putProgress({ itemId: 'femur-r', card: newCard(now), againCount: 1 });
    await source.putSettings({ ...DEFAULT_SETTINGS, newPerDay: 35 });
    const json = await exportBackup(source, now);

    const target = await freshDb();
    expect(await importBackup(target, json)).toBe(1);
    const restored = (await target.allProgress()).get('femur-r');
    expect(restored?.card.due).toBeInstanceOf(Date);
    expect(restored?.card.due.getTime()).toBe(now.getTime());
    expect((await target.getSettings()).newPerDay).toBe(35);
  });

  it('records the export date', async () => {
    const store = await freshDb();
    await exportBackup(store, now);
    expect((await store.getSettings()).lastExport).toBe(now.toISOString());
  });

  it('rejects files that are not backups', async () => {
    await expect(importBackup(await freshDb(), '{"hello":1}')).rejects.toThrow('not an Anatomy Trainer backup');
  });

  it('flags a backup as overdue after 7 days or when never exported', () => {
    expect(backupOverdue(DEFAULT_SETTINGS, now)).toBe(true);
    expect(backupOverdue({ ...DEFAULT_SETTINGS, lastExport: '2027-01-05T12:00:00Z' }, now)).toBe(false);
    expect(backupOverdue({ ...DEFAULT_SETTINGS, lastExport: '2027-01-03T12:00:00Z' }, now)).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/storage`
Expected: FAIL, cannot resolve `./backup.ts` / `./store.ts`.

- [ ] **Step 3: Implement**

`src/storage/store.ts`:
```ts
import { openDB, type IDBPDatabase } from 'idb';
import type { Mode } from '../quiz/match.ts';
import type { Card } from '../srs/scheduler.ts';

export interface ItemProgress {
  itemId: string;
  card: Card;
  againCount: number;
}

export interface Settings {
  newPerDay: number;
  mode: Mode;
  lastExport: string | null;
  newToday: { date: string; count: number };
}

export const DEFAULT_SETTINGS: Settings = {
  newPerDay: 20,
  mode: 'lenient',
  lastExport: null,
  newToday: { date: '', count: 0 },
};

export interface Store {
  readonly persistent: boolean;
  allProgress(): Promise<Map<string, ItemProgress>>;
  putProgress(p: ItemProgress): Promise<void>;
  getSettings(): Promise<Settings>;
  putSettings(s: Settings): Promise<void>;
  replaceAll(progress: ItemProgress[], settings: Settings): Promise<void>;
}

const DB_VERSION = 1;
const SETTINGS_KEY = 'settings';

export async function openStore(name = 'anatomy-trainer'): Promise<Store> {
  const db = await openDB(name, DB_VERSION, {
    upgrade(database) {
      database.createObjectStore('progress', { keyPath: 'itemId' });
      database.createObjectStore('settings');
    },
  });
  return idbStore(db);
}

function idbStore(db: IDBPDatabase): Store {
  return {
    persistent: true,
    async allProgress() {
      const rows = (await db.getAll('progress')) as ItemProgress[];
      return new Map(rows.map((r): [string, ItemProgress] => [r.itemId, r]));
    },
    async putProgress(p) {
      await db.put('progress', p);
    },
    async getSettings() {
      const saved = (await db.get('settings', SETTINGS_KEY)) as Partial<Settings> | undefined;
      return { ...DEFAULT_SETTINGS, ...saved };
    },
    async putSettings(s) {
      await db.put('settings', s, SETTINGS_KEY);
    },
    async replaceAll(progress, settings) {
      const tx = db.transaction(['progress', 'settings'], 'readwrite');
      const progressStore = tx.objectStore('progress');
      await progressStore.clear();
      for (const p of progress) await progressStore.put(p);
      await tx.objectStore('settings').put(settings, SETTINGS_KEY);
      await tx.done;
    },
  };
}

/** Fallback when IndexedDB is unavailable. Nothing survives a page reload. */
export function memoryStore(): Store {
  const progress = new Map<string, ItemProgress>();
  let settings: Settings = { ...DEFAULT_SETTINGS };
  return {
    persistent: false,
    async allProgress() {
      return new Map(progress);
    },
    async putProgress(p) {
      progress.set(p.itemId, p);
    },
    async getSettings() {
      return { ...settings };
    },
    async putSettings(s) {
      settings = { ...s };
    },
    async replaceAll(rows, s) {
      progress.clear();
      for (const p of rows) progress.set(p.itemId, p);
      settings = { ...s };
    },
  };
}
```

`src/storage/backup.ts`:
```ts
import { DEFAULT_SETTINGS, type ItemProgress, type Settings, type Store } from './store.ts';

export const BACKUP_VERSION = 1;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

interface Backup {
  app: 'anatomy-trainer';
  version: number;
  exportedAt: string;
  progress: ItemProgress[];
  settings: Settings;
}

export async function exportBackup(store: Store, now: Date): Promise<string> {
  const progress = [...(await store.allProgress()).values()];
  const settings: Settings = { ...(await store.getSettings()), lastExport: now.toISOString() };
  await store.putSettings(settings);
  const backup: Backup = {
    app: 'anatomy-trainer',
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    progress,
    settings,
  };
  return JSON.stringify(backup, null, 2);
}

/** Replaces all progress and settings with the backup. Returns the number of items restored. */
export async function importBackup(store: Store, json: string): Promise<number> {
  const data = JSON.parse(json) as Partial<Backup>;
  if (data.app !== 'anatomy-trainer' || data.version !== BACKUP_VERSION || !Array.isArray(data.progress)) {
    throw new Error('This file is not an Anatomy Trainer backup.');
  }
  const progress: ItemProgress[] = data.progress.map((p) => ({
    ...p,
    card: {
      ...p.card,
      due: new Date(p.card.due),
      last_review: p.card.last_review ? new Date(p.card.last_review) : undefined,
    },
  }));
  await store.replaceAll(progress, { ...DEFAULT_SETTINGS, ...data.settings });
  return progress.length;
}

export function backupOverdue(settings: Settings, now: Date): boolean {
  if (!settings.lastExport) return true;
  return now.getTime() - new Date(settings.lastExport).getTime() >= WEEK_MS;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/storage`
Expected: 8 tests pass (2 per store × 2 stores, plus 4 backup tests).

- [ ] **Step 5: Commit**

```bash
git add src/storage
git commit -m "Add IndexedDB progress store with backup export and import

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Session queue and progress stats

**Files:**
- Create: `src/quiz/session.ts`, `src/quiz/stats.ts`
- Test: `src/quiz/session.test.ts`, `src/quiz/stats.test.ts`

**Interfaces:**
- Consumes: `Item`; `ItemProgress`; `isDue`, `isMastered`, `newCard`, `review`.
- Produces: `REQUEUE_GAP = 3`; `buildQueue(items: Item[], progress: Map<string, ItemProgress>, now: Date, newAllowed: number): Item[]`; `class Session { constructor(queue: Item[]); current(): Item | undefined; remaining(): number; advance(requeue: boolean): void }`; `interface UnitStats { total; fresh; learning; mastered }`; `unitStats(items, progress): UnitStats`; `troubleItems(items, progress, limit = 10): Item[]`.

- [ ] **Step 1: Write the failing tests**

`src/quiz/session.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { Rating } from 'ts-fsrs';
import type { Item } from '../content/types.ts';
import { newCard, review } from '../srs/scheduler.ts';
import type { ItemProgress } from '../storage/store.ts';
import { buildQueue, Session } from './session.ts';

const now = new Date('2027-01-10T12:00:00Z');
const item = (id: string): Item => ({ id, answer: id, aliases: [], target: { kind: 'mesh', node: id } });
const items = ['a', 'b', 'c', 'd', 'e'].map(item);

function progressWithDue(id: string, due: Date): ItemProgress {
  return { itemId: id, card: { ...newCard(now), due }, againCount: 0 };
}

describe('buildQueue', () => {
  it('puts due reviews first, most overdue first, then new items up to the limit', () => {
    const progress = new Map([
      ['b', progressWithDue('b', new Date('2027-01-09T00:00:00Z'))],
      ['d', progressWithDue('d', new Date('2027-01-01T00:00:00Z'))],
      ['e', progressWithDue('e', new Date('2027-02-01T00:00:00Z'))],
    ]);
    expect(buildQueue(items, progress, now, 1).map((i) => i.id)).toEqual(['d', 'b', 'a']);
  });

  it('adds no new items when the limit is zero or negative', () => {
    expect(buildQueue(items, new Map(), now, 0)).toEqual([]);
    expect(buildQueue(items, new Map(), now, -3)).toEqual([]);
  });

  it('skips reviews that are not due yet', () => {
    const later = review(newCard(now), Rating.Good, now);
    const progress = new Map([['a', { itemId: 'a', card: later, againCount: 0 }]]);
    expect(buildQueue([items[0]], progress, now, 5)).toEqual([]);
  });
});

describe('Session', () => {
  it('walks the queue in order', () => {
    const s = new Session(items.slice(0, 2));
    expect(s.current()?.id).toBe('a');
    s.advance(false);
    expect(s.current()?.id).toBe('b');
    s.advance(false);
    expect(s.current()).toBeUndefined();
    expect(s.remaining()).toBe(0);
  });

  it('requeues a missed item three places later', () => {
    const s = new Session(items);
    s.advance(true);
    expect(s.remaining()).toBe(5);
    const order: string[] = [];
    while (s.current()) {
      order.push(s.current()!.id);
      s.advance(false);
    }
    expect(order).toEqual(['b', 'c', 'd', 'a', 'e']);
  });

  it('requeues to the end when fewer than three items remain', () => {
    const s = new Session(items.slice(0, 2));
    s.advance(true);
    expect(s.current()?.id).toBe('b');
    s.advance(false);
    expect(s.current()?.id).toBe('a');
  });
});
```

`src/quiz/stats.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { State } from 'ts-fsrs';
import type { Item } from '../content/types.ts';
import { newCard } from '../srs/scheduler.ts';
import type { ItemProgress } from '../storage/store.ts';
import { troubleItems, unitStats } from './stats.ts';

const now = new Date('2027-01-10T12:00:00Z');
const item = (id: string): Item => ({ id, answer: id, aliases: [], target: { kind: 'mesh', node: id } });
const items = ['a', 'b', 'c', 'd'].map(item);
const p = (id: string, state: State, stability: number, lapses: number, againCount: number): ItemProgress => ({
  itemId: id,
  card: { ...newCard(now), state, stability, lapses },
  againCount,
});

const progress = new Map([
  ['a', p('a', State.Review, 40, 0, 0)],
  ['b', p('b', State.Learning, 1, 0, 2)],
  ['c', p('c', State.Review, 10, 2, 1)],
]);

describe('unitStats', () => {
  it('counts new, learning, and mastered items', () => {
    expect(unitStats(items, progress)).toEqual({ total: 4, fresh: 1, learning: 2, mastered: 1 });
  });
});

describe('troubleItems', () => {
  it('ranks missed items by lapses, then by misses', () => {
    expect(troubleItems(items, progress).map((i) => i.id)).toEqual(['c', 'b']);
  });
  it('respects the limit', () => {
    expect(troubleItems(items, progress, 1).map((i) => i.id)).toEqual(['c']);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run src/quiz/session.test.ts src/quiz/stats.test.ts`
Expected: FAIL, cannot resolve `./session.ts` / `./stats.ts`.

- [ ] **Step 3: Implement**

`src/quiz/session.ts`:
```ts
import type { Item } from '../content/types.ts';
import { isDue } from '../srs/scheduler.ts';
import type { ItemProgress } from '../storage/store.ts';

/** How many items later a missed item comes back within the same session. */
export const REQUEUE_GAP = 3;

export function buildQueue(
  items: Item[],
  progress: Map<string, ItemProgress>,
  now: Date,
  newAllowed: number,
): Item[] {
  const dueAt = (i: Item) => progress.get(i.id)!.card.due.getTime();
  const due = items
    .filter((i) => {
      const p = progress.get(i.id);
      return p !== undefined && isDue(p.card, now);
    })
    .sort((a, b) => dueAt(a) - dueAt(b));
  const fresh = items.filter((i) => !progress.has(i.id)).slice(0, Math.max(0, newAllowed));
  return [...due, ...fresh];
}

export class Session {
  private readonly queue: Item[];

  constructor(queue: Item[]) {
    this.queue = [...queue];
  }

  current(): Item | undefined {
    return this.queue[0];
  }

  remaining(): number {
    return this.queue.length;
  }

  advance(requeue: boolean): void {
    const item = this.queue.shift();
    if (item && requeue) this.queue.splice(Math.min(REQUEUE_GAP, this.queue.length), 0, item);
  }
}
```

`src/quiz/stats.ts`:
```ts
import type { Item } from '../content/types.ts';
import { isMastered } from '../srs/scheduler.ts';
import type { ItemProgress } from '../storage/store.ts';

export interface UnitStats {
  total: number;
  fresh: number;
  learning: number;
  mastered: number;
}

export function unitStats(items: Item[], progress: Map<string, ItemProgress>): UnitStats {
  const stats: UnitStats = { total: items.length, fresh: 0, learning: 0, mastered: 0 };
  for (const item of items) {
    const p = progress.get(item.id);
    if (!p) stats.fresh += 1;
    else if (isMastered(p.card)) stats.mastered += 1;
    else stats.learning += 1;
  }
  return stats;
}

export function troubleItems(items: Item[], progress: Map<string, ItemProgress>, limit = 10): Item[] {
  return items
    .filter((i) => {
      const p = progress.get(i.id);
      return p !== undefined && (p.card.lapses > 0 || p.againCount > 0);
    })
    .sort((a, b) => {
      const pa = progress.get(a.id)!;
      const pb = progress.get(b.id)!;
      return pb.card.lapses - pa.card.lapses || pb.againCount - pa.againCount;
    })
    .slice(0, limit);
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run src/quiz`
Expected: all quiz tests pass (session 6, stats 3, plus the Task 3 tests).

- [ ] **Step 5: Commit**

```bash
git add src/quiz
git commit -m "Add study queue, in-session requeue, and progress stats

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Content validation and `npm run check`

**Files:**
- Create: `src/content/validate.ts`, `scripts/check-content.ts`
- Test: `src/content/validate.test.ts`

**Interfaces:**
- Consumes: `Unit`; `sideOfNode`; `modelNodeNames`.
- Produces: `validateUnits(units: Unit[], nodesByModel: Record<string, Set<string>>): string[]` (empty array means valid). CLI `npm run check` exits 0 and prints `OK: <n> units, <m> items.`, or exits 1 and lists the problems.

- [ ] **Step 1: Write the failing test**

`src/content/validate.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import type { Unit } from './types.ts';
import { validateUnits } from './validate.ts';

const nodes = { skeletal: new Set(['Femur.r', 'Femur.l', 'Sacrum']) };

function unit(items: Unit['items'], overrides: Partial<Unit> = {}): Unit {
  return { id: 'legs', title: 'Legs', order: 1, model: 'skeletal', items, ...overrides };
}

const femurR = {
  id: 'femur-r',
  answer: 'Right femur',
  side: 'right' as const,
  aliases: [],
  target: { kind: 'mesh' as const, node: 'Femur.r' },
};

describe('validateUnits', () => {
  it('accepts valid content', () => {
    const trochanter = {
      ...femurR,
      id: 'greater-trochanter-femur-r',
      answer: 'Right greater trochanter',
      target: { kind: 'landmark' as const, node: 'Femur.r', point: [0, 1, 0] as [number, number, number], radius: 0.02 },
    };
    const sacrum = { id: 'sacrum', answer: 'Sacrum', aliases: [], target: { kind: 'mesh' as const, node: 'Sacrum' } };
    expect(validateUnits([unit([femurR, trochanter, sacrum])], nodes)).toEqual([]);
  });

  it('reports unknown models and missing nodes', () => {
    expect(validateUnits([unit([], { model: 'nope' })], nodes)[0]).toContain('unknown model "nope"');
    const missing = { ...femurR, target: { kind: 'mesh' as const, node: 'Femur.x' } };
    expect(validateUnits([unit([missing])], nodes).join('\n')).toContain('node "Femur.x" not found');
  });

  it('reports duplicate unit and item ids', () => {
    const errors = validateUnits([unit([femurR]), unit([femurR])], nodes).join('\n');
    expect(errors).toContain('duplicate unit id');
    expect(errors).toContain('duplicate item id');
  });

  it('reports side mismatches', () => {
    const wrongSide = { ...femurR, side: 'left' as const, answer: 'Left femur' };
    expect(validateUnits([unit([wrongSide])], nodes).join('\n')).toContain('implies "right"');
    const noSideWord = { ...femurR, answer: 'Femur' };
    expect(validateUnits([unit([noSideWord])], nodes).join('\n')).toContain('answer must start with "right"');
  });

  it('reports bad landmarks', () => {
    const bad = {
      ...femurR,
      target: { kind: 'landmark' as const, node: 'Femur.r', point: [0, 1] as unknown as [number, number, number], radius: 0 },
    };
    const errors = validateUnits([unit([bad])], nodes).join('\n');
    expect(errors).toContain('point must be three numbers');
    expect(errors).toContain('radius must be positive');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/content/validate.test.ts`
Expected: FAIL, cannot resolve `./validate.ts`.

- [ ] **Step 3: Implement**

`src/content/validate.ts`:
```ts
import { sideOfNode } from './naming.ts';
import type { Unit } from './types.ts';

export function validateUnits(units: Unit[], nodesByModel: Record<string, Set<string>>): string[] {
  const errors: string[] = [];
  const unitIds = new Set<string>();
  const itemIds = new Set<string>();

  for (const unit of units) {
    const where = `unit "${unit.id}"`;
    if (unitIds.has(unit.id)) errors.push(`${where}: duplicate unit id`);
    unitIds.add(unit.id);
    const nodes = nodesByModel[unit.model];
    if (!nodes) {
      errors.push(`${where}: unknown model "${unit.model}"`);
      continue;
    }
    for (const item of unit.items) {
      const at = `${where}, item "${item.id}"`;
      if (itemIds.has(item.id)) errors.push(`${at}: duplicate item id`);
      itemIds.add(item.id);
      if (!item.answer?.trim()) errors.push(`${at}: empty answer`);
      if (!Array.isArray(item.aliases)) errors.push(`${at}: aliases must be a list`);
      const node = item.target?.node;
      if (!nodes.has(node)) errors.push(`${at}: node "${node}" not found in model "${unit.model}"`);
      const expected = node ? sideOfNode(node) : undefined;
      if (item.side !== expected) {
        errors.push(`${at}: side is "${item.side ?? 'none'}" but node "${node}" implies "${expected ?? 'none'}"`);
      } else if (item.side && !item.answer.toLowerCase().startsWith(item.side)) {
        errors.push(`${at}: answer must start with "${item.side}"`);
      }
      if (item.target?.kind === 'landmark') {
        const { point, radius } = item.target;
        if (!Array.isArray(point) || point.length !== 3 || point.some((n) => typeof n !== 'number')) {
          errors.push(`${at}: landmark point must be three numbers`);
        }
        if (!(radius > 0)) errors.push(`${at}: landmark radius must be positive`);
      }
    }
  }
  return errors;
}
```

`scripts/check-content.ts`:
```ts
import { readdirSync, readFileSync } from 'node:fs';
import type { Unit } from '../src/content/types.ts';
import { validateUnits } from '../src/content/validate.ts';
import { modelNodeNames } from './glb-names.ts';

const dir = new URL('../content/units/', import.meta.url);
const units: Unit[] = [];
const errors: string[] = [];

for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
  try {
    const unit = JSON.parse(readFileSync(new URL(file, dir), 'utf8')) as Unit;
    if (file !== `${unit.id}.json`) errors.push(`${file}: file name must be "${unit.id}.json"`);
    units.push(unit);
  } catch (e) {
    errors.push(`${file}: invalid JSON (${(e as Error).message})`);
  }
}

const nodesByModel: Record<string, Set<string>> = {};
for (const model of new Set(units.map((u) => u.model))) {
  try {
    nodesByModel[model] = modelNodeNames(model);
  } catch {
    // validateUnits reports it as an unknown model
  }
}

errors.push(...validateUnits(units, nodesByModel));
const itemCount = units.reduce((n, u) => n + u.items.length, 0);

if (errors.length > 0) {
  console.error(errors.join('\n'));
  console.error(`\n${errors.length} problem(s) found.`);
  process.exit(1);
}
console.log(`OK: ${units.length} units, ${itemCount} items.`);
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run src/content`
Expected: all content tests pass (validate 5, naming 4).

- [ ] **Step 5: Smoke-test the CLI on an empty content folder**

Run: `mkdir -p content/units && npm run check`
Expected: `OK: 0 units, 0 items.`

- [ ] **Step 6: Commit**

```bash
git add src/content scripts/check-content.ts
git commit -m "Add content validation and npm run check

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Skeleton draft generator, generated content, and loader

**Files:**
- Create: `scripts/draft.ts`, `scripts/draft-skeleton.ts`, `src/content/load.ts`
- Create (generated): `content/units/skull.json`, `content/units/vertebral-column-thorax.json`, `content/units/upper-limb.json`, `content/units/lower-limb.json`
- Test: `scripts/draft.test.ts`

**Interfaces:**
- Consumes: `baseOfNode`, `sideOfNode`, `sidedAnswer`, `slug`; `modelNodeNames`.
- Produces: `draftSkeleton(nodeNames: string[]): Unit[]` (four units, model `skeletal`); `aliasesFor(base: string): string[]`; `loadUnits(): Unit[]` (sorted by `order`).

Excluded from the draft: teeth, all cartilages, ethmoid air cells, sinuses, and foot sesamoids. Expected counts on the real model are skull 29, spine and thorax 53, upper limb 64, lower limb 62, for 208 total.

- [ ] **Step 1: Write the failing test**

`scripts/draft.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import { aliasesFor, draftSkeleton } from './draft.ts';
import { modelNodeNames } from './glb-names.ts';

const names = [
  'Femur.r', 'Femur.l', 'Vertebra C3', 'Upper canine.l', 'Costal cartilage of first rib.r', 'Fifth rib.l',
  'Humerus.r', 'Hamate bone.l', 'Distal phalanx of first finger of hand.r', 'Frontal bone', 'Sinus of frontal bone',
];

describe('draftSkeleton', () => {
  const units = draftSkeleton(names);
  const byId = Object.fromEntries(units.map((u) => [u.id, u]));
  const allNodes = units.flatMap((u) => u.items.map((i) => i.target.node));

  it('creates four ordered skeletal units', () => {
    expect(units.map((u) => u.id)).toEqual(['skull', 'vertebral-column-thorax', 'upper-limb', 'lower-limb']);
    expect(units.map((u) => u.order)).toEqual([1, 2, 3, 4]);
    expect(units.every((u) => u.model === 'skeletal')).toBe(true);
  });

  it('turns sided nodes into sided items, right before left', () => {
    expect(byId['lower-limb'].items.map((i) => i.id)).toEqual(['femur-r', 'femur-l']);
    expect(byId['lower-limb'].items[0]).toEqual({
      id: 'femur-r',
      answer: 'Right femur',
      side: 'right',
      aliases: [],
      target: { kind: 'mesh', node: 'Femur.r' },
    });
  });

  it('places bones in the right units', () => {
    expect(byId.skull.items.map((i) => i.target.node)).toEqual(['Frontal bone']);
    expect(byId['vertebral-column-thorax'].items.map((i) => i.target.node).sort()).toEqual(['Fifth rib.l', 'Vertebra C3']);
    expect(byId['upper-limb'].items.map((i) => i.target.node)).toEqual([
      'Hamate bone.l', 'Humerus.r', 'Distal phalanx of first finger of hand.r',
    ]);
  });

  it('leaves out teeth, cartilage, and sinuses', () => {
    expect(allNodes).not.toContain('Upper canine.l');
    expect(allNodes).not.toContain('Costal cartilage of first rib.r');
    expect(allNodes).not.toContain('Sinus of frontal bone');
  });

  it('matches the expected counts on the real model', () => {
    const real = draftSkeleton([...modelNodeNames('skeletal')]);
    expect(real.map((u) => u.items.length)).toEqual([29, 53, 64, 62]);
  });
});

describe('aliasesFor', () => {
  it('adds vertebra shorthand', () => {
    expect(aliasesFor('Vertebra C3')).toEqual(expect.arrayContaining(['c3', 'c3 vertebra', 'third cervical vertebra']));
  });
  it('drops a trailing "bone"', () => {
    expect(aliasesFor('Hamate bone')).toEqual(expect.arrayContaining(['hamate', 'unciform']));
  });
  it('adds thumb and toe names for phalanges', () => {
    expect(aliasesFor('Distal phalanx of first finger of hand')).toEqual(
      expect.arrayContaining(['distal phalanx of thumb', 'distal phalanx of pollex']),
    );
    expect(aliasesFor('Proximal phalanx of first finger of foot')).toEqual(
      expect.arrayContaining(['proximal phalanx of great toe', 'proximal phalanx of hallux']),
    );
  });
  it('adds numbered rib names', () => {
    expect(aliasesFor('Fifth rib')).toEqual(['rib 5']);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run scripts/draft.test.ts`
Expected: FAIL, cannot resolve `./draft.ts`.

- [ ] **Step 3: Implement**

`scripts/draft.ts`:
```ts
import { baseOfNode, sideOfNode, sidedAnswer, slug } from '../src/content/naming.ts';
import type { Item, Unit } from '../src/content/types.ts';

const EXCLUDE = [/tooth/i, /incisor/i, /canine/i, /premolar/i, /cartilage/i, /cells of ethmoid/i, /^Sinus of/, /^Sesamoid/];

const SKULL =
  /^((Frontal|Parietal|Occipital|Temporal|Sphenoid|Ethmoid|Nasal|Lacrimal|Zygomatic|Palatine|Inferior nasal concha|Hyoid) bone|Maxilla|Mandible|Vomer|Malleus|Incus|Stapes)$/;
const SPINE_THORAX =
  /^(Vertebra [CTL]\d+|Atlas \(C1\)|Axis \(C2\)|Sacrum|Coccyx|\w+ rib|Manubrium of sternum|Body of sternum|Xiphoid process)$/;
const UPPER =
  /(of hand$|metacarpal|^(Scaphoid|Lunate|Triquetrum|Pisiform|Trapezium|Trapezoid|Capitate|Hamate) bone$|^(Humerus|Radius|Ulna|Clavicle|Scapula)$)/;

const UNITS = [
  { id: 'skull', title: 'Skull, Ossicles & Hyoid', order: 1 },
  { id: 'vertebral-column-thorax', title: 'Vertebral Column & Thoracic Cage', order: 2 },
  { id: 'upper-limb', title: 'Pectoral Girdle & Upper Limb', order: 3 },
  { id: 'lower-limb', title: 'Pelvic Girdle & Lower Limb', order: 4 },
];

const ORDINALS = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth'];
const REGIONS: Record<string, string> = { C: 'cervical', T: 'thoracic', L: 'lumbar' };

const EXTRA_ALIASES: Record<string, string[]> = {
  'Hip bone': ['os coxae', 'coxal bone', 'innominate bone', 'pelvic bone'],
  Clavicle: ['collarbone'],
  Scapula: ['shoulder blade'],
  Patella: ['kneecap'],
  Talus: ['astragalus', 'ankle bone'],
  Calcaneus: ['heel bone'],
  Mandible: ['jaw bone', 'lower jaw'],
  'Manubrium of sternum': ['manubrium'],
  'Body of sternum': ['sternal body', 'gladiolus'],
  'Xiphoid process': ['xiphoid'],
  'Trapezium bone': ['greater multangular'],
  'Trapezoid bone': ['lesser multangular'],
  'Hamate bone': ['unciform'],
  'Inferior nasal concha bone': ['inferior turbinate'],
  Coccyx: ['tailbone'],
  'Atlas (C1)': ['atlas', 'c1', 'c1 vertebra', 'vertebra c1', 'first cervical vertebra'],
  'Axis (C2)': ['axis', 'c2', 'c2 vertebra', 'vertebra c2', 'second cervical vertebra'],
};

export function aliasesFor(base: string): string[] {
  const out = new Set(EXTRA_ALIASES[base] ?? []);
  if (base.endsWith(' bone')) out.add(base.slice(0, -' bone'.length));

  const vertebra = base.match(/^Vertebra ([CTL])(\d+)$/);
  if (vertebra) {
    const [, region, n] = vertebra;
    out.add(`${region}${n}`);
    out.add(`${region}${n} vertebra`);
    out.add(`${ORDINALS[Number(n)]} ${REGIONS[region]} vertebra`);
  }

  const rib = base.match(/^(\w+) rib$/);
  if (rib) {
    const n = ORDINALS.indexOf(rib[1].toLowerCase());
    if (n > 0) out.add(`rib ${n}`);
  }

  const phalanx = base.match(/^(Proximal|Middle|Distal) phalanx of (\w+) finger of (hand|foot)$/);
  if (phalanx) {
    const [, part, nth, limb] = phalanx;
    const first = nth === 'first';
    const digit = limb === 'hand' ? (first ? 'thumb' : `${nth} finger`) : first ? 'great toe' : `${nth} toe`;
    out.add(`${part} phalanx of ${digit}`);
    out.add(`${part} phalanx of ${nth} digit of ${limb}`);
    if (first) out.add(`${part} phalanx of ${limb === 'hand' ? 'pollex' : 'hallux'}`);
  }

  return [...out].map((a) => a.toLowerCase());
}

function unitFor(base: string): string {
  if (SKULL.test(base)) return 'skull';
  if (SPINE_THORAX.test(base)) return 'vertebral-column-thorax';
  if (UPPER.test(base)) return 'upper-limb';
  return 'lower-limb';
}

function compareItems(a: Item, b: Item): number {
  const rank = (i: Item) => (/phalanx/i.test(i.target.node) ? 1 : 0);
  return (
    rank(a) - rank(b) ||
    baseOfNode(a.target.node).localeCompare(baseOfNode(b.target.node), 'en', { numeric: true }) ||
    (a.side === 'right' ? -1 : 1)
  );
}

export function draftSkeleton(nodeNames: string[]): Unit[] {
  const byUnit = new Map(UNITS.map((u): [string, Item[]] => [u.id, []]));
  for (const node of nodeNames) {
    if (EXCLUDE.some((r) => r.test(node))) continue;
    const base = baseOfNode(node);
    const side = sideOfNode(node);
    byUnit.get(unitFor(base))!.push({
      id: slug(node),
      answer: sidedAnswer(base, side),
      ...(side ? { side } : {}),
      aliases: aliasesFor(base),
      target: { kind: 'mesh', node },
    });
  }
  return UNITS.map((u) => ({ ...u, model: 'skeletal', items: byUnit.get(u.id)!.sort(compareItems) }));
}
```

`scripts/draft-skeleton.ts`:
```ts
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { draftSkeleton } from './draft.ts';
import { modelNodeNames } from './glb-names.ts';

const force = process.argv.includes('--force');
const dir = new URL('../content/units/', import.meta.url);
mkdirSync(dir, { recursive: true });

for (const unit of draftSkeleton([...modelNodeNames('skeletal')])) {
  const file = new URL(`${unit.id}.json`, dir);
  if (existsSync(file) && !force) {
    console.log(`skip ${unit.id}.json (already exists; use --force to overwrite)`);
    continue;
  }
  writeFileSync(file, `${JSON.stringify(unit, null, 2)}\n`);
  console.log(`wrote ${unit.id}.json (${unit.items.length} items)`);
}
```

`src/content/load.ts`:
```ts
import type { Unit } from './types.ts';

const modules = import.meta.glob<Unit>('/content/units/*.json', { eager: true, import: 'default' });

export function loadUnits(): Unit[] {
  return Object.values(modules).sort((a, b) => a.order - b.order);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run scripts/draft.test.ts`
Expected: 9 tests pass. If the real-model count test fails, print the per-unit node lists, adjust the regexes in `scripts/draft.ts` so each bone lands in its anatomical unit, and update the expected counts with a comment explaining the change.

- [ ] **Step 5: Generate and check the content**

Run: `npm run draft && npm run check`
Expected:
```
wrote skull.json (29 items)
wrote vertebral-column-thorax.json (53 items)
wrote upper-limb.json (64 items)
wrote lower-limb.json (62 items)
OK: 4 units, 208 items.
```

- [ ] **Step 6: Type-check and commit**

Run: `npx tsc`
Expected: no output.

```bash
git add scripts/draft.ts scripts/draft-skeleton.ts scripts/draft.test.ts src/content/load.ts content
git commit -m "Generate skeletal units from the model and load them in the app

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: 3D viewer

**Files:**
- Create: `src/viewer/material.ts`, `src/viewer/viewer.ts`

**Interfaces:**
- Consumes: `Target` from `src/content/types.ts`.
- Produces: `class Viewer` with:
  - `canvas: HTMLCanvasElement` (getter)
  - `mount(container: HTMLElement): void`; `unmount(): void`
  - `loadModel(name: string): Promise<void>` (loads `/models/<name>.glb`, cached)
  - `hasNode(name: string): boolean`
  - `showInPlace(target: Target): void`: all pieces faded, target highlighted, framed with context
  - `isolate(target: Target): Promise<void>`: target alone, auto-rotating, landmark glow if any; resolves when the camera arrives
  - `previewLandmark(node: string, point: [number, number, number] | null, radius: number): void`
  - `stopRotation(): void`
  - `nodeLocalRadius(name: string): number`
  - `pick(clientX: number, clientY: number): { node: string; point: [number, number, number] } | null` (`point` is in node-local coordinates)

Notes for the implementer:
- three's `GLTFLoader` sanitizes object names (`Femur.r` becomes `Femurr`). Always look structures up by `userData.za_name`, which carries the original glTF node name (from the node's `extras`).
- Some nodes have child nodes (for example, `Frontal bone` has `Sinus of frontal bone`). A node's own meshes stop at descendants that carry their own `za_name`.
- glTF is Y-up. The skeleton is expected to face +Z. If the manual check in Task 10 shows the back of the skeleton, change `FRONT` to `(0, 0.15, -1)`.

There is no unit test for this task. three.js rendering needs a real GPU, so the viewer is verified in the browser in Task 10. This task's gate is a clean type-check and build.

- [ ] **Step 1: Write the material**

`src/viewer/material.ts`:
```ts
import * as THREE from 'three';

const BONE_COLOR = 0xe9dfc9;
const HIGHLIGHT_COLOR = 0xff8a3d;
const GLOW_COLOR = 0xff5a36;
const FADED_OPACITY = 0.12;

export type Look = 'normal' | 'faded' | 'highlight';

interface GlowUniforms {
  uGlowCenter: { value: THREE.Vector3 };
  uGlowRadius: { value: number };
  uGlowColor: { value: THREE.Color };
}

export type BoneMaterial = THREE.MeshStandardMaterial & { userData: { glow: GlowUniforms } };
export type BoneMesh = THREE.Mesh<THREE.BufferGeometry, BoneMaterial>;

/** Standard bone material with an optional spherical "landmark glow" in world space. */
export function createBoneMaterial(): BoneMaterial {
  const material = new THREE.MeshStandardMaterial({ color: BONE_COLOR, roughness: 0.75, metalness: 0 }) as BoneMaterial;
  const glow: GlowUniforms = {
    uGlowCenter: { value: new THREE.Vector3() },
    uGlowRadius: { value: 0 },
    uGlowColor: { value: new THREE.Color(GLOW_COLOR) },
  };
  material.userData.glow = glow;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, glow);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGlowWorld;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvGlowWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nvarying vec3 vGlowWorld;\nuniform vec3 uGlowCenter;\nuniform float uGlowRadius;\nuniform vec3 uGlowColor;',
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (uGlowRadius > 0.0) {
          float glowAmount = 1.0 - smoothstep(uGlowRadius * 0.8, uGlowRadius, distance(vGlowWorld, uGlowCenter));
          diffuseColor.rgb = mix(diffuseColor.rgb, uGlowColor, glowAmount * 0.85);
          totalEmissiveRadiance += uGlowColor * glowAmount * 0.35;
        }`,
      );
  };
  return material;
}

export function setLook(material: BoneMaterial, look: Look): void {
  const faded = look === 'faded';
  if (material.transparent !== faded) {
    material.transparent = faded;
    material.needsUpdate = true;
  }
  material.opacity = faded ? FADED_OPACITY : 1;
  material.depthWrite = !faded;
  material.emissive.set(look === 'highlight' ? HIGHLIGHT_COLOR : 0x000000);
  material.emissiveIntensity = look === 'highlight' ? 0.6 : 0;
}

export function setGlow(material: BoneMaterial, center: THREE.Vector3 | null, radius: number): void {
  material.userData.glow.uGlowRadius.value = center ? radius : 0;
  if (center) material.userData.glow.uGlowCenter.value.copy(center);
}
```

- [ ] **Step 2: Write the viewer**

`src/viewer/viewer.ts`:
```ts
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Target } from '../content/types.ts';
import { createBoneMaterial, setGlow, setLook, type BoneMesh } from './material.ts';

const FLY_MS = 800;
const FRONT = new THREE.Vector3(0, 0.15, 1).normalize();
const IN_PLACE_CONTEXT = 4; // in-place view shows this many target radii around the target
const IN_PLACE_MIN_FRACTION = 0.3; // ...but at least this fraction of the whole model

type LandmarkTarget = Extract<Target, { kind: 'landmark' }>;

export interface Pick {
  node: string;
  point: [number, number, number];
}

interface Flight {
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  start: number;
  distance: number;
  done: () => void;
}

function nodeName(obj: THREE.Object3D): string | undefined {
  const name: unknown = obj.userData.za_name;
  return typeof name === 'string' ? name : undefined;
}

function prepare(root: THREE.Object3D): THREE.Object3D {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) (obj as THREE.Mesh).material = createBoneMaterial();
  });
  root.updateMatrixWorld(true);
  return root;
}

/** Meshes that belong to `root` itself, not to descendant nodes with their own names. */
function ownMeshes(root: THREE.Object3D): BoneMesh[] {
  const out: BoneMesh[] = [];
  const visit = (obj: THREE.Object3D, isRoot: boolean) => {
    const name = nodeName(obj);
    if (!isRoot && name !== undefined && name !== nodeName(root)) return;
    if ((obj as THREE.Mesh).isMesh) out.push(obj as BoneMesh);
    for (const child of obj.children) visit(child, false);
  };
  visit(root, true);
  return out;
}

export class Viewer {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
  private readonly controls: OrbitControls;
  private readonly raycaster = new THREE.Raycaster();
  private readonly loader: GLTFLoader;
  private readonly models = new Map<string, Promise<THREE.Object3D>>();
  private current: { name: string; root: THREE.Object3D } | null = null;
  private nodes = new Map<string, THREE.Object3D>();
  private meshes = new Map<string, BoneMesh[]>();
  private glowNode: string | null = null;
  private flight: Flight | null = null;
  private observer: ResizeObserver | null = null;
  private raf = 0;

  constructor() {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7f72, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(1, 1.5, 2);
    this.camera.add(key);
    this.scene.add(this.camera);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.autoRotateSpeed = 1.5;
    this.loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath('/draco/'));
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  mount(container: HTMLElement): void {
    container.append(this.renderer.domElement);
    this.observer = new ResizeObserver(() => this.resize(container));
    this.observer.observe(container);
    this.resize(container);
    const tick = (now: number) => {
      this.raf = requestAnimationFrame(tick);
      this.step(now);
    };
    this.raf = requestAnimationFrame(tick);
  }

  unmount(): void {
    cancelAnimationFrame(this.raf);
    this.observer?.disconnect();
    this.observer = null;
    this.renderer.domElement.remove();
    this.finishFlight();
  }

  async loadModel(name: string): Promise<void> {
    if (this.current?.name === name) return;
    let pending = this.models.get(name);
    if (!pending) {
      pending = this.loader.loadAsync(`/models/${name}.glb`).then((gltf) => prepare(gltf.scene));
      this.models.set(name, pending);
    }
    const root = await pending;
    if (this.current) this.scene.remove(this.current.root);
    this.scene.add(root);
    this.current = { name, root };
    this.nodes = new Map();
    root.traverse((obj) => {
      const n = nodeName(obj);
      if (n !== undefined && !this.nodes.has(n)) this.nodes.set(n, obj);
    });
    this.meshes = new Map([...this.nodes].map(([n, obj]): [string, BoneMesh[]] => [n, ownMeshes(obj)]));
    this.glowNode = null;
  }

  hasNode(name: string): boolean {
    return this.nodes.has(name);
  }

  showInPlace(target: Target): void {
    this.applyGlow(null);
    for (const [name, meshes] of this.meshes) {
      for (const mesh of meshes) {
        mesh.visible = true;
        setLook(mesh.material, name === target.node ? 'highlight' : 'faded');
      }
    }
    this.controls.autoRotate = false;
    const focus = this.sphereOf([target.node]);
    const whole = this.sphereOf([...this.meshes.keys()]);
    const radius = Math.max(focus.radius * IN_PLACE_CONTEXT, whole.radius * IN_PLACE_MIN_FRACTION);
    this.jumpTo(focus.center, radius);
  }

  isolate(target: Target): Promise<void> {
    for (const [name, meshes] of this.meshes) {
      for (const mesh of meshes) {
        mesh.visible = name === target.node;
        setLook(mesh.material, 'normal');
      }
    }
    this.applyGlow(target.kind === 'landmark' ? target : null);
    this.controls.autoRotate = true;
    const sphere = this.sphereOf([target.node]);
    return this.flyTo(sphere.center, sphere.radius);
  }

  previewLandmark(node: string, point: [number, number, number] | null, radius: number): void {
    this.applyGlow(point ? { kind: 'landmark', node, point, radius } : null);
  }

  stopRotation(): void {
    this.controls.autoRotate = false;
  }

  nodeLocalRadius(name: string): number {
    const node = this.nodes.get(name);
    if (!node) return 0;
    return this.sphereOf([name]).radius / node.matrixWorld.getMaxScaleOnAxis();
  }

  pick(clientX: number, clientY: number): Pick | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const visible = [...this.meshes.values()].flat().filter((m) => m.visible);
    const hit = this.raycaster.intersectObjects(visible, false)[0];
    if (!hit) return null;
    const name = this.ownerOf(hit.object);
    if (!name) return null;
    const local = this.nodes.get(name)!.worldToLocal(hit.point.clone());
    return { node: name, point: [local.x, local.y, local.z] };
  }

  private ownerOf(obj: THREE.Object3D | null): string | null {
    for (let o = obj; o; o = o.parent) {
      const name = nodeName(o);
      if (name !== undefined && this.nodes.get(name) === o) return name;
    }
    return null;
  }

  private applyGlow(target: LandmarkTarget | null): void {
    if (this.glowNode) for (const m of this.meshes.get(this.glowNode) ?? []) setGlow(m.material, null, 0);
    this.glowNode = null;
    if (!target) return;
    const node = this.nodes.get(target.node);
    if (!node) return;
    const center = node.localToWorld(new THREE.Vector3(...target.point));
    const radius = target.radius * node.matrixWorld.getMaxScaleOnAxis();
    for (const m of this.meshes.get(target.node) ?? []) setGlow(m.material, center, radius);
    this.glowNode = target.node;
  }

  private sphereOf(names: string[]): THREE.Sphere {
    const box = new THREE.Box3();
    for (const name of names) {
      for (const mesh of this.meshes.get(name) ?? []) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        box.union(mesh.geometry.boundingBox!.clone().applyMatrix4(mesh.matrixWorld));
      }
    }
    return box.getBoundingSphere(new THREE.Sphere());
  }

  private distanceFor(radius: number): number {
    const vfov = THREE.MathUtils.degToRad(this.camera.fov);
    const hfov = 2 * Math.atan(Math.tan(vfov / 2) * this.camera.aspect);
    return (radius * 1.1) / Math.sin(Math.min(vfov, hfov) / 2);
  }

  private setClipping(distance: number): void {
    this.camera.near = distance / 100;
    this.camera.far = distance * 100;
    this.camera.updateProjectionMatrix();
  }

  private setZoomLimits(distance: number): void {
    this.controls.minDistance = distance * 0.25;
    this.controls.maxDistance = distance * 4;
  }

  private jumpTo(center: THREE.Vector3, radius: number): void {
    this.finishFlight();
    const distance = this.distanceFor(radius);
    this.controls.target.copy(center);
    this.camera.position.copy(center).addScaledVector(FRONT, distance);
    this.setClipping(distance);
    this.setZoomLimits(distance);
    this.controls.update();
  }

  private flyTo(center: THREE.Vector3, radius: number): Promise<void> {
    this.finishFlight();
    const direction = this.camera.position.clone().sub(this.controls.target).normalize();
    const distance = this.distanceFor(radius);
    this.setClipping(distance);
    return new Promise((resolve) => {
      this.flight = {
        fromPos: this.camera.position.clone(),
        toPos: center.clone().addScaledVector(direction, distance),
        fromTarget: this.controls.target.clone(),
        toTarget: center.clone(),
        start: performance.now(),
        distance,
        done: resolve,
      };
    });
  }

  private finishFlight(): void {
    const flight = this.flight;
    this.flight = null;
    flight?.done();
  }

  private step(now: number): void {
    const f = this.flight;
    if (f) {
      const t = Math.min(1, Math.max(0, (now - f.start) / FLY_MS));
      const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      this.camera.position.lerpVectors(f.fromPos, f.toPos, eased);
      this.controls.target.lerpVectors(f.fromTarget, f.toTarget, eased);
      this.camera.lookAt(this.controls.target);
      if (t === 1) {
        this.setZoomLimits(f.distance);
        this.finishFlight();
      }
    } else {
      this.controls.update();
    }
    this.renderer.render(this.scene, this.camera);
  }

  private resize(container: HTMLElement): void {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}
```

- [ ] **Step 3: Type-check and build**

Run: `npx tsc && npx vite build`
Expected: `tsc` prints nothing, and the build ends with `built in`.

- [ ] **Step 4: Commit**

```bash
git add src/viewer
git commit -m "Add three.js viewer with highlight, isolate, landmark glow, and picking

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: App screens: home, study, progress, about

**Files:**
- Create: `src/styles.css`, `src/ui/dom.ts`, `src/ui/app.ts`, `src/ui/home.ts`, `src/ui/study.ts`, `src/ui/progress.ts`, `src/ui/about.ts`
- Modify: `src/main.ts` (replace the placeholder entirely)

**Interfaces:**
- Consumes: everything above.
- Produces: `h(tag, props?, ...children)`, `sleep(ms)`, `dayKey(date)`, `downloadText(filename, text)`; `type Screen`; `interface App { units; store; viewer; root; go(screen) }`; `type Cleanup = () => void`; `renderHome`, `renderStudy`, `renderProgress`, `renderAbout`, each `(app: App, ...) => Cleanup`. The `editor` screen case is an empty placeholder until Task 11.

- [ ] **Step 1: Write the styles**

`src/styles.css`:
```css
:root {
  --bg: #f6f4ef;
  --surface: #ffffff;
  --text: #1d1b18;
  --muted: #6b665e;
  --border: #ddd8ce;
  --accent: #2f6fdf;
  --accent-text: #ffffff;
  --good: #1f8a4c;
  --close: #b7791f;
  --bad: #c53030;
  --viewer-bg: #ece8df;
  color-scheme: light;
}

@media (prefers-color-scheme: dark) {
  :root {
    --bg: #151412;
    --surface: #1f1d1a;
    --text: #ece8e1;
    --muted: #a39d93;
    --border: #34312c;
    --accent: #6b9cff;
    --accent-text: #0d0d0d;
    --good: #4ade80;
    --close: #f6c453;
    --bad: #f87171;
    --viewer-bg: #1a1917;
    color-scheme: dark;
  }
}

* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body { background: var(--bg); color: var(--text); font: 16px/1.5 system-ui, -apple-system, sans-serif; }
#app { min-height: 100%; display: flex; flex-direction: column; }

.page { max-width: 760px; width: 100%; margin: 0 auto; padding: 24px 16px 48px; }
h1 { font-size: 1.6rem; margin: 0 0 4px; }
h2 { font-size: 1.15rem; margin: 28px 0 8px; }
.muted { color: var(--muted); }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px; overflow-x: auto; }
.row { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
pre.notice { white-space: pre-wrap; font-size: 0.8rem; }

.banner {
  display: flex; gap: 12px; align-items: center; flex-wrap: wrap;
  margin: 0 0 16px; padding: 10px 14px; border-radius: 10px;
  border: 1px solid var(--close); background: color-mix(in srgb, var(--close) 18%, var(--surface));
}
.banner.error { border-color: var(--bad); background: color-mix(in srgb, var(--bad) 15%, var(--surface)); }

button {
  font: inherit; padding: 8px 14px; border-radius: 8px; cursor: pointer;
  border: 1px solid var(--border); background: var(--surface); color: var(--text);
}
button.primary { background: var(--accent); color: var(--accent-text); border-color: var(--accent); font-weight: 600; }
button:disabled { opacity: 0.5; cursor: default; }
input[type='text'], input[type='number'], select {
  font: inherit; padding: 8px 10px; border-radius: 8px;
  border: 1px solid var(--border); background: var(--surface); color: var(--text);
}
input[type='number'] { width: 6em; }

.unit-list { display: grid; gap: 8px; }
.unit-list label {
  display: flex; gap: 12px; align-items: center; padding: 12px 14px; cursor: pointer;
  background: var(--surface); border: 1px solid var(--border); border-radius: 10px;
}
.unit-list .title { font-weight: 600; }
.unit-list .stats { font-size: 0.875rem; color: var(--muted); }

table { width: 100%; border-collapse: collapse; }
th, td { text-align: left; padding: 8px 6px; border-bottom: 1px solid var(--border); }
th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; }

.study { flex: 1; display: flex; flex-direction: column; height: 100vh; height: 100dvh; }
.study-top { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 10px 16px; border-bottom: 1px solid var(--border); }
.study .banner { margin: 8px 16px 0; }
.viewer { flex: 1; min-height: 0; position: relative; background: var(--viewer-bg); touch-action: none; }
.viewer canvas { display: block; width: 100%; height: 100%; }
.answer-panel { display: grid; gap: 10px; padding: 16px; border-top: 1px solid var(--border); background: var(--surface); }
.hint { font: 600 1.5rem/1.2 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: 0.08em; overflow-wrap: anywhere; }
.answer-panel input { width: 100%; font-size: 1.15rem; }
.feedback { min-height: 1.5em; font-weight: 600; }
.feedback.correct { color: var(--good); }
.feedback.close { color: var(--close); }
.feedback.wrong { color: var(--bad); }
.shake { animation: shake 0.3s; }
@keyframes shake { 25% { transform: translateX(-6px); } 75% { transform: translateX(6px); } }

.editor { display: grid; grid-template-columns: 320px 1fr; height: 100vh; height: 100dvh; }
.editor-panel {
  display: grid; gap: 12px; align-content: start; padding: 16px; overflow: auto;
  border-right: 1px solid var(--border); background: var(--surface);
}
.editor-panel label { display: grid; gap: 4px; font-size: 0.9rem; }

@media (max-width: 700px) {
  .editor { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
  .editor-panel { max-height: 50vh; border-right: 0; border-bottom: 1px solid var(--border); }
}
```

- [ ] **Step 2: Write the DOM helpers and app types**

`src/ui/dom.ts`:
```ts
type Child = Node | string;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  Object.assign(el, props);
  el.append(...children);
  return el;
}

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export function dayKey(date: Date): string {
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${mm}-${dd}`;
}

export function downloadText(filename: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  h('a', { href: url, download: filename }).click();
  URL.revokeObjectURL(url);
}
```

`src/ui/app.ts`:
```ts
import type { Unit } from '../content/types.ts';
import type { Mode } from '../quiz/match.ts';
import type { Store } from '../storage/store.ts';
import type { Viewer } from '../viewer/viewer.ts';

export type Screen =
  | { name: 'home' }
  | { name: 'study'; unitIds: string[]; mode: Mode }
  | { name: 'progress' }
  | { name: 'about' }
  | { name: 'editor' };

export type Cleanup = () => void;

export interface App {
  units: Unit[];
  store: Store;
  viewer: Viewer;
  root: HTMLElement;
  go(screen: Screen): void;
}
```

- [ ] **Step 3: Write the home screen**

`src/ui/home.ts`:
```ts
import { unitStats } from '../quiz/stats.ts';
import { isDue } from '../srs/scheduler.ts';
import { backupOverdue, exportBackup, importBackup } from '../storage/backup.ts';
import type { App, Cleanup } from './app.ts';
import { dayKey, downloadText, h } from './dom.ts';

export function renderHome(app: App): Cleanup {
  const page = h('main', { className: 'page' });
  app.root.append(page);
  void draw();

  function exportButton(label: string): HTMLButtonElement {
    return h('button', {
      textContent: label,
      onclick: async () => {
        const now = new Date();
        downloadText(`anatomy-trainer-backup-${dayKey(now)}.json`, await exportBackup(app.store, now));
        void draw();
      },
    });
  }

  function importControls(): HTMLElement {
    const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
    const status = h('span', { className: 'muted' });
    file.onchange = async () => {
      const chosen = file.files?.[0];
      if (!chosen) return;
      const text = await chosen.text();
      file.value = '';
      const replace = h('button', { className: 'primary', textContent: 'Replace my progress' });
      const cancel = h('button', { textContent: 'Cancel', onclick: () => status.replaceChildren() });
      replace.onclick = async () => {
        try {
          const count = await importBackup(app.store, text);
          status.textContent = `Imported ${count} items.`;
          setTimeout(() => void draw(), 1200);
        } catch (e) {
          status.textContent = (e as Error).message;
        }
      };
      status.replaceChildren(`Replace all current progress with ${chosen.name}? `, replace, ' ', cancel);
    };
    return h('span', { className: 'row' }, h('button', { textContent: 'Import backup', onclick: () => file.click() }), file, status);
  }

  async function draw(): Promise<void> {
    const [progress, settings] = await Promise.all([app.store.allProgress(), app.store.getSettings()]);
    const now = new Date();
    page.replaceChildren(
      h('h1', { textContent: 'Anatomy Trainer' }),
      h('p', { className: 'muted', textContent: 'Pick the units to study, then name each structure.' }),
    );

    if (!app.store.persistent) {
      page.append(h('div', { className: 'banner error', textContent: "This browser isn't saving progress. Export a backup before you close the tab." }));
    } else if (progress.size > 0 && backupOverdue(settings, now)) {
      page.append(h('div', { className: 'banner' }, "It's been a week or more since your last backup.", exportButton('Export now')));
    }

    const boxes: HTMLInputElement[] = [];
    const list = h('div', { className: 'unit-list' });
    const all = h('input', { type: 'checkbox' });
    list.append(h('label', {}, all, h('span', { className: 'title', textContent: 'Everything' })));
    for (const unit of app.units) {
      const stats = unitStats(unit.items, progress);
      const due = unit.items.filter((i) => {
        const p = progress.get(i.id);
        return p !== undefined && isDue(p.card, now);
      }).length;
      const box = h('input', { type: 'checkbox', value: unit.id });
      boxes.push(box);
      list.append(
        h('label', {}, box, h('span', {},
          h('div', { className: 'title', textContent: unit.title }),
          h('div', { className: 'stats', textContent: `${due} due · ${stats.fresh} new · ${stats.learning} learning · ${stats.mastered} mastered` }),
        )),
      );
    }

    const start = h('button', { className: 'primary', textContent: 'Start studying', disabled: true });
    const sync = () => {
      start.disabled = !boxes.some((b) => b.checked);
      all.checked = boxes.length > 0 && boxes.every((b) => b.checked);
    };
    all.onchange = () => {
      for (const b of boxes) b.checked = all.checked;
      sync();
    };
    for (const b of boxes) b.onchange = sync;

    const lenient = h('input', { type: 'radio', name: 'mode', value: 'lenient', checked: settings.mode === 'lenient' });
    const strict = h('input', { type: 'radio', name: 'mode', value: 'strict', checked: settings.mode === 'strict' });
    const newPerDay = h('input', { type: 'number', min: '0', max: '500', value: String(settings.newPerDay) });
    newPerDay.onchange = async () => {
      const n = Math.max(0, Math.min(500, Math.round(Number(newPerDay.value) || 0)));
      newPerDay.value = String(n);
      await app.store.putSettings({ ...(await app.store.getSettings()), newPerDay: n });
    };

    start.onclick = async () => {
      const mode = strict.checked ? 'strict' : 'lenient';
      await app.store.putSettings({ ...(await app.store.getSettings()), mode });
      app.go({ name: 'study', unitIds: boxes.filter((b) => b.checked).map((b) => b.value), mode });
    };

    const more = h('div', { className: 'row' },
      h('button', { textContent: 'Progress', onclick: () => app.go({ name: 'progress' }) }),
      exportButton('Export backup'),
      importControls(),
      h('button', { textContent: 'About & credits', onclick: () => app.go({ name: 'about' }) }),
    );
    if (import.meta.env.DEV) {
      more.append(h('button', { textContent: 'Landmark editor', onclick: () => app.go({ name: 'editor' }) }));
    }

    page.append(
      h('h2', { textContent: 'Units' }),
      list,
      h('h2', { textContent: 'Session' }),
      h('div', { className: 'row' }, h('label', {}, lenient, ' Lenient spelling'), h('label', {}, strict, ' Strict spelling')),
      h('p', {}, h('label', {}, 'New items per day ', newPerDay)),
      h('p', {}, start),
      h('h2', { textContent: 'More' }),
      more,
    );
  }

  return () => {};
}
```

- [ ] **Step 4: Write the study screen**

`src/ui/study.ts`:
```ts
import type { Item } from '../content/types.ts';
import { maskHint } from '../quiz/hint.ts';
import { checkAnswer, type Mode, type Verdict } from '../quiz/match.ts';
import { buildQueue, Session } from '../quiz/session.ts';
import { gradeFor, newCard, review } from '../srs/scheduler.ts';
import type { ItemProgress, Settings } from '../storage/store.ts';
import type { App, Cleanup } from './app.ts';
import { dayKey, h, sleep } from './dom.ts';

const IN_PLACE_MS = 1500;
const CORRECT_PAUSE_MS = 900;
const CLOSE_PAUSE_MS = 2200;
const RETYPE_PAUSE_MS = 500;

type Phase = 'loading' | 'answer' | 'feedback' | 'retype' | 'done';

export function renderStudy(app: App, unitIds: string[], mode: Mode): Cleanup {
  let alive = true;
  let pending: ReturnType<typeof setTimeout> | undefined;
  let session = new Session([]);
  let progress = new Map<string, ItemProgress>();
  let settings: Settings;
  let phase: Phase = 'loading';
  let revealed = 1;
  let skipped = 0;
  let answered = 0;

  const units = app.units.filter((u) => unitIds.includes(u.id));
  const modelOf = new Map<string, string>();
  for (const u of units) for (const i of u.items) modelOf.set(i.id, u.model);
  const items = units.flatMap((u) => u.items);

  const counter = h('span', { className: 'muted' });
  const warning = h('div', { className: 'banner error', hidden: true });
  const viewerBox = h('div', { className: 'viewer' });
  const hint = h('div', { className: 'hint', textContent: ' ' });
  const feedback = h('div', { className: 'feedback' });
  const input = h('input', { type: 'text', placeholder: 'Type the name…', autocomplete: 'off', spellcheck: false, disabled: true });
  input.setAttribute('autocapitalize', 'off');
  const check = h('button', { className: 'primary', textContent: 'Check', disabled: true });
  const moreHint = h('button', { textContent: 'More hint', disabled: true });
  const panel = h('div', { className: 'answer-panel' }, hint, feedback, input, h('div', { className: 'row' }, check, moreHint));

  app.root.append(
    h('div', { className: 'study' },
      h('div', { className: 'study-top' },
        h('strong', { textContent: mode === 'strict' ? 'Strict spelling' : 'Lenient spelling' }),
        counter,
        h('button', { textContent: 'Exit', onclick: () => app.go({ name: 'home' }) }),
      ),
      warning,
      viewerBox,
      panel,
    ),
  );
  app.viewer.mount(viewerBox);

  function showWarning(text: string): void {
    warning.hidden = false;
    warning.textContent = text;
  }

  function setFeedback(kind: Verdict, text: string): void {
    feedback.className = `feedback ${kind}`;
    feedback.textContent = text;
  }

  function setInputs(enabled: boolean): void {
    input.disabled = !enabled;
    check.disabled = !enabled;
    moreHint.disabled = !enabled || phase !== 'answer';
  }

  function finish(message = `Session complete: ${answered} answers.`): void {
    phase = 'done';
    counter.textContent = '';
    panel.replaceChildren(
      h('p', { textContent: message }),
      h('button', { className: 'primary', textContent: 'Back to home', onclick: () => app.go({ name: 'home' }) }),
    );
  }

  async function showItem(): Promise<void> {
    clearTimeout(pending);
    const item = session.current();
    counter.textContent = `${session.remaining()} left`;
    if (!item) return finish();

    phase = 'loading';
    setInputs(false);
    input.value = '';
    feedback.textContent = '';
    hint.textContent = ' ';

    try {
      await app.viewer.loadModel(modelOf.get(item.id)!);
    } catch {
      showWarning('Could not load the 3D model. Make sure the dev server is running, then reload.');
      return;
    }
    if (!alive) return;
    if (!app.viewer.hasNode(item.target.node)) {
      skipped += 1;
      showWarning(`Skipped ${skipped} item(s) whose model piece is missing. Run "npm run check" for details.`);
      session.advance(false);
      return showItem();
    }

    app.viewer.showInPlace(item.target);
    await sleep(IN_PLACE_MS);
    if (!alive || session.current() !== item) return;
    await app.viewer.isolate(item.target);
    if (!alive) return;

    revealed = 1;
    hint.textContent = maskHint(item.answer, revealed);
    phase = 'answer';
    setInputs(true);
    input.focus();
  }

  async function record(item: Item, verdict: Verdict): Promise<void> {
    const now = new Date();
    const existing = progress.get(item.id);
    const entry: ItemProgress = {
      itemId: item.id,
      card: review(existing?.card ?? newCard(now), gradeFor(verdict, revealed > 1), now),
      againCount: (existing?.againCount ?? 0) + (verdict === 'wrong' ? 1 : 0),
    };
    progress.set(item.id, entry);
    answered += 1;
    try {
      await app.store.putProgress(entry);
      if (!existing) {
        const today = dayKey(now);
        const count = settings.newToday.date === today ? settings.newToday.count + 1 : 1;
        settings = { ...settings, newToday: { date: today, count } };
        await app.store.putSettings(settings);
      }
    } catch {
      showWarning('Progress could not be saved. Export a backup from the home screen.');
    }
  }

  function next(requeue: boolean): void {
    clearTimeout(pending);
    session.advance(requeue);
    void showItem();
  }

  async function submit(): Promise<void> {
    const item = session.current();
    if (!item) return;

    if (phase === 'feedback') return next(false);

    if (phase === 'answer') {
      if (!input.value.trim()) return;
      const verdict = checkAnswer(input.value, item, mode);
      phase = verdict === 'wrong' ? 'retype' : 'feedback';
      moreHint.disabled = true;
      hint.textContent = item.answer;
      await record(item, verdict);
      if (verdict === 'wrong') {
        setFeedback('wrong', `✗ It's "${item.answer}". Type it once to continue.`);
        input.value = '';
        return;
      }
      if (verdict === 'correct') setFeedback('correct', '✓ Correct');
      else setFeedback('close', `≈ Close. It's spelled "${item.answer}".`);
      pending = setTimeout(() => next(false), verdict === 'correct' ? CORRECT_PAUSE_MS : CLOSE_PAUSE_MS);
      return;
    }

    if (phase === 'retype') {
      if (checkAnswer(input.value, item, 'strict') === 'correct') {
        setFeedback('correct', '✓ Got it');
        phase = 'feedback';
        pending = setTimeout(() => next(true), RETYPE_PAUSE_MS);
      } else {
        input.classList.remove('shake');
        void input.offsetWidth; // restart the animation
        input.classList.add('shake');
      }
    }
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void submit();
    }
  });
  check.onclick = () => void submit();
  moreHint.onclick = () => {
    const item = session.current();
    if (!item || phase !== 'answer') return;
    const longest = Math.max(...item.answer.split(' ').map((w) => w.replace(/[^a-z0-9]/gi, '').length));
    revealed = Math.min(revealed + 1, longest);
    hint.textContent = maskHint(item.answer, revealed);
    if (revealed >= longest) moreHint.disabled = true;
    input.focus();
  };

  void (async () => {
    [progress, settings] = await Promise.all([app.store.allProgress(), app.store.getSettings()]);
    if (!alive) return;
    const now = new Date();
    const usedToday = settings.newToday.date === dayKey(now) ? settings.newToday.count : 0;
    session = new Session(buildQueue(items, progress, now, settings.newPerDay - usedToday));
    if (session.remaining() === 0) {
      finish('Nothing is due right now. Come back later, or raise "New items per day" on the home screen.');
      return;
    }
    await showItem();
  })();

  return () => {
    alive = false;
    clearTimeout(pending);
    app.viewer.unmount();
  };
}
```

- [ ] **Step 5: Write the progress and about screens**

`src/ui/progress.ts`:
```ts
import { troubleItems, unitStats } from '../quiz/stats.ts';
import type { App, Cleanup } from './app.ts';
import { h } from './dom.ts';

export function renderProgress(app: App): Cleanup {
  const page = h('main', { className: 'page' },
    h('p', {}, h('button', { textContent: '← Back', onclick: () => app.go({ name: 'home' }) })),
    h('h1', { textContent: 'Progress' }),
  );
  app.root.append(page);

  void (async () => {
    const progress = await app.store.allProgress();
    const headers = ['Unit', 'Total', 'New', 'Learning', 'Mastered'];
    const body = h('tbody');
    for (const unit of app.units) {
      const s = unitStats(unit.items, progress);
      body.append(h('tr', {},
        h('td', { textContent: unit.title }),
        ...[s.total, s.fresh, s.learning, s.mastered].map((n) => h('td', { className: 'num', textContent: String(n) })),
      ));
    }
    const table = h('table', {},
      h('thead', {}, h('tr', {}, ...headers.map((t, i) => h('th', { className: i ? 'num' : '', textContent: t })))),
      body,
    );

    const trouble = troubleItems(app.units.flatMap((u) => u.items), progress);
    const troubleView = trouble.length
      ? h('table', {},
          h('thead', {}, h('tr', {},
            h('th', { textContent: 'Structure' }),
            h('th', { className: 'num', textContent: 'Lapses' }),
            h('th', { className: 'num', textContent: 'Misses' }),
          )),
          h('tbody', {}, ...trouble.map((item) => {
            const p = progress.get(item.id)!;
            return h('tr', {},
              h('td', { textContent: item.answer }),
              h('td', { className: 'num', textContent: String(p.card.lapses) }),
              h('td', { className: 'num', textContent: String(p.againCount) }),
            );
          })),
        )
      : h('p', { className: 'muted', textContent: 'No misses yet.' });

    page.append(
      h('div', { className: 'card' }, table),
      h('p', { className: 'muted', textContent: 'Mastered means the review schedule expects you to remember it for at least 21 days.' }),
      h('h2', { textContent: 'Trouble items' }),
      h('div', { className: 'card' }, troubleView),
    );
  })();

  return () => {};
}
```

`src/ui/about.ts`:
```ts
import notice from '../../licenses/3d-anatomy-NOTICE.txt?raw';
import type { App, Cleanup } from './app.ts';
import { h } from './dom.ts';

export function renderAbout(app: App): Cleanup {
  app.root.append(
    h('main', { className: 'page' },
      h('p', {}, h('button', { textContent: '← Back', onclick: () => app.go({ name: 'home' }) })),
      h('h1', { textContent: 'About & credits' }),
      h('p', { textContent: 'A personal study tool for non-commercial use.' }),
      h('h2', { textContent: '3D models' }),
      h('p', { textContent: 'BodyParts3D - The Database Center for Life Science - CC-BY-SA 2.1 Japan' }),
      h('p', { textContent: 'Z-Anatomy - The open source atlas of anatomy - CC-BY-SA 4.0' }),
      h('p', { textContent: 'Prepared for the web by the 3d-anatomy project (github.com/nqwrc/3d-anatomy), distributed under CC BY-NC-SA 4.0.' }),
      h('h2', { textContent: 'Full notice' }),
      h('pre', { className: 'card notice', textContent: notice }),
    ),
  );
  return () => {};
}
```

- [ ] **Step 6: Replace `src/main.ts`**

```ts
import './styles.css';
import { loadUnits } from './content/load.ts';
import { memoryStore, openStore, type Store } from './storage/store.ts';
import { renderAbout } from './ui/about.ts';
import type { App, Cleanup, Screen } from './ui/app.ts';
import { renderHome } from './ui/home.ts';
import { renderProgress } from './ui/progress.ts';
import { renderStudy } from './ui/study.ts';
import { Viewer } from './viewer/viewer.ts';

async function start(): Promise<void> {
  const root = document.getElementById('app')!;
  let store: Store;
  try {
    store = await openStore();
  } catch {
    store = memoryStore();
  }

  let cleanup: Cleanup | undefined;
  const app: App = {
    units: loadUnits(),
    store,
    viewer: new Viewer(),
    root,
    go(screen: Screen) {
      cleanup?.();
      cleanup = undefined;
      root.replaceChildren();
      switch (screen.name) {
        case 'home':
          cleanup = renderHome(app);
          break;
        case 'study':
          cleanup = renderStudy(app, screen.unitIds, screen.mode);
          break;
        case 'progress':
          cleanup = renderProgress(app);
          break;
        case 'about':
          cleanup = renderAbout(app);
          break;
        case 'editor':
          break;
      }
    },
  };
  app.go({ name: 'home' });
}

void start();
```

- [ ] **Step 7: Type-check, test, build**

Run: `npx tsc && npm test && npx vite build`
Expected: `tsc` prints nothing, all tests pass, and the build ends with `built in`.

- [ ] **Step 8: Verify in the browser**

Start the server in the background with `npx vite --port 5173 --strictPort`. Open `http://localhost:5173` in a browser (use the `claude-in-chrome` skill, or the `run` skill if that isn't available) and check each of these:

1. Home lists four units with `0 due · N new · 0 learning · 0 mastered` (29, 53, 64, 62 new).
2. Select **Pelvic Girdle & Lower Limb**, keep Lenient, and click **Start studying**. The whole skeleton appears faded, with an orange highlighted bone, framed with surrounding context. After about 1.5 s the camera flies to that bone alone, and it rotates.
3. The skeleton faces the camera in the in-place view. If you see its back, set `FRONT` in `src/viewer/viewer.ts` to `new THREE.Vector3(0, 0.15, -1).normalize()` and recheck.
4. The hint shows masked words (first item `R____ c________` for "Right calcaneus"). **More hint** reveals another letter per word.
5. Type the answer correctly: green "✓ Correct", then the next item. Type it with one typo: amber "Close" with the correct spelling. Type the wrong side: red, and the item stays until the exact answer is retyped.
6. Exit, then open **Progress**: the counts reflect the answers, and missed items appear under Trouble items.
7. Reload the page: the progress is still there.
8. Resize the window to phone width (390 px): there's no horizontal scroll, and the answer panel stays visible under the model.

Fix anything that fails, rerun Step 7, and recheck. Don't click the **Import backup** flow here. It's checked in Task 12.

- [ ] **Step 9: Commit**

```bash
git add src index.html
git commit -m "Add home, study, progress, and about screens

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: Landmark editor and save endpoint

**Files:**
- Create: `dev/landmark-api.ts`, `src/ui/editor.ts`
- Modify: `vite.config.ts`, `src/main.ts` (the `editor` case and the initial screen)
- Test: `dev/landmark-api.test.ts`

**Interfaces:**
- Consumes: `Item`, `Unit`, `sideOfNode`, `sidedAnswer`, `slug`, `App`, `Cleanup`, `h`, and the `Viewer` methods `loadModel`, `isolate`, `stopRotation`, `previewLandmark`, `nodeLocalRadius`, `pick`, `canvas`.
- Produces: `upsertItem(unit: Unit, item: Item): Unit`; Vite plugin `landmarkApi(): Plugin` serving `POST /__api/landmark` with body `{ unitId: string; item: Item }`, which writes `content/units/<unitId>.json`; `renderEditor(app: App): Cleanup`.
- Landmark ids are `${slug(name)}-${slug(node)}`, e.g. `greater-trochanter-femur-r`. This keeps ids unique across bones.

- [ ] **Step 1: Write the failing test**

`dev/landmark-api.test.ts`:
```ts
import { describe, expect, it } from 'vitest';
import type { Item, Unit } from '../src/content/types.ts';
import { upsertItem } from './landmark-api.ts';

const mark = (id: string, radius: number): Item => ({
  id,
  answer: 'Right greater trochanter',
  side: 'right',
  aliases: [],
  target: { kind: 'landmark', node: 'Femur.r', point: [0, 1, 0], radius },
});

const unit: Unit = { id: 'lower-limb', title: 'Lower', order: 4, model: 'skeletal', items: [mark('a', 1)] };

describe('upsertItem', () => {
  it('appends a new item', () => {
    expect(upsertItem(unit, mark('b', 1)).items.map((i) => i.id)).toEqual(['a', 'b']);
  });
  it('replaces an item with the same id in place', () => {
    const updated = upsertItem(unit, mark('a', 2));
    expect(updated.items).toHaveLength(1);
    expect(updated.items[0].target).toMatchObject({ radius: 2 });
  });
  it('does not mutate the input', () => {
    upsertItem(unit, mark('b', 1));
    expect(unit.items).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run dev/landmark-api.test.ts`
Expected: FAIL, cannot resolve `./landmark-api.ts`.

- [ ] **Step 3: Implement the endpoint and register it**

`dev/landmark-api.ts`:
```ts
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import type { Item, Unit } from '../src/content/types.ts';

export function upsertItem(unit: Unit, item: Item): Unit {
  const exists = unit.items.some((i) => i.id === item.id);
  return { ...unit, items: exists ? unit.items.map((i) => (i.id === item.id ? item : i)) : [...unit.items, item] };
}

/** Dev-server only: lets the landmark editor save landmarks into content/units/*.json. */
export function landmarkApi(): Plugin {
  return {
    name: 'landmark-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__api/landmark', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        let body = '';
        req.on('data', (chunk) => (body += chunk));
        req.on('end', () => {
          try {
            const { unitId, item } = JSON.parse(body) as { unitId: string; item: Item };
            if (!/^[a-z0-9-]+$/.test(unitId)) throw new Error('invalid unit id');
            if (item?.target?.kind !== 'landmark' || !item.id || !item.answer) throw new Error('invalid landmark');
            const file = resolve(server.config.root, 'content/units', `${unitId}.json`);
            const unit = JSON.parse(readFileSync(file, 'utf8')) as Unit;
            writeFileSync(file, `${JSON.stringify(upsertItem(unit, item), null, 2)}\n`);
            res.setHeader('content-type', 'application/json');
            res.end('{"ok":true}');
          } catch (e) {
            res.statusCode = 400;
            res.setHeader('content-type', 'application/json');
            res.end(JSON.stringify({ error: (e as Error).message }));
          }
        });
      });
    },
  };
}
```

`vite.config.ts` (replace the whole file):
```ts
import { defineConfig } from 'vite';
import { landmarkApi } from './dev/landmark-api.ts';

export default defineConfig({
  plugins: [landmarkApi()],
});
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run dev/landmark-api.test.ts`
Expected: 3 tests pass.

- [ ] **Step 5: Write the editor screen**

`src/ui/editor.ts`:
```ts
import { sideOfNode, sidedAnswer, slug } from '../content/naming.ts';
import type { Item, Unit } from '../content/types.ts';
import type { App, Cleanup } from './app.ts';
import { h } from './dom.ts';

export const EDITOR_STATE_KEY = 'anatomy-editor';
const CLICK_SLOP_PX = 4;

interface EditorState {
  unitId: string;
  node: string;
}

function readState(): EditorState | null {
  try {
    return JSON.parse(sessionStorage.getItem(EDITOR_STATE_KEY) ?? 'null') as EditorState | null;
  } catch {
    return null;
  }
}

function writeState(state: EditorState | null): void {
  try {
    if (state) sessionStorage.setItem(EDITOR_STATE_KEY, JSON.stringify(state));
    else sessionStorage.removeItem(EDITOR_STATE_KEY);
  } catch {
    // storage blocked: the editor just won't reopen after a reload
  }
}

export function renderEditor(app: App): Cleanup {
  const saved = readState();
  const unitSelect = h('select', {}, ...app.units.map((u) => h('option', { value: u.id, textContent: u.title })));
  const boneSelect = h('select');
  const radius = h('input', { type: 'range', min: '1', max: '30', value: '8' });
  const nameInput = h('input', { type: 'text', placeholder: 'e.g. greater trochanter' });
  const aliasInput = h('input', { type: 'text', placeholder: 'comma-separated, optional' });
  const status = h('p', { className: 'muted', textContent: 'Click the bone to place a landmark. Drag to rotate.' });
  const save = h('button', { className: 'primary', textContent: 'Save landmark', disabled: true });
  const existing = h('div', { className: 'row' });
  const viewerBox = h('div', { className: 'viewer' });

  app.root.append(
    h('div', { className: 'editor' },
      h('div', { className: 'editor-panel' },
        h('button', { textContent: '← Back', onclick: () => { writeState(null); app.go({ name: 'home' }); } }),
        h('h1', { textContent: 'Landmark editor' }),
        h('label', {}, 'Unit', unitSelect),
        h('label', {}, 'Bone', boneSelect),
        status,
        h('label', {}, 'Glow size', radius),
        h('label', {}, 'Landmark name (without left/right)', nameInput),
        h('label', {}, 'Other accepted names', aliasInput),
        save,
        h('h2', { textContent: 'Landmarks on this bone' }),
        existing,
      ),
      viewerBox,
    ),
  );
  app.viewer.mount(viewerBox);

  let point: [number, number, number] | null = null;
  let editingId: string | null = null;
  const unit = (): Unit => app.units.find((u) => u.id === unitSelect.value)!;
  const node = (): string => boneSelect.value;
  const localRadius = (): number => app.viewer.nodeLocalRadius(node()) * (Number(radius.value) / 100);

  function fillBones(): void {
    const bones = unit().items.filter((i) => i.target.kind === 'mesh');
    boneSelect.replaceChildren(...bones.map((i) => h('option', { value: i.target.node, textContent: i.answer })));
  }

  function preview(): void {
    app.viewer.previewLandmark(node(), point, localRadius());
    save.disabled = !point || !nameInput.value.trim();
  }

  function listExisting(): void {
    const marks = unit().items.filter((i) => i.target.kind === 'landmark' && i.target.node === node());
    existing.replaceChildren(
      ...(marks.length
        ? marks.map((m) => h('button', { textContent: m.answer, onclick: () => loadLandmark(m) }))
        : [h('span', { className: 'muted', textContent: 'None yet.' })]),
    );
  }

  function loadLandmark(item: Item): void {
    if (item.target.kind !== 'landmark') return;
    point = item.target.point;
    editingId = item.id;
    nameInput.value = item.side ? item.answer.split(' ').slice(1).join(' ') : item.answer;
    aliasInput.value = item.aliases.join(', ');
    radius.value = String(Math.round((item.target.radius / app.viewer.nodeLocalRadius(node())) * 100));
    status.textContent = `Editing "${item.answer}". Click the bone to move it.`;
    preview();
  }

  async function showBone(): Promise<void> {
    point = null;
    editingId = null;
    nameInput.value = '';
    aliasInput.value = '';
    save.disabled = true;
    writeState({ unitId: unit().id, node: node() });
    await app.viewer.loadModel(unit().model);
    await app.viewer.isolate({ kind: 'mesh', node: node() });
    app.viewer.stopRotation();
    app.viewer.previewLandmark(node(), null, 0);
    listExisting();
  }

  let down: { x: number; y: number } | null = null;
  const canvas = app.viewer.canvas;
  const onDown = (e: PointerEvent) => {
    down = { x: e.clientX, y: e.clientY };
  };
  const onUp = (e: PointerEvent) => {
    const start = down;
    down = null;
    if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_SLOP_PX) return;
    const hit = app.viewer.pick(e.clientX, e.clientY);
    if (!hit || hit.node !== node()) return;
    point = hit.point;
    status.textContent = 'Landmark placed. Adjust the glow size, name it, then save.';
    preview();
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);

  save.onclick = async () => {
    if (!point) return;
    const n = node();
    const side = sideOfNode(n);
    const base = nameInput.value.trim();
    const item: Item = {
      id: editingId ?? `${slug(base)}-${slug(n)}`,
      answer: sidedAnswer(base, side),
      ...(side ? { side } : {}),
      aliases: aliasInput.value.split(',').map((a) => a.trim().toLowerCase()).filter(Boolean),
      target: {
        kind: 'landmark',
        node: n,
        point: point.map((v) => Number(v.toFixed(5))) as [number, number, number],
        radius: Number(localRadius().toFixed(5)),
      },
    };
    const res = await fetch('/__api/landmark', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ unitId: unit().id, item }),
    });
    status.textContent = res.ok
      ? `Saved "${item.answer}". The page reloads to include it.`
      : `Save failed: ${((await res.json()) as { error: string }).error}`;
  };

  if (saved && app.units.some((u) => u.id === saved.unitId)) unitSelect.value = saved.unitId;
  fillBones();
  if (saved && [...boneSelect.options].some((o) => o.value === saved.node)) boneSelect.value = saved.node;
  unitSelect.onchange = () => {
    fillBones();
    void showBone();
  };
  boneSelect.onchange = () => void showBone();
  radius.oninput = preview;
  nameInput.oninput = preview;
  void showBone();

  return () => {
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointerup', onUp);
    app.viewer.unmount();
  };
}
```

- [ ] **Step 6: Wire the editor into `src/main.ts`**

Replace the `case 'editor':` block with:
```ts
        case 'editor':
          void import('./ui/editor.ts').then((m) => {
            cleanup = m.renderEditor(app);
          });
          break;
```

Replace `app.go({ name: 'home' });` at the end of `start()` with:
```ts
  app.go(initialScreen());
```

Add this function above `start()`. Saving a landmark changes a content file, Vite reloads the page, and this reopens the editor where it was:
```ts
function initialScreen(): Screen {
  try {
    if (import.meta.env.DEV && sessionStorage.getItem('anatomy-editor')) return { name: 'editor' };
  } catch {
    // storage blocked
  }
  return { name: 'home' };
}
```

- [ ] **Step 7: Type-check, test, build**

Run: `npx tsc && npm test && npx vite build`
Expected: no `tsc` output, all tests pass, and the build ends with `built in`.

- [ ] **Step 8: Verify in the browser**

With `npx vite --port 5173 --strictPort` running:
1. Home → **Landmark editor**. Choose **Pelvic Girdle & Lower Limb** → **Right femur**. The femur shows alone and isn't rotating.
2. Drag to rotate: no landmark is placed. Click near the top outer corner of the femur: a red-orange glow appears there. Moving the **Glow size** slider resizes it.
3. Name it `greater trochanter`, aliases `greater trochanter of femur`, then **Save landmark**. The page reloads into the editor on the same bone, and **Right greater trochanter** is listed.
4. Run `npm run check`. Expected: `OK: 4 units, 209 items.`
5. Run `git diff content/units/lower-limb.json`. It shows one new item with id `greater-trochanter-femur-r`, `side: "right"`, `kind: "landmark"`, a 3-number `point`, and a positive `radius`.
6. Back → Home: Pelvic Girdle & Lower Limb shows 63 new. During study, the landmark appears as the whole femur highlighted in place, then the isolated femur with the glow, with hint `R____ g______ t_________`.

Keep this landmark; it's a useful real example. Revert it only if it's misplaced.

- [ ] **Step 9: Commit**

```bash
git add dev src vite.config.ts content
git commit -m "Add landmark editor with dev-server save endpoint

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Backup round-trip check, README, and final verification

**Files:**
- Create: `README.md`

- [ ] **Step 1: Write the README**

`README.md`:
````markdown
# Anatomy Trainer

Personal study tool for human anatomy. It shows each structure as a rotating 3D model,
you type its name, and a spaced-repetition schedule (FSRS) decides what to review next.

## Run it

```bash
npm install   # first time only
npm run dev   # opens http://localhost:5173
```

## Study

- Pick units on the home screen and choose lenient or strict spelling.
- Left/right is always required for paired structures.
- Wrong answers must be retyped once and come back a few items later.
- **Export your progress regularly** (home → Export backup). Browsers can clear saved data.
  Import restores it, and also moves progress to another browser or device.

## Add content

- Course units live in `content/units/*.json`. Edit names, aliases, or order there.
  Aliases are written without left/right.
- Add bone markings with **Landmark editor** on the home screen (dev server only).
- After any edit, run `npm run check` to catch typos and missing model pieces.
- `npm run draft` regenerates the skeletal units from the model. It skips existing files;
  `npm run draft -- --force` overwrites them, which loses hand edits.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Start the app |
| `npm test` | Run unit tests |
| `npm run check` | Validate course content against the 3D models |
| `npm run build` | Type-check and build a static copy in `dist/` |

## Credits

3D models: BodyParts3D (The Database Center for Life Science, CC-BY-SA 2.1 Japan) and
Z-Anatomy (the open source atlas of anatomy, CC-BY-SA 4.0), prepared for the web by
[3d-anatomy](https://github.com/nqwrc/3d-anatomy) (CC BY-NC-SA 4.0). See `licenses/`.
For personal, non-commercial use.
````

- [ ] **Step 2: Run every automated check**

Run: `npx tsc && npm test && npm run check && npx vite build`
Expected: no `tsc` output, every test file passes, `OK: 4 units, 209 items.`, and the build ends with `built in`.

- [ ] **Step 3: Verify backup export and import in the browser**

With the dev server running and some progress recorded:
1. Home → **Export backup**. A file named `anatomy-trainer-backup-YYYY-MM-DD.json` downloads. Open it: it has `"app": "anatomy-trainer"`, `"version": 1`, and a non-empty `progress` array.
2. In DevTools → Application → IndexedDB, delete the `anatomy-trainer` database and reload. Every unit shows 0 learning.
3. Home → **Import backup** → choose the file → **Replace my progress**. The status reads `Imported N items.`, and after the redraw the unit stats match step 1.
4. Look at the console: no errors were logged during any of the Task 10–12 checks.

- [ ] **Step 4: Commit**

```bash
git add README.md
git commit -m "Add README

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
