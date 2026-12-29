import './practical.css';
import { practicalGroups } from '../quiz/activity.ts';
import { score, type StationResult } from '../quiz/practical.ts';
import type { App, Cleanup, StudyOptions } from './app.ts';
import { challengeButton, recordResult } from './challenges.ts';
import { backHome, h } from './dom.ts';

const CHOICES_KEY = 'anatomy-trainer.practical';
const STATIONS = [10, 25, 50];
const TIMES = [
  { value: 30, label: '30 seconds' },
  { value: 60, label: '1 minute' },
  { value: 90, label: '90 seconds' },
  { value: 0, label: 'No limit' },
];

interface Choices {
  practical: string;
  stations: number;
  seconds: number;
}

/** The last choices made on this device, with anything missing or no longer offered set to its default. */
function loadChoices(names: string[]): Choices {
  let saved: Partial<Choices> | null = null;
  try {
    saved = JSON.parse(localStorage.getItem(CHOICES_KEY) ?? 'null') as Partial<Choices> | null;
  } catch {
    // storage blocked or not JSON
  }
  const pick = <T>(offered: T[], value: T | undefined, fallback: T) => offered.find((o) => o === value) ?? fallback;
  return {
    practical: pick(names, saved?.practical, names[0] ?? ''),
    stations: pick(STATIONS, saved?.stations, 25),
    seconds: pick(TIMES.map((t) => t.value), saved?.seconds, 60),
  };
}

function saveChoices(choices: Choices): void {
  try {
    localStorage.setItem(CHOICES_KEY, JSON.stringify(choices));
  } catch {
    // storage blocked: the choices just aren't remembered
  }
}

/** A labelled set of radio buttons. */
function choice<T extends string | number>(
  legend: string,
  name: string,
  options: { value: T; label: string }[],
  selected: T,
  onChange: (value: T) => void,
): HTMLElement {
  const labels = options.map(({ value, label }) => {
    const radio = h('input', { type: 'radio', name, value: String(value), checked: value === selected });
    radio.onchange = () => onChange(value);
    return h('label', {}, radio, label);
  });
  return h('fieldset', { className: 'choice' }, h('legend', { textContent: legend }), h('div', { className: 'choice-options' }, ...labels));
}

export function renderPracticalSetup(app: App): Cleanup {
  let alive = true;
  const groups = practicalGroups(app.units).map(({ name, items }) => {
    const ids = new Set(items.map((i) => i.id));
    return { name, size: items.length, unitIds: app.units.filter((u) => u.items.some((i) => ids.has(i.id))).map((u) => u.id) };
  });
  const choices = loadChoices(groups.map((g) => g.name));
  const group = () => groups.find((g) => g.name === choices.practical);

  const summary = h('p', { className: 'muted', role: 'status' });
  const problem = h('p', { className: 'banner error', role: 'alert', hidden: true });
  const start = h('button', { className: 'primary', type: 'button', textContent: 'Start' });

  const update = () => {
    const size = group()?.size ?? 0;
    const stations = Math.min(choices.stations, size);
    const all = size < choices.stations ? ' (every structure in this practical)' : '';
    const time = choices.seconds === 0 ? 'no time limit' : `up to ${Math.ceil((stations * choices.seconds) / 60)} minutes`;
    summary.textContent = `${stations} stations${all}, ${time}.`;
  };
  const set = (change: Partial<Choices>) => {
    Object.assign(choices, change);
    saveChoices(choices);
    update();
  };
  update();

  const fail = (text: string) => {
    problem.textContent = text;
    problem.hidden = false;
  };
  if (!app.viewer) {
    start.disabled = true;
    fail('The 3D models can’t be shown in this browser, so a practical can’t start. Try another browser or turn on WebGL.');
  } else if (groups.length === 0) {
    start.disabled = true;
    fail('There are no structures to test yet.');
  }

  start.onclick = async () => {
    const chosen = group();
    if (!chosen) return;
    start.disabled = true;
    try {
      const { mode } = await app.store.getSettings();
      if (!alive) return;
      app.go({
        name: 'study', kind: 'practical', title: chosen.name, unitIds: chosen.unitIds, mode,
        stations: choices.stations, seconds: choices.seconds,
      });
    } catch {
      start.disabled = false;
      fail('Your settings could not be read. Try again.');
    }
  };

  app.root.append(
    h('main', { className: 'page practical' },
      backHome(app),
      h('h1', { textContent: 'Timed practical' }),
      h('p', { textContent: 'Name one structure per station, with no hints and one try each. You see your score at the end, and your review schedule doesn’t change.' }),
      choice('Practical', 'practical', groups.map((g) => ({ value: g.name, label: g.name })), choices.practical, (practical) => set({ practical })),
      choice('Stations', 'stations', STATIONS.map((n) => ({ value: n, label: String(n) })), choices.stations, (stations) => set({ stations })),
      choice('Time per station', 'seconds', TIMES, choices.seconds, (seconds) => set({ seconds })),
      summary,
      problem,
      start,
    ),
  );
  return () => {
    alive = false;
  };
}

const RESULT_LABELS = { correct: '✓ Right', close: '≈ Close', wrong: '✗ Wrong' };

export function renderPracticalResults(app: App, results: StationResult[], options: StudyOptions): Cleanup {
  const { right, total, percent } = score(results);
  const missed = results.filter((r) => r.verdict === 'wrong').map((r) => r.itemId);

  const rows = results.map((r, i) => h('tr', { className: r.verdict },
    h('td', { className: 'num', textContent: String(i + 1) }),
    h('th', { scope: 'row', textContent: r.answer }),
    h('td', { className: r.typed ? 'typed-answer' : 'muted', textContent: r.typed || 'Left blank' }),
    h('td', { className: 'result', textContent: RESULT_LABELS[r.verdict] }),
  ));
  const table = h('table', {},
    h('caption', { className: 'sr-only', textContent: 'Your answer at each station' }),
    h('thead', {}, h('tr', {},
      h('th', { scope: 'col', className: 'num', textContent: '#', ariaLabel: 'Station' }),
      h('th', { scope: 'col', textContent: 'Correct answer' }),
      h('th', { scope: 'col', textContent: 'Your answer' }),
      h('th', { scope: 'col', textContent: 'Result' }))),
    h('tbody', {}, ...rows),
  );

  const another = h('button', { type: 'button', textContent: 'Take another', onclick: () => app.go({ name: 'practical-setup' }) });
  const buttons = [another, h('button', { type: 'button', textContent: 'Back to home', onclick: () => app.go({ name: 'home' }) })];
  if (missed.length > 0) {
    const practice = () => app.go({ name: 'study', kind: 'practice', unitIds: options.unitIds, mode: options.mode, itemIds: missed });
    buttons.unshift(h('button', { type: 'button', textContent: 'Practice the ones you missed', onclick: practice }));
  }
  const { challengeId } = options;
  if (challengeId) {
    recordResult(challengeId, right, options.itemIds?.length ?? total);
    buttons.unshift(h('button', { type: 'button', textContent: 'See the scores', onclick: () => app.go({ name: 'challenge', id: challengeId }) }));
  } else {
    buttons.splice(-1, 0, challengeButton(app, { kind: 'practical', itemIds: results.map((r) => r.itemId), mode: options.mode, seconds: options.seconds ?? 0, right }));
  }
  buttons[0].className = 'primary';

  const main = h('main', { className: 'page practical' },
    h('h1', { textContent: `${options.title ?? 'Timed practical'} results` }),
    h('p', { className: 'score' }, h('strong', { textContent: `${percent}%` }), ` ${right} of ${total} right`),
  );
  if (results.some((r) => r.verdict === 'close')) {
    main.append(h('p', { className: 'muted', textContent: 'Close spellings count as right.' }));
  }
  main.append(h('div', { className: 'row' }, ...buttons), h('h2', { textContent: 'Every station' }), h('div', { className: 'card' }, table));
  app.root.append(main);
  return () => {};
}
