import { sideOfNode, sidedAnswer, slug } from '../content/naming.ts';
import type { Item, Unit } from '../content/types.ts';
import type { App, Cleanup } from './app.ts';
import { h } from './dom.ts';
import type { Viewer } from '../viewer/viewer.ts';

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
  const maybeViewer = app.viewer;
  if (!maybeViewer) {
    queueMicrotask(() => app.go({ name: 'home' }));
    return () => {};
  }
  const viewer: Viewer = maybeViewer;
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
  viewer.mount(viewerBox);

  let point: [number, number, number] | null = null;
  let editingId: string | null = null;
  const unit = (): Unit => app.units.find((u) => u.id === unitSelect.value)!;
  const node = (): string => boneSelect.value;
  const localRadius = (): number => viewer.nodeLocalRadius(node()) * (Number(radius.value) / 100);

  function fillBones(): void {
    const bones = unit().items.filter((i) => i.target.kind === 'mesh');
    boneSelect.replaceChildren(...bones.map((i) => h('option', { value: i.target.node, textContent: i.answer })));
  }

  function preview(): void {
    viewer.previewLandmark(node(), point, localRadius());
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
    radius.value = String(Math.round((item.target.radius / viewer.nodeLocalRadius(node())) * 100));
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
    await viewer.loadModel(unit().model);
    await viewer.isolate({ kind: 'mesh', node: node() });
    viewer.stopRotation();
    viewer.previewLandmark(node(), null, 0);
    listExisting();
  }

  let down: { x: number; y: number } | null = null;
  const canvas = viewer.canvas;
  const onDown = (e: PointerEvent) => {
    down = { x: e.clientX, y: e.clientY };
  };
  const onUp = (e: PointerEvent) => {
    const start = down;
    down = null;
    if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > CLICK_SLOP_PX) return;
    const hit = viewer.pick(e.clientX, e.clientY);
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
    try {
      const res = await fetch('/__api/landmark', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ unitId: unit().id, item }),
      });
      status.textContent = res.ok
        ? `Saved "${item.answer}". The page reloads to include it.`
        : `Save failed: ${((await res.json()) as { error: string }).error}`;
    } catch {
      status.textContent = 'Save failed: is the dev server running?';
    }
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
    viewer.unmount();
  };
}
