import { targetNodes, type Item, type Side } from '../content/types.ts';
import { hintSteps, maskHint } from '../quiz/hint.ts';
import { checkAnswer, type Mode, type Verdict } from '../quiz/match.ts';
import { buildQueue, Session } from '../quiz/session.ts';
import { hasSideWord, splitSide, withSide, type SideSlot } from '../quiz/side.ts';
import { MISSED_SESSION_SIZE, troubleItems } from '../quiz/stats.ts';
import { gradeFor, newCard, review } from '../srs/scheduler.ts';
import type { ItemProgress, Settings } from '../storage/store.ts';
import type { App, Cleanup } from './app.ts';
import { dayKey, h } from './dom.ts';
import { LAYERS, type LayerId } from '../viewer/locator.ts';
import { buildNameIndex } from '../viewer/labels.ts';
import type { Viewer } from '../viewer/viewer.ts';

const LAYERS_KEY = 'anatomy-trainer.body-layers';
const SPREAD_KEY = 'anatomy-trainer.body-spread';
const CORRECT_PAUSE_MS = 900;
const CLOSE_PAUSE_MS = 2200;
const RETYPE_PAUSE_MS = 500;
const TYPE_MS_PER_CHAR = 28;
const COMPACT_HEIGHT_PX = 520; // below this visible height (e.g. phone keyboard open), hide the locator

type Phase = 'loading' | 'answer' | 'feedback' | 'retype' | 'done';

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

export function renderStudy(app: App, unitIds: string[], mode: Mode, missed = false): Cleanup {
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

  const units = app.units.filter((u) => unitIds.includes(u.id));
  const modelOf = new Map<string, string>();
  for (const u of units) for (const i of u.items) modelOf.set(i.id, u.model);
  const items = units.flatMap((u) => u.items);

  const counter = h('span', { className: 'muted' });
  const warning = h('div', { className: 'banner error', hidden: true });
  const viewerBox = h('div', { className: 'viewer' });
  const locatorBox = h('div', { className: 'locator', title: 'Where this is in the body' });
  const pieceName = h('span', { className: 'piece-name' });
  const modeBtn = h('button', { className: 'piece-mode', type: 'button', textContent: 'Move', title: 'Drag the piece to move it, or switch to Spin to turn it (spread the body first)' });
  const pieceLabel = h('div', { className: 'piece-label', hidden: true }, pieceName, modeBtn);
  const resetPieces = h('button', { className: 'reset-pieces', type: 'button', textContent: 'Reset pieces', hidden: true });
  locatorBox.append(pieceLabel, resetPieces);
  let dragMode: 'move' | 'spin' = 'move';
  // The visible line is drawn from `guide` (blanks and hint letters) with the typed text laid over it;
  // the real input sits invisibly on top of it so it keeps keyboard, paste and mobile-keyboard behavior.
  const line = h('div', { className: 'type-line' });
  const feedback = h('div', { className: 'feedback' });
  const input = h('input', { type: 'text', className: 'type-input', autocomplete: 'off', spellcheck: false, disabled: true });
  input.setAttribute('autocapitalize', 'off');
  input.setAttribute('aria-label', 'Your answer');
  const entry = h('div', { className: 'type-entry' }, line, input);
  const check = h('button', { textContent: 'Check ↵', disabled: true });
  const moreHint = h('button', { textContent: 'More hint', disabled: true });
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
  divider.setAttribute('aria-label', 'Resize the bone and whole-body views');
  const layerBar = h('div', { className: 'layer-bar', role: 'group' } as Partial<HTMLDivElement>);
  layerBar.setAttribute('aria-label', 'Body systems to show');
  const stage = h('div', { className: 'stage' }, bonePane, divider, h('div', { className: 'body-pane' }, layerBar, locatorBox));
  setupSplit(stage, divider);

  const studyEl = h('div', { className: 'study' },
    stage,
    h('div', { className: 'study-top' },
      h('strong', { textContent: `${missed ? 'Missed most · ' : ''}${mode === 'strict' ? 'Strict spelling' : 'Lenient spelling'}` }),
      counter,
      h('button', { textContent: 'Exit', onclick: () => app.go({ name: 'home' }) }),
    ),
    warning,
  );
  app.root.append(studyEl);
  setupLayers(layerBar, viewer); // before mounting, so switched-off layers are never downloaded
  const spreadSlider = setupSpread(layerBar, viewer);
  viewer.mount(viewerBox, locatorBox);
  const body = viewer.body;
  if (body) {
    body.setNames(buildNameIndex(app.units));
    const setMode = (mode: 'move' | 'spin') => {
      dragMode = mode;
      modeBtn.textContent = mode === 'move' ? 'Move' : 'Spin';
      body.setDragMode(mode);
    };
    modeBtn.onclick = () => setMode(dragMode === 'move' ? 'spin' : 'move');
    resetPieces.onclick = () => body.resetPieces();
    body.onMovedChange = (moved) => (resetPieces.hidden = !moved);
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
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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

  function finish(message = `Session complete: ${answered} answers.`): void {
    phase = 'done';
    counter.textContent = '';
    panel.replaceChildren(
      h('p', { textContent: message }),
      h('button', { className: 'primary', textContent: 'Back to home', onclick: () => app.go({ name: 'home' }) }),
    );
  }

  async function showItem(): Promise<void> {
    if (!alive) return;
    clearTimeout(pending);
    const item = session.current();
    counter.textContent = `${session.remaining()} left`;
    if (!item) return finish();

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
      showWarning('Could not load the 3D model. Make sure the dev server is running, then reload.');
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
    setPicked(null);
    setGuide(maskHint(slot.name, revealed), true);
    phase = 'answer';
    setInputs(true);
    input.focus();
    renderLine();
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
    } catch {
      showWarning('Progress could not be saved. Export a backup from the home screen.');
    }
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
      const verdict: Verdict = dontKnow ? 'wrong' : checkAnswer(withSide(input.value, picked, item.answer), item, mode);
      phase = verdict === 'wrong' ? 'retype' : 'feedback';
      viewer.body?.setRevealed(item.answer); // the answer is on screen now, so names can't give it away
      requeueOnAdvance = false;
      moreHint.disabled = true;
      pickLeft.disabled = pickRight.disabled = true;
      setPicked(slot.side); // show the correct side
      input.value = '';
      // Correct/close: show the full name. Wrong: show it (without the side, shown by the picker) faintly to type over.
      line.classList.toggle('reveal', verdict !== 'wrong');
      setGuide(verdict === 'wrong' ? slot.name : item.answer, true);
      await record(item, verdict);
      if (!alive || session.current() !== item) return;
      if (verdict === 'wrong') {
        const side = slot.side ? ` It's the ${slot.side} one.` : '';
        setFeedback('wrong', dontKnow ? `Here it is.${side} Type it out to continue.` : `✗${side} Type the correct name over it to continue.`);
        return;
      }
      if (verdict === 'correct') setFeedback('correct', '✓ Correct');
      else setFeedback('close', `≈ Close. It's spelled "${item.answer}".`);
      pending = setTimeout(() => next(false), verdict === 'correct' ? CORRECT_PAUSE_MS : CLOSE_PAUSE_MS);
      return;
    }

    if (phase === 'retype') {
      if (checkAnswer(withSide(input.value, slot.side, item.answer), item, 'strict') === 'correct') {
        setFeedback('correct', '✓ Got it');
        phase = 'feedback';
        requeueOnAdvance = true;
        pending = setTimeout(() => next(requeueOnAdvance), RETYPE_PAUSE_MS);
      } else {
        input.classList.remove('shake');
        void input.offsetWidth; // restart the animation
        input.classList.add('shake');
      }
    }
  }

  input.addEventListener('keydown', (e) => {
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && phase === 'answer' && slot.side !== null) {
      e.preventDefault(); // the caret isn't shown moving anyway; the arrows pick the side
      pick(e.key === 'ArrowLeft' ? 'left' : 'right');
    } else if (e.key === 'Enter') {
      e.preventDefault();
      void submit();
    }
  });
  input.addEventListener('input', renderLine);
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
      void submit();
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
    if (revealed >= longest) moreHint.disabled = true;
    input.focus();
  };

  void (async () => {
    [progress, settings] = await Promise.all([app.store.allProgress(), app.store.getSettings()]);
    if (!alive) return;
    const now = new Date();
    const usedToday = settings.newToday.date === dayKey(now) ? settings.newToday.count : 0;
    session = new Session(
      missed
        ? troubleItems(items, progress, MISSED_SESSION_SIZE)
        : buildQueue(items, progress, now, settings.newPerDay - usedToday),
    );
    if (session.remaining() === 0) {
      finish(missed
        ? 'No missed items in these units yet.'
        : 'Nothing is due right now. Come back later, or raise "New items per day" on the home screen.');
      return;
    }
    await showItem();
  })();

  return () => {
    alive = false;
    if (answered > 0) void app.sync.request();
    clearTimeout(pending);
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
