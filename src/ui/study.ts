import { unitsAt } from '../content/levels.ts';
import { targetNodes, type Item, type Side } from '../content/types.ts';
import { answerDaily, pickDaily, todaysDaily } from '../quiz/daily.ts';
import { describeHint, hintSteps, maskHint } from '../quiz/hint.ts';
import { checkAnswer, rivalNames, type Verdict } from '../quiz/match.ts';
import { clock, pickStations, type StationResult } from '../quiz/practical.ts';
import { buildQueue, practiceQueue, Session } from '../quiz/session.ts';
import { SideSwipe } from '../quiz/swipe.ts';
import { hasSideWord, splitSide, withSide, type SideSlot } from '../quiz/side.ts';
import { MISSED_SESSION_SIZE, troubleItems } from '../quiz/stats.ts';
import { gradeFor, newCard, review } from '../srs/scheduler.ts';
import type { ItemProgress, Settings } from '../storage/store.ts';
import type { App, Cleanup, StudyOptions } from './app.ts';
import { challengeButton, recordResult } from './challenges.ts';
import { dayKey, h } from './dom.ts';
import { playDing, playKey } from './sound.ts';
import { LAYERS, type LayerId } from '../viewer/locator.ts';
import { buildNameIndex } from '../viewer/labels.ts';
import { prefersLessMotion, saveSpin, spinOn } from '../viewer/motion.ts';
import type { Viewer } from '../viewer/viewer.ts';

const LAYERS_KEY = 'anatomy-trainer.body-layers';
const SPREAD_KEY = 'anatomy-trainer.body-spread';
const CORRECT_PAUSE_MS = 900;
const CLOSE_PAUSE_MS = 2200;
const RETYPE_PAUSE_MS = 500;
const TYPE_MS_PER_CHAR = 28;
const DEFAULT_STATIONS = 25;
const RANDOM_SIZE = 20;
const LOW_TIME_S = 10; // the station clock turns to its warning color
const CLOCK_TICK_MS = 200;
const COMPACT_HEIGHT_PX = 520; // below this visible height (e.g. phone keyboard open), hide the locator

type Phase = 'loading' | 'answer' | 'feedback' | 'retype' | 'done';

const FULL_KEY = 'anatomy-trainer.study-full';
const SPLIT_KEY = 'anatomy-trainer.study-split';
const SPLIT_DEFAULT = 0.5;
const SPLIT_MIN = 0.2;
const SPLIT_MAX = 0.8;
const SPLIT_KEY_STEP = 0.05;

/**
 * Lets the divider set how much of the stage the bone pane takes (side by side on wide screens,
 * stacked on tall ones). The choice is remembered on this device.
 */
/** Buttons that switch body systems on and off in the whole-body view. The choice is remembered. */
function setupLayers(bar: HTMLElement, viewer: Viewer): void {
  let on: Set<LayerId>;
  try {
    const saved = JSON.parse(localStorage.getItem(LAYERS_KEY) ?? 'null') as LayerId[] | null;
    on = new Set(Array.isArray(saved) ? saved : LAYERS.map((l) => l.id));
  } catch {
    on = new Set(LAYERS.map((l) => l.id));
  }
  const buttons = LAYERS.map((layer) => {
    const button = h('button', { className: `layer layer-${layer.id}`, type: 'button', textContent: layer.label });
    button.onclick = () => {
      if (on.has(layer.id)) on.delete(layer.id);
      else on.add(layer.id);
      localStorage.setItem(LAYERS_KEY, JSON.stringify([...on]));
      update();
    };
    return button;
  });
  const update = () => {
    for (const [i, button] of buttons.entries()) button.setAttribute('aria-pressed', String(on.has(LAYERS[i].id)));
    viewer.setLayers(on);
  };
  bar.append(...buttons);
  update();
}

/** "Together ↔ Spread" slider that pulls the whole-body view apart around the structure. The setting is remembered. */
function setupSpread(bar: HTMLElement, viewer: Viewer): HTMLInputElement {
  const saved = Number(localStorage.getItem(SPREAD_KEY));
  const start = Number.isFinite(saved) && saved >= 0 && saved <= 1 ? saved : 0;
  const slider = h('input', { type: 'range', min: '0', max: '1', step: 'any', value: String(start), className: 'spread-slider' });
  slider.setAttribute('aria-label', 'Spread the body apart');
  slider.addEventListener('input', () => viewer.setSpread(Number(slider.value)));
  slider.addEventListener('change', () => localStorage.setItem(SPREAD_KEY, slider.value));
  // Hand the keyboard back after a drag, so arrow keys pick Left/Right and typing reaches the answer.
  slider.addEventListener('pointerup', () => slider.blur());
  bar.append(h('label', { className: 'spread' }, h('span', { textContent: 'Together' }), slider, h('span', { textContent: 'Spread' })));
  viewer.setSpread(start);
  return slider;
}

/** A button on each view that makes it fill the screen, with the other in a corner. The choice is remembered. */
function setupFull(stage: HTMLElement, bone: HTMLElement, body: HTMLElement, done: () => void): void {
  const views = [['bone', bone, 'bone view'], ['body', body, 'whole body']] as const;
  const buttons = views.map(([id, box]) => {
    const button = h('button', { className: 'full-btn', type: 'button' });
    button.onclick = () => {
      show(stage.dataset.full === id ? '' : id);
      localStorage.setItem(FULL_KEY, stage.dataset.full ?? '');
      done();
    };
    box.append(button);
    return button;
  });
  const show = (full: string) => {
    if (full) stage.dataset.full = full;
    else delete stage.dataset.full;
    for (const [i, [id, , name]] of views.entries()) {
      buttons[i].textContent = full === id ? 'Split view' : 'Full screen';
      buttons[i].ariaLabel = `${buttons[i].textContent}: ${name}`;
    }
  };
  const saved = localStorage.getItem(FULL_KEY);
  show(saved === 'bone' || saved === 'body' ? saved : '');
}

function setupSplit(stage: HTMLElement, divider: HTMLElement): void {
  const clamp = (f: number) => Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, f));
  let split = clamp(Number(localStorage.getItem(SPLIT_KEY)) || SPLIT_DEFAULT);
  const apply = (f: number, save: boolean) => {
    split = clamp(f);
    stage.style.setProperty('--split', String(split));
    divider.setAttribute('aria-valuenow', String(Math.round(split * 100)));
    if (save) localStorage.setItem(SPLIT_KEY, String(split));
  };
  apply(split, false);
  const stacked = () => getComputedStyle(stage).flexDirection === 'column';

  divider.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    divider.setPointerCapture(e.pointerId);
    divider.classList.add('dragging');
  });
  divider.addEventListener('pointermove', (e) => {
    if (!divider.hasPointerCapture(e.pointerId)) return;
    const rect = stage.getBoundingClientRect();
    apply(stacked() ? (e.clientY - rect.top) / rect.height : (e.clientX - rect.left) / rect.width, false);
  });
  const endDrag = (e: PointerEvent) => {
    if (!divider.hasPointerCapture(e.pointerId)) return;
    divider.releasePointerCapture(e.pointerId);
    divider.classList.remove('dragging');
    apply(split, true);
  };
  divider.addEventListener('pointerup', endDrag);
  divider.addEventListener('pointercancel', endDrag);
  divider.addEventListener('dblclick', () => apply(SPLIT_DEFAULT, true));
  divider.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    apply(split + step * SPLIT_KEY_STEP, true);
  });
}

export function renderStudy(app: App, options: StudyOptions): Cleanup {
  const { unitIds, mode, kind = 'review', challengeId } = options;
  const missed = kind === 'missed';
  const practice = kind === 'practice';
  const isDaily = kind === 'daily';
  const practical = kind === 'practical';
  const isChallenge = kind === 'challenge';
  const maybeViewer = app.viewer;
  if (!maybeViewer) {
    queueMicrotask(() => app.go({ name: 'home' }));
    return () => {};
  }
  const viewer: Viewer = maybeViewer;
  let alive = true;
  let pending: ReturnType<typeof setTimeout> | undefined;
  let session = new Session([]);
  let progress = new Map<string, ItemProgress>();
  let settings: Settings;
  let phase: Phase = 'loading';
  let revealed = 1;
  let skipped = 0;
  let answered = 0;
  let requeueOnAdvance = false;
  let slot: SideSlot = splitSide('');
  let picked: Side | null = null;
  const practiced: string[] = [];
  const results: StationResult[] = [];
  const firstTries = new Map<string, boolean>(); // in a challenge: whether each item's first answer was right
  let ticker: ReturnType<typeof setInterval> | undefined;

  const units = app.units.filter((u) => unitIds.includes(u.id));
  const modelOf = new Map<string, string>();
  for (const u of units) for (const i of u.items) modelOf.set(i.id, u.model);
  const items = units.flatMap((u) => u.items);
  const everyItem = app.units.flatMap((u) => u.items);

  const counter = h('span', { className: 'muted' });
  const stationClock = h('span', { className: 'station-clock', role: 'timer', hidden: true });
  stationClock.setAttribute('aria-label', 'Time left');
  const warning = h('div', { className: 'banner error', role: 'alert', hidden: true });
  const viewerBox = h('div', { className: 'viewer' });
  const locatorBox = h('div', { className: 'locator' });
  const pieceName = h('span', { className: 'piece-name' });
  const modeBtn = h('button', { className: 'piece-mode', type: 'button', textContent: 'Move', title: 'Drag the piece to move it, or switch to Spin to turn it (spread the body first)' });
  const pieceLabel = h('div', { className: 'piece-label', hidden: true }, pieceName, modeBtn);
  const resetPieces = h('button', { className: 'reset-pieces', type: 'button', textContent: 'Reset pieces', hidden: true });
  locatorBox.append(pieceLabel, resetPieces);
  let dragMode: 'move' | 'spin' = 'move';
  // The visible line is drawn from `guide` (blanks and hint letters) with the typed text laid over it;
  // the real input sits invisibly on top of it so it keeps keyboard, paste and mobile-keyboard behavior.
  const line = h('div', { className: 'type-line', ariaHidden: 'true' });
  // The visible messages type out letter by letter, so screen readers get each one whole from here instead.
  const spoken = h('div', { className: 'sr-only', role: 'status' });
  const feedback = h('div', { className: 'feedback', ariaHidden: 'true' });
  const input = h('input', { type: 'text', className: 'type-input', autocomplete: 'off', spellcheck: false, disabled: true });
  input.setAttribute('autocapitalize', 'off');
  input.setAttribute('aria-label', 'Your answer');
  // A practical shows no blanks, so the line itself is marked as the place to type.
  const entry = h('div', { className: practical ? 'type-entry open' : 'type-entry' }, line, input);
  const check = h('button', { textContent: practical ? 'Next ↵' : 'Check ↵', ariaLabel: practical ? 'Next station' : 'Check answer', disabled: true });
  const moreHint = h('button', { textContent: 'More hint', disabled: true, hidden: practice || practical });
  // The side is picked here rather than typed into the blanks, whose length would give it away (Right/Left).
  const pickLeft = h('button', { className: 'side-btn', textContent: '← Left', title: 'Left (← key)' });
  const pickRight = h('button', { className: 'side-btn', textContent: 'Right →', title: 'Right (→ key)' });
  const sidePick = h('div', { className: 'side-pick', hidden: true }, pickLeft, pickRight);
  sidePick.setAttribute('role', 'group');
  sidePick.setAttribute('aria-label', 'Side');
  const panel = h('div', { className: 'answer-panel' }, sidePick, entry, feedback, h('div', { className: 'row' }, check, moreHint));

  // Two panes: the isolated bone (with the answer line) and the whole body, split by a draggable divider.
  const bonePane = h('div', { className: 'bone-pane' }, viewerBox, panel);
  const divider = h('div', { className: 'divider', tabIndex: 0, title: 'Drag to resize (double-click to reset)' });
  divider.setAttribute('role', 'separator');
  divider.setAttribute('aria-valuemin', String(SPLIT_MIN * 100));
  divider.setAttribute('aria-valuemax', String(SPLIT_MAX * 100));
  divider.setAttribute('aria-label', 'Resize the bone and whole-body views');
  const layerBar = h('div', { className: 'layer-bar', role: 'group' } as Partial<HTMLDivElement>);
  layerBar.setAttribute('aria-label', 'Body systems to show');
  const stage = h('div', { className: 'stage' }, bonePane, divider, h('div', { className: 'body-pane' }, layerBar, locatorBox));
  setupSplit(stage, divider);
  setupFull(stage, viewerBox, locatorBox, () => input.focus());

  const spinBtn = h('button', { type: 'button' });
  const setSpin = (on: boolean) => {
    spinBtn.textContent = on ? 'Pause' : 'Rotate';
    spinBtn.ariaLabel = on ? 'Pause rotation' : 'Rotate the models';
    spinBtn.title = spinBtn.ariaLabel;
    viewer.setSpin(on);
  };
  let spinning = spinOn();
  setSpin(spinning);
  spinBtn.onclick = () => {
    spinning = !spinning;
    setSpin(spinning);
    saveSpin(spinning);
  };

  const spelling = mode === 'strict' ? 'Strict spelling' : 'Lenient spelling';
  const heading = {
    review: spelling,
    missed: `Missed most · ${spelling}`,
    random: `Random mix · ${spelling}`,
    daily: `Daily 10 · ${spelling}`,
    practice: 'Practice with names',
    practical: options.title ?? 'Timed practical',
    challenge: `Challenge · ${spelling}`,
  }[kind];
  const studyEl = h('main', { className: 'study' },
    h('h1', { className: 'sr-only', textContent: practical ? 'Timed practical' : practice ? 'Practice with names' : 'Study' }),
    spoken,
    stage,
    h('div', { className: 'study-top' },
      h('strong', { textContent: heading }),
      h('span', { className: 'station-count' }, counter, stationClock),
      h('div', { className: 'row' }, spinBtn, h('button', { textContent: 'Exit', onclick: () => app.go({ name: 'home' }) })),
    ),
    warning,
  );
  app.root.append(studyEl);
  setupLayers(layerBar, viewer); // before mounting, so switched-off layers are never downloaded
  const spreadSlider = setupSpread(layerBar, viewer);
  viewer.mount(viewerBox, locatorBox);
  const body = viewer.body;
  // Each 3D view can be reached with Tab; arrow keys then turn it and + and − zoom.
  const setupCanvas = (canvas: HTMLCanvasElement | null, onKey: (key: string) => boolean) => {
    if (!canvas) return;
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'img');
    canvas.onkeydown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !onKey(e.key)) return;
      e.preventDefault();
      e.stopPropagation(); // otherwise the arrows would also pick Left or Right
    };
  };
  const bodyCanvas = locatorBox.querySelector('canvas');
  setupCanvas(viewer.canvas, (key) => viewer.key(key));
  setupCanvas(bodyCanvas, (key) => body?.key(key) ?? false);
  /** Alt text for the 3D views; `answer` is only given once it's on screen. */
  const describeViews = (answer: string | null) => {
    const what = answer ?? 'the structure to name';
    viewer.canvas.setAttribute('aria-label', `3D model of ${what}. Arrow keys turn it, plus and minus zoom.`);
    bodyCanvas?.setAttribute('aria-label', `Whole body with ${what} highlighted. Arrow keys turn it, plus and minus zoom.`);
  };
  describeViews(null);
  if (body) {
    resetPieces.onclick = () => body.resetPieces();
    body.onMovedChange = (moved) => (resetPieces.hidden = !moved);
    body.setDragMode(dragMode);
  }
  if (body && !practical) { // tapping a piece names it, which would give away answers in a practical
    body.setNames(buildNameIndex(app.units));
    const setMode = (mode: 'move' | 'spin') => {
      dragMode = mode;
      modeBtn.textContent = mode === 'move' ? 'Move' : 'Spin';
      modeBtn.ariaLabel = `${modeBtn.textContent}: what dragging the piece does`;
      body.setDragMode(mode);
    };
    modeBtn.onclick = () => setMode(dragMode === 'move' ? 'spin' : 'move');
    let selectedKey: string | null = null;
    let movable = false;
    // Move/Spin only does anything while the body is spread and the piece can be moved.
    const updateModeBtn = () => (modeBtn.hidden = !(movable && Number(spreadSlider.value) > 0));
    spreadSlider.addEventListener('input', updateModeBtn);
    body.onSelect = (s) => {
      pieceLabel.hidden = s === null;
      if (!s) {
        selectedKey = null;
        return;
      }
      pieceName.textContent = s.label;
      movable = s.movable;
      updateModeBtn();
      if (s.key !== selectedKey) setMode('move'); // a newly selected piece starts in Move; re-tapping keeps the mode
      selectedKey = s.key;
      // Centered above the tap, kept inside the view.
      const w = pieceLabel.offsetWidth;
      const left = Math.min(Math.max(s.x, w / 2 + 4), locatorBox.clientWidth - w / 2 - 4);
      const top = Math.max(s.y - 10, pieceLabel.offsetHeight + 4);
      pieceLabel.style.left = `${left}px`;
      pieceLabel.style.top = `${top}px`;
    };
  }

  // Phone keyboards cover the bottom of the page (iOS keeps the page full-height underneath them),
  // so size the study screen to the area that's actually visible above the keyboard.
  const visible = window.visualViewport;
  function fitToVisibleArea(): void {
    if (!visible) return;
    studyEl.style.height = `${visible.height}px`;
    studyEl.style.bottom = 'auto';
    studyEl.style.transform = `translateY(${visible.offsetTop}px)`;
    studyEl.classList.toggle('compact', visible.height < COMPACT_HEIGHT_PX);
  }
  visible?.addEventListener('resize', fitToVisibleArea);
  visible?.addEventListener('scroll', fitToVisibleArea);
  fitToVisibleArea();

  // Each element's latest run wins, so a new message cancels one still typing.
  const typingRuns = new WeakMap<HTMLElement, number>();
  const reduceMotion = prefersLessMotion();

  function setText(el: HTMLElement, text: string): void {
    typingRuns.set(el, (typingRuns.get(el) ?? 0) + 1);
    el.classList.remove('typing');
    el.textContent = text;
  }

  function typeText(el: HTMLElement, text: string): void {
    setText(el, reduceMotion ? text : '');
    if (reduceMotion) return;
    const run = typingRuns.get(el);
    el.classList.add('typing');
    let shown = 0;
    const step = () => {
      if (!alive || typingRuns.get(el) !== run) return;
      shown += 1;
      el.textContent = text.slice(0, shown);
      if (shown < text.length) setTimeout(step, TYPE_MS_PER_CHAR);
      else el.classList.remove('typing');
    };
    step();
  }

  let guide = '';
  let guideShown = 0;
  let guideRun = 0;

  function renderLine(): void {
    const typed = input.value;
    const length = Math.max(typed.length, guideShown);
    const caretAt = !input.disabled && document.activeElement === input ? typed.length : -1;
    const parts: Node[] = [];
    for (let i = 0; i < length; i++) {
      const isTyped = i < typed.length;
      const ch = isTyped ? typed[i] : guide[i];
      const kind = isTyped ? 'typed' : ch === '_' ? 'blank' : 'given';
      parts.push(h('span', { className: i === caretAt ? `${kind} caret` : kind, textContent: ch }));
    }
    if (caretAt === length) parts.push(h('span', { className: 'blank caret', textContent: ' ' }));
    line.replaceChildren(...parts);
  }

  /** Sets the blanks/letters the student types over, optionally typing them out. */
  function setGuide(text: string, animate: boolean): void {
    guide = text;
    const run = ++guideRun;
    if (!animate || reduceMotion) {
      guideShown = text.length;
      renderLine();
      return;
    }
    guideShown = 0;
    const step = () => {
      if (!alive || run !== guideRun) return;
      guideShown += 1;
      renderLine();
      if (guideShown < guide.length) setTimeout(step, TYPE_MS_PER_CHAR);
    };
    step();
  }

  function showWarning(text: string): void {
    warning.hidden = false;
    warning.textContent = text;
  }

  function setFeedback(kind: Verdict, text: string): void {
    feedback.className = `feedback ${kind}`;
    spoken.textContent = text;
    typeText(feedback, text);
  }

  function setInputs(enabled: boolean): void {
    input.disabled = !enabled;
    check.disabled = !enabled;
    moreHint.disabled = !enabled || phase !== 'answer';
    pickLeft.disabled = pickRight.disabled = !enabled || phase !== 'answer';
  }

  /** Shows `side` as chosen (or none); after answering it shows the correct side. */
  function setPicked(side: Side | null): void {
    picked = side;
    pickLeft.classList.toggle('on', side === 'left');
    pickRight.classList.toggle('on', side === 'right');
    pickLeft.ariaPressed = String(side === 'left');
    pickRight.ariaPressed = String(side === 'right');
    sidePick.classList.remove('need');
  }

  function pick(side: Side): void {
    if (phase !== 'answer' || slot.side === null) return;
    setPicked(side);
    if (feedback.classList.contains('close')) setText(feedback, ''); // clear the "pick a side" nudge
    input.focus();
  }
  pickLeft.onclick = () => pick('left');
  pickRight.onclick = () => pick('right');

  // Swiping sideways on a trackpad over either view picks too. Macs report it the way the page would
  // move, opposite to the fingers. shortcut: reversed if "natural scrolling" is off; browsers don't tell.
  const swipe = new SideSwipe();
  const fingers = navigator.platform.startsWith('Mac') ? -1 : 1;
  stage.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return; // up and down still zooms
    e.preventDefault(); // also keeps the browser from going back a page
    e.stopPropagation();
    const side = swipe.add(e.deltaX * fingers, e.timeStamp, phase === 'answer' && slot.side !== null);
    if (side) pick(side);
  }, { capture: true, passive: false });

  function finish(message = `Session complete: ${answered} answers.`, extra: HTMLButtonElement[] = []): void {
    phase = 'done';
    counter.textContent = '';
    const home = h('button', { textContent: 'Back to home', onclick: () => app.go({ name: 'home' }) });
    const buttons = [home, ...extra];
    if (practiced.length > 0) {
      const test = () => app.go({ name: 'study', unitIds, mode, kind: 'review', itemIds: practiced });
      buttons.unshift(h('button', { textContent: 'Now test me on these', onclick: test }));
    }
    buttons[0].className = 'primary';
    panel.replaceChildren(h('p', { textContent: message }), ...buttons);
    spoken.textContent = message;
    buttons[0].focus();
  }

  /** Every item has been shown (or skipped). */
  function complete(): void {
    if (practical && results.length > 0) app.go({ name: 'practical-results', results, options });
    else if (practical || (practice && practiced.length === 0)) finish('None of these structures could be shown.');
    else if (practice) finish(`Practice complete: ${practiced.length} name${practiced.length === 1 ? '' : 's'} typed.`);
    else if (isDaily && settings.daily) {
      const { itemIds, right } = settings.daily;
      finish(`Daily 10 done: ${right} of ${itemIds.length} right on the first try.`, [challengeButton(app, { kind: 'daily', itemIds, mode, seconds: 0, right })]);
    } else if (isChallenge && challengeId && firstTries.size > 0) {
      recordResult(challengeId, [...firstTries.values()].filter(Boolean).length, options.itemIds?.length ?? firstTries.size);
      app.go({ name: 'challenge', id: challengeId });
    }
    else if (kind === 'random') finish(undefined, [h('button', { textContent: 'Another random mix', onclick: () => app.go({ name: 'study', ...options }) })]);
    else finish();
  }

  function stopClock(): void {
    clearInterval(ticker);
    stationClock.hidden = true;
    stationClock.classList.remove('low');
  }

  /** Counts down this station's time, then grades whatever has been typed. */
  function startClock(seconds: number): void {
    const end = performance.now() + seconds * 1000;
    const tick = () => {
      const left = (end - performance.now()) / 1000;
      stationClock.textContent = clock(left);
      if (left <= LOW_TIME_S && !stationClock.classList.contains('low')) {
        stationClock.classList.add('low');
        spoken.textContent = `${LOW_TIME_S} seconds left.`;
      }
      if (left <= 0) gradeStation();
    };
    stationClock.hidden = false;
    ticker = setInterval(tick, CLOCK_TICK_MS);
    tick();
  }

  async function showItem(): Promise<void> {
    if (!alive) return;
    clearTimeout(pending);
    const item = session.current();
    // Skipped items leave the queue without a result, so the total shrinks and the numbers stay in step.
    const station = `Station ${results.length + 1} of ${results.length + session.remaining()}`;
    counter.textContent = practical ? station : `${session.remaining()} left`;
    if (!item) return complete();

    phase = 'loading';
    setInputs(false);
    input.value = '';
    setText(feedback, '');
    line.classList.remove('reveal');
    setGuide('', false);
    setPicked(null);

    try {
      await viewer.loadModel(modelOf.get(item.id)!);
    } catch {
      showWarning('Could not load the 3D model. Check your connection, then reload the page.');
      return;
    }
    if (!alive) return;
    if (!targetNodes(item.target).every((n) => viewer.hasNode(n))) {
      skipped += 1;
      showWarning(`Skipped ${skipped} item(s) whose model piece is missing. Run "npm run check" for details.`);
      session.advance(false);
      return showItem();
    }

    await viewer.isolate(item.target);
    if (!alive) return;

    revealed = 1;
    slot = splitSide(item.answer);
    sidePick.hidden = slot.side === null;
    if (practice) {
      setPicked(slot.side);
      setGuide(slot.name, true);
      describeViews(item.answer);
      viewer.body?.setRevealed(item.answer);
      spoken.textContent = `This is ${item.answer}. Type ${slot.name}.`;
      phase = 'retype';
    } else {
      setPicked(null);
      setGuide(practical ? '' : maskHint(slot.name, revealed), true);
      describeViews(null);
      const ask = practical ? `${station}. Name this structure.` : `Name this structure. ${describeHint(guide)}.`;
      spoken.textContent = `${ask}${slot.side === null ? '' : ' Pick Left or Right too.'}`;
      phase = 'answer';
    }
    setInputs(true);
    input.focus();
    renderLine();
    if (practical && options.seconds) startClock(options.seconds);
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
    if (answered % 20 === 0) void app.sync.request();
    try {
      await app.store.putProgress(entry);
      await app.store.addActivity(dayKey(now), verdict === 'correct' && revealed <= 1);
      if (!existing) {
        const today = dayKey(now);
        const count = settings.newToday.date === today ? settings.newToday.count + 1 : 1;
        settings = { ...settings, newToday: { date: today, count } };
        await app.store.putSettings(settings);
      }
      if (isDaily && settings.daily) {
        settings = { ...settings, daily: answerDaily(settings.daily, item.id, verdict !== 'wrong') };
        await app.store.putSettings(settings);
      }
    } catch {
      showWarning('Progress could not be saved. Export a backup from Settings.');
    }
  }

  /** Counts an answer in the practice log only, leaving the review schedule alone. */
  async function logActivity(correct: boolean): Promise<void> {
    answered += 1;
    if (answered % 20 === 0) void app.sync.request();
    try {
      await app.store.addActivity(dayKey(new Date()), correct);
    } catch {
      showWarning('Your practice could not be saved on this device.');
    }
  }

  /** Records a practical station as it stands (blank counts as wrong) and moves on. */
  function gradeStation(): void {
    const item = session.current();
    if (!item || phase !== 'answer') return;
    phase = 'loading';
    stopClock();
    const typed = input.value.trim() ? withSide(input.value, picked, item.answer) : '';
    const verdict: Verdict = typed ? checkAnswer(typed, item, mode, rivalNames(item, everyItem)) : 'wrong';
    results.push({ itemId: item.id, answer: item.answer, typed, verdict });
    void logActivity(verdict === 'correct');
    next(false);
  }

  function next(requeue: boolean): void {
    if (!alive) return;
    clearTimeout(pending);
    session.advance(requeue);
    void showItem();
  }

  async function submit(): Promise<void> {
    const item = session.current();
    if (!item) return;

    if (phase === 'feedback') return next(requeueOnAdvance);

    if (phase === 'answer') {
      // Enter on an empty answer means "I don't know": show the name to type out, counted as missed.
      const dontKnow = !input.value.trim();
      if (!dontKnow && slot.side !== null && picked === null && !hasSideWord(input.value)) {
        sidePick.classList.remove('need');
        void sidePick.offsetWidth; // restart the nudge animation
        sidePick.classList.add('need');
        setFeedback('close', 'Pick Left or Right (← →), then press Enter.');
        return;
      }
      if (practical) return gradeStation();
      const verdict: Verdict = dontKnow ? 'wrong' : checkAnswer(withSide(input.value, picked, item.answer), item, mode, rivalNames(item, everyItem));
      phase = verdict === 'wrong' ? 'retype' : 'feedback';
      describeViews(item.answer);
      viewer.body?.setRevealed(item.answer); // the answer is on screen now, so names can't give it away
      requeueOnAdvance = false;
      moreHint.disabled = true;
      pickLeft.disabled = pickRight.disabled = true;
      setPicked(slot.side); // show the correct side
      input.value = '';
      // Correct/close: show the full name. Wrong: show it (without the side, shown by the picker) faintly to type over.
      line.classList.toggle('reveal', verdict !== 'wrong');
      setGuide(verdict === 'wrong' ? slot.name : item.answer, true);
      if (isChallenge) {
        if (!firstTries.has(item.id)) firstTries.set(item.id, verdict !== 'wrong');
        await logActivity(verdict === 'correct' && revealed <= 1);
      } else await record(item, verdict);
      if (!alive || session.current() !== item) return;
      if (verdict === 'wrong') {
        const side = slot.side ? ` It's the ${slot.side} one.` : '';
        const say = `The answer is ${item.answer}. Type it to continue.`;
        setFeedback('wrong', dontKnow ? `Here it is.${side} Type it out to continue.` : `✗${side} Type the correct name over it to continue.`);
        spoken.textContent = dontKnow ? say : `Not quite. ${say}`; // the visible message relies on seeing the name
        return;
      }
      playDing();
      if (verdict === 'correct') setFeedback('correct', '✓ Correct');
      else setFeedback('close', `≈ Close. It's spelled "${item.answer}".`);
      pending = setTimeout(() => next(false), verdict === 'correct' ? CORRECT_PAUSE_MS : CLOSE_PAUSE_MS);
      return;
    }

    if (phase === 'retype') {
      if (checkAnswer(withSide(input.value, slot.side, item.answer), item, 'strict') === 'correct') {
        playDing();
        setFeedback('correct', '✓ Got it');
        phase = 'feedback';
        requeueOnAdvance = !practice;
        if (practice) {
          practiced.push(item.id);
          void logActivity(true);
        }
        pending = setTimeout(() => next(requeueOnAdvance), RETYPE_PAUSE_MS);
      } else {
        input.classList.remove('shake');
        spoken.textContent = `Not yet. Type ${slot.name}.`;
        void input.offsetWidth; // restart the animation
        input.classList.add('shake');
      }
    }
  }

  // Holding Enter down would otherwise run through several stations as blanks.
  const heldInPractical = (e: KeyboardEvent) => practical && e.repeat;

  input.addEventListener('keydown', (e) => {
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && phase === 'answer' && slot.side !== null) {
      e.preventDefault(); // the caret isn't shown moving anyway; the arrows pick the side
      pick(e.key === 'ArrowLeft' ? 'left' : 'right');
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!heldInPractical(e)) void submit();
    }
  });
  input.addEventListener('input', () => {
    playKey();
    renderLine();
  });
  input.addEventListener('focus', renderLine);
  input.addEventListener('blur', renderLine);
  entry.addEventListener('click', () => input.focus());
  // Typing anywhere goes to the answer, so a click on the 3D views doesn't strand the keyboard.
  const typeAnywhere = (e: KeyboardEvent) => {
    if (input.disabled || document.activeElement === input || e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    // A range slider (the spread slider) doesn't take typing, so the keyboard comes back from it.
    const slider = target instanceof HTMLInputElement && target.type === 'range';
    if (target && !slider && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!heldInPractical(e)) void submit();
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && phase === 'answer' && slot.side !== null) {
      e.preventDefault();
      pick(e.key === 'ArrowLeft' ? 'left' : 'right');
    } else if (e.key.length === 1 || e.key === 'Backspace') {
      input.focus(); // the key then lands in the answer
    }
  };
  document.addEventListener('keydown', typeAnywhere);
  check.onclick = () => void submit();
  moreHint.onclick = () => {
    const item = session.current();
    if (!item || phase !== 'answer') return;
    const longest = hintSteps(slot.name);
    revealed = Math.min(revealed + 1, longest);
    setGuide(maskHint(slot.name, revealed), false);
    spoken.textContent = describeHint(guide);
    if (revealed >= longest) moreHint.disabled = true;
    input.focus();
  };

  void (async () => {
    [progress, settings] = await Promise.all([app.store.allProgress(), app.store.getSettings()]);
    if (!alive) return;
    const now = new Date();
    const usedToday = settings.newToday.date === dayKey(now) ? settings.newToday.count : 0;
    const chosen = options.itemIds?.flatMap((id) => items.find((i) => i.id === id) ?? []);
    // Structures asked for by id (a challenge, a practical's misses) are shown whatever the level.
    const studied = unitsAt(units, settings.level).flatMap((u) => u.items);
    let queue: Item[];
    if (isDaily) {
      const today = dayKey(now);
      const everything = app.units.flatMap((u) => u.items);
      const daily = todaysDaily(settings.daily, today, new Set(everything.map((i) => i.id))) ?? pickDaily(studied, progress, today, now);
      settings = { ...settings, daily };
      // The set stays the same for the day, even if other units are chosen meanwhile.
      for (const u of app.units) for (const i of u.items) modelOf.set(i.id, u.model);
      const left = daily.itemIds.filter((id) => !daily.done.includes(id));
      queue = left.map((id) => everything.find((i) => i.id === id)!);
      try {
        await app.store.putSettings(settings);
      } catch {
        showWarning('Progress could not be saved. Export a backup from Settings.');
      }
      if (!alive) return;
    } else if (challengeId) queue = chosen ?? [];
    else if (practical) queue = pickStations(chosen ?? studied, options.stations ?? DEFAULT_STATIONS);
    else if (missed) queue = troubleItems(studied, progress, MISSED_SESSION_SIZE);
    else if (kind === 'random') queue = pickStations(studied, RANDOM_SIZE);
    else if (chosen) queue = chosen;
    else if (practice) queue = practiceQueue(studied, progress);
    else queue = buildQueue(studied, progress, now, settings.newPerDay - usedToday);
    session = new Session(queue);
    if (session.remaining() === 0) {
      if (isDaily && settings.daily?.itemIds.length) complete();
      else if (missed) finish('No missed items in these units yet.');
      else if (practice || practical || chosen) finish('There are no structures to show here.');
      else finish('Nothing is due right now. Come back later, or raise "New items per day" in Settings.');
      return;
    }
    await showItem();
  })();

  return () => {
    alive = false;
    if (answered > 0) void app.sync.request();
    clearTimeout(pending);
    clearInterval(ticker);
    visible?.removeEventListener('resize', fitToVisibleArea);
    visible?.removeEventListener('scroll', fitToVisibleArea);
    document.removeEventListener('keydown', typeAnywhere);
    if (viewer.body) {
      viewer.body.onSelect = null;
      viewer.body.onMovedChange = null;
    }
    viewer.unmount();
  };
}
