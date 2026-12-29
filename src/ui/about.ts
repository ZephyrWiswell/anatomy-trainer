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
      h('p', { textContent: 'Lumbar vertebrae, hip bones, femurs, tibias and patellas: Visible Human Full-Skeleton 3D Bone Models by S. H. Alavi and M. Asseln (doi.org/10.57967/hf/10464), from CT scans released by Andreassen et al. 2023 (doi.org/10.1038/s41597-022-01905-2), CC BY 4.0. Fitted to this skeleton and simplified.' }),
      h('p', { textContent: 'Changes made for this app: the skeleton\'s other bones were joined into single surfaces and smoothed.' }),
      h('h2', { textContent: 'Full notice' }),
      h('pre', { className: 'card notice', textContent: notice }),
    ),
  );
  return () => {};
}
