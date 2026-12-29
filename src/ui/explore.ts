import './explore.css';
import { factsFor, type Facts } from '../content/facts.ts';
import { targetNodes, type Item, type Target, type Unit } from '../content/types.ts';
import { search, type SearchEntry } from '../quiz/search.ts';
import { isMastered } from '../srs/scheduler.ts';
import type { ItemProgress } from '../storage/store.ts';
import { SYSTEMS, type Explorer, type ExplorerPiece, type LayerState, type ViewSide } from '../viewer/explorer.ts';
import { buildNameIndex, displayName, pieceKey } from '../viewer/labels.ts';
import type { App, Cleanup } from './app.ts';
import { h } from './dom.ts';

const LAYERS_KEY = 'anatomy-trainer.explore-layers';
const NEXT: Record<LayerState, LayerState> = { off: 'solid', solid: 'faint', faint: 'off' };
const VIEW_SIDES: [ViewSide, string][] = [['front', 'Front'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right']];

/** Something that can be looked up: a course structure, or a model piece the course doesn't name. */
interface Found {
  model: string;
  target: Target;
}

function savedLayers(): Map<string, LayerState> {
  const states = new Map<string, LayerState>(SYSTEMS.map((s) => [s.id, s.id === 'bones' ? 'solid' : 'off']));
  try {
    const saved = JSON.parse(localStorage.getItem(LAYERS_KEY) ?? '{}') as Record<string, unknown>;
    for (const { id } of SYSTEMS) {
      const state = saved?.[id];
      if (state === 'off' || state === 'faint' || state === 'solid') states.set(id, state);
    }
  } catch {
    // storage blocked or unreadable: start from the default
  }
  return states;
}

/** A muscle's origin, insertion, nerve and action, or a note on what a band or tendon does. */
function factList(facts: Facts): HTMLElement {
  if ('note' in facts) return h('p', { textContent: facts.note });
  const rows: [string, string][] = [['Origin', facts.origin], ['Insertion', facts.insertion], ['Nerve', facts.nerve], ['Action', facts.action]];
  return h('div', {},
    h('dl', { className: 'facts' }, ...rows.flatMap(([name, text]) => [h('dt', { textContent: name }), h('dd', { textContent: text })])),
    h('p', { className: 'muted small', textContent: 'Textbooks differ on some details. Go with your course if it says something else.' }));
}

/** Labels for the 3D view and keys to turn it. Returns nothing to clean up: the listener goes with the next assignment. */
export function setupCanvas(canvas: HTMLCanvasElement, label: string, onKey: (key: string) => boolean): void {
  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', label);
  canvas.onkeydown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || !onKey(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
  };
}

const TOP_BAR = 60;

/** Keeps the 3D pieces centered between the top bar and the controls at the bottom. Returns a function to stop. */
export function keepClear(explorer: Explorer, view: HTMLElement, controls: HTMLElement): () => void {
  const update = () => {
    const covered = controls.offsetHeight + 24;
    view.style.setProperty('--middle', `${(TOP_BAR - covered) / 2}px`);
    explorer.setInset(TOP_BAR, covered);
  };
  const observer = new ResizeObserver(update);
  observer.observe(controls);
  update();
  return () => observer.disconnect();
}

export function spreadControl(onInput: (t: number) => void): { el: HTMLElement; slider: HTMLInputElement } {
  const slider = h('input', { type: 'range', min: '0', max: '1', step: 'any', value: '0', className: 'spread-slider' });
  slider.setAttribute('aria-label', 'Spread the pieces apart');
  slider.oninput = () => onInput(Number(slider.value));
  return { el: h('label', { className: 'spread' }, h('span', { textContent: 'Together' }), slider, h('span', { textContent: 'Spread' })), slider };
}

export function renderExplore(app: App): Cleanup {
  if (!app.viewer) {
    queueMicrotask(() => app.go({ name: 'home' }));
    return () => {};
  }
  const explorer = app.viewer.explorer;
  const names = buildNameIndex(app.units);
  let alive = true;
  let progress = new Map<string, ItemProgress>();
  void app.store.allProgress().then((p) => (progress = p));

  const status = h('div', { className: 'explore-status', role: 'status' });
  const view = h('div', { className: 'explore-view' });
  const card = h('section', { className: 'part-card', hidden: true, ariaLabel: 'Selected part' });

  // Loading and errors
  let loading = 0;
  const load = async (what: string, run: () => Promise<void>): Promise<boolean> => {
    loading += 1;
    status.textContent = `Loading ${what}…`;
    try {
      await run();
      return alive;
    } catch {
      if (alive) status.textContent = `Couldn't load ${what}. Check your connection and try again.`;
      loading = 0;
      return false;
    } finally {
      loading = Math.max(0, loading - 1);
      if (alive && loading === 0 && status.textContent.startsWith('Loading')) status.textContent = '';
    }
  };

  // Body systems: each button steps through off, solid and faint
  const layers = savedLayers();
  const layerBar = h('div', { className: 'layer-bar', role: 'group', ariaLabel: 'Body systems' });
  const setLayer = async (system: (typeof SYSTEMS)[number], state: LayerState): Promise<void> => {
    layers.set(system.id, state);
    drawLayers();
    const ok = await load(system.label.toLowerCase(), () => explorer.setLayer(system.model, state));
    if (!ok && alive && state !== 'off') {
      layers.set(system.id, 'off');
      void explorer.setLayer(system.model, 'off');
      drawLayers();
    }
  };
  // Fascia wraps the whole body and hides the muscles, so it (and the bursae) starts switched off.
  const isWrapping = (p: ExplorerPiece) => p.model === 'muscular' && p.node !== null && /fascia|bursa|(synovial|tendon) sheath/i.test(p.node) && !names.has(p.key);
  let wrapped = false;
  const fascia = h('button', { type: 'button' });
  const drawFascia = () => {
    fascia.textContent = wrapped ? 'Hide fascia' : 'Show fascia';
    fascia.hidden = layers.get('muscles') === 'off';
  };
  fascia.onclick = () => {
    wrapped = !wrapped;
    explorer.leaveOut(wrapped ? null : isWrapping);
    drawFascia();
  };
  const layerButtons = SYSTEMS.map((system) => {
    const button = h('button', { type: 'button', className: `layer layer-${system.id}` });
    button.onclick = () => {
      void setLayer(system, NEXT[layers.get(system.id)!]);
      try {
        localStorage.setItem(LAYERS_KEY, JSON.stringify(Object.fromEntries(layers)));
      } catch {
        // storage blocked: the choice lasts for this visit
      }
    };
    return button;
  });
  function drawLayers(): void {
    for (const [i, button] of layerButtons.entries()) {
      const state = layers.get(SYSTEMS[i].id)!;
      button.textContent = state === 'faint' ? `${SYSTEMS[i].label} (faint)` : SYSTEMS[i].label;
      button.dataset.state = state;
      button.ariaPressed = String(state !== 'off');
      button.title = `${SYSTEMS[i].label}: ${state}. Click for ${NEXT[state]}.`;
    }
    drawFascia();
  }
  layerBar.append(...layerButtons);
  drawLayers();

  // Hidden pieces and "only this"
  let alone = false;
  const showHidden = h('button', { type: 'button', hidden: true });
  const showAll = h('button', { type: 'button', textContent: 'Show everything', hidden: true });
  const drawHidden = () => {
    showHidden.hidden = explorer.hiddenCount === 0;
    showHidden.textContent = `Unhide ${explorer.hiddenCount}`;
    showAll.hidden = !alone;
  };
  showHidden.onclick = () => {
    explorer.showHidden();
    drawHidden();
  };
  showAll.onclick = () => {
    alone = false;
    explorer.showOnly(null);
    explorer.frame();
    drawHidden();
  };

  // The selected part
  const itemsAt = (model: string, node: string): { item: Item; unit: Unit }[] =>
    app.units.filter((u) => u.model === model).flatMap((unit) => unit.items.filter((i) => targetNodes(i.target).includes(node)).map((item) => ({ item, unit })));

  const standing = (item: Item): string => {
    const p = progress.get(item.id);
    if (!p) return 'Not started';
    return isMastered(p.card) ? 'Mastered' : 'Learning';
  };

  function clearCard(): void {
    card.hidden = true;
    explorer.mark([]);
  }

  /** Shows the card for a structure. `spot` is the marking being pointed out, if any. */
  function showCard({ model, target }: Found, node: string, spot: Item | null): void {
    const here = itemsAt(model, node);
    const whole = here.filter(({ item }) => item.target.kind === 'mesh');
    const markings = here.filter(({ item }) => item.target.kind === 'landmark');
    const main = spot ?? whole[0]?.item;
    const partName = displayName(names, model, node);
    const system = SYSTEMS.find((s) => s.model === model)!;
    const keys = targetNodes(target).map((n) => pieceKey(model, n));
    const units = [...new Set(here.filter(({ item }) => (spot ? item === spot : item.target.kind === 'mesh')).map(({ unit }) => unit.title))];

    const rows: Node[] = [
      h('h2', { textContent: spot ? spot.answer : partName }),
      h('p', { className: 'muted', textContent: spot ? `Marking on: ${partName}` : system.label }),
    ];
    if (main && main.aliases.length > 0) rows.push(h('p', { textContent: `Also accepted: ${main.aliases.join(', ')}` }));
    rows.push(h('p', { className: 'small', textContent: units.length > 0 ? `${units.join(' · ')}${main ? ` · ${standing(main)}` : ''}` : 'Not in your units' }));
    const facts = h('div');
    rows.push(facts);
    if (main && model === 'muscular') {
      factsFor(main).then((found) => {
        if (found) facts.replaceChildren(factList(found)); // a card replaced meanwhile just isn't on the page
      }).catch(() => facts.replaceChildren(h('p', { className: 'muted small', textContent: "Couldn't load this muscle's details." })));
    }
    const only = h('button', { type: 'button', textContent: 'Show only this' });
    only.onclick = () => {
      alone = true;
      explorer.showOnly(keys);
      explorer.frame(keys);
      drawHidden();
    };
    const hide = h('button', { type: 'button', textContent: 'Hide' });
    hide.onclick = () => {
      for (const key of keys) explorer.hide(key);
      clearCard();
      drawHidden();
    };
    const close = h('button', { type: 'button', textContent: 'Close', onclick: clearCard });
    rows.push(h('div', { className: 'row' }, only, hide, close));
    if (markings.length > 0) {
      const list = h('div', { className: 'marking-list' });
      for (const { item } of markings) {
        const button = h('button', { type: 'button', textContent: item.answer, ariaPressed: String(item === spot) });
        button.onclick = () => void open({ model, target: item.target }, item);
        list.append(button);
      }
      rows.push(h('details', { open: spot !== null }, h('summary', { textContent: `${markings.length} marking${markings.length === 1 ? '' : 's'} to know` }), list));
    }
    card.replaceChildren(...rows);
    card.hidden = false;
  }

  /** Brings a looked-up structure into view, with the rest of the body faint around it. */
  async function open(found: Found, item: Item | null): Promise<void> {
    const system = SYSTEMS.find((s) => s.model === found.model)!;
    if (!(await load(system.label.toLowerCase(), () => explorer.ensure(found.model)))) return;
    if (!explorer.has(found.target, found.model)) {
      status.textContent = "That part isn't in the 3D model.";
      return;
    }
    if (alone) {
      alone = false;
      explorer.showOnly(null);
      drawHidden();
    }
    const isSpot = found.target.kind === 'landmark';
    explorer.markTarget(found.model, found.target, 'select', !isSpot);
    explorer.frameTarget(found.model, found.target);
    showCard(found, found.target.node, isSpot ? item : null);
  }

  // Search
  const courseEntries: SearchEntry<{ found: Found; item: Item | null }>[] = [];
  const listed = new Set<string>();
  for (const unit of app.units) {
    for (const item of unit.items) {
      const id = `${unit.model}/${item.answer.toLowerCase()}`;
      if (listed.has(id)) continue;
      listed.add(id);
      courseEntries.push({ label: item.answer, aliases: item.aliases, value: { found: { model: unit.model, target: item.target }, item } });
    }
  }
  const allEntries = () => [
    ...courseEntries,
    ...explorer.list()
      .filter((p) => p.node !== null && !names.has(p.key))
      .map((p) => ({ label: displayName(names, p.model, p.node!), aliases: [], value: { found: { model: p.model, target: { kind: 'mesh' as const, node: p.node! } }, item: null } })),
  ];
  const box = h('input', { type: 'text', className: 'part-search', placeholder: 'Find a part', autocomplete: 'off', spellcheck: false, ariaLabel: 'Find a part' });
  const results = h('div', { className: 'search-results', hidden: true, role: 'group', ariaLabel: 'Matching parts' });
  const closeResults = () => (results.hidden = true);
  const drawResults = () => {
    const matches = search(allEntries(), box.value);
    results.replaceChildren(...matches.map((m) => {
      const system = SYSTEMS.find((s) => s.model === m.value.found.model)!;
      const button = h('button', { type: 'button' }, h('span', { textContent: m.label }), h('span', { className: 'muted small', textContent: system.label }));
      button.onclick = () => {
        box.value = '';
        closeResults();
        explorer.canvas.focus({ preventScroll: true });
        void open(m.value.found, m.value.item);
      };
      return button;
    }));
    if (matches.length === 0) results.append(h('p', { className: 'muted', textContent: 'No match. Try fewer letters.' }));
    results.hidden = box.value.trim() === '';
  };
  box.oninput = drawResults;
  box.onfocus = drawResults;
  const finder = h('div', { className: 'finder' }, box, results);
  finder.onkeydown = (e) => {
    const options = [...results.querySelectorAll('button')];
    const at = options.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'Escape') {
      closeResults();
      box.blur();
    } else if (e.key === 'ArrowDown') options[Math.min(at + 1, options.length - 1)]?.focus();
    else if (e.key === 'ArrowUp') (at <= 0 ? box : options[at - 1]).focus();
    else if (e.key === 'Enter' && document.activeElement === box) options[0]?.click();
    else return;
    e.preventDefault();
  };
  finder.addEventListener('focusout', (e) => {
    if (!finder.contains(e.relatedTarget as Node | null)) closeResults();
  });
  const onSlash = (e: KeyboardEvent) => {
    if (e.key !== '/' || document.activeElement === box) return;
    e.preventDefault();
    box.focus();
  };
  document.addEventListener('keydown', onSlash);

  const views = h('div', { className: 'view-bar', role: 'group', ariaLabel: 'View from' },
    ...VIEW_SIDES.map(([side, label]) => h('button', { type: 'button', textContent: label, onclick: () => explorer.frame(undefined, side) })));
  const spread = spreadControl((t) => explorer.setSpread(t));

  const tools = h('div', { className: 'explore-tools' }, layerBar, h('div', { className: 'row' }, views, spread.el, fascia, showAll, showHidden));
  app.root.append(h('main', { className: 'explore' },
    h('h1', { className: 'sr-only', textContent: 'Explore the body' }),
    view,
    h('div', { className: 'explore-top' }, finder, h('button', { type: 'button', textContent: 'Exit', onclick: () => app.go({ name: 'home' }) })),
    tools,
    status,
    card,
  ));

  explorer.mount(view);
  explorer.leaveOut(isWrapping);
  const stopInset = keepClear(explorer, view, tools);
  setupCanvas(explorer.canvas, 'The body in 3D. Arrow keys turn it, plus and minus zoom, Enter names the part in the middle.', (key) => explorer.key(key));
  explorer.onTap = (hit) => {
    closeResults();
    if (!hit) return clearCard();
    if (hit.node === null) return;
    // A course structure can be several pieces: select them all.
    const item = itemsAt(hit.model, hit.node).find(({ item }) => item.target.kind === 'mesh')?.item;
    const target: Target = item?.target ?? { kind: 'mesh', node: hit.node };
    explorer.markTarget(hit.model, target, 'select');
    showCard({ model: hit.model, target }, hit.node, null);
    status.textContent = displayName(names, hit.model, hit.node);
  };

  void (async () => {
    // Bones first, so there's something to look at while the rest downloads.
    const on = SYSTEMS.filter((s) => layers.get(s.id) !== 'off');
    let framed = false;
    for (const system of on) {
      await setLayer(system, layers.get(system.id)!);
      if (!alive) return;
      if (!framed) explorer.frame(undefined, 'front', true);
      framed = true;
    }
  })();

  return () => {
    alive = false;
    document.removeEventListener('keydown', onSlash);
    stopInset();
    explorer.unmount();
  };
}
