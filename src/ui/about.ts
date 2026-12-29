import license from '../../licenses/3d-anatomy-LICENSE.txt?raw';
import notice from '../../licenses/3d-anatomy-NOTICE.txt?raw';
import type { App, Cleanup } from './app.ts';
import { backHome, h, link } from './dom.ts';

const cc = (name: string, path: string) => link(name, `https://creativecommons.org/licenses/${path}/`);

export function renderAbout(app: App): Cleanup {
  app.root.append(
    h('main', { className: 'page prose' },
      backHome(app),
      h('h1', { textContent: 'About & credits' }),
      h('p', { textContent: 'A free anatomy study tool for non-commercial use. It isn’t medical advice, and it isn’t affiliated with any school.' }),
      h('p', {}, h('a', { href: '#privacy', textContent: 'Privacy policy' }), ' · ', h('a', { href: '#terms', textContent: 'Terms of use' })),

      h('h2', { textContent: '3D models' }),
      h('ul', {},
        h('li', {}, link('BodyParts3D', 'https://lifesciencedb.jp/bp3d/'), ' - The Database Center for Life Science - ', cc('CC-BY-SA 2.1 Japan', 'by-sa/2.1/jp')),
        h('li', {}, link('Z-Anatomy', 'https://www.z-anatomy.com/'), ' - The open source atlas of anatomy - ', cc('CC-BY-SA 4.0', 'by-sa/4.0')),
        h('li', {}, 'Cranial Nerves and Foramina - by University of Dundee, CAHID - ', cc('CC-BY 4.0', 'by/4.0')),
        h('li', {}, 'Anatomy of the Inner Ear - by University of Dundee School of Medicine - ', cc('CC-BY-NC-SA 4.0', 'by-nc-sa/4.0')),
        h('li', {}, 'Kidney - by lissiecowley - ', cc('CC-BY-NC 4.0', 'by-nc/4.0')),
        h('li', {}, '“Brainder” and “White matter” from the University of Washington'),
        h('li', {}, 'Prepared for the web by the ', link('3d-anatomy project', 'https://github.com/nqwrc/3d-anatomy'), ', distributed under ', cc('CC BY-NC-SA 4.0', 'by-nc-sa/4.0')),
        h('li', {}, 'Lumbar vertebrae, hip bones, femurs, tibias and patellas: ',
          link('Visible Human Full-Skeleton 3D Bone Models', 'https://doi.org/10.57967/hf/10464'), ' by S. H. Alavi and M. Asseln, from ',
          link('CT scans released by Andreassen et al. 2023', 'https://doi.org/10.1038/s41597-022-01905-2'), ', ', cc('CC BY 4.0', 'by/4.0')),
      ),
      h('p', { textContent: 'Changes made for this app: the CT bones were fitted to this skeleton and simplified. The skeleton’s other bones were joined into single surfaces and smoothed.' }),
      h('p', {}, 'The changed models are shared under the same license, ', cc('CC BY-NC-SA 4.0', 'by-nc-sa/4.0'), '. They may not be used commercially.'),

      h('h2', { textContent: 'Software' }),
      h('p', {}, link('three.js', 'https://threejs.org/'), ' (MIT), its Draco decoder (Apache 2.0), ',
        link('Firebase', 'https://github.com/firebase/firebase-js-sdk'), ' (Apache 2.0), ',
        link('ts-fsrs', 'https://github.com/open-spaced-repetition/ts-fsrs'), ' (MIT) and ',
        link('idb', 'https://github.com/jakearchibald/idb'), ' (ISC).'),

      h('h2', { textContent: 'Accessibility' }),
      h('p', { textContent: 'You can use the menus, settings and quiz with a keyboard. In a 3D view, the arrow keys turn the model and + and − zoom. Rotation can be paused, and it starts paused if your device asks for less motion.' }),
      h('p', {}, 'The quiz asks you to recognize a structure by sight, so it doesn’t yet work well without vision. If something gets in your way, please ',
        link('report it on GitHub', 'https://github.com/ZephyrWiswell/anatomy-trainer/issues'), '. Reports are public.'),

      h('h2', { textContent: 'Full license and notice' }),
      h('details', {}, h('summary', { textContent: 'License' }), h('pre', { className: 'card notice', textContent: license })),
      h('details', {}, h('summary', { textContent: 'Notice' }), h('pre', { className: 'card notice', textContent: notice })),
    ),
  );
  return () => {};
}
