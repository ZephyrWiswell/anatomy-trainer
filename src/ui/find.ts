import { isDetailed, type Level } from '../content/levels.ts';
import './explore.css';
import { targetNodes, type Item, type Unit } from '../content/types.ts';
import { findRound, judgeFind } from '../quiz/find.ts';
import { buildNameIndex, displayName, pieceKey } from '../viewer/labels.ts';
import type { App, Cleanup } from './app.ts';
import { dayKey, h } from './dom.ts';
import { challengeButton, recordResult } from './challenges.ts';
import { keepClear, setupCanvas, spreadControl } from './explore.ts';

const UNIT_KEY = 'anatomy-trainer.find-unit';
const ROUND = 10;
const NEXT_MS = 1100;

/** Shows a unit's structures and asks for them by name, one at a time; the student clicks each one. A challenge fixes which ones. */
export function renderFind(app: App, unitIds: string[], challenge?: { id: string; itemIds: string[] }): Cleanup {
  if (!app.viewer) {
    queueMicrotask(() => app.go({ name: 'home' }));
    return () => {};
  }
  const explorer = app.viewer.explorer;
  const names = buildNameIndex(app.units);
  let alive = true;
  let run = 0; // a newer round (another unit picked) cancels one still loading
  let pending: ReturnType<typeof setTimeout> | undefined;
  const units = app.units.filter((u) => !u.overlapping);
  let unit: Unit = units.find((u) => unitIds.includes(u.id)) ?? units[0];
  if (!challenge) try {
    unit = units.find((u) => u.id === localStorage.getItem(UNIT_KEY) && unitIds.includes(u.id)) ?? unit;
  } catch {
    // storage blocked: start with the first chosen unit
  }
  let round: Item[] = [];
  let at = 0;
  let misses = 0;
  let missed: Item[] = [];
  let open = false; // waiting for a click

  const picker = h('select', { ariaLabel: 'Unit' }, ...units.map((u) => h('option', { value: u.id, textContent: u.title })));
  picker.value = unit.id;
  picker.disabled = challenge !== undefined;
  const counter = h('span', { className: 'muted' });
  const view = h('div', { className: 'explore-view' });
  const ask = h('div', { className: 'find-ask' });
  const feedback = h('div', { className: 'feedback', role: 'status' });
  const showMe = h('button', { type: 'button', textContent: 'Show me' });
  const next = h('button', { type: 'button', className: 'primary', textContent: 'Next' });
  // Some structures sit inside others (the ossicles, the brain's deep parts), so pieces can be taken away first.
  const hide = h('button', { type: 'button', textContent: 'Hide a piece', title: 'Then click a piece to take it out of the way. It doesn’t count as an answer.' });
  let hiding = false;
  const setHiding = (on: boolean) => {
    hiding = on;
    hide.ariaPressed = String(on);
  };
  hide.onclick = () => {
    setHiding(!hiding);
    say('', hiding ? 'Click the piece to hide.' : '');
    explorer.canvas.focus({ preventScroll: true });
  };
  const buttons = h('div', { className: 'row' }, showMe, hide, next);
  const spread = spreadControl((t) => explorer.setSpread(t));
  const panel = h('section', { className: 'find-panel', ariaLabel: 'Question' }, ask, feedback, buttons, spread.el);

  const say = (kind: '' | 'correct' | 'close' | 'wrong', text: string) => {
    feedback.className = `feedback ${kind}`;
    feedback.textContent = text;
  };

  app.root.append(h('main', { className: 'explore find' },
    h('h1', { className: 'sr-only', textContent: 'Find it' }),
    view,
    h('div', { className: 'explore-top' }, picker, counter, h('button', { type: 'button', textContent: 'Exit', onclick: () => app.go({ name: 'home' }) })),
    panel,
  ));
  explorer.mount(view);
  const stopInset = keepClear(explorer, view, panel);
  setupCanvas(explorer.canvas, 'The structures of this unit in 3D. Arrow keys turn them, plus and minus zoom, Enter picks the one in the middle.', (key) => explorer.key(key));

  async function start(): Promise<void> {
    const mine = ++run;
    clearTimeout(pending);
    open = false;
    ask.replaceChildren();
    buttons.hidden = true;
    counter.textContent = '';
    say('', 'Loading…');
    let level: Level = 'detailed';
    try {
      ({ level } = await app.store.getSettings());
    } catch {
      // settings unreadable: ask for everything
    }
    try {
      await explorer.ensure(unit.model);
    } catch {
      if (alive && mine === run) say('wrong', "Couldn't load the 3D model. Check your connection, then pick the unit again.");
      return;
    }
    if (!alive || mine !== run) return;
    const items = unit.items.filter((i) => explorer.has(i.target, unit.model));
    explorer.mark([]);
    explorer.showHidden();
    explorer.showOnly(items.flatMap((i) => targetNodes(i.target).map((n) => pieceKey(unit.model, n))));
    // A faint skeleton shows where in the body this is; the round works without it.
    void explorer.setLayer('skeletal', unit.model === 'skeletal' ? 'off' : 'faint').catch(() => {});
    explorer.frame(undefined, 'front', true);
    // Detailed structures stay in view at the core level, but aren't asked for.
    round = challenge ? challenge.itemIds.flatMap((id) => items.find((i) => i.id === id) ?? []) : findRound(items.filter((i) => level === 'detailed' || !isDetailed(unit.id, i)), ROUND);
    at = 0;
    missed = [];
    question();
  }

  function question(): void {
    clearTimeout(pending);
    const item = round[at];
    if (!item) return finish();
    misses = 0;
    open = true;
    explorer.mark([]);
    explorer.showHidden();
    counter.textContent = `${at + 1} of ${round.length}`;
    ask.replaceChildren(h('span', { className: 'muted', textContent: 'Click the' }), h('strong', { textContent: item.answer }));
    say('', item.target.kind === 'landmark' ? "It's a spot on a bone or organ, so click right on it." : "Can't see it? Spread the pieces apart or hide one.");
    buttons.hidden = false;
    showMe.hidden = false;
    next.hidden = true;
    hide.hidden = false;
    setHiding(false);
  }

  function settle(item: Item, right: boolean): void {
    open = false;
    if (misses > 0 || !right) missed.push(item);
    void app.store.addActivity(dayKey(new Date()), right && misses === 0).catch(() => {});
    showMe.hidden = true;
    hide.hidden = true;
    next.hidden = false;
  }

  function reveal(text: string): void {
    const item = round[at];
    explorer.markTarget(unit.model, item.target, 'good', item.target.kind === 'mesh');
    explorer.frameTarget(unit.model, item.target, 0.5);
    settle(item, false);
    say('wrong', text);
    next.focus();
  }

  explorer.onTap = (hit) => {
    const item = round[at];
    if (!open || !item || !hit) return;
    if (hiding) {
      explorer.hide(hit.key);
      setHiding(false);
      say('', 'Hidden until the next question.');
      return;
    }
    const verdict = judgeFind(item.target, hit, explorer.spotRadius(unit.model, item.target));
    if (verdict === 'correct') {
      explorer.markTarget(unit.model, item.target, 'good');
      settle(item, true);
      say('correct', misses === 0 ? '✓ Correct' : '✓ Got it');
      pending = setTimeout(advance, NEXT_MS);
      return;
    }
    misses += 1;
    const clicked = hit.node === null ? 'another piece' : displayName(names, hit.model, hit.node);
    const why = verdict === 'side' ? "That's the other side." : verdict === 'spot' ? 'Right structure, wrong spot.' : `✗ You clicked: ${clicked}.`;
    if (misses >= 2) return reveal(`${why} Here it is.`);
    if (verdict !== 'spot') explorer.mark([[hit.key, 'bad']]);
    say(verdict === 'wrong' ? 'wrong' : 'close', `${why} Try once more.`);
  };
  showMe.onclick = () => {
    if (open) reveal('Here it is.');
  };

  function advance(): void {
    if (!alive || open) return;
    clearTimeout(pending);
    at += 1;
    const zoomed = missed.at(-1) === round[at - 1]; // the answer was zoomed in on
    question();
    if (zoomed && open) explorer.frame();
  }
  next.onclick = advance;

  function finish(): void {
    open = false;
    explorer.mark([]);
    explorer.frame();
    counter.textContent = '';
    const right = round.length - missed.length;
    ask.replaceChildren(h('strong', { textContent: `${right} of ${round.length} on the first try` }));
    say('', missed.length > 0 ? `To review: ${missed.map((i) => i.answer).join(', ')}` : 'All correct.');
    const again = h('button', { type: 'button', className: 'primary', textContent: 'Another round', onclick: () => {
      done.remove();
      void start();
    } });
    const home = h('button', { type: 'button', textContent: 'Back to home', onclick: () => app.go({ name: 'home' }) });
    let first = again;
    const done = h('div', { className: 'row' });
    if (challenge && round.length > 0) {
      recordResult(challenge.id, right, challenge.itemIds.length);
      first = h('button', { type: 'button', className: 'primary', textContent: 'See the scores', onclick: () => app.go({ name: 'challenge', id: challenge.id }) });
      done.append(first, home);
    } else {
      done.append(again);
      if (round.length > 0) done.append(challengeButton(app, { kind: 'find', itemIds: round.map((i) => i.id), mode: 'lenient', seconds: 0, right }));
      done.append(home);
    }
    buttons.hidden = true;
    panel.querySelector('.find-done')?.remove();
    done.classList.add('find-done');
    feedback.after(done);
    first.focus();
  }

  picker.onchange = () => {
    unit = app.units.find((u) => u.id === picker.value)!;
    try {
      localStorage.setItem(UNIT_KEY, unit.id);
    } catch {
      // storage blocked: the choice lasts for this visit
    }
    panel.querySelector('.find-done')?.remove();
    spread.slider.value = '0';
    explorer.setSpread(0);
    void start();
  };
  void start();

  return () => {
    alive = false;
    clearTimeout(pending);
    stopInset();
    explorer.unmount();
  };
}
