import './challenges.css';
import type { Unit } from '../content/types.ts';
import { practicalGroups } from '../quiz/activity.ts';
import { challengeHash, cleanName, MAX_NAME, ranked, type Board, type Challenge } from '../sync/challenges.ts';
import { friendlyError } from '../sync/sync.ts';
import { accountBox } from './account.ts';
import type { App, Cleanup } from './app.ts';
import { backHome, h } from './dom.ts';

const DRAFT_KEY = 'anatomy-trainer.challenge-draft';
const RESULTS_KEY = 'anatomy-trainer.challenge-results';
const NAME_KEY = 'anatomy-trainer.nickname';
const LISTED = 30; // challenges shown on the list page

/** A finished round that could become a challenge. */
export interface Draft extends Challenge {
  right: number;
}

interface Result {
  right: number;
  total: number;
}

// Both also live here, so they still work for this visit when storage is blocked.
let draftNow: Draft | null = null;
const resultsNow = new Map<string, Result>();

function read<T>(storage: () => Storage, key: string): T | null {
  try {
    return JSON.parse(storage().getItem(key) ?? 'null') as T | null;
  } catch {
    return null;
  }
}

function write(storage: () => Storage, key: string, value: unknown): void {
  try {
    storage().setItem(key, JSON.stringify(value));
  } catch {
    // storage blocked: kept for this visit only
  }
}

const session = () => sessionStorage;
const local = () => localStorage;

/** The round waiting to be shared. Kept for this tab, because signing in with Google can reload the page. */
function setDraft(draft: Draft | null): void {
  draftNow = draft;
  write(session, DRAFT_KEY, draft);
}
const getDraft = () => draftNow ?? read<Draft>(session, DRAFT_KEY);

const savedResults = () => read<Record<string, Result>>(local, RESULTS_KEY) ?? {};
const getResult = (id: string): Result | null => resultsNow.get(id) ?? savedResults()[id] ?? null;

/** Keeps the first result in a challenge until it's posted, which may need signing in first. */
export function recordResult(id: string, right: number, total: number): void {
  if (getResult(id)) return;
  resultsNow.set(id, { right, total });
  write(local, RESULTS_KEY, { ...savedResults(), [id]: { right, total } });
}

function clearResult(id: string): void {
  resultsNow.delete(id);
  const rest = savedResults();
  delete rest[id];
  write(local, RESULTS_KEY, rest);
}

const unitWith = (units: Unit[], itemId: string) => units.find((u) => u.items.some((i) => i.id === itemId));

/** What a challenge is called. Worked out here, so nobody can put their own text in one. */
function titleOf(app: App, c: Challenge): string {
  if (c.kind === 'daily') return 'Daily 10';
  if (c.kind === 'find') return `Find it: ${unitWith(app.units, c.itemIds[0])?.title ?? 'unknown unit'}`;
  const group = practicalGroups(app.units).find((g) => g.items.some((i) => i.id === c.itemIds[0]));
  return `Timed practical: ${group?.name ?? 'unknown'}`;
}

function detailOf(c: Challenge): string {
  const parts = [`${c.itemIds.length} structure${c.itemIds.length === 1 ? '' : 's'}`];
  if (c.kind === 'practical') parts.push(c.seconds > 0 ? `${c.seconds} seconds each` : 'no time limit');
  if (c.kind !== 'find') parts.push(`${c.mode} spelling`);
  return parts.join(' · ');
}

export function challengeButton(app: App, draft: Draft): HTMLButtonElement {
  return h('button', { type: 'button', textContent: 'Challenge a friend', onclick: () => app.go({ name: 'challenge-new', draft }) });
}

/** Asks for a nickname, then runs `save` with it. */
function nameForm(label: string, save: (name: string) => Promise<void>): HTMLElement {
  const input = h('input', { type: 'text', maxLength: MAX_NAME, autocomplete: 'off', value: read<string>(local, NAME_KEY) ?? '' });
  const button = h('button', { type: 'submit', className: 'primary', textContent: label });
  const msg = h('p', { role: 'status' });
  const form = h('form', { noValidate: true }, h('label', {}, 'Nickname', input), button);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const name = cleanName(input.value);
    if (!name) {
      msg.textContent = 'Enter a nickname first.';
      input.focus();
      return;
    }
    write(local, NAME_KEY, name);
    button.disabled = true;
    msg.textContent = 'Saving…';
    try {
      await save(name);
    } catch (err) {
      msg.textContent = friendlyError(err);
      button.disabled = false;
    }
  };
  return h('div', {}, form, h('p', { className: 'muted small', textContent: 'Anyone with the link can see your nickname and score, so don’t use your full name. Your email is never shown.' }), msg);
}

/** Redraws when someone signs in or out, but not on every sync update, which would wipe what's being typed. */
function onUserChange(app: App, draw: () => void): () => void {
  let uid = app.sync.user?.uid;
  return app.sync.onChange(() => {
    if (app.sync.user?.uid === uid) return;
    uid = app.sync.user?.uid;
    draw();
  });
}

/** A page body that can hold the sign-in form, which has to be shut down when the page is redrawn. */
function signInSlot(app: App) {
  let stop = () => {};
  return {
    show(intro: string): HTMLElement {
      stop();
      const box = accountBox(app, intro);
      stop = box.stop;
      return box.el;
    },
    stop: () => stop(),
  };
}

export function renderNewChallenge(app: App, given?: Draft): Cleanup {
  if (given) setDraft(given);
  const draft = getDraft();
  if (!draft) {
    queueMicrotask(() => app.go({ name: 'challenges' }));
    return () => {};
  }
  const slot = signInSlot(app);
  const body = h('div');
  app.root.append(h('main', { className: 'page challenge' },
    backHome(app),
    h('h1', { textContent: 'Challenge a friend' }),
    h('p', { textContent: `${titleOf(app, draft)} (${detailOf(draft)})` }),
    h('p', { className: 'result-line' }, 'Your score to beat: ', h('strong', { textContent: `${draft.right} of ${draft.itemIds.length}` })),
    body,
  ));
  let alive = true;
  const draw = () => {
    slot.stop();
    const user = app.sync.user;
    body.replaceChildren(user
      ? nameForm('Create link', async (name) => {
          const id = await (await app.sync.challenges()).create(user.uid, draft, name, draft.right);
          setDraft(null);
          if (alive) app.go({ name: 'challenge', id });
        })
      : slot.show('Sign in to make a link your friends can open. They get the same questions, and everyone’s scores show up together.'));
  };
  draw();
  const off = onUserChange(app, draw);
  return () => {
    alive = false;
    off();
    slot.stop();
  };
}

function shareRow(id: string): HTMLElement {
  const url = location.origin + location.pathname + challengeHash(id);
  const field = h('input', { type: 'text', readOnly: true, value: url, ariaLabel: 'Challenge link', onfocus: () => field.select() });
  const copy = h('button', { type: 'button', className: 'primary', textContent: 'Copy link' });
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(url);
      copy.textContent = 'Copied ✓';
    } catch {
      field.focus(); // selected, ready to copy by hand
    }
  };
  const row = h('div', { className: 'share' }, field, copy);
  if (typeof navigator.share === 'function') {
    row.append(h('button', { type: 'button', textContent: 'Share…', onclick: () => void navigator.share({ title: 'Anatomy Trainer challenge', url }).catch(() => {}) }));
  }
  return row;
}

export function renderChallenge(app: App, id: string): Cleanup {
  let alive = true;
  let run = 0;
  let confirming = false;
  const slot = signInSlot(app);
  const body = h('div', {}, h('h1', { textContent: 'Challenge' }), h('p', { className: 'muted', textContent: 'Loading…' }));
  app.root.append(h('main', { className: 'page challenge' }, backHome(app), body));

  async function load(): Promise<void> {
    const mine = ++run;
    let board: Board | null;
    try {
      board = await (await app.sync.challenges()).read(id);
    } catch (e) {
      if (!alive || mine !== run) return;
      slot.stop();
      body.replaceChildren(h('h1', { textContent: 'Challenge' }), h('p', { role: 'alert', textContent: `Couldn’t open the challenge. ${friendlyError(e)}` }),
        h('button', { type: 'button', textContent: 'Try again', onclick: () => void load() }));
      return;
    }
    if (alive && mine === run) draw(board);
  }

  function play({ kind, itemIds, mode, seconds }: Challenge): void {
    const unitIds = app.units.map((u) => u.id);
    if (kind === 'find') app.go({ name: 'find', unitIds: [unitWith(app.units, itemIds[0])!.id], challenge: { id, itemIds } });
    else if (kind === 'daily') app.go({ name: 'study', kind: 'challenge', unitIds, mode, itemIds, challengeId: id });
    else app.go({ name: 'study', kind: 'practical', unitIds, mode, itemIds, seconds, stations: itemIds.length, title: 'Challenge', challengeId: id });
  }

  function draw(board: Board | null): void {
    slot.stop();
    if (!board) {
      body.replaceChildren(h('h1', { textContent: 'Challenge not found' }), h('p', { textContent: 'The link may be incomplete, or the person who made this challenge deleted it.' }));
      return;
    }
    const { challenge } = board;
    const user = app.sync.user;
    const owner = user?.uid === challenge.owner;
    const scores = ranked(board.scores);
    const own = scores.find((s) => s.uid === user?.uid);
    if (own) clearResult(id);
    const result = own ? null : getResult(id);
    const msg = h('p', { role: 'status' });
    const act = (fn: () => Promise<void>) => async () => {
      msg.textContent = 'Working…';
      try {
        await fn();
      } catch (e) {
        msg.textContent = friendlyError(e);
      }
    };
    const removeScore = (uid: string) => act(async () => {
      await (await app.sync.challenges()).removeScore(user!.uid, id, uid);
      await load();
    });

    const main: (Node | string)[] = [];
    const known = challenge.itemIds.every((i) => unitWith(app.units, i));
    if (own) {
      main.push(h('p', { className: 'result-line' }, 'You got ', h('strong', { textContent: `${own.right} of ${own.total}` }), '.'));
    } else if (result) {
      main.push(h('p', { className: 'result-line' }, 'You got ', h('strong', { textContent: `${result.right} of ${result.total}` }), '.'));
      main.push(user
        ? nameForm('Add my score', async (name) => {
            await (await app.sync.challenges()).post(user.uid, id, name, result.right, result.total);
            clearResult(id);
            await load();
          })
        : slot.show('Sign in to add your score to the board.'));
    } else {
      main.push(h('p', { textContent: 'Everyone gets the same questions, and only your first try counts. You don’t need an account to play, only to add your score.' }));
      const start = h('button', { type: 'button', className: 'primary', textContent: 'Play', disabled: !app.viewer || !known, onclick: () => play(challenge) });
      main.push(start);
      if (!app.viewer) main.push(h('p', { textContent: 'The 3D models can’t be shown in this browser. Try another one.' }));
      else if (!known) main.push(h('p', { textContent: 'This challenge uses structures this version of the app doesn’t have. Reload the page and try again.' }));
    }

    const rows = scores.map((s) => h('tr', { className: s === own ? 'me' : '' },
      h('td', { className: 'num', textContent: String(s.place) }),
      h('th', { scope: 'row', textContent: s === own ? `${s.name} (you)` : s.name }),
      h('td', { className: 'points', textContent: `${s.right} of ${s.total}` }),
      ...(owner ? [h('td', {}, s === own ? '' : h('button', { type: 'button', className: 'link-btn', textContent: 'Remove', ariaLabel: `Remove ${s.name}’s score`, onclick: removeScore(s.uid) }))] : []),
    ));
    const table = h('table', {},
      h('caption', { className: 'sr-only', textContent: 'Scores' }),
      h('thead', {}, h('tr', {},
        h('th', { scope: 'col', className: 'num', textContent: '#', ariaLabel: 'Place' }),
        h('th', { scope: 'col', textContent: 'Name' }),
        h('th', { scope: 'col', textContent: 'Score' }),
        ...(owner ? [h('th', { scope: 'col' }, h('span', { className: 'sr-only', textContent: 'Remove' }))] : []))),
      h('tbody', {}, ...rows));

    const actions = h('div', { className: 'row' }, h('button', { type: 'button', textContent: 'Refresh scores', onclick: act(load) }));
    if (own) actions.append(h('button', { type: 'button', textContent: 'Remove my score', onclick: removeScore(own.uid) }));
    if (owner && !confirming) {
      actions.append(h('button', { type: 'button', textContent: 'Delete challenge', onclick: () => {
        confirming = true;
        draw(board);
        body.querySelector<HTMLElement>('.keep')?.focus();
      } }));
    }
    const confirm = owner && confirming ? [h('div', { className: 'banner error' },
      h('span', { textContent: 'Delete this challenge and everyone’s scores? This can’t be undone.' }),
      h('button', { type: 'button', textContent: 'Delete it', onclick: act(async () => {
        await (await app.sync.challenges()).remove(user!.uid, id);
        if (alive) app.go({ name: 'challenges' });
      }) }),
      h('button', { type: 'button', className: 'keep', textContent: 'Keep it', onclick: () => {
        confirming = false;
        draw(board);
      } }))] : [];

    body.replaceChildren(
      h('h1', { textContent: titleOf(app, challenge) }),
      h('p', { className: 'muted', textContent: detailOf(challenge) }),
      ...main,
      ...(own || owner ? [h('h2', { textContent: 'Send this link to friends' }), shareRow(id)] : []),
      h('h2', { textContent: 'Scores' }),
      scores.length > 0 ? h('div', { className: 'card' }, table) : h('p', { className: 'muted', textContent: 'No scores yet.' }),
      actions, ...confirm, msg,
    );
  }

  void load();
  const off = onUserChange(app, () => void load());
  return () => {
    alive = false;
    off();
    slot.stop();
  };
}

const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;

export function renderChallenges(app: App): Cleanup {
  let alive = true;
  let run = 0;
  const slot = signInSlot(app);
  const body = h('div');
  app.root.append(h('main', { className: 'page challenge' },
    backHome(app),
    h('h1', { textContent: 'Challenges' }),
    h('p', { textContent: 'Finish a Daily 10, a Find it round or a timed practical, then press “Challenge a friend” to get a link. Friends who open it get the same questions.' }),
    body,
  ));

  async function draw(): Promise<void> {
    const mine = ++run;
    slot.stop();
    const user = app.sync.user;
    const draft = getDraft();
    const unfinished = draft ? [h('p', {}, h('button', { type: 'button', textContent: `Finish sharing your ${titleOf(app, draft)}`, onclick: () => app.go({ name: 'challenge-new' }) }))] : [];
    if (!user) {
      body.replaceChildren(...unfinished, slot.show('Sign in to make challenges and see the ones you’ve joined.'));
      return;
    }
    body.replaceChildren(...unfinished, h('p', { className: 'muted', textContent: 'Loading…' }));
    try {
      const store = await app.sync.challenges();
      const listed = (await store.mine(user.uid)).slice(0, LISTED);
      const boards = await Promise.all(listed.map((entry) => store.read(entry.id)));
      if (!alive || mine !== run) return;
      const cards = listed.flatMap((entry, i) => {
        const board = boards[i];
        if (!board) {
          void store.forget(user.uid, entry.id).catch(() => {}); // deleted by whoever made it
          return [];
        }
        const scores = ranked(board.scores);
        const own = scores.find((s) => s.uid === user.uid);
        const players = `${scores.length} score${scores.length === 1 ? '' : 's'}`;
        const place = own ? `you’re ${ordinal(own.place)} with ${own.right} of ${own.total}` : 'you have no score';
        return [h('button', { type: 'button', onclick: () => app.go({ name: 'challenge', id: entry.id }) },
          h('strong', { textContent: titleOf(app, board.challenge) }),
          h('span', { textContent: `${players} · ${place}` }),
          h('span', { textContent: `${entry.made ? 'Made' : 'Joined'} ${new Date(entry.at).toLocaleDateString()}` }))];
      });
      body.replaceChildren(...unfinished, cards.length > 0
        ? h('div', { className: 'challenge-list' }, ...cards)
        : h('p', { className: 'muted', textContent: 'You haven’t made or joined any yet.' }));
    } catch (e) {
      if (!alive || mine !== run) return;
      body.replaceChildren(...unfinished, h('p', { role: 'alert', textContent: `Couldn’t load your challenges. ${friendlyError(e)}` }),
        h('button', { type: 'button', textContent: 'Try again', onclick: () => void draw() }));
    }
  }
  void draw();
  const off = onUserChange(app, () => void draw());
  return () => {
    alive = false;
    off();
    slot.stop();
  };
}
