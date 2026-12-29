import './explore.css';
import './build.css';
import { buildPuzzles, type BuildPiece, type Puzzle } from '../quiz/build.ts';
import { shuffled } from '../quiz/find.ts';
import type { ViewSide } from '../viewer/explorer.ts';
import { pieceKey } from '../viewer/labels.ts';
import type { App, Cleanup } from './app.ts';
import { dayKey, h } from './dom.ts';
import { keepClear, setupCanvas } from './explore.ts';

const MODEL = 'skeletal';
const TRAY = 4;
const PICTURE = 160; // pixels; drawn at up to 84
const DRAG_START = 6;
const FLASH_MS = 700;
const PUZZLE_KEY = 'anatomy-trainer.build-puzzle';
const NAMES_KEY = 'anatomy-trainer.build-names';
const BEST_KEY = 'anatomy-trainer.build-best';

const remembered = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // storage blocked
  }
};
const remember = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage blocked: it lasts for this visit
  }
};
/** "Right femur" → "the right femur", "Vertebra C3" → "vertebra C3". */
const the = (name: string): string => `${/ [CTL]\d+$/.test(name) ? '' : 'the '}${name.charAt(0).toLowerCase()}${name.slice(1)}`;

/** Most bones placed on the first try, per puzzle. */
function bests(): Record<string, number> {
  try {
    const saved: unknown = JSON.parse(remembered(BEST_KEY) ?? '{}');
    return saved && typeof saved === 'object' ? (saved as Record<string, number>) : {};
  } catch {
    return {};
  }
}

/** A puzzle: the skeleton is a faint outline, and loose bones are dragged (or picked and tapped) into place. */
export function renderBuild(app: App): Cleanup {
  if (!app.viewer) {
    queueMicrotask(() => app.go({ name: 'home' }));
    return () => {};
  }
  const explorer = app.viewer.explorer;
  let alive = true;
  let puzzles: Puzzle[] = [];
  let puzzle: Puzzle | undefined;
  let showNames = remembered(NAMES_KEY) !== 'off';
  let waiting: BuildPiece[] = [];
  let tray: (BuildPiece | null)[] = [];
  let placed = new Set<BuildPiece>();
  let missed = new Map<BuildPiece, number>();
  let held: BuildPiece | null = null;
  let startedAt = 0;
  let flash: ReturnType<typeof setTimeout> | undefined;
  let stopDrag: (() => void) | null = null;
  const pictures = new Map<BuildPiece, string>();

  const keysOf = (piece: BuildPiece) => piece.nodes.map((n) => pieceKey(MODEL, n));
  const givenKeys = () => puzzle?.given.map((n) => pieceKey(MODEL, n)) ?? [];
  const puzzleKeys = () => puzzle?.pieces.flatMap(keysOf) ?? [];
  const label = (piece: BuildPiece) => (showNames || piece.lookalike ? piece.name : null);

  const picker = h('select', { ariaLabel: 'Puzzle', disabled: true });
  const counter = h('span', { className: 'muted' });
  const view = h('div', { className: 'explore-view' });
  const feedback = h('div', { className: 'feedback', role: 'status', textContent: 'Loading…' });
  const trayEl = h('div', { className: 'build-tray', role: 'group', ariaLabel: 'Loose bones' });
  const names = h('button', { type: 'button' });
  const showMe = h('button', { type: 'button', textContent: 'Show me' });
  const look = (side: ViewSide, text: string) => h('button', { type: 'button', textContent: text, onclick: () => explorer.frame(puzzleKeys(), side) });
  const tools = h('div', { className: 'row build-tools', hidden: true }, showMe, names, look('front', 'Front'), look('back', 'Back'), look('left', 'Left'), look('right', 'Right'), look('top', 'Top'));
  const panel = h('section', { className: 'find-panel build-panel', ariaLabel: 'Loose bones' }, feedback, trayEl, tools);

  const say = (kind: '' | 'correct' | 'close' | 'wrong', text: string) => {
    feedback.className = `feedback ${kind}`;
    feedback.textContent = text;
  };

  app.root.append(h('main', { className: 'explore find' },
    h('h1', { className: 'sr-only', textContent: 'Build the skeleton' }),
    view,
    h('div', { className: 'explore-top' }, picker, counter, h('button', { type: 'button', textContent: 'Exit', onclick: () => app.go({ name: 'home' }) })),
    panel,
  ));
  explorer.mount(view);
  const stopInset = keepClear(explorer, view, panel);
  setupCanvas(explorer.canvas, 'The skeleton being built. Arrow keys turn it, plus and minus zoom, Enter puts the bone you picked in the middle.', (key) => explorer.key(key));

  function drawSkeleton(): void {
    explorer.showOnly([...givenKeys(), ...[...placed].flatMap(keysOf)]);
  }

  function pick(piece: BuildPiece): void {
    held = piece;
    clearTimeout(flash);
    explorer.mark([]);
    for (const [i, b] of [...trayEl.querySelectorAll('button')].entries()) b.ariaPressed = String(tray[i] === piece);
    const name = label(piece);
    say('', name ? `Place ${the(name)}.` : 'Where does this bone go?');
  }

  function drawTray(): void {
    trayEl.replaceChildren(...tray.map((piece, i) => {
      if (!piece) return h('span');
      let picture = pictures.get(piece);
      if (picture === undefined) pictures.set(piece, (picture = explorer.snapshot(keysOf(piece), PICTURE)));
      const name = label(piece);
      const button = h('button', { type: 'button', ariaPressed: String(held === piece) }, h('img', { src: picture, alt: '', draggable: false }), h('span', { textContent: name ?? '?' }));
      if (!name) button.ariaLabel = `Bone ${i + 1}, name hidden`;
      button.onclick = () => pick(piece);
      button.onpointerdown = (e) => startDrag(e, piece, picture);
      return button;
    }));
  }

  /** Follows the pointer with the bone's picture once it moves; letting go over the skeleton tries that place. */
  function startDrag(down: PointerEvent, piece: BuildPiece, picture: string): void {
    if (down.button !== 0 || stopDrag) return;
    let ghost: HTMLElement | null = null;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      if (!ghost) {
        if (Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < DRAG_START) return;
        pick(piece);
        ghost = h('img', { src: picture, alt: '', className: 'build-drag' });
        document.body.append(ghost);
      }
      ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
    };
    const end = (e: PointerEvent) => {
      if (e.pointerId !== down.pointerId) return;
      const dragged = ghost !== null;
      stop();
      if (dragged && e.type === 'pointerup' && document.elementFromPoint(e.clientX, e.clientY) === explorer.canvas) attempt(e.clientX, e.clientY);
    };
    const stop = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      ghost?.remove();
      stopDrag = null;
    };
    stopDrag = stop;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  }

  function attempt(x: number, y: number): void {
    if (!puzzle || placed.size === puzzle.pieces.length) return;
    if (!held) return say('', 'Pick a bone first, then tap where it goes.');
    const here = new Set(explorer.keysAt(x, y));
    // Bones overlap on screen, so any bone under the finger counts, not only the front one.
    if (keysOf(held).some((k) => here.has(k))) return place(held);
    const other = puzzle.pieces.find((p) => !placed.has(p) && keysOf(p).some((k) => here.has(k)));
    if (!other) return say('', here.size > 0 ? 'That bone is already in place.' : 'Drop it on the faint outline.'); // a slip, not a wrong answer
    const misses = (missed.get(held) ?? 0) + 1;
    missed.set(held, misses);
    // With names hidden, the other bone may still be in the tray, so naming it would give it away.
    const why = label(other) ? `✗ That's the spot for ${the(other.name)}.` : '✗ Another bone goes there.';
    if (misses < 2) return say('wrong', `${why} Try once more.`);
    reveal(`${why} It goes in the pink spot.`);
  }

  function reveal(text: string): void {
    if (!held) return say('', 'Pick a bone first.');
    clearTimeout(flash);
    if (!missed.has(held)) missed.set(held, 1);
    explorer.mark(keysOf(held).map((k) => [k, 'select']), true); // the rest turns see-through, in case it's behind other bones
    say('close', text);
  }
  showMe.onclick = () => reveal('It goes in the pink spot. Put it there.');

  function place(piece: BuildPiece): void {
    if (!puzzle) return;
    const first = !missed.has(piece);
    placed.add(piece);
    held = null;
    void app.store.addActivity(dayKey(new Date()), first).catch(() => {});
    const slot = tray.indexOf(piece);
    tray[slot] = waiting.shift() ?? null;
    drawSkeleton();
    explorer.mark(keysOf(piece).map((k) => [k, 'good']));
    clearTimeout(flash);
    flash = setTimeout(() => explorer.mark([]), FLASH_MS);
    counter.textContent = `${placed.size} of ${puzzle.pieces.length}`;
    say('correct', `✓ ${piece.name}`);
    if (placed.size === puzzle.pieces.length) return finish();
    const hadFocus = trayEl.contains(document.activeElement);
    drawTray();
    if (hadFocus) (trayEl.children[slot] instanceof HTMLButtonElement ? (trayEl.children[slot] as HTMLButtonElement) : trayEl.querySelector('button'))?.focus();
  }

  function finish(): void {
    if (!puzzle) return;
    const total = puzzle.pieces.length;
    const right = total - missed.size;
    const seconds = Math.round((performance.now() - startedAt) / 1000);
    const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    const all = bests();
    const before = all[puzzle.id];
    if (before === undefined || right > before) remember(BEST_KEY, JSON.stringify({ ...all, [puzzle.id]: right }));
    const best = before === undefined ? '' : right > before ? ' A new best!' : ` Your best is ${before}.`;
    say('correct', `Finished in ${time}: ${right} of ${total} on the first try.${best}`);
    tools.hidden = true;
    explorer.frame(puzzleKeys(), puzzle.view ?? 'front');
    const again = h('button', { type: 'button', className: 'primary', textContent: 'Build it again', onclick: start });
    const rows: Node[] = [];
    if (missed.size > 0) rows.push(h('p', { className: 'muted small', textContent: `To review: ${[...missed.keys()].map((p) => p.name).join(', ')}` }));
    rows.push(h('div', { className: 'row' }, again, h('button', { type: 'button', textContent: 'Back to home', onclick: () => app.go({ name: 'home' }) })));
    trayEl.hidden = true;
    done.replaceChildren(...rows);
    done.hidden = false;
    again.focus();
  }
  const done = h('div', { className: 'build-done', hidden: true });
  feedback.after(done);

  function start(): void {
    if (!puzzle) return;
    stopDrag?.();
    clearTimeout(flash);
    const order = shuffled(puzzle.pieces);
    tray = order.slice(0, TRAY);
    waiting = order.slice(TRAY);
    placed = new Set();
    missed = new Map();
    held = null;
    startedAt = performance.now();
    const mine = new Set([...puzzleKeys(), ...givenKeys()]);
    explorer.leaveOut((p) => !mine.has(p.key));
    explorer.mark([]);
    drawSkeleton();
    done.hidden = true;
    trayEl.hidden = false;
    tools.hidden = false;
    counter.textContent = `0 of ${puzzle.pieces.length}`;
    drawTray();
    explorer.frame(puzzleKeys(), puzzle.view ?? 'front', true);
    say('', 'Drag a bone to its place, or pick it and tap the spot.');
  }

  const drawNames = () => (names.textContent = showNames ? 'Hide names' : 'Show names');
  names.onclick = () => {
    showNames = !showNames;
    remember(NAMES_KEY, showNames ? 'on' : 'off');
    drawNames();
    drawTray();
    if (held) pick(held);
  };
  drawNames();
  picker.onchange = () => {
    puzzle = puzzles.find((p) => p.id === picker.value);
    remember(PUZZLE_KEY, picker.value);
    start();
  };
  explorer.onPoint = attempt;
  explorer.outlineFaint(true);

  void explorer.setLayer(MODEL, 'faint').then(() => {
    if (!alive) return;
    puzzles = buildPuzzles(app.units, explorer.list().flatMap((p) => (p.model === MODEL && p.node ? [p.node] : [])));
    picker.replaceChildren(...puzzles.map((p) => h('option', { value: p.id, textContent: `${p.title} (${p.pieces.length})` })));
    puzzle = puzzles.find((p) => p.id === remembered(PUZZLE_KEY)) ?? puzzles[0];
    if (puzzle) picker.value = puzzle.id;
    picker.disabled = false;
    start();
  }).catch(() => {
    if (alive) say('wrong', "Couldn't load the skeleton. Check your connection, then open this again.");
  });

  return () => {
    alive = false;
    clearTimeout(flash);
    stopDrag?.();
    stopInset();
    explorer.unmount();
  };
}
